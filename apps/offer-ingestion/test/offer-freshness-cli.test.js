'use strict';

/**
 * The freshness gate's target flag (RFC 12.3 PR B).
 *
 * Before PR B the gate read `process.env.DATABASE_URL` directly, while its two
 * siblings already took `--target=env:NAME`. That made the release recipe (an EU
 * database named by `EU_DATABASE_URL`) impossible to run through this gate
 * without overriding the shared variable in the shell. The flag is now the same
 * shape as the other two: a VARIABLE NAME, never a URL, with
 * `--target=env:DATABASE_URL` as the default.
 *
 * The first five cases spawn the real CLI and never connect: each exits before
 * `client.connect()`, on a usage error (exit 2) or an unset variable (exit 1).
 * The environment handed to the child has no DATABASE_URL or TARGET_DATABASE_URL,
 * and the child's working directory is the application root, which has no `.env`,
 * so a loaded dotenv file cannot supply one either. Nothing prints a URL.
 *
 * The last three cases DO reach `new Client()` with a populated variable. They
 * run the CLI under `test/support/pg-stub.js`, which replaces `require('pg')`
 * and records the constructor options, so the selected connection string is
 * proven without opening a connection or running a query. They also pin the
 * digest rule: it appears only when `--target` names a variable other than the
 * default, so `--target=env:DATABASE_URL` stays byte-for-byte the bare run.
 */

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');

const { targetDigest } = require('../src/target-digest');

const APP_ROOT = path.join(__dirname, '..');
const CLI = path.join(APP_ROOT, 'gates', 'check-offer-freshness.js');
const PG_STUB = path.join(__dirname, 'support', 'pg-stub.js');

const SHARED_URL = 'postgres://shared_user:shared_pass@shared.example.invalid:5432/shared_db';
const TARGET_URL = 'postgres://eu_user:eu_pass@eu.example.invalid:5432/eu_db';

function run(args) {
  const env = { ...process.env };
  delete env.DATABASE_URL;
  delete env.TARGET_DATABASE_URL;
  delete env.DOTENV_CONFIG_PATH;
  return spawnSync(process.execPath, [CLI, ...args], {
    cwd: APP_ROOT,
    env,
    encoding: 'utf8',
  });
}

/** Run the CLI under the pg stub and return its recorded Client options. */
function runWithStub(args, env) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'offer-freshness-'));
  const record = path.join(dir, 'calls.json');
  const childEnv = { ...process.env, ...env, PG_STUB_RECORD: record };
  delete childEnv.DOTENV_CONFIG_PATH;
  const result = spawnSync(process.execPath, ['-r', PG_STUB, CLI, ...args], {
    cwd: APP_ROOT,
    env: childEnv,
    encoding: 'utf8',
  });
  const calls = fs.existsSync(record) ? JSON.parse(fs.readFileSync(record, 'utf8')) : [];
  fs.rmSync(dir, { recursive: true, force: true });
  return { result, calls };
}

test('with no flag the gate still reads DATABASE_URL, as it did before PR B', () => {
  const result = run([]);
  assert.equal(result.status, 1, 'an unset target is a failed run, not a pass');
  assert.match(result.stderr, /^ERROR: DATABASE_URL is not set in \.env$/m,
    'the unset-variable error keeps its pre-PR-B wording');
});

test('--target=env:NAME reads that variable instead of DATABASE_URL', () => {
  const result = run(['--target=env:TARGET_DATABASE_URL']);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /ERROR: TARGET_DATABASE_URL is not set/);
  assert.doesNotMatch(result.stderr, /ERROR: DATABASE_URL/);
});

test('the flag takes a variable NAME, never a URL', () => {
  const result = run(['--target=postgres://u:p@example.invalid/neondb']);
  assert.equal(result.status, 2, 'a URL is a usage error, so nothing is dialled');
  assert.match(result.stderr, /\[--target=env:NAME\]/, 'the usage line names the flag form');
  assert.equal(result.stdout.includes('db:'), false);
});

test('an invalid variable name is refused', () => {
  for (const bad of ['--target=env:', '--target=env:lower_case', '--target=env:1LEADING']) {
    const result = run([bad]);
    assert.equal(result.status, 2, bad + ' must be a usage error');
    assert.match(result.stderr, /--target must name an environment variable/);
  }
});

test('a refused or unset target prints no digest and no connection attempt', () => {
  const result = run(['--target=env:NOT_SET_ANYWHERE']);
  assert.equal(result.status, 1);
  assert.equal(result.stdout.includes('db:'), false, 'no target digest is printed');
  assert.equal(result.stdout.includes('RESULT:'), false, 'no verdict is fabricated');
});

test('a populated DATABASE_URL reaches the client, and the banner is unchanged', () => {
  const { result, calls } = runWithStub([], { DATABASE_URL: SHARED_URL });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(calls.length, 1, 'exactly one client is constructed');
  assert.equal(calls[0].connectionString, SHARED_URL, 'the shared variable is the one dialled');
  assert.match(result.stdout, /read-only, DATABASE_URL; Decision 35 classes/,
    'the default banner keeps its pre-PR-B text and adds no digest');
  assert.match(result.stdout, /RESULT: INCONCLUSIVE/);
  assert.equal(result.stdout.includes('shared_pass'), false, 'no password is printed');
  assert.equal(result.stdout.includes('shared.example.invalid'), false, 'no host is printed');
});

test('--target=env:DATABASE_URL is the default invocation and adds no digest', () => {
  const { result, calls } = runWithStub(['--target=env:DATABASE_URL'], { DATABASE_URL: SHARED_URL });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].connectionString, SHARED_URL);
  assert.match(result.stdout, /read-only, DATABASE_URL; Decision 35 classes/,
    'naming the default variable keeps the pre-PR-B banner');
  assert.equal(result.stdout.includes(targetDigest(SHARED_URL)), false,
    'the default invocation prints no digest');
});

test('--target selects the named variable and reports its digest', () => {
  const { result, calls } = runWithStub(['--target=env:TARGET_DATABASE_URL'], {
    DATABASE_URL: SHARED_URL,
    TARGET_DATABASE_URL: TARGET_URL,
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].connectionString, TARGET_URL, 'the named variable is the one dialled');
  assert.match(result.stdout,
    new RegExp('read-only, TARGET_DATABASE_URL \\(' + targetDigest(TARGET_URL) + '\\)'));
  assert.equal(result.stdout.includes(targetDigest(SHARED_URL)), false,
    'the unselected database is not named');
  assert.equal(result.stdout.includes('eu_pass'), false, 'no password is printed');
});
