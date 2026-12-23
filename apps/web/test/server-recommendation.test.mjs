import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  SHARED_FETCH_TIMEOUT_MS,
  getSharedRecommendation,
} from "../lib/api/server-recommendation.ts";
import { ApiError } from "../lib/api/errors.ts";

const ID = "22222222-2222-4222-8222-222222222222";
const BODY = readFileSync(
  new URL("../test/fixtures/recommendation-two.json", import.meta.url),
  "utf8",
);

function withBaseUrl(value, run) {
  const saved = process.env.API_BASE_URL;
  return (async () => {
    try {
      if (value === null) delete process.env.API_BASE_URL;
      else process.env.API_BASE_URL = value;
      return await run();
    } finally {
      if (saved === undefined) delete process.env.API_BASE_URL;
      else process.env.API_BASE_URL = saved;
    }
  })();
}

const stubFetch = (response, calls) =>
  async (url, init) => {
    calls.push({ url, init });
    return response;
  };

test("shared read: a 200 body is returned as ok, unchanged", async () => {
  const calls = [];
  const result = await withBaseUrl("https://api.test/", () =>
    getSharedRecommendation(ID, {
      fetchImpl: stubFetch(new Response(BODY, { status: 200 }), calls),
    }),
  );

  assert.equal(result.status, "ok");
  assert.deepEqual(result.data, JSON.parse(BODY));
  assert.equal(calls.length, 1);
  assert.equal(
    calls[0].url,
    `https://api.test/v1/recommendations/${ID}`,
    "the trailing slash is trimmed and the id is the path segment",
  );
  assert.equal(calls[0].init.method, "GET");
  assert.equal(calls[0].init.cache, "no-store");
  assert.deepEqual(calls[0].init.headers, { Accept: "application/json" });
  assert.ok(calls[0].init.signal instanceof AbortSignal);
  assert.equal(calls[0].init.signal.aborted, false);
});

test("shared read: an id is URL-encoded before it reaches the origin", async () => {
  const calls = [];
  await withBaseUrl("https://api.test", () =>
    getSharedRecommendation("a/b c", {
      fetchImpl: stubFetch(new Response(BODY, { status: 200 }), calls),
    }),
  );
  assert.equal(
    calls[0].url,
    "https://api.test/v1/recommendations/a%2Fb%20c",
  );
});

test("shared read: an upstream 404 is not-found, and only an upstream 404 is", async () => {
  const notFound = await withBaseUrl("https://api.test", () =>
    getSharedRecommendation("nope-nope", {
      fetchImpl: stubFetch(
        new Response(JSON.stringify({ error: "NOT_FOUND" }), { status: 404 }),
        [],
      ),
    }),
  );
  assert.deepEqual(notFound, { status: "not-found" });

  for (const [status, kind] of [
    [429, "rate-limited"],
    [503, "unavailable"],
    [500, "server"],
    [502, "server"],
  ]) {
    const error = await withBaseUrl("https://api.test", () =>
      getSharedRecommendation(ID, {
        fetchImpl: stubFetch(
          new Response(
            JSON.stringify({ error: "X", message: "Le service refuse." }),
            {
              status,
              headers: { "retry-after": "30" },
            },
          ),
          [],
        ),
      }).then(
        () => null,
        (caught) => caught,
      ),
    );
    assert.ok(error instanceof ApiError, `status ${status} must throw`);
    assert.equal(error.failure.kind, kind);
    assert.equal(error.failure.status, status);
    assert.equal(error.failure.message, "Le service refuse.");
  }
});

test("shared read: a 429 wait survives on the failure the page throws", async () => {
  const error = await withBaseUrl("https://api.test", () =>
    getSharedRecommendation(ID, {
      fetchImpl: stubFetch(
        new Response("{}", {
          status: 429,
          headers: { "retry-after": "12" },
        }),
        [],
      ),
    }),
  ).catch((caught) => caught);

  assert.ok(error instanceof ApiError);
  assert.equal(error.failure.kind, "rate-limited");
  assert.equal(error.failure.retryAfter, 12);
});

test("shared read: a refused connection is a failure, never a not-found", async () => {
  const error = await withBaseUrl("https://api.test", () =>
    getSharedRecommendation(ID, {
      fetchImpl: async () => {
        throw new TypeError("fetch failed");
      },
    }),
  ).catch((caught) => caught);

  assert.ok(error instanceof ApiError);
  assert.equal(error.failure.kind, "network");
});

test("shared read: an unresponsive upstream is abandoned at the timeout", async () => {
  const started = Date.now();
  const error = await withBaseUrl("https://api.test", () =>
    getSharedRecommendation(ID, {
      timeoutMs: 25,
      fetchImpl: (url, init) =>
        new Promise((_, reject) => {
          // A ref'd watchdog, not a bare pending promise: the signal from
          // AbortSignal.timeout carries an unref'd timer, so a mock that never
          // settles leaves the event loop with nothing to wait on and Node 22's
          // test runner cancels the file instead of waiting for the abort.
          const watchdog = setTimeout(
            () => reject(new Error("the abort signal never fired")),
            3_000,
          );
          init.signal.addEventListener("abort", () => {
            clearTimeout(watchdog);
            reject(init.signal.reason);
          });
        }),
    }),
  ).catch((caught) => caught);

  assert.ok(error instanceof ApiError);
  assert.equal(error.failure.kind, "network");
  assert.ok(Date.now() - started < 2_000, "the timeout actually fired");
  assert.equal(
    SHARED_FETCH_TIMEOUT_MS,
    30_000,
    "pinned to the documented cold-wake window",
  );
});

test("shared read: a 200 that is not a JSON object is a failure", async () => {
  for (const body of ["<html>nope</html>", "", "null", "[]", '"a string"', "5"]) {
    const error = await withBaseUrl("https://api.test", () =>
      getSharedRecommendation(ID, {
        fetchImpl: stubFetch(new Response(body, { status: 200 }), []),
      }),
    ).catch((caught) => caught);

    assert.ok(error instanceof ApiError, `${JSON.stringify(body)} must throw`);
    assert.equal(error.failure.kind, "network");
  }
});

test("shared read: an unset API origin throws without calling fetch", async () => {
  const calls = [];
  const error = await withBaseUrl(null, () =>
    getSharedRecommendation(ID, { fetchImpl: stubFetch(null, calls) }),
  ).catch((caught) => caught);

  assert.equal(calls.length, 0);
  assert.ok(error instanceof ApiError);
  assert.equal(error.failure.kind, "unavailable");
});
