'use strict';

/**
 * apps/api/test/unit/db-guard-package.test.js - the DB launcher and the API's
 * pool reach the write-target guard through the PACKAGE, and it still refuses a
 * shared-looking target.
 *
 * Why a second guard test exists: apps/api/test/unit/db-guard.test.js pins
 * `resolvePoolConfig` (the API's pool). This file pins the layer below it - the
 * exact entry `npm run test:api:db` is executed through,
 * apps/api/test/run-db-tests.js, which since step 6b reaches the guard by
 * specifier (@morocco-pc/database-guard) instead of by relative path. A broken
 * link or an accidental copy of the package would leave db-guard.test.js green
 * (db.js resolves from the same node_modules) while the launcher that stands
 * between a write-capable suite and the shared database loaded something else.
 *
 * DB-FREE: pure function calls. The guard takes the env object it is given,
 * parses strings and never connects; nothing here opens a socket or reads .env.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const guard = require('@morocco-pc/database-guard');

const SHARED = 'postgres://api:secret@shared.example.com:5432/neondb';
const SHARED_POOLER = 'postgres://api:secret@shared-pooler.example.com:5432/neondb';
const ISOLATED = 'postgres://api:secret@test-branch.example.net:5432/neondb';

test('run-db-tests.js reaches the guard by package specifier, not by path', () => {
  const source = fs.readFileSync(path.resolve(__dirname, '..', 'run-db-tests.js'), 'utf8');
  assert.ok(source.includes("require('@morocco-pc/database-guard')"),
    'the launcher must require the package');
  assert.equal(source.includes('packages/database-guard/src'), false,
    'the launcher must not reach the guard by relative path');
});

test('an unset TEST_DATABASE_URL is refused before anything can connect', () => {
  assert.throws(() => guard.resolveTestDbUrl({ DATABASE_URL: SHARED }),
    /TEST_DATABASE_URL is not set/);
});

test('a TEST_DATABASE_URL on the shared endpoint is refused, pooled spelling included', () => {
  assert.throws(() => guard.resolveTestDbUrl({ DATABASE_URL: SHARED, TEST_DATABASE_URL: SHARED }),
    /must not target the shared database/);
  assert.throws(
    () => guard.resolveTestDbUrl({ DATABASE_URL: SHARED, TEST_DATABASE_URL: SHARED_POOLER }),
    /must not target the shared database/);
});

test('an obviously isolated test branch is accepted, with the documented timeout', () => {
  const config = guard.resolveTestDbUrl({ DATABASE_URL: SHARED, TEST_DATABASE_URL: ISOLATED });
  assert.equal(config.connectionString, ISOLATED);
  assert.equal(config.connectionTimeoutMillis, guard.CONNECTION_TIMEOUT_MILLIS);
});

test('the package entry is the same module the launcher loads', () => {
  assert.equal(typeof guard.resolveTestDbUrl, 'function');
  assert.equal(require.resolve('@morocco-pc/database-guard'),
    require.resolve('../../../../packages/database-guard/src/index.js'));
});
