'use strict';

/**
 * Change 1 v2 - full-build streaming collector and selector.
 *
 * Keeps per (CPU, GPU) pair:
 *   - the top 2 builds by rank order (score DESC, price ASC, signature ASC);
 *   - the best build spending >= 85% of budget by the same rank order;
 *   - the VALUE Pareto frontier on (rounded score, value comparator);
 * and never keeps the full build list or all build-score contributions.
 *
 * Pure: no database access, no I/O, no clock reads, no randomness.
 */

const { CandidateSelectionError, ERROR_CODES } = require('../candidates/errors');
const { PERFORMANCE_FLOOR, REASON_CODES } = require('./select-archetypes');
const { round2, buildSignature, deriveStatus } = require('./rank');
const { pairKey } = require('./pair-key');

const PERFORMANCE_FLOOR_RATE = PERFORMANCE_FLOOR;

function fail(code, field, message) {
  throw new CandidateSelectionError(code, message, field);
}

// Inclusive thresholds in the full-search path are compared as exact decimals.
// Binary floats turn 0.9 * 60.2 into 54.18000000000001 and 4.59 / 5.40 into
// 0.8499999999999999, which would wrongly exclude a build exactly on either
// boundary. String(number) is the number's shortest decimal form, so parsing it
// into a BigInt coefficient and decimal scale compares the intended values with
// no tolerance. The legacy launch-v2@2.5.0 path in select-archetypes.js is
// deliberately unchanged.
function decimalParts(value) {
  const text = String(value);
  const negative = text.startsWith('-');
  let body = negative ? text.slice(1) : text;
  let exponent = 0;
  const exponentIndex = body.search(/[eE]/);
  if (exponentIndex !== -1) {
    exponent = Number(body.slice(exponentIndex + 1));
    body = body.slice(0, exponentIndex);
  }
  const dot = body.indexOf('.');
  let digits = body;
  let fractionDigits = 0;
  if (dot !== -1) {
    digits = body.slice(0, dot) + body.slice(dot + 1);
    fractionDigits = body.length - dot - 1;
  }
  let coefficient = BigInt(digits === '' ? '0' : digits);
  if (negative) coefficient = -coefficient;
  let scale = fractionDigits - exponent;
  if (scale < 0) {
    coefficient *= 10n ** BigInt(-scale);
    scale = 0;
  }
  return { coefficient, scale };
}

function multiplyDecimalParts(left, right) {
  return {
    coefficient: left.coefficient * right.coefficient,
    scale: left.scale + right.scale,
  };
}

function compareDecimalParts(left, right) {
  const scale = Math.max(left.scale, right.scale);
  const leftScaled = left.coefficient * (10n ** BigInt(scale - left.scale));
  const rightScaled = right.coefficient * (10n ** BigInt(scale - right.scale));
  if (leftScaled === rightScaled) return 0;
  return leftScaled > rightScaled ? 1 : -1;
}

// value >= thresholdParts (thresholdParts is already multiplied out).
function atLeastThreshold(value, thresholdParts) {
  return compareDecimalParts(thresholdParts, decimalParts(value)) <= 0;
}

// VALUE comparison shared by the Pareto frontier and final selection:
// ratio DESC, price ASC, signature ASC.
function compareValue(a, b) {
  const ra = a.roundedScore / a.roundedPrice;
  const rb = b.roundedScore / b.roundedPrice;
  if (ra !== rb) return ra > rb ? 1 : -1;
  if (a.roundedPrice !== b.roundedPrice) return a.roundedPrice < b.roundedPrice ? 1 : -1;
  if (a.signature !== b.signature) return a.signature < b.signature ? 1 : -1;
  return 0;
}

function strategyOrder(priority) {
  if (priority === undefined || priority === null) return ['BALANCED', 'PERFORMANCE', 'VALUE'];
  if (priority === 1 || priority === 2) return ['VALUE', 'PERFORMANCE', 'BALANCED'];
  if (priority === 3) return ['BALANCED', 'PERFORMANCE', 'VALUE'];
  if (priority === 4 || priority === 5) return ['PERFORMANCE', 'BALANCED', 'VALUE'];
  fail(ERROR_CODES.INVALID_FIELD_VALUE, 'priority', '"priority" must be 1..5 or null');
}

function objectiveOrder(objectives, baseOrder) {
  const weightOf = (strategy) => (objectives[strategy] === undefined ? 0 : objectives[strategy]);
  return baseOrder.slice().sort((a, b) => {
    const difference = weightOf(b) - weightOf(a);
    if (difference !== 0) return difference;
    return baseOrder.indexOf(a) - baseOrder.indexOf(b);
  });
}

function deepFreeze(value) {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const key of Object.keys(value)) deepFreeze(value[key]);
    Object.freeze(value);
  }
  return value;
}

function createSearchCollector(options) {
  const opts = options || {};
  if (typeof opts.budgetAmount !== 'number' || !(opts.budgetAmount > 0)) {
    fail(ERROR_CODES.INVALID_FIELD_VALUE, 'budgetAmount', 'createSearchCollector requires budgetAmount > 0');
  }
  const budgetAmount = opts.budgetAmount;
  const performanceFloor = multiplyDecimalParts(decimalParts(budgetAmount), decimalParts(PERFORMANCE_FLOOR_RATE));
  let bestScore = null;
  let emitted = 0;
  const pairTop2 = new Map();
  const pairBestBudget = new Map();
  const frontier = new Map();

  function rankCompare(a, b) {
    if (a.roundedScore !== b.roundedScore) return a.roundedScore > b.roundedScore ? -1 : 1;
    if (a.roundedPrice !== b.roundedPrice) return a.roundedPrice < b.roundedPrice ? -1 : 1;
    if (a.signature < b.signature) return -1;
    if (a.signature > b.signature) return 1;
    return 0;
  }

  function addTop2(entry) {
    let arr = pairTop2.get(entry.pairKey);
    if (arr === undefined) { arr = []; pairTop2.set(entry.pairKey, arr); }
    arr.push(entry);
    arr.sort(rankCompare);
    if (arr.length > 2) arr.length = 2;
  }

  function addBestBudget(entry) {
    if (!atLeastThreshold(entry.roundedPrice, performanceFloor)) return;
    const current = pairBestBudget.get(entry.pairKey);
    if (current === undefined || rankCompare(entry, current) < 0) {
      pairBestBudget.set(entry.pairKey, entry);
    }
  }

  function addFrontier(entry) {
    let arr = frontier.get(entry.pairKey);
    if (arr === undefined) { arr = []; frontier.set(entry.pairKey, arr); }
    for (const x of arr) {
      if (x.roundedScore >= entry.roundedScore && compareValue(x, entry) > 0) return;
    }
    for (let i = arr.length - 1; i >= 0; i -= 1) {
      const x = arr[i];
      if (entry.roundedScore >= x.roundedScore && compareValue(entry, x) > 0) arr.splice(i, 1);
    }
    arr.push(entry);
  }

  function add(build, rawScore) {
    emitted += 1;
    const roundedScore = round2(rawScore);
    const roundedPrice = round2(build.total_price);
    if (bestScore === null || roundedScore > bestScore) {
      bestScore = roundedScore;
    }
    const entry = {
      build,
      rawScore,
      roundedScore,
      roundedPrice,
      signature: buildSignature(build.components),
      pairKey: pairKey(build),
    };
    addTop2(entry);
    addBestBudget(entry);
    addFrontier(entry);
  }

  function retainedEntries() {
    const bySignature = new Map();
    for (const arr of pairTop2.values()) {
      for (const e of arr) bySignature.set(e.signature, e);
    }
    for (const e of pairBestBudget.values()) bySignature.set(e.signature, e);
    return [...bySignature.values()].sort(rankCompare);
  }

  function frontierEntries() {
    const out = [];
    for (const arr of frontier.values()) for (const e of arr) out.push(e);
    return out;
  }

  function stats() {
    let retained = 0;
    for (const arr of pairTop2.values()) retained += arr.length;
    for (const [key, e] of pairBestBudget) {
      const top = pairTop2.get(key) || [];
      if (!top.includes(e)) retained += 1;
    }
    let frontierCount = 0;
    for (const arr of frontier.values()) frontierCount += arr.length;
    return {
      emitted_builds: emitted,
      pairs: pairTop2.size,
      retained_builds: retained,
      retained_pairs: pairTop2.size,
      best_budget_builds: pairBestBudget.size,
      frontier_entries: frontierCount,
      best_score: bestScore,
    };
  }

  return {
    add,
    retainedEntries,
    frontierEntries,
    stats,
    bestScore: () => bestScore,
  };
}

function archetypeEntry(strategy, entry, persistedRank) {
  return {
    strategy_key: strategy,
    persisted_rank: persistedRank,
    build_score: entry.roundedScore,
    total_price: entry.roundedPrice,
    compatibility_status: deriveStatus(entry.build.components, entry.build.unknown_pairwise_count),
    signature: entry.signature,
    explanation: null,
    build: Object.freeze({ ...entry.build, build_score: entry.rawScore }),
  };
}

function selectStreamedArchetypes(collector, options) {
  const opts = options || {};
  const budgetAmount = opts.budgetAmount;
  const priority = opts.priority;
  const archetypeObjectives = opts.archetypeObjectives;
  const valueRatio = opts.valueMinScoreRatio;
  if (typeof budgetAmount !== 'number' || !(budgetAmount > 0)) {
    fail(ERROR_CODES.INVALID_FIELD_VALUE, 'budgetAmount', 'budgetAmount must be > 0');
  }
  if (typeof valueRatio !== 'number' || !(valueRatio > 0 && valueRatio <= 1)) {
    fail(ERROR_CODES.INVALID_FIELD_VALUE, 'valueMinScoreRatio', 'valueMinScoreRatio must be > 0 and <= 1');
  }
  const stats = collector.stats();
  if (stats.emitted_builds === 0) {
    return deepFreeze({ archetypes: [], reason_codes: [REASON_CODES.EMPTY_RANKED] });
  }
  const bestScore = collector.bestScore();
  const performanceFloor = multiplyDecimalParts(decimalParts(budgetAmount), decimalParts(PERFORMANCE_FLOOR_RATE));
  const valueThreshold = multiplyDecimalParts(decimalParts(valueRatio), decimalParts(bestScore));
  const baseOrder = strategyOrder(priority);
  const hasObjectives = archetypeObjectives !== undefined && archetypeObjectives !== null;
  const neutral = priority === undefined || priority === null || priority === 3;
  const order = hasObjectives && neutral ? objectiveOrder(archetypeObjectives, baseOrder) : baseOrder;
  const retained = collector.retainedEntries();
  const frontier = collector.frontierEntries();
  const claimed = new Set();
  const archetypes = [];
  const reasonCodes = [];

  for (const strategy of order) {
    let pick = null;
    if (strategy === 'VALUE') {
      for (const e of frontier) {
        if (claimed.has(e.pairKey)) continue;
        if (!atLeastThreshold(e.roundedScore, valueThreshold)) continue;
        if (pick === null || compareValue(e, pick) > 0) pick = e;
      }
    } else {
      for (const e of retained) {
        if (claimed.has(e.pairKey)) continue;
        if (strategy === 'PERFORMANCE' && !atLeastThreshold(e.roundedPrice, performanceFloor)) continue;
        pick = e;
        break;
      }
    }
    if (pick === null) {
      reasonCodes.push(REASON_CODES['NO_' + strategy + '_CANDIDATE']);
      continue;
    }
    claimed.add(pick.pairKey);
    archetypes.push(archetypeEntry(strategy, pick, archetypes.length + 1));
  }
  return deepFreeze({ archetypes, reason_codes: reasonCodes });
}

module.exports = {
  createSearchCollector,
  selectStreamedArchetypes,
};
