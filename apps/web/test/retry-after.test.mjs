import assert from "node:assert/strict";
import { test } from "node:test";

import { failureFromResponse, parseRetryAfter } from "../lib/api/errors.ts";

/** A second-resolution instant, so an HTTP-date round-trips exactly. */
const NOW = Date.parse("2026-12-23T10:00:00.000Z");
const httpDate = (offsetSeconds) =>
  new Date(NOW + offsetSeconds * 1000).toUTCString();

test("retry-after: a delay-seconds value is kept as whole seconds", () => {
  assert.equal(parseRetryAfter("30", NOW), 30);
  assert.equal(parseRetryAfter("2", NOW), 2);
  assert.equal(parseRetryAfter("7", NOW), 7);
  assert.equal(parseRetryAfter("0.5", NOW), 1, "a fraction rounds up, never to zero");
  assert.equal(parseRetryAfter(" 45 ", NOW), 45, "surrounding blanks are tolerated");
});

test("retry-after: zero means retry now", () => {
  assert.equal(parseRetryAfter("0", NOW), 0);
});

test("retry-after: absent, blank or unparsable means the 60 second default", () => {
  assert.equal(parseRetryAfter(null, NOW), 60);
  assert.equal(parseRetryAfter(undefined, NOW), 60);
  assert.equal(parseRetryAfter("", NOW), 60);
  assert.equal(parseRetryAfter("   ", NOW), 60);
  assert.equal(parseRetryAfter("soon", NOW), 60);
  assert.equal(parseRetryAfter("-5", NOW), 60, "a negative delay is not a delay");
});

test("retry-after: an HTTP-date is measured against now", () => {
  assert.equal(parseRetryAfter(httpDate(5), NOW), 5);
  assert.equal(parseRetryAfter(httpDate(3600), NOW), 3600);
  assert.equal(parseRetryAfter(httpDate(0), NOW), 0);
  assert.equal(
    parseRetryAfter(httpDate(-120), NOW),
    0,
    "a date already passed is no wait at all",
  );
});

test("retry-after: a 429 failure carries the parsed wait", () => {
  const limited = failureFromResponse(
    429,
    "{}",
    new Headers({ "retry-after": "30" }),
  );
  assert.equal(limited.kind, "rate-limited");
  assert.equal(limited.retryAfter, 30);

  assert.equal(failureFromResponse(429, "{}", new Headers()).retryAfter, 60);
  assert.equal(
    failureFromResponse(429, "{}", new Headers({ "retry-after": "soon" }))
      .retryAfter,
    60,
  );
});

test("retry-after: only a 429 reads the header", () => {
  assert.equal(
    failureFromResponse(
      503,
      "{}",
      new Headers({ "retry-after": "30" }),
    ).retryAfter,
    undefined,
  );
});
