# AGENTS.md

Entry point and map for AI coding agents working in this repository. This file is an **index**:
global rules and links. Implementation detail belongs to the owning document, and each layer's
working instructions live in its own `AGENTS.md` (section 6).

## 1. What this project is

`morocco-pc` is a PC build recommendation platform for the Moroccan market. Given a recommendation
query (budget, currency, use case, resolution), the engine selects compatible components, assembles
builds, scores them, ranks them, picks a diverse top set, explains them and persists the pass.

The engine is a Node.js library plus a PostgreSQL schema. Its stages are separable into pure logic
and SQL-executing loaders/persistence (the architecture RFC §6.2 records that 15 non-ingestion
modules execute SQL). One thin layer sits on it and owns no
engine logic: `apps/api/` (Fastify, the HTTP contract, the connection pool). The frontend is
`apps/web/` (own manifest and lockfile, `.github/workflows/web.yml`, contract-drift gate; see
`apps/web/docs/`). V1 was removed on 2026-12-04 and is archived at the annotated tag
`archive/web-v1-final`. There is no authentication anywhere in the tree.
Offer ingestion's eight modules and their five suites live in `apps/offer-ingestion/src/` (RFC §12.3
PR A, manifest batch `offer-ingestion-a`); its CLI (`bin/`) and the three offer gates (`gates/`)
live in the app, and nothing under `scripts/` reaches it (RFC §12.3 PR B).

The repository's layout follows the architecture RFC
([`docs/architecture/SYSTEM_ARCHITECTURE_AND_PROJECT_SEPARATION_RFC.md`](docs/architecture/SYSTEM_ARCHITECTURE_AND_PROJECT_SEPARATION_RFC.md)):
architecture decisions A1-A6 are approved. **The separation steps are implemented: 3a, 3b, 4, 5 and 6.** The database-guard package
boundary: the write-target guard lives in `packages/database-guard/` (PR #27, merged 2026-11-11). The
`recommendation-core` boundary harness (step 4B PR 1, PR #29, merged 2026-11-15 as `56cbb69`): a loadable
`src/index.js` whose surface grows one namespace per extraction batch, a purity gate with its regression suites over every file under `src/`
(`npm run test:core`), the committed export snapshot at `test/export-surface.json`, and the hermetic runner
`test/hermetic-run.js` that proves the suite passes with no `node_modules` reachable — `npm run test:core`
and the hermetic run are both wired into `ci.yml`. **The harness is a boundary gate, and steps 4B PR 2-7 have completed the extraction of pure logic behind it**: the pure
`candidates` modules, the Engine 1 `compatibility` tree, the pure half of `filtering`, the pure Engine 3
`assembly` stage, the Engine 5a `ranking` stage, the Engine 2D `retention` stage, the pure Engine 4
scoring half, Engine 6 `explanation` and `offers/as-of` now live in `packages/recommendation-core/src/`
(the old-path identity shims those moves left behind were **deleted by step 6d**, R-35), and `test/export-surface.json` records the nine
namespaces they publish (added in batch order: PR 2, PR 3, PR 4, PR 5, PR 6 then PR 7), with the RFC
§11.4 `exports` map declared in `packages/recommendation-core/package.json`.

`packages/recommendation-runtime/` is the impure half, and **step 5's move is complete and merged** (PR #72
merged 2026-11-27, re-merged as PR #75 on 2026-11-28 as `a74539a`, the audited code baseline; steps 6 and RFC §12.3 PR A/B merged after it): the W0 boundary harness (`test/boundary.test.js`
with its scanner, `test/surface.test.js`, `test/transaction-ownership.test.js`, the export snapshot at
`test/export-surface.json`), W1's eight loaders, W2's five persistence modules (the three writers and
the two validators) and W3's eight orchestrator modules all live under `packages/recommendation-runtime/src/`;
the identity re-export shims that move left at every old path in `src/recommendation/**` are gone — **step 6d
deleted all 57** (R-35), leaving only the stage test files in the legacy tree; the `ingestion/`
modules it still held moved to `apps/offer-ingestion/src/` in RFC §12.3 PR A. Its entry point publishes the
RFC §11.5 namespaces `{ loaders, orchestrator, persistence }` — pinned by `test/index.test.js`,
`test/loaders-surface.test.js`, `test/orchestrator-index.test.js` and `test/persistence-surface.test.js` —
and `package.json` declares the §11.5 `exports` map (`.`, `./loaders`, `./orchestrator`, `./persistence`;
no `./package.json`, no deep `src` path), enforced by `scripts/lib/runtime-package-exports.test.js` through
Node's real resolver from a throwaway consumer. The three legacy composite seam files
(`src/{candidates,filtering,scoring}/index.js`) were the **owner-approved temporary exception** (Option A,
2026-11-26; RFC §21.4, `packages/recommendation-runtime/docs/MIXED_BARRELS.md` §5); step 6c discharged it
(PR #87) and they are gone.
**Current state**: `apps/api/src/engine.js` imports the engine and the guard by package specifier (PR #83). The Step 5 acceptance review is settled (A2 approved the §11.5 surface as written on 2026-11-11; `master` implements it), and runtime characterization and provenance pass (`verify:extraction` 83 moves in 13 batches, 79 blob-identical plus 4 recorded edits; `check:characterization` pr2-pr7 OK on the merged head).

**Open items**: the isolated TEST-branch database suite is UNKNOWN (not run); B1 and B3-B7 remain open (B2 is superseded, B8 retired; B6/B7 wait on the hosting decision). See [`docs/OPEN_POINTS.md`](docs/OPEN_POINTS.md) for the register. Do not start the extraction from a documentation task.

## 2. Read order

0. `git status` and `git log --oneline -5` — FIRST. This is a shared checkout; another agent may have
   changed files since the session started.
1. [`README.md`](README.md) — one page: what this is, safe quick start, navigation.
2. [`CONTEXT.md`](CONTEXT.md) — the current state: what exists, which environment is which.
3. [`docs/OPEN_POINTS.md`](docs/OPEN_POINTS.md) — what is still open. This is the ONLY
   answer to "what is left"; never reconstruct a backlog from a dated report.
4. [`docs/ROADMAP.md`](docs/ROADMAP.md) — the programme and sprint ledger.
5. [`packages/recommendation-core/docs/ARCHITECTURE.md`](packages/recommendation-core/docs/ARCHITECTURE.md) — the core contract (pipeline,
   HARD/SOFT rules, compatibility policy, scoring, budget, known gaps).
6. [`docs/DECISION_INDEX.md`](docs/DECISION_INDEX.md) — GENERATED lookup (number/title/status/date/
   line). Never edit it by hand; `node scripts/gen-decision-index.js --check` fails when stale.
7. `database/migrations/*.sql` — THE authoritative schema (`001` … `023`, applied in filename order,
   tracked in `schema_migrations`). Column-level truth is the SQL, not prose.

**Reading rules for large files.**

- Start with [`docs/DECISION_INDEX.md`](docs/DECISION_INDEX.md), then read only the decision entry you
  need in `docs/RECOMMENDATION_ENGINE_DECISIONS.md` (Decisions 1-67; every entry opens with a `Status:`
  line). Do not read the whole decision log. Adding an entry follows
  [`docs/decisions/TEMPLATE.md`](docs/decisions/TEMPLATE.md).
- Search large files instead of reading them whole (`docs/RECOMMENDATION_ENGINE_DECISIONS.md`,
  [`DEVELOPMENT_NOTES.md`](DEVELOPMENT_NOTES.md), `apps/api/docs/CONTRACT.md`). Before touching
  migrations, seeds or DB scripts, search `DEVELOPMENT_NOTES.md` for the relevant operational evidence.
- Do not read `docs/archive/` unless the task needs archived history.

**Complete large-file and generated-file inventory.** This is the canonical inventory of every
tracked file over 500 lines (111 files), plus the generated and derived artifacts below that
threshold (and the captured golden fixture corpus as a group). Counts are LF line counts (`wc -l`
convention), measured 2026-12-26. Layer ownership and the reading rule are given for every row;
each owning layer's `AGENTS.md` repeats its own rows in `Do not read in full`. Other captured
golden fixtures under `test/golden/**` (83 tracked files in total, owned by Runtime and exercised
by `test/golden/loaders.test.js` at 909 lines; see `test/golden/CHANGELOG.md`) are frozen capture
outputs: search only, never hand-edit except through the capture workflow in
`test/golden/capture.js`.

| File | Lines | Layer / ownership | Reading rule |
|---|---:|---|---|
| `docs/openapi.json` | 10820 | Cross-layer (generated) | generated by `npm run export:openapi`; search only, never hand-edit |
| `docs/RECOMMENDATION_ENGINE_DECISIONS.md` | 6435 | Cross-layer | use `DECISION_INDEX.md` and read only the needed entry |
| `packages/recommendation-core/test/fixtures/pr4-characterization.json` | 5562 | Core | characterization fixture; search for the case, never hand-edit |
| `src/recommendation/assembly/assemble.test.js` | 2780 | Core (legacy pure-stage test) | search for the test or case name; read only that block |
| `scripts/lib/openapi-compat.test.js` | 2706 | Scripts | search for the test or case name; read only that block |
| `packages/recommendation-core/test/fixtures/pr3-characterization.json` | 2556 | Core | characterization fixture; search for the case, never hand-edit |
| `packages/recommendation-core/test/fixtures/pr5-characterization.json` | 2481 | Core | characterization fixture; search for the case, never hand-edit |
| `docs/archive/architecture/SYSTEM_ARCHITECTURE_AND_PROJECT_SEPARATION_RFC.md` | 2417 | Historical archive | historical archive; only when the task needs history |
| `package-lock.json` | 2338 | Cross-layer (generated/derived) | generated lockfile; search only, never hand-edit |
| `scripts/lib/openapi-compat.js` | 2336 | Scripts | search for the symbol or function; read the affected section |
| `apps/web/package-lock.json` | 2275 | Web | generated lockfile; search only, never hand-edit |
| `DEVELOPMENT_NOTES.md` | 2194 | Cross-layer | search by topic |
| `apps/api/test/db/contract.db.test.js` | 2116 | API | search for the test or case name; read only that block |
| `apps/web/lib/api/schema.d.ts` | 1851 | Web | generated by `npm run gen:api-types`; search only, never hand-edit |
| `docs/archive/plans/agent3-web-sprints.md` | 1829 | Historical archive | historical archive; only when the task needs history |
| `apps/api/package-lock.json` | 1815 | API | generated lockfile; search only, never hand-edit |
| `packages/recommendation-core/test/fixtures/pr2-characterization.json` | 1781 | Core | characterization fixture; search for the case, never hand-edit |
| `apps/api/scripts/lib/oas-3.0.3-schema.json` | 1662 | API | vendored OpenAPI schema reference; search only |
| `scripts/audit-pr2-test-ownership.js` | 1590 | Scripts | search for the symbol or function; read the affected section |
| `scripts/characterize-pr4.js` | 1436 | Scripts | search for the symbol or function; read the affected section |
| `packages/recommendation-runtime/test/composite-lifecycle.test.js` | 1405 | Runtime | search for the test or case name; read only that block |
| `packages/recommendation-runtime/test/boundary-scanner.js` | 1376 | Runtime | search for the helper or case; read only that block |
| `apps/api/src/repository.js` | 1290 | API | search for the route or symbol; read the affected section |
| `packages/recommendation-core/test/retention-retain.test.js` | 1273 | Core | search for the test or case name; read only that block |
| `packages/recommendation-core/test/filter.test.js` | 1252 | Core | search for the test or case name; read only that block |
| `src/recommendation/orchestrator/run.test.js` | 1252 | Runtime (legacy stage test) | search for the test or case name; read only that block |
| `apps/api/docs/CONTRACT.md` | 1219 | API | read the affected section |
| `scripts/characterize-pr5.js` | 1186 | Scripts | search for the symbol or function; read the affected section |
| `scripts/verify-pr2-provenance.js` | 1185 | Scripts | search for the symbol or function; read the affected section |
| `packages/recommendation-core/src/assembly/assemble.js` | 1161 | Core | search for the symbol or function; read the affected section |
| `apps/api/src/routes/recommendations.js` | 1156 | API | search for the route or symbol; read the affected section |
| `scripts/lib/extraction-provenance-cli.test.js` | 1147 | Scripts | search for the test or case name; read only that block |
| `scripts/lib/scenario-eval.js` | 1119 | Scripts | search for the symbol or function; read the affected section |
| `database/seeds/002_catalog_expansion.sql` | 1082 | Database | search for the schema object or seed row; read the affected block |
| `scripts/lib/scenario-eval.test.js` | 1079 | Scripts | search for the test or case name; read only that block |
| `apps/api/test/db/presets.db.test.js` | 1056 | API | search for the test or case name; read only that block |
| `packages/recommendation-runtime/test/composite-lifecycle-scanner.js` | 1034 | Runtime | search for the helper or case; read only that block |
| `scripts/measure-orchestrator.js` | 1025 | Scripts | search for the symbol or function; read the affected section |
| `apps/api/scripts/lib/openapi-docs.js` | 1001 | API | search for the symbol or function; read the affected section |
| `packages/recommendation-core/test/purity-scanner.js` | 986 | Core | search for the helper or case; read only that block |
| `docs/SCHEMA_REFERENCE.md` | 982 | Cross-layer (generated) | generated by `npm run gen:schema`; search only, never hand-edit |
| `scripts/lib/ci-workflow.test.js` | 951 | Scripts | search for the test or case name; read only that block |
| `apps/api/scripts/lib/openapi-examples.js` | 945 | API | search for the symbol or function; read the affected section |
| `test/golden/loaders.test.js` | 909 | Runtime (golden fixture suite) | search for the test or case name; read only that block |
| `scripts/eval-scenarios.js` | 888 | Scripts | search for the symbol or function; read the affected section |
| `docs/archive/superpowers/plans/2026-10-02-og26-budget-aware-retention.md` | 874 | Historical archive | historical archive; only when the task needs history |
| `packages/recommendation-core/test/fixtures/pr6-characterization.json` | 872 | Core | characterization fixture; search for the case, never hand-edit |
| `docs/RECIPES/deploy-eu-colocation.md` | 867 | Cross-layer | read the affected recipe section |
| `scripts/characterize-pr3.js` | 852 | Scripts | search for the symbol or function; read the affected section |
| `src/recommendation/assembly/input.test.js` | 847 | Core (legacy pure-stage test) | search for the test or case name; read only that block |
| `packages/recommendation-core/test/purity.test.js` | 843 | Core | search for the test or case name; read only that block |
| `packages/recommendation-core/src/filtering/filter.js` | 839 | Core | search for the symbol or function; read the affected section |
| `docs/archive/acceptance/step-5-database-acceptance.md` | 815 | Historical archive | historical archive; only when the task needs history |
| `scripts/test-orchestrator-commit.js` | 810 | Scripts | search for the symbol or function; read the affected section |
| `packages/recommendation-core/test/fixtures/pr7-characterization.json` | 802 | Core | characterization fixture; search for the case, never hand-edit |
| `scripts/generate-presets.js` | 801 | Scripts | search for the symbol or function; read the affected section |
| `src/recommendation/assembly/pipeline.test.js` | 799 | Core (legacy pure-stage test) | search for the test or case name; read only that block |
| `apps/api/test/unit/errors.test.js` | 786 | API | search for the test or case name; read only that block |
| `extraction-manifest.json` | 786 | Scripts (extraction provenance) | extraction provenance manifest; never hand-edit |
| `packages/recommendation-core/docs/ARCHITECTURE.md` | 782 | Core | read the affected section |
| `scripts/lib/extraction-edits-cli.test.js` | 781 | Scripts | search for the test or case name; read only that block |
| `scripts/characterize-pr6.js` | 775 | Scripts | search for the symbol or function; read the affected section |
| `packages/recommendation-runtime/test/transaction-behavior.test.js` | 755 | Runtime | search for the test or case name; read only that block |
| `packages/recommendation-runtime/src/filtering/context-loader.js` | 745 | Runtime | search for the symbol or function; read the affected section |
| `docs/archive/PLAN_PLATFORM_P0.md` | 743 | Historical archive | historical archive; only when the task needs history |
| `packages/recommendation-core/test/ranking-rank.test.js` | 736 | Core | search for the test or case name; read only that block |
| `src/recommendation/orchestrator/full-run.test.js` | 726 | Runtime (legacy stage test) | search for the test or case name; read only that block |
| `scripts/lib/test-ownership-audit-cli.test.js` | 718 | Scripts | search for the test or case name; read only that block |
| `packages/recommendation-core/test/explanation-reasons.test.js` | 716 | Core | search for the test or case name; read only that block |
| `apps/api/test/unit/scoring-model-pin-parity.test.js` | 694 | API | search for the test or case name; read only that block |
| `src/recommendation/orchestrator/commit.test.js` | 693 | Runtime (legacy stage test) | search for the test or case name; read only that block |
| `src/recommendation/orchestrator/swap-commit.test.js` | 690 | Runtime (legacy stage test) | search for the test or case name; read only that block |
| `packages/recommendation-core/src/retention/retain.js` | 674 | Core | search for the symbol or function; read the affected section |
| `apps/api/src/app.js` | 673 | API | search for the route or symbol; read the affected section |
| `src/recommendation/orchestrator/swap-preview.test.js` | 672 | Runtime (legacy stage test) | search for the test or case name; read only that block |
| `scripts/characterize-pr7.js` | 668 | Scripts | search for the symbol or function; read the affected section |
| `docs/archive/superpowers/plans/2026-11-01-catalogue-identity-and-served-model-pin.md` | 667 | Historical archive | historical archive; only when the task needs history |
| `src/recommendation/filtering/context-loader.test.js` | 658 | Runtime (legacy stage test) | search for the test or case name; read only that block |
| `scripts/measure-platform-cost.js` | 651 | Scripts | search for the symbol or function; read the affected section |
| `apps/api/test/unit/openapi-snapshot.test.js` | 648 | API | search for the test or case name; read only that block |
| `scripts/characterize-pr2.js` | 643 | Scripts | search for the symbol or function; read the affected section |
| `packages/recommendation-core/test/scoring-configuration.test.js` | 634 | Core | search for the test or case name; read only that block |
| `packages/recommendation-runtime/test/boundary.test.js` | 633 | Runtime | search for the test or case name; read only that block |
| `apps/api/test/unit/openapi-docs.test.js` | 630 | API | search for the test or case name; read only that block |
| `scripts/test-compatibility.js` | 628 | Scripts | search for the symbol or function; read the affected section |
| `.github/workflows/ci.yml` | 625 | Cross-layer (CI) | read the affected job or step |
| `scripts/smoke-api-role.js` | 623 | Scripts | search for the symbol or function; read the affected section |
| `scripts/lib/extraction-manifest.js` | 615 | Scripts | search for the symbol or function; read the affected section |
| `packages/recommendation-core/src/scoring/configuration.js` | 605 | Core | search for the symbol or function; read the affected section |
| `scripts/test-layer4.js` | 602 | Scripts | search for the symbol or function; read the affected section |
| `test/golden/loader-identity.js` | 579 | Runtime (golden fixture suite) | search for the symbol or function; read the affected section |
| `packages/recommendation-core/test/retention-budget-floor.test.js` | 576 | Core | search for the test or case name; read only that block |
| `packages/recommendation-runtime/src/orchestrator/swap-commit.js` | 573 | Runtime | search for the symbol or function; read the affected section |
| `apps/api/test/unit/contract.test.js` | 570 | API | search for the test or case name; read only that block |
| `database/seeds/001_minimal_builds.sql` | 560 | Database | search for the schema object or seed row; read the affected block |
| `docs/archive/superpowers/plans/2026-10-05-remaining-limitations.md` | 557 | Historical archive | historical archive; only when the task needs history |
| `src/recommendation/assembly/gpu-input.test.js` | 552 | Core (legacy pure-stage test) | search for the test or case name; read only that block |
| `apps/api/test/db/recommendations.db.test.js` | 550 | API | search for the test or case name; read only that block |
| `packages/recommendation-runtime/src/orchestrator/swap-preview.js` | 550 | Runtime | search for the symbol or function; read the affected section |
| `src/recommendation/assembly/prices.test.js` | 550 | Core (legacy pure-stage test) | search for the test or case name; read only that block |
| `packages/recommendation-core/test/candidates.test.js` | 533 | Core | search for the test or case name; read only that block |
| `src/recommendation/persistence/persist-rejections.test.js` | 528 | Runtime (legacy stage test) | search for the test or case name; read only that block |
| `scripts/lib/generate-presets-cli.test.js` | 527 | Scripts | search for the test or case name; read only that block |
| `packages/recommendation-core/src/explanation/reasons.js` | 522 | Core | search for the symbol or function; read the affected section |
| `scripts/lib/extraction-manifest.test.js` | 519 | Scripts | search for the test or case name; read only that block |
| `database/seeds/004b_case_cooler.sql` | 516 | Database | search for the schema object or seed row; read the affected block |
| `src/recommendation/candidates/loader.test.js` | 516 | Runtime (legacy stage test) | search for the test or case name; read only that block |
| `apps/api/test/unit/swap-preview.test.js` | 514 | API | search for the test or case name; read only that block |
| `packages/recommendation-core/test/scoring-build-score.test.js` | 510 | Core | search for the test or case name; read only that block |
| `packages/recommendation-core/test/compatibility-case-radiator-memory.test.js` | 509 | Core | search for the test or case name; read only that block |
| `apps/api/test/helpers/stub.js` | 505 | API | search for the helper or case; read only that block |
| `apps/offer-ingestion/package-lock.json` | 192 | Ingestion | generated lockfile; search only, never hand-edit |
| `docs/DECISION_INDEX.md` | 112 | Cross-layer (generated) | generated by `npm run gen:decisions`; lookup only, never hand-edit |
| `.dependency-cruiser-known-violations.json` | 110 | Cross-layer (generated/derived) | derived boundary-ratchet baseline; search only |
| `docs/DATA_STATE.md` | 90 | Cross-layer (generated) | generated by `npm run gen:schema`; search only, never hand-edit |
| `packages/recommendation-core/test/export-surface.json` | 16 | Core | generated export-surface snapshot; search only |
| `packages/recommendation-runtime/test/export-surface.json` | 6 | Runtime | generated export-surface snapshot; search only |
| `contract/openapi-1.14.0.json` | 1 | API (published contract) | authoritative published wire contract; never hand-edit |

## 3. Source of truth

| Question | Trust this |
|---|---|
| What the system actually does | `database/migrations/*.sql` and the code with its tests |
| Why engine behavior is the way it is | `docs/RECOMMENDATION_ENGINE_DECISIONS.md` |
| Engine design and policy | `packages/recommendation-core/docs/ARCHITECTURE.md` |
| Loader, snapshot and transaction contract | `packages/recommendation-runtime/docs/LOADERS_AND_TRANSACTIONS.md` |
| The published HTTP contract | `contract/openapi-<major>.<minor>.<patch>.json` |
| The HTTP surface | `apps/api/docs/CONTRACT.md` (normative), `apps/api/docs/OPERATIONS.md` (operations) + `apps/api/src/` module headers |
| Ingestion design | `apps/offer-ingestion/docs/PIPELINE_DESIGN.md` |
| What exists / current status | `CONTEXT.md` |
| What is still open | `docs/OPEN_POINTS.md` (evidence: `docs/OPEN_GAPS.md`) |
| How to run and operate things | `DEVELOPMENT_NOTES.md` |
| Exact columns, enums, indexes | `database/migrations/` then generated `docs/SCHEMA_REFERENCE.md` |
| A module's vocabulary and inputs | that module's `index.js` header comment |

Precedence when they conflict: code + migrations (with tests) > decision log > architecture design >
`CONTEXT.md` > `DEVELOPMENT_NOTES.md`. Follow the code, and report the drift rather than silently
picking a side.

## 4. Repository map

| Path | What lives there |
|---|---|
| `README.md` | orientation and navigation |
| `CONTEXT.md` | current state (not history) |
| `DEVELOPMENT_NOTES.md` | dated operational lessons and measurements |
| `docs/OPEN_POINTS.md`, `docs/OPEN_GAPS.md` | open-points register and its evidence trail |
| `docs/ROADMAP.md` | programme, sprint ledger, owner-gated backlog |
| `docs/GLOSSARY.md`, `docs/TEST_MAP.md` | load-bearing vocabulary; which test pins which contract |
| `docs/RECOMMENDATION_ENGINE_DECISIONS.md` | append-only decision log (Decisions 1-67) |
| `packages/recommendation-core/` | pure engine: `README.md`, `AGENTS.md`, `docs/ARCHITECTURE.md`, `docs/MODULES.md`, `docs/TESTING.md`, `docs/recipes/` |
| `packages/recommendation-runtime/` | loaders, orchestrator and persistence: `README.md`, `AGENTS.md`, `docs/*` |
| `packages/database-guard/` | write-target guard: `README.md`, `src/index.js`, `test/` |
| `docs/development/` | the extraction workflow (`extraction-workflow.md`): the evidence a future module move must produce, and what each gate proves |
| old layer-doc paths (`docs/api/`, `docs/engine/`, `docs/ingestion/`, `docs/database/`) | the pointer stubs were removed on 2026-12-25; see the permanent redirect table in [`docs/README.md`](docs/README.md) §7 |
| `docs/RECIPES/` | deployment, release and documentation-governance recipes |
| `docs/decisions/`, `docs/briefs/`, `docs/architecture/`, `docs/archive/` | templates, epic briefs, the RFC, superseded documents |
| `docs/DECISION_INDEX.md`, `docs/SCHEMA_REFERENCE.md`, `docs/DATA_STATE.md`, `docs/openapi.json` | GENERATED — never hand-edit |
| `extraction-manifest.json` | versioned extraction provenance (schema: `scripts/lib/extraction-manifest.js`): one batch per extraction PR, each with its immutable baseline SHA, source/destination pairs, identity policy and optional characterization record (fixture, capture command, capture-commit subject, and any `capture_paths` the capture commit may add - each proven absent at the baseline) |
| `database/migrations/` | authoritative schema, `001`–`023` |
| `database/seeds/` | idempotent DML-only seed data |
| `src/recommendation/` | legacy stage test files only; the engine lives in `packages/recommendation-core/` (pure logic) and `packages/recommendation-runtime/` (loaders, persistence, orchestrator) |
| `apps/api/` | the HTTP API (Fastify, TypeBox contracts, SQL repository, Dockerfile): `README.md`, `AGENTS.md`, `docs/CONTRACT.md`, `docs/OPERATIONS.md` |
| `apps/` | `api/`, `offer-ingestion/` and `web/` (the frontend: own manifest and lockfile, `.github/workflows/web.yml`, contract-drift gate; see `apps/web/docs/`) |
| `scripts/` | CLIs: migrations, seeds, schema checks, gates, measurements |

## 5. Hard rules (global)

- **Never reset, drop, truncate or restore the shared Neon database.** It is the only dev database.
- **Write-capable tests and scripts go through `packages/database-guard/src/index.js` / `TEST_DATABASE_URL`.** Never
  run a write test against `DATABASE_URL`. A real-database apply needs a recorded restore point and
  leaves an audit line in `database/migration-applies.jsonl`.
- **Never rewrite or renumber a committed migration**, and never bypass the ledger: apply through
  `scripts/run-migrations.js` (`001` … `023`), which applies only the pending tail.
- **Never commit `.env`, `node_modules` or secrets.** `.env` is never read, printed or copied by an
  agent; use the variable names only.
- **Generated documents stay generated.** `docs/DECISION_INDEX.md`, `docs/SCHEMA_REFERENCE.md` and
  `docs/DATA_STATE.md` are written only by `npm run gen:decisions` / `npm run gen:schema`.
- **Preserve line endings.** Follow `.gitattributes`: root `AGENTS.md`, `CLAUDE.md`, `README.md`,
  package/app READMEs and package/app docs are LF; `CONTEXT.md`, `DEVELOPMENT_NOTES.md`, `docs/**`,
  `database/**`, `apps/offer-ingestion/docs/**` and `packages/recommendation-core/docs/ARCHITECTURE.md`
  are CRLF. Match the file you edit.
- **Shared checkout.** Stage explicit paths (`git commit -- <paths>`), re-read `git status`/`git log`
  before relying on a row id or file state, and never rewrite another agent's commit.
- **`PASS | FAIL | UNKNOWN | CONDITIONAL` is load-bearing.** NULL is UNKNOWN; UNKNOWN is never PASS
  and never FAIL. Determinism is a requirement, not a preference.
- **Never execute a repo script to probe its flags or behavior.** Read its source: `--help` is not
  guaranteed, and an unknown argument may run the default path. `scripts/run-seeds.js` ignored argv,
  loaded `.env` and targeted `DATABASE_URL`, so `--help` applied every seed to the shared database.
- The write attestations are the operator's by default. An agent may pass `--confirm-test-db`, and run the acceptance procedure (runbook §4.1), only when ALL of the following hold:
  1. The prompt for that run contains the line `OWNER AUTHORIZATION (R-43, <date>): agent may run <named procedure> on a fresh acceptance branch of parent <named parent branch>.` The authorization covers that one run and expires with it.
  2. The target is a Neon branch the agent created for this run as a child of the parent named in the authorization. Before any write, the agent measures the baseline (queries, build_candidates, presets, profiles) read-only on that new branch and proceeds only if it meets the runbook §3.1 clean-parent definition. Production, the persistent TEST branch, the shared dev branch and every EU database are never targets. Where the §3.1 clean-parent definition is unresolved (R-41), the authorization line states the owner's explicit disposition for that run.
  3. The Target Verification Block (runbook §1.1) passed in two phases. Phase A (no connection to the target: Neon API and environment checks only) printed PASS before the first DB command. Phase B (read-only identity and baseline queries) printed PASS before the first write-capable command (migration, seed or DB-writing suite). Before each write-capable command Phase A is re-checked and both phases are re-printed.
  4. The agent deletes only the branch it created, at the end of the run, and records the run per runbook §10.
  `--confirm-shared` is never passed by an agent. On any mismatch the agent stops and reports; it does not retry with modified commands.
- **Do not change a count, test figure, decision range or migration range without re-measuring it.**
- **A gate verdict is evidence; prose is a claim.** Report PASS / FAIL / BLOCKED and say which ran.

## 6. Layer instructions

Read the owning file before changing that layer:

| Layer | Agent instructions | Authoritative document |
|---|---|---|
| Core (pure stages) | [`packages/recommendation-core/AGENTS.md`](packages/recommendation-core/AGENTS.md) | `packages/recommendation-core/docs/ARCHITECTURE.md` |
| Runtime (loaders, orchestrator, persistence) | [`packages/recommendation-runtime/AGENTS.md`](packages/recommendation-runtime/AGENTS.md) | `packages/recommendation-runtime/docs/LOADERS_AND_TRANSACTIONS.md`, `ORCHESTRATOR_ENTRY_POINTS.md` |
| Database guard | [`packages/database-guard/AGENTS.md`](packages/database-guard/AGENTS.md) | `packages/database-guard/README.md` + `src/index.js` |
| API | [`apps/api/AGENTS.md`](apps/api/AGENTS.md) | `apps/api/docs/CONTRACT.md` + `apps/api/docs/OPERATIONS.md` |
| Database (schema, seeds, role) | [`database/AGENTS.md`](database/AGENTS.md) | `database/migrations/` |
| Offer ingestion | [`apps/offer-ingestion/AGENTS.md`](apps/offer-ingestion/AGENTS.md) | `apps/offer-ingestion/docs/PIPELINE_DESIGN.md` |
| Web (frontend) | [`apps/web/AGENTS.md`](apps/web/AGENTS.md) | `apps/web/docs/AGENT_RULES.md` + `apps/web/docs/README.md` |
| Scripts (root CLIs, gates, libs) | [`scripts/AGENTS.md`](scripts/AGENTS.md) | root `package.json` scripts + the owning layer's `AGENTS.md` |

### Common test rules

- Before editing a layer, read its `AGENTS.md`. Each layer file has a `Do not read in full` section and a `Tests to run` section.
- A task touching several layers runs the union of their commands.
- A change to root package files (`package.json`, `package-lock.json`) or an unmapped path runs the full DB-free set: `npm run test:unit`, `npm run test:ingestion`, `npm run test:scripts`, `npm run test:database-guard`, `npm run test:core`, `node packages/recommendation-core/test/hermetic-run.js`, `npm run test:runtime`, `npm run test:api`, `npm run lint:boundaries`, `npm run check:contract`, `node scripts/check-openapi-compatibility.js --base=origin/master`, `npm run verify:docs -- --offline`, `npm run check:doc-links`, `node scripts/gen-decision-index.js --check`.
- DB suites run only in CI or on a disposable database. Never use `--confirm-shared` outside CI's throwaway database.
- CI's ordinary `npm run test:scripts` runs every `scripts/lib/*.test.js`, including `scripts/lib/test-ownership-audit-cli.test.js` and `scripts/lib/extraction-provenance-cli.test.js`. Neither file auto-skips on Windows. For a full local scripts run on Windows, replace `npm run test:scripts` with this explicit PowerShell command, which excludes those two Git-history-heavy files:
  ```powershell
  node --test (Get-ChildItem scripts/lib/*.test.js | Where-Object { $_.Name -notin @('test-ownership-audit-cli.test.js', 'extraction-provenance-cli.test.js') } | ForEach-Object FullName)
  ```
  Run those two excluded files explicitly (`node --test scripts/lib/test-ownership-audit-cli.test.js scripts/lib/extraction-provenance-cli.test.js`) only when their tested code changed; CI still runs both via `npm run test:scripts`.
- CI is the full check. Report the commands you ran, and what you left to CI.

## 7. Verification

| Command | Purpose |
|---|---|
| `npm run test:unit` | legacy engine stage tests (`src/**/*.test.js`, no DB) |
| `npm run test:ingestion` | offer-ingestion unit tests (`apps/offer-ingestion/src/**/*.test.js` and `apps/offer-ingestion/test/**/*.test.js`, no DB) |
| `npm run test:scripts` | every `scripts/lib/*.test.js` suite: run matching files for a path change, full only for shared script libs, workflows, package wiring or extraction tooling (see `scripts/AGENTS.md`) |
| `npm run test:database-guard` | the extracted guard's own suite (`packages/database-guard/test/*.test.js`) |
| `npm run test:runtime` | the runtime package harness (`packages/recommendation-runtime/test/*.test.js`); discovery runs first, so an empty glob cannot pass |
| `npm run test:core` | the pure core's boundary harness (`packages/recommendation-core/test/*.test.js`): loader, export snapshot, purity scan, hermetic reachability fixtures |
| `node packages/recommendation-core/test/hermetic-run.js` | RFC §11.6 hermetic run: copies the package outside the repo, refuses if any `node_modules` is reachable, runs the suite there with `NODE_PATH` emptied |
| `npm run test:api` | HTTP API unit tests (DB-free, `fastify.inject`) |
| `npm run lint:boundaries` | dependency-cruiser boundary ratchet over `apps`, `src`, `scripts` and `packages`; only a NEW violation fails |
| `npm run check:contract` | one versioned `contract/openapi-*.json`; fails on any second copy |
| `node scripts/check-openapi-compatibility.js --base=origin/master` | contract compatibility against a Git ref (ADDITIVE passes, unapproved BREAKING fails) |
| `npm run test:api:db` | HTTP end-to-end against the TEST branch (nightly; writes) |
| `npm run verify:docs` | doc-claim gates plus link and ownership checks; `--offline` for a DB-free run, `--live` adds read-only DB checks |
| `npm run check:doc-links` | active-doc Markdown link resolution and `docs/ownership.json` coverage (DB-free) |
| `npm run check:characterization` | the PR 2 characterization fixture still reproduces the pre-move behaviour (`--check` never writes); `check:characterization:pr3` … `:pr7` run the same check for later batches |
| `npm run verify:extraction` | manifest-driven extraction provenance: every declared move is blob-identical to its batch baseline (L3) and each characterized batch's fixture predates its move (L2); a recorded post-extraction edit is proven from its two commits (edit, then manifest record) in `docs/development/extraction-workflow.md` §3.13 |
| `npm run verify:ownership` | test-ownership audit against the PR 2 baseline; `--base=<git-ref>` selects another revision explicitly |
| `node scripts/gen-decision-index.js --check` | decision index freshness |
| `npm run verify:replay -- --test-db` | replay every migration into an empty DB and diff by definition |
| `node scripts/run-migrations.js --check` | pending migrations |
| `npm run check:whitespace` | whitespace errors against a base ref (`git diff --check`); a blank-at-EOF finding is exempt ONLY for a manifest-proven byte-identical extraction destination |

There is no build or typecheck at the repository root; `lint:boundaries` is the only root lint gate — do not invent another. `apps/web/` owns its own typecheck and build (see `apps/web/docs/`).

## 8. Documentation commands

| Command | Purpose |
|---|---|
| `npm run gen:decisions` | regenerate `docs/DECISION_INDEX.md` |
| `npm run gen:schema` | regenerate `docs/SCHEMA_REFERENCE.md` + `docs/DATA_STATE.md` (needs `DATABASE_URL`) |
| `npm run verify:docs` | verify fact-shaped doc claims against the tree (offline) or the DB (`--live`) |
| `npm run check:doc-links` | verify active-doc links resolve and every active doc has an owner in `docs/ownership.json` |

Adding a Decision N+1 breaks `verify-docs` by design (it asserts the heading/`Status:` counts and the
"Decisions 1-N" range in this file). Bump the counts in `scripts/verify-docs.js` and the range here in
the same commit; regenerate the index. Editing an entry's `Status:` line also makes the generated
index stale.

## 9. Known drift — check before trusting

These are the traps that have cost the most time; detail and evidence live in
`DEVELOPMENT_NOTES.md` and the owning layer's `AGENTS.md`.

- **Acceptance criteria are easy to attribute to the wrong decision.** PI-1 (pool independence) is
  Decision 23 criterion 3, not Decision 20.
- **The engine architecture document is a design baseline, dated 2026-09-12.** Where it disagrees with
  the decision log or the code, the code wins.
- **All four Decision 26 item B rules are ENFORCED** (Decision 45, E8). A document calling one of them
  unenforced is a defect that `verify-docs` check 9 (`engine-enforcement-claims`) fails.
- **Engine 6 (explanation) is shipped** and wired by `orchestrator/full-run.js` (Decision 22); some
  prose still describes it as planned.
- **`scripts/verify-hardware-schema.js` is broken and not safe to re-run.** Use the read-only
  `verify-schema.js` / `verify-constraints.js` / `verify-fks.js`.
- **Never split a seed file on `;` to run or rehearse it.** A `;` inside a header comment splits
  mid-comment, and a seed carrying its own `BEGIN`/`COMMIT` cannot be rollback-rehearsed by wrapping
  it in an outer transaction. See `database/AGENTS.md`.
- **Old documentation paths.** `docs/ARCHITECTURE.md`, `docs/API.md` and `docs/PIPELINE_DESIGN.md`
  moved on 2026-11-11; on 2026-12-16 layer docs moved beside their owners (engine/core,
  runtime, API, ingestion, database) with a permanent redirect table in [`docs/README.md`](docs/README.md);
  the pointer stubs were removed on 2026-12-25 (one remains: `database/LAYER4_RECONCILIATION_PLAN.md`).
  Citations of the old paths in the append-only decision log,
  `DEVELOPMENT_NOTES.md`, `docs/OPEN_GAPS.md` evidence and `docs/archive/**` are historical and
  deliberately left as written.
