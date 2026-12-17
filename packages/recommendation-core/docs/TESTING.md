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

## Legacy stage tests and CI

`src/recommendation/<stage>/` holds only `*.test.js` files. `npm run test:unit` runs them, so those
tests stay paired with the package tests in CI. The hermetic run is a separate step because it
copies and re-runs the package suite and must not include itself in the glob. Add a row to
`docs/TEST_MAP.md` when a new test pins a contract.
