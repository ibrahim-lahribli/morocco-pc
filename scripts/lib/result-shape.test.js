'use strict';

// scripts/lib/result-shape.test.js - R-53 shape helpers (no database).

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  isFullSearchSnapshot,
  isFullSearchResult,
  snapshotBuildCount,
  resultBuildCount,
  requireAllSnapshotBuilds,
  assertNotFullSearchModel,
} = require('./result-shape');

const legacySnapshot = {
  builds: [{ signature: 'a' }, { signature: 'b' }],
  budget_floor: { cheapest_total: 1000 },
};

const fullSnapshot = {
  query_id: 'q-1',
  search: { mode: 'full', emitted_builds: 17, retained_builds: 4, best_score: 50 },
  selection: { archetypes: [{ signature: 'a' }], reason_codes: [] },
  explained: [{ signature: 'a' }],
  budget_floor: { cheapest_total: 1000 },
};

const legacyResult = {
  builds: [{ signature: 'a' }, { signature: 'b' }, { signature: 'c' }],
  ranked: [{ signature: 'a' }],
  top_n: [{ signature: 'a' }],
  selected: [{ signature: 'a' }],
  archetypes: [{ signature: 'a' }],
};

const fullResult = {
  query_id: 'q-1',
  search: { mode: 'full', emitted_builds: 17, retained_builds: 4, best_score: 50 },
  selected: [{ signature: 'a' }, { signature: 'b' }],
  archetypes: [{ signature: 'a' }, { signature: 'b' }],
  archetype_reason_codes: [],
  dropped_count: 0,
};

test('snapshotBuildCount reads legacy builds.length and full-search search.emitted_builds', () => {
  assert.equal(snapshotBuildCount(legacySnapshot), 2);
  assert.equal(snapshotBuildCount(fullSnapshot), 17);
});

test('resultBuildCount reads legacy builds.length and full-search search.emitted_builds', () => {
  assert.equal(resultBuildCount(legacyResult), 3);
  assert.equal(resultBuildCount(fullResult), 17);
});

test('unknown shapes throw instead of reporting zero', () => {
  assert.throws(() => snapshotBuildCount({ query_id: 'x' }), /neither legacy `builds`/);
  assert.throws(() => resultBuildCount({ query_id: 'x' }), /neither legacy `builds`/);
  assert.throws(() => snapshotBuildCount({ search: { mode: 'full' } }), /emitted_builds/);
});

test('isFullSearchSnapshot / isFullSearchResult detect only search.mode === full', () => {
  assert.equal(isFullSearchSnapshot(legacySnapshot), false);
  assert.equal(isFullSearchSnapshot(fullSnapshot), true);
  assert.equal(isFullSearchResult(legacyResult), false);
  assert.equal(isFullSearchResult(fullResult), true);
});

test('requireAllSnapshotBuilds returns legacy builds and refuses full-search snapshots explicitly', () => {
  assert.deepEqual(requireAllSnapshotBuilds(legacySnapshot, 'script.js'), legacySnapshot.builds);
  assert.throws(
    () => requireAllSnapshotBuilds(fullSnapshot, 'script.js'),
    /script\.js refuses a full_search scoring model.*selection.*explained.*no `builds`/
  );
  assert.throws(() => requireAllSnapshotBuilds({ query_id: 'x' }, 'script.js'), /no `builds` array/);
});

test('assertNotFullSearchModel refuses configuration.full_search === true and allows legacy models', () => {
  assert.doesNotThrow(() => assertNotFullSearchModel({ name: 'launch-v2', version: '2.5.0', configuration: { full_search: false } }, 'x', 'reason'));
  assert.doesNotThrow(() => assertNotFullSearchModel({ name: 'legacy', version: '1.0.0', configuration: {} }, 'x', 'reason'));
  assert.throws(
    () => assertNotFullSearchModel({ name: 'launch-v2', version: '2.6.0', configuration: { full_search: true } }, 'x', 'needs every build'),
    /x refuses a full_search scoring model \(launch-v2 2\.6\.0\): needs every build/
  );
});
