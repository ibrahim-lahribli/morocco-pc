'use strict';

// Change 1 v2 model gate: configuration.full_search === true dispatches to
// computeSelectionFromLoaded; every other model (launch-v2@2.5.0) keeps the
// legacy computeFromLoaded path.

const test = require('node:test');
const assert = require('node:assert/strict');

const compute = require('../../../packages/recommendation-runtime/src/orchestrator/compute');
const { runRecommendation } = require('../../../packages/recommendation-runtime/src/orchestrator/run');
const { loadFixture, withFullSearch, withFixtureEngine } = require('../../../test/golden/fixture-orchestrator');

const QUERY_ID = '11111111-1111-4111-8111-111111111111';

async function callGate(fixture) {
  const calls = { fromLoaded: 0, selectionFromLoaded: 0 };
  const originalFromLoaded = compute.computeFromLoaded;
  const originalSelection = compute.computeSelectionFromLoaded;
  compute.computeFromLoaded = function spyFromLoaded(loaded) {
    calls.fromLoaded += 1;
    return originalFromLoaded(loaded);
  };
  compute.computeSelectionFromLoaded = function spySelection(loaded) {
    calls.selectionFromLoaded += 1;
    return originalSelection(loaded);
  };
  try {
    return await withFixtureEngine(fixture, async ({ client, committed }) => {
      const result = await runRecommendation({ db: client, queryId: QUERY_ID });
      return { result, calls, committed };
    });
  } finally {
    compute.computeFromLoaded = originalFromLoaded;
    compute.computeSelectionFromLoaded = originalSelection;
  }
}

test('launch-v2@2.5.0 (no full_search) calls computeFromLoaded and keeps the legacy result shape', async () => {
  const fixture = loadFixture('S02');
  assert.equal(fixture.scoringModel.configuration.full_search, undefined);
  const { result, calls } = await callGate(fixture);

  assert.equal(calls.fromLoaded, 1);
  assert.equal(calls.selectionFromLoaded, 0);
  assert.ok(Array.isArray(result.builds), 'legacy result carries builds');
  assert.equal(result.search, undefined, 'legacy result carries no search block');
  assert.equal(result.build_contributions.length, result.builds.length);
});

test('launch-v2@2.6.0 (full_search: true) calls computeSelectionFromLoaded and returns the full-search shape', async () => {
  const fixture = withFullSearch(loadFixture('S02'));
  const { result, calls } = await callGate(fixture);

  assert.equal(calls.fromLoaded, 0);
  assert.equal(calls.selectionFromLoaded, 1);
  assert.equal(result.search.mode, 'full');
  assert.equal(result.builds, undefined, 'full-search result does not materialize all builds');
  assert.ok(Array.isArray(result.explained));
  assert.ok(result.selection && Array.isArray(result.selection.archetypes));
});
