# @morocco-pc/recommendation-core

Pure recommendation logic: candidate contracts, compatibility evaluation, filtering, assembly,
ranking, retention, scoring, explanation, and the as-of offer parser. It owns no SQL, no clock,
no randomness and no environment reads; the runtime loaders, persistence and orchestrator live in
`@morocco-pc/recommendation-runtime`.

## Consumers

- `apps/api` consumes the package by its declared package subpaths
  (`@morocco-pc/recommendation-core/<namespace>`), never by deep `src/` paths.
- `@morocco-pc/recommendation-runtime` reaches the package ROOT by relative path
  (`../../recommendation-core` from `src/core-entry.js`, the single adapter), never by deep `src/`
  paths; `packages/recommendation-runtime/test/core-reach.test.js` pins that reach (R-44). That
  path resolves through `main`, so the `exports` map is not consulted for it (accepted limitation).
- `scripts/` CLIs and characterization harnesses are repo tooling, not package consumers: they
  require package files by relative path, including deep `src/` paths (see `packages/AGENTS.md`).
- The API's single engine-reaching module is `apps/api/src/engine.js`; it imports the assembly,
  candidates, retention and scoring namespaces plus the runtime orchestrator and loaders.

## Layout

| Path | What lives there |
|---|---|
| `src/index.js` | Hand-written public entry point exporting the nine namespaces |
| `src/<namespace>/` | Pure stage modules and their boundary `index.js` barrels |
| `test/` | Package suite: purity, export surface, characterization, module tests |
| `test/hermetic-run.js` | Hermetic runner proving the suite passes with no `node_modules` |
| `docs/ARCHITECTURE.md` | Authoritative engine design (Decision log outranks it) |
| `docs/MODULES.md` | Namespace/export map, dependency rules and legacy test tree |
| `docs/TESTING.md` | Test commands and the relationship to legacy stage tests |
| `docs/recipes/` | How to add a pipeline stage, pair evaluator or scoring-model version |
| `AGENTS.md` | Package working rules, invariants and traps |

## Run and test

```bash
npm run test:core                                # packages/recommendation-core/test/*.test.js
cd packages/recommendation-core && npm test      # same package suite from the package
node packages/recommendation-core/test/hermetic-run.js   # no node_modules reachable
npm run test:unit                                # legacy stage tests under src/recommendation/
node --test src/recommendation/<stage>/<file>.test.js    # one legacy stage test
npm run verify:docs -- --offline                 # documentation and layout checks
```

## Configuration notes

Scoring policy lives in versioned `scoring_model` rows, never in code constants. Seeds 013–022 and
029 produce the `launch-v2` lineage (1.0.0 … 2.5.0 ACTIVE) plus `seed-minimal-v1@1.0.0` INACTIVE.
A pin (`name@version`, from `SCORING_MODEL_PIN` or `--model=`) selects among ACTIVE rows and fails
closed; it never activates a row. See `docs/recipes/add-a-scoring-model-version.md` and
[`database/recipes/add-a-seed.md`](../../database/recipes/add-a-seed.md).

## Boundaries

- No `pg`, `dotenv`, `fs`, `http` or `process.env` inside a stage.
- Inputs are never mutated; outputs are deeply frozen where documented.
- `PASS | FAIL | UNKNOWN | CONDITIONAL`; NULL is UNKNOWN and UNKNOWN never collapses to PASS/FAIL.
- Package `exports` maps the nine namespaces and `./errors`; deep `src/` paths are not public.
