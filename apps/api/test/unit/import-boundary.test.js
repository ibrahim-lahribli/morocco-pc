'use strict';

/**
 * apps/api/test/unit/import-boundary.test.js - the API talks to the engine
 * through the extracted PACKAGES, and to PostgreSQL through db.js, and through
 * nothing else.
 *
 * Step 6b moved every engine import from a path inside `src/recommendation/` to
 * a package specifier, so the rule is stated in the packages' own vocabulary:
 * engine.js names the published subpaths of `@morocco-pc/recommendation-runtime`
 * and `@morocco-pc/recommendation-core`, and every other module under
 * apps/api/src names neither those nor a path into `src/recommendation/`.
 *
 * The old path rule is kept even though the API no longer uses it: the shims
 * under `src/recommendation/**` still exist during step 6, so a relative import
 * would still RESOLVE - and would silently re-couple the API to the repository
 * tree its image no longer ships.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const API_SRC = path.resolve(__dirname, '..', '..', 'src');
const ENGINE_ROOT = path.resolve(API_SRC, '..', '..', '..', 'src', 'recommendation');

/** The published subpaths engine.js requires, sorted the way the test compares. */
const ENGINE_PACKAGE_SPECIFIERS = [
  '@morocco-pc/recommendation-core/assembly',
  '@morocco-pc/recommendation-core/candidates',
  '@morocco-pc/recommendation-core/retention',
  '@morocco-pc/recommendation-core/scoring',
  '@morocco-pc/recommendation-runtime/loaders',
  '@morocco-pc/recommendation-runtime/orchestrator',
];

/** Any specifier that names the engine packages: root entry or subpath. */
const ENGINE_PACKAGE_PREFIX = '@morocco-pc/recommendation-';

const REQUIRE_RE = /require\(\s*['"]([^'"]+)['"]\s*\)/g;

function walk(dir, out) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full, out);
    } else if (entry.name.endsWith('.js')) {
      out.push(full);
    }
  }
  return out;
}

function requiresIn(file) {
  const source = fs.readFileSync(file, 'utf8');
  const requests = [];
  let match = REQUIRE_RE.exec(source);
  while (match !== null) {
    requests.push(match[1]);
    match = REQUIRE_RE.exec(source);
  }
  REQUIRE_RE.lastIndex = 0;
  return requests;
}

function relativeToApiSrc(file) {
  return path.relative(API_SRC, file).split(path.sep).join('/');
}

function resolvesIntoEngine(file, request) {
  if (!request.startsWith('.')) {
    return false;
  }
  const resolved = path.resolve(path.dirname(file), request);
  return resolved === ENGINE_ROOT || resolved.startsWith(ENGINE_ROOT + path.sep);
}

test('no API module imports a path inside the old engine tree', () => {
  const files = walk(API_SRC, []);
  assert.ok(files.length > 0, 'the API source tree must not be empty');

  const violations = [];
  for (const file of files) {
    for (const request of requiresIn(file)) {
      if (resolvesIntoEngine(file, request)) {
        violations.push(relativeToApiSrc(file) + ' -> ' + request);
      }
    }
  }

  assert.deepEqual(violations, []);
});

test('the engine packages are reachable from exactly one module: engine.js', () => {
  const files = walk(API_SRC, []);
  const importers = files
    .filter((file) => requiresIn(file).some((request) => request.startsWith(ENGINE_PACKAGE_PREFIX)))
    .map(relativeToApiSrc);

  assert.deepEqual(importers, ['engine.js']);
});

test('engine.js requires exactly the six published subpaths it needs', () => {
  const requests = requiresIn(path.join(API_SRC, 'engine.js'))
    .filter((request) => request.startsWith(ENGINE_PACKAGE_PREFIX))
    .sort();

  // Two runtime subpaths and four core subpaths, and no ROOT entry: a
  // `require('@morocco-pc/recommendation-core')` would pull the whole nine-
  // namespace barrel onto the API's load path, which is not what the boundary
  // promises. The assertion is exact rather than a subset, so a seventh import
  // has to be a deliberate edit here.
  assert.deepEqual(requests, ENGINE_PACKAGE_SPECIFIERS);
});

test('pg is required only by db.js - all other SQL goes through the repository seam', () => {
  const files = walk(API_SRC, []);
  const requirers = files
    .filter((file) => fs.readFileSync(file, 'utf8').includes("require('pg')"))
    .map(relativeToApiSrc);

  assert.deepEqual(requirers, ['db.js']);
});

test('the HTTP layer (app.js and routes) never imports the engine or the repository directly', () => {
  const guarded = [path.join(API_SRC, 'app.js')].concat(walk(path.join(API_SRC, 'routes'), []));
  assert.ok(guarded.length >= 4);

  for (const file of guarded) {
    const source = fs.readFileSync(file, 'utf8');
    assert.ok(!source.includes('src/recommendation'), relativeToApiSrc(file) + ' must not import the engine by path');
    assert.ok(!source.includes(ENGINE_PACKAGE_PREFIX), relativeToApiSrc(file) + ' must not import the engine packages');
    assert.ok(!/require\(\s*['"]\.\.?\/engine['"]\s*\)/.test(source), relativeToApiSrc(file) + ' must not import engine.js');
    assert.ok(!/require\(\s*['"]\.\.?\/repository['"]\s*\)/.test(source), relativeToApiSrc(file) + ' must not import repository.js');
  }
});
