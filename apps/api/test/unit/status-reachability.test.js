'use strict';

/**
 * apps/api/test/unit/status-reachability.test.js - every status the contract
 * declares must be reachable DB-free, and every error response must carry the
 * rate-limit headers the contract declares.
 *
 * The table lives in `../helpers/status-reachability.js` so the coverage guard
 * is a pure function over a document: a newly declared status cannot ship
 * without a provocation, an entry for a withdrawn status fails, and an
 * exception is allowed only with a named one-line reason.
 *
 * Header coverage (item 1.2): the x-ratelimit-* headers and X-Request-Id are asserted on the
 * 400/404/409/413/415/422/429/500/503 responses the table provokes, and Retry-After is asserted on every 429. The 500 and 503 reachability comment
 * lives beside the exception list in the helper: 503 is exercised for POST
 * /v1/recommendations, GET /v1/meta/options and GET /v1/presets; 500 is
 * exercised for every operation except GET /v1/health, whose handler catches
 * every ping error and always answers 200.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const stub = require('../helpers/stub');
const {
  REACHABILITY,
  STATUS_EXCEPTIONS,
  declaredStatusPairs,
  flattenStatusTable,
  statusCoverageProblems,
} = require('../helpers/status-reachability');

const CONTRACT_PATH = path.join(__dirname, '..', '..', '..', '..', 'contract', 'openapi-1.14.0.json');
const ERROR_HEADER_STATUSES = new Set(['400', '404', '409', '413', '415', '422', '429', '500', '503']);

function readContract() {
  return JSON.parse(fs.readFileSync(CONTRACT_PATH, 'utf8'));
}

function assertRateLimitHeaders(response, label) {
  for (const name of ['x-ratelimit-limit', 'x-ratelimit-remaining', 'x-ratelimit-reset']) {
    const value = response.headers[name];
    assert.equal(typeof value, 'string', label + ' must carry ' + name);
    assert.ok(value.length > 0, label + ' ' + name + ' must not be empty');
  }
}

test('the contract fixture used by the status table is the served contract', async () => {
  const app = stub.createTestApp();
  await app.ready();
  const served = app.swagger();
  await app.close();
  assert.deepEqual(readContract(), served, 'contract/openapi-1.14.0.json is the served OpenAPI document');
});

test('every declared status has a provocation or a named exception, and no entry or exception is stale', () => {
  const document = readContract();
  const problems = statusCoverageProblems(document, REACHABILITY, STATUS_EXCEPTIONS);
  assert.deepEqual(problems, [], 'the status table must cover exactly the declared (operation, status) pairs');
});

test('the table has one named exception, and it names a declared pair with a one-line reason', () => {
  const declared = new Set(declaredStatusPairs(readContract()));
  assert.equal(STATUS_EXCEPTIONS.length, 1, 'keep the exception list as short as possible');
  for (const exception of STATUS_EXCEPTIONS) {
    assert.ok(declared.has(exception.pair), exception.pair + ' is a declared pair');
    assert.equal(typeof exception.reason, 'string');
    assert.ok(exception.reason.trim().length > 0);
    assert.equal(exception.reason.includes('\n'), false, 'the reason is one line');
    assert.equal(flattenStatusTable(REACHABILITY).has(exception.pair), false, 'an exception has no table entry');
  }
});

test('every table entry provokes its declared status, with rate-limit headers on errors', async () => {
  const declared = new Set(declaredStatusPairs(readContract()));
  const entries = flattenStatusTable(REACHABILITY);
  const exercisedErrorStatuses = new Set();

  for (const [pair, { status, provoke }] of entries) {
    assert.ok(declared.has(pair), pair + ' must be declared by the contract');
    const response = await provoke();
    assert.equal(response.statusCode, Number(status), pair + ' must answer its declared status');

    if (ERROR_HEADER_STATUSES.has(status)) {
      assertRateLimitHeaders(response, pair + ' ' + status);
      const requestId = response.headers['x-request-id'];
      assert.equal(typeof requestId, 'string', pair + ' ' + status + ' must carry X-Request-Id');
      assert.ok(requestId.length > 0, pair + ' ' + status + ' X-Request-Id must not be empty');
      if (status === '429') {
        const retryAfter = response.headers['retry-after'];
        assert.equal(typeof retryAfter, 'string', pair + ' 429 must carry Retry-After');
        assert.ok(retryAfter.length > 0, pair + ' Retry-After must not be empty');
      }
      exercisedErrorStatuses.add(status);
    }
  }

  for (const status of ['400', '404', '413', '415', '422', '429']) {
    assert.ok(exercisedErrorStatuses.has(status), 'the suite must exercise the ' + status + ' error responses');
  }
});
