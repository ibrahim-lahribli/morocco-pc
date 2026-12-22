'use strict';

/**
 * apps/api/scripts/lib/openapi-docs.js - build the standalone OpenAPI
 * documentation for docs/openapi.json.
 *
 * The schemas, paths, status codes and parameters come from the Fastify app's
 * own @fastify/swagger output (`app.swagger()`), so they cannot drift from the
 * routes. This module only ENRICHES that document for documentation purposes:
 * descriptions, operationIds, request/response examples, the cache and
 * rate-limit headers the server actually sends, the standalone docs route, and
 * a route inventory. It never registers schemas on Fastify routes, so runtime
 * validation, response filtering and the served document are unchanged.
 *
 * Every example is fictional and comes from ./openapi-examples.js.
 */

const examples = require('./openapi-examples');
const engine = require('../../src/engine');
const {
  RECOMMENDATION_ID,
  CACHE_CONTROL,
} = examples;

const BODY_LIMIT_BYTES = 10 * 1024;
const SWAP_ROLES = engine.swapPreviewRoles();
const CATALOG_ROLES = engine.catalogRoles();
const ETAG_EXAMPLE = 'W/"0123456789abcdef0123456789abcdef01234567"';

const INFO_DESCRIPTION = `Recommendation API over the morocco-pc engine. Prices are indicative.

## Authentication and transport
- **No authentication.** Every route is public and anonymous; the document declares \`security: []\`. There are no API keys, cookies or auth headers.
- Requests and responses use JSON (\`application/json\`). POST bodies are limited to **${BODY_LIMIT_BYTES} bytes (10 KiB)**; a larger body answers \`413 PAYLOAD_TOO_LARGE\`.
- CORS is disabled by default: no \`Access-Control-Allow-Origin\` header is sent unless the deployment configures \`ALLOWED_ORIGINS\`. When enabled, \`Retry-After\` and \`X-Request-Id\` are exposed. Every response (including errors) carries a server-generated \`X-Request-Id\` header matching the \`request_id\` in the 429/500 JSON body; a client-supplied \`X-Request-Id\` is ignored. Preflight requests are handled by the \`OPTIONS *\` wildcard described in \`x-route-inventory\`.
- **Rate limits** are counted per route (not shared between routes) and keyed by \`request.ip\`: \`POST /v1/recommendations\`, the swap preview and the swap commit allow **30 requests/minute**; every other GET and HEAD, including \`GET /v1/docs/json\`, allows **120 requests/minute**. The key is \`request.ip\`, which reflects \`X-Forwarded-For\` only when \`TRUST_PROXY\` is configured; \`TRUST_PROXY\` is disabled by default, so callers behind a proxy may share one bucket unless the proxy is configured. The default rate-limit store is in-memory and is not shared across separate API instances: each instance counts and enforces its own limit. Every response (including HEAD, 304, errors and docs) carries \`x-ratelimit-limit\`, \`x-ratelimit-remaining\` and \`x-ratelimit-reset\`; a 429 also carries a dynamic \`Retry-After\` equal to the seconds remaining until the current window resets (not a constant 60; 60 is illustrative only).

## Error envelope
Non-2xx JSON responses use one envelope: \`{"error": string, "message": string, "details"?: [{"field": string, "message": string}], "request_id"?: string}\`.
- \`422 VALIDATION_ERROR\` includes \`details\` for schema or vocabulary failures.
- \`404 NOT_FOUND\` (unknown product slug, recommendation id or build rank) has no \`details\`.
- \`404 BUILD_NOT_EVALUABLE\` means the build exists but can no longer be reconstructed from the live catalog.
- \`409 SWAP_ALREADY_COMMITTED\`, \`SWAP_ROLE_ABSENT\` and \`SWAP_NOT_COMMITTABLE\` are swap-commit refusals (nothing is written).
- \`413 PAYLOAD_TOO_LARGE\` (body over 10 KiB), \`429 RATE_LIMITED\` (with \`request_id\`), \`500 INTERNAL_ERROR\` (with \`request_id\`).
- \`503 SCORING_MODEL_UNAVAILABLE\` (no active scoring model or no usable use-case vocabulary) and \`503 CATALOG_VERSION_UNAVAILABLE\` (presets can only fail this way when the catalog digest cannot be computed).
Known framework-level departures are recorded in \`docs/openapi-findings.md\`: an unknown path and some body-parser failures do not use this envelope.

## Currency, units and nulls
- The only currency is **MAD**. All monetary amounts (\`budget_amount\`, \`budget_stops[]\`, \`total_price\`, \`price_used\`, \`from_price\`, \`price\`, \`previous\`, \`next\`, \`delta\`, \`cheapest_total\`, \`cheapest_by_role.*\`, \`builds[].total_price\`, \`budget.total\`, \`latest_price\`, \`min_price\`, \`max_price\`, \`change_amount\`) are **numeric MAD amounts, not cents** (nominally 2 decimals); each \`budget_stops[]\` entry is a budget amount in MAD. \`change_pct\` is a percentage number (e.g. \`-5.72\` means -5.72%). Integer counters are plain integers, not monetary amounts: \`observation_count\` is the number of price-history observations and \`unknown_pairwise_count\` is the number of unknown compatibility pairs.
- \`build_score\` is a 0–100 score (higher is better); \`priority\` is an integer 1–5 (1 price-first, 5 performance-first, 3 neutral/default).
- \`rank\` is 1-based and contiguous in the served order.
- Timestamps (\`generated_at\`, \`observed_at\`, \`committed_at\`) are ISO-8601 UTC strings.
- \`catalog_version\` is a 32-character lowercase hexadecimal digest identifying the catalog state, or \`null\` when not recorded/unavailable. \`null\` always means unknown, absent or not computable — never zero. A missing \`build_score\`, price, arithmetic field or compatibility verdict is \`null\`, never \`0\`.

## Recommendations and ranking
- \`POST /v1/recommendations\` runs one engine pass, or reuses an equivalent committed pass (same scoring model, budget, currency, use case, resolution, priority, catalog_version and engine_version). It returns **201** when this request created a pass with at least one build, **200** for a reused pass (\`reused: true\`, original \`id\`), and **200** for a valid pass that produced zero builds (for example the cheapest floor exceeds the budget, or \`reason: "EMPTY_CANDIDATE_POOL"\`).
- \`GET /v1/recommendations/{id}\` reads the persisted pass; \`reused\` is \`false\` and \`reason\` is \`null\` on GET.
- Builds are returned in rank order (1..N, ascending). Up to three archetypes are selected: \`BALANCED\` (highest \`build_score\` overall), \`PERFORMANCE\` (highest score among builds spending at least 85% of the budget) and \`VALUE\` (best \`build_score\` per MAD). \`priority\` orders them: 1–2 \`VALUE, PERFORMANCE, BALANCED\`; 3 (or omitted) \`BALANCED, PERFORMANCE, VALUE\`; 4–5 \`PERFORMANCE, BALANCED, VALUE\`. A scoring model may opt into use-case \`archetype_objectives\` ordering when priority is neutral.
- \`compatibility_status\` is closed to \`PASS\`, \`FAIL\`, \`UNKNOWN\`; \`UNKNOWN\` is a distinct third state and is never reported as \`PASS\` or \`FAIL\`. A swap preview's verdict aggregates pairs with FAIL beating UNKNOWN beating PASS.
- \`explanation\` is the engine's text for the original build, or \`null\` for a build modified by a committed swap (the old text described parts it no longer carries). A swapped build carries \`swapped: {role, committed_at, engine_version}\` and \`price_status\` derived from its current components.
- \`input_effects\` always has three entries in order \`use_case\`, \`resolution\`, \`priority\`. \`effect\` is \`APPLIED\`, \`NO_EFFECT\` or \`UNKNOWN\`; \`reason\` is a diagnostic code from the writer vocabulary (\`USE_CASE_PROFILE\`, \`GPU_POLICY_ONLY\`, \`VRAM_FLOOR\`, \`GPU_TARGET_SCALED\`, \`NEUTRAL_MULTIPLIER\`, \`NO_GPU_TARGET\`, \`NO_RESOLUTION_POLICY\`, \`STRATEGY_ORDER\`, \`DEFAULT_ORDER\`, \`NO_BUILDS\`, \`NOT_PROVIDED\`, \`NOT_RECORDED\`, \`UNRECOGNISED_VALUE\`). \`not_included\` names what \`total_price\` excludes (Windows, assembly, delivery, screen, keyboard/mouse).

## Catalog, price history and presets
- Catalog prices and \`offer_class\` carry provenance: \`VERIFIED\` or \`SEED_UNVERIFIED\`. \`price_status\` is \`verified\` only when offers exist and every offer is VERIFIED, \`indicative\` otherwise, and \`null\` when there is no eligible offer. List/detail orders VERIFIED offers before SEED_UNVERIFIED, then cheapest price, then offer id. Product detail \`specs\` is an open object of spec-table columns (identity columns stripped).
- The catalog list is keyset-paginated by \`slug\` ascending; \`next_cursor\` is the last slug served and \`null\` on the last page. Unpriced products remain listed with \`has_offer: false\`, \`from_price: null\`.
- Price history serves one point per observation moment (the cheapest price at that moment), oldest first, capped at the 366 newest moments. \`latest_price\`, \`min_price\` and \`max_price\` need at least one point; \`change_amount\` and \`change_pct\` are \`null\` until there are at least two distinct moments. History is not pruned by today's offer eligibility.
- Presets are pointers to persisted recommendations for the current catalog version, cheapest budget first. When the current version has no shelf, the most recent previous shelf for the same filters is served with \`stale: true\` and \`catalog_version\` naming that previous shelf; an absent shelf is a 200 with \`presets: []\`.

## Caching
- The four public reads (catalog list, product detail, price history, presets) serve a weak ETag (\`W/"<sha1>"\`) and \`Cache-Control: public, max-age=30, stale-while-revalidate=120\` (a stale presets shelf uses \`max-age=10\`). Send the ETag in \`If-None-Match\` (including \`*\`) on GET or HEAD to receive \`304 Not Modified\` with no body.
- Swap preview and swap commit are never cached (\`Cache-Control: no-store\`). Errors are never cached.
- Every GET route also has a Fastify-synthesized HEAD operation on the same path: it accepts the same parameters, returns the same status codes and headers and never includes a response body.

## Schemas and examples
The request and response schemas are generated from the Fastify route schemas, with numeric \`exclusiveMinimum\`/\`exclusiveMaximum\` normalized to the OpenAPI 3.0.3 boolean form (\`minimum\` + \`exclusiveMinimum: true\`) in this standalone document only. All examples are **fictional** and illustrative only (identifiers, names, stores, prices and timestamps are invented; URLs use the reserved \`.invalid\` TLD). The standalone document includes \`GET /v1/docs/json\` and its HEAD operation, which the served document hides from itself.`;

const TAGS = [
  { name: 'catalog', description: 'Read-only product catalog and price history.' },
  { name: 'ops', description: 'Health and liveness.' },
  { name: 'meta', description: 'Option vocabularies accepted by the API.' },
  { name: 'presets', description: 'Generated landing-page preset shelves.' },
  { name: 'recommendations', description: 'Create, read and swap recommendation builds.' },
  { name: 'docs', description: 'OpenAPI document endpoint.' },
];

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function toOpenApiPath(url) {
  return url.replace(/:([A-Za-z0-9_]+)/g, '{$1}');
}

function rateLimitHeaders(max, remainingExample) {
  return {
    'x-ratelimit-limit': {
      description: 'Request quota for this route in the current time window, keyed by request.ip (TRUST_PROXY changes how request.ip is derived; the default in-memory store is per API instance).',
      schema: { type: 'string' },
      example: String(max),
    },
    'x-ratelimit-remaining': {
      description: 'Requests remaining in the current window for this request.ip bucket on this route.',
      schema: { type: 'string' },
      example: String(remainingExample),
    },
    'x-ratelimit-reset': {
      description: 'Seconds until the current rate-limit window resets. The value is dynamic per response; 60 is illustrative.',
      schema: { type: 'string' },
      example: '60',
    },
  };
}

function errorExamplesFor(code) {
  if (code === '400') {
    return [['malformedBody', 'Malformed or empty JSON request body', examples.errorMalformedBody]];
  }
  if (code === '413') {
    return [['payloadTooLarge', 'Request body exceeds the 10 KiB limit', examples.errorPayloadTooLarge]];
  }
  if (code === '415') {
    return [['unsupportedMediaType', 'Absent or unsupported Content-Type', examples.errorUnsupportedMediaType]];
  }
  if (code === '429') {
    return [['rateLimited', 'Rate limit exceeded for this route', examples.errorRateLimited]];
  }
  if (code === '500') {
    return [['internalError', 'Unexpected server error', examples.errorInternal]];
  }
  return null;
}

function mapExamples(specs) {
  const mapped = {};
  for (const spec of specs) {
    const item = { summary: spec[1], value: spec[2] };
    if (spec[3]) item.description = spec[3];
    mapped[spec[0]] = item;
  }
  return mapped;
}

function addResponseExamples(response, specs) {
  const content = response.content && response.content['application/json'];
  if (!content) return;
  if (!Array.isArray(specs) || specs.length === 0) {
    throw new Error('every JSON response must declare at least one example');
  }
  content.examples = mapExamples(specs);
}

function decorateResponseHeaders(response, code, rateLimit, extraHeaders, cacheHeaders) {
  response.headers = Object.assign({}, response.headers || {});
  if (response.headers.ETag) {
    response.headers.ETag = Object.assign({}, response.headers.ETag, {
      description: 'Weak ETag of the JSON value: W/"<40-hex sha1>". Send it in If-None-Match to receive 304 with no body.',
      example: ETAG_EXAMPLE,
    });
  }
  if (response.headers['Cache-Control']) {
    response.headers['Cache-Control'] = Object.assign({}, response.headers['Cache-Control'], {
      description: cacheHeaders || ('public, max-age=30, stale-while-revalidate=120 (stale presets shelf uses max-age=10)'),
      example: cacheHeaders === undefined ? CACHE_CONTROL : undefined,
    });
    if (response.headers['Cache-Control'].example === undefined) {
      delete response.headers['Cache-Control'].example;
    }
  }
  if (extraHeaders) {
    for (const [name, spec] of Object.entries(extraHeaders)) {
      response.headers[name] = clone(spec);
    }
  }
  Object.assign(response.headers, rateLimitHeaders(
    rateLimit.max,
    code === '429' ? 0 : Math.max(0, rateLimit.max - 1)
  ));
  if (code === '429') {
    response.headers['Retry-After'] = {
      description: 'Dynamic: seconds remaining until the current rate-limit window resets. Not a constant; 60 is illustrative only.',
      schema: { type: 'string' },
      example: '60',
    };
  }
  response.headers['X-Request-Id'] = {
    description: 'Server-generated request id (a UUID at runtime), identical to the request id in the server logs and (on 429/500) to the body request_id. A client-supplied X-Request-Id is ignored.',
    schema: { type: 'string' },
    example: examples.FICTIONAL_REQUEST_ID,
  };
}

function decorateParameters(operation, parameterMeta) {
  if (!Array.isArray(operation.parameters)) return;
  for (const parameter of operation.parameters) {
    const spec = parameterMeta[parameter.name];
    if (!spec) {
      throw new Error('missing parameter documentation for ' + parameter.name);
    }
    parameter.description = spec.description;
    if (spec.example !== undefined) parameter.example = spec.example;
  }
}

function addIfNoneMatch(operation) {
  if (!Array.isArray(operation.parameters)) operation.parameters = [];
  if (operation.parameters.some((parameter) => (
    parameter.in === 'header' && parameter.name.toLowerCase() === 'if-none-match'
  ))) {
    return;
  }
  operation.parameters.push({
    name: 'If-None-Match',
    in: 'header',
    required: false,
    description: 'Conditional GET or HEAD: send the weak ETag previously served (or "*") to receive 304 Not Modified with no body when the representation is unchanged.',
    schema: { type: 'string' },
    example: ETAG_EXAMPLE,
  });
}

function decorateRequestBody(operation, meta) {
  const body = operation.requestBody;
  if (!body || !body.content || !body.content['application/json']) {
    throw new Error('request body metadata requires a JSON requestBody');
  }
  const content = body.content['application/json'];
  if (meta.description) body.description = meta.description;
  if (!meta.examples || Object.keys(meta.examples).length === 0) {
    throw new Error('request body must declare examples');
  }
  content.examples = {};
  for (const [name, entry] of Object.entries(meta.examples)) {
    const item = { summary: entry.summary, value: clone(entry.value) };
    if (entry.description) item.description = entry.description;
    content.examples[name] = item;
  }
  if (meta.invalidExamples) {
    body['x-invalid-request-examples'] = clone(meta.invalidExamples);
  }
}

function addPayloadTooLarge(operation) {
  if (operation.responses['413']) return;
  const template = operation.responses['422'] || operation.responses['500'];
  if (!template || !template.content || !template.content['application/json']) {
    throw new Error('cannot synthesize 413 without an error envelope template');
  }
  operation.responses['413'] = {
    description: 'Request body exceeds the 10 KiB limit (PAYLOAD_TOO_LARGE).',
    content: {
      'application/json': { schema: clone(template.content['application/json'].schema) },
    },
  };
}

function decorateOperation(operation, meta, route) {
  operation.operationId = meta.operationId;
  operation.description = meta.description;
  const rateLimit = route && route.config && route.config.rateLimit;
  if (!rateLimit || typeof rateLimit.max !== 'number') {
    throw new Error('missing rate limit for ' + meta.operationId);
  }
  if (meta.add413) addPayloadTooLarge(operation);
  if (meta.requestBody) decorateRequestBody(operation, meta.requestBody);
  decorateParameters(operation, meta.parameters || {});
  if (meta.ifNoneMatch) addIfNoneMatch(operation);

  for (const [code, response] of Object.entries(operation.responses)) {
    const spec = (meta.responses && meta.responses[code]) || {};
    if (!spec.description) {
      throw new Error('missing response description for ' + meta.operationId + ' ' + code);
    }
    response.description = spec.description;
    const exampleSpecs = spec.examples || errorExamplesFor(code);
    if (response.content && response.content['application/json']) {
      addResponseExamples(response, exampleSpecs);
    }
    decorateResponseHeaders(response, code, rateLimit, spec.headers, spec.cacheHeaders);
  }
}

const RECOMMENDATION_ID_PARAM = {
  description: 'Recommendation UUID (8-4-4-4-12 hex). Malformed or unknown id -> 404 NOT_FOUND.',
  example: RECOMMENDATION_ID,
};
const RANK_PARAM = {
  description: '1-based build rank as a positive integer string. Malformed (0, negative, fractional, non-numeric) -> 422; unknown rank -> 404.',
  example: '1',
};
const SLUG_PARAM = {
  description: 'Product slug (1–200 characters). An unknown or malformed slug answers 404 NOT_FOUND.',
  example: 'fictional-cpu-8-core',
};
const IF_NONE_MATCH_PARAM = {
  description: 'Conditional GET or HEAD: send the weak ETag previously served (or "*") to receive 304 Not Modified with no body when the representation is unchanged.',
  example: ETAG_EXAMPLE,
};
const SWAP_ROLE_DESCRIPTION = 'Role to replace. Must be one of the swap assembly roles: ' + SWAP_ROLES.join(', ') + '. Any other value -> 422.';
const SWAP_PRODUCT_ID_DESCRIPTION = 'UUID of the replacement product. A non-UUID value -> 422.';
const SWAP_VARIANT_DESCRIPTION = 'UUID of the replacement variant. Required when role is GPU (GPU candidates are variant-keyed); refused with 422 for every other role.';

const OPERATION_META = {
  'GET /v1/catalog/products': {
    operationId: 'getCatalogProducts',
    description: 'Paginated list of ACTIVE catalog products, ordered by slug ascending with keyset pagination. Each row carries its product id, slug, display name, derived category, the selected eligible offer price in MAD (VERIFIED offers precede SEED_UNVERIFIED, then price, then offer id) or null when unpriced, its variants ordered by id, and an optional image_url. Cached with a weak ETag; send If-None-Match to receive 304 with no body.',
    ifNoneMatch: true,
    parameters: {
      role: {
        description: 'Optional component role filter. Must be one of: ' + CATALOG_ROLES.join(', ') + ' (unknown -> 422 listing the accepted roles).',
        example: 'CPU',
      },
      limit: {
        description: 'Page size as a decimal integer string, 1–100 (default 20). Non-digit, non-integer or out-of-range -> 422.',
        example: '20',
      },
      cursor: {
        description: 'Keyset cursor: the last slug served on the previous page (1–200 chars). Omit for the first page; the previous page\'s next_cursor resumes exactly after it.',
        example: 'fictional-gpu-12gb',
      },
      'if-none-match': IF_NONE_MATCH_PARAM,
    },
    responses: {
      '200': {
        description: 'A page of ACTIVE products (possibly empty). next_cursor is the last slug served when more rows exist, otherwise null.',
        examples: [
          ['firstPage', 'A page with more results', examples.catalogListPage],
          ['lastPage', 'Final page: next_cursor is null and an unpriced product is still listed', examples.catalogListLastPage],
        ],
      },
      '304': { description: 'Not Modified: If-None-Match matched the current weak ETag; no response body.' },
      '422': {
        description: 'Validation failed: invalid query schema, limit outside 1..100, or role outside the catalog role vocabulary (VALIDATION_ERROR with details).',
        examples: [
          ['limitOutOfRange', 'limit outside 1..100', examples.errorValidationLimit],
          ['unknownRole', 'role outside the catalog role vocabulary', examples.errorValidationCatalogRole],
        ],
      },
      '429': { description: 'Rate limit exceeded for this route and request.ip key (RATE_LIMITED).' },
      '500': { description: 'Unexpected server error (INTERNAL_ERROR).' },
    },
  },
  'GET /v1/catalog/products/{slug}': {
    operationId: 'getCatalogProduct',
    description: 'One ACTIVE catalog product by slug. specs is an open object containing the category\'s spec columns (identity columns stripped); offers lists every eligible MAD offer ordered VERIFIED first, then cheapest, then offer id; price_status is verified only when offers exist and all are VERIFIED, indicative otherwise, and null when there are no offers. Cached with a weak ETag; send If-None-Match for 304.',
    ifNoneMatch: true,
    parameters: { slug: SLUG_PARAM, 'if-none-match': IF_NONE_MATCH_PARAM },
    responses: {
      '200': {
        description: 'The product detail with specs, offers, derived price_status and the French disclaimer.',
        examples: [
          ['withOffers', 'Product with two indicative seed offers', examples.catalogDetail],
          ['withoutOffer', 'Product with no eligible offer: price_status is null', examples.catalogDetailNoOffer],
        ],
      },
      '304': { description: 'Not Modified: If-None-Match matched the current weak ETag; no response body.' },
      '404': {
        description: 'No ACTIVE catalog product with that slug (malformed slugs included).',
        examples: [['unknownSlug', 'Slug not found', examples.errorNotFoundProduct]],
      },
      '422': {
        description: 'The slug path parameter failed validation (VALIDATION_ERROR with details).',
        examples: [['slugTooLong', 'slug exceeds 200 characters', examples.errorValidationSlug]],
      },
      '429': { description: 'Rate limit exceeded for this route and request.ip key (RATE_LIMITED).' },
      '500': { description: 'Unexpected server error (INTERNAL_ERROR).' },
    },
  },
  'GET /v1/catalog/products/{slug}/price-history': {
    operationId: 'getCatalogProductPriceHistory',
    description: 'Price observation series for one ACTIVE product in MAD, oldest first. One point per observation moment at that moment\'s cheapest price; the 366 newest observation moments are considered and collapsed. latest_price, min_price and max_price need at least one point; change_amount and change_pct are null until at least two distinct moments exist. History is not filtered by current offer eligibility. Cached with a weak ETag; send If-None-Match for 304.',
    ifNoneMatch: true,
    parameters: { slug: SLUG_PARAM, 'if-none-match': IF_NONE_MATCH_PARAM },
    responses: {
      '200': {
        description: 'The observation points (oldest first) and price summary; an empty series returns points: [] and null summary values.',
        examples: [
          ['trend', 'Two observation moments with a -200 MAD change', examples.priceHistoryTrend],
          ['singlePoint', 'One moment: change fields are null, not zero', examples.priceHistorySingle],
          ['empty', 'No observations: empty points and null summary', examples.priceHistoryEmpty],
        ],
      },
      '304': { description: 'Not Modified: If-None-Match matched the current weak ETag; no response body.' },
      '404': {
        description: 'No ACTIVE catalog product with that slug.',
        examples: [['unknownSlug', 'Slug not found', examples.errorNotFoundProduct]],
      },
      '422': {
        description: 'The slug path parameter failed validation (VALIDATION_ERROR with details).',
        examples: [['slugTooLong', 'slug exceeds 200 characters', examples.errorValidationSlug]],
      },
      '429': { description: 'Rate limit exceeded for this route and request.ip key (RATE_LIMITED).' },
      '500': { description: 'Unexpected server error (INTERNAL_ERROR).' },
    },
  },
  'GET /v1/health': {
    operationId: 'getHealth',
    description: 'Liveness plus database reachability. Always answers HTTP 200 when the process can answer; inspect body.db ("ok" or "down") instead of the status code. status is always "ok"; engine_version names the answering deploy.',
    parameters: {},
    responses: {
      '200': {
        description: 'Process alive. Inspect db for database reachability (a database outage still returns 200 with db: "down").',
        examples: [
          ['dbOk', 'Service and database reachable', examples.healthOk],
          ['dbDown', 'Service alive but database unreachable', examples.healthDbDown],
        ],
      },
      '429': { description: 'Rate limit exceeded for this route and request.ip key (RATE_LIMITED).' },
      '500': { description: 'Unexpected server error (INTERNAL_ERROR).' },
    },
  },
  'GET /v1/meta/options': {
    operationId: 'getMetaOptions',
    description: 'Option lists a client renders before POSTing: use_cases (derived from the active scoring model), currencies (MAD), resolutions, priorities and inputs_applied (which inputs the active model reads at all, in order use_case, resolution, priority). Returns 503 when there is no active model or its configuration yields no usable use-case vocabulary.',
    parameters: {},
    responses: {
      '200': {
        description: 'Accepted option lists and inputs_applied.',
        examples: [['options', 'Option vocabulary for the active model', examples.metaOptions]],
      },
      '429': { description: 'Rate limit exceeded for this route and request.ip key (RATE_LIMITED).' },
      '500': { description: 'Unexpected server error (INTERNAL_ERROR).' },
      '503': {
        description: 'No active scoring model or no usable use-case vocabulary (SCORING_MODEL_UNAVAILABLE).',
        examples: [['scoringUnavailable', 'No active scoring model', examples.errorScoringUnavailable]],
      },
    },
  },
  'GET /v1/presets': {
    operationId: 'getPresets',
    description: 'Landing-page presets for one use_case and currency from the current catalog version, cheapest budget first, with budget_stops ascending. If the current version has no shelf, the most recent previous shelf for the same filters is returned with stale: true and catalog_version naming that shelf; if none exists, 200 with presets: [] and stale: false. Cached with a weak ETag; fresh and stale shelves have different ETags and max-age values.',
    ifNoneMatch: true,
    parameters: {
      use_case: {
        description: 'Required use case. Must be declared by the active scoring model (for example GAMING or WORKSTATION); an unknown value -> 422.',
        example: 'GAMING',
      },
      currency: {
        description: 'Required 3-character currency code. Only MAD is accepted today; any other value -> 422.',
        example: 'MAD',
      },
      'if-none-match': IF_NONE_MATCH_PARAM,
    },
    responses: {
      '200': {
        description: 'The current shelf, a stale fallback shelf (stale: true), or an empty shelf (presets: []); catalog_version identifies the shelf actually returned.',
        cacheHeaders: 'Fresh shelf: public, max-age=30, stale-while-revalidate=120. Stale shelf: public, max-age=10, stale-while-revalidate=120.',
        examples: [
          ['fresh', 'Current catalog version shelf', examples.presetsFresh],
          ['stale', 'Previous catalog version shelf served with stale: true', examples.presetsStale],
          ['empty', 'No shelf exists for these filters', examples.presetsEmpty],
        ],
      },
      '304': { description: 'Not Modified: If-None-Match matched the current weak ETag; no response body.' },
      '422': {
        description: 'Missing/invalid query schema or a use_case/currency outside the advertised vocabulary (VALIDATION_ERROR with details).',
        examples: [
          ['unknownUseCase', 'use_case not declared by the active model', examples.errorValidationUseCase],
          ['unknownCurrency', 'currency outside the MAD allow-list', examples.errorValidationCurrency],
        ],
      },
      '429': { description: 'Rate limit exceeded for this route and request.ip key (RATE_LIMITED).' },
      '500': { description: 'Unexpected server error (INTERNAL_ERROR).' },
      '503': {
        description: 'No active scoring model / usable vocabulary (SCORING_MODEL_UNAVAILABLE), or the catalog version digest could not be computed (CATALOG_VERSION_UNAVAILABLE).',
        examples: [
          ['scoringUnavailable', 'No active scoring model or no usable vocabulary', examples.errorScoringUnavailable],
          ['catalogVersionUnavailable', 'Catalog digest could not be computed', examples.errorCatalogVersionUnavailable],
        ],
      },
    },
  },
  'POST /v1/recommendations': {
    operationId: 'createRecommendation',
    description: 'Create a recommendation (one full engine pass) or reuse an equivalent committed pass. Dedupe key: scoring model, budget_amount, currency, use_case, resolution, priority, catalog_version and engine_version. Returns 201 when this request created a pass with at least one build; 200 when it reused an existing pass (reused: true, original id) or when the pass is valid but produced zero builds (for example budget below the cheapest floor, or reason "EMPTY_CANDIDATE_POOL"). Body limit is 10 KiB. Rate limit 30/min.',
    add413: true,
    requestBody: {
      description: 'Recommendation inputs. Unknown fields are rejected; budget_amount must be a JSON number (numeric strings are not coerced).',
      examples: {
        gaming1440p: {
          summary: 'Gaming build, 25000 MAD, 1440p, performance-first',
          value: examples.createRecommendationBodyGaming,
        },
        minimalWorkstation: {
          summary: 'Minimal body: budget_amount, currency and use_case only',
          value: examples.createRecommendationBodyMinimal,
        },
        validNoBuild: {
          summary: 'Valid request that produces zero builds (budget below the cheapest floor)',
          description: 'Produces the 200 response example noBuild: budget_amount 3000 is below cheapest_total 7293.',
          value: examples.createRecommendationBodyNoBuild,
        },
      },
      invalidExamples: {
        invalidBudget: {
          summary: 'budget_amount 0 is rejected by the request schema (exclusiveMinimum 0)',
          kind: 'schema',
          requestBody: { budget_amount: 0, currency: 'MAD', use_case: 'GAMING' },
          expectedStatus: 422,
          expectedResponse: examples.errorValidationBudget,
        },
        unknownCurrency: {
          summary: 'currency EUR passes shape validation but is outside the MAD allow-list',
          kind: 'vocabulary',
          requestBody: { budget_amount: 12000, currency: 'EUR', use_case: 'GAMING' },
          expectedStatus: 422,
          expectedResponse: examples.errorValidationCurrency,
        },
        unknownUseCase: {
          summary: 'use_case not declared by the active scoring model',
          kind: 'vocabulary',
          requestBody: { budget_amount: 12000, currency: 'MAD', use_case: examples.UNLISTED_USE_CASE },
          expectedStatus: 422,
          expectedResponse: examples.errorValidationUseCase,
        },
      },
    },
    parameters: {},
    responses: {
      '200': {
        description: 'Reused existing pass (reused: true, original id) or a valid zero-build pass.',
        examples: [
          ['reused', 'Equivalent committed pass reused', examples.recommendationReused],
          ['noBuild', 'Valid pass that produced no builds', examples.recommendationNoBuild, 'Produced by the validNoBuild request example: budget_amount 3000, currency MAD, use_case GAMING.'],
        ],
      },
      '201': {
        description: 'A new pass was created and produced at least one build.',
        examples: [['created', 'Newly created pass with two builds', examples.recommendationCreated]],
      },
      '400': { description: 'Request body is malformed, empty, or does not match its declared length (MALFORMED_BODY).' },
      '413': { description: 'Request body exceeds the 10 KiB limit (PAYLOAD_TOO_LARGE).' },
      '415': { description: 'Content-Type is absent or not application/json (UNSUPPORTED_MEDIA_TYPE).' },
      '422': {
        description: 'Request validation or vocabulary check failed (VALIDATION_ERROR with details).',
        examples: [
          ['invalidBudget', 'budget_amount must be > 0', examples.errorValidationBudget],
          ['unknownCurrency', 'currency must be MAD', examples.errorValidationCurrency],
          ['unknownUseCase', 'use_case must be declared by the active model', examples.errorValidationUseCase],
        ],
      },
      '429': { description: 'Rate limit exceeded for this route and request.ip key (RATE_LIMITED).' },
      '500': { description: 'Unexpected server error (INTERNAL_ERROR).' },
      '503': {
        description: 'No active scoring model or no usable use-case vocabulary (SCORING_MODEL_UNAVAILABLE).',
        examples: [['scoringUnavailable', 'No active scoring model', examples.errorScoringUnavailable]],
      },
    },
  },
  'GET /v1/recommendations/{id}': {
    operationId: 'getRecommendation',
    description: 'Read a persisted recommendation by UUID. Returns the persisted pass with effective builds in rank order; a build modified by a committed swap is served in place with swapped set and explanation null. reused is always false and reason is always null on GET. Malformed or unknown id -> 404.',
    parameters: { id: RECOMMENDATION_ID_PARAM },
    responses: {
      '200': {
        description: 'The persisted recommendation with effective builds in rank order.',
        examples: [
          ['swappedBuild', 'Persisted pass whose rank 2 carries a committed CPU swap (explanation null)', examples.recommendationGet],
          ['noBuild', 'Persisted valid pass with zero builds', examples.recommendationNoBuild],
        ],
      },
      '404': {
        description: 'No recommendation with that id (including a malformed UUID).',
        examples: [['unknownId', 'Recommendation not found', examples.errorNotFoundRecommendation]],
      },
      '429': { description: 'Rate limit exceeded for this route and request.ip key (RATE_LIMITED).' },
      '500': { description: 'Unexpected server error (INTERNAL_ERROR).' },
    },
  },
  'GET /v1/recommendations/{id}/builds/{rank}/swap-preview': {
    operationId: 'previewSwap',
    description: 'Read-only hypothetical swap preview for one role of a persisted build, evaluated against the live catalog. 200 is the result door and includes PASS, UNKNOWN and FAIL verdicts; a FAIL verdict is not an error. compatibility.status aggregates pairs with FAIL beating UNKNOWN beating PASS; UNKNOWN is a distinct state. price/budget arithmetic fields are null, never 0, when an operand is unknown. Persists nothing and serves Cache-Control: no-store. Rate limit 30/min.',
    parameters: {
      id: RECOMMENDATION_ID_PARAM,
      rank: RANK_PARAM,
      role: { description: SWAP_ROLE_DESCRIPTION, example: 'CPU' },
      product_id: { description: SWAP_PRODUCT_ID_DESCRIPTION, example: examples.ALT_CPU_PRODUCT_ID },
      product_variant_id: { description: SWAP_VARIANT_DESCRIPTION, example: examples.GPU_VARIANT_ID },
    },
    responses: {
      '200': {
        description: 'Swap verdict (PASS, UNKNOWN or FAIL) with price and budget arithmetic. Cache-Control: no-store.',
        headers: {
          'Cache-Control': {
            description: 'no-store: the verdict is a function of the live catalog and the persisted build and is never cached.',
            schema: { type: 'string' },
            example: 'no-store',
          },
        },
        examples: [
          ['pass', 'Compatible replacement: PASS with price and budget delta', examples.swapPreviewPass],
          ['unknown', 'Missing compatibility evidence: UNKNOWN is reported as its own state', examples.swapPreviewUnknown],
          ['failIncompatible', 'Compatible refusal: FAIL with a rule reason', examples.swapPreviewFailIncompatible],
          ['failIneligible', 'Candidate has no eligible offer: FAIL with null price arithmetic', examples.swapPreviewFailIneligible],
        ],
      },
      '404': {
        description: 'No build at that rank (NOT_FOUND), or the build can no longer be reconstructed from the live catalog (BUILD_NOT_EVALUABLE).',
        examples: [
          ['buildNotFound', 'No build at that rank', examples.errorNotFoundBuild],
          ['buildNotEvaluable', 'Persisted pick is no longer a candidate', examples.errorBuildNotEvaluable],
        ],
      },
      '422': {
        description: 'Schema/vocabulary validation failed: malformed rank, role outside the swap role list, non-UUID product/variant, missing GPU variant, or variant supplied for a non-GPU role (VALIDATION_ERROR with details).',
        examples: [
          ['invalidRank', 'rank must be a positive integer', examples.errorValidationRank],
          ['unknownRole', 'role outside the swap role vocabulary', examples.errorValidationRole],
          ['malformedProductId', 'product_id must be a uuid', examples.errorValidationProductId],
          ['missingGpuVariant', 'GPU swap requires product_variant_id', examples.errorValidationGpuVariant],
          ['unexpectedVariant', 'product_variant_id is only accepted for role GPU', examples.errorValidationVariantOnlyGpu],
        ],
      },
      '429': { description: 'Rate limit exceeded for this route and request.ip key (RATE_LIMITED).' },
      '500': { description: 'Unexpected server error (INTERNAL_ERROR).' },
    },
  },
  'POST /v1/recommendations/{id}/builds/{rank}/swap': {
    operationId: 'commitSwap',
    description: 'Commit one component swap: appends a derived build (never edits pass rows) and returns 201 with the persisted whole-build compatibility verdict, price/budget arithmetic and the non-null swapped link. One committed swap per build. 404 for an unknown build or BUILD_NOT_EVALUABLE; 409 SWAP_ALREADY_COMMITTED / SWAP_ROLE_ABSENT / SWAP_NOT_COMMITTABLE; 422 for schema/vocabulary errors. Body limit 10 KiB; Cache-Control: no-store; rate limit 30/min.',
    add413: true,
    parameters: {
      id: RECOMMENDATION_ID_PARAM,
      rank: RANK_PARAM,
    },
    requestBody: {
      description: 'Swap target: role, replacement product UUID, and product_variant_id for role GPU (refused for other roles).',
      examples: {
        cpuSwap: { summary: 'Replace the CPU with a non-variant product', value: examples.swapCommitBodyCpu },
        gpuSwap: { summary: 'Replace the GPU with a variant-keyed product', value: examples.swapCommitBodyGpu },
      },
      invalidExamples: {
        unknownRole: {
          summary: 'role outside the swap assembly role list',
          kind: 'vocabulary',
          requestBody: { role: 'SSD_SECONDARY', product_id: examples.CPU_PRODUCT_ID },
          expectedStatus: 422,
          expectedResponse: examples.errorValidationRole,
        },
        missingGpuVariant: {
          summary: 'GPU swap without product_variant_id',
          kind: 'vocabulary',
          requestBody: { role: 'GPU', product_id: examples.GPU_PRODUCT_ID },
          expectedStatus: 422,
          expectedResponse: examples.errorValidationGpuVariant,
        },
        unexpectedVariant: {
          summary: 'product_variant_id supplied for a non-GPU role',
          kind: 'vocabulary',
          requestBody: {
            role: 'CPU',
            product_id: examples.ALT_CPU_PRODUCT_ID,
            product_variant_id: examples.ALT_GPU_VARIANT_ID,
          },
          expectedStatus: 422,
          expectedResponse: examples.errorValidationVariantOnlyGpu,
        },
        malformedProductId: {
          summary: 'product_id is not a UUID',
          kind: 'vocabulary',
          requestBody: { role: 'CPU', product_id: 'not-a-uuid' },
          expectedStatus: 422,
          expectedResponse: examples.errorValidationProductId,
        },
      },
    },
    responses: {
      '201': {
        description: 'Swap committed and a derived build appended. compatibility is the persisted whole-build verdict and swapped is non-null. Cache-Control: no-store.',
        headers: {
          'Cache-Control': {
            description: 'no-store: the commit response is never cached.',
            schema: { type: 'string' },
            example: 'no-store',
          },
        },
        examples: [['committed', 'Committed PASS swap appended', examples.swapCommitCreated]],
      },
      '404': {
        description: 'No build at that rank (NOT_FOUND), or the build can no longer be reconstructed from the live catalog (BUILD_NOT_EVALUABLE).',
        examples: [
          ['buildNotFound', 'No build at that rank', examples.errorNotFoundBuild],
          ['buildNotEvaluable', 'Persisted pick is no longer a candidate', examples.errorBuildNotEvaluable],
        ],
      },
      '409': {
        description: 'Swap refused without writing: SWAP_ALREADY_COMMITTED, SWAP_ROLE_ABSENT, or SWAP_NOT_COMMITTABLE (incompatible or ineligible candidate).',
        examples: [
          ['alreadyCommitted', 'Build already carries one committed swap', examples.errorAlreadyCommitted],
          ['roleAbsent', 'Build has no GPU to replace', examples.errorRoleAbsent],
          ['notCommutableIncompatible', 'Replacement would not fit the build', examples.errorNotCommutableFit],
          ['notCommutableIneligible', 'Replacement has no eligible offer', examples.errorNotCommutableIneligible],
        ],
      },
      '400': { description: 'Request body is malformed, empty, or does not match its declared length (MALFORMED_BODY).' },
      '413': { description: 'Request body exceeds the 10 KiB limit (PAYLOAD_TOO_LARGE).' },
      '415': { description: 'Content-Type is absent or not application/json (UNSUPPORTED_MEDIA_TYPE).' },
      '422': {
        description: 'Schema/vocabulary validation failed: malformed rank, role outside the swap role list, non-UUID product/variant, missing GPU variant, or variant supplied for a non-GPU role (VALIDATION_ERROR with details).',
        examples: [
          ['invalidRank', 'rank must be a positive integer', examples.errorValidationRank],
          ['unknownRole', 'role outside the swap role vocabulary', examples.errorValidationRole],
          ['malformedProductId', 'product_id must be a uuid', examples.errorValidationProductId],
          ['missingGpuVariant', 'GPU swap requires product_variant_id', examples.errorValidationGpuVariant],
          ['unexpectedVariant', 'product_variant_id is only accepted for role GPU', examples.errorValidationVariantOnlyGpu],
        ],
      },
      '429': { description: 'Rate limit exceeded for this route and request.ip key (RATE_LIMITED).' },
      '500': { description: 'Unexpected server error (INTERNAL_ERROR).' },
    },
  },
  'GET /v1/docs/json': {
    operationId: 'getOpenApiDocument',
    description: 'OpenAPI 3.0 document for this API as served by GET /v1/docs/json. The served document hides this docs route from itself (schema.hide), while this standalone docs/openapi.json includes it. Rate limit 120/min.',
    parameters: {},
    responses: {
      '200': {
        description: 'The served OpenAPI 3.0.3 document as JSON.',
        examples: [['servedDocument', 'Shape of the served OpenAPI document', examples.openApiDocumentSample]],
      },
      '429': { description: 'Rate limit exceeded for this route and request.ip key (RATE_LIMITED).' },
      '500': { description: 'Unexpected server error (INTERNAL_ERROR).' },
    },
  },
};

function buildRouteInventory(routes) {
  const handlerRoutes = [];
  const headRoutes = [];
  const wildcardRoutes = [];

  for (const route of routes) {
    const method = route.method;
    const url = route.url;
    if (method === 'HEAD') {
      const schema = route.schema || {};
      headRoutes.push({
        method,
        url,
        openapiPath: toOpenApiPath(url),
        synthesizedByFastify: true,
        hiddenFromServedOpenApi: schema.hide === true,
        includedInStandaloneOpenApi: true,
        representedAs: 'head operation on the same Path Item as the GET route',
        responseBody: false,
      });
      continue;
    }
    if (method === 'OPTIONS' && url === '*') {
      wildcardRoutes.push({
        method,
        url,
        openapiPath: null,
        representableAsOpenApiPath: false,
        reason: 'The @fastify/cors preflight wildcard route; not representable as a normal OpenAPI path.',
        conditionalOnCorsConfiguration: true,
        responseSemantics: {
          corsDisabledDefault: 'When ALLOWED_ORIGINS is unset or empty, CORS is disabled and OPTIONS on an API path returns Fastify\'s default 404 JSON: {"message":"Route OPTIONS:<path> not found","error":"Not Found","statusCode":404}. The wildcard is still registered in the route table.',
          corsEnabledPreflight: 'When ALLOWED_ORIGINS includes the request Origin and Access-Control-Request-Method is present, the wildcard answers 204 with no body, Access-Control-Allow-Origin: <origin>, Access-Control-Allow-Methods: GET,HEAD,POST, Access-Control-Expose-Headers: Retry-After, X-Request-Id and Vary: Origin, Access-Control-Request-Headers. A disallowed Origin also receives 204 without Access-Control-Allow-Origin. Matching is path-independent, so even an unknown path receives the preflight answer.',
          corsEnabledInvalidPreflight: 'When CORS is enabled but Origin or Access-Control-Request-Method is missing, the wildcard answers 400 text/plain with body "Invalid Preflight Request".',
        },
      });
      continue;
    }
    const schema = route.schema || {};
    handlerRoutes.push({
      method,
      url,
      openapiPath: toOpenApiPath(url),
      hiddenFromServedOpenApi: schema.hide === true,
      includedInStandaloneOpenApi: true,
      tags: Array.isArray(schema.tags) ? schema.tags.slice() : [],
      rateLimit: route.config && route.config.rateLimit
        ? { max: route.config.rateLimit.max, timeWindow: route.config.rateLimit.timeWindow }
        : null,
    });
  }

  handlerRoutes.sort((a, b) => (
    a.openapiPath === b.openapiPath
      ? a.method.localeCompare(b.method)
      : a.openapiPath.localeCompare(b.openapiPath)
  ));
  headRoutes.sort((a, b) => (
    a.openapiPath === b.openapiPath
      ? a.method.localeCompare(b.method)
      : a.openapiPath.localeCompare(b.openapiPath)
  ));

  const servedOpenApiPaths = handlerRoutes.filter((route) => !route.hiddenFromServedOpenApi).length;
  return {
    source: 'Collected from the Fastify onRoute hook on createTestApp(), after boot and before app.swagger().',
    counts: {
      totalRegisteredRoutes: routes.length,
      handlerRoutes: handlerRoutes.length,
      servedOpenApiPaths,
      standaloneOpenApiPaths: handlerRoutes.length,
      synthesizedHeadRoutes: headRoutes.length,
      headOperationsInStandaloneOpenApi: headRoutes.length,
      wildcardRoutes: wildcardRoutes.length,
    },
    handlerRoutes,
    synthesizedHeadRoutes: headRoutes,
    wildcardRoutes,
    notes: [
      'Fastify synthesizes a HEAD route for every GET route; each is documented in this standalone document as a normal head operation on the same Path Item, with the same parameters, status codes and headers and no response body.',
      'OPTIONS * is the @fastify/cors wildcard route; its conditional CORS behaviour and response semantics are recorded here and it is not representable as a normal OpenAPI path.',
      'GET /v1/docs/json is hidden from the served OpenAPI document (schema.hide=true); this standalone document includes both its GET and HEAD operations.',
    ],
  };
}

function buildHeadOperation(pathKey, getOperation) {
  const responses = {};
  for (const [code, response] of Object.entries(getOperation.responses)) {
    const headResponse = clone(response);
    delete headResponse.content;
    headResponse.description = code === '304'
      ? response.description
      : 'No response body. ' + response.description;
    responses[code] = headResponse;
  }
  const operation = {
    tags: clone(getOperation.tags),
    summary: getOperation.summary + ' (HEAD)',
    operationId: 'head' + getOperation.operationId.charAt(0).toUpperCase() + getOperation.operationId.slice(1),
    description: 'HEAD variant synthesized by Fastify for GET ' + pathKey + '. It accepts the same path, query and header parameters, enforces the same validation and rate limit and returns the same status codes and response headers as GET ' + pathKey + ', but never includes a response body.',
    responses,
  };
  if (Array.isArray(getOperation.parameters) && getOperation.parameters.length > 0) {
    operation.parameters = clone(getOperation.parameters);
  }
  return operation;
}

function normalizeOpenApi30Schema(value) {
  if (Array.isArray(value)) return value.map(normalizeOpenApi30Schema);
  if (value === null || typeof value !== 'object') return value;
  const result = {};
  for (const [key, child] of Object.entries(value)) {
    if (key === 'example' || key === 'examples' || key === 'x-invalid-request-examples' || key === 'x-route-inventory') {
      result[key] = child;
      continue;
    }
    if (key === 'exclusiveMinimum' && typeof child === 'number') {
      result.minimum = child;
      result.exclusiveMinimum = true;
      continue;
    }
    if (key === 'exclusiveMaximum' && typeof child === 'number') {
      result.maximum = child;
      result.exclusiveMaximum = true;
      continue;
    }
    result[key] = normalizeOpenApi30Schema(child);
  }
  return result;
}

function routeLookupKey(method, url) {
  return method.toUpperCase() + ' ' + toOpenApiPath(url);
}

function buildDocsOperation(document, route) {
  const meta = OPERATION_META['GET /v1/docs/json'];
  const errorSchema = clone(
    document.paths['/v1/health'].get.responses['429'].content['application/json'].schema
  );
  const operation = {
    tags: ['docs'],
    summary: 'OpenAPI 3.0 document for this API',
    operationId: meta.operationId,
    description: meta.description,
    responses: {
      '200': {
        description: 'The served OpenAPI 3.0.3 document as JSON.',
        content: {
          'application/json': {
            schema: {
              type: 'object',
              additionalProperties: true,
              description: 'An OpenAPI 3.0 document (openapi, info, paths, ...).',
            },
          },
        },
      },
      '429': {
        description: 'Rate limit exceeded for this route and request.ip key (RATE_LIMITED).',
        content: { 'application/json': { schema: clone(errorSchema) } },
      },
      '500': {
        description: 'Unexpected server error (INTERNAL_ERROR).',
        content: { 'application/json': { schema: clone(errorSchema) } },
      },
    },
  };
  decorateOperation(operation, meta, route);
  return operation;
}

function decorateDocument(servedDocument, routes) {
  const source = clone(servedDocument);
  const routeMap = new Map();
  for (const route of routes) {
    if (route.method === 'HEAD') continue;
    if (route.method === 'OPTIONS' && route.url === '*') continue;
    routeMap.set(routeLookupKey(route.method, route.url), route);
  }

  const info = Object.assign({}, source.info, { description: INFO_DESCRIPTION });
  const document = {
    openapi: source.openapi,
    info,
    tags: clone(TAGS),
    security: [],
    components: source.components || { schemas: {} },
    paths: {},
    'x-route-inventory': buildRouteInventory(routes),
  };

  for (const [pathKey, pathItem] of Object.entries(source.paths || {})) {
    const item = {};
    for (const [method, operation] of Object.entries(pathItem)) {
      if (method !== 'get' && method !== 'post') continue;
      const route = routeMap.get(method.toUpperCase() + ' ' + pathKey);
      const meta = OPERATION_META[method.toUpperCase() + ' ' + pathKey];
      if (!route) {
        throw new Error('route not found for documented operation ' + method.toUpperCase() + ' ' + pathKey);
      }
      if (!meta) {
        throw new Error('missing operation metadata for ' + method.toUpperCase() + ' ' + pathKey);
      }
      const decorated = clone(operation);
      decorated.tags = Array.isArray(operation.tags) && operation.tags.length > 0
        ? operation.tags
        : (route.schema && route.schema.tags ? route.schema.tags.slice() : []);
      decorateOperation(decorated, meta, route);
      item[method] = decorated;
    }
    document.paths[pathKey] = item;
  }

  const docsRouteKey = 'GET /v1/docs/json';
  const docsRoute = routeMap.get(docsRouteKey);
  if (!docsRoute) {
    throw new Error('GET /v1/docs/json route was not registered');
  }
  if (!document.paths['/v1/docs/json']) {
    document.paths['/v1/docs/json'] = {
      get: buildDocsOperation(document, docsRoute),
    };
  }

  for (const [pathKey, pathItem] of Object.entries(document.paths)) {
    if (pathItem.get) {
      pathItem.head = buildHeadOperation(pathKey, pathItem.get);
    }
  }

  return normalizeOpenApi30Schema(document);
}

async function buildOpenApiDocument(options) {
  const stub = require('../../test/helpers/stub');
  const opts = options || {};
  const app = stub.createTestApp(opts.appOptions);
  const routes = [];
  app.addHook('onRoute', (route) => {
    if (typeof route.method !== 'string' || typeof route.url !== 'string') return;
    routes.push({
      method: route.method,
      url: route.url,
      config: route.config || {},
      schema: route.schema
        ? { hide: route.schema.hide === true, tags: route.schema.tags }
        : {},
    });
  });
  await app.ready();
  try {
    const served = app.swagger();
    return decorateDocument(served, routes);
  } finally {
    await app.close();
  }
}

function serializeDocument(document) {
  return JSON.stringify(document, null, 2) + '\n';
}

module.exports = {
  BODY_LIMIT_BYTES,
  INFO_DESCRIPTION,
  TAGS,
  OPERATION_META,
  buildOpenApiDocument,
  buildRouteInventory,
  decorateDocument,
  serializeDocument,
  toOpenApiPath,
};
