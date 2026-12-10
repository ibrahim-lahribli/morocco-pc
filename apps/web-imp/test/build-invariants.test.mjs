import assert from "node:assert/strict";
import { test } from "node:test";

/**
 * The step-2/step-3 arithmetic, proven where it is written.
 *
 * The proposal card shows four of its eight components unpriced — the design
 * draws them that way — so a browser test cannot add the visible rows up and
 * check the headline. That leaves this file as the guard that every displayed
 * total, share and remainder is still what the component rows say it is. It
 * loads `lib/proposal.ts` directly, which is why that module imports its own
 * directory with an explicit extension.
 *
 * The expected figures below are the approved design's. Changing one here
 * without changing the fixture beside it is the drift this test exists to catch.
 */
import {
  ALTERNATIVES,
  CHOICE_ORDER,
  CHOICES,
  COMPONENT_COUNT,
  HEADLINE_COMPONENTS,
  PROPOSAL_TOTAL,
  REMAINING_COMPONENTS,
  buildFor,
  sumPrices,
} from "../lib/proposal.ts";

const PROPOSAL_BUDGET = 10000;

const EXPECTED = {
  proposal: { total: 8910, delta: 0, share: 89, remaining: 1090 },
  graphics: { total: 9640, delta: 730, share: 96, remaining: 360 },
  memory: { total: 9680, delta: 770, share: 97, remaining: 320 },
};

const BASE_KINDS = [
  ...HEADLINE_COMPONENTS,
  ...REMAINING_COMPONENTS,
].map((component) => component.kind);

test("every choice is offered, and only once", () => {
  assert.deepEqual([...CHOICE_ORDER].sort(), Object.keys(CHOICES).sort());
  assert.equal(CHOICE_ORDER[0], "proposal");
  assert.equal(CHOICES.proposal.recommended, true);
  assert.deepEqual(
    CHOICE_ORDER.filter((id) => CHOICES[id].recommended),
    ["proposal"],
  );
  assert.equal(CHOICE_ORDER.length, ALTERNATIVES.length + 1);
});

test("each choice's figures follow from its own rows", () => {
  for (const id of CHOICE_ORDER) {
    const choice = CHOICES[id];
    const total = sumPrices(choice.components);

    assert.equal(total, choice.total, `${id}: total is not its rows`);
    assert.equal(
      total - PROPOSAL_TOTAL,
      choice.delta,
      `${id}: delta is not the difference of the two totals`,
    );
    assert.equal(
      choice.budgetShare,
      Math.round((total / PROPOSAL_BUDGET) * 100),
      `${id}: share is not the total over the budget`,
    );
    assert.equal(
      choice.budgetRemaining,
      PROPOSAL_BUDGET - total,
      `${id}: remainder is not the budget minus the total`,
    );
  }
});

test("the three builds are the ones the design shows", () => {
  for (const id of CHOICE_ORDER) {
    const choice = CHOICES[id];
    const expected = EXPECTED[id];

    assert.equal(choice.total, expected.total, `${id}: total drifted`);
    assert.equal(choice.delta, expected.delta, `${id}: delta drifted`);
    assert.equal(choice.budgetShare, expected.share, `${id}: share drifted`);
    assert.equal(
      choice.budgetRemaining,
      expected.remaining,
      `${id}: remainder drifted`,
    );
  }
});

test("an alternative substitutes rows, it never adds or drops one", () => {
  for (const id of CHOICE_ORDER) {
    const rows = buildFor(id);

    assert.equal(rows.length, COMPONENT_COUNT, `${id}: row count changed`);
    assert.deepEqual(
      rows.map((row) => row.kind),
      BASE_KINDS,
      `${id}: rows are no longer the eight base components, in order`,
    );

    for (const row of rows) {
      assert.ok(
        BASE_KINDS.includes(row.kind),
        `${id}: ${row.kind} is not a base component`,
      );
      assert.ok(row.price > 0, `${id}: ${row.kind} lost its price`);
      assert.ok(row.name.length > 0, `${id}: ${row.kind} lost its name`);
    }
  }
});

test("only the rows an alternative names come back marked changed", () => {
  const changedByChoice = Object.fromEntries(
    ALTERNATIVES.map((alternative) => [
      alternative.id,
      alternative.changes.map((change) => change.kind).sort(),
    ]),
  );

  for (const id of CHOICE_ORDER) {
    const changed = buildFor(id)
      .filter((row) => row.changed)
      .map((row) => row.kind)
      .sort();

    assert.deepEqual(
      changed,
      changedByChoice[id] ?? [],
      `${id}: the marked rows are not the substitutions`,
    );
  }

  // A substitution has to land on a row that exists, or `buildFor` silently
  // keeps the recommended component and the delta stops matching the prices.
  for (const alternative of ALTERNATIVES) {
    for (const change of alternative.changes) {
      assert.ok(
        BASE_KINDS.includes(change.kind),
        `${alternative.id} replaces ${change.kind}, which no build has`,
      );
    }
  }
});

test("the recommended build is the unmodified one", () => {
  assert.deepEqual(
    buildFor("proposal"),
    [...HEADLINE_COMPONENTS, ...REMAINING_COMPONENTS],
    "the recommended build is not the eight base rows as written",
  );
  assert.equal(PROPOSAL_TOTAL, sumPrices(buildFor("proposal")));
});
