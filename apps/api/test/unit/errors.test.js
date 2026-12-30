'use strict';

/**
 * apps/api/test/unit/errors.test.js - every non-2xx path, and the two 2xx
 * paths that look like errors.
 *
 * DB-free. The engine is stubbed to throw exactly the codes the real engine
 * raises, so the mapping is pinned without a database.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { Writable } = require('node:stream');

const stub = require('../helpers/stub');

function errorWithCode(code) {
  const error = new Error('engine failure: ' + code);
  error.code = code;
  return error;
}

test('a schema violation is a 422 with per-field details', async () => {
  const app = stub.createTestApp();
  const response = await app.inject({
    method: 'POST',
    url: '/v1/recommendations',
    payload: { budget_amount: 20000, currency: 'MAD' }, // use_case missing
  });

  assert.equal(response.statusCode, 422);
  const body = response.json();
  assert.equal(body.error, 'VALIDATION_ERROR');
  assert.ok(Array.isArray(body.details) && body.details.length > 0);
  assert.ok(body.details.some((detail) => detail.field === 'use_case'));
});

test('a numeric string budget is rejected: the engine takes a number', async () => {
  const app = stub.createTestApp();
  const response = await app.inject({
    method: 'POST',
    url: '/v1/recommendations',
    payload: stub.validBody({ budget_amount: '20000' }),
  });

  assert.equal(response.statusCode, 422);
  assert.ok(response.json().details.some((detail) => detail.field === 'budget_amount'));
});

test('an unknown body field is rejected rather than silently dropped', async () => {
  const app = stub.createTestApp();
  const response = await app.inject({
    method: 'POST',
    url: '/v1/recommendations',
    payload: stub.validBody({ gpu_brand: 'NVIDIA' }),
  });

  assert.equal(response.statusCode, 422);
  assert.ok(response.json().details.some((detail) => detail.field === 'gpu_brand'));
});

test('a value outside the advertised vocabulary is a 422, not a silent default', async () => {
  const app = stub.createTestApp();
  const response = await app.inject({
    method: 'POST',
    url: '/v1/recommendations',
    payload: stub.validBody({ use_case: 'OFFICE' }), // active model requires GPU => not offered
  });

  assert.equal(response.statusCode, 422);
  assert.ok(response.json().details.some((detail) => detail.field === 'use_case'));
});

test('an oversized body is a 413', async () => {
  const app = stub.createTestApp();
  const response = await app.inject({
    method: 'POST',
    url: '/v1/recommendations',
    payload: stub.validBody({ padding: 'x'.repeat(20000) }),
  });

  assert.equal(response.statusCode, 413);
  assert.equal(response.json().error, 'PAYLOAD_TOO_LARGE');
});

/* -------------------------------------------------------------------------- */
/* H-04: a request the server cannot even read is a client error              */
/* -------------------------------------------------------------------------- */

/**
 * The app error envelope, and nothing else: a client error names its condition,
 * does not leak Fastify's default fields, and is not an incident, so it carries
 * no request id (only a 500 does - that is the one a support ticket needs).
 */
function assertClientEnvelope(response, status, code, message) {
  assert.equal(response.statusCode, status);
  const body = response.json();
  assert.equal(body.error, code);
  assert.equal(body.message, message);
  assert.equal(body.statusCode, undefined, 'the default Fastify error shape must not reach the client');
  assert.equal(body.request_id, undefined, 'a client error is not an incident');
  return body;
}

/** One unparseable-URL form: 400, the app envelope, the rejected URL never echoed. */
async function assertBadUrl(app, url) {
  const response = await app.inject({ method: 'GET', url });
  const body = assertClientEnvelope(response, 400, 'MALFORMED_BODY', 'Request URL could not be parsed');
  assert.ok(!JSON.stringify(body).includes('%'), 'the rejected URL is not echoed back');
  return body;
}

/**
 * A `warn`-level logger that lands parsed lines in `lines`, built the way
 * `server.js` builds its own: pino OPTIONS handed to Fastify as `logger`. Options,
 * never a pino instance - an instance would make this suite depend on a package
 * `apps/api/package.json` does not declare, and it is the OPTIONS shape that ships.
 * Split on newline because a stream chunk is not guaranteed to be one line.
 */
function logSink(lines) {
  return {
    level: 'warn',
    stream: new Writable({
      write(chunk, _encoding, callback) {
        for (const raw of chunk.toString().split('\n')) {
          const line = raw.trim();
          if (line !== '') {
            lines.push(JSON.parse(line));
          }
        }
        callback();
      },
    }),
  };
}

test('a malformed JSON body is a 400 MALFORMED_BODY, not a captured 500', async () => {
  const captures = [];
  const app = stub.createTestApp({ captureError: (error) => captures.push(error.code) });

  const response = await app.inject({
    method: 'POST',
    url: '/v1/recommendations',
    headers: { 'content-type': 'application/json' },
    payload: '{"budget_amount":',
  });

  assertClientEnvelope(response, 400, 'MALFORMED_BODY', 'Request body is not valid JSON');
  assert.ok(!JSON.stringify(response.json()).includes('budget_amount'), 'the rejected bytes are not echoed back');
  assert.deepEqual(captures, [], 'a request the client must rewrite is never a server incident');
});

test('an empty JSON body is a 400 MALFORMED_BODY, not a captured 500', async () => {
  const captures = [];
  const app = stub.createTestApp({ captureError: (error) => captures.push(error.code) });

  const response = await app.inject({
    method: 'POST',
    url: '/v1/recommendations',
    headers: { 'content-type': 'application/json' },
    payload: '',
  });

  assertClientEnvelope(response, 400, 'MALFORMED_BODY', 'Request body must be a JSON object');
  assert.deepEqual(captures, []);
});

test('a body shorter than its own Content-Length is a 400, not a captured 500', async () => {
  const captures = [];
  const app = stub.createTestApp({ captureError: (error) => captures.push(error.code) });

  const response = await app.inject({
    method: 'POST',
    url: '/v1/recommendations',
    headers: { 'content-type': 'application/json', 'content-length': '500' },
    payload: '{"budget_amount":20000,"currency":"MAD","use_case":"GAMING"}',
  });

  assertClientEnvelope(response, 400, 'MALFORMED_BODY', 'Request body length does not match the Content-Length header');
  assert.deepEqual(captures, []);
});

test('a truncated body warns request_body_truncated with the declared length and no body content', async () => {
  const captures = [];
  const lines = [];
  const app = stub.createTestApp({
    logger: logSink(lines),
    captureError: (error) => captures.push(error.code),
  });

  const payload = '{"budget_amount":20000,"currency":"MAD","use_case":"GAMING"}';
  const response = await app.inject({
    method: 'POST',
    url: '/v1/recommendations',
    headers: { 'content-type': 'application/json', 'content-length': '500' },
    payload,
  });

  assertClientEnvelope(response, 400, 'MALFORMED_BODY', 'Request body length does not match the Content-Length header');
  assert.deepEqual(captures, []);

  // ONE line, and its exact key set: `warn` is the threshold, so a completion line
  // never appears, and a field added or dropped here changes what the deployment can
  // alert on - which is the whole reason the event is structured.
  assert.equal(lines.length, 1, 'a truncated body produces exactly one log line');
  const evt = lines[0];
  assert.equal(evt.event, 'request_body_truncated');
  assert.deepEqual(Object.keys(evt).sort(), [
    'declared_content_length', 'event', 'hostname', 'level', 'method', 'msg', 'pid',
    'reqId', 'request_id', 'route', 'time',
  ]);
  assert.equal(typeof evt.request_id, 'string');
  assert.ok(evt.request_id.length > 0);
  assert.equal(evt.route, '/v1/recommendations');
  assert.equal(evt.method, 'POST');
  assert.equal(evt.declared_content_length, '500');
  assert.ok(!JSON.stringify(lines).includes('budget_amount'), 'no log line carries the body content');
  assert.ok(!('err' in evt), 'the event is the payload, not the raw error');
});

/**
 * The second shape of the same event. A truncated body on a path that matches no
 * route of its own still has to carry `route`, or the alert keyed on it is blind to
 * exactly the un-routed cases; there it is measured `null`, never absent. No
 * pattern-vs-URL assertion is possible for this event: both body-carrying POSTs are
 * static paths, so the route pattern and `request.url` are identical wherever a route
 * exists.
 */
test('a truncated body on an unmatched path still reports the route field, as null', async () => {
  const lines = [];
  const app = stub.createTestApp({ logger: logSink(lines) });

  const response = await app.inject({
    method: 'POST',
    url: '/v1/not-a-route',
    headers: { 'content-type': 'application/json', 'content-length': '500' },
    payload: '{"budget_amount":20000,"currency":"MAD","use_case":"GAMING"}',
  });

  assertClientEnvelope(response, 400, 'MALFORMED_BODY', 'Request body length does not match the Content-Length header');
  assert.equal(lines.length, 1);
  assert.ok('route' in lines[0], 'the alertable key survives an un-routed request');
  assert.equal(lines[0].route, null);
});

test('a missing Content-Type is a 415 UNSUPPORTED_MEDIA_TYPE, not a captured 500', async () => {
  const captures = [];
  const app = stub.createTestApp({ captureError: (error) => captures.push(error.code) });

  const response = await app.inject({
    method: 'POST',
    url: '/v1/recommendations',
    payload: JSON.stringify(stub.validBody()),
  });

  assertClientEnvelope(response, 415, 'UNSUPPORTED_MEDIA_TYPE', 'Content-Type must be application/json');
  assert.deepEqual(captures, []);
});

test('a text/plain body is a 415, not a 422 that blames the fields', async () => {
  const captures = [];
  const app = stub.createTestApp({ captureError: (error) => captures.push(error.code) });

  const response = await app.inject({
    method: 'POST',
    url: '/v1/recommendations',
    headers: { 'content-type': 'text/plain' },
    payload: JSON.stringify(stub.validBody()),
  });

  // A 422 here would be a lie: the FIELDS are fine, the media type is not, and
  // `details: [{ field: '', message: 'must be object' }]` sends a client off to
  // debug a body that was never going to be read.
  assertClientEnvelope(response, 415, 'UNSUPPORTED_MEDIA_TYPE', 'Content-Type must be application/json');
  assert.deepEqual(captures, []);
});

test('an unknown route is a 404 in the app envelope', async () => {
  const captures = [];
  const app = stub.createTestApp({ captureError: (error) => captures.push(error.code) });

  const response = await app.inject({ method: 'GET', url: '/v1/does-not-exist' });

  const body = assertClientEnvelope(response, 404, 'NOT_FOUND', 'No route matches that method and path');
  assert.ok(!body.message.includes('does-not-exist'), 'the requested path is not echoed back');
  assert.deepEqual(captures, []);
});

test('an unsupported method on a known path is a 404 in the app envelope', async () => {
  const captures = [];
  const app = stub.createTestApp({ captureError: (error) => captures.push(error.code) });

  const response = await app.inject({ method: 'PATCH', url: '/v1/health' });

  assertClientEnvelope(response, 404, 'NOT_FOUND', 'No route matches that method and path');
  assert.deepEqual(captures, []);
});

test('a missing rank segment is a 404 in the app envelope', async () => {
  const captures = [];
  const app = stub.createTestApp({ captureError: (error) => captures.push(error.code) });

  const response = await app.inject({
    method: 'GET',
    url: '/v1/recommendations/99999999-9999-4999-8999-999999999999/builds/swap-preview',
  });

  assertClientEnvelope(response, 404, 'NOT_FOUND', 'No route matches that method and path');
  assert.deepEqual(captures, [], 'a missing rank segment is a client error, not an incident');
});

test('a 101-character slug reaches the route and is a 404, not a router 414', async () => {
  const captures = [];
  const app = stub.createTestApp({ captureError: (error) => captures.push(error.code) });

  const response = await app.inject({ method: 'GET', url: '/v1/catalog/products/' + 'a'.repeat(101) });

  // The documented bound is 200, so 101 is a legal lookup that must be answered
  // by the repository (a miss), not refused by the router.
  assertClientEnvelope(response, 404, 'NOT_FOUND', 'No product with that slug');
  assert.deepEqual(captures, [], 'a slug miss is a client error, not an incident');
});

test('a 201-character slug is a 422 on the documented slug bound', async () => {
  const captures = [];
  const app = stub.createTestApp({ captureError: (error) => captures.push(error.code) });

  const response = await app.inject({ method: 'GET', url: '/v1/catalog/products/' + 'a'.repeat(201) });

  assert.equal(response.statusCode, 422);
  const body = response.json();
  assert.equal(body.error, 'VALIDATION_ERROR');
  assert.ok(body.details.some((detail) => detail.field === 'slug'), 'the bound that is violated is named');
  assert.deepEqual(captures, [], 'a validation failure is a client error, not an incident');
});

test('a 101-character price-history slug reaches the route and is a 404', async () => {
  const captures = [];
  const repository = stub.createRepositoryStub({
    async readPriceHistory() {
      return { found: false };
    },
  });
  const app = stub.createTestApp({ repository, captureError: (error) => captures.push(error.code) });

  const response = await app.inject({
    method: 'GET',
    url: '/v1/catalog/products/' + 'a'.repeat(101) + '/price-history',
  });

  assertClientEnvelope(response, 404, 'NOT_FOUND', 'No product with that slug');
  assert.deepEqual(captures, [], 'a price-history slug miss is a client error, not an incident');
});

/**
 * The DEFAULT stub, deliberately: it answers `found: true`, so the only way this
 * request can be a 404 is the app's own UUID guard - and the guard is the only thing
 * that can leave `readCalls` empty. A stub overridden to miss would let both
 * assertions pass with the guard deleted, which is the trap this test exists to
 * keep.
 */
test('a 101-character recommendation id is refused by the UUID guard, not the router or the database', async () => {
  const captures = [];
  const repository = stub.createRepositoryStub();
  const app = stub.createTestApp({ repository, captureError: (error) => captures.push(error.code) });

  const response = await app.inject({ method: 'GET', url: '/v1/recommendations/' + 'a'.repeat(101) });

  assertClientEnvelope(response, 404, 'NOT_FOUND', 'No recommendation with that id');
  assert.deepEqual(repository.state.readCalls, [], 'the UUID guard answers before any SQL is reached');
  assert.deepEqual(captures, [], 'a malformed UUID is a client error, not an incident');
});

test('a 301-character slug is a 422 on the documented slug bound, never a router 414', async () => {
  const captures = [];
  const app = stub.createTestApp({ captureError: (error) => captures.push(error.code) });

  const response = await app.inject({ method: 'GET', url: '/v1/catalog/products/' + 'a'.repeat(301) });

  assert.equal(response.statusCode, 422);
  const body = response.json();
  assert.equal(body.error, 'VALIDATION_ERROR');
  assert.ok(body.details.some((detail) => detail.field === 'slug'), 'the bound that is violated is named');
  assert.deepEqual(captures, []);
});

test('a 301-character price-history slug is a 422 on the documented slug bound', async () => {
  const captures = [];
  const app = stub.createTestApp({ captureError: (error) => captures.push(error.code) });

  const response = await app.inject({
    method: 'GET',
    url: '/v1/catalog/products/' + 'a'.repeat(301) + '/price-history',
  });

  assert.equal(response.statusCode, 422);
  assert.ok(response.json().details.some((detail) => detail.field === 'slug'));
  assert.deepEqual(captures, []);
});

test('a 301-character recommendation id reaches the route and is a 404, never a router 414', async () => {
  const captures = [];
  const repository = stub.createRepositoryStub();
  const app = stub.createTestApp({ repository, captureError: (error) => captures.push(error.code) });

  const response = await app.inject({ method: 'GET', url: '/v1/recommendations/' + 'a'.repeat(301) });

  assertClientEnvelope(response, 404, 'NOT_FOUND', 'No recommendation with that id');
  assert.deepEqual(repository.state.readCalls, [], 'the UUID guard answers before any SQL is reached');
  assert.deepEqual(captures, []);
});

test('a 201-character recommendation id reaches the route and is a 404', async () => {
  const repository = stub.createRepositoryStub();
  const app = stub.createTestApp({ repository });

  const response = await app.inject({ method: 'GET', url: '/v1/recommendations/' + 'a'.repeat(201) });

  assertClientEnvelope(response, 404, 'NOT_FOUND', 'No recommendation with that id');
  assert.deepEqual(repository.state.readCalls, []);
});

/**
 * Nothing above 301 characters was pinned once the router's 414 was disabled, so a
 * re-added `maxParamLength` anywhere above that would have passed this suite unseen.
 * What matters at an absurd length is the two properties the deleted 414 test used to
 * hold: the answer is still the documented bound or the guard, and the giant parameter
 * is never echoed back.
 */
test('a 20000-character slug is still the documented 422 and is never echoed', async () => {
  const captures = [];
  const app = stub.createTestApp({ captureError: (error) => captures.push(error.code) });

  const response = await app.inject({ method: 'GET', url: '/v1/catalog/products/' + 'a'.repeat(20000) });

  assert.equal(response.statusCode, 422);
  const body = response.json();
  assert.equal(body.error, 'VALIDATION_ERROR');
  assert.ok(body.details.some((detail) => detail.field === 'slug'));
  assert.ok(!JSON.stringify(body).includes('aaaaa'), 'the rejected parameter is not echoed back');
  assert.deepEqual(captures, []);
});

test('a 20000-character price-history slug is still the documented 422', async () => {
  const app = stub.createTestApp();

  const response = await app.inject({
    method: 'GET',
    url: '/v1/catalog/products/' + 'a'.repeat(20000) + '/price-history',
  });

  assert.equal(response.statusCode, 422);
  const body = response.json();
  assert.ok(body.details.some((detail) => detail.field === 'slug'));
  assert.ok(!JSON.stringify(body).includes('aaaaa'));
});

test('a 20000-character recommendation id is still the guard 404, with no SQL and no echo', async () => {
  const repository = stub.createRepositoryStub();
  const app = stub.createTestApp({ repository });

  const response = await app.inject({ method: 'GET', url: '/v1/recommendations/' + 'a'.repeat(20000) });

  assertClientEnvelope(response, 404, 'NOT_FOUND', 'No recommendation with that id');
  assert.deepEqual(repository.state.readCalls, []);
  assert.ok(!JSON.stringify(response.json()).includes('aaaaa'));
});

/**
 * The HEAD copies. A HEAD response has no body by definition, so these can only pin
 * the status - which is the claim that matters, because the contract declares the copy
 * to answer exactly what its GET answers.
 */
test('the HEAD copies of a long parameter answer with their GET status', async () => {
  const app = stub.createTestApp();

  const slug = await app.inject({ method: 'HEAD', url: '/v1/catalog/products/' + 'a'.repeat(301) });
  const longSlug = await app.inject({ method: 'HEAD', url: '/v1/catalog/products/' + 'a'.repeat(20000) });
  const id = await app.inject({ method: 'HEAD', url: '/v1/recommendations/' + 'a'.repeat(301) });
  const longId = await app.inject({ method: 'HEAD', url: '/v1/recommendations/' + 'a'.repeat(20000) });

  assert.equal(slug.statusCode, 422);
  assert.equal(longSlug.statusCode, 422);
  assert.equal(id.statusCode, 404);
  assert.equal(longId.statusCode, 404);
});

/**
 * A NESTED route, where the long segment is not the whole input: `swap-preview` also
 * requires `role` and `product_id` in the query, and without them the 422 names a QUERY
 * field and proves nothing about the path parameter (measured: `field: "role"`, then
 * `field: "product_id"`). Supplying them is the only way this case exercises what its
 * name claims.
 */
test('a long recommendation id on the swap-preview route is the same guard 404', async () => {
  const repository = stub.createRepositoryStub();
  const app = stub.createTestApp({ repository });

  const response = await app.inject({
    method: 'GET',
    url: '/v1/recommendations/' + 'a'.repeat(301) + '/builds/b-1/swap-preview?role=CPU&product_id=p-cpu-x',
  });

  assertClientEnvelope(response, 404, 'NOT_FOUND', 'No recommendation with that id');
  assert.deepEqual(repository.state.swapReadCalls, [], 'the guard answers before the build is read');
  assert.ok(!JSON.stringify(response.json()).includes('aaaaa'));
});

test('a long rank on the swap-preview route is a 422 on the rank bound', async () => {
  const app = stub.createTestApp();

  const response = await app.inject({
    method: 'GET',
    url: '/v1/recommendations/99999999-9999-4999-8999-999999999999/builds/'
      + 'b'.repeat(301) + '/swap-preview?role=CPU&product_id=p-cpu-x',
  });

  assert.equal(response.statusCode, 422);
  const body = response.json();
  assert.ok(body.details.some((detail) => detail.field === 'rank'), 'the integer bound is what refused it');
  assert.ok(!JSON.stringify(body).includes('bbbbbb'));
});

/* -------------------------------------------------------------------------- */
/* H-04 follow-up: a URL find-my-way cannot decode is a client error          */
/* -------------------------------------------------------------------------- */

/**
 * The router sanitizes the WHOLE url before matching, so a bad percent-escape
 * anywhere in the path is refused before any route owns it. Every interceptable
 * form is pinned: 400, the app envelope, the rejected URL never echoed back,
 * never captured.
 */
test("an unparseable URL is a 400 MALFORMED_BODY in the app envelope, not Fastify's own body", async () => {
  const captures = [];
  const app = stub.createTestApp({ captureError: (error) => captures.push(error.code) });

  await assertBadUrl(app, '/v1/catalog/products/%');
  await assertBadUrl(app, '/v1/catalog/products/%zz');
  await assertBadUrl(app, '/v1/catalog/products/%E0%A4%A'); // truncated UTF-8 escape
  await assertBadUrl(app, '/v1/catalog/products/%C3%28'); // bad continuation byte
  await assertBadUrl(app, '/v1/recommendations/%zz');
  await assertBadUrl(app, '/v1/catalog/products/%zz/price-history');
  await assertBadUrl(app, '/v1/recommendations/99999999-9999-4999-8999-999999999999/builds/%zz/swap-preview');
  await assertBadUrl(app, '/v1/cata%log/products'); // escape in a static segment
  await assertBadUrl(app, '/%');
  assert.deepEqual(captures, []);
});

/**
 * The bad-URL answer never enters the request lifecycle: Fastify writes its
 * `incoming request` line for this path and stops, so without an event of its own a
 * flood of unparseable URLs leaves no trace in the logs at all. Pinned at `warn`: one
 * line per refused URL, and the rejected target absent - that text is exactly what
 * failed to decode, so it is the one thing that must not reach the log stream.
 */
test('an unparseable URL warns request_url_unparseable with no URL text', async () => {
  const captures = [];
  const lines = [];
  const app = stub.createTestApp({
    logger: logSink(lines),
    captureError: (error) => captures.push(error.code),
  });

  await assertBadUrl(app, '/v1/catalog/products/%zz');

  assert.deepEqual(captures, []);
  assert.equal(lines.length, 1, 'one event per refused URL, and no lifecycle line');
  const evt = lines[0];
  assert.equal(evt.event, 'request_url_unparseable');
  assert.deepEqual(Object.keys(evt).sort(), [
    'event', 'hostname', 'level', 'method', 'msg', 'pid', 'reqId', 'request_id', 'time',
  ]);
  assert.equal(typeof evt.request_id, 'string');
  assert.equal(evt.method, 'GET');
  assert.ok(!('route' in evt), 'no route owns the request yet, so no route key pretends otherwise');
  assert.ok(!JSON.stringify(lines).includes('%'), 'the rejected target never reaches the log');
});

test('a known query with zero builds carries reason EMPTY_CANDIDATE_POOL and a 200', async () => {
  // The floor column is NULL here because the pass THREW in Stage 1, before
  // Decision 27's stage 11b ever ran - so nothing wrote a floor. The fixture has
  // to say so: serving a floor for a pass that died would be the presenter
  // inventing one.
  const repository = stub.createRepositoryStub({
    async readRecommendationResult() {
      return {
        found: true,
        query: Object.assign({}, stub.QUERY_ROW, { budget_floor: null }),
        rows: [],
      };
    },
  });
  const engine = stub.createEngineStub(async () => {
    throw errorWithCode('EMPTY_CANDIDATE_POOL');
  });
  const app = stub.createTestApp({ repository, engine });

  const response = await app.inject({ method: 'POST', url: '/v1/recommendations', payload: stub.validBody() });
  assert.equal(response.statusCode, 200);
  const body = response.json();
  assert.deepEqual(body.builds, []);
  assert.equal(body.reason, 'EMPTY_CANDIDATE_POOL');
  assert.equal(body.budget_floor, null, 'the persisted floor is NULL for this pass, and null is served as null');
  assert.equal(body.engine_version, null, 'no result row was written, so no pass engine version was recorded');
  assert.equal(body.served_by.engine_version, stub.TEST_ENGINE_VERSION);
});

test('a pinned scoring model that vanishes mid-pass is a 503', async () => {
  const engine = stub.createEngineStub(async () => {
    throw errorWithCode('SCORING_MODEL_UNAVAILABLE');
  });
  const app = stub.createTestApp({ engine });

  const response = await app.inject({ method: 'POST', url: '/v1/recommendations', payload: stub.validBody() });
  assert.equal(response.statusCode, 503);
  assert.equal(response.json().error, 'SCORING_MODEL_UNAVAILABLE');
});

test('an unexpected engine failure is a generic 500 carrying only a request id', async () => {
  const engine = stub.createEngineStub(async () => {
    throw new Error('relation "secret_table" does not exist');
  });
  const app = stub.createTestApp({ engine });

  const response = await app.inject({ method: 'POST', url: '/v1/recommendations', payload: stub.validBody() });
  assert.equal(response.statusCode, 500);
  const body = response.json();
  assert.equal(body.error, 'INTERNAL_ERROR');
  assert.equal(body.message, 'Internal server error');
  assert.equal(typeof body.request_id, 'string');
  assert.ok(body.request_id.length > 0);
  assert.ok(!JSON.stringify(body).includes('secret_table'), 'no internal detail leaks to the client');
});

test('with no active scoring model, POST and GET /v1/meta/options both answer 503', async () => {
  const repository = stub.createRepositoryStub({
    async selectActiveScoringModel() {
      return null;
    },
  });
  const app = stub.createTestApp({ repository });

  const post = await app.inject({ method: 'POST', url: '/v1/recommendations', payload: stub.validBody() });
  assert.equal(post.statusCode, 503);
  assert.equal(post.json().error, 'SCORING_MODEL_UNAVAILABLE');

  const meta = await app.inject({ method: 'GET', url: '/v1/meta/options' });
  assert.equal(meta.statusCode, 503, 'never an empty option list');
  assert.equal(meta.json().error, 'SCORING_MODEL_UNAVAILABLE');
});

test('GET of an unknown query id is a 404 - never a re-run, never a 500', async () => {
  const repository = stub.createRepositoryStub({
    async readRecommendationResult() {
      return { found: false };
    },
  });
  const engine = stub.createEngineStub();
  const app = stub.createTestApp({ repository, engine });

  const response = await app.inject({
    method: 'GET',
    url: '/v1/recommendations/99999999-9999-4999-8999-999999999999',
  });
  assert.equal(response.statusCode, 404);
  assert.equal(response.json().error, 'NOT_FOUND');
  assert.equal(engine.calls.length, 0, 'a 404 never touches the engine');
});

test('a malformed id is a 404, not a PostgreSQL 22P02 reaching the client as a 500', async () => {
  const app = stub.createTestApp();
  const response = await app.inject({ method: 'GET', url: '/v1/recommendations/not-a-uuid' });
  assert.equal(response.statusCode, 404);
});
test('an unexpected 500 is captured exactly once, with the request id and nothing else', async () => {
  const captures = [];
  const engine = stub.createEngineStub(async () => {
    throw new Error('relation "secret_table" does not exist');
  });
  const app = stub.createTestApp({
    engine,
    captureError: (error, requestId) => captures.push({ error, requestId }),
  });

  const response = await app.inject({
    method: 'POST',
    url: '/v1/recommendations?token=super-secret',
    payload: stub.validBody(),
  });

  assert.equal(response.statusCode, 500);
  assert.equal(captures.length, 1, 'one 500 is one event, not one per log line');
  assert.deepEqual(Object.keys(captures[0]).sort(), ['error', 'requestId'],
    'the capture payload is the error and the id: no request, no body, no query string');
  assert.equal(captures[0].requestId, response.json().request_id,
    'the tag is the SAME id the client is given, so a report maps to a response');
  assert.ok(captures[0].error instanceof Error, 'the error object is forwarded, not its message');
});

test('a 422 is never captured', async () => {
  const captures = [];
  const app = stub.createTestApp({ captureError: (error, requestId) => captures.push(requestId) });

  const response = await app.inject({
    method: 'POST',
    url: '/v1/recommendations',
    payload: { budget_amount: 20000, currency: 'MAD' },
  });

  assert.equal(response.statusCode, 422);
  assert.deepEqual(captures, [], 'a validation failure is a client error, not an incident');
});

test('a 413 is never captured', async () => {
  const captures = [];
  const app = stub.createTestApp({ captureError: (error, requestId) => captures.push(requestId) });

  const response = await app.inject({
    method: 'POST',
    url: '/v1/recommendations',
    payload: stub.validBody({ padding: 'x'.repeat(20000) }),
  });

  assert.equal(response.statusCode, 413);
  assert.deepEqual(captures, []);
});

test('a handled 503 is never captured', async () => {
  const captures = [];
  const engine = stub.createEngineStub(async () => {
    throw errorWithCode('SCORING_MODEL_UNAVAILABLE');
  });
  const app = stub.createTestApp({ engine, captureError: (error, requestId) => captures.push(requestId) });

  const response = await app.inject({ method: 'POST', url: '/v1/recommendations', payload: stub.validBody() });

  assert.equal(response.statusCode, 503);
  assert.deepEqual(captures, [], 'a known, mapped condition is a response, not an incident');
});

test('a 404 is never captured', async () => {
  const captures = [];
  const repository = stub.createRepositoryStub({
    async readRecommendationResult() {
      return { found: false };
    },
  });
  const app = stub.createTestApp({ repository, captureError: (error, requestId) => captures.push(requestId) });

  const response = await app.inject({ method: 'GET', url: '/v1/recommendations/99999999-9999-4999-8999-999999999999' });

  assert.equal(response.statusCode, 404);
  assert.deepEqual(captures, []);
});

test('a 429 from the rate limiter is never captured', async () => {
  const captures = [];
  const app = stub.createTestApp({ captureError: (error, requestId) => captures.push(requestId) });

  let lastStatus = 0;
  for (let index = 0; index <= 30; index += 1) {
    const response = await app.inject({ method: 'POST', url: '/v1/recommendations', payload: stub.validBody() });
    lastStatus = response.statusCode;
  }

  assert.equal(lastStatus, 429);
  assert.deepEqual(captures, [], 'being rate limited is expected traffic control, not an incident');
});

test('a failing capture cannot change the response a client gets', async () => {
  const engine = stub.createEngineStub(async () => {
    throw new Error('boom');
  });
  const app = stub.createTestApp({
    engine,
    captureError: () => {
      throw new Error('sink unreachable');
    },
  });

  const response = await app.inject({ method: 'POST', url: '/v1/recommendations', payload: stub.validBody() });

  assert.equal(response.statusCode, 500);
  assert.equal(response.json().error, 'INTERNAL_ERROR', 'the error envelope survives a broken sink');
});

test('SEARCH_LIMIT_EXCEEDED is mapped centrally to the fixed 503 body', async () => {
  const repository = stub.createRepositoryStub({
    async findReusableQuery() {
      throw errorWithCode('SEARCH_LIMIT_EXCEEDED');
    },
  });
  const app = stub.createTestApp({ repository });
  const response = await app.inject({
    method: 'POST',
    url: '/v1/recommendations',
    payload: stub.validBody(),
  });
  assert.equal(response.statusCode, 503);
  const body = response.json();
  assert.equal(body.error, 'SEARCH_LIMIT_EXCEEDED');
  assert.equal(
    body.message,
    'Search exceeded the 150000-build safety limit; no recommendation was returned'
  );
});
