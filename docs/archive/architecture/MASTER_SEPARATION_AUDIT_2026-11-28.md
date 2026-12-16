Superseded by: docs/README.md on 2026-12-16 (dated separation audit record).

# Separation audit — `master` at `a74539a` (2026-11-28)

**Status:** dated audit record, read-only. **Not** an architecture decision, not a new source of truth. Its correction plan (§9) was **applied on 2026-11-28**; §9.1 records each item's status and the gate result.
Where this file disagrees with the tree, the tree wins; where it disagrees with an approved decision,
the decision wins. Its purpose is to state what was genuinely separated at one commit, what was
verified, and what the documentation has since corrected (§9.1).

**Audited commit (the audited code baseline):** `a74539ab550041dd7b23cf0287587484fde30d70` (`master` = `origin/master`, clean tree at the time of the audit).
**Scope:** the audit is of the code at `a74539a`; every commit merged after it is documentation-only, so no finding here depends on a later SHA.
**Method:** `git` read-only (`rev-parse`, `ls-tree`, `ls-remote`, `merge-base`, `log`, `status`),
`gh` read-only (`pr view`, `pr list`, `run list`, `run view --log`), and file inspection.
**No** database contact, **no** `.env` read, **no** repo script executed, **no** file or ref changed
except the creation of this document.

---

## 1. Executive summary

At this commit the programme has achieved **code-level packaging separation of the pure domain, the
DB-backed half, and the write guard**, and has achieved **no deployment separation, no ingestion
application, and no second frontend on `master`**.

The W3 orchestrator move is fully landed and verified at this exact SHA: `verify:extraction` reports
**70 / 70** blob-identical moves across 12 batches, `test:runtime` 307/307, `test:core` 697/697 with the
hermetic run PASS.

The most serious finding is documentation. Every status document on `master` still describes the W3 move
as an unmerged branch ("PR #72, unmerged", "`master` = `f1658d9`", "15 of 23 runtime modules"), while the
tree carries all 23 and **both** PR #72 and PR #75 are merged. `packages/AGENTS.md` additionally calls the
composite barrels "open, not approved", contradicting the owner approval recorded in RFC §21.4,
`docs/OPEN_POINTS.md` R-33 and `MIXED_BARRELS.md` §5.4. **Corrected 2026-11-28:** all sixteen planned corrections (C1-C16) are applied and C17 is recorded; `npm run verify:docs -- --offline` answers `verify-docs: OK` (§9.1).

Requirement inventory (§3): **20 requirements — 12 COMPLETE, 1 IMPLEMENTED — NOT VERIFIED, 1 PARTIALLY
COMPLETE, 6 NOT IMPLEMENTED** (60 / 5 / 5 / 30 %). The percentage is derived from that inventory only.

The architecture is coherent enough to continue: the dependency direction holds and the gates are real.
What blocks the next phase is the unreconciled documentation and the unrun Step 5 acceptance review.

---

## 2. Audited baseline

| Item | Measured value |
|---|---|
| Repository root | `C:/projects/morocco-pc - Copy` |
| Branch / `HEAD` | `master` / `a74539ab550041dd7b23cf0287587484fde30d70` |
| `master` | `a74539ab550041dd7b23cf0287587484fde30d70` |
| `origin/master` (`ls-remote`) | `a74539ab550041dd7b23cf0287587484fde30d70` |
| Ahead / behind | `0  0` (`git rev-list --left-right --count origin/master...master`) |
| Working tree | clean (`git status --porcelain` → 0 lines) |
| Parents of `HEAD` | `0faadd8273b5af8a582e0bbf2bef9b7395053dc0` (PR #73) + `c31e63efd7e9d3ddc02a4df04ee3cfb4d392d15b` (PR #75 head) |
| PR #75 | MERGED 2026-11-28T19:29:13Z, merge commit `a74539a…`, base `master` |
| PR #72 | MERGED 2026-11-27T03:29:05Z, recorded merge commit `cfd799b…` |
| Ancestry | `598e442…` (W3 baseline) **is** an ancestor (exit 0); `cfd799b…` **is not** (exit 1) |

**History note, recorded not resolved.** PR #72's recorded merge commit `cfd799b` is not in `master`'s
ancestry. PR #75 merged the same branch head (`c31e63e`, also `refs/pull/72/head`) onto `0faadd8`, so the
W3 work reaches `master` through #75, and origin holds `refs/heads/backup/master-before-w3-reset` at
`cfd799b`. Documents written before 2026-11-28 describe "unmerged"; they were not updated when both
merges landed.

---

## 3. Separation requirement matrix

| ID | Requirement (RFC) | Implementation | Evidence at `a74539a` | Status |
|---|---|---|---|---|
| SEP-001 | A1–A6 + Option B approved (§21.1) | decision record | RFC §21.1; PR #23 `0bcb6e3` | COMPLETE |
| SEP-002 | Documentation cleanup, root = navigation (step 2) | `docs/**` restructure | RFC §16.7; 70 docs in 20 directories | COMPLETE (structure; content drift is §7) |
| SEP-003 | Three manifests + installable guard (step 3a) | `packages/{core,runtime,database-guard}` | `test:database-guard` 15/15; `apps/api/Dockerfile:56-57` | COMPLETE |
| SEP-004 | One contract file + snapshot/generator/drift/Git-ref gates (step 3b) | `contract/openapi-1.10.0.json` (only copy) | `check:contract`; `check-openapi-compatibility --base=origin/master`; `openapi-snapshot.test.js`; `apps/web` `gen:api-types` reads that path | COMPLETE |
| SEP-005 | Core boundary harness + hermetic proof (§11.6) | purity gate, export snapshot, hermetic runner | `test:core` 697/697; `hermetic core run: PASS` | COMPLETE |
| SEP-006 | 47 pure file moves, 9 namespaces (§11.2) | `packages/recommendation-core/src/**` | batches pr2–pr7 = 21+7+4+5+5+5 = **47/47**; 9 namespaces; 11 `exports` keys | COMPLETE |
| SEP-007 | 23 runtime modules moved (step 5) | `packages/recommendation-runtime/src/**` incl. `orchestrator/` (8) | batches w1 10 + w2 5 + w3 8 = **23/23**; `test:runtime` 307/307; 60 identity shims under `src/recommendation` | COMPLETE |
| SEP-008 | §11.5 surface + `exports` map | `.`, `./loaders`, `./orchestrator`, `./persistence` | surface/index/orchestrator/persistence tests; `scripts/lib/runtime-package-exports.test.js` | COMPLETE |
| SEP-009 | Split the three mixed barrels (§6.4) | 3 composites remain under a scoped owner exception | RFC §21.4 (Option A, 2026-11-26); `composite-lifecycle.test.js`; `MIXED_BARRELS.md` §5.4; R-33 | PARTIALLY COMPLETE |
| SEP-010 | API migration (step 6) | absent | `HEAD:apps/api/package.json` does not exist; `apps/api/src/engine.js` requires six `../../../src/recommendation/*` barrels (13 specifier lines) | NOT IMPLEMENTED |
| SEP-011 | V2 lands on `master` (step 7) | absent | `git ls-tree HEAD apps/` → `api`, `web`; `HEAD:apps/web-v2` absent | NOT IMPLEMENTED |
| SEP-012 | V2 parity (step 8) | absent | no `apps/web-v2` on `master` | NOT IMPLEMENTED |
| SEP-013 | `apps/offer-ingestion/` (§12) | absent; ingestion still `src/recommendation/ingestion/` | `apps/` listing; RFC §19.4.2 | NOT IMPLEMENTED |
| SEP-014 | One database, four logical domains, owned tooling (§10) | 23 migrations, 32 seeds, guard | `database/migrations` = 23; `database/seeds` = 32; `packages/database-guard` | COMPLETE |
| SEP-015 | Contract ownership + versioning (§15) | v1.10.0, 10 documented paths | contract `info.version`; 10 `paths` keys; 11 route registrations (`GET /v1/docs/json` is undocumented); compatibility gate | COMPLETE |
| SEP-016 | Deployment separation (step 10) | absent | one root-context Dockerfile; `render.yaml`; `autoDeployTrigger: off`; web never deployed | NOT IMPLEMENTED |
| SEP-017 | Step 5 acceptance review incl. §19.3 DB suite | runbook only, no result | `docs/RECIPES/step-5-database-acceptance.md` (operator-only); no acceptance record | IMPLEMENTED — NOT VERIFIED |
| SEP-018 | Frontend/backend boundary | `apps/web` own package + generated types | 0 references to `src/recommendation` or `packages/recommendation` in its TS; `check:api-types` | COMPLETE |
| SEP-019 | Gate-enforced pure/impure split | purity gate + runtime boundary gate + `lint:boundaries` | `test:core` purity suite; `test/boundary.test.js`; `export-surface.json` | COMPLETE |
| SEP-020 | Retire identity shims | absent (60 shims) | 60 files matching the shim re-export form under `src/recommendation` | NOT IMPLEMENTED |

---

## 4. Implementation timeline

| Date | PR / commit | Delivered |
|---|---|---|
| 2026-11-11 | #23 `0bcb6e3` | RFC published (record only) |
| 2026-11-11 | #27 `3e2f13e` | guard → `packages/database-guard`, path-only Docker corrections |
| 2026-11-11 | #24 `ffd336c` | documentation restructure (§16.7) |
| 2026-11-15 | #29 `56cbb692` | core boundary harness (no moves) |
| 2026-11-16 | #32 `aa7b398` | core batch pr2 — 21 moves |
| 2026-11-18 | #36 `57bca1c` | assembly — 7 moves |
| 2026-11-19 | #41 `43fd8c8` | ranking — 4 moves |
| 2026-11-19 | #44 `1a9d8cf` | retention — 5 moves |
| 2026-11-19 | #45 `0f86f53` | scoring — 5 moves |
| 2026-11-20 | #49 `2569647` | explanation + `offers/as-of` — 5 moves; core complete at 47 |
| 2026-11-20 → 24 | #50, #57, #60, #61, #63, #64, #65, #66, #67 | runtime W1 (10) + W2 (5) + W3 preparation |
| 2026-11-27 | #73 `0faadd8` | operator runbook for the Step 5 DB acceptance |
| 2026-11-27 | #72 `cfd799b` | W3 branch merged — merge commit is **not** in today's ancestry |
| 2026-11-28 | **#75 `a74539a`** | re-merge of head `c31e63e`: W3 8/8, composites, lifecycle gate; `verify:extraction` 70/70 |

---

## 5. Architecture review

**Genuinely separated (code).** The pure domain (9 namespaces, zero third-party dependencies,
purity-scanned, hermetic-verified) and the DB-backed half (loaders, persistence, orchestrator over one
injected `pg`-compatible client that never owns a pool) are separate packages with an enforced
`runtime → core` direction, plus a support package for the write target. `apps/web` is an independent
package that consumes only the contract.

**Still coupled.** `apps/api` reaches into `src/recommendation/**` by relative path (six barrels plus
persistence). `src/recommendation/**` still holds 60 shims and `ingestion/`. The API owns the pool and one
SQL repository; the runtime owns query execution and transaction control — documented, correct, and not
yet expressed as a package dependency.

**Planned only.** The ingestion application, V2 on `master`, V2 parity, the deployment boundary, V1
retirement.

**Form of separation achieved: code/packaging separation with deliberately shared runtime and deployment.**
There is no independently deployable component, no independent versioning and no network boundary between
runtime and core — by design (§17.4). Describing the projects as separated services would be false at this
SHA.

**Constraining legacy dependency.** The byte-identical move policy is what produced the three composite
barrels and what defers shim retirement; both are scheduled into step 6 by the owner decision.

---

## 6. Verification matrix

All rows are at `a74539ab550041dd7b23cf0287587484fde30d70` unless stated.

| Verification | Result | Evidence | Scope | Limitation |
|---|---|---|---|---|
| `ci` run `46181413782` | success — unit-and-docs success, ephemeral-eval success, recurring-gates skipped | `gh run view --json jobs` | push on `master` | nightly gates did not run for this SHA |
| `test:unit` | 778 / 778, 0 fail | CI log | engine unit, DB-free | not run locally |
| `test:scripts` | 970 / 970, 0 fail | CI log | gate/CLI suites incl. package-resolver gates | — |
| `test:database-guard` | 15 / 15 | CI log | guard package | — |
| `test:core` + hermetic | 697 / 697; `hermetic core run: PASS` | CI log | purity, surface, hermetic copy | 2 symlink cases skip on Windows |
| `test:runtime` | 307 / 307 | CI log, step "package harness (step 5)" | boundary, surface, transaction ownership, composites | DB-free only |
| `verify:extraction` | **70 / 70** blob-identical, 12 batches, PASS | CI log | provenance vs manifest baselines | byte-identity, not behaviour |
| `check:characterization` pr2–pr7 | all steps green | CI job | pre-move behaviour replay | job-level green; per-batch text not quoted |
| `verify:ownership` (6 baselines) | all PASS; PR2 319→345 tests, 989→1024 assertions | CI log | test ownership | — |
| `test:api` | 193 / 193 | CI log | HTTP, `fastify.inject` | — |
| `gen-decision-index --check`, `verify-docs --offline` | steps green | `ci.yml:151-152` | doc claims | gate scope is narrower than §7 |
| Ephemeral migrations + seeds | 001–023 applied, seeds applied | CI log (`localhost:5432/morocco_eval`) | ephemeral Postgres | not Neon |
| Golden scenario harness | 86 rows: 82 PASS / 3 EXPECTED-RED / 1 UNKNOWN; `RESULT: EXPECTED-RED … exit 0`; residue 0 | CI log | 21 scenarios, `launch-v2@2.5.0` | 3 expectations unreviewed (R-12) |
| Loader identity / order | 22 / 22 | CI log | loader SQL shape | — |
| `test:api:db` | 20 passed, 0 failed | CI log | HTTP vs ephemeral Postgres | not the orchestrator acceptance suite |
| `api-image` run `46181413750` | image success | `gh run view` | image build + container gate | no negative-build proof |
| Step 5 DB acceptance (§19.3) | **NOT RUN** | runbook exists, no result | operator-only | acceptance unverifiable |
| Deployed behaviour of this SHA | **NOT VERIFIED** | EU host records `engine_version: "d2de4fb"`; `autoDeployTrigger: off` | production | `a74539a` is not what the beta serves |

No older run is presented as verification of this SHA: both cited runs are `--commit a74539ab…`.

---

## 7. Documentation inventory and consistency

Precedence exists (`AGENTS.md` §3: code + migrations > decision log > architecture design > `CONTEXT.md` >
`DEVELOPMENT_NOTES.md`), but it does not name the RFC, `README.md`, `AGENTS.md` or `OPEN_POINTS.md`.

| Document | Authority | Last updated | Accuracy | Conflicts |
|---|---|---|---|---|
| `docs/architecture/SYSTEM_ARCHITECTURE_AND_PROJECT_SEPARATION_RFC.md` | highest for design | Revision 19, 2026-11-26 | **stale status**: W3 as branch, `master` `f1658d9`, 15/23, §27 "not merged" | contradicts tree and `gh` |
| `AGENTS.md` | agent entry point | post-#75 edit | "PR #72, unmerged"; "PR #72 awaits review" | same |
| `CONTEXT.md` | current state | 2026-11-25/26 bullets | same "unmerged"; `test:runtime` 173 "on master"; "ten `/v1` paths" | ten documented paths, eleven registered routes (measured) |
| `README.md` | orientation | 2026-11-26 | "`master` is `f1658d9`"; 774/963/697/173 | actual 778/970/697/307 |
| `packages/AGENTS.md` | package rules | undated | "One deviation is open, **not approved**" | contradicts RFC §21.4, R-33, `MIXED_BARRELS.md` §5.4 |
| `packages/recommendation-runtime/docs/MIXED_BARRELS.md` | F1 record | §5.4, 2026-11-26 | accurate | — |
| `docs/OPEN_POINTS.md` | open work | measured 2026-11-26 | R-33 accurate; **no row** for W3 merge, step 6, step 7, step 10 | incomplete, not wrong |
| `docs/ROADMAP.md` | platform programme | 2026-11-06 | correct in scope; `engine 982` / `scripts 823` stale | minor |
| `docs/development/extraction-workflow.md` | procedure | header 2026-11-19 | "current head `1a9d8cf`"; "pr6 not merged" | stale twice over |
| `docs/api/CONTRACT.md` | HTTP surface | status 2026-10-23 | contract facts correct (v1.10.0); "9 passed" now 20 | minor |
| `docs/DECISION_INDEX.md` | generated | "Generated 2026-11-11" | gate green | date/line note only |

**Outdated claims:** the "unmerged" family; `master = f1658d9`; "15 of 23"; `test:runtime` 173;
`test:unit` 982 / `test:scripts` 823 as current; "ten `/v1` paths"; extraction-workflow's head;
CONTRACT.md's status date.

**Missing information:** no record that PR #75 merged; no Step 5 acceptance status; no `OPEN_POINTS` rows
for steps 6–12; `§2.3` never updated after the moves; §23.4's contradictions register not extended.

**Contradictions:** (a) composites approved (RFC, `MIXED_BARRELS`, R-33) vs "not approved" (three docs);
(b) GitHub records PR #72 MERGED while four documents call it unmerged; (c) `master` is `a74539a` in git
and `f1658d9` in three documents.

---

## 8. Architecture diagram review

There is **no image asset** in the repository for this architecture; the diagrams are the ASCII blocks in
RFC §5.1–5.3 plus the §5 dependency table.

| Diagram | Problem | Required correction |
|---|---|---|
| §5.1 "Runtime today (CURRENT)" | Misrepresents the current tree: shows one `src/recommendation/` engine tree, though the implementation now lives in `packages/{recommendation-core,recommendation-runtime,database-guard}` with `src/recommendation/**` reduced to 60 shims. V2 appears in a CURRENT diagram although it exists only on `feature/v2-design` (annotated, but visually equal-weighted). | Redraw: API → 6 shim barrels → runtime package (loaders/persistence/orchestrator) → core package (9 namespaces) → Postgres; add a dashed "shim layer (60 files)" band; put V2 in a dashed box outside `master`. |
| §5.2 "Target with Option B (PROPOSED)" | Mixes achieved and unachieved states with no markers: core, runtime and guard exist; `apps/offer-ingestion` does not; API → runtime does not (step 6 not started). | Annotate every node `IMPLEMENTED` / `PARTIAL` / `ABSENT`; make target-only edges dashed. |
| §5.3 build/deployment topology | Accurate for the API image; the two frontend boxes are "never deployed" only in prose. | Add explicit "not deployed" markers. |

A diagram must not imply a future architecture already exists — nor, as §5.1 now does, that the old one
still does.

---

## 9. Documentation correction plan

### 9.1 Correction status — applied 2026-11-28

Every planned correction has been applied in a **docs-only** change: no source, schema, contract, workflow,
test or generated file was touched, and no database was contacted. Verification after the final edit:
`npm run verify:docs -- --offline` → **`verify-docs: OK`** (exit 0), `node scripts/gen-decision-index.js --check`
clean, `git diff --check` clean, and CRLF preserved on every edited file.

Two items needed correction during the validation pass: the audit's own "11 paths" figure was wrong — the
contract documents **10** paths while the API registers **11** routes, the extra being `GET /v1/docs/json` — and
`packages/recommendation-runtime/docs/LOADERS_AND_TRANSACTIONS.md` carried one more "PR #72 unmerged" line that
the plan had missed.

| # | Status (2026-11-28) | Landed in |
|---|---|---|
| C1 | APPLIED | RFC status line + §28 |
| C2 | APPLIED | RFC §19.1 row 5 |
| C3 | APPLIED | RFC §27 heading, §27.1 items 1-2 |
| C4 | APPLIED | RFC §11.2 |
| C5 | APPLIED | RFC §2.3 |
| C6 | APPLIED | RFC §5.1, §5.2, §5.3 |
| C7 | APPLIED | `AGENTS.md` §1 |
| C8 | APPLIED | `CONTEXT.md` §5 |
| C9 | APPLIED, statement corrected | `CONTEXT.md` §6 and `docs/ROADMAP.md` §2 — ten documented paths / eleven registered routes, not "eleven paths" |
| C10 | APPLIED | `README.md` |
| C11 | APPLIED | `packages/AGENTS.md` |
| C12 | APPLIED | `docs/development/extraction-workflow.md` header |
| C13 | APPLIED | `docs/OPEN_POINTS.md` R-34 … R-37 |
| C14 | APPLIED | `docs/api/CONTRACT.md` |
| C15 | APPLIED | `docs/ROADMAP.md` |
| C16 | APPLIED | RFC §23.4 C13 … C16 |
| C17 | RECORDED, NOT RESOLVED | RFC §23.4 — the contract omits `GET /v1/docs/json`; documenting it is a contract decision, not a docs edit |
| extra | APPLIED | `packages/recommendation-runtime/docs/LOADERS_AND_TRANSACTIONS.md`, `AGENTS.md` read-order range, `docs/OPEN_POINTS.md` preamble range |

**The plan as issued (C1 … C16), unchanged except for the C9 statement corrected during validation:**

| # | File | Section | Incorrect / ambiguous claim | Evidence | Required correction | Also update | Type |
|---|---|---|---|---|---|---|---|
| C1 | RFC | status line (line 4) | step 5 "in progress", "15 of the 23", "PR #72 open and unmerged", `master` `f1658d9` | 23/23 moved; #72 and #75 MERGED; `master` `a74539a` | add **Revision 20**: W3 merged via #72 then re-merged via #75, 23/23, CI evidence | AGENTS, CONTEXT, README | status |
| C2 | RFC | §19.1 row 5 | "15 moved, 8 remaining" | w3 batch 8/8; `test:runtime` 307 | mark step 5 implementation complete; acceptance open | §11.2 | status |
| C3 | RFC | §27, §27.1, §27.2 | "**not merged**", "still a BRANCH state" | PR states | retitle/annotate as merged; keep branch-era text as history | — | status |
| C4 | RFC | §11.2 runtime inventory | 15 moved / 8 remaining | 23 in package | update; keep `d21ec21` as a dated measurement | §6.1 | factual |
| C5 | RFC | §2.3 delivered surfaces (engine row) | "`src/recommendation/*/index.js` … 80 modules, 18 297 lines — CURRENT" | 60 shims; 163 `packages/` files | restate implementation location; label old figures `a413f25` | §6.1 | factual |
| C6 | RFC | §5.1 / §5.2 / §5.3 | see §8 | — | redraw with state markers | — | visual |
| C7 | `AGENTS.md` | §1 + "Remaining work" | "PR #72, unmerged"; "PR #72 awaits review" | both merged | state step 5 merged on `master`; remaining = acceptance, step 6, composite deletion | CONTEXT, RFC | status |
| C8 | `CONTEXT.md` | §5 Step 5 bullet | "PR #72 unmerged … `f1658d9` … `test:runtime` 173" | `a74539a`; 307 | rewrite as merged at `a74539a` with 778/970/697/307, old figures kept as dated | README | status |
| C9 | `CONTEXT.md` | §6 | "ten `/v1` paths" | the contract declares **10** paths; the API registers **11** routes, the extra being `GET /v1/docs/json` | state both figures instead of one (corrected during the 2026-11-28 validation pass) | CONTEXT, ROADMAP, RFC §23.4 C17 | factual |
| C10 | `README.md` | test-count column | `master` `f1658d9`; 774/963/697/173 | `a74539a`; 778/970/697/307 | update SHA and figures; relabel branch column historical | CONTEXT, RFC | status |
| C11 | `packages/AGENTS.md` | "One deviation is open, not approved" | contradicts approval | RFC §21.4; R-33; `MIXED_BARRELS.md` §5.4 | rewrite as owner-approved temporary exception + six conditions + step-6 deletion | AGENTS, CONTEXT | architectural |
| C12 | `docs/development/extraction-workflow.md` | header | "current head `1a9d8cf`"; "pr6 not merged" | `a74539a`; pr6 merged `0f86f53` | point at the current head; mark figures historical | — | factual |
| C13 | `docs/OPEN_POINTS.md` | register | no row for W3 merge, step 6, step 7/8, step 10 | — | add rows for those open items | RFC §19.1 | status |
| C14 | `docs/api/CONTRACT.md` | header status | "Status at 2026-10-23 … 9 passed" | v1.10.0; `test:api:db` 20 | update status date and figure | — | factual |
| C15 | `docs/ROADMAP.md` | §2 "Tests" row | `engine 982` / `scripts 823` as current | 778 / 970 | label as the 2026-11-19 measurement | — | factual |
| C16 | RFC | §23.4 contradictions | missing the post-merge contradictions | this file | add them | — | status |

**Authoritative documents after correction:** RFC = architecture intent, decisions and revision log;
`CONTEXT.md` = current implementation state (and therefore the separation status); `docs/OPEN_POINTS.md` =
what remains. No fourth status file is needed; extend `AGENTS.md` §3 to name those three tiers.

**Synchronization matrix** (✔ accurate, ✘ contradicts the tree, ~ partial/silent):

| Fact | RFC | AGENTS | CONTEXT | README | packages/AGENTS | extraction-workflow | Diagram §5 | OPEN_POINTS |
|---|---|---|---|---|---|---|---|---|
| 23/23 runtime modules moved | ✘ | ~ | ~ | ✘ | ✔ | ✘ | ✘ | ~ |
| PR #72 merged; #75 re-merged | ✘ | ✘ | ✘ | ✘ | ~ | ✘ | — | ✘ |
| `master` = `a74539a` | ✘ | — | ✘ | ✘ | — | ✘ | — | — |
| Runtime publishes `{loaders, orchestrator, persistence}` | ✔ | ✔ | ✔ | ~ | ✔ | — | ~ | — |
| Composites = owner-approved exception | ✔ | ✘ | ✘ | — | ✘ | — | — | ✔ |
| Step 6 not started; API imports `src` | ✔ | ✔ | ✔ | ~ | ✔ | ✔ | ✔ | ~ |
| V2 absent from `master` | ✔ | ~ | ✔ | ~ | — | — | ~ | ✔ |
| `apps/offer-ingestion` absent | ✔ | ✔ | ~ | — | — | — | target-only | ✔ |
| Step 5 acceptance unrun | ✔ | ✔ | ✔ | — | — | — | — | ✔ |

---

## 10. Remaining work and blockers

**P0 — serious misleading documentation / architectural correctness** (closed 2026-11-28; kept as the record of what was wrong)

1. **RESOLVED 2026-11-28** — C1–C3, C7–C8, C10–C11: the "unmerged / `f1658d9` / 15 of 23 / composites unapproved" family. Three of
   these are the first text an agent reads.
2. **RESOLVED 2026-11-28** — C6: the CURRENT architecture diagram depicts a pre-extraction tree.

**P1 — blocking the next phase**

3. Step 5 acceptance review, including the operator-run DB acceptance (`docs/RECIPES/step-5-database-acceptance.md`).
4. Step 6: `apps/api/package.json` + `file:` dependencies, `engine.js` → package imports, composite
   deletion (owner condition 5), retirement of the 23 runtime shims.
5. **RESOLVED 2026-11-28** — C13: the open-work register has no rows for steps 6/7/10, so the only "what is left" document
   under-reports the programme.

**P2 — synchronization and verification gaps**

6. **RESOLVED 2026-11-28** — C4, C5, C9, C12, C14, C15.
7. No deployed-SHA evidence: the beta serves `d2de4fb`; nothing verifies `a74539a` in a running process.
8. `recurring-gates` skipped on this push.

**P3 — clarity and maintenance**

9. **PARTLY RESOLVED 2026-11-28** — CONTRACT.md vintage corrected and §23.4 extended (C13-C17); the `DECISION_INDEX.md` generation date is left as generated.

---

## 11. Recommended next phase

**First: documentation reconciliation only (C1–C16) — DONE 2026-11-28.** One docs-only change structured as RFC
"Revision 20" plus the `CONTEXT.md` §5 rewrite and the `packages/AGENTS.md` correction. Acceptance:
`node scripts/gen-decision-index.js --check` and `node scripts/verify-docs.js --offline` green; every row
of the synchronisation matrix reads ✔; no architecture decision changed. **Acceptance was met:** `verify-docs --offline` answers `verify-docs: OK` (exit 0), `gen-decision-index --check` is clean, and no architecture decision was altered; C17 was recorded rather than resolved because it is a contract decision.

**Second: Step 5 acceptance review** — the operator-run DB acceptance on an isolated seeded branch plus a
review record stating what it does and does not prove. Acceptance: a committed result with residue 0 and
the per-file residue scope stated honestly.

**Third: step 6**, in order — add `apps/api/package.json` with `file:` dependencies, repoint `engine.js`,
delete the three composites and their old-path shims, retire the runtime shims, then prove with
`cd apps/api && npm ci && npm test` and an `apps/api/Dockerfile` build answering `/v1/health` (RFC §19.3).

Steps 7/8 (V2) and 10 (deployment) stay behind their own decisions (B3, B6) and are not unblocked by this
audit.

---

## 12. Final confidence assessment

**High confidence (measured):** branch/SHA/clean state; the 23/23 runtime and 47/47 core moves;
`verify:extraction` 70/70; all suite counts and the hermetic run; the runtime surface and `exports` map;
`apps/api` has no manifest and imports `src/recommendation/**`; `apps/web-v2` and `apps/offer-ingestion`
are absent from `master`; 60 shims; 23 migrations; one contract at v1.10.0 with 10 documented paths (11 registered routes); both merge states
from `gh`; both CI runs target the audited SHA.

**Static inspection only:** dependency direction (from `require` calls and manifests, not a runtime
graph); the purity claim outside the tested surface; image behaviour beyond the CI container gate; the
`apps/web` boundary (grep-based).

**Unverified / unavailable:** the Step 5 DB acceptance (never run; operator-only); any behaviour of this
SHA under a real deployment; Neon schema/ledger state at this date (no DB contact permitted);
`recurring-gates` for this SHA; per-batch characterization text (only job-level green captured); the V2
branch's current state.

**Unsafe assumptions:** that "merged" in GitHub equals "on `master`" (here #72's merge commit is
off-ancestry and #75 carries the work); that a green CI run verifies acceptance criteria outside the
suites it runs; that any document's "CURRENT" label is current; that the composites are unapproved; that
deployment separation exists.

**No code, schema, contract, workflow or infrastructure file was modified by this audit.**
