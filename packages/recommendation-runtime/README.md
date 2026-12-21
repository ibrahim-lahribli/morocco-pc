# @morocco-pc/recommendation-runtime

Database-backed execution of the recommendation pipeline over an injected `pg`-compatible client.
It owns every SQL loader, the five persistence modules and the eight orchestrator modules; pure
decision logic stays in `@morocco-pc/recommendation-core`.

## Public surface

The package root publishes exactly `{ loaders, orchestrator, persistence }` (RFC §11.5), and each
namespace is the same object through its declared subpath:

| Subpath | Contents |
|---|---|
| `@morocco-pc/recommendation-runtime/loaders` | eight approved functions: `loadQueryInput`, `catalogVersion`, `loadCandidates`, `selectOfferPrices`, `loadFilteringContext`, `filterCandidatesForRecommendation`, `loadScoringModel`, `loadComponentAssessments` |
| `@morocco-pc/recommendation-runtime/orchestrator` | eight entry points documented in `docs/ORCHESTRATOR_ENTRY_POINTS.md`; `runRecommendationCommit` stays internal to `orchestrator/commit.js` |
| `@morocco-pc/recommendation-runtime/persistence` | `persistRanked`, `persistPassFacts`, `persistRejections` plus the two validators |

Deep `src/` paths and `./package.json` are not exported. The three temporary mixed-barrel
composites and all old-path shims were deleted by step 6c/6d; see `docs/MIXED_BARRELS.md`.

## Runtime boundary

- The caller supplies one dedicated connection; this package never creates a pool/client, checks
  out/releases connections, or reads `process.env`.
- The read snapshot is a caller-owned `REPEATABLE READ READ ONLY` transaction; the single write
  transaction belongs to `orchestrator/commit.js`. Transactions are never nested.
- The only database surface is `client.query(sql, params)`; SQL stays in its owning module.
- Pure imports go through `src/core-entry.js`, which is the core package root. No runtime module
  re-exports a core name.
- Clock reads are forbidden except `new Date(value)`; "now" comes from the database or the caller.
  `randomUUID()` is the only randomness (persisted ids).

## How runtime reaches core

- Core is reached through ONE relative require: `src/core-entry.js` uses
  `require('../../recommendation-core')` (the core package root). Every other runtime module
  imports `../core-entry`, never core directly.
- The relative path is deliberate (R-44, Option 2). The repository has no npm workspaces and no
  registry install for `packages/*`; npm does not install a `file:`-linked package's own `file:`
  dependency (measured in the R-44 memo), so a declared dependency would break `api-standalone`
  and the Docker image. `DECISIONS.md` E1 also says specifier form is not the rule. The
  "declares no dependencies" assertion in `test/boundary.test.js` is unchanged.
- The gate is `test/core-reach.test.js`. It fails if any other `src/**` file reaches core by any
  route, if `src/core-entry.js` uses any specifier other than `../../recommendation-core`, or if
  that specifier stops resolving to the sibling `packages/recommendation-core` package named
  `@morocco-pc/recommendation-core`.
- Accepted limitation: a relative path resolves through core's `main`, so core's `exports` map
  is NOT consulted at load time. A new unexported deep path added inside `src/core-entry.js` is
  caught by the exact-specifier assertion of the gate, not by Node resolution.
- Flip condition: re-open R-44 and revisit a declared dependency if the owner adds npm
  workspaces, or if `npm --install-links` is proven to work for `apps/api` and the Docker image
  (not tested).

## Layout

- `src/index.js` — root namespace object.
- `src/loaders/index.js` — the eight-loader publication; implementations live in `query/`,
  `candidates/loader.js`, `offers/`, `filtering/`, `scoring/`.
- `src/persistence/` — three writers and two validators (no barrel export beyond `index.js`).
- `src/orchestrator/` — `run`, `snapshot`, `full-run`, `commit`, `swap-preview`, `swap-commit`,
  `compute`, `index`.
- `src/core-entry.js` — adapter to the core package root.
- `test/` — boundary, surface, transaction ownership/behavior, namespace-barrels, lifecycle, and
  module suites.
- `docs/` — `LOADERS_AND_TRANSACTIONS.md`, `ORCHESTRATOR_ENTRY_POINTS.md`, `MIXED_BARRELS.md`.

## Run and test

```bash
npm run test:runtime        # assert-discovery + runtime suite (DB-free, fake clients)
cd packages/recommendation-runtime && npm test   # same suite from the package
npm run lint:boundaries     # dependency-cruiser boundary rules
npm run verify:docs -- --offline
```

The suites are DB-free: loaders and orchestrators run against recording fake clients. DB-backed
end-to-end runs belong to the API and root test suites (`npm run test:api:db`, `npm run test:db`).
Write-capable tests target `TEST_DATABASE_URL` through `@morocco-pc/database-guard`; a real DB
write requires a recorded restore point. See `AGENTS.md` for traps and `docs/` for contracts.
