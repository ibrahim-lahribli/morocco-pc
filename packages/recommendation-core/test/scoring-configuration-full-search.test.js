'use strict';

// Change 1 v2: optional full_search + value_min_score_ratio configuration keys.
// Kept in an added test file so the moved extraction test keeps its frozen
// baseline test/assertion counts (verify:ownership).

const { test } = require('node:test');
const assert = require('node:assert/strict');

const {
  validateScoringModelConfiguration,
} = require('../src/scoring/configuration');
const { CandidateSelectionError, ERROR_CODES } = require('../src/candidates/errors');

function makeConfiguration(overrides = {}) {
  return {
    version_note: 'shape spec; every key REQUIRED, engine fails fast otherwise',
    role_weights: {
      CPU: { PERFORMANCE: 0.4, VALUE: 0.3 },
      GPU: { PERFORMANCE: 0.5, VALUE: 0.25 },
    },
    type_weights: { PERFORMANCE: 0.5, VALUE: 0.25, QUALITY: 0.25 },
    neutral_baseline: 50,
    no_evidence_penalty: 10,
    unknown_compat_penalty: 5,
    confidence_multipliers: {
      CONFIRMED: 1,
      HIGH: 0.8,
      MEDIUM: 0.6,
      LOW: 0.3,
      UNVERIFIED: 0,
    },
    staleness: { max_age_days: 180, per_day_decay: 0.005 },
    candidate_caps: { top_k_per_role: 5, max_builds_per_query: 25 },
    gpu_required_use_cases: ['GAMING', 'WORKSTATION'],
    ...overrides,
  };
}

function errorOf(fn) {
  try {
    fn();
  } catch (error) {
    return error;
  }
  return null;
}

function assertFailure(configuration, code, field) {
  const error = errorOf(() => validateScoringModelConfiguration(configuration));
  assert.ok(error instanceof CandidateSelectionError, `expected a CandidateSelectionError for ${field}`);
  assert.equal(error.code, code);
  assert.equal(error.field, field);
}

test('Change 1 v2: full_search + value_min_score_ratio are optional and preserved', () => {
  const absent = validateScoringModelConfiguration(makeConfiguration());
  assert.equal(Object.prototype.hasOwnProperty.call(absent, 'full_search'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(absent, 'value_min_score_ratio'), false);

  const validated = validateScoringModelConfiguration(makeConfiguration({
    full_search: true,
    value_min_score_ratio: 0.9,
  }));
  assert.equal(validated.full_search, true);
  assert.equal(validated.value_min_score_ratio, 0.9);
  assert.ok(Object.isFrozen(validated));

  const disabled = validateScoringModelConfiguration(makeConfiguration({ full_search: false }));
  assert.equal(disabled.full_search, false);
  assert.equal(Object.prototype.hasOwnProperty.call(disabled, 'value_min_score_ratio'), false);
});

test('Change 1 v2: full_search must be a boolean', () => {
  for (const value of ['true', 1, 0, null, {}, []]) {
    assertFailure(
      makeConfiguration({ full_search: value, value_min_score_ratio: 0.9 }),
      ERROR_CODES.INVALID_FIELD_VALUE,
      'full_search'
    );
  }
});

test('Change 1 v2: value_min_score_ratio must be finite and 0 < r <= 1', () => {
  for (const value of [0, -0.1, 1.0001, 2, '0.9', Number.NaN, Number.POSITIVE_INFINITY, null]) {
    assertFailure(
      makeConfiguration({ full_search: true, value_min_score_ratio: value }),
      ERROR_CODES.INVALID_FIELD_VALUE,
      'value_min_score_ratio'
    );
  }
  for (const value of [0.9, 0.95, 1]) {
    const validated = validateScoringModelConfiguration(
      makeConfiguration({ full_search: true, value_min_score_ratio: value })
    );
    assert.equal(validated.value_min_score_ratio, value);
  }
});

test('Change 1 v2: full_search requires the ratio, and the ratio requires full_search: true', () => {
  assertFailure(
    makeConfiguration({ full_search: true }),
    ERROR_CODES.MISSING_REQUIRED_FIELD,
    'value_min_score_ratio'
  );
  assertFailure(
    makeConfiguration({ value_min_score_ratio: 0.9 }),
    ERROR_CODES.INVALID_FIELD_VALUE,
    'value_min_score_ratio'
  );
  assertFailure(
    makeConfiguration({ full_search: false, value_min_score_ratio: 0.9 }),
    ERROR_CODES.INVALID_FIELD_VALUE,
    'value_min_score_ratio'
  );
});
