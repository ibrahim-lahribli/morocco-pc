# CONTEXT — current state

`morocco-pc` recommends complete PC builds for the Moroccan market. Given a budget, a use case, an
optional resolution and a priority, the engine selects compatible components, assembles, scores,
ranks and explains whole builds, and persists the pass. This file is the current state ONLY: what
exists, where it runs, and the numbers as of **2026-12-13**, plus dated live-state notes through **2026-12-10** and repo-state notes through **2026-12-17**. It carries no history — that lives in
`docs/RECOMMENDATION_ENGINE_DECISIONS.md` (why), `DEVELOPMENT_NOTES.md` (dated measurements)
and git (when).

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

Decision 68 (RESOLVED 2026-12-29) records Change 1 v2 full-build search behind `configuration.full_search === true`; seed 031 adds `launch-v2@2.6.0` (not applied) and the pin in `render.yaml` stays `launch-v2@2.5.0`, so production keeps the legacy path until the owner-gated release steps run.

Decision 69 (RESOLVED 2027-01-01) adds per-use spending rules behind the optional `configuration.spending_rules` key; seed 032 adds `launch-v2@2.7.0` (not applied). The pin stays `launch-v2@2.5.0`; 2.5.0 and 2.6.0 keep their legacy scoring path.

**Release hazard (two lines).** The `launch-v2@2.5.0` pin fails CLOSED: a database without that
ACTIVE row answers `503 SCORING_MODEL_UNAVAILABLE` on the model routes while `/v1/health` still answers
`200`. On EU the row is present and ACTIVE (owner-observed 2026-12-09), so the hazard is now
conditional — it re-arms against a different database, a restore to an earlier state, or a future pin
change. Acceptance therefore still includes a model-route smoke test, never health alone; the release
order is `docs/RECIPES/release-in-two-stages.md`.

## 5. Measured numbers (latest recorded CI measurement 2026-12-13; superseded and historical measurements are in `DEVELOPMENT_NOTES.md`)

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
  record is in `DEVELOPMENT_NOTES.md`.
- **Repo state, 2026-12-17 (seed expiry extension).** Seed `030_seed_offer_freshness_extension.sql`
  moves `store_offer.last_checked_at` for the 114 SEED offers to `2027-03-01T00:00:00Z`, so the
  first SEED expiry (`last_checked_at` + 30 days) is now **2027-03-31**; prices, currency,
  availability, store, URL and `ingestion_record_id` are unchanged and `catalog_version` does not
  move. This is a dev-stage refresh of seed data, not real market data (R-01 stays open).
- **Current extraction state:** `packages/recommendation-core/` publishes nine namespaces (pure logic); `packages/recommendation-runtime/` publishes `{ loaders, orchestrator, persistence }`; the legacy `src/recommendation/<stage>/` directories hold only their `*.test.js` files. `npm run verify:extraction` is the authority for extraction move totals; this file quotes no living count. See the historical extraction record appended to `DEVELOPMENT_NOTES.md` (2026-12-26 entry).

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

Offer ingestion lives in `apps/offer-ingestion/`: its pipeline modules and their suites are under
`src/` (the CLI helpers `ingest-args.js` and `target-digest.js` are there too), the CLI is
`bin/ingest-offers.js`, the three read-only gates are under `gates/`, and the CLI and gate suites
PR B moved out of `scripts/lib/` are in `test/`. The app has its own manifest and lockfile and a
dedicated CI job; `npm run test:ingestion` runs all of its DB-free suites; the CLI and the three
gates run from the app, and no file under `scripts/` requires it.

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
| `npm run verify:replay` | replay every migration into an empty database and diff |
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
