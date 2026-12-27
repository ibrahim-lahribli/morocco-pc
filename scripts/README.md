# scripts

Purpose, layout, commands, boundaries and tests for the repository-root CLIs, gates, measurements
and their shared libraries. Agent-specific traps live in [`AGENTS.md`](AGENTS.md); the documentation
index is [`../docs/README.md`](../docs/README.md).

## Purpose

`scripts/` holds the operator and CI tooling that sits outside the layers: migrations and seed
runners, schema checks, read-only data gates, measurements, extraction provenance/ownership tools,
documentation and contract gates, and their pure helpers under `scripts/lib/`. It is not product
code: no file here is imported by the engine, the API, the frontend or `apps/offer-ingestion/`.

## Layout

| Path | What lives there |
|---|---|
| `scripts/*.js` | root CLIs: migrations/seeds/schema (`run-migrations.js`, `run-seeds.js`, `verify-schema.js`, `verify-migrations-replay.js`), data gates (`check-catalog-identity.js`, `check-deferred-rules.js`, `check-target-parity.js`, `check-deployed-role.js`), measurements, extraction tools (`verify-pr2-provenance.js`, `audit-pr2-test-ownership.js`, `characterize-pr*.js`) and doc/contract gates (`verify-docs.js`, `check-doc-links.js`, `check-openapi-contract.js`, `check-openapi-compatibility.js`) |
| `scripts/lib/` | shared libraries used by the CLIs (`migrations.js`, `doc-links.js`, `openapi-compat.js`, `extraction-manifest.js`, `model-pin.js`, …) and their `*.test.js` suites |
| `scripts/templates/` | example input files (for example `manual-offers.example.csv`) |

Package-script aliases for the common commands are in the root `package.json`; prefer them over
calling scripts directly.

## Commands

Common gates and checks (full table in root `AGENTS.md` §7):

- `npm run verify:docs -- --offline`, `npm run check:doc-links`, `node scripts/gen-decision-index.js --check`
- `npm run check:contract`, `node scripts/check-openapi-compatibility.js --base=origin/master`
- `npm run lint:boundaries`, `npm run check:whitespace`
- `npm run verify:extraction`, `npm run verify:ownership`, `npm run check:characterization`
- `node scripts/run-migrations.js --check`, `npm run verify:replay`

Never execute a repo script to probe its flags or behaviour: read its source first. Some scripts
change data when invoked with an unknown argument (root `AGENTS.md` §5).

## Boundaries

- Database-facing scripts follow [`../database/AGENTS.md`](../database/AGENTS.md): write-capable
  tests and scripts go through `packages/database-guard/src/index.js` / `TEST_DATABASE_URL`, never
  against `DATABASE_URL` without the recorded operator rules.
- No script reaches into `apps/offer-ingestion/`; offer gates and their suites live in the app
  (RFC §12.3 PR B, enforced by `.dependency-cruiser.js`).
- Never hand-edit generated files (`docs/SCHEMA_REFERENCE.md`, `docs/DATA_STATE.md`,
  `docs/DECISION_INDEX.md`, `docs/openapi.json`, `apps/web/lib/api/schema.d.ts`,
  `contract/openapi-1.14.0.json`, lockfiles). `extraction-manifest.json` changes only through the
  extraction workflow (`docs/development/extraction-workflow.md`); golden-capture changes go
  through their owning capture workflow.
- Preserve `.gitattributes` line endings; docs under `docs/**` are CRLF.

## Tests

- Matching test files only: `node --test scripts/lib/<name>.test.js` (and its `*-cli.test.js`
  where one exists).
- Full `npm run test:scripts` only for shared script libraries, `.github/workflows/**`, package
  wiring or extraction tooling. On Windows, skip the two Git-history-heavy files
  (`test-ownership-audit-cli.test.js`, `extraction-provenance-cli.test.js`) with the PowerShell
  command in [`AGENTS.md`](AGENTS.md); CI runs the full suite.
- Docs-only changes do not need `test:scripts`: run `npm run verify:docs -- --offline`,
  `npm run check:doc-links` and `node scripts/gen-decision-index.js --check`.
