'use strict';

// Change 1 v2: computeSelectionFromLoaded equals a true full search over all
// builds for the nine design scenarios.

const test = require('node:test');
const assert = require('node:assert/strict');

const { computeFromLoaded, computeSelectionFromLoaded } = require('../../../packages/recommendation-runtime/src/orchestrator/compute');
const { createSearchCollector, selectStreamedArchetypes } = require('../../../packages/recommendation-core/src/ranking/search-stream');
const { buildSignature } = require('../../../packages/recommendation-core/src/ranking/rank');
const { loadFixture, setBudget, withFullSearch } = require('../../../test/golden/fixture-orchestrator');

const CASES = [
  ['GAMING-8k', 'S02', 8000],
  ['GAMING-12k', 'S03', 12000],
  ['GAMING-30k', 'S05', 30000],
  ['WORKSTATION-8k', 'S14', 8000],
  ['WORKSTATION-12k', 'S14', 12000],
  ['WORKSTATION-30k', 'S16', 30000],
  ['OFFICE-8k', 'S18', 8000],
  ['OFFICE-12k', 'S19', 12000],
  ['OFFICE-30k', 'S19', 30000],
];

function loadedFor(fixture) {
  return {
    query: {
      ...fixture.query,
      scoring_model_id: fixture.scoringModel.id,
    },
    scoringModel: fixture.scoringModel,
    candidatePoolResult: fixture.candidatePoolResult,
    filteringContext: fixture.filteringContext,
    filterResult: fixture.filterResult,
    assessments: fixture.assessments,
    nowMs: fixture.nowMs,
  };
}

// A literal full search: no max-build or per-pair cap at all, score every
// assembled build with computeFromLoaded, then apply the same full-search
// collector/selector to the complete materialized build list.
function oracleFor(fixture, budgetAmount) {
  const configuration = fixture.scoringModel.configuration;
  const uncapped = {
    ...fixture.scoringModel,
    configuration: {
      ...configuration,
      candidate_caps: {
        top_k_per_role: configuration.candidate_caps.top_k_per_role,
        top_k_by_role: configuration.candidate_caps.top_k_by_role,
        max_builds_per_query: 10000000,
      },
    },
  };
  const result = computeFromLoaded(loadedFor({ ...fixture, scoringModel: uncapped }));
  const collector = createSearchCollector({ budgetAmount });
  for (const build of result.builds) collector.add(build, build.build_score);
  return selectStreamedArchetypes(collector, {
    budgetAmount,
    priority: fixture.query.priority,
    archetypeObjectives: result.archetype_objectives,
    valueMinScoreRatio: configuration.value_min_score_ratio,
  });
}

function pickView(selection) {
  return {
    reason_codes: selection.reason_codes,
    picks: selection.archetypes.map((entry) => ({
      strategy_key: entry.strategy_key,
      persisted_rank: entry.persisted_rank,
      build_score: entry.build_score,
      total_price: entry.total_price,
      signature: buildSignature(entry.build.components),
    })),
  };
}

for (const [label, fixtureId, budgetAmount] of CASES) {
  test(label + ' (' + fixtureId + ' @ ' + budgetAmount + ') equals a true full search over all builds', () => {
    const fixture = withFullSearch(setBudget(loadFixture(fixtureId), budgetAmount));
    const full = computeSelectionFromLoaded(loadedFor(fixture));
    const oracle = oracleFor(fixture, budgetAmount);

    assert.equal(full.search.mode, 'full');
    assert.ok(full.search.emitted_builds >= 1, 'the full search emitted at least one build');
    assert.deepEqual(pickView(full.selection), pickView(oracle));
    assert.ok(full.selection.archetypes.length <= 3);
    assert.equal(full.explained.length, full.selection.archetypes.length);
    for (const entry of full.explained) {
      assert.equal(typeof entry.explanation, 'string');
      assert.notEqual(entry.build.build_score, undefined);
    }
  });
}

test('GAMING-30k: PERFORMANCE comes from the pair best >=85% build, not the pair top-2', () => {
  const fixture = withFullSearch(setBudget(loadFixture('S05'), 30000));
  const full = computeSelectionFromLoaded(loadedFor(fixture));
  const byStrategy = {};
  for (const entry of full.selection.archetypes) byStrategy[entry.strategy_key] = entry;

  assert.equal(byStrategy.BALANCED.build_score, 70.2);
  assert.equal(byStrategy.BALANCED.total_price, 21746);
  assert.equal(byStrategy.PERFORMANCE.build_score, 69.84);
  assert.equal(byStrategy.PERFORMANCE.total_price, 28745);
  const components = {};
  for (const component of byStrategy.PERFORMANCE.build.components) {
    components[component.component_role] = component;
  }
  assert.ok(components.CPU && components.GPU, 'PERFORMANCE carries CPU and GPU');
  assert.equal(
    String(components.CPU.product_id).slice(0, 8) + '|' + String(components.GPU.product_variant_id).slice(0, 8),
    '48d0df88|32c07262'
  );

  assert.ok(Number.isInteger(byStrategy.PERFORMANCE.persisted_rank));
});

test('WORKSTATION-30k: PERFORMANCE pick matches the full-search oracle at 69.74 @ 25745', () => {
  const fixture = withFullSearch(setBudget(loadFixture('S16'), 30000));
  const full = computeSelectionFromLoaded(loadedFor(fixture));
  const performance = full.selection.archetypes.find((e) => e.strategy_key === 'PERFORMANCE');
  assert.ok(performance, 'PERFORMANCE is present');
  assert.equal(performance.build_score, 69.74);
  assert.equal(performance.total_price, 25745);
});

test('only the selected builds (at most three) are explained', () => {
  const fixture = withFullSearch(setBudget(loadFixture('S03'), 12000));
  const full = computeSelectionFromLoaded(loadedFor(fixture));
  assert.ok(full.search.emitted_builds > 100);
  assert.ok(full.explained.length <= 3);
  assert.equal(full.explained.length, full.selection.archetypes.length);
  assert.deepEqual(
    full.explained.map((e) => e.persisted_rank),
    full.explained.map((_, i) => i + 1)
  );
});
