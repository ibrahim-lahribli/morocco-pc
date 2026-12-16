# Recipe: add a pipeline stage

Pure stages are modules under `packages/recommendation-core/src/`; package tests live under `packages/recommendation-core/test/`, legacy stage tests stay under `src/recommendation/<stage>/`, and composition lives in the runtime orchestrator.

1. Read `AGENTS.md` §4–§5 (stage layout, purity rule) and
   `packages/recommendation-core/docs/ARCHITECTURE.md` §2 (pipeline order) first.
2. Create `packages/recommendation-core/src/<stage>/` with:
   - the pure implementation module(s) — no DB access, no clock, no randomness, no input
     mutation; deepFreeze outputs (children before container);
   - a boundary `index.js` barrel with a header comment stating inputs/outputs/ownership
     (the exception: `persistence/` has no barrel — imported via `persist-ranked` directly).
3. DB access goes ONLY in a loader (`*/loader.js` or `query/`) or the orchestrator.
4. Wire it into the composition in `packages/recommendation-runtime/src/orchestrator/run.js` (read pass) or `full-run.js`
   (snapshot → rank → select → explain → commit) — never inside engine modules.
5. Add package tests under `packages/recommendation-core/test/` and, where the legacy layout still
   applies, `*.test.js` under `src/recommendation/<stage>/` and nothing else there — check 6 in
   `scripts/verify-docs.js` fails on any non-test file and lists the stage directories in `STAGES`.
6. Write the stage's tests; add a row to `docs/TEST_MAP.md` for any contract it pins.
7. Update `CONTEXT.md` stage list and the architecture §2 table in the same session.

Verify:

```bash
npm run test:core
npm run test:unit
npm run verify:docs -- --offline   # engine-layout PASS: stage dirs hold only *.test.js
```
