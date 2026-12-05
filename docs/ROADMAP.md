# ROADMAP — the platform programme

**What this file is.** The plan of record for the API/platform track: what the 21 sprints of P0–P3
were meant to do, what shipped, what is owner-gated, and what the web track and the cross-agent
requests need. It replaces `PLAN_PLATFORM_P0..P3.md`, `PLAN_PLATFORM_STATUS.md`,
`PLAN_PLATFORM_CONSTRAINTS.md`, `docs/briefs/requests.md` and `docs/briefs/step2-launch-v2-runbook.md`
(all now in `docs/archive/`).

**This file does not answer "what is still open".** That is [`OPEN_POINTS.md`](OPEN_POINTS.md)
(R-01 … R-43, with class, status and owner). This file is the programme history and the sprint ledger.

## 1. Rules the programme works inside

Unchanged from `PLAN_PLATFORM_CONSTRAINTS.md`, and the same rules `AGENTS.md` §8 enforces:

- the shared Neon database is never reset, dropped or truncated; a write needs an owner-recorded
  restore point and leaves an audit line in `database/migration-applies.jsonl`;
- anything write-capable targets `TEST_DATABASE_URL`; the shared `DATABASE_URL` needs an explicit
  opt-in (`API_ALLOW_SHARED=1`, `--confirm-shared`) and the owner's approval;
- schema changes are NEW sequential migrations applied through the `schema_migrations` ledger, never
  edits to a committed file;
- a step is done when its gate is green, reported as PASS / FAIL / BLOCKED — never "should pass";
- an owner action (a cloud account, a secret rotation, a restore point, a real retailer) is named as
  such and never simulated by an agent.

## 2. Position on 2026-11-06 (measured, not asserted)

| Thing | State |
|---|---|
| Schema | 23 migrations, ledger **23** on shared, TEST and EU; `run-migrations.js --check` reports no pending file |
| API | Fastify, contract **v1.10.0**, 11 registered routes (10 documented paths), contract `contract/openapi-1.10.0.json` |
| Deployed origins | **one**: `https://morocco-pc-api-eu.onrender.com` (Render Free, Frankfurt, created from `render.yaml`), the private-beta host on the EU database, answering `engine_version: "d2de4fb"`; it scales to zero after 15 idle minutes. Owner-verified 2026-12-04: `autoDeployTrigger: off` (matches `render.yaml`). The second Render service — the demo origin on the shared database — was **suspended 2026-11-06** (deletion pending, R-05) and is no longer a target. |
| DB roles | `morocco_pc_api` is provisioned on shared and EU (self-check 21/21) and the EU host **uses it**: `check-deployed-role.js --target=env:TARGET_DATABASE_URL` answers PASS (every tagged `morocco-pc-api` session authenticated as `morocco_pc_api`). The retired demo origin authenticated as `neondb_owner` (FAIL, session started 2026-11-06T18:12Z) until it was suspended that day |
| Served scoring model | shared serves the newest ACTIVE row, `launch-v2@2.4.0` (six ACTIVE `launch-v2` versions, `seed-minimal-v1` INACTIVE). The EU host is **pinned at deploy**: `render.yaml` sets `SCORING_MODEL_PIN: launch-v2@2.4.0` (Decision 63), and 52 persisted passes record that model |
| CI | `unit-and-docs` on push/PR (includes the read-only catalogue-identity and deferred-rules gates when the secret exists); `recurring-gates` nightly + dispatch |
| Tests | **Current (`master` = `a74539a`, CI run `46181413782`, 2026-11-28):** engine **778**, scripts **970**, core **697** (hermetic run PASS), runtime **307**, API **193**, database-guard **15**; `test:api:db` **20** on the ephemeral job. **Historical:** engine 982, scripts 823, core 432 and API 193 were re-measured 2026-11-19 on `master` = `43fd8c8` (Node 24.21.0), and `test:api:db` 17 on TEST — kept as dated measurements, not current figures |

## 3. Sprint ledger (21 sprints: 16 DONE, 3 PARTIAL, 2 NOT STARTED)

| Plan | Sprint | Status | What remains |
|---|---|---|---|
| P0 | 1 — pass-facts writer + 5th-arg seam | DONE | — |
| P0 | 2 — wire the seam + column-scoped grant | DONE | Decision 46 recorded |
| P0 | 3 — author 019 + 020, branch-apply, replay | DONE | — |
| P0 | 4 — API read/wire + presenter + v1.1/v1.2 | DONE | — |
| P0 | 5 — shared-apply gate + doc refresh | DONE | 019+020 applied to shared from `br-damp-grass-axyri6yl` |
| P1 | 1 - co-locate (EU Neon + deploy + re-measure) | **PARTIAL** | EU project `morocco-pc-eu` (`lingering-heart-20497074`, `aws-eu-central-1`) replayed and at parity. Step 9 (re-measure) remains: hosted as `morocco-pc-api-eu` (Render Frankfurt, free plan) and pinned to `launch-v2@2.4.0`; the API latency measurement still needs the 0.5 CPU plan (R-08) |
| P1 | 2 — batch the commit | DONE | commit phase 19 → 11 statements; the ms table needs P1 S1 |
| P1 | 3 — reduce loader statements | **NOT STARTED** | 5 steps; its baseline needs P1 S1 |
| P1 | 4 — `catalog_version` + canonical key | DONE | Decision 47, implemented by S5 (migration 021) |
| P1 | 5 — dedupe repeated POSTs | DONE | 200 + `reused: true`; contract v1.3 |
| P1 | 6 — presets job + `GET /v1/presets` | DONE | migration 022; contract v1.4; repaired 2026-10-16 (`36620ec`) |
| P2 | 1 — use-case vocabulary from the model | DONE | `listUseCases` swap; GAMING/OFFICE/WORKSTATION served |
| P2 | 2 — truthful per-IP limits (`trustProxy`) | **PARTIAL** | Steps 1–3 + 5 done; Step 4 needs an always-on host and a pinnable proxy range (R-08) |
| P2 | 3 — catalog endpoints | DONE | contract v1.5 → v1.6; public but unlisted, noindex until prices are VERIFIED |
| P2 | 4 — CORS allow-list + 429 contract | DONE | pinned by tests and documented |
| P2 | 5 — contract-completeness gate | DONE | `openapi-coverage.test.js` |
| P3 | 1 — prove the recurring CI job | DONE | dispatch 39207745723 on `master`, every step PASS |
| P3 | 2 — rehearse the production DB role | DONE | applied on shared and EU, 21/21 re-grant 2026-10-29 |
| P3 | 3 — staging + production + schema-gated deploy | **NOT STARTED** | owner-gated: cloud accounts, needs P1 S1 |
| P3 | 4 — observability that pages someone | **PARTIAL** | DSN-gated `@sentry/node` wired and tested; a delivered event needs a deployed host + DSN |
| P3 | 5 — freshness gate sees real offers | DONE | every non-seed offer evaluated by age; SEED stays informational |

## 4. Owner-gated backlog

Each item's current state, evidence and severity live in `OPEN_POINTS.md`; this is the owner-to-action map.

| Action | Unblocks | R-id |
|---|---|---|
| Delete the suspended **demo service** and rotate the owner password it held (`neondb_owner`; the EU host already uses `morocco_pc_api` and measures PASS) | P3 S2's remaining half — R-05 cannot close before the service is gone and the owner password is rotated | R-05 |
| Pin the release scoring model at deploy — **done 2026-11-02** (Decision 63, `render.yaml`, boot line measured on the EU host) | the served-model drift between the pinned EU host and the unpinned shared database | R-06 (closed; shared still selects by insertion order) |
| Raise the EU service off `plan: free` so it stops sleeping, then measure the API's pass latency | P1 S1 Steps 7–9, P1 S3's latency table, P2 S2 Step 4, P3 S3, Sentry Step 3 | R-08 |
| A retailer with readable terms | every P4 real-data item: real offers, provenance PASS, freshness PASS | R-01 |
| A monitoring account + DSN | P3 S4 Steps 3–6 | R-08 |

## 5. The web track — reset (2026-12-04)

The V1 Next.js app (`apps/web`) was removed on 2026-12-04 and is archived at the annotated tag
`archive/web-v1-final`; its sprint archive (`docs/archive/plans/agent3-web-sprints.md`) is history. The
V2 direction was abandoned (RFC §29), and V2 was archived off-repo — it was never on `master`.

The new frontend starts from `docs/briefs/FRONTEND_RESET_REQUIREMENTS.md` (RFC §29 D2). The V1 track's
two CI obligations left with it and must be re-introduced by the new frontend (brief §5): the
consumer-side contract-drift gate (`check:api-types`, generated from `contract/openapi-1.10.0.json`) and
the `contract/**` frontend trigger that lived in `web.yml`. Nothing is deployed: V1 was never deployed
(owner dashboard verification 2026-12-04 — no Cloudflare worker, Git integration, KV, routes or domains);
no Fly app exists (owner verification 2026-12-04) and `fly.toml` is retained pending B6; Render
`morocco-pc-api-eu` auto-deploy is Off (owner-verified 2026-12-04, matches `render.yaml`).

## 6. Cross-agent requests (was `docs/briefs/requests.md`)

| Date | Request | Status |
|---|---|---|
| 2026-10-15 | Provision `morocco_pc_api` on the shared database | FULFILLED 2026-10-19 (`br-ancient-cake-axh57vpj`, self-check 20/20, smoke green) |
| 2026-10-14 | Remove four `TestCompat*` fixtures from shared; widen `filtering/context-loader.js` for E8 | RESOLVED 2026-10-18 (C-41): the leak was 27 rows across 7 tables, not four products; the script is now guarded AND self-cleaning |
| 2026-10-08 | Persist the explicit run `as_of` on `recommendation_query` | **OPEN** — engine half shipped (Decision 38); the column is still unbuilt. Tracked as R-23 |
| 2026-10-08 | Wire `listUseCases` into the API vocabulary | CLOSED 2026-10-15 (P2 Sprint 1; the derivation lives in `engine.js`, not `meta.js`, because `import-boundary.test.js` pins that) |
| 2026-10-08 | Reserve seed numbers 014+ for Platform (013 taken by Engine) | HISTORICAL — the seed series is now at 028 |

## 7. Completed operator runs (was `docs/briefs/step2-launch-v2-runbook.md`)

The launch-v2 activation run completed on 2026-10-09: seed 013 applied to the TEST branch, both models
active, and the pinned v1 golden run byte-identical to its baseline except the model-identity header. The
reversal steps are historical and are kept only in `docs/archive/briefs/step2-launch-v2-runbook.md`; the
live procedure for a model activation is `docs/engine/recipes/add-a-scoring-model-version.md`.

## 8. Where things live

| Question | Read |
|---|---|
| What is implemented, and which environment is which | [`../CONTEXT.md`](../CONTEXT.md) |
| What is still open | [`OPEN_POINTS.md`](OPEN_POINTS.md) |
| Why a rule exists | [`RECOMMENDATION_ENGINE_DECISIONS.md`](RECOMMENDATION_ENGINE_DECISIONS.md) |
| How the pipeline fits together | [`engine/ARCHITECTURE.md`](engine/ARCHITECTURE.md) |
| What the HTTP surface promises | [`api/CONTRACT.md`](api/CONTRACT.md) |
| How to run one operation | [`RECIPES/`](RECIPES/) |
| How to add a decision / migration / seed / model | [`RECIPES/`](RECIPES/) and [`decisions/TEMPLATE.md`](decisions/TEMPLATE.md) |
| Operational lessons and measured numbers | [`../DEVELOPMENT_NOTES.md`](../DEVELOPMENT_NOTES.md) |
| The superseded originals | [`archive/`](archive/) |
