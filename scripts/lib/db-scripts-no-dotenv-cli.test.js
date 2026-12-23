'use strict';

// scripts/lib/db-scripts-no-dotenv-cli.test.js — the DB verify and measurement
// CLIs must not load `.env`. Each reads its database URL from the process
// environment and fails before connecting when the variable is unset.
//
// Every child runs from a temp directory that contains a fake `.env` pointing
// at an unreachable host, with DATABASE_URL and TEST_DATABASE_URL absent from
// its environment. A script that still loaded `.env` would try to connect and
// report a network error; these tests assert that nothing dialled a host.
//
// Run under `npm run test:scripts` (scripts/lib/*.test.js).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const REPO_ROOT = path.join(__dirname, '..', '..');

const FAKE_ENV = [
  'DATABASE_URL=postgres://fake:fake@127.0.0.1:1/never',
  'TEST_DATABASE_URL=postgres://fake:fake@127.0.0.1:2/never',
  '',
].join('\n');

function withFakeEnv(run) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'db-scripts-no-dotenv-'));
  fs.writeFileSync(path.join(dir, '.env'), FAKE_ENV);
  try {
    return run(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function runCli(script, args, cwd) {
  return spawnSync(
    process.execPath,
    [path.join(REPO_ROOT, 'scripts', script)].concat(args || []),
    {
      cwd,
      encoding: 'utf8',
      env: {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        SystemRoot: process.env.SystemRoot,
      },
    }
  );
}

function assertNoConnectionAttempt(child, label) {
  const output = child.stdout + child.stderr;
  assert.doesNotMatch(
    output,
    /ECONNREFUSED|ENOTFOUND|getaddrinfo|connection terminated/i,
    label + ' must fail before connecting: ' + output
  );
}

for (const script of ['verify-fks.js', 'verify-schema.js', 'verify-constraints.js']) {
  test(script + ' refuses without DATABASE_URL and does not read .env', () => {
    withFakeEnv((cwd) => {
      const child = runCli(script, [], cwd);
      assert.equal(child.status, 1);
      assert.match(child.stderr, /ERROR: DATABASE_URL is not set in the environment/);
      assertNoConnectionAttempt(child, script);
    });
  });
}

test('measure-db-roundtrip refuses without the target variable and does not read .env', () => {
  withFakeEnv((cwd) => {
    for (const [args, name] of [[[], 'DATABASE_URL'], [['--target=env:TEST_DATABASE_URL'], 'TEST_DATABASE_URL']]) {
      const child = runCli('measure-db-roundtrip.js', args, cwd);
      assert.equal(child.status, 1, args.join(' '));
      assert.match(child.stderr, new RegExp('db-roundtrip: ' + name + ' is not set in the environment'));
      assertNoConnectionAttempt(child, 'measure-db-roundtrip.js');
    }
  });
});

test('verify-migrations-replay refuses --test-db without variables and lists on --dry-run', () => {
  withFakeEnv((cwd) => {
    const replay = runCli('verify-migrations-replay.js', ['--test-db'], cwd);
    assert.equal(replay.status, 1);
    assert.match(replay.stderr, /ERROR: TEST_DATABASE_URL is not set/);
    assertNoConnectionAttempt(replay, 'verify-migrations-replay.js');

    const dry = runCli('verify-migrations-replay.js', ['--dry-run'], cwd);
    assert.equal(dry.status, 0, dry.stderr);
    assert.match(dry.stdout, /no database contacted/);
    assert.match(dry.stdout, /001_extensions\.sql/);
  });
});

test('verify-pool-independence refuses without TEST_DATABASE_URL and does not read .env', () => {
  withFakeEnv((cwd) => {
    const child = runCli('verify-pool-independence.js', [], cwd);
    assert.equal(child.status, 1);
    assert.match(child.stderr, /PI-1 GATE FAILED: TEST_DATABASE_URL is not set/);
    assert.match(child.stderr, /does not load \.env/);
    assertNoConnectionAttempt(child, 'verify-pool-independence.js');
  });
});
