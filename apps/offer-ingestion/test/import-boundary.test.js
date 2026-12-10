'use strict';

/**
 * apps/offer-ingestion/test/import-boundary.test.js - the ingestion application
 * never reaches the engine, and nothing else reaches its internals.
 *
 * RFC §12.3's hard rule, stated as a test in the shape of
 * `apps/api/test/unit/import-boundary.test.js`: `apps/offer-ingestion/**` may not
 * require `recommendation-core`, `recommendation-runtime`, or a path under
 * `src/recommendation/`. PR B closes the second half as well: after the CLI moved
 * to `bin/`, no file under `scripts/` may require this application at all - the
 * one named door `scripts-no-offer-ingestion-internals` used to hold open is gone.
 *
 * The third assertion is the dependency boundary the manifest declares: the app's
 * runtime requires exactly `pg`, `dotenv`, `@morocco-pc/database-guard`, Node
 * builtins and its own siblings. A fourth package fails here, which is what keeps
 * "independently installable" a fact rather than a sentence.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const APP_ROOT = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(APP_ROOT, '..', '..');
const ENGINE_ROOT = path.join(REPO_ROOT, 'src', 'recommendation');
const SRC_ROOT = path.join(APP_ROOT, 'src');

const REQUIRE_RE = /require\(\s*['"]([^'"]+)['"]\s*\)/g;

function walk(dir, out) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules') continue;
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

// `node:crypto` and bare `crypto` are the same builtin, and both spellings appear
// in this tree. Anything not in this set is a package.
const BUILTINS = new Set(require('node:module').builtinModules);

function isBuiltin(request) {
  return request.startsWith('node:') || BUILTINS.has(request);
}

function relativeToApp(file) {
  return path.relative(APP_ROOT, file).split(path.sep).join('/');
}

function resolvesIntoEngine(file, request) {
  if (!request.startsWith('.')) return false;
  const resolved = path.resolve(path.dirname(file), request);
  return resolved === ENGINE_ROOT || resolved.startsWith(ENGINE_ROOT + path.sep);
}

test('no application module imports the engine by path or package', () => {
  // Every runtime file, not just src/: bin/ and gates/ are part of the app too.
  const files = walk(path.join(APP_ROOT, 'bin'), [])
    .concat(walk(SRC_ROOT, []))
    .concat(walk(path.join(APP_ROOT, 'gates'), []));
  assert.ok(files.length > 0, 'the application tree must not be empty');

  const violations = [];
  for (const file of files) {
    for (const request of requiresIn(file)) {
      const isEnginePackage = request.startsWith('@morocco-pc/recommendation-')
        || request === 'recommendation-core'
        || request === 'recommendation-runtime';
      if (isEnginePackage || resolvesIntoEngine(file, request)) {
        violations.push(relativeToApp(file) + ' -> ' + request);
      }
    }
  }
  assert.deepEqual(violations, []);
});

test('the runtime requires only pg, dotenv, the guard, builtins and its own siblings', () => {
  const allowedPackages = new Set(['pg', 'dotenv', '@morocco-pc/database-guard']);
  const files = walk(path.join(APP_ROOT, 'bin'), [])
    .concat(walk(SRC_ROOT, []))
    .concat(walk(path.join(APP_ROOT, 'gates'), []));

  const unknown = [];
  for (const file of files) {
    for (const request of requiresIn(file)) {
      if (request.startsWith('.') || isBuiltin(request)) continue;
      if (allowedPackages.has(request)) continue;
      unknown.push(relativeToApp(file) + ' -> ' + request);
    }
  }
  assert.deepEqual(unknown, [], 'the app declares three packages and requires nothing else');
});

test('no script requires the application: PR B closed the last door', () => {
  const scriptsRoot = path.join(REPO_ROOT, 'scripts');
  const files = walk(scriptsRoot, []);
  assert.ok(files.length > 0);

  const importers = [];
  for (const file of files) {
    for (const request of requiresIn(file)) {
      if (!request.startsWith('.')) continue;
      const resolved = path.resolve(path.dirname(file), request);
      if (resolved === APP_ROOT || resolved.startsWith(APP_ROOT + path.sep)) {
        importers.push(path.relative(REPO_ROOT, file).split(path.sep).join('/'));
      }
    }
  }
  assert.deepEqual(importers, [], 'scripts/ must not reach into the ingestion application');
});
