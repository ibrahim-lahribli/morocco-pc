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

## Commands

```bash
npm run test:core                                  # core package suite, no DB
node packages/recommendation-core/test/hermetic-run.js  # hermetic no-node_modules run
npm run test:unit                                  # legacy stage tests under src/recommendation/, no DB
node --test src/recommendation/<stage>/<file>.test.js   # one legacy stage test file
npm run test:coverage                              # Node's own coverage (no devDependency)
npm run eval:scenarios -- --model=<name@version>    # the 20-scenario golden matrix (TEST branch)
node scripts/verify:pi1                             # decision 23 criterion 3, pool independence
node scripts/measure-platform-cost.js               # read-only retention/assembly measurement
npm run verify:docs -- --offline                   # documentation checks
```

Comparison harnesses select a scoring model by a `name@version` **pin** (`scripts/lib/model-pin.js`;
override `--model=` or `SCORING_MODEL_PIN`). The pin fails closed on a malformed, ambiguous, INACTIVE
or unmatched pin. A pin is a selector, never an activation.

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
