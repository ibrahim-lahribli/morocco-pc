Superseded by: docs/OPEN_POINTS.md on 2026-12-16 (completed Step 5 acceptance runbook).

# Step 5 database acceptance — the operator runbook

Covers the database-backed half of the Step 5 acceptance review: §19.3's "DB-backed suite on the isolated
branch with residue asserted to zero", as it applies to the eight W3 orchestrator modules, the five W2
persistence modules and the API's DB suite.

**Operator by default; agent-run only under R-43.** The agent runs no part of this by default: no `.env`
read, no connection to shared, TEST or EU, no migration, seed or DB-writing test, and no
`--confirm-test-db` / `--confirm-shared` flag on the operator's behalf. An agent may run the acceptance
procedure only under the per-run owner authorization and the two-phase Target Verification Block of root
`AGENTS.md` §5 and §1.1 below; **a prompt without the `OWNER AUTHORIZATION` line means the operator-only
path.**
`--confirm-shared` is never passed by an agent.

## 1. What this proves — and what it does not

It proves the extracted W3 modules still behave the same against a real PostgreSQL: a committed pass is
visible on a second session, a writer error rolls back and persists nothing, the re-run guard refuses
fail-fast, the Decision 46 pass facts land, rejections replace rather than duplicate, a swap commits and is
read back, and the API round-trips a real recommendation with no residue.

It does **not** prove runtime characterization (that is the DB-free `check:characterization` gates), engine
quality, performance, deployed behaviour, or anything about the catalogue's content.

### 1.1 Target Verification Block

Printed and copied into the run record (root `AGENTS.md` §5, R-43).

**Phase A — no connection to the target; must PASS before the first DB command.**

- Neon project id, target branch id and name, parent branch id with LSN or timestamp.
- Target endpoint host taken from the Neon API (branch id to host), not from a connection string.
- TEST_DATABASE_URL host equals that endpoint host.
- Forbidden hosts (production, persistent TEST, EU, any other branch) fetched from Neon at run time; the target host is not in that list.
- DATABASE_URL is postgres://acceptance-placeholder.invalid:5432/none, API_ALLOW_SHARED is unset, and no PG* variables are set.

**Phase B — read-only queries on the target (the first DB commands, allowed only after Phase A PASS); must PASS before the first write-capable command.**

- Read-only current_database() and current_user round-trip on the target.
- Baseline counts (queries, build_candidates, presets, profiles) measured before the first write and recorded; they must meet the §3.1 clean-parent definition for Phase B to PASS.

Before each write-capable command (migration, seed, DB-writing suite) re-run Phase A and re-print both phases.

## 2. The target: an isolated, seeded branch

### 2.1 Why TEST itself is not the target

Two independent blockers stop this suite from running against TEST as it stands today:

1. `scripts/test-orchestrator-full-run.js` preflights **global** counts: `recommendation_query` must be `0`
   and `build_candidate = 0`. R-32 records unmarked `recommendation_query` rows on TEST **last recorded
   2026-11-21 — that figure must be re-measured before it is cited, and the rows themselves must be left
   alone**. So the harness refuses to start there.
2. Its `EXPECTED` pins `models: 1` for `modelPin.DEFAULT_MODEL_PIN` = `seed-minimal-v1@1.0.0`, which seed
   029 makes **INACTIVE**. `modelPin.resolvePinnedModel` refuses an inactive pin, so the default fails
   closed even on a pristine branch. `--model=launch-v2@2.5.0` is required.

The resolution is an isolated, fully seeded acceptance branch, provisioned by the operator — or, under
R-43, created by the agent for the run (root `AGENTS.md` §5). Reasons, in order of weight:

- The zero-baseline preflight **is** the leak proof for `runRecommendationFullRun`: it is how the harness
  knows that every row it deletes belongs to it, and it is the only reason its id-scoped cleanup can be
  trusted. Adapting the harness to a populated branch would replace a global invariant with a weaker one.
- A whole-table difference cannot distinguish a harness leak from a concurrent writer, so even a populated
  branch would have to be **quiescent**. Routing around the zero baseline therefore buys no operational
  freedom while costing a re-validation of a Decision 21 gate.
- TEST's unmarked rows are legitimately owned by nobody in this PR. Nothing here resets, clears, re-marks or
  deletes them.
- The shape is already proven in CI: the `ephemeral-eval` job applies migrations `001`-`023` and then
  **every** seed inside its own throwaway container, via `node scripts/run-seeds.js` carrying the
  shared-write attestation flag (spelled `--confirm-`*shared*: CI-only, because that container is the job's
  own scratch database, reachable by nobody else, and the flag is the operator's claim that the destination
  was verified out of band — here it would authorize a write to the WRONG database, so §4.1 step 7 is the
  only seeding path this runbook uses and it takes the TEST-target attestation instead). An acceptance
  branch is the operator-provisioned — or, under R-43, agent-created — version of that CI shape.

### 2.2 The seeded catalogue did not match `EXPECTED` before PR #78 — measured 2026-11-26

Before PR #78, `scripts/test-orchestrator-full-run.js` pinned
`EXPECTED = { products: 100, models: 1, offers: 101, assessments: 280, queries: 0 }`, and a fully seeded
database did not produce those product, offer or assessment figures.

**Measured, not inferred.** `ci` run `45901715371` (head `5aab9a6`), job `ephemeral-eval`:

| Step | Line |
|---|---|
| `Apply all seeds (ephemeral)` | `Seed rows: products=113, offers=114, assessments=319` |
| `Golden scenario harness (ephemeral)` | `catalog: {"products":113,"offers":114,"assessments":319}` |
| `Golden scenario harness (ephemeral)` | `offers: 114/114 fresh; oldest 2026-11-26T21:58:50.656Z` |

Those three counts come from `scripts/run-seeds.js` (`applySeeds`, the three `SELECT`s before the log line),
and each is **`count(*)` restricted by `product.name LIKE 'Seed %'`** — `Seed %`-prefixed rows, not table
totals. On a fresh ephemeral database the two coincide; on any other target they would not.

Static count of the same seeds (`database/seeds/*.sql`, 2026-11-26), each with zero contribution omitted:

| Seed | `product` tuples | `store_offer` tuples | `component_assessment` tuples |
|---|---|---|---|
| `001_minimal_builds.sql` | 15 | 16 | 25 |
| `002_catalog_expansion.sql` | 85 | 85 | 0 |
| `004a_component_assessments_gpu_psu.sql` | 0 | 0 | 87 |
| `004b_case_cooler.sql` | 0 | 0 | 45 |
| `004b_cpu_motherboard.sql` | 0 | 0 | 63 |
| `004b_ssd_ram.sql` | 0 | 0 | 60 |
| `023_igpu_cpu_catalog_expansion.sql` | 4 | 4 | 12 |
| `024_platform_cost_catalog_expansion.sql` | 7 | 7 | 21 |
| `025_gpu_vram_tier_expansion.sql` | 2 | 2 | 6 |
| **total** | **113** | **114** | **319** |

The three totals reproduce the CI lines exactly, so `EXPECTED` was stale by **+13 products, +13 offers and
+39 assessments**, and the gap is entirely seeds `023`-`025` plus the offer split in `001`.

**Consequence, as it stood before PR #78.** A correctly seeded branch reported `products: expected 100,
found 113`, `offers: expected 101, found 114` and `assessments: expected 280, found 319`, so
`scripts/test-orchestrator-full-run.js` refused. **Corrected 2026-11-29:** PR #78 (merged as `ad7c077`)
reconciled `EXPECTED` to `{ products: 113, offers: 114, assessments: 319 }` from both the static derivation
above and the §4.2 measurement (§5.1), so a correctly seeded branch now preflights clean (§10.3). Do **not**
edit `EXPECTED` to make a run start, and never with a number nobody measured on the target: the effective
count also depends on each seed's `NOT EXISTS` guards, so the authoritative figure is the one the read-only
preflight returns **on the acceptance branch**. Those measured counts were the **input to a separate
reviewed reconciliation PR**; this runbook never authorised that edit, and Part II stayed gated until it
landed.

## 3. Prerequisites — establish both targets BEFORE any write

### 3.1 A verified clean parent

A Neon branch **inherits its parent's rows**. Creating a branch from the current TEST branch therefore
inherits TEST's unmarked `recommendation_query` rows, and the full-run preflight refuses. "Fresh branch" is
not the same as "clean branch".

The run must use a parent that is **verified** to have:

- `recommendation_query = 0` and `build_candidate = 0` (the full-run preflight's baseline);
- no Layer-4 test residue and no preset generation;
- the migration and seed state this acceptance intends to represent.

No clean parent is identified anywhere in this repository. That is a **run prerequisite**: if none can
be verified, acceptance is **BLOCKED** until one is, and no branch name may be assumed. Never reset, clear,
re-mark or delete the existing TEST rows to manufacture a clean parent.

### 3.2 Both connection variables, set first

Open a **fresh shell** for the acceptance run — not a window reused from development work — and disable
its history before anything is typed, so no connection string can land in a history file:

| Shell | Disable history for this session |
|---|---|
| bash | `unset HISTFILE` |
| PowerShell | `Set-PSReadLineOption -HistorySaveStyle SaveNothing` |

Set **both** variables **before running any migration or seed command**:

| Variable | Meaning for this run |
|---|---|
| `TEST_DATABASE_URL` | the isolated acceptance branch — the **only** intended write target |
| `DATABASE_URL` | an **unreachable placeholder**, never a real endpoint |
| `API_ALLOW_SHARED` | must be **unset** |

bash form:

```sh
export DATABASE_URL='postgres://acceptance-placeholder.invalid:5432/none'
export TEST_DATABASE_URL='<the acceptance branch connection string>'
unset API_ALLOW_SHARED
```

PowerShell form:

```powershell
$env:DATABASE_URL = 'postgres://acceptance-placeholder.invalid:5432/none'
$env:TEST_DATABASE_URL = '<the acceptance branch connection string>'
Remove-Item Env:API_ALLOW_SHARED -ErrorAction SilentlyContinue
```

`.invalid` is reserved by RFC 2606 and never resolves, so the failure is a DNS error rather than a write.
Never set `DATABASE_URL` to the shared development URL, and never to the acceptance branch: the guard's
host comparison is a cheap typo check, not a destination proof, and the shared branch is not a scratch
target under any circumstances.

`API_ALLOW_SHARED=1` is the explicit opt-in that routes the API pool at `DATABASE_URL` as the shared
database (`apps/api/src/db.js:52`). Left over from an earlier session it turns "the placeholder cannot
resolve" into a routing switch, so the section above unsets it and the shell that later runs the suites
must be this same shell.

**Pre-write check — hostnames only, never credentials.** Before the first write command, run this
one-liner (it prints two hostnames and nothing else):

```sh
node -e "const h=(s)=>{try{return new URL(s).hostname}catch(e){return '(unset or unparseable)'}};console.log('DATABASE_URL host:',h(process.env.DATABASE_URL));console.log('TEST_DATABASE_URL host:',h(process.env.TEST_DATABASE_URL))"
```

The check passes only when the two hosts **differ** and the `DATABASE_URL` host **ends in `.invalid`**.
It is a typo check, not a destination proof (§3.3 remains the verification). Never paste a full connection
string into any output this run produces — not the evidence file, not a note, not a ticket, not a chat
message. Hostnames alone are safe to paste; a URL is not, because userinfo and database name ride with it.

**Why the shell must win over files (static finding; nothing was executed to learn this).** Repo entry
points call `require('dotenv').config()` (`scripts/apply-seed.js:45`, `apps/api/src/server.js:28`,
`apps/api/test/run-db-tests.js:27`), and `dotenv.config()` does **not** override an already-set variable
(`scripts/lib/generate-presets-cli.test.js:308` records exactly that). Two consequences:

- Setting the variables first makes the shell authoritative over any `.env` present in the checkout —
  which is why the exports above come before every command in §4.
- The inverse is the hazard: a **forgotten** variable lets a stale `.env` silently supply the real
  shared `DATABASE_URL`. A fresh shell with both variables set, history disabled and (for the duration)
  no reliance on any `.env`, is what makes the forgetting case impossible.

`packages/database-guard/src/index.js` refuses when the two normalized hosts are equal. That refusal is the
guard working, not an obstacle to route around — and it is only a cheap typo guard: two different strings
can still reach one database through a tunnel or port forward.

**When the run is finished or abandoned**, clear the shell so no later command inherits a live write
target:

```sh
unset DATABASE_URL TEST_DATABASE_URL
```

```powershell
Remove-Item Env:DATABASE_URL, Env:TEST_DATABASE_URL
```

### 3.3 Verify out of band, and record no secrets

Confirm out of band — the operator in the Neon console, or an agent under R-43 by passing the §1.1 Target
Verification Block — not from a connection string, which cannot prove the destination — that:

- `TEST_DATABASE_URL` reaches the intended **project**, **branch** and **database** of the acceptance run;
- `DATABASE_URL` reaches nothing (it is the placeholder above);
- the branch is the new one created for this run.

Record the project, branch name and database name. **Never** paste, print, log or commit a connection string
or credential into the evidence.

Then record the branch's **restore point** before any write.

## 4. Part I — the pre-reconciliation run (executable today)

Part I produces two things: a real-database behaviour result for the W3/W2 modules and the API, and the
**measured** catalogue counts Part II depends on. It does not run the full-run harness (§4.4).

### 4.1 Provision and seed

1. Verify §3.1 and §3.3. Stop here if either fails.
2. Create the Neon branch from the verified parent (for example `acceptance-step5-<YYYYMMDD>`).
3. Set `TEST_DATABASE_URL` and `DATABASE_URL` in the run's shell (§3.2) — **before** the next step.
4. Record the restore point.
5. Apply migrations `001`-`023` **to the TEST target explicitly**:

   ```
   node scripts/run-migrations.js --test-db
   ```

   `--test-db` is not optional. Without it the runner targets `DATABASE_URL` (the unreachable placeholder
   above, so it fails to connect) and, being a shared-target apply, refuses without `--restore-point`.
   Never apply a migration with raw `psql`, and never renumber or rewrite a committed migration:
   `scripts/run-migrations.js` is the only permitted path and its ledger is what makes the apply
   re-runnable.

6. Confirm nothing is pending on that same target:

   ```
   node scripts/run-migrations.js --test-db --check
   ```

   Exit 0 means the ledger matches `database/migrations/`; exit 1 means the apply above was incomplete.
   `--check` executes nothing.

7. Apply the seeds **to the TEST target explicitly, with the TEST-target attestation**:

   ```
   node scripts/run-seeds.js --test-db --confirm-test-db
   ```

   - `run-seeds.js` applies **every** file in `database/seeds/*.sql`, in sorted filename order. There is no
     "seed tail" selection in this script and no supported flag that would apply a subset; the whole ordered
     set is what a seeded branch means.
   - `--confirm-test-db` is **required** for a `--test-db` write. It is the destination attestation that
     `TEST_DATABASE_URL` reaches the intended isolated database — the guard compares normalized hostnames
     only and cannot see through a tunnel, proxy or forwarded port. Pass it **only after** §3.3 has been
     verified independently.
   - An **operator runs this command and supplies this attestation by default.** An **agent may run it
     only under the R-43 rule** in root `AGENTS.md` §5: the prompt carries the `OWNER AUTHORIZATION` line
     naming this procedure and the parent, and the two-phase §1.1 Target Verification Block prints PASS —
     Phase A before the first DB command, Phase B before this write — with both phases re-printed before
     every write-capable command. Without the authorization line and both phases, it is a stop, not a flag
     to add.
   - `--confirm-shared` is **not** part of this procedure. It authorizes a `DATABASE_URL` write, which here
     would be the wrong database. The CI job uses it against its own throwaway container; that is not this.
   - **Seed `006_offer_refresh.sql` re-dates existing `store_offer` rows.** Its single statement sets
     `store_offer.last_checked_at = NOW()` and `store_offer.updated_at = NOW()` for rows whose product
     name matches `Seed %` and whose `last_checked_at < NOW() - INTERVAL '7 days'` — timestamp columns
     only, no inserts and no price/currency/availability writes (its own header: "Scope: timestamp
     columns ONLY"). That is expected and correct **on an isolated
     branch created for this run**, where it touches only inherited rows the branch owns. On shared, TEST or
     EU it would be a real change to live offer dates, which is one more reason the target must be a branch
     nobody else is writing to.

### 4.2 Measure, read-only

Each statement is a `SELECT`; run it against `TEST_DATABASE_URL` after seeding and paste the output into the
evidence:

```sql
SELECT
  (SELECT count(*)::int FROM product  WHERE name LIKE 'Seed %')                        AS seed_products,
  (SELECT count(*)::int FROM store_offer o JOIN product p ON p.id = o.product_id
     WHERE p.name LIKE 'Seed %')                                                       AS seed_offers,
  (SELECT count(*)::int FROM component_assessment a JOIN product p ON p.id = a.product_id
     WHERE p.name LIKE 'Seed %')                                                       AS seed_assessments,
  (SELECT count(*)::int FROM recommendation_query)                                     AS queries,
  (SELECT count(*)::int FROM build_candidate)                                          AS build_candidates;

SELECT name, version, is_active FROM scoring_model ORDER BY name, version;
```

These five figures use the **same `Seed %` filter as `run-seeds.js` and as the harness preflight**, so they
are directly comparable — unlike the raw table counts source files imply. They are the measurement §2.2
asks for and the input to the reconciliation PR; record them even though Part I does not compare them
against `EXPECTED`.

### 4.3 The two suites that run today

Run them in this order, on the **final SHA** of the branch under test. `test:api:db` creates
`recommendation_query` rows, so it goes last:

1. `node scripts/test-orchestrator-commit.js`
2. `npm run test:api:db`

`npm run test:loaders:ephemeral` is deliberately not part of this acceptance: its fixtures carry TEST ids
and the suite asserts loader ORDER BY against rows PostgreSQL actually returned, so it belongs to the
ephemeral CI job (`ephemeral-eval`) and not to a seeded acceptance branch.

### 4.4 The full-run harness is not part of Part I

`scripts/test-orchestrator-full-run.js` is **not run** as part of Part I. **Corrected 2026-11-29:** the stale
counts that made it refuse were reconciled by PR #78 (merged as `ad7c077`), so it is runnable on a correctly
seeded branch, but its place stays §5.3's first step: Part I exists to produce the measurement the
reconciliation consumed, and a refusal writes nothing (§8).

### 4.5 Record and close

Record the evidence (§7) — the §4.2 counts above all — then delete the acceptance branch. Deleting a
branch created for this run is not "clearing TEST": no row of TEST, shared or EU data is touched at any
point, and the branch's inherited rows go with it.

## 5. Part II — the post-reconciliation run (gated)

### 5.0 Provision the Part II branch (procedure)

Part II runs on a **new** acceptance branch, provisioned only after the §5.1 gate has merged. The Part I
branch is deleted at §4.5 and is **not** the Part II target; wherever §5.2 says "the branch Part II will
use", it means the branch this section provisions. This section records the procedure only — every figure
Part II needs comes from the merged `EXPECTED` and from the fresh §4.2 output of this provisioning, never
from a remembered number.

1. Re-verify a clean parent under §3.1. Part I's branch is gone; the parent must be verified against the
   **current** state of TEST, because Part II may run long after Part I.
2. Create a new Neon branch from that verified parent, under its own name dated for this run.
3. Prepare the shell exactly as §3.2 requires — fresh shell, history disabled, placeholder
   `DATABASE_URL`, the new branch as `TEST_DATABASE_URL`, `API_ALLOW_SHARED` unset — and pass the
   hostname-only pre-write check.
4. Verify out of band and record the branch's restore point (§3.3).
5. Run §4.1 against the new branch: migrations to the TEST target explicitly, then every seed with the
   TEST-target attestation.
6. Run §4.2 read-only and record the output; these are the counts Part II compares against the merged
   `EXPECTED`.
7. Continue with §5.2 on **this** branch only once the §5.1 merge is confirmed in the tree under test.

If the §4.2 output of this provisioning disagrees with the merged `EXPECTED` pin, **STOP** and report:
per §5.1 a disagreement is a finding to review, never a number to reconcile a second time.

### 5.1 The gate

Part II runs **only after** a merged PR updates `EXPECTED` in `scripts/test-orchestrator-full-run.js` from
numbers **measured on an acceptance branch** (the §4.2 output), with the measurement and its reason in that
PR. Until that merge, Part II does not run and the acceptance is **BLOCKED**, not failed. Nothing in this
runbook authorises editing `EXPECTED` directly.

**Both derivations must agree.** The reconciling PR has to carry (a) the **static per-seed derivation** of the
seeded catalogue - the `product` / `store_offer` / `component_assessment` tuple counts read from
`database/seeds/*.sql` (the table in §2.2) - and (b) the **§4.2 measurement from the acceptance branch**, and
the two must produce the same number for products, for offers and for assessments. Neither alone is enough: a
measured figure with no static derivation behind it cannot be re-checked by a reviewer, and a static figure
with no measurement is arithmetic about seeds whose `NOT EXISTS` guards only a real apply exercises. If they
**disagree, STOP** - the branch is not seeded as this runbook assumes, and the difference is its own finding,
not a number to write into `EXPECTED`.

**Gate discharged 2026-11-29.** The reconciling PR is #78, merged as `ad7c077`, and it carries both
derivations this section requires. A later run still provisions a fresh §5.0 branch and takes a fresh §4.2
measurement; a branch whose counts disagree with the merged pin is a STOP (§5.0), never a second
reconciliation.

### 5.2 Re-verify the zero baseline first

On the branch Part II will use — the §5.0 branch, never the deleted Part I one — run, read-only:

```sql
SELECT
  (SELECT count(*)::int FROM recommendation_query) AS queries,
  (SELECT count(*)::int FROM build_candidate)      AS build_candidates;
```

Both must be `0`. If either is not, **STOP**: this branch is not a clean baseline, and the harness's
id-scoped cleanup would no longer be provably complete. Create a **new** branch from the verified clean
parent (§3.1) and re-run §4.1-§4.2 on it. Never clear, re-mark or delete rows to make the count zero.

### 5.3 Order: full-run first, then the commit harness, then the API suite

`test-orchestrator-full-run.js` needs the pristine baseline, so it goes first; `test:api:db` writes
`recommendation_query` rows, so it goes last:

1. `node scripts/test-orchestrator-full-run.js --model=launch-v2@2.5.0`
2. `node scripts/test-orchestrator-commit.js`
3. `npm run test:api:db`

If any step leaves residue, **stop and report the ids it printed**. Do not delete rows the run did not
create, and do not "clean up" by truncating a table.

## 6. Residue map — what each file actually asserts

The earlier description claimed a universal whole-table assertion. That is false, and the difference matters
when reading a green run. Measured from the files themselves (2026-11-26):

| File | Writes | Residue check | Scope |
|---|---|---|---|
| `apps/api/test/db/recommendations.db.test.js` | commits real passes | scoped `residueFor` by query id **and** whole-table `countAll` before/after | six tables: `recommendation_profile`, `recommendation_query`, `recommendation_result`, `build_candidate`, `build_component`, `build_rejection` |
| `apps/api/test/db/swap-commit.db.test.js` | commits a pass and a swap | residue zero **and** whole-table counts compared with the pre-run snapshot | its own query id, plus the whole-table snapshot |
| `apps/api/test/db/swap-preview.db.test.js` | commits a pass | residue zero **and** whole-table counts compared with the pre-run snapshot | its own query id, plus the whole-table snapshot |
| `apps/api/test/db/presets.db.test.js` | test 1 rolls back on a dedicated client; test 2 commits a pass | id-scoped `residueFor` (queries, profiles, results, candidates, rejections, presets) **plus one global count** | its own query/profile ids; `recommendation_preset` is the single table counted globally, because no other file writes it |
| `apps/api/test/db/dedupe.db.test.js` | one transaction, `ROLLBACK` | id-scoped count after the rollback | `recommendation_query` by captured id |
| `apps/api/test/db/catalog.db.test.js` | **none** — SELECT only | **none** (no cleanup) | — |
| `apps/api/test/db/scoring-model-pin.db.test.js` | **none** — SELECT only | **none** (no cleanup) | — |
| `scripts/test-orchestrator-commit.js` | commits passes, and temporarily flips one `store_offer.ingestion_record_id` then restores it | id-scoped counts only (**no** whole-table comparison) | its captured query ids; the offer's non-null count is asserted back to the preflight baseline |
| `scripts/test-orchestrator-full-run.js` | commits two passes | id-scoped leftovers only | its captured query ids; the "nothing else was written" half comes from the **zero preflight baseline**, not from an after-comparison |

For a `node --test` run, `run-db-tests.js` pins `--test-concurrency=1` (all seven files share one database),
so the parallel-run caveat recorded in `presets.db.test.js` no longer applies to `npm run test:api:db`; the
scoped checks are kept because they are the honest ones, not because the files still race.

## 7. Evidence to attach to the acceptance review

- which part was run, and for Part II the merging PR that reconciled `EXPECTED`;
- the branch name, the verified parent, the restore point, and how each destination's identity was verified
  — out of band by the operator, or by an agent under R-43 passing the §1.1 Target Verification Block
  (project / branch / database names only — never a connection string);
- the SHA under test (the PR's final head);
- the §4.2 measurement output, verbatim, and the pin used;
- one result line per harness (`== RESULT: n pass / m fail`) and `test:api:db: n passed, 0 failed`;
- the residue figures each harness printed;
- the branch deletion, and confirmation that no TEST or shared row was touched.

## 8. Reading a refusal — STOP

A refusal means **STOP**. In **both** parts. It means no write was performed and the precondition it names
is not met: record the message verbatim, note which requirement failed, stop the run and report. Do not
retry it with a different flag, do not reconcile a number to get past it, and do not clear rows.

Part I contains no step whose expected outcome is a refusal. If a Part I step refuses, something about the
target is wrong — the seed state, the pin, the identity of the branch — and continuing would test something
other than what this runbook describes.

The one response that is never acceptable is passing a confirmation flag to make a refusal go away. The
distinction is the authorization, not the flag: an operator runs `--test-db --confirm-test-db` by default;
an agent may pass the same pair only under the R-43 rule in root `AGENTS.md` §5 — the prompt carries the
`OWNER AUTHORIZATION` line and the two-phase §1.1 Target Verification Block printed PASS, Phase A before the
first DB command and Phase B before the write, with both phases re-printed before every write-capable
command. Without that line and both phases, the flag is a write the agent cannot verify, and the run stops.

## 9. Limits

The run proves the acceptance branch, not TEST's current contents — that is the point. `test:api:db`'s
whole-table checks require quiescence, so do not run this against a branch a deployed API is writing to.

A green run closes the DB half of Step 5 only, and Part I alone does not close it: the full-run half needs
Part II, which needs the reconciliation PR. Beyond this, these remain open and are **not** closed by any
part of this run: the `EXPECTED` reconciliation itself, the Step 5 acceptance review of the §11.5 surface,
the step 6 migration, and the F1 removal obligation (R-33 — the three composites are an owner-approved
**temporary** exception that step 6 must delete). Step 5 cannot be declared accepted until Part I and
Part II have both succeeded on a reconciled `EXPECTED`.

## 10. Acceptance record — 2026-11-29

This book's procedure has been executed twice: on the tree PR #78 merged (§10.1-§10.7, 2026-11-29) and
on the PR #87 head tree for step 6c's composite deletion (§10.8, 2026-12-02). Each subsection records its
own result; §9 governs what a run closes.

### 10.1 Target and tree

| Item | Value |
|---|---|
| Tree under test | `ad7c07739877ccdb2f742aaa0c0907d7247d5562` (PR #78 merged, 2026-11-29) |
| Date | 2026-11-29 |
| Project | Neon `morocco-pc`, region `aws-us-east-2` |
| Acceptance branch | `acceptance-step5-20261129` (`br-soft-sky-axngmlry`) |
| Parent | archived snapshot `pre-023-regrant` — the branch was created from it: production at 2026-10-29T18:29Z, LSN `0/5D29E78` |
| Restore point | **NOT RECORDED** — §3.3 and §4.1 step 4 require one; the run's evidence does not contain it and it is not invented here |
| Disposal | disposable per §4.5 — deleted 2026-11-29 (recorded below) |

**Branch lifecycle.** The branch was disposable per §4.5 and was deleted on 2026-11-29, after this record's DB
run and before the R-34 closure PR. The deletion is recorded here, satisfying §4.5's rule that a branch
created for a run is deleted at the end of the run.

**Why that parent.** Production HEAD is not clean — it carries 12 `recommendation_query` and 16
`build_candidate` rows (R-41) — and neither is TEST: 98 `recommendation_query`, 259 `build_candidate` and 36
`recommendation_preset` rows today (R-32's row records 80 queries as measured 2026-11-21 and is left as
measured then; R-42 records a separate unexplained movement in the same window). Production's point-in-time
history reaches back only 6 hours, so the archived October snapshot was the only available historical parent
meeting the measured zero recommendation_query / build_candidate baseline. Whether its inherited
recommendation_profile row also satisfies §3.1's broader no-Layer-4-residue prerequisite remains unresolved
(R-41); this record does not characterize it as an unqualified clean parent.

### 10.2 Catalogue and migration ledger

**Before seeding, read-only:**

| queries | build_candidates | presets | products | offers | assessments |
|---|---|---|---|---|---|
| 0 | 0 | 0 | 100 | 101 | 280 |

**Migration ledger.** 23 rows on the branch = 23 files in `database/migrations/` on master = 23 rows on
production, so `No pending migrations` was accurate rather than a silently skipped tail. The archived backup
named `pre-028` is named for **seed** 028; seeds never enter `schema_migrations`.

**Seeds 001-029** measured `products 113, offers 114, assessments 319`, which agrees with the static
per-seed derivation PR #78 carries (§2.2's table).

**Runtime preflight** (`launch-v2@2.5.0`): `{ products: 113, models: 1, offers: 114, assessments: 319,
queries: 0 }`.

### 10.3 Suites and residue

Run in §5.3 order on the tree above; every suite exited 0:

| # | Command | Result | Duration |
|---|---|---|---|
| 1 | `node scripts/test-orchestrator-full-run.js --model=launch-v2@2.5.0` | 40 pass / 0 fail | 24 s |
| 2 | `node scripts/test-orchestrator-commit.js` | 51 pass / 0 fail | 24 s |
| 3 | `npm run test:api:db` | 20 pass / 0 fail | 159 s |

**Residue.** The seven tables the suites assert (§6) were counted before and after each suite; every delta is
zero. One `recommendation_profile` row was inherited from the parent snapshot and the run did not write it
(R-41). The §5.2 baseline check covers recommendation_query and build_candidate only. The inherited recommendation_profile row was not covered by that check; whether it counts as Layer-4 test residue under §3.1's clean-parent prerequisite is UNRESOLVED (§6 lists recommendation_profile among the API DB suite's residue tables).

**Model note.** Seed 029 makes `seed-minimal-v1@1.0.0` INACTIVE, so a full run needs
`--model=launch-v2@2.5.0`; the default pin fails closed (§2.1).

### 10.4 What this proves — and what it does not

It proves the W2/W3 modules and the API against a real PostgreSQL on the acceptance branch: the behaviours
§1 lists, with residue zero.

It does **not** prove production or TEST data state, HTTP in a deployment, engine quality or performance, an
image build, or anything about the persistent TEST branch. It also does not contain the §11.5 surface
acceptance review (R-34).

### 10.5 Deviations D1-D4

1. **D1 — Operator-only procedure, executed by an agent.** The §4.1 steps, including `--confirm-test-db`, are the
   operator's (root `AGENTS.md`, this book's header and §4.1 step 7). For this run the owner instructed the
   agent to execute them, and the destination was verified through the Neon API rather than out of band:
   branch id → endpoint host, plus a `current_database()` / `current_user` round trip. That is an
   owner-approved exception for this run; the rule in `AGENTS.md` and in this runbook is unchanged, and R-43
   keeps the policy question open.
2. **D2 — One branch, two procedures.** The suites ran on the same branch §4.1 provisioned, while §5.0 requires a
   **new** branch for Part II. Mitigations: the zero baseline was re-verified read-only before the first
   suite (§5.2), the tree was the merged `ad7c077`, and the runtime preflight returned the exact counts in
   §10.2. The deviation stands.
3. **D3 — Out-of-scope read.** The agent also read the migration ledger on production (two read-only `SELECT`s),
   beyond the requested scope.
4. **D4 — Unexplained.** TEST's metrics moved between 02:38Z and 02:54Z (compute +78 s, transfer +570 bytes,
   `updated_at` unchanged). The cause was not identified; the status is UNKNOWN (R-42).

**R-43 decided 2026-11-29 (owner, option B):** agent-run acceptance is now permitted under root `AGENTS.md`
§5 and the §1.1 Target Verification Block; D1 above remains the historical record of the exception made
before that rule.

### 10.6 Open points this run touches

| Point | Status after this run |
|---|---|
| R-34 | DB half EXECUTED: PASS with recorded deviations D1-D4; owner acceptance recorded 2026-11-29; the §11.5 surface + characterization/provenance record remains |
| R-35, R-36, R-37 | unchanged |
| R-40 | **CLOSED 2026-11-29** — scheduled run `46259593229` (CI #730) on `master` head `970af611` reports `recurring-gates` green with every gate step `success`; the earlier "no scheduled run on a `master` descendant of `f0f489a`" note is superseded. Evidence covers `970af611` only, the assessment-age step is warning-only, and the nightly reads shared read-only while writing only TEST; re-opens if a scheduled `recurring-gates` run on `master` fails |
| R-41, R-42, R-43 | opened by this run |

### 10.7 What is still open (per §9)

Per §9 a green run closes the DB half of Step 5 only. Both parts' suites succeeded here on a reconciled
`EXPECTED` (deviation 2): Part I's §4.3 suites are §10.3's steps 2 and 3, and Part II's §5.3 order is all
three. The `EXPECTED` reconciliation itself was closed by PR #78, not by this run. Still open — and closed by
no part of the run: the Step 5 acceptance review of the §11.5 surface, step 6 (R-35), and the F1 removal
obligation (R-33). **Step 5 is not declared accepted.**

### 10.8 Acceptance record — 2026-12-02 (step 6c composite deletion, PR #87)

The procedure was executed a second time under a per-run R-43 owner authorization, for the tree at
PR #87 head — the step-6c change that deletes the three composite barrels (R-33, §21.4 condition 5).
The authorization, verbatim:

> OWNER AUTHORIZATION (R-43, 2026-12-02): agent may run the runbook §4.1 setup (migrations --test-db,
> --check, seeds --test-db --confirm-test-db) and the §5.3 suites (full run with --model=launch-v2@2.5.0,
> commit harness, npm run test:api:db) on fresh acceptance branches of parent pre-023-regrant, one branch
> per the runbook's §5.0 branch rule, for the tree at PR #87 head faca77c2d408f2f917901bf3039d1b85030ee5d6.
> Owner interpretation of runbook §5.0 for this run: the tree under test is the PR head, which contains the
> merged PR #78 EXPECTED reconciliation (113/114/319); the PR itself need not be merged, and master is
> frozen until this run is recorded. Owner disposition (R-41), this run only (given 2026-11-30): the 1
> inherited recommendation_profile row in that parent is accepted, on two conditions: (1) before any write,
> cite file:line proving the API DB suites compare profile counts against their own pre-run snapshot, and
> stop if they do not; (2) record that row's id and created_at in Phase B and confirm it is unchanged after
> the suite. Pass criterion: zero delta in all seven residue tables. The authorization expires with this
> run; a re-run needs a new line.

**Owner interpretation of §5.0/§5.1 applied.** Where those sections require a merged tree, the tree under
test is the PR head `faca77c` (it contains the merged PR #78 `EXPECTED` reconciliation); the PR need not be
merged first, and `master` stayed frozen at `febd7be999a1aaee48367eeb103b47192dad87ee` for the whole run.
CI was green on the tested head before the run: runs **46747637359** (push) and **46747649446** (PR), both
`success` at `faca77c`.

#### 10.8.1 Target and branches

| Item | Value |
|---|---|
| Tree under test | `faca77c2d408f2f917901bf3039d1b85030ee5d6` (PR #87 head, `feat/step6c-delete-composites`, unmerged) |
| Date | 2026-12-02 |
| Project | Neon `gentle-fog-04615130` (`morocco-pc`), region `aws-us-east-2` |
| Parent | `pre-023-regrant` (`br-silent-cake-ax5q21at`), created 2026-10-29T18:29:36Z — existence and usability re-verified at run time |
| Restore point | parent LSN **`0/5D29E78`** — the branch-creation point the Neon API returned for BOTH children (§3.3, §4.1 step 4) |
| Frozen master | `febd7be999a1aaee48367eeb103b47192dad87ee` (re-confirmed before the run and before the docs push) |

Two fresh branches, both children of the authorized parent — the stricter reading of §5.0 (deviation 3):

| Branch | id | Created (UTC) | Endpoint host | Suites | Disposal |
|---|---|---|---|---|---|
| `acceptance-step6c-20261202-1` | `br-empty-haze-axq3wvys` | 2026-12-02T00:51:22Z | `ep-twilight-wave-ax8ga620.c-4.us-east-2.aws.neon.tech` | §4.1 setup, full-run harness | deleted (§10.8.6) |
| `acceptance-step6c-20261202-2` | `br-crimson-feather-axj2kq7m` | 2026-12-02T00:55:42Z | `ep-red-field-ax92cuu9.c-4.us-east-2.aws.neon.tech` | §4.1 setup, commit harness, `test:api:db` | deleted (§10.8.6) |

#### 10.8.2 Owner condition (1) — profile-snapshot proof, cited before any write

The expected helper path `apps/api/test/db/recommendation-test-helpers.js` does not exist at `faca77c`;
the comparisons are inline in the test files (deviation 1). Citations, tree `faca77c`:

- `apps/api/test/db/recommendations.db.test.js:120-131` `countAll` (profiles at :123); :141
  `beforeCounts = await countAll(pool)`; :540-544 `assert.deepEqual(await countAll(pool), beforeCounts, …)`
- `apps/api/test/db/swap-commit.db.test.js:107-119` `countAll` (profiles at :110); :144 `before`;
  :404 `assert.deepEqual(after, before, …)`
- `apps/api/test/db/swap-preview.db.test.js:107-117` `countAll`; :142 `before`; :261 `assert.deepEqual(after, before, …)`
- `apps/api/test/db/presets.db.test.js:310` profiles checked **id-scoped** (its own profile ids captured
  :254-255); the single global count is `recommendation_preset`

Every suite compares against its own pre-run snapshot (or id-scoped residue), so the inherited profile row
is tolerated and never deleted. Condition met in substance; the missing-helper path is recorded as a
deviation, not a failure.

#### 10.8.3 Phase A / Phase B blocks, as printed

Phase A ran with no connection to the target; forbidden hosts were fetched from Neon at run time
(9 other branches in the project + 8 EU branches → 7 distinct forbidden hosts). Phase B is read-only.
Both phases were re-printed before EVERY write-capable command (migrations, `--check`, seeds, each suite);
every later re-print was identical to the first full pair per branch, reproduced here.

Branch -1:

```
=== PHASE A (no target connection) ===
PASS | target branch identity | project=gentle-fog-04615130 branch=br-empty-haze-axq3wvys name=acceptance-step6c-20261202-1
PASS | parent is the authorized parent | parent_id=br-silent-cake-ax5q21at created_at=2026-12-02T00:51:22Z parent_lsn=0/5D29E78
PASS | endpoint host from Neon API | endpoint=ep-twilight-wave-ax8ga620 host=ep-twilight-wave-ax8ga620.c-4.us-east-2.aws.neon.tech
PASS | TEST_DATABASE_URL host equals endpoint host | TEST_DATABASE_URL host=ep-twilight-wave-ax8ga620.c-4.us-east-2.aws.neon.tech
PASS | forbidden hosts fetched at run time | other branches in project=9, EU branches=8, forbidden hosts=7
PASS | target host NOT in forbidden list | target=ep-twilight-wave-ax8ga620.c-4.us-east-2.aws.neon.tech
PASS | DATABASE_URL is the unreachable placeholder | DATABASE_URL host=acceptance-placeholder.invalid
PASS | API_ALLOW_SHARED unset | value=(unset)
PASS | no PG* variables | (none)
PHASE A: PASS
=== PHASE B (read-only on target) ===
current_database=neondb current_user=neondb_owner
baseline: queries=0 build_candidates=0 presets=0 profiles=1 (expected 0/0/0/1 per owner R-41 disposition)
inherited profile row: id=918f1ae8-279b-444f-937a-ae2193c2f738 created_at=2026-10-28T23:50:47.566Z
profile-snapshot proof (tree faca77c): recommendations.db.test.js:141,540-544; swap-commit.db.test.js:144,404; swap-preview.db.test.js:142,261; presets.db.test.js:310 id-scoped
PHASE B: PASS
```

Branch -2:

```
=== PHASE A (no target connection) ===
PASS | target branch identity | project=gentle-fog-04615130 branch=br-crimson-feather-axj2kq7m name=acceptance-step6c-20261202-2
PASS | parent is the authorized parent | parent_id=br-silent-cake-ax5q21at created_at=2026-12-02T00:55:42Z parent_lsn=0/5D29E78
PASS | endpoint host from Neon API | endpoint=ep-red-field-ax92cuu9 host=ep-red-field-ax92cuu9.c-4.us-east-2.aws.neon.tech
PASS | TEST_DATABASE_URL host equals endpoint host | TEST_DATABASE_URL host=ep-red-field-ax92cuu9.c-4.us-east-2.aws.neon.tech
PASS | forbidden hosts fetched at run time | other branches in project=9, EU branches=8, forbidden hosts=7
PASS | target host NOT in forbidden list | target=ep-red-field-ax92cuu9.c-4.us-east-2.aws.neon.tech
PASS | DATABASE_URL is the unreachable placeholder | DATABASE_URL host=acceptance-placeholder.invalid
PASS | API_ALLOW_SHARED unset | value=(unset)
PASS | no PG* variables | (none)
PHASE A: PASS
=== PHASE B (read-only on target) ===
current_database=neondb current_user=neondb_owner
baseline: queries=0 build_candidates=0 presets=0 profiles=1 (expected 0/0/0/1 per owner R-41 disposition)
inherited profile row: id=918f1ae8-279b-444f-937a-ae2193c2f738 created_at=2026-10-28T23:50:47.566Z
profile-snapshot proof (tree faca77c): recommendations.db.test.js:141,540-544; swap-commit.db.test.js:144,404; swap-preview.db.test.js:142,261; presets.db.test.js:310 id-scoped
PHASE B: PASS
```

**The first Phase A print on branch -1 was FAIL**: the `connection_uri` route returned the POOLER host
(`ep-…-pooler.c-4…`) while the endpoint host is the direct one. No DB command had run; the URI retrieval
was corrected (`pooled=false`) and Phase A re-printed PASS before the first DB contact (deviation 2).

#### 10.8.4 Setup and measurement (§4.1, §4.2, §5.2)

Per branch, every write-capable command preceded by re-run Phase A and re-printed A/B:

| Command | Branch -1 | Branch -2 |
|---|---|---|
| `node scripts/run-migrations.js --test-db` | EXIT 0, "No pending migrations" (2 s) | EXIT 0, "No pending migrations" |
| `node scripts/run-migrations.js --test-db --check` | EXIT 0 | EXIT 0 |
| `node scripts/run-seeds.js --test-db --confirm-test-db` | EXIT 0 (8 s), 32 files, `Seed rows: products=113, offers=114, assessments=319` | EXIT 0 (8 s), same |

§4.2 read-only output, branch -1 (verbatim):

```
§4.2: {"seed_products":113,"seed_offers":114,"seed_assessments":319,"queries":0,"build_candidates":0}
scoring_model: [{"name":"launch-v2","version":"1.0.0","is_active":true},{"name":"launch-v2","version":"2.0.0","is_active":true},{"name":"launch-v2","version":"2.1.0","is_active":true},{"name":"launch-v2","version":"2.2.0","is_active":true},{"name":"launch-v2","version":"2.3.0","is_active":true},{"name":"launch-v2","version":"2.4.0","is_active":true},{"name":"launch-v2","version":"2.5.0","is_active":true},{"name":"seed-minimal-v1","version":"1.0.0","is_active":false}]
```

§4.2 read-only output, branch -2 (verbatim):

```
§4.2: {"seed_products":113,"seed_offers":114,"seed_assessments":319,"queries":0,"build_candidates":0}
model pins: [{"name":"launch-v2","version":"2.5.0","is_active":true},{"name":"seed-minimal-v1","version":"1.0.0","is_active":false}]
```

Both agree with the merged `EXPECTED` pin `{ products: 113, models: 1, offers: 114, assessments: 319,
queries: 0 }` (`scripts/test-orchestrator-full-run.js:180`): `launch-v2@2.5.0` ACTIVE,
`seed-minimal-v1@1.0.0` INACTIVE. The §5.2 zero baseline was re-verified read-only on each branch
(queries 0, build_candidates 0). Full-run preflight on branch -1:
`preflight ok: launch-v2@2.5.0, {"products":113,"models":1,"offers":114,"assessments":319,"queries":0}`.

#### 10.8.5 Suites and residue (§5.3 order across the two branches)

| # | Branch | Command | Result | Exit | Duration |
|---|---|---|---|---|---|
| 1 | -1 | `node scripts/test-orchestrator-full-run.js --model=launch-v2@2.5.0` | `== RESULT: 40 pass / 0 fail` | 0 | 24 s |
| 2 | -2 | `node scripts/test-orchestrator-commit.js` | `== RESULT: 51 pass / 0 fail` | 0 | 25 s |
| 3 | -2 | `npm run test:api:db` | `tests 20 / pass 20 / fail 0`, `duration_ms 167730.1737` | 0 | 168 s |

The residue probe (read-only; the seven asserted tables of §6 plus `recommendation_swap`) ran before and
after EACH suite on both branches. Every print was identical — every delta zero:

```
{"profiles":1,"queries":0,"results":0,"candidates":0,"components":0,"rejections":0,"presets":0,"swaps":0}
```

| Table | Before | After | Delta |
|---|---|---|---|
| `recommendation_profile` | 1 | 1 | 0 |
| `recommendation_query` | 0 | 0 | 0 |
| `recommendation_result` | 0 | 0 | 0 |
| `build_candidate` | 0 | 0 | 0 |
| `build_component` | 0 | 0 | 0 |
| `build_rejection` | 0 | 0 | 0 |
| `recommendation_preset` | 0 | 0 | 0 |
| `recommendation_swap` (extra probe) | 0 | 0 | 0 |

**Owner condition (2) — the inherited profile row.** On BOTH branches Phase B recorded
`id=918f1ae8-279b-444f-937a-ae2193c2f738`, `created_at=2026-10-28T23:50:47.566Z`; the same id and
created_at were re-read after every suite — unchanged. The run never wrote or deleted that row.

#### 10.8.6 Branch lifecycle

After all output was saved, only the two created branches were deleted, through the Neon API:
`DELETE …/branches/br-empty-haze-axq3wvys` → **HTTP 200**, follow-up GET → **HTTP 404**;
`DELETE …/branches/br-crimson-feather-axj2kq7m` → **HTTP 200**, follow-up GET → **HTTP 404**.
No TEST, shared, production or EU row was touched; the shell's `DATABASE_URL` stayed the unreachable
placeholder and `TEST_DATABASE_URL` was unset at the end of the run.

#### 10.8.7 Deviations (this run)

1. **Expected helper path absent.** `apps/api/test/db/recommendation-test-helpers.js` does not exist at
   `faca77c`; the profile-snapshot proof is inline in the three test files (§10.8.2 citations), and
   `presets.db.test.js` is id-scoped for profiles. Condition (1) was satisfied in substance before any write.
2. **Neon API host and URI route.** `api.neon.tech` DNS fails on this host; the same API was reached at
   `console.neon.tech/api/v2`. The connection URI comes from
   `GET /projects/{pid}/connection_uri?branch_id=…&database_name=neondb&role_name=neondb_owner&pooled=false`
   (the branch-scoped route 404s; without `pooled=false` the pooler host is returned — the first Phase A
   FAIL, corrected before any DB contact).
3. **Two-branch stricter reading of §5.0** (owner-sanctioned in the authorization): the full run took its
   own fresh branch; the commit harness and `test:api:db` shared a second fresh branch. This avoids the
   2026-11-29 D2 deviation; each branch got its own §4.1 setup and §4.2 measurement.
4. **Detached worktree.** The run used a detached worktree at `faca77c` because the PR branch is checked
   out in another session's worktree; the docs commit is pushed with `HEAD:feat/step6c-delete-composites`.
5. **Neon API key shared in chat.** The owner provided a fresh key in the session chat; it was used inline
   in API calls only, never written to disk or printed. Rotation recommended after the run.

#### 10.8.8 What this proves — and what it does not

It proves the step-6c tree (`faca77c`) against a real PostgreSQL on two isolated seeded branches: the §1
behaviours with residue zero — the composites deleted without behavioural regression in the three suites.
Per §9 it does not prove production or TEST data state, a deployed HTTP surface, engine quality or
performance, or an image build. The parent's archived-state field is not exposed by the list API; its
usability was proven by successful child creation and the measured baseline. R-41 stays OPEN: the owner
disposition accepted the inherited row for THIS run only.

#### 10.8.9 Open points this run touches

| Point | Status after this run |
|---|---|
| R-33 | **CLOSED 2026-12-02** — lifecycle gate MIGRATED with 0 problems on `faca77c`, this acceptance, and the recorded-edit chain (four consumer repoints, each followed by its own manifest record commit) |
| R-34 | stays CLOSED — provenance re-verified 2026-12-02 after the manifest's four recorded edits (66 blob-identical + 4 recorded edits); the §11.5 subpath set and the characterization fixtures are unchanged |
| R-35 | **CLOSED 2026-12-04** — 6c's deletion was evidenced here; 6d then retired the 57 old-path identity shims (PR #90, open for review), and `verify-docs` check 6 enforces the resulting layout |
| R-41 | OPEN — the disposition was per-run only |
