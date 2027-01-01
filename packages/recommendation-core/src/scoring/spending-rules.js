'use strict';

/**
 * Scoring model - OPTIONAL `spending_rules` contract (Decision 69).
 *
 * A model that declares `spending_rules` scores a build with per-use-case role
 * shares instead of the global role-weight average. The rules are versioned
 * configuration data, never code constants: every threshold, cap and penalty is
 * declared here and validated fail-fast.
 *
 * Shape:
 *   spending_rules: {
 *     use_cases: {
 *       "<USE_CASE>": {
 *         role_shares: { "<component_role>": <share in [0, 1]> },
 *         ssd_min_capacity_gb: <positive integer>
 *       }
 *     },
 *     psu: {
 *       without_gpu_min_watts, cpu_tdp_headroom_watts,
 *       adequate_cap, below_need_cap, over_1_5x_penalty, over_2x_penalty
 *     },
 *     cooler: {
 *       adequate_cap, below_adequate_cap,
 *       liquid_max_cpu_tdp_watts, liquid_penalty
 *     },
 *     ssd: { adequate_cap, below_minimum_cap }
 *   }
 *
 * `role_shares` may declare any canonical component role. A build role absent
 * from the map fails fast at scoring time (the same fail-fast policy as
 * Decision 13's A6); a share of 0 is allowed and contributes nothing (OFFICE's
 * GPU share is 0).
 *
 * Purity: no database access, no I/O, no clock; caller-owned objects are never
 * mutated or frozen.
 */

const { CandidateSelectionError, ERROR_CODES } = require('../candidates/errors');
const { isValidComponentRole } = require('../candidates/roles');

const SPENDING_RULES_KEY = 'spending_rules';

const SPENDING_RULES_FIELDS = Object.freeze(['use_cases', 'psu', 'cooler', 'ssd']);
const USE_CASE_RULE_FIELDS = Object.freeze(['role_shares', 'ssd_min_capacity_gb']);
const PSU_RULE_FIELDS = Object.freeze([
  'without_gpu_min_watts',
  'cpu_tdp_headroom_watts',
  'adequate_cap',
  'below_need_cap',
  'over_1_5x_penalty',
  'over_2x_penalty',
]);
const COOLER_RULE_FIELDS = Object.freeze([
  'adequate_cap',
  'below_adequate_cap',
  'liquid_max_cpu_tdp_watts',
  'liquid_penalty',
]);
const SSD_RULE_FIELDS = Object.freeze(['adequate_cap', 'below_minimum_cap']);

function fail(code, field, message) {
  throw new CandidateSelectionError(code, message, field);
}

function isJsonObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function hasOwn(object, key) {
  return Object.prototype.hasOwnProperty.call(object, key);
}

function deepFreeze(value) {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const key of Object.keys(value)) {
      deepFreeze(value[key]);
    }
    Object.freeze(value);
  }
  return value;
}

function requireObject(value, path, message) {
  if (!isJsonObject(value)) {
    fail(ERROR_CODES.INVALID_FIELD_VALUE, path, message);
  }
}

function requireClosedFields(object, path, fields) {
  for (const key of Object.keys(object)) {
    if (!fields.includes(key)) {
      fail(
        ERROR_CODES.INVALID_FIELD_VALUE,
        `${path}.${key}`,
        `Unknown "${path}" field "${key}"`
      );
    }
  }
  for (const key of fields) {
    if (!hasOwn(object, key)) {
      fail(
        ERROR_CODES.MISSING_REQUIRED_FIELD,
        `${path}.${key}`,
        `"${path}" requires "${key}"`
      );
    }
  }
}

function requireNumber(value, path, { min = null, max = null, integer = false } = {}) {
  if (!isFiniteNumber(value)) {
    fail(ERROR_CODES.INVALID_FIELD_VALUE, path, `"${path}" must be a finite number`);
  }
  if (integer && !Number.isInteger(value)) {
    fail(ERROR_CODES.INVALID_FIELD_VALUE, path, `"${path}" must be an integer`);
  }
  if (min !== null && value < min) {
    fail(ERROR_CODES.INVALID_FIELD_VALUE, path, `"${path}" must be >= ${min}`);
  }
  if (max !== null && value > max) {
    fail(ERROR_CODES.INVALID_FIELD_VALUE, path, `"${path}" must be <= ${max}`);
  }
}

function validateRoleShares(role_shares, path) {
  requireObject(role_shares, path, `"${path}" must be an object keyed by component role`);
  const copy = {};
  let total = 0;
  for (const role of Object.keys(role_shares)) {
    if (!isValidComponentRole(role)) {
      fail(
        ERROR_CODES.INVALID_FIELD_VALUE,
        `${path}.${role}`,
        `"${path}.${role}" is not a component role`
      );
    }
    requireNumber(role_shares[role], `${path}.${role}`, { min: 0, max: 1 });
    copy[role] = role_shares[role];
    total += role_shares[role];
  }
  if (!(total > 0)) {
    fail(
      ERROR_CODES.INVALID_FIELD_VALUE,
      path,
      `"${path}" must declare at least one positive share`
    );
  }
  return copy;
}

function validateUseCaseRules(use_cases, path) {
  requireObject(use_cases, path, `"${path}" must be an object keyed by use case`);
  const names = Object.keys(use_cases);
  if (names.length === 0) {
    fail(ERROR_CODES.INVALID_FIELD_VALUE, path, `"${path}" must declare at least one use case`);
  }
  const copy = {};
  for (const name of names) {
    if (typeof name !== 'string' || name.trim().length === 0) {
      fail(ERROR_CODES.INVALID_FIELD_VALUE, path, `"${path}" keys must be non-blank use-case strings`);
    }
    const basePath = `${path}.${name}`;
    const rule = use_cases[name];
    requireObject(rule, basePath, `"${basePath}" must be an object`);
    requireClosedFields(rule, basePath, USE_CASE_RULE_FIELDS);
    requireNumber(rule.ssd_min_capacity_gb, `${basePath}.ssd_min_capacity_gb`, {
      min: 1,
      integer: true,
    });
    copy[name] = {
      role_shares: validateRoleShares(rule.role_shares, `${basePath}.role_shares`),
      ssd_min_capacity_gb: rule.ssd_min_capacity_gb,
    };
  }
  return copy;
}

function validatePsuRule(psu, path) {
  requireObject(psu, path, `"${path}" must be an object`);
  requireClosedFields(psu, path, PSU_RULE_FIELDS);
  requireNumber(psu.without_gpu_min_watts, `${path}.without_gpu_min_watts`, { min: 0 });
  requireNumber(psu.cpu_tdp_headroom_watts, `${path}.cpu_tdp_headroom_watts`, { min: 0 });
  requireNumber(psu.adequate_cap, `${path}.adequate_cap`, { min: 0, max: 100 });
  requireNumber(psu.below_need_cap, `${path}.below_need_cap`, { min: 0, max: 100 });
  requireNumber(psu.over_1_5x_penalty, `${path}.over_1_5x_penalty`, { min: 0 });
  requireNumber(psu.over_2x_penalty, `${path}.over_2x_penalty`, { min: 0 });
  const copy = {};
  for (const field of PSU_RULE_FIELDS) copy[field] = psu[field];
  return copy;
}

function validateCoolerRule(cooler, path) {
  requireObject(cooler, path, `"${path}" must be an object`);
  requireClosedFields(cooler, path, COOLER_RULE_FIELDS);
  requireNumber(cooler.adequate_cap, `${path}.adequate_cap`, { min: 0, max: 100 });
  requireNumber(cooler.below_adequate_cap, `${path}.below_adequate_cap`, { min: 0, max: 100 });
  requireNumber(cooler.liquid_max_cpu_tdp_watts, `${path}.liquid_max_cpu_tdp_watts`, { min: 0 });
  requireNumber(cooler.liquid_penalty, `${path}.liquid_penalty`, { min: 0 });
  const copy = {};
  for (const field of COOLER_RULE_FIELDS) copy[field] = cooler[field];
  return copy;
}

function validateSsdRule(ssd, path) {
  requireObject(ssd, path, `"${path}" must be an object`);
  requireClosedFields(ssd, path, SSD_RULE_FIELDS);
  requireNumber(ssd.adequate_cap, `${path}.adequate_cap`, { min: 0, max: 100 });
  requireNumber(ssd.below_minimum_cap, `${path}.below_minimum_cap`, { min: 0, max: 100 });
  const copy = {};
  for (const field of SSD_RULE_FIELDS) copy[field] = ssd[field];
  return copy;
}

/**
 * Validate and freeze `configuration.spending_rules`.
 *
 * @param {object} spending_rules the JSONB value
 * @returns {object} deep-frozen validated copy
 */
function validateSpendingRules(spending_rules) {
  requireObject(
    spending_rules,
    SPENDING_RULES_KEY,
    `"${SPENDING_RULES_KEY}" must be an object`
  );
  requireClosedFields(spending_rules, SPENDING_RULES_KEY, SPENDING_RULES_FIELDS);
  return deepFreeze({
    use_cases: validateUseCaseRules(spending_rules.use_cases, `${SPENDING_RULES_KEY}.use_cases`),
    psu: validatePsuRule(spending_rules.psu, `${SPENDING_RULES_KEY}.psu`),
    cooler: validateCoolerRule(spending_rules.cooler, `${SPENDING_RULES_KEY}.cooler`),
    ssd: validateSsdRule(spending_rules.ssd, `${SPENDING_RULES_KEY}.ssd`),
  });
}

module.exports = {
  SPENDING_RULES_KEY,
  validateSpendingRules,
};
