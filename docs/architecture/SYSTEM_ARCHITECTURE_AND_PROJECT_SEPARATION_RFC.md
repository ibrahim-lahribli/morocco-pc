# System Architecture & Project Separation RFC

**Status:** active summary, revised 2026-12-25. **A1–A6 approved by the repository owner on 2026-11-11** (§21.1). **Option B** — separate `recommendation-core` (pure) and `recommendation-runtime` (impure) packages — is the selected direction. **All six implementation steps are complete: 3a, 3b, 4, 5 and 6** (6b/6c/6d included). `packages/recommendation-core/` publishes nine namespaces (`candidates`, `compatibility`, `filtering`, `assembly`, `ranking`, `retention`, `scoring`, `explanation`, `offers`) through the §11.4 `exports` map; `packages/recommendation-runtime/` publishes `{ loaders, orchestrator, persistence }` through the §11.5 `exports` map; `apps/offer-ingestion/` owns ingestion (RFC §12.3 PR A/B). `src/recommendation/**` holds only the 32 stage test files. The live contract is `contract/openapi-1.14.0.json` (v1.14.0). Steps 7, 8 and 11 are withdrawn by the frontend reset (§29); steps 9, 10 and 12 are to be re-planned. **Open items:** B1, B3, B4 and B5 remain open; B2 is superseded and B8 is retired; B6 and B7 remain open with the hosting decision deferred (D5, §29). The live register is [`docs/OPEN_POINTS.md`](../OPEN_POINTS.md).

The full RFC, with every revision, table, measurement and historical detail, is archived at [`docs/archive/architecture/SYSTEM_ARCHITECTURE_AND_PROJECT_SEPARATION_RFC.md`](../archive/architecture/SYSTEM_ARCHITECTURE_AND_PROJECT_SEPARATION_RFC.md). This active summary keeps the decisions, current status, open items and the section numbers that other documents cite.

## 6. Current module ownership analysis

### 6.1 Per-stage inventory

The original inventory measured 80 non-test modules in 13 stage directories. After the separation, pure logic lives in `packages/recommendation-core/src/`, SQL loaders, persistence and orchestrator modules live in `packages/recommendation-runtime/src/`, and ingestion lives in `apps/offer-ingestion/src/`. The legacy `src/recommendation/**` tree holds only the 32 stage test files (`verify-docs` check 6).

### 6.2 What "pure" hid: four separate properties

1. No direct `pg`/`dotenv` runtime dependency: true for the package code (the client is injected).
2. No pool ownership: true; the API owns the pool (`apps/api/src/db.js`), runtime receives a dedicated client.
3. No direct I/O: false as first written — **15 non-ingestion modules execute SQL**; they are runtime modules.
4. Pure deterministic computation: true for the core modules.

The API keeps the pool; runtime owns query execution and transaction control.

### 6.4 Mixed files: what had to be split

The pure parts of `candidates`, `filtering` and `scoring` moved to core; their loaders and runtime-only pieces stayed in runtime. `offers/as-of.js` is pure and lives in core; `offers/select.js` is runtime. The three legacy composite barrels were a temporary exception (§21.4); step 6c (PR #87) deleted them. Runtime exports its own names only, never a core name.

## 9. Dependency and interface matrix

### 9.3 Forbidden imports and how each is caught

- Core imports only relative files inside itself; the purity test (`packages/recommendation-core/test/purity.test.js`) rejects bare specifiers, `.query(`, environment reads and clocks/randomness.
- Runtime imports core only through the package root (`src/core-entry.js`, the single reach pinned by `test/core-reach.test.js`, R-44); its boundary test forbids deep core paths and undeclared dependencies.
- `apps/offer-ingestion/**` may not require `recommendation-core`, `recommendation-runtime` or repository scripts; enforced by `lint:boundaries` and `apps/offer-ingestion/test/import-boundary.test.js`.
- The API reaches the engine only through `apps/api/src/engine.js`.
- `scripts/` are repository tooling: they may require package files by relative path, including deep `src/` paths; `.dependency-cruiser.js` enforces direction, not specifier depth (DECISIONS.md E1).

### 9.4 The guard: an installable package

`packages/database-guard/` is a zero-dependency package with seven exports. `apps/api` and `apps/offer-ingestion` depend on it by package specifier (`@morocco-pc/database-guard`); `scripts/` require it by relative path. It never loads `.env`; the consuming API and CLI bootstraps do.

## 11. Core/runtime extraction (Option B)

### 11.2 Module-level migration mapping

The extraction is complete: 83 moves in 13 batches (`verify:extraction`: 79 blob-identical plus 4 recorded edits). Step 6d deleted all 57 old-path identity shims (R-35).

### 11.3 The three reconstruction costs

The early objection about the `assembly` barrel was withdrawn: the barrel is pure. Two barrel imports remain inside core and are reviewed (`ranking` to `assembly`); `CONTEXT_COMPAT_KEYS` and the filtering pipeline live in runtime; `offers/as-of` is in core and `offers/select` in runtime.

### 11.4 Core public entry points

`packages/recommendation-core/package.json` declares the approved `exports` map:

| Subpath | Exports |
|---|---|
| `recommendation-core` (root) | `{ compatibility, candidates, filtering, assembly, scoring, retention, ranking, explanation, offers }` |
| `./compatibility` | pair evaluators, `createCompatibilityResult`, `aggregateCompatibilityResults`, `REASON_CODES` |
| `./candidates` | roles, candidate selection, `ERROR_CODES`, `CandidateSelectionError` |
| `./filtering` | `filterCandidates`, `CANDIDATE_STATUSES`, `buildIntegratedGpuPresentMap` |
| `./assembly` | assembly and build evaluation functions |
| `./scoring` | scoring computation and configuration validators |
| `./retention` | `retainTopKPerRole`, `computeBudgetFloor`, `computeRoleTargets`, … |
| `./ranking` | `rankBuilds`, `selectArchetypes`, `selectDiverseTop`, … |
| `./explanation` | `explainSelection`, `deriveReasons`, reason codes |
| `./offers` | `parseAsOf` (mapped to `src/offers/as-of.js`; no core `offers/index.js`) |
| `./errors` | `CandidateSelectionError`, `ERROR_CODES` |

No infrastructure export exists on any subpath; `./package.json` and deep `src` paths are unreachable. The API may import only the frozen vocabulary subset (archived RFC §9.2): `COMPONENT_ROLES`, `EXPANSION_ORDER`, `listUseCases`, `resolutionMultiplier`, `ERROR_CODES`, `CandidateSelectionError`, `GPU_POLICIES`, `STRATEGIES`, `REASON_CODES`/`REASON_ORDER`.

### 11.5 Runtime public entry points

`packages/recommendation-runtime/package.json` declares `.`, `./loaders`, `./orchestrator` and `./persistence`; the root publishes `{ loaders, orchestrator, persistence }`. No `./package.json` and no deep `src` path is exported. The `client` argument must be one dedicated connection; `*Snapshot` owns a read transaction ending in `ROLLBACK`; `*InTransaction`/`commit` owns a write transaction ending in `COMMIT`/`ROLLBACK`; `run`, `full-run`, `commitSwap` and `evaluateSwapPreview` own no transaction control. Runtime never creates, closes or releases the client. Accepted by A2 on 2026-11-11; Step 5 implementation accepted 2026-11-29 (R-34 CLOSED).

### 11.6 Testing strategy

The core boundary harness runs `npm run test:core`: `purity.test.js` scans every file under `src/`; `hermetic-run.js` copies the package outside the repository with no `node_modules` reachable and runs the suite there; `index.test.js` pins the export surface and `exports` map. Runtime's harness has `boundary.test.js`, `surface.test.js`, `transaction-ownership.test.js` and `core-reach.test.js`.

## 12. Ingestion architecture

### 12.3 Target shape (implemented)

`apps/offer-ingestion/` owns its eight modules, five source suites, CLI (`bin/ingest-offers.js`) and three offer gates, with its own manifest and lockfile (dependencies: `pg`, `dotenv`, `@morocco-pc/database-guard` via `file:`). PR A moved the modules; PR B moved the CLI and gates. Nothing under `scripts/` reaches the app. The CI `ingestion` job installs the app from its own lockfile.

## 13. API architecture

### 13.4 Docker build design

The build context is the repository root (`render.yaml` `dockerContext: .`). `apps/api/Dockerfile` copies `apps/api`, the engine packages and the guard, after installing dependencies. The repository-root `.dockerignore` excludes `.git`, `node_modules`, tests, docs and database migrations/seeds.

## 14. Web V1 and V2 architecture (ARCHIVED 2026-12-04)

### 14.7 What "retire V1" must not lose

Saved builds (local-only), compare view, price history, preset landing pages, legal pages, guide content in both locales, analytics events, structured data (JSON-LD verified-price rules), crawl surface (sitemap/robots/hreflang/OG cards) and the axe/Lighthouse budgets. The requirements baseline is archived at [`docs/archive/briefs/FRONTEND_RESET_REQUIREMENTS.md`](../archive/briefs/FRONTEND_RESET_REQUIREMENTS.md); current frontend docs are [`apps/web/docs/`](../../apps/web/docs/README.md).

## 16. Documentation ownership

### 16.5 Disposition of existing documents

The disposition was executed (PR #24, then the 2026-12-16 layer-documentation move): layer docs live beside their owners, cross-layer registers stay in `docs/`, generated docs stay generated, and dated records are archived. The permanent old-path redirect table is in [`docs/README.md`](../README.md) §7; the pointer stubs were removed on 2026-12-25, except `database/LAYER4_RECONCILIATION_PLAN.md` (a committed migration comment cites it).

## 19. Migration roadmap

### 19.1 The authoritative dependency table

Steps 1–6 are complete; steps 7, 8 and 11 are withdrawn by the frontend reset (§29); steps 9, 10 and 12 are to be re-planned. Open items and their evidence are tracked in `docs/OPEN_POINTS.md`, not here.

### 19.2 Safety policy

The tiers are unchanged: **T0** no database contact (steps 1–4 and docs work); **T1** DB-backed tests only on the isolated TEST branch or a disposable scratch database; **T2** read-only gates on shared/EU; **T3** deployment/production writes only in step 10 with explicit owner approval, a restore point and audit evidence. Nothing before step 10 deploys; a guarded test is not an authorization; the RFC and its approvals never authorize a write or deployment.

## 21. Decisions, separated by what they block

### 21.1 Architecture decisions (approved 2026-11-11)

| ID | Decision | Status |
|---|---|---|
| **A1** | Modular monorepo; multi-repository extraction deferred behind the archived RFC §17.4 triggers | APPROVED 2026-11-11 |
| **A2** | Approve §11.4/§11.5 public entry points, barrel split and API vocabulary subset (frozen vocabulary, archived RFC §9.2) | APPROVED 2026-11-11 |
| **A3** | Guard is an installable zero-dependency `packages/database-guard`; `.env` loading stays with the consuming API/CLI bootstrap | APPROVED 2026-11-11; implemented PR #27 |
| **A4** | One versioned `contract/openapi-<version>.json` owned by the API; publishing as a release artifact deferred (O3) | APPROVED 2026-11-11 |
| **A5** | The archived RFC §8 responsibility matrix gives exactly one accountable human owner per responsibility; names are assigned by the owner, not in the RFC | APPROVED WITH OWNERSHIP SAFEGUARDS 2026-11-11 |
| **A6** | Runtime's schema and client-protocol dependency is accepted and documented (archived RFC §9.5); the API keeps the pool and runtime declares no `pg` dependency | APPROVED 2026-11-11 |

Product and operations decisions B1–B8 are not approved. B1, B3, B4 and B5 remain open; B2 is superseded and B8 retired; B6 and B7 remain open with the hosting decision deferred (D5, §29).

### 21.4 Owner decision — F1, the three composite barrels (2026-11-26)

The owner approved Option A on 2026-11-26: the three legacy composites (`candidates`, `filtering`, `scoring`) were an unpublished, step-6-scoped compatibility seam with six conditions, including that they must be deleted during step 6. Step 6c (PR #87) deleted them and the lifecycle gate reports MIGRATED with 0 problems; R-33 is CLOSED. No future module may use the exception as precedent.

## 23. Source references and evidence

### 23.4 Contradictions recorded (not silently resolved)

The full register (C1–C17) is in the archived RFC. The lasting resolutions: 15 non-ingestion modules execute SQL (not a "no I/O" tree); `contract/openapi-1.14.0.json` declares 10 documented `/v1` paths while the API registers 11 routes (`GET /v1/docs/json` is the extra undocumented route); adapter/composite exceptions were resolved by steps 6c/6d; API hosting is Render recommended with owner decision pending (B6).

## 28. Revision 20 — step 5 merged: PR #72 and PR #75 (2026-11-28)

PR #72 merged on 2026-11-27 and its head was re-merged as PR #75 on 2026-11-28 as `a74539a`. All 23 runtime modules live in `packages/recommendation-runtime/src/`; the W0 boundary harness, W1 loaders, W2 persistence and W3 orchestrator modules are in place. The later Step 5 acceptance (DB half and §11.5 surface) is recorded and R-34 is CLOSED.

## 29. Revision 22 — the frontend reset (2026-12-02)

The owner abandoned the V2 frontend direction and approved a new frontend programme direction (D1). B2, D3 and R7 are superseded; B8 is retired. Roadmap steps 7, 8 and 11 are withdrawn as written; steps 9, 10 and 12 are to be re-planned once the new frontend exists. The STARTING requirements baseline (D2) is the archived [`FRONTEND_RESET_REQUIREMENTS.md`](../archive/briefs/FRONTEND_RESET_REQUIREMENTS.md). V1 is preserved at the annotated tag `archive/web-v1-final` (D3). Register treatment (D4): R-38 was re-opened by its own trigger; R-36 superseded; R-37 reframed; OG-53 was closed on 2026-12-04; R-08 retained; R-39 unchanged. Hosting (D5): Render is a working assumption; B6 and B7 remain open until the new frontend exists. Dated notes: V1 was never deployed (owner verification 2026-12-04); no Fly app existed and `fly.toml` was deleted 2026-12-07; API hosting is Render recommended, owner decision pending (B6); the live service, deployed pin, EU `scoring_model` rows and EU ledger are not verifiable from the repo (owner to verify).
