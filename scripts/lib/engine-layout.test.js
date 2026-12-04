'use strict';

// The engine-layout invariant behind `verify-docs` check 6 (step 6d, R-35).
// Positive: the shape the post-retirement tree actually has. Negative: every
// shape the check must refuse, including the bypasses the earlier versions let
// through — an unexpected ROOT-LEVEL entry, which the directory filter ignored;
// a COMMENT-PREFIXED identity re-export, which an anchored text match missed;
// a TEST DECLARATION that used to exempt the file scoring the re-export; and the
// two tokenizer cases — `require (` with a space, `module.exports.core =` — plus
// the false positive that made tokenizing necessary: a source-text fixture
// inside a string literal, which is not a publication. The third round added
// the three shapes that needed real lexical context: a re-export inside a
// template interpolation (which executes), a slash that is division because a
// `}` closed an object literal rather than a block, and the bracketed
// `module.exports['name'] =` form.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert');

const { inspectEngineLayout, isIdentityReexport, STAGES } = require('./engine-layout');

const CLEAN_TEST = "'use strict';\n\ntest('something holds', () => {\n  assert.ok(true);\n});\n";

/** A temp tree in the shape the invariant allows. */
function cleanTree() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'engine-layout-'));
  for (const stage of STAGES) {
    fs.mkdirSync(path.join(base, stage), { recursive: true });
    fs.writeFileSync(path.join(base, stage, 'sample.test.js'), CLEAN_TEST);
  }
  const ingestion = path.join(base, 'ingestion');
  fs.mkdirSync(path.join(ingestion, 'adapters'), { recursive: true });
  for (let i = 1; i <= 7; i += 1) {
    fs.writeFileSync(path.join(ingestion, 'module-' + i + '.js'), 'module.exports = {};\n');
  }
  fs.writeFileSync(path.join(ingestion, 'adapters', 'manual.js'), 'module.exports = {};\n');
  return base;
}

function withTree(run) {
  const base = cleanTree();
  try {
    run(base);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
}

function layout(base) {
  return inspectEngineLayout(base);
}

test('the post-retirement shape passes and reports its measured figures', () => {
  withTree((base) => {
    const result = layout(base);
    assert.deepStrictEqual(result.problems, []);
    assert.strictEqual(result.scanned, STAGES.length);
    assert.strictEqual(result.rootFiles, 0);
    assert.strictEqual(result.ingestionModules, 8);
  });
});

test('a missing tree fails, and an empty tree never passes vacuously', () => {
  const missing = inspectEngineLayout(path.join(os.tmpdir(), 'engine-layout-does-not-exist'));
  assert.deepStrictEqual(missing.problems, ['src/recommendation/ is missing']);

  withTree((base) => {
    for (const stage of STAGES) {
      fs.rmSync(path.join(base, stage, 'sample.test.js'));
    }
    const result = layout(base);
    assert.ok(result.problems.includes('no stage files scanned (a vacuous pass is not a pass)'));
  });
});

test('a BYPASS: an unexpected root-level file fails (the old filter saw only directories)', () => {
  withTree((base) => {
    fs.writeFileSync(path.join(base, 'persist-ranked.js'), 'module.exports = {};\n');
    const result = layout(base);
    assert.deepStrictEqual(result.problems, ['unexpected entry at the legacy root: persist-ranked.js']);
    assert.strictEqual(result.rootFiles, 1);
  });
});

test('the retired core-entry.js at the root is named as retired', () => {
  withTree((base) => {
    fs.writeFileSync(path.join(base, 'core-entry.js'), "module.exports = require('../../../packages/recommendation-core');\n");
    assert.deepStrictEqual(layout(base).problems, [
      'core-entry.js still present at the legacy root (retired by step 6d)',
    ]);
  });
});

test('an unexpected or missing stage directory fails', () => {
  withTree((base) => {
    fs.mkdirSync(path.join(base, 'explanation'));
    fs.rmSync(path.join(base, 'query'), { recursive: true });
    const result = layout(base);
    assert.ok(result.problems.includes('unexpected directory: explanation'));
    assert.ok(result.problems.includes('missing directory: query'));
  });
});

test('a stage barrel, an implementation file, a non-JS file and a subdirectory each fail', () => {
  withTree((base) => {
    fs.writeFileSync(path.join(base, 'assembly', 'index.js'), 'module.exports = {};\n');
    fs.writeFileSync(path.join(base, 'ranking', 'rank.js'), 'module.exports = {};\n');
    fs.writeFileSync(path.join(base, 'offers', 'NOTES.md'), 'notes\n');
    fs.mkdirSync(path.join(base, 'scoring', 'nested'));
    const result = layout(base);
    assert.ok(result.problems.includes('stage barrel survives: assembly/index.js'));
    assert.ok(result.problems.includes('implementation file left in the legacy tree: ranking/rank.js'));
    assert.ok(result.problems.includes('non-test file left in a stage directory: offers/NOTES.md'));
    assert.ok(result.problems.includes('unexpected subdirectory: scoring/nested'));
    // index.js and rank.js are still counted as scanned JS, NOTES.md is not.
    assert.strictEqual(result.scanned, STAGES.length + 2);
  });
});

test('an ingestion/ module count that is not 8 fails', () => {
  withTree((base) => {
    fs.rmSync(path.join(base, 'ingestion', 'module-7.js'));
    assert.deepStrictEqual(layout(base).problems, [
      'ingestion/ holds 7 implementation file(s), expected 8',
    ]);
  });
});

test('an identity re-export fails, in the plain form', () => {
  withTree((base) => {
    fs.writeFileSync(
      path.join(base, 'candidates', 'loader.test.js'),
      "module.exports = require('../../../packages/recommendation-runtime/src/candidates/loader');\n",
    );
    assert.deepStrictEqual(layout(base).problems, [
      'identity re-export survives: candidates/loader.test.js',
    ]);
  });
});

test('a BYPASS: a line-comment-prefixed identity re-export fails', () => {
  withTree((base) => {
    fs.writeFileSync(
      path.join(base, 'candidates', 'loader.test.js'),
      "// the old path resolved here\n// step 5 moved it\nmodule.exports = require('../../../packages/recommendation-runtime/src/candidates/loader');\n",
    );
    assert.deepStrictEqual(layout(base).problems, [
      'identity re-export survives: candidates/loader.test.js',
    ]);
  });
});

test('a block-comment-prefixed re-export fails, and a package specifier is caught too', () => {
  withTree((base) => {
    fs.writeFileSync(
      path.join(base, 'query', 'index.test.js'),
      "/* moved by step 5 */\nmodule.exports = require('@morocco-pc/recommendation-runtime/loaders');\n",
    );
    assert.deepStrictEqual(layout(base).problems, [
      'identity re-export survives: query/index.test.js',
    ]);
  });
});

test('a re-export published through named exports fails', () => {
  withTree((base) => {
    fs.writeFileSync(
      path.join(base, 'persistence', 'writer.test.js'),
      "exports.persistRanked = require('../../../packages/recommendation-runtime/src/persistence/persist-ranked');\n",
    );
    assert.deepStrictEqual(layout(base).problems, [
      'identity re-export survives: persistence/writer.test.js',
    ]);
  });
});

test('a test that ASSERTS about source text is not a re-export', () => {
  withTree((base) => {
    // The shape two real assembly tests have: a source string, a regex literal
    // with quote characters in it, and the text of a publication in an
    // assertion. None of it publishes anything.
    fs.writeFileSync(
      path.join(base, 'assembly', 'source-text.test.js'),
      "const SRC = require('node:fs').readFileSync(__filename, 'utf8');\n" +
        "test('source', () => {\n" +
        "  const requires = [...SRC.matchAll(/require\\(['\"]+/)];\n" +
        "  assert.ok(SRC.includes('module.exports = { assemble };'));\n" +
        "  assert.ok(requires.length > 0);\n" +
        "});\n",
    );
    assert.deepStrictEqual(layout(base).problems, []);
  });
});

test('a real test file that requires a package module is not a shim', () => {
  withTree((base) => {
    fs.writeFileSync(
      path.join(base, 'scoring', 'score.test.js'),
      "const { computeCandidateScore } = require('../../../packages/recommendation-core/src/scoring');\ntest('scores', () => {});\n",
    );
    assert.deepStrictEqual(layout(base).problems, []);
  });
});

test('a real test declaration does not exempt a package re-export', () => {
  withTree((base) => {
    fs.writeFileSync(
      path.join(base, 'assembly', 'real.test.js'),
      "const { test } = require('node:test');\n" +
        "const { assemble } = require('../../../packages/recommendation-core/src/assembly');\n\n" +
        "test('assembles', () => {});\n\n" +
        "module.exports = require('../../../packages/recommendation-core/src/assembly');\n",
    );
    assert.deepStrictEqual(layout(base).problems, [
      'identity re-export survives: assembly/real.test.js',
    ]);
  });
});

test('a re-export after another statement on the same line still fails', () => {
  withTree((base) => {
    fs.writeFileSync(
      path.join(base, 'query', 'index.test.js'),
      "const path = require('node:path'); module.exports = require('../../../packages/recommendation-runtime/src/query');\n",
    );
    assert.deepStrictEqual(layout(base).problems, [
      'identity re-export survives: query/index.test.js',
    ]);
  });
});

test('an inline comment containing test(...) does not hide a re-export', () => {
  withTree((base) => {
    fs.writeFileSync(
      path.join(base, 'offers', 'index.test.js'),
      "module.exports = require('../../../packages/recommendation-core/src/offers'); // test('x') lives elsewhere\n",
    );
    assert.deepStrictEqual(layout(base).problems, [
      'identity re-export survives: offers/index.test.js',
    ]);
  });
});

test('a require with a space before the parenthesis still fails', () => {
  withTree((base) => {
    fs.writeFileSync(
      path.join(base, 'scoring', 'score.test.js'),
      "module.exports = require ('../../../packages/recommendation-core/src/scoring');\n",
    );
    assert.deepStrictEqual(layout(base).problems, [
      'identity re-export survives: scoring/score.test.js',
    ]);
  });
});

test('a re-export published under a module.exports subpath still fails', () => {
  withTree((base) => {
    fs.writeFileSync(
      path.join(base, 'ranking', 'index.test.js'),
      "module.exports.core = require('../../../packages/recommendation-core/src/ranking');\n",
    );
    assert.deepStrictEqual(layout(base).problems, [
      'identity re-export survives: ranking/index.test.js',
    ]);
  });
});

test('a re-export inside a template interpolation still fails', () => {
  withTree((base) => {
    fs.writeFileSync(
      path.join(base, 'persistence', 'index.test.js'),
      "const result = `${module.exports = require('../../../packages/recommendation-core')}`;\n",
    );
    assert.deepStrictEqual(layout(base).problems, [
      'identity re-export survives: persistence/index.test.js',
    ]);
  });
});

test('division after an object literal does not swallow a re-export', () => {
  withTree((base) => {
    fs.writeFileSync(
      path.join(base, 'filtering', 'index.test.js'),
      "const ratio = {} / 2; module.exports = require('../../../packages/recommendation-core');\n",
    );
    assert.deepStrictEqual(layout(base).problems, [
      'identity re-export survives: filtering/index.test.js',
    ]);
  });
});

test('a bracketed module.exports assignment still fails', () => {
  withTree((base) => {
    fs.writeFileSync(
      path.join(base, 'candidates', 'index.test.js'),
      "module.exports['core'] = require('../../../packages/recommendation-core');\n",
    );
    assert.deepStrictEqual(layout(base).problems, [
      'identity re-export survives: candidates/index.test.js',
    ]);
  });
});

test('template TEXT mentioning a re-export is not a publication', () => {
  withTree((base) => {
    fs.writeFileSync(
      path.join(base, 'orchestrator', 'fixture.test.js'),
      "const fixture = `module.exports = require('../packages/recommendation-core');`;\n",
    );
    assert.deepStrictEqual(layout(base).problems, []);
  });
});

test('a source-text fixture inside a string is not a publication', () => {
  withTree((base) => {
    fs.writeFileSync(
      path.join(base, 'assembly', 'fixture.test.js'),
      "const fixture = \"; module.exports = require('../packages/recommendation-core');\";\n" +
        "test('fixture is inert', () => {\n" +
        "  assert.strictEqual(typeof fixture, 'string');\n" +
        "});\n",
    );
    assert.deepStrictEqual(layout(base).problems, []);
  });
});

test('isIdentityReexport reads code, not comments', () => {
  const shim = "// old path\nmodule.exports = require('../packages/recommendation-core/src/assembly');";
  assert.strictEqual(isIdentityReexport(shim), true);
  assert.strictEqual(isIdentityReexport('// nothing here\n'), false);
  assert.strictEqual(
    isIdentityReexport("test('x', () => {});\nmodule.exports = require('../packages/recommendation-core');"),
    true,
  );
});
