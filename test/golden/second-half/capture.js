#!/usr/bin/env node
'use strict';

// test/golden/second-half/capture.js — guarded regeneration/check for the R-31
// rank -> select -> explain golden.
//
// Input: the committed first-half outputs under test/golden/expected/<ID>.json
// (compute.golden.test.js replays assemble -> score into them). The three stages
// this script calls — rankBuilds, selectArchetypes, explainSelection — are pure,
// DB-free and clock-free, so no database, environment or network is touched.
//
// These are captured outputs and are never regenerated automatically. A genuine
// capture bug may justify a re-capture, REPORTED as such; changing an assertion
// to match new output is never allowed. `--check` (the default) NEVER writes: it
// re-runs the three stages and byte-compares against the committed files under
// test/golden/second-half/expected/, reporting differingPaths and the first
// differing byte, so drift is reported rather than absorbed.
//
// Not collected by any test runner: `test:unit` globs `src/**/*.test.js` and
// this file is not a *.test.js.
//
//   node test/golden/second-half/capture.js --check
//   node test/golden/second-half/capture.js --write --out=<dir> [--force-recapture]
//
// Write safety: --write requires --out=<dir>, writes only under
// <out>/expected/<ID>.json, and refuses a populated --out directory unless
// --force-recapture is passed explicitly.

const fs = require('node:fs');
const path = require('node:path');

const ranking = require('../../../packages/recommendation-core/src/ranking/index');
const explanation = require('../../../packages/recommendation-core/src/explanation/index');
const { projectExplanationFacts } = require('./explanation-facts');

const REPO_ROOT = path.resolve(__dirname, '..', '..', '..');
const GOLDEN_DIR = path.join(REPO_ROOT, 'test', 'golden');
const FIRST_HALF_EXPECTED_DIR = path.join(GOLDEN_DIR, 'expected');
const SECOND_HALF_DIR = path.join(GOLDEN_DIR, 'second-half');
const MANIFEST_FILE = path.join(SECOND_HALF_DIR, 'scenarios.json');
const EXPECTED_DIR = path.join(SECOND_HALF_DIR, 'expected');

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

function parseArgs(argv) {
  const opts = { mode: 'check', out: null, force: false };
  for (const arg of argv) {
    if (arg === '--check') opts.mode = 'check';
    else if (arg === '--write') opts.mode = 'write';
    else if (arg === '--force-recapture') opts.force = true;
    else if (arg.startsWith('--out=')) opts.out = arg.slice('--out='.length);
    else throw new Error('unknown argument: ' + arg);
  }
  if (opts.mode === 'write') {
    if (opts.out === null || opts.out.length === 0) {
      throw new Error('--write requires --out=<dir>');
    }
    if (fs.existsSync(opts.out)) {
      const entries = fs.readdirSync(opts.out);
      if (entries.length > 0 && !opts.force) {
        throw new Error('--out=<dir> is not empty; pass --force-recapture to write over it');
      }
    }
  }
  return opts;
}

function usage(message) {
  process.stderr.write(message + '\n\n');
  process.stderr.write('usage: node test/golden/second-half/capture.js [--check] [--write --out=<dir> [--force-recapture]]\n');
  process.exit(2);
}

// ---------------------------------------------------------------------------
// Serialization + diffing
// ---------------------------------------------------------------------------

function serialize(value) {
  return JSON.stringify(value) + '\n';
}

/** Leaf paths whose value differs between two captured trees. */
function differingPaths(a, b, prefix, out) {
  if (a === b) return out;
  const aObj = a !== null && typeof a === 'object';
  const bObj = b !== null && typeof b === 'object';
  if (!aObj || !bObj) {
    out.push(prefix);
    return out;
  }
  if (Array.isArray(a) !== Array.isArray(b)) {
    out.push(prefix);
    return out;
  }
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const key of keys) {
    differingPaths(a[key], b[key], prefix === '' ? key : prefix + '.' + key, out);
  }
  return out;
}

/** Position and context of the first byte that differs, for a readable report. */
function firstByteDiff(actual, expected) {
  const n = Math.min(actual.length, expected.length);
  for (let i = 0; i < n; i += 1) {
    if (actual[i] !== expected[i]) {
      const from = Math.max(0, i - 60);
      return 'byte ' + i + ' (len ' + actual.length + ' vs ' + expected.length + ')\n'
        + '  captured: ...' + actual.slice(from, i + 60).replace(/\n/g, '\\n') + '\n'
        + '  committed: ...' + expected.slice(from, i + 60).replace(/\n/g, '\\n');
    }
  }
  if (actual.length !== expected.length) {
    return 'length differs: captured ' + actual.length + ' vs committed ' + expected.length;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Projection (Option B: decisions, ids, scores, reason codes and structured
// explanation facts; not prose)
// ---------------------------------------------------------------------------

function projectRankedEntry(entry) {
  return {
    rank: entry.rank,
    build_score: entry.build_score,
    total_price: entry.total_price,
    compatibility_status: entry.compatibility_status,
    signature: entry.signature,
  };
}

function projectArchetypeEntry(entry) {
  return {
    strategy_key: entry.strategy_key,
    persisted_rank: entry.persisted_rank,
    build_score: entry.build_score,
    total_price: entry.total_price,
    compatibility_status: entry.compatibility_status,
    signature: entry.signature,
  };
}

// ---------------------------------------------------------------------------
// Stage replay
// ---------------------------------------------------------------------------

function readFirstHalf(id) {
  const file = path.join(FIRST_HALF_EXPECTED_DIR, id + '.json');
  const firstHalf = JSON.parse(fs.readFileSync(file, 'utf8')).result;
  return {
    builds: firstHalf.builds,
    contributions: firstHalf.build_contributions,
    budget: { amount: firstHalf.budget_amount, currency: firstHalf.currency },
    priority: firstHalf.priority,
    archetypeObjectives: firstHalf.archetype_objectives,
  };
}

function projectScenario(id) {
  const input = readFirstHalf(id);
  const builds = input.builds;

  const rankedResult = ranking.rankBuilds({ builds });
  const selection = ranking.selectArchetypes({
    ranked: rankedResult.ranked,
    budget: input.budget,
    priority: input.priority,
    archetypeObjectives: input.archetypeObjectives,
  });
  const explained = explanation.explainSelection({
    selected: selection.archetypes,
    builds,
    contributions: input.contributions,
    budget: input.budget,
  });
  const explanationFacts = projectExplanationFacts({
    builds,
    contributions: input.contributions,
    explained,
    budget: input.budget,
  });

  return {
    scenario_id: id,
    ranked: rankedResult.ranked.map(projectRankedEntry),
    top_n: {
      length: rankedResult.top_n.length,
      ranks: rankedResult.top_n.map((entry) => entry.rank),
    },
    archetypes: selection.archetypes.map(projectArchetypeEntry),
    reason_codes: Array.from(selection.reason_codes),
    explained: explained.map(projectArchetypeEntry),
    explanation_facts: explanationFacts,
  };
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    usage(err.message);
  }

  const suite = JSON.parse(fs.readFileSync(MANIFEST_FILE, 'utf8'));
  const ids = suite.scenarios.map((scenario) => scenario.id);
  process.stdout.write('mode: ' + opts.mode + '  scenarios: ' + ids.length + '\n');

  if (opts.mode === 'write') {
    const outExpected = path.join(opts.out, 'expected');
    fs.mkdirSync(outExpected, { recursive: true });
    for (const id of ids) {
      const captured = serialize(projectScenario(id));
      fs.writeFileSync(path.join(outExpected, id + '.json'), captured, 'utf8');
      process.stdout.write('wrote ' + id + '\n');
    }
    process.stdout.write('wrote ' + ids.length + ' expected file(s) under ' + outExpected + '\n');
    return;
  }

  const failures = [];
  let compared = 0;

  for (const id of ids) {
    const actual = projectScenario(id);
    const file = path.join(EXPECTED_DIR, id + '.json');
    if (!fs.existsSync(file)) {
      failures.push(id + ': no committed file at ' + file);
      process.stdout.write('DRIFT ' + id + '\n');
      continue;
    }
    const committedText = fs.readFileSync(file, 'utf8');
    const actualText = serialize(actual);
    compared += 1;
    if (actualText !== committedText) {
      let committed;
      let differing = [];
      try {
        committed = JSON.parse(committedText);
        differing = differingPaths(actual, committed, '', []);
      } catch (err) {
        differing = ['<unparseable committed file: ' + err.message + '>'];
      }
      failures.push(
        id + ': differingPaths=' + (differing.length > 0 ? differing.slice(0, 12).join(', ') : '(none)')
        + '\n  ' + firstByteDiff(actualText, committedText)
      );
      process.stdout.write('DRIFT ' + id + '\n');
    } else {
      process.stdout.write('OK   ' + id + '\n');
    }
  }

  if (failures.length > 0) {
    process.stderr.write('\nCAPTURE BUG OR DRIFT — ' + failures.length + ' finding(s). Report; do NOT regenerate the fixtures:\n\n');
    failures.forEach((failure) => process.stderr.write('- ' + failure + '\n'));
    process.exit(1);
  }
  process.stdout.write('\n' + compared + '/' + ids.length + ' committed second-half files reproduced byte-identically\n');
}

main();
