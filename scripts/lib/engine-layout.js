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
 * - Identity re-exports are judged on a TOKEN STREAM, not on characters: the
 *   file is tokenized first, so comments vanish and string, template and regex
 *   literals become opaque. A stage file counts as a shim when it publishes a
 *   package module (`packages/recommendation-*` or `@morocco-pc/recommendation-*`)
 *   through `module.exports`, `module.exports.<name>`, `exports.<name>` or
 *   `exports['<name>']`. What the file publishes decides: running a test does
 *   not exempt it, a comment cannot hide it, `require (` with a space is still a
 *   require, and a source-text fixture inside a string is not a publication.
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

// Two facts have to be read out of a file as JAVASCRIPT, not as characters:
// what it publishes, and whether it reaches a package module. Both shapes have
// a trap when matched as text. `module.exports = require ('...packages/...')`
// slips past a `require(` pattern that allows no space, `module.exports.core =
// require(...)` publishes under a subpath, and a fixture string such as
// `"; module.exports = require('../packages/recommendation-core');"` makes an
// anchored text pattern fire on a file that publishes nothing. So the file is
// TOKENIZED first: comments vanish, and string, template and regex literals
// become opaque single tokens. The two facts are then read off the token stream,
// where whitespace no longer exists and literal contents are not code.

const IDENT_START = /[A-Za-z_$]/;
const IDENT_PART = /[A-Za-z0-9_$]/;
// Package specifiers, by relative path (as the deleted shims wrote them) or by
// package specifier (as a resurrected shim might).
const PACKAGE_SPECIFIER = /(?:packages\/recommendation-|@morocco-pc\/recommendation-)/;
// After these a `/` opens a regular expression rather than meaning division.
const REGEX_AFTER_PUNCT = new Set(['(', ',', '=', ':', '[', '!', '&', '|', '?', '{', '}', ';',
  '+', '-', '*', '%', '<', '>', '~', '^']);
const REGEX_AFTER_WORD = new Set(['return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete',
  'void', 'case', 'do', 'else', 'yield', 'await']);

function regexAllowed(previous) {
  if (!previous) return true;
  if (previous.type === 'punct') return REGEX_AFTER_PUNCT.has(previous.value);
  if (previous.type === 'ident') return REGEX_AFTER_WORD.has(previous.value);
  return false;
}

/**
 * Minimal JavaScript tokenizer: enough to tell code from literals and comments.
 * Tokens are `{ type, value }`, type being `ident` | `string` | `template` |
 * `regex` | `number` | `punct`. A literal is one opaque token: its contents are
 * never read as statements, so a source-text fixture cannot impersonate code.
 */
function tokenize(source) {
  const tokens = [];
  let previous = null;
  let i = 0;
  const push = (token) => {
    tokens.push(token);
    previous = token;
  };
  while (i < source.length) {
    const ch = source[i];
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    if (ch === '/' && source[i + 1] === '/') {
      while (i < source.length && source[i] !== '\n') i += 1;
      continue;
    }
    if (ch === '/' && source[i + 1] === '*') {
      const end = source.indexOf('*/', i + 2);
      i = end === -1 ? source.length : end + 2;
      continue;
    }
    if (ch === '"' || ch === "'") {
      let value = '';
      let j = i + 1;
      while (j < source.length && source[j] !== ch && source[j] !== '\n') {
        if (source[j] === '\\') {
          value += source[j + 1] === undefined ? '' : source[j + 1];
          j += 2;
          continue;
        }
        value += source[j];
        j += 1;
      }
      push({ type: 'string', value });
      i = j + 1;
      continue;
    }
    if (ch === '`') {
      let j = i + 1;
      while (j < source.length && source[j] !== '`') {
        j += source[j] === '\\' ? 2 : 1;
      }
      push({ type: 'template', value: source.slice(i + 1, j) });
      i = j + 1;
      continue;
    }
    if (ch === '/' && regexAllowed(previous)) {
      let j = i + 1;
      let inClass = false;
      while (j < source.length && source[j] !== '\n') {
        const current = source[j];
        if (current === '\\') {
          j += 2;
          continue;
        }
        if (current === '[') inClass = true;
        else if (current === ']') inClass = false;
        else if (current === '/' && !inClass) break;
        j += 1;
      }
      push({ type: 'regex', value: source.slice(i, j + 1) });
      i = j + 1;
      continue;
    }
    if (IDENT_START.test(ch)) {
      let j = i + 1;
      while (j < source.length && IDENT_PART.test(source[j])) j += 1;
      push({ type: 'ident', value: source.slice(i, j) });
      i = j;
      continue;
    }
    if (/[0-9]/.test(ch)) {
      let j = i + 1;
      while (j < source.length && /[0-9A-Za-z._]/.test(source[j])) j += 1;
      push({ type: 'number', value: source.slice(i, j) });
      i = j;
      continue;
    }
    push({ type: 'punct', value: ch });
    i += 1;
  }
  return tokens;
}

const isPunct = (token, value) => Boolean(token) && token.type === 'punct' && token.value === value;
const isIdent = (token, value) => Boolean(token) && token.type === 'ident' && token.value === value;
const isName = (token) => Boolean(token) && token.type === 'ident';

/**
 * `module.exports =`, `module.exports.<name> =`, `exports.<name> =`,
 * `exports['<name>'] =` — the shapes that publish a value from this file.
 */
function publishesAt(tokens, index) {
  if (isIdent(tokens[index], 'module') && isPunct(tokens[index + 1], '.') &&
      isIdent(tokens[index + 2], 'exports')) {
    if (isPunct(tokens[index + 3], '=')) return true;
    if (isPunct(tokens[index + 3], '.') && isName(tokens[index + 4]) &&
        isPunct(tokens[index + 5], '=')) {
      return true;
    }
  }
  if (isIdent(tokens[index], 'exports')) {
    if (isPunct(tokens[index + 1], '.') && isName(tokens[index + 2]) &&
        isPunct(tokens[index + 3], '=')) {
      return true;
    }
    if (isPunct(tokens[index + 1], '[') && tokens[index + 2] &&
        tokens[index + 2].type === 'string' && isPunct(tokens[index + 3], ']') &&
        isPunct(tokens[index + 4], '=')) {
      return true;
    }
  }
  return false;
}

/** `require('<specifier>')` — any spacing, any quote style, the package only. */
function requiresPackageAt(tokens, index) {
  const argument = tokens[index + 2];
  const isLiteral = argument && (argument.type === 'string' ||
    (argument.type === 'template' && !argument.value.includes('${')));
  return isIdent(tokens[index], 'require') && isPunct(tokens[index + 1], '(') &&
    Boolean(isLiteral) && PACKAGE_SPECIFIER.test(argument.value) &&
    isPunct(tokens[index + 3], ')');
}

/**
 * True when the file is an old-path re-export of a package module: it publishes
 * a value AND it loads one of the two packages. What it publishes decides —
 * running a test does not exempt it — and the decision is made on tokens, so a
 * string, template, regex or comment cannot hide it either way.
 */
function isIdentityReexport(text) {
  const tokens = tokenize(text);
  let publishes = false;
  let requiresPackage = false;
  for (let index = 0; index < tokens.length && !(publishes && requiresPackage); index += 1) {
    if (!publishes && publishesAt(tokens, index)) publishes = true;
    if (!requiresPackage && requiresPackageAt(tokens, index)) requiresPackage = true;
  }
  return publishes && requiresPackage;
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
  isIdentityReexport,
  inspectEngineLayout,
};
