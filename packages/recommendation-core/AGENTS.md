# AGENTS.md — engine (pure recommendation logic)

Scope: `packages/recommendation-core/src/**` and the legacy stage tests under `src/recommendation/<stage>/` (the loaders and orchestrator are owned by
`packages/recommendation-runtime/docs/LOADERS_AND_TRANSACTIONS.md`), the recipes in
`docs/recipes/`, and the package suite. The authoritative design is `docs/ARCHITECTURE.md`; the
decision log outranks it where they disagree. See `README.md` and `docs/MODULES.md`/`docs/TESTING.md`.

## Non-negotiables

- **Purity.** A stage module performs no DB access, no clock read, no randomness, and never mutates its
  inputs. `require('pg')` / `require('dotenv')` / `fs` / `http` / `process.env` inside a stage is a
  defect. DB access lives only in the loaders (`candidates/loader`, `filtering/context-loader`,
  `scoring/load-*`, `offers/`, `query/`) and the orchestrator.
- **Determinism.** Same DB state + query + scoring-model version ⇒ identical candidates, scores,
  ranks and text. Tie-breaks are fixed and code-unit based: `compareCandidates()` breaks ties on
  `product_id` ASC, then `product_variant_id` NULL-first then ASC. Never `localeCompare`, never a
  random or UUID-derived tie-break.
- **Status vocabulary.** `PASS | FAIL | UNKNOWN | CONDITIONAL`; NULL is UNKNOWN, and UNKNOWN is never
  treated as PASS or FAIL. Every boundary is inclusive and NULL operands resolve UNKNOWN.
- **Orchestration is boundary-only.** Composition lives in the runtime package's orchestrator
  (`packages/recommendation-runtime/src/orchestrator/`), which wires loaders and pure stages inside a
  caller-owned snapshot and owns the commit transaction. New composition goes there, not inside a
  core stage.
- **Module shape.** Every core namespace exposes a boundary-only `index.js` barrel; adding a file
  under `src/` does not export it. Persistence lives in the runtime package and is imported directly
  there. A barrel that re-exports a runtime module is a classification defect — the three mixed
  composites were deleted by step 6c (PR #87); `packages/recommendation-runtime/src/` holds the
  runtime-only `offers` and `query` barrels.

## Do not read in full

- `packages/recommendation-core/docs/ARCHITECTURE.md` is a design baseline: read only the section
  for the stage you change; the code and the decision log outrank it.
- Large source files: `src/assembly/assemble.js`, `src/filtering/filter.js`,
  `src/retention/retain.js`, `src/scoring/configuration.js`, `src/explanation/reasons.js`. Read the
  exported function and its tests; when editing, read every affected section.
- Large tests and helpers: `test/filter.test.js`, `test/retention-retain.test.js`,
  `test/purity-scanner.js`, `test/purity.test.js`, `test/ranking-rank.test.js`,
  `test/explanation-reasons.test.js`, `test/scoring-configuration.test.js`,
  `test/retention-budget-floor.test.js`, `test/candidates.test.js`,
  `test/scoring-build-score.test.js`, `test/compatibility-case-radiator-memory.test.js`, and the
  legacy pure-stage tests `src/recommendation/assembly/assemble.test.js`, `input.test.js`,
  `pipeline.test.js`, `gpu-input.test.js` and `prices.test.js`. Search for the test or contract
  name and read only that test block.
- Fixtures: the six `test/fixtures/pr*-characterization.json` files are frozen capture data.
  Search for the case; never hand-edit them.
- Contract snapshot: `test/export-surface.json` pins the published namespaces; update it in the
  same commit only for an approved public-surface change.
- Shared cross-layer long or generated documents: follow the reading rules in root `AGENTS.md` §2.

## Tests to run

- `packages/recommendation-core/**` (pure logic or tests): `npm run test:core`;
  `node packages/recommendation-core/test/hermetic-run.js`; `npm run test:unit`;
  `npm run test:runtime`; `npm run test:api`; `npm run lint:boundaries`.
- Scoring, ranking, filtering, retention, explanation or compatibility behavior changes: also
  `npm run eval:scenarios -- --model=launch-v2@2.5.0 --no-baseline --no-volatile`, in CI or on a
  disposable database only (never the shared database).
- Public surface changes (`src/index.js`, `test/export-surface.json`, `package.json` exports): also
  `node --test scripts/lib/core-package-exports.test.js scripts/lib/core-package-surface.test.js`.
- One legacy stage test: `node --test src/recommendation/<stage>/<file>.test.js`.
- Docs only: `npm run verify:docs -- --offline`, `npm run check:doc-links`,
  `node scripts/gen-decision-index.js --check`.

Comparison harnesses select a scoring model by a `name@version` **pin** (`scripts/lib/model-pin.js`;
override `--model=` or `SCORING_MODEL_PIN`). The pin fails closed on a malformed, ambiguous, INACTIVE
or unmatched pin. A pin is a selector, never an activation.

Other useful local commands: `npm run test:coverage`, `npm run verify:pi1`, and
`node scripts/measure-platform-cost.js` (read-only).

**`npm run verify:pi1` is not run by CI.** It requires both `TEST_DATABASE_URL` and
`DATABASE_URL` in the environment (it loads no `.env`), and it writes a probe product row and two
temporary `recommendation_query` rows (one per profile) on the TEST branch (both are removed in a
`finally`). It must never target the shared database; follow the write-safety rules in root
`AGENTS.md` §5.

## Gotchas that cost real time

- **Driving the filter by hand needs the exact contract.** `filterCandidatesForRecommendation({input,
  pool}, db)` is positional. A pool entry is `{ component_role, product_id, product_variant_id: null,
  category }` where `category` is the `product_category` enum (`COOLER`, not `CPU_COOLER`). `product`
  has no `category` column — derive it from spec-table presence (`scripts/lib/og01-catalog.js`). Role
  `RAM` maps to category `MEMORY`.
- **A full-catalog pool legitimately yields 2 REJECTs and 12 UNKNOWNs.** Assert against that baseline,
  not against "zero REJECT".
- **`describeTarget` prints the pooled host while `apply-seed.js` prints the direct host** — the same
  branch, not a mismatch.
- **The golden harness is GREEN when no APPROVED assertion fails**, not when every row PASSes. Its
  totals belong to the scoring-model pin, so always name the pin with the figure. Never tune a
  threshold to make a scenario pass, and never read EXPECTED-RED rows as a regression.
- **`grep -c '^. (tests|pass|fail)'`** on `node --test` output matches nothing (the summary lines start
  with `ℹ`); capture the command's own exit status instead.
- **Adding a spec column to the loader breaks exact-shape fixtures across four files**, and the
  failures are legitimate — give the fixture real data, never relax the assertion.
- **`current_epic` in `test/golden/scenarios.json` is gate-affecting.** Advancing it can turn a
  measured UNKNOWN into a HARD FAIL; that is a decision, not a status edit.

## Recipes

`docs/recipes/add-a-pipeline-stage.md`, `docs/recipes/add-a-pair-evaluator.md`,
`docs/recipes/add-a-scoring-model-version.md`. Schema, seed and role procedures are in
[`database/recipes/`](../../database/recipes/).
