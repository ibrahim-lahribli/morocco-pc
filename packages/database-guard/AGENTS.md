# AGENTS.md — database guard

Scope: `packages/database-guard/**`. The contract, fail-closed rules and dependents live in
[`README.md`](README.md) and [`src/index.js`](src/index.js). The guard has seven exports, zero
third-party runtime dependencies, performs no I/O, and never loads `.env`. Never add an npm
workspace or a dependency on `pg`, `dotenv`, the API or the engine packages.

## Do not read in full

- This package has no large file. Read `README.md` and the relevant function in `src/index.js`.
- Shared cross-layer long or generated documents: follow the reading rules in root `AGENTS.md` §2.
- If the task changes a file, read every affected section.

## Tests to run

- `packages/database-guard/**`: `npm run test:database-guard`, then `npm run test:api`.
- Changed guard behavior or write-target rules: also the DB suites `npm run test:api:db`,
  `npm run test:loaders:ephemeral` and `npm run eval:scenarios -- --model=launch-v2@2.5.0 --no-baseline --no-volatile`
  in CI or on a disposable database only (never the shared database).
- Docs only: `npm run verify:docs -- --offline`, `npm run check:doc-links`,
  `node scripts/gen-decision-index.js --check`.
