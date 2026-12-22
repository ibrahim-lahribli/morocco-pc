'use strict';

/**
 * apps/api/test/run-db-tests.js - the `npm run test:api:db` launcher.
 *
 * Why a launcher instead of a plain `node --test` glob:
 *
 *   1. FAIL FAST, NEVER SKIP. The DB-backed suite writes Layer 4 rows, so it
 *      must only ever run against the isolated TEST branch. The environment is
 *      checked here, before Node loads a single test file, and a missing or
 *      shared-pointing TEST_DATABASE_URL is a non-zero exit - not a skipped
 *      suite that a green CI run would misread as coverage.
 *   2. ZERO TESTS IS A FAILURE. A renamed file or a bad glob would otherwise
 *      exit 0 having proved nothing.
 *   3. FILES RUN SEQUENTIALLY. All four files share ONE database, and
 *      recommendations.db.test.js asserts on WHOLE-TABLE row counts (that is its
 *      residue check), so a parallel file that inserts or deletes a query row
 *      moves the number under the assertion. Node runs test FILES in parallel by
 *      default; measured 2026-10-18: the suite is 8 passed / 1 failed with the
 *      default and 9 passed / 0 failed with --test-concurrency=1, and the failing
 *      assertion was a count a concurrent presets pass had shifted. The flag is
 *      pinned here so the suite cannot go red for a reason no test owns.
 *
 * The exit status is the child's own; the helpers only add the guards on top.
 */

require('dotenv').config();

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const { resolveTestDbUrl } = require('@morocco-pc/database-guard');
const {
  assertLocalTarget,
  targetHost,
  LOOPBACK_HOSTS,
} = require('./helpers/contract-fixture');

const DB_DIR = path.join(__dirname, 'db');

function fail(message) {
  console.error('test:api:db: ' + message);
  process.exit(1);
}

// Throws when TEST_DATABASE_URL is absent, unparseable, or equal to
// DATABASE_URL. The thrown messages never contain a URL or a host.
let testDbConfig;
try {
  testDbConfig = resolveTestDbUrl(process.env);
} catch (error) {
  fail('cannot run - ' + error.message);
  fail('set TEST_DATABASE_URL (a Neon branch, different from DATABASE_URL) and retry');
}

// contract.db.test.js provisions and drops its own databases. Its fixture refuses
// any non-loopback target, so when this run points at a remote branch the file is
// left out rather than failing the whole suite. The fixture guard stays in force,
// so an accidental inclusion fails loudly instead of writing to that branch.
let contractFixtureReachable = true;
try {
  assertLocalTarget(testDbConfig.connectionString, process.env);
} catch (error) {
  contractFixtureReachable = false;
  console.error('test:api:db: excluding contract.db.test.js - ' + error.message);
}

// offer-apply-sellerless.db.test.js is ephemeral-PostgreSQL only. It carries its
// own strict loopback assertion, so a remote TEST branch (the recurring-gates
// run) leaves it out rather than failing the whole suite.
let loopbackTarget = false;
try {
  loopbackTarget = LOOPBACK_HOSTS.has(targetHost(testDbConfig.connectionString));
} catch (error) {
  fail('cannot run - ' + error.message);
}
if (!loopbackTarget) {
  console.error('test:api:db: excluding offer-apply-sellerless.db.test.js - target is not loopback (ephemeral PostgreSQL only)');
}

const files = fs.existsSync(DB_DIR)
  ? fs.readdirSync(DB_DIR)
    .filter((name) => name.endsWith('.db.test.js'))
    .filter((name) => contractFixtureReachable || name !== 'contract.db.test.js')
    .filter((name) => loopbackTarget || name !== 'offer-apply-sellerless.db.test.js')
    .sort()
    .map((name) => path.join(DB_DIR, name))
  : [];

if (files.length === 0) {
  fail('found no *.db.test.js files under ' + DB_DIR);
}

const result = spawnSync(
  process.execPath,
  ['--test', '--test-concurrency=1'].concat(files),
  { encoding: 'utf8' }
);
process.stdout.write(result.stdout || '');
process.stderr.write(result.stderr || '');

const output = (result.stdout || '') + '\n' + (result.stderr || '');

/**
 * Read a summary counter. Node 22 prints `# pass N`; Node 24 prints `ℹ pass N`.
 * An unreadable count returns 0, which the guard below treats as a failure -
 * the safe direction.
 */
function summaryCount(label) {
  const match = output.match(new RegExp('^(?:#|ℹ)\\s*' + label + '\\s+(\\d+)\\s*$', 'm'));
  return match ? Number(match[1]) : 0;
}

const passed = summaryCount('pass');
const failed = summaryCount('fail');

if (passed === 0) {
  fail('ran 0 tests - refusing to report success');
}

if (failed > 0 || result.status !== 0) {
  fail(passed + ' passed, ' + failed + ' failed');
}

console.log('test:api:db: ' + passed + ' passed, 0 failed');
