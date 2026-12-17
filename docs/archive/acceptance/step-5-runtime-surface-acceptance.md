> **HISTORICAL — valid as of the tree it cites; superseded by step 6.** Superseded by: docs/OPEN_POINTS.md on 2026-12-16 (historical Step 5 acceptance record; its step-6 status note is superseded by R-35 and completed steps 6c/6d).

# Step 5 runtime surface acceptance — the §11.5 record

Covers the remaining half of R-34: a written acceptance review of the §11.5 implementation surface, with the
runtime characterization/provenance record, on a post-PR-#78 tree. It is **DB-free**: no `.env` read, no
shared, TEST or EU connection, no migration, seed or DB-writing test. The database half is recorded separately
in `docs/RECIPES/step-5-database-acceptance.md` §10.

## 1. Scope and tree

| Item | Value |
|---|---|
| Tree under test | `970af611abc9b1be0c961fb2e10f8ed604b1488f` (post PR #78, #80 and #79) |
| Branch | `docs/r34-closure` (worktree from `origin/master`) |
| Date | 2026-11-29 |
| Database contact | none |

R-34 asks for the acceptance review "on a post-PR-#78 tree". `970af61` satisfies that: it descends from
`ad7c077` (PR #78) through PR #80 (the DB acceptance record) and PR #79 (step 6a packaging only, which changes
no runtime module).

## 2. The §11.5 surface, measured

RFC §11.5 approves four subpaths. The declared `exports` map has exactly those four keys — no `./package.json`,
no deep `src` path — and is enforced through Node's real resolver from a throwaway consumer by
`scripts/lib/runtime-package-exports.test.js` (inside `test:scripts`).

| Subpath | Exports observed on `970af61` | Pinned by |
|---|---|---|
| `recommendation-runtime` (root) | `{ loaders, orchestrator, persistence }` — the namespace objects themselves, not copies | `test/index.test.js`, `test/export-surface.json` |
| `./loaders` | `loadQueryInput`, `catalogVersion`, `loadCandidates`, `selectOfferPrices`, `loadFilteringContext`, `filterCandidatesForRecommendation`, `loadScoringModel`, `loadComponentAssessments` | `test/loaders-surface.test.js` |
| `./orchestrator` | `runRecommendation`, `runRecommendationSnapshot`, `runRecommendationFullRun`, `evaluateSwapPreview`, `evaluateSwapPreviewSnapshot`, `commitSwap`, `commitSwapInTransaction`, `readCommittedSwap` | `test/orchestrator-index.test.js` |
| `./persistence` | `persistRanked`, `persistPassFacts`, `persistRejections`, `validateSelected`, `validateRejections` | `test/persistence-surface.test.js` |

`runRecommendationCommit` is deliberately not published: it is internal to `orchestrator/commit.js` and is not
one of §11.5's eight orchestrator entry points. The key sets above match §11.5 exactly; nothing beyond the
approved table is exported.

## 3. The documented transaction contract

RFC §11.5 requires every orchestrator entry point to document its transaction ownership, and every entry point
is classified as one of: owns a read transaction ending in `ROLLBACK` (`runRecommendationSnapshot`,
`evaluateSwapPreviewSnapshot`), owns a write transaction ending in `COMMIT`/`ROLLBACK`
(`commitSwapInTransaction`), or owns no transaction control (`runRecommendation`, `runRecommendationFullRun`,
`commitSwap`, `evaluateSwapPreview`, `readCommittedSwap`). The contract is written in
`packages/recommendation-runtime/docs/ORCHESTRATOR_ENTRY_POINTS.md` and the module headers, and is exercised by
`test/transaction-ownership.test.js` and `test/transaction-behavior.test.js` (both inside `test:runtime`).
Runtime never creates, closes or releases the client.

## 4. Characterization and provenance

```
npm run verify:extraction
verify-pr2-provenance: PASS - 70 declared move(s) across 12 batch(es); 70 blob-identical; 6 fixture origin(s) verified

npm run check:characterization        characterize-pr2: OK - behaviour matches the pre-move baseline
npm run check:characterization:pr3    characterize-pr3: OK - behaviour matches the pre-move baseline
npm run check:characterization:pr4    characterize-pr4: OK - behaviour matches the pre-move baseline
npm run check:characterization:pr5    characterize-pr5: OK - the current implementation reproduces the frozen retention behaviour
npm run check:characterization:pr6    characterize-pr6: OK - the current implementation reproduces the frozen scoring behaviour
npm run check:characterization:pr7    characterize-pr7: OK - the current implementation reproduces the frozen explanation and as-of behaviour
```

## 5. Gates run on this tree

Offline, on `970af61`, one sequence, stopping at the first red (none occurred).

| # | Command | Exit | Measured result | Duration |
|---|---|---|---|---|
| 0 | `npm ci` | 0 | 157 packages | 4 s |
| 1 | `npm run verify:extraction` | 0 | PASS — 70/70 moves, 12 batches, 6 fixture origins | 22.5 s |
| 2 | `npm run check:characterization` | 0 | OK | 0.58 s |
| 3 | `npm run check:characterization:pr3` | 0 | OK | 0.57 s |
| 4 | `npm run check:characterization:pr4` | 0 | OK | 0.55 s |
| 5 | `npm run check:characterization:pr5` | 0 | OK | 0.56 s |
| 6 | `npm run check:characterization:pr6` | 0 | OK | 0.58 s |
| 7 | `npm run check:characterization:pr7` | 0 | OK | 0.55 s |
| 8 | `npm run test:core` | 0 | 697 tests — 695 pass, 2 skipped (file-symlink cases, EPERM on Windows), 0 fail | 1.5 s |
| 9 | `npm run test:runtime` | 0 | 307 tests — 306 pass, 1 skipped (broken-symlink fixture, EPERM on Windows), 0 fail | 2.8 s |
| 10 | `npm run test:database-guard` | 0 | 15/15 pass | 0.6 s |
| 11 | `npm run test:unit` | 0 | 778/778 pass | 1.7 s |
| 12 | `npm run test:scripts` | 0 | 970/970 pass | 153.1 s |
| 13 | `node scripts/gen-decision-index.js --check` | 0 | index up to date | 0.08 s |
| 14 | `npm run verify:docs -- --offline` | 0 | 9 checks PASS, `verify-docs: OK` | 0.8 s |
| 15 | `npm run lint:boundaries` | 0 | no violations, 663 modules / 2040 dependencies (12 known ignored) | 2.5 s |

The three skips are platform skips, not disabled assertions. In `packages/recommendation-core/test/purity.test.js`
the cases at `:431` and `:485` call `trySymlink` (`:130`), which skips with `symbolic links are not permitted on
this platform (EPERM)` when Windows refuses the file symlink; in
`packages/recommendation-runtime/test/composite-lifecycle.test.js` the case at `:949` skips at `:956` with
`this platform/checkout does not allow creating symlinks (EPERM)` when the broken-symlink fixture cannot be
created. They are local-Windows only: the Linux `unit-and-docs` job of run **46299057693** (CI run #733, `push`,
head `1147aa9`) reports `test:core` **697 tests / 697 pass / 0 skipped**, the hermetic run **697 / 697 / 0
skipped**, and `test:runtime` **307 tests / 307 pass / 0 skipped**. CI is the authoritative figure; a local
Windows run must never be reported as 697/697 or 307/307.

## 6. What this proves — and what it does not

It proves that on `970af61` the §11.5 subpaths and key sets are exactly the approved ones, the transaction
contract is documented and exercised, every declared move is blob-identical to its batch baseline (the
manifest then read 70/70; after step 6c's four recorded edits it reads **66 blob-identical plus 4 recorded
edits** in `step-5-w3-orchestrator`, re-verified 2026-12-02 on `faca77c`), and every
characterization fixture still reproduces the pre-move behaviour.

It does **not** prove database behaviour (that is §10's record, on tree `ad7c077`), a deployed HTTP surface,
engine quality or performance, or an image build. It does not review step 6's unfinished half: `apps/api/src/engine.js`
still imports `src/recommendation/**`, and the three composites remain under R-33's step-6 removal obligation.

## 7. R-34 closure

R-34's closure condition has two halves, both now recorded: the DB half (runbook §10, tree `ad7c077`, owner
acceptance 2026-11-29, deviations D1-D4) and this §11.5 surface + characterization/provenance review (this
record, tree `970af61`). R-34 is therefore **CLOSED 2026-11-29**.

The acceptance branch `acceptance-step5-20261129` (`br-soft-sky-axngmlry`) was deleted on 2026-11-29; the
deletion is recorded in `docs/RECIPES/step-5-database-acceptance.md` §10.1.

Step 6 and R-33 remain open and are **not** closed by this record. R-40 is **CLOSED 2026-11-29**: run
`46259593229` (CI run #730), event `schedule`, branch `master`, head
`970af611abc9b1be0c961fb2e10f8ed604b1488f`, dated 2026-11-29 11:55:12 UTC, completed successfully with every
`recurring-gates` step `success` (offer freshness, offer provenance, catalog identity, deferred rules, migration
replay `--test-db`, DB-backed API tests, the DB round-trip band, and the assessment-age step). That head descends
from `f0f489a` (12 commits ahead, no divergence). Three limits bound the evidence: it covers `970af611` only; the
assessment-age step is warning-only (`continue-on-error: true`, `set +e` plus `::warning`, and never `--strict`);
and the nightly reads the shared dev database read-only in four gates while writing only the TEST branch.
R-40 re-opens if a scheduled `recurring-gates` run on `master` fails.

**Provenance re-verified 2026-12-02.** Step 6c (PR #87, head `faca77c`) changed the provenance manifest
through four recorded edits in batch `step-5-w3-orchestrator`; `npm run verify:extraction` PASSes on that
tree at 66 blob-identical + 4 recorded edits (12 batches, 6 fixture origins). The §11.5 subpath set and the
characterization fixtures are unchanged, so R-34's re-open clause is not triggered and R-34 stays CLOSED.
The §4/§5 gate outputs above remain the dated 2026-11-29 measurement on `970af61`.
