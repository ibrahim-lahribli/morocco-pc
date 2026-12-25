# audit-docs.md — layer separation and documentation audit

Date: 2026-12-25 · Repo: `morocco-pc` (worktree `morocco-pc---Copy`, HEAD `9c4ca4a`)
Report path: outside the repo (`../audit-docs.md` from the repo root).

## Summary

- **Code separation is largely real.** Core has no runtime imports or dependencies; runtime reaches core only through `src/core-entry.js` (`../../recommendation-core`); the API reaches the engine only through `apps/api/src/engine.js` by package specifier; offer-ingestion uses only its own code plus `@morocco-pc/database-guard`; `src/recommendation/` holds only 32 `*.test.js` files. No import cycle was found by static scan.
- **Gates that ran here:** `npm run verify:docs -- --offline` → PASS; `npm run check:doc-links` → PASS (70 active files, 205 links; 75 ownership entries). **`npm run lint:boundaries` could not run** (`depcruise` not installed; no `node_modules` in this checkout).
- **Docs drift is real and mostly in layer recipes and status counts:** one stale safety procedure (offer recipe tells the operator to run `npm run seed` on shared), one wrong script path (`database/AGENTS.md`), an orphan open-points range in five docs (R-46 vs R-50), stale RFC header, stale `TEST_MAP.md` statements, a missing archive file in the archive index, and a doc-vs-code boundary rule ("package specifiers") that scripts do not follow and no gate enforces.
- **Common docs folder `docs/` holds 83 files** (40 active + 43 archived). Many active files are 5–9-line redirect stubs kept for one migration cycle; no active Markdown link points at them.

## 1. Layers: folders, allowed dependencies, actual state

| Layer | Folder | Allowed dependencies (per AGENTS/README) | Actual imports / manifest | Enforcing gate | Verdict |
|---|---|---|---|---|---|
| Core (pure engine) | `packages/recommendation-core/` | relative paths inside itself only; zero npm deps; no `pg`/`dotenv`/`fs`/`http`/`process.env` | `src/**` uses relative requires only; `package.json` has no `dependencies`/`devDependencies`; `exports` map = 11 subpaths | `test/purity.test.js`, `index.test.js`, `surface.test.js`, hermetic run, depcruise `core-no-third-party`, `core-no-outward`, `engine-no-migrations` | PASS (static scan) |
| Runtime (loaders, persistence, orchestrator) | `packages/recommendation-runtime/` | core public entry only, injected client only, no pool/env read, no declared dependencies | `src/core-entry.js:22` `require('../../recommendation-core')`; every other `src` file uses `../core-entry` or own relative; only `node:crypto` builtin; no deps declared | `test/boundary.test.js`, `test/core-reach.test.js`, `transaction-ownership.test.js`, `namespace-barrels.test.js`, depcruise `runtime-no-pg` | PASS (static scan). Note: no depcruise rule blocks runtime→apps/scripts; the package tests do the work. |
| Database guard | `packages/database-guard/` | nothing at all; zero third-party deps; seven exports; never loads `.env` | `src/index.js` standalone, no manifest deps | `test/db-url.test.js` (exact export list + `require(...)` scan) | PASS (documented). No depcruise rule restricts this package; gate is test-level only. |
| HTTP API | `apps/api/` | Fastify/TypeBox/pg/etc.; guard, core, runtime by package specifier; only `engine.js` reaches the engine; pg only in `db.js` | `engine.js:33-38` requires runtime `./orchestrator`, `./loaders` and core `./assembly`, `./candidates`, `./retention`, `./scoring`; `db.js:26` requires guard; `pg` appears once in `apps/api/src` | depcruise `api-engine-single-door`, `api-engine-single-door-packages`; `test/unit/import-boundary.test.js`; `api-standalone` job | PASS (static scan) |
| Offer ingestion | `apps/offer-ingestion/` | own code + `@morocco-pc/database-guard`, `pg`, `dotenv`; no engine stage; `src|bin|gates` cannot require `scripts/` | `src/ingest-args.js:41` and `src/target-digest.js:23` require guard by specifier; no engine/scripts imports in runtime code | depcruise `ingestion-no-engine-stages`, `ingestion-no-root-scripts`, `scripts-no-offer-ingestion-internals`; `test/import-boundary.test.js`; own manifest/lockfile | PASS (static scan) |
| Web | `apps/web/` | own code, own manifest/lockfile, reads `contract/openapi-1.14.0.json` via its drift gate; no DB, no API change | no imports of packages/apps; imports are local/next/react/node builtins | own `web.yml` (`typecheck`, `unit`, `tokens`, `api-types`, `e2e`) | PASS (static scan). Not covered by depcruise rules or repo link/ownership gates. |
| Legacy stage tests | `src/recommendation/` | only `*.test.js` in nine stage dirs | 32 files, all `*.test.js` | `verify-docs` check 6 (`scripts/lib/engine-layout.js`) | PASS (gate output) |
| Scripts (cross-layer) | `scripts/` | CLIs over packages/apps/database; consumers of the guard | **Deep-imports package `src/` throughout** (e.g. `characterize-pr2.js:62-72`, `eval-scenarios.js:65-66`, `verify-pool-independence.js:50`, `measure-api-pass-phases.js:63-76`, `measure-platform-cost.js:64-82`); requires guard by relative path `../packages/database-guard/src` (`apply-api-role.js:53`, `apply-seed.js:50`, `run-migrations.js:126`, …); 12 known `apps/api/src` reaches in `.dependency-cruiser-known-violations.json` | none for specifier depth — `.dependency-cruiser.js:4-8` says specifier/depth is deliberately not a rule | **Doc/gate drift** (see Finding H4) |

**Cycles.** `npm run lint:boundaries` (which would run the `no-circular` rule) could not run here. A manual scan of all `require()` lines in `src/`, `packages/`, `apps/api/src`, `apps/offer-ingestion/{src,bin,gates}`, `apps/web` shows a one-way graph: core → itself; runtime → core; API → runtime/core/guard; ingestion → guard; scripts → all of the above; web → itself. **No cycle found; full dependency-cruiser verification is UNKNOWN (not run).**

**Misplaced code / boundary oddities.**
- `packages/recommendation-runtime/src/filtering/pipeline.js` is infrastructure composition; RFC §11.2 places composition at `orchestrator/` (or a loader entry), published under `./loaders` (`MIXED_BARRELS.md:24-31` records this). Minor.
- `apps/api/test/unit/scoring-model-pin-parity.test.js:48` requires runtime `src/scoring/load-scoring-model` by deep path (not an export). Test-only; unenforced.
- `scripts/` require package internals and guard source by relative path, while `packages/AGENTS.md:40` and `packages/database-guard/README.md:35` state consumers import the guard by package specifier and core/runtime docs state consumers never use deep `src/` paths.
- `test/golden/_scratch-*.md` (23 files) and two baselines sit beside golden fixtures; only `_scratch-v4-e3.md` and one `_scratch-v9…` file are cited by seed 020. Usage otherwise UNKNOWN.

## 2. Findings by severity

### High

- **H1 — Stale and unsafe seed procedure in an operator recipe.** `apps/offer-ingestion/docs/recipes/import-offers.md:243` says "Apply to the shared DB (`npm run seed` applies all seeds in order …)". The runner now requires `--confirm-shared` or `--restore-point=<id>` for any `DATABASE_URL` apply and `--test-db --confirm-test-db` for TEST (`scripts/run-seeds.js:22-29,52-64`). Same stale pattern in `database/recipes/add-a-seed.md:16,23` ("Apply against the shared DB only after the dry-run reads right"; `npm run seed`) and `packages/recommendation-core/docs/recipes/add-a-scoring-model-version.md:23` (`npm run seed` with no target/flags), and `database/recipes/add-a-seed.md:12` still calls Decision 26 deferred-rule queries "binding" although Decisions 45/E8 closed OG-09–OG-12.
- **H2 — Wrong script path in `database/AGENTS.md`.** `database/AGENTS.md:62` says `node scripts/verify-replay.js --test-db`. No such file exists; the script is `scripts/verify-migrations-replay.js` (npm script `verify:replay`). A doc-command scan over all active Markdown found this as the only missing *root* script citation outside historical files.
- **H3 — Open-points range is stale in five active docs.** `docs/OPEN_POINTS.md:7` and rows R-47…R-50 (`docs/OPEN_POINTS.md:83-87`) define 50 rows, but `AGENTS.md:66`, `README.md:103`, `docs/README.md:54`, `docs/ROADMAP.md:10`, `docs/OPEN_GAPS.md:3` all say "R-01 … R-46". The register was extended 2026-12-18…22 without updating the summaries.
- **H4 — A stated dependency rule is not enforced and the code breaks it.** Docs state consumers use package specifiers/public entries (`packages/AGENTS.md:40`, `packages/recommendation-core/README.md:8-11`, `packages/database-guard/README.md:35`). `.dependency-cruiser.js:4-8` explicitly declines to police specifier depth, and `scripts/**` deep-require package `src/` files and the guard's `src/index.js` (examples above). No gate can fail this; only documentation claims it.

### Medium

- **M1 — RFC status header is stale.** `docs/architecture/SYSTEM_ARCHITECTURE_AND_PROJECT_SEPARATION_RFC.md:4` states the live contract is `contract/openapi-1.12.0.json (v1.12.0)` and `src/recommendation/**` holds "31 stage test files". Actual: `contract/openapi-1.14.0.json` (v1.14.0) and `verify-docs --offline` reports 32 stage test files. The RFC also still contains old script paths (`scripts/ingest-offers.js`, `scripts/lib/db-url.js`) in its historical body.
- **M2 — `docs/TEST_MAP.md` has stale structural claims.** Line 5 says "Run everything with `npm run test:unit`" (suites are now split across `test:unit`, `test:core`, `test:runtime`, `test:scripts`, `test:api`, `test:ingestion`). Line 42 says the engine stage layout includes "`ingestion/` by exact name"; `scripts/lib/engine-layout.js:26-37` requires exactly nine directories and treats `ingestion/` as an unexpected root entry. Line 64 keeps the old pinned decision counts "(46 headings / 52 Status: …)" while `scripts/verify-docs.js:159` pins 65 global headings / 5 nested / 71 Status lines.
- **M3 — `database/recipes/add-a-migration.md:20` contradicts its own later section and the code.** It says "the log's `target` field can only be `shared` or `test`"; the same file later (and `scripts/lib/migrations.js`, `database/AGENTS.md`) documents `target` as `db:<12 hex>`, with `shared`/`test` accepted only as legacy lines. (The file also still says "Update `docs/SCHEMA_REFERENCE.md`" only, not DATA_STATE, though `gen:schema` writes both.)
- **M4 — Runtime contract doc still describes deleted shims.** `packages/recommendation-runtime/docs/LOADERS_AND_TRANSACTIONS.md:16` says each module is "moved behind identity shims"/"each behind an identity shim at its old path" and line 31 attributes the core-reach rejection to `test/boundary.test.js` only. Step 6d deleted all shims; the reach gate is `packages/recommendation-runtime/test/core-reach.test.js`.
- **M5 — Archive index lists a file that does not exist.** `docs/archive/README.md:48` lists `superpowers/specs/2026-11-02-web-v2-design.md`; no such file is tracked. (Archive is excluded from the link checker, and the index uses code spans, not links, so no gate sees it.) Also `docs/OPEN_GAPS.md:11` still says "last revised 2026-10-31" while the file last changed 2026-12-16.
- **M6 — `docs/OPEN_POINTS.md` R-29 still names `scripts/ingest-offers.js`** (row line 51) after RFC §12.3 PR B moved the CLI to `apps/offer-ingestion/bin/ingest-offers.js`; the row is the active register, not a historical log.
- **M7 — Missing doc-index and duplicate concern for the standalone OpenAPI pair.** `docs/README.md` (§4/§5) does not list `docs/openapi.json` (10,821 lines, generated by `apps/api/scripts/export-openapi.js`) or `docs/openapi-findings.md`; only root `README.md:51-65` mentions them. `docs/openapi.json` is a second generated OpenAPI document beside the authoritative `contract/openapi-1.14.0.json`, outside `docs/ownership.json` tracking (it is non-Markdown, so the ownership gate never sees it).
- **M8 — Stale "step 6" / test-scope wording in package agent rules.** `packages/AGENTS.md:5` says "no npm workspaces before the roadmap's step 6" although step 6 is executed. `packages/AGENTS.md` table says runtime may import "database-guard in tests" but no runtime test requires it (`grep` returns none). `packages/recommendation-core/AGENTS.md:39` writes `node scripts/verify:pi1` (wrong form; the npm script is `npm run verify:pi1`).
- **M9 — `docs/briefs/FRONTEND_RESET_REQUIREMENTS.md` still describes removed V1.** It opens as a "STARTING requirements baseline (V1 inventory)" (`:1-3`) for an `apps/web` that was removed 2026-12-04; the current frontend docs are `apps/web/docs/`. It is still listed as an active cross-layer reference in `docs/README.md:58`.

### Low

- **L1 — `apps/web/docs/ARCHITECTURE.md:12` claims `app/` has 8 files and lists 8**; the tree has 10 files (adds `app/fonts/OFL.txt` and `app/fonts/plus-jakarta-sans-latin.woff2`). Counts for `components/` (29), `lib/` (7), `lib/api/` (8 files; doc says 7 files—`api` has 8 tracked files including `schema.d.ts`? measured 8), `e2e/` (12) and `scripts/` (4) were checked; `lib/api/` files = 8 vs doc "7 files" (`apps/web/docs/ARCHITECTURE.md:15`).
- **L2 — Layer docs use different terminology for the same rule.** `packages/recommendation-core/docs/MODULES.md` and `AGENTS.md` say each namespace publishes a boundary barrel; `docs/GLOSSARY.md` still defines "C7 — runtime package in API image" wording in CONTEXT only; not wrong, but duplicated rules live in both README and AGENTS for every layer.
- **L3 — `docs/README.md:42` describes checker blind spots itself** (backticked paths, anchors, non-Markdown files, redirect-stub targets not checked semantically). Confirmed: backticked stale paths (`database/AGENTS.md:62`, `docs/OPEN_POINTS.md` R-29) pass all gates.
- **L4 — Web docs are outside every link/ownership gate** (`scripts/lib/doc-links.js:31-47` excludes `apps/web/`). A manual link check of the 9 web docs found no broken Markdown links (all links local and present), but the gap is structural.
- **L5 — `docs/archive/README.md` says every archived file opens with a supersession header**; `pr8-fix-saved-spec.patch` and `OG01_BATCH2_RESEARCH_CHECKLIST.csv` cannot/do not, and the CSV header is a comment line (README itself notes this in "Notes", so this is only a minor inconsistency with the opening sentence).

## 3. Layer docs vs code / contract / migrations — per layer

| Layer | Checked against | Result |
|---|---|---|
| Core | `packages/recommendation-core/src` files (44), `package.json` exports, `test/` suite | README/MODULES file map matches every source file (assembly, candidates, compatibility, explanation, filtering, offers, ranking, retention, scoring). TESTING commands exist (`test/golden/second-half/capture.js`, `src/recommendation/orchestrator/full-run.golden.test.js`). Only stale item: `AGENTS.md:39` command form (`scripts/verify:pi1`). |
| Runtime | `src/` files (23), `package.json` exports, `test/` files | README surface and entry points match `orchestrator/index.js` export table; `MIXED_BARRELS.md` and `ORCHESTRATOR_ENTRY_POINTS.md` match the de-composited tree; `LOADERS_AND_TRANSACTIONS.md` keeps deleted-shim wording (M4). |
| Database guard | `src/index.js` exports, `test/db-url.test.js`, dependents | README export table (7) and fail-closed rules match the tests; dependents list matches API/ingestion manifests and scripts (though scripts use relative path, M/H4). |
| API | `apps/api/src` routes (11 registrations incl. `/v1/docs/json`), `contract/openapi-1.14.0.json` (10 paths), `apps/api/docs/CONTRACT.md`, `OPERATIONS.md` | Version 1.14.0 and 10 documented + 1 hidden route match `CONTRACT.md:8` and CONTEXT §6; `OPERATIONS.md` references existing scripts and env vars. No wrong route/field found in sampled sections. |
| Offer ingestion | `apps/offer-ingestion/src`, `bin/`, `gates/` (8 gates/modules + adapters), `test/` | README layout matches files; PIPELINE_DESIGN has an updated 2026-12-16 status header. Wrong item: import-offers recipe seed command (H1). |
| Web | `apps/web/app`, `components`, `lib`, `e2e`, `package.json` scripts | Route/script claims match; two file-count rows off by fonts/`lib/api` (L1). Docs checked at declared commits in `apps/web/docs/README.md`; not re-verified in this audit. |
| Database | `database/migrations/001..023`, `seeds/`, README/AGENTS/recipes | Migration range 001–023 matches all docs; `docs/SCHEMA_REFERENCE.md` is generated with banner/digest gate. Wrong commands in AGENTS/recipes (H1, H2, M3). |
| Cross-layer | `docs/README.md`, `docs/ownership.json`, `verify-docs`, `check-doc-links` | Gates PASS (offline). Drift in R-range (H3), RFC header (M1), archive index (M5), OPEN_POINTS path (M6), doc index gaps (M7). |

## 4. Common docs folder inventory and classification (`docs/` — every file)

Classification legend: **KEEP** = leave in place; **SUMMARIZE** = condense/refresh in place; **MOVE** = move to a layer owner; **MERGE** = merge into another doc; **ARCHIVE** = move under `docs/archive/`; **DELETE** = remove. "Used by" lists code/gate/agent usage found by literal path scan; Markdown links are counted by the link gate (205 links pass).

### Active docs (40)

| File | Lines | Last change | Purpose | Used by (evidence) | Class | Evidence |
|---|---:|---|---|---|---|---|
| `docs/README.md` | 164 | 2026-12-22 | documentation index, layer map, redirect table | README, AGENTS, layer READMEs link | KEEP | live index; fix M7 list |
| `docs/OPEN_POINTS.md` | 187 | 2026-12-24 | canonical open-points register R-01…R-50 | AGENTS read order, README, CONTEXT, seeds 029, render.yaml, app docs | KEEP | live register; fix H3/M6 |
| `docs/OPEN_GAPS.md` | 256 | 2026-12-16 | OG gap evidence register | `verify-docs` check 4 parses shape (`scripts/lib/gap-register.js`); cited by 6 migrations, 4 seeds, scripts | KEEP | **gate-parsed**; fix range line 3 and date line 11 |
| `docs/ROADMAP.md` | 123 | 2026-12-22 | programme/sprint ledger | AGENTS, CONTEXT, API tests/scripts cite | KEEP | fix R-range |
| `docs/GLOSSARY.md` | 54 | 2026-12-16 | vocabulary lookup | `verify-docs` requires existence; linked README | KEEP | gate-required path |
| `docs/TEST_MAP.md` | 111 | 2026-12-24 | contract→test map | `verify-docs` requires existence; linked | SUMMARIZE | stale statements M2; still useful |
| `docs/RECOMMENDATION_ENGINE_DECISIONS.md` | 6436 | 2026-12-24 | append-only decision log (1–67) | `verify-docs` checks 2–3 parse headings/Status; `gen-decision-index.js`; code/seeds cite | KEEP | **gate-parsed**; policy immutable |
| `docs/DECISION_INDEX.md` | 113 | 2026-12-24 | generated decision index | `gen-decision-index.js --check`, `verify-docs` check 5 | KEEP (generated) | never hand-edit |
| `docs/SCHEMA_REFERENCE.md` | 983 | 2026-12-17 | generated schema mirror + digest | `gen-schema-reference.js`, `verify-docs` banner/`--live` digest | KEEP (generated) | never hand-edit |
| `docs/DATA_STATE.md` | 91 | 2026-12-17 | generated DB state snapshot | `gen-schema-reference.js`, `verify-docs` banner | KEEP (generated) | never hand-edit |
| `docs/ownership.json` | 415 | 2026-12-17 | machine-readable doc ownership map | `doc-links.js` `loadOwnership`/`checkOwnership`, `verify-docs` check 10, AGENTS/CONTEXT | KEEP | gate-parsed |
| `docs/openapi.json` | 10821 | 2026-12-22 | generated standalone OpenAPI doc | README, `apps/api/scripts/export-openapi.js`, `openapi-docs/coverage` tests | KEEP (generated) | not in docs/README or ownership; fix M7 |
| `docs/openapi-findings.md` | 132 | 2026-12-22 | known OpenAPI findings | README link; `apps/api/scripts/lib/openapi-docs.js` | KEEP | live reference |
| `docs/architecture/SYSTEM_ARCHITECTURE_AND_PROJECT_SEPARATION_RFC.md` | 2416 | 2026-12-16 | architecture/separation RFC (A1–A6) | AGENTS, README, docs/README, decisions, MIXED_BARRELS | SUMMARIZE | active decisions A1–A6 + §11 surfaces must stay; header stale M1, old revisions bulky |
| `docs/architecture/MASTER_SEPARATION_AUDIT_2026-11-28.md` | 6 | 2026-12-17 | redirect stub to archive | ownership; no active links | KEEP (stub) | redirect policy; DELETE candidate after cycle |
| `docs/briefs/FRONTEND_RESET_REQUIREMENTS.md` | 232 | 2026-12-13 | V1 frontend inventory baseline | docs/README link only | ARCHIVE | describes removed V1 (M9); current web docs own layer |
| `docs/briefs/engine.md` | 256 | 2026-12-16 | E0–E8 epic brief (historical) | `test/golden/scenarios.json`, `eval-scenarios.js`, `scenario-eval.js`, `doc-links.js` exclusion | KEEP | fixture-cited path; historical status header |
| `docs/ENGINE_HYPOTHESIS_REVIEW_2026-10-24.md` | 217 | 2026-12-16 | dated H3 review cited by golden approvals | `test/golden/scenarios.json`, CHANGELOG, seed 018, `doc-links.js` exclusion | KEEP | fixture/approval citation |
| `docs/decisions/TEMPLATE.md` | 100 | 2026-09-30 | decision-entry template | AGENTS §2 and ROADMAP cite | KEEP | live procedure |
| `docs/development/extraction-workflow.md` | 451 | 2026-12-18 | extraction evidence procedure | AGENTS, CONTEXT, `ci-workflow.test.js`, `test-ownership-audit-cli.test.js` | KEEP | live procedure |
| `docs/RECIPES/README.md` | 26 | 2026-12-16 | cross-layer recipe index | many READMEs link; `verify-docs` requires dir non-empty | KEEP | live |
| `docs/RECIPES/add-an-agent-visible-status-claim.md` | 29 | 2026-09-29 | governance recipe | RECIPES README only | KEEP | live procedure (cites `docs/*.md` CRLF rule) |
| `docs/RECIPES/deploy-eu-colocation.md` | 868 | 2026-12-16 | EU deployment recipe | README, AGENTS, OPERATIONS, render.yaml, scripts comments | KEEP | live ops recipe |
| `docs/RECIPES/deploy-free-host.md` | 341 | 2026-12-16 | free-host survey (dated 2026-10-28) | OPERATIONS, RECIPES README | SUMMARIZE | dead-host survey (Koyeb removed, demo suspended) is long; keep warning + Northflank/Render |
| `docs/RECIPES/first-eu-launch.md` | 213 | 2026-12-16 | first EU launch checklist | README, RECIPES README | KEEP | live ops |
| `docs/RECIPES/release-in-two-stages.md` | 306 | 2026-12-16 | two-stage release recipe | README, AGENTS, CONTEXT, `apply-seed.js` comments | KEEP | live ops |
| `docs/RECIPES/step-5-database-acceptance.md` | 6 | 2026-12-17 | redirect stub → archive | ownership; no active links | KEEP (stub) | redirect policy |
| `docs/RECIPES/step-5-runtime-surface-acceptance.md` | 6 | 2026-12-17 | redirect stub → archive | ownership; CONTEXT links archive target | KEEP (stub) | redirect policy |
| `docs/api/CONTRACT.md` | 9 | 2026-12-16 | redirect stub → apps/api docs | ownership; no active links | KEEP (stub) | redirect policy |
| `docs/database/recipes/add-a-migration.md` | 6 | 2026-12-16 | redirect stub | ownership | KEEP (stub) | redirect policy |
| `docs/database/recipes/add-a-seed.md` | 6 | 2026-12-16 | redirect stub | ownership | KEEP (stub) | redirect policy |
| `docs/database/recipes/provision-the-api-role.md` | 6 | 2026-12-16 | redirect stub | ownership | KEEP (stub) | redirect policy |
| `docs/engine/AGENTS.md` | 6 | 2026-12-16 | redirect stub | ownership | KEEP (stub) | redirect policy |
| `docs/engine/ARCHITECTURE.md` | 6 | 2026-12-16 | redirect stub | ownership | KEEP (stub) | redirect policy |
| `docs/engine/recipes/add-a-pair-evaluator.md` | 6 | 2026-12-16 | redirect stub | ownership | KEEP (stub) | redirect policy |
| `docs/engine/recipes/add-a-pipeline-stage.md` | 6 | 2026-12-16 | redirect stub | ownership | KEEP (stub) | redirect policy |
| `docs/engine/recipes/add-a-scoring-model-version.md` | 6 | 2026-12-16 | redirect stub | ownership | KEEP (stub) | redirect policy |
| `docs/ingestion/AGENTS.md` | 6 | 2026-12-16 | redirect stub | ownership | KEEP (stub) | redirect policy |
| `docs/ingestion/PIPELINE_DESIGN.md` | 6 | 2026-12-16 | redirect stub | ownership | KEEP (stub) | redirect policy |
| `docs/ingestion/recipes/import-offers.md` | 6 | 2026-12-16 | redirect stub | ownership | KEEP (stub) | redirect policy |

### Archived docs (43)

All are under `docs/archive/`, excluded from link and ownership checks (`scripts/lib/doc-links.js:17-47`), and each Markdown file carries a supersession header (verified for 40 of 41; the `.csv` and `.patch` do not). They are all **KEEP in archive** unless stated. Purpose and any live citation:

| File | Lines | Last change | Purpose / live citation |
|---|---:|---|---|
| `docs/archive/README.md` | 77 | 2026-12-16 | archive index; listed in README/AGENTS. Fix M5 missing entry |
| `DOCUMENTATION_AUDIT_2026-09-28.md` | 305 | 2026-11-02 | audit D1–D12 / A1–A12; cited DEVELOPMENT_NOTES |
| `ENGINE_BEHAVIOR_FINDINGS_2026-10.md` | 486 | 2026-11-02 | dated findings on retired model |
| `HANDOFF_2026-11-01_catalogue_identity.md` | 240 | 2026-11-02 | dated handoff |
| `HANDOFF_2026-11-04.md` | 106 | 2026-11-11 | dated handoff |
| `HANDOFF_2026-11-07.md` | 437 | 2026-11-11 | dated handoff |
| `IMPORT_OFFERS.md` | 133 | 2026-11-02 | old import recipe; merged into offer recipe (recipe cites it) |
| `OG-01_ASSESSMENT_RESEARCH_PLAN.md` | 199 | 2026-11-02 | OG-01 plan; cited DEVELOPMENT_NOTES, `check-og01-coverage.js`, `og01-research-checklist.js`, PIPELINE_DESIGN |
| `OG-01_BATCH2_EXECUTION_PLAN.md` | 175 | 2026-11-02 | OG-01 batch plan; cited DEVELOPMENT_NOTES |
| `OG-39_ACTIVATION_PLAN.md` | 105 | 2026-11-02 | activation plan |
| `OG01_BATCH2_RESEARCH_CHECKLIST.csv` | 60 | 2026-11-02 | machine worksheet (comment header, nothing parses) |
| `OG01_BATCH2_RESEARCH_CHECKLIST.md` | 70 | 2026-11-02 | worksheet; cited PIPELINE_DESIGN |
| `PLAN_PLATFORM_CONSTRAINTS.md` | 183 | 2026-11-02 | superseded by ROADMAP |
| `PLAN_PLATFORM_P0.md` | 744 | 2026-11-02 | superseded by ROADMAP |
| `PLAN_PLATFORM_P1.md` | 408 | 2026-11-02 | superseded by ROADMAP |
| `PLAN_PLATFORM_P2.md` | 316 | 2026-11-02 | superseded by ROADMAP |
| `PLAN_PLATFORM_P3.md` | 260 | 2026-11-02 | superseded by ROADMAP |
| `PLAN_PLATFORM_STATUS.md` | 166 | 2026-11-02 | superseded by ROADMAP |
| `PROJECT_STATUS_REVIEW_2026-09-28.md` | 269 | 2026-11-02 | status review; cited DEVELOPMENT_NOTES |
| `SESSION_NOTES.md` | 98 | 2026-11-02 | session scratch |
| `STATUS_REVIEW.md` | 448 | 2026-11-02 | 2026-11-02 review |
| `acceptance/step-5-database-acceptance.md` | 816 | 2026-12-16 | acceptance record; cited by `measure-orchestrator.js`, `test-orchestrator-full-run.js`, RECIPES README |
| `acceptance/step-5-runtime-surface-acceptance.md` | 134 | 2026-12-17 | acceptance record; cited CONTEXT |
| `architecture/MASTER_SEPARATION_AUDIT_2026-11-28.md` | 364 | 2026-12-16 | dated separation audit |
| `briefs/requests.md` | 112 | 2026-11-02 | cross-agent requests |
| `briefs/step2-launch-v2-runbook.md` | 172 | 2026-11-02 | launch runbook |
| `database/LAYER4_RECONCILIATION_PLAN.md` | 391 | 2026-12-16 | migration 011 ledger; cited database/README, add-a-migration, DEVELOPMENT_NOTES |
| `design/ACCESSIBILITY_AUDIT.md` | 118 | 2026-11-02 | V1 design audit |
| `design/COMPONENTS.md` | 335 | 2026-11-02 | V1 design |
| `design/I18N.md` | 256 | 2026-11-02 | V1 design |
| `design/STATES.md` | 148 | 2026-11-02 | V1 design |
| `design/TOKEN_MAP.md` | 205 | 2026-11-02 | V1 design |
| `design/UI_UX_AUDIT_2026-10-25.md` | 306 | 2026-11-02 | V1 design audit |
| `import-offers-manually.md` | 41 | 2026-11-02 | old recipe; cited offer recipe |
| `plans/agent3-web-plan.md` | 462 | 2026-11-02 | V1 web plan |
| `plans/agent3-web-sprints.md` | 1830 | 2026-11-02 | V1 web sprints (see >1000-line section) |
| `pr8-fix-saved-spec.patch` | 31 | 2026-11-11 | stale unapplied patch |
| `refresh-offers.md` | 43 | 2026-11-02 | old recipe; cited offer recipe |
| `superpowers/plans/2026-10-02-og26-budget-aware-retention.md` | 875 | 2026-11-02 | closed OG-26 plan |
| `superpowers/plans/2026-10-05-remaining-limitations.md` | 558 | 2026-11-02 | plan → R rows |
| `superpowers/plans/2026-10-05-structural-drift-gates.md` | 408 | 2026-11-02 | plan → gates |
| `superpowers/plans/2026-10-31-og59-clear-the-red-gate.md` | 248 | 2026-11-02 | closed OG-59 plan |
| `superpowers/plans/2026-11-01-catalogue-identity-and-served-model-pin.md` | 668 | 2026-11-02 | plan → R-06/R-07 |

### Root-level common docs (outside `docs/`, classified for completeness)

| File | Lines | Class | Evidence |
|---|---:|---|---|
| `AGENTS.md` | 239 | KEEP | entry point/global rules; fix R-46 range (H3) |
| `CLAUDE.md` | 1 | KEEP | points to AGENTS.md; ownership-listed |
| `.cursorrules` | 1 | KEEP | same pointer; not ownership-listed (non-md) |
| `README.md` | 153 | KEEP | overview; fix R-46 range |
| `CONTEXT.md` | 493 | KEEP | current state; live environment and model facts |
| `DEVELOPMENT_NOTES.md` | 2194 | KEEP (see >1000) | append-only operational evidence; cited by migrations/scripts; excluded from link check |
| `DECISIONS.md` | 14 | KEEP | pointer to decision log + extraction decisions; cited by code/tests |
| `API_CONTRACT_CASES.md` | 225 | MOVE to `apps/api/docs/` or UNKNOWN | only owner map cites it (`docs/ownership.json`); no gate or code reads it; ownership says owner `api` |
| `BUG_REPORT.md` | 227 | MOVE to `apps/api/docs/` or KEEP | cited by `apps/api/test/db/contract.db.test.js`; ownership owner `api` |
| `packages/AGENTS.md` | 79 | SUMMARIZE | fix stale step-6/workspaces line and runtime/guard test claim (M8) |
| `packages/recommendation-core/{README,AGENTS,docs/*,docs/recipes/*}` | — | KEEP | authoritative core docs; fix `AGENTS.md:39` command |
| `packages/recommendation-runtime/{README,AGENTS,docs/*}` | — | KEEP/SUMMARIZE | authoritative runtime docs; fix stale shim wording in `LOADERS_AND_TRANSACTIONS.md` (M4) |
| `packages/database-guard/README.md` | — | KEEP | authoritative guard doc |
| `apps/api/{README,AGENTS,docs/CONTRACT,docs/OPERATIONS}` | — | KEEP | authoritative API docs |
| `apps/offer-ingestion/{README,AGENTS,docs/PIPELINE_DESIGN.md,docs/recipes/import-offers.md}` | — | KEEP | fix seed command in recipe (H1) |
| `apps/web/docs/*` | — | KEEP | frontend-owned; fix file counts (L1); outside repo gates |
| `database/{README,AGENTS,recipes/*}` | — | KEEP | fix wrong command/guard statements (H1, H2, M3) |

## 5. Files over 1000 lines — what must survive

### `docs/RECOMMENDATION_ENGINE_DECISIONS.md` (6436 lines, 2026-12-24)
- **Parsed by gates:** `scripts/verify-docs.js:141-162` parses `## Decision N` (must be **65** global headings), nested `### Decision` under Engine 3 (must be **5**), and `^Status:` lines (must be **71**); checks `AGENTS.md` cites `Decisions 1-67`. `scripts/gen-decision-index.js` reads it to generate `docs/DECISION_INDEX.md` (`--check` gate; also wired in `verify-docs` check 5). `scripts/lib/doc-links.js` puts it in `HISTORICAL_FILES` and `scripts/lib/extraction-manifest.test.js` cites it.
- **Must survive:** every Decision 1–67 heading, its `Status:` line, and the nested Engine-3 decisions; the full text of active/PROVISIONAL decisions: 62 (served-model pin), 65 (VERIFIED-first offers), **66 (PROVISIONAL 2026-12-24, `launch-v2@2.5.0` private-beta pin, supersedes 63)**, **67 (PROVISIONAL 2026-12-24, web proxy secret M-05 merged-not-active)**, 60/63/57 (release/model gates and their supersession notes), 54/59, 45 (E8 rules), 26 item B, 27/31/32/34/35/36/46/47/48/49/50/51/52/55/56 (API/schema contracts), 61 (deferred NULLs). Open-register rows (R-*) and seeds/render cite decision numbers; code comments cite 43/44/45/47/52/59/65. Do not delete or renumber; only append with the matching `verify-docs.js` count bump.

### `docs/architecture/SYSTEM_ARCHITECTURE_AND_PROJECT_SEPARATION_RFC.md` (2416 lines, 2026-12-16)
- **Not parsed by any script** (no matches in `scripts/`, `apps/`, `packages/`, `test/`, `.github/`).
- **Must survive:** owner decisions **A1–A6** (§21.1 table, all APPROVED 2026-11-11, A5 with safeguards), Option B package split and §11.4/§11.5 published surfaces, §12.3 PR A/B ingestion move, §21.4 Option A approval+closure, steps 3a/3b/4/5/6 status and B1/B3–B5/B6/B7 open dispositions, §29 frontend reset. Refresh the header (M1) and condense old revision narratives.

### `DEVELOPMENT_NOTES.md` (2194 lines, 2026-12-16)
- **Not parsed by a gate**; listed in `HISTORICAL_FILES` for link-check exclusion and ownership `history`; cited in comments by migrations (e.g. 020), `scripts/run-migrations.js`, `apply-api-role.js`, `check-deployed-role.js`, `packages/recommendation-runtime/src/orchestrator/snapshot.js`.
- **Must survive:** verified operational commands and failure modes — seed `;`-splitting trap, CRLF/line-ending rules, restore-point/ledger procedure, role REVOKE order before `DROP ROLE`, `npm run verify:pi1`/golden pin lessons, API pin/boot-log evidence, DATABASE/`.env` handling lessons. Append-only; do not trim dated measurements.

### `apps/api/docs/CONTRACT.md` (1219 lines, 2026-12-24)
- **Normative API contract;** linked from `apps/api/README.md`, `AGENTS.md`, `OPERATIONS.md`, `docs/README.md` and ownership; `scripts/lib/openapi-compat.test.js:500` names it as the policy doc (no code parse). `contract/openapi-1.14.0.json` is the machine authority.
- **Must survive:** all 10 `/v1` path contracts (health, meta/options, presets, catalog list/detail/price-history, recommendations POST/GET, swap-preview, swap commit), error envelope/codes (400/404/409/413/422/429/500/503), rate-limit/cache headers, `TRUST_PROXY`/web-proxy rules, option vocabulary and `inputs_applied`/`input_effects`, `price_status` rule, budget_floor/pass-facts fields, swap append-only semantics, OpenAPI version/dialect rules.

### `docs/archive/plans/agent3-web-sprints.md` (1830 lines, 2026-11-02)
- **Archived; nothing parses or reads it** (superseded by `docs/ROADMAP.md §5` and the V1 archive tag `archive/web-v1-final`).
- **Must survive:** nothing required for active work; keep in archive as history (no delete recommended).

## 6. Proposed cleanup order

1. **Safety/docs that can mislead an operator (H1, H2, M3):** fix `apps/offer-ingestion/docs/recipes/import-offers.md:243`, `database/recipes/add-a-seed.md`, `database/recipes/add-a-migration.md`, `packages/recommendation-core/docs/recipes/add-a-scoring-model-version.md`, and `database/AGENTS.md:62` to the real guard/runner flags and `scripts/verify-migrations-replay.js`.
2. **Single-source counts and status (H3, M1, M2, M5, M6):** reconcile R-01…R-50 across `AGENTS.md`, `README.md`, `docs/README.md`, `docs/ROADMAP.md`, `docs/OPEN_GAPS.md`; update RFC header (contract 1.14.0, 32 stage test files); fix `docs/TEST_MAP.md` lines 5, 42, 64; remove/fix archive README's missing spec row; fix R-29's importer path; refresh OPEN_GAPS date.
3. **Boundary truth (H4, M8):** either add a depcruise/ownership rule for "public entry/specifier only" or amend the docs (`packages/AGENTS.md`, package READMEs) to state scripts may use deep `src` paths; align `database-guard` consumers (scripts currently use relative source path) or record the exception. Remove stale step-6 wording and fix `verify:pi1` command.
4. **Stale layer doc wording (M4, L1):** update `LOADERS_AND_TRANSACTIONS.md` shim text; fix `apps/web/docs/ARCHITECTURE.md` file counts (fonts, `lib/api/`).
5. **Doc-index completeness (M7):** add `docs/openapi.json` and `docs/openapi-findings.md` to `docs/README.md` (and decide whether the generated standalone OpenAPI file belongs in `docs/` or beside `contract/`).
6. **Archive the V1 baseline (M9):** move `docs/briefs/FRONTEND_RESET_REQUIREMENTS.md` to `docs/archive/` with a pointer stub, or mark it historical inline if the owner wants it kept active.
7. **After one release cycle for redirect stubs (2026-12-16 + 1):** if no active Markdown links target the 12 stubs (counted 0 today), delete them in one change with `docs/ownership.json` and the `docs/README.md` redirect table updated; keep the table itself.
8. **Summarize long inactive material (SUMMARIZE rows):** trim `deploy-free-host.md` dead-host survey and RFC historical revision prose; keep the cited sections.
9. **Decide UNKNOWN/out-of-folder items:** `API_CONTRACT_CASES.md` (owner `api`, no reader) move to `apps/api/docs/` or state its purpose; `test/golden/_scratch-*.md` usage is UNKNOWN — do not delete until checked.

## 7. What I did not check

- **No database contact** (`.env` never read; no `--live` checks, no migrations/seeds replayed against any database).
- **No test suites run** (`test:unit`, `test:core`, `test:runtime`, `test:scripts`, `test:api`, `test:ingestion`, hermetic run, characterization/ownership/extraction gates) except the two doc gates named above.
- **`npm run lint:boundaries` did not run** (`depcruise` unavailable; no `node_modules`). Layer import findings are from static `require`/manifest scans, not from depcruise, and the "no cycle" statement is a manual scan.
- **No apps/web typecheck/build/e2e** and no live API/route probing; web doc claims were only spot-checked against file lists (checked at the commits the web docs themselves name).
- **Not every claim in the 2,000+ line cross-layer files was re-read line by line:** `DEVELOPMENT_NOTES.md`, `docs/RECOMMENDATION_ENGINE_DECISIONS.md`, the RFC, `apps/api/docs/CONTRACT.md`, and `docs/OPEN_POINTS.md` beyond the rows cited; I verified their headers, gates, and sampled statements.
- **Not verified:** extraction-manifest blob provenance, the live deployed Render service, Neon branch ledgers, seed/migration content correctness, or `docs/SCHEMA_REFERENCE.md` freshness against a live schema.
- **Usage of individual archive files** is inferred from the literal path scan plus archive README; no runtime test proves no human reads them (marked KEEP in archive accordingly).
