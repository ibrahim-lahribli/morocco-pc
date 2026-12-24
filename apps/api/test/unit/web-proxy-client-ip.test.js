'use strict';

/**
 * apps/api/test/unit/web-proxy-client-ip.test.js - M-05 option B.
 *
 * The browser-facing web proxy sends the visitor IP in `X-Client-IP` and
 * authenticates with `X-Web-Proxy-Secret`. The API uses that IP for rate
 * limiting only when the configured secret matches in constant time. A missing
 * or wrong secret, an unconfigured server secret, or an invalid IP leaves the
 * limiter on `request.ip` exactly as before.
 *
 * These tests pin the behavioural consequence (separate buckets, shared bucket,
 * spoofed headers ignored) and that the secret never reaches a log line.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { Writable } = require('node:stream');

const stub = require('../helpers/stub');
const { parseWebProxySecret } = require('../../src/app');

const POST_LIMIT = 30;
const SECRET = 'test-web-proxy-secret-not-real';
const SECRET_HEADER = 'x-web-proxy-secret';
const CLIENT_IP_HEADER = 'x-client-ip';
const CLIENT_A = '203.0.113.9';
const CLIENT_B = '198.51.100.7';

function postWith(app, headers) {
  return app.inject({
    method: 'POST',
    url: '/v1/recommendations',
    payload: stub.validBody(),
    headers: headers || {},
  });
}

function validSecretHeaders(clientIp, extra) {
  return Object.assign({
    [SECRET_HEADER]: SECRET,
    [CLIENT_IP_HEADER]: clientIp,
  }, extra || {});
}

function assertServed(response, label) {
  assert.ok(
    response.statusCode === 200 || response.statusCode === 201,
    label + ': unexpected status ' + response.statusCode
  );
}

test('parseWebProxySecret: empty or non-string disables the trusted path', () => {
  for (const value of [undefined, null, false, 5, '', '   ']) {
    assert.equal(parseWebProxySecret(value), null, 'expected null for ' + JSON.stringify(value));
  }
  assert.equal(parseWebProxySecret('  ' + SECRET + '  '), SECRET);
});

test('valid secret: two visitors get separate buckets', async () => {
  const app = stub.createTestApp({ env: { WEB_PROXY_SECRET: SECRET } });

  for (let index = 0; index < POST_LIMIT; index += 1) {
    assertServed(await postWith(app, validSecretHeaders(CLIENT_A)), 'A request ' + (index + 1));
    assertServed(await postWith(app, validSecretHeaders(CLIENT_B)), 'B request ' + (index + 1));
  }

  assert.equal(
    (await postWith(app, validSecretHeaders(CLIENT_A))).statusCode,
    429,
    'visitor A is over its own 30'
  );
  assert.equal(
    (await postWith(app, validSecretHeaders(CLIENT_B))).statusCode,
    429,
    'visitor B is over its own 30'
  );
});

test('valid secret: two visitors do not share the first responses either', async () => {
  const app = stub.createTestApp({ env: { WEB_PROXY_SECRET: SECRET } });
  const first = await postWith(app, validSecretHeaders(CLIENT_A));
  const second = await postWith(app, validSecretHeaders(CLIENT_B));
  assert.equal(first.headers['x-ratelimit-remaining'], '29');
  assert.equal(second.headers['x-ratelimit-remaining'], '29');
});

test('wrong secret: X-Client-IP and X-Forwarded-For are ignored, one shared bucket', async () => {
  const app = stub.createTestApp({ env: { WEB_PROXY_SECRET: SECRET } });
  let firstLimitedAt = -1;

  for (let index = 0; index <= POST_LIMIT; index += 1) {
    const response = await postWith(app, {
      [SECRET_HEADER]: 'wrong-secret',
      [CLIENT_IP_HEADER]: index % 2 === 0 ? CLIENT_A : CLIENT_B,
      'x-forwarded-for': index % 2 === 0 ? CLIENT_B : CLIENT_A,
    });
    if (response.statusCode === 429) {
      firstLimitedAt = index;
      break;
    }
    assertServed(response, 'request ' + (index + 1));
  }

  assert.equal(firstLimitedAt, POST_LIMIT, 'a wrong secret must not mint a bucket');
});

test('missing secret header: X-Client-IP is ignored, one shared bucket', async () => {
  const app = stub.createTestApp({ env: { WEB_PROXY_SECRET: SECRET } });
  let firstLimitedAt = -1;

  for (let index = 0; index <= POST_LIMIT; index += 1) {
    const response = await postWith(app, {
      [CLIENT_IP_HEADER]: index % 2 === 0 ? CLIENT_A : CLIENT_B,
    });
    if (response.statusCode === 429) {
      firstLimitedAt = index;
      break;
    }
    assertServed(response, 'request ' + (index + 1));
  }

  assert.equal(firstLimitedAt, POST_LIMIT, 'no secret means the pre-existing bucket');
});

test('server secret unset: even a matching-looking header pair is ignored', async () => {
  const app = stub.createTestApp({ env: {} });
  let firstLimitedAt = -1;

  for (let index = 0; index <= POST_LIMIT; index += 1) {
    const response = await postWith(app, validSecretHeaders(index % 2 === 0 ? CLIENT_A : CLIENT_B));
    if (response.statusCode === 429) {
      firstLimitedAt = index;
      break;
    }
    assertServed(response, 'request ' + (index + 1));
  }

  assert.equal(firstLimitedAt, POST_LIMIT, 'without WEB_PROXY_SECRET the path stays off');
});

test('spoofed headers without the secret cannot spend or mint a visitor bucket', async () => {
  const app = stub.createTestApp({ env: { WEB_PROXY_SECRET: SECRET } });

  for (let index = 0; index < POST_LIMIT; index += 1) {
    assertServed(await postWith(app, validSecretHeaders(CLIENT_A)), 'real A ' + (index + 1));
  }
  assert.equal((await postWith(app, validSecretHeaders(CLIENT_A))).statusCode, 429);

  // An unauthenticated caller claiming A is still in the socket-address bucket,
  // which has not been spent by A's valid-secret traffic.
  const spoofA = await postWith(app, { [CLIENT_IP_HEADER]: CLIENT_A });
  assertServed(spoofA, 'spoofed A without the secret');
  assert.equal(spoofA.headers['x-ratelimit-remaining'], '29');

  // A valid secret with browser-written X-Forwarded-For or True-Client-IP
  // headers still counts against the X-Client-IP the proxy named.
  const spoofPrefix = await postWith(app, validSecretHeaders(CLIENT_B, {
    'x-forwarded-for': '192.0.2.55',
    'true-client-ip': CLIENT_A,
  }));
  assertServed(spoofPrefix, 'valid B with spoofed XFF and True-Client-IP');
  assert.equal(spoofPrefix.headers['x-ratelimit-remaining'], '29');
});

test('valid secret but invalid client IP falls back to request.ip and never to XFF or True-Client-IP', async () => {
  const app = stub.createTestApp({ env: { WEB_PROXY_SECRET: SECRET } });
  assertServed(await postWith(app, validSecretHeaders('not-an-ip')), 'invalid IP first');
  const second = await postWith(app, validSecretHeaders('198.51.100.7, 203.0.113.9', {
    'x-forwarded-for': CLIENT_A,
    'true-client-ip': CLIENT_B,
  }));
  assertServed(second, 'chain in X-Client-IP');
  assert.equal(second.headers['x-ratelimit-remaining'], '28', 'both fall back to one socket bucket');
});

function logSink(lines) {
  return {
    level: 'trace',
    stream: new Writable({
      write(chunk, _encoding, callback) {
        for (const raw of chunk.toString().split('\n')) {
          const line = raw.trim();
          if (line !== '') lines.push(JSON.parse(line));
        }
        callback();
      },
    }),
  };
}

test('the web-proxy secret never reaches the log stream', async () => {
  const lines = [];
  const app = stub.createTestApp({
    env: { WEB_PROXY_SECRET: SECRET },
    logger: logSink(lines),
  });

  const response = await app.inject({
    method: 'POST',
    url: '/v1/recommendations',
    headers: {
      'content-type': 'application/json',
      ...validSecretHeaders(CLIENT_A, { 'content-length': '500' }),
    },
    payload: JSON.stringify(stub.validBody()),
  });

  assert.equal(response.statusCode, 400, 'the truncated body still warns');
  assert.ok(lines.length > 0, 'the request produced log output');
  assert.ok(!JSON.stringify(lines).includes(SECRET), 'no log line may carry the secret');
  assert.ok(!JSON.stringify(lines).includes(CLIENT_A), 'no log line may carry the supplied client IP');
});
