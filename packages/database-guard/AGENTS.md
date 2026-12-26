# AGENTS.md — database guard

Scope: `packages/database-guard/**`. The contract, fail-closed rules and dependents live in
[`README.md`](README.md) and [`src/index.js`](src/index.js). The guard has seven exports, zero
third-party runtime dependencies, performs no I/O, and never loads `.env`. Never add an npm
workspace or a dependency on `pg`, `dotenv`, the API or the engine packages.

## Do not read in full

- This package has no layer-local file over 500 lines. Read `README.md` and the relevant
  function in `src/index.js`.
- Shared cross-layer, historical and generated files (with line counts and ownership) are
  inventoried in root `AGENTS.md` §2. Start with [`docs/DECISION_INDEX.md`](../../docs/DECISION_INDEX.md),
  then read only the needed decision in `docs/RECOMMENDATION_ENGINE_DECISIONS.md` (6435). Search
  `DEVELOPMENT_NOTES.md` by topic. Search only (never hand-edit) generated files such as
  `docs/SCHEMA_REFERENCE.md` (982) and `docs/openapi.json` (10820), lockfiles, manifests and
  golden fixtures. Do not read `docs/archive/` unless the task needs history.
- If the task changes a file, read every affected section.

## Tests to run

- `packages/database-guard/**`: `npm run test:database-guard`, then `npm run test:api`.
- Changed guard behavior or write-target rules: also the DB suites `npm run test:api:db`,
  `npm run test:loaders:ephemeral` and `npm run eval:scenarios -- --model=launch-v2@2.5.0 --no-baseline --no-volatile`
  in CI or on a disposable database only (never the shared database).
- Docs only: `npm run verify:docs -- --offline`, `npm run check:doc-links`,
  `node scripts/gen-decision-index.js --check`.
