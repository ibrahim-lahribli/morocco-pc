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
// Every child also preloads a hook (--require) that fails the test on any
// attempt to load dotenv, call process.loadEnvFile, or read a `.env` file.
// The fake `.env` in the temp cwd catches default cwd loads; the hook catches
// explicit paths too, including paths relative to `__dirname`.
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

function hookSource(logPath) {
  return [
    "'use strict';",
    "const fs = require('node:fs');",
    "const path = require('node:path');",
    "const Module = require('node:module');",
    'const LOG = ' + JSON.stringify(logPath) + ';',
    'function violation(what) {',
    "  try { fs.appendFileSync(LOG, what + '\\n'); } catch (_) {}",
    "  throw new Error('DOTENV_HOOK: blocked ' + what);",
    '}',
    'const originalLoad = Module._load;',
    'Module._load = function (request) {',
    "  if (typeof request === 'string' && (request === 'dotenv' || request.startsWith('dotenv/') || request === 'node:dotenv')) {",
    "    violation('require(' + request + ')');",
    '  }',
    '  const loaded = originalLoad.apply(this, arguments);',
    "  if (request === 'fs/promises' || request === 'node:fs/promises') return fs.promises;",
    '  return loaded;',
    '};',
    'process.loadEnvFile = function () {',
    "  violation('process.loadEnvFile()');",
    '};',
    'function isEnvFile(target) {',
    "  if (typeof target !== 'string' && !Buffer.isBuffer(target) && !(target instanceof URL)) return false;",
    "  const text = Buffer.isBuffer(target) ? target.toString() : String(target);",
    '  const base = path.basename(text);',
    "  return base === '.env' || base.endsWith('.env') || (base.startsWith('.env.') && !base.endsWith('.example'));",
    '}',
    'function wrap(name) {',
    '  const original = fs[name];',
    "  if (typeof original !== 'function') return;",
    '  fs[name] = function (target) {',
    "    if (isEnvFile(target)) violation('fs.' + name + '(' + String(target) + ')');",
    '    return original.apply(this, arguments);',
    '  };',
    '}',
    "['readFileSync', 'readFile', 'createReadStream', 'openSync', 'open'].forEach(wrap);",
    'if (fs.promises) {',
    "  for (const name of ['readFile', 'open']) {",
    '    const original = fs.promises[name];',
    "    if (typeof original !== 'function') continue;",
    '    fs.promises[name] = function (target) {',
    "      if (isEnvFile(target)) violation('fs.promises.' + name + '(' + String(target) + ')');",
    '      return original.apply(this, arguments);',
    '    };',
    '  }',
    '}',
    '',
  ].join('\n');
}

function withFakeEnv(run) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'db-scripts-no-dotenv-'));
  const hookPath = path.join(dir, 'no-dotenv-hook.js');
  const logPath = path.join(dir, 'hook-violations.log');
  fs.writeFileSync(path.join(dir, '.env'), FAKE_ENV);
  fs.writeFileSync(hookPath, hookSource(logPath));
  try {
    return run(dir, hookPath, logPath);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function runCli(script, args, cwd, hookPath) {
  return spawnSync(
    process.execPath,
    ['--require', hookPath, path.join(REPO_ROOT, 'scripts', script)].concat(args || []),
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

function assertHookClean(logPath, label) {
  if (!fs.existsSync(logPath)) return;
  assert.fail(label + ' tried to load .env: ' + fs.readFileSync(logPath, 'utf8').trim());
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
    withFakeEnv((cwd, hookPath, logPath) => {
      const child = runCli(script, [], cwd, hookPath);
      assertHookClean(logPath, script);
      assert.equal(child.status, 1);
      assert.match(child.stderr, /ERROR: DATABASE_URL is not set in the environment/);
      assertNoConnectionAttempt(child, script);
    });
  });
}

test('measure-db-roundtrip refuses without the target variable and does not read .env', () => {
  withFakeEnv((cwd, hookPath, logPath) => {
    for (const [args, name] of [[[], 'DATABASE_URL'], [['--target=env:TEST_DATABASE_URL'], 'TEST_DATABASE_URL']]) {
      const child = runCli('measure-db-roundtrip.js', args, cwd, hookPath);
      assertHookClean(logPath, 'measure-db-roundtrip.js');
      assert.equal(child.status, 1, args.join(' '));
      assert.match(child.stderr, new RegExp('db-roundtrip: ' + name + ' is not set in the environment'));
      assertNoConnectionAttempt(child, 'measure-db-roundtrip.js');
    }
  });
});

test('verify-migrations-replay refuses --test-db without variables and lists on --dry-run', () => {
  withFakeEnv((cwd, hookPath, logPath) => {
    const replay = runCli('verify-migrations-replay.js', ['--test-db'], cwd, hookPath);
    assertHookClean(logPath, 'verify-migrations-replay.js --test-db');
    assert.equal(replay.status, 1);
    assert.match(replay.stderr, /ERROR: TEST_DATABASE_URL is not set/);
    assertNoConnectionAttempt(replay, 'verify-migrations-replay.js');

    const dry = runCli('verify-migrations-replay.js', ['--dry-run'], cwd, hookPath);
    assertHookClean(logPath, 'verify-migrations-replay.js --dry-run');
    assert.equal(dry.status, 0, dry.stderr);
    assert.match(dry.stdout, /no database contacted/);
    assert.match(dry.stdout, /001_extensions\.sql/);
  });
});

test('verify-pool-independence refuses without TEST_DATABASE_URL and does not read .env', () => {
  withFakeEnv((cwd, hookPath, logPath) => {
    const child = runCli('verify-pool-independence.js', [], cwd, hookPath);
    assertHookClean(logPath, 'verify-pool-independence.js');
    assert.equal(child.status, 1);
    assert.match(child.stderr, /PI-1 GATE FAILED: TEST_DATABASE_URL is not set/);
    assert.match(child.stderr, /does not load \.env/);
    assertNoConnectionAttempt(child, 'verify-pool-independence.js');
  });
});
