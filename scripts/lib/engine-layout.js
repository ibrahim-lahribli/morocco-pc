'use strict';

/**
 * The engine-layout invariant behind `verify-docs` check 6 (step 6d, R-35).
 * Only test files may live in stage directories, so a barrel or re-export
 * cannot exist there; content analysis is intentionally not attempted.
 *
 * `src/recommendation/` was the engine until steps 4B-6 moved every module into
 * the two packages and step 6d deleted the 57 old-path identity shims. What
 * remains is exactly `ingestion/` (the eight modules RFC §11.2 assigns to no
 * package) plus nine stage directories holding only their `*.test.js` files.
 * The check is therefore structural, over names and entry types:
 *
 * - the root holds exactly the nine stage directories and `ingestion/`;
 * - each stage directory holds only regular files ending in `.test.js`;
 * - `ingestion/` holds exactly its eight implementation files and their tests,
 *   by relative name.
 *
 * It FAILS CLOSED on every other shape (an unexpected or missing entry, a
 * subdirectory, a symlink, a non-test file), and every problem names the
 * offending path. `inspectEngineLayout` is pure over a listing of
 * `{ path, type }` entries (`type` is `file`, `dir`, `symlink` or `other`), so
 * both directions are unit-tested without touching the filesystem; the thin
 * `listEngineLayout` adapter produces that listing for the caller.
 */

const fs = require('fs');
const path = require('path');

const STAGES = [
  'assembly',
  'candidates',
  'filtering',
  'offers',
  'orchestrator',
  'persistence',
  'query',
  'ranking',
  'scoring',
];

const INGESTION_DIR = 'ingestion';

// The eight modules RFC §11.2 assigns to no package, and the tests that stayed
// beside them. Both lists are exact: a new file is a change to the RFC, not a
// layout the gate may accept silently.
const INGESTION_IMPLEMENTATION = [
  'adapters/manual.js',
  'apply.js',
  'index.js',
  'listings.js',
  'matching.js',
  'plan.js',
  'promotion.js',
  'run.js',
];

const INGESTION_TESTS = [
  'adapters/manual.test.js',
  'listings.test.js',
  'matching.test.js',
  'plan.test.js',
  'promotion.test.js',
];

const INGESTION_FILES = new Set(
  INGESTION_IMPLEMENTATION.concat(INGESTION_TESTS).map((name) => INGESTION_DIR + '/' + name)
);

/** Every directory that has to exist because an expected ingestion file is inside it. */
function expectedIngestionDirs() {
  const dirs = new Set([INGESTION_DIR]);
  for (const relative of INGESTION_IMPLEMENTATION.concat(INGESTION_TESTS)) {
    const parts = (INGESTION_DIR + '/' + relative).split('/');
    for (let index = 1; index < parts.length; index += 1) {
      dirs.add(parts.slice(0, index).join('/'));
    }
  }
  return dirs;
}

/**
 * Inspect a tree listing (the production caller passes the listing produced by
 * `listEngineLayout`). Returns the problems found plus the figures the PASS
 * line reports, so a test can assert both directions. Pure: no I/O.
 */
function inspectEngineLayout(listing) {
  const problems = [];
  let scanned = 0;

  if (!Array.isArray(listing)) {
    return { problems: ['src/recommendation/ is missing'], scanned, ingestionModules: 0 };
  }

  const types = new Map();
  for (const entry of listing) {
    types.set(entry.path, entry.type);
  }

  const expectedRoot = STAGES.concat(INGESTION_DIR);
  const rootEntries = [...types.keys()].filter((entryPath) => !entryPath.includes('/'));

  for (const name of expectedRoot) {
    const type = types.get(name);
    if (type === undefined) problems.push('missing directory: ' + name);
    else if (type !== 'dir') problems.push('not a directory: ' + name);
  }
  for (const name of rootEntries) {
    if (!expectedRoot.includes(name)) problems.push('unexpected entry at the legacy root: ' + name);
  }

  for (const stage of STAGES) {
    if (types.get(stage) !== 'dir') continue;
    const prefix = stage + '/';
    for (const [entryPath, type] of types) {
      if (!entryPath.startsWith(prefix)) continue;
      const rest = entryPath.slice(prefix.length);
      if (rest.length === 0) continue;
      if (rest.includes('/')) {
        // An explicitly listed directory is reported below. A nested entry
        // whose parent is absent from the listing is still a violation.
        const top = prefix + rest.split('/')[0];
        const topType = types.get(top);
        if (topType !== 'dir' && topType !== 'symlink') {
          problems.push('unexpected nested entry in a stage directory: ' + entryPath);
        }
        continue;
      }
      if (type === 'dir') {
        problems.push('unexpected subdirectory: ' + entryPath);
        continue;
      }
      if (type === 'symlink') {
        problems.push('unexpected symlink: ' + entryPath);
        continue;
      }
      if (type !== 'file') {
        problems.push('unexpected entry (not a regular file): ' + entryPath);
        continue;
      }
      if (!entryPath.endsWith('.test.js')) {
        problems.push('non-test file in a stage directory: ' + entryPath);
        continue;
      }
      scanned += 1;
    }
  }

  const ingestionDirs = expectedIngestionDirs();
  const seen = new Set();
  const ingestionPrefix = INGESTION_DIR + '/';
  for (const [entryPath, type] of types) {
    if (!entryPath.startsWith(ingestionPrefix)) continue;
    if (type === 'symlink') {
      problems.push('unexpected symlink: ' + entryPath);
      continue;
    }
    if (type === 'dir') {
      if (!ingestionDirs.has(entryPath)) problems.push('unexpected directory: ' + entryPath);
      continue;
    }
    if (type !== 'file') {
      problems.push('unexpected entry in ingestion/: ' + entryPath);
      continue;
    }
    if (!INGESTION_FILES.has(entryPath)) {
      problems.push('unexpected file in ingestion/: ' + entryPath);
      continue;
    }
    seen.add(entryPath);
  }
  for (const entryPath of INGESTION_FILES) {
    if (!seen.has(entryPath)) problems.push('missing expected ingestion file: ' + entryPath);
  }

  let ingestionModules = 0;
  for (const relative of INGESTION_IMPLEMENTATION) {
    if (seen.has(ingestionPrefix + relative)) ingestionModules += 1;
  }

  if (scanned === 0) problems.push('no stage test files scanned (a vacuous pass is not a pass)');

  return { problems, scanned, ingestionModules };
}

/**
 * Walk one tree and return the `{ path, type }` listing `inspectEngineLayout`
 * consumes. Relative paths use `/` so the pure rule is platform-independent. A
 * symlink is reported as `symlink` and never followed.
 */
function listEngineLayout(base) {
  if (!fs.existsSync(base) || !fs.statSync(base).isDirectory()) return null;

  const listing = [];
  const walk = (dir, prefix) => {
    for (const dirent of fs.readdirSync(dir, { withFileTypes: true })) {
      const entryPath = prefix ? prefix + '/' + dirent.name : dirent.name;
      let type = 'other';
      if (dirent.isSymbolicLink()) type = 'symlink';
      else if (dirent.isDirectory()) type = 'dir';
      else if (dirent.isFile()) type = 'file';
      listing.push({ path: entryPath, type });
      if (type === 'dir') walk(path.join(dir, dirent.name), entryPath);
    }
  };
  walk(base, '');
  return listing;
}

module.exports = {
  STAGES,
  INGESTION_DIR,
  INGESTION_IMPLEMENTATION,
  INGESTION_TESTS,
  inspectEngineLayout,
  listEngineLayout,
};
