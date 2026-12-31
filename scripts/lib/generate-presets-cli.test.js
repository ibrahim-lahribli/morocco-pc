'use strict';

// scripts/lib/generate-presets-cli.test.js — the DB-free contract of
// `scripts/generate-presets.js` (Platform P1 Sprint 6 / Decision 48).
//
// Why this file exists: a `--commit` run WRITES Layer 4 rows and runs a real
// engine pass per key, so its command-line contract cannot be checked by running
// it. The script exports `parseArgs`, `budgetRibbon` and `USAGE` behind a
// `require.main === module` guard for exactly this (`npm run test:scripts` globs
// `scripts/lib/*.test.js`), and the last test here pins that guard — a
// `require()` must never start a pass.
//
// Two things this pins that a live run cannot. First, the MODE rules: `--dry-run`
// is the default and the three modes are mutually exclusive, so a command line
// carrying both `--dry-run` and `--commit` is refused rather than read as a
// committed ribbon. Second, the EXIT CODES, which are part of the interface: 2
// for a usage problem (including `--help`) and 1 when the run itself fails. Those
// are asserted by SPAWNING, because a `throw` cannot tell you what the process
// exits with.
//
// The pin itself is `scripts/lib/model-pin.js`, whose own suite covers the
// selection semantics. What is pinned HERE is the wiring: a generation run must
// name the model it is FOR, or two runs would be compared without knowing they
// used the same one.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const {
  parseArgs, budgetRibbon, USAGE, resolveTarget, targetLine, auditTargetLine, generateOne,
  overLimitReport, ensureKey, cleanupScope, CLEANUP_SCOPE_ALL, CLEANUP_ALL_FLAG, UsageError,
} = require('../../scripts/generate-presets');
const modelPin = require('./model-pin');

const REPO_ROOT = path.join(__dirname, '..', '..');
const ARGV = ['node', 'scripts/generate-presets.js'];
// Deterministic on purpose: the real environment (and .env, which the script
// loads) must not decide what a precedence test observes.
const NO_ENV = {};

test('defaults: the plan\'s ribbon, MAD, the legacy default pin, and DRY-RUN', () => {
  const args = parseArgs(ARGV, NO_ENV);
  assert.equal(args.mode, 'dry-run', 'nothing is written unless --commit is asked for');
  assert.deepEqual(
    budgetRibbon(args.budgetFrom, args.budgetTo, args.step).slice(0, 3),
    [6000, 8000, 10000],
    'the ribbon starts at 6000 in 2000 steps'
  );
  assert.equal(budgetRibbon(args.budgetFrom, args.budgetTo, args.step).length, 18, '6k to 40k inclusive');
  assert.equal(args.currency, 'MAD');
  assert.deepEqual(args.useCases, [], 'no --use-case means the ACTIVE model\'s whole vocabulary');
  assert.equal(args.modelPin, modelPin.DEFAULT_MODEL_PIN, 'an unpinned run must still name a model');
  assert.equal(args.cleanupVersion, null);
});

test('carries the ribbon, currency, use cases and pin in their `=` forms', () => {
  const args = parseArgs(ARGV.concat([
    '--budget-from=10000', '--budget-to=14000', '--step=2000',
    '--currency=MAD', '--use-case=GAMING', '--use-case=OFFICE',
    '--model=launch-v2@1.0.0',
  ]), NO_ENV);
  assert.equal(args.budgetFrom, 10000);
  assert.equal(args.budgetTo, 14000);
  assert.deepEqual(budgetRibbon(args.budgetFrom, args.budgetTo, args.step), [10000, 12000, 14000]);
  assert.deepEqual(args.useCases, ['GAMING', 'OFFICE'], '--use-case repeats rather than overwriting');
  assert.equal(args.modelPin, 'launch-v2@1.0.0');
});

test('the three modes are MUTUALLY EXCLUSIVE, not last-wins', () => {
  assert.equal(parseArgs(ARGV.concat(['--commit']), NO_ENV).mode, 'commit');
  assert.equal(parseArgs(ARGV.concat(['--dry-run']), NO_ENV).mode, 'dry-run');
  // The bare form is no longer a valid command line (see the destructive-scope
  // tests below): a scope must be stated, so the explicit full-wipe flag stands
  // in for "every preset".
  assert.equal(parseArgs(ARGV.concat([CLEANUP_ALL_FLAG]), NO_ENV).mode, 'cleanup');
  assert.equal(parseArgs(ARGV.concat(['--cleanup=abc']), NO_ENV).cleanupVersion, 'abc');

  // The refusal matters most for --dry-run + --commit: honouring the later flag
  // would turn an intended dry run into a committed ribbon.
  assert.throws(() => parseArgs(ARGV.concat(['--dry-run', '--commit']), NO_ENV), /mutually exclusive/);
  assert.throws(() => parseArgs(ARGV.concat(['--commit', CLEANUP_ALL_FLAG]), NO_ENV), /mutually exclusive/);
  // The same mode twice is not a conflict.
  assert.equal(parseArgs(ARGV.concat(['--commit', '--commit']), NO_ENV).mode, 'commit');
});

test('a cleanup run takes no ribbon: it is a maintenance mode, not a generation run', () => {
  const args = parseArgs(ARGV.concat([CLEANUP_ALL_FLAG, '--use-case=GAMING', '--budget-from=1']), NO_ENV);
  assert.equal(args.mode, 'cleanup');
  assert.deepEqual(args.useCases, [], 'the collected use cases are dropped rather than silently scoping a delete');
});

test('a malformed ribbon is refused rather than silently empty', () => {
  assert.throws(() => parseArgs(ARGV.concat(['--budget-from=10000', '--budget-to=8000']), NO_ENV), /at or above/);
  assert.throws(() => parseArgs(ARGV.concat(['--step=0']), NO_ENV), /positive finite/);
  assert.throws(() => parseArgs(ARGV.concat(['--budget-from=abc']), NO_ENV), /positive finite/);
  assert.throws(() => parseArgs(ARGV.concat(['--cleanup=']), NO_ENV), /needs a catalog version/);
  assert.throws(() => parseArgs(ARGV.concat(['--use-case=']), NO_ENV), /needs a use case/);
});

test('the space form and unknown flags are refused', () => {
  assert.throws(() => parseArgs(ARGV.concat(['--budget-from', '6000']), NO_ENV), /unknown argument: --budget-from/);
  assert.throws(() => parseArgs(ARGV.concat(['--model', 'launch-v2@1.0.0']), NO_ENV), /unknown argument: --model/);
  assert.throws(() => parseArgs(ARGV.concat(['--budget=15000']), NO_ENV), /unknown argument: --budget=15000/);
});

test('the pin reaches the run, and a malformed or repeated one is refused', () => {
  const ENV_PIN = { [modelPin.MODEL_PIN_ENV]: 'launch-v2@1.0.0' };
  assert.equal(parseArgs(ARGV, ENV_PIN).modelPin, 'launch-v2@1.0.0', 'the environment pin applies');
  assert.equal(
    parseArgs(ARGV.concat(['--model=seed-minimal-v1@1.0.0']), ENV_PIN).modelPin,
    'seed-minimal-v1@1.0.0',
    'an explicit flag beats the environment'
  );
  assert.equal(
    parseArgs(ARGV.concat(['--model=']), ENV_PIN).modelPin,
    'launch-v2@1.0.0',
    'a blank flag does not shadow the next level down (model-pin.js semantics)'
  );
  assert.throws(() => parseArgs(ARGV.concat(['--model=no-at-sign']), NO_ENV), /name@version|malformed/);
  assert.throws(
    () => parseArgs(ARGV.concat(['--model=launch-v2@1.0.0', '--model=seed-minimal-v1@1.0.0']), NO_ENV),
    /more than once/
  );
});

test('--help throws the usage text before any flag is read', () => {
  assert.throws(() => parseArgs(ARGV.concat(['--help']), NO_ENV), /usage: node scripts\/generate-presets\.js/);
  // It wins over an otherwise-valid flag set: the preflight runs before the loop.
  assert.throws(() => parseArgs(ARGV.concat(['--commit', '--help']), NO_ENV), /usage:/);
  assert.match(USAGE, /--dry-run\|--commit\|--cleanup/);
});

/** Spawn the CLI with a blanked TEST_DATABASE_URL, so a run cannot reach a database. */
function spawnCli(args) {
  return spawnSync(process.execPath, ['scripts/generate-presets.js'].concat(args), {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    env: Object.assign({}, process.env, { TEST_DATABASE_URL: '' }),
  });
}

test('a usage problem exits 2 with the usage text and no stack trace', () => {
  for (const args of [['--help'], ['--budget=15000'], ['--dry-run', '--commit'], ['--model=no-at-sign']]) {
    const child = spawnCli(args);
    assert.equal(child.status, 2, args.join(' ') + ' must be a usage problem, not a run failure');
    const output = child.stdout + child.stderr;
    assert.doesNotMatch(output, /at parseArgs|at main|Node\.js v/, 'a usage problem prints no stack');
  }
  // The usage text itself, once, from --help.
  assert.match(spawnCli(['--help']).stderr, /usage: node scripts\/generate-presets\.js/);
});

test('a rollout flag is refused by name, and never looks like a successful dry run', () => {
  // The most dangerous class of typo here: a flag that WOULD have generated
  // something is refused rather than ignored, so a mistyped run cannot report
  // "0 generated" and be read as "nothing to do".
  const child = spawnCli(['--budget=15000']);
  assert.equal(child.status, 2);
  assert.match(child.stderr, /unknown argument: --budget=15000/);
});

// --- the DESTRUCTIVE scope: an empty one must be unrepresentable ---------------
//
// `--cleanup` used to mean "every preset + its pass" with no other argument, and
// the scope it built was `{}` - every predicate NULL, so `DELETE_PRESETS_SQL`
// matched the whole table. That is a defensible maintenance MODE, but it was
// reachable by typing one word, and a single mistyped invocation deleted a shelf
// nobody meant to touch. The mode is kept (R-24 and AGENTS section 6 both tell an
// operator to use it); what is removed is the IMPLICIT form, and the SHORT full
// wipe (`--cleanup=all`) that replaced it. A scope must now be stated: a catalog
// version, or the long, hard-to-type full-wipe flag.

test('a bare --cleanup is a usage error, never a full-table wipe', () => {
  assert.throws(
    () => parseArgs(ARGV.concat(['--cleanup']), NO_ENV),
    new RegExp(CLEANUP_ALL_FLAG),
    'an empty scope is the defect: it must be refused, and the message must name both valid forms'
  );
  // A restore point does not make an unscoped delete safe - it is not a scope.
  assert.throws(
    () => parseArgs(ARGV.concat(['--cleanup', '--restore-point=br-eu-backup-20261103']), NO_ENV),
    new RegExp(CLEANUP_ALL_FLAG),
    'a restore point is a rollback plan, not a scope'
  );
});

test('the retired --cleanup=all is refused, and the refusal names the explicit full-wipe flag', () => {
  // The short form is the one this change retires: it is easy to type by accident
  // and it deletes every preset. It must not be read as a catalog version either.
  assert.throws(
    () => parseArgs(ARGV.concat(['--cleanup=all']), NO_ENV),
    new RegExp(CLEANUP_ALL_FLAG),
    'the short full-wipe form must be refused, and the message must name the replacement'
  );

  const child = spawnCli(['--cleanup=all']);
  assert.equal(child.status, 2, 'a retired full-wipe form is a usage problem, not a run');
  assert.match(child.stderr, new RegExp(CLEANUP_ALL_FLAG), 'the refusal names the replacement flag');
  assert.doesNotMatch(child.stdout + child.stderr, /CLEANUP: removed/, 'and deletes nothing');
});

test('the explicit full-wipe flag is the only way to ask for every row, and a catalog version still scopes', () => {
  const all = parseArgs(ARGV.concat([CLEANUP_ALL_FLAG]), NO_ENV);
  assert.equal(all.mode, 'cleanup');
  assert.equal(all.cleanupVersion, CLEANUP_SCOPE_ALL, 'the sentinel is the ONLY way to ask for every row');

  const one = parseArgs(ARGV.concat(['--cleanup=0123456789abcdef0123456789abcdef']), NO_ENV);
  assert.equal(one.mode, 'cleanup');
  assert.equal(one.cleanupVersion, '0123456789abcdef0123456789abcdef', 'the scoped form is unchanged');
});

test('conflicting cleanup scope selectors are refused in either order', () => {
  const VERSION = '--cleanup=0123456789abcdef0123456789abcdef';
  for (const selectors of [
    [VERSION, CLEANUP_ALL_FLAG],
    [CLEANUP_ALL_FLAG, VERSION],
  ]) {
    assert.throws(
      () => parseArgs(ARGV.concat(selectors), NO_ENV),
      (error) => error instanceof UsageError
        && /cleanup scope selectors are mutually exclusive/.test(error.message)
        && /--cleanup=<catalog-version>/.test(error.message)
        && error.message.includes(CLEANUP_ALL_FLAG),
      selectors.join(' ') + ' must not let the later scope win'
    );

    const child = spawnCli(selectors);
    assert.equal(child.status, 2, selectors.join(' ') + ' must be a usage problem, not a run');
    const output = child.stdout + child.stderr;
    assert.match(output, /cleanup scope selectors are mutually exclusive/);
    assert.match(output, /--cleanup=<catalog-version>/, 'the error names the scoped form');
    assert.match(output, new RegExp(CLEANUP_ALL_FLAG), 'and the full-wipe form');
    assert.doesNotMatch(output, /CLEANUP: removed/, 'a refused command deletes nothing');
    assert.doesNotMatch(
      output,
      /TEST_DATABASE_URL|ECONNREFUSED|getaddrinfo|ENOTFOUND/,
      'the conflict is rejected during parsing, before target resolution or a connection'
    );
  }
});

test('a repeated cleanup scope selector is refused, even when identical', () => {
  const VERSION = '--cleanup=0123456789abcdef0123456789abcdef';
  for (const selectors of [
    [VERSION, VERSION],
    [CLEANUP_ALL_FLAG, CLEANUP_ALL_FLAG],
  ]) {
    assert.throws(
      () => parseArgs(ARGV.concat(selectors), NO_ENV),
      (error) => error instanceof UsageError
        && /cleanup scope selectors are mutually exclusive/.test(error.message)
        && /repeated selector/.test(error.message),
      selectors.join(' ') + ' must not be accepted twice'
    );

    const child = spawnCli(selectors);
    assert.equal(child.status, 2, selectors.join(' ') + ' must be a usage problem, not a run');
    const output = child.stdout + child.stderr;
    assert.match(output, /cleanup scope selectors are mutually exclusive/);
    assert.match(output, /repeated selector/);
    assert.doesNotMatch(output, /CLEANUP: removed/, 'a refused command deletes nothing');
    assert.doesNotMatch(
      output,
      /TEST_DATABASE_URL|ECONNREFUSED|getaddrinfo|ENOTFOUND/,
      'the repeat is rejected during parsing, before target resolution or a connection'
    );
  }
});

test('cleanupScope refuses an unrepresentable scope as a USAGE error, not a run failure', () => {
  // parseArgs already refuses the bare flag, but cleanupScope is the second line
  // of defence for a caller that bypasses it. A plain Error would be reported as
  // exit 1 ("the run failed"); a UsageError is exit 2 ("fix the invocation"),
  // which is the only honest answer for a scope that was never stated.
  assert.throws(() => cleanupScope(null), UsageError, 'a null scope is a usage problem');
  assert.throws(() => cleanupScope(''), UsageError, 'an empty scope is a usage problem');
  assert.throws(() => cleanupScope('   '), UsageError, 'whitespace is not a scope');
  assert.throws(() => cleanupScope(undefined), /cleanup scope is unrepresentable/);

  // The two REPRESENTABLE scopes are unchanged: the explicit full wipe and one
  // catalog version.
  assert.deepEqual(cleanupScope(CLEANUP_SCOPE_ALL), {}, 'the sentinel is the full wipe');
  assert.deepEqual(
    cleanupScope('0123456789abcdef0123456789abcdef'),
    { catalogVersion: '0123456789abcdef0123456789abcdef' },
    'a catalog version still scopes the delete'
  );
});

test('the full wipe cannot be reached implicitly, and a refused one deletes nothing', () => {
  const child = spawnCli(['--cleanup']);
  assert.equal(child.status, 2, 'an unscoped --cleanup is a usage problem, not a run failure');
  assert.match(child.stderr, new RegExp(CLEANUP_ALL_FLAG), 'the refusal names the explicit form');
  assert.match(child.stderr, /--cleanup=<catalog-version>/, 'and the scoped form');
  assert.doesNotMatch(child.stdout + child.stderr, /CLEANUP: removed/);
});

test('requiring the script does not start a run (the require.main guard)', () => {
  const child = spawnSync(
    process.execPath,
    ['-e', 'require("./scripts/generate-presets.js"); console.log("LOADED-GUARD-OK");'],
    {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      // Blanked deliberately: if main() ran, it would demand a TEST_DATABASE_URL
      // and exit non-zero. dotenv.config() does not override an already-set var.
      env: Object.assign({}, process.env, { TEST_DATABASE_URL: '' }),
    }
  );
  assert.equal(child.status, 0, 'require() must exit 0 (stderr: ' + child.stderr + ')');
  assert.match(child.stdout, /LOADED-GUARD-OK/);
});

// --- --target-env: the ONE way to write outside the TEST branch (R-24) --------
//
// A release environment's presets cannot be copied from the TEST branch: a preset
// row is keyed by catalog version, and the two databases carry different ones. So
// the generator gained a target flag, and the flag's contract is what these tests
// pin - the guard that replaces `resolveTestDbUrl()` for a named target is a
// DIGEST comparison, because a variable NAME proves nothing about what it points
// at.

test('--target-env names a VARIABLE, and refuses a URL or a reserved name', () => {
  const args = parseArgs(ARGV.concat(['--target-env=TARGET_DATABASE_URL']), NO_ENV);
  assert.equal(args.targetEnv, 'TARGET_DATABASE_URL');
  assert.equal(args.restorePoint, null);
  assert.equal(parseArgs(ARGV, NO_ENV).targetEnv, null, 'the default path is unchanged');
  assert.throws(
    () => parseArgs(ARGV.concat(['--target-env=postgres://u:p@h/db']), NO_ENV),
    /environment variable NAME/,
    'a URL on the command line would land in shell history and ps'
  );
  assert.throws(() => parseArgs(ARGV.concat(['--target-env=target_database_url']), NO_ENV), /environment variable NAME/);
  assert.throws(() => parseArgs(ARGV.concat(['--target-env=DATABASE_URL']), NO_ENV), /reserved/);
  assert.throws(() => parseArgs(ARGV.concat(['--target-env=TEST_DATABASE_URL']), NO_ENV), /reserved/);
  assert.throws(() => parseArgs(ARGV.concat(['--target-env']), NO_ENV), /unknown argument: --target-env/);
});

test('a WRITE against a named target requires a real restore point; a dry run needs none', () => {
  assert.equal(parseArgs(ARGV.concat(['--target-env=TARGET_DATABASE_URL', '--dry-run']), NO_ENV).mode, 'dry-run');
  assert.throws(
    () => parseArgs(ARGV.concat(['--target-env=TARGET_DATABASE_URL', '--commit']), NO_ENV),
    /--restore-point=<id>/
  );
  assert.throws(
    () => parseArgs(ARGV.concat(['--target-env=TARGET_DATABASE_URL', '--commit', '--restore-point=short']), NO_ENV),
    /--restore-point=<id>/,
    'a placeholder fails the shape on purpose'
  );
  const cleanup = parseArgs(ARGV.concat([
    '--target-env=TARGET_DATABASE_URL', CLEANUP_ALL_FLAG, '--restore-point=br-eu-backup-20261103',
  ]), NO_ENV);
  assert.equal(cleanup.mode, 'cleanup');
  assert.equal(cleanup.restorePoint, 'br-eu-backup-20261103');
  // The TEST path needs no restore point: it is the disposable branch.
  assert.equal(parseArgs(ARGV.concat(['--commit']), NO_ENV).restorePoint, null);
});

test('resolveTarget: default is the TEST guard; a named target is digest-checked against shared', () => {
  const TEST = 'postgresql://u:p@ep-test-1.eu-central-1.aws.neon.tech/neondb?sslmode=require';
  const SHARED = 'postgresql://u:p@ep-shared-2.us-east-1.aws.neon.tech/neondb?sslmode=require';
  const EU = 'postgresql://u:p@ep-eu-3.eu-central-1.aws.neon.tech/neondb?sslmode=require';
  const env = { DATABASE_URL: SHARED, TEST_DATABASE_URL: TEST, TARGET_DATABASE_URL: EU };

  const fallback = resolveTarget(parseArgs(ARGV, NO_ENV), env);
  assert.equal(fallback.connectionString, TEST, 'no --target-env keeps the branch guard');
  assert.equal(fallback.digest, null);
  assert.equal(fallback.nonTest, false);

  const named = resolveTarget(parseArgs(ARGV.concat(['--target-env=TARGET_DATABASE_URL']), NO_ENV), env);
  assert.equal(named.connectionString, EU);
  assert.equal(named.nonTest, true);
  assert.match(named.digest, /^db:[0-9a-f]{12}$/, 'the audit line is a digest, never a host');
  assert.match(targetLine(named), /^target: TARGET_DATABASE_URL \(db:[0-9a-f]{12}\)$/);

  // The case a name check cannot catch: a second variable pointing AT shared.
  const alias = { DATABASE_URL: SHARED, TARGET_DATABASE_URL: SHARED };
  assert.throws(
    () => resolveTarget(parseArgs(ARGV.concat(['--target-env=TARGET_DATABASE_URL']), NO_ENV), alias),
    /SHARED database/
  );
  assert.throws(
    () => resolveTarget(parseArgs(ARGV.concat(['--target-env=TARGET_DATABASE_URL']), NO_ENV), { DATABASE_URL: SHARED }),
    /unset or empty/,
    'an unset named variable fails before any connection'
  );
  assert.throws(
    () => resolveTarget(parseArgs(ARGV.concat(['--target-env=TARGET_DATABASE_URL']), NO_ENV), { TARGET_DATABASE_URL: EU }),
    /cannot be proven distinct/,
    'without DATABASE_URL nothing proves the target is not shared'
  );
});

test('the CLI refuses the shared database BEFORE it connects, and never echoes a host', () => {
  const SHARED = 'postgresql://u:p@ep-shared-2.us-east-1.aws.neon.tech/neondb?sslmode=require';
  const child = spawnSync(
    process.execPath,
    ['scripts/generate-presets.js', '--commit', '--restore-point=br-eu-backup-20261103',
      '--target-env=TARGET_DATABASE_URL'],
    {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      env: Object.assign({}, process.env, {
        DATABASE_URL: SHARED, TARGET_DATABASE_URL: SHARED, TEST_DATABASE_URL: '',
      }),
    }
  );
  assert.equal(child.status, 1, 'a refusal is a run failure, not a usage typo');
  assert.match(child.stderr, /SHARED database/);
  assert.doesNotMatch(child.stdout + child.stderr, /ep-shared-2/, 'the refusal quotes no host');
});

// --- R-26: a pass that assembled nothing is not a landing page ----------------
//
// At 6 000 MAD the catalogue has a budget floor but no build inside it (R-09), so
// a pass COMMITS with zero `build_candidate` rows. The generator used to record
// such a key, and `/v1/presets` then advertised a page whose recommendation
// answers `builds: []`. These tests drive the real branch through injected
// collaborators and assert the EFFECTS - a preset written or not, a pass deleted -
// rather than a return value, so the test cannot agree with itself while the
// script disagrees.

const KEY = {
  scoringModelId: 'm-1',
  useCase: 'GAMING',
  currency: 'MAD',
  catalogVersion: 'cv-1',
  budgetAmount: 6000,
};

function fakeCollaborators(options = {}) {
  const buildCount = options.buildCount === undefined ? 3 : options.buildCount;
  const calls = {
    upserted: [], deleted: [], discarded: [], ran: 0, counted: 0, countedFor: null,
  };
  return {
    calls,
    collaborators: {
      repository: {
        createRecommendationQuery: async () => ({ profileId: 'p-1', queryId: 'q-1' }),
        discardRecommendationQuery: async (_client, ids) => {
          calls.discarded.push(ids);
          if (options.discardError) throw options.discardError;
          return ids;
        },
      },
      presetStore: {
        countBuildCandidates: async (_client, queryId) => {
          calls.counted += 1;
          calls.countedFor = queryId;
          return buildCount;
        },
        upsertPreset: async (_client, row) => {
          calls.upserted.push(row);
          return { queryId: row.queryId };
        },
      },
      engine: {
        runFullRun: async () => {
          calls.ran += 1;
          if (options.runError) throw options.runError;
        },
      },
      deletePasses: async (_client, ids) => {
        calls.deleted.push(ids);
        return { queries: ids.length };
      },
    },
  };
}

test('R-26: a committed pass with ZERO builds records no preset and deletes the pass', async () => {
  const { calls, collaborators } = fakeCollaborators({ buildCount: 0 });
  const outcome = await generateOne({}, KEY, collaborators);
  assert.equal(outcome.status, 'empty-pool');
  assert.equal(outcome.queryId, null, 'a key with no builds must not name a landing page');
  assert.equal(calls.countedFor, 'q-1', 'the count is asked of the pass just written');
  assert.deepEqual(calls.deleted, [['q-1']], 'the pass is removed, so nothing is left behind');
  assert.equal(calls.upserted.length, 0, 'no recommendation_preset row for an empty page');
});

test('a pass WITH builds still records the preset (the fix must not empty the shelf)', async () => {
  const { calls, collaborators } = fakeCollaborators({ buildCount: 3 });
  const outcome = await generateOne({}, KEY, collaborators);
  assert.equal(outcome.status, 'created');
  assert.equal(outcome.queryId, 'q-1');
  assert.equal(calls.upserted.length, 1);
  assert.equal(calls.upserted[0].queryId, 'q-1');
  assert.deepEqual(calls.deleted, [], 'a usable pass is never deleted');
});

test('EMPTY_CANDIDATE_POOL keeps its own path: delete, no count, no preset', async () => {
  const { calls, collaborators } = fakeCollaborators({
    runError: Object.assign(new Error('no candidates'), { code: 'EMPTY_CANDIDATE_POOL' }),
  });
  const outcome = await generateOne({}, KEY, collaborators);
  assert.equal(outcome.status, 'empty-pool');
  assert.deepEqual(calls.deleted, [['q-1']]);
  assert.equal(calls.counted, 0, 'a pass that threw before writing is not counted');
  assert.equal(calls.upserted.length, 0);
});

test('a REAL failure is rethrown, not reported as a budget outcome', async () => {
  const { calls, collaborators } = fakeCollaborators({
    runError: Object.assign(new Error('connection reset'), { code: 'ECONNRESET' }),
  });
  await assert.rejects(() => generateOne({}, KEY, collaborators), /connection reset/);
  assert.deepEqual(calls.deleted, [], 'nothing is deleted on an unknown failure');
  assert.equal(calls.upserted.length, 0);
});

// --- R-53: SEARCH_LIMIT_EXCEEDED leaves no residue and no preset --------------

test('R-53: SEARCH_LIMIT_EXCEEDED discards exactly the created query/profile pair, saves no preset', async () => {
  const { calls, collaborators } = fakeCollaborators({
    runError: Object.assign(new Error('search limit'), { code: 'SEARCH_LIMIT_EXCEEDED' }),
  });
  const outcome = await generateOne({}, KEY, collaborators);
  assert.equal(outcome.status, 'over-limit');
  assert.equal(outcome.queryId, null, 'an over-limit key names no landing page');
  assert.equal(outcome.useCase, 'GAMING');
  assert.equal(outcome.budgetAmount, 6000);
  assert.equal(outcome.currency, 'MAD');
  assert.equal(outcome.failedQueryId, 'q-1');
  assert.equal(outcome.profileId, 'p-1');
  assert.equal(outcome.cleanupError, null);
  assert.deepEqual(calls.discarded, [{ profileId: 'p-1', queryId: 'q-1' }],
    'only the pair this key just created is discarded, transactionally');
  assert.deepEqual(calls.deleted, [], 'the broader pass delete is NOT used for over-limit cleanup');
  assert.equal(calls.counted, 0, 'a pass that threw before writing is not counted');
  assert.equal(calls.upserted.length, 0, 'no recommendation_preset row for the failed key');
});

test('R-53: an over-limit cleanup failure still reports both ids and never saves a preset', async () => {
  const { calls, collaborators } = fakeCollaborators({
    runError: Object.assign(new Error('search limit'), { code: 'SEARCH_LIMIT_EXCEEDED' }),
    discardError: Object.assign(new Error('permission denied for table recommendation_query'), { code: '42501' }),
  });
  const outcome = await generateOne({}, KEY, collaborators);
  assert.equal(outcome.status, 'over-limit');
  assert.match(outcome.cleanupError, /permission denied/);
  assert.equal(outcome.failedQueryId, 'q-1', 'the query id is reported for manual removal');
  assert.equal(outcome.profileId, 'p-1', 'the profile id is reported for manual removal');
  assert.equal(outcome.useCase, 'GAMING');
  assert.equal(outcome.budgetAmount, 6000);
  assert.deepEqual(calls.deleted, []);
  assert.equal(calls.upserted.length, 0);
  const report = overLimitReport(outcome);
  assert.match(report, /OVER-LIMIT: GAMING 6000 MAD/);
  assert.match(report, /query id q-1, profile id p-1/);
  assert.match(report, /permission denied/);
  assert.doesNotMatch(
    overLimitReport({ useCase: 'OFFICE', budgetAmount: 8000, currency: 'MAD', cleanupError: null }),
    /query id/
  );
});

test('R-53: an existing preset for the budget is kept (ensureKey skips before any pass)', async () => {
  const calls = { discarded: [], ran: 0, upserted: [] };
  const outcome = await ensureKey({}, KEY, {
    repository: {
      createRecommendationQuery: async () => {
        throw new Error('must not create a query when the key already has a preset');
      },
      discardRecommendationQuery: async (_client, ids) => {
        calls.discarded.push(ids);
        return ids;
      },
    },
    presetStore: {
      findPresetQueryId: async () => 'existing-q',
      upsertPreset: async (_client, row) => {
        calls.upserted.push(row);
        return { queryId: row.queryId };
      },
    },
    engine: {
      runFullRun: async () => {
        calls.ran += 1;
      },
    },
  });
  assert.equal(outcome.status, 'kept');
  assert.equal(outcome.queryId, 'existing-q');
  assert.equal(calls.ran, 0);
  assert.deepEqual(calls.discarded, []);
  assert.equal(calls.upserted.length, 0);
});

// --- the audit line: a release write names its rollback point -----------------
//
// The digest proves WHICH database a run changed without quoting a host; the
// restore point is the other half of a traceable write, and it used to be
// validated and then dropped, so the only trace of it was a document.

test('the audit line carries the restore point and still names no host', () => {
  const env = {
    DATABASE_URL: 'postgresql://u:p@ep-shared-2.us-east-1.aws.neon.tech/neondb?sslmode=require',
    TARGET_DATABASE_URL: 'postgresql://u:p@ep-eu-3.eu-central-1.aws.neon.tech/neondb?sslmode=require',
  };
  const named = resolveTarget(parseArgs(ARGV.concat(['--target-env=TARGET_DATABASE_URL']), NO_ENV), env);
  assert.equal(
    auditTargetLine(named, 'br-plain-dream-b9v579cy'),
    'AUDIT TARGET: ' + named.digest + ' restore-point=br-plain-dream-b9v579cy'
  );
  assert.equal(
    auditTargetLine(named, null),
    'AUDIT TARGET: ' + named.digest,
    'a dry run has no restore point, so it adds no empty field'
  );
  assert.doesNotMatch(auditTargetLine(named, 'br-x'), /neon.tech|ep-eu|u:p/, 'no host or credential');
});
