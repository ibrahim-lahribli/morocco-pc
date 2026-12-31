'use strict';

// Change 1 v2 MUST HOLD: over 150,000 builds the API returns a clear 503 error
// with no partial result and nothing saved.

const test = require('node:test');
const assert = require('node:assert/strict');
const { Writable } = require('node:stream');

const stub = require('../helpers/stub');
const { CandidateSelectionError, ERROR_CODES } = require('../../../../packages/recommendation-core/src/candidates/errors');

function limitError() {
  return new CandidateSelectionError(
    ERROR_CODES.SEARCH_LIMIT_EXCEEDED,
    'Full-build search exceeded 150000 builds',
    'search_max_builds'
  );
}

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

test('a failed cleanup of an over-limit pass still returns 503, logs both ids and leaves the rows', async () => {
  const lines = [];
  const repository = stub.createRepositoryStub();
  const cleanupError = new Error('permission denied for table recommendation_query');
  cleanupError.code = '42501';
  repository.state.discardError = cleanupError;
  const engine = stub.createEngineStub(async () => {
    throw limitError();
  });
  const app = stub.createTestApp({ repository, engine, logger: logSink(lines) });

  const response = await app.inject({
    method: 'POST',
    url: '/v1/recommendations',
    payload: stub.validBody(),
  });

  assert.equal(response.statusCode, 503, 'the over-limit answer is still the fixed 503');
  const body = response.json();
  assert.equal(body.error, 'SEARCH_LIMIT_EXCEEDED');
  assert.equal(
    body.message,
    'Search exceeded the 150000-build safety limit; no recommendation was returned'
  );
  assert.equal(body.builds, undefined, 'no partial builds in the error body');
  assert.equal(repository.state.discardCalls.length, 1, 'cleanup was attempted');
  assert.deepEqual(repository.state.discardCalls, [
    { profileId: 'prof-1', queryId: stub.QUERY_ROW.id },
  ]);
  assert.equal(repository.state.activeRows.size, 1, 'the profile/query pair remains committed');
  assert.equal(repository.state.activeRows.get('prof-1'), stub.QUERY_ROW.id);
  assert.equal(repository.state.readCalls.length, 0, 'no result was read or returned');

  const cleanupLogs = lines.filter((line) => line.msg === 'failed to discard over-limit recommendation request');
  assert.equal(cleanupLogs.length, 1, 'one error log records the failed cleanup');
  assert.equal(cleanupLogs[0].queryId, stub.QUERY_ROW.id, 'the log names the query id');
  assert.equal(cleanupLogs[0].profileId, 'prof-1', 'the log names the profile id');
  assert.equal(cleanupLogs[0].err.code, '42501', 'the log carries the cleanup error');
});

test('a logger that throws while reporting a failed cleanup still returns the fixed 503', async () => {
  const repository = stub.createRepositoryStub();
  const cleanupError = new Error('permission denied for table recommendation_query');
  cleanupError.code = '42501';
  repository.state.discardError = cleanupError;
  const engine = stub.createEngineStub(async () => {
    throw limitError();
  });
  const app = stub.createTestApp({
    repository,
    engine,
    logger: {
      level: 'warn',
      stream: {
        write(chunk) {
          if (String(chunk).includes('failed to discard over-limit recommendation request')) {
            throw new Error('log sink failed');
          }
        },
      },
    },
  });

  const response = await app.inject({
    method: 'POST',
    url: '/v1/recommendations',
    payload: stub.validBody(),
  });

  assert.equal(response.statusCode, 503, 'the logging failure cannot replace the fixed 503');
  const body = response.json();
  assert.equal(body.error, 'SEARCH_LIMIT_EXCEEDED');
  assert.equal(
    body.message,
    'Search exceeded the 150000-build safety limit; no recommendation was returned'
  );
  assert.equal(body.builds, undefined, 'no partial builds in the error body');
  assert.equal(repository.state.discardCalls.length, 1, 'cleanup was attempted');
  assert.equal(repository.state.activeRows.size, 1, 'the profile/query pair remains committed');
  assert.equal(repository.state.readCalls.length, 0, 'no result was read or returned');
});
