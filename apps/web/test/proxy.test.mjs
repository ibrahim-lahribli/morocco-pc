import assert from "node:assert/strict";
import { test } from "node:test";

import { ALLOWED_PATHS, isAllowedPath } from "../lib/api/paths.ts";
import { apiBaseUrl } from "../lib/api/base-url.ts";

const SAMPLES = {
  slug: "amd-ryzen-5-5600",
  id: "22222222-2222-4222-8222-222222222222",
  rank: "1",
};

/** `/v1/recommendations/{id}/builds/{rank}/swap` -> concrete segments. */
function segmentsOf(path) {
  return path
    .split("/")
    .filter(Boolean)
    .map((part) => SAMPLES[part.replace(/[{}]/g, "")] ?? part);
}

test("proxy: every allowlisted path resolves against a concrete instance", () => {
  assert.equal(ALLOWED_PATHS.length, 10);
  for (const path of ALLOWED_PATHS) {
    assert.ok(isAllowedPath(segmentsOf(path)), `${path} must be forwarded`);
  }
});

test("proxy: an unlisted or empty path is refused", () => {
  assert.equal(isAllowedPath([]), false);
  assert.equal(isAllowedPath(["v1"]), false);
  assert.equal(isAllowedPath(["v1", "bogus"]), false);
  assert.equal(isAllowedPath(["v1", "presets", "extra"]), false);
  assert.equal(isAllowedPath(["v1", "recommendations", SAMPLES.id, "builds", SAMPLES.rank, "swap", "again"]), false);
});

test("proxy: a dot or an encoded separator cannot smuggle a segment", () => {
  assert.equal(isAllowedPath(["v1", "catalog", "products", "foo.bar"]), false);
  assert.equal(isAllowedPath(["v1", "recommendations", "..", "swap"]), false);
  assert.equal(isAllowedPath(["v1", "recommendations", "a%2Fb"]), false);
  assert.equal(isAllowedPath(["v1", "health "]), false);
});

test("proxy: an unset or empty API origin returns null, never a default", () => {
  const saved = process.env.NEXT_PUBLIC_API_BASE_URL;
  try {
    delete process.env.NEXT_PUBLIC_API_BASE_URL;
    assert.equal(apiBaseUrl(), null);
    process.env.NEXT_PUBLIC_API_BASE_URL = "";
    assert.equal(apiBaseUrl(), null);
    process.env.NEXT_PUBLIC_API_BASE_URL = "   ";
    assert.equal(apiBaseUrl(), null);
  } finally {
    if (saved === undefined) delete process.env.NEXT_PUBLIC_API_BASE_URL;
    else process.env.NEXT_PUBLIC_API_BASE_URL = saved;
  }
});

test("proxy: a set API origin is trimmed of trailing slashes", () => {
  const saved = process.env.NEXT_PUBLIC_API_BASE_URL;
  try {
    process.env.NEXT_PUBLIC_API_BASE_URL = "https://api.test/";
    assert.equal(apiBaseUrl(), "https://api.test");
    process.env.NEXT_PUBLIC_API_BASE_URL = " http://127.0.0.1:3000// ";
    assert.equal(apiBaseUrl(), "http://127.0.0.1:3000");
  } finally {
    if (saved === undefined) delete process.env.NEXT_PUBLIC_API_BASE_URL;
    else process.env.NEXT_PUBLIC_API_BASE_URL = saved;
  }
});
