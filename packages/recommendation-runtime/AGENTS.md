# AGENTS.md — recommendation runtime

Scope: `packages/recommendation-runtime/**` (the database-facing half of the engine contract).
Pure logic lives in `@morocco-pc/recommendation-core`. The loader/transaction contract is
`docs/LOADERS_AND_TRANSACTIONS.md`; entry points and ownership are in
`docs/ORCHESTRATOR_ENTRY_POINTS.md`; the historical mixed-barrel record and its closure are in
`docs/MIXED_BARRELS.md`. Start with `README.md`.

## Non-negotiables

- **Injected client only.** Never create a `Pool`/`Client`, check out/release/close connections, or
  read `process.env`. The only database surface is `client.query(sql, params)`.
- **Transaction ownership is exact.** `snapshot.js` and `swap-preview.js` own read-only
  `REPEATABLE READ READ ONLY` transactions that ROLLBACK on both paths and never COMMIT;
  `commit.js` owns the pass's single write transaction; `swap-commit.js` owns the committed swap
  transaction (append-only); `run.js`, `full-run.js` and `compute.js` own none. Never nest
  transactions. A failing ROLLBACK never masks the original error.
- **One owner per name.** Runtime publishes database-facing names only; pure names come from
  `./core-entry` (the core package root). No runtime module re-exports a core name.
- **SQL stays in its owning module.** The published `loaders` surface is the eight-function
  RFC §11.5 table; SQL constants and vocabularies are private.
- **Determinism.** No clock read except `new Date(value)`; "now" comes from the database
  (`SELECT CURRENT_TIMESTAMP AS now`) or the caller. Only `randomUUID()` for persisted ids.
- **Public surface is hand-written and pinned.** `src/index.js`, `test/export-surface.json` and
  the per-namespace suites gate additions; deep `src/` paths are not exported.

## Do not read in full

- Large source files: `src/filtering/context-loader.js`, `src/orchestrator/swap-commit.js`,
  `src/orchestrator/swap-preview.js`. Read the needed function; when editing, read every affected
  section.
- Large tests and helpers: `test/composite-lifecycle.test.js`, `test/boundary-scanner.js`,
  `test/composite-lifecycle-scanner.js`, `test/transaction-behavior.test.js`,
  `test/boundary.test.js`, the loader tests in the repository-root `test/golden/`
  (`test/golden/loaders.test.js`, `test/golden/loader-identity.js`), and the legacy runtime tests `src/recommendation/orchestrator/run.test.js`, `full-run.test.js`,
  `commit.test.js`, `swap-commit.test.js`, `swap-preview.test.js`,
  `src/recommendation/filtering/context-loader.test.js`,
  `src/recommendation/persistence/persist-rejections.test.js` and
  `src/recommendation/candidates/loader.test.js`. Search for the test name and read only that
  block.
- Contract snapshot: `test/export-surface.json` pins the published namespaces; update it in the
  same commit only for an approved public-surface change.
- Shared cross-layer long or generated documents: follow the reading rules in root `AGENTS.md` §2.
- `test/transaction-ownership.test.js` reads `docs/ORCHESTRATOR_ENTRY_POINTS.md`; read the affected
  table there when changing transaction keywords.

## Tests to run

- `packages/recommendation-runtime/**`: `npm run test:runtime`, `npm run test:unit`,
  `npm run test:api`, `npm run lint:boundaries` (or `cd packages/recommendation-runtime && npm test`
  for the package suite only).
- Loaders, persistence or SQL behavior: also the DB suites `npm run test:api:db`,
  `npm run test:loaders:ephemeral` (loads the repository-root `test/golden/loaders.test.js`) and
  `npm run eval:scenarios -- --model=launch-v2@2.5.0 --no-baseline --no-volatile`, in CI or on a
  disposable database only (never the shared database).
- Package manifest, `src/index.js` or exports-map changes: also
  `node --test scripts/lib/runtime-package-exports.test.js`; run the full `npm run test:scripts`
  only for shared script libs, workflows, package wiring or extraction tooling.
- Docs only: `npm run verify:docs -- --offline`, `npm run check:doc-links`,
  `node scripts/gen-decision-index.js --check`.

## Gotchas

- `test/transaction-ownership.test.js` reads `docs/ORCHESTRATOR_ENTRY_POINTS.md`; a transaction
  keyword change needs the table updated in the same session.
- `test/surface.test.js` reads `docs/MIXED_BARRELS.md`, and the lifecycle gate
  (`test/composite-lifecycle.test.js`) must stay **MIGRATED** — never restore a composite barrel or
  an old-path shim.
- The orchestrator's pure adapter is `src/core-entry.js`; import pure names from there, not from
  deep core paths. The single relative core reach is pinned by `test/core-reach.test.js` (R-44); see
  README "How runtime reaches core".
- Write-capable tests use `TEST_DATABASE_URL` through `@morocco-pc/database-guard`; a real DB write
  needs a recorded restore point (root `AGENTS.md` hard rules, `database/recipes/`).
