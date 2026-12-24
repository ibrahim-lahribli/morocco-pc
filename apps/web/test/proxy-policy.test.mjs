import assert from "node:assert/strict";
import { test } from "node:test";

import {
  FORWARDED_RESPONSE_HEADERS,
  WEB_PROXY_CLIENT_IP_HEADER,
  WEB_PROXY_SECRET_HEADER,
  proxyRequestHeaders,
  proxyResponseHeaders,
  visitorIpFromCfConnectingIp,
  webProxySecret,
} from "../lib/api/proxy-policy.ts";

const SECRET = "test-web-proxy-secret-not-real";

function withSecret(value, run) {
  const saved = process.env.WEB_PROXY_SECRET;
  return (async () => {
    try {
      if (value === null) delete process.env.WEB_PROXY_SECRET;
      else process.env.WEB_PROXY_SECRET = value;
      return await run();
    } finally {
      if (saved === undefined) delete process.env.WEB_PROXY_SECRET;
      else process.env.WEB_PROXY_SECRET = saved;
    }
  })();
}

test("proxy policy: the visitor IP is one valid CF-Connecting-IP address", () => {
  assert.equal(visitorIpFromCfConnectingIp("203.0.113.9"), "203.0.113.9");
  assert.equal(visitorIpFromCfConnectingIp(" 203.0.113.9 "), "203.0.113.9");
  assert.equal(visitorIpFromCfConnectingIp("2001:db8::1"), "2001:db8::1");
  assert.equal(
    visitorIpFromCfConnectingIp("192.0.2.55, 203.0.113.9"),
    null,
    "a list is not one valid IP",
  );
  assert.equal(visitorIpFromCfConnectingIp("192.0.2.55, not-an-ip"), null, "fail closed");
  assert.equal(visitorIpFromCfConnectingIp("not-an-ip"), null);
  assert.equal(visitorIpFromCfConnectingIp(""), null);
  assert.equal(visitorIpFromCfConnectingIp("   "), null);
  assert.equal(visitorIpFromCfConnectingIp(null), null);
});

test("proxy policy: the secret is read at request time and blank means unset", async () => {
  await withSecret(null, () => assert.equal(webProxySecret(), null));
  await withSecret("", () => assert.equal(webProxySecret(), null));
  await withSecret("   ", () => assert.equal(webProxySecret(), null));
  await withSecret(`  ${SECRET}  `, () => assert.equal(webProxySecret(), SECRET));
});

test("proxy policy: upstream request headers are built fresh with proxy identity", () => {
  const headers = proxyRequestHeaders({
    ifNoneMatch: 'W/"abc"',
    hasBody: true,
    cfConnectingIp: "203.0.113.9",
    secret: SECRET,
  });

  assert.equal(headers.get("accept"), "application/json");
  assert.equal(headers.get("content-type"), "application/json");
  assert.equal(headers.get("if-none-match"), 'W/"abc"');
  assert.equal(headers.get(WEB_PROXY_CLIENT_IP_HEADER), "203.0.113.9");
  assert.equal(headers.get(WEB_PROXY_SECRET_HEADER), SECRET);
  assert.equal(headers.get("cf-connecting-ip"), null, "the browser-facing header is not relayed");
  assert.equal(headers.get("x-forwarded-for"), null);
  assert.equal(headers.get("true-client-ip"), null);
  assert.equal(headers.get("x-real-ip"), null);
});

test("proxy policy: no secret or no valid visitor IP sends no identity headers", () => {
  const withoutSecret = proxyRequestHeaders({
    ifNoneMatch: null,
    hasBody: false,
    cfConnectingIp: "203.0.113.9",
    secret: null,
  });
  assert.equal(withoutSecret.get(WEB_PROXY_CLIENT_IP_HEADER), null);
  assert.equal(withoutSecret.get(WEB_PROXY_SECRET_HEADER), null);

  for (const invalid of ["not-an-ip", "", "192.0.2.55, 203.0.113.9", null]) {
    const noIp = proxyRequestHeaders({
      ifNoneMatch: null,
      hasBody: false,
      cfConnectingIp: invalid,
      secret: SECRET,
    });
    assert.equal(noIp.get(WEB_PROXY_CLIENT_IP_HEADER), null);
    assert.equal(noIp.get(WEB_PROXY_SECRET_HEADER), null);
  }
});

test("proxy policy: cache validators, limits and errors come back; other headers are dropped", () => {
  const upstream = new Headers({
    "content-type": "application/json",
    "cache-control": "public, max-age=30, stale-while-revalidate=120",
    etag: 'W/"abc"',
    "x-ratelimit-limit": "30",
    "x-ratelimit-remaining": "29",
    "x-ratelimit-reset": "60",
    "retry-after": "4",
    "x-request-id": "req-1",
    "set-cookie": "a=b",
    "x-internal-secret": "drop-me",
  });

  const headers = proxyResponseHeaders(upstream);
  assert.deepEqual(
    [...headers.keys()].sort(),
    [...FORWARDED_RESPONSE_HEADERS].sort(),
  );
  assert.equal(headers.get("cache-control"), "public, max-age=30, stale-while-revalidate=120");
  assert.equal(headers.get("etag"), 'W/"abc"');
  assert.equal(headers.get("x-ratelimit-remaining"), "29");
  assert.equal(headers.get("set-cookie"), null);
  assert.equal(headers.get("x-internal-secret"), null);
});
