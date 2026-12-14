'use strict';

// The engine-layout invariant behind `verify-docs` check 6 (step 6d, R-35,
// re-scoped by the RFC §12.3 offer-ingestion extraction). The check is
// structural: only test files may live in a stage directory, so a barrel or
// re-export cannot exist there. Each rule below is asserted on a directory
// listing, which is why `inspectEngineLayout` is pure; there is no source text
// to tokenize and no content analysis to get wrong.

const test = require('node:test');
const assert = require('node:assert');

const { STAGES, inspectEngineLayout } = require('./engine-layout');

/** A listing in the shape the invariant allows. */
function cleanListing() {
  const listing = [];
  for (const stage of STAGES) {
    listing.push({ path: stage, type: 'dir' });
    listing.push({ path: stage + '/sample.test.js', type: 'file' });
  }
  return listing;
}

function problemsWith(extra) {
  return inspectEngineLayout(cleanListing().concat(extra));
}

test('a valid tree passes and reports its measured figures', () => {
  const result = inspectEngineLayout(cleanListing());
  assert.deepStrictEqual(result.problems, []);
  assert.strictEqual(result.scanned, STAGES.length);
});

test('a non-test file in a stage directory fails and names it', () => {
  const result = problemsWith([{ path: 'ranking/rank.js', type: 'file' }]);
  assert.deepStrictEqual(result.problems, [
    'non-test file in a stage directory: ranking/rank.js',
  ]);
  assert.strictEqual(result.scanned, STAGES.length);
});

test('a subdirectory in a stage directory fails and names it', () => {
  const result = problemsWith([{ path: 'scoring/nested', type: 'dir' }]);
  assert.deepStrictEqual(result.problems, ['unexpected subdirectory: scoring/nested']);
});

test('a symlink in a stage directory fails and names it', () => {
  const result = problemsWith([{ path: 'offers/link.test.js', type: 'symlink' }]);
  assert.deepStrictEqual(result.problems, ['unexpected symlink: offers/link.test.js']);
});

test('an unexpected root file fails and names it', () => {
  const result = problemsWith([{ path: 'persist-ranked.js', type: 'file' }]);
  assert.deepStrictEqual(result.problems, [
    'unexpected entry at the legacy root: persist-ranked.js',
  ]);
});

test('an unexpected root directory fails and names it', () => {
  const result = problemsWith([{ path: 'explanation', type: 'dir' }]);
  assert.deepStrictEqual(result.problems, ['unexpected entry at the legacy root: explanation']);
});

// The extraction's own regression: the modules left for
// apps/offer-ingestion/src/, so a directory (or a file) under the old name is
// implementation code creeping back into the legacy tree, not a layout the gate
// may accept. It is reported by the same root rule, by name.
test('the retired ingestion tree cannot come back under the legacy root', () => {
  const listing = cleanListing().concat([
    { path: 'ingestion', type: 'dir' },
    { path: 'ingestion/adapters', type: 'dir' },
    { path: 'ingestion/index.js', type: 'file' },
  ]);
  const result = inspectEngineLayout(listing);
  assert.deepStrictEqual(result.problems.filter((p) => p.includes('ingestion')), [
    'unexpected entry at the legacy root: ingestion',
  ]);
  assert.deepStrictEqual(result.problems, ['unexpected entry at the legacy root: ingestion']);
  assert.strictEqual(result.scanned, STAGES.length);
});

test('a missing stage directory is handled as before', () => {
  const listing = cleanListing().filter(
    (entry) => entry.path !== 'query' && entry.path !== 'query/sample.test.js'
  );
  assert.deepStrictEqual(inspectEngineLayout(listing).problems, ['missing directory: query']);
});

test('a nested entry whose parent is absent is still a violation', () => {
  const result = problemsWith([{ path: 'ranking/deeper/nested.test.js', type: 'file' }]);
  assert.deepStrictEqual(result.problems, [
    'unexpected nested entry in a stage directory: ranking/deeper/nested.test.js',
  ]);
});

test('a missing tree is reported as before, and an empty tree never passes vacuously', () => {
  assert.deepStrictEqual(inspectEngineLayout(null).problems, ['src/recommendation/ is missing']);

  const emptyStages = cleanListing().filter((entry) => entry.path.endsWith('/sample.test.js'));
  const result = inspectEngineLayout(emptyStages);
  assert.ok(result.problems.includes('no stage test files scanned (a vacuous pass is not a pass)'));
});
