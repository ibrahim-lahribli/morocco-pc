'use strict';

// The engine-layout invariant behind `verify-docs` check 6 (step 6d, R-35).
// The check is structural: only test files may live in a stage directory, so a
// barrel or re-export cannot exist there. Each rule below is asserted on a
// directory listing, which is why `inspectEngineLayout` is pure; there is no
// source text to tokenize and no content analysis to get wrong.

const test = require('node:test');
const assert = require('node:assert');

const {
  STAGES,
  INGESTION_IMPLEMENTATION,
  INGESTION_TESTS,
  inspectEngineLayout,
} = require('./engine-layout');

/** A listing in the shape the invariant allows. */
function cleanListing() {
  const listing = [];
  for (const stage of STAGES) {
    listing.push({ path: stage, type: 'dir' });
    listing.push({ path: stage + '/sample.test.js', type: 'file' });
  }
  listing.push({ path: 'ingestion', type: 'dir' });
  listing.push({ path: 'ingestion/adapters', type: 'dir' });
  for (const name of INGESTION_IMPLEMENTATION) {
    listing.push({ path: 'ingestion/' + name, type: 'file' });
  }
  for (const name of INGESTION_TESTS) {
    listing.push({ path: 'ingestion/' + name, type: 'file' });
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
  assert.strictEqual(result.ingestionModules, 8);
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

test('the ingestion exemption is exact: an extra file fails', () => {
  const result = problemsWith([{ path: 'ingestion/extra.js', type: 'file' }]);
  assert.deepStrictEqual(result.problems, [
    'unexpected file in ingestion/: ingestion/extra.js',
  ]);
});

test('the ingestion exemption is exact: a missing expected file fails', () => {
  const listing = cleanListing().filter((entry) => entry.path !== 'ingestion/apply.js');
  const result = inspectEngineLayout(listing);
  assert.deepStrictEqual(result.problems, [
    'missing expected ingestion file: ingestion/apply.js',
  ]);
  assert.strictEqual(result.ingestionModules, 7);
});

test('a missing stage directory is handled as before', () => {
  const listing = cleanListing().filter(
    (entry) => entry.path !== 'query' && entry.path !== 'query/sample.test.js'
  );
  assert.deepStrictEqual(inspectEngineLayout(listing).problems, ['missing directory: query']);
});

test('a missing tree is reported as before, and an empty tree never passes vacuously', () => {
  assert.deepStrictEqual(inspectEngineLayout(null).problems, ['src/recommendation/ is missing']);

  const emptyStages = cleanListing().filter((entry) => entry.path.endsWith('/sample.test.js'));
  const result = inspectEngineLayout(emptyStages);
  assert.ok(result.problems.includes('no stage test files scanned (a vacuous pass is not a pass)'));
});
