'use strict';

// packages/recommendation-runtime/test/namespace-barrels.test.js — the step 5 W3
// namespace barrels, after step 6c deleted the three composite seams.
//
// W3 needed the candidate, filtering and scoring namespaces to resolve from the
// orchestrator at BOTH depths, and the only safe answer at the time was one
// relocated mixed barrel per namespace with the old path as an identity shim.
// The owner approved that as a TEMPORARY, step-6-scoped exception and made its
// DELETION a condition (R-33, packages/recommendation-runtime/docs/MIXED_BARRELS.md §5.4). Step 6c discharged
// it: the four orchestrator modules now require `../loaders` for the SQL members
// and reach the pure namespaces through `../core-entry`.
//
// This file used to pin the composites' key sets, the shim identity and the
// patch seam. With the seams gone it pins what the orchestrator now holds:
//
//   1. the eight approved loaders, in the approved order, each the SAME function
//      object as its module (no wrapper, no copy);
//   2. ONE loaders object: the package root publishes the `./loaders` object
//      itself, not a copy;
//   3. the pure half through the core adapter: `../src/core-entry` IS the core
//      package root, and its candidates / filtering / scoring namespaces publish
//      the pure members the orchestrator calls;
//   4. the three stage barrels are GONE - not repointed, not emptied: absent at
//      the runtime path and at the old compatibility path, and never published.
//
// DB-free and dependency-free: loading these modules executes no query.
//
//   npm run test:runtime        (from the repo root)

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const PACKAGE_ROOT = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(PACKAGE_ROOT, '..', '..');

const core = require('../src/core-entry');
const corePackage = require('../../recommendation-core');
const loaders = require('../src/loaders');
const runtime = require('..');

const STAGES = ['candidates', 'filtering', 'scoring'];

// The eight loaders RFC §11.5 lists, in the order the approved table lists them,
// each with the module that owns the implementation.
const LOADER_MODULES = {
  loadQueryInput: '../src/query/load-query-input',
  catalogVersion: '../src/query/catalog-version',
  loadCandidates: '../src/candidates/loader',
  selectOfferPrices: '../src/offers/select',
  loadFilteringContext: '../src/filtering/context-loader',
  filterCandidatesForRecommendation: '../src/filtering/pipeline',
  loadScoringModel: '../src/scoring/load-scoring-model',
  loadComponentAssessments: '../src/scoring/load-assessments',
};

describe('the loaders namespace the orchestrator holds', () => {
  it('publishes exactly the eight approved loaders, in the approved order', () => {
    assert.deepEqual(Object.keys(loaders), Object.keys(LOADER_MODULES));
  });

  it('every loader is the module own function object', () => {
    for (const [name, specifier] of Object.entries(LOADER_MODULES)) {
      const owner = require(specifier);
      assert.equal(loaders[name], owner[name], name + ' is not ' + specifier + '.' + name);
    }
  });

  it('the package root publishes this object, not a copy', () => {
    assert.equal(runtime.loaders, loaders);
    assert.deepEqual(Object.keys(runtime), ['loaders', 'orchestrator', 'persistence']);
  });
});

describe('the pure namespaces the orchestrator reaches through the core adapter', () => {
  it('the adapter is the core package root by identity', () => {
    assert.equal(core, corePackage);
  });

  it('candidates, filtering and scoring are the core package namespaces', () => {
    for (const stage of STAGES) {
      assert.equal(core[stage], corePackage[stage], 'core.' + stage + ' is not the core package namespace');
    }
  });

  it('publishes every pure member the orchestrator calls', () => {
    const members = {
      candidates: ['selectCandidatePool'],
      filtering: ['filterCandidates'],
      scoring: [
        'computeCandidateScores',
        'computeBuildScores',
        'computeBuildScoreContributions',
        'computeBuildScore',
      ],
    };
    for (const [stage, names] of Object.entries(members)) {
      for (const name of names) {
        assert.equal(typeof core[stage][name], 'function', stage + '.' + name + ' must be a function');
      }
    }
  });
});

describe('the three stage barrels are deleted, not repointed', () => {
  const runtimeBarrel = (stage) => path.join(PACKAGE_ROOT, 'src', stage, 'index.js');
  const legacyBarrel = (stage) => path.join(REPO_ROOT, 'src', 'recommendation', stage, 'index.js');

  it('no runtime stage barrel file exists', () => {
    for (const stage of STAGES) {
      assert.equal(fs.existsSync(runtimeBarrel(stage)), false, stage + ' barrel still exists');
    }
  });

  it('no legacy compatibility shim exists', () => {
    for (const stage of STAGES) {
      assert.equal(fs.existsSync(legacyBarrel(stage)), false, stage + ' shim still exists');
    }
  });

  it('the specifiers the composites answered no longer resolve', () => {
    for (const stage of STAGES) {
      assert.throws(() => require(path.join(PACKAGE_ROOT, 'src', stage)), { code: 'MODULE_NOT_FOUND' });
      assert.throws(() => require(legacyBarrel(stage)), { code: 'MODULE_NOT_FOUND' });
    }
  });

  it('no stage name is published as a runtime namespace', () => {
    for (const stage of STAGES) {
      assert.equal(Object.prototype.hasOwnProperty.call(runtime, stage), false);
    }
  });
});
