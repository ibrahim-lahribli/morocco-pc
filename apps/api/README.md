# HTTP API (`apps/api`)

The HTTP surface over the recommendation engine. It validates requests, calls the engine through
one module (`src/engine.js`, by package specifiers), reads and writes Layer 4 rows through a
repository module, and presents persisted results. It owns no engine logic and serves JSON only.

## Documentation

- [docs/CONTRACT.md](docs/CONTRACT.md) — normative HTTP contract (paths, request/response shapes,
  compatibility rules, OpenAPI dialect, option vocabulary, input effects, errors).
- [docs/OPERATIONS.md](docs/OPERATIONS.md) — running, environment variables, database target,
  Docker, production mode and database role, region/latency, logging/OpenAPI, observability,
  testing and known limitations.
- [docs/API_CONTRACT_CASES.md](docs/API_CONTRACT_CASES.md) — boundary contract cases for the API.
- [docs/BUG_REPORT.md](docs/BUG_REPORT.md) — API contract bug report (all findings fixed).
- [AGENTS.md](AGENTS.md) — working rules, commands and traps.
- [`contract/openapi-1.14.0.json`](../../contract/openapi-1.14.0.json) — authoritative OpenAPI
  document served by `GET /v1/docs/json` and byte-compared by the snapshot test.
- Root index: [`docs/README.md`](../../docs/README.md).

## Layout

| Path | Role |
|---|---|
| `src/server.js` | Bootstrap: dotenv, config, guard, listen |
| `src/app.js` | Fastify app wiring: CORS, rate limit, routes, error mapping |
| `src/engine.js` | The only module reaching the engine (core/runtime package specifiers) and guard |
| `src/repository.js` | Layer 4 reads/writes |
| `src/routes/` | `health`, `meta`, `recommendations`, `presets`, `catalog`, `docs` |
| `src/contracts/` | TypeBox schemas and shared response contracts |
| `src/meta.js`, `src/inputs.js`, `src/cache.js`, `src/monitoring.js`, `src/scoring-model-pin.js` | Options, input effects, cache headers, Sentry gate, served-model pin |
| `test/unit/` | DB-free suite (`npm run test:api`) |
| `test/db/` | End-to-end suite (`npm run test:api:db`, TEST branch only) |
| `docs/` | `CONTRACT.md`, `OPERATIONS.md`, `API_CONTRACT_CASES.md`, `BUG_REPORT.md` |

## Run and test

```bash
npm run start:api          # node apps/api/src/server.js (TEST branch by default)
npm run test:api           # DB-free: fastify.inject + stubs
npm run test:api:db        # end-to-end against TEST_DATABASE_URL
npm run check:contract     # exactly one versioned contract, no copies
node scripts/check-openapi-compatibility.js --base=origin/master   # ADDITIVE vs BREAKING
docker build -f apps/api/Dockerfile -t morocco-pc-api .
```

## Configuration

Environment facts and defaults live in [docs/OPERATIONS.md](docs/OPERATIONS.md) and
`apps/api/.env.example`; key points:

- Write safety is fail-closed: `TEST_DATABASE_URL` by default, or an explicit `API_ALLOW_SHARED=1`
  with `DATABASE_URL` (the deployed shape).
- `SCORING_MODEL_PIN` (`name@version`, e.g. `launch-v2@2.5.0`) is a selector among ACTIVE models;
  unset serves the newest ACTIVE row; malformed pins fail at startup and unmatched pins answer
  `503 SCORING_MODEL_UNAVAILABLE`.
- `ENGINE_VERSION` identifies the deploy and is persisted per result; `ALLOWED_ORIGINS` empty
  disables CORS; `TRUST_PROXY` empty ignores forwarded headers.
- The production role is provisioned by [`database/recipes/provision-the-api-role.md`](../../database/recipes/provision-the-api-role.md);
  deployment procedures are in [`docs/RECIPES/`](../../docs/RECIPES/).
