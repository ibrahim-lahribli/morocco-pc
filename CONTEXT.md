# CONTEXT — current state

`morocco-pc` recommends complete PC builds for the Moroccan market. Given a budget, a use case, an
optional resolution and a priority, the engine selects compatible components, assembles, scores,
ranks and explains whole builds, and persists the pass. This file is the current state ONLY: what
exists, where it runs, and the numbers as of **2026-12-12**, plus dated live-state notes through **2026-12-12**. It carries no history — that lives in
`docs/RECOMMENDATION_ENGINE_DECISIONS.md` (why) and in git (when).

Open work is [`docs/OPEN_POINTS.md`](docs/OPEN_POINTS.md). Programmes and sprints are
[`docs/ROADMAP.md`](docs/ROADMAP.md).
Extraction-programme decisions are recorded in [`DECISIONS.md`](DECISIONS.md).

## 1. The four layers (PostgreSQL, 44 tables, 23 migrations)

| Layer | Tables | State |
|---|---|---|
| 1 — Catalog / Hardware | `product`, `product_family`, `product_variant`, `<role>_spec`, explicit compatibility tables | 113 products, 24 variants, 84 families |
| 2 — Performance / Assessment | `benchmark_source`, `benchmark`, `benchmark_result`, `component_assessment`, `scoring_model` | 319 assessment rows over 112 of 113 products |
| 3 — Market | `store`, `store_offer`, `price_history` | 114 offers, 2 stores, 0 with retailer provenance |
| 4 — Recommendation | `recommendation_profile`, `recommendation_query`, `recommendation_result`, `build_candidate`, `build_component`, `build_rejection`, `recommendation_swap` | 12 queries / 16 results / 16 candidates on shared — API passes from the live demo, which writes to shared (not user data; expected until the demo moves, R-14) |

`database/migrations/001`–`023` are THE schema; `docs/SCHEMA_REFERENCE.md` is its generated mirror.
The repo intent is ledger **23**; the ledger of any live database (shared, TEST or EU) is not
verifiable from the repo — the owner checks each with `node scripts/run-migrations.js --check` and
reads `schema_migrations`.

## 2. The engine (`packages/recommendation-core/src/` for pure logic, `packages/recommendation-runtime/src/` for loaders, persistence and orchestrator; legacy stage tests under `src/recommendation/`)

No DB access, no clock, no randomness inside a stage; loaders and the orchestrator are the only
impure edges. One pass, in order:

| Step | Module | What it does |
|---|---|---|
| 1 | `query/` | `loadQueryInput`: one SELECT, budget as an exact decimal string |
| 2 | `offers/` | Stage 1 price pre-selection (30-day freshness window, Decision 7) |
| 3 | `candidates/` | pool selection (Engine 2B/2C) |
| 4 | `filtering/` | HARD/UNKNOWN/REJECT per candidate + the compatibility context (Engine 2D) |
| 5 | `scoring/` | candidate scores (Engine 4 STEP 2) |
| 6 | `retention/` | top-K per role, price bands (`roleTargets`), cheapest-per-role reservation (Decision 27) |
| 7 | `assembly/` | DFS over `EXPANSION_ORDER`, pairwise re-checks, per-pair quota, VRAM floor, build cap (Engine 3) |
| 8 | `scoring/` | `build_score` = weighted effective scores − `unknown_compat_penalty` × UNKNOWN pairs |
| 9 | `ranking/` | `rankBuilds` (score DESC → price ASC → code-unit signature), then `selectArchetypes` (≤3 pair-distinct) |
| 10 | `explanation/` | Engine 6 text + `deriveReasons` codes from one shared fact set |
| 11 | `orchestrator/commit.js` | ONE write transaction: results, builds, components, rejections, pass facts, swap links |

`orchestrator/run.js` wires steps 1–10 inside a caller-owned `REPEATABLE READ READ ONLY` snapshot;
`orchestrator/full-run.js` composes snapshot → rank → diversity → explanation → commit.
The status vocabulary `PASS | FAIL | UNKNOWN | CONDITIONAL` is load-bearing: NULL means UNKNOWN and
UNKNOWN is never treated as PASS or FAIL. Determinism is enforced: ties break on `product_id` ASC
(then `product_variant_id` NULL-first), never on a UUID draw or `localeCompare`.

## 3. Environments

The table separates **repo intent** (what `render.yaml` and the seeds declare) from **live state**
(what a deployed service or database actually holds). Live state is not verifiable from the repo;
the owner verifies it with the command named in the last column.

| Name | What it is | Repo intent | Live state — not verifiable from the repo; owner to verify |
|---|---|---|---|
| `DATABASE_URL` (shared) | the only dev database | `apps/api/src/repository.js` selects the newest ACTIVE `scoring_model` row when no pin is set; seeds 013–022 and 029 intend eight rows, seven ACTIVE `launch-v2` versions 1.0.0–2.5.0 plus `seed-minimal-v1@1.0.0` INACTIVE | the served model and row counts: `SELECT name, version, is_active FROM scoring_model ORDER BY name, version;` |
| `TEST_DATABASE_URL` | a Neon branch, full snapshot | the same seed-set as shared; every write-capable test and harness targets this branch | the branch's ledger and `scoring_model` rows: `DATABASE_URL=<branch> node scripts/run-migrations.js --check` and the same SELECT |
| `TARGET_DATABASE_URL` (EU) | `morocco-pc-eu`, `aws-eu-central-1` — the release target | `render.yaml` pins `SCORING_MODEL_PIN: launch-v2@2.5.0`; seed 029 (`per_day_decay: 0`) is the intended 2.5.0 row; `morocco-pc-api-eu` is the Render service | the served code/pin, the EU `scoring_model` rows and the EU ledger: `curl -sS https://morocco-pc-api-eu.onrender.com/v1/health`, the service's boot log line (`scoring_model: <name@version>`), the SELECT above against EU, and `node scripts/run-migrations.js --check` against EU |

The shared database is never reset, dropped or truncated. Write-capable scripts route through
`packages/database-guard/src/index.js`; the API refuses to start against anything but the TEST branch unless
`API_ALLOW_SHARED=1`. Real-database writes need a recorded restore point and leave an audit line in
`database/migration-applies.jsonl`.

**Live state — owner-observed, 2026-12-09 (read-only).** On 2026-12-09 the deployed origin answered
`GET /v1/health` with `200` and `{"status":"ok","db":"ok","engine_version":"05b78f5"}` (first request
18.5 s, the `plan: free` cold start), and `GET /v1/meta/options` with `200` and 3 use cases
(GAMING/OFFICE/WORKSTATION), 1 currency (MAD), 3 resolutions and 5 priorities. `05b78f5` is the merge
of PR #59 (2026-11-23) and is **176 commits behind `master`** (`523ebde`, 2026-12-08): the service has
not been redeployed since 2026-11-23. The EU database was read read-only in the Neon console the same
day: `schema_migrations` **23**; `scoring_model` **8 rows / 7 ACTIVE** (`launch-v2` 1.0.0, 2.0.0,
2.1.0, 2.2.0, 2.3.0, 2.4.0 and 2.5.0 ACTIVE; `seed-minimal-v1@1.0.0` INACTIVE);
`recommendation_preset` **52 rows, all at `catalog_version` `37103c17c7797a2586ad8a02c6bb034a`**. A live
`GET /v1/presets` served that shelf: GAMING 17 / OFFICE 18 / WORKSTATION 17 keys (52),
`generated_at` 2026-11-23, with GAMING and WORKSTATION at 6 000 MAD absent as R-26 expects. **Seed 029
is therefore already applied on EU and the shelf was regenerated after it; the applier and the date
are not recorded in the repo.**

**Live state — owner-observed, 2026-12-10.** On 2026-12-10 the owner deployed `master` = `6c59cf0`
(docs-only: `CONTEXT.md` and `docs/OPEN_POINTS.md`) to `morocco-pc-api-eu`. Render deploy
`dep-dccvrr0n74is73bbj660`, commit `6c59cf0`, trigger `manual`, status live; the previous
`05b78f5` deploy went `deactivated` at the same moment. `/v1/health` then still answered
`engine_version: "05b78f5"`, because that field is the `ENGINE_VERSION` label and not the build:
`render.yaml:60-61` declares `ENGINE_VERSION` with `sync: false`, so its value is a dashboard entry
set by hand. The label was then set and a second deploy, `dep-dccvvpdbedkc739649rg`, ran;
`/v1/health` then reported `6c59cf0`. **The proof of the commit that runs is the Render deploy
history**, plus the boot line, not `engine_version`. The boot line of the second deploy read
`{"port":10000,"host":"0.0.0.0","monitoring":"disabled","scoring_model":"launch-v2@2.5.0","msg":"morocco-pc API listening"}`
— the pin, not the newest-ACTIVE fallback. **Convention, proposed and awaiting the owner decision:**
set `ENGINE_VERSION` to the deployed `master` head at every deploy. The 2026-12-09 database facts
above were unchanged, so **no preset regeneration was needed** after either deploy.

**Model-route smoke test — owner-observed, 2026-12-10.** One `POST /v1/recommendations` on EU with
`{"budget_amount":12000,"currency":"MAD","use_case":"GAMING","resolution":"1440p","priority":3}`
answered **201 in 2.84 s** with `id aebafea4-e4fc-4531-aed3-81186f71691c`, `reused: false` and **3
builds** — never a 503. The read-back of that id answered `200` at `catalog_version
37103c17c7797a2586ad8a02c6bb034a`; its rank-1 build scored **65.53 at 11 446 MAD** and used a
`SEED_UNVERIFIED` offer, so those prices are not market data (R-01). This was an **owner-run EU
write** and **no cleanup was done**: `recommendation_query` 52 → 53, `recommendation_result`
133 → 136, `build_candidate` 133 → 136, `recommendation_profile` 53 → 54, `recommendation_preset`
52 → 52. `build_component` (1048) and `build_rejection` (106) had no baseline captured, so **no
delta is stated**. Whether a repeat of the same POST reuses that pass is **UNVERIFIED**.
`GET /v1/presets` still served **52** keys (GAMING 17 / OFFICE 18 / WORKSTATION 17, `generated_at`
2026-11-23) after the deploy and after the POST.

**Deployed origin: `morocco-pc-api-eu` on Render.** `render.yaml` declares one Render web service
(Frankfurt, `runtime: docker`, `healthCheckPath: /v1/health`, `autoDeployTrigger: off`); the only
recorded live host is `https://morocco-pc-api-eu.onrender.com`. The repo cannot prove what that
service currently runs: the last recorded live state was `engine_version: "d2de4fb"` (kept as dated history; superseded by the
2026-12-09 owner observation above), the deployed `SCORING_MODEL_PIN`, the EU `scoring_model` rows and the EU ledger, and **none of those is
verifiable from the repo — owner to verify** with `GET /v1/health`, the service's boot log line
(`scoring_model: <name@version>`), `SELECT name, version, is_active FROM scoring_model ORDER BY
name, version;` against EU, and `node scripts/run-migrations.js --check` against EU. The owner
verified on 2026-12-04 that `autoDeployTrigger` is Off (matches `render.yaml`). The service sleeps
after 15 idle minutes on `plan: free` (R-08). API hosting is **Render recommended, owner decision
pending** (B6); Fly was never used, and after the owner verification on 2026-12-04 that no Fly app
existed, `fly.toml` was deleted on 2026-12-07.

**Dated note (2026-12-10).** The `d2de4fb` and `05b78f5` readings above are `ENGINE_VERSION` labels,
not commit proof; they are kept as dated history (see the 2026-12-10 live-state paragraph).

## 4. Scoring models and what is served

**Repo intent.** Seeds 013–022 and 029 produce eight `scoring_model` rows: `seed-minimal-v1@1.0.0`
(INACTIVE) and seven ACTIVE `launch-v2` versions 1.0.0 … 2.5.0 (2.0.0 resolution floors, 2.1.0
archetype objectives, 2.2.0 pair quota 2, 2.3.0 uniform CPU depth 10, 2.4.0 CPU-only depth 10,
2.5.0 = 2.4.0 with `staleness.per_day_decay: 0`). `render.yaml:68-69` sets `SCORING_MODEL_PIN:
launch-v2@2.5.0` (`apps/api/src/scoring-model-pin.js:53` validates it while the app is being built, so a
malformed value fails the deploy; `apps/api/src/repository.js:72` selects `name = $1 AND version = $2 AND
is_active = true`, and a pin matching no ACTIVE row — or more than one — answers `503
SCORING_MODEL_UNAVAILABLE`, never a fallback); `apps/api/src/repository.js` otherwise selects the newest
ACTIVE row, so an
unpinned database is insertion-order-dependent and a seed apply can move it.

**Live state — not verifiable from the repo; owner to verify.** The row count, the ACTIVE set and
the served model on shared, TEST and EU are database facts, not repo facts. Each is checked with
`SELECT name, version, is_active FROM scoring_model ORDER BY name, version;` and, for EU, the
running service's boot line (`scoring_model: <name@version>`) and `GET /v1/health`. The last recorded
live state before 2026-12-09 (2026-11-06) was 7 rows / 6 ACTIVE on EU with 52 passes recording
`launch-v2@2.4.0`; Decision 63's 2.4.0 pin record is dated evidence, not a statement about today.
**Owner-observed 2026-12-09 (read-only): EU holds 8 rows / 7 ACTIVE, `launch-v2@2.5.0` among them, and
the served shelf is the 52-preset ribbon quoted in section 3.** The repo's pin and seed 029 name
`2.5.0`.

**Owner-observed 2026-12-10:** the `2.5.0` pin is confirmed LIVE. The boot line of the deploy running
`6c59cf0` reads `scoring_model: "launch-v2@2.5.0"`, and `/v1/health` reported `6c59cf0` once
`ENGINE_VERSION` was set. That is a served-model fact, and the adoption decision is now recorded:
Decision 66 (PROVISIONAL 2026-12-24) adopts `launch-v2@2.5.0` as the private-beta pin, superseding
Decision 63's `2.4.0` (see the adoption-status note below).

**Dated evidence and adoption status.** `launch-v2@2.4.0` is the version whose committed gate record
reads 82 PASS / 3 EXPECTED-RED / 1 UNKNOWN; that record remains valid for 2.4.0. `launch-v2@2.5.0`
is now recorded and adopted. Decision 66 (PROVISIONAL 2026-12-24) is in the decision log and sets
2.5.0 as the private-beta pin in `render.yaml`, superseding Decision 63's model version `2.4.0` with
the pin mechanics unchanged; seed 029's stored description "Decision 66 (draft):" is kept unchanged as
historical text. The adoption is an explicit PROVISIONAL OVERRIDE of Decision 57 item 3, NOT a
satisfaction of it — A1/A3/A4 are still `hypothesis` (A4's VRAM floors are separately the approved hard
gate A4b) and OG-43 is open.

**Release hazard (two lines).** The `launch-v2@2.5.0` pin fails CLOSED: a database without that
ACTIVE row answers `503 SCORING_MODEL_UNAVAILABLE` on the model routes while `/v1/health` still answers
`200`. On EU the row is present and ACTIVE (owner-observed 2026-12-09), so the hazard is now
conditional — it re-arms against a different database, a restore to an earlier state, or a future pin
change. Acceptance therefore still includes a model-route smoke test, never health alone; the release
order is `docs/RECIPES/release-in-two-stages.md`.

## 5. Measured numbers (2026-11-02; the offer-freshness date, the EU pass count and the R-14 parity
DIFFs re-measured 2026-11-06; the baseline test counts re-measured 2026-11-15; `test:unit`, `test:scripts` and `test:core` re-measured again 2026-11-19 on `master` = `43fd8c8`, after PR #41 merged; every suite re-measured 2026-12-13 from the CI `ci` run `49081691280` on `master` = `bfcc7b3`, Linux; the 2026-12-09 figures are kept below as dated history)

- **CI measurement, 2026-12-13** (`ci` run **49081691280** on head `bfcc7b3`, event
  `push`, Linux;
  `unit-and-docs`, `api-standalone`, `ephemeral-eval` and `ingestion` all green): `npm run test:unit`
  **725 / 0 fail / 0 skipped**, `npm run test:scripts` **937 / 0 / 0**, `npm run test:database-guard`
  **15 / 0 / 0**, `npm run test:core` **697 / 0 / 0**, `node packages/recommendation-core/test/hermetic-run.js`
  **697 / 0 / 0**, `npm run test:runtime` **284 / 0 / 0**, `npm run test:api` **222 / 0 / 0** (222 again on
  `api-standalone`, against the app's own manifest), the `ingestion` job **135 / 0 / 0**, and `ephemeral-eval`
  **20 / 0** DB-backed API tests plus **22 / 0** loader-parity tests on a disposable PostgreSQL container.
  `verify:extraction` PASS (**79 of 83** blob-identical + **4** recorded edits, 6 fixture origins),
  `verify:ownership` PASS, every `check:characterization` pr2-pr7 OK, `lint:boundaries` 0 violations and
  `verify-docs --offline` OK. `recurring-gates` is skipped on a push or pull request by design.
  Two counts moved since 2026-12-09 and neither is a lost test: `test:scripts` **1006 -> 934** because RFC
  12.3 PR B moved seven suites into `apps/offer-ingestion` (their 135 tests now run in the `ingestion` job,
  which is where the "`test:ingestion` 47" figure went), plus the **3** CI-diet pinning tests added here, so
  **937**; and `test:api` **198 -> 222** from the contract 1.11.0 and 1.12.0 additions.
- **Previously recorded (2026-12-09; superseded by the 2026-12-12 measurement above, kept as dated
  history).** `ci` run **48284922911**, event `workflow_dispatch`, branch `master`, head
  `523ebde`, Linux; jobs `unit-and-docs` 148236923427, `api-standalone` 148236923401, `ephemeral-eval`
  148236923114 and `recurring-gates` 148236923628; `npm run test:unit` **725 / 0 fail / 0 skipped**,
  `npm run test:ingestion` **47 / 0 / 0**, `npm run test:scripts` **1006 / 0 / 0** (36 suites),
  `npm run test:database-guard` **15 / 0 / 0**, `npm run test:core` **697 / 0 / 0** (22 suites),
  `node packages/recommendation-core/test/hermetic-run.js` **697 / 0 / 0**, `npm run test:runtime`
  **284 / 0 / 0** (36 suites) and `npm run test:api` **198 / 0 / 0**. `recurring-gates` ran **14 steps,
  all `success`** (secrets assert, `npm ci` at the root and `apps/api`, offer freshness
  `--fail-days=14`, offer provenance, catalog identity, deferred rules, migration replay,
  DB-backed API tests, the DB round-trip band and the assessment-age warning). `ephemeral-eval` also
  ran `npm run test:api:db` **22 / 0 / 0** and `eval:scenarios` on a disposable PostgreSQL container.
- **Previously recorded (2026-11-19; superseded by the 2026-12-09 CI measurement above and kept as dated
  history).** `npm run test:unit` was **982 pass / 0 fail / 0 cancelled** (982 total); `npm run test:scripts`
  was **823 pass / 0 / 0** (823 total);
  `npm run test:api` **193 / 0 / 0**; `npm run test:database-guard` **15 / 0 / 0**; `npm run test:core`
  **432 tests: 430 pass / 0 fail / 2 skipped / 0 cancelled** (the two skipped cases need file symlinks,
  which this platform refuses); `node packages/recommendation-core/test/hermetic-run.js` **PASS**. `test:unit`, `test:scripts` and `test:core` were re-measured 2026-11-19 on `master` = `43fd8c8`
  (Node 24.21.0, npm 11.19.0); `test:api` and `test:database-guard` keep their 2026-11-15 figures. Two
  extractions have moved tests since that baseline: step 4B PR 2 moved 234 tests from `test:unit` to `test:core`
  and added 18 (26 static / 30
  effective-minimum assertions: the core surface 3, the characterization replay 12 and the ownership-split
  filtering barrel 3 — which is why the two counts moved and no test disappeared). Step 4B PR 4 then
  moved the 70 Engine 5a ranking tests from `test:unit` to `test:core` and added one `ranking` namespace
  assertion, so on merged `master` (`43fd8c8`) `test:unit` reads **982** and `test:core` **432**.
  `npm run test:api:db` **17 / 0** (nightly only — it writes to the TEST branch, and was not re-measured
  here). `test:scripts` therefore read **822** at `e8d5af9`, not the
  750 recorded on 2026-11-15: five `*.test.js` files were added under `scripts/lib/` between `4ba4122`
  and `e8d5af9` and none removed, so the suite grew rather than a count being reclassified. It reads **823**
  on merged `master` (`43fd8c8`): PR #41 added the one remaining test (`a batch tag the inventory has never
  seen cannot leak into PR 2` in `scripts/lib/test-ownership-audit-cli.test.js`).
- **Step 4B PR 3 — merged** (PR #36 merged 2026-11-18 as `57bca1c`). The figures below are the **historical
  2026-11-17 measurement** taken on the batch's implementation snapshot `89b0bb2`, which was `master` =
  `de659ad` plus the assembly batch on its branch; they were **not** re-measured after the merge. The
  implementation snapshot remains `89b0bb2`: two subsequent commits, `11ca631` and `2c19a87`, changed
  documentation only (`CONTEXT.md` and `docs/development/extraction-workflow.md`), not implementation or the
  measured counts. PR #37 (`07dfd22`) then changed the `packages/recommendation-core` package description
  without changing implementation:
  `npm run test:unit` is unchanged at **1052 pass / 0 fail** — the seven `assembly/*.test.js` files stayed
  in the runtime tree and kept their counts — and `npm run test:core` is **361 tests: 359 pass / 0 fail /
  2 skipped / 0 cancelled**. The net +1 is the key-by-key `assembly` namespace test added to
  `test/surface.test.js`; no test moved between the two commands.
- **Step 4B PR 4 — merged** (PR #41 merged 2026-11-19 as `43fd8c8`). The Engine 5a
  ranking batch (`step-4b-pr4`, baseline `07dfd22`, 4 modules byte-identical, 32 / 32 across the three
  batches) moved the ranking barrel and its three stage modules and published a fifth namespace. Measured at
  the implementation commit `64edd94`: `npm run test:unit` **982 pass / 0 fail** (was 1052 — 70 ranking tests
  moved out of `src/`), `npm run test:core` **432 tests: 430 pass / 0 fail / 2 skipped** (was 361: +70 moved,
  +1 new `ranking` namespace assertion), `npm run verify:ownership -- --inventory=pr4` **92 tests / 265
  assertions, unchanged** (3 moved, 1 stayed), `npm run check:whitespace` PASS (one blank line at EOF excused
  only because the move is proved byte-identical). The branch-scoped ownership (92 tests / 265 assertions) and
  whitespace figures above were not re-run after the merge, which moved no byte of the batch (the merged tree
  `4c005f39` is identical to the branch head `73979f8`'s tree); the test-suite counts (`test:unit` 982,
  `test:core` 432) were re-measured on merged `master` (`43fd8c8`) and are documented above.
- **Step 4B PR 5 — merged** (PR #44 merged 2026-11-19 as `1a9d8cf`). The Engine 2D retention batch
  (`step-4b-pr5`, baseline `0f439e0`, 5 modules byte-identical, 37 / 37 across the four batches at the time)
  moved the retention barrel and its four stage modules and published a sixth namespace. The figures below
  are the **historical measurement at the implementation commit `0bd7e6f`**: `npm run test:unit` **942 pass /
  0 fail** (was 982 — 40 retention tests moved out of `src/`), `npm run test:core` **473 tests: 471 pass / 0
  fail / 2 skipped** (was 432: +40 moved, +1 new `retention` namespace assertion), `npm run
  verify:ownership -- --inventory=pr5` **93 tests / 190 assertions** (4 moved, 1 stayed — `retain.test.js`
  then imported `../scoring/candidate-score`, which had not moved), `npm run verify:extraction` **PASS 37 /
  37**, `npm run check:whitespace` PASS. PR 6 moved that last retained test into the core, so the PR 5
  inventory now reports its four moved files only: **40 tests / 123 assertions**.
- **Step 4B PR 6 — branch `feat/core-scoring-extraction` (not merged when this was measured).** The Engine 4
  pure scoring half (`step-4b-pr6`, baseline `1a9d8cf`, 5 modules byte-identical — `configuration`,
  `use-cases`, `effective-score`, `candidate-score`, `build-score` — 42 / 42 across the five batches) moves
  those modules and their five test suites into the core, publishes a seventh namespace `scoring` (14 pure
  keys; `loadScoringModel`, `loadComponentAssessments` and their SQL constants stay runtime), and closes the
  deferred PR 5 ownership gap by moving `retention/retain.test.js` into the core as
  `packages/recommendation-core/test/retention-retain.test.js`. `src/recommendation/scoring/index.js` is
  unchanged and resolves through the five identity shims. Measured at the branch head: `npm run test:unit`
  **794 pass / 0 fail** (was 942 — 148 scoring and retain tests moved out of `src/`), `npm run test:core`
  **622 tests: 620 pass / 0 fail / 2 skipped** (was 473: +148 moved, +1 new `scoring` namespace assertion),
  `npm run test:scripts` **823 pass / 0 fail**, `npm run verify:ownership -- --inventory=pr6` **184 → 184
  tests and 402 → 402 assertions** (6 moved, 3 stayed: `scoring/index.test.js` and the two loader tests),
  `npm run verify:extraction` **PASS 42 / 42**, `node packages/recommendation-core/test/hermetic-run.js`
  PASS, `npm run check:whitespace` PASS.
- **Repo state, 2026-12-12 (CI diet).** `recurring-gates` is **RED** at offer freshness: nightly run
  **49008213145** failed at `check-offer-freshness.js --fail-days=14`, and the four steps after it
  (offer provenance, catalog identity, deferred rules, migration replay) were **SKIPPED** behind it, while
  the DB-backed suite, the round-trip band and the assessment-age warning still reported. Separately, the
  extraction evidence - six L2 characterization replays and seven ownership audits - left every push: a
  scope step runs them only when an extraction path changes (`packages/**`, `src/**`,
  `apps/offer-ingestion/`, `fixtures/`, `extraction-manifest.json`, the two CLIs and their libraries, this
  workflow and its pinning test), and `recurring-gates` runs all thirteen unconditionally, before its data
  gates and with `if: ${{ !cancelled() }}` on each, so neither a red data gate nor a failed install can skip them. `verify:extraction` (provenance), the contract snapshot,
  the compatibility gate, the boundary lint, `verify:docs` and every suite still run on every push.
  Measured here: every step ran, because this change touches the workflow and `scripts/lib`, so the job
  took **113 s**. The saving appears only on a change that touches no extraction path, and **no speedup is
  claimed for this run**.
- **Repo state, 2026-12-13 (nightly repair).** `recurring-gates` is **RED** on `master`: dispatch run
  **49081738031** (2026-12-13T07:25Z, head `bfcc7b3`) failed all **seven ownership audits** with
  `--base=<sha> is not a commit in this repository` — the job's checkout was shallow
  (`actions/checkout@v4` default `fetch-depth: 1`), so the immutable baselines were unreadable — and the
  five data gates (offer freshness, offer provenance, catalog identity, deferred rules, migration replay)
  were **SKIPPED** behind the failures. Scheduled runs **48612522513** (2026-12-10), **48858979536**
  (2026-12-11), **49008213145** (2026-12-12) and **49141735515** (2026-12-13T17:38Z, the same seven
  ownership failures) are all red; the last green scheduled run is **48352112629** (2026-12-09, head
  `523ebde`). Correction to the 2026-12-12 note above, from the run log: **49008213145** failed the
  freshness step with `Cannot find module '@morocco-pc/database-guard'` (MODULE_NOT_FOUND), not with an
  offer-age verdict — the gate moved into `apps/offer-ingestion/` (which declares the guard as a `file:`
  dependency) but `recurring-gates` installs only the root and `apps/api`, so the step cannot resolve it
  there; this is **pre-existing on `master`, independent of the checkout fix, and not repaired here**.
  The fix in this change: `fetch-depth: 0` on the recurring-gates checkout plus `if: ${{ !cancelled() }}`
  on each of the five data gates, both pinned by `scripts/lib/ci-workflow.test.js`; the thirteen evidence
  steps already carried the condition. Dispatch run **49170098048** (2026-12-13T22:04Z) on the PR branch
  `fix/recurring-gates-full-history`, head `03480b3a` — **not on `master`** — confirms it: all seven
  ownership audits PASS, and all five data gates now EXECUTE — offer provenance, catalog identity,
  deferred rules and migration replay PASS (`RESULT: 0 drift`), while offer freshness is still RED on the
  pre-existing MODULE_NOT_FOUND above; the `DB-backed API tests` step answered **20 passed / 0 failed**.
  Update (same day, third commit): that MODULE_NOT_FOUND is repaired in this PR as well — the cause was a
  missing `apps/offer-ingestion` install in `recurring-gates` (runs **49008213145** and **49170098048**
  failed the freshness gate identically), and the new `Install apps/offer-ingestion (offer gate package
  specifiers)` step — pinned by `scripts/lib/ci-workflow.test.js` — supersedes the "not repaired here"
  clause above. R-40's re-open trigger is met and R-40 is **RE-OPENED**; the owner closes it after a green
  recurring-gates dispatch on `master`.
- **Repo state, 2026-12-13 (R-40 closure, owner decision).** `recurring-gates` is **GREEN** on `master`:
  dispatch run **49175161932** (event `workflow_dispatch`, 2026-12-13T22:52Z, head `a3fc25fe`) passed all
  five jobs — within `recurring-gates`, the seven ownership audits PASS (7/7) and all five data gates
  EXECUTE (5/5; migration replay `RESULT: 0 drift`, `DB-backed API tests` 20 passed / 0 failed) — and
  `test:scripts` is 940/940 in `unit-and-docs`. R-40 is therefore **CLOSED 2026-12-13** in
  `docs/OPEN_POINTS.md`. **Qualification:** the offer freshness and offer provenance verdicts are
  **INCONCLUSIVE**, not freshness passes — 0 VERIFIED offers, 114 SEED offers, first SEED expiry
  **2026-12-23** (superseded 2026-12-17: first SEED expiry is now **2027-03-31** — see the
  2026-12-17 bullet below; the 2026-12-23 reading stands as of 2026-12-13) — so the freshness gate
  will start failing after that date unless the seed data is refreshed or real offers arrive; the
  assessment-age step reports OVERDUE for one row (warning only, never a gate). The nightly-repair
  bullet above stands as written at its date.
- **Repo state, 2026-12-17 (seed expiry extension).** Seed `030_seed_offer_freshness_extension.sql`
  moves `store_offer.last_checked_at` for the 114 SEED offers to `2027-03-01T00:00:00Z`, so the
  first SEED expiry (`last_checked_at` + 30 days) is now **2027-03-31**; prices, currency,
  availability, store, URL and `ingestion_record_id` are unchanged and `catalog_version` does not
  move. This is a dev-stage refresh of seed data, not real market data (R-01 stays open).
- **Current extraction state:** `packages/recommendation-core/` publishes **nine** namespaces —
  `candidates`, `compatibility`, `filtering`, `assembly`, `ranking` and `retention` (PR #44, `1a9d8cf`),
  `scoring` (PR #45, `0f86f53`), and `explanation` + `offers` (PR #49 merged as `2569647`, PR #50 merged
  as `6fd3122`; the CI gates below were cut at `45133d5`, the PR #47 merge). `test/surface.test.js` and
  `test/export-surface.json` pin them key by key; the old `src/recommendation/**` shims are gone
  (step 6d). `package.json` declares the RFC §11.4 `exports` map as **exactly 11
  static subpaths**: `.` → `src/index.js`, the nine namespaces → `src/<ns>/index.js`, `./errors` →
  `src/candidates/errors.js`, and `./offers` → `src/offers/as-of.js` (there is no `offers/index.js`), with
  no `./package.json` export. **Superseded for the runtime side by the entry below; the sentence was true
  on 2026-11-20 and is kept as the dated measurement it was.**
- **Step 5 — runtime extractions complete and merged (branch `feat/step-5-w3-orchestrator`; PR #72 merged
  2026-11-27, its head re-merged as PR #75 on 2026-11-28 as `a74539a`, the audited code baseline (later commits are documentation-only)).** All 23 runtime-target modules live in `packages/recommendation-runtime/src/` on `master`: the
  eight W1 loaders (`query/`, `candidates/loader.js`, `offers/select.js`,
  `filtering/{context-loader,pipeline}.js`, `scoring/load-*.js`), the five W2 persistence modules
  (`persistence/`: `persist-ranked`, `persist-pass-facts`, `persist-rejections`, `validate-selected`,
  `validate-rejections`), and the eight W3 orchestrator modules (`orchestrator/`: `run`, `snapshot`,
  `full-run`, `commit`, `swap-preview`, `swap-commit`, `compute`, `index`). Every old path in
  `src/recommendation/**` was an identity re-export shim **until step 6d deleted all 57 of them** (R-35,
  PR #88 repointed the last consumers first), and `npm run verify:extraction` reports
  **79 blob-identical moves plus 4 recorded edits** across 13 batches (the step-5 scope is 70 moves in the 12 batches before offer-ingestion; W3's batch `step-5-w3-orchestrator`
  on baseline `598e442`: 4 blob-identical + 4 recorded edits — the step-6c consumer repoints, each proven
  from its edit+record commit pair). The entry point publishes the RFC §11.5 namespaces
  `{ loaders, orchestrator, persistence }` (the third added by W3, when its consumers existed), and
  `package.json` declares the §11.5 `exports` map — `.`, `./loaders`, `./orchestrator`, `./persistence`,
  no `./package.json`, no deep `src` path — proved through Node's resolver from a throwaway consumer by
  `scripts/lib/runtime-package-exports.test.js`. The three composite seam files
  (`src/{candidates,filtering,scoring}/index.js`, unpublished) were the legacy mixed barrels relocated so
  the byte-identical orchestrator's `require('../candidates')` resolved at both depths; that relocation
  was the **owner-approved temporary exception** (Option A, 2026-11-26; RFC §21.4), stated with its
  alternatives in `packages/recommendation-runtime/docs/MIXED_BARRELS.md` §5. **They are DELETED by step 6c
  (PR #87, head `faca77c`, merge commit `f077afa`, merged):** the four orchestrator consumers were repointed first
  through the recorded-edit chain, then the three files and their old-path shims were deleted; the
  composite-lifecycle gate runs **MIGRATED with 0 problems** and the DB acceptance is recorded 2026-12-02
  (runbook §10.8), so R-33 is **CLOSED 2026-12-02**. The resolution is recorded in
  `MIXED_BARRELS.md` §5.4.2 and RFC §21.4. The published
  surface is the one decision A2 approved as written on 2026-11-11 (§11.4/§11.5), so `master` now
  implements an approved contract and what remains is the Step 5 **acceptance review** of that
  implementation, not a ratification of the interface. Measured at the branch commit `caa236f`
  (2026-11-25; the docs-and-comment-only `b0252e0` after it changes no test): `test:unit` **774**,
  `test:scripts` **970**, `test:core` **697** (695 pass / 2 skipped on Windows), `test:runtime` **205**,
  `test:api` **193**, `test:database-guard` **15**. For comparison, the pre-merge `master` = `f1658d9`
  was measured the same way on 2026-11-26 at `test:unit` **774**, `test:scripts` **963** and `test:runtime` **173**
  (that dated figure); the audited code baseline `a74539a` measures **778 / 970 / 697 / 307** for `test:unit`, `test:scripts`, `test:core` and `test:runtime`.
  **DB half recorded 2026-11-29** on tree `ad7c077`: the three suites ran on an isolated seeded branch in
  §5.3 order, exited 0 and left residue 0 (the Step 5 database-acceptance runbook §10 records four
  deviations). The §11.5 surface
  acceptance review and its characterization/provenance record are **recorded 2026-11-29** on tree `970af61`
  (`docs/archive/acceptance/step-5-runtime-surface-acceptance.md`), closing R-34. **Step 6 is executed:** the composites are deleted (R-33 CLOSED 2026-12-02), `apps/api/src/engine.js` imports the engine and the guard by package specifier (step 6b, PR #83), and **6d deleted the 57 old-path identity shims plus `src/recommendation/core-entry.js` (R-35 CLOSED 2026-12-04)** — `test:runtime` 302 → 284, `verify-docs` check 6 rewritten to the post-shim invariant. Nothing is deployed: the image has only been built and booted in CI.
- **CI boundary gates (2026-11-20).** One contract, `scripts/lib/core-approved-interface.js`, is enforced
  by both sides: `scripts/lib/core-package-surface.test.js` compares the declared `exports` map as a
  whole (a missing, additional or wrongly mapped subpath fails; `./package.json` is rejected by name even
  when its file exists), checks every namespace's RFC exports, and **realpaths** every target so it must
  stay inside the package — a symlink escape fails and a nonexistent target fails closed.
  `.github/workflows/api-image.yml` bind-mounts that same module read-only and calls
  `runContainerGate`, which self-tests **six** tampered maps inside the container (including an
  unauthorized subpath pointing at an existing valid file) before requiring `engine.js`.
  `scripts/lib/ci-workflow.test.js` pins this wiring and forbids a literal namespace list; the
  assessment-age step stays nightly-only with `continue-on-error: true`, `set +e`, `::warning`, and never
  passes `--strict`. The explanation batch's provenance steps (`check:characterization:pr7` and
  `verify:ownership -- --inventory=pr7 --base=2683713`) run by name in `unit-and-docs`.
- **Runtime harness CI (2026-11-20).** `npm run test:runtime` runs `assert-discovery.js` (exit 1 when a
  required suite is absent, so a glob that matches nothing cannot pass vacuously) and then
  `node --test "packages/recommendation-runtime/test/*.test.js"`; it is a named `unit-and-docs` step, and
  the package declares no dependencies and touches no database.
- **Integrated measurement (2026-11-20).** On the rebased tree (`master` `6fd3122`, the PR #49 +
  PR #50 merge, plus this branch at `36641c1`), measured from the **Node 22 `ci` log** (run 44833739534,
  head `36641c1`): `test:scripts` **894 / 0 / 0**, `test:unit` **726 / 0 / 0**,
  `test:core` **697 tests: 697 pass / 0 fail / 0 skipped / 0 cancelled**, `test:api` **193 / 0 / 0**,
  `test:database-guard` **15 / 0 / 0**, `test:runtime` **85 / 0 / 0**, hermetic run **697 / 0 / 0**,
  `verify:extraction` PASS **47 / 47**, every `check:characterization` pr2–pr7 OK, and every
  `verify:ownership` inventory PASS. `test:scripts` grew from **867** pass / 27 suites on `master`
  `6fd3122` to **894** pass / 30 suites here (the new `core-package-surface.test.js` contract plus the
  added CI-wiring assertions), and `test:runtime` grew from 61 at PR #50's `89e761d` to 85 at its merged
  head. The core's 697-test
  total is the same on Node 24 (Windows) and Node 22 (Ubuntu); the split is not. On Ubuntu CI all 697
  pass; on this Windows checkout the two symlink/junction cases are SKIPPED (695 pass / 2 skipped),
  because the platform refuses the file symlinks they need. CI is the authoritative figure for a merge
  decision; a local Windows run must never be reported as 697 passed.
- **C7 — runtime package in the API image (2026-11-20).** `apps/api/Dockerfile` copies
  `packages/recommendation-runtime/package.json` and `src/` after `npm ci`, `.dockerignore` keeps
  `test`/`docs` out, and `api-image` triggers on `packages/recommendation-runtime/**` on push and PR.
  The image gate asserts presence (`package.json`, `src/index.js`, no `test/` or `docs/`) and
  loadability by path, and deliberately does NOT pin the W0 empty surface. Root `npm ci` is not
  linkage: the root manifest has no `workspaces` and no dependency on the package, so a bare
  `require('@morocco-pc/recommendation-runtime')` stays `MODULE_NOT_FOUND` and only
  `/app/packages/recommendation-runtime` resolves. Negative proof: **UNVERIFIED** —
  `api-image.yml` has no negative-build step and the image run's log contains no `c7-neg` evidence, so
  the absent-COPY failure mode (the presence gate exits 1 and `require` raises `MODULE_NOT_FOUND`) is a
  design argument, not a measurement.
- Doc gates: `gen-decision-index --check` **0**, `verify-docs --offline` **0**,
  `gen-schema-reference --check` **0**.
- `check-catalog-identity.js` **PASS on all three**: shared 113 of 113, TEST 113 of 113 and EU 113 of
  113 after the 2026-11-02 upgrade (EU was 100 of 100 before it). Restore points:
  `shared-backup-pre-028-20261102-1300`, `eu-backup-pre-028-20261102-1312`, and for the whole EU
  upgrade `eu-backup-pre-upgrade-20261102-1427` (`br-divine-king-b97uxsr5`).
- EU after seeds 023–028 (dated measurement): **113 products, 84 families, 24 variants, 114 offers, 319 assessments, 22
  cooler socket rows, 7 `scoring_model` rows (6 ACTIVE), identity gaps 0**, ledger at 23. **Seed 029
  adds `launch-v2@2.5.0`, so the repo intent is 8 rows (7 ACTIVE).** Owner-observed 2026-12-09
  (read-only): EU is at exactly that state — 8 rows / 7 ACTIVE, ledger 23, and 52 presets at
  `catalog_version` `37103c17c7797a2586ad8a02c6bb034a` — see §3. Parity with
  shared is MATCH on ledger-files, `tables` 44, `schema-shape` 470 (digest `4110c1517a14a0ef` on both
  sides), model pins, product, variant, offer, assessment, model, benchmark and store counts;
  the only differences are the six Layer-4 row DIFFs R-14 tracks, shared vs EU: query 12 vs 52,
  result 16 vs 142, candidate 16 vs 142, component 126 vs 1093, rejection 24 vs 104, preset 0 vs 52
  (the EU side is the deliberate preset shelf, the shared side the demo residue).
- `check-offer-provenance.js` **INCONCLUSIVE** everywhere: 114 seed offers, 0 verified, 2 stores on
  the reserved `example.ma` domain. `check-offer-freshness.js` reports the first SEED expiry at
  **2026-12-01** (24.3 days from 2026-11-06).
- Real passes through `orchestrator.runRecommendation`, `launch-v2@2.4.0` (dated 2026-11-06; the repo
  pin is now 2.5.0 and live state is not verifiable — see §3): GAMING 21 500 @1440p →
  25 builds over 13 distinct (CPU, GPU) pairs, rank-1 score 60.83 at 19 976; OFFICE at 12 000, 20 000
  and 30 000 all return the identical 9 076 build (score 59.60) — `build_score` carries no budget term.
- `node scripts/check-deployed-role.js` — the EU host answers **PASS** (every
  `morocco-pc-api` tagged session authenticated as `morocco_pc_api`). The demo origin answered
  **FAIL** (`neondb_owner`) until it was suspended on 2026-11-06 with deletion pending, so R-05 stays
  open until the service is deleted and the owner password rotated.
- One full pass on the EU origin: **201 in 3209 ms**, 3 builds, `catalog_version
  e9997010de60e49634396970f6b23557`; swap-preview 200 (compatibility PASS, 999 → 1499, total 20 195,
  `within_budget: false`); everything deleted back to **0/0/0/0/0/0**. The 3209 ms is on `plan: free`
  (0.1 CPU), which `render.yaml` says is not the plan to measure the API on.

## 6. The HTTP surface (`apps/api/`)

Thin Fastify layer, contract **v1.14.0**, ten documented `/v1` paths (the API registers eleven routes — `GET /v1/docs/json` is served but not in the contract), no engine logic — `engine.js` is the only
module that reaches the engine, by package specifier since step 6b, and a test enforces it. It serves health, meta,
presets, the read-only catalog (keyset paginated, provenance-labelled prices), the recommendation
POST/GET pair, the swap preview and the append-only swap commit. POST and GET share one read path, so
they cannot disagree about a persisted field. Rate limits are per-IP and `TRUST_PROXY` names the
trusted proxy (default off). Writes are deduped by a catalog-aware key. See `apps/api/docs/CONTRACT.md`
for the HTTP contract and `apps/api/docs/OPERATIONS.md` for deployment, production mode and the database role.

The frontend is `apps/web/` (own manifest and lockfile, `.github/workflows/web.yml`,
contract-drift gate; see `apps/web/docs/`). V1 was removed on 2026-12-04 and is archived at the
annotated tag `archive/web-v1-final`.

Offer ingestion's eight modules and their five suites live in `apps/offer-ingestion/src/` (extracted by
PR #93), and RFC 12.3 PR B moved the CLI to `apps/offer-ingestion/bin/ingest-offers.js` and the three
gates to `apps/offer-ingestion/gates/`, with their seven `scripts/lib` suites in
`apps/offer-ingestion/test/`. The app has its own manifest and lockfile and a dedicated CI job;
`npm run test:ingestion` is its DB-free
suite; the CLI and the three gates run from the app, and no file under `scripts/` requires it.

## 7. Commands

| Command | Purpose |
|---|---|
| `npm run test:unit` / `test:scripts` / `test:api` | DB-free suites (engine / scripts / HTTP) |
| `npm run test:ingestion` | offer-ingestion suites, modules and gates (DB-free; the `ingestion` CI job installs the app from its own lockfile) |
| `npm run test:api:db` | end-to-end HTTP against the TEST branch |
| `npm run start:api` | start the API (TEST branch, or `API_ALLOW_SHARED=1`) |
| `npm run eval:scenarios -- --model=<name@version>` | the 20-scenario golden matrix |
| `npm run gen:decisions` / `gen:schema` | regenerate the two generated docs |
| `npm run verify:docs` (`--live` adds the DB checks) | doc-claim gates, links and ownership |
| `npm run check:doc-links` | active-doc links and `docs/ownership.json` coverage |
| `npm run verify:replay -- --test-db` | replay every migration into an empty database and diff |
| `node scripts/run-migrations.js --check` | pending migrations |
| `check-offer-provenance.js` / `check-offer-freshness.js --fail-days=14` / `check-catalog-identity.js` | data gates |

Operational detail, gotchas and dated measurements live in `DEVELOPMENT_NOTES.md`.

## 8. Where the answers are

| Question | File |
|---|---|
| What is still open, with class/status/owner | `docs/OPEN_POINTS.md` |
| Why a rule exists | `docs/RECOMMENDATION_ENGINE_DECISIONS.md` |
| How the pipeline fits together | `packages/recommendation-core/docs/ARCHITECTURE.md` |
| What the HTTP surface promises | `apps/api/docs/CONTRACT.md` |
| How the API is deployed and operated | `apps/api/docs/OPERATIONS.md` |
| Programme and sprint history | `docs/ROADMAP.md` |
| How to run one operation | `docs/RECIPES/` |
| Column-level schema truth | `database/migrations/` then `docs/SCHEMA_REFERENCE.md` |
