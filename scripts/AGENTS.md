# AGENTS.md — scripts

Scope: `scripts/**` — the root CLIs, gates, measurements and their `scripts/lib/**` libraries and
tests. Database-facing scripts also follow [`database/AGENTS.md`](../database/AGENTS.md); package
wiring touches the layer that owns the package. Never execute a repo script to probe its flags or
behavior: read its source first.

## Do not read in full

- Large script and test files over 500 lines: `scripts/audit-pr2-test-ownership.js` (1590),
  `scripts/verify-pr2-provenance.js` (1185), `scripts/characterize-pr4.js` (1436),
  `scripts/characterize-pr5.js` (1186), `scripts/characterize-pr3.js` (852),
  `scripts/characterize-pr6.js` (775), `scripts/characterize-pr7.js` (668),
  `scripts/characterize-pr2.js` (643), `scripts/eval-scenarios.js` (888),
  `scripts/measure-orchestrator.js` (1025), `scripts/generate-presets.js` (801),
  `scripts/test-orchestrator-commit.js` (810), `scripts/measure-platform-cost.js` (651),
  `scripts/test-compatibility.js` (628), `scripts/smoke-api-role.js` (623),
  `scripts/test-layer4.js` (602); `scripts/lib/openapi-compat.js` (2336) and
  `openapi-compat.test.js` (2706), `scenario-eval.js` (1119) and `scenario-eval.test.js` (1079),
  `extraction-provenance-cli.test.js` (1147), `ci-workflow.test.js` (951),
  `extraction-edits-cli.test.js` (781), `test-ownership-audit-cli.test.js` (718),
  `extraction-manifest.js` (615), `generate-presets-cli.test.js` (527) and
  `extraction-manifest.test.js` (519). Search for the function, argument or test name and read only
  that section.
- Never hand-edit generated files: `docs/SCHEMA_REFERENCE.md` (982), `docs/DECISION_INDEX.md`
  (112), `docs/DATA_STATE.md` (90), `docs/openapi.json` (10820),
  `contract/openapi-1.14.0.json` (1 line), `apps/web/lib/api/schema.d.ts` (1851), lockfiles,
  `extraction-manifest.json` (786) and golden fixtures. Search them only.
- Decision log and shared cross-layer, historical and generated files: the complete inventory is in
  root `AGENTS.md` §2. Start with `docs/DECISION_INDEX.md`, then read only the needed decision in
  `docs/RECOMMENDATION_ENGINE_DECISIONS.md` (6435); search `DEVELOPMENT_NOTES.md` by topic; use
  `docs/archive/` only when the task needs history.
- If the task changes a file, read every affected section.

## Tests to run

- Matching test files only: `node --test scripts/lib/<name>.test.js` for the changed module or CLI
  (and its `*-cli.test.js` where one exists).
- Full `npm run test:scripts` only for shared script libraries, `.github/workflows/**`, package
  wiring or extraction tooling. This is the ordinary CI command and it runs every
  `scripts/lib/*.test.js`, including `test-ownership-audit-cli.test.js` and
  `extraction-provenance-cli.test.js`; neither file auto-skips on Windows.
- On Windows, do not use `npm run test:scripts` for a full local run. Use this explicit PowerShell
  command, which runs the full suite minus those two Git-history-heavy files:
  ```powershell
  node --test (Get-ChildItem scripts/lib/*.test.js | Where-Object { $_.Name -notin @('test-ownership-audit-cli.test.js', 'extraction-provenance-cli.test.js') } | ForEach-Object FullName)
  ```
  Run the two excluded files explicitly (`node --test scripts/lib/test-ownership-audit-cli.test.js scripts/lib/extraction-provenance-cli.test.js`) only when their tested code changed; CI still runs both via `npm run test:scripts`.
- `npm run lint:boundaries` when imports or dependencies change.
- Extraction tooling changes: `npm run verify:extraction`, `npm run verify:ownership -- --base=<sha>`
  (add `--inventory=<batch>`), and `npm run check:characterization` plus `:pr3` … `:pr7`; prefer CI
  for these Git-history checks on Windows.
- Docs only: `npm run verify:docs -- --offline`, `npm run check:doc-links`,
  `node scripts/gen-decision-index.js --check`.
