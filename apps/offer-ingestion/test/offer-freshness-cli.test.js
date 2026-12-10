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
 * These tests spawn the real CLI and never connect: every case here exits before
 * `client.connect()`, on a usage error (exit 2) or an unset variable (exit 1).
 * The environment handed to the child has no DATABASE_URL or TARGET_DATABASE_URL,
 * and the child's working directory is the application root, which has no `.env`,
 * so a loaded dotenv file cannot supply one either. Nothing prints a URL.
 */

const { spawnSync } = require('node:child_process');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');

const APP_ROOT = path.join(__dirname, '..');
const CLI = path.join(APP_ROOT, 'gates', 'check-offer-freshness.js');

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

test('with no flag the gate still reads DATABASE_URL, as it did before PR B', () => {
  const result = run([]);
  assert.equal(result.status, 1, 'an unset target is a failed run, not a pass');
  assert.match(result.stderr, /ERROR: DATABASE_URL is not set/);
  assert.match(result.stderr, /--target=env:NAME/);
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
