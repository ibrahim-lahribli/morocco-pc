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

- `packages/recommendation-core/docs/ARCHITECTURE.md` (782 lines) is a design baseline: read only
  the section for the stage you change; the code and the decision log outrank it.
- Large source files: `src/assembly/assemble.js` (1161), `src/filtering/filter.js` (839),
  `src/retention/retain.js` (674), `src/scoring/configuration.js` (605),
  `src/explanation/reasons.js` (522). Read the exported function and its tests; when editing, read
  every affected section.
- Large tests and fixtures: `packages/recommendation-core/test/filter.test.js` (1252),
  `retention-retain.test.js` (1273), `purity-scanner.js` (986), `purity.test.js` (843),
  `ranking-rank.test.js` (736), `explanation-reasons.test.js` (716),
  `scoring-configuration.test.js` (634), `retention-budget-floor.test.js` (576),
  `candidates.test.js` (533), `scoring-build-score.test.js` (510),
  `compatibility-case-radiator-memory.test.js` (509). The six characterization fixtures are each
  listed separately: `test/fixtures/pr2-characterization.json` (1781),
  `test/fixtures/pr3-characterization.json` (2556), `test/fixtures/pr4-characterization.json`
  (5562), `test/fixtures/pr5-characterization.json` (2481),
  `test/fixtures/pr6-characterization.json` (872), `test/fixtures/pr7-characterization.json`
  (802). The legacy pure-stage tests over 500 lines under `src/recommendation/<stage>/` are
  `src/recommendation/assembly/assemble.test.js` (2780), `input.test.js` (847),
  `pipeline.test.js` (799), `gpu-input.test.js` (552) and `prices.test.js` (550). Search for the
  test or contract name and read only that test block.
- Generated/derived snapshot: `test/export-surface.json` (16 lines) pins the published namespaces;
  search it only and never hand-edit it except to record an approved surface change.
- Shared cross-layer, historical and generated files (with line counts and ownership) are
  inventoried in root `AGENTS.md` §2. Start with `docs/DECISION_INDEX.md`, then read only the
  needed decision in `docs/RECOMMENDATION_ENGINE_DECISIONS.md` (6435); search
  `DEVELOPMENT_NOTES.md` by topic; search `docs/SCHEMA_REFERENCE.md`, `docs/openapi.json`,
  lockfiles, manifests and golden fixtures (`test/golden/**`) only; never hand-edit generated
  files; use `docs/archive/` only when the task needs history.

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
