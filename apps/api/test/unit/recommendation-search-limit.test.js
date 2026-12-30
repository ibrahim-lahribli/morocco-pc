'use strict';

// Change 1 v2 MUST HOLD: over 150,000 builds the API returns a clear 503 error
// with no partial result and nothing saved.

const test = require('node:test');
const assert = require('node:assert/strict');

const stub = require('../helpers/stub');
const { CandidateSelectionError, ERROR_CODES } = require('../../../../packages/recommendation-core/src/candidates/errors');

function limitError() {
  return new CandidateSelectionError(
    ERROR_CODES.SEARCH_LIMIT_EXCEEDED,
    'Full-build search exceeded 150000 builds',
    'search_max_builds'
  );
}

test('SEARCH_LIMIT_EXCEEDED from the engine is a 503 with the fixed error body and no persisted result read', async () => {
  let runCalls = 0;
  const repository = stub.createRepositoryStub();
  const engine = stub.createEngineStub(async () => {
    runCalls += 1;
    throw limitError();
  });
  const app = stub.createTestApp({ repository, engine });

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
  assert.equal(body.builds, undefined, 'no partial builds in the error body');
  assert.equal(runCalls, 1, 'the engine pass was attempted');
  assert.equal(repository.state.createCalls.length, 1, 'the query row was created before the pass');
  assert.deepEqual(repository.state.discardCalls, [
    { profileId: 'prof-1', queryId: stub.QUERY_ROW.id },
  ], 'the profile/query pair created by this request was discarded');
  assert.equal(repository.state.activeRows.size, 0, 'no profile or query row remains for this request');
  assert.equal(repository.state.readCalls.length, 0, 'no result was read or returned');
});

test('a failed cleanup of an over-limit pass is an explicit 500, not a misleading success', async () => {
  const repository = stub.createRepositoryStub();
  repository.state.discardError = new Error('cleanup failed');
  const engine = stub.createEngineStub(async () => {
    throw limitError();
  });
  const app = stub.createTestApp({ repository, engine });

  const response = await app.inject({
    method: 'POST',
    url: '/v1/recommendations',
    payload: stub.validBody(),
  });

  assert.equal(response.statusCode, 500);
  assert.equal(response.json().error, 'INTERNAL_ERROR');
  assert.equal(repository.state.discardCalls.length, 1, 'cleanup was attempted');
  assert.equal(repository.state.readCalls.length, 0, 'no result was read or returned');
});
