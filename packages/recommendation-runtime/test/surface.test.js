'use strict';

// packages/recommendation-runtime/test/surface.test.js — what each exported
// namespace may contain, and the negative half of the split.
//
// test/export-surface.json pins the ROOT keys; this pins the second level and
// the boundary between the two packages (RFC §9.3): a name belongs to exactly
// one of them. The core publishes the pure members of the three mixed barrels
// (candidates, filtering, scoring); the runtime publishes their database-facing
// members — the SQL loaders, and, for `filtering`, the infrastructure
// composition `filterCandidatesForRecommendation` that RFC §11.5 publishes under
// `./loaders` (see packages/recommendation-runtime/docs/MIXED_BARRELS.md). If the two surfaces overlapped, a
// shim or an orchestrator could resolve the wrong implementation without a type
// error, so the overlap check is executable here rather than left to review.
//
// DB-free and dependency-free: node:test + node:assert only.

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const runtime = require('..');
const core = require('../../recommendation-core');

// RFC §11.5, in the order the approved row lists them: the runtime publishes
// these three namespaces and nothing else. This is an EXACT list, not an
// allow-list a fourth name could be added to without a diff here.
const APPROVED_NAMESPACES = ['loaders', 'orchestrator', 'persistence'];

function namespaceKeys(namespaces) {
  const keys = new Set();
  for (const name of Object.keys(namespaces)) {
    for (const key of Object.keys(namespaces[name])) keys.add(key);
  }
  return keys;
}

describe('runtime namespaces', () => {
  it('publishes exactly the RFC §11.5 namespaces, in the approved order', () => {
    assert.deepEqual(Object.keys(runtime), APPROVED_NAMESPACES);
  });

  it('publishes no implementation directory as a namespace', () => {
    // The three mixed-barrel composites (src/candidates, src/filtering,
    // src/scoring) are the byte-identical-move seam, not a publication: a
    // reader who mistook them for namespaces would expect the runtime to own
    // the pure members they re-export. See packages/recommendation-runtime/docs/MIXED_BARRELS.md §5.
    for (const name of ['candidates', 'filtering', 'scoring', 'offers', 'query', 'loaders', 'orchestrator', 'persistence']) {
      if (APPROVED_NAMESPACES.includes(name)) continue;
      assert.equal(Object.prototype.hasOwnProperty.call(runtime, name), false, name + ' must not be published');
    }
  });

  it('shares no public name with the core', () => {
    // The core side is asserted non-empty first, so this check cannot pass by
    // loading an empty object.
    const coreRootKeys = Object.keys(core);
    assert.ok(coreRootKeys.length > 0, 'recommendation-core must export at least one namespace');

    for (const name of Object.keys(runtime)) {
      assert.equal(coreRootKeys.includes(name), false, name + ' is a core namespace name');
    }

    const coreKeys = namespaceKeys(core);
    const runtimeKeys = namespaceKeys(runtime);
    assert.ok(coreKeys.size > 0, 'recommendation-core namespaces must export at least one member');
    const overlap = [...runtimeKeys].filter((key) => coreKeys.has(key)).sort();
    assert.deepEqual(
      overlap,
      [],
      'runtime re-exports names the core already owns: ' + overlap.join(', ') +
        '. A runtime namespace carries the database-facing members of a split barrel only (packages/recommendation-runtime/docs/MIXED_BARRELS.md).'
    );
  });
});

// The classification of `filterCandidatesForRecommendation` is load-bearing: it
// is composition owned at orchestrator/ (RFC §11.2) that §11.5 publishes under
// `./loaders`. Mis-describing it as a SQL loader is the drift this pins.
describe('mixed-barrel documentation', () => {
  const doc = fs.readFileSync(path.join(__dirname, '..', 'docs', 'MIXED_BARRELS.md'), 'utf8');

  it('classifies the filtering pipeline as runtime composition, not a SQL loader', () => {
    assert.ok(doc.includes('Runtime composition'), 'the table must carry a runtime-composition column');
    assert.ok(doc.includes('orchestrator/filtering-pipeline.js'), 'the composition must name its RFC §11.2 owner');
    assert.ok(doc.includes('RFC §11.2'), 'the composition row must cite RFC §11.2');
    assert.ok(doc.includes('RFC §11.5'), 'the publication mapping must cite RFC §11.5');
    assert.ok(
      doc.includes('loaders.filterCandidatesForRecommendation'),
      'the public subpath must record the RFC §11.5 placement'
    );
  });

  it('no longer groups the filtering pipeline with SQL-executing loaders', () => {
    assert.equal(
      doc.includes('Runtime members (execute SQL)'),
      false,
      'the old three-column table implied the pipeline executes SQL; it has been replaced'
    );
    assert.equal(
      doc.includes('publishes the SQL half (`loaders`)'),
      false,
      'the runtime publishes composition as well as SQL; the "SQL half" shorthand is retired'
    );
  });
});
