'use strict';

// scripts/lib/scenario-eval.test.js - pure evaluator tests (no database).
//
// These pin the projector and each assertion's PASS/FAIL/UNKNOWN decision with
// synthetic artifacts, so the golden suite's logic is verifiable without a Neon
// branch. Run under `npm run test:scripts` (scripts/lib/*.test.js).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  STATUSES,
  EXPECTATION_STATUSES,
  DISPOSITIONS,
  epicIndex,
  validateExpectation,
  pairKeyOf,
  projectArtifact,
  evaluateSuite,
} = require('./scenario-eval');

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

function component(role, productId, variantId, price) {
  return {
    component_role: role,
    product_id: productId,
    product_variant_id: variantId,
    price: { selected_price: price },
  };
}

const BUILD = {
  components: [
    component('CPU', 'cpu-1', null, 400),
    component('GPU', 'gpu-1', 'var-1', 300),
    component('RAM', 'ram-1', null, 100),
  ],
  total_price: 1000,
  currency: 'MAD',
};

const ENTRY = {
  signature: 'CPU:cpu-1:|GPU:gpu-1:var-1|RAM:ram-1:',
  build_score: 60,
  total_price: 1000,
  compatibility_status: 'PASS',
  build: BUILD,
};

const MAPS = {
  vramByVariant: new Map([['var-1', 12]]),
  igpuByCpu: new Map([['cpu-1', true]]),
};

function art(overrides) {
  return Object.assign({
    scenario_id: 'S',
    build_count: 25,
    ranked_count: 25,
    ranked_signatures: ['a', 'b', 'c'],
    scores_by_signature: { a: 60, b: 59, c: 58 },
    best: { signature: 'a', build_score: 60, total_price: 1000, gpu_price: 300, has_gpu: true, cpu_integrated_gpu_present: false },
    selected: [
      { signature: 'a', total_price: 1000, has_gpu: true, compatibility_status: 'PASS', gpu_vram_gb: 12, pair_key: 'c|v' },
    ],
    selected_pair_count: 1,
    selected_has_reject: false,
    best_gpu_price_share: 0.4,
    best_cpu_ram_share: 0.2,
    budget_floor: { cheapest_total: 4477, within_budget: true },
    budget_amount: 12000,
    currency: 'MAD',
  }, overrides || {});
}

function runSuite(assertion, thresholds, scenarios, artifacts, extra) {
  const config = Object.assign({ artifactsSecond: new Map(), pi1: null }, extra || {});
  // Fixtures declare hypothesis explicitly; production threshold entries may
  // not rely on the assertion-only missing-status default.
  const declaredThresholds = Object.fromEntries(Object.entries(thresholds).map(([key, entry]) =>
    [key, Object.assign({ status: 'hypothesis' }, entry)]));
  return evaluateSuite({
    suite: Object.assign({ scenarios, thresholds: declaredThresholds, assertions: [assertion] }, config.suite || {}),
    artifacts,
    artifactsSecond: config.artifactsSecond,
    pi1: config.pi1,
  });
}

function run(assertion, thresholds, scenarios, artifacts, extra) {
  return runSuite(assertion, thresholds, scenarios, artifacts, extra).results;
}

// ---------------------------------------------------------------------------
// Projection
// ---------------------------------------------------------------------------

test('pairKeyOf mirrors the Decision 20 pair (variant, empty string, OMITTED)', () => {
  assert.equal(pairKeyOf(BUILD), 'cpu-1|var-1');
  assert.equal(pairKeyOf({
    components: [
      component('CPU', 'cpu-1', null, 1),
      component('GPU', 'gpu-1', null, 1),
    ],
  }), 'cpu-1|');
  assert.equal(pairKeyOf({ components: [component('CPU', 'cpu-1', null, 1)] }), 'cpu-1|OMITTED');
});

test('projectArtifact derives shares, pair count, vram and iGPU from the run', () => {
  const artifact = projectArtifact(
    'S03',
    { builds: [BUILD], budget_floor: { cheapest_total: 4477, within_budget: true }, budget_amount: 12000, currency: 'MAD' },
    { ranked: [ENTRY] },
    { archetypes: [ENTRY], reason_codes: [] },
    MAPS
  );
  assert.equal(artifact.selected_pair_count, 1);
  assert.equal(artifact.best_gpu_price_share, 0.3);
  assert.equal(artifact.best_cpu_ram_share, 0.5);
  assert.equal(artifact.best.gpu_vram_gb, 12);
  assert.equal(artifact.best.cpu_integrated_gpu_present, true);
  assert.equal(artifact.selected_has_reject, false);

  // The legacy selectDiverseTop shape ({ selected }) must stay consumable:
  // the fallback reads selection.selected (it once read a non-existent
  // `project` key and silently projected an EMPTY selection).
  const legacy = projectArtifact(
    'S03',
    { builds: [BUILD], budget_amount: 12000 },
    { ranked: [ENTRY] },
    { selected: [ENTRY] },
    MAPS
  );
  assert.equal(legacy.selected.length, 1);
  assert.equal(legacy.selected_pair_count, 1);
});

test('projectArtifact reads build_count from a full-search snapshot search.emitted_builds', () => {
  const fullSnapshot = {
    search: { mode: 'full', emitted_builds: 17, retained_builds: 4, best_score: 60 },
    selection: { archetypes: [ENTRY], reason_codes: [] },
    explained: [ENTRY],
    budget_floor: { cheapest_total: 4477, within_budget: true },
    budget_amount: 12000,
    currency: 'MAD',
  };
  const artifact = projectArtifact('S03', fullSnapshot, { ranked: [ENTRY] }, fullSnapshot.selection, MAPS);
  assert.equal(artifact.build_count, 17);
  assert.equal(artifact.ranked_count, 1);
  assert.equal(artifact.selected.length, 1);
});

test('projectArtifact carries rank-1 component names and exact selected prices, with explicit absence', () => {
  const build = { ...BUILD, components: [...BUILD.components, component('CPU_COOLER', 'cooler-1', null, 200)] };
  const entry = { ...ENTRY, build };
  const maps = { ...MAPS, productNames: new Map([['cpu-1', 'CPU name'], ['gpu-1', 'GPU name'], ['cooler-1', 'Cooler name']]) };
  const project = (b, m = maps) => projectArtifact('S', { builds: [b], budget_amount: 12000 },
    { ranked: [{ ...entry, build: b }] }, { selected: [] }, m).best;
  const best = project(build);
  assert.equal(best.cpu_name, 'CPU name');
  assert.equal(best.gpu_name, 'GPU name');
  assert.equal(best.cooler_name, 'Cooler name');
  assert.equal(best.cpu_price, 400);
  assert.equal(best.gpu_price, 300);
  assert.equal(best.cooler_price, 200);
  const noGpu = project({ ...build, components: build.components.filter(c => c.component_role !== 'GPU') });
  assert.equal(noGpu.gpu_name, null);
  assert.equal(noGpu.gpu_price, null);
  assert.equal(project(build, MAPS).cpu_name, null);
});

test('projectArtifact records the RAW build_score, not the rounded ranked-entry score', () => {
  const rawBuild = Object.assign({}, BUILD, { build_score: 60.00499 });
  const entry = Object.assign({}, ENTRY, { build_score: 60.0, build: rawBuild });
  const artifact = projectArtifact(
    'S',
    { builds: [rawBuild], budget_floor: {}, budget_amount: 12000, currency: 'MAD' },
    { ranked: [entry] },
    { selected: [entry] },
    MAPS
  );
  assert.equal(artifact.scores_by_signature[ENTRY.signature], 60.00499);
});

// ---------------------------------------------------------------------------
// A1
// ---------------------------------------------------------------------------

test('A1: 2 distinct selected pairs is FAIL, 3 is PASS', () => {
  const thresholds = { A1_min_distinct_pairs: { value: 3 } };
  const assertion = { type: 'min_distinct_cpu_gpu_pairs', scenarios: ['S03'] };
  const scenarios = [{ id: 'S03' }];

  const two = run(assertion, thresholds, scenarios, new Map([['S03', art({ selected_pair_count: 2 })]]));
  assert.equal(two[0].status, STATUSES.FAIL);

  const three = run(assertion, thresholds, scenarios, new Map([['S03', art({ selected_pair_count: 3 })]]));
  assert.equal(three[0].status, STATUSES.PASS);
});

test('A1: no selected builds is UNKNOWN, never PASS', () => {
  const results = run(
    { type: 'min_distinct_cpu_gpu_pairs', scenarios: ['S01'] },
    { A1_min_distinct_pairs: { value: 3 } },
    [{ id: 'S01' }],
    new Map([['S01', art({ selected: [], selected_pair_count: 0 })]])
  );
  assert.equal(results[0].status, STATUSES.UNKNOWN);
});

// ---------------------------------------------------------------------------
// A3
// ---------------------------------------------------------------------------

test('A3: identical use-case artifacts overlap 100% and FAIL', () => {
  const results = run(
    { type: 'use_case_divergence', pairs: [{ gaming: 'S03', workstation: 'S14' }] },
    {
      A3_signature_overlap_max: { value: 0.5 },
      A3_gaming_gpu_share: { min: 0.3, max: 0.5 },
    },
    [{ id: 'S03' }, { id: 'S14' }],
    new Map([['S03', art()], ['S14', art()]])
  );
  assert.equal(results[0].status, STATUSES.FAIL);
  assert.equal(results[0].measured.signature_overlap, 1);
});

test('A3: divergent sets, in-band GPU share and a CPU+RAM shift PASS', () => {
  const results = run(
    { type: 'use_case_divergence', pairs: [{ gaming: 'S03', workstation: 'S14' }] },
    {
      A3_signature_overlap_max: { value: 0.5 },
      A3_gaming_gpu_share: { min: 0.3, max: 0.5 },
    },
    [{ id: 'S03' }, { id: 'S14' }],
    new Map([
      ['S03', art({ ranked_signatures: ['a', 'b'], best_gpu_price_share: 0.4, best_cpu_ram_share: 0.2 })],
      ['S14', art({ ranked_signatures: ['x', 'y'], best_gpu_price_share: 0.1, best_cpu_ram_share: 0.5 })],
    ])
  );
  assert.equal(results[0].status, STATUSES.PASS);
});

// ---------------------------------------------------------------------------
// A4
// ---------------------------------------------------------------------------

test('A4: equal GPU prices across resolutions FAIL; strictly increasing PASS', () => {
  const thresholds = {
    A4_vram_floor_gb: { value: { '1080p': 8, '1440p': 12, '2160p': 16 } },
  };
  const assertion = { id: 'A4', type: 'resolution_divergence', series: [['S05', 'S08', 'S09']], strict_pair: ['S05', 'S09'] };
  const scenarios = [
    { id: 'S05', resolution: '1080p' },
    { id: 'S08', resolution: '1440p' },
    { id: 'S09', resolution: '2160p' },
  ];

  // Non-decreasing allows equality (2160p >= 1440p >= 1080p), so a flat series PASSes
  // the ordering check while the STRICT pair still FAILs.
  const flat = run(assertion, thresholds, scenarios, new Map([
    ['S05', art({ best: { gpu_price: 9000, total_price: 20000, signature: 'a', cpu_integrated_gpu_present: false, has_gpu: true } })],
    ['S08', art({ best: { gpu_price: 9000, total_price: 20000, signature: 'b', cpu_integrated_gpu_present: false, has_gpu: true } })],
    ['S09', art({ best: { gpu_price: 9000, total_price: 20000, signature: 'c', cpu_integrated_gpu_present: false, has_gpu: true } })],
  ]));
  assert.equal(flat[0].status, STATUSES.PASS);
  assert.equal(flat[1].status, STATUSES.FAIL);

  // A DECREASING series violates the ordering check itself.
  const decreasing = run(assertion, thresholds, scenarios, new Map([
    ['S05', art({ best: { gpu_price: 15000, total_price: 20000, signature: 'a', cpu_integrated_gpu_present: false, has_gpu: true } })],
    ['S08', art({ best: { gpu_price: 11000, total_price: 20000, signature: 'b', cpu_integrated_gpu_present: false, has_gpu: true } })],
    ['S09', art({ best: { gpu_price: 9000, total_price: 20000, signature: 'c', cpu_integrated_gpu_present: false, has_gpu: true } })],
  ]));
  assert.equal(decreasing[0].status, STATUSES.FAIL);

  const rising = run(assertion, thresholds, scenarios, new Map([
    ['S05', art({ best: { gpu_price: 9000, total_price: 20000, signature: 'a', cpu_integrated_gpu_present: false, has_gpu: true } })],
    ['S08', art({ best: { gpu_price: 11000, total_price: 20000, signature: 'b', cpu_integrated_gpu_present: false, has_gpu: true } })],
    ['S09', art({ best: { gpu_price: 15000, total_price: 20000, signature: 'c', cpu_integrated_gpu_present: false, has_gpu: true } })],
  ]));
  assert.equal(rising[0].status, STATUSES.PASS);
  assert.equal(rising[1].status, STATUSES.PASS);
});

test('A4b: a selected GPU below the resolution floor FAILs; a NULL vram is UNKNOWN', () => {
  const thresholds = { A4_vram_floor_gb: { value: { '2160p': 16 } } };
  const assertion = { id: 'A4b', type: 'vram_floor', vram_scenarios: ['S09'] };
  const scenarios = [{ id: 'S09', resolution: '2160p' }];

  const below = run(assertion, thresholds, scenarios, new Map([
    ['S09', art({ selected: [{ signature: 'a', has_gpu: true, gpu_vram_gb: 12, compatibility_status: 'PASS', total_price: 1, pair_key: 'p' }] })],
  ]));
  assert.equal(below[0].status, STATUSES.FAIL);
  assert.equal(below[0].assertion, 'A4b');

  const unknown = run(assertion, thresholds, scenarios, new Map([
    ['S09', art({ selected: [{ signature: 'a', has_gpu: true, gpu_vram_gb: null, compatibility_status: 'PASS', total_price: 1, pair_key: 'p' }] })],
  ]));
  assert.equal(unknown[0].status, STATUSES.UNKNOWN);
});

// ---------------------------------------------------------------------------
// Committed manifest: A4 (hypothesis) and A4b (approved VRAM floor gate)
// ---------------------------------------------------------------------------

const MANIFEST_PATH = path.resolve(__dirname, '../../test/golden/scenarios.json');

function loadManifest() {
  return JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
}

function a4Artifacts(vramOverrides) {
  const gpuPrices = { S04: 11500, S05: 11500, S06: 12000, S07: 12000, S08: 11500, S09: 11500 };
  const vrams = { S04: 12, S05: 16, S06: 16, S07: 12, S08: 16, S09: 16 };
  const overrides = vramOverrides || {};
  const map = new Map();
  for (const id of Object.keys(gpuPrices)) {
    map.set(id, art({
      scenario_id: id,
      best: {
        signature: id + '-rank1',
        gpu_price: gpuPrices[id],
        total_price: 20000,
        has_gpu: true,
        cpu_integrated_gpu_present: false,
      },
      selected: [{
        signature: id + '-sel',
        has_gpu: true,
        gpu_vram_gb: overrides[id] !== undefined ? overrides[id] : vrams[id],
        compatibility_status: 'PASS',
        total_price: 20000,
        pair_key: id + '|p',
      }],
    }));
  }
  return map;
}

function runA4Subset(manifest, artifacts, modelPin) {
  return evaluateSuite({
    suite: {
      scenarios: manifest.scenarios,
      thresholds: manifest.thresholds,
      assertions: manifest.assertions.filter((a) => a.id === 'A4' || a.id === 'A4b'),
      current_epic: manifest.current_epic,
    },
    artifacts,
    artifactsSecond: new Map(),
    pi1: null,
    modelPin,
  });
}

for (const modelPin of [undefined, 'launch-v2@2.5.0']) {
  test('committed manifest A4/A4b: strict-pair-only red stays EXPECTED-RED (modelPin=' + modelPin + ')', () => {
    const manifest = loadManifest();
    const { results, summary } = runA4Subset(manifest, a4Artifacts(), modelPin);

    assert.equal(results.length, 9);
    assert.deepEqual(results.map((r) => r.assertion), ['A4', 'A4', 'A4', 'A4b', 'A4b', 'A4b', 'A4b', 'A4b', 'A4b']);
    assert.equal(results[0].status, STATUSES.PASS);
    assert.equal(results[1].status, STATUSES.PASS);
    assert.equal(results[2].status, STATUSES.FAIL);
    assert.equal(results[2].expectation_status, EXPECTATION_STATUSES.HYPOTHESIS);
    assert.equal(results[2].disposition, DISPOSITIONS.EXPECTED_RED);
    for (const row of results.slice(3)) {
      assert.equal(row.status, STATUSES.PASS);
      assert.equal(row.expectation_status, EXPECTATION_STATUSES.APPROVED);
    }
    assert.equal(summary.expected_red, 1);
    assert.equal(summary.hard_fail, 0);
    assert.equal(summary.disposition_pass, 8);
    assert.equal(summary.exit_ok, true);
  });
}

test('committed manifest A4/A4b: below-floor VRAM is a HARD FAIL across resolutions', () => {
  const manifest = loadManifest();
  const cases = [
    { overrides: { S04: 6 }, scenario: 'S04', label: '1080p floor 8' },
    { overrides: { S07: 11 }, scenario: 'S07', label: '1440p floor 12' },
    { overrides: { S09: 15 }, scenario: 'S09', label: '2160p floor 16' },
  ];
  for (const c of cases) {
    const { results, summary } = runA4Subset(manifest, a4Artifacts(c.overrides), 'launch-v2@2.5.0');
    const row = results.find((r) => r.assertion === 'A4b' && r.scenario_ids[0] === c.scenario);
    assert.ok(row, c.label);
    assert.equal(row.assertion, 'A4b', c.label);
    assert.equal(row.status, STATUSES.FAIL, c.label);
    assert.equal(row.expectation_status, EXPECTATION_STATUSES.APPROVED, c.label);
    assert.equal(row.disposition, DISPOSITIONS.FAIL, c.label);
    const strictPair = results.find((r) => r.assertion === 'A4' && Array.isArray(r.scenario_ids)
      && r.scenario_ids.length === 2 && r.scenario_ids[0] === 'S05' && r.scenario_ids[1] === 'S09');
    assert.equal(strictPair.disposition, DISPOSITIONS.EXPECTED_RED, c.label);
    assert.equal(summary.hard_fail, 1, c.label);
    assert.equal(summary.exit_ok, false, c.label);
  }
});

test('committed manifest A4/A4b shape and unchanged A4_vram_floor_gb threshold', () => {
  const manifest = loadManifest();
  assert.equal(manifest.current_epic, 'E8');
  assert.equal(manifest.assertions.length, 16);

  const a4Entries = manifest.assertions.filter((a) => a.id === 'A4');
  assert.equal(a4Entries.length, 1);
  const a4 = a4Entries[0];
  assert.equal(a4.type, 'resolution_divergence');
  assert.equal(a4.status, 'hypothesis');
  assert.equal(a4.vram_scenarios, undefined);
  assert.equal(a4.model_pin, undefined);
  assert.deepEqual(a4.series, [['S04', 'S07'], ['S05', 'S08', 'S09']]);
  assert.deepEqual(a4.strict_pair, ['S05', 'S09']);

  const a4bEntries = manifest.assertions.filter((a) => a.id === 'A4b');
  assert.equal(a4bEntries.length, 1);
  const a4b = a4bEntries[0];
  assert.equal(a4b.type, 'vram_floor');
  assert.equal(a4b.status, 'approved');
  assert.equal(a4b.reviewer, 'Ibrahim Lahribli');
  assert.equal(a4b.reviewed_on, '2026-12-23');
  assert.equal(a4b.model_pin, undefined);
  assert.deepEqual(a4b.vram_scenarios, ['S04', 'S05', 'S06', 'S07', 'S08', 'S09']);

  assert.deepEqual(manifest.thresholds.A4_vram_floor_gb, {
    value: { '1080p': 8, '1440p': 12, '2160p': 16 },
    status: 'approved',
    reviewer: 'Ibrahim Lahribli',
    reviewed_on: '2026-10-24',
    reason: 'Minimum selected-GPU VRAM per target resolution. Reviewed 2026-10-24 (H3) and now the ACTIVE policy: scoring model launch-v2@2.0.0 declares the same three floors in resolution_profiles (database/seeds/018), so the assertion judges the served model instead of a parallel hypothesis.',
  });
});

// ---------------------------------------------------------------------------
// A5 / A6 / A7
// ---------------------------------------------------------------------------

test('A5: equal priority prices FAIL; cheaper-and-different PASS', () => {
  const assertion = { type: 'priority_divergence', pairs: [{ price_first: 'S10', performance_first: 'S11' }] };
  const scenarios = [{ id: 'S10' }, { id: 'S11' }];
  // A5 reads the RANK-1 ARCHETYPE (selected[0]): E4 makes priority an output
  // ordering, so `best` (ranked[0]) is the same build under every priority.
  const top = (signature, total) => ({ signature, total_price: total, has_gpu: true, compatibility_status: 'PASS', pair_key: signature });

  const equal = run(assertion, {}, scenarios, new Map([
    ['S10', art({ selected: [top('same', 1000)] })],
    ['S11', art({ selected: [top('same', 1000)] })],
  ]));
  assert.equal(equal[0].status, STATUSES.FAIL);

  const divergent = run(assertion, {}, scenarios, new Map([
    ['S10', art({ selected: [top('cheap', 900)] })],
    ['S11', art({ selected: [top('pricey', 1500)] })],
  ]));
  assert.equal(divergent[0].status, STATUSES.PASS);
  assert.equal(divergent[0].measured.price_first_total, 900);

  // The regression this pins: identical `best` and priority-specific
  // `selected` must still PASS, because priority only moves the ORDER of the
  // archetypes, never which builds are eligible.
  const sameBest = { signature: 'ranked-0', total_price: 1200, gpu_price: 1, cpu_integrated_gpu_present: false, has_gpu: true };
  const priorityOrdered = run(assertion, {}, scenarios, new Map([
    ['S10', art({ best: sameBest, selected: [top('cheap', 900), top('pricey', 1500)] })],
    ['S11', art({ best: sameBest, selected: [top('pricey', 1500), top('cheap', 900)] })],
  ]));
  assert.equal(priorityOrdered[0].status, STATUSES.PASS);

  const noArchetype = run(assertion, {}, scenarios, new Map([
    ['S10', art({ selected: [] })],
    ['S11', art({ selected: [top('pricey', 1500)] })],
  ]));
  assert.equal(noArchetype[0].status, STATUSES.UNKNOWN);
  assert.equal(noArchetype[0].detail, 'no archetype selected');
});

test('A6: a discrete GPU in the OFFICE build FAILs; a bare iGPU build PASSes', () => {
  const thresholds = { A6_office_price_ratio_max: { value: 0.4 } };
  const assertion = { type: 'office_igpu', scenarios: ['S19'], reference: 'S03' };
  const scenarios = [{ id: 'S19' }, { id: 'S03' }];
  const reference = art({ scenario_id: 'S03', selected: [{ signature: 'r', total_price: 10000, has_gpu: true, compatibility_status: 'PASS', cpu_integrated_gpu_present: false, pair_key: 'rp' }] });
  const office = (entry, extra) => art(Object.assign({
    selected: [Object.assign({ signature: 'a', gpu_vram_gb: null, compatibility_status: 'PASS', pair_key: 'p' }, entry)],
  }, extra || {}));

  const withGpu = run(assertion, thresholds, scenarios, new Map([
    ['S03', reference],
    ['S19', office({ has_gpu: true, gpu_vram_gb: 8, total_price: 3000, cpu_integrated_gpu_present: true })],
  ]));
  assert.equal(withGpu[0].status, STATUSES.FAIL);

  const bare = run(assertion, thresholds, scenarios, new Map([
    ['S03', reference],
    ['S19', office({ has_gpu: false, total_price: 3000, cpu_integrated_gpu_present: true })],
  ]));
  assert.equal(bare[0].status, STATUSES.PASS);
  assert.equal(bare[0].measured.price_ratio_vs_reference, 0.3);

  // One GPU-bearing entry anywhere in the recommended set FAILs even when the
  // rank-1 entry is GPU-less - the clause is suite-wide on purpose.
  const mixed = run(assertion, thresholds, scenarios, new Map([
    ['S03', reference],
    ['S19', art({ selected: [
      { signature: 'a', has_gpu: false, total_price: 3000, cpu_integrated_gpu_present: true, compatibility_status: 'PASS', pair_key: 'p' },
      { signature: 'b', has_gpu: true, total_price: 3500, cpu_integrated_gpu_present: false, compatibility_status: 'PASS', pair_key: 'q' },
    ] })],
  ]));
  assert.equal(mixed[0].status, STATUSES.FAIL);
  assert.equal(mixed[0].measured.selected_builds_with_gpu, 1);

  // Every clause reads selected[0], never ranked[0]: a GPU-less recommendation
  // whose rank-1 ranked entry differs must not be judged on that other build.
  const rankOneIgnored = run(assertion, thresholds, scenarios, new Map([
    ['S03', reference],
    ['S19', office({ has_gpu: false, total_price: 3000, cpu_integrated_gpu_present: true }, {
      best: { signature: 'z', total_price: 9000, gpu_price: 5000, cpu_integrated_gpu_present: false, has_gpu: true },
    })],
  ]));
  assert.equal(rankOneIgnored[0].status, STATUSES.PASS);

  const overRatio = run(assertion, thresholds, scenarios, new Map([
    ['S03', reference],
    ['S19', office({ has_gpu: false, total_price: 5000, cpu_integrated_gpu_present: true })],
  ]));
  assert.equal(overRatio[0].status, STATUSES.FAIL);

  const unknownIgpu = run(assertion, thresholds, scenarios, new Map([
    ['S03', reference],
    ['S19', office({ has_gpu: false, total_price: 3000, cpu_integrated_gpu_present: null })],
  ]));
  assert.equal(unknownIgpu[0].status, STATUSES.UNKNOWN);

  const noBuilds = run(assertion, thresholds, scenarios, new Map([
    ['S03', reference],
    ['S19', art({ selected: [], build_count: 0 })],
  ]));
  assert.equal(noBuilds[0].status, STATUSES.UNKNOWN);
});

test('A7 (corrected): within_budget must equal (budget >= cheapest_total), read at run time', () => {
  const assertion = { id: 'A7', type: 'below_floor', cases: [{ scenario: 'S01' }, { scenario: 'S01b' }] };
  const scenarios = [{ id: 'S01' }, { id: 'S01b' }];

  // Above the floor (S01 @5000 >= 4477) within_budget is TRUE even with zero
  // builds - the emptiness is a compatibility limit, not a budget shortfall.
  // Below it (S01b @3805 < 4477) it is FALSE. The expectation is computed, not
  // supplied by the case.
  const both = run(assertion, {}, scenarios, new Map([
    ['S01', art({ build_count: 0, budget_amount: 5000, budget_floor: { cheapest_total: 4477, within_budget: true } })],
    ['S01b', art({ build_count: 0, budget_amount: 3805, budget_floor: { cheapest_total: 4477, within_budget: false } })],
  ]));
  assert.equal(both[0].status, STATUSES.PASS);
  assert.equal(both[1].status, STATUSES.PASS);
  assert.equal(both[0].measured.expected_within_budget, true);
  assert.equal(both[1].measured.expected_within_budget, false);

  // A stored within_budget contradicting budget vs cheapest_total FAILs, and so
  // does a below-floor scenario that somehow assembled builds.
  const mismatch = run(assertion, {}, scenarios, new Map([
    ['S01', art({ build_count: 0, budget_amount: 12000, budget_floor: { cheapest_total: 4477, within_budget: false } })],
    ['S01b', art({ build_count: 3, budget_amount: 3805, budget_floor: { cheapest_total: 4477, within_budget: false } })],
  ]));
  assert.equal(mismatch[0].status, STATUSES.FAIL);
  assert.equal(mismatch[1].status, STATUSES.FAIL);
});

// ---------------------------------------------------------------------------
// A10 - E4 archetype strategies
// ---------------------------------------------------------------------------

test('A10: the exact strategy triple in output order PASSes; reorder or an extra strategy FAILs', () => {
  const assertion = {
    type: 'archetype_strategies',
    scenarios: [{ id: 'S10', expected_strategies: ['VALUE', 'PERFORMANCE', 'BALANCED'] }],
  };
  const scenarios = [{ id: 'S10' }];
  const triple = [
    { signature: 'v', total_price: 900, has_gpu: true, compatibility_status: 'PASS', pair_key: 'p1' },
    { signature: 'p', total_price: 1500, has_gpu: true, compatibility_status: 'PASS', pair_key: 'p2' },
    { signature: 'b', total_price: 1200, has_gpu: true, compatibility_status: 'PASS', pair_key: 'p3' },
  ];

  const exact = run(assertion, {}, scenarios, new Map([
    ['S10', art({ selected: triple, archetype_strategies: ['VALUE', 'PERFORMANCE', 'BALANCED'], archetype_reason_codes: [] })],
  ]));
  assert.equal(exact[0].status, STATUSES.PASS);
  assert.deepEqual(exact[0].measured.strategies, ['VALUE', 'PERFORMANCE', 'BALANCED']);

  const reordered = run(assertion, {}, scenarios, new Map([
    ['S10', art({ selected: triple, archetype_strategies: ['BALANCED', 'PERFORMANCE', 'VALUE'], archetype_reason_codes: [] })],
  ]));
  assert.equal(reordered[0].status, STATUSES.FAIL);

  const missing = run(assertion, {}, scenarios, new Map([
    ['S10', art({ selected: triple.slice(0, 2), archetype_strategies: ['VALUE', 'PERFORMANCE'], archetype_reason_codes: ['NO_BALANCED_CANDIDATE'] })],
  ]));
  assert.equal(missing[0].status, STATUSES.FAIL);
});

test('A10: duplicate pairs FAIL; a reason code outside NO_*/EMPTY_RANKED FAILs; missing artifact is UNKNOWN', () => {
  const assertion = { type: 'archetype_strategies', scenarios: [{ id: 'S03', expected_strategies: ['BALANCED', 'PERFORMANCE'] }] };
  const scenarios = [{ id: 'S03' }];
  const entry = (signature, pairKey) => ({ signature, total_price: 1000, has_gpu: true, compatibility_status: 'PASS', pair_key: pairKey });

  const duplicatePair = run(assertion, {}, scenarios, new Map([
    ['S03', art({ selected: [entry('a', 'p'), entry('b', 'p')], archetype_strategies: ['BALANCED', 'PERFORMANCE'], archetype_reason_codes: [] })],
  ]));
  assert.equal(duplicatePair[0].status, STATUSES.FAIL);
  assert.equal(duplicatePair[0].measured.distinct_pairs, 1);

  const oddCode = run(assertion, {}, scenarios, new Map([
    ['S03', art({ selected: [entry('a', 'p'), entry('b', 'q')], archetype_strategies: ['BALANCED', 'PERFORMANCE'], archetype_reason_codes: ['SOMETHING_ELSE'] })],
  ]));
  assert.equal(oddCode[0].status, STATUSES.FAIL);

  const emptyRanked = run(
    { type: 'archetype_strategies', scenarios: [{ id: 'S17', expected_strategies: [] }] },
    {},
    [{ id: 'S17' }],
    new Map([['S17', art({ selected: [], build_count: 0, archetype_strategies: [], archetype_reason_codes: ['EMPTY_RANKED'] })]])
  );
  assert.equal(emptyRanked[0].status, STATUSES.PASS);

  // The real E4 codes carry an underscore (NO_<STRATEGY>_CANDIDATE); an
  // /^NO_[A-Z]+$/ pattern rejected them, which made every honest degradation a
  // FAIL. A genuine shortfall must PASS when the strategies match.
  const honestShortfall = run(
    { type: 'archetype_strategies', scenarios: [{ id: 'S18', expected_strategies: ['BALANCED'] }] },
    {},
    [{ id: 'S18' }],
    new Map([['S18', art({
      selected: [entry('a', 'p')],
      archetype_strategies: ['BALANCED'],
      archetype_reason_codes: ['NO_PERFORMANCE_CANDIDATE', 'NO_VALUE_CANDIDATE'],
    })]])
  );
  assert.equal(honestShortfall[0].status, STATUSES.PASS);

  const absent = run(assertion, {}, scenarios, new Map());
  assert.equal(absent[0].status, STATUSES.UNKNOWN);
});

// ---------------------------------------------------------------------------
// Pin-scoped expectations (Decision 58 follow-up): an assertion may declare
// model_pin; for that pin it REPLACES the unscoped assertion with the same id.
// ---------------------------------------------------------------------------

const A10_BASE = {
  id: 'A10', type: 'archetype_strategies', status: 'approved',
  reviewer: 'R', reviewed_on: '2026-10-24',
  scenarios: [{ id: 'S03', expected_strategies: ['BALANCED', 'PERFORMANCE'] }],
};
const A10_PINNED = {
  id: 'A10', type: 'archetype_strategies', model_pin: 'launch-v2@2.1.0',
  status: 'approved', reviewer: 'R', reviewed_on: '2026-10-29',
  scenarios: [{ id: 'S03', expected_strategies: ['PERFORMANCE', 'BALANCED'] }],
};

function a10Artifact(strategies) {
  return art({
    selected: [
      { signature: 'a', total_price: 1000, has_gpu: true, compatibility_status: 'PASS', pair_key: 'p1' },
      { signature: 'b', total_price: 1000, has_gpu: true, compatibility_status: 'PASS', pair_key: 'p2' },
    ],
    archetype_strategies: strategies,
    archetype_reason_codes: [],
  });
}

function evaluateA10(strategies, modelPin) {
  return evaluateSuite({
    suite: { scenarios: [{ id: 'S03' }], thresholds: {}, assertions: [A10_BASE, A10_PINNED] },
    artifacts: new Map([['S03', a10Artifact(strategies)]]),
    artifactsSecond: new Map(),
    pi1: null,
    modelPin,
  }).results;
}

test('a pin-scoped assertion replaces the unscoped one for its pin only, one row per run', () => {
  const atPinned = evaluateA10(['PERFORMANCE', 'BALANCED'], 'launch-v2@2.1.0');
  assert.equal(atPinned.length, 1, 'the unscoped A10 must not also emit a row');
  assert.equal(atPinned[0].status, STATUSES.PASS);
  assert.match(atPinned[0].expected, /["PERFORMANCE","BALANCED"]/);

  const atBasePin = evaluateA10(['BALANCED', 'PERFORMANCE'], 'launch-v2@2.0.0');
  assert.equal(atBasePin.length, 1);
  assert.equal(atBasePin[0].status, STATUSES.PASS);

  // The 2.1.0 order against the unscoped pin's approved expectation is a HARD FAIL.
  const wrongOrder = evaluateA10(['PERFORMANCE', 'BALANCED'], 'launch-v2@2.0.0');
  assert.equal(wrongOrder[0].status, STATUSES.FAIL);
  assert.equal(wrongOrder[0].disposition, DISPOSITIONS.FAIL);

  // An unpinned call (no modelPin) keeps the pre-existing behaviour: unscoped wins.
  const unpinned = evaluateA10(['BALANCED', 'PERFORMANCE'], undefined);
  assert.equal(unpinned.length, 1);
  assert.equal(unpinned[0].status, STATUSES.PASS);
});

test('a malformed model_pin is refused rather than silently matching nothing', () => {
  assert.throws(() => evaluateSuite({
    suite: { scenarios: [], thresholds: {}, assertions: [
      { id: 'A10', type: 'archetype_strategies', model_pin: 'launch-v2', scenarios: [] },
    ] },
    artifacts: new Map(), artifactsSecond: new Map(), pi1: null,
    modelPin: 'launch-v2@2.1.0',
  }), /malformed "model_pin"/);
  // A valid pin containing the letter "s" must not be mistaken for whitespace.
  assert.doesNotThrow(() => evaluateSuite({
    suite: { scenarios: [], thresholds: {}, assertions: [
      { id: 'A10', type: 'archetype_strategies', model_pin: 'seed-minimal-v1@1.0.0', scenarios: [] },
    ] },
    artifacts: new Map(), artifactsSecond: new Map(), pi1: null,
    modelPin: 'seed-minimal-v1@1.0.0',
  }));
});

test('a pin-scoped assertion still requires its own approval fields', () => {
  assert.throws(() => evaluateSuite({
    suite: { scenarios: [], thresholds: {}, assertions: [
      { id: 'A10', type: 'archetype_strategies', model_pin: 'launch-v2@2.1.0', status: 'approved', scenarios: [] },
    ] },
    artifacts: new Map(), artifactsSecond: new Map(), pi1: null,
    modelPin: 'launch-v2@2.1.0',
  }), /requires a non-empty "reviewer"/);
});

// ---------------------------------------------------------------------------
// A8 / A9
// ---------------------------------------------------------------------------

test('A8: signature lists must match order-sensitively and scores within 1e-3', () => {
  const assertion = { type: 'determinism', scenarios: ['S03'] };
  const scenarios = [{ id: 'S03' }];
  const thresholds = { A8_score_tolerance: { value: 1e-3 } };

  const within = run(assertion, thresholds, scenarios,
    new Map([['S03', art({ scores_by_signature: { a: 60.0, b: 59.0, c: 58.0 } })]]),
    { artifactsSecond: new Map([['S03', art({ scores_by_signature: { a: 60.0005, b: 59.0, c: 58.0 } })]]) });
  assert.equal(within[0].status, STATUSES.PASS);

  const drifted = run(assertion, thresholds, scenarios,
    new Map([['S03', art({ scores_by_signature: { a: 60.0, b: 59.0, c: 58.0 } })]]),
    { artifactsSecond: new Map([['S03', art({ scores_by_signature: { a: 60.002, b: 59.0, c: 58.0 } })]]) });
  assert.equal(drifted[0].status, STATUSES.FAIL);

  const reordered = run(assertion, thresholds, scenarios,
    new Map([['S03', art({ ranked_signatures: ['a', 'b', 'c'] })]]),
    { artifactsSecond: new Map([['S03', art({ ranked_signatures: ['a', 'c', 'b'] })]]) });
  assert.equal(reordered[0].status, STATUSES.FAIL);
});

test('A8 tolerates the 2dp presentation step: raw deltas stay PASS when rounded values differ by a full 0.01', () => {
  // 60.00499 rounds to 60.00; 60.00501 rounds to 60.01. Comparing the ROUNDED
  // ranked-entry scores made A8 flaky under a ~1e-5 clock drift; the RAW Engine 4
  // scores differ by 2e-5 and must PASS.
  const buildA = Object.assign({}, BUILD, { build_score: 60.00499 });
  const buildB = Object.assign({}, BUILD, { build_score: 60.00501 });
  const entryA = Object.assign({}, ENTRY, { build_score: 60.0, build: buildA });
  const entryB = Object.assign({}, ENTRY, { build_score: 60.01, build: buildB });
  const snapshot = (build) => ({ builds: [build], budget_floor: {}, budget_amount: 12000, currency: 'MAD' });
  const first = projectArtifact('S', snapshot(buildA), { ranked: [entryA] }, { selected: [entryA] }, MAPS);
  const second = projectArtifact('S', snapshot(buildB), { ranked: [entryB] }, { selected: [entryB] }, MAPS);
  assert.equal(first.ranked_signatures[0], second.ranked_signatures[0]);

  const results = evaluateSuite({
    suite: {
      scenarios: [{ id: 'S' }],
      thresholds: { A8_score_tolerance: { value: 1e-3, status: 'hypothesis' } },
      assertions: [{ type: 'determinism', scenarios: ['S'] }],
    },
    artifacts: new Map([['S', first]]),
    artifactsSecond: new Map([['S', second]]),
    pi1: null,
  }).results;
  assert.equal(results[0].status, STATUSES.PASS);
  assert.ok(Math.abs(results[0].measured.max_score_delta) < 1e-3);
});

test('A9: a REJECT in the selected set FAILs; PI-1 is recorded separately', () => {
  const assertion = { type: 'safety', scenarios: ['S03'] };
  const scenarios = [{ id: 'S03' }];

  const rejected = run(assertion, {}, scenarios, new Map([['S03', art({ selected_has_reject: true })]]));
  assert.equal(rejected[0].status, STATUSES.FAIL);

  const noPi1 = run(assertion, {}, scenarios, new Map([['S03', art()]]));
  assert.equal(noPi1[0].status, STATUSES.PASS);
  assert.equal(noPi1[1].status, STATUSES.UNKNOWN);

  const withPi1 = run(assertion, {}, scenarios, new Map([['S03', art()]]), { pi1: { status: 'PASS', code: 0 } });
  assert.equal(withPi1[1].status, STATUSES.PASS);
});

// ---------------------------------------------------------------------------
// Expectations (manifest design) + dispositions
// ---------------------------------------------------------------------------

test('validateExpectation: absent -> hypothesis; approved/waived require reviewer+reviewed_on, waived a reason', () => {
  assert.deepEqual(validateExpectation(undefined, 'x'), { status: EXPECTATION_STATUSES.HYPOTHESIS });
  assert.deepEqual(validateExpectation({ status: 'hypothesis' }, 'x'), { status: 'hypothesis' });
  assert.throws(() => validateExpectation({ status: 'approved' }, 'x'), /requires a non-empty "reviewer"/);
  assert.throws(() => validateExpectation({ status: 'approved', reviewer: 'R' }, 'x'), /requires "reviewed_on"/);
  assert.throws(() => validateExpectation({ status: 'waived', reviewer: 'R', reviewed_on: '2026-10-08' }, 'x'), /requires a non-empty "reason"/);
  assert.throws(() => validateExpectation({ status: 'bogus' }, 'x'), /unknown expectation status/);
  assert.deepEqual(
    validateExpectation({ status: 'approved', reviewer: 'R', reviewed_on: '2026-10-08' }, 'x'),
    { status: 'approved', reviewer: 'R', reviewed_on: '2026-10-08' }
  );
  assert.deepEqual(
    validateExpectation({ status: 'waived', reviewer: 'R', reviewed_on: '2026-10-08', reason: 'known' }, 'x'),
    { status: 'waived', reviewer: 'R', reviewed_on: '2026-10-08', reason: 'known' }
  );
});

test('epicIndex parses E<n> and rejects a typo', () => {
  assert.equal(epicIndex('E6'), 6);
  assert.throws(() => epicIndex('six'), /epic label/);
});

test('a hypothesis FAIL is EXPECTED-RED and does not fail the run; approved fails hard; waived is accepted', () => {
  const assertion = { id: 'A1', type: 'min_distinct_cpu_gpu_pairs', scenarios: ['S03'] };
  const thresholds = { A1_min_distinct_pairs: { value: 3 } };
  const scenarios = [{ id: 'S03' }];
  const failing = new Map([['S03', art({ selected_pair_count: 2 })]]);

  const hypo = runSuite(assertion, thresholds, scenarios, failing);
  assert.equal(hypo.results[0].status, STATUSES.FAIL);
  assert.equal(hypo.results[0].disposition, DISPOSITIONS.EXPECTED_RED);
  assert.equal(hypo.summary.hard_fail, 0);
  assert.equal(hypo.summary.exit_ok, true);

  const approved = runSuite(
    Object.assign({ status: 'approved', reviewer: 'R', reviewed_on: '2026-10-08' }, assertion),
    thresholds, scenarios, failing
  );
  assert.equal(approved.results[0].disposition, DISPOSITIONS.FAIL);
  assert.equal(approved.summary.hard_fail, 1);
  assert.equal(approved.summary.exit_ok, false);

  const waived = runSuite(
    Object.assign({ status: 'waived', reviewer: 'R', reviewed_on: '2026-10-08', reason: 'known' }, assertion),
    thresholds, scenarios, failing
  );
  assert.equal(waived.results[0].disposition, DISPOSITIONS.WAIVED);
  assert.equal(waived.summary.exit_ok, true);
});

test('evaluateSuite REFUSES an approved assertion missing reviewer/reviewed_on', () => {
  assert.throws(() => runSuite(
    { id: 'A1', type: 'min_distinct_cpu_gpu_pairs', status: 'approved', scenarios: ['S03'] },
    { A1_min_distinct_pairs: { value: 3 } },
    [{ id: 'S03' }],
    new Map([['S03', art()]])
  ), /requires a non-empty "reviewer"/);
});

test('evaluateSuite validates every threshold, including unused and malformed entries', () => {
  const check = (entry) => evaluateSuite({
    suite: { scenarios: [], assertions: [], thresholds: { unused: entry } },
    artifacts: new Map(), artifactsSecond: new Map(), pi1: null,
  });
  for (const entry of [null, 3, [], { value: 3 }, { status: undefined }]) {
    assert.throws(() => check(entry), /requires an explicit expectation status/);
  }
  for (const status of ['approved', 'waived']) {
    assert.throws(() => check({ status, reviewer: ' ' }), /requires a non-empty "reviewer"/);
    assert.throws(() => check({ status, reviewer: 'R' }), /requires "reviewed_on"/);
    assert.throws(() => check({ status, reviewer: 'R', reviewed_on: 'today' }), /requires "reviewed_on"/);
  }
  for (const status of ['hypothesis', 'approved', 'waived']) {
    assert.doesNotThrow(() => check({ status, reviewer: 'R', reviewed_on: '2026-10-08', reason: 'known' }));
  }
});

test('evaluateSuite REFUSES a threshold with an unknown expectation status', () => {
  assert.throws(() => runSuite(
    { id: 'A1', type: 'min_distinct_cpu_gpu_pairs', scenarios: ['S03'] },
    { A1_min_distinct_pairs: { value: 3, status: 'nonsense' } },
    [{ id: 'S03' }],
    new Map([['S03', art({ selected_pair_count: 3 })]])
  ), /has unknown expectation status/);
});

test('evaluateSuite REFUSES an approved threshold missing reviewer/reviewed_on', () => {
  assert.throws(() => runSuite(
    { id: 'A1', type: 'min_distinct_cpu_gpu_pairs', scenarios: ['S03'] },
    { A1_min_distinct_pairs: { value: 3, status: 'approved' } },
    [{ id: 'S03' }],
    new Map([['S03', art({ selected_pair_count: 3 })]])
  ), /requires a non-empty "reviewer"/);
});

test('evaluateSuite REFUSES a waived threshold missing reason', () => {
  assert.throws(() => runSuite(
    { id: 'A1', type: 'min_distinct_cpu_gpu_pairs', scenarios: ['S03'] },
    { A1_min_distinct_pairs: { value: 3, status: 'waived', reviewer: 'R', reviewed_on: '2026-10-08' } },
    [{ id: 'S03' }],
    new Map([['S03', art({ selected_pair_count: 3 })]])
  ), /requires a non-empty "reason"/);
});

test('an UNKNOWN escalates to a hard FAIL only once expect_builds_after has landed', () => {
  const assertion = { id: 'A1', type: 'min_distinct_cpu_gpu_pairs', scenarios: ['S17'] };
  const thresholds = { A1_min_distinct_pairs: { value: 3 } };
  const scenarios = [{ id: 'S17', expect_builds_after: 'E6' }];
  const artifacts = new Map([['S17', art({ build_count: 0, selected: [], selected_pair_count: 0 })]]);

  const preE6 = runSuite(assertion, thresholds, scenarios, artifacts, { suite: { current_epic: 'E1' } });
  assert.equal(preE6.results[0].status, STATUSES.UNKNOWN);
  assert.equal(preE6.results[0].disposition, DISPOSITIONS.UNKNOWN);
  assert.equal(preE6.summary.exit_ok, true);

  const atE6 = runSuite(assertion, thresholds, scenarios, artifacts, { suite: { current_epic: 'E6' } });
  assert.equal(atE6.results[0].status, STATUSES.UNKNOWN);
  assert.equal(atE6.results[0].disposition, DISPOSITIONS.FAIL);
  assert.equal(atE6.results[0].escalated, true);
  assert.equal(atE6.summary.hard_fail, 1);
});

test('any UNKNOWN escalates once expect_builds_after has landed, even with builds > 0', () => {
  const assertion = { id: 'A1', type: 'min_distinct_cpu_gpu_pairs', scenarios: ['S17'] };
  const thresholds = { A1_min_distinct_pairs: { value: 3 } };
  const scenarios = [{ id: 'S17', expect_builds_after: 'E6' }];
  // build_count > 0 but the assertion is UNKNOWN (no selected builds to measure):
  // the OLD predicate (build_count === 0) would NOT have escalated this row.
  const artifacts = new Map([['S17', art({ build_count: 5, selected: [], selected_pair_count: 0 })]]);

  const preE6 = runSuite(assertion, thresholds, scenarios, artifacts, { suite: { current_epic: 'E1' } });
  assert.equal(preE6.results[0].status, STATUSES.UNKNOWN);
  assert.equal(preE6.results[0].disposition, DISPOSITIONS.UNKNOWN);
  assert.equal(preE6.summary.exit_ok, true);

  const atE6 = runSuite(assertion, thresholds, scenarios, artifacts, { suite: { current_epic: 'E6' } });
  assert.equal(atE6.results[0].status, STATUSES.UNKNOWN);
  assert.equal(atE6.results[0].disposition, DISPOSITIONS.FAIL);
  assert.equal(atE6.results[0].escalated, true);
  assert.equal(atE6.summary.hard_fail, 1);
});

test('a row whose ARTIFACT IS MISSING is unmeasured, so --filter cannot make a narrowed run RED', () => {
  // The CLI passes `--filter`'s scenarios as the suite, so a reference or pair
  // partner outside the filter has no artifact. A6 compares S17 against S03, and
  // with only S17 in the run the row is UNKNOWN - but the cause is a missing
  // INPUT, not an unjudgeable recommendation. Escalating it would report RED on
  // the artifacts the operator deliberately did not run.
  const assertion = { id: 'A6', type: 'office_igpu', scenarios: ['S17'], reference: 'S03' };
  const thresholds = { A6_office_price_ratio_max: { value: 0.9 } };
  const scenarios = [{ id: 'S17', expect_builds_after: 'E6' }];
  const filtered = runSuite(assertion, thresholds, scenarios,
    new Map([['S17', art({ selected: [{ signature: 'a', total_price: 6000, has_gpu: false, compatibility_status: 'PASS', gpu_vram_gb: null, pair_key: 'c|OMITTED' }] })]]),
    { suite: { current_epic: 'E8' } });

  assert.equal(filtered.results[0].status, STATUSES.UNKNOWN);
  assert.equal(filtered.results[0].unmeasured, true);
  assert.equal(filtered.results[0].escalated, undefined);
  assert.equal(filtered.results[0].disposition, DISPOSITIONS.UNKNOWN);
  assert.equal(filtered.summary.exit_ok, true);

  // The strictness it must NOT weaken: with the reference present and the
  // scenario producing no builds, the same row still escalates once E6 landed.
  const measured = runSuite(assertion, thresholds, scenarios, new Map([
    ['S17', art({ build_count: 0, selected: [] })],
    ['S03', art({ selected: [{ signature: 'g', total_price: 11596, has_gpu: true, compatibility_status: 'PASS', gpu_vram_gb: 16, pair_key: 'c|v' }] })],
  ]), { suite: { current_epic: 'E8' } });

  assert.equal(measured.results[0].status, STATUSES.UNKNOWN);
  assert.equal(measured.results[0].unmeasured, undefined);
  assert.equal(measured.results[0].escalated, true);
  assert.equal(measured.summary.hard_fail, 1);
});

// ---------------------------------------------------------------------------
// A2
// ---------------------------------------------------------------------------

const A2_ASSERTION = { id: 'A2', type: 'budget_response', series: [['S1', 'S2', 'S3']] };
const A2_THRESHOLDS = { A2_spend_ratio_min: { value: 0.8 } };
const A2_SCENARIOS = [{ id: 'S1' }, { id: 'S2' }, { id: 'S3' }];
const a2Artifact = (best, ceiling, budget) => art({ best: { total_price: best }, max_total_price: ceiling, budget_amount: budget });

test('A2 measures rank-1 spend against the priciest ASSEMBLED build, not the requested budget', () => {
  const results = run(A2_ASSERTION, A2_THRESHOLDS, A2_SCENARIOS, new Map([
    ['S1', a2Artifact(11995, 12000, 12000)],
    ['S2', a2Artifact(19546, 20000, 20000)],
    ['S3', a2Artifact(23794, 28784, 30000)],
  ]));
  assert.equal(results[0].status, STATUSES.PASS);
  assert.deepEqual(results[0].measured.best_total_prices, [11995, 19546, 23794]);
  assert.deepEqual(results[0].measured.priciest_total_prices, [12000, 20000, 28784]);
  // The measurement the restatement exists for: 23794/30000 = 0.7931 FAILed the
  // old budget denominator while 23794/28784 = 0.8266 passes the SAME 0.8.
  assert.ok(Math.abs(results[0].measured.ceiling_ratios[2] - 0.8266) < 1e-4);
  assert.ok(results[0].measured.budget_ratios[2] < 0.8);
});

test('A2 FAILs when rank-1 spends less than the minimum share of the assemble-able ceiling', () => {
  const results = run(A2_ASSERTION, A2_THRESHOLDS, A2_SCENARIOS, new Map([
    ['S1', a2Artifact(12000, 12000, 12000)],
    ['S2', a2Artifact(20000, 20000, 20000)],
    ['S3', a2Artifact(22000, 32000, 30000)],
  ]));
  assert.equal(results[0].status, STATUSES.FAIL);
  assert.equal(results[0].measured.ceiling_ratios[2], 0.6875);
});

test('A2 keeps its non-decreasing clause: a cheaper rank-1 at a higher budget FAILs on its own reason', () => {
  const results = run(A2_ASSERTION, A2_THRESHOLDS, A2_SCENARIOS, new Map([
    ['S1', a2Artifact(12000, 12000, 12000)],
    ['S2', a2Artifact(11000, 12000, 20000)],
    ['S3', a2Artifact(14000, 16000, 30000)],
  ]));
  assert.equal(results[0].status, STATUSES.FAIL);
  assert.match(results[0].detail, /DECREASED/);
  // Every ceiling ratio is healthy (0.875 or better), so only the regression
  // clause can be what FAILed this row.
  const ceilingRatios = results[0].measured.best_total_prices
    .map((price, i) => price / results[0].measured.priciest_total_prices[i]);
  assert.ok(ceilingRatios.every((ratio) => ratio >= 0.8));
});

test('A2 is UNKNOWN and unmeasured when a scenario in the series has no artifact', () => {
  const results = run(A2_ASSERTION, A2_THRESHOLDS, A2_SCENARIOS, new Map([
    ['S1', a2Artifact(12000, 12000, 12000)],
    ['S2', a2Artifact(20000, 20000, 20000)],
  ]));
  assert.equal(results[0].status, STATUSES.UNKNOWN);
  assert.equal(results[0].unmeasured, true);
});

test('A2 is UNKNOWN, never a division or a PASS, when a budget assembles no builds', () => {
  const results = run(A2_ASSERTION, A2_THRESHOLDS, A2_SCENARIOS, new Map([
    ['S1', a2Artifact(12000, 12000, 12000)],
    ['S2', art({ best: null, max_total_price: 20000, budget_amount: 20000 })],
    ['S3', a2Artifact(14000, 16000, 30000)],
  ]));
  assert.equal(results[0].status, STATUSES.UNKNOWN);
  assert.equal(results[0].unmeasured, undefined);
});
test('A2b: rank-1 GPU price must grow by the factor across budgets; flat FAILs, missing GPU is UNKNOWN', () => {
  const assertion = { id: 'A2b', type: 'gpu_price_growth', pairs: [{ low: 'S03', high: 'S05' }] };
  const thresholds = { A2b_gpu_price_growth_min: { value: 1.3 } };
  const scenarios = [{ id: 'S03' }, { id: 'S05' }];
  const best = (gpuPrice, total) => ({ signature: 's' + gpuPrice, total_price: total, gpu_price: gpuPrice, has_gpu: gpuPrice !== null, cpu_integrated_gpu_present: gpuPrice === null });

  const grown = run(assertion, thresholds, scenarios, new Map([
    ['S03', art({ budget_amount: 12000, best: best(9000, 20000) })],
    ['S05', art({ budget_amount: 30000, best: best(12000, 26000) })],
  ]));
  assert.equal(grown[0].status, STATUSES.PASS);
  assert.equal(grown[0].measured.ratio, 12000 / 9000);

  const flat = run(assertion, thresholds, scenarios, new Map([
    ['S03', art({ budget_amount: 12000, best: best(9000, 20000) })],
    ['S05', art({ budget_amount: 30000, best: best(9000, 20000) })],
  ]));
  assert.equal(flat[0].status, STATUSES.FAIL);
  assert.equal(flat[0].measured.ratio, 1);

  const noGpu = run(assertion, thresholds, scenarios, new Map([
    ['S03', art({ budget_amount: 12000, best: best(null, 20000) })],
    ['S05', art({ budget_amount: 30000, best: best(9000, 26000) })],
  ]));
  assert.equal(noGpu[0].status, STATUSES.UNKNOWN);
});

test('A3 share: a no-GPU build yields a null share; a zero-total build THROWS (never divides by zero)', () => {
  const snapshot = (build) => ({ builds: [build], budget_floor: {}, budget_amount: 12000, currency: 'MAD' });

  const noGpuBuild = { components: [component('CPU', 'cpu-1', null, 400)], total_price: 1000, currency: 'MAD' };
  const noGpuEntry = { signature: 's', total_price: 1000, compatibility_status: 'PASS', build: noGpuBuild };
  const noGpu = projectArtifact('S', snapshot(noGpuBuild), { ranked: [noGpuEntry] }, { selected: [noGpuEntry] }, MAPS);
  assert.equal(noGpu.best_gpu_price_share, null);

  const zeroBuild = {
    components: [component('CPU', 'cpu-1', null, 0), component('GPU', 'gpu-1', 'var-1', 0)],
    total_price: 0,
    currency: 'MAD',
  };
  const zeroEntry = { signature: 's', total_price: 0, compatibility_status: 'PASS', build: zeroBuild };
  assert.throws(
    () => projectArtifact('S', snapshot(zeroBuild), { ranked: [zeroEntry] }, { selected: [zeroEntry] }, MAPS),
    /positive finite total_price/
  );
});
