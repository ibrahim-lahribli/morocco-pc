# API Contract Bug Report

Observed while adding boundary contract tests on 2026-12-17 against a fresh database built
from migrations `001`-`023`, `database/seeds/001_minimal_builds.sql` and the deterministic
fixture in `apps/api/test/helpers/contract-fixture.js`.

The tests assert the contract behavior in `docs/api/CONTRACT.md` and the TypeBox schemas in
`apps/api/src/contracts/`. Suspected defects were originally pinned as `todo` tests in
`apps/api/test/db/contract.db.test.js`; H-04 (2026-12-19) fixed them, so all ten are now regular
tests with their `BUG-n` titles kept, and DB-free coverage lives in
`apps/api/test/unit/errors.test.js`. No assertion was weakened to match the old behavior.

| ID | Severity | Summary | Pinned tests | Status |
|---|---|---|---|---|
| BUG-1 | Medium | Malformed JSON, empty JSON and absent content type fall through to 500 `INTERNAL_ERROR` | 3 tests (formerly todo) | FIXED (H-04) |
| BUG-2 | Low | Unknown routes use Fastify's default 404 shape instead of the app `NOT_FOUND` envelope | 2 tests (formerly todo) | FIXED (H-04) |
| BUG-3 | Low (open question) | `text/plain` JSON body is validated as a non-object and returns 422 instead of 415 | 1 test (formerly todo) | FIXED (H-04; answered 415) |
| BUG-4 | Medium | Path parameters over 100 characters are rejected by Fastify with default 414 before route schema validation | 4 tests (formerly todo) | FIXED (H-04) |

## BUG-1: JSON parser and absent content-type errors are reported as 500 INTERNAL_ERROR (FIXED)

**Severity:** Medium. Client input errors are misclassified as server incidents; they also
trigger error capture/monitoring noise and return a server-error envelope instead of a
client-error contract.

**Requests:**

```http
POST /v1/recommendations
Content-Type: application/json

{"budget_amount":
```

```http
POST /v1/recommendations
Content-Type: application/json

<empty body>
```

```http
POST /v1/recommendations
<no Content-Type header; header omitted entirely>

{"budget_amount":9900,"currency":"MAD","use_case":"GAMING"}
```

**Expected:**

- Malformed JSON: `400` with the app error envelope (`{ "error": "...", "message": "..." }`,
  no stack/SQL/path leak).
- Empty JSON body: `400` with the app error envelope.
- Absent `Content-Type` for a JSON body: `415` with the app error envelope.

**Actual:**

All three return `500`:

```json
{"error":"INTERNAL_ERROR","message":"Internal server error","request_id":"req-n"}
```

The absent-header test omits `headers` entirely and is genuinely header-less. A separate
probe sending an explicit empty header (`Content-Type: ''`) produced the same 500 response.
In both cases the captured underlying Fastify error is `FST_ERR_CTP_INVALID_MEDIA_TYPE`
with `statusCode: 415`.

**Likely location:** `apps/api/src/app.js:356-406` (`app.setErrorHandler`). The handler maps
Ajv validation, 413, 503 and 429, but does not map Fastify JSON parsing / content-type
errors (`SyntaxError` / `FST_ERR_CTP_INVALID_JSON_BODY`,
`FST_ERR_CTP_EMPTY_JSON_BODY`, `FST_ERR_CTP_INVALID_MEDIA_TYPE`) which carry 4xx
`statusCode` values. They therefore hit the unexpected-error branch and return 500.

**Fixed (H-04, 2026-12-19):** malformed JSON, empty JSON and a body shorter than its declared
`Content-Length` now answer `400 MALFORMED_BODY`; absent or unsupported `Content-Type` (including
`text/plain`) answers `415 UNSUPPORTED_MEDIA_TYPE`. All use the app envelope, log at `warn`, and
are not captured as incidents.

## BUG-2: Unknown routes do not use the app error envelope (FIXED)

**Severity:** Low. Clients cannot use one error parser for every non-2xx body; the default
Fastify body also exposes a `statusCode` field not declared by the app's error contract.

**Requests:**

```http
GET /v1/does-not-exist
```

```http
GET /v1/recommendations/00000000-0000-4000-8000-000000000000/builds/swap-preview?role=SSD_BOOT&product_id=<uuid>
```

The second path omits the `{rank}` segment.

**Expected:** `404` with `{ "error": "NOT_FOUND", "message": "..." }` (app envelope, no
`statusCode` field, no internal leak).

**Actual:**

```json
{"message":"Route GET:/v1/does-not-exist not found","error":"Not Found","statusCode":404}
```

and for the missing-rank path:

```json
{"message":"Route GET:/v1/recommendations/<id>/builds/swap-preview?... not found","error":"Not Found","statusCode":404}
```

**Likely location:** `apps/api/src/app.js` has no `app.setNotFoundHandler(...)`, so Fastify's
default 404 serializer runs instead of the app's `ErrorResponseSchema` envelope.

**Fixed (H-04, 2026-12-19):** `app.setNotFoundHandler` now answers unknown routes and methods
with `404` and `{ "error": "NOT_FOUND", "message": "No route matches that method and path" }`,
without echoing the requested path.

## BUG-3: `text/plain` JSON body is treated as a validation error, not unsupported media type (FIXED)

**Severity:** Low / open question. This is a client-protocol mismatch and may need an explicit
owner decision on whether unsupported media types must return 415 or whether a body parsed
as a string and failing object validation (422) is acceptable.

**Request:**

```http
POST /v1/recommendations
Content-Type: text/plain

{"budget_amount":9900,"currency":"MAD","use_case":"GAMING"}
```

**Expected:** `415` with the app error envelope (unsupported media type).

**Actual:** `422`:

```json
{"error":"VALIDATION_ERROR","message":"Request validation failed","details":[{"field":"","message":"must be object"}]}
```

**Likely location:** `apps/api/src/app.js` Fastify content-type parser configuration and body
schema validation. The request is accepted as a text body, then fails the object body schema
with an empty field name instead of being rejected as an unsupported media type.

**Fixed (H-04, 2026-12-19; owner decision D-1):** Fastify's default `text/plain` parser is
removed, so a `text/plain` body answers `415 UNSUPPORTED_MEDIA_TYPE` in the app envelope, like
any other unsupported type.

## BUG-4: Long path parameters bypass route schemas and return default 414 (FIXED)

**Severity:** Medium. Fastify's default `maxParamLength` is 100 while the catalog slug schema
explicitly allows 200 characters and the recommendation id schema allows any non-empty
string; valid-length and over-length path boundaries therefore never reach the documented
404/422 behavior.

**Requests:**

```http
GET /v1/catalog/products/<101 'a' characters>
GET /v1/catalog/products/<201 'a' characters>
GET /v1/catalog/products/<101 'a' characters>/price-history
GET /v1/recommendations/<101 'a' characters>
```

**Expected:**

- Catalog slug of 101 characters: `404 NOT_FOUND` (within schema `maxLength: 200`, no such
  product).
- Catalog slug of 201 characters: `422 VALIDATION_ERROR` with field `slug`.
- Price-history slug of 101 characters: `404 NOT_FOUND`.
- Recommendation id of 101 characters: `404 NOT_FOUND` (non-UUID ids are documented 404s).

**Actual:** all four return `414` with the default Fastify body, for example:

```json
{"error":"Bad Request","code":"FST_ERR_MAX_PARAM_LENGTH","message":"'/v1/catalog/products/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' is exceeding the max param length","statusCode":414}
```

Each request is pinned as an independent `todo` test in `contract.db.test.js`, and each one
currently fails with an observed `414` before reaching the route schema.

**Likely location:** `apps/api/src/app.js` Fastify construction (no `maxParamLength` option,
default 100) conflicting with `apps/api/src/contracts/catalog.js:140-142`
(`maxLength: 200`) and `apps/api/src/contracts/recommendations.js:200-202` (non-empty id
string); alternatively the route contract could explicitly document 414 if that is intended.

**Fixed (H-04, 2026-12-19):** `routerOptions.maxParamLength` is disabled
(`Number.MAX_SAFE_INTEGER`), so the schema bounds are authoritative: a 101-character slug is
`404`, a 201-character slug is `422` naming `slug`, a 101-character price-history slug is `404`,
and long recommendation ids are `404`.

## Open questions (answered by the owner on 2026-12-18)

1. **Unsupported content type (BUG-3) — answered: 415.** Should `Content-Type: text/plain` on a JSON endpoint
   be `415` in the app envelope, or is `422` object validation the intended behavior? The
   todo test currently expects `415` based on HTTP semantics and the "one envelope for every
   non-2xx body" rule.
2. **Long path parameters (BUG-4) — answered: disable `maxParamLength` and keep the schema
   bound (200) authoritative.** Should Fastify configure `maxParamLength` at least to
   the catalog schema bound (200), or should the contract document a 414 limit? The catalog
   schema already advertises 200-character slugs, so the current 100-character cut-off is an
   undocumented contradiction.
3. **JSON parse error status (BUG-1) — answered: 400 for malformed/empty JSON, 415 for absent
   `Content-Type`.** The tests expect `400` for malformed/empty JSON
   and `415` for absent `Content-Type`; if the service prefers `422` for malformed JSON, the
   status assertion should be aligned with an explicit contract decision, but it should still
   remain a 4xx app envelope rather than `500 INTERNAL_ERROR`.

## Verification (2026-12-17)

- Contract suite (`node --test --test-concurrency=1 apps/api/test/db/contract.db.test.js`)
  ran 3 consecutive times; each exited 0 with `38 tests / 28 pass / 0 fail / 0 skipped /
  10 todo`.
- `npm run test:api:db` ran once; exit 0 with `58 tests / 48 pass / 0 fail / 0 skipped /
  10 todo` (`test:api:db: 48 passed, 0 failed`).
- Environment scope: CI ephemeral Postgres job permissions were verified; only a separately
  provisioned Neon TEST branch remains untested.

## Verification after H-04/H-06 (2026-12-19, DB-free)

- `npm run test:api` (DB-free) exited 0 with 269 tests / 0 fail, including the 10 promoted
  BUG-1..BUG-4 cases in `apps/api/test/unit/errors.test.js`.
- The DB-backed counts are **NOT re-measured** on this branch (local checks are DB-free only).
  With the 10 `todo` tests promoted, the expected contract suite is 38 pass / 0 fail / 0 todo,
  and `test:api:db` is expected to be 58 pass / 0 fail / 0 todo. CI (`ephemeral-eval`) is the
  verification of record.
