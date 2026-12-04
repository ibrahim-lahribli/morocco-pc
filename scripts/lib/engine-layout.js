'use strict';

/**
 * The legacy-tree layout invariant (verify-docs check 6) after the shim
 * retirement: step 6d (R-35) deleted the last 57 old-path identity shims and
 * the `core-entry.js` depth adapter, so `src/recommendation/` may now hold
 * exactly `ingestion/` (the eight modules RFC §11.2 assigns to no package) plus
 * the nine stage directories, each holding only the stage test files that
 * stayed beside their old paths.
 *
 * The check FAILS CLOSED on every shape it does not recognize. In particular:
 *
 * - EVERY entry directly under `src/recommendation/` is judged, not only the
 *   directories. A stray root-level file (a resurrected shim, an
 *   implementation file, the retired `core-entry.js`) is a problem, and so is
 *   a symlink, which is neither a directory nor a regular file.
 * - Identity re-exports are judged on the code that remains after BOTH comment
 *   forms are removed, so a comment-prefixed re-export cannot evade the
 *   detector. A stage file counts as a shim when it publishes a package module
 *   (`packages/recommendation-*` or `@morocco-pc/recommendation-*`) through
 *   `module.exports`/`exports.<name>`. What the file publishes decides: running
 *   a test does not exempt it, and an inline comment does not hide it. A
 *   publication is judged as a STATEMENT at the start of a line, so a test that
 *   asserts about source text is not mistaken for a re-export.
 * - A scan that found nothing to inspect is a problem, never a pass.
 *
 * No dependencies beyond Node built-ins: verify-docs requires this module.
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
const IMPLEMENTATION_DIR = 'ingestion';
const INGESTION_MODULES = 8;
const RETIRED_ROOT_FILES = ['core-entry.js'];

// A require of either package, by relative path (as the deleted shims did) or
// by package specifier (as a resurrected shim might).
const PACKAGE_REQUIRE =
  /require\(\s*['"][^'"]*(?:packages\/recommendation-|@morocco-pc\/recommendation-)[^'"]*['"]\s*\)/;
// What a file PUBLISHES decides, not whether it also runs a test. A legitimate
// stage test imports a package module with `const x = require(...)` and publishes
// nothing, so it is safe by construction; exempting every file that contains a
// `test(` call would let a real test declaration carry a `module.exports =
// require('...packages/recommendation-...')` past the gate.

/** Remove block comments and whole-line `//` comments, then trim. */
function stripComments(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*\/\/.*$/, ''))
    .join('\n')
    .trim();
}

// A publication is a STATEMENT, so it starts the line or follows a `;` on it.
// That anchoring is what keeps a test that inspects source text from being read
// as publishing: `assert.match(src, /module\.exports = \{ x \}/)` and
// `src.includes('module.exports = { x };')` both mention it inside an argument,
// where the preceding character is neither the line start nor `;`. A regex
// literal's quote characters must not be mistaken for string literals.
const PUBLISHES =
  /(?:^|;)\s*(?:module\.exports\s*=|exports\s*(?:\.[A-Za-z0-9_$]+|\s*\[))/;

/** True when the file is an old-path re-export of a package module. */
function isIdentityReexport(text) {
  const code = stripComments(text);
  const publishes = code.split('\n').some((line) => PUBLISHES.test(line.trim()));
  return publishes && PACKAGE_REQUIRE.test(code);
}

function countImplementationFiles(dir) {
  if (!fs.existsSync(dir)) return 0;
  let count = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) count += countImplementationFiles(full);
    else if (entry.name.endsWith('.js') && !entry.name.endsWith('.test.js')) count += 1;
  }
  return count;
}

/**
 * Inspect one legacy tree (the production caller passes
 * `<repo>/src/recommendation`). Returns the problems found, plus the figures
 * the PASS line reports, so a test can assert both directions.
 */
function inspectEngineLayout(base) {
  const problems = [];
  let scanned = 0;
  let rootFiles = 0;
  let ingestionModules = 0;

  if (!fs.existsSync(base) || !fs.statSync(base).isDirectory()) {
    return { problems: ['src/recommendation/ is missing'], scanned, rootFiles, ingestionModules };
  }

  const entries = fs.readdirSync(base, { withFileTypes: true });
  const dirs = entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
  const otherEntries = entries.filter((entry) => !entry.isDirectory()).map((entry) => entry.name).sort();
  rootFiles = otherEntries.length;

  const expected = [...STAGES, IMPLEMENTATION_DIR].sort();
  for (const name of expected) {
    if (!dirs.includes(name)) problems.push('missing directory: ' + name);
  }
  for (const name of dirs) {
    if (!expected.includes(name)) problems.push('unexpected directory: ' + name);
  }
  for (const name of otherEntries) {
    if (RETIRED_ROOT_FILES.includes(name)) {
      problems.push(name + ' still present at the legacy root (retired by step 6d)');
    } else {
      problems.push('unexpected entry at the legacy root: ' + name);
    }
  }

  for (const stage of STAGES) {
    if (!dirs.includes(stage)) continue;
    const dir = path.join(base, stage);
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        problems.push('unexpected subdirectory: ' + stage + '/' + entry.name);
        continue;
      }
      if (!entry.isFile()) {
        problems.push('unexpected entry (not a regular file): ' + stage + '/' + entry.name);
        continue;
      }
      if (!entry.name.endsWith('.js')) {
        problems.push('non-test file left in a stage directory: ' + stage + '/' + entry.name);
        continue;
      }
      scanned += 1;
      if (entry.name === 'index.js') {
        problems.push('stage barrel survives: ' + stage + '/index.js');
      } else if (!entry.name.endsWith('.test.js')) {
        problems.push('implementation file left in the legacy tree: ' + stage + '/' + entry.name);
      } else if (isIdentityReexport(fs.readFileSync(full, 'utf8'))) {
        problems.push('identity re-export survives: ' + stage + '/' + entry.name);
      }
    }
  }

  // Recursive: RFC §11.2's eight modules include ingestion/adapters/manual.js.
  ingestionModules = countImplementationFiles(path.join(base, IMPLEMENTATION_DIR));
  if (ingestionModules !== INGESTION_MODULES) {
    problems.push('ingestion/ holds ' + ingestionModules + ' implementation file(s), expected ' +
      INGESTION_MODULES);
  }

  if (scanned === 0) problems.push('no stage files scanned (a vacuous pass is not a pass)');

  return { problems, scanned, rootFiles, ingestionModules };
}

module.exports = {
  STAGES,
  IMPLEMENTATION_DIR,
  INGESTION_MODULES,
  RETIRED_ROOT_FILES,
  stripComments,
  isIdentityReexport,
  inspectEngineLayout,
};
