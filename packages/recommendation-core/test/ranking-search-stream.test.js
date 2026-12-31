'use strict';

// Change 1 v2: full-build streaming collector and selector.

const { test } = require('node:test');
const assert = require('node:assert/strict');

const {
  createSearchCollector,
  selectStreamedArchetypes,
} = require('../src/ranking/search-stream');

function build(cpu, gpuVariant, tag, price) {
  const components = [
    {
      component_role: 'CPU',
      product_id: cpu,
      product_variant_id: null,
      status: 'PASS',
    },
  ];
  if (gpuVariant !== null) {
    components.push({
      component_role: 'GPU',
      product_id: gpuVariant + '-product',
      product_variant_id: gpuVariant,
      status: 'PASS',
    });
  }
  components.push({
    component_role: 'SSD_BOOT',
    product_id: tag,
    product_variant_id: null,
    status: 'PASS',
  });
  return {
    components,
    total_price: price,
    currency: 'MAD',
    unknown_pairwise_count: 0,
  };
}

function add(collector, cpu, gpuVariant, tag, price, score) {
  collector.add(build(cpu, gpuVariant, tag, price), score);
}

test('per-pair retention keeps the best >=85%-budget build beyond the top 2', () => {
  const collector = createSearchCollector({ budgetAmount: 100 });
  // One (CPU, GPU) pair; distinct SSD signatures.
  add(collector, 'cpu-a', 'gpu-a', 'ssd-a', 50, 90);
  add(collector, 'cpu-a', 'gpu-a', 'ssd-b', 60, 80);
  add(collector, 'cpu-a', 'gpu-a', 'ssd-c', 95, 70);
  add(collector, 'cpu-a', 'gpu-a', 'ssd-d', 10, 60);

  const retained = collector.retainedEntries();
  assert.equal(retained.length, 3, 'top 2 plus the best >=85% build, max 3 per pair');
  assert.deepEqual(
    retained.map((entry) => entry.roundedScore),
    [90, 80, 70],
    'the >=85% build (70@95) is retained although it ranks third'
  );
  assert.equal(collector.stats().retained_builds, 3);
});

test('top-2 tie order is score DESC, rounded price ASC, signature ASC', () => {
  const collector = createSearchCollector({ budgetAmount: 100 });
  // Same pair, same score, different prices: cheaper wins.
  add(collector, 'cpu-a', 'gpu-a', 'ssd-z', 40, 80);
  add(collector, 'cpu-a', 'gpu-a', 'ssd-y', 30, 80);
  // Same score and price: lower signature (ssd-a < ssd-y < ssd-z) wins.
  add(collector, 'cpu-a', 'gpu-a', 'ssd-a', 30, 80);

  const topTwo = collector.retainedEntries().slice(0, 2);
  assert.deepEqual(
    topTwo.map((entry) => entry.build.components[2].product_id),
    ['ssd-a', 'ssd-y'],
    'cheaper price, then lower signature'
  );
});

test('VALUE frontier removes dominated entries and keeps the Pareto front', () => {
  const collector = createSearchCollector({ budgetAmount: 1000 });
  add(collector, 'cpu-a', 'gpu-a', 'ssd-a', 100, 80);
  add(collector, 'cpu-a', 'gpu-a', 'ssd-b', 100, 70); // dominated by 80@100
  add(collector, 'cpu-a', 'gpu-a', 'ssd-c', 50, 60); // better ratio, lower score

  assert.equal(collector.stats().frontier_entries, 2);
  const frontier = collector.frontierEntries();
  assert.deepEqual(frontier.map((entry) => entry.roundedScore).sort((a, b) => b - a), [80, 60]);
});

test('VALUE threshold is inclusive at the configured ratio (0.90 and 0.95)', () => {
  for (const ratio of [0.9, 0.95]) {
    const collector = createSearchCollector({ budgetAmount: 1000 });
    // Best score 100; exact boundary 100 * ratio is eligible, a hair below is not.
    add(collector, 'cpu-best', 'gpu-a', 'ssd-a', 500, 100);
    add(collector, 'cpu-exact', 'gpu-a', 'ssd-a', 100, 100 * ratio);
    add(collector, 'cpu-below', 'gpu-a', 'ssd-a', 50, 100 * ratio - 0.01);

    const selection = selectStreamedArchetypes(collector, {
      budgetAmount: 1000,
      priority: 1, // VALUE first
      valueMinScoreRatio: ratio,
    });
    assert.equal(selection.archetypes[0].strategy_key, 'VALUE');
    assert.equal(selection.archetypes[0].build.components[0].product_id, 'cpu-exact');
  }
});

test('VALUE threshold is exact for decimal scores: 54.18 qualifies against best 60.2 at 0.9', () => {
  const collector = createSearchCollector({ budgetAmount: 1000 });
  add(collector, 'cpu-best', 'gpu-a', 'ssd-a', 500, 60.2);
  add(collector, 'cpu-exact', 'gpu-a', 'ssd-a', 100, 54.18);
  // A hair below the exact threshold, with a better ratio, must stay ineligible.
  add(collector, 'cpu-below', 'gpu-a', 'ssd-a', 50, 54.17);

  const selection = selectStreamedArchetypes(collector, {
    budgetAmount: 1000,
    priority: 1, // VALUE first
    valueMinScoreRatio: 0.9,
  });
  assert.equal(selection.archetypes[0].strategy_key, 'VALUE');
  assert.equal(selection.archetypes[0].build.components[0].product_id, 'cpu-exact');
  assert.equal(selection.archetypes[0].build_score, 54.18);
});

test('VALUE tie-break: ratio, then lower price, then lower signature', () => {
  // Equal ratio, different prices -> cheaper wins.
  let collector = createSearchCollector({ budgetAmount: 1000 });
  add(collector, 'cpu-a', 'gpu-a', 'ssd-a', 100, 50); // ratio 0.5, price 100
  add(collector, 'cpu-b', 'gpu-a', 'ssd-a', 200, 100); // ratio 0.5, price 200
  let selection = selectStreamedArchetypes(collector, {
    budgetAmount: 1000,
    priority: 1,
    valueMinScoreRatio: 0.5,
  });
  assert.equal(selection.archetypes[0].total_price, 100);
  assert.equal(selection.archetypes[0].build.components[0].product_id, 'cpu-a');

  // Equal ratio and equal price -> lower signature wins (cpu-a < cpu-b).
  collector = createSearchCollector({ budgetAmount: 1000 });
  add(collector, 'cpu-b', 'gpu-a', 'ssd-a', 100, 50);
  add(collector, 'cpu-a', 'gpu-a', 'ssd-a', 100, 50);
  selection = selectStreamedArchetypes(collector, {
    budgetAmount: 1000,
    priority: 1,
    valueMinScoreRatio: 0.5,
  });
  assert.equal(selection.archetypes[0].build.components[0].product_id, 'cpu-a');
});

test('best score is the maximum rounded score over all builds', () => {
  const collector = createSearchCollector({ budgetAmount: 1000 });
  add(collector, 'cpu-a', 'gpu-a', 'ssd-a', 100, 61.004);
  add(collector, 'cpu-b', 'gpu-a', 'ssd-a', 100, 77.005);
  add(collector, 'cpu-c', 'gpu-a', 'ssd-a', 100, 50.9);
  assert.equal(collector.bestScore(), 77.01);
  assert.equal(collector.stats().best_score, 77.01);
  assert.equal(collector.stats().emitted_builds, 3);
});

test('the collector never retains the full build list', () => {
  const collector = createSearchCollector({ budgetAmount: 1000 });
  for (let i = 0; i < 200; i += 1) {
    // One pair, varied signatures, prices and scores.
    add(collector, 'cpu-a', 'gpu-a', `ssd-${String(i).padStart(3, '0')}`, 500 + i, 90 - i * 0.1);
  }
  const stats = collector.stats();
  assert.equal(stats.emitted_builds, 200);
  assert.ok(stats.retained_builds <= 3, 'retained set stays bounded per pair');
  assert.ok(collector.retainedEntries().length <= 3);
});

test('empty collector returns EMPTY_RANKED and no picks', () => {
  const collector = createSearchCollector({ budgetAmount: 1000 });
  const selection = selectStreamedArchetypes(collector, {
    budgetAmount: 1000,
    priority: 3,
    valueMinScoreRatio: 0.9,
  });
  assert.deepEqual(selection, { archetypes: [], reason_codes: ['EMPTY_RANKED'] });
});

test('PERFORMANCE requires >=85% of budget; a missing strategy yields its reason code', () => {
  const collector = createSearchCollector({ budgetAmount: 1000 });
  add(collector, 'cpu-a', 'gpu-a', 'ssd-a', 800, 70); // 80% -> not PERFORMANCE
  add(collector, 'cpu-b', 'gpu-a', 'ssd-a', 850, 60); // exactly 85% -> PERFORMANCE eligible

  const selection = selectStreamedArchetypes(collector, {
    budgetAmount: 1000,
    priority: 3, // BALANCED, PERFORMANCE, VALUE
    valueMinScoreRatio: 0.9,
  });
  assert.equal(selection.archetypes[0].strategy_key, 'BALANCED');
  assert.equal(selection.archetypes[0].build.components[0].product_id, 'cpu-a');
  assert.equal(selection.archetypes[1].strategy_key, 'PERFORMANCE');
  assert.equal(selection.archetypes[1].build.components[0].product_id, 'cpu-b');
  assert.deepEqual(selection.reason_codes, ['NO_VALUE_CANDIDATE']);
});

test('PERFORMANCE retention floor is exact for decimal price/budget: 4.59 qualifies against 5.40 at 0.85', () => {
  const collector = createSearchCollector({ budgetAmount: 5.4 });
  // Same pair; the top two spend below 85%, so the exact-floor third build is kept only by the floor slot.
  add(collector, 'cpu-a', 'gpu-a', 'ssd-a', 4.00, 70);
  add(collector, 'cpu-a', 'gpu-a', 'ssd-b', 4.20, 60);
  add(collector, 'cpu-a', 'gpu-a', 'ssd-c', 4.59, 50); // exactly 85% of 5.40

  const retained = collector.retainedEntries();
  assert.equal(retained.length, 3, 'top 2 plus the exact >=85% build');
  assert.ok(
    retained.some((entry) => entry.build.components[2].product_id === 'ssd-c'),
    'the exact 85% build is retained as the pair best-budget build'
  );
});

test('PERFORMANCE retention rejects a price just below 85% of a decimal budget (4.58 against 5.40)', () => {
  const collector = createSearchCollector({ budgetAmount: 5.4 });
  add(collector, 'cpu-a', 'gpu-a', 'ssd-a', 4.00, 70);
  add(collector, 'cpu-a', 'gpu-a', 'ssd-b', 4.20, 60);
  add(collector, 'cpu-a', 'gpu-a', 'ssd-c', 4.58, 50);

  const retained = collector.retainedEntries();
  assert.equal(retained.length, 2, 'the below-floor third build is not retained');
  assert.ok(!retained.some((entry) => entry.build.components[2].product_id === 'ssd-c'));
});

test('PERFORMANCE selection floor is exact for decimal price/budget: 4.59 qualifies against 5.40 at 0.85', () => {
  const collector = createSearchCollector({ budgetAmount: 5.4 });
  add(collector, 'cpu-a', 'gpu-a', 'ssd-a', 4.50, 70);
  add(collector, 'cpu-b', 'gpu-a', 'ssd-a', 4.50, 60);
  add(collector, 'cpu-c', 'gpu-a', 'ssd-a', 4.59, 50); // exactly 85% of 5.40

  const selection = selectStreamedArchetypes(collector, {
    budgetAmount: 5.4,
    priority: 3, // BALANCED, PERFORMANCE, VALUE
    valueMinScoreRatio: 0.9,
  });
  assert.equal(selection.archetypes[0].strategy_key, 'BALANCED');
  assert.equal(selection.archetypes[0].build.components[0].product_id, 'cpu-a');
  assert.equal(selection.archetypes[1].strategy_key, 'PERFORMANCE');
  assert.equal(selection.archetypes[1].build.components[0].product_id, 'cpu-c');
  assert.deepEqual(selection.reason_codes, ['NO_VALUE_CANDIDATE']);
});

test('PERFORMANCE selection rejects a price just below 85% of a decimal budget (4.58 against 5.40)', () => {
  const collector = createSearchCollector({ budgetAmount: 5.4 });
  add(collector, 'cpu-a', 'gpu-a', 'ssd-a', 4.50, 70);
  add(collector, 'cpu-b', 'gpu-a', 'ssd-a', 4.58, 60);

  const selection = selectStreamedArchetypes(collector, {
    budgetAmount: 5.4,
    priority: 3,
    valueMinScoreRatio: 0.9,
  });
  assert.deepEqual(selection.archetypes.map((archetype) => archetype.strategy_key), ['BALANCED']);
  assert.deepEqual(selection.reason_codes, ['NO_PERFORMANCE_CANDIDATE', 'NO_VALUE_CANDIDATE']);
});

test('a pick claims its pair so a later strategy cannot reuse it', () => {
  const collector = createSearchCollector({ budgetAmount: 1000 });
  add(collector, 'cpu-a', 'gpu-a', 'ssd-a', 900, 80);
  add(collector, 'cpu-a', 'gpu-a', 'ssd-b', 500, 70);

  const selection = selectStreamedArchetypes(collector, {
    budgetAmount: 1000,
    priority: 3,
    valueMinScoreRatio: 0.5,
  });
  // Both builds share one pair: only the first strategy can pick, the rest degrade.
  assert.equal(selection.archetypes.length, 1);
  assert.deepEqual(selection.reason_codes, ['NO_PERFORMANCE_CANDIDATE', 'NO_VALUE_CANDIDATE']);
});

test('ranking barrel exposes the Change 1 v2 stream helpers by identity', () => {
  const ranking = require('../src/ranking');
  const searchStream = require('../src/ranking/search-stream');
  assert.ok(Object.keys(ranking).includes('createSearchCollector'));
  assert.ok(Object.keys(ranking).includes('selectStreamedArchetypes'));
  assert.strictEqual(ranking.createSearchCollector, searchStream.createSearchCollector);
  assert.strictEqual(ranking.selectStreamedArchetypes, searchStream.selectStreamedArchetypes);
});
