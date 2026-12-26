# AGENTS.md — packages

Scope: `packages/**`. Each directory here is a package with its own manifest, version and tests,
consumed by commit from inside this repository (no registry, no npm workspaces; roadmap step 6 is
executed). Read the owning package's own instructions first; this file states the rules that apply
to all of them.

## What lives here

| Package | Responsibility | May import |
|---|---|---|
| `recommendation-core/` (step 4B: harness, plus the pure candidates, compatibility, filtering, assembly, ranking, retention, scoring, explanation and offers/as-of modules moved) | pure recommendation logic: selection, filtering, assembly, scoring, retention, ranking, explanation | relative paths inside itself, and nothing else |
| `recommendation-runtime/` (step 5: harness, eight loaders, five persistence modules, eight orchestrator modules) | SQL, loaders, persistence and orchestration over an injected `pg`-compatible handle | the core package root only (`src` through `src/core-entry.js`; tests reach the root directly) |
| `database-guard/` (implemented, step 3a) | the write-target guard: normalised-host comparison, target descriptors, direct-host derivation | nothing at all |

`database-guard` is implemented (step 3a), and `recommendation-core` carries its boundary harness (step 4B
PR 1, merged as PR #29) plus the modules extracted since (the step 4B PR 2-7 batches): `test/purity.test.js` with its
scanner `test/purity-scanner.js` gates every file under `src/`, `test/index.test.js` pins the surface to
`test/export-surface.json` and asserts the approved `exports` map, `test/surface.test.js` pins each namespace key by key, and `test/hermetic-run.js`
(with `test/hermetic-run.test.js`) proves the suite runs with no `node_modules` reachable. Under `src/` are
the pure `candidates`, `compatibility`, `filtering`, `assembly`, `ranking`, `retention`, `scoring`,
`explanation` and `offers/as-of` modules only. Their old paths in
`src/recommendation/**` were identity re-export shims **until step 6d deleted all 57 of them** (R-35);
`src/recommendation/<stage>/` now holds only the test files that stayed beside their old paths, and
`verify-docs` check 6 fails on any non-test file there: stage directories may contain only `*.test.js`
files, so a barrel or re-export file cannot exist; content is intentionally NOT analysed, so a re-export
hidden inside a `*.test.js` file would not be detected. Nothing under `src/` may be a copy: the implementation exists once, in the package.

`recommendation-runtime` now holds the whole impure half under `src/`: the boundary harness
(`test/boundary.test.js` + `test/boundary-scanner.js`, `test/surface.test.js`,
`test/transaction-ownership.test.js`, `test/export-surface.json`), the eight W1 loaders
(`query/`, `candidates/loader.js`, `offers/select.js`, `filtering/{context-loader,pipeline}.js`,
`scoring/load-*.js`), the five W2 persistence modules (`persistence/`), the eight W3 orchestrator
modules (`orchestrator/`), and the package adapter `core-entry.js`. Its entry point
`src/index.js` publishes exactly `{ loaders, orchestrator, persistence }` (RFC §11.5, decision A2), each
namespace is its own module so the root and the declared subpaths are the same objects, and
`package.json` declares the §11.5 `exports` map. `scripts/lib/runtime-package-exports.test.js` proves
the map through Node's resolver from outside the repository, including that `./package.json`, deep
`src` paths and the composite seams are unreachable. Every old path in `src/recommendation/**` was an
identity shim until step 6d deleted them.

One owner-approved deviation, now closed: `src/{candidates,filtering,scoring}/index.js` were the legacy mixed
barrels relocated into this package (unpublished, not in `exports`), because the byte-identical
orchestrator's `require('../candidates')` and the tests' patch seam both needed one object at both depths.
`packages/recommendation-runtime/docs/MIXED_BARRELS.md` §5 states the RFC requirement and the alternatives; the repository owner
approved **Option A** on 2026-11-26 (RFC §21.4) as an unpublished, temporary, step-6-scoped exception under six conditions, and step 6 had to delete the three composites. Step 6c discharged that (PR #87): the three composite files and
their old-path shims are deleted, and the lifecycle gate reads MIGRATED with 0 problems. The physical split
into core modules is complete. Layer docs live with each package: `recommendation-core/README.md`,
`recommendation-core/AGENTS.md` and `recommendation-core/docs/`; `recommendation-runtime/README.md`,
`recommendation-runtime/AGENTS.md` and `recommendation-runtime/docs/`; `database-guard/README.md`.

## database-guard: non-negotiables

The guard's contract, fail-closed rules, dependents and tests live in
[`database-guard/README.md`](database-guard/README.md). The hard rules that apply across packages:
seven exports and no others; zero third-party runtime dependencies; never loads `.env`; fixed
messages that never include a URL, host, credential or connection string; package and app consumers
import it by package specifier (`@morocco-pc/database-guard`) while `scripts/` CLIs reach it by
relative path into `packages/database-guard/src` (see "Scripts and specifier depth" below); and the
API's pool test stays in the API.

## Scripts and specifier depth

Package and app consumers (the API, offer-ingestion, runtime) reach packages through the manifest
entry or the declared `exports` subpaths. `scripts/` is different: root scripts are repo tooling,
and the root manifest has no npm workspaces and lists none of these packages as dependencies (it does
declare runtime and development dependencies for the root scripts), so scripts require package files
by relative path, including deep paths such as `../packages/database-guard/src` and
`../packages/recommendation-core/src/<module>`. `.dependency-cruiser.js` (`npm run lint:boundaries`)
polices dependency DIRECTION only; specifier depth is deliberately not a rule (DECISIONS.md E1).
Runtime's single core reach is still pinned (`test/core-reach.test.js`, R-44).

## Commands

```bash
npm run test:database-guard                                    # this package's suite (from the repo root)
cd packages/database-guard && npm test                         # the same suite, from the package
npm run test:scripts                                           # every scripts/lib suite (does not include this one)
npm run test:core                                              # the core boundary harness (no DB, no deps)
node packages/recommendation-core/test/hermetic-run.js          # the hermetic run (no node_modules, no deps)
cd packages/recommendation-core && npm test                    # the same suite, from the package
```

`test:scripts` no longer covers the guard: its test moved out of `scripts/lib/`. Each package's
`AGENTS.md` gives the path-based test set and the large files not to read in full. Run
`npm run test:database-guard` for the guard package, and only matching script tests for a
`scripts/` change (see `scripts/AGENTS.md`).

## Adding a package

A new package needs its own `package.json` (name, version, `private: true`, zero or explicitly listed
dependencies), its own tests runnable with `node --test` and no database, and a README or AGENTS file
stating its responsibility and prohibited imports. Never add a package that needs the root
`node_modules` to resolve a runtime dependency.
