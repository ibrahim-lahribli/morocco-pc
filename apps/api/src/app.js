'use strict';

/**
 * apps/api/src/app.js - the Fastify instance, wired but not listening.
 *
 * Boundary: composition only. It owns the server-wide policy (body limit,
 * CORS, rate limiting, the OpenAPI document, the error envelope) and hands the
 * routes their collaborators by DECORATION - `repo`, `engine`, `pool`,
 * `engineVersion` - which is what makes the whole API testable with
 * `fastify.inject` and stubs, with no database and no network.
 *
 * Deliberate choices:
 *   - `bodyLimit: 10 KB`. Every accepted body is five short scalars; 10 KB is
 *     already generous, and it bounds what an unauthenticated caller can make
 *     the process buffer.
 *   - `ajv.removeAdditional: false` + `additionalProperties: false` on the body
 *     schema means an UNKNOWN field is a 422, not a silently dropped typo.
 *     `coerceTypes: false` keeps `budget_amount: "20000"` out: the engine's
 *     loader accepts only a finite number here, so the API says so at the edge.
 *   - Rate limits are per route (`config.rateLimit`), registered with
 *     `global: false`: a GET is cheap and a POST runs a whole engine pass, so
 *     they must not share a budget. 30/min on POST, 120/min on GET.
 *   - `trustProxy` is OFF unless `TRUST_PROXY` names the proxy's ADDRESS. The
 *     limiter keys on `request.ip`, so without it every caller behind a platform
 *     proxy shares one bucket; trusting the whole chain instead would let every
 *     caller write its own key. See `parseTrustProxy` below.
 *   - The web proxy may supply the visitor IP in `X-Client-IP` with a shared
 *     secret in `X-Web-Proxy-Secret`. The limiter uses that IP only when
 *     `WEB_PROXY_SECRET` is configured and the header matches it in constant
 *     time; otherwise it falls back to `request.ip` exactly as above. The
 *     secret is never logged. See `rateLimitClientKey` below.
 *   - A request that cannot be READ is a client error (H-04): `400 MALFORMED_BODY`
 *     for unparseable JSON, for a body that contradicts its own `Content-Length`
 *     and for a URL the router cannot decode, `415 UNSUPPORTED_MEDIA_TYPE` for any
 *     other media type. No such request is captured - a monitoring event is for a
 *     server fault - but each is logged at `warn` under a named event, so a flood of
 *     them is visible to the deployment's log alerts.
 *   - The router's parameter-length guard (`routerOptions.maxParamLength`) is
 *     DELIBERATELY DISABLED by owner decision. That guard applies to ordinary
 *     parameterized routes as well as regex and multi-parameter routes; disabling
 *     it removes the router-level parameter length bound, so the application's
 *     route schemas and route guards remain responsible for semantic validation:
 *     a 200-character slug reaches the application schema, and an invalid UUID
 *     identifier is rejected by application-level validation. No upstream proxy or
 *     Node HTTP parser request-target limit is claimed here; any transport-level
 *     limit depends on the deployment configuration and is outside the API contract.
 *   - One error shape for every error that REACHES the request lifecycle:
 *     `setErrorHandler` maps the body-parsing codes, `frameworkErrors` the router's
 *     bad-URL rejection, and `setNotFoundHandler` a missed route or method. Errors
 *     the transport raises before dispatch stay outside this shape and outside the
 *     contract: a target or body the parser rejects outright (invalid UTF-8 bytes, a
 *     FIN that arrives early, chunked encoding with a lying `Content-Length`) gets
 *     Fastify's generic 400 from `clientErrorHandler`.
 *   - Error capture is INJECTED (`captureError`) and defaults to a no-op, so the
 *     HTTP layer never imports a monitoring SDK. `server.js` decides whether one
 *     exists (see `monitoring.js`), which keeps the unit suites network-free and
 *     makes "one 500 is one event" assertable with a plain function.
 *   - Routes are registered INSIDE a plugin so they are added after
 *     `@fastify/rate-limit` and `@fastify/swagger` have loaded - both attach
 *     `onRoute` hooks, and a route added before them would be invisible to
 *     both.
 */

const crypto = require('node:crypto');
const net = require('node:net');

const Fastify = require('fastify');
const cors = require('@fastify/cors');
const rateLimit = require('@fastify/rate-limit');
const swagger = require('@fastify/swagger');

const { registerCatalogRoutes } = require('./routes/catalog');
const { registerHealthRoutes } = require('./routes/health');
const { registerMetaRoutes } = require('./routes/meta');
const { registerPresetRoutes } = require('./routes/presets');
const { registerRecommendationRoutes, searchLimitExceeded } = require('./routes/recommendations');
const { registerDocsRoutes } = require('./routes/docs');
const { normalizeModelPin, readModelPin } = require('./scoring-model-pin');

/** The whole request body is five scalars; see the header. */
const BODY_LIMIT_BYTES = 10 * 1024;

/** Conditional-request metadata shared with the standalone OpenAPI document. */
const IF_NONE_MATCH_DESCRIPTION = 'Conditional GET or HEAD: send the weak ETag previously served (or "*") to receive 304 Not Modified with no body when the representation is unchanged.';
const ETAG_EXAMPLE = 'W/"0123456789abcdef0123456789abcdef01234567"';

/** Headers the web proxy sets; a browser-supplied value never reaches the API. */
const WEB_PROXY_SECRET_HEADER = 'x-web-proxy-secret';
const WEB_PROXY_CLIENT_IP_HEADER = 'x-client-ip';

/**
 * What runs when the caller injects no capture collaborator. A 500 path must
 * not branch on whether monitoring is configured; `server.js` passes either the
 * real capture or null, and the unit suites pass a stub or nothing.
 */
function noopCapture() {}

/**
 * `ALLOWED_ORIGINS` is a comma-separated list. Unset/empty disables CORS
 * entirely (no `Access-Control-Allow-Origin` header at all) rather than
 * reflecting any origin - the safe default for a beta with no frontend
 * deployed yet.
 */
function parseOrigins(raw) {
  if (typeof raw !== 'string') {
    return [];
  }
  return raw
    .split(',')
    .map((value) => value.trim())
    .filter((value) => value.length > 0);
}

/**
 * `TRUST_PROXY` names the proxy whose `X-Forwarded-For` we accept, and it
 * defaults to OFF. It is NOT a hop count - see below.
 *
 * Fastify's `trustProxy` decides how `request.ip` is derived from
 * `X-Forwarded-For`, and `@fastify/rate-limit` keys every bucket on that value.
 * The accepted forms are proxy-addr's: an address, a CIDR, or one of its named
 * ranges, comma-separated. Three consequences shape this parser:
 *
 *   - `false` (unset, blank, `false`, `0`, `off`, `no`) is the default: the
 *     header is ignored entirely, which is correct for a directly reachable
 *     process and is the only safe default before a proxy is known to exist.
 *   - A trusted ADDRESS makes Fastify stop at the first untrusted hop, so the
 *     client is the address the proxy appended - never the leftmost entry,
 *     which a client can write.
 *   - A HOP COUNT and `true` are both REFUSED. fastify@5.12 disables
 *     hop-count trust outright (`getTrustProxyFn` returns a function that
 *     trusts nothing) because it cannot validate the immediate peer, and
 *     `true` trusts the whole chain, so either one hands every caller its own
 *     rate-limit key. A `/0` prefix is refused on the same ground - it is
 *     `true` in CIDR spelling. A start must fail loudly instead of silently
 *     voiding the per-IP limit; the error names the supported form.
 */
const TRUST_PROXY_RANGES = new Set(['loopback', 'linklocal', 'uniquelocal']);

/**
 * Why one comma-separated entry is unusable, or null when it is fine.
 *
 * A `/0` prefix is refused explicitly: it trusts EVERY peer, which makes
 * `request.ip` the leftmost `X-Forwarded-For` entry - exactly the hole that
 * refusing `true` closes. Accepting it would reopen the same bypass under a
 * CIDR spelling.
 */
function trustProxyEntryProblem(value) {
  if (TRUST_PROXY_RANGES.has(value)) {
    return null;
  }
  const parts = value.split('/');
  if (parts.length > 2) {
    return 'not an IP address or CIDR';
  }
  const family = net.isIP(parts[0]);
  if (family === 0) {
    return 'not an IP address or CIDR';
  }
  if (parts.length === 1) {
    return null;
  }
  if (!/^[0-9]{1,3}$/.test(parts[1])) {
    return 'not an IP address or CIDR';
  }
  const prefix = Number(parts[1]);
  if (prefix > (family === 4 ? 32 : 128)) {
    return 'prefix out of range';
  }
  if (prefix === 0) {
    return 'trusts every peer';
  }
  return null;
}

function parseTrustProxy(raw) {
  if (raw === undefined || raw === null || raw === false) {
    return false;
  }
  if (Array.isArray(raw)) {
    return parseTrustProxy(raw.join(','));
  }
  if (typeof raw === 'number') {
    throw new TypeError(
      'TRUST_PROXY is a trusted proxy address, not a hop count (' + raw + '). ' +
      'fastify@5.12 disables hop-count trust because it cannot validate the immediate peer; ' +
      'set TRUST_PROXY to the proxy\'s address or CIDR, e.g. TRUST_PROXY=127.0.0.1'
    );
  }
  if (typeof raw !== 'string') {
    throw new TypeError('TRUST_PROXY must be a comma-separated proxy address list or false; got ' + typeof raw);
  }
  const value = raw.trim();
  if (value === '' || /^(false|off|no|0)$/i.test(value)) {
    return false;
  }
  if (/^[0-9]+$/.test(value)) {
    throw new TypeError(
      'TRUST_PROXY is a trusted proxy address, not a hop count ("' + value + '"). ' +
      'fastify@5.12 disables hop-count trust because it cannot validate the immediate peer; ' +
      'set TRUST_PROXY to the proxy\'s address or CIDR, e.g. TRUST_PROXY=127.0.0.1'
    );
  }
  if (/^(true|yes|on)$/i.test(value)) {
    throw new TypeError(
      'TRUST_PROXY=true would trust the whole X-Forwarded-For chain, letting any caller pick ' +
      'its own rate-limit bucket; name the proxy\'s address or CIDR instead'
    );
  }
  const entries = value.split(',').map((entry) => entry.trim().toLowerCase()).filter((entry) => entry.length > 0);
  if (entries.length === 0) {
    return false;
  }
  const problems = entries
    .map((entry) => ({ entry, problem: trustProxyEntryProblem(entry) }))
    .filter((item) => item.problem !== null);
  if (problems.some((item) => item.problem === 'trusts every peer')) {
    throw new TypeError(
      'TRUST_PROXY has a /0 entry, which trusts EVERY peer: a caller could then write its own ' +
      'X-Forwarded-For and choose its rate-limit bucket, exactly what `true` is refused for. ' +
      'Name a narrower address or CIDR instead.'
    );
  }
  if (problems.length > 0) {
    throw new TypeError(
      'TRUST_PROXY has an entry that is not an IP address, CIDR or known range: "' +
      problems.map((item) => item.entry + ' (' + item.problem + ')').join(', ') + '"'
    );
  }
  return entries;
}

/** An empty or non-string `WEB_PROXY_SECRET` disables the trusted-IP path. */
function parseWebProxySecret(raw) {
  if (typeof raw !== 'string') {
    return null;
  }
  const value = raw.trim();
  return value.length > 0 ? value : null;
}

/** Constant-time comparison over fixed-length digests, so length is not leaked. */
function webProxySecretMatches(provided, expected) {
  if (typeof provided !== 'string' || typeof expected !== 'string' || expected.length === 0) {
    return false;
  }
  const providedDigest = crypto.createHash('sha256').update(provided).digest();
  const expectedDigest = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(providedDigest, expectedDigest);
}

/**
 * The browser-facing web proxy is the only caller allowed to name a visitor IP.
 * It authenticates with `X-Web-Proxy-Secret`; only then is `X-Client-IP` read,
 * and only when it is a single valid IP address. Anything else falls back to
 * `request.ip` (the pre-existing behaviour, including `TRUST_PROXY`).
 */
function rateLimitClientKey(request, webProxySecret) {
  if (webProxySecret !== null) {
    const provided = request.headers[WEB_PROXY_SECRET_HEADER];
    if (webProxySecretMatches(provided, webProxySecret)) {
      const rawIp = request.headers[WEB_PROXY_CLIENT_IP_HEADER];
      if (typeof rawIp === 'string') {
        const ip = rawIp.trim();
        if (net.isIP(ip) !== 0) {
          return rateLimit.normalizeIP(ip);
        }
      }
    }
  }
  return rateLimit.normalizeIP(request.ip);
}

/** ajv errors -> the `details` array of the error envelope. */
function validationDetails(error) {
  const items = Array.isArray(error.validation) ? error.validation : [];
  return items.map((item) => {
    const path = typeof item.instancePath === 'string' ? item.instancePath : '';
    // A required-property violation and an additional-property violation both
    // report an empty instancePath, so the offending name comes from `params`.
    const params = item.params || {};
    const named = typeof params.missingProperty === 'string' && params.missingProperty.length > 0
      ? params.missingProperty
      : (typeof params.additionalProperty === 'string' ? params.additionalProperty : '');
    return {
      field: path.length > 0 ? path.replace(/^\//, '').replace(/\//g, '.') : named,
      message: typeof item.message === 'string' ? item.message : 'invalid value',
    };
  });
}

function buildApp(options) {
  const opts = options || {};
  const env = opts.env || process.env;
  const captureError = typeof opts.captureError === 'function' ? opts.captureError : noopCapture;

  const trustProxy = parseTrustProxy(
    opts.trustProxy === undefined ? env.TRUST_PROXY : opts.trustProxy
  );
  const webProxySecret = parseWebProxySecret(
    opts.webProxySecret === undefined ? env.WEB_PROXY_SECRET : opts.webProxySecret
  );

  const app = Fastify({
    logger: opts.logger === undefined ? false : opts.logger,
    bodyLimit: BODY_LIMIT_BYTES,
    // The server mints every request id; a client-supplied header is ignored.
    requestIdHeader: false,
    genReqId: () => crypto.randomUUID(),
    // H-04: the router must not undercut the documented parameter bounds.
    // `routerOptions`, not the top-level `maxParamLength`: fastify@5.12 deprecates
    // the top-level spelling (FSTDEP022) and removes it in v6. The bound is
    // DISABLED so a parameter longer than its schema bound is answered by the
    // app's own 422/404, never by a router 414 the contract does not declare.
    // The router guard applies to ordinary parameterized routes as well as regex
    // and multi-parameter routes. Disabling it removes the router-level parameter
    // length bound: route schemas and route guards do the semantic validation (a
    // 200-character slug reaches the schema; a malformed UUID is rejected by the
    // application UUID guard).
    routerOptions: { maxParamLength: Number.MAX_SAFE_INTEGER },
    trustProxy,
    ajv: {
      customOptions: {
        removeAdditional: false,
        coerceTypes: false,
      },
    },
    // A router-level error is raised before a route context exists, so
    // `setErrorHandler` below never sees it. Fastify hands it here, and the
    // `reply.send(error)` fallthrough resolves the CONSTRUCTION-TIME root error handler
    // (`fastify/lib/context.js`), which bypasses this app's handler and therefore its
    // capture too. Only `FST_ERR_BAD_URL` is reachable: the parameter bound above is
    // disabled and no route registers an async constraint, so `FST_ERR_MAX_PARAM_LENGTH`
    // and `FST_ERR_ASYNC_CONSTRAINT` keep their delegation to that fallthrough.
    frameworkErrors(error, request, reply) {
      if (error && error.code === 'FST_ERR_BAD_URL') {
        // Fastify writes the `incoming request` line for this path and then leaves the
        // lifecycle - no completion log, nothing else - so without an event of its own
        // an unparseable-URL flood is invisible. The rejected target is deliberately
        // absent: it is the one piece of client text that failed to decode.
        request.log.warn({
          event: 'request_url_unparseable',
          request_id: request.id,
          method: request.method,
        }, 'request URL could not be parsed');
        return reply
          .header('X-Request-Id', String(request.id))
          .code(400)
          .send({
            error: 'MALFORMED_BODY',
            message: 'Request URL could not be parsed',
          });
      }
      return reply.send(error);
    },
  });

  // Every response carries the request id the server logs. The malformed-URL
  // frameworkErrors path below never reaches this hook, so it sets the header too.
  app.addHook('onRequest', async (request, reply) => {
    reply.header('X-Request-Id', String(request.id));
  });

  // Injected collaborators. `pool` may be null in a unit test; nothing else may.
  app.decorate('repo', opts.repository);
  app.decorate('engine', opts.engine);
  app.decorate('pool', opts.pool === undefined ? null : opts.pool);
  app.decorate('engineVersion', opts.engineVersion || env.ENGINE_VERSION || 'dev');

  // The model this deployment SERVES, or null for the implicit rule.
  //
  // A malformed `SCORING_MODEL_PIN` throws HERE, while the app is being built, so
  // a typo fails the deploy instead of running with an unparseable setting. A
  // well-formed pin is only a SELECTOR: the row's existence and eligibility are
  // checked per request by `repository.selectActiveScoringModel`, which answers
  // `SCORING_MODEL_UNAVAILABLE` rather than falling back to the newest active row
  // (Decision 11: a pin never executes an inactive model).
  app.decorate('scoringModelPin', opts.scoringModelPin === undefined
    ? readModelPin(env)
    : normalizeModelPin(opts.scoringModelPin));

  const origins = parseOrigins(env.ALLOWED_ORIGINS);
  app.register(cors, {
    origin: origins.length > 0 ? origins : false,
    // A browser can only read a NON-simple response header when the server
    // lists it here. Without these two, a cross-origin web client cannot see
    // `Retry-After` (the 429 countdown, V10) or `X-Request-Id` (the support
    // handle on a 500) at all: `fetch` returns them as null, which looks
    // exactly like the API never sending them. `request_id` in the error
    // BODY still works either way; X-Request-Id is the server-generated
    // lifecycle header, so the browser needs it exposed for correlation too.
    exposedHeaders: ['Retry-After', 'X-Request-Id'],
  });
  app.register(rateLimit, {
    global: false,
    keyGenerator: (request) => rateLimitClientKey(request, webProxySecret),
  });
  app.register(swagger, {
    // The rate limiter sends its headers and the onRequest hook sends
    // X-Request-Id on every route, including /v1/health. A route that does not
    // declare them in its own response schema (health.js stays untouched by
    // owner instruction) would otherwise leave them out of the served document
    // while the standalone generator still documents them. Fill only the missing
    // declarations here, using the same header schemas the other routes declare,
    // so the served and standalone documents agree without changing health.js.
    transformObject({ openapiObject }) {
      for (const pathItem of Object.values(openapiObject.paths || {})) {
        for (const operation of Object.values(pathItem || {})) {
          if (!operation || typeof operation !== 'object') continue;
          if (Array.isArray(operation.parameters)) {
            for (const parameter of operation.parameters) {
              if (!parameter || parameter.in !== 'header') continue;
              if (typeof parameter.name !== 'string' || parameter.name.toLowerCase() !== 'if-none-match') continue;
              if (parameter.description === undefined) parameter.description = IF_NONE_MATCH_DESCRIPTION;
              if (parameter.example === undefined) parameter.example = ETAG_EXAMPLE;
            }
          }
          if (!operation.responses) continue;
          for (const [status, response] of Object.entries(operation.responses)) {
            if (!response || typeof response !== 'object') continue;
            const headers = response.headers || (response.headers = {});
            for (const name of ['x-ratelimit-limit', 'x-ratelimit-remaining', 'x-ratelimit-reset']) {
              if (!headers[name]) headers[name] = { schema: { type: 'string' } };
            }
            if (status === '429' && !headers['Retry-After']) {
              headers['Retry-After'] = { schema: { type: 'string' } };
            }
            if (!headers['X-Request-Id']) headers['X-Request-Id'] = { schema: { type: 'string' } };
          }
        }
      }
      return openapiObject;
    },
    openapi: {
      info: {
        title: 'morocco-pc API',
        description: 'Recommendation API over the morocco-pc engine. Prices are indicative.',
        // 1.1.0 (2026-10-14): the response surfaces the persisted pass facts
        // (budget_floor, engine_version, strategy_key) instead of serving two
        // of them as null on GET.
        // 1.2.0 (2026-10-15): product identity - each component carries its
        // persisted `slug`, and `name` is read from
        // COALESCE(product.display_name, product.name), so the `Seed ` prefix
        // no longer reaches a client. Pinned byte-for-byte by
        // apps/api/test/unit/openapi-snapshot.test.js.
        // 1.3.0 (2026-10-16): request dedupe (Platform P1 Sprint 5). A POST
        // whose request identity, catalog version and engine version match an
        // existing committed pass answers 200 with `reused: true` and the
        // ORIGINAL id; every response now also carries the pass's
        // `catalog_version` (Decision 47).
        // 1.4.0 (2026-10-16): GET /v1/presets (Platform P1 Sprint 6 /
        // Decision 48) - the generated landing-page ribbon: the presets of the
        // CURRENT catalog version for one use case and currency, cheapest
        // budget first.
        // 1.5.0 (2026-10-17): the read-only catalog (Platform P2 Sprint 3) -
        // GET /v1/catalog/products (keyset pagination on slug) and
        // GET /v1/catalog/products/:slug. Every price carries its Decision 35
        // provenance class, and the detail carries the derived price_status
        // and the disclaimer.
        // 1.6.0 (2026-10-23): the price history behind one product -
        // GET /v1/catalog/products/:slug/price-history, the observations in
        // ascending order with their provenance, and a summary whose change
        // fields are null until there are two points (Decision 51). No existing
        // field or path changed. Pinned byte-for-byte by
        // contract/openapi-1.14.0.json.
        // 1.7.0 (2026-10-24): input effects (Decision 52) - two ADDITIVE fields,
        // no path or existing field changed: `inputs_applied` on
        // GET /v1/meta/options names the inputs the ACTIVE model reads at all
        // (so a form can stop asking an unread question), and `input_effects`
        // on both recommendation verbs states, per input, whether THIS pass read
        // it in a way that shaped the answer. ADDS, never replaces: a client on
        // 1.6 keeps working, and the web client treats an absent
        // `input_effects` as silence rather than as `[]`.
        // 1.8.0 (2026-10-25): the swap PREVIEW (Decision 55) - ONE new path,
        // GET /v1/recommendations/{id}/builds/{rank}/swap-preview, and no field
        // on any existing response. It is READ-ONLY: the verdict is Engine 3's
        // `evaluateBuildReplacement` over the same pairwise table assembly uses,
        // the price is Stage 1's own carrier, and nothing is persisted. A FAIL
        // verdict is a 200 RESULT; a build that no longer reconstructs from the
        // live catalog is 404 BUILD_NOT_EVALUABLE.
        // 1.9.0 (2026-10-25): product IDENTITY on the catalog list (S24) - TWO
        // ADDITIVE fields per GET /v1/catalog/products row: `id` (the
        // `product.id`) and `variants: [{ id, sku }]` in the engine's own order,
        // `[]` when the product has none. A GPU candidate is variant-keyed
        // (Engine 2B) and `specs` strips `product_variant_id` as identity, so
        // without these the catalogue could name a product by SLUG only: it had
        // no way to address the thing a route prices or swaps, and the swap
        // preview requires the variant for role GPU. No path and no existing
        // field changed.
        // 1.11.0 (2026-12-11): the frontend-readiness fields - no new path, six
        // ADDITIVE response changes: catalog offers gain `store_name`,
        // `product_url` and `seller_name`, the catalog list and detail gain
        // `image_url`, each recommendation build gains `strategy_label` (the
        // French label of the unchanged `strategy_key`), the response gains
        // `not_included`, and presets gain `budget_stops`. Every new property is
        // declared OPTIONAL so a v1.10 client keeps working; the four public
        // reads also serve Cache-Control and a weak ETag, and answer
        // If-None-Match (including '*') with 304 and no body; all four
        // operations declare that 304 and its two headers. The product detail
        // now reads its offers and spec in one parallel round trip, with
        // identical bytes.
        // 1.10.0 (2026-10-26): the swap COMMIT (Decision 56) - ONE new path,
        // POST /v1/recommendations/{id}/builds/{rank}/swap, plus TWO changes to
        // the build object: `swapped` (the committed replacement, or null) and
        // `explanation` widened to NULLABLE. The second is a fix, not a
        // feature: recommendation_result.explanation is a nullable column, and
        // a swapped build genuinely has no engine explanation - the stored text
        // describes the parts it no longer carries. Nothing is edited: a commit
        // APPENDS a derived build, so rank, strategy_key, the dedupe key and the
        // presets keep describing the pass.
        // 1.12.0 (2026-12-11): R-27 option A - GET /v1/presets serves the most
        // recent previous shelf, marked `stale: true`, when the current catalog
        // version has no presets. ONE ADDITIVE response property (`stale`,
        // optional); `catalog_version` now names the shelf actually returned.
        // A stale answer uses a shorter max-age (10s, fresh stays 30s) and its
        // own weak ETag. No new path, no field removed or renamed, and a digest
        // failure still answers 503 CATALOG_VERSION_UNAVAILABLE.
        // 1.13.0 (2026-12-18): H-06 complete contract - the served document now
        // declares the response headers every operation sends (the three
        // x-ratelimit-* headers; Retry-After on 429; Cache-Control: no-store on
        // the swap preview and swap commit), the 400/413/415 client-error
        // responses on the two POSTs, and the If-None-Match request header on
        // the four cacheable GETs. No path or response field changed; every
        // addition is ADDITIVE.
        // 1.14.0 (2026-12-22): the X-Request-Id response header is declared on
        // every declared response. The server has sent a server-generated
        // X-Request-Id header on every response since PR #128; the contract now
        // declares it. No path, status or response field changed; the addition
        // is ADDITIVE.
        version: '1.14.0',
      },
    },
  });

  // Fastify parses `text/plain` into a STRING by default, so a JSON body posted as
  // text/plain reached validation as `must be object`: a 422 that blamed fields the
  // caller had written correctly. Every body this API accepts is JSON, so the parser
  // is removed and the media type is refused with a 415 instead (H-04).
  app.removeContentTypeParser('text/plain');

  app.setErrorHandler((error, request, reply) => {
    if (error && error.validation) {
      return reply.code(422).send({
        error: 'VALIDATION_ERROR',
        message: 'Request validation failed',
        details: validationDetails(error),
      });
    }
    // A body the server could not read at all is the client's error. These are the
    // request-time codes of Fastify's content-type parser (the rest in
    // `fastify/lib/errors.js` are parser-registration errors, not per-request ones);
    // each used to fall through to the generic 500 below, which both blamed the
    // server and filed a monitoring event for a request that was never parseable.
    // Never captured, and logged at `warn`: H-04.
    if (error && error.code === 'FST_ERR_CTP_EMPTY_JSON_BODY') {
      request.log.warn({ err: error }, 'request body was empty');
      return reply.code(400).send({
        error: 'MALFORMED_BODY',
        message: 'Request body must be a JSON object',
      });
    }
    if (error && error.code === 'FST_ERR_CTP_INVALID_JSON_BODY') {
      request.log.warn({ err: error }, 'request body was not valid JSON');
      return reply.code(400).send({
        error: 'MALFORMED_BODY',
        message: 'Request body is not valid JSON',
      });
    }
    if (error && error.code === 'FST_ERR_CTP_INVALID_CONTENT_LENGTH') {
      // Structured on purpose (not `{ err }`): the event name and fields are what
      // the deployment phase can alert on, and the error's own message is a fixed
      // string. Bytes received is not observable here - Fastify compares the
      // received length locally and never attaches it to the error. `route` is always
      // present, and null when the request matched no route of its own: a key that
      // disappears on exactly the un-routed cases cannot be alerted on.
      request.log.warn({
        event: 'request_body_truncated',
        request_id: request.id,
        route: request.routeOptions?.url ?? null,
        method: request.method,
        declared_content_length: request.headers['content-length'],
      }, 'The received request-body length did not match the declared Content-Length.');
      return reply.code(400).send({
        error: 'MALFORMED_BODY',
        message: 'Request body length does not match the Content-Length header',
      });
    }
    if (error && error.code === 'FST_ERR_CTP_INVALID_MEDIA_TYPE') {
      request.log.warn({ err: error }, 'unsupported content-type');
      return reply.code(415).send({
        error: 'UNSUPPORTED_MEDIA_TYPE',
        message: 'Content-Type must be application/json',
      });
    }
    if (error && (error.code === 'FST_ERR_CTP_BODY_TOO_LARGE' || error.statusCode === 413)) {
      return reply.code(413).send({
        error: 'PAYLOAD_TOO_LARGE',
        message: 'Request body exceeds the maximum allowed size',
      });
    }
    if (error && error.code === 'SCORING_MODEL_UNAVAILABLE') {
      return reply.code(503).send({
        error: 'SCORING_MODEL_UNAVAILABLE',
        message: 'No active scoring model is configured',
      });
    }
    if (error && error.code === 'SEARCH_LIMIT_EXCEEDED') {
      return reply.code(503).send(searchLimitExceeded());
    }
    // A plugin (rate limiting) that signals a client error by THROWING an error
    // carrying a 4xx statusCode would otherwise be flattened into a 500 here.
    // Honor the status, but keep the message ours.
    if (error && error.statusCode === 429) {
      // The request id is what lets a client (and the log) correlate the limit
      // that fired; it is the same field a 500 carries, so one parse path covers
      // both. `@fastify/rate-limit` also sends `Retry-After` (seconds), which is
      // the header that tells a caller to wait rather than give up.
      return reply.code(429).send({
        error: 'RATE_LIMITED',
        message: 'Too many requests',
        request_id: String(request.id),
      });
    }
    // Unexpected: log the detail, return a generic body plus the request id.
    // Never echo the error message - it can carry a SQL fragment or a host.
    request.log.error({ err: error }, 'unhandled request error');
    // Capture ONLY the unexpected path, and only the error plus the request id.
    // A monitoring sink must never change what the client receives: a failing
    // capture is logged and swallowed, because the 500 is already the outcome.
    try {
      captureError(error, String(request.id));
    } catch (captureFailure) {
      request.log.warn({ err: captureFailure }, 'error capture failed');
    }
    return reply.code(500).send({
      error: 'INTERNAL_ERROR',
      message: 'Internal server error',
      request_id: String(request.id),
    });
  });

  // An unmatched path AND an unmatched method on a known path both miss the router,
  // and Fastify's default answer is its own shape - `error: 'Not Found'` plus a
  // `statusCode` field no client of this API parses. Same envelope as the
  // route-level 404s, and the requested path is not echoed: a URL can carry a query
  // string that has no business being repeated back (H-04).
  app.setNotFoundHandler((_request, reply) => {
    reply.code(404).send({
      error: 'NOT_FOUND',
      message: 'No route matches that method and path',
    });
  });

  // Registered as a plugin so these routes are added after the plugins above
  // have attached their onRoute hooks (see the header).
  app.register(async (instance) => {
    registerCatalogRoutes(instance);
    registerHealthRoutes(instance);
    registerMetaRoutes(instance);
    registerPresetRoutes(instance);
    registerRecommendationRoutes(instance);
    registerDocsRoutes(instance);
  });

  return app;
}

module.exports = {
  buildApp,
  BODY_LIMIT_BYTES,
  parseOrigins,
  parseTrustProxy,
  parseWebProxySecret,
  validationDetails,
  WEB_PROXY_SECRET_HEADER,
  WEB_PROXY_CLIENT_IP_HEADER,
};
