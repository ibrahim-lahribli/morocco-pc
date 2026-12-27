# Documentation index

This is the master map of the repository's documentation: what each layer owns, where to read
it, which paths moved, and how to add or change a document. It is a navigation file, not a
source of truth for behaviour.

## 1. What this repository is

`morocco-pc` is a PC build recommendation platform for the Moroccan market. Given a budget, a
use case, an optional resolution and a priority, the engine selects compatible components,
assembles builds, scores and ranks them, explains the choice and stores the pass. The engine
and API are Node.js (CommonJS) with no build step; PostgreSQL on Neon; raw parameterized SQL;
a thin Fastify HTTP API over the engine. The frontend is `apps/web/` (own manifest and
lockfile, `.github/workflows/web.yml`; docs in `apps/web/docs/`). See
[`../README.md`](../README.md) for the overview, quick start and guard rails.

## 2. Reading order

- **Operator:** [`../README.md`](../README.md) → [`../CONTEXT.md`](../CONTEXT.md) (§3
  environments, §4 scoring models) → [`OPEN_POINTS.md`](OPEN_POINTS.md) → the layer README for
  the system being operated → [`RECIPES/`](RECIPES/).
- **Contributor:** [`../README.md`](../README.md) → [`../CONTEXT.md`](../CONTEXT.md) →
  the owning layer's README and docs → [`RECOMMENDATION_ENGINE_DECISIONS.md`](RECOMMENDATION_ENGINE_DECISIONS.md)
  → [`TEST_MAP.md`](TEST_MAP.md).
- **Agent:** [`../AGENTS.md`](../AGENTS.md) (global rules and read order) → this file →
  the owning layer's `AGENTS.md` → the layer's authoritative document.

## 3. Layer map and doc ownership

| Layer | Code | README | Agent instructions | Authoritative docs | Recipes | Tests / commands | Generated / derived |
|---|---|---|---|---|---|---|---|
| Cross-layer | root + `docs/` | [`../README.md`](../README.md) | [`../AGENTS.md`](../AGENTS.md) | [`../CONTEXT.md`](../CONTEXT.md), registers and `docs/` below | [`RECIPES/`](RECIPES/) | `verify:docs`, `check:doc-links`, `test:scripts` | `docs/SCHEMA_REFERENCE.md`, `docs/DATA_STATE.md`, `docs/DECISION_INDEX.md` (generated — do not edit) |
| Core (pure engine) | `packages/recommendation-core/` | [`../packages/recommendation-core/README.md`](../packages/recommendation-core/README.md) | [`../packages/recommendation-core/AGENTS.md`](../packages/recommendation-core/AGENTS.md) | [`ARCHITECTURE.md`](../packages/recommendation-core/docs/ARCHITECTURE.md), [`MODULES.md`](../packages/recommendation-core/docs/MODULES.md), [`TESTING.md`](../packages/recommendation-core/docs/TESTING.md) | [`docs/recipes/`](../packages/recommendation-core/docs/recipes/) | `test:core`, `hermetic-run.js`, legacy `test:unit` | `test/export-surface.json` |
| Runtime (loaders, orchestrator, persistence) | `packages/recommendation-runtime/` | [`../packages/recommendation-runtime/README.md`](../packages/recommendation-runtime/README.md) | [`../packages/recommendation-runtime/AGENTS.md`](../packages/recommendation-runtime/AGENTS.md) | [`LOADERS_AND_TRANSACTIONS.md`](../packages/recommendation-runtime/docs/LOADERS_AND_TRANSACTIONS.md), [`ORCHESTRATOR_ENTRY_POINTS.md`](../packages/recommendation-runtime/docs/ORCHESTRATOR_ENTRY_POINTS.md), [`MIXED_BARRELS.md`](../packages/recommendation-runtime/docs/MIXED_BARRELS.md) | — | `test:runtime` | `test/export-surface.json` |
| Database guard | `packages/database-guard/` | [`../packages/database-guard/README.md`](../packages/database-guard/README.md) | [`../packages/database-guard/AGENTS.md`](../packages/database-guard/AGENTS.md) | the README and `src/index.js` | — | `test:database-guard` | — |
| HTTP API | `apps/api/` | [`../apps/api/README.md`](../apps/api/README.md) | [`../apps/api/AGENTS.md`](../apps/api/AGENTS.md) | [`../apps/api/docs/CONTRACT.md`](../apps/api/docs/CONTRACT.md), [`../apps/api/docs/OPERATIONS.md`](../apps/api/docs/OPERATIONS.md) | [`../database/recipes/provision-the-api-role.md`](../database/recipes/provision-the-api-role.md) | `test:api`, `test:api:db`, `check:contract` | `contract/openapi-1.14.0.json` (authoritative wire contract, committed) |
| Offer ingestion | `apps/offer-ingestion/` | [`../apps/offer-ingestion/README.md`](../apps/offer-ingestion/README.md) | [`../apps/offer-ingestion/AGENTS.md`](../apps/offer-ingestion/AGENTS.md) | [`../apps/offer-ingestion/docs/PIPELINE_DESIGN.md`](../apps/offer-ingestion/docs/PIPELINE_DESIGN.md) (historical design record + current status) | [`../apps/offer-ingestion/docs/recipes/import-offers.md`](../apps/offer-ingestion/docs/recipes/import-offers.md) | `test:ingestion`, three offer gates | — |
| Database | `database/` | [`../database/README.md`](../database/README.md) | [`../database/AGENTS.md`](../database/AGENTS.md) | `database/migrations/*.sql` (the schema) | [`../database/recipes/`](../database/recipes/) | `run-migrations.js`, `verify:replay`, `seed` | `docs/SCHEMA_REFERENCE.md`, `docs/DATA_STATE.md` (generated — do not edit) |
| Frontend | `apps/web/` | [`../apps/web/docs/README.md`](../apps/web/docs/README.md) | [`../apps/web/AGENTS.md`](../apps/web/AGENTS.md), [`../apps/web/docs/AGENT_RULES.md`](../apps/web/docs/AGENT_RULES.md) | [`ARCHITECTURE.md`](../apps/web/docs/ARCHITECTURE.md), [`STATES_AND_ERRORS.md`](../apps/web/docs/STATES_AND_ERRORS.md), [`UI_RULES.md`](../apps/web/docs/UI_RULES.md), [`SEO_GEO.md`](../apps/web/docs/SEO_GEO.md), [`OPEN_POINTS.md`](../apps/web/docs/OPEN_POINTS.md) | — | own typecheck/build; `check:api-types` contract-drift gate | own manifest, lockfile and `.github/workflows/web.yml` |
| Scripts | `scripts/` | [`../scripts/README.md`](../scripts/README.md) | [`../scripts/AGENTS.md`](../scripts/AGENTS.md) | root `package.json` scripts and the owning layer's `AGENTS.md` | — | matching `node --test scripts/lib/<name>.test.js`; full `test:scripts` only for shared tooling | — |

`docs/ownership.json` is the machine-readable form of this map; `scripts/check-doc-links.js` and
`npm run verify:docs` fail when an active document is missing from it or its links do not resolve. The checker resolves Markdown link targets only: a path written inside a backtick span, an anchor, a reference-style link or a non-Markdown file is not read, and a link to a redirect stub resolves, so a stale backticked citation is not caught.
Generated documents are marked `generated: true` there and carry the `GENERATED FILE` banner.
`test/export-surface.json` (in `packages/recommendation-core/` and `packages/recommendation-runtime/`)
is hand-maintained, not generated: update it in the same commit only when an approved public-surface
change adds or removes an export.
Frontend documents live under `apps/web/docs/` and are intentionally outside `docs/ownership.json`
and the link checker (the frontend tree is excluded); their index is
[`../apps/web/docs/README.md`](../apps/web/docs/README.md).

## 4. Cross-layer reference documents

| Document | Purpose |
|---|---|
| [`../CONTEXT.md`](../CONTEXT.md) | current state only: environments, scoring models, measured status, HTTP surface, commands |
| [`../DEVELOPMENT_NOTES.md`](../DEVELOPMENT_NOTES.md) | dated operational evidence and failure modes (append-only history) |
| [`OPEN_POINTS.md`](OPEN_POINTS.md) | canonical open-points register |
| [`OPEN_GAPS.md`](OPEN_GAPS.md) | legacy gap-evidence register; shape parsed by `verify-docs` |
| [`ROADMAP.md`](ROADMAP.md) | programme, sprint ledger, owner-gated backlog |
| [`GLOSSARY.md`](GLOSSARY.md) | cross-layer vocabulary and identifier conventions |
| [`TEST_MAP.md`](TEST_MAP.md) | contract → test mapping |
| [`openapi-findings.md`](openapi-findings.md) | known findings and schemas intentionally not applied to the standalone OpenAPI document |
| [`RECOMMENDATION_ENGINE_DECISIONS.md`](RECOMMENDATION_ENGINE_DECISIONS.md) | append-only immutable decision log |
| [`DECISION_INDEX.md`](DECISION_INDEX.md) | generated decision index (do not edit) |
| [`decisions/TEMPLATE.md`](decisions/TEMPLATE.md) | decision-entry template and placement notes |
| [`architecture/SYSTEM_ARCHITECTURE_AND_PROJECT_SEPARATION_RFC.md`](architecture/SYSTEM_ARCHITECTURE_AND_PROJECT_SEPARATION_RFC.md) | active summary of architecture and separation decisions (full RFC archived) |
| [`archive/briefs/FRONTEND_RESET_REQUIREMENTS.md`](archive/briefs/FRONTEND_RESET_REQUIREMENTS.md) | archived frontend-reset requirements baseline (current frontend docs: [`../apps/web/docs/`](../apps/web/docs/)) |
| [`briefs/engine.md`](briefs/engine.md) | dated E0–E8 epic brief (golden fixture metadata cites this path; historical) |
| [`ENGINE_HYPOTHESIS_REVIEW_2026-10-24.md`](ENGINE_HYPOTHESIS_REVIEW_2026-10-24.md) | dated H3 review cited by golden approvals (historical) |
| [`development/extraction-workflow.md`](development/extraction-workflow.md) | extraction evidence and procedure |
| [`archive/README.md`](archive/README.md) | index of superseded documents |

## 5. Generated documents

Five documents are generated; never hand-edit them:

| Document | Generator | Freshness / check |
|---|---|---|
| [`SCHEMA_REFERENCE.md`](SCHEMA_REFERENCE.md) | `npm run gen:schema` (`scripts/gen-schema-reference.js`) | `node scripts/gen-schema-reference.js --check` (needs a DB); `verify:docs` checks the banner offline and the digest with `--live` |
| [`DATA_STATE.md`](DATA_STATE.md) | `npm run gen:schema` (`scripts/gen-schema-reference.js`) | same generator; `verify:docs` checks the banner offline |
| [`DECISION_INDEX.md`](DECISION_INDEX.md) | `npm run gen:decisions` (`scripts/gen-decision-index.js`) | `node scripts/gen-decision-index.js --check` (DB-free; also run by `verify:docs`) |
| [`openapi.json`](openapi.json) | `npm run export:openapi` (`apps/api/scripts/export-openapi.js`) | `apps/api/test/unit/openapi-docs.test.js` in `npm run test:api` fails if stale |
| [`apps/web/lib/api/schema.d.ts`](../apps/web/lib/api/schema.d.ts) | `cd apps/web && npm run gen:api-types` (`apps/web/scripts/check-api-types.mjs --write`) | `cd apps/web && npm run check:api-types` (also in `.github/workflows/web.yml`) fails if stale |

## 6. Operations and recipes index

- Cross-boundary operations and governance: [`RECIPES/`](RECIPES/) — EU co-location, free-host
  deployment, first EU launch, two-stage release, and adding an agent-visible status claim.
- Core recipes: [`../packages/recommendation-core/docs/recipes/`](../packages/recommendation-core/docs/recipes/) —
  add a pipeline stage, add a pair evaluator, add a scoring-model version.
- Database recipes: [`../database/recipes/`](../database/recipes/) — add a migration, add a seed,
  provision the API role.
- Offer-ingestion recipe: [`../apps/offer-ingestion/docs/recipes/import-offers.md`](../apps/offer-ingestion/docs/recipes/import-offers.md).
- Archived acceptance records: [`archive/acceptance/`](archive/acceptance/) (historical).
- Frontend docs: [`../apps/web/docs/`](../apps/web/docs/) — its own index, architecture, UI rules,
  states/errors, SEO/GEO, redesign report and frontend open points.

## 7. Old paths and redirects

Files moved on 2026-12-16 to live beside their owners. The pointer stubs were removed on
2026-12-25, except `database/LAYER4_RECONCILIATION_PLAN.md` (a committed migration comment cites it);
the redirect table below is permanent. Citations inside the decision log,
`DEVELOPMENT_NOTES.md`, `docs/archive/**` and `OPEN_GAPS.md` evidence rows are historical and are
deliberately not rewritten.

| Old path | New path / disposition |
|---|---|
| `API_CONTRACT_CASES.md` | `apps/api/docs/API_CONTRACT_CASES.md` |
| `BUG_REPORT.md` | `apps/api/docs/BUG_REPORT.md` |
| `docs/briefs/FRONTEND_RESET_REQUIREMENTS.md` | `docs/archive/briefs/FRONTEND_RESET_REQUIREMENTS.md` |
| `docs/engine/AGENTS.md` | `packages/recommendation-core/AGENTS.md` |
| `docs/engine/ARCHITECTURE.md` | `packages/recommendation-core/docs/ARCHITECTURE.md` |
| `docs/engine/recipes/add-a-pipeline-stage.md` | `packages/recommendation-core/docs/recipes/add-a-pipeline-stage.md` |
| `docs/engine/recipes/add-a-pair-evaluator.md` | `packages/recommendation-core/docs/recipes/add-a-pair-evaluator.md` |
| `docs/engine/recipes/add-a-scoring-model-version.md` | `packages/recommendation-core/docs/recipes/add-a-scoring-model-version.md` |
| `docs/api/CONTRACT.md` | `apps/api/docs/CONTRACT.md` (normative contract) + `apps/api/docs/OPERATIONS.md` (operations) |
| `docs/ingestion/AGENTS.md` | `apps/offer-ingestion/AGENTS.md` |
| `docs/ingestion/PIPELINE_DESIGN.md` | `apps/offer-ingestion/docs/PIPELINE_DESIGN.md` |
| `docs/ingestion/recipes/import-offers.md` | `apps/offer-ingestion/docs/recipes/import-offers.md` |
| `docs/database/recipes/add-a-migration.md` | `database/recipes/add-a-migration.md` |
| `docs/database/recipes/add-a-seed.md` | `database/recipes/add-a-seed.md` |
| `docs/database/recipes/provision-the-api-role.md` | `database/recipes/provision-the-api-role.md` |
| `database/LAYER4_RECONCILIATION_PLAN.md` | `docs/archive/database/LAYER4_RECONCILIATION_PLAN.md` |
| `docs/architecture/MASTER_SEPARATION_AUDIT_2026-11-28.md` | `docs/archive/architecture/MASTER_SEPARATION_AUDIT_2026-11-28.md` |
| `docs/RECIPES/step-5-database-acceptance.md` | `docs/archive/acceptance/step-5-database-acceptance.md` |
| `docs/RECIPES/step-5-runtime-surface-acceptance.md` | `docs/archive/acceptance/step-5-runtime-surface-acceptance.md` |
| `docs/ARCHITECTURE.md`, `docs/API.md`, `docs/PIPELINE_DESIGN.md` | historical paths from the 2026-11-11 move; see the live redirects above |
| `packages/recommendation-runtime/docs/*` | unchanged paths (tests read them directly) |
| `docs/briefs/engine.md`, `docs/ENGINE_HYPOTHESIS_REVIEW_2026-10-24.md` | unchanged paths (golden metadata cites them; historical status headers only) |
| `docs/SCHEMA_REFERENCE.md`, `docs/DATA_STATE.md`, `docs/DECISION_INDEX.md` | unchanged paths (generated) |

## 8. How to add or change a doc

1. **Placement test.** If a sentence tells a reader how to modify, test, run or configure one
   layer, it belongs in that layer's README/docs. If it records cross-layer state, a decision, a
   register row, a dated measurement or a metric across layers, it belongs in root/`docs/`
   cross-layer files.
2. **One authoritative doc per topic.** A layer README links to deeper docs; shared docs link to the
   layer owner rather than restating. `contract/openapi-*.json` is authoritative for HTTP shapes;
   `database/migrations/*.sql` is authoritative for schema; the decision log is authoritative for
   "why".
3. **Every layer directory has** `README.md` (purpose, layout, commands, config, boundaries,
   tests), `AGENTS.md` where agent-specific traps/rules exist, and `docs/` for contracts/designs,
   with recipes under its `docs/recipes/` (or `database/recipes/`).
4. **Dated records** get a status header line (`Superseded by: … on YYYY-MM-DD`, or
   `Historical record — current answer is …`) and live under `docs/archive/`, or stay at a
   fixture-cited path with an explicit historical header.
5. **Docs read by code, tests or gates** must be listed in the ownership map (`docs/ownership.json`
   and the table above) with the reading path/constant; moving them requires updating both sides in
   the same change.
6. **Generated files** are never hand-edited; generators own their paths; changes run the generator
   and its `--check`.
7. **Line endings / BOM.** `.gitattributes` pins CRLF for `docs/**`, `database/recipes/**`,
   `CONTEXT.md`, `DEVELOPMENT_NOTES.md`, `apps/offer-ingestion/docs/**` and
   `packages/recommendation-core/docs/ARCHITECTURE.md`, and LF for `AGENTS.md`, root `README.md`,
   layer READMEs, package/app docs, and JS/JSON/YAML. Match the file you edit and keep the
   `packages/recommendation-core/docs/ARCHITECTURE.md` UTF-8 BOM.
8. **History preservation.** Move files with `git mv` so `git log --follow` reaches original
   history.
9. **No silent deletion.** Superseded content stays archived with a header. A moved document keeps
   a pointer stub only while an active reference needs the old path; otherwise the redirect table
   is the record of the move.

After changing docs, run:

```bash
node scripts/verify-docs.js --offline
npm run check:doc-links
node scripts/gen-decision-index.js --check
```

A docs-only change does not require the full `npm run test:scripts` suite. Run the matching
`node --test scripts/lib/<name>.test.js` only if the change also touches a script or script library
that reads the document.

When a document moves, add or update its `docs/ownership.json` entry and the redirect table here
in the same change. Leave a pointer stub at the old path only while an active link, code, script,
CI or committed comment needs it; remove the stub once no active reference cites it.
