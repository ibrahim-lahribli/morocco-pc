'use strict';

/**
 * apps/api/test/unit/request-id.test.js - every API response carries an
 * `X-Request-Id` header matching the request id in the server logs.
 *
 * DB-free. The id is minted by the server; a client-supplied `X-Request-Id`
 * request header is ignored.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { Writable } = require('node:stream');

const stub = require('../helpers/stub');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function header(response) {
  return response.headers['x-request-id'];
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

test('a 200 response carries a server-generated X-Request-Id header', async () => {
  const app = stub.createTestApp();
  const response = await app.inject({ method: 'GET', url: '/v1/health' });

  assert.equal(response.statusCode, 200);
  assert.match(header(response), UUID);
});

test('a 404 response carries an X-Request-Id header', async () => {
  const app = stub.createTestApp();
  const response = await app.inject({ method: 'GET', url: '/v1/does-not-exist' });

  assert.equal(response.statusCode, 404);
  assert.match(header(response), UUID);
});

test('a 429 response carries the same X-Request-Id as its body request_id', async () => {
  const app = stub.createTestApp();
  let limited = null;

  for (let index = 0; index <= 30; index += 1) {
    const response = await app.inject({
      method: 'POST',
      url: '/v1/recommendations',
      payload: stub.validBody(),
    });
    if (response.statusCode === 429) {
      limited = response;
      break;
    }
  }

  assert.ok(limited, 'the request past the limit must answer 429');
  assert.match(header(limited), UUID);
  assert.equal(limited.json().request_id, header(limited));
});

test('the malformed-URL 400 carries an X-Request-Id header', async () => {
  const app = stub.createTestApp();
  const response = await app.inject({ method: 'GET', url: '/v1/catalog/products/%zz' });

  assert.equal(response.statusCode, 400);
  assert.match(header(response), UUID);
});

test('two requests receive different X-Request-Id values', async () => {
  const app = stub.createTestApp();
  const first = await app.inject({ method: 'GET', url: '/v1/health' });
  const second = await app.inject({ method: 'GET', url: '/v1/health' });

  assert.match(header(first), UUID);
  assert.match(header(second), UUID);
  assert.notEqual(header(first), header(second));
});

test('a client-sent X-Request-Id request header is not reused', async () => {
  const app = stub.createTestApp();
  const response = await app.inject({
    method: 'GET',
    url: '/v1/health',
    headers: { 'x-request-id': 'client-supplied-id' },
  });

  assert.equal(response.statusCode, 200);
  assert.match(header(response), UUID);
  assert.notEqual(header(response), 'client-supplied-id');
});

test('the X-Request-Id header matches the request id in the server log', async () => {
  const lines = [];
  const app = stub.createTestApp({ logger: logSink(lines) });
  const response = await app.inject({ method: 'GET', url: '/v1/catalog/products/%zz' });

  assert.equal(response.statusCode, 400);
  assert.match(header(response), UUID);
  assert.equal(lines.length, 1);
  assert.equal(lines[0].request_id, header(response));
  assert.equal(lines[0].reqId, header(response));
});

test('a 500 response header matches the body request_id', async () => {
  const engine = stub.createEngineStub(async () => {
    throw new Error('boom');
  });
  const app = stub.createTestApp({ engine });
  const response = await app.inject({
    method: 'POST',
    url: '/v1/recommendations',
    payload: stub.validBody(),
  });

  assert.equal(response.statusCode, 500);
  assert.match(header(response), UUID);
  assert.equal(response.json().request_id, header(response));
});
