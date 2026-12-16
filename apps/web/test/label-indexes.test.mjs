import assert from "node:assert/strict";
import { test } from "node:test";

import { labelIndexes } from "../lib/budget-labels.ts";

const LADDER = (count) => Array.from({ length: count }, (_, i) => 8000 + i * 2000);

test("labels: an empty ladder prints nothing", () => {
  assert.deepEqual(labelIndexes(0), []);
});

test("labels: a one-stop ladder prints that stop and divides by nothing", () => {
  assert.deepEqual(labelIndexes(1), [0]);
});

test("labels: a two-stop ladder prints both ends", () => {
  assert.deepEqual(labelIndexes(2), [0, 1]);
});

test("labels: the served six-stop ladder keeps its top budget", () => {
  assert.deepEqual(labelIndexes(6), [0, 2, 5]);
});

test("labels: seven stops stay inside the five-label ceiling", () => {
  assert.deepEqual(labelIndexes(7), [0, 2, 4, 6]);
});

test("labels: seventeen stops collapse to a quarter ladder", () => {
  assert.deepEqual(labelIndexes(17), [0, 4, 8, 12, 16]);
});

test("labels: never more than five, always the first and the last stop", () => {
  for (const count of [1, 2, 3, 5, 6, 7, 9, 13, 17, 40]) {
    const indexes = labelIndexes(count);
    assert.ok(indexes.length <= 5, `${count} stops printed ${indexes.length} labels`);
    assert.equal(indexes[0], 0);
    assert.equal(indexes.at(-1), count - 1);
    assert.deepEqual(
      indexes,
      [...new Set(indexes)].sort((a, b) => a - b),
      `${count} stops produced unordered or duplicate indexes`,
    );
    for (const index of indexes) {
      assert.ok(Number.isInteger(index) && index >= 0 && index < count);
    }
  }
});

test("labels: every printed index addresses a real stop", () => {
  const stops = LADDER(17);
  assert.deepEqual(
    labelIndexes(stops.length).map((index) => stops[index]),
    [8000, 16000, 24000, 32000, 40000],
  );
});
