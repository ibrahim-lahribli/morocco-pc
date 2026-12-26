# morocco-pc

PC build recommendation platform for the Moroccan market. Given a budget, a use case, an optional
resolution and a priority, it selects compatible components, assembles whole builds, scores and ranks
them, explains the choice, and stores the pass. The engine and API are Node.js (CommonJS) with no
build step; PostgreSQL on Neon; raw parameterized SQL; the Fastify API is a thin layer over the
engine. The frontend is `apps/web/` (own manifest and lockfile, `.github/workflows/web.yml`,
contract-drift gate; see `apps/web/docs/`).
V1 was removed 2026-12-04 and is archived at tag `archive/web-v1-final`.

**Status:** the engine and the API are implemented and tested; the catalogue is seed data, so no price
is verified and no offer carries retailer provenance. The repo intent is one Render origin: the
private-beta host `https://morocco-pc-api-eu.onrender.com` (EU database as `morocco_pc_api`), with
`render.yaml` pinning `SCORING_MODEL_PIN: launch-v2@2.5.0` and seed 029 supplying the row. What that
host currently runs, the deployed pin, the EU `scoring_model` rows and the EU ledger are **not
verifiable from the repo; owner to verify** (the checks are in `CONTEXT.md` §3). The Render demo
service that fronted the shared dev database was suspended on 2026-11-06 and its deletion is pending
(R-05, `docs/OPEN_POINTS.md`). It is not a production deployment.

This file is the way in. It is not a contract and not a status page: current state is `CONTEXT.md`,
open work is `docs/OPEN_POINTS.md`, and every implementation question has one owner document linked
below.

## Quick start (safe by default)

```bash
npm install
npm run test:unit        # legacy engine stage tests, no database needed
npm run test:core        # extracted pure core, no database needed
npm run test:runtime     # runtime package harness, no database needed
npm run test:scripts     # gate/CLI suites (path-scoped; full only for shared tooling)
npm run test:api         # HTTP contract suites, DB-free
npm run test:db          # connectivity + table listing
npm run start:api        # TEST branch, or API_ALLOW_SHARED=1
```

Each layer's `AGENTS.md` gives the exact commands for the paths you changed and the files not to
read in full. Run only the commands for the changed layers (or the full DB-free set for root package
files and unmapped paths); CI runs the full check. Test counts change over time: read the current
number from a CI run or from the suite output, and never cite a stale one. On a Windows checkout the
symlink-dependent cases in `test:core` and `test:runtime` are skipped. The two slow Git-history
script suites do not auto-skip: `npm run test:scripts` runs them, so for a full local Windows scripts
run use the filtered PowerShell command in root `AGENTS.md` §6 instead; run the two files explicitly
only when their tested code changed. CI on Node 22 reports the full pass with `npm run test:scripts`.
`CONTEXT.md` §5 keeps the earlier measurements as dated history.

`DATABASE_URL` (shared dev), `TEST_DATABASE_URL` (an isolated Neon branch) and
`TARGET_DATABASE_URL` (EU) come from `.env`, which is never committed and never printed. Nothing
above writes to the shared database; `start:api` refuses to target it unless `API_ALLOW_SHARED=1` is
explicit.

## OpenAPI specification

The Fastify HTTP API is documented as OpenAPI 3.0.3 in [`docs/openapi.json`](docs/openapi.json),
generated from the route schemas with standalone enrichment (operation metadata, examples, error
envelope, rate-limit/cache headers, HEAD operations, and the hidden `GET /v1/docs/json` route).
The generated document is validated against the official OpenAPI 3.0.3 JSON Schema as well as the
structural and example checks.

```bash
npm run export:openapi   # regenerate docs/openapi.json
npm run test:api         # validates the document and fails if it is stale
```

The served document (`GET /v1/docs/json`) remains the byte-pinned contract in
`contract/openapi-1.14.0.json`; the standalone document adds documentation without changing API
behaviour. Known bugs, inconsistencies and schemas intentionally not applied to the route
definitions are listed in [`docs/openapi-findings.md`](docs/openapi-findings.md).

## What the system is

Four logical layers in one PostgreSQL database, mirrored by the engine modules:

| Layer | Tables | Meaning |
|---|---|---|
| 1 — Catalog / Hardware | `product*`, `<role>_spec`, explicit compatibility tables | what exists, and which combinations are legal |
| 2 — Performance / Assessment | `benchmark*`, `component_assessment`, `scoring_model` | how good a part is, and the model that weighs it |
| 3 — Market | `store`, `store_offer`, `price_history` | what it costs, where, and when it was seen |
| 4 — Recommendation | `recommendation_*`, `build_candidate`, `build_component`, `build_rejection`, `recommendation_swap` | the passes, their builds and their evidence |

One pass: query → offer pre-selection → candidate pool → compatibility filtering → candidate scoring →
per-role retention → DFS assembly → build scoring → ranking and archetype selection → explanation →
one write transaction. Engine stages are pure: no DB, no clock, no randomness, and ties break
deterministically on `product_id` ASC. The loaders, the read snapshot and the write transaction are
the impure edges, owned by `packages/recommendation-runtime/docs/LOADERS_AND_TRANSACTIONS.md`.

## Guard rails

- **Never reset, drop or truncate the shared Neon database.** It is the only dev database.
- **Write tests only against `TEST_DATABASE_URL`.** Scripts route through `packages/database-guard/src/index.js`; the
  API refuses to start against anything else unless `API_ALLOW_SHARED=1` is explicit.
- **Never rewrite a committed migration.** Schema changes are a new sequential `NNN_*.sql` applied
  through the `schema_migrations` ledger; a shared apply needs a recorded restore point.
- **`PASS | FAIL | UNKNOWN | CONDITIONAL` is load-bearing.** NULL is UNKNOWN, and UNKNOWN is never
  treated as PASS or as FAIL.
- **A gate verdict is evidence; prose is a claim.** Report PASS / FAIL / BLOCKED, and say which.
- **Never invent data.** A missing spec stays NULL and the verdict stays UNKNOWN (Decision 61).

## Where to read

**Start here**

| Question | File |
|---|---|
| What exists today, and which environment is which | [`CONTEXT.md`](CONTEXT.md) |
| What is still open (class/owner) | [`docs/OPEN_POINTS.md`](docs/OPEN_POINTS.md) |
| Programme, sprint ledger and open backlog | [`docs/ROADMAP.md`](docs/ROADMAP.md) |
| Vocabulary and the decision-id conventions | [`docs/GLOSSARY.md`](docs/GLOSSARY.md) |
| Which test pins which contract | [`docs/TEST_MAP.md`](docs/TEST_MAP.md) |
| Agent entry point and global rules | [`AGENTS.md`](AGENTS.md) |

**By owner**

| Area | Read | Recipes |
|---|---|---|
| Engine (pure core) | [`packages/recommendation-core/README.md`](packages/recommendation-core/README.md), [`docs/ARCHITECTURE.md`](packages/recommendation-core/docs/ARCHITECTURE.md) — pipeline, HARD/SOFT policy, compatibility, scoring, budget | [`packages/recommendation-core/docs/recipes/`](packages/recommendation-core/docs/recipes/) |
| Runtime (loaders, snapshot, transaction, orchestrator) | [`packages/recommendation-runtime/README.md`](packages/recommendation-runtime/README.md), [`docs/LOADERS_AND_TRANSACTIONS.md`](packages/recommendation-runtime/docs/LOADERS_AND_TRANSACTIONS.md), [`docs/ORCHESTRATOR_ENTRY_POINTS.md`](packages/recommendation-runtime/docs/ORCHESTRATOR_ENTRY_POINTS.md) | — |
| Database guard | [`packages/database-guard/README.md`](packages/database-guard/README.md) | — |
| HTTP API | [`apps/api/README.md`](apps/api/README.md), [`docs/CONTRACT.md`](apps/api/docs/CONTRACT.md), [`docs/OPERATIONS.md`](apps/api/docs/OPERATIONS.md), then `apps/api/src/` module headers | [`database/recipes/provision-the-api-role.md`](database/recipes/provision-the-api-role.md) |
| Offer ingestion | [`apps/offer-ingestion/README.md`](apps/offer-ingestion/README.md), [`docs/PIPELINE_DESIGN.md`](apps/offer-ingestion/docs/PIPELINE_DESIGN.md) | [`docs/recipes/import-offers.md`](apps/offer-ingestion/docs/recipes/import-offers.md) |
| Database (schema, migrations, seeds, role) | [`database/README.md`](database/README.md), `database/migrations/*.sql` (the schema), `docs/SCHEMA_REFERENCE.md` (generated mirror) | [`database/recipes/`](database/recipes/) |
| Frontend (`apps/web/`) | [`apps/web/docs/`](apps/web/docs/) — own manifest and lockfile, `.github/workflows/web.yml`, contract-drift gate; V1 was removed 2026-12-04 and is archived at tag `archive/web-v1-final` | — |
| Deployment and first launch | [`docs/RECIPES/`](docs/RECIPES/) | [`deploy-eu-colocation.md`](docs/RECIPES/deploy-eu-colocation.md), [`first-eu-launch.md`](docs/RECIPES/first-eu-launch.md), [`release-in-two-stages.md`](docs/RECIPES/release-in-two-stages.md) |

**Evidence and history**

| Question | File |
|---|---|
| Why a rule exists (the decision log) | [`docs/RECOMMENDATION_ENGINE_DECISIONS.md`](docs/RECOMMENDATION_ENGINE_DECISIONS.md) |
| Which decisions exist, and their status | `grep -n "^Status:"` in that file, or the generated [`docs/DECISION_INDEX.md`](docs/DECISION_INDEX.md) |
| Detailed gap evidence behind the register | [`docs/OPEN_GAPS.md`](docs/OPEN_GAPS.md) |
| Verified commands, dated measurements, failure modes | [`DEVELOPMENT_NOTES.md`](DEVELOPMENT_NOTES.md) |
| Superseded documents | [`docs/archive/README.md`](docs/archive/README.md) |
| The architecture decision that produced this layout | [`docs/architecture/SYSTEM_ARCHITECTURE_AND_PROJECT_SEPARATION_RFC.md`](docs/architecture/SYSTEM_ARCHITECTURE_AND_PROJECT_SEPARATION_RFC.md) |

## Documentation layout

[`docs/README.md`](docs/README.md) is the documentation index: layer ownership map, cross-layer
references, generated documents, recipe index, old-path redirect table and authoring rules. Each
layer keeps its README, `AGENTS.md` and docs beside its code:

```
packages/recommendation-core/    README.md, AGENTS.md, docs/ (ARCHITECTURE, MODULES, TESTING, recipes/)
packages/recommendation-runtime/ README.md, AGENTS.md, docs/ (LOADERS_AND_TRANSACTIONS, ORCHESTRATOR_ENTRY_POINTS, MIXED_BARRELS)
packages/database-guard/         README.md, AGENTS.md
apps/api/                        README.md, AGENTS.md, docs/ (CONTRACT, OPERATIONS)
apps/offer-ingestion/            README.md, AGENTS.md, docs/ (PIPELINE_DESIGN, recipes/)
apps/web/                        own manifest and lockfile; AGENTS.md, docs/ (AGENT_RULES, README, ...)
database/                        README.md, AGENTS.md, migrations/, seeds/, recipes/
scripts/                         AGENTS.md (root CLIs, gates, libs)
docs/                            cross-layer registers, decisions, RFC, briefs, recipes, archive; redirect table for old paths
```

The 2026-11-11 paths (`docs/ARCHITECTURE.md`, `docs/API.md`, `docs/PIPELINE_DESIGN.md`), the
2026-11-28/12-05 moves and the 2026-12-16 layer-documentation separation all redirect through the
table in [`docs/README.md`](docs/README.md#7-old-paths-and-redirects). Citations of the old paths in
the append-only decision log, `DEVELOPMENT_NOTES.md`, `docs/OPEN_GAPS.md` evidence and
`docs/archive/**` are historical and are left as written.
