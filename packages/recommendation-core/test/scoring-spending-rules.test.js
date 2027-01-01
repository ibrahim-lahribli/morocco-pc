'use strict';

// Decision 69: per-use spending rules (launch-v2@2.7.0). Focused tests for the
// optional configuration validator, the spending-rule build score, the
// component caps/penalties, unknown handling, OFFICE's zero GPU share, and
// contribution additivity. The legacy model tests cover the unchanged path.

const { test } = require('node:test');
const assert = require('node:assert/strict');

const { validateScoringModelConfiguration } = require('../src/scoring/configuration');
const { validateSpendingRules } = require('../src/scoring/spending-rules');
const {
  computeBuildScore,
  computeBuildScores,
  computeBuildScoreContributions,
} = require('../src/scoring/build-score');

const NOW_MS = Date.parse('2027-01-01T00:00:00.000Z');
const ROLE_ASSESS = {
  CPU: 'PERFORMANCE',
  GPU: 'PERFORMANCE',
  MOTHERBOARD: 'QUALITY',
  RAM: 'PERFORMANCE',
  SSD_BOOT: 'PERFORMANCE',
  PSU: 'QUALITY',
  CASE: 'QUALITY',
  CPU_COOLER: 'THERMALS',
};

function makeSpendingRules() {
  return {
    use_cases: {
      GAMING: {
        role_shares: {
          CPU: 0.18, GPU: 0.42, MOTHERBOARD: 0.10, RAM: 0.07,
          SSD_BOOT: 0.08, PSU: 0.05, CASE: 0.06, CPU_COOLER: 0.04,
        },
        ssd_min_capacity_gb: 500,
      },
      WORKSTATION: {
        role_shares: {
          CPU: 0.32, GPU: 0.28, MOTHERBOARD: 0.20, RAM: 0.07,
          SSD_BOOT: 0.06, PSU: 0.03, CASE: 0.02, CPU_COOLER: 0.02,
        },
        ssd_min_capacity_gb: 500,
      },
      OFFICE: {
        role_shares: {
          CPU: 0.35, GPU: 0.0, MOTHERBOARD: 0.25, RAM: 0.12,
          SSD_BOOT: 0.15, PSU: 0.05, CASE: 0.05, CPU_COOLER: 0.03,
        },
        ssd_min_capacity_gb: 250,
      },
    },
    psu: {
      without_gpu_min_watts: 400,
      cpu_tdp_headroom_watts: 200,
      adequate_cap: 60,
      below_need_cap: 30,
      over_1_5x_penalty: 10,
      over_2x_penalty: 10,
    },
    cooler: {
      adequate_cap: 60,
      below_adequate_cap: 30,
      liquid_max_cpu_tdp_watts: 65,
      liquid_penalty: 20,
    },
    ssd: { adequate_cap: 50, below_minimum_cap: 30 },
  };
}

function makeConfiguration(overrides = {}) {
  const role_weights = {};
  for (const role of Object.keys(ROLE_ASSESS)) {
    role_weights[role] = { [ROLE_ASSESS[role]]: 1 };
  }
  return {
    version_note: 'spending-rules test',
    role_weights,
    type_weights: {
      PERFORMANCE: 1, QUALITY: 1, THERMALS: 1,
    },
    neutral_baseline: 50,
    no_evidence_penalty: 10,
    unknown_compat_penalty: 5,
    confidence_multipliers: {
      CONFIRMED: 1, HIGH: 0.8, MEDIUM: 0.6, LOW: 0.3, UNVERIFIED: 0,
    },
    staleness: { max_age_days: 180, per_day_decay: 0 },
    candidate_caps: { top_k_per_role: 10, max_builds_per_query: 25 },
    gpu_required_use_cases: ['GAMING', 'WORKSTATION'],
    spending_rules: makeSpendingRules(),
    ...overrides,
  };
}

function makeAssessments(allRolesScore = 80) {
  const map = {};
  for (const [role, type] of Object.entries(ROLE_ASSESS)) {
    map[role] = [
      Object.freeze({
        assessment_type: type,
        score: allRolesScore,
        confidence: 'CONFIRMED',
        assessed_at: NOW_MS,
      }),
    ];
  }
  return map;
}

function component(role) {
  return Object.freeze({
    component_role: role,
    product_id: role,
    product_variant_id: role === 'GPU' ? 'GPU' : null,
    category: 'x',
    status: 'PASS',
    price: Object.freeze({
      selected_price: 100,
      currency: 'MAD',
      store_id: 's',
      price_checked_at: '2027-01-01T00:00:00.000Z',
    }),
  });
}

function makeBuild(roles, unknownPairwiseCount = 0) {
  return Object.freeze({
    components: Object.freeze(roles.map(component)),
    total_price: roles.length * 100,
    currency: 'MAD',
    unknown_pairwise_count: unknownPairwiseCount,
  });
}

function makeSpecs(overrides = {}) {
  return {
    'p:CPU': { tdp_watts: 65 },
    'v:GPU': { recommended_psu_watts: 300 },
    'p:PSU': { rated_wattage: 450 },
    'p:CPU_COOLER': { cooling_type: 'AIR', max_tdp_watts: 150 },
    'p:SSD_BOOT': { capacity_gb: 1000 },
    ...overrides,
  };
}

function scoreFor({ useCase = 'GAMING', specs = makeSpecs(), build = null, config = makeConfiguration(), assessments = makeAssessments(), unknown = 0 } = {}) {
  return computeBuildScore({
    build: build || makeBuild(Object.keys(ROLE_ASSESS)),
    assessments,
    configuration: config,
    nowMs: NOW_MS,
    unknownPairwiseCount: unknown,
    useCase,
    specs,
  });
}

function contributionsFor({ useCase = 'GAMING', specs = makeSpecs(), build = null, config = makeConfiguration(), assessments = makeAssessments() } = {}) {
  return computeBuildScoreContributions({
    builds: [build || makeBuild(Object.keys(ROLE_ASSESS))],
    assessments,
    configuration: config,
    nowMs: NOW_MS,
    useCase,
    specs,
  }).contributions[0];
}

// ---------------------------------------------------------------------------
// Configuration validator
// ---------------------------------------------------------------------------

test('spending_rules validates, deep-freezes, and stays optional for old models', () => {
  const validated = validateScoringModelConfiguration(makeConfiguration());
  assert.ok(Object.isFrozen(validated.spending_rules));
  assert.ok(Object.isFrozen(validated.spending_rules.use_cases.GAMING.role_shares));
  assert.equal(validated.spending_rules.use_cases.OFFICE.role_shares.GPU, 0);

  const legacy = makeConfiguration();
  delete legacy.spending_rules;
  const validatedLegacy = validateScoringModelConfiguration(legacy);
  assert.equal(Object.prototype.hasOwnProperty.call(validatedLegacy, 'spending_rules'), false);
});

test('spending_rules fails fast with exact nested paths', () => {
  const bads = [
    (r) => { r.use_cases.GAMING.role_shares.Memory = 0.1; },
    (r) => { r.use_cases.GAMING.role_shares.CPU = 1.1; },
    (r) => { r.use_cases.GAMING.ssd_min_capacity_gb = 0; },
    (r) => { r.psu.adequate_cap = 101; },
    (r) => { r.cooler.liquid_penalty = -1; },
    (r) => { r.ssd.extra = 1; },
    (r) => { delete r.psu.below_need_cap; },
  ];
  for (const mutate of bads) {
    const rules = makeSpendingRules();
    mutate(rules);
    assert.throws(() => validateSpendingRules(rules), (error) => error.name === 'CandidateSelectionError');
  }
  assert.throws(
    () => validateSpendingRules({ ...makeSpendingRules(), use_cases: {} }),
    (error) => error.field === 'spending_rules.use_cases'
  );
});

// ---------------------------------------------------------------------------
// Build score and caps/penalties
// ---------------------------------------------------------------------------

test('GAMING build score uses shares, caps PSU 60, cooler 60, SSD 50, and clamps nothing else', () => {
  // 0.18*80 + 0.42*80 + 0.10*80 + 0.07*80 + 0.08*50 + 0.05*60 + 0.06*80 + 0.04*60
  const expected = 75.8;
  assert.ok(Math.abs(scoreFor() - expected) < 1e-9, `expected ${expected}, got ${scoreFor()}`);
});

test('type_weights change a multi-type role score but not the role shares', () => {
  const assessments = makeAssessments();
  assessments.CPU = [
    Object.freeze({ assessment_type: 'PERFORMANCE', score: 80, confidence: 'CONFIRMED', assessed_at: NOW_MS }),
    Object.freeze({ assessment_type: 'VALUE', score: 20, confidence: 'CONFIRMED', assessed_at: NOW_MS }),
  ];
  const config = makeConfiguration();
  config.role_weights.CPU = { PERFORMANCE: 1, VALUE: 1 };
  config.type_weights = { PERFORMANCE: 4, VALUE: 1, QUALITY: 1, THERMALS: 1 };
  // CPU mix = (4*80 + 1*20) / 5 = 68; every other role stays 80/50/60.
  const score = scoreFor({ config, assessments });
  assert.ok(Math.abs(score - 73.64) < 1e-9, `expected 73.64, got ${score}`);
  const contributions = contributionsFor({ config, assessments });
  const sum = contributions.reduce((acc, item) => acc + item.weight * item.effective_score, 0);
  assert.ok(Math.abs(sum - score) < 1e-9);

  // Equal type weights give CPU mix 50; the CPU share stays 0.18, so only
  // 0.18 * (68 - 50) moves the build score.
  config.type_weights = { PERFORMANCE: 1, VALUE: 1, QUALITY: 1, THERMALS: 1 };
  const equal = scoreFor({ config, assessments });
  assert.ok(Math.abs(equal - 70.4) < 1e-9, `expected 70.4, got ${equal}`);
});

test('PSU: below need caps at 30, adequate caps at 60, over 1.5x and 2x subtract 10 each', () => {
  // PSU share in GAMING is 0.05, so a role-score change of X moves the build by 0.05*X.
  const fromPsu = (watts) => (scoreFor({ specs: makeSpecs({ 'p:PSU': { rated_wattage: watts } }) }) - 75.8) / 0.05 + 60;
  assert.ok(Math.abs(fromPsu(299) - 30) < 1e-9, 'below need -> 30');
  assert.ok(Math.abs(fromPsu(300) - 60) < 1e-9, 'equal need -> 60');
  assert.ok(Math.abs(fromPsu(450) - 60) < 1e-9, '1.5x exactly is not above');
  assert.ok(Math.abs(fromPsu(451) - 50) < 1e-9, 'above 1.5x -> -10');
  assert.ok(Math.abs(fromPsu(600) - 50) < 1e-9, '2x exactly is not above');
  assert.ok(Math.abs(fromPsu(601) - 40) < 1e-9, 'above 2x -> another -10');
});

test('PSU without GPU uses max(400, CPU TDP+200) and missing inputs are unknown', () => {
  const noGpu = makeBuild(Object.keys(ROLE_ASSESS).filter((role) => role !== 'GPU'));
  // CPU 65W -> need 400. In GAMING, present shares sum to 0.58, so the score
  // renormalizes. Check role-level outcomes through the same build/use case.
  const with400 = scoreFor({ build: noGpu, specs: makeSpecs({ 'p:PSU': { rated_wattage: 400 } }) });
  const with399 = scoreFor({ build: noGpu, specs: makeSpecs({ 'p:PSU': { rated_wattage: 399 } }) });
  assert.ok(Math.abs((with400 - with399) / (0.05 / 0.58) - 30) < 1e-9, '400 adequate, 399 below');

  // With a GPU, missing recommended watts is unknown (cap 60), never below (30).
  const missingGpuWatts = scoreFor({ specs: makeSpecs({ 'v:GPU': {}, 'p:PSU': { rated_wattage: 100 } }) });
  assert.ok(Math.abs(missingGpuWatts - 75.8) < 1e-9, 'missing GPU watts -> unknown cap 60');

  // Without a GPU, missing CPU TDP is unknown (cap 60), never below (30).
  const missingCpuTdp = scoreFor({ build: noGpu, specs: makeSpecs({ 'p:CPU': {}, 'p:PSU': { rated_wattage: 100 } }) });
  assert.ok(Math.abs((missingCpuTdp - with399) / (0.05 / 0.58) - 30) < 1e-9);

  // Missing rated wattage is unknown (cap 60), never below need (cap 30).
  const missingPsuRating = makeSpecs();
  delete missingPsuRating['p:PSU'];
  assert.ok(Math.abs(scoreFor({ specs: missingPsuRating }) - 75.8) < 1e-9);
});

test('cooler: below adequate caps at 30, adequate at 60, liquid on <=65W CPU subtracts 20', () => {
  const fromCooler = (specs) => (scoreFor({ specs }) - 75.8) / 0.04 + 60;
  assert.ok(Math.abs(fromCooler(makeSpecs({ 'p:CPU_COOLER': { cooling_type: 'AIR', max_tdp_watts: 64 } })) - 30) < 1e-9);
  assert.ok(Math.abs(fromCooler(makeSpecs({ 'p:CPU_COOLER': { cooling_type: 'AIR', max_tdp_watts: 65 } })) - 60) < 1e-9);
  assert.ok(Math.abs(fromCooler(makeSpecs({ 'p:CPU_COOLER': { cooling_type: 'LIQUID', max_tdp_watts: 200 } })) - 40) < 1e-9);
  const warmer = makeSpecs({ 'p:CPU': { tdp_watts: 66 }, 'p:CPU_COOLER': { cooling_type: 'LIQUID', max_tdp_watts: 200 } });
  assert.ok(Math.abs(fromCooler(warmer) - 60) < 1e-9);
  const unknown = makeSpecs();
  delete unknown['p:CPU_COOLER'];
  assert.ok(Math.abs(fromCooler(unknown) - 60) < 1e-9);
});

test('SSD: adequate cap 50, below minimum cap 30, unknown cap 50; thresholds per use', () => {
  const fromSsd = (specs, useCase) => {
    const share = useCase === 'OFFICE' ? 0.15 : useCase === 'WORKSTATION' ? 0.06 : 0.08;
    const baseline = scoreFor({ specs: makeSpecs({ 'p:SSD_BOOT': { capacity_gb: 100000 } }), useCase });
    return (scoreFor({ specs, useCase }) - baseline) / share + 50;
  };
  assert.ok(Math.abs(fromSsd(makeSpecs({ 'p:SSD_BOOT': { capacity_gb: 500 } }), 'GAMING') - 50) < 1e-9);
  assert.ok(Math.abs(fromSsd(makeSpecs({ 'p:SSD_BOOT': { capacity_gb: 499 } }), 'GAMING') - 30) < 1e-9);
  assert.ok(Math.abs(fromSsd(makeSpecs({ 'p:SSD_BOOT': { capacity_gb: 249 } }), 'OFFICE') - 30) < 1e-9);
  assert.ok(Math.abs(fromSsd(makeSpecs({ 'p:SSD_BOOT': { capacity_gb: 250 } }), 'OFFICE') - 50) < 1e-9);
  const unknown = makeSpecs();
  delete unknown['p:SSD_BOOT'];
  assert.ok(Math.abs(fromSsd(unknown, 'GAMING') - 50) < 1e-9);
});

test('OFFICE GPU share is zero even when a GPU is present', () => {
  const all = scoreFor({ useCase: 'OFFICE' });
  const noGpu = scoreFor({ useCase: 'OFFICE', build: makeBuild(Object.keys(ROLE_ASSESS).filter((r) => r !== 'GPU')) });
  assert.ok(Math.abs(all - noGpu) < 1e-9);
  const gpuEntries = contributionsFor({ useCase: 'OFFICE' }).filter((item) => item.role === 'GPU');
  assert.ok(gpuEntries.length > 0);
  for (const entry of gpuEntries) assert.equal(entry.weight, 0);
});

test('unknown pairwise penalty applies after the weighted shares and clamps at zero', () => {
  const base = scoreFor();
  assert.ok(Math.abs(scoreFor({ unknown: 2 }) - (base - 10)) < 1e-9);
  assert.equal(scoreFor({ unknown: 1000 }), 0);
});

test('spending-rules contributions add up to the pre-penalty build score', () => {
  const build = makeBuild(Object.keys(ROLE_ASSESS));
  const specs = makeSpecs();
  const contributions = contributionsFor({ build, specs });
  const sum = contributions.reduce((acc, item) => acc + item.weight * item.effective_score, 0);
  assert.ok(Math.abs(sum - scoreFor({ build, specs })) < 1e-9);
  // Caps still keep the contribution sum equal to the capped score.
  const cappedSpecs = makeSpecs({ 'p:PSU': { rated_wattage: 100 } });
  const capped = contributionsFor({ build, specs: cappedSpecs });
  const cappedSum = capped.reduce((acc, item) => acc + item.weight * item.effective_score, 0);
  assert.ok(Math.abs(cappedSum - scoreFor({ build, specs: cappedSpecs })) < 1e-9);
});

test('computeBuildScores passes useCase/specs per build and fails on an unknown use case', () => {
  const out = computeBuildScores({
    builds: [makeBuild(Object.keys(ROLE_ASSESS))],
    assessments: makeAssessments(),
    configuration: makeConfiguration(),
    nowMs: NOW_MS,
    unknownPairwiseCounts: [0],
    useCase: 'GAMING',
    specs: makeSpecs(),
  });
  assert.ok(Math.abs(out.scores[0].build_score - 75.8) < 1e-9);
  for (const useCase of ['STUDIO', 'constructor', '__proto__']) {
    assert.throws(
      () => scoreFor({ useCase }),
      (error) => error.name === 'CandidateSelectionError' && error.field === 'useCase'
    );
  }
});
