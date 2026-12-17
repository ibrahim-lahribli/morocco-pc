'use strict';

// packages/recommendation-runtime/src/index.js — the runtime's public entry
// point (step 5).
//
// Step 5 W0 shipped the boundary with an EMPTY surface on purpose, exactly as
// step 4B PR 1 did for the core: the harness exists before any module moves, so
// every later batch lands behind gates that already run.
//
// The surface is namespaced and written by hand (RFC §11.5, approved as written
// by decision A2): `loaders`, `orchestrator`, `persistence` — nothing else. A
// module that appears under src/ cannot become a public export by accident:
// there is no spread and no wildcard here.
//
// Each namespace is its own module, so the root object and the declared
// `./loaders`, `./orchestrator` and `./persistence` subpaths are the SAME
// objects rather than copies:
//   require('@morocco-pc/recommendation-runtime').loaders
//     === require('@morocco-pc/recommendation-runtime/loaders')
// The `exports` map in package.json is what makes the subpaths a contract
// rather than a path that happens to resolve; scripts/lib/
// runtime-package-exports.test.js asks Node's resolver from outside the
// repository, and test/index.test.js pins the manifest.
//
// W1 moved the eight loaders and published `loaders`.
// W2 moved the five persistence modules behind identity shims and published
//   nothing; test/persistence-surface.test.js proves the modules, not the
//   namespace.
// W3 moved the eight orchestrator modules behind identity shims, published
//   `orchestrator` (the eight entry points of ORCHESTRATOR_ENTRY_POINTS.md, in
//   that table's order), and — because W3 supplied the namespace's real
//   consumers — reconciled the root with §11.5 by publishing `persistence`.
//   `runRecommendationCommit` is deliberately NOT published: it is internal to
//   orchestrator/commit.js (required directly by full-run.js) and is not one of
//   the eight.
//
// What this file does NOT decide: who CALLS these namespaces, or where their
// implementation is owned, after step 6. `persistence` is published and
// approved: RFC §11.5 lists `./persistence` with the three writers plus the
// validators their callers need, and decision A2 adopted that contract as
// written on 2026-11-11. "Internal step-6 material" therefore describes a
// future call-site or ownership move, never the surface this file exports.
// The surface is pinned by test/export-surface.json and each namespace by its
// own surface suite; growing it is a reviewable diff.
//
// What this file does NOT close, all recorded rather than hidden: the Step 5
// acceptance review of this implementation (the §11.5 interface itself was
// approved as written by decision A2 on 2026-11-11, so no owner ratification of
// the surface is pending). The three composite seam barrels this package carried
// for the orchestrator's both-depth specifiers are DELETED (step 6c, R-33); the
// orchestrator reads the pure namespaces through ./core-entry and the SQL ones
// through ./loaders, and packages/recommendation-runtime/docs/MIXED_BARRELS.md §5.4.2 records the closure. Runtime characterization and provenance are verified
// by the manifest batch in extraction-manifest.json, not by this file.

const loaders = require('./loaders');
const orchestrator = require('./orchestrator');
const persistence = require('./persistence');

module.exports = { loaders, orchestrator, persistence };
