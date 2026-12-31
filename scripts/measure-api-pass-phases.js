'use strict';

// scripts/measure-api-pass-phases.js - per-phase statement counts and timings
// for ONE API-shaped recommendation pass, measured on the TEST branch only.
//
// What it measures: the exact statement sequence a POST /v1/recommendations
// issues (model select -> profile+query insert -> engine full run -> read-back),
// attributing every statement to the phase that issued it. Two numbers per
// phase: INCLUSIVE (statements issued anywhere inside the phase, including
// nested child phases) and EXCLUSIVE (statements issued by the phase itself,
// not a child). A statement issued while several phase timers are open is the
// "overlap" the report calls out: parent -> child pairs with counts.
//
// How it measures WITHOUT engine edits: Decision 17/21 make every collaborator
// call go through a module namespace (the documented stub seam), so this script
// wraps `client.query` plus those namespace functions, and restores every patch
// in `finally`. The engine's own files are never modified.
//
// Write safety: the target comes from getWriteTestDbUrl() (TEST branch guard).
// The run's own Layer 4 rows are deleted in dependency order in `finally`, and
// a cleanup failure exits non-zero (a gate that cannot prove cleanup has not
// proved anything).
//
// Usage: node scripts/measure-api-pass-phases.js [--budget=N] [--use-case=U]
//        [--model=<name@version>] [--help]
//
// `--help` is the one token this parser treats specially, and it is a preflight
// rather than a mode: if `argv` contains it, parseArgs throws the usage text
// before reading any flag or touching the database, and the entry point prints
// that text and exits 1. The db-url.js / model-pin.js convention is an injected
// `env`, never a mode token.
//
// The `=<value>` form is MANDATORY (parseArgs matches the prefixes `--budget=` /
// `--use-case=` / `--model=` and throws `unknown argument: --budget` on the space
// form), exactly like check-offer-freshness.js' `--fail-days=N`.
//
// SCORING MODEL: this harness PINS one, the way every other comparison harness
// does (scripts/lib/model-pin.js) — `--model=<name@version>`, else the
// SCORING_MODEL_PIN environment variable, else seed-minimal-v1@1.0.0. A pin
// selects among ACTIVE models only and fails CLOSED on a malformed, ambiguous,
// inactive or unmatched one, printing the active list. That is what makes a
// before/after across two targets compare ONE model: the engine loads its model
// from `recommendation_query.scoring_model_id` (Decision 11), so the pass
// measures exactly the model chosen here and the report names it.
//
// Expect this on today's databases: the default pin is INACTIVE on the TEST
// branch (launch-v2@1.0.0 is the active one there), so a run MUST pass
// `--model=launch-v2@1.0.0` or the pin refuses before it writes anything.
// The 2026-10-07 figures in apps/api/docs/OPERATIONS.md predate launch-v2 and are
// therefore seed-minimal-v1 numbers — which cannot be re-measured on the TEST
// branch: that model is inactive there and a pin never activates one. Measure
// what is active and label the number with it, rather than comparing across
// two pins.

require('dotenv').config();

const { Client } = require('pg');
const { getWriteTestDbUrl } = require('../packages/database-guard/src');
const modelPin = require('./lib/model-pin');
const passRows = require('./lib/pass-rows');
const { resultBuildCount } = require('./lib/result-shape');

// Namespace seams (all called through their module namespace by the engine).
const run = require('../packages/recommendation-runtime/src/orchestrator/run');
const snapshotModule = require('../packages/recommendation-runtime/src/orchestrator/snapshot');
const commitModule = require('../packages/recommendation-runtime/src/orchestrator/commit');
const ranking = require('../packages/recommendation-core/src/ranking');
const explanation = require('../packages/recommendation-core/src/explanation');
const queryStage = require('../packages/recommendation-runtime/src/query/index');
const core = require('../packages/recommendation-core');
const loaders = require('../packages/recommendation-runtime/src/loaders');
const candidates = core.candidates;
const offers = require('../packages/recommendation-runtime/src/offers/index');
const filtering = core.filtering;
const scoring = core.scoring;
const retention = require('../packages/recommendation-core/src/retention/index');
const assembly = require('../packages/recommendation-core/src/assembly');
const repository = require('../apps/api/src/repository');

/**
 * Decision 46: the `engine_version` this harness stamps onto the rows it writes.
 *
 * It is deliberately NOT the API's `ENGINE_VERSION` and not a deploy SHA: this
 * script is not a deploy, and recording one would make a measurement row look
 * like production output. Naming the tool keeps the provenance true and
 * traceable, which is the whole reason the column exists.
 */
const MEASUREMENT_ENGINE_VERSION = 'measure-api-pass-phases';

/**
 * `env` is injected (db-url.js convention) so the pin precedence is testable
 * without touching the real environment.
 *
 * `--help` is a preflight, not a mode: it throws the usage text before any flag
 * is read or the database is touched, and the entry point prints that text alone
 * (no stack trace) and exits 1. Keeping it in parseArgs is what makes the help
 * text and the real flags share one source.
 *
 * @param {string[]} argv
 * @param {object} [env]
 * @returns {{ budget: number, useCase: string, modelPin: string }}
 * @throws {Error} on `--help` (non-zero, usage text, no DB) and on every
 *   other parse failure (malformed flag, bad budget, repeated --model, etc.).
 *   The `--help` path is an early preflight only: it does not read any flag
 *   and does not touch the database.
 */
function parseArgs(argv, env = process.env) {
  if (argv.includes('--help')) {
    throw new Error(
      'usage: node scripts/measure-api-pass-phases.js [--budget=N] [--use-case=U] [--model=<name@version>] [--help]\n' +
      'Environment: SCORING_MODEL_PIN (overridden by --model=<name@version>; else the default seed-minimal-v1@1.0.0).\n' +
      'This is the TEST-branch-only per-phase pass profiler. A real pass is never started by `require()` — see the guard at the bottom of the file.'
    );
  }

  const args = { budget: 20000, useCase: 'GAMING' };
  for (let i = 2; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg.startsWith('--budget=')) {
      args.budget = Number(arg.slice('--budget='.length));
    } else if (arg.startsWith('--use-case=')) {
      args.useCase = arg.slice('--use-case='.length);
    } else if (arg.startsWith(modelPin.MODEL_FLAG)) {
      // Accepted here; readModelPinFlag below refuses a repeated flag.
      continue;
    } else {
      throw new Error('unknown argument: ' + arg);
    }
  }
  if (!Number.isFinite(args.budget) || args.budget <= 0) {
    throw new Error('--budget must be a positive finite number');
  }
  // Flag beats environment beats the legacy default. A blank flag does NOT
  // shadow the next level down (model-pin.js modelPinValue).
  args.modelPin = modelPin.modelPinValue(modelPin.readModelPinFlag(argv), env);
  // Malformed pins fail BEFORE the connection is opened; a pin that matches
  // nothing, or only an inactive row, is explained by resolvePinnedModel.
  modelPin.parseModelPin(args.modelPin);
  return args;
}

// __MEASUREMENT_CORE__

const recorder = { statements: [], stack: [], phaseWall: {} };

/** Patch client.query to time and attribute every statement. */
function instrumentClient(client) {
  const original = client.query.bind(client);
  client.query = function measuredQuery(...args) {
    const started = process.hrtime.bigint();
    const sqlArg = args[0];
    const sql = typeof sqlArg === 'string' ? sqlArg : (sqlArg && sqlArg.text) || String(sqlArg);
    const phases = recorder.stack.slice();
    const hasCallback = typeof args[args.length - 1] === 'function';
    const done = (error) => {
      const durationMs = Number(process.hrtime.bigint() - started) / 1e6;
      recorder.statements.push({
        phases,
        sql: sql.replace(/\s+/g, ' ').slice(0, 120),
        duration_ms: Math.round(durationMs * 100) / 100,
        error: error ? String(error.code || error.message).slice(0, 80) : null,
      });
    };
    if (hasCallback) {
      const callback = args[args.length - 1];
      args[args.length - 1] = function measuredCallback(err, result) {
        done(err);
        callback(err, result);
      };
      return original(...args);
    }
    const promise = original(...args);
    return promise.then(
      (value) => { done(null); return value; },
      (err) => { done(err); throw err; }
    );
  };
}

// __PATCH_HELPERS__

const patches = [];

/** Wrap one namespace function with a phase label (wall time + stack push). */
function phase(mod, fnName, label) {
  const original = mod[fnName];
  if (typeof original !== 'function') {
    throw new Error('seam not found: ' + (mod && mod.constructor ? 'module' : mod) + '.' + fnName);
  }
  patches.push({ mod, fnName, original });
  mod[fnName] = function measuredPhase(...args) {
    const started = process.hrtime.bigint();
    recorder.stack.push(label);
    const finish = () => {
      recorder.stack.pop();
      const wallMs = Number(process.hrtime.bigint() - started) / 1e6;
      recorder.phaseWall[label] = (recorder.phaseWall[label] || 0) + wallMs;
      return wallMs;
    };
    let result;
    try {
      result = original.apply(this, args);
    } catch (error) {
      finish();
      throw error;
    }
    if (result && typeof result.then === 'function') {
      return result.then(
        (value) => { finish(); return value; },
        (error) => { finish(); throw error; }
      );
    }
    finish();
    return result;
  };
}

function restorePatches() {
  while (patches.length > 0) {
    const { mod, fnName, original } = patches.pop();
    mod[fnName] = original;
  }
}

/**
 * The model-selector seam the report still calls `api.model_select`.
 *
 * It resolves the PINNED model instead of asking the repository for "whichever
 * model is active", and that already decides which model the pass runs: the
 * engine loads its model from the persisted `recommendation_query.scoring_model_id`
 * (Decision 11). Keeping it a seam preserves the phase table's shape — one
 * statement under the same label — so a pinned run stays comparable with the
 * recorded baseline while the WHERE clause changes. A pin matches ACTIVE rows
 * only, so it is a selector and never an activation switch.
 */
const modelSelector = {
  select: (client, pin) => modelPin.resolvePinnedModel(client, pin),
};

function installPatches() {
  // API-side phases (repository.js is the API's only SQL owner).
  phase(modelSelector, 'select', 'api.model_select');
  phase(repository, 'createRecommendationQuery', 'api.profile_query_insert');
  phase(repository, 'readRecommendationResult', 'api.read_back');
  // Engine phases (orchestrator + stage barrels, all namespace-called).
  phase(snapshotModule, 'runRecommendationSnapshot', 'engine.snapshot');
  phase(run, 'runRecommendation', 'engine.pass');
  phase(queryStage, 'loadQueryInput', 'engine.load_query');
  phase(loaders, 'loadScoringModel', 'engine.load_scoring_model');
  phase(loaders, 'loadCandidates', 'engine.load_candidates');
  phase(candidates, 'selectCandidatePool', 'engine.select_pool');
  phase(offers, 'selectOfferPrices', 'engine.select_offer_prices');
  phase(loaders, 'loadFilteringContext', 'engine.load_filtering_context');
  phase(filtering, 'filterCandidates', 'engine.filter');
  phase(loaders, 'loadComponentAssessments', 'engine.load_assessments');
  phase(scoring, 'computeCandidateScores', 'engine.score_candidates');
  phase(retention, 'retainTopKPerRole', 'engine.retention');
  phase(retention, 'computeBudgetFloor', 'engine.budget_floor');
  phase(assembly, 'assembleBuildsForRecommendation', 'engine.assemble');
  phase(scoring, 'computeBuildScores', 'engine.score_builds');
  phase(scoring, 'computeBuildScoreContributions', 'engine.score_contributions');
  phase(ranking, 'rankBuilds', 'engine.rank');
  phase(ranking, 'selectDiverseTop', 'engine.select_diverse');
  phase(explanation, 'explainSelection', 'engine.explain');
  phase(commitModule, 'runRecommendationCommit', 'engine.commit');
}

// __AGGREGATE__

const PHASE_ORDER = [
  'api.model_select',
  'api.profile_query_insert',
  'engine.snapshot',
  'engine.pass',
  'engine.load_query',
  'engine.load_scoring_model',
  'engine.load_candidates',
  'engine.select_pool',
  'engine.select_offer_prices',
  'engine.load_filtering_context',
  'engine.filter',
  'engine.load_assessments',
  'engine.score_candidates',
  'engine.retention',
  'engine.budget_floor',
  'engine.assemble',
  'engine.score_builds',
  'engine.score_contributions',
  'engine.rank',
  'engine.select_diverse',
  'engine.explain',
  'engine.commit',
  'api.read_back',
];

function round2(value) {
  return Math.round(value * 100) / 100;
}

function aggregate() {
  const perPhase = {};
  const overlaps = {};
  for (const label of PHASE_ORDER) {
    perPhase[label] = { phase: label, wall_ms: 0, stmt_inclusive: 0, stmt_inclusive_ms: 0, stmt_exclusive: 0, stmt_exclusive_ms: 0 };
  }
  let totalMs = 0;
  for (const statement of recorder.statements) {
    totalMs += statement.duration_ms;
    const top = statement.phases[statement.phases.length - 1] || null;
    for (const label of statement.phases) {
      if (!perPhase[label]) continue;
      perPhase[label].stmt_inclusive += 1;
      perPhase[label].stmt_inclusive_ms += statement.duration_ms;
    }
    if (top && perPhase[top]) {
      perPhase[top].stmt_exclusive += 1;
      perPhase[top].stmt_exclusive_ms += statement.duration_ms;
    }
    // Overlaps: every ancestor/descendant pair the statement sits under.
    for (let a = 0; a < statement.phases.length; a += 1) {
      for (let b = a + 1; b < statement.phases.length; b += 1) {
        const key = statement.phases[a] + ' -> ' + statement.phases[b];
        overlaps[key] = (overlaps[key] || 0) + 1;
      }
    }
  }
  for (const label of PHASE_ORDER) {
    perPhase[label].wall_ms = round2(recorder.phaseWall[label] || 0);
    perPhase[label].stmt_inclusive_ms = round2(perPhase[label].stmt_inclusive_ms);
    perPhase[label].stmt_exclusive_ms = round2(perPhase[label].stmt_exclusive_ms);
  }
  return {
    total: {
      statements: recorder.statements.length,
      statement_ms: round2(totalMs),
      phase_wall_sum_ms: round2(PHASE_ORDER.reduce((sum, l) => sum + (recorder.phaseWall[l] || 0), 0)),
    },
    per_phase: perPhase,
    overlaps: overlaps,
  };
}

// __MAIN__

async function cleanup(client, ids) {
  if (!ids.queryId) return;
  // The committed swap first: it references the result and the derived candidate
  // (023). No-op on a database below 023.
  await passRows.deleteSwaps(client, ids.queryId);
  await client.query('DELETE FROM build_rejection WHERE recommendation_query_id = $1::uuid', [ids.queryId]);
  await client.query('DELETE FROM recommendation_result WHERE recommendation_query_id = $1::uuid', [ids.queryId]);
  await client.query(
    'DELETE FROM build_component WHERE build_candidate_id IN'
    + ' (SELECT id FROM build_candidate WHERE recommendation_query_id = $1::uuid)',
    [ids.queryId]
  );
  await client.query('DELETE FROM build_candidate WHERE recommendation_query_id = $1::uuid', [ids.queryId]);
  if (ids.profileId) {
    await client.query('DELETE FROM recommendation_query WHERE id = $1::uuid AND recommendation_profile_id = $2::uuid', [ids.queryId, ids.profileId]);
    await client.query('DELETE FROM recommendation_profile WHERE id = $1::uuid', [ids.profileId]);
  } else {
    await client.query('DELETE FROM recommendation_query WHERE id = $1::uuid', [ids.queryId]);
  }
}

async function main() {
  const args = parseArgs(process.argv);
  const client = new Client(Object.assign(getWriteTestDbUrl(), {
    statement_timeout: 10000,
    application_name: 'morocco-pc-measure-phases',
  }));
  const ids = { queryId: null, profileId: null };
  const runStarted = process.hrtime.bigint();
  let exitCode = 0;
  try {
    await client.connect();
    instrumentClient(client);
    // One preflight so a dead branch fails with a named message.
    const probe = await client.query('SELECT 1 AS ok');
    if (probe.rows.length !== 1) throw new Error('TEST branch preflight SELECT 1 returned no rows');

    installPatches();
    // The API POST flow, minus HTTP: same repository, same engine barrel options,
    // one dedicated client for the whole request.
    // resolvePinnedModel throws — naming the active models — on every failure
    // mode, so there is no null case to handle here.
    const model = await modelSelector.select(client, args.modelPin);
    const created = await repository.createRecommendationQuery(client, {
      scoringModelId: model.id,
      budgetAmount: args.budget,
      currency: 'MAD',
      useCase: args.useCase,
      resolution: undefined,
      priority: undefined,
    });
    ids.queryId = created.queryId;
    ids.profileId = created.profileId;

    // Decision 46: this harness is not a deploy, but it still writes real rows,
    // so it names ITSELF as the engine version rather than claiming a deploy's
    // identity or leaving the column NULL with no way to tell which tool wrote
    // it. Without this, `recommendation_result.engine_version` reads NULL for
    // every row this script creates and the provenance is unrecoverable.
    const runResult = await require('../apps/api/src/engine')
      .runFullRun(client, created.queryId, MEASUREMENT_ENGINE_VERSION);
    const snapshot = await repository.readRecommendationResult(client, created.queryId);
    const wallMs = Number(process.hrtime.bigint() - runStarted) / 1e6;

    const report = {
      target: 'TEST_DATABASE_URL (host hidden)',
      // Which model was measured, and what was ASKED for: a pin is a selector, so
      // the numbers are only comparable with a run pinned the same way.
      scoring_model: { pin: modelPin.formatModelPin(model), requested: args.modelPin, id: model.id },
      input: { budget: args.budget, currency: 'MAD', use_case: args.useCase },
      outcome: {
        // R-53: legacy results carry `builds`; full-search results carry
        // `search.emitted_builds` (same assembled-build count).
        builds: resultBuildCount(runResult),
        budget_floor: runResult.budget_floor,
        read_back_found: snapshot.found,
        read_back_rows: snapshot.found ? snapshot.rows.length : 0,
      },
      wall_ms: round2(wallMs),
      aggregate: aggregate(),
      statements: recorder.statements,
    };
    console.log(JSON.stringify(report, null, 2));
  } catch (error) {
    exitCode = 1;
    console.error('MEASUREMENT FAILED: ' + (error && error.code ? error.code + ' ' : '') + error.message);
  } finally {
    restorePatches();
    try {
      if (ids.queryId) {
        await cleanup(client, ids);
        const residue = await client.query(
          'SELECT count(*)::int AS n FROM recommendation_query WHERE id = $1::uuid',
          [ids.queryId]
        );
        if (Number(residue.rows[0].n) !== 0) {
          throw new Error('cleanup did not remove the query row');
        }
      }
    } catch (cleanupError) {
      exitCode = 1;
      console.error('CLEANUP FAILED: ' + cleanupError.message);
    } finally {
      try { await client.end(); } catch (_endError) { /* already closed */ }
    }
  }
  process.exit(exitCode);
}

// Exported so the DB-free contract tests (scripts/lib/measure-phases-cli.test.js)
// can check the CLI contract and the scoring-model pin without a database. The
// guard is what makes that safe: `require()` must never run a real pass.
module.exports = { parseArgs };

if (require.main === module) {
  // parseArgs and getWriteTestDbUrl both throw BEFORE main's try block, so a
  // rejected promise is how a usage error or a guard refusal reaches the user.
  // Print the message alone: an unhandled rejection buries the --help usage
  // under a Node stack trace.
  main().catch((error) => {
    console.error(error && error.message ? error.message : String(error));
    process.exit(1);
  });
}
