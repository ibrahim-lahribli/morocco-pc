# AGENTS.md — scripts

Scope: `scripts/**` — the root CLIs, gates, measurements and their `scripts/lib/**` libraries and
tests. Database-facing scripts also follow [`database/AGENTS.md`](../database/AGENTS.md); package
wiring touches the layer that owns the package. Never execute a repo script to probe its flags or
behavior: read its source first.

## Do not read in full

- Large script and test files: `scripts/audit-pr2-test-ownership.js`,
  `scripts/verify-pr2-provenance.js`, `scripts/characterize-pr2.js` through
  `scripts/characterize-pr7.js`, `scripts/eval-scenarios.js`, `scripts/measure-orchestrator.js`,
  `scripts/generate-presets.js`, `scripts/test-orchestrator-commit.js`,
  `scripts/measure-platform-cost.js`, `scripts/test-compatibility.js`, `scripts/smoke-api-role.js`,
  `scripts/test-layer4.js`; `scripts/lib/openapi-compat.js`, `openapi-compat.test.js`,
  `scenario-eval.js`, `scenario-eval.test.js`, `extraction-provenance-cli.test.js`,
  `ci-workflow.test.js`, `extraction-edits-cli.test.js`, `test-ownership-audit-cli.test.js`,
  `extraction-manifest.js`, `generate-presets-cli.test.js` and `extraction-manifest.test.js`.
  Search for the function, argument or test name and read only that section.
- Never hand-edit generated files: `docs/SCHEMA_REFERENCE.md`, `docs/DECISION_INDEX.md`,
  `docs/DATA_STATE.md`, `docs/openapi.json`, `contract/openapi-1.14.0.json`,
  `apps/web/lib/api/schema.d.ts` and lockfiles. Search them only. Update `extraction-manifest.json`
  and captured golden outputs only through their owning workflows.
- Shared cross-layer long or generated documents: follow the reading rules in root `AGENTS.md` §2.
  If the task changes a file, read every affected section.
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
