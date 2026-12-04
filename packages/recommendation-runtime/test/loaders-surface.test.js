'use strict';

// packages/recommendation-runtime/test/loaders-surface.test.js — step 5 W1's
// acceptance test for the published `loaders` namespace.
//
// Two things are pinned here, and each one can fail on its own:
//
//   1. MEMBERSHIP. `APPROVED_LOADERS` is RFC §11.5's table, transcribed. The
//      namespace must expose exactly those names — an added name fails (nothing
//      internal leaks) and a removed name fails (the approved surface shrank).
//   2. ROOT SHAPE. The package root publishes the RFC §11.5 namespaces
//      (`loaders`, `orchestrator`, `persistence`) and nothing else. Every loader
//      must be a function, and the `./loaders` subpath must be the same object.
//
// The overlap half of the boundary (no runtime name is a core name) stays in
// test/surface.test.js, which owns that check for every namespace.
//
// DB-free and dependency-free: loading the namespace executes no query.
//
//   npm run test:runtime        (from the repo root)

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const runtime = require('..');
const core = require('../../recommendation-core');

// RFC §11.5, in the order the approved table lists them.
const APPROVED_LOADERS = [
  'loadQueryInput',
  'catalogVersion',
  'loadCandidates',
  'selectOfferPrices',
  'loadFilteringContext',
  'filterCandidatesForRecommendation',
  'loadScoringModel',
  'loadComponentAssessments',
];

// Names that must never reach the public surface: the core adapter, the three
// module-internal catalog helpers the query barrel withholds, the SQL
// constants and the loader vocabulary.
const INTERNAL_NAMES = [
  'core-entry',
  'CATALOG_VERSION_RE',
  'buildCatalogVersionSql',
  'fingerprintArm',
  'SELECT_QUERY_INPUT_SQL',
  'SELECT_OFFER_PRICES_SQL',
  'SELECT_SCORING_MODEL_SQL',
  'SELECT_COMPONENT_ASSESSMENTS_SQL',
  'REQUIRED_ROLES',
  'CATALOG_VERSION_SQL',
  'CATALOG_COVERED_TABLES',
  'CONTEXT_COMPAT_KEYS',
];

function coreMemberNames() {
  const names = new Set(Object.keys(core));
  for (const namespace of Object.values(core)) {
    for (const key of Object.keys(namespace)) names.add(key);
  }
  return names;
}

describe('runtime loaders namespace', () => {
  const loaders = runtime.loaders;

  it('is published at the package root', () => {
    assert.deepEqual(Object.keys(runtime).sort(), ['loaders', 'orchestrator', 'persistence']);
    assert.equal(typeof loaders, 'object');
    assert.notEqual(loaders, null);
    assert.equal(require('..').loaders, loaders);
  });

  it('exposes exactly the eight RFC §11.5 functions', () => {
    assert.deepEqual(Object.keys(loaders).sort(), [...APPROVED_LOADERS].sort());
    for (const name of APPROVED_LOADERS) {
      assert.equal(typeof loaders[name], 'function', name + ' must be a function');
    }
  });

  it('publishes nothing internal', () => {
    for (const name of INTERNAL_NAMES) {
      assert.equal(name in loaders, false, name + ' is internal and must not be published');
    }
    // The SQL constants this batch deliberately leaves at their old barrels.
    for (const key of Object.keys(loaders)) {
      assert.equal(/_SQL$/.test(key), false, key + ' is a SQL constant, not a loader');
      assert.equal(/^[A-Z0-9_]+$/.test(key), false, key + ' is vocabulary, not a loader');
    }
  });

  it('shares no member with the core', () => {
    const coreNames = coreMemberNames();
    assert.ok(coreNames.size > 0, 'recommendation-core must export at least one member');
    const overlap = Object.keys(loaders).filter((name) => coreNames.has(name)).sort();
    assert.deepEqual(overlap, [], 'loaders re-exports core names: ' + overlap.join(', '));
  });
});
