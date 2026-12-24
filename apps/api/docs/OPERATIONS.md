# HTTP API — operations

Operational material for `apps/api`, split from the API contract on 2026-12-16. The normative
HTTP contract (paths, request/response shapes, compatibility, vocabulary and errors) lives in
[CONTRACT.md](CONTRACT.md).

## Running it

```
npm run start:api        # node apps/api/src/server.js
npm run test:api         # DB-free (fastify.inject + stubs)
npm run test:api:db      # end-to-end against TEST_DATABASE_URL
npm run check:contract   # exactly one versioned contract, no copies
node scripts/check-openapi-compatibility.js --base=origin/master   # ADDITIVE passes, unapproved BREAKING fails
```


### Environment variables (see `apps/api/.env.example` for the full list)

| Variable | Purpose |
|---|---|
| `PORT`, `HOST` | Listener. Defaults `3000` / `0.0.0.0`. |
| `ALLOWED_ORIGINS` | Comma-separated CORS allow-list. **Empty means CORS is disabled entirely** — no `Access-Control-Allow-Origin` header is sent. |
| `TRUST_PROXY` | Trusted proxy address/CIDR list that makes `request.ip` the client instead of the proxy, comma-separated. **Empty (the default) ignores `X-Forwarded-For` entirely**; a hop count or `true` is REFUSED at startup — see *Per-IP limits behind a proxy*. |
| `WEB_PROXY_SECRET` | Shared secret for the same-origin web proxy. The proxy supplies `X-Client-IP` from one valid `CF-Connecting-IP` (assuming public requests reach the web service through Render's Cloudflare edge; private-network requests bypass Cloudflare and can supply this header themselves; verify that trust boundary on the deployed service before setting this secret) and never falls back to `X-Forwarded-For` or `True-Client-IP`. When set, a matching `X-Web-Proxy-Secret` header (constant-time check) lets the limiter key on the validated `X-Client-IP`; otherwise it falls back to `request.ip`. The secret is server-side and never logged. |
| `LOG_LEVEL`, `LOG_PRETTY` | pino level; `LOG_PRETTY=1` uses `pino-pretty` (a devDependency, feature-detected — production installs log JSON). |
| `ENGINE_VERSION` | The value reported as `served_by.engine_version` and, since Decision 46, PERSISTED per result row as the pass's `engine_version` — the API hands it to the engine, so a stored build names the deploy that produced it. Intended to be the git short SHA; defaults to `dev`. |
| `DATABASE_URL` | The pool target when `API_ALLOW_SHARED=1` — the deployed shape, and the only variable the pool reads in it. |
| `TEST_DATABASE_URL` | The pool target when `API_ALLOW_SHARED` is not `1` — the local/TEST shape. The guard then compares its hostname with `DATABASE_URL`'s and refuses equal hosts. UNUSED in the deployed shape, where it must be unset. |
| `API_ALLOW_SHARED` | Must be exactly `1` to target `DATABASE_URL`. |
| `SCORING_MODEL_PIN` | The ONE scoring model this deployment serves, as `name@version`. **Unset (the default) keeps the pre-existing rule: the newest ACTIVE row** — which is how a seed apply changed what the since-retired demo origin served with no deploy (OG-54). Set, it is a SELECTOR among ACTIVE rows only, the same grammar as `scripts/lib/model-pin.js` (Decision 39): a malformed value fails at STARTUP, and a pin matching no active row — or more than one — answers `503 SCORING_MODEL_UNAVAILABLE` instead of serving a different model. |

### Database target (write safety)

Every POST writes Layer 4 rows, so the API is write-capable by construction.
It therefore:

1. starts against the **isolated TEST branch** (`TEST_DATABASE_URL`), and
2. **refuses to start at all** otherwise — `resolveTestDbUrl` in
   `packages/database-guard/src/index.js` is reused, not re-implemented, so
   "`TEST_DATABASE_URL` must not target the shared database" has one owner.

Reaching the shared dev database requires an explicit `API_ALLOW_SHARED=1`.
Nothing in CI sets it. The guard's error messages never contain a URL, a host,
or a credential.

**Both deployed environments use the `API_ALLOW_SHARED=1` shape** (Platform P3 Sprint 3): production
points `DATABASE_URL` at the EU project, staging points it at the TEST branch, `TEST_DATABASE_URL` is
unset on both, and the two never share a database. Staging is deliberately NOT run with
`API_ALLOW_SHARED=0` — that value routes the pool through `TEST_DATABASE_URL` and demotes
`DATABASE_URL` to a baseline, the inversion `docs/RECIPES/deploy-eu-colocation.md` §1 warns about.

**A frontend-development target is a separate branch, not the TEST branch (decided 2026-10-18).**
Every distinct POST writes rows, and `npm run eval:scenarios` refuses to run while any unmarked
`recommendation_query` row exists - so frontend traffic on the TEST branch takes the golden harness
down. The decision is a dedicated Neon branch (`frontend-dev`, branched from `test` at ledger 22)
plus a gitignored `.env.frontend-dev` whose `TEST_DATABASE_URL` names it while `DATABASE_URL` stays
the main branch; the guard passes because the hosts differ, and a reset of that branch is the whole
cleanup. Start it with `set -a; . ./.env.frontend-dev; set +a; node apps/api/src/server.js`.
**Values in that file MUST be single-quoted**: the connection strings carry `&`, and an unquoted
`&` in a sourced file backgrounds the assignment and leaves the variable UNSET, which silently
points the API at the main branch instead (measured 2026-10-18).

### Docker

The build context is the **repository root** (RFC §13.4). Since step 6b the API
reaches the engine through the recommendation packages
(`@morocco-pc/recommendation-runtime/{orchestrator,loaders}` and
`@morocco-pc/recommendation-core/...`) and the guard through
`@morocco-pc/database-guard` — all `file:` dependencies of the API's own
`package.json`. The image is the two-stage build: the deps stage copies the four
manifests and runs `cd apps/api && npm ci --omit=dev`; the final stage copies
`apps/api/src` plus the three package `src/` trees. No root manifest, root
`node_modules` or `test/` tree is part of the image (tests are not runtime).

```
docker build -f apps/api/Dockerfile -t morocco-pc-api .
```

The image runs `node:22-alpine`, installs with `npm ci --omit=dev` from
`apps/api/package-lock.json`, and runs as the unprivileged `node` user;
`cd apps/api && npm ci && npm test` is gated separately by the `api-standalone` CI
job.

## Production mode (designed 2026-10-07; role applied to shared 2026-10-19, to EU 2026-10-23)

The beta runs against the TEST branch. The EU project (`morocco-pc-eu`) is the production
DATABASE as of 2026-10-23; the shared Neon project is the dev database. Pointing the API at
either is a production decision (`API_ALLOW_SHARED=1` + `DATABASE_URL`), and the facts below
govern it.

**APPLIED 2026-10-19.** The role, its 20-grant block and its self-check ran on the shared
database from restore point `br-ancient-cake-axh57vpj` (HEAD `3f0c166`, audit target
`db:54ff6ea3f6e6`): 8 statements, self-check 20/20. **UPDATED 2026-10-31:** the block below now carries 21 grants, not 20 - migration 023 added `recommendation_swap`, and `GRANT INSERT ON recommendation_swap` was applied from restore points `br-silent-cake-ax5q21at` (shared) and `br-bitter-sky-b96jh91p` (EU) on 2026-10-29, self-check 21/21 on each. A re-provisioned role that answers 20 is one grant short. `node scripts/smoke-api-role.js
--confirm-shared` then ran the API itself as `morocco_pc_api` - health `db:"ok"`, POST
`201` with 1 build in 52 statements, no `42501`, and all six Layer 4 tables back at 0.
The EU production database got the same treatment on 2026-10-23 (restore point
`br-late-rice-b906upai`, audit target `db:2d66f26d7ddc`, 20/20 self-check, then the same smoke
test green as the role), and a CORRECTION (2026-10-31, superseded 2026-11-06): the deploy that existed then ran on Render against the SHARED database, not EU — `https://morocco-pc.onrender.com`, a Free demo origin (`deploy-free-host.md` 5.1) that spun down after 15 idle minutes and was never the launch path. It ran on the owner's credentials, because `check-deployed-role.js --target=env:DATABASE_URL` measured **FAIL** against it on 2026-10-29 (1 of 1 session as `neondb_owner`), which is OG-54 item 1. It was suspended on 2026-11-06 (R-05), and `morocco-pc-api-eu` is now the only deployed host.
The EU app's `DATABASE_URL` secret must carry the ROLE's connection string rather than the
owner's - that rotation is an owner step (OG-54), not something the apply did; it is what the EU
service runs on today.

### The database role

The API must not connect as the project owner. The engine's commit path issues
INSERTs into the seven Layer 4 tables and exactly ONE DELETE — verified from
`packages/recommendation-runtime/src/orchestrator/commit.js` and
`packages/recommendation-runtime/src/persistence/persist-rejections.js`: Decision 31's
replace-idempotence clears this query's `build_rejection` rows before
re-inserting. The production role is therefore:

```sql
CREATE ROLE morocco_pc_api LOGIN PASSWORD '<from the secret store>';
GRANT USAGE ON SCHEMA public TO morocco_pc_api;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO morocco_pc_api;
GRANT INSERT ON recommendation_profile, recommendation_query, build_candidate,
  build_component, recommendation_result, build_rejection, recommendation_swap
  TO morocco_pc_api;
GRANT DELETE ON build_rejection TO morocco_pc_api;
-- Decision 46: the pass-facts writer UPDATEs exactly three columns. Granted PER
-- COLUMN, never per table, so the table-level UPDATE answers stay 'f' (see the
-- self-check below) and the role cannot rewrite a row it merely inserted.
GRANT UPDATE (budget_floor) ON recommendation_query TO morocco_pc_api;
GRANT UPDATE (engine_version, strategy_key) ON recommendation_result TO morocco_pc_api;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO morocco_pc_api;
```

Catalog tables (Layers 1–3, `store_offer` included) and `scoring_model` are
read-only for this role, and there is no sequence to grant (every id is an
app-generated UUID). The write path contains exactly THREE UPDATEs — the
pass-facts writer (Decision 46, `persistence/persist-pass-facts.js`) — and they
are granted per column so the "no row-wide UPDATE" invariant stays provable
rather than merely intended. A `check_function_bodies` lock-down was considered
and dropped: the API issues no functions, so the setting guards nothing here.

Self-check (run after applying; every expected value is in the comment):

```sql
SELECT current_database();
SELECT rolname, rolsuper, rolcreatedb, rolcreaterole FROM pg_roles
  WHERE rolname = 'morocco_pc_api';                        -- rolsuper = f
SELECT tableowner FROM pg_tables
  WHERE tablename IN ('product','store_offer','build_candidate'); -- not morocco_pc_api
SELECT has_schema_privilege('morocco_pc_api','public','CREATE');            -- f
SELECT has_table_privilege('morocco_pc_api','product','INSERT'),            -- f
       has_table_privilege('morocco_pc_api','product','UPDATE'),            -- f
       has_table_privilege('morocco_pc_api','product','DELETE'),            -- f
       has_table_privilege('morocco_pc_api','store_offer','INSERT'),        -- f
       has_table_privilege('morocco_pc_api','store_offer','DELETE'),        -- f
       has_table_privilege('morocco_pc_api','product','SELECT');            -- t
SELECT has_table_privilege('morocco_pc_api','build_candidate','INSERT'),    -- t
       has_table_privilege('morocco_pc_api','recommendation_query','INSERT'),  -- t
       has_table_privilege('morocco_pc_api','recommendation_swap','INSERT'),   -- t
       has_table_privilege('morocco_pc_api','build_component','DELETE'),    -- f
       has_table_privilege('morocco_pc_api','build_rejection','DELETE');    -- t
-- Decision 46: no ROW-WIDE update, but exactly three COLUMN-scoped ones.
SELECT has_table_privilege('morocco_pc_api','recommendation_query','UPDATE'),   -- f
       has_table_privilege('morocco_pc_api','recommendation_result','UPDATE');  -- f
SELECT has_column_privilege('morocco_pc_api','recommendation_query','budget_floor','UPDATE'),     -- t
       has_column_privilege('morocco_pc_api','recommendation_result','engine_version','UPDATE'),  -- t
       has_column_privilege('morocco_pc_api','recommendation_result','strategy_key','UPDATE');    -- t
```

**The apply and the smoke test are scripts, and the procedure is a recipe (2026-10-17).** The
rehearsal proved the block; applying it is now scripted rather than transcribed.
`node scripts/apply-api-role.js` REFUSES (exit 1, nothing written) without
`--restore-point=<id>` matching `^[A-Za-z0-9_-]{8,}$` — the predicate `run-migrations.js`
enforces — refuses an existing role instead of recreating it, takes the password from
`API_ROLE_PASSWORD` or `--password-file` and never from argv, prints the `db:<12 hex>` audit
digest beside the plan with the password redacted, and after the grants runs the self-check
above and compares all 21 answers to a fixture: a missing, unexpected or NULL answer is a
FAILURE and a red self-check ROLLS THE ROLE BACK. `node scripts/smoke-api-role.js
--confirm-shared` then runs the API itself as the role — its own shared-pool path, health on
the BODY, one real POST asserting `reused === false` and at least one committed build (zero
builds is reported INCONCLUSIVE, because the build-table INSERT grants would then never be
exercised), no `42501` on the pool, and the six Layer 4 counts asserted back to their pre-run
values with a failed cleanup failing the run. Both scripts are pinned DB-free by
`npm run test:scripts`.

**TEST-branch rehearsal plan** (proves the commit path runs under the role
before any shared apply):

1. Apply the same `CREATE ROLE` / `GRANT` script on the TEST branch
   (branch-first; the branch is disposable).
2. Connect a rehearsal run as `morocco_pc_api` and drive the full POST path
   (`selectActiveScoringModel` → `createRecommendationQuery` →
   `engine.runFullRun` → `readRecommendationResult`) — a role-parameterized run
   of `scripts/measure-api-pass-phases.js`. Success = the whole flow completes
   with no `42501` (insufficient privilege) and residue 0.
3. Run the self-check on the branch and assert every expected value.

**REHEARSAL RAN 2026-10-17 — Steps 1–4 of P3 Sprint 2, GREEN on the TEST branch.**
`node scripts/rehearse-api-role.js` performs the three steps above in one run: it refuses to
start if the role exists, applies the `CREATE ROLE` / `GRANT` block verbatim as the database
owner, opens a SECOND connection authenticated as `morocco_pc_api`, drives the API's POST write
path on it, asserts the self-check against a hard-coded fixture, proves the negative, then
removes both the role and the rows the pass wrote. Its pure half — the 21-answer table, the
grant script and the self-check SQL — is unit-tested by
`scripts/lib/api-role.test.js` (11 DB-free tests) and its own CLI and cleanup policy by
`scripts/lib/rehearse-api-role-cli.test.js` (9), all in `npm run test:scripts`. It calls
the four POST steps on the API's own modules (`repository` + `engine`) rather than
parameterizing `measure-api-pass-phases.js`, because that harness pins a scoring model and
writes timing rows and neither is something a privilege rehearsal should vary.

Target: endpoint `ep-dry-mountain-ax6b5wu6` (DIRECT host), database `neondb`. Recorded from two
consecutive runs whose hard assertions were **identical** (25 builds, 61 statements as the role,
21/21 answers, same residue, same negative proof).

| # | Privilege answer | Expected | Actual |
|---|---|---|---|
| 1 | `has_schema_privilege('morocco_pc_api','public','CREATE')` | `f` | `f` |
| 2 | `has_table_privilege('morocco_pc_api','product','INSERT')` | `f` | `f` |
| 3 | `has_table_privilege('morocco_pc_api','product','UPDATE')` | `f` | `f` |
| 4 | `has_table_privilege('morocco_pc_api','product','DELETE')` | `f` | `f` |
| 5 | `has_table_privilege('morocco_pc_api','product','SELECT')` | `t` | `t` |
| 6 | `has_table_privilege('morocco_pc_api','store_offer','INSERT')` | `f` | `f` |
| 7 | `has_table_privilege('morocco_pc_api','store_offer','DELETE')` | `f` | `f` |
| 8 | `has_table_privilege('morocco_pc_api','recommendation_profile','INSERT')` | `t` | `t` |
| 9 | `has_table_privilege('morocco_pc_api','recommendation_query','INSERT')` | `t` | `t` |
| 10 | `has_table_privilege('morocco_pc_api','build_candidate','INSERT')` | `t` | `t` |
| 11 | `has_table_privilege('morocco_pc_api','build_component','INSERT')` | `t` | `t` |
| 12 | `has_table_privilege('morocco_pc_api','recommendation_result','INSERT')` | `t` | `t` |
| 13 | `has_table_privilege('morocco_pc_api','build_rejection','INSERT')` | `t` | `t` |
| 14 | `has_table_privilege('morocco_pc_api','build_component','DELETE')` | `f` | `f` |
| 15 | `has_table_privilege('morocco_pc_api','build_rejection','DELETE')` | `t` | `t` |
| 16 | `has_table_privilege('morocco_pc_api','recommendation_query','UPDATE')` | `f` | `f` |
| 17 | `has_table_privilege('morocco_pc_api','recommendation_result','UPDATE')` | `f` | `f` |
| 18 | `has_column_privilege('morocco_pc_api','recommendation_query','budget_floor','UPDATE')` | `t` | `t` |
| 19 | `has_column_privilege('morocco_pc_api','recommendation_result','engine_version','UPDATE')` | `t` | `t` |
| 20 | `has_column_privilege('morocco_pc_api','recommendation_result','strategy_key','UPDATE')` | `t` | `t` |

20 answered / 20 matched, none missing, none mismatched, none unexpected — the four INSERT
probes beyond the two the self-check above already carried (rows 8, 11, 12, 13) are included
because the grant script lists all six targets in one statement and only asserting two of them
would leave four unmeasured.

- **Grants applied:** 8 statements, as the owner (`rolcreatedb` `t`, `rolcreaterole` `t`). The
  role itself: `rolsuper` `f`, `rolcreatedb` `f`, `rolcreaterole` `f`, `rolcanlogin` `t`,
  `rolbypassrls` `f`; `product`, `store_offer` and `build_candidate` all remain owned by
  `neondb_owner`. The rehearsal also refuses to start if the role exists, so it can never
  mutate a role someone else created.
- **The whole POST path ran AS `morocco_pc_api`** — the second connection reports
  `current_user = session_user = morocco_pc_api`. Model select → catalog version → the
  profile+query insert → the engine's full run → read-back: 58 statements, 61 in the whole
  session, and **zero of them failed `42501`**. The pass produced **25 builds**, recorded the
  budget floor and the catalog version, and read back 8 rows. The model is the API's own
  selection (the active row): **`launch-v2@1.0.0`**.
- **The negative proof (Step 4).** `UPDATE recommendation_result SET rank = rank WHERE
  recommendation_query_id = $1::uuid` → **`42501 permission denied for table
  recommendation_result`**, while `UPDATE recommendation_query SET budget_floor = budget_floor
  WHERE id = $1::uuid` and `UPDATE recommendation_result SET engine_version = engine_version,
  strategy_key = strategy_key WHERE recommendation_query_id = $1::uuid` **both succeeded**
  (row_count 1 each). A privilege test that only walks the allowed paths cannot tell a
  correctly-scoped role from an over-granted one; this one can, in both directions.
- **Cleanup.** The pass's own rows were deleted in FK order (2 `build_rejection`, 1
  `recommendation_result`, 8 `build_component`, 1 `build_candidate`, 1 `recommendation_query`,
  1 `recommendation_profile`), and all six Layer 4 tables read back their pre-run counts
  (0/0/0/0/0/0). The role is **gone**: verified from separate connections after the run —
  `pg_roles` lists neither `morocco_pc_api` on the branch nor on the shared instance, and the
  shared database's Layer 4 tables are still 0 queries / 0 profiles, so the rehearsal wrote
  nothing anywhere but the branch.

**Removing the role later needs a REVOKE sweep, not a bare `DROP ROLE`** (measured 2026-10-17;
the full lesson is in `DEVELOPMENT_NOTES.md`). While the role holds the grants, `DROP ROLE
morocco_pc_api` fails **`2BP01`** — "cannot be dropped because some objects depend on it", one
`pg_shdepend` row per granted object, 44 of them on this catalog — and `DROP OWNED BY
morocco_pc_api` is refused **`42501`** `permission denied to drop objects`, because `DROP OWNED`
requires MEMBERSHIP in the named role and the owner is not a member of a role it just created.
The order that works: `REVOKE ALL ON ALL TABLES IN SCHEMA public` → `REVOKE ALL ON ALL
SEQUENCES IN SCHEMA public` → `REVOKE ALL ON SCHEMA public` → `ALTER DEFAULT PRIVILEGES IN
SCHEMA public REVOKE ALL ON TABLES` → `DROP ROLE` (dependency rows 44 → 0, drop OK). Note also
that a Neon role is project-wide, not branch-scoped: the branch guard protects the CONNECTION,
so "TEST branch only" is a claim about where the script connects and where the rows land, not
about the role's visibility.

### Region (facts only)

- The Neon project hosting the shared `DATABASE_URL` is in **us-east-2**
  (verified from the endpoint hostname, 2026-10-07).
- A Neon project's region **cannot be changed in place**.
- Moving regions means **creating a new project in the target region and
  loading the data into it** — never a restore over the shared dev database.

### Latency (measured 2026-10-07)

`scripts/measure-api-pass-phases.js` wraps `client.query` and the engine's
namespace seams (no engine edit) and measures ONE API-shaped pass on the TEST
branch (GAMING / 20000 MAD): **75 statements, 10 670 ms of statement time in a
12 114 ms wall, ≈142 ms per round trip**. By phase (statements / statement ms):

| Phase | stmts | ms | Phase | stmts | ms |
|---|---|---|---|---|---|
| `engine.commit` | 37 | 4 906 | `engine.select_offer_prices` | 1 | 278 |
| `engine.load_filtering_context` | 14 | 1 886 | `engine.load_assessments` | 1 | 274 |
| `engine.load_candidates` | 9 | 1 235 | `api.read_back` | 2 | 282 |
| `api.profile_query_insert` | 4 | 697 | `engine.snapshot` (tx open/close) | 2 | 278 |
| `api.model_select` | 1 | 205 | pure stages (filter, retention, assembly, rank, explain…) | 0 | ~19 |
| `engine.pass` (timestamp) | 1 | 143 | `engine.load_query` + `load_scoring_model` | 2 | 281 |

The cost is per-statement latency to the remote Neon instance multiplied by a
sequential pipeline — consistent with Decision 36's load verdict. The overlaps
in the report are only parent→child nesting (`engine.snapshot` → `engine.pass`
→ loaders); no sibling phases overlap. Any batching or parallelising of the
engine's reads is ENGINE work (Decision 17's stage order is pinned by tests)
and must not be smuggled into the API.

The harness PINS the model it measures (`--model=<name@version>`, else
`SCORING_MODEL_PIN`, else `seed-minimal-v1@1.0.0`) and fails closed on an
inactive pin, because the engine loads its model from
`recommendation_query.scoring_model_id`: without a pin, a number is not
attributable to a model at all. When no pin is set, this harness uses
`seed-minimal-v1@1.0.0`, while an API deployment with no pin serves the newest
ACTIVE row (Decision 62); a harness run without an explicit pin can therefore
measure a different model than the API serves. Pass `--model=` (or set
`SCORING_MODEL_PIN`) to compare against the served model. The harness prints
no warning when it falls back to its default pin (R-45). Two consequences to keep straight. The table
above was measured 2026-10-07, when `seed-minimal-v1` was the only model in
existence (`launch-v2` was created 2026-10-15), so those are v1 figures. And a
run pinned to `launch-v2@1.0.0` on 2026-10-15 measured 57 statements in a
9 588 ms wall, with `engine.commit` at 19 statements / 2 607 ms — against the
v1-era 75 / 12 114 / 37 / 4 906. That gap is the MODEL and the code both having
changed; it is not a speed-up, and two runs pinned differently are not
comparable. On today's TEST branch only `launch-v2@1.0.0` can be measured:
`seed-minimal-v1` is inactive there, and a pin selects among active models
instead of activating one.


## Logging and the OpenAPI document

Structured JSON via pino, with a request id on every line. **Request bodies and
database URLs are never logged.** `ENGINE_VERSION` identifies the deploy.

`GET /v1/docs/json` serves the OpenAPI 3.0 document. Note the path: the
`exposeRoute` option was removed from `@fastify/swagger` v9 and the UI route
belongs to `@fastify/swagger-ui`, which is not a dependency here — so the
document is served by a two-line route of our own at `/v1/docs/json`.

**The document is a GATE, not a description.** `apps/api/test/unit/openapi-coverage.test.js`
enumerates every route Fastify actually registered, exempts only HEAD (synthesized
for every GET), the CORS preflight wildcard and `/v1/docs/json` itself, and fails
when any other route has no matching `paths` entry, no JSON response schema, or
omits its `429`/`500` response. The exemption list is asserted to match real
routes, so it cannot go stale. The snapshot pins the bytes; this gate pins
completeness. Adding a route without documenting it is now a red suite. The
`GET /v1/docs/json` exemption is stated with its reason at
`apps/api/test/unit/openapi-coverage.test.js:59` (the `exemptionReason` branch,
lines 59-61): the route "serves the OpenAPI document itself, which is hidden
from its own spec" — the document cannot list itself. R-39
(`docs/OPEN_POINTS.md`) tracks the owner decision on publishing the path; the
exemption is the mechanically asserted interim state.

## Observability

Error capture is OPTIONAL and DSN-gated. With no `SENTRY_DSN` the API behaves
exactly as it did before the integration existed: no client, no transport, no
outbound socket, and `@sentry/node` is never imported. With a DSN set:

- **Captured:** unexpected failures only - the path that answers the generic
  `500 INTERNAL_ERROR` - tagged with the same `request_id` the client is given,
  so a report maps to a response.
- **Never captured:** `422` validation failures, `413` payloads, `429` rate
  limits, `404` misses and the mapped `503 SCORING_MODEL_UNAVAILABLE`. Those are
  responses, not incidents.
- **Never sent:** request bodies, query strings, headers and cookies. `beforeSend`
  deletes the whole `request` object before an event leaves the process,
  `sendDefaultPii` is off and tracing is off (`tracesSampleRate: 0`).

`SENTRY_ENVIRONMENT` and `SENTRY_RELEASE` are optional; `release` falls back to
`ENGINE_VERSION`, which every deploy already sets. A failing sink is logged at
`warn` and never changes the response a client receives.

**Not yet proven end to end.** The capture path is unit-tested, but no event has
been delivered to a real project: P3 Sprint 4 Step 3 needs a deployed origin and
a DSN. The uptime check must assert the health BODY (`db == "ok"`), not the
status code, because `/v1/health` answers `200` with `db: "down"` (Step 4, open).

## Testing

| Suite | Command | Needs a DB | Runs in |
|---|---|---|---|
| Unit / contract | `npm run test:api` | no | push, pull_request, workflow_dispatch |
| End-to-end | `npm run test:api:db` | `TEST_DATABASE_URL` | schedule + workflow_dispatch |

`test:api:db` runs through a launcher that **fails fast, never skips** when
`TEST_DATABASE_URL` is missing or targets the shared database, and treats **zero
executed tests as failure** — a skipped suite must not read as coverage. The
end-to-end suite asserts zero residue after every run, deleting in dependency
order (`build_rejection` → `recommendation_result` → `build_component` →
`build_candidate` → `recommendation_query` → `recommendation_profile`; the
profile id is captured before the query is deleted).

## Known limitations

- **`test:api:db` is VERIFIED in CI since 2026-10-19**, on both a dispatched run and a push:
  run 39120485573 answered `9 passed / 0 failed` on a GitHub runner, and dispatch run 39207745723
  on `master` completed with every `recurring-gates` step PASS. What remains OPEN is the opposite
  direction: no CI run exercises a DEPLOYED origin — but the EU host has been exercised BY HAND on 2026-11-02
  (`https://morocco-pc-api-eu.onrender.com`, `engine_version: "d2de4fb"`, then pinned to `launch-v2@2.4.0`,
  one committed pass). That is dated evidence: `render.yaml` now intends `launch-v2@2.5.0` (seed 029), and
  what the service runs today, its deployed pin, the EU `scoring_model` rows and the EU ledger are **not
  verifiable from the repo — owner to verify** (`CONTEXT.md` §3). The demo origin that used to be
  exercised alongside it was suspended on 2026-11-06 (R-05). CI still proves neither: it holds no host
  credential.
- **CI pins Node 22 with no matrix.** The API suites were verified locally on
  Node 22 and on the default Node 24; only 22 runs in CI.
- **No pagination on `builds`.** The engine persists at most
  `TOP_N_PERSISTED` builds, so the list is bounded by construction.
- **No 202/polling path.** A POST is synchronous; measure before adding
  asynchronous job handling.
- **`resolution`/`priority` are read but change no score, and on today's catalog they rarely change the answer** (see *What each input changes* in [CONTRACT.md](CONTRACT.md)). `input_effects` reports the per-pass truth, so a client never has to guess; the measured emptiness is a property of the catalog (one or two distinct (CPU, GPU) pairs), not of an unread field.
- **The identity columns are NULLABLE by design, so a catalogue seed can still omit them.**
  `components[].name` is `COALESCE(product.display_name, product.name)` and `components[].slug`
  is `product.slug`. All three databases are at migration 023 since 2026-10-29, but an optional
  column can still be omitted at INSERT: measured 2026-11-02, `scripts/check-catalog-identity.js`
  answered PASS on shared (113 of 113) and EU (100 of 100) on 2026-11-02 after seed 028, so every
  ACTIVE product carries both columns and no component is served with
  `slug: null`; the gate still runs nightly rather than on push, which is R-21 in
  `docs/OPEN_POINTS.md`. The column stays nullable by design (migration 020's own decision).
- **`strategy_key` / `engine_version` are recorded and served; no client reads them back yet.**
  Both items this bullet used to owe are CLOSED: OG-45 (persistence, C-39) and OG-46 (the A10
  golden assertion, C-42 - declared and approved over S03/S10/S11/S18/S19 and judged per model
  pin). What remains is only that nothing consumes the two fields (R-18 and R-22 in
  `docs/OPEN_POINTS.md`).
- **A zero-build pass is deploy-blind in the reuse key.** `engine_version` is recorded on `recommendation_result` rows (Decision 46), and a pass that assembled nothing has none, so the key can only require that *no* result row contradicts the answering deploy. A committed zero-build pass therefore survives a redeploy in the key. Its `budget_floor` is catalog-derived and the catalog IS in the key, so the exposure is narrow; the fix, when it matters, is to record the engine version on the query row too.
- **Two identical POSTs in flight at once can both run a pass.** The lookup is a read, not a lock, so the second request may not see the first's row yet. The suites are sequential and the sprint's DoD is about repeated (not concurrent) requests; a unique index on the key plus a retry would close it.
- **A failed catalog digest degrades to `catalog_version: null` and disables reuse.** The digest is one read over the catalog tables; if it cannot be computed the pass still runs (a cache key must not break the product), the row records NULL, and no later request can match it — the safe direction, never a stale hit. Reuse is off until the digest works again, and the failure is logged at `warn`.
- **The dedupe lookup has no index yet.** It filters seven columns on `recommendation_query` and takes `LIMIT 1`; the table holds zero rows and grows only with DISTINCT requests, so a sequential scan is correct today. Add an index when there is a measured slow lookup and a plan to justify its shape.
