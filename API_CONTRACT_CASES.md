# API Contract Cases

This branch adds boundary contract tests for the morocco-pc Fastify API without changing
application code, scoring, ranking or migrations.

- Test suite: `apps/api/test/db/contract.db.test.js`
- Deterministic fixture database: `apps/api/test/helpers/contract-fixture.js`
- Published contract: `contract/openapi-1.14.0.json` and `apps/api/docs/CONTRACT.md`
- Schemas and route behavior: `apps/api/src/contracts/*.js`, `apps/api/src/routes/*.js`,
  `apps/api/src/app.js`, `apps/api/src/cache.js`

## Isolation and repeatability

The suite provisions a throwaway PostgreSQL database (`morocco_contract_<ts>_<pid>_<rand>`)
from the complete migration ledger (`database/migrations/001`-`023`) plus
`database/seeds/001_minimal_builds.sql`, then applies one frozen fixture set:

- 15 seed products given deterministic slugs, display names, image URLs and offers.
- Three edge CPU products: `test-bare-cpu` (no offer), `test-out-of-stock-cpu`
  (1000 MAD offer, `OUT_OF_STOCK`) and `test-discontinued-cpu` (`DISCONTINUED`), plus
  `test-uncategorized` with no canonical spec row.
- Deterministic price history moments for the Ryzen 5 7500F, MSI PRO B650M-P, RTX 4060
  variants and the out-of-stock CPU.
- Cheapest buildable configuration is 9900 MAD; budget floor is 6700 MAD; cheapest floor
  excludes GPU (`cheapest_by_role.CPU = 1800`, `GPU = 3200`, etc.).

Every test app is built fresh with `fastify.inject`. Tests track created recommendation ids
and delete their Layer 4 rows (preset, swap, result, component, candidate, query, profile)
in `finally`; a final suite test asserts all Layer 4 and preset tables are empty. The file
also creates and drops its own database, so it is order-independent and does not depend on
shared TEST data.

## Common API boundary cases

| # | Case | Expected | Source |
|---|---|---|---|
| G1 | Error envelope for app errors | `{ error, message }`; `details` optional per-field validation; `request_id` on 429/500; no stack, SQL, filesystem path or relation name | `docs/api/CONTRACT.md` §Errors; `apps/api/src/contracts/errors.js`; `apps/api/src/app.js` error handler |
| G2 | Unexpected server failure | 500 `INTERNAL_ERROR`, generic message and `request_id`; original error captured once with same request id; secret message never echoed | `apps/api/src/app.js:356-406`; `docs/api/CONTRACT.md` §Errors / §Observability |
| G3 | Body over 10 KB | 413 `PAYLOAD_TOO_LARGE` in app envelope | `apps/api/src/app.js:52-53,364-369`; `docs/api/CONTRACT.md` §Endpoints |
| G4 | Rate limit (GET, 120/min; `/v1/docs/json` has its own 120/min limit) | First 120 requests succeed; 121st is 429 `RATE_LIMITED` with `request_id` and numeric `Retry-After` header | `apps/api/src/app.js:20-22`; `apps/api/src/routes/docs.js`; `docs/api/CONTRACT.md` §The 429 contract |
| G5 | Unknown routes / malformed route shapes | 404 `NOT_FOUND` in app envelope, no default Fastify `statusCode` field | `docs/api/CONTRACT.md` §Errors; BUG-2 pins current defect |
| G6 | Invalid JSON / empty JSON / absent or unsupported content type | 400 or 415 client error in app envelope, never 500 | `docs/api/CONTRACT.md` §Errors; BUG-1/BUG-3 pin current defects |
| G7 | Path parameters longer than Fastify default limit | Schema-defined behavior (404 for a 101-character slug, 422 for >200-character slug, 404 for long id), in app envelope | `apps/api/src/contracts/catalog.js:140-142`; `apps/api/src/contracts/recommendations.js:200-202`; BUG-4 pins current defect |
| G8 | Internal leakage guard on every error assertion | Bodies contain no SQL keywords (case-insensitive), stack frames, `node_modules`, `.js:<line>`, `/srv/`, `/data/`, `/tmp/` or `relation "`; a unit test proves lowercase SQL and path/stack leakage are rejected | `docs/api/CONTRACT.md` §Errors; `assertNoInternalLeak` in test file |

## GET /v1/health

| # | Case | Expected | Source |
|---|---|---|---|
| H1 | Database reachable | 200 `{ status: "ok", db: "ok", engine_version }` exactly | `apps/api/src/routes/health.js`; `contracts/health.js`; `CONTRACT.md` §Endpoints |
| H2 | Database ping throws (secret in error) | Still 200 `{ status: "ok", db: "down", engine_version }`, no error detail leaked | `apps/api/src/routes/health.js:4-10,30-35`; `apps/api/src/db.js` ping contract |
| H3 | Request 121 in one minute | 429 `RATE_LIMITED` with `request_id` and `Retry-After` | `routes/health.js:16-27`; `CONTRACT.md` §The 429 contract |

## GET /v1/meta/options

| # | Case | Expected | Source |
|---|---|---|---|
| M1 | Active model with vocabulary | 200 with `use_cases` GAMING/Jeux vidéo and WORKSTATION/Travail professionnel, `currencies` MAD, `resolutions` 1080p/1440p/2160p, `priorities` 1-5, `inputs_applied` `["use_case","priority"]`; every option has `{label,value}` | `routes/meta.js`; `contracts/meta.js`; `CONTRACT.md` §Option vocabulary |
| M2 | No active scoring model | 503 `SCORING_MODEL_UNAVAILABLE` (not an empty 200) | `routes/meta.js:25-38,49-52`; `CONTRACT.md` §Option vocabulary |
| M3 | Active model with null/empty vocabulary | 503 `SCORING_MODEL_UNAVAILABLE`; health and catalog still answer 200 | `routes/meta.js:56-59`; `CONTRACT.md` §Option vocabulary |

## GET /v1/docs/json

| # | Case | Expected | Source |
|---|---|---|---|
| D1 | OpenAPI document request | 200 JSON; `openapi: 3.0.3`, `info.version: 1.14.0`, title `morocco-pc API`; exactly the ten documented API paths; `/v1/docs/json` is hidden; documented methods declare their 200/201/404/409/422/429/500/503 responses | `routes/docs.js`; `contract/openapi-1.14.0.json`; `CONTRACT.md` §Logging and the OpenAPI document |
| D2 | Request 121 in one minute | 429 `RATE_LIMITED` with `request_id` and numeric `Retry-After`; the route's own 120/min limit applies independently | `routes/docs.js` `DOCS_RATE_LIMIT`; `CONTRACT.md` §The 429 contract |

## POST /v1/recommendations

| # | Case | Expected | Source |
|---|---|---|---|
| R1 | Valid 20000 MAD GAMING request | 201 with exact recommendation, build, component, floor, disclaimer, `not_included`, `input_effects`, `served_by`, digest `catalog_version` and `engine_version`; `reused: false`; floor `cheapest_total=6700`, `within_budget=true` | `routes/recommendations.js`; `contracts/recommendations.js`; `CONTRACT.md` §POST /v1/recommendations / §Response shape |
| R2 | Identical repeat request | 200 with `reused: true`, same id and builds/floor/catalog version; no second `recommendation_query` row | `routes/recommendations.js` dedupe path; `CONTRACT.md` §Request dedupe |
| R3 | Impossible budget (1 or 100 MAD) | 200 with `builds: []`, floor preserved with `within_budget: false`, `engine_version: null`, `reason: null`; GET returns identical payload | `routes/recommendations.js`; `CONTRACT.md` §POST /v1/recommendations status codes; Decision 17.2 |
| R4 | Budget just below cheapest build (9899) | 200 zero builds, floor `cheapest_total=6700`, `within_budget: true` | `routes/recommendations.js`; fixture cheapest build 9900 |
| R5 | Budget at cheapest build (9900) | 201 rank 1 build with `total_price: 9900`, `PASS`, 8 components, expected slugs/prices and GPU variant `SEED-RTX4060-DUAL-8G`, all `SEED_UNVERIFIED` | `routes/recommendations.js`; `packages/recommendation-core` ranking/assembly contract; fixture offers |
| R6 | Budget just above cheapest (9901) and max (1000000) | 201; build total <= budget (9900 at 9901); floor intact | `contracts/recommendations.js` budget bounds; `CONTRACT.md` §POST /v1/recommendations |
| R7 | All offers unavailable (`EMPTY_CANDIDATE_POOL`) | 200 with `builds: []`, `reason: "EMPTY_CANDIDATE_POOL"`, `budget_floor: null`, `engine_version: null`; GET returns empty builds, null floor/reason | `routes/recommendations.js`; `CONTRACT.md` §POST status codes |
| R8 | Missing fields, wrong JSON types, non-object JSON (`[]`, `null`, `123`, `true`, `"hello"`) | 422 `VALIDATION_ERROR` with field details; zero Layer 4 writes | `contracts/recommendations.js`; `app.js` validation error handler; `CONTRACT.md` §POST /v1/recommendations |
| R9 | Unknown vocabulary / out-of-range values: `use_case=OFFICE`, `currency` EUR/US/mad, `resolution=4320p`, priority 0/6/-1, budget 0/-1/1000001/1e12 | 422 `VALIDATION_ERROR` for the offending field; use_case detail names GAMING and WORKSTATION; zero writes | `contracts/recommendations.js`; `routes/recommendations.js` vocabulary check; `CONTRACT.md` §POST /v1/recommendations |
| R10 | Unknown extra body field | 422 on field `extra` | `app.js` `ajv.removeAdditional: false`; `CONTRACT.md` §POST /v1/recommendations |
| R11 | Payload over 10 KB | 413 `PAYLOAD_TOO_LARGE` | `app.js:52-53,364-369`; `CONTRACT.md` §Endpoints |
| R12 | No active model / null vocabulary | 503 `SCORING_MODEL_UNAVAILABLE` | `app.js:370-375`; `CONTRACT.md` status codes |
| R13 | Malformed JSON, empty JSON body, absent content type (header omitted), text/plain JSON | 400/415 app envelope | BUG-1 / BUG-3 todo tests |
| R14 | Unexpected server error | 500 `INTERNAL_ERROR`, sanitized, captured once | `app.js:390-405`; BUG-1 pins parser misclassification |

## GET /v1/recommendations/:id

| # | Case | Expected | Source |
|---|---|---|---|
| RG1 | Known persisted recommendation | 200 body deep-equals POST reply; repeated GET identical; zero-build pass returns 200 with `builds: []` and preserved floor | `routes/recommendations.js` GET path; `CONTRACT.md` §GET /v1/recommendations/:id / §POST and GET differ in no persisted field |
| RG2 | Unknown UUID | 404 `NOT_FOUND` app envelope | `routes/recommendations.js`; `CONTRACT.md` §GET /v1/recommendations/:id |
| RG3 | Non-UUID id (malformed) | 404 `NOT_FOUND`, no PostgreSQL error leaked | `routes/recommendations.js` UUID guard; `CONTRACT.md` §GET /v1/recommendations/:id |

## GET /v1/recommendations/:id/builds/:rank/swap-preview

| # | Case | Expected | Source |
|---|---|---|---|
| SP1 | Compatible SSD swap | 200 exact preview shape; no-store; compatibility PASS/UNKNOWN; price previous 800 / next 1500 / delta 700 / `SEED_UNVERIFIED` / `indicative`; budget budget 9900 / total 10600 / delta 700 / `within_budget: false`; no writes | `routes/recommendations.js` preview/presenter/arithmetic; `contracts/recommendations.js` `SwapPreviewResponseSchema`; `CONTRACT.md` §GET .../swap-preview |
| SP2 | Incompatible CPU swap | 200 with `compatibility.status: "FAIL"` and failing `cpu_motherboard` pair with reason string; price/budget arithmetic (1800 -> 2800, delta 1000, total 10900, over budget) | same |
| SP3 | Ineligible candidate without offer (`test-bare-cpu`) | 200 FAIL synthetic `eligibility` pair role CPU, `partner_role: null`, reason `NO_ELIGIBLE_OFFER`, evidence `[]`; next/delta/offer_class/price_status and total/delta/within_budget all null | `CONTRACT.md` §GET .../swap-preview; `SwapPreviewResponseSchema` nullable arithmetic |
| SP4 | Unknown/never-in-pool product | 200 eligibility FAIL reason `PRODUCT_NOT_CANDIDATE`; all derived arithmetic null | same |
| SP5 | GPU variant swap | 200 with FAIL `gpu_psu`/`gpu_case` pairs and price 3200 -> 4800 delta 1600 total 11500 over budget | `routes/recommendations.js` GPU variant requirement; `CONTRACT.md` §GET .../swap-preview |
| SP6 | Persisted build without GPU role | 200 PASS pairs `[]`; previous null, next 3200, delta null; budget total/delta/within_budget null | `SwapPreviewResponseSchema`; `CONTRACT.md` §GET .../swap-preview |
| SP7 | Unknown id, non-UUID id, unknown rank | 404 `NOT_FOUND` app envelope | `routes/recommendations.js`; `CONTRACT.md` §GET .../swap-preview status codes |
| SP8 | Invalid rank (`0`, `-1`, `1.5`, `abc`) | 422 `VALIDATION_ERROR` field `rank` | `routes/recommendations.js` rank validation; schema |
| SP9 | Bad/missing role, bad/missing/empty product_id, missing/bad GPU variant, non-GPU variant, extra query param | 422 `VALIDATION_ERROR` for exact field (`role`, `product_id`, `product_variant_id`, `extra`) | `SwapPreviewQuerySchema`; `routes/recommendations.js` |
| SP10 | Persisted CPU offer out of stock / all offers out of stock | 404 `BUILD_NOT_EVALUABLE`; message names CPU in first case; preview writes nothing | `routes/recommendations.js` preview evaluability mapping; `CONTRACT.md` §GET .../swap-preview |
| SP11 | Missing rank path segment (`/builds/swap-preview`) | 404 `NOT_FOUND` app envelope | BUG-2 todo test |
| SP12 | Path id longer than 100 chars | 404 `NOT_FOUND` app envelope | BUG-4 todo test |

## POST /v1/recommendations/:id/builds/:rank/swap

| # | Case | Expected | Source |
|---|---|---|---|
| SC1 | Compatible SSD swap commit | 201 no-store; preview shape plus `swapped: {role, committed_at, engine_version}`; price 800 -> 1500 delta 700; budget total 10600 delta 700 over budget | `routes/recommendations.js` commit/presenter; `contracts/recommendations.js` `SwapCommitResponseSchema`; `CONTRACT.md` §POST .../swap |
| SC2 | Second commit on same build | 409 `SWAP_ALREADY_COMMITTED` | `routes/recommendations.js:963-974`; `CONTRACT.md` §POST .../swap |
| SC3 | GET after commit | 200 build total 10600, `explanation: null`, `swapped` matches commit, SSD component replaced (slug/name/price_used/offer_class), 8 components | `routes/recommendations.js` read path; `CONTRACT.md` §POST .../swap |
| SC4 | Preview from swapped build | Previous price is now 1500; swapping back to 800 gives delta -700, total 9900, `within_budget: true` | `CONTRACT.md` §GET .../swap-preview "describes the build the GET serves" |
| SC5 | Incompatible replacement | 409 `SWAP_NOT_COMMITTABLE` generic message; zero writes | `routes/recommendations.js` `refuseSwapCommit`; `CONTRACT.md` §POST .../swap status codes |
| SC6 | Ineligible replacement (`NO_ELIGIBLE_OFFER`) | 409 `SWAP_NOT_COMMITTABLE` message includes `NO_ELIGIBLE_OFFER`; zero writes | `routes/recommendations.js` `refuseSwapCommit` |
| SC7 | GPU replacement on GPU-less persisted build | 409 `SWAP_ROLE_ABSENT`; CPU preview on same build returns arithmetic with budget 5000 total 3500 within budget | `routes/recommendations.js` `refuseSwapCommit`; `CONTRACT.md` §POST .../swap |
| SC8 | Unknown/non-UUID id, unknown rank | 404 `NOT_FOUND` app envelope | `routes/recommendations.js`; `CONTRACT.md` §POST .../swap status codes |
| SC9 | Malformed rank and invalid body fields (missing/bad role, product_id, variant, extra) | 422 for exact field; valid commit afterward still succeeds once | `routes/recommendations.js`; `SwapCommitBodySchema` |
| SC10 | Persisted CPU offer out of stock / all offers out of stock | 404 `BUILD_NOT_EVALUABLE`; no rows written | `routes/recommendations.js`; `CONTRACT.md` §POST .../swap |
| SC11 | Path id longer than 100 chars | 404 `NOT_FOUND` app envelope | BUG-4 todo test |

## GET /v1/catalog/products

| # | Case | Expected | Source |
|---|---|---|---|
| CL1 | Full active spec-backed catalogue | 200; 17 products sorted by slug ascending with unique slugs; DISCONTINUED and uncategorized products excluded | `routes/catalog.js`; repository catalogue query; `CONTRACT.md` §GET /v1/catalog/products |
| CL2 | Product row shape and provenance | Exact keys `id,slug,display_name,category,from_price,offer_class,has_offer,image_url,variants`; UUID id, slug pattern, `Seed ` prefix stripped; `variants` `[{id,sku}]` ordered; `has_offer === (from_price !== null)`; eligible offer has positive price and class, no offer => null price/class | `contracts/catalog.js` `CatalogProductSchema`; `CONTRACT.md` §GET /v1/catalog/products |
| CL3 | Fixture identity / pricing | Ryzen 5 7500F 1800 MAD, GPU 3200 MAD with expected variant list, bare/out-of-stock CPUs `has_offer: false`, image URLs populated/preserved | fixture helper; `CONTRACT.md` §GET /v1/catalog/products |
| CL4 | Keyset pagination with `limit=7` | Walking `next_cursor` visits every product exactly once in sorted order; `next_cursor` equals last served slug; cursor `zzzzzz` returns 200 `{products: [], next_cursor: null}` | `routes/catalog.js` keyset contract; `CONTRACT.md` §GET /v1/catalog/products |
| CL5 | Role filter | `role=GPU` returns only `rtx-4060-8gb`; `role=CPU` returns the four CPU fixtures; every row category matches | `routes/catalog.js` role-to-category mapping; `CONTRACT.md` §GET /v1/catalog/products |
| CL6 | Conditional GET | `If-None-Match` exact ETag or `*` => 304 with empty body and fresh cache headers; different tag => 200 with identical body | `cache.js`; `CONTRACT.md` contract v1.11; `routes/catalog.js` |
| CL7 | Fresh cacheable response | `Cache-Control: public, max-age=30, stale-while-revalidate=120`; weak ETag `W/"<40 hex>"` | `apps/api/src/cache.js`; `CONTRACT.md` contract v1.11 |
| CL8 | Invalid query params: bad role, limit 0/101/-1/abc/9999, `use_case`, empty cursor, 201-char cursor | 422 `VALIDATION_ERROR` on exact field | `CatalogProductsQuerySchema`; `routes/catalog.js`; `CONTRACT.md` §GET /v1/catalog/products |

## GET /v1/catalog/products/:slug

| # | Case | Expected | Source |
|---|---|---|---|
| CD1 | Known CPU product | 200 exact detail keys; specs object strips identity columns `id`, `product_id`, `slug`; spec values (cores 6, threads 12, tdp 65, socket UUID, integrated GPU false); offers array with price/currency/class/store/seller/url; `price_status: "indicative"`; French disclaimer; image URL | `routes/catalog.js`; `contracts/catalog.js` `CatalogProductDetailSchema`; `CONTRACT.md` §GET /v1/catalog/products/:slug |
| CD2 | GPU product with two offers | 200; spec has no `product_variant_id`, length 240; offers ordered 3200 then 4800 with expected store/seller/url and classes; `image_url` null | same; fixture variants/offers |
| CD3 | Product with no eligible offer | 200 with `offers: []`, `price_status: null` (bare CPU); out-of-stock product also has no eligible offer | `routes/catalog.js` offer eligibility; `CONTRACT.md` §GET /v1/catalog/products/:slug |
| CD4 | Unknown, DISCONTINUED, uncategorized slug | 404 `NOT_FOUND` app envelope | `routes/catalog.js`; `CONTRACT.md` §GET /v1/catalog/products/:slug |
| CD5 | Conditional GET | Exact ETag or `*` => 304 empty body; different tag => 200 identical body; fresh cache headers | `cache.js`; route handlers |
| CD6 | 101-char slug / 201-char slug | 101 chars: 404 (schema allows up to 200); 201 chars: 422 field `slug` | BUG-4 todo test; `CatalogProductParamsSchema` |

## GET /v1/catalog/products/:slug/price-history

| # | Case | Expected | Source |
|---|---|---|---|
| PH1 | Multiple observations | 200 points ascending by `observed_at`, one per moment; fixture has ryzen `[1700,1800,1600]` at 2026-11-01/15 and 12-01, `latest_price=1600`, `min_price=1600`, `max_price=1800`, `change_amount=-100`, `change_pct=-5.88` | `routes/catalog.js` price history presenter; `CONTRACT.md` §GET /v1/catalog/products/:slug/price-history |
| PH2 | Single observation | One point, all change fields null (never 0) | same; `contracts/catalog.js` |
| PH3 | Zero observations | 200 `points: []`, `observation_count: 0`, all summary fields null (not 404) | same |
| PH4 | Same-moment multiple offers | Collapses to one point per moment at cheapest observed price; GPU `[3200,3000]` change -200 / -6.25% | `routes/catalog.js` collapse rule; `CONTRACT.md` §GET .../price-history |
| PH5 | Historical out-of-stock offer | Still included (history is not eligibility-filtered): out-of-stock CPU has one point at 1000 | `routes/catalog.js:13-20`; `CONTRACT.md` §GET .../price-history |
| PH6 | Conditional GET / cache | Exact ETag or `*` => 304 empty body; fresh cache headers | `cache.js`; route |
| PH7 | Unknown, DISCONTINUED, uncategorized slug | 404 `NOT_FOUND` app envelope | `routes/catalog.js`; `CONTRACT.md` §GET .../price-history |
| PH8 | 101-char slug | 404 `NOT_FOUND` app envelope | BUG-4 todo test |

## GET /v1/presets

| # | Case | Expected | Source |
|---|---|---|---|
| PR1 | Current shelf for GAMING/MAD | 200 exact keys `catalog_version,stale,generated_at,presets,budget_stops`; `stale: false`; catalog version current; `generated_at` newest generation time; presets cheapest budget first with `{budget_amount,recommendation_id,build_score,price_status}` (null score/status for no build, verified/indicative provenance); `budget_stops` ascending; other use_case/catalog version excluded; fresh cache headers and weak ETag | `routes/presets.js`; `contracts/presets.js` `PresetsResponseSchema`; `CONTRACT.md` §GET /v1/presets |
| PR2 | Conditional GET current shelf | Exact ETag or `*` => 304 empty body and fresh cache headers; different tag => 200 identical body | `cache.js`; route |
| PR3 | Stale fallback when current shelf absent | 200 from most recent previous version for same use_case/currency; `stale: true`, `catalog_version` old version, old `generated_at`/presets/budget_stops; stale cache `max-age=10`; distinct weak ETag; conditional GET 304 | `routes/presets.js:23-42`; `CONTRACT.md` §GET /v1/presets; contract v1.12 |
| PR4 | No shelf at all | 200 current version, `stale: false`, `generated_at: null`, `presets: []`, `budget_stops: []`, fresh cache | `routes/presets.js`; `CONTRACT.md` §GET /v1/presets |
| PR5 | Missing/unknown/lowercase params, extra param | 422 `VALIDATION_ERROR` for `use_case`, `currency` or `extra`; unknown use_case detail names GAMING and WORKSTATION | `PresetsQuerySchema`; `routes/presets.js`; `CONTRACT.md` §GET /v1/presets |
| PR6 | Digest failure (`catalogVersion` throws secret) | 503 `CATALOG_VERSION_UNAVAILABLE`, secret absent, no leak; catalog list still 200 | `routes/presets.js` fail-closed; `CONTRACT.md` §GET /v1/presets |
| PR7 | No active model / null vocabulary | 503 `SCORING_MODEL_UNAVAILABLE` | `routes/presets.js`; `CONTRACT.md` §GET /v1/presets |

## Known defect cases (marked `todo` until fixed)

| Bug | Test case | Expected contract behavior | Actual behavior |
|---|---|---|---|
| BUG-1 | Malformed JSON `{"budget_amount":` | 400 app error envelope | 500 `INTERNAL_ERROR` |
| BUG-1 | Empty JSON body with `application/json` | 400 app error envelope | 500 `INTERNAL_ERROR` |
| BUG-1 | Absent `Content-Type` on JSON body (header omitted entirely) | 415 app error envelope | 500 `INTERNAL_ERROR` |
| BUG-2 | Unknown route `GET /v1/does-not-exist` | 404 `NOT_FOUND` app envelope | Fastify default 404 `{message,error,statusCode}` |
| BUG-2 | Missing rank segment `/builds/swap-preview` | 404 `NOT_FOUND` app envelope | Fastify default 404 `{message,error,statusCode}` |
| BUG-3 | `Content-Type: text/plain` with JSON body | 415 app error envelope (open question) | 422 `VALIDATION_ERROR` field `""` |
| BUG-4 | Catalog slug 101 characters | 404 `NOT_FOUND` app envelope | 414 `FST_ERR_MAX_PARAM_LENGTH` default Fastify body |
| BUG-4 | Catalog slug 201 characters | 422 `VALIDATION_ERROR` field `slug` | 414 `FST_ERR_MAX_PARAM_LENGTH` default Fastify body |
| BUG-4 | Price-history slug 101 characters | 404 `NOT_FOUND` app envelope | 414 `FST_ERR_MAX_PARAM_LENGTH` default Fastify body |
| BUG-4 | Recommendation id 101 characters | 404 `NOT_FOUND` app envelope | 414 `FST_ERR_MAX_PARAM_LENGTH` default Fastify body |

See `BUG_REPORT.md` for request/expected/actual, severity, likely location and open questions.

## Verification results (2026-12-17)

- Contract suite (`node --test --test-concurrency=1 apps/api/test/db/contract.db.test.js`)
  ran 3 consecutive times against the isolated PostgreSQL cluster: every run exited 0 with
  `38 tests / 28 pass / 0 fail / 0 skipped / 10 todo`.
- `npm run test:api:db` ran once against the same isolated cluster: exit 0 with
  `58 tests / 48 pass / 0 fail / 0 skipped / 10 todo` (`test:api:db: 48 passed, 0 failed`).
- Content-Type probe: a request with no `Content-Type` header (and one with an explicitly
  empty `content-type: ''` header) returns 500 `INTERNAL_ERROR`; the captured underlying
  Fastify error is `FST_ERR_CTP_INVALID_MEDIA_TYPE` with `statusCode: 415`. The existing
  `text/plain` probe returns 422 `VALIDATION_ERROR` field `""`.
- CI environment scope: CI ephemeral Postgres job permissions were verified; only a
  separately provisioned Neon TEST branch remains untested.

## Verification commands

```bash
# Run the contract suite against the isolated PostgreSQL test cluster
TEST_DATABASE_URL=postgres://postgres@localhost:55433/morocco_eval \
DATABASE_URL=postgres://postgres@127.0.0.1:55433/morocco_eval \
node --test --test-concurrency=1 apps/api/test/db/contract.db.test.js

# Existing API suites
TEST_DATABASE_URL=postgres://postgres@localhost:55433/morocco_eval \
DATABASE_URL=postgres://postgres@127.0.0.1:55433/morocco_eval \
npm run test:api

TEST_DATABASE_URL=postgres://postgres@localhost:55433/morocco_eval \
DATABASE_URL=postgres://postgres@127.0.0.1:55433/morocco_eval \
npm run test:api:db
```
