# Testing the recommendation core

The core package is DB-free and dependency-free. Its suite runs on Node's built-in test runner.

## Commands

| Command | Scope |
|---|---|
| `npm run test:core` | `packages/recommendation-core/test/*.test.js` |
| `cd packages/recommendation-core && npm test` | Same package suite from the package directory |
| `node packages/recommendation-core/test/hermetic-run.js` | Copies package files to a temp tree outside the repo, fails if `node_modules` is reachable, then runs the package suite |
| `npm run test:unit` | Legacy tests under `src/recommendation/**` (core and runtime stage tests) |
| `node --test src/recommendation/<stage>/<file>.test.js` | One legacy stage test file |

## What the package suite proves

- `purity.test.js` with `purity-scanner.js`: every file under `src/` avoids DB/clock/randomness/
  environment access and does not mutate inputs.
- `index.test.js` with `export-surface.json`: the entry surface matches the approved namespaces
  and `package.json#exports`.
- `surface.test.js`: each namespace pins its exported keys.
- `characterization.test.js`: replay of the recorded `pr2-characterization.json` fixture against
  the extracted implementation, field for field. A difference is an unexplained behavior change;
  never regenerate the fixture to make it pass.
- Module suites: candidates, compatibility pairs, filter, pool, ranking, retention, scoring,
  explanation, offers/as-of.

## Rank -> select -> explain golden (R-31)

`src/recommendation/orchestrator/full-run.golden.test.js` pins the second half of the pipeline
(`rankBuilds` -> `selectArchetypes` -> `explainSelection`) that `full-run.js` runs between the
snapshot and commit. It replays the committed first-half outputs in `test/golden/expected/<ID>.json`
using the scenario manifest `test/golden/second-half/scenarios.json` and the captured expectations in
`test/golden/second-half/expected/<ID>.json`. It is DB-free, clock-free and deterministic; the three
stages are called directly because `full-run.js`'s only database contact wraps them.

It pins, exactly:

- `rankBuilds`: every ranked entry's `rank`, `build_score`, `total_price`, `compatibility_status` and
  `signature`, plus `top_n`'s length and the ranks it selects. The signature carries one
  `ROLE:product_id:variant` segment per `EXPANSION_ORDER` role, so component identity is pinned
  without embedding the whole build.
- `selectArchetypes`: the ordered archetypes projected to `strategy_key`, `persisted_rank`,
  `build_score`, `total_price`, `compatibility_status` and `signature`, plus the whole ordered
  `reason_codes` array (degradation order, never sorted).
- `explainSelection`: the same projection again (order and values survive Engine 6), with
  `explanation` asserted only as a non-empty string.
- `explanation_facts`: the structured data behind the explanation string, derived from
  `build-facts` (never parsed from prose): the budget amount and currency, each explained entry's
  build currency, the dominant contribution's role and type, the UNKNOWN roles in
  `EXPANSION_ORDER`, and the BIOS requirement versions (`min_bios_version`) in first-seen,
  de-duplicated order. A handcrafted BIOS-bearing case pins a non-empty BIOS requirement list and
  its order, plus UNKNOWN role order.

It excludes the named free-text field `explanation` (`TEXT_EXCLUDED_FIELDS`); the test rejects any
entry key outside the pinned projection and that exclusion list (plus the by-reference `build`).
The presence and literal rendering of each explanation clause are not asserted; only the
structured facts behind them are pinned. What remains unpinned is the prose: clause labels, clause
order and separators in the explanation string. Currency is `MAD` in every scenario (R-20 single currency, no discriminating case), so the
pinned currency values cannot catch a currency-formatting defect against another currency.
Generated ids (`build_candidate_ids`, `recommendation_result_ids`), `engine_version` and timestamps
are out of scope: `randomUUID()` and `engine_version` belong to persistence / `full-run.js`, and the
three stages read no clock. `ranked`, `archetypes` and `reason_codes` are pinned as ordered arrays,
never sorted.

`node test/golden/second-half/capture.js --check` (the default) re-runs the three stages and
byte-compares against the committed second-half expected files; it NEVER writes. To regenerate after
a genuine capture bug, report it and run `--write --out=<dir>` (a populated output directory also
requires `--force-recapture`), review the diff, then copy the files into
`test/golden/second-half/expected/`. Captured outputs are never regenerated automatically; changing an
assertion to match new output is never allowed.

## Legacy stage tests and CI

`src/recommendation/<stage>/` holds only `*.test.js` files. `npm run test:unit` runs them, so those
tests stay paired with the package tests in CI. The hermetic run is a separate step because it
copies and re-runs the package suite and must not include itself in the glob. Add a row to
`docs/TEST_MAP.md` when a new test pins a contract.
