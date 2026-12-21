'use strict';

// packages/recommendation-runtime/test/core-reach.test.js — the R-44 gate.
//
// What it proves:
//   1. every JavaScript source file under packages/recommendation-runtime/src/
//      reaches the core package from exactly one place: src/core-entry.js. Any
//      other file that names the package, or whose relative specifier resolves
//      inside packages/recommendation-core, fails with its file and line;
//   2. src/core-entry.js reaches core through exactly one specifier, the exact
//      string '../../recommendation-core'. A second core path, a deep path
//      (../../recommendation-core/src/...) or a bare package specifier fails;
//   3. the sibling-directory invariant holds: the specifier resolves into
//      packages/recommendation-core, whose package.json name is
//      @morocco-pc/recommendation-core and whose main is src/index.js.
//
// This gate does NOT replace boundary.test.js or boundary-scanner.js: the
// boundary scanner still forbids every bare third-party module and every deep
// core path, and the manifest still declares no dependencies. This gate pins
// the single relative door that remains (DECISIONS.md E1: direction is
// enforced, specifier form is not). It reuses the scanner's lexer and source
// listing; it adds no third-party rule of its own.
//
// Accepted limitation (R-44 closure): the relative path goes through core's
// `main`, so core's `exports` map is NOT consulted at load time. The exact
// specifier assertion below is what catches a change inside core-entry.js.
//
// DB-free and dependency-free: node:test + node:assert only.
//   npm test                       (from the package)
//   npm run test:runtime           (from the repo root)

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');

const { lex, listSourceFiles } = require('./boundary-scanner');

const PACKAGE_ROOT = path.resolve(__dirname, '..');
const SRC_ROOT = path.join(PACKAGE_ROOT, 'src');
const CORE_ROOT = path.resolve(PACKAGE_ROOT, '..', 'recommendation-core');
const CORE_NAME = '@morocco-pc/recommendation-core';
const CORE_ENTRY = path.join(SRC_ROOT, 'core-entry.js');
const EXPECTED_SPECIFIER = '../../recommendation-core';
const CORE_NAME_FRAGMENT = 'recommendation-core';

function realpathOrNull(target) {
  try {
    return fs.realpathSync(target);
  } catch (_err) {
    return null;
  }
}

function isInsideOrEqual(child, parent) {
  const rel = path.relative(parent, child);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function lineOf(source, offset) {
  let line = 1;
  for (let i = 0; i < offset && i < source.length; i++) {
    if (source[i] === '\n') line += 1;
  }
  return line;
}

// Every string literal in `file` that reaches the core package: it names the
// package, or its relative form resolves inside packages/recommendation-core.
// Comments are dropped by the scanner's lexer, so prose cannot trip the gate.
function findCoreReaches(file) {
  const source = fs.readFileSync(file, 'utf8');
  const tokens = lex(source);
  const requireFromFile = createRequire(file);
  const realCoreRoot = realpathOrNull(CORE_ROOT);
  const reaches = [];
  for (const token of tokens) {
    if (token.type !== 'string') continue;
    const value = token.value;
    let reason = null;
    if (value.includes(CORE_NAME_FRAGMENT)) {
      reason = 'specifier names the core package';
    } else if (value.startsWith('.') || path.isAbsolute(value)) {
      let resolved = null;
      try {
        resolved = requireFromFile.resolve(value);
      } catch (_err) {
        resolved = null;
      }
      const real = resolved === null ? null : realpathOrNull(resolved);
      if (real !== null && realCoreRoot !== null && isInsideOrEqual(real, realCoreRoot)) {
        reason = 'resolves inside the core package';
      }
    }
    if (reason !== null) {
      reaches.push({
        file: path.relative(PACKAGE_ROOT, file).split(path.sep).join('/'),
        line: lineOf(source, token.offset),
        specifier: value,
        reason,
      });
    }
  }
  return reaches;
}

function renderReach(reach) {
  return reach.file + ':' + reach.line + ' ' + JSON.stringify(reach.specifier) + ' — ' + reach.reason;
}

describe('recommendation-runtime core reach (R-44)', () => {
  const files = listSourceFiles(SRC_ROOT);

  it('finds the source tree and the core-entry adapter', () => {
    assert.ok(files.length > 0, 'no JavaScript source file found under ' + SRC_ROOT);
    assert.ok(
      files.some((file) => path.resolve(file) === CORE_ENTRY),
      'src/core-entry.js is the single core adapter and must be scanned'
    );
  });

  it('only src/core-entry.js reaches the core package', () => {
    const offenders = files
      .filter((file) => path.resolve(file) !== CORE_ENTRY)
      .flatMap((file) => findCoreReaches(file));
    const rendered = offenders.map(renderReach);
    assert.deepEqual(
      rendered,
      [],
      'only src/core-entry.js may reach packages/recommendation-core; offending files and lines:\n  ' +
        rendered.join('\n  ')
    );
  });

  it("src/core-entry.js reaches core through exactly one specifier, '../../recommendation-core'", () => {
    const reaches = findCoreReaches(CORE_ENTRY);
    const rendered = reaches.map(renderReach);
    assert.equal(
      reaches.length,
      1,
      'src/core-entry.js must have exactly one core reach, got:\n  ' + rendered.join('\n  ')
    );
    assert.equal(
      reaches[0].specifier,
      EXPECTED_SPECIFIER,
      'src/core-entry.js must use the exact specifier ' +
        JSON.stringify(EXPECTED_SPECIFIER) +
        ', got ' +
        JSON.stringify(reaches[0].specifier)
    );
  });

  it('the specifier resolves to the sibling core package by its declared name', () => {
    const requireFromEntry = createRequire(CORE_ENTRY);
    const manifestPath = path.join(CORE_ROOT, 'package.json');
    assert.ok(fs.existsSync(manifestPath), 'the sibling core package manifest is missing: ' + manifestPath);
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    assert.equal(manifest.name, CORE_NAME);
    assert.equal(manifest.main, 'src/index.js');
    const resolved = realpathOrNull(requireFromEntry.resolve(EXPECTED_SPECIFIER));
    assert.equal(
      resolved,
      realpathOrNull(path.join(CORE_ROOT, manifest.main)),
      "the specifier must resolve to packages/recommendation-core's declared main"
    );
  });
});
