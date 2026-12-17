# Recommendation core modules and exports

The package entry `src/index.js` exports nine namespaces by hand (no spreads). The public
subpath map in `package.json#exports` exposes the same namespaces plus `./errors`.

## Namespace map

| Namespace | Subpath | Source directory | Main exports |
|---|---|---|---|
| `candidates` | `./candidates` | `src/candidates/` | role/category vocabulary, candidate errors, `createCandidateSelectionInput`, `createCandidate`, `selectCandidatePool`, `compareCandidates` |
| `compatibility` | `./compatibility` | `src/compatibility/` | statuses, reason codes, `createCompatibilityResult`, `aggregateCompatibilityResults`, and the CPU/cooler/RAM/case/GPU pair evaluators |
| `filtering` | `./filtering` | `src/filtering/` | `filterCandidates`, `CANDIDATE_STATUSES`, `buildIntegratedGpuPresentMap` |
| `assembly` | `./assembly` | `src/assembly/` | input validation, price lookup, `resolveGpuRequirement`, `assembleBuilds`, `evaluateBuild`, `evaluateBuildReplacement` |
| `ranking` | `./ranking` | `src/ranking/` | `rankBuilds`, `TOP_N_PERSISTED`, `selectDiverseTop`, `selectArchetypes`, `PERFORMANCE_FLOOR`, `STRATEGIES` |
| `retention` | `./retention` | `src/retention/` | `retainTopKPerRole`, `excludedCpuProductIds`, `computeBudgetFloor`, `computeRoleTargets`, resolution multipliers |
| `scoring` | `./scoring` | `src/scoring/` | configuration validation, `listUseCases`, `selectAssessmentRow`, effective/candidate/build scoring and contributions |
| `explanation` | `./explanation` | `src/explanation/` | `explainSelection`, `deriveReasons`, reason codes/order |
| `offers` | `./offers` | `src/offers/as-of.js` | `parseAsOf` |

`./errors` resolves to `src/candidates/errors.js` (`CandidateSelectionError`, error codes).

## File map

- `src/candidates/`: `roles.js`, `errors.js`, `candidate.js`, `input.js`, `select.js`.
- `src/compatibility/`: `statuses.js`, `reason-codes.js`, `result.js`, `aggregate.js`, and one file
  per pair family (`cpu-motherboard.js`, `cooler*.js`, `memory*.js`, `case-radiator.js`, `gpu.js`).
- `src/filtering/`: `filter.js`, `igpu-map.js`.
- `src/assembly/`: `input.js`, `gpu-input.js`, `gpu-policy.js`, `prices.js`, `assemble.js`,
  `pipeline.js`.
- `src/ranking/`: `rank.js`, `select-diverse.js`, `select-archetypes.js`.
- `src/retention/`: `retain.js`, `budget-floor.js`, `targets.js`, `igpu-pool.js`.
- `src/scoring/`: `configuration.js`, `use-cases.js`, `effective-score.js`, `candidate-score.js`,
  `build-score.js`.
- `src/explanation/`: `build-facts.js`, `reasons.js`, `explain.js`.
- `src/offers/`: `as-of.js`.

## Dependency and boundary rules

1. Pure only: no `pg`, `dotenv`, `fs`, `http` or `process.env` in `src/`.
2. Inputs are never mutated; deterministic ordering and fixed code-unit tie-breaks only.
3. Core imports relative paths inside itself and nothing else; runtime imports core's public
   entry points; the API reaches the engine only through package specifiers.
4. Each namespace publishes a hand-written `index.js` barrel; adding a file does not
   automatically export it. `test/export-surface.json` and `test/purity.test.js` gate the surface.

## Legacy test tree

`src/recommendation/<stage>/*.test.js` remains as the legacy stage-test location beside the old
paths. It holds only `*.test.js` files (no implementation, no barrels) and is enforced by
`verify-docs.js` check 6 through `scripts/lib/engine-layout.js`. Stages: `assembly`, `candidates`,
`filtering`, `offers`, `orchestrator`, `persistence`, `query`, `ranking`, `scoring`. The package's
own suite lives in `packages/recommendation-core/test/`.
