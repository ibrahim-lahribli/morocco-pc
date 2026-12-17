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
npm run test:unit        # engine suite, no database needed (725)
npm run test:core        # extracted pure core, no database needed (697)
npm run test:runtime     # runtime package harness, no database needed (284)
npm run test:scripts     # gate/CLI suites (940)
npm run test:api         # HTTP contract suites, DB-free (222)
npm run test:db          # connectivity + table listing
npm run start:api        # TEST branch, or API_ALLOW_SHARED=1
```

Every figure above is measured, **as of `59a8b22`, run `49829737832`** (`ci`, `master`, 2026-12-16, Linux, Node 22):
`test:unit` **725 / 725**, `test:scripts` **940 / 940**, `test:core` **697 / 697**, `test:runtime`
**284 / 284**, `test:api` **222 / 222**, `test:database-guard` **15 / 15**, and the hermetic run
**697 / 697**. On a Windows checkout the symlink-dependent cases in `test:core` and `test:runtime`
are skipped; CI on Node 22 reports the full pass.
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
`contract/openapi-1.12.0.json`; the standalone document adds documentation without changing API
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
| What is still open (R-01 … R-46, class/owner) | [`docs/OPEN_POINTS.md`](docs/OPEN_POINTS.md) |
| Programme, sprint ledger and open backlog | [`docs/ROADMAP.md`](docs/ROADMAP.md) |
| Vocabulary and the decision-id conventions | [`docs/GLOSSARY.md`](docs/GLOSSARY.md) |
| Which test pins which contract | [`docs/TEST_MAP.md`](docs/TEST_MAP.md) |
| Agent entry point and global rules | [`AGENTS.md`](AGENTS.md) |

**By owner**

| Area | Read | Recipes |
|---|---|---|
| Engine (pure logic) | [`docs/engine/ARCHITECTURE.md`](docs/engine/ARCHITECTURE.md) — pipeline, HARD/SOFT policy, compatibility, scoring, budget | [`docs/engine/recipes/`](docs/engine/recipes/) |
| Runtime (loaders, snapshot, transaction) | [`packages/recommendation-runtime/docs/LOADERS_AND_TRANSACTIONS.md`](packages/recommendation-runtime/docs/LOADERS_AND_TRANSACTIONS.md) | — |
| HTTP API | [`docs/api/CONTRACT.md`](docs/api/CONTRACT.md), then `apps/api/src/` module headers | [`docs/database/recipes/provision-the-api-role.md`](docs/database/recipes/provision-the-api-role.md) |
| Offer ingestion | [`docs/ingestion/PIPELINE_DESIGN.md`](docs/ingestion/PIPELINE_DESIGN.md) | [`docs/ingestion/recipes/import-offers.md`](docs/ingestion/recipes/import-offers.md) |
| Database (schema, migrations, seeds, role) | `database/migrations/*.sql` (the schema), `docs/SCHEMA_REFERENCE.md` (generated mirror) | [`docs/database/recipes/`](docs/database/recipes/) |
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

```
README.md            this page: what the project is, safely, and where to read
AGENTS.md            agent index: read order, precedence, safety rules, links
CONTEXT.md           current state (not a handoff, not history)
DEVELOPMENT_NOTES.md dated operational evidence
docs/
  OPEN_POINTS.md  OPEN_GAPS.md  ROADMAP.md  GLOSSARY.md  TEST_MAP.md
  RECOMMENDATION_ENGINE_DECISIONS.md      append-only decision log
  DECISION_INDEX.md  SCHEMA_REFERENCE.md  DATA_STATE.md    GENERATED (never hand-edit)
  engine/       ARCHITECTURE.md, recipes/, AGENTS.md
  api/          CONTRACT.md
  ingestion/    PIPELINE_DESIGN.md, recipes/, AGENTS.md
  database/     recipes/
  RECIPES/      deployment, release and documentation-governance recipes
  decisions/  briefs/  architecture/  archive/
```

`docs/ARCHITECTURE.md`, `docs/API.md` and `docs/PIPELINE_DESIGN.md` no longer exist at those paths:
they moved to `docs/engine/ARCHITECTURE.md`, `docs/api/CONTRACT.md` and
`docs/ingestion/PIPELINE_DESIGN.md` on 2026-11-11. Citations of the old paths in the append-only
decision log, `DEVELOPMENT_NOTES.md` and `docs/archive/**` are historical and are left as written.
