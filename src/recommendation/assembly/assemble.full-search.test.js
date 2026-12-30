'use strict';

// Change 1 v2: assembleBuilds options { onBuild, fullSearch }.

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  assembleBuilds,
  EXPANSION_ORDER,
} = require('../../../packages/recommendation-core/src/assembly/assemble');
const { priceKey, validatePrices } = require('../../../packages/recommendation-core/src/assembly/prices');
const { CandidateSelectionError, ERROR_CODES } = require('../../../packages/recommendation-core/src/candidates/errors');

const STORE_A = '11111111-1111-4111-8111-111111111111';
const TS = '2026-09-14T00:00:00.000Z';
const CATEGORY_FOR = {
  CPU: 'CPU',
  MOTHERBOARD: 'MOTHERBOARD',
  RAM: 'MEMORY',
  GPU: 'GPU',
  PSU: 'PSU',
  CASE: 'CASE',
  CPU_COOLER: 'COOLER',
  SSD_BOOT: 'STORAGE',
};

function verdict(role, productId, overrides = {}) {
  const defVariant = role === 'GPU' ? `${productId}-var` : null;
  return {
    product_id: productId,
    product_variant_id:
      overrides.product_variant_id !== undefined ? overrides.product_variant_id : defVariant,
    category: overrides.category !== undefined ? overrides.category : CATEGORY_FOR[role],
    component_role: role,
    status: overrides.status || 'PASS',
    reason: overrides.reason !== undefined ? overrides.reason : null,
    relationships: overrides.relationships !== undefined ? overrides.relationships : {},
    unknown_pairwise_count:
      overrides.unknown_pairwise_count !== undefined ? overrides.unknown_pairwise_count : 0,
  };
}

function carrierFor(verdicts, priceById = {}) {
  const raw = Object.create(null);
  for (const v of verdicts) {
    const key = priceKey(v.product_id, v.product_variant_id, v.component_role);
    const price = Object.prototype.hasOwnProperty.call(priceById, v.product_id)
      ? priceById[v.product_id]
      : 10;
    Object.defineProperty(raw, key, {
      value: {
        selected_price: price,
        currency: 'MAD',
        store_id: STORE_A,
        price_checked_at: TS,
        offer_id: '33333333-3333-4333-8333-333333333333',
        offer_class: 'SEED_UNVERIFIED',
      },
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return validatePrices(raw);
}

function emptyFilteringContext() {
  return Object.freeze({
    candidates: Object.freeze({}),
    specs: Object.freeze({}),
    platform_by_socket: Object.freeze({}),
    compat: Object.freeze({}),
  });
}

function engineInput({ results, maxBuilds = 25, maxPerPair = null, budget = 100000 }) {
  const caps = { top_k_per_role: 5, max_builds_per_query: maxBuilds };
  if (maxPerPair !== null) caps.max_builds_per_pair = maxPerPair;
  return {
    results,
    budget_amount: budget,
    currency: 'MAD',
    required_roles: ['CPU', 'MOTHERBOARD', 'RAM', 'GPU', 'PSU', 'CASE', 'CPU_COOLER', 'SSD_BOOT'],
    use_case: 'gaming',
    gpu_required_use_cases: ['gaming'],
    integrated_gpu_present: {},
    candidate_caps: caps,
    prices: carrierFor(results),
    filtering_context: emptyFilteringContext(),
  };
}

function fullSet({ ssdBoots = ['ssd-a'], extraCpus = [] } = {}) {
  const list = [
    verdict('CPU', 'cpu-a'),
    ...extraCpus.map((id) => verdict('CPU', id)),
    verdict('MOTHERBOARD', 'mb-a'),
    verdict('RAM', 'ram-a'),
    verdict('GPU', 'gpu-a'),
    verdict('PSU', 'psu-a'),
    verdict('CASE', 'case-a'),
    verdict('CPU_COOLER', 'cooler-a'),
  ];
  for (const id of ssdBoots) list.push(verdict('SSD_BOOT', id));
  return list;
}

test('fullSearch + onBuild streams every build and leaves the returned builds array empty', () => {
  const results = fullSet({ ssdBoots: ['ssd-a', 'ssd-b', 'ssd-c'] });
  const streamed = [];
  const out = assembleBuilds(engineInput({ results, maxBuilds: 1 }), {
    fullSearch: true,
    onBuild: (build) => streamed.push(build),
  });

  assert.equal(streamed.length, 3, 'all three SSD choices stream, despite max_builds_per_query = 1');
  assert.equal(out.builds.length, 0, 'the returned builds array is not filled when streaming');
  assert.ok(Object.isFrozen(out));
});

test('fullSearch ignores max_builds_per_query and max_builds_per_pair', () => {
  // 2 CPUs x 2 SSD choices = 4 combinations, all on maxPerPair=1 would allow 1.
  const results = [
    ...fullSet({ ssdBoots: ['ssd-a', 'ssd-b'], extraCpus: ['cpu-b'] }),
  ];
  const streamed = [];
  assembleBuilds(engineInput({ results, maxBuilds: 2, maxPerPair: 1 }), {
    fullSearch: true,
    onBuild: (build) => streamed.push(build),
  });
  assert.equal(streamed.length, 4, 'both caps are ignored in full-search mode');
});

test('legacy path without options is unchanged: max_builds_per_query halts the walk', () => {
  const results = fullSet({ ssdBoots: ['ssd-a', 'ssd-b', 'ssd-c'] });
  const out = assembleBuilds(engineInput({ results, maxBuilds: 2 }));
  assert.equal(out.builds.length, 2);
});

test('fullSearch throws SEARCH_LIMIT_EXCEEDED before emitting build 150,001', () => {
  // One CPU x 150,002 SSD choices -> 150,002 assembled paths.
  const results = fullSet({
    ssdBoots: Array.from({ length: 150002 }, (_, i) => `ssd-${String(i + 1).padStart(6, '0')}`),
  });
  let streamed = 0;
  let caught = null;
  try {
    assembleBuilds(engineInput({ results, maxBuilds: 1 }), {
      fullSearch: true,
      onBuild: () => { streamed += 1; },
    });
  } catch (error) {
    caught = error;
  }
  assert.ok(caught instanceof CandidateSelectionError, 'expected CandidateSelectionError');
  assert.equal(caught.code, ERROR_CODES.SEARCH_LIMIT_EXCEEDED);
  assert.equal(caught.field, 'search_max_builds');
  assert.equal(streamed, 150000, 'builds 1..150000 stream; 150,001 throws');
});

test('EXPANSION_ORDER is the documented eight roles', () => {
  assert.deepEqual(Array.from(EXPANSION_ORDER), [
    'CPU', 'MOTHERBOARD', 'RAM', 'GPU', 'PSU', 'CASE', 'CPU_COOLER', 'SSD_BOOT',
  ]);
});
