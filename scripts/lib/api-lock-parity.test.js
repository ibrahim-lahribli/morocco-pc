'use strict';

// scripts/lib/api-lock-parity.test.js - the root install and the API's own
// install must resolve the SAME version of every shared runtime dependency.
//
// Why this is a gate and not a nicety: apps/api is its own npm project (step
// 6a), so it carries its own lockfile, and step 6b made that project the thing
// the deployment image installs. Two locks are two chances to drift. The served
// OpenAPI document is produced by @fastify/swagger inside buildApp() and
// byte-compared against contract/openapi-1.10.0.json by
// apps/api/test/unit/openapi-snapshot.test.js, so a swagger upgrade on ONE side
// can change the document the API serves while the other side still pins the old
// bytes - a contract failure whose cause is a version skew, not a code change.
// The other names are shared for the same class of reason: fastify and typebox
// shape what is validated and documented, pg what is queried, @sentry/node what
// is reported when it breaks.
//
// SCOPE: the resolved versions only, and only these seven. The two manifests may
// keep different RANGE spellings; what must not differ is what npm installed.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');

/** Dependencies the repository and the API both install at runtime. */
const SHARED = [
  'fastify',
  '@fastify/swagger',
  '@fastify/cors',
  '@fastify/rate-limit',
  '@sinclair/typebox',
  'pg',
  '@sentry/node',
];

/** The three local packages apps/api depends on by `file:` path. */
const LOCAL_PACKAGES = [
  '@morocco-pc/recommendation-core',
  '@morocco-pc/recommendation-runtime',
  '@morocco-pc/database-guard',
];

function readLock(relative) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, relative), 'utf8'));
}

function versionOf(lock, name) {
  const entry = lock.packages && lock.packages['node_modules/' + name];
  return entry && entry.version;
}

const rootLock = readLock('package-lock.json');
const apiLock = readLock('apps/api/package-lock.json');

test('every shared runtime dependency resolves to one version in both lockfiles', () => {
  const rows = SHARED.map((name) => ({
    name,
    root: versionOf(rootLock, name),
    api: versionOf(apiLock, name),
  }));

  for (const row of rows) {
    assert.ok(row.root, row.name + ' is missing from the root lockfile');
    assert.ok(row.api, row.name + ' is missing from apps/api/package-lock.json');
  }

  const drifted = rows
    .filter((row) => row.root !== row.api)
    .map((row) => row.name + ': root ' + row.root + ' != api ' + row.api);

  assert.deepEqual(drifted, [],
    'the API and the repository must resolve one version: a @fastify/swagger skew changes the served document');
});

test('apps/api pins the three local packages as file: dependencies, installed as links', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'apps/api/package.json'), 'utf8'));

  for (const name of LOCAL_PACKAGES) {
    const declared = String(manifest.dependencies[name]);
    assert.match(declared, /^file:\.\.\/\.\.\/packages\//,
      name + ' must stay a file: dependency on ../../packages');

    const entry = apiLock.packages['node_modules/' + name];
    assert.ok(entry && entry.link === true, name + ' must be installed as a link, not a copy');
    assert.equal(entry.resolved, declared.replace(/^file:/, ''),
      name + ' link target must match the declared path');
  }
});
