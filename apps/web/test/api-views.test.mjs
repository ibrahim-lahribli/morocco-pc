import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  budgetFigures,
  budgetStopsOf,
  buildForKey,
  compatibilityOf,
  normalizeBuilds,
  presetFor,
  signedDelta,
  sumPrices,
} from "../lib/api/views.ts";
import { failureFromResponse } from "../lib/api/errors.ts";
import { USAGE_TO_USE_CASE } from "../lib/constants.ts";
import { sharePath, shareUrl, whatsappShareUrl } from "../lib/configuration.ts";

const fixture = (name) =>
  JSON.parse(
    readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), "utf8"),
  );

const two = normalizeBuilds(fixture("recommendation-two").builds);
const one = normalizeBuilds(fixture("recommendation-one").builds);
const empty = normalizeBuilds(fixture("recommendation-empty").builds);
const unknown = normalizeBuilds(fixture("recommendation-unknown").builds);

test("rule A: builds are ordered by strategy_key, BALANCED first", () => {
  assert.deepEqual(
    two.map((build) => build.key),
    ["BALANCED", "PERFORMANCE"],
  );
  assert.equal(two[0].recommended, true);
  assert.equal(two[1].recommended, false);
});

test("rule A: each strategy carries its mandated one-liner", () => {
  const descriptions = Object.fromEntries(
    [...two, ...unknown]
      .filter((build) => build.key !== null)
      .map((build) => [build.key, build.description]),
  );
  assert.equal(descriptions.BALANCED, "Le meilleur score global.");
  assert.equal(
    descriptions.PERFORMANCE,
    "Le meilleur score parmi les configurations qui utilisent au moins 85 % du budget.",
  );
  assert.equal(
    descriptions.VALUE,
    "Le meilleur score par dirham dépensé.",
  );
});

test("rule A: the delta is against BALANCED and may be negative", () => {
  const performance = two.find((build) => build.key === "PERFORMANCE");
  assert.equal(performance.delta, -101);
  assert.equal(signedDelta(performance.delta), "−101 MAD");
  assert.equal(signedDelta(730), "+730 MAD");
});

test("rule A: a build with no key sorts last, neutral, no badge and no delta", () => {
  assert.deepEqual(
    unknown.map((build) => build.key),
    ["VALUE", null],
  );
  const neutral = unknown[1];
  assert.equal(neutral.label, "Configuration proposée");
  assert.equal(neutral.recommended, false);
  assert.equal(neutral.delta, null);
  assert.equal(signedDelta(neutral.delta), null);
  assert.equal(unknown[0].delta, null, "no BALANCED build means no delta");
});

test("rule A: 0, 1 and 2 builds are all representable", () => {
  assert.equal(empty.length, 0);
  assert.equal(one.length, 1);
  assert.equal(one[0].recommended, true);
  assert.equal(two.length, 2);
  assert.equal(buildForKey([], "BALANCED"), undefined);
  assert.equal(buildForKey(two, "PERFORMANCE").key, "PERFORMANCE");
});

test("rule A: malformed builds shapes degrade to an empty view, never a throw", () => {
  for (const malformed of [undefined, null, 42, "nope", {}, { builds: [] }]) {
    assert.deepEqual(normalizeBuilds(malformed), []);
  }

  const views = normalizeBuilds([
    { rank: 1, strategy_key: "BALANCED", total_price: 1000, compatibility_status: "PASS" },
    { rank: 2, strategy_key: "VALUE", total_price: 2000, compatibility_status: "PASS", components: null },
    { rank: 3, strategy_key: "PERFORMANCE", total_price: 3000, compatibility_status: "PASS", components: "bad" },
  ]);
  assert.equal(views.length, 3);
  for (const view of views) {
    assert.deepEqual(view.components, []);
    assert.equal(view.count, 0);
    assert.deepEqual(view.groups, []);
  }
  assert.equal(views[0].total, 1000);
});

test("rule A: unreadable build and component entries are skipped", () => {
  const views = normalizeBuilds([
    null,
    42,
    {
      rank: 1,
      strategy_key: "BALANCED",
      strategy_label: 123,
      total_price: 1000,
      components: [
        null,
        7,
        { role: "CPU" },
        { role: "CPU", name: "A", price_used: 1000 },
        { role: "GPU", name: "B", price_used: "bad" },
      ],
    },
  ]);
  assert.equal(views.length, 1);
  assert.equal(views[0].label, "\u00c9quilibr\u00e9e");
  assert.equal(views[0].count, 2);
  assert.equal(views[0].total, 1000);
  assert.equal(views[0].components[0].name, "A");
  assert.equal(views[0].components[1].price, null);
});

test("rule A: arrays inside builds and components are not records", () => {
  const views = normalizeBuilds([
    [],
    ["malformed"],
    {
      rank: 1,
      strategy_key: "BALANCED",
      total_price: 1000,
      compatibility_status: "PASS",
      components: [
        [],
        ["malformed"],
        { role: "CPU", name: "A", price_used: 1000 },
      ],
    },
  ]);
  assert.equal(views.length, 1);
  assert.equal(views[0].key, "BALANCED");
  assert.equal(views[0].count, 1);
  assert.equal(views[0].components[0].name, "A");
});

test("rule B: the role split covers the nine engine roles", () => {
  const balanced = buildForKey(two, "BALANCED");
  assert.deepEqual(
    balanced.groups.map((group) => group.title),
    ["Performances", "Plateforme & boîtier"],
  );
  assert.equal(balanced.groups[0].components.length, 4);
  assert.equal(balanced.groups[1].components.length, 4);
  assert.equal(balanced.count, 8);
  assert.equal(sumPrices(balanced.groups[0].components), 5157);
  assert.equal(sumPrices(balanced.groups[1].components), 2820);
});

test("rule B: the count is components.length, never a fixed 8", () => {
  const short = normalizeBuilds([
    {
      rank: 1,
      strategy_key: "BALANCED",
      total_price: 1000,
      compatibility_status: "PASS",
      components: [{ role: "CPU", name: "A", price_used: 1000 }],
    },
  ]);
  assert.equal(short[0].count, 1);
  assert.equal(short[0].groups.length, 1);
});

test("rule B: nine components keep the split and the sums honest", () => {
  const nine = normalizeBuilds(fixture("recommendation-nine").builds)[0];
  assert.equal(nine.count, 9);
  assert.deepEqual(
    nine.groups.map((group) => group.components.length),
    [5, 4],
  );
  assert.equal(
    nine.groups[0].components.filter((item) => item.role === "SSD_SECONDARY")
      .length,
    1,
  );
  assert.equal(sumPrices(nine.groups[0].components), 5567);
  assert.equal(sumPrices(nine.groups[1].components), 2820);
  assert.equal(nine.total, 8387);
});

test("rule B: a null price is unavailable and leaves the sums alone", () => {
  const view = normalizeBuilds([
    {
      rank: 1,
      strategy_key: "BALANCED",
      total_price: null,
      compatibility_status: "PASS",
      components: [
        { role: "CPU", name: "A", price_used: null },
        { role: "GPU", name: "B", price_used: 500 },
      ],
    },
  ])[0];
  assert.equal(view.total, null);
  assert.equal(view.components[0].price, null);
  assert.equal(sumPrices(view.components), 500);
  assert.equal(
    sumPrices([{ role: "CPU", label: "Processeur", name: "A", price: null }]),
    null,
    "a group with no price has no total, never 0",
  );
  assert.equal(sumPrices([]), null);
  assert.deepEqual(budgetFigures(10000, null), { share: null, remaining: null });
});

test("rule D: PASS reassures; every other status warns and names itself", () => {
  const pass = compatibilityOf("PASS", 8);
  assert.equal(pass.tone, "ok");
  assert.match(pass.detail, /8 composants/);

  for (const status of ["FAIL", "UNKNOWN", "CONDITIONAL", "SOMETHING", null]) {
    const state = compatibilityOf(status, 8);
    assert.equal(state.tone, "warning", `${status}`);
    assert.match(state.detail, new RegExp(status ?? "inconnu"));
  }
});

test("rule B: budget figures guard zero and over-budget values", () => {
  assert.deepEqual(budgetFigures(0, 5000), { share: null, remaining: null });
  assert.deepEqual(budgetFigures(-100, 5000), { share: null, remaining: null });
  assert.deepEqual(budgetFigures(10000, 10000), {
    share: 100,
    remaining: 0,
  });
  assert.deepEqual(budgetFigures(10000, 12500), {
    share: 125,
    remaining: -2500,
  });
});

test("share helpers encode the public route and guard a missing link", () => {
  assert.equal(sharePath("abc"), "/c/abc");
  assert.equal(sharePath("a/b"), "/c/a%2Fb");
  assert.equal(shareUrl(""), null);
  assert.equal(shareUrl("abc"), "/c/abc");
  const message = "Total 1 000 MAD — https://example.test/c/abc";
  const wa = whatsappShareUrl("https://example.test/c/abc", message);
  assert.ok(wa?.startsWith("https://wa.me/?text="));
  assert.equal(new URL(wa ?? "").searchParams.get("text"), message);
  assert.equal(whatsappShareUrl(null, message), null);
});

test("rule C: stops come from the API, with a fallback that never crashes", () => {
  assert.deepEqual(budgetStopsOf([12000, 8000, 10000]).stops, [
    8000, 10000, 12000,
  ]);
  assert.equal(budgetStopsOf([12000, 8000, 10000]).fallback, false);
  assert.equal(budgetStopsOf([]).fallback, true);
  assert.ok(budgetStopsOf(undefined).stops.length > 0);
});

test("rule C: a preset is selected by its exact amount", () => {
  const presets = fixture("presets").presets;
  assert.equal(
    presetFor(presets, 10000).recommendation_id,
    "11111111-1111-4111-8111-111111111111",
  );
  assert.equal(presetFor(presets, 11000), undefined);
});

test("rule B: usage values are the three the API serves", () => {
  assert.deepEqual(Object.values(USAGE_TO_USE_CASE), [
    "GAMING",
    "OFFICE",
    "WORKSTATION",
  ]);
  assert.deepEqual(
    fixture("meta-options").use_cases.map((item) => item.value),
    Object.values(USAGE_TO_USE_CASE),
  );
});

test("rule D: 422 carries field errors, 429 a countdown, 503 one state", () => {
  const missing = failureFromResponse(422, JSON.stringify(fixture("error-422")), new Headers());
  assert.equal(missing.kind, "validation");
  assert.deepEqual(missing.details, [
    { field: "budget_amount", message: "Doit être strictement positif." },
  ]);
  assert.equal(missing.requestId, undefined);

  const limited = failureFromResponse(429, "{}", new Headers({ "retry-after": "30" }));
  assert.equal(limited.kind, "rate-limited");
  assert.equal(limited.retryAfter, 30);
  assert.equal(failureFromResponse(429, "{}", new Headers()).retryAfter, 60);

  const unavailable = failureFromResponse(503, JSON.stringify(fixture("error-503")), new Headers());
  assert.equal(unavailable.kind, "unavailable");
});
