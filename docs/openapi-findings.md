# OpenAPI standalone document: findings and intentionally unapplied schemas

This report accompanies [`docs/openapi.json`](openapi.json), generated from the Fastify route
schemas plus documentation enrichment by `apps/api/scripts/export-openapi.js`. Everything below was
observed from the code, the registered route table, or direct HTTP probes against a test app. No API
behaviour, scoring, ranking, validation or migration was changed. The standalone document is also
validated against the vendored official OpenAPI 3.0.3 JSON Schema, separately from the structural
and example checks.

## Bugs and contract gaps

1. **Malformed or empty JSON on a POST returns `500 INTERNAL_ERROR`.** A syntactically invalid JSON
   body (and an empty body with `Content-Type: application/json`) produces
   `{"error":"INTERNAL_ERROR","message":"Internal server error","request_id":"req-N"}`, not a
   `400`/`422`. The error handler in `apps/api/src/app.js` only special-cases validation, 413, 503
   and 429, so Fastify's body-parser errors fall through to the generic 500.
2. **Unknown routes do not use the API error envelope.** `GET /v1/nope` returns Fastify's default
   `{"message":"Route GET:/v1/nope not found","error":"Not Found","statusCode":404}`. The standalone
   document documents only registered routes; it does not claim this envelope is universal.
3. **`413 PAYLOAD_TOO_LARGE` is implemented and listed in `apps/api/docs/CONTRACT.md`, but is absent
   from both POST route schemas.** Both POST operations declare their other statuses in their
   Fastify `schema.response`, yet omit `413`, so the served OpenAPI document omits it. The
   standalone document declares `413` with the shared error envelope and an example for both POSTs.
4. **The served OpenAPI document omits response headers that the API actually sends.** It does not
   declare `Retry-After` on 429, `x-ratelimit-limit` / `x-ratelimit-remaining` /
   `x-ratelimit-reset` on every response, or `Cache-Control: no-store` on the swap preview 200 and
   swap commit 201. It also omits the `If-None-Match` request header accepted by the four
   cacheable GET/HEAD routes. The standalone document adds all of them (and documents HEAD) without
   changing the served contract.
5. **`X-Request-Id` is exposed in CORS but never sent by the server.** `apps/api/src/app.js` lists
   `X-Request-Id` in `Access-Control-Expose-Headers` and its comment describes it as the support
   handle on a 500, and `apps/api/docs/CONTRACT.md` repeats the claim, but no response carries an
   `X-Request-Id` header. Only the `request_id` field in 429/500 JSON bodies exists. The standalone
   document documents `request_id` in the body and does not declare an `X-Request-Id` response
   header.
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
10. **`budget_amount` uses JSON-Schema-style numeric `exclusiveMinimum`.** The route schema renders
    `{"exclusiveMinimum":0,"maximum":1000000,"type":"number"}` in both served and standalone
    swagger output, which violates OpenAPI 3.0.3 (where `exclusiveMinimum` must be boolean).
    The standalone document normalizes it to
    `{"minimum":0,"exclusiveMinimum":true,"maximum":1000000,"type":"number"}` and validates
    against the official OpenAPI 3.0.3 JSON Schema. TypeBox/runtime validation and the served
    contract are unchanged.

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
   `contract/openapi-1.12.0.json`.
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
findings):

- Adding `413` to the Fastify `schema.response` of both POSTs.
- Adding response headers (`Retry-After`, rate-limit headers, `Cache-Control: no-store`) and the
  `If-None-Match` request header to route schemas.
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
- Changing the 413/parser error handling (malformed JSON returning 500) or the unknown-route
  envelope, since these are API behaviour changes outside this documentation task.
