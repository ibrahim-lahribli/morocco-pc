'use strict';

/**
 * scripts/generate-presets.js - the preset ribbon generator (Platform P1
 * Sprint 6 / Decision 48).
 *
 * WHAT IT DOES. For each (use case x budget in the ribbon) it makes sure a
 * preset exists AT THE CURRENT CATALOG VERSION: if the key already has one, it
 * skips it; otherwise it runs ONE ordinary engine pass through the API's own
 * write path (`createRecommendationQuery` + `runFullRun`) and records the
 * resulting pass id in `recommendation_preset`. The endpoint then serves the
 * ribbon as landing pages, which is why the id it hands a client is a real
 * recommendation id that GET /v1/recommendations/{id} answers.
 *
 * A PASS THAT ASSEMBLED NOTHING IS NOT A PRESET (R-26). Two keys at 6 000 MAD
 * committed a pass whose every build was rejected, so the preset pointed at a
 * recommendation that answers `builds: []` - a landing page with nothing on it.
 * A pass is recorded only when it carries at least one `build_candidate` row;
 * otherwise it is deleted in FK order and the key is reported as `empty-pool`,
 * exactly like a pass that never assembled at all.
 *
 * WHY IT REUSES THE API'S WRITER FOR THE PASS. One writer for
 * `recommendation_query` is what keeps a generated pass indistinguishable from a
 * POSTed one - same profile/query pair, same commit path, same pass facts. The
 * script therefore imports `apps/api/src/repository.js` for the pass writes and
 * `apps/api/src/engine.js` (the API's only engine boundary), exactly as
 * `measure-api-pass-phases.js` does. The `recommendation_preset` writes are the
 * CLI's own and live in `scripts/lib/preset-store.js` (R-46).
 *
 * IDEMPOTENCY IS TWO-LAYERED, deliberately. `findPresetQueryId` is the SKIP: a
 * key that already has a preset at this catalog version runs no pass at all, so
 * a second `--commit` writes nothing. Underneath that, the table's primary key
 * plus `upsertPreset`'s ON CONFLICT make a duplicate row unrepresentable even if
 * a caller bypassed the skip. Re-running is therefore safe and cheap: the second
 * run reports every key as kept.
 *
 * RETENTION (Decision 48). A family - one (use case, currency, budget) - holds
 * ONE catalog version at a time. When a price update moves the catalog version, a
 * commit run inserts the new rows and PRUNES the family's superseded ones,
 * deleting their passes in FK order. The alternative (keep every version
 * forever) would grow the table with each price update and leave rows no request
 * can reach, because the endpoint only ever serves the current version.
 *
 * OPERATIONAL NOTE, and the reason `--cleanup` exists: a generated pass is a
 * `recommendation_query` row like any other, and the golden harness
 * (`npm run eval:scenarios`) REFUSES to run while any query row lacks its own
 * profile marker - it never deletes rows it does not own. So after a `--commit`
 * that harness stays blocked until the generated passes are removed:
 *
 *     node scripts/generate-presets.js --cleanup-every-preset-across-all-catalog-versions    # every preset + its pass
 *     node scripts/generate-presets.js --cleanup=<sha>  # just one catalog version
 *
 * A BARE `--cleanup` is refused (exit 2), and so is the short `--cleanup=all`
 * that briefly replaced it. The first used to mean "every preset", and the scope
 * it built was `{}` - every predicate NULL, so the DELETE matched the whole
 * table. The mode survives; the implicit AND the easy-to-type full-wipe forms
 * do not. The full wipe is now the long, deliberate flag above.
 *
 * The script prints that reminder itself at the end of a commit run, so the
 * consequence is stated where it happens rather than only in a document.
 *
 * Usage: node scripts/generate-presets.js [--budget-from=N] [--budget-to=N]
 *          [--step=N] [--use-case=U]... [--currency=CCC]
 *          [--model=<name@version>] [--dry-run|--commit|--cleanup=<version>|--cleanup-every-preset-across-all-catalog-versions]
 *          [--target-env=<NAME> [--restore-point=<id>]] [--help]
 *
 * `--dry-run` is the DEFAULT: the ribbon is printed and nothing is written. The
 * `=<value>` form is mandatory for a valued flag (the parser matches prefixes),
 * and `--help` is a preflight that prints the usage text and exits 2 before any
 * flag is read or the database is touched. Exit codes: 2 for a usage problem
 * (including `--help`, an unknown flag and an out-of-vocabulary value), 1 when
 * the run itself fails - the same split `run-migrations.js` uses. `--dry-run`
 * and `--commit` are mutually exclusive rather than last-wins, so a command
 * line carrying both can never be read as a committed ribbon.
 *
 * Every write goes through `getWriteTestDbUrl()` (packages/database-guard/src/index.js), which
 * refuses to run against the shared database - the branch is the DEFAULT target a
 * pass may be written to. `--target-env=<NAME>` is the one way to write somewhere
 * else, and it exists because a release environment's presets cannot be copied
 * from the TEST branch: a preset row is keyed by catalog version, and the branch
 * and the release database carry different ones (R-24). The gate is a DIGEST
 * comparison, not a name check - a second variable name pointing at the shared
 * database is refused - and a `--commit`/`--cleanup` against a named target needs
 * `--restore-point=<id>`, the same rule `apply-api-role.js` applies.
 * The audit line prints that restore point beside the digest, so a release write
 * is traceable from the run's own output rather than from a document.
 * The scoring model is a PIN (`--model=` /
 * `SCORING_MODEL_PIN`), never "whichever is active": a pin selects among active
 * models and can never activate one, and a comparison harness that silently
 * measured a different model than it recorded would be worse than no harness.
 */

const { Client } = require('pg');

const { CONNECTION_TIMEOUT_MILLIS, resolveTestDbUrl } = require('../packages/database-guard/src');
const { applyLogTarget, isValidRestorePointId } = require('./lib/migrations');
const modelPin = require('./lib/model-pin');
const passRows = require('./lib/pass-rows');
const presetStore = require('./lib/preset-store');

const repository = require('../apps/api/src/repository');
const engine = require('../apps/api/src/engine');
const meta = require('../apps/api/src/meta');

/** The ribbon the plan specifies: 6k-40k in 2k steps, over the model's use cases. */
const DEFAULT_BUDGET_FROM = 6000;
const DEFAULT_BUDGET_TO = 40000;
const DEFAULT_STEP = 2000;
const DEFAULT_CURRENCY = 'MAD';

/**
 * The long, explicit flag that asks a cleanup run for EVERY preset.
 *
 * Deliberately hard to type. The short `--cleanup=all` this replaced was one
 * keystroke away from an accidental full-table delete, which is the same defect
 * the bare `--cleanup` had in a different spelling. A catalog version is a hex
 * digest, so this flag can never be confused with one.
 */
const CLEANUP_ALL_FLAG = '--cleanup-every-preset-across-all-catalog-versions';

/**
 * The internal sentinel the explicit flag sets.
 *
 * Never accepted as a `--cleanup=` value: the value path refuses this string and
 * the retired `all` explicitly, so the ONLY way to reach a full wipe is the long
 * flag above.
 */
const CLEANUP_SCOPE_ALL = '<every-preset-across-all-catalog-versions>';

/**
 * The DELETE scope for a cleanup run. ALWAYS stated, never empty by omission.
 *
 * This is the second line of defence, and it is deliberately not redundant with
 * parseArgs: parseArgs refuses the bare flag, but a future caller (a test, a
 * script) could still hand this function a null. An unrepresentable scope must
 * throw HERE too, so that no refactor can quietly restore the whole-table delete.
 *
 * @param {string|null} cleanupVersion the parsed `--cleanup=` value
 * @returns {object} the `deletePresets` scope
 * @throws {UsageError} when no scope was stated - the same usage semantics the
 *   CLI reports (exit 2), so a direct caller cannot be told "the run failed"
 *   when what it did was ask for something unrepresentable
 */
function cleanupScope(cleanupVersion) {
  if (cleanupVersion === CLEANUP_SCOPE_ALL) return {};
  if (typeof cleanupVersion === 'string' && cleanupVersion.trim() !== '') {
    return { catalogVersion: cleanupVersion };
  }
  throw new UsageError('cleanup scope is unrepresentable: a cleanup run must name a catalog version'
    + ' or pass ' + CLEANUP_ALL_FLAG + ' explicitly');
}

/**
 * The deploy identity recorded on each generated result row (Decision 46).
 *
 * A caller-supplied string, never an engine constant: whoever knows which
 * artifact produced the rows should say so, and a production run passes
 * `ENGINE_VERSION`. The default names the generator, so a row it wrote is
 * attributable even when nobody set the variable.
 */
const ENGINE_VERSION = process.env.ENGINE_VERSION || 'generate-presets';

const USAGE = [
  'usage: node scripts/generate-presets.js [--budget-from=N] [--budget-to=N] [--step=N]',
  '         [--use-case=U]... [--currency=CCC] [--model=<name@version>]',
  '         [--dry-run|--commit|--cleanup=<catalog-version>|' + CLEANUP_ALL_FLAG + ']',
  '         [--target-env=<NAME> [--restore-point=<id>]] [--help]',
  'Environment: SCORING_MODEL_PIN (overridden by --model=<name@version>; else the default seed-minimal-v1@1.0.0).',
  'Default is --dry-run: nothing is written. Without --target-env, writes go to TEST_DATABASE_URL only.',
  'A named target must not digest to the shared database, and --commit/--cleanup against it needs --restore-point=<id>.',
].join('\n');

/**
 * A bad COMMAND LINE, as opposed to a failed run.
 *
 * The distinction earns its own class because the exit code is part of the
 * interface: this repo's CLIs treat a usage problem as exit 2
 * (`run-migrations.js`, `check-offer-freshness.js`), and a caller scripting the
 * generator has to be able to tell "you asked for something impossible" from
 * "the run failed" - the first is fixed by editing the invocation, the second
 * by looking at the database. `--help` is a usage outcome too: it prints the
 * usage text and exits before anything is read.
 */
class UsageError extends Error {}

function fail(message) {
  throw new UsageError(message);
}

/**
 * Variable names the two default paths already own.
 *
 * `DATABASE_URL` is the shared database (never a preset target), and
 * `TEST_DATABASE_URL` is what the no-flag path guards. Refusing both by name
 * keeps ONE meaning per invocation: either the branch guard ran, or an explicit
 * target did.
 */
const RESERVED_TARGET_ENVS = new Set(['DATABASE_URL', 'TEST_DATABASE_URL']);

/**
 * `--target-env` value: a VARIABLE NAME, never a URL.
 *
 * Same rule as `apply-api-role.js`, for the same reason: a URL on the command
 * line lands in shell history and in `ps`, and a connection string carries a
 * password. The variable is shape-checked here so a typo fails before anything
 * is read or dialled.
 *
 * @param {string} raw the value after `--target-env=`
 * @returns {string} the variable name
 * @throws {UsageError} on a non-name, a reserved name, or an empty value
 */
function parseTargetEnvName(raw) {
  const name = typeof raw === 'string' ? raw.trim() : '';
  if (!/^[A-Z][A-Z0-9_]*$/.test(name)) {
    fail('--target-env expects an environment variable NAME matching ^[A-Z][A-Z0-9_]*$'
      + ' (received: ' + JSON.stringify(raw) + '); pass a URL through the variable, never on the command line');
  }
  if (RESERVED_TARGET_ENVS.has(name)) {
    fail('--target-env=' + name + ' is reserved: omit --target-env for the TEST branch,'
      + ' and never target the shared DATABASE_URL');
  }
  return name;
}

/**
 * Parse the command line. `env` is injected (the db-url.js / model-pin.js
 * convention) so the pin precedence is testable without the real environment.
 *
 * @param {string[]} argv
 * @param {object} [env]
 * @returns {{mode: string, cleanupVersion: string|null, budgetFrom: number,
 *   budgetTo: number, step: number, useCases: string[], currency: string,
 *   modelPin: string}}
 * @throws {Error} on `--help` (usage text, no database), an unknown or malformed
 *   flag, an inverted or zero-step ribbon, or a malformed pin
 */
function parseArgs(argv, env = process.env) {
  if (argv.includes('--help')) {
    fail(USAGE);
  }

  const args = {
    mode: 'dry-run',
    cleanupVersion: null,
    targetEnv: null,
    restorePoint: null,
    budgetFrom: DEFAULT_BUDGET_FROM,
    budgetTo: DEFAULT_BUDGET_TO,
    step: DEFAULT_STEP,
    useCases: [],
    currency: DEFAULT_CURRENCY,
  };

  // Modes are mutually exclusive rather than last-wins: a command line carrying
  // two of them is a mistake, and silently honouring the later one could turn an
  // intended --dry-run into a committed ribbon.
  const setMode = (mode) => {
    if (args.modeSet && args.mode !== mode) {
      fail('--dry-run, --commit and --cleanup are mutually exclusive');
    }
    args.mode = mode;
    args.modeSet = true;
  };

  // A cleanup SCOPE is a destructive selector in its own right. Both
  // `--cleanup=<version>` and the long full-wipe flag set mode 'cleanup', so
  // setMode alone cannot see two of them: the later selector would silently win
  // and could turn a scoped delete into a full wipe (or the reverse). Track the
  // selector explicitly and refuse a second one, in either order.
  let cleanupScopeSet = false;
  const setCleanupScope = (scope) => {
    if (cleanupScopeSet) {
      fail('cleanup scope selectors are mutually exclusive: supply exactly one of'
        + ' --cleanup=<catalog-version> or ' + CLEANUP_ALL_FLAG + '.'
        + ' A repeated selector is refused as well.');
    }
    setMode('cleanup');
    args.cleanupVersion = scope;
    cleanupScopeSet = true;
  };

  const number = (name, raw) => {
    const value = Number(raw);
    if (!Number.isFinite(value) || value <= 0) {
      fail('--' + name + ' must be a positive finite number');
    }
    return value;
  };

  for (let i = 2; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dry-run') {
      setMode('dry-run');
    } else if (arg === '--commit') {
      setMode('commit');
    } else if (arg === CLEANUP_ALL_FLAG) {
      // The ONLY full wipe: long, explicit and hard to type by accident.
      setCleanupScope(CLEANUP_SCOPE_ALL);
    } else if (arg === '--cleanup') {
      // A bare --cleanup used to mean "every preset", and it built the EMPTY
      // scope that made DELETE_PRESETS_SQL match the whole table. The MODE is
      // still supported - R-24's remediation and the AGENTS section 6 rule both
      // tell an operator to use it - but only when the scope is STATED. One word
      // must never be enough to delete a shelf.
      fail('--cleanup needs a scope: --cleanup=<catalog-version> for one version,'
        + ' or ' + CLEANUP_ALL_FLAG + ' for every preset.'
        + ' The bare form is refused because it deletes the whole table.');
    } else if (arg.startsWith('--cleanup=')) {
      const value = arg.slice('--cleanup='.length);
      if (value.length === 0) {
        fail('--cleanup= needs a catalog version, or ' + CLEANUP_ALL_FLAG + ' for every preset');
      }
      if (value === 'all' || value === CLEANUP_SCOPE_ALL) {
        // The short form this change retires. Reading `all` as a catalog version
        // would delete nothing (no such version), but it would also report a
        // successful cleanup - so it is refused by name instead.
        fail('--cleanup=' + value + ' is refused: the full wipe is spelled ' + CLEANUP_ALL_FLAG
          + ', and --cleanup=<catalog-version> scopes the delete to one version.');
      }
      setCleanupScope(value);
    } else if (arg.startsWith('--budget-from=')) {
      args.budgetFrom = number('budget-from', arg.slice('--budget-from='.length));
    } else if (arg.startsWith('--budget-to=')) {
      args.budgetTo = number('budget-to', arg.slice('--budget-to='.length));
    } else if (arg.startsWith('--step=')) {
      args.step = number('step', arg.slice('--step='.length));
    } else if (arg.startsWith('--use-case=')) {
      const value = arg.slice('--use-case='.length);
      if (value.length === 0) {
        fail('--use-case= needs a use case');
      }
      args.useCases.push(value);
    } else if (arg.startsWith('--currency=')) {
      args.currency = arg.slice('--currency='.length);
    } else if (arg.startsWith('--target-env=')) {
      args.targetEnv = parseTargetEnvName(arg.slice('--target-env='.length));
    } else if (arg.startsWith('--restore-point=')) {
      args.restorePoint = arg.slice('--restore-point='.length);
    } else if (arg.startsWith(modelPin.MODEL_FLAG)) {
      // Read by modelPinValue below; matched here so the flag is not "unknown".
      // `--model=` with an empty value is a mistake the pin reader refuses.
      continue;
    } else {
      fail('unknown argument: ' + arg);
    }
  }

  if (args.budgetTo < args.budgetFrom) {
    fail('--budget-to must be at or above --budget-from');
  }
  if (args.mode === 'cleanup') {
    // cleanup takes no ribbon - it is a maintenance mode, not a generation run -
    // so the use cases collected above are dropped rather than silently scoping
    // a delete that its own scope flag (`--cleanup=<version>`) already defines.
    args.useCases = [];
  }
  // A write against a named target needs a restore point, exactly as
  // apply-api-role.js requires one: the flag names a database this checkout does
  // not own, and a restore point nobody named is not a rollback plan. A dry run
  // writes nothing, so it needs none.
  if (args.targetEnv !== null && args.mode !== 'dry-run' && !isValidRestorePointId(args.restorePoint)) {
    fail('--' + args.mode + ' against --target-env=' + args.targetEnv
      + ' needs --restore-point=<id> matching ^[A-Za-z0-9_-]{8,}$ (received: '
      + JSON.stringify(args.restorePoint) + '). A placeholder fails that shape on purpose.');
  }

  // Flag beats environment beats the legacy default; a blank flag does NOT shadow
  // the next level down (model-pin.js modelPinValue).
  args.modelPin = modelPin.modelPinValue(modelPin.readModelPinFlag(argv), env);
  // Malformed pins fail BEFORE the connection is opened, and they are the USER'S
  // mistake rather than the database's - so the shared reader's error (a plain
  // Error, since it is also a library) is re-raised as a usage error here. That
  // keeps the exit-code rule true end to end: 2 means fix the invocation.
  try {
    modelPin.parseModelPin(args.modelPin);
  } catch (error) {
    fail(error && error.message ? error.message : String(error));
  }
  return args;
}

/** The ribbon's budgets, inclusive of both ends, as a deterministic ascending list. */
function budgetRibbon(from, to, step) {
  const budgets = [];
  // Integer cents-free arithmetic is not needed: the API's budgets are whole MAD
  // amounts, and the loop is bounded by the plan's own ribbon.
  for (let budget = from; budget <= to; budget += step) {
    budgets.push(budget);
  }
  return budgets;
}

/**
 * Delete the passes a set of preset rows pointed at, in FK order.
 *
 * Order is not stylistic: `build_component` references `build_candidate`,
 * `recommendation_result` references both the query and the candidate, and all
 * of them are ON DELETE NO ACTION, so a wrong order raises a constraint
 * violation and leaves the rows behind. `build_rejection` and
 * `recommendation_preset` rows cascade from the query and need no statement of
 * their own (the preset rows are already gone by the time this runs).
 *
 * The profile is captured BEFORE the queries are deleted (its id lives on the
 * query row) and removed only when nothing else references it, so this can never
 * take a profile that another pass still points at.
 *
 * @param {object} client a single dedicated connection
 * @param {string[]} queryIds the passes to remove
 * @returns {Promise<{queries: number, profiles: number, results: number, components: number}>}
 */
async function deletePasses(client, queryIds) {
  if (queryIds.length === 0) {
    return { queries: 0, profiles: 0, results: 0, components: 0 };
  }
  await client.query('BEGIN');
  try {
    // A superseded pass may be swapped (the API can commit against any served
    // build), and the swap points at both the result and the derived candidate,
    // so it is removed first. No-op on a database below 023.
    await passRows.deleteSwaps(client, queryIds);
    await client.query(
      'DELETE FROM build_rejection WHERE recommendation_query_id = ANY($1::uuid[])',
      [queryIds]
    );
    const results = await client.query(
      'DELETE FROM recommendation_result WHERE recommendation_query_id = ANY($1::uuid[])',
      [queryIds]
    );
    const components = await client.query(
      'DELETE FROM build_component WHERE build_candidate_id IN ('
      + ' SELECT id FROM build_candidate WHERE recommendation_query_id = ANY($1::uuid[]))',
      [queryIds]
    );
    await client.query(
      'DELETE FROM build_candidate WHERE recommendation_query_id = ANY($1::uuid[])',
      [queryIds]
    );
    const profileIds = (await client.query(
      'SELECT DISTINCT recommendation_profile_id AS id FROM recommendation_query'
      + ' WHERE id = ANY($1::uuid[]) AND recommendation_profile_id IS NOT NULL',
      [queryIds]
    )).rows.map((row) => row.id);
    const queries = await client.query(
      'DELETE FROM recommendation_query WHERE id = ANY($1::uuid[])',
      [queryIds]
    );
    let profiles = { rowCount: 0 };
    if (profileIds.length > 0) {
      profiles = await client.query(
        'DELETE FROM recommendation_profile WHERE id = ANY($1::uuid[])'
        + ' AND NOT EXISTS (SELECT 1 FROM recommendation_query q'
        + '                  WHERE q.recommendation_profile_id = recommendation_profile.id)',
        [profileIds]
      );
    }
    await client.query('COMMIT');
    return {
      queries: queries.rowCount,
      profiles: profiles.rowCount || 0,
      results: results.rowCount,
      components: components.rowCount,
    };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  }
}

/** One key's state: the pass it already has, or null. */
async function inspectKey(db, key, collaborators = {}) {
  const presets = collaborators.presetStore || presetStore;
  return presets.findPresetQueryId(db, key);
}

/**
 * Make sure the ribbon HAS this key at this catalog version.
 *
 * The SKIP lives here, and it is the reason a second `--commit` writes nothing:
 * a key that already has a preset at the current version runs NO pass at all.
 * It is a separate function from the write so the branch suite can drive the
 * SAME decision the CLI does - a test that re-implemented the skip could agree
 * with itself while the script behaved differently.
 *
 * The two layers of idempotency are deliberately visible from here:
 * `findPresetQueryId` decides whether to run a pass at all, and behind it the
 * table's primary key + `upsertPreset`'s ON CONFLICT make a duplicate ROW
 * unrepresentable even if this check were bypassed.
 *
 * @param {object} client a single dedicated connection
 * @param {object} key { scoringModelId, useCase, currency, catalogVersion, budgetAmount }
 * @param {object} [collaborators] overrides for tests (see `generateOne`)
 * @returns {Promise<{status: 'kept'|'created'|'empty-pool'|'over-limit', queryId: string|null}>}
 */
async function ensureKey(client, key, collaborators = {}) {
  const existing = await inspectKey(client, key, collaborators);
  if (existing !== null) {
    return { status: 'kept', queryId: existing };
  }
  return generateOne(client, key, collaborators);
}

/**
 * Run one pass for a key and record the preset.
 *
 * TWO ways a pass can produce no landing page, and they are the SAME answer:
 * `EMPTY_CANDIDATE_POOL` (the read stage found nothing to assemble, thrown
 * BEFORE the pass writes its own facts) and a COMMITTED pass that ended with
 * zero `build_candidate` rows, because every assembled build was rejected - the
 * shape R-26 measured at 6 000 MAD. The second used to be recorded, which is how
 * the ribbon advertised pages that answer `builds: []`. Both are reported as
 * `empty-pool` and leave no residue and no preset, so the endpoint only ever
 * names a pass a visitor can actually look at.
 *
 * `collaborators` exists so the DB-free suite can drive THIS branch with fakes -
 * the same reason `ensureKey` and `inspectKey` are separate functions: a test
 * that re-implemented the rule could agree with itself while the script
 * disagreed.
 *
 * `SEARCH_LIMIT_EXCEEDED` (Change 1 v2 / R-52, R-53): the engine fails closed
 * before committing facts, so the pair `createRecommendationQuery` inserted is
 * the only residue. We try to discard exactly that pair in one transaction
 * (`discardRecommendationQuery`), never a broader pass delete, because other
 * passes and any existing preset for this budget must be left alone. A cleanup
 * failure is reported with BOTH ids (the deployed API role can lack DELETE),
 * no preset is written, and the key is returned as `over-limit` so `main` can
 * report the use case and budget and exit non-zero.
 *
 * @param {object} client a single dedicated connection
 * @param {object} key { scoringModelId, useCase, currency, catalogVersion, budgetAmount }
 * @param {object} [collaborators] {repository, presetStore, engine, deletePasses}
 *        overrides for tests
 * @returns {Promise<{status: 'created'|'empty-pool'|'over-limit', queryId: string|null,
 *   useCase?: string, budgetAmount?: number, currency?: string,
 *   failedQueryId?: string, profileId?: string, cleanupError?: string|null}>}
 */
async function generateOne(client, key, collaborators = {}) {
  const repo = collaborators.repository || repository;
  const presets = collaborators.presetStore || presetStore;
  const run = collaborators.engine || engine;
  const removePasses = collaborators.deletePasses || deletePasses;
  const created = await repo.createRecommendationQuery(client, {
    scoringModelId: key.scoringModelId,
    budgetAmount: key.budgetAmount,
    currency: key.currency,
    useCase: key.useCase,
    catalogVersion: key.catalogVersion,
  });
  try {
    await run.runFullRun(client, created.queryId, ENGINE_VERSION);
  } catch (error) {
    if (error && error.code === 'EMPTY_CANDIDATE_POOL') {
      await removePasses(client, [created.queryId]);
      return { status: 'empty-pool', queryId: null };
    }
    if (error && error.code === 'SEARCH_LIMIT_EXCEEDED') {
      let cleanupError = null;
      try {
        await repo.discardRecommendationQuery(client, {
          profileId: created.profileId,
          queryId: created.queryId,
        });
      } catch (discardError) {
        cleanupError = discardError && discardError.message
          ? discardError.message
          : String(discardError);
      }
      return {
        status: 'over-limit',
        queryId: null,
        useCase: key.useCase,
        budgetAmount: key.budgetAmount,
        currency: key.currency,
        failedQueryId: created.queryId,
        profileId: created.profileId,
        cleanupError,
      };
    }
    throw error;
  }
  // A committed pass with no builds is not a landing page (R-26): the endpoint
  // would serve a recommendation whose `builds` is the empty array.
  if (await presets.countBuildCandidates(client, created.queryId) === 0) {
    await removePasses(client, [created.queryId]);
    return { status: 'empty-pool', queryId: null };
  }
  await presets.upsertPreset(client, {
    useCase: key.useCase,
    currency: key.currency,
    catalogVersion: key.catalogVersion,
    budgetAmount: key.budgetAmount,
    queryId: created.queryId,
  });
  return { status: 'created', queryId: created.queryId };
}

/**
 * Human-readable report for an over-limit key (R-53): names the failing use
 * case and budget, and both ids when the best-effort cleanup failed.
 *
 * @param {object} outcome the `over-limit` outcome from `generateOne`
 * @returns {string} one or two lines
 */
function overLimitReport(outcome) {
  const lines = ['OVER-LIMIT: ' + outcome.useCase + ' ' + outcome.budgetAmount
    + ' ' + outcome.currency + ' exceeded the search limit; no preset recorded'];
  if (outcome.cleanupError) {
    lines.push('  could not remove the over-limit query/profile pair: ' + outcome.cleanupError
      + ' (query id ' + outcome.failedQueryId + ', profile id ' + outcome.profileId + ')');
  }
  return lines.join('\n');
}

/**
 * Resolve the run's fixed inputs: the pinned model, the catalog version of THIS
 * moment, and the use cases to generate for.
 *
 * The use-case list is the ACTIVE model's vocabulary unless flags narrow it
 * (Decision 37), and an explicit use case outside that vocabulary is refused
 * rather than skipped: a ribbon that silently generated fewer pages than asked
 * for would look like a successful run.
 */
async function resolveRun(db, args) {
  const model = await modelPin.resolvePinnedModel(db, args.modelPin);
  const vocabulary = engine.useCaseVocabulary(model.configuration);
  if (vocabulary === null) {
    fail('the pinned model declares no use-case vocabulary - nothing to generate');
  }
  const useCases = args.useCases.length > 0 ? args.useCases : meta.useCaseValues(vocabulary);
  for (const useCase of useCases) {
    if (!meta.isAllowedUseCase(useCase, vocabulary)) {
      fail('--use-case=' + useCase + ' is not one of: ' + meta.useCaseValues(vocabulary).join(', '));
    }
  }
  if (!meta.isAllowedCurrency(args.currency)) {
    fail('--currency=' + args.currency + ' is not one of: '
      + meta.CURRENCIES.map((entry) => entry.value).join(', '));
  }
  // The catalog version is a hard precondition for BOTH modes: it keys every row
  // this run writes and every row a subsequent run compares against. A digest
  // that cannot be computed is a refusal here, never a run under an unknown
  // version.
  const catalogVersion = await engine.catalogVersion(db);
  return { model, useCases, catalogVersion };
}

/**
 * Resolve the connection this run may write to.
 *
 * Two shapes, and the asymmetry is deliberate. WITHOUT `--target-env` the run
 * goes through `resolveTestDbUrl()`, the branch guard every write-capable test in
 * this repo uses: `TEST_DATABASE_URL`, provably not the shared HOST. WITH it, the
 * guard is a DIGEST comparison against `DATABASE_URL` plus a restore point for any
 * write, because the variable NAME proves nothing about what it points at - an
 * alias of the shared database under another name is the case this exists to
 * catch.
 *
 * The digest is `applyLogTarget()`'s `db:<12 hex>`, the same identity every other
 * tracked apply prints, so a run can be quoted in a report without quoting a host
 * or a credential.
 *
 * @param {object} args parsed argv
 * @param {object} [env] injected for tests (the db-url.js / model-pin.js convention)
 * @returns {{connectionString: string, connectionTimeoutMillis: number,
 *   label: string, digest: string|null, nonTest: boolean}}
 * @throws {Error} when the named variable is unset, a URL is unusable, or the
 *   target is the shared database
 */
function resolveTarget(args, env = process.env) {
  if (args.targetEnv === null) {
    return Object.assign(resolveTestDbUrl(env), {
      label: 'TEST_DATABASE_URL (write guard)',
      digest: null,
      nonTest: false,
    });
  }
  const raw = env[args.targetEnv];
  if (typeof raw !== 'string' || raw.trim() === '') {
    throw new Error('--target-env=' + args.targetEnv + ' names an unset or empty variable');
  }
  const shared = env.DATABASE_URL;
  if (typeof shared !== 'string' || shared.trim() === '') {
    throw new Error('DATABASE_URL is not set, so --target-env=' + args.targetEnv
      + ' cannot be proven distinct from the shared database');
  }
  let digest;
  let sharedDigest;
  try {
    digest = applyLogTarget(raw);
    sharedDigest = applyLogTarget(shared);
  } catch (error) {
    throw new Error('--target-env=' + args.targetEnv + ' or DATABASE_URL is not a usable connection string ('
      + (error && error.message ? error.message : String(error)) + ')');
  }
  if (digest === sharedDigest) {
    throw new Error('REFUSING to write: --target-env=' + args.targetEnv
      + ' targets the SHARED database (' + digest + '); presets belong on a branch or on the environment they serve');
  }
  return {
    connectionString: raw,
    connectionTimeoutMillis: CONNECTION_TIMEOUT_MILLIS,
    label: args.targetEnv,
    digest,
    nonTest: true,
  };
}

/** One line naming the target, without a host: `target: VAR (db:<12 hex>)`. */
function targetLine(target) {
  return 'target: ' + target.label + (target.digest === null ? '' : ' (' + target.digest + ')');
}

/**
 * The line a release write prints before it connects.
 *
 * The digest proves WHICH database a run changed without quoting a host; the
 * restore point is the other half, and it used to be validated and then dropped,
 * leaving the only trace of it in whatever document described the run. A dry run
 * has no restore point, so it prints no empty field.
 *
 * @param {{digest: string}} target the resolved target
 * @param {string|null} restorePoint the id the write relies on, or null
 * @returns {string} `AUDIT TARGET: db:<12 hex>[ restore-point=<id>]`
 */
function auditTargetLine(target, restorePoint) {
  return 'AUDIT TARGET: ' + target.digest + (restorePoint ? ' restore-point=' + restorePoint : '');
}

async function main() {
  const args = parseArgs(process.argv);
  const target = resolveTarget(args);
  // Printed BEFORE the connection and before any write: a long commit run has to
  // say which database it is about to change, and a pooled host is not quotable.
  console.log(targetLine(target));
  if (target.nonTest) {
    console.log(auditTargetLine(target, args.restorePoint));
  }
  const client = new Client({
    connectionString: target.connectionString,
    connectionTimeoutMillis: target.connectionTimeoutMillis,
  });
  await client.connect();
  try {
    if (args.mode === 'cleanup') {
      const scope = cleanupScope(args.cleanupVersion);
      const queryIds = await presetStore.deletePresets(client, scope);
      const removed = await deletePasses(client, queryIds);
      console.log('CLEANUP: removed ' + queryIds.length + ' preset row(s) and '
        + removed.queries + ' pass(es), ' + removed.results + ' result row(s), '
        + removed.components + ' component row(s), ' + removed.profiles + ' profile(s)'
        + (args.cleanupVersion === CLEANUP_SCOPE_ALL ? ' for EVERY catalog version' : ' for catalog version ' + args.cleanupVersion));
      return;
    }

    const run = await resolveRun(client, args);
    const budgets = budgetRibbon(args.budgetFrom, args.budgetTo, args.step);
    console.log('model: ' + run.model.name + ' ' + run.model.version + ' [pin ' + args.modelPin + ']');
    console.log('catalog version: ' + run.catalogVersion);
    console.log('ribbon: ' + budgets.length + ' budgets x ' + run.useCases.length
      + ' use case(s) in ' + args.currency + ' = ' + (budgets.length * run.useCases.length) + ' keys');

    let created = 0;
    let kept = 0;
    let emptyPool = 0;
    let overLimit = 0;
    let pruned = 0;
    let prunedPasses = 0;

    for (const useCase of run.useCases) {
      for (const budgetAmount of budgets) {
        const key = {
          scoringModelId: run.model.id,
          useCase,
          currency: args.currency,
          catalogVersion: run.catalogVersion,
          budgetAmount,
        };
        // A dry run reports what a commit WOULD do, so it makes the same skip
        // decision and stops there: no pass, no write, no prune.
        if (args.mode === 'dry-run') {
          if (await inspectKey(client, key) === null) {
            created += 1;
          } else {
            kept += 1;
          }
          continue;
        }
        const outcome = await ensureKey(client, key);
        if (outcome.status === 'empty-pool') {
          emptyPool += 1;
          continue;
        }
        if (outcome.status === 'over-limit') {
          overLimit += 1;
          console.error(overLimitReport(outcome));
          // No prune here: an existing preset for this budget stays in place.
          continue;
        }
        if (outcome.status === 'kept') {
          kept += 1;
          continue;
        }
        created += 1;
        // Pruning runs only after a row was actually written for this key: a
        // kept key's family is already down to this version, so re-deleting
        // would be a no-op statement per key on every run.
        const superseded = await presetStore.deleteSupersededPresets(client, key);
        pruned += superseded.length;
        if (superseded.length > 0) {
          const removed = await deletePasses(client, superseded);
          prunedPasses += removed.queries;
        }
      }
    }

    console.log((args.mode === 'dry-run' ? 'DRY-RUN (nothing written): ' : 'COMMIT: ')
      + created + (args.mode === 'dry-run' ? ' key(s) would be generated, ' : ' generated, ')
      + kept + ' kept (already present at this catalog version)'
      + (emptyPool > 0 ? ', ' + emptyPool + ' key(s) assembled nothing and were not recorded' : '')
      + (overLimit > 0 ? ', ' + overLimit + ' key(s) exceeded the search limit and were not recorded' : '')
      + (pruned > 0 ? ', ' + pruned + ' superseded row(s) pruned with ' + prunedPasses + ' pass(es)' : ''));
    if (overLimit > 0) {
      throw new Error(overLimit + ' key(s) failed with SEARCH_LIMIT_EXCEEDED; no preset was recorded for them');
    }
    if (args.mode === 'commit' && created > 0) {
      // The golden-harness warning is TRUE only for the TEST branch: the harness
      // targets TEST_DATABASE_URL alone, so a release environment's passes cannot
      // block it. Saying otherwise would send an operator to delete a shelf they
      // just paid 54 engine passes to build.
      console.log(target.nonTest
        ? 'NOTE: ' + created + ' unmarked `recommendation_query` row(s) now live on '
          + target.label + ' (' + target.digest + '). `npm run eval:scenarios` targets the TEST branch, so it is'
          + ' unaffected; `check-target-parity` against shared will report these as EXPECTED DIFFs (R-14).'
        : 'NOTE: the generated passes are unmarked `recommendation_query` rows, so'
          + ' `npm run eval:scenarios` will refuse to run until they are removed:'
          + ' node scripts/generate-presets.js ' + CLEANUP_ALL_FLAG);
    }
  } finally {
    await client.end();
  }
}

module.exports = {
  parseArgs,
  cleanupScope,
  CLEANUP_SCOPE_ALL,
  CLEANUP_ALL_FLAG,
  budgetRibbon,
  deletePasses,
  generateOne,
  overLimitReport,
  ensureKey,
  inspectKey,
  resolveRun,
  resolveTarget,
  targetLine,
  auditTargetLine,
  UsageError,
  ENGINE_VERSION,
  USAGE,
};

if (require.main === module) {
  // Load `.env` only when this file runs as the CLI. A test that requires this
  // module must not inherit a developer's `.env` file.
  require('dotenv').config();
  main().catch((error) => {
    console.error(error && error.message ? error.message : String(error));
    process.exit(error instanceof UsageError ? 2 : 1);
  });
}
