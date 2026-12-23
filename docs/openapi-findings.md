# OpenAPI standalone document: findings and intentionally unapplied schemas

This report accompanies [`docs/openapi.json`](openapi.json), generated from the Fastify route
schemas plus documentation enrichment by `apps/api/scripts/export-openapi.js`. Everything below was
observed from the code, the registered route table, or direct HTTP probes against a test app. No API
behaviour, scoring, ranking, validation or migration was changed. The standalone document is also
validated against the vendored official OpenAPI 3.0.3 JSON Schema, separately from the structural
and example checks.

**Status 2026-12-22:** H-04 fixed findings 1, 2 and 3 in API behaviour; H-06 (contract v1.13.0)
fixed finding 4 in the served contract. Finding 5 (`X-Request-Id`) is FIXED in API behaviour by
PR #128 and declared in contract v1.14.0; the header is sent on every request-lifecycle response and declared on
every declared response in both documents. Finding 10 (`exclusiveMinimum`) remains open by owner decision B2,
and finding 6 remains an open residual. `docs/openapi.json` was regenerated with the repo generator
from the API route schemas plus the standalone enrichment.

## Bugs and contract gaps

1. **FIXED (H-04, 2026-12-19) — Malformed or empty JSON on a POST returned `500 INTERNAL_ERROR`.** A syntactically invalid JSON
   body (and an empty body with `Content-Type: application/json`) produces
   `{"error":"INTERNAL_ERROR","message":"Internal server error","request_id":"req-N"}`, not a
   `400`/`422`. The error handler in `apps/api/src/app.js` only special-cases validation, 413, 503
   and 429, so Fastify's body-parser errors fall through to the generic 500. **Now:** malformed JSON,
   an empty JSON body and a body shorter than its declared `Content-Length` answer `400
   MALFORMED_BODY`; an absent or unsupported `Content-Type` (including `text/plain`) answers `415
   UNSUPPORTED_MEDIA_TYPE`. All use the app envelope, log at `warn`, and are never captured as
   incidents.
2. **FIXED (H-04, 2026-12-19) — Unknown routes did not use the API error envelope.** `GET /v1/nope` returns Fastify's default
   `{"message":"Route GET:/v1/nope not found","error":"Not Found","statusCode":404}`. The standalone
   document documents only registered routes; it does not claim this envelope is universal. **Now:**
   `setNotFoundHandler` answers unknown routes and a missing `{rank}` segment with `404 NOT_FOUND`
   in the app envelope, without echoing the requested path.
3. **FIXED (H-06, contract v1.13.0) — `413 PAYLOAD_TOO_LARGE` was implemented and listed in
   `apps/api/docs/CONTRACT.md`, but was absent from both POST route schemas.** Both POST operations declare their other statuses in their
   Fastify `schema.response`, yet omit `413`, so the served OpenAPI document omits it. The
   **Now:** both POST route schemas declare `413`, together with `400` and `415`, using the shared
   error envelope; the served contract and the standalone document agree.
4. **FIXED (H-06, contract v1.13.0) — The served OpenAPI document omitted response headers that the
   API actually sends.** It does not
   declare `Retry-After` on 429, `x-ratelimit-limit` / `x-ratelimit-remaining` /
   `x-ratelimit-reset` on every response, or `Cache-Control: no-store` on the swap preview 200 and
   swap commit 201. It also omits the `If-None-Match` request header accepted by the four
   cacheable GET/HEAD routes. **Now:** the served contract declares `Retry-After` on 429, the
   `x-ratelimit-*` headers on every declared response, `Cache-Control: no-store` on the swap preview
   200 and swap commit 201, and the optional lowercase `if-none-match` request header on the four
   cacheable GETs; the standalone document still adds HEAD. `GET /v1/health` route schema is
   unchanged; its served responses declare the rate-limit headers and `X-Request-Id` via the
   swagger transform (and `Retry-After` on 429), with no cache headers.
5. **FIXED (PR #128; contract v1.14.0) — `X-Request-Id` is exposed in CORS and sent on every
   request-lifecycle response.** `apps/api/src/app.js` lists `X-Request-Id` in `Access-Control-Expose-Headers` and
   now sends a server-generated `X-Request-Id` response header on every response (a client-supplied
   header is ignored), matching the request id in the server logs and the `request_id` field in
   429/500 JSON bodies. Contract v1.14.0 declares the `X-Request-Id` response header on every
   declared response in both the served contract and the standalone document.
6. **`GET /v1/health` always answers `200`.** When the database is unreachable it returns `200` with
   `"db": "down"` rather than a 503. This is deliberate, but a client that only checks the status
   code will treat a degraded service as healthy.
7. **Framework-level routes appear in the route table.** Fastify synthesizes a `HEAD` route for
   each of the 9 GETs (including the hidden docs route); the standalone document now models each as
   a normal `head` operation on the same Path Item, with the same parameters, status codes and
   headers as GET and no response body, while the served contract remains unchanged. `@fastify/cors`
   registers `OPTIONS *` even when `ALLOWED_ORIGINS` is unset and CORS is disabled (`OPTIONS` on an
   API path then returns Fastify's default 404). It is not representable as a normal OpenAPI path
   and is recorded in `x-route-inventory` with its conditional CORS response semantics.
8. **The served OpenAPI document hides `GET /v1/docs/json`** via `schema.hide = true`, so the
   document endpoint cannot appear in its own served paths. The standalone document includes it
   (11 paths vs 10 served) with an open-object schema and examples.
9. **`use_case` vocabulary is enforced by the handler, not by the request schema.** The POST
   request schema accepts any non-empty string; the handler reads the active scoring model's
   vocabulary and returns `422 VALIDATION_ERROR` for a value outside it (or 503 when the model has
   no usable vocabulary). The standalone examples show both a valid use case and an
   `x-invalid-request-examples` vocabulary failure; the schema still cannot enumerate the values
   because they are model-driven. The `/v1/meta/options` example, valid request examples, invalid
   request example (`VIDEO_EDITING`) and 422 error messages all agree on the same example vocabulary
   (`GAMING`, `WORKSTATION`, `OFFICE`).
10. **STILL OPEN (owner decision B2) — `budget_amount` uses JSON-Schema-style numeric `exclusiveMinimum`.** The route schema renders
    `{"exclusiveMinimum":0,"maximum":1000000,"type":"number"}` in both served and standalone
    swagger output, which violates OpenAPI 3.0.3 (where `exclusiveMinimum` must be boolean).
    The standalone document normalizes it to
    `{"minimum":0,"exclusiveMinimum":true,"maximum":1000000,"type":"number"}` and validates
    against the official OpenAPI 3.0.3 JSON Schema. TypeBox/runtime validation and the served
    contract are unchanged. The served contract (contract v1.14.0) deliberately leaves the served
    shape as it is, because the compatibility gate classifies the change as BREAKING; the fix is a
    stacked follow-up PR with a waiver, approval note and minor bump.

## Non-behavioural rendering and documentation issues

1. **`Type.Null()` renders as an object artifact in OpenAPI 3.0.** On `price_status` (catalog
   detail, presets, swap preview/commit) `@fastify/swagger` renders
   `{ "type": "object", "nullable": true, "enum": [null] }` inside an `anyOf`. The schema comment in
   `apps/api/src/contracts/presets.js` already records this as a known artifact. It is left
   unchanged; a generator may misread that branch as an object.
2. **The same response schema renders slightly differently per operation.** `POST /v1/recommendations`
   200 carries `title` on `input_effects.items` (`InputEffect`) and `builds.items.properties.swapped`
   (`Swapped`), while the 201 response and `GET /v1/recommendations/{id}` 200 omit those titles.
   This is a swagger rendering cache artifact, not a data difference.
3. **The served OpenAPI document has no `operationId`, operation descriptions, examples, tags or
   security declaration, and its response descriptions are `"Default Response"`.** The standalone
   document adds these only in `docs/openapi.json`; the served document remains byte-identical to
   `contract/openapi-1.14.0.json`.
4. **CORS preflight is not an OpenAPI operation.** When CORS is disabled (the default), `OPTIONS`
   on an API path returns the Fastify default 404 rather than the API error envelope (same root
   cause as the unknown-route finding). When `ALLOWED_ORIGINS` is configured, the `OPTIONS *`
   wildcard answers preflight with 204 (including for disallowed origins without
   `Access-Control-Allow-Origin`, and path-independently even for unknown paths), and a preflight
   missing `Origin` or `Access-Control-Request-Method` gets `400 text/plain` with body
   `Invalid Preflight Request`. These behaviours are recorded in `x-route-inventory` rather than
   as paths.

## Schemas and enrichments intentionally not applied to route definitions

These changes would alter the served OpenAPI contract, response serialization, request validation
or the pinned snapshot, so they were deliberately made only in the standalone document (or left as
findings). The `413` response, the response headers and the `If-None-Match` request header were
later applied to the route schemas in contract v1.13.0 (H-06); the `X-Request-Id` response header is
declared on every declared response in contract v1.14.0 through the swagger `transformObject` and
the standalone generator rather than route schemas. None remains on this list:

- Adding `operationId`, operation descriptions, examples, tags and `security` to the served Fastify
  swagger config, or replacing `"Default Response"` descriptions in route schemas.
- Adding a Fastify schema for the hidden `GET /v1/docs/json` route, applying HEAD schemas to the
  synthesized routes, or modelling the `OPTIONS *` wildcard as an OpenAPI path (the standalone
  document adds `head` operations and only inventories `OPTIONS *`).
- Changing the TypeBox/route schema for `budget_amount` to boolean `exclusiveMinimum` (the
  standalone document normalizes it instead).
- Enumerating `use_case`, `resolution` or currency values in the request schema: use cases belong
  to the active scoring model and resolutions are checked from model configuration at runtime.
- "Fixing" the `Type.Null()` OpenAPI rendering artifact on `price_status`, or changing the
  `best_offer` SQL ordering (VERIFIED offers before SEED_UNVERIFIED, then price, then id), which
  matches `apps/api/docs/CONTRACT.md` and route comments but can differ from a literal "cheapest
  eligible" reading.
