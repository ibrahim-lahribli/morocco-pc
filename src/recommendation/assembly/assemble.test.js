'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  assembleBuilds,
  EXPANSION_ORDER,
  evaluateBuild,
  evaluateBuildReplacement,
} = require('../../../packages/recommendation-core/src/assembly/assemble');
const { priceKey, validatePrices } = require('../../../packages/recommendation-core/src/assembly/prices');
const { selectDiverseTop } = require('../../../packages/recommendation-core/src/ranking/select-diverse');
const { validateEngine3Input } = require('../../../packages/recommendation-core/src/assembly/input');
const { ROLE_CATEGORIES, COMPONENT_ROLES } = require('../../../packages/recommendation-core/src/candidates/roles');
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
  SSD_SECONDARY: 'STORAGE',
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
    const price =
      typeof priceById === 'function'
        ? priceById(v)
        : Object.prototype.hasOwnProperty.call(priceById, v.product_id)
          ? priceById[v.product_id]
          : 100;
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

/** Minimal frozen Engine 2D context: every pair evaluator reads UNKNOWN. */
function emptyFilteringContext() {
  return Object.freeze({
    candidates: Object.freeze({}),
    specs: Object.freeze({}),
    platform_by_socket: Object.freeze({}),
    compat: Object.freeze({}),
  });
}

function engineInput({
  results,
  budget = 100000,
  currency = 'MAD',
  useCase = 'office',
  gpuRequired = ['gaming'],
  integrated = null,
  topK = 5,
  maxBuilds = 10,
  priceById = {},
  requiredRoles = ['CPU', 'MOTHERBOARD', 'RAM', 'GPU', 'PSU', 'CASE', 'CPU_COOLER', 'SSD_BOOT'],
  prices: explicitPrices = null,
  filteringContext: explicitContext = null,
}) {
  // Default walk is OPTIONAL: grant every CPU verdict an integrated GPU flag
  // unless the caller says otherwise explicitly (null = auto, {} = REQUIRED).
  const integratedMap =
    integrated !== null
      ? integrated
      : Object.fromEntries(
          results
            .filter((v) => v && v.component_role === 'CPU' && typeof v.product_id === 'string')
            .map((v) => [v.product_id, true])
        );
  return {
    results,
    budget_amount: budget,
    currency,
    required_roles: requiredRoles,
    use_case: useCase,
    gpu_required_use_cases: gpuRequired,
    integrated_gpu_present: integratedMap,
    candidate_caps: { top_k_per_role: topK, max_builds_per_query: maxBuilds },
    prices: explicitPrices || carrierFor(results, priceById),
    filtering_context:
      explicitContext !== null ? explicitContext : emptyFilteringContext(),
  };
}

/** One eligible verdict per participating role (no GPU unless asked). */
function fullSet(prefix = 'p', { gpu = false, status = 'PASS' } = {}) {
  const list = [
    verdict('CPU', `${prefix}-cpu`, { status }),
    verdict('MOTHERBOARD', `${prefix}-mb`, { status }),
    verdict('RAM', `${prefix}-ram`, { status }),
  ];
  if (gpu) list.push(verdict('GPU', `${prefix}-gpu`, { status }));
  list.push(
    verdict('PSU', `${prefix}-psu`, { status }),
    verdict('CASE', `${prefix}-case`, { status }),
    verdict('CPU_COOLER', `${prefix}-cooler`, { status }),
    verdict('SSD_BOOT', `${prefix}-ssd`, { status })
  );
  return list;
}

function rolesOf(build) {
  return build.components.map((c) => c.component_role);
}

function idsOf(build) {
  const out = {};
  for (const c of build.components) out[c.component_role] = c.product_id;
  return out;
}

function snapshot(value) {
  return JSON.parse(JSON.stringify(value));
}

test('PASS verdicts enter expansion', () => {
  const results = fullSet('a');
  const out = assembleBuilds(
    engineInput({ results, integrated: { 'a-cpu': true } })
  );
  assert.equal(out.builds.length, 1);
  assert.deepEqual(rolesOf(out.builds[0]), [
    'CPU',
    'MOTHERBOARD',
    'RAM',
    'PSU',
    'CASE',
    'CPU_COOLER',
    'SSD_BOOT',
  ]);
});

test('UNKNOWN verdicts stay eligible with no demotion', () => {
  const results = fullSet('a', { status: 'UNKNOWN' });
  const out = assembleBuilds(
    engineInput({ results, integrated: { 'a-cpu': true } })
  );
  assert.equal(out.builds.length, 1);
  for (const c of out.builds[0].components) {
    assert.equal(c.status, 'UNKNOWN');
  }
});

test('UNKNOWN and PASS interleave in incoming order without preference', () => {
  const uCpu = verdict('CPU', 'cpu-u', { status: 'UNKNOWN' });
  const pCpu = verdict('CPU', 'cpu-p', { status: 'PASS' });
  const rest = fullSet('a').filter((v) => v.component_role !== 'CPU');
  const results = [uCpu, pCpu, ...rest];
  const out = assembleBuilds(
    engineInput({ results, integrated: { 'cpu-u': true, 'cpu-p': true }, maxBuilds: 10 })
  );
  assert.equal(out.builds.length, 2);
  assert.equal(out.builds[0].components[0].product_id, 'cpu-u');
  assert.equal(out.builds[0].components[0].status, 'UNKNOWN');
  assert.equal(out.builds[1].components[0].product_id, 'cpu-p');
  assert.equal(out.builds[1].components[0].status, 'PASS');
});

test('REJECT verdicts never enter expansion', () => {
  const good = fullSet('a');
  const badCpu = verdict('CPU', 'cpu-bad', { status: 'REJECT' });
  const badMb = verdict('MOTHERBOARD', 'mb-bad', { status: 'REJECT' });
  const results = [...good, badCpu, badMb];
  const out = assembleBuilds(
    engineInput({ results, integrated: { 'a-cpu': true } })
  );
  assert.equal(out.builds.length, 1);
  for (const c of out.builds[0].components) {
    assert.notEqual(c.product_id, 'cpu-bad');
    assert.notEqual(c.product_id, 'mb-bad');
    assert.ok(c.status === 'PASS' || c.status === 'UNKNOWN');
  }
});

test('all REJECT for one required role yields zero builds, still frozen', () => {
  const results = fullSet('a').map((v) =>
    v.component_role === 'PSU' ? verdict('PSU', 'psu-bad', { status: 'REJECT' }) : v
  );
  const out = assembleBuilds(
    engineInput({ results, integrated: { 'a-cpu': true } })
  );
  assert.deepEqual(out, { builds: [] });
  assert.ok(Object.isFrozen(out));
  assert.ok(Object.isFrozen(out.builds));
});

test('zero eligible verdicts yields frozen empty output', () => {
  const out = assembleBuilds(engineInput({ results: [], prices: validatePrices(Object.create(null)) }));
  assert.deepEqual(out, { builds: [] });
  assert.ok(Object.isFrozen(out));
  assert.ok(Object.isFrozen(out.builds));
});

test('unknown verdict states throw instead of becoming eligible', () => {
  const results = fullSet('a');
  results[0] = verdict('CPU', 'a-cpu', { status: 'FAIL' });
  assert.throws(
    () => assembleBuilds(engineInput({ results, integrated: {} })),
    (e) => e instanceof CandidateSelectionError && e.code === ERROR_CODES.INVALID_CANDIDATE
  );
  const results2 = fullSet('a');
  results2[1] = verdict('MOTHERBOARD', 'a-mb', { status: 'pass' });
  assert.throws(
    () => assembleBuilds(engineInput({ results: results2, integrated: {} })),
    (e) => e instanceof CandidateSelectionError && e.code === ERROR_CODES.INVALID_CANDIDATE
  );
});

test('all eight participating roles group correctly; extras ignored', () => {
  const results = [
    ...fullSet('a', { gpu: true }),
    verdict('SSD_SECONDARY', 'sec-1'),
    verdict('SSD_SECONDARY', 'sec-2'),
  ];
  const out = assembleBuilds(
    engineInput({
      results,
      useCase: 'gaming',
      gpuRequired: ['gaming'],
      integrated: { 'a-cpu': true },
    })
  );
  assert.equal(out.builds.length, 1);
  assert.deepEqual(rolesOf(out.builds[0]), [
    'CPU',
    'MOTHERBOARD',
    'RAM',
    'GPU',
    'PSU',
    'CASE',
    'CPU_COOLER',
    'SSD_BOOT',
  ]);
});

test('incoming order inside each bucket is preserved (no ordering)', () => {
  const results = [
    verdict('CPU', 'cpu-2'),
    verdict('CPU', 'cpu-1'),
    verdict('MOTHERBOARD', 'mb-b'),
    verdict('MOTHERBOARD', 'mb-a'),
    ...fullSet('a').filter(
      (v) => v.component_role !== 'CPU' && v.component_role !== 'MOTHERBOARD'
    ),
  ];
  const out = assembleBuilds(
    engineInput({ results, integrated: { 'cpu-2': true, 'cpu-1': true }, maxBuilds: 10 })
  );
  const seen = out.builds.map((b) => `${idsOf(b).CPU}/${idsOf(b).MOTHERBOARD}`);
  assert.deepEqual(seen.slice(0, 4), ['cpu-2/mb-b', 'cpu-2/mb-a', 'cpu-1/mb-b', 'cpu-1/mb-a']);
});

test('declaration order of the role vocabulary does not drive traversal', () => {
  assert.deepEqual([...COMPONENT_ROLES], [
    'CPU',
    'GPU',
    'MOTHERBOARD',
    'RAM',
    'SSD_BOOT',
    'SSD_SECONDARY',
    'PSU',
    'CASE',
    'CPU_COOLER',
  ]);
  assert.deepEqual([...EXPANSION_ORDER], [
    'CPU',
    'MOTHERBOARD',
    'RAM',
    'GPU',
    'PSU',
    'CASE',
    'CPU_COOLER',
    'SSD_BOOT',
  ]);
  // Shuffled verdict input still walks EXPANSION_ORDER first (CPU major).
  const results = [
    verdict('SSD_BOOT', 's1'),
    verdict('CPU_COOLER', 'c1'),
    verdict('CASE', 'k1'),
    verdict('PSU', 'p1'),
    verdict('RAM', 'r2'),
    verdict('RAM', 'r1'),
    verdict('MOTHERBOARD', 'm2'),
    verdict('MOTHERBOARD', 'm1'),
    verdict('CPU', 'cpu2'),
    verdict('CPU', 'cpu1'),
  ];
  const out = assembleBuilds(
    engineInput({ results, integrated: { cpu2: true, cpu1: true }, maxBuilds: 20 })
  );
  assert.equal(out.builds.length, 8);
  assert.deepEqual(
    out.builds.map((b) => idsOf(b).CPU),
    ['cpu2', 'cpu2', 'cpu2', 'cpu2', 'cpu1', 'cpu1', 'cpu1', 'cpu1']
  );
  assert.deepEqual(
    out.builds.map((b) => `${idsOf(b).MOTHERBOARD}/${idsOf(b).RAM}`),
    ['m2/r2', 'm2/r1', 'm1/r2', 'm1/r1', 'm2/r2', 'm2/r1', 'm1/r2', 'm1/r1']
  );
});

test('complete builds carry exactly one verdict per singular role', () => {
  const results = fullSet('a', { gpu: true });
  const out = assembleBuilds(
    engineInput({
      results,
      useCase: 'gaming',
      gpuRequired: ['gaming'],
      integrated: { 'a-cpu': false },
    })
  );
  assert.equal(out.builds.length, 1);
  const build = out.builds[0];
  assert.equal(build.components.length, 8);
  const counts = {};
  for (const c of build.components) counts[c.component_role] = (counts[c.component_role] || 0) + 1;
  assert.deepEqual(counts, {
    CPU: 1,
    MOTHERBOARD: 1,
    RAM: 1,
    GPU: 1,
    PSU: 1,
    CASE: 1,
    CPU_COOLER: 1,
    SSD_BOOT: 1,
  });
  assert.ok(!('SSD_SECONDARY' in counts));
});

test('omit-GPU builds carry seven components and keep non-GPU order', () => {
  const results = fullSet('a');
  const out = assembleBuilds(
    engineInput({ results, integrated: { 'a-cpu': true } })
  );
  assert.equal(out.builds.length, 1);
  assert.equal(out.builds[0].components.length, 7);
  assert.deepEqual(rolesOf(out.builds[0]), [
    'CPU',
    'MOTHERBOARD',
    'RAM',
    'PSU',
    'CASE',
    'CPU_COOLER',
    'SSD_BOOT',
  ]);
});

test('single RAM entry stays one opaque component; incomplete paths vanish', () => {
  const results = [
    verdict('CPU', 'cpu-1'),
    verdict('MOTHERBOARD', 'mb-1'),
    verdict('RAM', 'ram-1'),
    verdict('PSU', 'psu-1'),
    verdict('CASE', 'case-1'),
    verdict('CPU_COOLER', 'cooler-1'),
    // SSD_BOOT absent on purpose: no complete build may appear.
  ];
  const out = assembleBuilds(engineInput({ results, integrated: {} }));
  assert.deepEqual(out, { builds: [] });
});

test('REQUIRED walks every GPU verdict with no omit path', () => {
  const results = [
    ...fullSet('a'),
    verdict('GPU', 'gpu-a'),
    verdict('GPU', 'gpu-b'),
  ];
  const out = assembleBuilds(
    engineInput({
      results,
      useCase: 'gaming',
      gpuRequired: ['gaming'],
      integrated: { 'a-cpu': true },
    })
  );
  assert.equal(out.builds.length, 2);
  assert.equal(idsOf(out.builds[0]).GPU, 'gpu-a');
  assert.equal(idsOf(out.builds[1]).GPU, 'gpu-b');
  for (const b of out.builds) assert.equal(b.components.length, 8);
});

test('REQUIRED with an empty GPU bucket yields zero builds for the branch', () => {
  const results = fullSet('a');
  const out = assembleBuilds(
    engineInput({
      results,
      useCase: 'gaming',
      gpuRequired: ['gaming'],
      integrated: { 'a-cpu': false },
    })
  );
  assert.deepEqual(out, { builds: [] });
});

test('REQUIRED with mixed CPUs walks GPU paths for every CPU branch', () => {
  const results = [
    verdict('CPU', 'cpu-1'),
    verdict('CPU', 'cpu-2'),
    verdict('MOTHERBOARD', 'mb-1'),
    verdict('RAM', 'ram-1'),
    verdict('GPU', 'gpu-1'),
    verdict('PSU', 'psu-1'),
    verdict('CASE', 'case-1'),
    verdict('CPU_COOLER', 'cooler-1'),
    verdict('SSD_BOOT', 'ssd-1'),
  ];
  // The GPU bucket is global, so REQUIRED walks the GPU path under each CPU;
  // the key assertion is that no omit path is ever emitted.
  const out = assembleBuilds(
    engineInput({
      results,
      useCase: 'gaming',
      gpuRequired: ['gaming'],
      integrated: {},
      maxBuilds: 10,
    })
  );
  assert.equal(out.builds.length, 2);
  for (const b of out.builds) {
    assert.ok(idsOf(b).GPU === 'gpu-1');
    assert.equal(b.components.length, 8);
  }
});

test('OPTIONAL walks GPU verdicts first, then exactly one omit path', () => {
  const results = [
    ...fullSet('a'),
    verdict('GPU', 'gpu-a'),
    verdict('GPU', 'gpu-b'),
  ];
  const out = assembleBuilds(
    engineInput({ results, integrated: { 'a-cpu': true }, maxBuilds: 10 })
  );
  assert.equal(out.builds.length, 3);
  assert.equal(idsOf(out.builds[0]).GPU, 'gpu-a');
  assert.equal(idsOf(out.builds[1]).GPU, 'gpu-b');
  assert.ok(!('GPU' in idsOf(out.builds[2])));
  assert.equal(out.builds[2].components.length, 7);
  assert.deepEqual(rolesOf(out.builds[2]), [
    'CPU',
    'MOTHERBOARD',
    'RAM',
    'PSU',
    'CASE',
    'CPU_COOLER',
    'SSD_BOOT',
  ]);
});

test('OPTIONAL omit path can still complete when it fits the limit', () => {
  const results = fullSet('a');
  const out = assembleBuilds(
    engineInput({ results, integrated: { 'a-cpu': true }, budget: 700 })
  );
  assert.equal(out.builds.length, 1);
  assert.ok(!('GPU' in idsOf(out.builds[0])));
});

test('required use-case plus integrated GPU still walks REQUIRED (Step 3 precedence)', () => {
  const results = [...fullSet('a'), verdict('GPU', 'gpu-a')];
  const out = assembleBuilds(
    engineInput({
      results,
      useCase: 'gaming',
      gpuRequired: ['gaming'],
      integrated: { 'a-cpu': true },
      maxBuilds: 10,
    })
  );
  assert.equal(out.builds.length, 1);
  assert.equal(idsOf(out.builds[0]).GPU, 'gpu-a');
});

test('GPU verdict choice follows the active CPU product id', () => {
  const results = [
    verdict('CPU', 'cpu-igpu'),
    verdict('CPU', 'cpu-dgpu'),
    verdict('MOTHERBOARD', 'mb-1'),
    verdict('RAM', 'ram-1'),
    verdict('GPU', 'gpu-1'),
    verdict('PSU', 'psu-1'),
    verdict('CASE', 'case-1'),
    verdict('CPU_COOLER', 'cooler-1'),
    verdict('SSD_BOOT', 'ssd-1'),
  ];
  const out = assembleBuilds(
    engineInput({
      results,
      integrated: { 'cpu-igpu': true },
      maxBuilds: 10,
    })
  );
  // cpu-igpu branch: gpu-1 then omit; cpu-dgpu branch: gpu-1 only.
  assert.equal(out.builds.length, 3);
  assert.deepEqual(
    out.builds.map((b) => `${idsOf(b).CPU}/${idsOf(b).GPU || 'omit'}`),
    ['cpu-igpu/gpu-1', 'cpu-igpu/omit', 'cpu-dgpu/gpu-1']
  );
});

test('variant identity violations throw before expansion', () => {
  const badGpu = fullSet('a', { gpu: true });
  badGpu.find((v) => v.component_role === 'GPU').product_variant_id = null;
  assert.throws(
    () =>
      assembleBuilds(
        engineInput({
          results: badGpu,
          useCase: 'gaming',
          gpuRequired: ['gaming'],
          integrated: {},
        })
      ),
    (e) => e instanceof CandidateSelectionError && e.code === ERROR_CODES.INVALID_CANDIDATE
  );
  const badCpu = fullSet('a');
  badCpu.find((v) => v.component_role === 'CPU').product_variant_id = 'var-x';
  assert.throws(
    () => assembleBuilds(engineInput({ results: badCpu })),
    (e) => e instanceof CandidateSelectionError && e.code === ERROR_CODES.INVALID_CANDIDATE
  );
});

test('role/category mismatch throws', () => {
  const results = fullSet('a');
  results.find((v) => v.component_role === 'RAM').category = 'CPU';
  assert.throws(
    () => assembleBuilds(engineInput({ results })),
    (e) => e instanceof CandidateSelectionError && e.code === ERROR_CODES.ROLE_CATEGORY_MISMATCH
  );
});

test('unknown roles throw; missing verdict fields throw', () => {
  const badRole = fullSet('a');
  badRole[0] = { ...badRole[0], component_role: 'COOLER_X' };
  assert.throws(
    () => assembleBuilds(engineInput({ results: badRole })),
    (e) =>
      e instanceof CandidateSelectionError &&
      (e.code === ERROR_CODES.INVALID_COMPONENT_ROLE || e.code === ERROR_CODES.INVALID_CANDIDATE)
  );
  const missingField = fullSet('a').map((v) => ({ ...v }));
  delete missingField[0].product_id;
  assert.throws(
    () => assembleBuilds(engineInput({ results: missingField })),
    (e) =>
      e instanceof CandidateSelectionError &&
      e.code === ERROR_CODES.MISSING_REQUIRED_FIELD
  );
});

test('exact DFS discovery order across every role', () => {
  const results = [
    verdict('CPU', 'cpu-1'),
    verdict('CPU', 'cpu-2'),
    verdict('MOTHERBOARD', 'mb-1'),
    verdict('MOTHERBOARD', 'mb-2'),
    verdict('RAM', 'ram-1'),
    verdict('RAM', 'ram-2'),
    verdict('GPU', 'gpu-1'),
    verdict('PSU', 'psu-1'),
    verdict('PSU', 'psu-2'),
    verdict('CASE', 'case-1'),
    verdict('CASE', 'case-2'),
    verdict('CPU_COOLER', 'cool-1'),
    verdict('CPU_COOLER', 'cool-2'),
    verdict('SSD_BOOT', 'ssd-1'),
    verdict('SSD_BOOT', 'ssd-2'),
  ];
  const out = assembleBuilds(
    engineInput({ results, integrated: { 'cpu-1': true, 'cpu-2': true }, maxBuilds: 300 })
  );
  // 2*2*2*(1 gpu + 1 omit)*2*2*2*2 = 256 builds; check the head sequence.
  assert.equal(out.builds.length, 256);
  const sig = (b) =>
    [
      idsOf(b).CPU,
      idsOf(b).MOTHERBOARD,
      idsOf(b).RAM,
      idsOf(b).GPU || 'omit',
      idsOf(b).PSU,
      idsOf(b).CASE,
      idsOf(b).CPU_COOLER,
      idsOf(b).SSD_BOOT,
    ].join('|');
  assert.equal(
    sig(out.builds[0]),
    'cpu-1|mb-1|ram-1|gpu-1|psu-1|case-1|cool-1|ssd-1'
  );
  assert.equal(
    sig(out.builds[1]),
    'cpu-1|mb-1|ram-1|gpu-1|psu-1|case-1|cool-1|ssd-2'
  );
  assert.equal(
    sig(out.builds[2]),
    'cpu-1|mb-1|ram-1|gpu-1|psu-1|case-1|cool-2|ssd-1'
  );
  // GPU branch fully precedes the omit branch for the same prefix.
  const prefix = out.builds
    .map((b) => `${idsOf(b).CPU}/${idsOf(b).MOTHERBOARD}/${idsOf(b).RAM}`)
    .indexOf('cpu-1/mb-1/ram-1');
  assert.equal(prefix, 0);
  const firstOmit = out.builds.findIndex(
    (b) =>
      idsOf(b).CPU === 'cpu-1' &&
      idsOf(b).MOTHERBOARD === 'mb-1' &&
      idsOf(b).RAM === 'ram-1' &&
      !('GPU' in idsOf(b))
  );
  assert.equal(firstOmit, 16);
  assert.equal(sig(out.builds[firstOmit]), 'cpu-1|mb-1|ram-1|omit|psu-1|case-1|cool-1|ssd-1');
});

test('budget equality at the final role still completes', () => {
  const results = fullSet('a');
  const priceById = {
    'a-cpu': 100,
    'a-mb': 100,
    'a-ram': 100,
    'a-psu': 100,
    'a-case': 100,
    'a-cooler': 100,
    'a-ssd': 100,
  };
  const out = assembleBuilds(
    engineInput({ results, budget: 700, integrated: { 'a-cpu': true }, priceById })
  );
  assert.equal(out.builds.length, 1);
  assert.equal(out.builds[0].total_price, 700);
});

test('over-budget choice prunes only its own branch; siblings walk on', () => {
  const results = [
    verdict('CPU', 'cpu-cheap'),
    verdict('CPU', 'cpu-dear'),
    verdict('MOTHERBOARD', 'mb-1'),
    verdict('RAM', 'ram-1'),
    verdict('PSU', 'psu-1'),
    verdict('CASE', 'case-1'),
    verdict('CPU_COOLER', 'cooler-1'),
    verdict('SSD_BOOT', 'ssd-1'),
  ];
  const priceById = (v) => {
    if (v.product_id === 'cpu-dear') return 9000;
    return 100;
  };
  const out = assembleBuilds(
    engineInput({
      results,
      budget: 1000,
      integrated: { 'cpu-cheap': true, 'cpu-dear': true },
      priceById,
      maxBuilds: 10,
    })
  );
  assert.equal(out.builds.length, 1);
  assert.equal(idsOf(out.builds[0]).CPU, 'cpu-cheap');
});

test('cheaper later verdict is still considered (no ordering by price)', () => {
  const results = [
    verdict('CPU', 'cpu-dear'),
    verdict('CPU', 'cpu-cheap'),
    verdict('MOTHERBOARD', 'mb-1'),
    verdict('RAM', 'ram-1'),
    verdict('PSU', 'psu-1'),
    verdict('CASE', 'case-1'),
    verdict('CPU_COOLER', 'cooler-1'),
    verdict('SSD_BOOT', 'ssd-1'),
  ];
  const priceById = (v) => (v.product_id === 'cpu-dear' ? 9000 : 100);
  const out = assembleBuilds(
    engineInput({ results, budget: 1000, integrated: { 'cpu-cheap': true, 'cpu-dear': true }, priceById, maxBuilds: 10 })
  );
  assert.equal(out.builds.length, 1);
  assert.equal(idsOf(out.builds[0]).CPU, 'cpu-cheap');
});

test('mid-path prune: no look-ahead, immediate add-and-check', () => {
  // Motherboard is dear: every path through mb-dear dies at depth 1 while
  // mb-cheap paths complete, proving the add happens at choice time and
  // sibling paths are unaffected.
  const results = [
    verdict('CPU', 'cpu-1'),
    verdict('MOTHERBOARD', 'mb-dear'),
    verdict('MOTHERBOARD', 'mb-cheap'),
    verdict('RAM', 'ram-1'),
    verdict('PSU', 'psu-1'),
    verdict('CASE', 'case-1'),
    verdict('CPU_COOLER', 'cooler-1'),
    verdict('SSD_BOOT', 'ssd-1'),
  ];
  const priceById = (v) => {
    if (v.product_id === 'mb-dear') return 9000;
    return 100;
  };
  const out = assembleBuilds(
    engineInput({ results, budget: 1000, integrated: { 'cpu-1': true }, priceById, maxBuilds: 10 })
  );
  assert.equal(out.builds.length, 1);
  assert.equal(idsOf(out.builds[0]).MOTHERBOARD, 'mb-cheap');
});

test('all paths past the limit yield zero builds', () => {
  const results = fullSet('a');
  const out = assembleBuilds(
    engineInput({ results, budget: 10, integrated: { 'a-cpu': true } })
  );
  assert.deepEqual(out, { builds: [] });
});

test('cap of 1 returns exactly the first discovered build', () => {
  const results = [
    verdict('CPU', 'cpu-1'),
    verdict('CPU', 'cpu-2'),
    verdict('MOTHERBOARD', 'mb-1'),
    verdict('RAM', 'ram-1'),
    verdict('PSU', 'psu-1'),
    verdict('CASE', 'case-1'),
    verdict('CPU_COOLER', 'cooler-1'),
    verdict('SSD_BOOT', 'ssd-1'),
  ];
  const full = assembleBuilds(
    engineInput({ results, integrated: { 'cpu-1': true, 'cpu-2': true }, maxBuilds: 10 })
  );
  assert.equal(full.builds.length, 2);
  const capped = assembleBuilds(
    engineInput({ results, integrated: { 'cpu-1': true, 'cpu-2': true }, maxBuilds: 1 })
  );
  assert.equal(capped.builds.length, 1);
  assert.deepEqual(snapshot(capped.builds[0]), snapshot(full.builds[0]));
});

test('cap of N returns exactly the first N discovered builds', () => {
  const results = [
    verdict('CPU', 'cpu-1'),
    verdict('CPU', 'cpu-2'),
    verdict('CPU', 'cpu-3'),
    verdict('MOTHERBOARD', 'mb-1'),
    verdict('RAM', 'ram-1'),
    verdict('PSU', 'psu-1'),
    verdict('CASE', 'case-1'),
    verdict('CPU_COOLER', 'cooler-1'),
    verdict('SSD_BOOT', 'ssd-1'),
  ];
  const full = assembleBuilds(
    engineInput({ results, integrated: { 'cpu-1': true, 'cpu-2': true, 'cpu-3': true }, maxBuilds: 10 })
  );
  assert.equal(full.builds.length, 3);
  const capped = assembleBuilds(
    engineInput({ results, integrated: { 'cpu-1': true, 'cpu-2': true, 'cpu-3': true }, maxBuilds: 2 })
  );
  assert.equal(capped.builds.length, 2);
  assert.deepEqual(snapshot(capped.builds), snapshot(full.builds.slice(0, 2)));
});

test('the cap halts the walk: later paths stay unexplored', () => {
  const results = [
    verdict('CPU', 'cpu-1'),
    verdict('CPU', 'cpu-2'),
    verdict('MOTHERBOARD', 'mb-1'),
    verdict('RAM', 'ram-1'),
    verdict('PSU', 'psu-1'),
    verdict('CASE', 'case-1'),
    verdict('CPU_COOLER', 'cooler-1'),
    verdict('SSD_BOOT', 'ssd-1'),
  ];
  // Carrier deliberately lacks every cpu-2 key: any lookup past the cap
  // would throw INVALID_CANDIDATE. Cap 1 must succeed without touching it.
  const raw = Object.create(null);
  for (const v of results) {
    if (v.product_id === 'cpu-2') continue;
    Object.defineProperty(raw, priceKey(v.product_id, v.product_variant_id, v.component_role), {
      value: { selected_price: 100, currency: 'MAD', store_id: STORE_A, price_checked_at: TS, offer_id: '33333333-3333-4333-8333-333333333333', offer_class: 'SEED_UNVERIFIED' },
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  const prices = validatePrices(raw);
  const capped = assembleBuilds(
    engineInput({ results, integrated: { 'cpu-1': true, 'cpu-2': true }, maxBuilds: 1, prices })
  );
  assert.equal(capped.builds.length, 1);
  assert.equal(idsOf(capped.builds[0]).CPU, 'cpu-1');
  assert.throws(
    () =>
      assembleBuilds(
        engineInput({ results, integrated: { 'cpu-1': true, 'cpu-2': true }, maxBuilds: 10, prices })
      ),
    (e) => e instanceof CandidateSelectionError && e.code === ERROR_CODES.INVALID_CANDIDATE
  );
});

test('per-role cap is ignored: full buckets still walk with top_k_per_role = 1', () => {
  const results = [
    verdict('CPU', 'cpu-1'),
    verdict('CPU', 'cpu-2'),
    verdict('CPU', 'cpu-3'),
    verdict('MOTHERBOARD', 'mb-1'),
    verdict('RAM', 'ram-1'),
    verdict('PSU', 'psu-1'),
    verdict('CASE', 'case-1'),
    verdict('CPU_COOLER', 'cooler-1'),
    verdict('SSD_BOOT', 'ssd-1'),
  ];
  const out = assembleBuilds(
    engineInput({ results, integrated: { 'cpu-1': true, 'cpu-2': true, 'cpu-3': true }, topK: 1, maxBuilds: 10 })
  );
  assert.equal(out.builds.length, 3);
  assert.deepEqual(
    out.builds.map((b) => idsOf(b).CPU),
    ['cpu-1', 'cpu-2', 'cpu-3']
  );
});

test('builds and components carry exactly the documented keys', () => {
  const results = [...fullSet('a'), verdict('GPU', 'gpu-a')];
  const out = assembleBuilds(
    engineInput({ results, integrated: { 'a-cpu': true } })
  );
  const withGpu = out.builds.find((b) => idsOf(b).GPU === 'gpu-a');
  assert.deepEqual(Object.keys(withGpu).sort(), [
    'components',
    'currency',
    'total_price',
    'unknown_pairwise_count',
  ]);
  assert.deepEqual(Object.keys(withGpu), [
    'components',
    'total_price',
    'currency',
    'unknown_pairwise_count',
  ]);
  for (const c of withGpu.components) {
    assert.deepEqual(Object.keys(c).sort(), [
      'category',
      'compatibility_notes',
      'component_role',
      'price',
      'product_id',
      'product_variant_id',
      'status',
    ]);
    assert.deepEqual(Object.keys(c), [
      'component_role',
      'product_id',
      'product_variant_id',
      'category',
      'status',
      'price',
      'compatibility_notes',
    ]);
  }
  assert.ok(!('reason' in withGpu.components[0]));
  assert.ok(!('relationships' in withGpu.components[0]));
  assert.ok(!('SSD_SECONDARY' in idsOf(withGpu)));
});

test('Decision 22 8b: a CONDITIONAL verdict note carries onto the matching component', () => {
  // Engine 2D (item 8a) hangs each CONDITIONAL note on the verdict that
  // owns the pair: the CPU-side note (partner MOTHERBOARD) rides on the
  // CPU verdict, the MOTHERBOARD-side note (partner CPU) on the MB verdict.
  const cpuSideNote = Object.freeze({
    relationship: 'cpu_motherboard',
    rule: 'cpu_motherboard_support_exact',
    source_table: 'cpu_motherboard_support',
    source_id: 'cm-1',
    source_status: 'CONDITIONAL',
    min_bios_version: '1.2.3',
    partner_role: 'MOTHERBOARD',
    partner_product_id: 'a-mb',
    partner_product_variant_id: null,
  });
  const mbSideNote = Object.freeze({
    relationship: 'cpu_motherboard',
    rule: 'cpu_motherboard_support_family',
    source_table: 'cpu_motherboard_support',
    source_id: 'cm-2',
    source_status: 'CONDITIONAL',
    min_bios_version: '2.0.0',
    partner_role: 'CPU',
    partner_product_id: 'a-cpu',
    partner_product_variant_id: null,
  });
  const results = fullSet('a').map((v) => {
    if (v.component_role === 'CPU') {
      return { ...v, compatibility_notes: [cpuSideNote] };
    }
    if (v.component_role === 'MOTHERBOARD') {
      return { ...v, compatibility_notes: [mbSideNote] };
    }
    return v;
  });
  const out = assembleBuilds(
    engineInput({ results, integrated: { 'a-cpu': true } })
  );
  assert.equal(out.builds.length, 1);
  const build = out.builds[0];
  const cpu = build.components.find((c) => c.component_role === 'CPU');
  const mb = build.components.find((c) => c.component_role === 'MOTHERBOARD');

  // The picked partner identity matches the note: the note carries, by
  // reference - the exact note object, never a clone - inside a frozen array.
  assert.deepEqual(cpu.compatibility_notes, [cpuSideNote]);
  assert.equal(cpu.compatibility_notes[0], cpuSideNote);
  assert.ok(Object.isFrozen(cpu.compatibility_notes));
  assert.deepEqual(mb.compatibility_notes, [mbSideNote]);
  assert.equal(mb.compatibility_notes[0], mbSideNote);
  assert.ok(Object.isFrozen(mb.compatibility_notes));

  // Every other component gets a frozen [] - the key is always present.
  for (const c of build.components) {
    if (c.component_role === 'CPU' || c.component_role === 'MOTHERBOARD') continue;
    assert.deepEqual(c.compatibility_notes, []);
    assert.ok(Object.isFrozen(c.compatibility_notes));
  }
});

test('Decision 22 8b: notes narrow to the partner picked in this build (never leak)', () => {
  // One note, written against motherboard b-mb: the build that picks a-mb
  // must NOT inherit it; the build that picks b-mb must.
  const note = Object.freeze({
    relationship: 'cpu_motherboard',
    rule: 'cpu_motherboard_support_exact',
    source_table: 'cpu_motherboard_support',
    source_id: 'cm-3',
    source_status: 'CONDITIONAL',
    min_bios_version: '1.4.0',
    partner_role: 'MOTHERBOARD',
    partner_product_id: 'b-mb',
    partner_product_variant_id: null,
  });
  const results = [
    { ...verdict('CPU', 'a-cpu'), compatibility_notes: [note] },
    verdict('MOTHERBOARD', 'a-mb'),
    verdict('MOTHERBOARD', 'b-mb'),
    verdict('RAM', 'a-ram'),
    verdict('PSU', 'a-psu'),
    verdict('CASE', 'a-case'),
    verdict('CPU_COOLER', 'a-cooler'),
    verdict('SSD_BOOT', 'a-ssd'),
  ];
  const out = assembleBuilds(
    engineInput({ results, integrated: { 'a-cpu': true } })
  );
  assert.equal(out.builds.length, 2);
  const notesFor = (build) =>
    build.components.find((c) => c.component_role === 'CPU').compatibility_notes;
  const withOtherMb = out.builds.find((b) => idsOf(b).MOTHERBOARD === 'a-mb');
  const withNotedMb = out.builds.find((b) => idsOf(b).MOTHERBOARD === 'b-mb');

  // The note's partner is not the one picked here: it must not leak.
  assert.deepEqual(notesFor(withOtherMb), []);
  assert.ok(Object.isFrozen(notesFor(withOtherMb)));

  // Same verdict, partner b-mb picked: the note applies.
  assert.deepEqual(notesFor(withNotedMb), [note]);
  assert.equal(notesFor(withNotedMb)[0], note);
});

// ---------------------------------------------------------------------------
// Decision 23 O2: build-local unknown_pairwise_count fixtures
// ---------------------------------------------------------------------------

/**
 * Mixed verdicts fixture: cpu-1/mb-1 sockets match with an exact PASS row;
 * mb-1/ram-1 share ddr5; no platform mapping exists; case-1 carries an ATX
 * presence row; no cooler_socket rows exist; cooler-1 is air; no v:gpu-1-var
 * entry exists.
 */
function o2MixedContext() {
  return Object.freeze({
    candidates: Object.freeze({}),
    specs: Object.freeze({
      'p:cpu-1': { socket_id: 'am5', tdp_watts: 125 },
      'p:mb-1': { socket_id: 'am5', memory_type_id: 'ddr5', form_factor: 'ATX', dimm_slots: 4, max_memory_capacity_gb: 128 },
      'p:ram-1': { memory_type_id: 'ddr5', module_count: 2, capacity_per_module_gb: 8 },
      'p:psu-1': { rated_wattage: 650 },
      'p:case-1': { max_gpu_length_mm: 350, max_gpu_thickness_slots: 4, max_cpu_cooler_height_mm: 170 },
      'p:cooler-1': { cooler_requires_radiator: false, cooling_type: 'AIR', height_mm: 155, max_tdp_watts: 250 },
    }),
    platform_by_socket: Object.freeze({}),
    compat: Object.freeze({
      cpu_motherboard_exact: Object.freeze({
        'mb-1': Object.freeze([
          {
            cpu_product_id: 'cpu-1',
            support_status: 'PASS',
            source_table: 'cpu_motherboard_support',
            source_id: 'cm-o2',
          },
        ]),
      }),
      case_form_factor: Object.freeze({
        'case-1': Object.freeze([{ form_factor: 'ATX' }]),
      }),
    }),
  });
}

function o2MixedResults({ gpuCount = 0 } = {}) {
  const results = [
    verdict('CPU', 'cpu-1', { unknown_pairwise_count: 97 }),
    verdict('MOTHERBOARD', 'mb-1', { unknown_pairwise_count: 5 }),
    verdict('RAM', 'ram-1', { unknown_pairwise_count: 11 }),
    verdict('PSU', 'psu-1', { unknown_pairwise_count: 9 }),
    verdict('CASE', 'case-1', { unknown_pairwise_count: 8 }),
    verdict('CPU_COOLER', 'cooler-1', { unknown_pairwise_count: 7 }),
    verdict('SSD_BOOT', 'ssd-1', { unknown_pairwise_count: 7 }),
  ];
  if (gpuCount !== 0) {
    results.push(verdict('GPU', 'gpu-1', { unknown_pairwise_count: gpuCount }));
  }
  return results;
}

test('Decision 23 O2: builds carry count from build-local pairwise re-evaluation', () => {
  // 7 picked components (no GPU) -> 6 pair slots: cpu_motherboard PASS
  // (am5 == am5 plus the exact PASS row); motherboard_memory PASS
  // (ddr5 == ddr5); platform_memory UNKNOWN (no platform mapping, so the
  // check has no evidence); case_form_factor PASS (ATX presence row);
  // cooler_socket UNKNOWN (no cooler_socket row for am5); case_radiator
  // PASS (air cooler, so the rule does not apply). Expected count: 2.
  const out = assembleBuilds(
    engineInput({
      results: o2MixedResults(),
      integrated: { 'cpu-1': true },
      filteringContext: o2MixedContext(),
    })
  );
  assert.equal(out.builds.length, 1);
  // The verdict counts are deliberately absurd (sum 144): the old
  // verdict-sum would report 144, independent of the implementation.
  assert.equal(out.builds[0].unknown_pairwise_count, 2);
  // The count is per-build data only: components never carry it.
  for (const c of out.builds[0].components) {
    assert.ok(!('unknown_pairwise_count' in c));
  }
  assert.ok(Object.isFrozen(out.builds[0]));
});

test('Decision 23 O2: the GPU-omit path counts only the remaining picked pairs', () => {
  // Same fixture plus gpu-1: 8 pair slots with a GPU (the 6 above plus
  // gpu_psu and gpu_case, both UNKNOWN because no v:gpu-1-var entry
  // exists), so 2 + 2 = 4; the omit path has no GPU partner, so those 2
  // slots do not exist, so 2. (7 vs 8 picked components; 6 vs 8 pair
  // slots per PAIRWISE_CHECKS: 1+2+1+2+2.)
  const out = assembleBuilds(
    engineInput({
      results: o2MixedResults({ gpuCount: 999 }),
      integrated: { 'cpu-1': true },
      filteringContext: o2MixedContext(),
    })
  );
  assert.equal(out.builds.length, 2);
  for (const build of out.builds) {
    const expected = idsOf(build).GPU === 'gpu-1' ? 4 : 2;
    assert.equal(build.unknown_pairwise_count, expected);
  }
});

test('Decision 23 O2: verdict-level counts never reach the build count', () => {
  const counted = (count) =>
    o2MixedResults().map((v) => ({ ...v, unknown_pairwise_count: count }));
  const first = assembleBuilds(
    engineInput({
      results: counted(0),
      integrated: { 'cpu-1': true },
      filteringContext: o2MixedContext(),
    })
  );
  const second = assembleBuilds(
    engineInput({
      results: [...counted(145), verdict('CPU', 'cpu-x', { status: 'REJECT' })],
      integrated: { 'cpu-1': true },
      filteringContext: o2MixedContext(),
    })
  );
  assert.equal(first.builds.length, 1);
  assert.equal(second.builds.length, 1);
  assert.equal(first.builds[0].unknown_pairwise_count, 2);
  assert.equal(second.builds[0].unknown_pairwise_count, 2);
});

test('Decision 23 O2: each co-occurring pair is counted once', () => {
  const filteringContext = Object.freeze({
    candidates: Object.freeze({}),
    specs: Object.freeze({
      'p:cpu-1': { socket_id: 'am5', tdp_watts: 125 },
      'p:mb-1': { socket_id: 'am5', memory_type_id: 'ddr5', form_factor: 'ATX', dimm_slots: 4, max_memory_capacity_gb: 128 },
      'p:ram-1': { memory_type_id: 'ddr5', module_count: 2, capacity_per_module_gb: 8 },
      'p:psu-1': { rated_wattage: 650 },
      'p:case-1': { max_gpu_length_mm: 350, max_gpu_thickness_slots: 4, max_cpu_cooler_height_mm: 170 },
      'p:cooler-1': { cooler_requires_radiator: false, cooling_type: 'AIR', height_mm: 155, max_tdp_watts: 250 },
    }),
    platform_by_socket: Object.freeze({ am5: 'plat-am5' }),
    compat: Object.freeze({
      platform_memory: Object.freeze({
        'plat-am5': Object.freeze([
          {
            memory_type_id: 'ddr5',
            support_status: 'PASS',
            source_table: 'platform_memory_support',
            source_id: 'pm-o2',
          },
        ]),
      }),
      cooler_socket: Object.freeze({
        'cooler-1': Object.freeze([
          {
            socket_id: 'am5',
            support_status: 'PASS',
            source_table: 'cooler_socket_support',
            source_id: 'cs-o2',
          },
        ]),
      }),
      case_form_factor: Object.freeze({
        'case-1': Object.freeze([{ form_factor: 'ATX' }]),
      }),
    }),
  });
  const results = [
    verdict('CPU', 'cpu-1', { unknown_pairwise_count: 1 }),
    verdict('MOTHERBOARD', 'mb-1', { unknown_pairwise_count: 1 }),
    verdict('RAM', 'ram-1'),
    verdict('PSU', 'psu-1'),
    verdict('CASE', 'case-1'),
    verdict('CPU_COOLER', 'cooler-1'),
    verdict('SSD_BOOT', 'ssd-1'),
  ];
  const out = assembleBuilds(
    engineInput({ results, integrated: { 'cpu-1': true }, filteringContext })
  );
  assert.equal(out.builds.length, 1);
  assert.equal(out.builds[0].unknown_pairwise_count, 1);
});

test('verdict unknown_pairwise_count gate fails fast', () => {
  const base = [
    verdict('CPU', 'cpu-1'),
    verdict('MOTHERBOARD', 'mb-1'),
    verdict('RAM', 'ram-1'),
    verdict('PSU', 'psu-1'),
    verdict('CASE', 'case-1'),
    verdict('CPU_COOLER', 'cooler-1'),
    verdict('SSD_BOOT', 'ssd-1'),
  ];
  const missing = base.map((v) => {
    const { unknown_pairwise_count, ...rest } = v;
    void unknown_pairwise_count;
    return rest;
  });
  const negative = verdict('CPU', 'cpu-1', { unknown_pairwise_count: -1 });
  const fractional = verdict('CPU', 'cpu-1', { unknown_pairwise_count: 1.5 });
  const cases = [
    [missing, ERROR_CODES.MISSING_REQUIRED_FIELD, 'results.0.unknown_pairwise_count'],
    [[negative, ...base.slice(1)], ERROR_CODES.INVALID_FIELD_VALUE, 'results.0.unknown_pairwise_count'],
    [[fractional, ...base.slice(1)], ERROR_CODES.INVALID_FIELD_VALUE, 'results.0.unknown_pairwise_count'],
  ];
  for (const [results, code, field] of cases) {
    assert.throws(
      () => assembleBuilds(engineInput({ results, integrated: { 'cpu-1': true } })),
      (e) => e instanceof CandidateSelectionError && e.code === code && e.field === field,
      `${code} at ${field}`
    );
  }
});

test('component price is the exact frozen carrier object (identity, not copy)', () => {
  const results = [...fullSet('a'), verdict('GPU', 'gpu-a')];
  const input = engineInput({ results, integrated: { 'a-cpu': true } });
  const out = assembleBuilds(input);
  const withGpu = out.builds.find((b) => idsOf(b).GPU === 'gpu-a');
  assert.ok(withGpu);
  for (const c of withGpu.components) {
    const key = priceKey(c.product_id, c.product_variant_id, c.component_role);
    assert.equal(c.price, input.prices[key]);
  }
  // Verdicts and carrier hold no emitted-component aliases back.
});

test('total price is the exact arithmetic sum; currency passes through', () => {
  const results = [...fullSet('a'), verdict('GPU', 'gpu-a')];
  const priceById = {
    'a-cpu': 1000,
    'a-mb': 800,
    'a-ram': 400,
    'gpu-a': 2500,
    'a-psu': 600,
    'a-case': 500,
    'a-cooler': 300,
    'a-ssd': 450,
  };
  const out = assembleBuilds(
    engineInput({
      results,
      integrated: { 'a-cpu': true },
      priceById,
      currency: 'EUR',
    })
  );
  assert.equal(out.builds.length, 2);
  const withGpu = out.builds.find((b) => idsOf(b).GPU === 'gpu-a');
  assert.equal(withGpu.total_price, 1000 + 800 + 400 + 2500 + 600 + 500 + 300 + 450);
  assert.equal(withGpu.currency, 'EUR');
  const omit = out.builds.find((b) => !('GPU' in idsOf(b)));
  assert.equal(omit.total_price, 1000 + 800 + 400 + 600 + 500 + 300 + 450);
  assert.equal(omit.currency, 'EUR');
});

test('no rounding, no coercion: sums stay numeric', () => {
  const results = fullSet('a');
  const priceById = {
    'a-cpu': 199.99,
    'a-mb': 100.01,
    'a-ram': 50,
    'a-psu': 50,
    'a-case': 50,
    'a-cooler': 50,
    'a-ssd': 50,
  };
  const out = assembleBuilds(
    engineInput({ results, budget: 100000, integrated: { 'a-cpu': true }, priceById })
  );
  assert.equal(typeof out.builds[0].total_price, 'number');
  assert.equal(out.builds[0].total_price, 199.99 + 100.01 + 50 + 50 + 50 + 50 + 50);
});

test('empty results return a frozen empty envelope', () => {
  const input = engineInput({ results: [], prices: validatePrices(Object.create(null)) });
  const out = assembleBuilds(input);
  assert.deepEqual(out, { builds: [] });
  assert.ok(Object.isFrozen(out));
  assert.ok(Object.isFrozen(out.builds));
  assert.deepEqual(Object.keys(out), ['builds']);
});

test('same frozen input twice yields deeply equal output', () => {
  const results = [
    verdict('CPU', 'cpu-1'),
    verdict('CPU', 'cpu-2'),
    verdict('MOTHERBOARD', 'mb-1'),
    verdict('RAM', 'ram-1'),
    verdict('GPU', 'gpu-1'),
    verdict('PSU', 'psu-1'),
    verdict('CASE', 'case-1'),
    verdict('CPU_COOLER', 'cooler-1'),
    verdict('SSD_BOOT', 'ssd-1'),
  ];
  const first = engineInput({ results, maxBuilds: 10 });
  const second = engineInput({ results, maxBuilds: 10 });
  const a = assembleBuilds(first);
  const b = assembleBuilds(second);
  assert.deepEqual(snapshot(a), snapshot(b));
  assert.deepEqual(
    a.builds.map((x) => idsOf(x)),
    b.builds.map((x) => idsOf(x))
  );
});

test('inputs stay untouched: verdicts, buckets, prices and caps are read-only', () => {
  const results = [...fullSet('a'), verdict('GPU', 'gpu-a')];
  const input = engineInput({ results, integrated: { 'a-cpu': true }, maxBuilds: 10 });
  const beforeInput = snapshot(input);
  const beforeResults = snapshot(results);
  const gpuKey = priceKey('gpu-a', 'gpu-a-var', 'GPU');
  const beforePrice = snapshot(input.prices[gpuKey]);
  const out = assembleBuilds(input);
  assert.deepEqual(snapshot(input), beforeInput);
  assert.deepEqual(snapshot(results), beforeResults);
  assert.deepEqual(snapshot(input.prices[gpuKey]), beforePrice);
  assert.ok(Object.isFrozen(input.prices[gpuKey]));
});

test('every emitted layer is frozen: envelope, builds, components, prices', () => {
  const results = [...fullSet('a'), verdict('GPU', 'gpu-a')];
  const out = assembleBuilds(
    engineInput({ results, integrated: { 'a-cpu': true } })
  );
  assert.ok(out.builds.length >= 2);
  assert.ok(Object.isFrozen(out));
  assert.ok(Object.isFrozen(out.builds));
  for (const b of out.builds) {
    assert.ok(Object.isFrozen(b));
    assert.ok(Object.isFrozen(b.components));
    for (const c of b.components) {
      assert.ok(Object.isFrozen(c));
      assert.ok(Object.isFrozen(c.price));
    }
  }
});

test('frozen verdict input still walks (idempotent consumption)', () => {
  const results = fullSet('a');
  const frozen = Object.freeze(results.map((v) => Object.freeze({ ...v, relationships: Object.freeze({ ...v.relationships }) })));
  const out = assembleBuilds(
    engineInput({ results: frozen, integrated: { 'a-cpu': true } })
  );
  assert.equal(out.builds.length, 1);
});

test('reason and relationships never steer or leak into expansion', () => {
  const results = [
    verdict('CPU', 'cpu-1', { reason: 'SOME_CODE', relationships: { cpu_motherboard: 'PASS' } }),
    verdict('MOTHERBOARD', 'mb-1', { relationships: { cpu_motherboard: 'UNKNOWN' } }),
    verdict('RAM', 'ram-1', { status: 'UNKNOWN', reason: 'OTHER_CODE' }),
    verdict('PSU', 'psu-1'),
    verdict('CASE', 'case-1'),
    verdict('CPU_COOLER', 'cooler-1'),
    verdict('SSD_BOOT', 'ssd-1'),
  ];
  const out = assembleBuilds(engineInput({ results, integrated: { 'cpu-1': true } }));
  assert.equal(out.builds.length, 1);
  for (const c of out.builds[0].components) {
    assert.ok(!('reason' in c));
    assert.ok(!('relationships' in c));
  }
  assert.equal(idsOf(out.builds[0]).RAM, 'ram-1');
});

// ---------------------------------------------------------------------------
// Decision 16: pairwise branch validation (Engine 2D evaluators, DFS gate)
// ---------------------------------------------------------------------------

/** A context whose cpu_spec / motherboard_spec entries carry only sockets. */
function cpuMotherboardContext({ specs = {}, exact = {}, family = {} } = {}) {
  return Object.freeze({
    candidates: Object.freeze({}),
    specs: Object.freeze(specs),
    platform_by_socket: Object.freeze({}),
    compat: Object.freeze({
      cpu_motherboard_exact: Object.freeze(exact),
      cpu_motherboard_family: Object.freeze(family),
    }),
  });
}

/** A context with only the variant / product spec entries a pair reads. */
function pairSpecContext(specs) {
  return Object.freeze({
    candidates: Object.freeze({}),
    specs: Object.freeze(specs),
    platform_by_socket: Object.freeze({}),
    compat: Object.freeze({}),
  });
}

test('Decision 16: a pairwise FAIL with an already-picked partner abandons the branch', () => {
  // Seed-shaped fixture (database/seeds/001_minimal_builds.sql): two AM5
  // CPUs, two boards. The budget board carries an exact-SKU FAIL row for
  // cpu-2 while its family rule still passes cpu-1 - so every verdict stays
  // individually eligible, but the cpu-2 x budget-board pair is a definite
  // FAIL that Engine 2D's best-of-partner verdict masked.
  const filteringContext = cpuMotherboardContext({
    specs: {
      'p:cpu-1': { socket_id: 'am5' },
      'p:cpu-2': { socket_id: 'am5' },
      'p:mb-budget': { socket_id: 'am5' },
      'p:mb-tier': { socket_id: 'am5' },
    },
    exact: {
      // Exact-SKU record: cpu-2 is NOT validated on the budget board.
      'mb-budget': [
        { cpu_product_id: 'cpu-2', support_status: 'FAIL', min_bios_version: null },
      ],
    },
    family: {
      'mb-budget': [{ cpu_product_family_id: 'fam-budget', support_status: 'PASS' }],
      'mb-tier': [
        { cpu_product_family_id: 'fam-budget', support_status: 'PASS' },
        { cpu_product_family_id: 'fam-tier', support_status: 'PASS' },
      ],
    },
  });
  const results = [
    verdict('CPU', 'cpu-1'),
    verdict('CPU', 'cpu-2'),
    verdict('MOTHERBOARD', 'mb-budget'),
    verdict('MOTHERBOARD', 'mb-tier'),
    verdict('RAM', 'ram-1'),
    verdict('GPU', 'gpu-1'),
    verdict('PSU', 'psu-1'),
    verdict('CASE', 'case-1'),
    verdict('CPU_COOLER', 'cooler-1'),
    verdict('SSD_BOOT', 'ssd-1'),
  ];
  const out = assembleBuilds(
    engineInput({
      results,
      integrated: { 'cpu-1': true, 'cpu-2': true },
      maxBuilds: 100,
      filteringContext,
    })
  );

  // cpu-1 pairs with both boards; cpu-2 only with the tier board - the
  // cpu-2/mb-budget branch dies at the MOTHERBOARD pick, before descent.
  const combos = out.builds.map(
    (b) => `${idsOf(b).CPU}/${idsOf(b).MOTHERBOARD}/${idsOf(b).GPU || 'omit'}`
  );
  assert.deepEqual(combos, [
    'cpu-1/mb-budget/gpu-1',
    'cpu-1/mb-budget/omit',
    'cpu-1/mb-tier/gpu-1',
    'cpu-1/mb-tier/omit',
    'cpu-2/mb-tier/gpu-1',
    'cpu-2/mb-tier/omit',
  ]);

  // The same verdicts under an empty context (every pair UNKNOWN) assemble
  // all eight combos: the prune comes from the pair data, not the verdicts.
  const ungated = assembleBuilds(
    engineInput({
      results,
      integrated: { 'cpu-1': true, 'cpu-2': true },
      maxBuilds: 100,
    })
  );
  assert.equal(ungated.builds.length, 8);

  // Decision 23 O2: the count is the build-local re-evaluation (11 slots with
  // a GPU, 9 on the omit path - E8/Decision 45 added cooler_tdp,
  // mb_memory_slots and mb_memory_capacity to PAIRWISE_CHECKS). Derivation:
  // cpu-1/mb-budget and both cpus x mb-tier match sockets with no support
  // row (cpu specs carry no product_family_id, so the family lookup cannot
  // match) -> UNKNOWN; the context carries no memory/platform/form-factor/
  // cooler/GPU/radiator/TDP/capacity data, so the other slots are UNKNOWN
  // too; none is FAIL (a FAIL pair would have abandoned the branch before
  // descent).
  for (const b of out.builds) {
    assert.equal(b.unknown_pairwise_count, idsOf(b).GPU ? 11 : 9);
  }
});

test('Decision 16: an UNKNOWN pair stays eligible (no demotion, no prune)', () => {
  // Sockets match but no support row exists anywhere: the cpu<->mb pair
  // aggregates to UNKNOWN, and UNKNOWN branches assemble exactly like PASS.
  const filteringContext = cpuMotherboardContext({
    specs: {
      'p:u-cpu': { socket_id: 'am5' },
      'p:u-mb': { socket_id: 'am5' },
    },
  });
  const results = fullSet('u', { status: 'UNKNOWN' });
  const out = assembleBuilds(
    engineInput({ results, integrated: { 'u-cpu': true }, filteringContext })
  );
  assert.equal(out.builds.length, 1);
  assert.equal(idsOf(out.builds[0]).MOTHERBOARD, 'u-mb');
  assert.equal(idsOf(out.builds[0]).CPU_COOLER, 'u-cooler');
});

test('Decision 16: a GPU<->PSU FAIL prunes only the paths that pick the pair', () => {
  // The GPU wants 550 W; the PSU provides 400 W. Every GPU-present path dies
  // at the PSU pick (the wattage FAIL beats the connector UNKNOWN), while the
  // omit path - no GPU picked, no pair - survives untouched.
  const filteringContext = pairSpecContext({
    'v:gpu-1-var': { recommended_psu_watts: 550, required_power_connectors: null },
    'p:psu-weak': { rated_wattage: 400, power_connectors: null },
  });
  const results = [
    verdict('CPU', 'a-cpu'),
    verdict('MOTHERBOARD', 'a-mb'),
    verdict('RAM', 'a-ram'),
    verdict('GPU', 'gpu-1'),
    verdict('PSU', 'psu-weak'),
    verdict('CASE', 'a-case'),
    verdict('CPU_COOLER', 'a-cooler'),
    verdict('SSD_BOOT', 'a-ssd'),
  ];
  const out = assembleBuilds(
    engineInput({ results, integrated: { 'a-cpu': true }, filteringContext })
  );
  assert.equal(out.builds.length, 1);
  assert.ok(!('GPU' in idsOf(out.builds[0])));
  assert.equal(idsOf(out.builds[0]).PSU, 'psu-weak');

  // REQUIRED: the only path picks the GPU, so the FAIL at the PSU pick
  // leaves zero builds.
  const required = assembleBuilds(
    engineInput({
      results,
      useCase: 'gaming',
      gpuRequired: ['gaming'],
      integrated: {},
      filteringContext,
    })
  );
  assert.deepEqual(required, { builds: [] });
});

test('Decision 26: a HIGH-TGP NULL connector FAIL prunes the (GPU, PSU) paths', () => {
  // Decision 26 / architecture 5.2: the board draws 300 W and requires
  // 12VHPWR; the PSU's 12VHPWR count is NULL (unverified). Before Decision 26
  // that pair read UNKNOWN and survived into a build; it is now a FAIL, so the
  // Decision 16 gate abandons every GPU-present path. The omit path - no GPU
  // picked, no pair - survives untouched.
  const makeContext = (tgp) => pairSpecContext({
    'v:gpu-1-var': {
      recommended_psu_watts: 650,
      required_power_connectors: { '12vhpwr': 1 },
      board_tgp_watts: tgp,
    },
    'p:psu-hpwr-null': {
      rated_wattage: 850,
      power_connectors: { '24pin_atx': 1, eps: 2, pcie_8pin: 4, '12vhpwr': null, sata: 6 },
    },
  });
  const results = [
    verdict('CPU', 'a-cpu'),
    verdict('MOTHERBOARD', 'a-mb'),
    verdict('RAM', 'a-ram'),
    verdict('GPU', 'gpu-1'),
    verdict('PSU', 'psu-hpwr-null'),
    verdict('CASE', 'a-case'),
    verdict('CPU_COOLER', 'a-cooler'),
    verdict('SSD_BOOT', 'a-ssd'),
  ];

  const out = assembleBuilds(
    engineInput({ results, integrated: { 'a-cpu': true }, filteringContext: makeContext(300) })
  );
  assert.equal(out.builds.length, 1);
  assert.ok(!('GPU' in idsOf(out.builds[0])));
  assert.equal(idsOf(out.builds[0]).PSU, 'psu-hpwr-null');

  // Below the 200 W threshold the same pair stays UNKNOWN: the GPU path is
  // kept (GPU-present build first, omit path after it).
  const kept = assembleBuilds(
    engineInput({ results, integrated: { 'a-cpu': true }, filteringContext: makeContext(150) })
  );
  assert.equal(kept.builds.length, 2);
  assert.equal(idsOf(kept.builds[0]).GPU, 'gpu-1');
});

test('Decision 16: a GPU<->CASE FAIL prunes at the CASE pick', () => {
  const filteringContext = pairSpecContext({
    'v:gpu-1-var': { length_mm: 320, width_slots: 2 },
    'p:case-small': { max_gpu_length_mm: 300, max_gpu_thickness_slots: 3, max_cpu_cooler_height_mm: 170 },
  });
  const results = [
    verdict('CPU', 'a-cpu'),
    verdict('MOTHERBOARD', 'a-mb'),
    verdict('RAM', 'a-ram'),
    verdict('GPU', 'gpu-1'),
    verdict('PSU', 'a-psu'),
    verdict('CASE', 'case-small'),
    verdict('CPU_COOLER', 'a-cooler'),
    verdict('SSD_BOOT', 'a-ssd'),
  ];
  const out = assembleBuilds(
    engineInput({ results, integrated: { 'a-cpu': true }, filteringContext })
  );
  assert.equal(out.builds.length, 1);
  assert.ok(!('GPU' in idsOf(out.builds[0])));
  assert.equal(idsOf(out.builds[0]).CASE, 'case-small');
});

test('Decision 16: a malformed filtering_context fails fast before expansion', () => {
  const results = fullSet('a');
  for (const bad of ['context', 42, [], true]) {
    assert.throws(
      () =>
        assembleBuilds(
          engineInput({ results, integrated: { 'a-cpu': true }, filteringContext: bad })
        ),
      (e) => e instanceof CandidateSelectionError && e.code === ERROR_CODES.INVALID_INPUT,
      `expected INVALID_INPUT for ${JSON.stringify(bad)}`
    );
  }
});

test('public surface is assembleBuilds plus the Decision 55/56 verdicts', () => {
  const api = require('../../../packages/recommendation-core/src/assembly/assemble');
  assert.deepEqual(Object.keys(api).sort(), [
    'EXPANSION_ORDER',
    'assembleBuilds',
    'evaluateBuild',
    'evaluateBuildReplacement',
  ]);
  assert.equal(typeof assembleBuilds, 'function');
  assert.equal(assembleBuilds.length, 2);
  assert.equal(typeof evaluateBuildReplacement, 'function');
  // One argument object, like assembleBuilds: no positional overload.
  assert.equal(evaluateBuildReplacement.length, 1);
  // Decision 56's whole-build verdict takes the same single argument object.
  assert.equal(typeof evaluateBuild, 'function');
  assert.equal(evaluateBuild.length, 1);
  assert.deepEqual([...EXPANSION_ORDER], [
    'CPU',
    'MOTHERBOARD',
    'RAM',
    'GPU',
    'PSU',
    'CASE',
    'CPU_COOLER',
    'SSD_BOOT',
  ]);
  assert.ok(Object.isFrozen(EXPANSION_ORDER));
});

test('expansion order pins the vocabulary mapping, not a copy of it', () => {
  for (const role of EXPANSION_ORDER) {
    assert.equal(CATEGORY_FOR[role], ROLE_CATEGORIES[role]);
  }
});

// Step 4B PR 3: the implementation moved into the core package, so this
// structural assertion reads it at its new home instead of the shim that now
// sits beside this test (a shim would pass a "no SQL" check vacuously).
const ASSEMBLE_SOURCE = fs.readFileSync(
  path.join(__dirname, '..', '..', '..', 'packages', 'recommendation-core', 'src', 'assembly', 'assemble.js'),
  'utf8'
);

test('assemble.js keeps its source boundary', () => {
  const forbidden = [
    'new Pool',
    '.query(',
    'SELECT',
    'INSERT',
    'UPDATE',
    'DELETE',
    'store_offer',
    'top_k_per_role',
    'freshness',
    'penalty',
    'compatibility/',
    'context-loader',
    'COMPONENT_ROLES',
    'Math.random',
    'Date.now',
  ];
  for (const needle of forbidden) {
    assert.equal(ASSEMBLE_SOURCE.includes(needle), false, `must not contain ${needle}`);
  }
  assert.equal(/require\(['"]pg['"]\)/.test(ASSEMBLE_SOURCE), false, 'must not contain pg require');
  assert.equal(/\branking\b/i.test(ASSEMBLE_SOURCE), false, 'must not contain ranking');
  assert.equal(/\bscore\b/i.test(ASSEMBLE_SOURCE), false, 'must not contain score');
  assert.equal(/\brank\b/i.test(ASSEMBLE_SOURCE), false, 'must not contain rank');
});

test('assemble.js uses only the six allowed engine requires', () => {
  const requires = [...ASSEMBLE_SOURCE.matchAll(/require\('([^']+)'\)/g)].map((m) => m[1]);
  assert.deepEqual(requires, [
    '../candidates/roles',
    '../candidates/errors',
    './limits',
    './prices',
    './gpu-policy',
    '../filtering/filter',
  ]);
  assert.equal(ASSEMBLE_SOURCE.includes('async('), false);
  assert.equal(ASSEMBLE_SOURCE.includes('await('), false);
  const exportsFound = [...ASSEMBLE_SOURCE.matchAll(/module\.exports\s*=\s*\{([^}]*)\}/g)].map((m) =>
    m[1].replace(/\s/g, '')
  );
  // Decision 55 adds the swap preview and Decision 56 the whole-build verdict
  // the committed swap persists; the one-table/one-evaluator pin above is what
  // keeps either from growing a second vocabulary.
  assert.deepEqual(exportsFound, [
    'assembleBuilds,EXPANSION_ORDER,evaluateBuild,evaluateBuildReplacement',
  ]);
});

// ---------------------------------------------------------------------------
// Cross-module composition (Step 5 audit): Step 1 -> Step 2 -> Step 4
// ---------------------------------------------------------------------------

test('full pipeline composes: Step 1 frozen input + Step 2 carrier + Step 4 assembly', () => {
  const results = [...fullSet('a'), verdict('GPU', 'gpu-a')];
  const rawCarrier = Object.create(null);
  for (const v of results) {
    Object.defineProperty(rawCarrier, priceKey(v.product_id, v.product_variant_id, v.component_role), {
      value: { selected_price: 100, currency: 'MAD', store_id: STORE_A, price_checked_at: TS, offer_id: '33333333-3333-4333-8333-333333333333', offer_class: 'SEED_UNVERIFIED' },
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  const rawInput = engineInput({
    results,
    integrated: { 'a-cpu': true },
    // Arbitrary order on purpose: required_roles must never drive traversal.
    requiredRoles: ['SSD_BOOT', 'PSU', 'RAM', 'CPU_COOLER', 'CASE', 'CPU', 'MOTHERBOARD', 'GPU'],
    prices: rawCarrier,
  });

  // Step 1 preserves the raw carrier by reference: no copy, no freeze, no normalization.
  const validated = validateEngine3Input(rawInput);
  assert.equal(validated.prices, rawInput.prices);
  assert.equal(Object.isFrozen(validated.prices), false);

  // Step 2 validates the preserved carrier; Step 4 consumes the re-injected result.
  const prices = validatePrices(rawInput.prices);
  const out = assembleBuilds({ ...validated, prices });

  // OPTIONAL GPU: the GPU build first, then exactly one omit build.
  assert.equal(out.builds.length, 2);
  assert.equal(idsOf(out.builds[0]).GPU, 'gpu-a');
  assert.equal(idsOf(out.builds[1]).GPU, undefined);
  assert.deepEqual(rolesOf(out.builds[0]), [...EXPANSION_ORDER]);
  assert.deepEqual(rolesOf(out.builds[1]), EXPANSION_ORDER.filter((role) => role !== 'GPU'));

  // Price identity across the composition: exact frozen carrier entries.
  assert.equal(out.builds[0].total_price, 800);
  assert.equal(out.builds[1].total_price, 700);
  for (const build of out.builds) {
    for (const c of build.components) {
      assert.equal(c.price, prices[priceKey(c.product_id, c.product_variant_id, c.component_role)]);
      assert.equal(c.price.currency, build.currency);
      assert.ok(Object.isFrozen(c.price));
    }
  }
  assert.ok(Object.isFrozen(out));
  for (const build of out.builds) {
    assert.ok(Object.isFrozen(build));
    assert.ok(Object.isFrozen(build.components));
  }
});

test('full pipeline immutability: the complete composition never mutates caller-owned data', () => {
  const results = [...fullSet('a'), verdict('GPU', 'gpu-a')];
  const gpuRequired = ['gaming', '3d-rendering'];
  const integrated = { 'a-cpu': true, 'cpu-x': false };
  const caps = { top_k_per_role: 3, max_builds_per_query: 10 };
  const requiredRoles = ['RAM', 'SSD_BOOT', 'CPU'];
  const rawCarrier = Object.create(null);
  for (const v of results) {
    Object.defineProperty(rawCarrier, priceKey(v.product_id, v.product_variant_id, v.component_role), {
      value: { selected_price: 100, currency: 'MAD', store_id: STORE_A, price_checked_at: TS, offer_id: '33333333-3333-4333-8333-333333333333', offer_class: 'SEED_UNVERIFIED' },
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  const rawInput = {
    results,
    budget_amount: 100000,
    currency: 'MAD',
    required_roles: requiredRoles,
    use_case: 'office',
    gpu_required_use_cases: gpuRequired,
    integrated_gpu_present: integrated,
    candidate_caps: caps,
    prices: rawCarrier,
    filtering_context: { candidates: {}, specs: {}, platform_by_socket: {}, compat: {} },
  };

  const before = snapshot(rawInput);
  const cpuKey = priceKey('a-cpu', null, 'CPU');
  const gpuKey = priceKey('gpu-a', 'gpu-a-var', 'GPU');
  const beforeCpuEntry = snapshot(rawCarrier[cpuKey]);

  const validated = validateEngine3Input(rawInput); // Step 1
  const prices = validatePrices(rawInput.prices); // Step 2
  const out = assembleBuilds({ ...validated, prices }); // Step 4

  assert.equal(out.builds.length, 2);

  // Caller-owned structures still match their pre-run snapshots...
  assert.deepEqual(snapshot(rawInput), before);
  assert.deepEqual(snapshot(rawCarrier[cpuKey]), beforeCpuEntry);
  // ...and none of them was frozen along the way.
  for (const target of [
    rawInput,
    results,
    ...results,
    gpuRequired,
    integrated,
    caps,
    requiredRoles,
    rawCarrier,
  ]) {
    assert.equal(Object.isFrozen(target), false, 'caller-owned data must stay unfrozen');
  }
  assert.equal(Object.isFrozen(rawCarrier[gpuKey]), false);

  // The emitted hierarchy is frozen, and prices are the frozen carrier entries.
  assert.ok(Object.isFrozen(out));
  for (const build of out.builds) {
    assert.ok(Object.isFrozen(build));
    assert.ok(Object.isFrozen(build.components));
    for (const c of build.components) {
      assert.ok(Object.isFrozen(c));
      assert.ok(Object.isFrozen(c.price));
      assert.equal(c.price, prices[priceKey(c.product_id, c.product_variant_id, c.component_role)]);
    }
  }
});

test('full pipeline determinism: repeated composition from identical input is deeply equal', () => {
  const results = [...fullSet('a', { gpu: true }), verdict('GPU', 'gpu-a')];
  const rawInput = engineInput({ results, integrated: { 'a-cpu': true }, maxBuilds: 10 });
  const before = snapshot(rawInput);

  // The frozen Step 1 output is consumed by Step 4 directly: its frozen copies
  // of results / caps / GPU inputs are what assembly reads.
  const run = () => {
    const validated = validateEngine3Input(rawInput);
    assert.ok(Object.isFrozen(validated));
    return snapshot(assembleBuilds(validated));
  };

  const first = run();
  const second = run();
  assert.deepEqual(second, first);
  assert.deepEqual(snapshot(rawInput), before);

  // Identical ordering run over run, including the omit build's position.
  const ids = (out) => out.builds.map((b) => b.components.map((c) => c.product_id));
  const a = assembleBuilds(validateEngine3Input(rawInput));
  const b = assembleBuilds(validateEngine3Input(rawInput));
  assert.deepEqual(ids(b), ids(a));
});








// ---------------------------------------------------------------------------
// E3 (Decision 40): optional candidate_caps.max_builds_per_pair quota.
// ---------------------------------------------------------------------------

/** Six GPUs, two PSUs and two coolers: an uncapped walk spends its halt on the first GPUs. */
function quotaFixture() {
  return [
    verdict('CPU', 'c1'),
    verdict('MOTHERBOARD', 'm1'),
    verdict('RAM', 'r1'),
    verdict('GPU', 'g1'),
    verdict('GPU', 'g2'),
    verdict('GPU', 'g3'),
    verdict('GPU', 'g4'),
    verdict('GPU', 'g5'),
    verdict('GPU', 'g6'),
    verdict('PSU', 'psu1'),
    verdict('PSU', 'psu2'),
    verdict('CASE', 'case1'),
    verdict('CPU_COOLER', 'cool1'),
    verdict('CPU_COOLER', 'cool2'),
    verdict('SSD_BOOT', 'ssd1'),
  ];
}

function assembleWithQuota(maxBuildsPerPair, maxBuilds = 10) {
  const input = engineInput({
    results: quotaFixture(),
    useCase: 'office',
    gpuRequired: ['office'],
    maxBuilds,
  });
  if (maxBuildsPerPair !== undefined) {
    input.candidate_caps = { ...input.candidate_caps, max_builds_per_pair: maxBuildsPerPair };
  }
  return assembleBuilds(input).builds;
}

function pairSignature(build) {
  return build.components
    .filter((c) => c.component_role === 'CPU' || c.component_role === 'GPU')
    .map((c) => c.product_id)
    .join('|');
}

function distinctPairCount(builds) {
  return new Set(builds.map(pairSignature)).size;
}

test('E3: absent quota keeps the pre-E3 walk - the halt is spent on the first GPUs', () => {
  const builds = assembleWithQuota(undefined);
  assert.equal(builds.length, 10);
  assert.equal(distinctPairCount(builds), 3);
});

test('E3: max_builds_per_pair = 1 reaches six distinct pairs under the same halt', () => {
  const builds = assembleWithQuota(1);
  assert.equal(builds.length, 6);
  assert.equal(distinctPairCount(builds), 6);
});

test('E3: max_builds_per_pair = 2 caps every pair at two builds', () => {
  const builds = assembleWithQuota(2);
  assert.equal(builds.length, 10);
  const perPair = new Map();
  for (const build of builds) {
    const key = pairSignature(build);
    perPair.set(key, (perPair.get(key) || 0) + 1);
  }
  for (const count of perPair.values()) {
    assert.ok(count <= 2, 'a pair exceeded its quota: ' + count);
  }
  assert.equal(distinctPairCount(builds), 5);
});

test('E3: the quota walk is deterministic and preserves Rule order within each pair', () => {
  const first = assembleWithQuota(1);
  const second = assembleWithQuota(1);
  assert.deepEqual(first, second);
  assert.deepEqual(first.map(pairSignature), ['c1|g1', 'c1|g2', 'c1|g3', 'c1|g4', 'c1|g5', 'c1|g6']);
});

test('E3: a non-positive or non-integer quota fails with the nested path', () => {
  for (const bad of [0, -1, 1.5, '2', null]) {
    assert.throws(
      () => assembleWithQuota(bad),
      (error) => error instanceof CandidateSelectionError
        && error.code === ERROR_CODES.INVALID_FIELD_VALUE
        && error.field === 'candidate_caps.max_builds_per_pair',
      'expected INVALID_FIELD_VALUE for max_builds_per_pair=' + String(bad)
    );
  }
});

// OG-57 (2026-10-30): the quota covers the GPU-OMITTED path too. Before this,
// a GPU-less build carried no pair (`pair` was null whenever no GPU was picked),
// so an iGPU pass (Decision 43) spent the whole max_builds_per_query halt on the
// first CPU and never reached the next one - measured as 25 builds on 1 pair for
// golden S19, and the reason deeper retention moved OFFICE backwards.
// ---------------------------------------------------------------------------

/** Three iGPU CPUs and four coolers: an ungated omit path fills the halt on cpu-1. */
function omittedPairFixture() {
  return [
    verdict('CPU', 'cpu-1'),
    verdict('CPU', 'cpu-2'),
    verdict('CPU', 'cpu-3'),
    verdict('MOTHERBOARD', 'mb-1'),
    verdict('RAM', 'ram-1'),
    verdict('GPU', 'g1'),
    verdict('GPU', 'g2'),
    verdict('PSU', 'psu-1'),
    verdict('CASE', 'case-1'),
    verdict('CPU_COOLER', 'cool-1'),
    verdict('CPU_COOLER', 'cool-2'),
    verdict('CPU_COOLER', 'cool-3'),
    verdict('CPU_COOLER', 'cool-4'),
    verdict('SSD_BOOT', 'ssd-1'),
  ];
}

function assembleOmittedWithQuota(maxBuildsPerPair) {
  const input = engineInput({
    results: omittedPairFixture(),
    useCase: 'OFFICE',
    gpuRequired: ['GAMING'],
    integrated: { 'cpu-1': true, 'cpu-2': true, 'cpu-3': true },
    maxBuilds: 6,
  });
  input.gpu_policy = 'IGPU_ALLOWED';
  if (maxBuildsPerPair !== undefined) {
    input.candidate_caps = { ...input.candidate_caps, max_builds_per_pair: maxBuildsPerPair };
  }
  return assembleBuilds(input).builds;
}

function cpuIds(builds) {
  return builds.map((build) => idsOf(build).CPU);
}

test('OG-57: an absent quota keeps the pre-fix iGPU walk - the halt is spent on one CPU', () => {
  const builds = assembleOmittedWithQuota(undefined);
  assert.equal(builds.length, 6);
  assert.deepEqual(cpuIds(builds), ['cpu-1', 'cpu-1', 'cpu-1', 'cpu-1', 'cpu-2', 'cpu-2']);
  assert.equal(new Set(cpuIds(builds)).size, 2);
  assert.ok(
    builds.every((build) => idsOf(build).GPU === undefined),
    'a declared IGPU_ALLOWED policy still emits no discrete GPU'
  );
});

test('OG-57: the quota spreads a GPU-less pass across CPUs instead of one pair', () => {
  const builds = assembleOmittedWithQuota(2);
  assert.equal(builds.length, 6);
  assert.deepEqual(cpuIds(builds), ['cpu-1', 'cpu-1', 'cpu-2', 'cpu-2', 'cpu-3', 'cpu-3']);
  assert.equal(new Set(cpuIds(builds)).size, 3);
});

test('OG-57: the omitted-pair quota is deterministic run over run', () => {
  assert.deepEqual(assembleOmittedWithQuota(2), assembleOmittedWithQuota(2));
});

test('OG-57: a quota of 1 walks one GPU-less build per CPU, in CPU order', () => {
  const builds = assembleOmittedWithQuota(1);
  assert.equal(builds.length, 3);
  assert.deepEqual(cpuIds(builds), ['cpu-1', 'cpu-2', 'cpu-3']);
});

test('E3/E4: the quota partition and the ranking pair key agree on the same builds', () => {
  // Engine 3's quota keys a 4-tuple (product AND variant of both sides); the
  // ranking pair key (select-diverse / select-archetypes) is
  // `${CPU product_id}|${GPU variant or ''}` and drops the GPU product_id. The
  // two agree only under the offers/select.js variant-identity rule, and nothing
  // pinned that agreement. So drive the real quota walk and re-project ITS OWN
  // emitted builds through the ranking selector: if either key drifted, the
  // ranking selector would drop a build the quota already bounded.
  const builds = assembleWithQuota(2);
  assert.equal(builds.length, 10);
  const ranked = builds.map((build, index) => ({
    build,
    build_score: 100 - index,
    total_price: build.total_price,
    compatibility_status: 'PASS',
    signature: 'sig-' + index,
    explanation: null,
  }));
  const projected = selectDiverseTop({ ranked, limit: 10, maxPerPair: 2 });
  assert.equal(
    projected.dropped_count,
    0,
    'the ranking pair key grouped builds differently from the quota'
  );
  assert.equal(projected.selected.length, 10);
});

// ---------------------------------------------------------------------------
// E5 (Decision 42): optional resolution VRAM floor at GPU depth.
// ---------------------------------------------------------------------------
/** Filtering context whose GPU variant specs carry VRAM (and nothing else). */
function vramContext(vramByVariant) {
  const specs = {};
  for (const variant of Object.keys(vramByVariant)) {
    specs['v:' + variant] = { vram_capacity_gb: vramByVariant[variant] };
  }
  return { candidates: {}, specs, platform_by_socket: {}, compat: {} };
}

/** One CPU/MB/RAM/PSU/CASE/SSD + the given GPUs; GPU REQUIRED (no omit path). */
function vramFixture(gpuIds) {
  const results = [
    verdict('CPU', 'c1'),
    verdict('MOTHERBOARD', 'm1'),
    verdict('RAM', 'r1'),
    verdict('PSU', 'psu1'),
    verdict('CASE', 'case1'),
    verdict('CPU_COOLER', 'cool1'),
    verdict('SSD_BOOT', 'ssd1'),
  ];
  for (const id of gpuIds) results.push(verdict('GPU', id));
  return results;
}

function assembleWithVramFloor({ gpuIds, vramByVariant, floor }) {
  const input = engineInput({
    results: vramFixture(gpuIds),
    useCase: 'GAMING',
    gpuRequired: ['GAMING'],
    maxBuilds: 10,
    filteringContext: vramContext(vramByVariant),
  });
  if (floor !== undefined) {
    input.vram_floor_gb = floor;
  }
  return assembleBuilds(input).builds;
}

function gpuProductIds(builds) {
  const ids = new Set();
  for (const build of builds) {
    for (const component of build.components) {
      if (component.component_role === 'GPU') ids.add(component.product_id);
    }
  }
  return [...ids].sort();
}

test('E5: the VRAM floor FIRES - a known below-floor GPU never reaches a build', () => {
  const builds = assembleWithVramFloor({
    gpuIds: ['g-small', 'g-big'],
    vramByVariant: { 'g-small-var': 8, 'g-big-var': 12 },
    floor: 10,
  });
  assert.ok(builds.length > 0, 'expected builds from the above-floor GPU');
  assert.deepEqual(gpuProductIds(builds), ['g-big']);
});

test('E5: a GPU exactly at the floor is eligible (the floor is inclusive)', () => {
  const builds = assembleWithVramFloor({
    gpuIds: ['g-at', 'g-under'],
    vramByVariant: { 'g-at-var': 12, 'g-under-var': 11 },
    floor: 12,
  });
  assert.deepEqual(gpuProductIds(builds), ['g-at']);
});

test('E5: UNKNOWN VRAM (NULL or missing spec) is never below-floor - stays eligible', () => {
  const builds = assembleWithVramFloor({
    gpuIds: ['g-null', 'g-nospec'],
    vramByVariant: { 'g-null-var': null },
    floor: 16,
  });
  assert.deepEqual(gpuProductIds(builds), ['g-nospec', 'g-null']);
});

test('E5: absent floor keeps the pre-E5 walk - the below-floor GPU still assembles', () => {
  const builds = assembleWithVramFloor({
    gpuIds: ['g-small', 'g-big'],
    vramByVariant: { 'g-small-var': 8, 'g-big-var': 12 },
  });
  assert.deepEqual(gpuProductIds(builds), ['g-big', 'g-small']);
});

test('E5: a DECLARED vram_floor_gb must be an integer >= 1 (declared null is malformed)', () => {
  for (const bad of [null, 0, 1.5, '8']) {
    const input = engineInput({
      results: vramFixture(['g1']),
      useCase: 'GAMING',
      gpuRequired: ['GAMING'],
      maxBuilds: 10,
    });
    input.vram_floor_gb = bad;
    assert.throws(
      () => assembleBuilds(input),
      (error) => error instanceof CandidateSelectionError
        && error.code === ERROR_CODES.INVALID_FIELD_VALUE
        && error.field === 'vram_floor_gb',
      'expected INVALID_FIELD_VALUE for vram_floor_gb=' + String(bad)
    );
  }
});

test('E5: a declared floor with a malformed specs map fails fast (no silent no-op)', () => {
  // belowVramFloor reads filteringContext.specs only when a floor is declared, so
  // a context missing that map used to turn the floor into a silent no-op. The
  // SHAPE is now checked at the boundary; an individual absent spec row stays the
  // legitimate UNKNOWN pinned by the test above.
  const malformed = {
    candidates: {},
    platform_by_socket: {},
    compat: {},
  };
  const withFloor = engineInput({
    results: vramFixture(['g1']),
    useCase: 'GAMING',
    gpuRequired: ['GAMING'],
    maxBuilds: 10,
    filteringContext: malformed,
  });
  withFloor.vram_floor_gb = 8;
  assert.throws(
    () => assembleBuilds(withFloor),
    (error) => error instanceof CandidateSelectionError
      && error.code === ERROR_CODES.INVALID_INPUT
      && error.field === 'filtering_context.specs'
  );

  // Differential: the SAME malformed context with NO declared floor still walks,
  // so the guard is scoped to a declared floor and no other path changed.
  const withoutFloor = engineInput({
    results: vramFixture(['g1']),
    useCase: 'GAMING',
    gpuRequired: ['GAMING'],
    maxBuilds: 10,
    filteringContext: malformed,
  });
  assert.equal(Object.prototype.hasOwnProperty.call(withoutFloor, 'vram_floor_gb'), false);
  assert.equal(assembleBuilds(withoutFloor).builds.length, 1);
});
// ---------------------------------------------------------------------------
// E6 (Decision 43): a declared IGPU_ALLOWED policy makes the iGPU path the
// ONLY path on an iGPU CPU; the legacy rule-2 OPTIONAL keeps the pre-E6 walk.
// ---------------------------------------------------------------------------

function assembleWithGpuPolicy({ gpuIds, gpuPolicy, integrated, budget }) {
  const input = engineInput({
    results: vramFixture(gpuIds),
    useCase: 'OFFICE',
    gpuRequired: ['GAMING'], // OFFICE is not in the legacy list: rule 2 fires
    maxBuilds: 10,
    ...(budget === undefined ? {} : { budget }),
  });
  if (integrated !== undefined) input.integrated_gpu_present = integrated;
  if (gpuPolicy !== undefined) input.gpu_policy = gpuPolicy;
  return assembleBuilds(input).builds;
}

test('E6: a declared IGPU_ALLOWED policy skips every dGPU branch on an iGPU CPU', () => {
  const builds = assembleWithGpuPolicy({ gpuIds: ['g1', 'g2'], gpuPolicy: 'IGPU_ALLOWED' });
  assert.ok(builds.length > 0, 'the iGPU omit path still assembles');
  assert.deepEqual(gpuProductIds(builds), [], 'no discrete GPU reaches a build');
});

test('E6: the LEGACY rule-2 OPTIONAL (no declared policy) still walks every GPU verdict', () => {
  const builds = assembleWithGpuPolicy({ gpuIds: ['g1', 'g2'] });
  assert.ok(builds.length > 0, 'pre-E6 behaviour: GPU branches assemble');
  assert.deepEqual(gpuProductIds(builds), ['g1', 'g2']);
});

test('E6: a declared IGPU_ALLOWED policy on a non-iGPU CPU keeps the GPU REQUIRED', () => {
  const builds = assembleWithGpuPolicy({ gpuIds: ['g1'], gpuPolicy: 'IGPU_ALLOWED', integrated: { 'c1': false } });
  assert.ok(builds.length > 0, 'the GPU walks assemble on a dGPU-only CPU');
  assert.deepEqual(gpuProductIds(builds), ['g1']);
});

test('E6: a declared REQUIRED policy reaches the DFS - no omit path even on an iGPU CPU', () => {
  const builds = assembleWithGpuPolicy({ gpuIds: ['g1'], gpuPolicy: 'REQUIRED' });
  assert.ok(builds.length > 0, 'the discrete-GPU walk assembles');
  assert.ok(
    builds.every((build) => build.components.some((component) => component.component_role === 'GPU')),
    'a declared REQUIRED policy forbids the GPU-omit path'
  );
});

// E6 (Decision 43): the iGPU hard-skip is SAFE - it cannot turn a buildable
// query into zero builds, which is why there is no fallback to the discrete
// walk (a fallback could never fire). Omitting the GPU only RELAXES the walk:
// every picked role has a strictly positive selected_price, so the budget gate
// stays open; an absent pair partner contributes no FAIL (firstPairFailure);
// and finishPath has no required-role gate. So a GPU-picking path implies its
// GPU-less variant. Swept across budgets straddling the GPU-less total
// (7 x 100 = 700) and the discrete total (800).
test('E6: the iGPU-only hard-skip never empties a query the discrete walk could build', () => {
  const gpuIds = ['g1', 'g2'];
  const emptyAt = [];
  const builtAt = [];
  for (const budget of [650, 700, 750, 800, 900, 5000]) {
    const policyOnly = assembleWithGpuPolicy({ gpuIds, gpuPolicy: 'IGPU_ALLOWED', budget });
    const legacyWalk = assembleWithGpuPolicy({ gpuIds, budget });
    if (legacyWalk.length > 0) {
      assert.ok(
        policyOnly.length > 0,
        'budget ' + budget + ': the discrete walk built ' + legacyWalk.length +
          ' but the iGPU-only walk is empty - the hard-skip dropped a buildable query'
      );
      builtAt.push(budget);
    }
    if (policyOnly.length === 0) {
      emptyAt.push(budget);
    }
  }
  // Non-vacuous: the sweep really produced both outcomes.
  assert.ok(builtAt.length >= 4, 'the sweep must build at several budgets: ' + builtAt.join(','));
  // The one empty budget is a GENUINE budget shortfall - the GPU-less build
  // alone costs 700 - and the discrete walk is empty there too, so the policy
  // introduces no new emptiness.
  assert.deepEqual(emptyAt, [650], 'only the true budget shortfall is empty');
  assert.equal(
    assembleWithGpuPolicy({ gpuIds, budget: 650 }).length,
    0,
    'the discrete walk is empty at the same budget'
  );
  // Where the omit path fits but the GPU does not, the policy still builds.
  assert.ok(assembleWithGpuPolicy({ gpuIds, gpuPolicy: 'IGPU_ALLOWED', budget: 700 }).length > 0);
});

test('E6: the assemble re-defense rejects a malformed declared gpu_policy', () => {
  for (const bad of ['OPTIONAL', '', null, 1]) {
    const input = engineInput({
      results: vramFixture(['g1']),
      useCase: 'OFFICE',
      gpuRequired: ['GAMING'],
      maxBuilds: 10,
    });
    input.gpu_policy = bad;
    assert.throws(
      () => assembleBuilds(input),
      (error) => error instanceof CandidateSelectionError
        && error.code === ERROR_CODES.INVALID_FIELD_VALUE
        && error.field === 'gpu_policy',
      'expected INVALID_FIELD_VALUE for gpu_policy=' + String(bad)
    );
  }
});

// ---------------------------------------------------------------------------
// E8 / Decision 45: the three former Decision 26 item B rules inside the
// walk. Registered in PAIRWISE_CHECKS as well as PAIR_EVALUATORS, so the
// candidate filter and the DFS cannot diverge. The HARD pair prunes; the
// SOFT pair only adds UNKNOWN.
// ---------------------------------------------------------------------------

/** E8 fixture: a clean am5 box whose RAM fits 2 slots / 16 GB. */
function e8Context(specOverrides = {}) {
  return pairSpecContext({
    'p:p-cpu': { socket_id: 'am5', tdp_watts: 125 },
    'p:p-mb': { socket_id: 'am5', dimm_slots: 2, max_memory_capacity_gb: 16 },
    'p:p-ram': { module_count: 2, capacity_per_module_gb: 8 },
    'p:p-psu': { rated_wattage: 650 },
    'p:p-case': { max_gpu_length_mm: 350, max_gpu_thickness_slots: 4, max_cpu_cooler_height_mm: 170 },
    'p:p-cooler': { cooler_requires_radiator: false, cooling_type: 'AIR', height_mm: 155, max_tdp_watts: 250 },
    ...specOverrides,
  });
}

test('E8: OG-11 is HARD in the walk - an over-slot kit is never emitted', () => {
  const results = [...fullSet(), verdict('RAM', 'p-ram-big')];
  const context = e8Context({ 'p:p-ram-big': { module_count: 4, capacity_per_module_gb: 8 } });
  const out = assembleBuilds(engineInput({ results, filteringContext: context }));

  // Both kits are individually eligible verdicts, but the board has 2 slots:
  // the 4-module kit fails the pair at RAM depth, so only the fitting kit is
  // ever emitted. A rule that is merely *present* would emit both.
  assert.equal(out.builds.length, 1);
  assert.equal(idsOf(out.builds[0]).RAM, 'p-ram');
});

test('E8: OG-12 is HARD in the walk - an over-capacity kit is never emitted', () => {
  const results = [...fullSet(), verdict('RAM', 'p-ram-big')];
  const context = e8Context({ 'p:p-ram-big': { module_count: 2, capacity_per_module_gb: 32 } });
  const out = assembleBuilds(engineInput({ results, filteringContext: context }));

  // 2 x 32 GB = 64 GB over a 16 GB board: slots fit, capacity does not.
  assert.equal(out.builds.length, 1);
  assert.equal(idsOf(out.builds[0]).RAM, 'p-ram');
});

test('E8: OG-09 is SOFT in the walk - an under-spec cooler adds one UNKNOWN and prunes nothing', () => {
  const results = fullSet();
  const control = assembleBuilds(engineInput({ results, filteringContext: e8Context() }));
  const soft = assembleBuilds(
    engineInput({
      results,
      filteringContext: e8Context({ 'p:p-cooler': { cooler_requires_radiator: false, cooling_type: 'AIR', height_mm: 155, max_tdp_watts: 65 } }),
    })
  );

  // Both assemble: the soft rule never abandons a branch. The under-spec
  // cooler adds exactly one build-local UNKNOWN - the cooler_tdp pair - which
  // is the differential proof that the walk really evaluates it.
  assert.equal(control.builds.length, 1);
  assert.equal(soft.builds.length, 1);
  assert.equal(
    soft.builds[0].unknown_pairwise_count,
    control.builds[0].unknown_pairwise_count + 1
  );
});
// ---------------------------------------------------------------------------
// Decision 55 (CD-8): the read-only replacement preview
//
// These tests are about AGREEMENT. The preview must never judge a swap by a
// different table, a different left/right construction or a different
// evaluator than the walk that produced the build, so wherever it can each
// test cross-checks the preview against `assembleBuilds` on the same fixture
// instead of against a hand-written expectation - a hand-written expectation
// is a second opinion, not a proof.
// ---------------------------------------------------------------------------

/** The O2 fixture plus an am5 CPU-2 that the mb-1 board explicitly supports. */
function swapContext() {
  const base = o2MixedContext();
  return Object.freeze({
    candidates: base.candidates,
    specs: Object.freeze({
      ...base.specs,
      'p:cpu-2': Object.freeze({ socket_id: 'am5', tdp_watts: 65 }),
    }),
    platform_by_socket: base.platform_by_socket,
    compat: Object.freeze({
      ...base.compat,
      cpu_motherboard_exact: Object.freeze({
        'mb-1': Object.freeze([
          ...base.compat.cpu_motherboard_exact['mb-1'],
          Object.freeze({
            cpu_product_id: 'cpu-2',
            support_status: 'PASS',
            source_table: 'cpu_motherboard_support',
            source_id: 'cm-swap',
          }),
        ]),
      }),
    }),
  });
}

/** role -> verdict map, the shape the walk holds internally. */
function pickedMap(results) {
  const picked = {};
  for (const v of results) {
    picked[v.component_role] = v;
  }
  return picked;
}

test('Decision 55: every pair is reachable from BOTH of its roles, and the union is the build count', () => {
  const context = o2MixedContext();
  const results = o2MixedResults();
  const picked = pickedMap(results);
  const out = assembleBuilds(
    engineInput({ results, integrated: { 'cpu-1': true }, filteringContext: context })
  );
  assert.equal(out.builds.length, 1);
  const build = out.builds[0];

  const occurrences = new Map();
  const unknownByKey = new Map();
  let failPairs = 0;
  for (const role of EXPANSION_ORDER) {
    if (picked[role] === undefined) {
      continue;
    }
    const preview = evaluateBuildReplacement({
      picked,
      filteringContext: context,
      role,
      candidate: picked[role],
    });
    for (const pair of preview.pairs) {
      // Only pairs that name the replaced role are returned - in either
      // position (Decision 55 item 1).
      assert.equal(pair.role === role || pair.partner_role === role, true);
      const key = `${pair.check}|${pair.role}|${pair.partner_role}`;
      occurrences.set(key, (occurrences.get(key) || 0) + 1);
      unknownByKey.set(key, pair.status === 'UNKNOWN');
      if (pair.status === 'FAIL') {
        failPairs += 1;
      }
    }
  }

  // The build exists, so none of its pairs may come back FAIL from a preview
  // of its own picks: the strongest single agreement statement here.
  assert.equal(failPairs, 0);
  // 7 picked roles, 9 co-occurring pair slots in PAIRWISE_CHECKS - the six of
  // the Decision 23 O2 fixture plus the three E8 (Decision 45) pairs, whose
  // own roles are all picked here.
  assert.deepEqual([...occurrences.keys()], [
    'cpu_motherboard|MOTHERBOARD|CPU',
    'platform_memory|RAM|CPU',
    'cooler_socket|CPU_COOLER|CPU',
    'cooler_tdp|CPU_COOLER|CPU',
    'motherboard_memory|RAM|MOTHERBOARD',
    'mb_memory_slots|RAM|MOTHERBOARD',
    'mb_memory_capacity|RAM|MOTHERBOARD',
    'case_form_factor|CASE|MOTHERBOARD',
    'case_radiator|CPU_COOLER|CASE',
  ]);
  // Each pair is returned by exactly the two previews of the roles it names.
  // That is what "in EITHER position" buys: a replacement is judged from the
  // same pair whichever side of it is being replaced.
  for (const [key, count] of occurrences) {
    assert.equal(count, 2, key);
  }
  let unknownPairs = 0;
  for (const isUnknown of unknownByKey.values()) {
    if (isUnknown) {
      unknownPairs += 1;
    }
  }
  // ...and the union of the previews is exactly the set assembly counted, with
  // the same UNKNOWN count (countBuildLocalUnknownPairs, Decision 23 O2).
  assert.equal(unknownPairs, build.unknown_pairwise_count);
});

test('Decision 55: replacing the CPU runs no CPU-keyed check - the partners decide', () => {
  const context = swapContext();
  const picked = pickedMap(o2MixedResults());
  const preview = evaluateBuildReplacement({
    picked,
    filteringContext: context,
    role: 'CPU',
    candidate: verdict('CPU', 'cpu-2'),
  });

  // The CPU keys none of PAIRWISE_CHECKS: its whole verdict lives in the
  // MOTHERBOARD, RAM and CPU_COOLER entries that name it as partner.
  assert.deepEqual(
    preview.pairs.map((p) => p.check),
    ['cpu_motherboard', 'platform_memory', 'cooler_socket', 'cooler_tdp']
  );
  assert.deepEqual(
    preview.pairs.map((p) => p.role),
    ['MOTHERBOARD', 'RAM', 'CPU_COOLER', 'CPU_COOLER']
  );
  for (const pair of preview.pairs) {
    assert.equal(pair.partner_role, 'CPU');
  }
  assert.equal(preview.pairs.some((p) => p.role === 'CPU'), false);

  // cpu-2 is am5 and has its own exact PASS row, so the board pair passes;
  // no platform mapping exists (UNKNOWN) and no cooler_socket row exists
  // (UNKNOWN); the 250 W cooler covers 65 W (PASS). The two verdicts are
  // reported side by side, never collapsed.
  assert.deepEqual(
    preview.pairs.map((p) => p.status),
    ['PASS', 'UNKNOWN', 'UNKNOWN', 'PASS']
  );
  assert.equal(preview.status, 'UNKNOWN');
  assert.equal(preview.unknown_pairwise_count, 2);
});

test('Decision 55: a FAIL preview agrees with the walk that rejects the same swap', () => {
  const base = o2MixedContext();
  const context = Object.freeze({
    candidates: base.candidates,
    specs: Object.freeze({
      ...base.specs,
      'p:mb-2': Object.freeze({
        socket_id: 'am4',
        memory_type_id: 'ddr5',
        form_factor: 'ATX',
        dimm_slots: 4,
        max_memory_capacity_gb: 128,
      }),
    }),
    platform_by_socket: base.platform_by_socket,
    compat: base.compat,
  });
  const preview = evaluateBuildReplacement({
    picked: pickedMap(o2MixedResults()),
    filteringContext: context,
    role: 'MOTHERBOARD',
    candidate: verdict('MOTHERBOARD', 'mb-2'),
  });

  const board = preview.pairs.find((p) => p.check === 'cpu_motherboard');
  assert.equal(board.status, 'FAIL');
  assert.equal(typeof board.reason, 'string');
  assert.equal(preview.status, 'FAIL');

  // The walk refuses the same swap: an am4 board under the am5 cpu-1 abandons
  // the MOTHERBOARD branch, so this fixture assembles no build at all.
  const swapped = o2MixedResults().map((v) =>
    v.component_role === 'MOTHERBOARD' ? verdict('MOTHERBOARD', 'mb-2') : v
  );
  const out = assembleBuilds(
    engineInput({ results: swapped, integrated: { 'cpu-1': true }, filteringContext: context })
  );
  assert.equal(out.builds.length, 0);
});

test('Decision 55: a supplied GPU is previewed through the PSU and CASE entries', () => {
  const context = o2MixedContext();
  const picked = pickedMap(o2MixedResults());
  assert.equal(picked.GPU, undefined);
  const before = snapshot(picked);

  const preview = evaluateBuildReplacement({
    picked,
    filteringContext: context,
    role: 'GPU',
    candidate: verdict('GPU', 'gpu-1'),
  });

  // Supplying an omitted role is the same operation as replacing a picked
  // one; the GPU keys nothing itself, so its verdict comes from PSU and CASE.
  assert.deepEqual(
    preview.pairs.map((p) => p.check),
    ['gpu_psu', 'gpu_case']
  );
  assert.deepEqual(
    preview.pairs.map((p) => p.role),
    ['PSU', 'CASE']
  );
  // No v:gpu-1-var spec exists, so both pairs are UNKNOWN - never PASS.
  assert.equal(preview.status, 'UNKNOWN');
  assert.equal(preview.unknown_pairwise_count, 2);

  // REPLACING a picked GPU is the same operation seen from the other side, and
  // the most common swap of all: the same pairs, judged the same way.
  const replaced = evaluateBuildReplacement({
    picked: { ...picked, GPU: verdict('GPU', 'gpu-1') },
    filteringContext: context,
    role: 'GPU',
    candidate: verdict('GPU', 'gpu-2'),
  });
  assert.deepEqual(
    replaced.pairs.map((p) => [p.check, p.partner_role, p.status]),
    preview.pairs.map((p) => [p.check, p.partner_role, p.status])
  );

  // Read-only: the build's own map is untouched by the preview.
  assert.deepEqual(snapshot(picked), before);
});

test('Decision 55: the result is frozen, and a role with no relationship answers pairs: []', () => {
  const context = o2MixedContext();
  const picked = pickedMap(o2MixedResults());

  const ssd = evaluateBuildReplacement({
    picked,
    filteringContext: context,
    role: 'SSD_BOOT',
    candidate: verdict('SSD_BOOT', 'ssd-2'),
  });
  // No role pairs with storage in this schema: nothing to fail, which is the
  // walk's own zero-partners answer. A caller tells "nothing checked" from
  // "checked and compatible" by pairs.length, never by the status.
  assert.deepEqual(ssd.pairs, []);
  assert.equal(ssd.status, 'PASS');
  assert.equal(ssd.unknown_pairwise_count, 0);

  const ram = evaluateBuildReplacement({
    picked,
    filteringContext: context,
    role: 'RAM',
    candidate: picked.RAM,
  });
  assert.equal(Object.isFrozen(ssd), true);
  assert.equal(Object.isFrozen(ssd.pairs), true);
  assert.equal(Object.isFrozen(ram), true);
  assert.equal(Object.isFrozen(ram.pairs), true);
  for (const pair of ram.pairs) {
    assert.equal(Object.isFrozen(pair), true);
    assert.equal(Object.isFrozen(pair.evidence), true);
    assert.deepEqual(Object.keys(pair), [
      'check',
      'role',
      'partner_role',
      'status',
      'reason',
      'evidence',
    ]);
  }
});

test('Decision 55: a malformed preview input fails fast with the shared codes', () => {
  const context = o2MixedContext();
  const picked = pickedMap(o2MixedResults());
  const { relationships, ...ramWithoutRelationships } = picked.RAM;
  void relationships;
  const { product_id, ...ramWithoutProductId } = picked.RAM;
  void product_id;

  const cases = [
    ['input', null, ERROR_CODES.INVALID_INPUT, 'input'],
    [
      'missing role',
      { picked, filteringContext: context, candidate: picked.RAM },
      ERROR_CODES.INVALID_FIELD_VALUE,
      'role',
    ],
    // MEMORY is not a role (RAM is); SSD_SECONDARY is in the vocabulary but
    // never expands, so it is not previewable either.
    [
      'MEMORY is not a role',
      { picked, filteringContext: context, role: 'MEMORY', candidate: picked.RAM },
      ERROR_CODES.INVALID_FIELD_VALUE,
      'role',
    ],
    [
      'non-expanding role',
      { picked, filteringContext: context, role: 'SSD_SECONDARY', candidate: picked.SSD_BOOT },
      ERROR_CODES.INVALID_FIELD_VALUE,
      'role',
    ],
    [
      'picked not an object',
      { picked: null, filteringContext: context, role: 'RAM', candidate: picked.RAM },
      ERROR_CODES.INVALID_INPUT,
      'picked',
    ],
    [
      'unknown picked key',
      {
        picked: { ...picked, MEMORY: picked.RAM },
        filteringContext: context,
        role: 'RAM',
        candidate: picked.RAM,
      },
      ERROR_CODES.INVALID_FIELD_VALUE,
      'picked.MEMORY',
    ],
    [
      'picked verdict missing a field',
      {
        picked: { ...picked, RAM: ramWithoutRelationships },
        filteringContext: context,
        role: 'RAM',
        candidate: picked.RAM,
      },
      ERROR_CODES.MISSING_REQUIRED_FIELD,
      'picked.RAM.relationships',
    ],
    [
      'picked verdict under the wrong key',
      {
        picked: { ...picked, RAM: verdict('CPU', 'cpu-1') },
        filteringContext: context,
        role: 'RAM',
        candidate: picked.RAM,
      },
      ERROR_CODES.INVALID_FIELD_VALUE,
      'picked.RAM.component_role',
    ],
    [
      'picked verdict that was rejected',
      {
        picked: { ...picked, RAM: verdict('RAM', 'ram-1', { status: 'REJECT' }) },
        filteringContext: context,
        role: 'RAM',
        candidate: picked.RAM,
      },
      ERROR_CODES.INVALID_FIELD_VALUE,
      'picked.RAM.status',
    ],
    [
      'candidate for another role',
      {
        picked,
        filteringContext: context,
        role: 'RAM',
        candidate: verdict('GPU', 'gpu-1'),
      },
      ERROR_CODES.INVALID_FIELD_VALUE,
      'candidate.component_role',
    ],
    [
      'rejected candidate',
      {
        picked,
        filteringContext: context,
        role: 'RAM',
        candidate: verdict('RAM', 'ram-1', { status: 'REJECT' }),
      },
      ERROR_CODES.INVALID_FIELD_VALUE,
      'candidate.status',
    ],
    [
      'candidate missing a field',
      {
        picked,
        filteringContext: context,
        role: 'RAM',
        candidate: ramWithoutProductId,
      },
      ERROR_CODES.MISSING_REQUIRED_FIELD,
      'candidate.product_id',
    ],
    [
      'malformed context',
      { picked, filteringContext: null, role: 'RAM', candidate: picked.RAM },
      ERROR_CODES.INVALID_INPUT,
      'filteringContext',
    ],
  ];

  for (const [label, args, code, field] of cases) {
    assert.throws(
      () => evaluateBuildReplacement(args),
      (e) => e instanceof CandidateSelectionError && e.code === code && e.field === field,
      label
    );
  }
});
