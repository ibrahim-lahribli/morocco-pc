# Development Notes

Operational knowledge base for `morocco-pc`. Purpose: capture verified workflows, failure modes, and lessons so future agents avoid repeating investigations.

- `CONTEXT.md` = what the project is and how it is designed.
- `DEVELOPMENT_NOTES.md` = what has been learned while developing it and how to avoid previous mistakes.

Navigation note (2026-12-16): this file is dated operational history and stays append-only. For
current layer documentation start at `docs/README.md`; paths and commands cited in dated entries
are as written at their date and are not rewritten.

## ENVIRONMENT

- Node.js project. Dependencies: `pg` (PostgreSQL client), `dotenv`. Node's built-in test runner for unit tests. No local PostgreSQL required.
- Database: PostgreSQL on **Neon** (cloud). Single shared development database; not disposable.
- Connection: `DATABASE_URL` from `.env`. `.env.example` contains the key name only, never a real value.
- Scripts bootstrap with `require('dotenv').config()` and exit immediately when `DATABASE_URL` is missing.
- Migration execution: `node scripts/run-migrations.js` applies the PENDING `database/migrations/*.sql` files in sorted filename order (tracked in the `schema_migrations` ledger, OG-14, 2026-10-04), then prints tables / foreign keys / enums / a UUID check. **The runner is re-runnable** — a second run reports "No pending migrations"; the old "not re-runnable" limitation is historical (see failure modes). Modes: `--dry-run`, `--check`, `--offline`, `--baseline`, `--test-db`.
- Test execution:
  - `npm run test:db` — connection + `public` table listing (`scripts/test-db.js`).
  - `npm run test:unit` — engine unit tests (`node --test "src/**/*.test.js"`).
  - Targeted DB scripts run directly with `node scripts/<name>.js` (see VERIFIED COMMANDS).

## VERIFIED COMMANDS

Commands verified to work in this repository/environment:

| Command | What it does | Re-run safe |
|---|---|---|
| `npm run test:db` | DB connection + table listing | yes |
| `node scripts/run-migrations.js` | applies PENDING migrations + verification (ledger-tracked, OG-14) | yes — re-runnable (pending-only) |
| `node scripts/test-compatibility.js` | Layer 1 compatibility/provenance constraints (fixture-based) | yes (47/47) |
| `node scripts/verify-hardware-schema.js` | hardware schema tables/constraints | no — BROKEN, see TESTING LESSONS 2026-09-19 bullet |
| `node scripts/test-layer3.js --verify --functional` | Layer 3 canonical schema functional tests (requires ALL THREE Layer 3 tables empty; bare run = preflight only) | only with flags + empty Layer 3 tables — **BLOCKED 2026-09-28** (store=2 / store_offer=101 / price_history=101 on shared DB *and* on the TEST branch; preflight fails before any write) |
| `node scripts/test-layer4.js` | Layer 4 canonical schema functional/integration tests (single transaction + SAVEPOINTs + final ROLLBACK); does NOT require empty Layer 4 tables; targets DATABASE_URL, not yet migrated to the TEST_DATABASE_URL guard | yes (transactional rollback; unguarded, runs on DATABASE_URL) |
| `node scripts/verify-schema.js` | columns/types for core tables | yes |
| `node scripts/verify-constraints.js` | indexes / primary keys | yes |
| `node scripts/verify-fks.js` | foreign keys | yes |
| `npm run test:unit` | recommendation engine unit tests (`src/recommendation/**`) | yes |
| `npm run seed` | applies `database/seeds/*.sql` in order (DML-only, idempotent) | yes (WHERE NOT EXISTS guards; fixed AND/OR precedence 2026-09-19) |
| `node scripts/run-seeds.js --dry-run` | reports seed statement counts without executing | yes |
| `git status`, `git diff`, `git log --oneline`, `git remote -v`, `git mv` | repo inspection / rename | — |

Note: commit and push commands were NOT executed in this session (the documentation task explicitly forbade them), so they are not listed as verified. UPDATE 2026-09-28: superseded — commits and pushes have since been exercised repeatedly on `master`. Deliberately no hash list here: an enumerated set of pushed/unpushed commits goes stale on the next push (the first such list was already wrong the same day it was written), so read the live state from `git status` / `git --no-pager log origin/master..HEAD`; see GIT LESSONS.

## KNOWN WORKING TOOLS

### Applying a new migration to the shared Neon database

#### Problem

~~`scripts/run-migrations.js` re-executes the full sequence every time with no applied-migrations tracking, and `002_enums.sql` uses a bare `CREATE TYPE`. Re-running the full sequence against the already-migrated Neon DB aborts at `type "product_category" already exists`.~~ **SUPERSEDED 2026-10-04 (OG-14):** the runner is ledger-driven over `schema_migrations` and applies only the pending tail, so re-running against the migrated Neon DB reports "No pending migrations" instead of aborting.

#### Failure

~~The full-sequence runner cannot be used twice against the live database.~~ **SUPERSEDED 2026-10-04:** true only of the pre-ledger runner; the ledger runner was re-run against the live DB (bare run and `--check`, both exit 0, "No pending migrations") on 2026-10-04.

#### Working solution

1. Create the new `NNN_*.sql` migration in `database/migrations/`.
2. ~~Apply ONLY that file with a one-off temp script (`pg.Client` + `fs.readFileSync`), run it, verify with read-only catalog queries, then delete the temp script.~~ **Updated 2026-10-04:** preview with `node scripts/run-migrations.js --dry-run`, then run `node scripts/run-migrations.js` — it applies only the pending tail (each file in its own transaction + ledger row). A pre-ledger database is adopted once with `--baseline` (writes the ledger, runs nothing); `--check` exits 1 while anything is pending.
3. ~~Confirm idempotency by applying the new file a second time when its safety gate allows (this is exactly how 011 was applied).~~ **Updated 2026-10-04:** idempotency is structural — a second run reports "No pending migrations" (verified 2026-10-04).

#### Rule for future agents

~~Never re-run the full runner on the live DB. Apply new migration files individually and delete the one-off script afterwards.~~ **Updated 2026-10-04:** run the ledger-driven runner at any time (ideally `--dry-run`/`--check` first); never bypass the ledger by replaying files by hand. See the 2026-10-04 TESTING LESSONS entry and `AGENTS.md` §7 rule 6.

### Live-database inspection before corrective migrations

#### Problem

The live Neon DB has drifted from the migrations before (undocumented Layer 3 and Layer 4 implementations).

#### Failure

Assuming the live DB matches the migration files leads to corrective migrations that do not apply or silently alter unintended objects.

#### Working solution

Inspect the live catalogs first with read-only queries and scripts: `node scripts/test-db.js`, `verify-schema.js`, `verify-constraints.js`, `verify-fks.js`, and one-off read-only SELECTs over `information_schema` / `pg_type`.

#### Rule for future agents

Never assume the live DB contains only the objects in Git migrations. Inspect tables, columns, enums, constraints, indexes, and row counts before planning schema work.

### Git operations

#### Working solution

- Working branch: `master`. Remote `origin` = https://github.com/ibrahim-lahribli/morocco-pc.git.
- Renaming a tracked file preserves history: `git mv <old> <new>` (used this session for `PROJECT_CONTEXT.md` → `CONTEXT.md`).
- Commit history uses conventional prefixes (feat, fix, docs, test) per `git log --oneline`.
- Change review: `git status --porcelain`, `git diff`.

#### Common failures

- None recorded this session. Historical (2026-09-18): untracked `.kilo/kilo.jsonc` observed (tool config — keep out of commits). UPDATE 2026-09-28: not present; `git status` is clean.

#### Rule for future agents

Stage only intended files; never stage `.env` or `node_modules`. Do not commit or push during documentation-only tasks unless instructed.

## IMPORTANT FAILURE MODES

Deduplicated historical lessons. Each entry records the problem, what failed, the working solution, and the rule for future agents.

### Migration numbering conflict (2026-09-11)

Problem: two migration files shared the same numeric prefix (a duplicate number was introduced), making filename-sort ordering ambiguous.

Failure: ordering was no longer deterministic; `005` and `006` prefixes collided.

Working solution: renamed `005_compatibility_tables.sql` → `006_compatibility_tables.sql` and `006_provenance_tables.sql` → `007_provenance_tables.sql`, and updated internal references.

Rule: always use padded sequential numbering (001, 002, …) and never reuse a number. Fix a conflict by renaming the affected files and updating references — never by inserting a new number mid-sequence.

### Hardware schema corrections after 004 (2026-09-11)

Problem: migration 004 introduced fields that were later removed or changed (inferred GPU fields, incorrect column types).

Failure: the initial hardware migration disagreed with the decided architecture.

Working solution: migration 004 was updated to the corrected schema for fresh databases, and a corrective `005_hardware_schema_corrections.sql` was added for the existing database using `IF EXISTS` / `IF NOT EXISTS` and safe casts — no data loss.

Rule: after a migration has been applied to a shared environment, add a corrective migration rather than rewriting history. Keep corrective SQL defensively idempotent for fresh and existing databases.

### test-compatibility.js cleanup ordering (2026-09-11, pre-existing)

Problem: re-runs failed with `ERROR: update or delete on table "product" violates foreign key constraint "motherboard_spec_product_id_fkey"`.

Cause: cleanup deleted `TestCompat%` products before the one-to-one spec rows, `component_assessment`, `benchmark_result`, `store_offer`/`price_history`, `product_variant`/`gpu_board_spec`, and seeded reference rows that FK-reference them; a leftover `memory_type 'TestDDR5Compat'` also blocked re-seeding.

Working solution: dependency-safe cleanup order — junction/compat rows → one-to-one spec rows → Layer 2/3 dependents → provenance/candidate/alias → `product` → reference rows (`product_family`, `chipset`, `socket`, `memory_type`, `manufacturer`). The test now passes 47/47 and is re-runnable.

Rule: when adding fixtures, add matching cleanup in dependency-safe order. Never delete `product` before its FK dependents.

### No fresh-migration verification (standing limitation)

Problem: a fresh 001→011 migration test requires an empty, isolated PostgreSQL database. A `TEST_DATABASE_URL` Neon branch has existed since 2026-09-21, but it snapshots parent data, so it is NOT an empty-DB migration test (no local `psql`, no Docker, no empty scratch DB).

Failure: `run-migrations.js` full re-run on the already-migrated DB aborts at `002_enums.sql` (bare `CREATE TYPE`, not idempotent).

Working solution: none yet. Layer 3 and Layer 4 reconciliations (010/011) were applied in place after confirming the target tables had 0 rows.

Rule: report fresh-migration as NOT VERIFIED / BLOCKED until run on an empty database (a Neon branch copy does not qualify — see the 2026-09-21 entry). Do not fake a fresh-migration result against the shared Neon DB or the branch. (Corrected 2026-09-28, audit D9: the pre-2026-09-21 reason "no isolated database exists at all" was wrong from 2026-09-21 onward; only the run itself is outstanding.) **Satisfied 2026-09-30 (OG-13):** the run happened on a throwaway Neon DB emptied to 0/0 — see the OG-13 CLOSED entry below and `docs/OPEN_GAPS.md` C-15.

### Isolated test DB via Neon branch (2026-09-21)

Purpose: the shared Neon DB is not disposable, and Engine 5 will be the first code that writes to Layer 4, so write-capable tests must target an isolated Neon branch — never the shared DB.

Working solution: `TEST_DATABASE_URL` (key only in `.env.example`, never a value) + `scripts/lib/db-url.js` guard (`resolveTestDbUrl(env)` pure + `getWriteTestDbUrl()` dotenv wrapper; `connectionTimeoutMillis: 15000` convention kept). The guard THROWS when `TEST_DATABASE_URL` is unset, empty, or unparseable, when `DATABASE_URL` is unset, or when the normalized hosts match (lowercased host, `-pooler` suffix stripped from the first label, so pooled-vs-direct same endpoint is rejected); error messages are fixed strings that never include any URL, credential, or host value. Existing scripts keep reading `DATABASE_URL` unchanged. Guard tests: `node --test scripts/lib/db-url.test.js` (not part of `npm run test:unit`).

Rule: all Engine 5 write tests must use the guard helper. A Neon branch copies current state (snapshots the parent at creation), so it is NOT a fresh-migration test — if seeds or migrations change on the parent later, test-scratch drifts and must be reset from the parent before write tests. Fresh 001→011 migration stays reported as NOT VERIFIED unless run on an empty database. (Satisfied 2026-09-30, OG-13 — see C-15 in `docs/OPEN_GAPS.md`.)

### Neon connection intermittency

Problem: Neon is a shared cloud service; connections can stall or be slow.

Failure: scripts without a timeout can hang; intermittent connectivity was observed during development.

Working solution: DB scripts set an explicit connection timeout — e.g. `connectionTimeoutMillis: 15000` in `scripts/test-layer3.js`. Prefer short-lived connections and read-only catalog queries for inspection.

Rule: always set explicit timeouts in DB scripts; never assume a long-lived connection.

### Layer 3 schema drift (2026-09-11)

Problem: live `store` / `store_offer` / `price_history` did not match migration 009 — a pre-existing, undocumented earlier implementation with different CHECK constraints, nullable NOT-NULL columns, extra indexes, and an old offer-level unique constraint.

Working solution: all three tables had 0 rows, so migration 010 reconciled in place (naive timestamps → `TIMESTAMPTZ`, canonical checks, removed `uq_store_offer_store_product_variant`, canonical indexes).

Rule: migration 009 is the authoritative fresh-DB Layer 3 schema; post-009 changes need new corrective migrations. Multiple offers per store/product/variant are legitimate — do not reintroduce offer-level uniqueness.

### Minimal seed set (2026-09-19)

Working solution: `database/seeds/001_minimal_builds.sql` (15 products; 2 variants — 1 GPU product x 2 variants; 16 offers; 25 assessments; 1 scoring_model `seed-minimal-v1/1.0.0`: 2 CPUs incl. one iGPU for the OPTIONAL path, 2 MB/RAM/SSD/PSU/case/cooler) + `scoring_model seed-minimal-v1/1.0.0` with the complete Decision 3(a) JSONB + `scripts/run-seeds.js` (`npm run seed`, `--dry-run`), verified: re-run safe, live `verify-schema.js` shows no `product_variant.overrides` column (CONTEXT.md overrides note corrected 2026-09-21), one-off E2E (temp script, deleted) ran Engine 1→2→3→4 live: GAMING and OFFICE both yield 25 capped builds with PASS+UNKNOWN verdicts and finite scores.

Rule: seeds are DML-only, idempotent `INSERT ... WHERE NOT EXISTS` on natural keys, `Seed %`/`SEED-` prefixed, applied via `run-seeds.js` — never through `run-migrations.js`. Layer-4 tables stay empty (Engine 5 future). `product_variant.overrides` doc-drift RESOLVED 2026-09-21 (CONTEXT.md corrected; column does not exist).

### Layer 4 schema drift (2026-09-12)

Problem: the live DB already contained the five Layer 4 tables plus a `component_role` enum — undocumented, empty, and with defects vs the agreed architecture (naive timestamps, nullable `scoring_model_id`, redundant `build_component.category`, `>= 0` price checks, missing uniqueness on ranks/roles).

Working solution: `011_reconcile_layer4.sql` (dual-mode: fresh-create vs 0-row reconcile, with a safety gate) applied and re-applied to confirm idempotency, then verified with read-only catalog queries. Full details: `database/LAYER4_RECONCILIATION_PLAN.md`.

Rule: migration 011 is the canonical Layer 4 schema — do not create Layer 4 tables from scratch. `scripts/test-layer4.js` exercises the canonical schema (single transaction, SAVEPOINTs, rollback).

### run-migrations.js non-idempotency (tool limitation)

Problem: the runner re-executes every file with no applied-migrations tracking; `002_enums.sql` uses a bare `CREATE TYPE`.

Failure: a second full run against the live DB aborts; new migrations (010, 011) had to bypass the runner.

Working solution: apply new migration files individually through a one-off temp script, then delete it (011 was additionally re-applied to confirm idempotency). **SUPERSEDED 2026-10-04 (OG-14):** the runner is now ledger-driven over a `schema_migrations` table and applies only the pending tail, so a plain `node scripts/run-migrations.js` is safe and re-runnable again — the throwaway-script workaround is no longer needed. See the 2026-10-04 TESTING LESSONS entry.

Rule: ~~treat the runner as safe only for the first run on a fresh database; otherwise apply files individually.~~ **Updated 2026-10-04:** the ledger makes the runner pending-only, so it is safe to run at any time; use `--baseline` once on a pre-ledger database, and `--dry-run`/`--check` before applying.

### Timestamp double-conversion pitfall (migration 011)

Problem: `ALTER COLUMN ... TYPE TIMESTAMPTZ USING col AT TIME ZONE 'UTC'` is only safe for `timestamp without time zone`. If the column is already `TIMESTAMPTZ`, `AT TIME ZONE 'UTC'` produces a naive timestamp that PostgreSQL re-interprets in the session timezone — shifting values on non-UTC sessions.

Working solution: 011 loops over `information_schema.columns` and converts ONLY columns still typed `timestamp without time zone`, so it is safe against both starting states.

Rule: guard timezone-conversion SQL by the starting column type; never assume a single starting state in corrective migrations.

### Documentation status drift (2026-09-18)

Problem: engine implementation commits landed without updating CONTEXT.md's status sections. Both `CONTEXT.md` and this file were last touched at `3131ab5` (feat(engine2c), 2026-09-12) while later commits (2026-09-14…18) implemented Engine 2D filtering, Stage 1 offer pre-selection (`offers/`), Engine 3 assembly Steps 1–4 + barrel (`assembly/`), and the Decision 11 scoring-model loader (`scoring/`) — leaving CURRENT STATUS / "Currently next" / "NOT implemented" stale for 6 days.

Failure: any agent trusting CONTEXT.md's "NOT implemented (Engines 3–6)" would re-implement existing modules or mis-plan follow-up work.

Rule: update CONTEXT.md's status sections in the same session/commit that lands engine code; never trust status sections without cross-checking `git log -1 -- src/recommendation/<module>` dates first.

## DATABASE LESSONS

- The shared Neon database is **not a disposable test database** — never reset, drop, or restore it.
- Never use destructive reset operations (DROP / TRUNCATE / restore) for testing.
- Use a transaction for fixture-based functional tests and roll back fixtures — see `scripts/test-layer4.js` (single transaction + SAVEPOINTs + explicit reverse-dependency cleanup + final ROLLBACK). Fixture tests that do not use transactions (`test-compatibility.js`, `verify-hardware-schema.js`) must delete their fixtures explicitly in dependency-safe order.
- Roll back or delete test fixtures so tests stay re-runnable.
- Use connection timeouts in scripts (Neon intermittency).
- Distinguish schema drift from migration history: the live DB has drifted before (Layers 3 and 4) while the migrations became authoritative for fresh databases.
- Inspect live metadata (tables, columns, enums, constraints, indexes, row counts) before creating corrective migrations.
- `NULL` means UNKNOWN; UNKNOWN never means PASS. Do not write migrations that blur this distinction.
- Never claim a fresh migration was verified unless it ran on an isolated empty database.

## TESTING LESSONS

- `npm run test:db` — connection + table listing. No fixtures. Safe to rerun.
- `node scripts/test-compatibility.js` — Layer 1 compatibility tables, partial unique indexes, provenance/data-quality rules. Uses and cleans `TestCompat%` fixtures. Safe to rerun (47/47). Do **not** use the `TestCompat%` prefix for real data.
- `node scripts/verify-hardware-schema.js` — hardware spec tables and CHECK constraints. BROKEN — not safe to re-run; see 2026-09-19 bullet below.
- `node scripts/test-layer3.js` — Layer 3 canonical schema (columns, CHECKs, indexes, enums). Requires all three Layer 3 tables to be empty (`store`, `store_offer`, `price_history`); transactional cleanup. Safe to rerun ONLY when they are empty — **cannot pass in either environment as of 2026-09-28** (2/101/101 rows on the shared DB and on the TEST branch); preflight fails cleanly before any write.
- `node scripts/test-layer4.js` — Layer 4 canonical schema (migration 011): 9-FK layout, CHECKs, uniqueness (ranks, component roles), `component_role` enum; fixture-based with final rollback; does NOT require empty Layer 4 tables. Safe to rerun. Unguarded — reads `DATABASE_URL`.
- `node scripts/check-og01-coverage.js` — OG-01 assessment-coverage gate (read-only; reads `DATABASE_URL`, no `TEST_DATABASE_URL` guard needed because it never writes). FAILs (exit 1) while any ACTIVE product has zero `component_assessment` rows for its role's required types; seed 001's deliberate no-evidence fixture (`Seed NZXT H5 Flow Compact`) is excluded and reported; `--strict` also fails partially-covered products — only valid after batch 2, because seed 001's fixtures are deliberately partial. Verified 2026-09-30: 85 products / 255 rows, exit 1 (seed 004a unapplied).
- **2026-10-04 — OG-14 CLOSED (migration ledger) + OG-25 CLOSED (benchmark drift reconciled, migration 012):** `scripts/run-migrations.js` is now LEDGER-DRIVEN; it creates and reads `schema_migrations(filename TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())` (created by the runner itself, not a numbered migration, so a fresh `001→012` replay stays clean), applies only the pending tail — each file in its own transaction plus a ledger row — and is re-runnable (the bare `CREATE TYPE` in `002_enums.sql` no longer aborts a second run). Modes: `--dry-run`, `--check`, `--offline`, `--baseline` (adopt an already-migrated DB by writing the ledger only), `--test-db` (guarded `TEST_DATABASE_URL`). Pure diff logic lives in `scripts/lib/migrations.js` (`pendingMigrations` / `staleLedgerEntries`), unit-tested by `scripts/lib/migrations.test.js` (10 tests, PASS, `node --test scripts/lib/migrations.test.js`). Applied 2026-10-04: the shared DB and the TEST branch were each baselined once (11 files), then the shared DB ran its single pending file `012_reconcile_benchmark_drift.sql`; both now carry a 12-row ledger, bare re-run and `--check` both report "No pending migrations". `012` (OG-25) reconciles the earlier OG-13 drift: it rewrites the three benchmark CHECKs to the live stricter form (NULL escape removed), adds `chk_benchmark_result_metric_value_finite`, and creates the five live-only indexes, all verbatim from `pg_get_constraintdef` / `pg_get_indexdef`, all guarded (`DROP ... IF EXISTS`, `CREATE ... IF NOT EXISTS`) so it is a no-op on the already-drifted live DB. `schema-digest` moved `de031a6559fa56c9` → `d41dec0e5a6f1db1` only because the ledger added the `schema_migrations` table (39→40 tables); `012` itself added no structural delta versus live (the benchmark constraints/indexes matched before and after). **Honest limit:** the empty-DB replay is still BLOCKED — no empty scratch database exists (`TEST_DATABASE_URL` is a parent snapshot, no Docker/local `psql`), so the re-runnable runner was proven against real drifted databases, not a from-scratch build; OG-13 itself stays CLOSED on its own 2026-09-30 evidence.
- **2026-10-04 — OG-14/OG-25 doc-propagation sweep (same session):** closure claims were grepped across the tree and the residue fixed: the AGENTS §8 "never re-run the full migration runner" hard rule now reads "never bypass the migration ledger"; this file's "KNOWN WORKING TOOLS → Applying a new migration to the shared Neon database" section and the architecture doc §16 rows 661 (tracking) / 666 (benchmark drift) carry SUPERSEDED/CLOSED markers; `docs/RECIPES/add-a-migration.md` line endings were restored to CRLF (stray-LF violation); `scripts/verify-docs.js` derives the AGENTS range citation from the computed last migration instead of a hardcoded `012`; the runner's `--offline` help text now states `--offline --check` always exits 1 (no ledger → every file pending). Re-verified after the sweep: `verify-docs` offline + `--live` PASS, `test:unit` 859/0, migrations tests 10/10, `run-migrations --check` exit 0.

- **2026-09-30 — OG-13 CLOSED (fresh-migration verification, the U1/F13 residue):** ran the full `run-migrations.js` 001→011 replay on a throwaway Neon DB (user-supplied; emptied to 0 tables / 0 enums first via a one-off script, deleted after). All 11 migrations applied in order with zero errors. Structural diff vs live (tables/columns/enums/constraints/indexes): 39/39 tables, 336/336 columns, 14/14 enums identical. 15 diff lines, all live-has-more: 3 benchmark CHECKs stricter live (live drops the `IS NULL OR` escape on `sample_size`/`resolution_width`/`resolution_height`), `chk_benchmark_result_metric_value_finite` live-only, 5 live-only performance indexes (benchmark_source name UNIQUE + id, component_assessment product_id + type, scoring_model is_active) — none in any migration or doc; provenance unknown (pre-migration manual work or a lost migration). Lesson: the drift is in benchmark-table hardening, which no engine code reads — engine-relevant structures replay faithfully. Forward-tracked as OG-25 (migration 012 to reconcile vs document live-only provenance).
- **2026-09-28 — audit D8 (guard coverage + operational consequence):** only 3 scripts use the `TEST_DATABASE_URL` guard (`measure-orchestrator.js`, `test-orchestrator-commit.js`, `test-orchestrator-full-run.js`); 10 read `DATABASE_URL` unchanged (`run-migrations.js`, `run-seeds.js`, `test-compatibility.js`, `test-db.js`, `test-layer3.js`, `test-layer4.js`, and the 4 `verify-*.js`). Consequence: the documented `AGENTS.md` §6 command `node scripts/test-layer3.js --verify --functional` **cannot pass today** — its preflight asserts all three Layer 3 tables are empty and throws `STOP: Layer 3 tables contain rows` before any write (live counts 2026-09-28: store=2, store_offer=101, price_history=101). Pointing the script at `TEST_DATABASE_URL` does NOT help either: the branch was measured on 2026-09-28 to hold the same 2/101/101 rows (a Neon branch is a snapshot/reset of the parent, never an empty database). To actually run it, clear Layer 3 tables on the branch or use a fresh isolated DB. Also verified: `test-layer4.js` never asserts empty tables (it only logs counts and checks `TestL4%` leftovers).
- `npm run test:unit` — pure unit tests for `src/recommendation/**` (Engines 1–4 + retention/Stage 1/2D/assembly + ranking; 829 tests as of 2026-09-28); no database required.
- Engine 2C: `selectCandidatePool()` (`src/recommendation/candidates/select.js`) is the canonical pool selector; `pool.test.js` covers eligibility, variant-identity, dedup, global-only `EMPTY_CANDIDATE_POOL`, ordering, determinism, and non-responsibilities. Existing `candidates.test.js` fixtures updated to valid Engine 2B identities (GPU variants carry ids; non-GPU carry null).
- Environmental limitations: a fresh `001→NNN` migration cannot be verified in this environment (branch exists via `TEST_DATABASE_URL` since 2026-09-21, but it snapshots parent data — only an empty-DB run qualifies; corrected 2026-09-28, audit D9; the runner is now ledger-driven so the individual-file workaround is superseded 2026-10-04, OG-14); DB-backed scripts need network access to Neon and a configured `DATABASE_URL`.
- Fixture cleanup requirement: everything created must be removed/rolled back in reverse-dependency order; row counts return to baseline.
- 2026-09-19 session — Engine 4 (Decision 13 STEP 1-3) + Decision 15: `npm run test:unit` = 584 pass / 0 fail. Engine 4 scoring arithmetic now fully implemented: `load-assessments.js` (component_assessment loader), `effective-score.js` (STEP 1), `candidate-score.js` (STEP 2), `build-score.js` (STEP 3). Decision 15 resolved: UNKNOWN pairwise-count producer (Engine 2D verdict → Engine 3 build → Engine 4 batch fallback). Two items worth recording:

  - **NULL-score bug caught by tests (effective-score.js / STEP 1):** `component_assessment` has no unique constraint on `(product_id, assessment_type)`, so multiple rows per (product, type) are legal. Decision 13's formula treats a NULL-score row identically to a missing row (`effective = max(0, neutral_baseline - no_evidence_penalty)`). The adopted `selectAssessmentRow` policy ("newest assessed_at, id ASC tie-break wins", same pattern as Decision 8) means a newer NULL-score row **shadows** an older scored row — the formula's "the row's score column is NULL" branch reads exactly as the policy produces. Verified by existing test `A2: a newer NULL-score row shadows an older scored row (formula verbatim)` in `candidate-score.test.js` (P3: newest VALUE row has score null → VALUE effective 40, both branches agree). If the row-selection policy were ever changed (e.g. "pick the newest *scored* row, skip NULLs"), this test would break — it is the contract boundary for the NULL-as-missing semantics.

  - **Decision 15 producer/consumer split (ENGINE 2D → ENGINE 3 → ENGINE 4):** the UNKNOWN pairwise-count flows as a plain integer across three modules with no re-derivation. Engine 2D (`filtering/filter.js`) counts, per verdict, the pair records whose aggregated status resolved UNKNOWN and emits `unknown_pairwise_count` on the frozen verdict. Engine 3 (`assembly/assemble.js`) sums those counts per assembled build in the same EXPANSION_ORDER pass, emitting `unknown_pairwise_count` on the frozen build (GPU-omit path contributes 0). Engine 4 (`scoring/build-score.js`) makes `unknownPairwiseCounts` OPTIONAL in the batch form: an explicit injected array still wins; when absent, the count is read per build from `build.unknown_pairwise_count` (Decision 15 fallback), and a missing/invalid build count fails fast via the existing `MISSING_REQUIRED_FIELD` / `INVALID_FIELD_VALUE` vocabulary. The rejected alternatives (pair-identity lists carried through builds; per-build pair recomputation among chosen components) remain documented in Decision 15's "Rejected alternatives" — do not silently revive them. **Partially superseded (2026-09-21, Decision 16):** the per-build pair recomputation is now adopted for VALIDATION only — Engine 3's DFS gates branches on Engine 2D's own pair evaluators over picked combinations — while the count producer chain above is untouched (the DFS pairs are never counted into `unknown_pairwise_count`). **Superseded (2026-09-27, Decision 23 O2):** Engine 3 no longer sums the verdict counts — `finishPath` recomputes the count build-locally over the picked components (`countBuildLocalUnknownPairs`, each co-occurring pair once, absent partner → 0, verdict field never read); the verdict-level field is kept and validated but no longer consumed by scoring.
- 2026-09-18 reconciliation run (all verified live): `npm run test:unit` = 499 pass / 0 fail, covering Engine 1, Engine 2 (2A–2D), Stage 1 offers, Engine 3 assembly Steps 1–4, and the Decision 11 scoring-model loader + iGPU handoff (supersedes the "Engine 1–2C" scope note above). DB scripts: test-compatibility 47/47, verify-hardware-schema 31/31, test-layer4 67/67 (+ verified clean rollback), test-layer3 full mode PASS.
- `node scripts/test-layer3.js` is flag-gated: a bare run executes ONLY the preflight. Full coverage requires `node scripts/test-layer3.js --verify --functional` (verified 2026-09-18: Preflight / Metadata / Functional all PASS).
- Fixture leftovers observed (2026-09-18): the live DB still holds 20 fixture products (10 × `Test Product%`/`TEST-SKU-%`, 4 × `TestCompat%`, plus their manufacturers) — pre-existing rows from earlier runs, not created by that day's passing runs (each script deletes only its own run's fixtures; cause of the leftovers not investigated). Account for these when checking "row counts return to baseline". **RESOLVED (2026-09-19):** the 20 leftover fixture products were removed from the live DB by a guarded, transactional delete; 0 fixture products remain as of 2026-09-19, so the "row counts return to baseline" caveat no longer applies — the live-catalog baseline is now the seed set (`Seed %`/`SEED-` rows; see "Minimal seed set" above).
- 2026-09-19: `node scripts/verify-hardware-schema.js` is currently BROKEN against the seeded DB (not fixed in this session). Its startup cleanup step aborts with an FK violation when deleting the `memory_type 'DDR5'` row — the seed now owns that natural key via its `platform_memory_support` row (`Seed AMD AM5` ↔ `DDR5`) — and its setup recreates ~10 products / 8 variants with no final cleanup, so its fixtures accumulate across runs (self-polluting). Needs a fix before it can run again safely: rescope reference rows away from seed-owned natural keys, add a real end-of-run cleanup, add row-count output — supersedes the "Safe to rerun" note above and the VERIFIED COMMANDS table entry for this script until then.
- Engine-behavior flag (2026-09-19, recurring pattern — not resolved): Engine 2D's best-of-partner aggregation has now been observed twice masking pair-level FAIL/UNKNOWN at the relationship-status level — Engine 3 GPU-wiring session (UNKNOWN masked) and the 2026-09-19 session (two FAIL pairs masked: CPU↔MB exact-SKU override, GPU length). Worth a dedicated look at whether relationship-level status should ever surface "has at least one FAIL partner" alongside best-of, before Engine 5 ranking consumes these verdicts — flagged as a recurring pattern only; not resolved here. **RESOLVED for the assembly stage (2026-09-21, Decision 16):** Engine 3's DFS now re-checks picked combinations pairwise with Engine 2D's own evaluators and abandons branches whose pair aggregates to FAIL, so masked pair-level FAILs no longer reach assembled builds (UNKNOWN pairs stay eligible by contract). The verdict-level question itself stays open for Engine 5 separately.
- 2026-09-21 Decision 16 implementation pass (all verified live: `npm run test:unit` = 619 pass / 0 fail): Engine 3 pairwise branch validation. `filtering/filter.js` exports the 8 pair evaluators + `aggregateCompatibilityResults` + `FINAL_STATUSES` (re-exports; no barrel change — assemble.js consumes `../filtering/filter` directly, igpu-map precedent). The Engine 3 input contract is now TEN fields (`filtering_context`, validated top-level-shape-only, reference-preserved; pipeline.js passes its already-required `sources.filteringContext` through). `assemble.js` gates every tentative pick with a frozen per-role check table (MOTHERBOARD/RAM/PSU/CASE/CPU_COOLER; canonical arg order flipped only for `case_radiator`); a FAIL pair abandons the branch silently (no new output field, no log); GPU-omit paths evaluate no GPU pair; `unknown_pairwise_count` semantics unchanged. Test-surface updates: assemble.test.js boundary tests (dropped the `'filtering/'` needle; five allowed requires), 5 new unit tests + 1 end-to-end pipeline test reproducing the seeded CPU2×MB1 exact-SKU-FAIL shape (fixture extensions are pool-scoped, so no existing assertion changed); input.test.js / gpu-input.test.js fixture builders carry the new field.
- 2026-09-21 query/ loader implementation pass (all verified live: `npm run test:unit` = 636 pass / 0 fail, +17 new): `src/recommendation/query/` (`load-query-input.js`, `index.js` barrel, `load-query-input.test.js`). Real lesson: `validateScoringModelId` (load-scoring-model.js:76-91) checks non-empty string only — no UUID-shape check — so `validateQueryId` does the same by convention; a malformed (but non-empty-string) query id therefore reaches PostgreSQL as `$1`, which raises 22P02 (invalid text representation) and ABORTS the Decision 17.5 `REPEATABLE READ READ ONLY` snapshot transaction. Consequence: the future orchestrator wrapper (`runRecommendationSnapshot`) must ROLLBACK on ANY thrown error, not only on loader-mapped `CandidateSelectionError`s, or the connection is left in an aborted-transaction state. Same hazard already exists for `loadScoringModel`'s pinned id. Second lesson: whole-source substring boundary tests self-match the loader's own comments (e.g. a test banning `BEGIN` fails on the header's "NO BEGIN" sentence) — assert `require()` allow-lists plus SQL-constant/executed-query checks instead of raw source substring bans for documented policy words.
- 2026-09-22 Engine 5a ranking implementation pass (all verified live: `npm run test:unit` = 724 pass / 0 fail, +55 new): `src/recommendation/ranking/` (`rank.js`, `index.js` barrel, `rank.test.js`, `index.test.js`). Pure Decision 18 ranking: sort (rounded build_score DESC → rounded total_price ASC → signature ASC by code unit), G1 status gate, contiguous ranks, duplicate-signature fail-fast, `TOP_N_PERSISTED = 10`, `explanation: null`; `EXPANSION_ORDER` imported from the assembly public barrel. Two lessons worth recording:

  - **deepFreeze ordering pitfall (rank.js):** pre-freezing an array (or any container) BEFORE handing it to the private `deepFreeze` short-circuits the recursion — the `!Object.isFrozen(value)` guard skips the whole subtree, leaving the ELEMENTS unfrozen while the container reads as frozen (`Object.isFrozen(result.ranked)` true, `Object.isFrozen(result.ranked[0])` false). The fix: build the plain (unfrozen) arrays and let one `deepFreeze({ ranked, top_n })` walk children-first, freezing containers last. Caught by the "every ranked entry is deeply frozen" test; the same guard pattern exists in assemble.js/context-loader.js deepFreeze copies — never pre-freeze a container you expect deepFreeze to seal deeply.

  - **round2 shortest-decimal half-up (rank.js):** `Math.round(x * 100) / 100` is NOT half-up on the shortest decimal representation — `Math.round(1.005 * 100)` yields 100 (binary float: 1.005 stores as 1.00499999...), so 1.005 → 1.00 instead of the Decision 18.3-addendum-required 1.01. The string-exponent technique reads `String(x)`, shifts the decimal point two places right in the digits themselves, rounds the resulting integer on the first discarded digit (>= '5' rounds up), and scales back by /100 — 1.005 → "100"+"5" → 101 → 1.01, 2.675 → 2.68, 87.4949 → 87.49. Values whose `String()` form uses scientific notation fall back to the plain `Math.round(x * 100) / 100` guard per the recorded rule. Verified by dedicated round2 table tests.
- Engine-behavior flag (2026-09-20 — not fixed): retention/retain.js validates incoming verdicts as "object + eligible status" only, lighter than assembly/assemble.js's full 8-field validateVerdict(); currently safe — retention's only documented producer is filterCandidates' trusted frozen output — but a corrupt REJECT record would be silently dropped rather than fail-fasting if retention is ever called with an untrusted/hand-built filterResult; not fixed (would duplicate validateVerdict logic across two modules) — flagged for the future orchestrator to be aware of the trust boundary.

## GIT LESSONS

- Branch convention: work on `master` (the only branch in the repository).
- Change checking: `git status --porcelain`, `git diff`, `git log --oneline`.
- Renames preserve history: `git mv <old> <new>` (verified this session: `PROJECT_CONTEXT.md` → `CONTEXT.md`).
- Commit history uses conventional prefixes (feat, fix, docs, test) — keep that style.
- Commit/push: history shows commits on `master` pushed to `origin`. Historical (2026-09-18): the exact commit/push commands were NOT re-verified in that session (the task forbade committing). UPDATE 2026-09-28: superseded — commits and pushes have since been exercised repeatedly on `master`. No hash list is kept here (the first one went stale the same day it was written); check `git status` / `git --no-pager log origin/master..HEAD` for what is unpushed.
- Common failures: none recorded this session. Historical (2026-09-18): working-tree noise untracked `.kilo/kilo.jsonc` (tool config — keep out of commits). UPDATE 2026-09-28: not present; `git status` is clean.
- `.env`, `node_modules`, logs are gitignored; never force-add or expose them.
- Non-interactive/agent shells: plain `git log` / `git diff` open an interactive pager and can hang the session; use `git --no-pager log ...` / `git --no-pager diff ...` (verified 2026-09-18).

## DOCUMENTATION UPDATE RULE

At the end of every significant development session, update `DEVELOPMENT_NOTES.md` when you discover:

- a new failure
- a new working solution
- an environment limitation
- a database-specific issue
- a migration lesson
- a testing lesson
- a Git/tooling lesson

Do not record trivial events. Never store secrets. Never claim something was tested if it was not actually executed.
## 2026-09-23 — Decision 20 real measurement (measure-orchestrator.js first execution)

Seed: the minimal seed (`database/seeds/001_minimal_builds.sql`) — 15 products / 16 offers (preflight `{"products":15,"models":1,"offers":16,"assessments":25,"queries":0}`, seed scoring_model pinned by id, isolated test-scratch branch only; measurement queries inserted then deleted, `recommendation_query back to 0 rows`).

Fix: `scripts/measure-orchestrator.js` local duplicate `rankBuilds` removed; script now imports the real `rankBuilds` from `src/recommendation/ranking/` (Decision 18) and calls `rankBuilds({ builds }).ranked[0]` for the rank-1 lines (real `ROLE:product_id:variant` signatures incl. the `GPU::` omitted slot).
Raw output of `node scripts/measure-orchestrator.js` (query ids redacted — per-run UUIDs; every number verbatim, unrounded):

```text
target: test-scratch only (host redacted — isolated branch, never the shared DATABASE_URL)
the shared DATABASE_URL is never contacted and never printed
preflight ok: {"products":15,"models":1,"offers":16,"assessments":25,"queries":0} (seed scoring_model <uuid>)
inserted measurement queries: <uuid>, <uuid>

== query GAMING | budget 15000 MAD | id <uuid>

  configured cap: 25 build(s)
      scores: build_score min 28.50 | max 49.78 | mean 40.23 | distinct 22 | gap 21.28
    structure (role / distinct / first-change / predicted / deviation):
      CPU           distinct  1  first-change    -  predicted     64  | single value in the run
      MOTHERBOARD   distinct  1  first-change    -  predicted     64  | single value in the run
      RAM           distinct  2  first-change   19  predicted     32  | earlier than predicted (pruning / GPU-omit shorten later chains)
      GPU           distinct  2  first-change   16  predicted     16  | matches the mixed-radix prediction
      PSU           distinct  2  first-change    8  predicted      8  | matches the mixed-radix prediction
      CASE          distinct  2  first-change    4  predicted      4  | matches the mixed-radix prediction
      CPU_COOLER    distinct  2  first-change    2  predicted      2  | matches the mixed-radix prediction
      SSD_BOOT      distinct  2  first-change    1  predicted      1  | matches the mixed-radix prediction

  raised cap 100000 (in-memory copy; DB value untouched): 113 build(s)
      scores: build_score min 26.86 | max 53.98 | mean 40.43 | distinct 96 | gap 27.13
    structure (role / distinct / first-change / predicted / deviation):
      CPU           distinct  2  first-change   79  predicted    128  | earlier than predicted (pruning / GPU-omit shorten later chains)
      MOTHERBOARD   distinct  2  first-change   39  predicted     64  | earlier than predicted (pruning / GPU-omit shorten later chains)
      RAM           distinct  2  first-change   19  predicted     32  | earlier than predicted (pruning / GPU-omit shorten later chains)
      GPU           distinct  2  first-change   16  predicted     16  | matches the mixed-radix prediction
      PSU           distinct  2  first-change    8  predicted      8  | matches the mixed-radix prediction
      CASE          distinct  2  first-change    4  predicted      4  | matches the mixed-radix prediction
      CPU_COOLER    distinct  2  first-change    2  predicted      2  | matches the mixed-radix prediction
      SSD_BOOT      distinct  2  first-change    1  predicted      1  | matches the mixed-radix prediction

  rank 1 (real Decision 18 ranking/ module):
    configured cap : score 49.78 | total 13150.00 | signature <full canonical signature, differs from raised only in MOTHERBOARD+SSD_BOOT picks>
    raised cap     : score 53.98 | total 12250.00 | signature <full canonical signature, differs from configured only in MOTHERBOARD+SSD_BOOT picks>
    rank 1 is a DIFFERENT build capped vs uncapped (score differs)

== query OFFICE | budget 10000 MAD | id <uuid>

  configured cap: 18 build(s)
      scores: build_score min 28.02 | max 48.48 | mean 38.87 | distinct 18 | gap 20.46
    structure (role / distinct / first-change / predicted / deviation):
      CPU           distinct  2  first-change    1  predicted    128  | earlier than predicted (pruning / GPU-omit shorten later chains)

      MOTHERBOARD   distinct  2  first-change    1  predicted     64  | earlier than predicted (pruning / GPU-omit shorten later chains)
      RAM           distinct  2  first-change    1  predicted     32  | earlier than predicted (pruning / GPU-omit shorten later chains)
      GPU           distinct  2  first-change    1  predicted     16  | earlier than predicted (pruning / GPU-omit shorten later chains)
      PSU           distinct  2  first-change    1  predicted      8  | earlier than predicted (pruning / GPU-omit shorten later chains)
      CASE          distinct  2  first-change    2  predicted      4  | earlier than predicted (pruning / GPU-omit shorten later chains)
      CPU_COOLER    distinct  2  first-change    3  predicted      2  | later than predicted (option combinations pruned)
      SSD_BOOT      distinct  2  first-change    4  predicted      1  | later than predicted (option combinations pruned)

  raised cap 100000 (in-memory copy; DB value untouched): 18 build(s)
      scores: build_score min 28.02 | max 48.48 | mean 38.87 | distinct 18 | gap 20.46
    structure (role / distinct / first-change / predicted / deviation):
      CPU           distinct  2  first-change    1  predicted    128  | earlier than predicted (pruning / GPU-omit shorten later chains)
      MOTHERBOARD   distinct  2  first-change    1  predicted     64  | earlier than predicted (pruning / GPU-omit shorten later chains)
      RAM           distinct  2  first-change    1  predicted     32  | earlier than predicted (pruning / GPU-omit shorten later chains)
      GPU           distinct  2  first-change    1  predicted     16  | earlier than predicted (pruning / GPU-omit shorten later chains)
      PSU           distinct  2  first-change    1  predicted      8  | earlier than predicted (pruning / GPU-omit shorten later chains)
      CASE          distinct  2  first-change    2  predicted      4  | earlier than predicted (pruning / GPU-omit shorten later chains)
      CPU_COOLER    distinct  2  first-change    3  predicted      2  | later than predicted (option combinations pruned)
      SSD_BOOT      distinct  2  first-change    4  predicted      1  | later than predicted (option combinations pruned)

  rank 1 (real Decision 18 ranking/ module):
    configured cap : score 48.48 | total 9800.00 | signature <canonical signature with GPU:: omitted slot>
    raised cap     : score 48.48 | total 9800.00 | signature <identical canonical signature>
    rank 1 is THE SAME build capped vs uncapped (score equal)

== K=5 extrapolation (arithmetic only; the synthetic run was SKIPPED - see note)
  CPU           first change at build 78125 (beyond the cap)
  MOTHERBOARD   first change at build 15625 (beyond the cap)
  RAM           first change at build 3125 (beyond the cap)
  GPU           first change at build 625 (beyond the cap)
  PSU           first change at build 125 (beyond the cap)
  CASE          first change at build 25 (within the cap)
  CPU_COOLER    first change at build 5 (within the cap)
  SSD_BOOT      first change at build 1 (within the cap)
  With K=5 options per role and cap 25 the only roles that can vary inside the cap are
  SSD_BOOT (every build) and CPU_COOLER (every 5th build); CASE changes at build 26, the
  first build beyond the cap. That is the shape Decision 18.4 describes (vary only
  CPU_COOLER and SSD_BOOT), and each additional varying role costs K times more builds.
  SKIPPED-RUN NOTE: the synthetic in-memory K=5 assembleBuilds run was NOT executed: its
  fixture builders live inside assemble.test.js / pipeline.test.js (not exported), so
  reusing them would have required editing existing test files. These numbers are
  arithmetic, not a run.

== FACTUAL SUMMARY (a measurement; NOT a Decision 20 outcome)
  GAMING: configured cap -> 25 build(s); raised cap -> 113 build(s); rank 1 DIFFERENT build capped vs uncapped
    varying roles at the configured cap: RAM(2), GPU(2), PSU(2), CASE(2), CPU_COOLER(2), SSD_BOOT(2)
    varying roles at the raised cap:     CPU(2), MOTHERBOARD(2), RAM(2), GPU(2), PSU(2), CASE(2), CPU_COOLER(2), SSD_BOOT(2)
  OFFICE: configured cap -> 18 build(s); raised cap -> 18 build(s); rank 1 SAME build capped vs uncapped
    varying roles at the configured cap: CPU(2), MOTHERBOARD(2), RAM(2), GPU(2), PSU(2), CASE(2), CPU_COOLER(2), SSD_BOOT(2)
    varying roles at the raised cap:     CPU(2), MOTHERBOARD(2), RAM(2), GPU(2), PSU(2), CASE(2), CPU_COOLER(2), SSD_BOOT(2)
  With 2 candidates per role on this seed, the last roles of EXPANSION_ORDER are expected
  to vary inside 25 builds (mixed-radix discovery order); that is not a contradiction of
  Decision 18.4, whose K-scaling half needs K at or below the per-role option counts - the
  K=5 arithmetic above stands in for it (synthetic run skipped, see its note).
  No Decision 20 outcome is recommended or implied by this output.
cleanup verified: recommendation_query back to 0 rows
```

- 113 valid builds (GAMING, raised cap): MATCHES exactly (113; delta 0).
- 27.37-point GAMING spread: CLOSE — real gap is 27.13 (delta -0.24); min 26.86 / max 53.98 verbatim.
- 7/10 top slots on one CPU-GPU pair (OFFICE): NOT PRODUCED by this script — the harness prints build counts, score spreads, structure rows, and rank-1 only; no top-10 pair-concentration analysis exists in its output, so the claim is unverifiable from this run and pending review.
- Decision 20 text, MAX_PER_PAIR, run.js, ranking/, persistence/ untouched; nothing committed or pushed.
Note: the full 8-role canonical rank-1 signatures (product UUIDs per role) were replaced above by bracketed shape notes to keep this file readable; they are printed in full on the console by the script. Keyed comparison vs Decision 20 (run 2026-09-23, three consecutive identical runs):

## 2026-09-23 (run 2) — Decision 20 top-10 (CPU, GPU) pair concentration (measure-orchestrator.js)

Seed: the minimal seed (`database/seeds/001_minimal_builds.sql`) — 15 products / 16 offers (preflight `{"products":15,"models":1,"offers":16,"assessments":25,"queries":0}`, seed scoring_model pinned by id, isolated test-scratch branch only; measurement queries inserted then deleted, `recommendation_query back to 0 rows`; 6 runs, every captured exit code 0).

Add: `scripts/measure-orchestrator.js` now measures the one number Decision 20 section 1 turns on that the 2026-09-23 run never produced — the **top-10 (CPU, GPU) pair concentration**. Per query and per cap variant it ranks that run's build set with the real `rankBuilds()` (Decision 18, unchanged), takes `ranked.slice(0, TOP_N_PERSISTED)` (10 entries), groups them by the Decision 20 section 2 pair `(CPU product_id, GPU product_variant_id-or-OMITTED)` read from each build's component list through the script's existing `roleValue()` by-role path and cross-checked against the entry's Decision 18 signature (10/10 identical in every block), prints the distinct-pair / per-pair counts, and compares those counts with Decision 20 section 1's wording on a printed band (delta 0 = HOLDS EXACTLY, |delta| <= 2 = CLOSE, else WAY OFF). Two seed-scoped read-only SELECTs were added for pair display labels (product name / variant SKU); the write path is unchanged (same 2 INSERTs + finally-DELETE, read-only preflight before any write).

Raw output of `node scripts/measure-orchestrator.js` (query ids and seed scoring_model id redacted — per-run UUIDs; product/variant UUIDs kept verbatim so every pair stays identifiable; every number verbatim, unrounded). Only omissions: the two `.env` lines dotenv v17 prints (rotating tip text) and pg's SSL-mode warning, which goes to stderr — no numeric output is trimmed:

```text
target: test-scratch only (host redacted — isolated branch, never the shared DATABASE_URL)
the shared DATABASE_URL is never contacted and never printed
preflight ok: {"products":15,"models":1,"offers":16,"assessments":25,"queries":0} (seed scoring_model <uuid>)
pair labels loaded (read-only): 15 product name(s), 2 variant SKU(s)
inserted measurement queries: <uuid>, <uuid>

== query GAMING | budget 15000 MAD | id <uuid>

  configured cap: 25 build(s)
      scores: build_score min 28.49 | max 49.77 | mean 40.23 | distinct 22 | gap 21.28
    structure (role / distinct / first-change / predicted / deviation):
      CPU           distinct  1  first-change    -  predicted     64  | single value in the run
      MOTHERBOARD   distinct  1  first-change    -  predicted     64  | single value in the run
      RAM           distinct  2  first-change   19  predicted     32  | earlier than predicted (pruning / GPU-omit shorten later chains)
      GPU           distinct  2  first-change   16  predicted     16  | matches the mixed-radix prediction
      PSU           distinct  2  first-change    8  predicted      8  | matches the mixed-radix prediction
      CASE          distinct  2  first-change    4  predicted      4  | matches the mixed-radix prediction
      CPU_COOLER    distinct  2  first-change    2  predicted      2  | matches the mixed-radix prediction
      SSD_BOOT      distinct  2  first-change    1  predicted      1  | matches the mixed-radix prediction
    top-10 (CPU, GPU) pair concentration (configured cap; real rankBuilds, TOP_N_PERSISTED = 10):
      ranked 25 build(s); top-10 slice 10 (rank 1..10); component-list pair keys cross-checked against the Decision 18 signature: 10/10 identical
      Decision 20 pair definition (CPU product_id, GPU product_variant_id-or-OMITTED):
        distinct pairs 2 | distinct CPU product_ids 1 | distinct GPU pair values 2
        pair counts, descending:
           8 of 10  CPU Seed Ryzen 5 7500F (fcf4fbb7-db40-467e-9927-c253e8d43468) | GPU SEED-RTX4060-DUAL-8G (77061b03-8742-473b-baaf-3553d715fd27)
           2 of 10  CPU Seed Ryzen 5 7500F (fcf4fbb7-db40-467e-9927-c253e8d43468) | GPU SEED-RTX4060-TRIO-OC-8G (c35235e5-ee10-4381-acbc-9f47351650c6)
      Decision 20 section 1, as written: "the ranked top-10 still collapsed to 1 CPU / 2 GPU pairs"
        distinct CPU product_ids in the top-10: actual 1 | claimed 1 -> HOLDS EXACTLY (delta 0)
        distinct GPU pair values in the top-10: actual 2 | claimed 2 -> HOLDS EXACTLY (delta 0)
      coarser reading (CPU product_id, GPU product_id) - the variants of one GPU product merge into one pair:
        distinct pairs 1; pair counts, descending:
          10 of 10  CPU Seed Ryzen 5 7500F (fcf4fbb7-db40-467e-9927-c253e8d43468) | GPU Seed RTX 4060 8GB (e4e4fe46-135f-4b45-936a-0ab8ce279f46)

  raised cap 100000 (in-memory copy; DB value untouched): 113 build(s)
      scores: build_score min 26.85 | max 53.98 | mean 40.43 | distinct 96 | gap 27.13
    structure (role / distinct / first-change / predicted / deviation):
      CPU           distinct  2  first-change   79  predicted    128  | earlier than predicted (pruning / GPU-omit shorten later chains)
      MOTHERBOARD   distinct  2  first-change   39  predicted     64  | earlier than predicted (pruning / GPU-omit shorten later chains)
      RAM           distinct  2  first-change   19  predicted     32  | earlier than predicted (pruning / GPU-omit shorten later chains)
      GPU           distinct  2  first-change   16  predicted     16  | matches the mixed-radix prediction
      PSU           distinct  2  first-change    8  predicted      8  | matches the mixed-radix prediction
      CASE          distinct  2  first-change    4  predicted      4  | matches the mixed-radix prediction
      CPU_COOLER    distinct  2  first-change    2  predicted      2  | matches the mixed-radix prediction
      SSD_BOOT      distinct  2  first-change    1  predicted      1  | matches the mixed-radix prediction
    top-10 (CPU, GPU) pair concentration (raised cap 100000; real rankBuilds, TOP_N_PERSISTED = 10):
      ranked 113 build(s); top-10 slice 10 (rank 1..10); component-list pair keys cross-checked against the Decision 18 signature: 10/10 identical
      Decision 20 pair definition (CPU product_id, GPU product_variant_id-or-OMITTED):
        distinct pairs 2 | distinct CPU product_ids 1 | distinct GPU pair values 2
        pair counts, descending:
           6 of 10  CPU Seed Ryzen 5 7500F (fcf4fbb7-db40-467e-9927-c253e8d43468) | GPU SEED-RTX4060-DUAL-8G (77061b03-8742-473b-baaf-3553d715fd27)
           4 of 10  CPU Seed Ryzen 5 7500F (fcf4fbb7-db40-467e-9927-c253e8d43468) | GPU SEED-RTX4060-TRIO-OC-8G (c35235e5-ee10-4381-acbc-9f47351650c6)
      Decision 20 section 1, as written: "the ranked top-10 still collapsed to 1 CPU / 2 GPU pairs"
        distinct CPU product_ids in the top-10: actual 1 | claimed 1 -> HOLDS EXACTLY (delta 0)
        distinct GPU pair values in the top-10: actual 2 | claimed 2 -> HOLDS EXACTLY (delta 0)
      coarser reading (CPU product_id, GPU product_id) - the variants of one GPU product merge into one pair:
        distinct pairs 1; pair counts, descending:
          10 of 10  CPU Seed Ryzen 5 7500F (fcf4fbb7-db40-467e-9927-c253e8d43468) | GPU Seed RTX 4060 8GB (e4e4fe46-135f-4b45-936a-0ab8ce279f46)
      top-10 listing (rank | build_score | total_price | Decision 20 pair):
        rank  1 | score 53.98 | total 12250.00 | CPU Seed Ryzen 5 7500F (fcf4fbb7-db40-467e-9927-c253e8d43468) | GPU SEED-RTX4060-DUAL-8G (77061b03-8742-473b-baaf-3553d715fd27)
        rank  2 | score 53.98 | total 13850.00 | CPU Seed Ryzen 5 7500F (fcf4fbb7-db40-467e-9927-c253e8d43468) | GPU SEED-RTX4060-TRIO-OC-8G (c35235e5-ee10-4381-acbc-9f47351650c6)
        rank  3 | score 52.92 | total 11800.00 | CPU Seed Ryzen 5 7500F (fcf4fbb7-db40-467e-9927-c253e8d43468) | GPU SEED-RTX4060-DUAL-8G (77061b03-8742-473b-baaf-3553d715fd27)
        rank  4 | score 52.36 | total 11550.00 | CPU Seed Ryzen 5 7500F (fcf4fbb7-db40-467e-9927-c253e8d43468) | GPU SEED-RTX4060-DUAL-8G (77061b03-8742-473b-baaf-3553d715fd27)
        rank  5 | score 52.36 | total 13150.00 | CPU Seed Ryzen 5 7500F (fcf4fbb7-db40-467e-9927-c253e8d43468) | GPU SEED-RTX4060-TRIO-OC-8G (c35235e5-ee10-4381-acbc-9f47351650c6)
        rank  6 | score 51.30 | total 11100.00 | CPU Seed Ryzen 5 7500F (fcf4fbb7-db40-467e-9927-c253e8d43468) | GPU SEED-RTX4060-DUAL-8G (77061b03-8742-473b-baaf-3553d715fd27)
        rank  7 | score 49.95 | total 11550.00 | CPU Seed Ryzen 5 7500F (fcf4fbb7-db40-467e-9927-c253e8d43468) | GPU SEED-RTX4060-DUAL-8G (77061b03-8742-473b-baaf-3553d715fd27)
        rank  8 | score 49.95 | total 13150.00 | CPU Seed Ryzen 5 7500F (fcf4fbb7-db40-467e-9927-c253e8d43468) | GPU SEED-RTX4060-TRIO-OC-8G (c35235e5-ee10-4381-acbc-9f47351650c6)
        rank  9 | score 49.77 | total 13150.00 | CPU Seed Ryzen 5 7500F (fcf4fbb7-db40-467e-9927-c253e8d43468) | GPU SEED-RTX4060-DUAL-8G (77061b03-8742-473b-baaf-3553d715fd27)
        rank 10 | score 49.77 | total 14750.00 | CPU Seed Ryzen 5 7500F (fcf4fbb7-db40-467e-9927-c253e8d43468) | GPU SEED-RTX4060-TRIO-OC-8G (c35235e5-ee10-4381-acbc-9f47351650c6)

  rank 1 (real Decision 18 ranking/ module):
    configured cap : score 49.77 | total 13150.00 | signature CPU:fcf4fbb7-db40-467e-9927-c253e8d43468:|MOTHERBOARD:5917f68f-e753-41fc-8e79-b4b4ed236382:|RAM:45368a17-902d-4ea0-a766-b5bf74edb60d:|GPU:e4e4fe46-135f-4b45-936a-0ab8ce279f46:77061b03-8742-473b-baaf-3553d715fd27|PSU:19c255bd-3aeb-4258-9ec0-fe86adce6f3b:|CASE:477f03ce-f84d-43ef-8898-8b8616e49460:|CPU_COOLER:beca2d5b-d1e0-44c7-9ebb-c2ff179935e3:|SSD_BOOT:66f73b8a-083c-4220-9805-f434f261efe2:
    raised cap     : score 53.98 | total 12250.00 | signature CPU:fcf4fbb7-db40-467e-9927-c253e8d43468:|MOTHERBOARD:7885421c-f392-4832-a269-1f062e5a912e:|RAM:45368a17-902d-4ea0-a766-b5bf74edb60d:|GPU:e4e4fe46-135f-4b45-936a-0ab8ce279f46:77061b03-8742-473b-baaf-3553d715fd27|PSU:19c255bd-3aeb-4258-9ec0-fe86adce6f3b:|CASE:477f03ce-f84d-43ef-8898-8b8616e49460:|CPU_COOLER:beca2d5b-d1e0-44c7-9ebb-c2ff179935e3:|SSD_BOOT:66f73b8a-083c-4220-9805-f434f261efe2:
    rank 1 is a DIFFERENT build capped vs uncapped (score differs)

== query OFFICE | budget 10000 MAD | id <uuid>

  configured cap: 18 build(s)
      scores: build_score min 28.02 | max 48.47 | mean 38.87 | distinct 18 | gap 20.46
    structure (role / distinct / first-change / predicted / deviation):
      CPU           distinct  2  first-change    1  predicted    128  | earlier than predicted (pruning / GPU-omit shorten later chains)
      MOTHERBOARD   distinct  2  first-change    1  predicted     64  | earlier than predicted (pruning / GPU-omit shorten later chains)
      RAM           distinct  2  first-change    1  predicted     32  | earlier than predicted (pruning / GPU-omit shorten later chains)
      GPU           distinct  2  first-change    1  predicted     16  | earlier than predicted (pruning / GPU-omit shorten later chains)
      PSU           distinct  2  first-change    1  predicted      8  | earlier than predicted (pruning / GPU-omit shorten later chains)
      CASE          distinct  2  first-change    2  predicted      4  | earlier than predicted (pruning / GPU-omit shorten later chains)
      CPU_COOLER    distinct  2  first-change    3  predicted      2  | later than predicted (option combinations pruned)
      SSD_BOOT      distinct  2  first-change    4  predicted      1  | later than predicted (option combinations pruned)
    top-10 (CPU, GPU) pair concentration (configured cap; real rankBuilds, TOP_N_PERSISTED = 10):
      ranked 18 build(s); top-10 slice 10 (rank 1..10); component-list pair keys cross-checked against the Decision 18 signature: 10/10 identical
      Decision 20 pair definition (CPU product_id, GPU product_variant_id-or-OMITTED):
        distinct pairs 2 | distinct CPU product_ids 2 | distinct GPU pair values 2
        pair counts, descending:
           9 of 10  CPU Seed Ryzen 5 8600G (7801beec-5d86-4c2a-8025-34544543f844) | GPU OMITTED (no GPU component)
           1 of 10  CPU Seed Ryzen 5 7500F (fcf4fbb7-db40-467e-9927-c253e8d43468) | GPU SEED-RTX4060-DUAL-8G (77061b03-8742-473b-baaf-3553d715fd27)
      Decision 20 section 1, as written: "OFFICE collapsed to 1 CPU-GPU pairing in 7/10 top slots"
        top-10 slots held by the largest single pair: actual 9 | claimed 7 -> CLOSE (delta +2)
      coarser reading (CPU product_id, GPU product_id) - the variants of one GPU product merge into one pair:
        distinct pairs 2; pair counts, descending:
           9 of 10  CPU Seed Ryzen 5 8600G (7801beec-5d86-4c2a-8025-34544543f844) | GPU OMITTED (no GPU component)
           1 of 10  CPU Seed Ryzen 5 7500F (fcf4fbb7-db40-467e-9927-c253e8d43468) | GPU Seed RTX 4060 8GB (e4e4fe46-135f-4b45-936a-0ab8ce279f46)

  raised cap 100000 (in-memory copy; DB value untouched): 18 build(s)
      scores: build_score min 28.02 | max 48.47 | mean 38.87 | distinct 18 | gap 20.46
    structure (role / distinct / first-change / predicted / deviation):
      CPU           distinct  2  first-change    1  predicted    128  | earlier than predicted (pruning / GPU-omit shorten later chains)
      MOTHERBOARD   distinct  2  first-change    1  predicted     64  | earlier than predicted (pruning / GPU-omit shorten later chains)
      RAM           distinct  2  first-change    1  predicted     32  | earlier than predicted (pruning / GPU-omit shorten later chains)
      GPU           distinct  2  first-change    1  predicted     16  | earlier than predicted (pruning / GPU-omit shorten later chains)
      PSU           distinct  2  first-change    1  predicted      8  | earlier than predicted (pruning / GPU-omit shorten later chains)
      CASE          distinct  2  first-change    2  predicted      4  | earlier than predicted (pruning / GPU-omit shorten later chains)
      CPU_COOLER    distinct  2  first-change    3  predicted      2  | later than predicted (option combinations pruned)
      SSD_BOOT      distinct  2  first-change    4  predicted      1  | later than predicted (option combinations pruned)
    top-10 (CPU, GPU) pair concentration (raised cap 100000; real rankBuilds, TOP_N_PERSISTED = 10):
      ranked 18 build(s); top-10 slice 10 (rank 1..10); component-list pair keys cross-checked against the Decision 18 signature: 10/10 identical
      Decision 20 pair definition (CPU product_id, GPU product_variant_id-or-OMITTED):
        distinct pairs 2 | distinct CPU product_ids 2 | distinct GPU pair values 2
        pair counts, descending:
           9 of 10  CPU Seed Ryzen 5 8600G (7801beec-5d86-4c2a-8025-34544543f844) | GPU OMITTED (no GPU component)
           1 of 10  CPU Seed Ryzen 5 7500F (fcf4fbb7-db40-467e-9927-c253e8d43468) | GPU SEED-RTX4060-DUAL-8G (77061b03-8742-473b-baaf-3553d715fd27)
      Decision 20 section 1, as written: "OFFICE collapsed to 1 CPU-GPU pairing in 7/10 top slots"
        top-10 slots held by the largest single pair: actual 9 | claimed 7 -> CLOSE (delta +2)
      coarser reading (CPU product_id, GPU product_id) - the variants of one GPU product merge into one pair:
        distinct pairs 2; pair counts, descending:
           9 of 10  CPU Seed Ryzen 5 8600G (7801beec-5d86-4c2a-8025-34544543f844) | GPU OMITTED (no GPU component)
           1 of 10  CPU Seed Ryzen 5 7500F (fcf4fbb7-db40-467e-9927-c253e8d43468) | GPU Seed RTX 4060 8GB (e4e4fe46-135f-4b45-936a-0ab8ce279f46)
      top-10 listing (rank | build_score | total_price | Decision 20 pair):
        rank  1 | score 48.47 | total 9800.00 | CPU Seed Ryzen 5 8600G (7801beec-5d86-4c2a-8025-34544543f844) | GPU OMITTED (no GPU component)
        rank  2 | score 45.65 | total 9800.00 | CPU Seed Ryzen 5 8600G (7801beec-5d86-4c2a-8025-34544543f844) | GPU OMITTED (no GPU component)
        rank  3 | score 44.99 | total 9550.00 | CPU Seed Ryzen 5 8600G (7801beec-5d86-4c2a-8025-34544543f844) | GPU OMITTED (no GPU component)
        rank  4 | score 44.07 | total 10000.00 | CPU Seed Ryzen 5 8600G (7801beec-5d86-4c2a-8025-34544543f844) | GPU OMITTED (no GPU component)
        rank  5 | score 43.76 | total 9100.00 | CPU Seed Ryzen 5 8600G (7801beec-5d86-4c2a-8025-34544543f844) | GPU OMITTED (no GPU component)
        rank  6 | score 43.41 | total 9750.00 | CPU Seed Ryzen 5 8600G (7801beec-5d86-4c2a-8025-34544543f844) | GPU OMITTED (no GPU component)
        rank  7 | score 42.17 | total 9300.00 | CPU Seed Ryzen 5 8600G (7801beec-5d86-4c2a-8025-34544543f844) | GPU OMITTED (no GPU component)
        rank  8 | score 41.16 | total 9900.00 | CPU Seed Ryzen 5 7500F (fcf4fbb7-db40-467e-9927-c253e8d43468) | GPU SEED-RTX4060-DUAL-8G (77061b03-8742-473b-baaf-3553d715fd27)
        rank  9 | score 40.59 | total 9750.00 | CPU Seed Ryzen 5 8600G (7801beec-5d86-4c2a-8025-34544543f844) | GPU OMITTED (no GPU component)
        rank 10 | score 39.35 | total 9300.00 | CPU Seed Ryzen 5 8600G (7801beec-5d86-4c2a-8025-34544543f844) | GPU OMITTED (no GPU component)

  rank 1 (real Decision 18 ranking/ module):
    configured cap : score 48.47 | total 9800.00 | signature CPU:7801beec-5d86-4c2a-8025-34544543f844:|MOTHERBOARD:5917f68f-e753-41fc-8e79-b4b4ed236382:|RAM:45368a17-902d-4ea0-a766-b5bf74edb60d:|GPU::|PSU:118ed719-2771-4b13-bc86-398011fde333:|CASE:477f03ce-f84d-43ef-8898-8b8616e49460:|CPU_COOLER:beca2d5b-d1e0-44c7-9ebb-c2ff179935e3:|SSD_BOOT:1355a4ae-6847-44ad-a210-a8977fbfaf56:
    raised cap     : score 48.47 | total 9800.00 | signature CPU:7801beec-5d86-4c2a-8025-34544543f844:|MOTHERBOARD:5917f68f-e753-41fc-8e79-b4b4ed236382:|RAM:45368a17-902d-4ea0-a766-b5bf74edb60d:|GPU::|PSU:118ed719-2771-4b13-bc86-398011fde333:|CASE:477f03ce-f84d-43ef-8898-8b8616e49460:|CPU_COOLER:beca2d5b-d1e0-44c7-9ebb-c2ff179935e3:|SSD_BOOT:1355a4ae-6847-44ad-a210-a8977fbfaf56:
    rank 1 is THE SAME build capped vs uncapped (score equal)

== K=5 extrapolation (arithmetic only; the synthetic run was SKIPPED - see note)
  CPU           first change at build 78125 (beyond the cap)
  MOTHERBOARD   first change at build 15625 (beyond the cap)
  RAM           first change at build 3125 (beyond the cap)
  GPU           first change at build 625 (beyond the cap)
  PSU           first change at build 125 (beyond the cap)
  CASE          first change at build 25 (within the cap)
  CPU_COOLER    first change at build 5 (within the cap)
  SSD_BOOT      first change at build 1 (within the cap)
  With K=5 options per role and cap 25 the only roles that can vary inside the cap are
  SSD_BOOT (every build) and CPU_COOLER (every 5th build); CASE changes at build 26, the
  first build beyond the cap. That is the shape Decision 18.4 describes (vary only
  CPU_COOLER and SSD_BOOT), and each additional varying role costs K times more builds.
  SKIPPED-RUN NOTE: the synthetic in-memory K=5 assembleBuilds run was NOT executed: its
  fixture builders live inside assemble.test.js / pipeline.test.js (not exported), so
  reusing them would have required editing existing test files. These numbers are
  arithmetic, not a run.

== FACTUAL SUMMARY (a measurement; NOT a Decision 20 outcome)
  GAMING: configured cap -> 25 build(s); raised cap -> 113 build(s); rank 1 DIFFERENT build capped vs uncapped
    varying roles at the configured cap: RAM(2), GPU(2), PSU(2), CASE(2), CPU_COOLER(2), SSD_BOOT(2)
    varying roles at the raised cap:     CPU(2), MOTHERBOARD(2), RAM(2), GPU(2), PSU(2), CASE(2), CPU_COOLER(2), SSD_BOOT(2)
    raised cap top-10 pairs (Decision 20 definition): 2 distinct | largest pair 6 of 10 | distinct CPU product_ids 1 | distinct GPU pair values 2
    Decision 20 "distinct CPU product_ids in the top-10": actual 1 | claimed 1 -> HOLDS EXACTLY (delta 0)
    Decision 20 "distinct GPU pair values in the top-10": actual 2 | claimed 2 -> HOLDS EXACTLY (delta 0)
  OFFICE: configured cap -> 18 build(s); raised cap -> 18 build(s); rank 1 SAME build capped vs uncapped
    varying roles at the configured cap: CPU(2), MOTHERBOARD(2), RAM(2), GPU(2), PSU(2), CASE(2), CPU_COOLER(2), SSD_BOOT(2)
    varying roles at the raised cap:     CPU(2), MOTHERBOARD(2), RAM(2), GPU(2), PSU(2), CASE(2), CPU_COOLER(2), SSD_BOOT(2)
    raised cap top-10 pairs (Decision 20 definition): 2 distinct | largest pair 9 of 10 | distinct CPU product_ids 2 | distinct GPU pair values 2
    Decision 20 "top-10 slots held by the largest single pair": actual 9 | claimed 7 -> CLOSE (delta +2)
  With 2 candidates per role on this seed, the last roles of EXPANSION_ORDER are expected
  to vary inside 25 builds (mixed-radix discovery order); that is not a contradiction of
  Decision 18.4, whose K-scaling half needs K at or below the per-role option counts - the
  K=5 arithmetic above stands in for it (synthetic run skipped, see its note).
  No Decision 20 outcome is recommended or implied by this output.
cleanup verified: recommendation_query back to 0 rows
```

- Decision 20's OFFICE "7/10 top slots" (section 1): **NOT exact — the real number is 9 of the 10 top slots** on one pair. The dominant pair is `Seed Ryzen 5 8600G (7801beec-5d86-4c2a-8025-34544543f844) | GPU OMITTED (no GPU component)` with 9 slots; the 10th slot (rank 8) is `Seed Ryzen 5 7500F | SEED-RTX4060-DUAL-8G`. Delta +2 against the doc's 7 → the printed band says CLOSE (not way off): the doc understates the same collapse by 2 slots.
- OFFICE's "1 CPU-GPU pairing" is right in spirit but not literally: the top-10 holds 2 distinct pairs, 2 distinct CPU product_ids (8600G on 9 slots, 7500F on 1) and 2 distinct GPU pair values (OMITTED 9, DUAL-8G 1) — one pair dominates, but the collapse is not total.
- Decision 20's GAMING "1 CPU / 2 GPU pairs": **HOLDS EXACTLY** (1 distinct CPU product_id and 2 distinct GPU pair values, both delta 0). GAMING is not a 7/10 case at all — its largest single pair holds 6 of 10 (SEED-RTX4060-DUAL-8G 6, SEED-RTX4060-TRIO-OC-8G 4).
- Coarser reading (the literal "(CPU_id, GPU_id)" wording): using GPU *product_id* instead of the GPU variant, GAMING's top-10 collapses to a single pair 10/10 (both variants share GPU product `Seed RTX 4060 8GB`) while OFFICE is unchanged (9 + 1). The variant-keyed key is the one the shipped code uses (`select-diverse.js` pairKey / `MAX_PER_PAIR`, Decision 20 section 2), so "2 pairs" is the GAMING reading that matches the decision; 10/10 only appears under the coarser reading.
- Determinism: two full consecutive runs (both stdout captured, UUIDs normalised) were identical line-for-line except the dotenv tip and three `scores:` means (GAMING raised mean 40.43 vs 40.42; OFFICE 38.87 vs 38.86); three further runs printed 40.42 / 38.86. Every pair-concentration line was byte-identical in all of them, as were the build counts and the structure rows.
- Score-spread lines are stable to ~0.01, not to the last printed decimal: this session printed GAMING configured min/max 28.49/49.77 and raised min 26.85, OFFICE max 48.47, where the 2026-09-23 entry has 28.50/49.78, 26.86 and 48.48 (OFFICE min 28.02 and both gaps 21.28 / 20.46 unchanged). Decision 20's "27.37-point GAMING spread" comparison (real 27.13, delta -0.24) is unaffected in conclusion. Cause not investigated in this pass — no scoring, seed or ranking file was touched (only `scripts/measure-orchestrator.js` changed, and its new code runs only after the orchestrator has produced the builds).
- The 2026-09-23 entry annotated the GAMING rank-1 as differing between caps in "MOTHERBOARD+SSD_BOOT" picks; with the signatures printed verbatim this run they differ in MOTHERBOARD only (CPU, RAM, GPU, PSU, CASE, CPU_COOLER and SSD_BOOT identical). Flagged because that entry substituted bracketed shape notes for the signature UUIDs.
- Supersedes the 2026-09-23 bullet "7/10 top slots on one CPU-GPU pair (OFFICE): NOT PRODUCED ... pending review" — it is now produced and measured: OFFICE 9/10 (delta +2, CLOSE), GAMING largest pair 6/10 with the doc's "1 CPU / 2 GPU pairs" exact.
- Decision 20 text, MAX_PER_PAIR, run.js, ranking/, persistence/ untouched; nothing committed or pushed.

### 2026-09-25: Catalog expansion to 100 products (002_catalog_expansion.sql) & score degeneracy

- Applied `database/seeds/002_catalog_expansion.sql` (85 new products, 85 offers, 85 variants, specs and compat mappings across all 8 roles) bringing baseline counts to 100 products, 101 offers, 25 assessments.
- Preflight counts updated in `scripts/test-orchestrator-full-run.js` and `scripts/measure-orchestrator.js` (`products: 100`, `offers: 101`).
- `test-orchestrator-full-run.js`: 28 pass / 0 fail on the isolated branch (`TEST_DATABASE_URL`).
- **Score degeneracy finding**: Under the expanded catalog, `measure-orchestrator.js` reports `build_score min 0.00 | max 0.00 | mean 0.00 | distinct 1` for all 25 builds (and all 35,982 builds under raised cap 100,000). Every build score clamps to 0.00.
  - *Root cause*: `build-score.js` applies `unknown_compat_penalty` (5.0 per occurrence) to the raw score. Engine 2D counts UNKNOWN pairwise checks per candidate across ALL candidate pool partners (pool-wide, not build-wide). With 9 new PSUs lacking connector matrices (`connector_pcie_8pin IS NULL`) and 20 new GPU variants lacking connector requirements (`required_power_connectors IS NULL`), every chosen GPU and PSU candidate accumulates dozens of UNKNOWN pairs across both evaluation directions. The resulting compound penalty (~145+ points) exceeds the raw score (~40) and clamps `build_score` to 0.
  - *Impact*: Rankings become entirely tie-break-driven; persisted explanation texts read `best weighted score 0`.
  - *Resolution needed*: Populate PSU connector matrices (9 rows) and GPU connector specs (20 rows) in Layer 1, or revise the candidate-level UNKNOWN penalty semantics to be build-local rather than pool-wide. *Resolved (2026-09-27, Decision 23)*: O2 build-local `unknown_pairwise_count` implemented (per DECISIONS.md:3116 doc-sync); O1 seed 003 pending. UPDATE 2026-09-28 (Decision 23 O1): `database/seeds/003_gpu_psu_connector_data.sql` applied (commit `4e70f9e`); acceptance criteria 1–2 measured MET, criterion 3 / PI-1 still unbuilt.

### 2026-09-27: Decision 23 O2 build-local unknown_pairwise_count

- Code: `assembly/assemble.js` `finishPath` no longer sums verdict counts; new `countBuildLocalUnknownPairs` helper recomputes the count over the picked components (same PAIRWISE_CHECKS/evaluators/aggregation as the Decision 16 FAIL gate, each pair once, absent partner to 0, UNKNOWN-only, verdict field never read). Comment corrections in `assemble.js`, `scoring/build-score.js`, `ranking/rank.js`, `orchestrator/run.js`, plus a scoping note on `filtering/filter.test.js:313`; `filtering/filter.js` unchanged; no migration, no seed.
- Tests: `assembly/assemble.test.js` gains a hand-derived `o2MixedContext` fixture (expected 2 / 4-vs-2), a verdict-independence check, and a once-per-pair check; the Decision 16 gate test's trailing pin is now 8-vs-6 with its derivation; branch-abandonment assertions unchanged.
- Docs: `CONTEXT.md` status pointers; `DEVELOPMENT_NOTES.md` Decision 15 bullet supersession note plus the 2026-09-25 resolution pointer.
- Verification: `npm run test:unit` 815 to 817, 0 failures; nothing committed or pushed.

## 2026-09-28 — D2 hybrid (Decision 26): S5.2 HIGH-TGP connector escalation implemented, the four S5.3/S6 HARD rules deferred

Scope: audit finding D2 only (D1/D3/D4 were committed earlier the same day; the D5 generator exists as untracked WIP).

Code (4 files; unit tests 817 -> 829, 0 failures):
- `compatibility/reason-codes.js`: new FAIL code `GPU_PSU_CONNECTOR_NULL_HIGH_TGP`.
- `compatibility/gpu.js` Rule 11: constant `HIGH_TGP_WATTS = 200`; a required, KNOWN connector whose PSU availability is NULL/absent now FAILs when `board_tgp_watts >= 200` (inclusive, finite TGP required). Decided BEFORE the unknown-name branch, so FAIL outranks UNKNOWN. Explicitly unchanged: GPU requirement NULL / unknown connector NAME / NULL-non-finite TGP -> UNKNOWN; verifiable deficit incl. an INTEGER 0 -> `GPU_PSU_CONNECTOR_UNAVAILABLE`. A non-finite availability value stays UNKNOWN (unreachable through the B2-C loader, which normalizes `psu_spec` to number-or-NULL).
- `filtering/context-loader.js`: `GPU_VARIANT_SPEC_SQL` + `normalizeGpuSpec` carry `board_tgp_watts` (NULL preserved, never 0).
- `filtering/filter.js`: `evaluateGpuPsuPair` passes `gpu_board_tgp_watts`. NO assembly change was needed: `assembly/assemble.js` reuses the same `evaluateGpuPsuPair`, so Engine 3's Decision 16 gate prunes the pair and the Decision 23 O2 build-local count stops seeing it as UNKNOWN.

Live measurements (read-only `DATABASE_URL` SELECTs; no writes, `TEST_DATABASE_URL` not needed):
- 22 `gpu_board_spec` rows, 13 with TGP >= 200 (max 575 W), all 22 carry `required_power_connectors`; all 13 high-TGP rows require exactly `{"12vhpwr": 1}`.
- 11 `psu_spec` rows; 3 with `connector_12vhpwr IS NULL` (`Seed Antec G850`, `Seed Connect PSU 850`, `Seed HYBROK PSU 650`) - the same 3 are NULL on PCIe 8-pin; 4 are NULL on EPS.
- Exactly 39 (GPU, PSU) pairs flip UNKNOWN -> FAIL.
- The four deferred rules: 0 violations, counted both over every catalog combination and over the compat-reachable subsets (cooler<->CPU via non-FAIL `cooler_socket_support`; RAM<->motherboard with matching `memory_type_id`).

Lessons (each changed this session's plan):
- The plan's baseline (`fe2a816`) was already 2 commits behind HEAD (`6c69baa`), which had partly fixed the same audit items. Always `git status` + `git log` before an audit-fix session; a plan's stated baseline is a guess.
- `filtering/context-loader.test.js` asserts the GPU variant spec with a WHOLE-OBJECT `deepEqual` - adding one normalized field breaks it. New loader fields need the fixture row AND that expectation updated.
- `filtering/filter.test.js`'s `gpuSpec()` helper is SHARED with the NULL-vs-0 pin (which asserts UNKNOWN). Never add a TGP default to a shared fixture: it would flip an unrelated pin to FAIL. New coverage goes in self-contained tests.
- `scripts/gen-decision-index.js` (untracked, another session) hard-codes `EXPECTED_GLOBAL_DECISIONS = 25` and exits non-zero on drift, so Decision 26 required bumping it to 26; its heading regex requires `## Decision N — title`. It also references `npm run gen:decisions`, which is not in `package.json`.
- Line endings: `core.autocrlf=true`, no `.gitattributes`, so the working copy genuinely mixes conventions (`AGENTS.md` is LF-dominant, everything else CRLF). The editor tool rewrote `AGENTS.md` to CRLF; it was restored to LF (dropping the two pre-existing stray CRLF lines) and every CRLF file was re-normalized. Re-check CRLF/LF counts after any doc-editing session.
- `DEVELOPMENT_NOTES.md` lives at the REPO ROOT (not `docs/`); the newest entries were `###` headings nested under the 2026-09-23 run-2 section - this entry is a new `##` heading at EOF instead.

Docs updated: `docs/RECOMMENDATION_ENGINE_DECISIONS.md` (Decision 26 + Final Status + Engine 1 readiness note), `docs/ARCHITECTURE.md` (supersession rows 15-19; inline markers at §2 stage 6, §3 item 9, §3 list, §3.3, §5.2, §5.3, §6, §11 steps 3/7, §16 (4 new IMPORTANT/latent rows), §17, §18, §"First implementation task"), `docs/archive/DOCUMENTATION_AUDIT_2026-09-28.md` (D2 resolution block, rule table, evidence, impact split, deferral reframe, Fix outcome, fix-order rows + status note), `AGENTS.md` §2/§10, `CONTEXT.md` (Engine 1 bullet, test count, decision pointers, NOT-implemented bullet), `database/seeds/003_gpu_psu_connector_data.sql` (header comment pointer only - no data change, no re-apply).

Verification: `npm run test:unit` 829 pass / 0 fail; `board_tgp_watts` now read by 4 `src/` files by design; the deferred columns still appear only in test-fixture scripts; all marker sites and attributions grep-verified. Nothing committed or pushed.

## 2026-09-28 — D5 closure: generated decision index + normalized `Status:` lines

Scope: audit finding D5 only (audit items 1–4 were committed earlier the same day; D6/D7/D8/D12 remain open under audit items 6–7).

What landed:
- `docs/RECOMMENDATION_ENGINE_DECISIONS.md` (3,542 → 3,598 lines): a normalized `Status:` line is now the first content line of every decision entry — 30 `^Status:` lines total (24 `## Decision` + 5 Engine-3-local `### Decision` + the Decision 18 addendum). The 12 old `### Status:` headings were moved up and removed; Decision 22's long status line was shortened (detail kept in its UPDATE block). A navigation block was added under the title (index pointer, the global-4/5 numbering quirk with its `ARCHITECTURE.md` §11 evidence, and the "`TBD` only appears in historical paragraphs" note). `TBD - not yet decided` now appears 4×, all historical.
- `scripts/gen-decision-index.js` (rewritten): **requires** the `Status:` line and hard-fails without it — no heuristics, no `UNKNOWN` (the previous version reported global Decision 4 as `UNKNOWN`); adds the Date column D5/A1 asked for; replaces the hard-coded `EXPECTED_GLOBAL_DECISIONS = 26` with contiguity + the documented 4/5-alias rule + an exact `[1..5]` Engine-3 set check; and adds `--check` (exit 1 on a stale index, ignoring only the volatile `Generated <date>` line so the gate is date-stable).
- `docs/DECISION_INDEX.md` regenerated: 24 global rows + 5 Engine-3-local rows (number, title, status, date, line anchor), an "Open decisions" section (currently *none*), and a reconciliation block that states the alias mapping instead of leaving it implied.
- `package.json`: added `gen:decisions` (it was referenced by the WIP script and absent — the lesson recorded in the D2 entry above).
- Pointers/trackers: `AGENTS.md` §2 (the "It has NO index and almost no `Status:` lines" claim was now false), §4 map, §6 command table, §9 source-of-truth row; `CONTEXT.md` decision-record line; audit `D5` RESOLVED banner + fix-order row 5 + end-of-day status (items 1–5 done); `PROJECT_STATUS_REVIEW_2026-09-28.md` `:17` (25 → 26 decisions) and register item **U13** (now VERIFIED).

Verification: `npm run gen:decisions` writes; two consecutive runs are byte-identical (sha256 equal); `--check` exits 0 on the committed index; deliberately removing one `Status:` line makes the generator exit 1 with the exact entry line number and the file was hash-restored; deliberately editing the index makes `--check` exit 1 (`STALE`); anchor check 29/29 rows point at their own headings (0 mismatches); `npm run test:unit` 829 pass / 0 fail; encodings preserved (`DECISIONS.md` CRLF + BOM, `AGENTS.md` LF, script + index CRLF).

Lessons:
- The WIP generator's `inEngine3` never reset after the Engine 3 section, so its nested `### Decision` matcher leaked to `### Decision 18 addendum`; it only passed because `if (!m) continue` silently skipped unparseable headings. When a heading fails to parse, fail loudly — silent `continue` is how wrong indexes get committed.
- A generated artifact that is committed needs a staleness gate; putting the volatile date on its own line is what keeps `--check` usable across days.
- Two mutating shell commands issued in the same tool-batch ran concurrently and raced on the same file. Run dependent/mutating tests sequentially, one command per batch.
- The editor tool matches `old_text` with LF while writing CRLF back correctly on CRLF files; still re-check CRLF/BOM counts after any doc-editing session (AGENTS.md §8).

## 2026-09-28 — D7 backlog: seed 003, O1 acceptance, seed-size note, Decisions 24–25, CONTEXT audit

Scope: audit finding D7 only (the `DEVELOPMENT_NOTES.md` entry backlog; D6 was closed in `35b0618`, D2/D5 have their own 2026-09-28 entries above). One consolidated history entry for five commits/sessions that landed 2026-09-28 without a notes entry. History only: no code, no migration, no seed, no DB access in this pass.

### 1. Seed 003 applied — Decision 23 O1 (`4e70f9e`)

- File: `database/seeds/003_gpu_psu_connector_data.sql` (new, 324 lines, DML-only, single BEGIN/COMMIT). Scope exactly the 20 GPU variants + 9 PSUs added by `002_catalog_expansion.sql`; `001_minimal_builds.sql` rows neither read nor written.
- Idempotency: every column written through `COALESCE(<existing>, <researched>)` — NULLs filled, existing non-NULL never overwritten, second run changes zero rows. A later correction must be a new seed file.
- Auditable decisions D1–D9 in the header (not copied here): D1 connector vocabulary (`24pin_atx, eps, pcie_8pin, 12vhpwr, sata`; unknown names never written); D2 `width_slots` = published mm / 20.32 rounded to 0.5; D3 conflict policy (stored length never rewritten; 1 conflict `SEED-MSI-RTX5080-VENTUS3X` 304 vs 303 mm = noise).
- D4 identity rule (dims seeded only on exact single-model match within 2 mm; 7 rows stay NULL with reasons); D5 NULL vs 0 (0 = verifiable FAIL, NULL = UNKNOWN; Decision 26 amendment noted inline 2026-09-28, comment-only, no re-apply); D6 no adapter modelling (`{"12vhpwr": 1}` regardless of box adapter).
- D7 three PSUs stay NULL (`Seed HYBROK PSU 650`, `Seed Connect PSU 850`, `Seed Antec G850` ambiguity Atom G850 vs GSK ATX 850); D8 29 cited source URLs (vendor spec pages, retailer listings, cybenetics); D9 forward effect (13x 12vhpwr GPUs FAIL vs `MAG A650BN` 12vhpwr=0; two 3.50-slot cards FAIL every 3-slot case).
- `002_catalog_expansion.sql` header gained the measured `top_k_per_role = 5` truncation + random-UUID tie-break hazard + blocking assessment-research item (same commit).
- Prior pointer: the 2026-09-25 entry already records `applied (commit 4e70f9e); criteria 1–2 MET, criterion 3 / PI-1 unbuilt` — this section supplies the session history it points to.

### 2. O1 acceptance harness — criteria 1–2 (`1693de3`)

- File: `scripts/measure-orchestrator.js` (+263/-6). Adds the rank-1 net-score gate (`build_score` = `raw − penalty × count` after 0..100 clamp) + distinct-score-spread gate on the configured-cap variant; thresholds fixed in advance in Decision 23, printed MET / NOT MET. Criterion 3 (PI-1 pool independence) explicitly out of scope with its own procedure.
- Preflight moved 15 → 100 (`EXPECTED = { products: 100, models: 1, offers: 101, assessments: 25, queries: 0 }`) covering 001+002+003; reads the penalty for the margin. Safety contract unchanged (TEST_DATABASE_URL only, 2 INSERTs + finally-DELETE, in-memory high-cap copy).
- Measured result (recorded in Decision 23 / `PROJECT_STATUS_REVIEW_2026-09-28.md`, not re-measured here): criteria 1–2 MET — GAMING rank-1 58.83 / count 0 / 12 distinct; OFFICE 57.60 / 10 distinct.

### 3. Decision 20 seed-size reconciliation (`752e884`)

- File: `docs/RECOMMENDATION_ENGINE_DECISIONS.md` (+19/-2, docs-only). Decision 20's 15-product figures (113 GAMING builds, 27.13/20.46-point ranges, OFFICE 9-of-10 pair) predate seeds 002/003; the SEED-SIZE NOTE scopes them to seed 001 and records what the harness reports on the 100-product catalog. Difference recorded only; adopted O4 / `MAX_PER_PAIR = 3` not re-opened.

### 4. Decisions 24–25 (`bc2d737`, `bfdc5b8`)

- Both docs-only, measured read-only on a TEST_DATABASE_URL branch through the real chain `loadCandidates → selectCandidatePool → selectOfferPrices → filterCandidates → computeCandidateScores → retainTopKPerRole → assembleBuildsForRecommendation → computeBuildScores → rankBuilds → selectDiverseTop` (`limit = TOP_N_PERSISTED (10)`, `maxPerPair = 3`).
- Decision 24 (`bc2d737`, +88): O4 re-evaluated on 001+002+003. GAMING configured (25) 25 ranked → naive top-10 1 pair → O4 k=3; OFFICE configured (25) same k=3; GAMING raised (100000) 35982 ranked → 3 pairs → k=10 (4 pairs); OFFICE raised 793 ranked → 1 pair → k=9 (3 pairs, pair-cap under-fill). Constant retained; O4 recorded as post-ranking filter that cannot manufacture diversity.
- Decision 25 (`bfdc5b8`, +103): upstream cause — shipped `max_builds_per_query = 25` truncates the depth-first `EXPANSION_ORDER` walk before CPU/GPU vary, so the 25-build pool holds exactly one (CPU, GPU) pair and no `MAX_PER_PAIR` value can yield more (any value > 1 only cuts 10 → 3). Raising the cap is necessary but insufficient: GAMING needs ≥ ~1600 builds for 4 pairs / k=10; OFFICE is pair-space-bounded at k=9 by the retention-starved catalog (Decision 23 D2: flat-40 scores + `top_k_per_role = 5` cut 17–18 of 20 new GPUs). Joint follow-up recorded: (a) seed-004 assessments, (b) cap above first GPU change, (c) fill-back question (`k < 10` acceptable?).

### 5. CONTEXT audit (`e8d5bc7`, plus `9b0f014` drift fixes)

- `e8d5bc7` (CONTEXT.md +8/-7, no code): benchmark rows corrected to live rows (`Seed TechPowerUp`, `Seed Cinebench R23 Multi`); Layer 4 empty-table claim replaced with real status; Engine 4 entry added; Decisions 24–25 pointers added; seeding/data-gap list reconciled post-003 (GPU + PSU-connector gaps closed; 7 NULL GPU dimensions + 3 NULL PSUs + radiator matrices + unverified prices remain).
- `9b0f014` (AGENTS.md/CONTEXT.md/ARCHITECTURE.md docs-only drift: decision range, Engine 6 status, price-carrier item) folded here as minor; see its commit message for the item list.

Verification (this D7 pass): read-only. `git status --porcelain` clean before edit; anchors re-checked against `4e70f9e` / `1693de3` / `752e884` / `bc2d737` / `bfdc5b8` / `e8d5bc7` stats, Decision 23/24/25 verdict blocks, `003` D1–D9 + D8 list, `measure-orchestrator.js:21-56`, `PROJECT_STATUS_REVIEW_2026-09-28.md:104`. No harness re-run (TEST_DATABASE_URL + operator approval required; must not be part of a docs-only fix), no `npm run test:unit` needed (docs-only; last run 829 pass / 0 fail per D5 entry).

## 2026-09-29 — audit A2: verify-docs.js + CI (item 8 DONE)

- New `scripts/verify-docs.js` (CRLF, Node built-ins only; `pg`/`dotenv` required only for `--live`). Offline checks: migration filenames contiguous `001..011`; decision log parses to 24 global headings + 5 nested Engine-3-local entries (local 4/5 = global 4/5, i.e. 26 global) with 30 `^Status:` lines; `AGENTS.md` cites `Decisions 1-26`; `docs/DECISION_INDEX.md` fresh (in-process `--check` semantics); `src/recommendation/` holds the 12 documented stages with `index.js` barrels everywhere except `persistence/` (imported via `persist-ranked`, the documented exception); `package.json` exposes `test:unit` + `gen:decisions` + `verify:docs`. `--live` adds read-only `information_schema` presence for the 15 core Layer 1–4 tables plus row counts as INFO only (instance-specific per A12: products/variants/offers/assessments/candidates — never asserted). Usage errors exit 2, any FAIL exits 1.
- New `.github/workflows/ci.yml`: `test:unit` + `gen-decision-index.js --check` + `verify-docs.js --offline` on push/PR (first CI in repo history; AGENTS.md §3 row updated from `none configured`).
- Collateral fix: `scripts/gen-decision-index.js` `--check` went STALE overnight (2026-09-28 → 29) because `stripDate` normalized only the `Generated <date>` line, not the `as of <date>` open-decisions line. Extended the normalizer to both; the voluntary regeneration dated 2026-09-29 was reverted (kept 2026-09-28) so the diff is the one-line `stripDate` fix only.
- `package.json`: added `verify:docs`. `AGENTS.md` §6 command table gained the `verify:docs` row. Audit `DOCUMENTATION_AUDIT_2026-09-28.md` §5 row 8 marked DONE (item 9 `OPEN_GAPS`/`SCHEMA_REFERENCE`/`GLOSSARY`/`TEST_MAP`/`RECIPES` still open for the second agent).
- Verification: `node scripts/verify-docs.js --offline` OK (6 PASS + INFO); `node scripts/verify-docs.js --live` OK (7 PASS + counts products=100 variants=22 offers=101 assessments=25 candidates=0, read-only vs `DATABASE_URL`); bad-flag run exits 2; `npm run verify:docs` OK; `gen-decision-index.js --check` OK; `npm run test:unit` 829 pass / 0 fail. No migration, no seed, no engine change.


## 2026-09-29 — audit A3: `docs/OPEN_GAPS.md` (item 9, part 1)

- New `docs/OPEN_GAPS.md` (CRLF): the consolidated open-gap register demanded by audit A3 / fix-order row 9. One register table `OG-01…OG-24` with class (`BLOCKING / IMPORTANT / ACCEPTABLE / FUTURE`), status (`OPEN / DEFERRED / UNVERIFIED / CLOSED`), owner (`data-research / engine-code / schema-migration / tooling / docs / —`) and sources, over exactly the four named sources: `ARCHITECTURE.md` §16 (all 16 gap rows), seed `002_catalog_expansion.sql` D1–D8, `ARCHITECTURE.md` §18 future list (multi-GPU recorded as missing from §16 — omission made visible), and audit D1–D12. Only OG-01 (seed-002 assessment research, the audit's one BLOCKING data gap) is BLOCKING; OG-09…OG-12 are the Decision 26 four-rule DEFERRED rows with their seed-time re-check triggers.
- Closed tables: audit D1–D12 as `C-01…C-08` (with resolution commits and residue pointers → OG-13/OG-09…12/OG-14); source rows no longer open as `C-09…C-13` (002 D3 by-design, 002 D6 connector half closed by seed 003, 002 D7 precedence, §18 clarification items 1–7, Engine 6 prose); plus an `A1–A12` recommendation-status table (A2 marked CLOSED 2026-09-29 per the other agent's row-8 banner; A5–A8 map to OG-24).
- Contradictions section resolves the audit's own example — GPU connectors open in 002 D6 prose vs closed by seed 003 → **CLOSED**, residue = OG-07 (7 NULL dimensions) + OG-08 (3 NULL PSUs); plus the four-rule "deferred not missing" framing and the corrected fresh-migration reason (OG-13 / U1/F13). Status-review K/U registers are linked, never duplicated; no live row/test figures are copied in (maintenance rule §6 keeps them from going stale).
- `AGENTS.md`: three pointer rows only — §2 doc-map sentence, §4 repository-map row, §9 source-of-truth row. §3/§6 were left untouched (A2's `verify:docs` territory in the same shared session).
- Audit file: A3 entry RESOLVED banner; §5 row 9 marked `OPEN_GAPS.md DONE 2026-09-29` with the A5–A8 remainder; final status paragraph now says item 8 DONE (A2's own row-8 banner) and item 9 partially done. Row 8 and the A2 entry were not touched.
- Verification (docs-only): `npm run test:unit` **829 pass / 0 fail**; `node scripts/verify-docs.js --offline` (A2's new gate) **6 PASS + OK, exit 0** — proves the AGENTS.md additions did not break `agents-decision-range` / decisions-parse / CRLF checks; `node scripts/gen-decision-index.js --check` clean (via verify-docs). Line endings: `docs/OPEN_GAPS.md` 115/115 CRLF; `git ls-files --eol` shows `i/lf w/crlf` for AGENTS/audit/notes as before (git normalizes on commit).
- **No commit.** The other agent's completed A2 work (`ci.yml`, `verify-docs.js`, `package.json`, `gen-decision-index.js`, its AGENTS/audit/notes edits) is staged in the same shared index; committing from this session would sweep it in. Both workstreams are left staged/unstaged in the working tree for coordinated commit (AGENTS §8: stage only intended files).


## 2026-09-30 — seed 004a (OG-01 batch 1) + OPEN_GAPS self-consistency sync

- New `database/seeds/004a_component_assessments_gpu_psu.sql` (CRLF, 305 lines, DML-only, single BEGIN/COMMIT): real web-sourced assessments for the 20 seed-002 GPUs and 9 seed-002 PSUs = 29 products × 3 types = 87 rows (PERFORMANCE/VALUE/QUALITY for GPU; QUALITY/EFFICIENCY/VALUE for PSU). Idempotent `INSERT ... SELECT ... FROM (VALUES ...) JOIN product ON p.name = v.pname WHERE NOT EXISTS (product_id, assessment_type)`; `assessed_at = NOW()`; honest NULL score + `rating 'Unrated'` + LOW confidence for the three PSUs with no credible unit-level review (`Seed Connect PSU 850`, `Seed HYBROK PSU 650`, `Seed Antec G850` — the strict 002 D2 gate). Inspected before relying on it: 29/29 distinct names resolve against seeds 001/002, every `confidence`/`source_type` label is a valid enum value, `rating` is TEXT, dry-run parses (`run-seeds.js --dry-run`).
- **NOT applied to the shared DB** (no write performed). Proof it is unapplied: `node scripts/gen-schema-reference.js --check` → OK, i.e. live still matches `DATA_STATE.md` (100 products, 101 offers, 25 assessment rows, 14 assessed products). Operator step remains: measure on the `TEST_DATABASE_URL` branch through `filterCandidates -> computeCandidateScores -> retainTopKPerRole` under `seed-minimal-v1`, record the new reach in the seed header + `CONTEXT.md`, then `npm run seed`, then `npm run gen:schema`.
- New `scripts/check-og01-coverage.js` (read-only, reads `DATABASE_URL`; deliberately NOT under the `TEST_DATABASE_URL` guard because it never writes): derives each ACTIVE product's category from spec-table presence (7 product-keyed tables + GPU via `product_variant -> gpu_board_spec`, mirroring `candidates/loader.js`) and the required types from the active scoring model's `configuration.role_weights` × the engine's `ROLE_CATEGORIES`; FAILs (exit 1) while any product has zero assessment rows; reports seed 001's deliberate no-evidence fixture (`Seed NZXT H5 Flow Compact`, seed 001 lines 452-455) separately instead of counting it as a target; `--strict` additionally fails partially-covered products (only valid after batch 2 lands, because seed 001's fixtures are deliberately partial). Measured 2026-09-30: **100 active products, 85 fully-unassessed / 255 implied rows, exit 1** (expected — 004a is unapplied).
- Register propagation in the same session (AGENTS §10; the OG-13 follow-up `7d336cd` is the precedent): `docs/OPEN_GAPS.md` — header date revised; OG-01 row gained a dated `**PROGRESS 2026-09-30**` sentence plus plan/seed/gate pointers (class+status deliberately unchanged: the LIVE state is unchanged, so it stays BLOCKING/OPEN); **§5 contradiction item 3 corrected** — it still read "UNVERIFIED for the empty-DB run only" two commits after OG-13 closed, the register's own failure mode; added a closed-row policy paragraph (§1) and two maintenance rules (§6). `docs/archive/OG-01_ASSESSMENT_RESEARCH_PLAN.md` — status OPEN → IN PROGRESS, deliverable naming reconciled to the 004a/004b split, §6 gate marked DONE with a status note that no acceptance item is met for the combined 85. `CONTEXT.md` — the (6) DONE bullet and the "NOT implemented" seeding bullet now record batch 1 as authored-but-unapplied (no live figure changed). `database/seeds/002_catalog_expansion.sql` — D2 gained a PARTIAL FIX note pointing at 004a/004b. `AGENTS.md` §6 — new command row for the gate.
- Verification (no migration, no engine change, no seed applied): `node scripts/check-og01-coverage.js` → exit 1 with 85/255 (expected pre-apply); `node scripts/check-og01-coverage.js --strict` → exit 1 with 85 + 14 partial; `node scripts/verify-docs.js --offline` → OK; `node scripts/gen-schema-reference.js --check` → OK; `npm run test:unit` → 829 pass / 0 fail.

## 2026-10-01 — seed 004a APPLIED to shared DB + OG-01 batch-1 reach measured

- **Preflight pins updated first (Phase 1 of the OG-01 unblock plan):** `scripts/measure-orchestrator.js` and `scripts/test-orchestrator-full-run.js` `EXPECTED.assessments` 25 → **112** with same-session comments naming seed 004a. This was a latent trap the status review had already flagged (W7): applying any new assessment seed would have aborted both harnesses' preflight.
- **TEST_DATABASE_URL branch was UNREACHABLE** on 2026-10-01: `password authentication failed for user 'neondb_owner'` on BOTH the pooled (`ep-old-cherry-axa4ym8u-pooler...`) and direct (`ep-old-cherry-axa4ym8u...`) hosts. The branch looked deleted or its credentials had rotated. **Operator decision (asked explicitly): apply seed 004a directly to the shared DB**, justified because the seed is a single transaction, idempotent (`WHERE NOT EXISTS` on `(product_id, assessment_type)`), and all 29 product names were pre-verified against the live DB before the apply (29 × 3 = 87 rows; a name-join typo would have inserted 0 rows silently). ~~Action item: refresh the `TEST_DATABASE_URL` branch before the next harness measurement is needed.~~ **RESOLVED 2026-10-01 (same day):** the branch was re-created as `ep-weathered-art-...` with the canonical catalog fully re-seeded (preflight `products=100, models=1, offers=101, assessments=112, queries=0` matches the shared DB). All three guarded scripts re-verified green on it: `test-orchestrator-full-run.js` **28 pass / 0 fail** (write path incl. Engine-6 explanation persistence + re-run guard), `measure-orchestrator.js` **Decision-20 criteria 1+2 MET** for GAMING (rank-1 46.86, 7 distinct scores) and OFFICE (57.09, 9 distinct) — the same-session `EXPECTED.assessments: 112` pin was correct, preflight passed unmodified. Cleanup verified (`recommendation_query` back to 0).
- **Applied 2026-10-01:** `component_assessment` 25 → **112 rows** (exactly 87 inserted, no duplicates; the one pre-existing duplicate pair is seed 001's deliberate `RTX 4060 8GB / PERFORMANCE` shadow fixture, untouched). Inserted rows: 20 GPU × (PERFORMANCE/VALUE/QUALITY) + 9 PSU × (QUALITY/EFFICIENCY/VALUE).
- **Measured (read-only, shared DB):** `TEST_DATABASE_URL`-only `measure-orchestrator.js` could not run, so a one-shot script (`scripts/tmp-og01-reach-measure.js`, deleted after use) replicated orchestrator stages 4–11 read-only: `loadCandidates -> selectCandidatePool -> selectOfferPrices -> loadFilteringContext -> filterCandidates -> loadComponentAssessments -> computeCandidateScores -> retainTopKPerRole` under the pinned `seed-minimal-v1` (`top_k_per_role = 5`, GAMING, 25000 MAD). **Result — reach is now score-driven, not UUID-random:** all 5 retained GPU slots are 004a-scored new GPUs (ASUS 5070 Ti PRIME; MSI 5080 VENTUS 3X; MSI 5080 SHADOW 3X; MSI 5070 GAMING TRIO; PNY 5080) and the 5 retained PSUs are RM850e / RM1000e / A750GL PCIE5 / A750GL / RM750e — previously only 2/20 GPUs and 3/9 PSUs could reach a build, chosen by smallest UUID. **57 of 101 pool candidates still score the flat 40.000** = exactly the batch-2 roles (CASE/COOLER/CPU/MB/RAM/SSD).
- Gates after the apply: `node scripts/check-og01-coverage.js` → **56 fully-unassessed / 168 implied rows** (was 85/255 — batch-1 half closed); `npm run gen:schema` regenerated `docs/DATA_STATE.md` (component_assessment 25→112, Layer-2 total 30→117, assessed products 14→43); `npm run test:unit` → 829 pass / 0 fail; `verify-docs --offline` OK; `gen:schema --check` OK. `verify-docs --live` counts are printed, not asserted, so no live gate broke.
- Same-session doc sync (AGENTS §8/§10): `docs/OPEN_GAPS.md` OG-01 row (dated PROGRESS 2026-10-01: applied + measured; gate line now 56/168; maintenance-rule example updated), `docs/archive/OG-01_ASSESSMENT_RESEARCH_PLAN.md` (status header, §5 step 4 marked DONE-with-deviation, §6 status note), `CONTEXT.md` (both OG-01 paragraphs + live count 25→112).

## 2026-10-02 — OG-01 batch 2 pilot: seed 004b_cpu_motherboard (63 rows) authored, applied, measured

- **Delivered:** `database/seeds/004b_cpu_motherboard.sql` — 16 seed-002 CPUs + 5 motherboards x 3 types = **63 rows**, real sourced assessments. Applied branch-first (idempotent re-run = 0 inserts), then to the shared DB. **component_assessment 112 -> 175**; `check-og01-coverage.js` 56 -> **35 products / 105 rows implied**; flat-40 pool candidates **57 -> 36 of 101**; CPU reach 61.337 -> **68.960** (retained: 12700KF, 7800X3D, 5950X, 7700X, 5900X) and MOTHERBOARD 59.559 -> **66.690** (Z790 Gaming Plus, B550M PRO-VDH, PRO-VDH WIFI).
- **Rubric (frozen in the header):** CPU PERFORMANCE = `78 + 10*ln(cb2024multi/833)/ln(1464/833)` capped [50,90], so seed 001 7500F = 78 reproduces by construction and the 5950X is the 88 top anchor. DEVIATION recorded: the parent plan named Cinebench **R23** multi, but R23 is retired and no single current table covers all 16 chips; Cinebench **2024** (same test, successor version) does, via one extractable ranking table, with Geekbench 6 multi as cross-check. Known limitation recorded rather than hidden: a multi-thread chain cannot see 3D V-Cache, so 7800X3D ties the 7700X on PERFORMANCE and its QUALITY row (88) carries the difference.
- **The price-integrity gate did real work: 10 of 63 rows are honest NULLs.** 6 CPU prices fail the comparative sanity check (5700G 5160 vs 5700X 1890 on one die; 5600 above 5600X; 5950X below 5900X; 3400G above the 5500; the OEM-only PRO 5655G; the A520M A-PRO below the strictly better B550M PRO-VDH), 2 chips are absent from the anchor dataset (3500X, PRO 5655G — a sibling SKU figure was deliberately NOT substituted), and `Seed LPC Gaming B650 DDR5` has **zero** published coverage anywhere, so its board QUALITY is NULL. Downstream consequence worth knowing: an unknown VALUE scores 40 (Decision 13 STEP 1 no-evidence branch), which is BELOW any scored VALUE, so the gate slightly *demotes* the products whose prices are broken. Honest data over a wrong score, but not free.
- **New gap surfaced by applying real data — OG-26: retention is budget-blind.** `retainTopKPerRole` keeps the top 5 by candidate score per role; assembly then prunes any partial path over budget. After 004b the retained CPU set is 2699 MAD and up, so **GAMING@15000 MAD assembled 0 builds** (it was 25). The catalog is fine: its cheapest-per-role floor is 7677 MAD. Same session, both harness query budgets were raised to 20000 MAD with the measurement recorded in the script comments, and `test-orchestrator-full-run.js` is green again (28/0). Decision 17.2 still says zero builds is a legal outcome, but a silent empty recommendation is a product defect.
- **Same-session doc sync (AGENTS 8/10):** register OG-01 row (dated pilot PROGRESS), new **OG-26** row, section 7 item 1 rewritten to the two remaining files, `CONTEXT.md` counts (112 -> 175 assessments, 56 -> 35 remaining), both research plans, `DATA_STATE.md` regenerated (`gen:schema`), AGENTS section 6 gotcha for the harness pins, this entry.
- **Verification:** branch + shared apply idempotent; `check-og01-coverage.js` 35 products / 105 rows; `check-deferred-rules.js` **0 violations in all 7 scopes**; `test-orchestrator-commit.js` **29/0**; `test-orchestrator-full-run.js` **28/0**; `measure-orchestrator.js` Decision-20 criteria 1+2 MET (GAMING@20000 rank-1 61.55 / 14 distinct; OFFICE@10000 52.77 / 9 distinct); `verify-docs --offline` + `--live` OK incl. schema digest; `gen-decision-index --check` OK; `gen-schema --check` OK; `test:unit` 829/0.
- **Next:** `004b_ssd_ram.sql` (15 SSD + 5 RAM = 60 rows) and `004b_case_cooler.sql` (8 CASE + 7 COOLER = 45 rows) under the same protocol; the CASE pass should capture OG-05 radiator data opportunistically (its own seed).

## 2026-10-02 — OG-01 batch 2 step 0: binding re-check gate + partial-fixture scoping

- **Decision 26's binding trigger is now a command, not a paste.** Item 11 (`docs/RECIPES/add-a-seed.md` step 3) requires re-running the four DEFERRED HARD-rule violation queries before merging any CPU/cooler/case/RAM/motherboard seed, but no script implemented them — the only 2026-09-28 run was a hand paste. `scripts/check-deferred-rules.js` (read-only, `DATABASE_URL`, no `TEST_DATABASE_URL` guard) measures all four rules in BOTH scopes Decision 26 item 10 used: catalog, and compatibility-reachable (cooler<->CPU through non-FAIL `cooler_socket_support`; RAM<->motherboard with matching `memory_type_id`). Rule (ii) is air-only and catalog-scope, per the decision text (case<->cooler height is not an engine pair). NULL on either side is counted as `not-measured`, never as a violation — architecture section 5.3's unimplemented UNKNOWN clause. Live result: **0 violations in all 7 scopes**, coverage printed (coolers TDP 9/9, CPUs 18/18, AIR coolers height 4/4, cases 10/10, RAM kits 7/7, boards 7/7) so a future seed that blanks a column shrinks `evaluated` instead of hiding.
- **The gate is verified to be able to FAIL, not just to pass.** On the isolated branch, inside one transaction: set a cooler's `max_tdp_watts` to 1 and a kit's `module_count` to 8 -> the shipped predicates report 18 OG-09 and 7 OG-11 violating pairs; ROLLBACK restores the baseline (9 coolers with TDP, 0 violations). Verified with the script's own SQL strings read out of its module source, not a hand-copy; the JS presentation layer is exercised by the PASS run.
- **Batch-2 scope fixed: 168 rows, not 186.** The worksheet generator used to list the 14 seed-001 products that have SOME of their required types, on the theory that completing them was batch-2 work. They are not: a missing type is the no-evidence branch of Decision 13 STEP 1, and those 14 are the only live coverage of it. `scripts/lib/og01-catalog.js` gains `DELIBERATE_PARTIAL` (alongside `DELIBERATE_NO_EVIDENCE`); the gate reports them as `INFO deliberate partial fixtures` and `--strict` no longer fails on them, while a partial that is NOT listed is still surfaced as a real one. The worksheet regenerates to exactly the gate's FAIL set: **56 products / 168 rows** (`docs/OG01_BATCH2_RESEARCH_CHECKLIST.{md,csv}` regenerated; 14 fixture rows removed).
- **Next (batch-2 research itself):** three independently appliable seeds (`004b_cpu_motherboard` 21 products/63 rows, `004b_ssd_ram` 20/60, `004b_case_cooler` 15/45); anchors frozen in each header before scoring, calibrated to the seed-001 incumbents; honest NULL/`Unrated` for the off-brand set; branch-first apply then `DATABASE_URL=$TEST_DATABASE_URL node scripts/measure-og01-reach.js` before/after. Open hazard recorded in the analysis: batch-2 VALUE scores are computed from seed 002's UNVERIFIED assessment-era prices (OG-06), with clear outliers (A520M A-PRO 582 MAD, Ryzen 7 5700G 5160 MAD, 9100 PRO 4TB 5999 MAD) — sanity-check the price before it enters a VALUE rationale.

## 2026-10-02 — OPEN_GAPS verification pass + TEST_DATABASE_URL second refresh

- **Full read-only verification of `docs/OPEN_GAPS.md`:** all 25 open rows + both closed tables + the A1-A12 statuses re-checked against the migrations, the engine source, and the live DB. Every row's class/status/owner held; the mechanical gates reproduced the register's own figures — `check-og01-coverage.js` -> **56 products / 168 rows** (exit 1), `measure-og01-reach.js` -> 5/5 retained GPU and 5/5 retained PSU score-driven with **57 of 101** flat-40, `verify-docs --offline` and `--live` OK (incl. schema-digest), `gen-decision-index --check` OK, `npm run test:unit` 829 pass / 0 fail. Spot-checked live facts behind the rows: OG-05 (6 of 10 cases with zero `case_radiator_support`), OG-07 (7 GPU variants with NULL dims), OG-08 (exactly 4 NULL-connector PSUs), OG-14 (no `schema_migrations` table), OG-18 (`recommendation_result` has no engine-version column), OG-19 (0/101 offers with seller/url), OG-21 (no `store_offer_id` FK on `build_component`), OG-25 (5 live-only indexes + `chk_benchmark_result_metric_value_finite`, none in any migration), C-10 (22/22 GPU variants with non-NULL connectors).
- **The register's "restored 2026-10-01" claim was NOT reproducible at first:** `TEST_DATABASE_URL` (host `ep-weathered-art-...`, i.e. the restored branch, so not the old `ep-old-cherry` host) returned `28P01 password authentication failed for user neondb_owner`. Operator re-created the branch on 2026-10-02, and the endpoint now in `.env` is NOT the `ep-weathered-art-...` name these docs record — a re-creation mints a new host, so any host named in a doc is stale the moment it is written (read `.env`). The pre-`28P01` failure mode is worth separating from that: a stale *credential* answers exactly like a dead branch, so verify with a 1-row SELECT before concluding either. Re-verified reachable with the canonical preflight (`products=100, models=1, offers=101, assessments=112, queries=0`) and all three guarded harnesses green: `test-orchestrator-commit.js` **29 pass / 0 fail**, `test-orchestrator-full-run.js` **28 pass / 0 fail**, `measure-orchestrator.js` **Decision-20 criteria 1+2 MET** (GAMING 46.70, OFFICE 56.83). The small drop from the 2026-10-01 figures (46.86 / 57.09) is expected: `component_assessment.assessed_at` aged by a day and decay is time-based — both values are instance-specific, not a contract.
- **Fixed the one real defect the pass found:** the OG-01 row's lead sentence still asserted the pre-004a state in the present tense ("85/100 products score the flat no-evidence 40.000 ... only 2 GPUs / 3 PSUs ... UUID-random") while its own PROGRESS note said otherwise — the exact self-contradiction the register's section 6 warns about. Rewrote the lead to the historical state + the remaining 56 batch-2 products, appended a dated **RE-VERIFIED 2026-10-02** sentence to the environment note, and bumped the register header to 2026-10-02. CRLF preserved (`docs/OPEN_GAPS.md` 135 CRLF / 0 bare LF; `verify-docs --offline` still OK). No other row needed a change.
- **2026-10-02 adversarial review of the above pass** (read-only, re-ran every gate plus the three guarded harnesses): reproduced `check-og01-coverage.js` 56/168, `measure-og01-reach.js` 57/101, `test-orchestrator-commit.js` 29/0, `test-orchestrator-full-run.js` 28/0, `measure-orchestrator.js` criteria 1+2 MET with GAMING 46.70 / OFFICE 56.83 (both harnesses clean up by captured id; branch left at `queries=0`). Two corrections applied: (1) the rewritten OG-01 lead said *only* the 56 batch-2 products still score the flat 40.000, but the pool holds **57** — the 57th is seed 001's deliberate no-evidence fixture `Seed NZXT H5 Flow Compact`, confirmed by listing the flat-40 candidate names through the same stages 4-11 replication; the lead now names it, so the row no longer contradicts its own `57 of 101` figure. (2) the TEST_DATABASE_URL note and the `AGENTS.md` §6 gotcha named `ep-weathered-art-...` as the live branch, but `.env` now holds a different endpoint — both corrected to treat doc-recorded hosts as historical (a re-creation mints a new host) and to keep the credential-stale-vs-dead-branch distinction.
## 2026-10-02 — OG-01 batch 2 file 2: seed 004b_ssd_ram (60 rows) authored, applied, measured

- **Delivered:** `database/seeds/004b_ssd_ram.sql` — 15 seed-002 SSDs + 5 seed-002 RAM kits x 3 types = **60 rows**, real sourced assessments. Applied branch-first (idempotent re-run = 0 inserts), then to the shared DB. **component_assessment 175 -> 235**; `check-og01-coverage.js` 35 -> **15 products / 45 rows implied**; flat-40 pool candidates 36 -> **16 of 101**; SSD_BOOT best score 65.051 -> **71.220** (retained: CRUCIAL P310 2TB, SAMSUNG 9100 PRO 4TB, WD_BLACK SN770, Samsung 990 Pro 2TB, KINGSTON NV3 1TB).
- **Why neither rubric could be database-derived — the schema fact that shaped this file:** `ssd_spec` has only `capacity_gb, form_factor, interface, protocol, pcie_generation` (no speed, IOPS or endurance column) and `ram_spec` has `rated_speed_mtps, voltage_v` but **no CAS-latency column**. So both rubrics are spec-INDEX calibrations pinned to the seed-001 incumbents rather than metrics read out of the catalog. SSD: `RAW = 100*(0.45*min(1,seqR/7500) + 0.35*min(1,seqW/5500) + 0.20*gen/5)`, `PERFORMANCE = 27.3256 + 0.6340*RAW` clamp [45,90], constants fixed by SN580 1TB -> 70 and 990 Pro 2TB -> 88. RAM: `BEFF_GBs = channels*speed*8/1000`, `lat_ns = CL*2000/speed`, `RAW = 100*(0.45*min(1,BEFF/96) + 0.25*min(1,10/lat) + 0.15*channelWeight + 0.15*min(1,totalGB/32))`, `PERFORMANCE = 33.0562 + 0.4494*RAW` clamp [50,90], constants fixed by Corsair Vengeance DDR5-5200 -> 68 and G.Skill Flare X5 DDR5-6000 -> 78. VALUEs use the RAW index per MAD (never the PERFORMANCE score), batch extremes pinned: SSD best 74 (NV3 0.086156) / worst 55 (9100 PRO 0.016669); RAM best 74 (INNOVATION IT 0.070420) / worst 55 (LEXAR 0.035359).
- **The price-integrity gate did real work again: 5 of 60 rows are honest NULLs.** 3 SSD prices — SAMSUNG 9100 PRO 4TB at 5999 MAD against the Samsung 990 Pro 2TB at 1500 MAD in the same catalog; the QLC CRUCIAL E100 1TB at 1099 MAD, dominated on both speeds AND on endurance (80 vs 600 TBW) by the WD_BLACK SN770 1TB at 999 MAD; the 512GB HIKSEMI WAVE at 599 MAD, beaten on capacity and write bandwidth by the same-price 1TB Intenso Premium. 2 RAM prices — the CORSAIR VENGEANCE LPX 1x16 and the CORSAIR VENGEANCE RGB PRO 2x8 are both listed at exactly 1349 MAD, and a single stick cannot be worth the same as a matched pair of the same capacity, speed and latency. Because the database cannot say WHICH of those two prices is wrong, **both** VALUEs are NULL rather than one being scored; the TWINMOS 1x16 at 1299 MAD with the same silicon as the LPX is what makes 1299 the believable number.
- **Recorded limitations, not swept up:** (1) no independent review exists for the MSI SPATIUM M371, the Intenso Premium, the Netac N930E Pro or the HIKSEMI WAVE — their PERFORMANCE figures are vendor-datasheet-only and their QUALITY is capped in the 61-64 band to say so; (2) both RAM calibration points are DDR5, so the five DDR4-3200 rows are a DOWNWARD extrapolation of the map, and CL for the two DDR5 incumbents is read off the vendor part number (`CMK16GX5M2B5200C40` = CL40, `F5-6000CL30` = CL30) because `ram_spec` does not store it; (3) the SSD map compresses below RAW ~45, so the five slowest budget drives land in 48-52 and their order inside that band is meaningless; (4) the INNOVATION IT 8GB stick is 52 (Poor) on PERFORMANCE but 74 (Good) on VALUE, because index-points-per-MAD barely penalises halving the capacity (the index falls 10.6 points while the price falls 700 MAD) — stated in the row rationale and the header rather than smoothed away; (5) the SSD index cannot see DRAM-less sustained-write collapse, so the SN770 and the Samsung 980 carry it in their QUALITY rows instead.
- **The single-module term is what the RAM rubric is for:** the CORSAIR RGB PRO 2x8 pair scores 65 and the TWINMOS 1x16 scores 57 — same capacity, same 3200 MT/s, same CL16 — and the entire 8-point gap is BEFF 51.2 vs 25.6 GB/s. That is the concrete demonstration of why the plan's "normalise by speed bin" was not usable here: all five targets sit in one speed bin with only two CAS latencies, so the anchor had to be effective bandwidth and effective latency.
- **Verification:** branch + shared apply idempotent; `check-og01-coverage.js` 15 products / 45 rows; `check-deferred-rules.js` **0 violations in all 7 scopes**; `test-orchestrator-commit.js` **29/0**; `test-orchestrator-full-run.js` **28/0**; `measure-orchestrator.js` Decision-20 criteria 1+2 MET (GAMING@20000 rank-1 61.86 / 12 distinct; OFFICE@10000 54.27 / 7 distinct); `verify-docs --offline` OK; `gen-decision-index --check` OK; `gen:schema` WROTE `DATA_STATE.md` (235 assessments, 84 of 100 products assessed); `test:unit` 829/0. Harness pins moved 175 -> 235 in `test-orchestrator-full-run.js` and `measure-orchestrator.js`.
- **Next: `004b_case_cooler.sql` — 8 CASE + 7 COOLER = 15 products / 45 rows, the LAST file, and closing it closes OG-01.** Its THERMALS rows are the natural home for OG-05 radiator-capacity data (6 of 10 cases have zero `case_radiator_support` rows, which is a HARD FAIL for every liquid cooler), so the CASE pass should capture that opportunistically in its own seed rather than leaving it for a later one.
## 2026-10-02 — OG-01 batch 2 file 3: seed 004b_case_cooler (45 + 52 rows). **OG-01 CLOSED.**

- **Delivered:** `database/seeds/004b_case_cooler.sql` — 8 seed-002 cases + 7 seed-002 CPU coolers x 3 types = **45 assessment rows**, PLUS a second DML block writing **52 `case_radiator_support` rows**. Applied branch-first (both inserts idempotent on re-run; 0 duplicate radiator triples), then to the shared DB. `component_assessment` 235 -> **280**; `case_radiator_support` 7 -> **59**. `check-og01-coverage.js` 15 products / 45 rows -> **0**, and **`--strict` now reports `RESULT: PASS - OG-01 coverage complete (strict)`**; flat-40 pool candidates 16 -> **1 of 101** (the survivor is seed 001 deliberate no-evidence fixture `Seed NZXT H5 Flow Compact`). CASE reach 48.940 -> **68.530**, CPU_COOLER 57.879 -> **72.760**. **This closes OG-01, the only BLOCKING gap in the register.**
- **Why this file touches two tables.** The CASE THERMALS rubric is DERIVED from the radiator matrix, so writing only the scores would leave them uncheckable. It was also the plan to capture OG-05 opportunistically, and it turned out to be free: the 6 cases with zero `case_radiator_support` rows are exactly 6 of the 8 cases scored here. **OG-05 is closed as a side effect — all 10 of 10 cases now have a vendor-sourced radiator matrix.** Every row is transcribed from the vendor own layout table: the Corsair CC-9011276-WW and CC-9011281-WW tech-spec pages (which list "Radiator Support - Front: None" explicitly, so the 3500X second mount is SIDE, not FRONT), and the MSI specification pages/datasheets for the MAG FORGE 320R AIRFLOW, MAG PANO 100R PZ and MPG VELOX 100R WHITE.
- **The rubric detail worth keeping:** CASE THERMALS sums only the two largest PER-POSITION maxima (`TOP2`), not every supported size. Summing supported sizes counts mounting alternatives as if they were simultaneous and scores a case for holes it cannot use — that mistake would have handed the VELOX 100R a false lead over the PANO 100R. **The file self-checks: every one of the 8 CASE THERMALS scores is re-derivable from the post-seed radiator matrix plus `case_spec`, and the validator proved all 8 match.**
- **Two honest deviations, both recorded in the seed header rather than smoothed over.** (1) CASE THERMALS has **no seed-001 calibration point** — the only existing CASE assessment is Fractal Pop XL QUALITY 70, a different type — so unlike the other three files it is a stated spec rubric with no reproduction claim. (2) COOLER THERMALS is pinned on the DeepCool AG400 (AIR 220 W -> 76, reproduced exactly) but **cannot reproduce the Noctua NH-U12S SE-AM5**, which seed 001 scored **84 at a rated 180 W** — above the 220 W part. That is not an error in either row: the NH-U12S genuinely outperforms its rating, so seed 001 wrote THERMALS as a measured-behaviour judgement, not a rating transcription. No rating-based formula fits both, and the honest consequence is left visible: an AIR cooler scores 0 on the radiator term by construction, so the air class tops out near 79-84 on this scale, which is where the Noctua already sits.
- **0 of 45 rows are honest NULLs — the first NULL-free file in the batch, and that is a finding.** The price-integrity gate was run and all 15 prices are internally consistent; the four comparisons that were actually checked are recorded in the header so a later pass does not re-open them (the iCUE LINK 3500X at 1599 vs 3500X at 949 is a 68% premium but Corsair charges about the same real-world premium, so it is an ecosystem tax, not a broken price).
- **Applying this data re-exposed OG-26 in the OPPOSITE direction, and the user chose to raise the measurement budget.** Scoring the 8 cases on QUALITY (a 0.5 role weight) evicted the cheapest cases — Fractal Pop XL and the MAG FORGE 320R AIRFLOW at 849 MAD — from the retained top-5, leaving a retained CASE set of 949..1699 MAD. Measured floor by inserting a throwaway `recommendation_query` per budget and snapshotting (every probe row deleted afterwards; the snapshot rolls back its own build writes): **10000 -> 0 builds, 11000 -> 25 builds at 10445 MAD, 12000 -> 25 builds at 11195 MAD**. OFFICE@10000 therefore assembled **0 builds** and Decision-20 criteria 1+2 went NOT MET. OFFICE budget raised 10000 -> **12000** on the measured floor, with the whole ladder and its cause written into the `measure-orchestrator.js` comment. This is the **same root cause as the GAMING 15000 case, hitting the other end of the catalog**: retention never looks at the budget, so any scoring change can move the cheapest serviceable build either way. Two harness budgets are now load-bearing measurements, not defaults.
- **New gaps registered rather than quietly absorbed.** **OG-27** — `cooler_spec.height_mm` is NULL for 4 of the 5 liquid coolers (an AIO block does have a height, and it is what decides pump clearance), plus three `max_tdp_watts` values that disagree with the vendor: 280 vs 230W for the ML280 Mirror, 220 vs 240W for the COREFROZR AA13, and an estimated 260W on a Corsair AIO that publishes no TDP at all. Also found while researching: `case_spec.max_cpu_cooler_height_mm` = 161 for the MAG FORGE 320R where MSI publishes 160mm in five places, and `case_spec.max_gpu_length_mm` = 410 for the Corsair 3500X where Corsair publishes 425mm (conservative, so no build is falsely accepted — the safe direction, unlike the ML280). **OG-28** — radiator fit is not a compatibility rule at all: the matrix now exists but nothing in `src/` checks whether an AIO radiator size fits a case`s mounted positions, so a 360mm AIO in the FORGE 320R (240mm front ceiling) is assembled and shipped as valid. That needs the same Decision 26 treatment as OG-09…OG-12, including a gate scope in `check-deferred-rules.js`; do not add it ad hoc.
- **Verification:** branch + shared apply idempotent on BOTH inserts, 0 duplicate radiator triples, 0 cases with zero radiator rows; `check-og01-coverage.js` 0 products and `--strict` PASS; `check-deferred-rules.js` **0 violations in all 7 scopes**; `test-orchestrator-commit.js` **29/0**; `test-orchestrator-full-run.js` **28/0**; `measure-orchestrator.js` criteria 1+2 MET (GAMING@20000 rank-1 68.02 / 11 distinct; OFFICE@12000 60.65 / 9 distinct); `verify-docs --offline` + `--live`; `gen-decision-index --check`; `gen-schema-reference --check`; `test:unit` 829/0. Harness pins moved 235 -> 280 in `test-orchestrator-full-run.js` and `measure-orchestrator.js`.
- **Two mistakes of my own worth recording, because both were caught only by a check and neither would have failed loudly.** (a) My first splice of the second VALUES list left a duplicated `FROM (VALUES` and deleted the `) AS v(...)` column-alias line, so the file was syntactically invalid — but my first validator still reported "52 radiator rows parsed", because it sliced from the wrong side of the missing marker. It only surfaced on the first real apply. The validator now hard-fails when either alias marker is missing or when there is not exactly two `FROM (VALUES` lines. (b) The validator also had to be fixed twice for its own bugs: it summed the two largest radiator sizes across all rows, which added a 280mm TOP to a 360mm TOP in the same position and produced TOP2 = 640 for the FORGE 320R; and it read the seed rows size field as `s` when they use `size`, giving NaN. Per-position maxima is the only correct reading.
## 2026-10-02 — adversarial review of the OG-01 batch-2 commits: 1 factual error of my own found and corrected, 1 divergence registered

- **The review PASS claim that did not survive checking: "monotonic rating bands, all three files".** The band rule (`docs/archive/OG-01_ASSESSMENT_RESEARCH_PLAN.md` §112: >=85 `Great`, 70–84 `Good`, 55–69 `Average`, <55 `Poor`) is violated by **27 of the 260 live scored rows**, and the live bands OVERLAP — `Poor` 48–54, `Average` **55–73**, `Good` **68–90**, `Great` **81–95** — so the label cannot be inferred from the score at all. Attribution by `assessed_at`: **22 rows in `004a`** (batch 1), **3 in `004b_cpu_motherboard.sql`** (Ryzen 5 3500X/5500/5700G QUALITY scored 71/72/73 but labelled `Average`), **2 in seed 001** (`RTX 4060 8GB` PERFORMANCE **85** labelled `Good`, and `Noctua NH-U12S SE-AM5` THERMALS **84** labelled `Great` — the same boundary, contradicting each other). `004b_ssd_ram.sql` and `004b_case_cooler.sql` are clean. **Not load-bearing:** `component_assessment.rating` is `TEXT` and is read by NOTHING in `src/` (grep for `.rating` in `src/` returns only test fixtures), so this is provenance drift, not engine behaviour.
- **What I fixed vs what I deliberately did not:** the **3 rows in `004b_cpu_motherboard.sql` were corrected in source** (71/73/72 -> `Good`) so a fresh replay is right; the live rows stay wrong because the project convention forbids editing an applied row in place — that file's own header requires a LATER seed to `UPDATE` it. The **22 `004a` rows were left alone on purpose**: it is batch-1 work outside this change, and fixing 3 of 27 would leave the files MORE mutually inconsistent, not less. Registered as **OG-29** with the choice stated explicitly (enforce the documented bands everywhere in one corrective seed, or amend the plan to record the looser mapping actually in use).
- **The real find: my own OG-28 row was factually wrong.** I had written "radiator fit is not a compatibility rule at all" and "nothing in `src/` checks whether a liquid cooler`s radiator size fits a case`s mounted positions". **Both false.** `resolveCaseRadiator` (`src/recommendation/compatibility/case-radiator.js`, rule 5) exists, is exported, and is wired through `src/recommendation/filtering/context-loader.js` (which even has a `deriveCoolerRequiresRadiator` helper). I had inferred the engine surface from `scripts/check-deferred-rules.js` — whose 4 scopes are the **deferred** rules (OG-09…OG-12) — and wrongly concluded that a rule absent from that gate did not exist. **The lesson: the gate enumerates the rules it checks, not the rules the engine has.** Verified by calling the resolver directly rather than by reading it:
  ```
  liquid + zero rows       -> FAIL  RADIATOR_UNSUPPORTED        (candidate REJECT)
  liquid + rows, size null -> UNKNOWN RADIATOR_SUPPORT_UNKNOWN (candidate kept)
  liquid + rows, size 360  -> PASS
  air    + zero rows       -> PASS  (rule not applicable)
  ```
- **The corrected residual is narrower and more actionable.** `case-radiator.js:206` matches `row.radiator_size_mm === radiator_size_mm`, but `context-loader.js:363` hardcodes `radiator_size_mm: null` for every cooler because `cooler_spec` has no radiator-size column. A NOT NULL integer never equals `null`, so **every liquid cooler in a case that now HAS a matrix is permanently `UNKNOWN`, never `PASS`** — OG-05's data fix converts hard `REJECT`s into `UNKNOWN`s, which is a real and material improvement, but it does not make fit detectable. A 360mm AIO in the MAG FORGE 320R AIRFLOW (240mm front ceiling) is still not caught, because there is nothing to compare. The fix is a per-cooler radiator size in `cooler_spec` (folded into OG-27 territory), not a new engine rule. OG-28 rewritten accordingly, with the original error stated inline so the register does not quietly lose it.
- **Also corrected in the same pass:** OG-05's closure wording. It said the "every liquid cooler HARD-FAILs" condition is gone, which is true but invited the reading that liquid coolers now `PASS`. The row now states the measured FAIL -> UNKNOWN transition and that the rule is implemented-and-enforced rather than deferred.
- **The report's "ready for push" is stale:** `origin/master` is already at `4cf2b0a`, so there are 0 unpushed commits and nothing to push. Worth re-checking before acting on any "ready to push" summary.
- **Re-verified after the fixes:** mechanical checks re-run over all FOUR seeds (not just the three under review) — `004a` 87 rows/87 pairs/29 products/3 NULL, `004b_cpu_motherboard` 63/63/21/10, `004b_ssd_ram` 60/60/20/5, `004b_case_cooler` 45/45/15/0; every file CRLF-only, ASCII-only, exactly one `BEGIN;`/`COMMIT;`, **0 DDL statements**, and 0 products with anything other than exactly 3 assessment types.

## 2026-10-02 — OG-01 closure repair: the register's own table shape, plus a gate so it cannot happen again

- **What the adversarial review of the batch-2 commits actually turned up, after the plan was written:** the OG-01 closure itself is sound and reproduces exactly — `check-og01-coverage.js --strict` = **PASS** (100 active products, 0 fully-unassessed, 1 deliberate no-evidence fixture, 14 deliberate partials), `measure-og01-reach.js` = **1 of 101** flat-40 candidates, `test:unit` 829/0, and an independent re-derivation of the rating bands from the seed files confirms OG-29's attribution (22 off-band rows in `004a`, **0** in all three `004b` files). The seeds themselves are well-formed: DML-only, `NOT EXISTS` guards, all 255 rows landed, no silent `INNER JOIN` drops.
- **The defect the previous session introduced, and why no gate caught it: commit `10a8e87` registered OG-29 by editing the OG-26 row in place and lost its ID cell.** The result was one **11-cell row inside a 6-column table** — so OG-26 (budget-blind retention, IMPORTANT, engine-code, and the *first* entry in section 7's next-actions list) had **no row of its own** and was invisible to any reader of the rendered markdown, while nothing in the repo parsed `docs/OPEN_GAPS.md` at all. Fixed in `f51ac57` as the minimum possible edit (+2/-1): one row split in two, with the restored line recovered from `git show 10a8e87^` and **verified byte-identical** rather than retyped.
- **New gate `gap-register-shape` (`9dcac0b`):** `scripts/lib/gap-register.js` (pure) + `scripts/verify-docs.js` + `scripts/lib/gap-register.test.js` (9 tests). FAILs on a row whose cell count is not 6, a duplicated id, or an id cited anywhere in the document with no row. Offline, so CI gets it for free.
- **The bug my own test caught before it shipped — worth remembering, because the naive version would have been useless.** The first implementation exempted *any* `| C-nn |` row from the cited-but-absent rule, to honour the register's closed-row policy (a closed gap may legitimately leave section 1). But C-16's resolution prose *name-drops* OG-26, so OG-26 got excused — **and the check reported PASS on the exact damage it was written for.** The exemption is now scoped to a closed row's **ID and Item cells** only, pinned by the test `does NOT let a closed row excuse an id it only names in passing`. Lesson: when a liveness rule needs a policy exemption, scope the exemption to the *subject* of the record, never to free prose elsewhere in it.
- **Non-vacuity was proven, not asserted:** swapping the genuine `10a8e87` file back in makes the gate report both `ROW_CELL_COUNT OG-29 (line 57)` and `REFERENCED_ABSENT OG-26`. A gate that has never been shown to fail is not evidence of anything.
- **Propagation sweep in the same session (AGENTS §8/§10).** `CONTEXT.md` (6) DONE bullet still asserted the pre-batch-2 state ("56 products remain fully unassessed", "batch 2 is unwritten", "gate -> 56 products / 168 rows") while the `Product data seeding` paragraph below it said OG-01 was CLOSED at 280 assessments — a self-contradiction inside one file. Also corrected two falsehoods it had inherited from the register's pre-`10a8e87` wording: the OG-28 claim ("radiator fit is not a compatibility rule") and the PSU count (3 -> **4**, `Seed MSI MAG A750GL PCIE5 750W` is EPS-only because msi.com 403s automated fetches), plus the case-radiator-matrix item that OG-05 closed. `docs/archive/OG-01_BATCH2_EXECUTION_PLAN.md` carried the same false OG-28 claim; `docs/OPEN_GAPS.md` §6 said `verify-docs` "does not check this file yet" (now false) and §7 item 2 repeated the OG-28 error. Historical `DEVELOPMENT_NOTES.md` entries were deliberately **not** rewritten — they are dated records.
- **Verification:** `check-og01-coverage.js --strict` PASS · `measure-og01-reach.js` 1 of 101 · `test:unit` **829/0** · `node --test scripts/lib/gap-register.test.js` **9/0** · `node --test scripts/lib/db-url.test.js` 7/0 · `verify-docs --offline` OK **and** `--live` OK (schema digest unchanged) · `docs/OPEN_GAPS.md` 29 rows x 6 cells, CRLF 140/140; `CONTEXT.md` 160/160 CRLF.
- **Still open, found but deliberately not fixed here (reported, not silently absorbed):** (1) **the coverage gate's notion of "covered" is not the engine's.** Decision 13 scores a NULL-score newest row at exactly the flat 40.000, so **20 (product, type) pairs pass `--strict` while the engine ignores them** — 19 documented honest NULLs, plus `Seed RTX 4060 8GB` PERFORMANCE, where a newer NULL (2026-09-17) shadows a **CONFIRMED 85** (2026-08-20). `component_assessment` has no unique constraint on `(product_id, assessment_type)`, and `effective-score.js` documents the shadowing rule. (2) The seeds `JOIN product ON p.name = v.pname` **inner**, so a renamed product would silently drop rows with no error and no count assertion. (3) `rating` is unconstrained `text`, read by nothing in `src/`, so OG-29's 27 off-band labels are provenance drift with no enforcement. (4) Register tail order is `OG-27, OG-28, OG-29, OG-26, OG-25` — cosmetic; `OG-25` was already last before this session and moving 1,400-character rows by hand risks silent content drift.

## 2026-10-02 — Decision 27 implemented: budget-aware retention closes OG-26

- **The environment was fine, and the preflight is still the first thing to run.**
  `TEST_DATABASE_URL` was reachable with preflight `{products:100, models:1,
  offers:101, assessments:280, queries:0}`. Keep the 1-row SELECT habit: a stale
  credential and a dead branch both raise `28P01`, and this branch has been re-minted
  repeatedly — any host named in a doc, including these notes, is historical.
- **All three guarded harnesses green after the change.**
  `test-orchestrator-full-run.js` 28 pass / 0 fail (the 28 is a live pin — report a new
  number, do not edit the assertion to match). `measure-orchestrator.js` Decision-23-O1
  criteria 1+2 MET for GAMING and OFFICE, re-verified at the LOWERED budgets.
- **The measured effect, and the caveat that is easy to skip.** Cheapest-per-role sum
  **7426 -> 4477 MAD**; retained per-role minima CPU 2699 -> 899, GPU 9000 -> 3200,
  SSD_BOOT 899 -> 599, PSU 999 -> 599, CASE 949 -> 849, CPU_COOLER 699 -> 350. Harness
  budgets **lowered** GAMING 20000 -> 10000 and OFFICE 12000 -> 10000 MAD. BUT the floor
  is a lower bound, not a build: the cheapest build that actually assembles is **7677 MAD**,
  so 4500-7000 MAD still returns 0 builds *while `within_budget` is `true`*. That is the
  diagnostic working — the emptiness there is pairwise incompatibility, not budget — but it
  means the floor alone can never promise a build, and it is why **OG-04 is still open**.
- **Non-vacuity was proven, not asserted.** Recomputing the PRE-Decision-27 floor (plain
  score top-K, no reservation) on the same catalog and the same Stage 1 carrier gave 7426
  MAD against the new 4477 MAD. A gate never shown to fail is not evidence; here the
  "before" is measured by the same code path that measures the "after".
- **A budget probe must not wrap its own transaction.** Insert the throwaway
  `recommendation_query`, call `runRecommendationSnapshot`, delete the row — and take
  `getWriteTestDbUrl()` as a config OBJECT (`{ connectionString,
  connectionTimeoutMillis }`), not as a bare string; passing the object straight to
  `new Client({ connectionString })` fails deep inside pg-connection-string with the
  unhelpful `str.charAt is not a function`. Mirror `measure-orchestrator.js` exactly:
  budget as a STRING, `'MAD'` inline in the SQL, `RETURNING id`.
- **The harness budgets are re-derivable now, which is the actual deliverable.** They were
  RAISED (not lowered) on 2026-10-02 to hide OG-26, and that is the pattern to avoid: a
  raised budget converts a data defect into a silent one. Re-measure instead.
- **`spyOn` records the raw return value, so an async collaborator must be awaited** in the
  assertion — `spy.calls[0].result` on an async loader is the Promise, and reading a field
  off it yields `undefined` with no warning. Also: the `budget_floor` is the cheapest-
  per-role sum, deliberately NOT the price of an assembled build; asserting the build price
  against it conflates the two.

## 2026-10-04 - OG-07/OG-08 research complete, seed 005 authored (UNAPPLIED)

- **Seed `005_gpu_dimensions_psu_connectors.sql` is AUTHORED but NOT APPLIED.**
  Branch-first apply, resolver measurement (Rule 9 GP5060x10-case PASS flip,
  Rule 11 Antec pcie UNKNOWN->PASS and 12vhpwr reason upgrade) and shared
  apply are outstanding; `docs/OPEN_GAPS.md` OG-07/OG-08 and `CONTEXT.md` all
  say UNAPPLIED so nothing can be cited as closed. Live state unchanged.
- **Method that worked:** vendor-neutral aggregators with full model tables
  beat vendor pages (gigabyte.com/msi.com 403, pny.com slug roulette).
  `gpus.se/gpus/<family>/` carries Slot/Langd/Hojd/Bredd for EVERY model and
  settled 5 of 7 GPU rows; LDLC (Length/Width/Thickness + Slot) corroborated
  the GB 5060 cluster; Scan UK carried manufacturer code + GTIN for the MSI
  VENTUS 2X; ultrapc.ma corroborated the catalog's exact retail names.
- **D1 rule to remember (seed 005 header):** per-column value determinacy -
  fill width_slots only when EVERY brand+chipset model within stored length
  +/-2 mm shares the same thickness; height_mm keeps 003 D4's full-identity
  rule (and is engine-unread anyway). One seedable row (GB5060 -> 2.00) fell
  out of seven researched.
- **Honest recording:** a mid-session "PNY 5060 Dual Fan OC = 245mm exact
  match" claim was unsourced and was retracted the same session (no PNY
  5060 publishes at 245); one in-session antec.com G850 fetch (EPS 2 / PCIe
  6 / SATA 8 / 12VHPWR 0) is the SOLE direct source for the Antec counts and
  should be human re-checked before apply (page 404'd on retry); Antec
  modularity (Atom semi, GSK full) is what excludes the 003-D7 confusions
  against the catalog's NON_MODULAR, not the name alone.
- **TXT hygiene:** `database/seeds/005...sql` was byte-verified CRLF-pure
  (208/208, 0 bare LF, ASCII-only) like 003; run-seeds --dry-run detects it;
  TEST branch reachable (products=100) for the pending branch-first apply.

## 2026-10-04 (later) - seed 005 APPLIED after the re-check found BOTH PSU rows wrong

- **The authoring session's own "should be human re-checked before apply"
  note was load-bearing, not ceremony.** Doing that re-check found TWO of the
  file's three data rows wrong. Had it been applied on trust, the shared
  database would now carry a fabricated connector count.
- **REV-1 - the Antec G850 row was wrong on PREMISE and on COUNTS.** The
  first pass excluded Atom (semi) / GSK (full) via the catalog's
  `modularity = NON_MODULAR`, then sourced the remainder to
  `antec.com/product/power/g850-850`. That page 404s (for the original author
  on retry AND for the re-check), and **the plain G850 is itself
  SEMI-MODULAR** per computervillage / distributionhub / pcbstore / ultratech /
  ryans / amazon.in - so NON_MODULAR excluded NONE of the three candidates and
  identified nothing. Counts were wrong too: the pass wrote `pcie_8pin = 6` on
  that 404 page's authority alone, while four independent retailers publish
  **4** x 8(6+2) PCI-E, and 6 matches Antec's HCG GOLD 850W - a DIFFERENT,
  fully-modular unit. The pass most likely transposed the HCG table onto the
  G850. **Lesson: when a disambiguation argument rests on ONE stored field,
  verify that field is actually true before trusting the argument.** A wrong
  Layer-1 value does not just mislead queries, it misdirects RESEARCH - this
  one bad cell caused two wrong passes (003 D7 and 005). Registered **OG-31**.
- **REV-2 - the A750GL eps count was simply wrong (1, not 2).** PCPartPicker
  (part 306-7ZP8B11-CE0), MSI's own spec page and the unboxing sheet all read
  EPS (4+4) x 2. Vendor spec wins per the project source-precedence rule.
  Small blast radius (GPUs never require EPS) but still incorrect.
- **A single 404 is not a source.** Both wrong PSU rows trace to one page that
  could not be re-read. When the sole citation for a value cannot be re-fetched
  by a second reader, treat the value as UNVERIFIED regardless of how
  confident the authoring session was.
- **Applied values (measured, not asserted).** Branch-first on
  TEST_DATABASE_URL, then shared via `npm run seed`. Live: GPU NULL
  width_slots **7 -> 6** (height_mm stays 7), PSU any-NULL-connector **4 -> 2**;
  G850 `eps 2 / pcie 4 / 12vhpwr 0 / sata 8`, A750GL `eps 2`; Connect 850 and
  HYBROK 650 stay NULL. Re-run verified a no-op.
- **D4 effects measured by calling the resolvers directly** (`scripts/tmp-005-measure.js`,
  since deleted) - every prediction held exactly: Rule 9 flips UNKNOWN -> PASS
  for **10 of 10** cases; Rule 11 over 22 GPUs x G850 gives **9 UNKNOWN -> PASS**
  and **13 FAIL -> FAIL** with the reason upgrading
  `GPU_PSU_CONNECTOR_NULL_HIGH_TGP` -> `GPU_PSU_CONNECTOR_UNAVAILABLE`. No
  verdict flips the other way. Worth noting the wrong `pcie 6` would have
  produced the SAME verdict count as the correct `4` - right by luck, not by
  reasoning, which is why the count itself still had to be right.
- **A seed that embeds its own `BEGIN;`/`COMMIT;` cannot be rollback-tested by
  wrapping it in an outer transaction.** The inner COMMIT ends the outer one,
  so the caller's `ROLLBACK` is a no-op and the write COMMITS. My first
  "rollback validation" reported success while actually persisting. If you need
  a true rollback rehearsal, strip the file's own BEGIN/COMMIT before sending
  it, or validate against a throwaway branch and reset the branch. The branch
  made this harmless here; against the shared DB it would not have been.
- **`gap-register-shape` caught a real duplicate-ID collision.** The other
  agent had registered **OG-30** (the offer-freshness cliff - the same finding
  reported independently) while this session was mid-flight, and my new row
  reused the id. The gate failed with `[DUPLICATE_ID]`, which is exactly the
  class of silent merge damage it was built for. Renumbered to **OG-31**.
  **Lesson: re-read the register immediately before adding a row, and let the
  gate arbitrate the id.**
- **OG-30 is the only BLOCKING gap** (offer freshness: all 101 `store_offer`
  rows expire by 2026-10-25 against Stage 1's 30-day window). It gates any API
  launch. OG-07 / OG-08 both stay OPEN with irreducibly-unresolvable residue
  (6 GPU identities, 2 PSUs with no citable connector data).

## 2026-10-06 — Node 22 vs 24: the unterminated full-run test was red in CI, not locally

`npm run test:unit` reported 907 pass / 0 fail on Node 24.21.0 but **902 pass / 1 fail / 4 cancelled**
(exit 1) on Node 22.23.3 — the version both CI jobs pin. `src/recommendation/orchestrator/full-run.test.js`
was missing the closing `});` on the "zero builds still flow through rank, select, and commit" test,
so the four tests written after it were registered as its subtests. Node 22 finalizes the parent first
and cancels them (`failureType: 'cancelledByParent'`); Node 24 waits for them, so the defect was
invisible locally. Fixed in `e26a5fd` with no assertion changed. Reproduce the CI leg with
`npx -y node@22 --test "src/**/*.test.js"`. A cancelled test is reported on the `# cancelled` line
and is NOT counted as `fail`, so a failures-only grep misses it. Guard proposed but deliberately not
implemented: `engines >= 22` + `.nvmrc`, a Node 22/24 CI matrix, and a `verify-docs` check that
flags a `test()` registered inside another test callback.

## 2026-10-07 — CI red on a clean Linux checkout: the generated-file gates compared raw bytes

`unit-and-docs` (GitHub Actions, ubuntu) failed `node scripts/gen-decision-index.js --check` with
"docs/DECISION_INDEX.md is STALE" while the same command passed on the Windows checkout. Cause: the
repository stores the index as LF (its blob has zero CR bytes), the generator WRITES CRLF
(`out.join('\r\n')`), and the `--check` branch compared the committed file to a fresh generation
raw. A Linux checkout (`core.autocrlf` unset/false — i.e. GitHub Actions) materializes the blob as
LF, so the two differed on EVERY line ending though not on a byte of content. `8ffeee4` had made
only the *parse* of `RECOMMENDATION_ENGINE_DECISIONS.md` line-ending tolerant, never the
*comparison*. Reproduce exactly:
`git -c core.autocrlf=false clone --depth 1 <repo> /tmp/x && cd /tmp/x && node scripts/gen-decision-index.js --check`
(exit 1). Running `node scripts/gen-decision-index.js` first and re-running the check exits 0 — a
gate that its own generation "fixes" is a materialization artifact, not drift.

Fix: `scripts/lib/generated-doc-check.js` normalizes BOTH sides before comparing (CRLF→LF, a
leading BOM stripped, `Generated <date>` / `as of <date>` neutralized) and prints a
unified-diff-style report of the first differing lines on failure, so CI logs show why. Both
`gen-decision-index.js --check` and `gen-schema-reference.js --check` use it, so the two gates
cannot drift apart again; the files stay CRLF on disk (writers unchanged). `verify-docs.js` needed
no change — its `schema-digest` check parses the digest out of the line (ending-agnostic) and its
`decision-index-fresh` check shells out to `gen-decision-index --check`. Pinned by
`node --test scripts/lib/generated-doc-check.test.js` (LF vs CRLF in both directions, BOM,
date-only, real drift still failing, and an end-to-end `--check` in a temp repo layout).

Two traps: (1) the first pass at the fix normalized only the committed side and dropped the date
normalization from it, so `--check` then failed on the `Generated <date>` line every day — a false
STALE swapped for another. Apply the SAME normalization to BOTH sides. (2) The generated index's
`(N lines)` footer is a parse-derived value; it is stable across CRLF/LF source materialization
because the parse normalizes first, and the new test asserts that instead of assuming it.

## 2026-10-15 — `TEST_DATABASE_URL` `28P01` was a STALE HOST, not a dead branch; migration 020 then applied and replayed green

`TEST_DATABASE_URL` had been returning `password authentication failed for user 'neondb_owner'`
(`28P01`) since at least 2026-10-14 — the exact error a dead or re-created branch produces — so
`test:api:db`, `verify:pi1` and every other guarded script read as "the branch is gone". It was not
gone. **The Neon connector answers this question in three calls, without a credential:**
`list_projects` (project `morocco-pc`, `gentle-fog-04615130`), `list_branches --include-deleted`
(both `production` and `test` present and `ready`, nothing deleted), then `list_branch_computes`
per branch, which returns each branch's CURRENT host. The `.env` value for `DATABASE_URL` matched
production's endpoint exactly; the `TEST_DATABASE_URL` host matched NO endpoint, because the `test`
branch had been re-created after 2026-10-02 and **a re-creation mints a NEW endpoint**.

**The repair is host-only, and that is the lesson.** A Neon role password belongs to the ROLE, not
to the endpoint, so re-pointing `TEST_DATABASE_URL` at the branch's current host — password
untouched, value never printed or echoed — connected on the FIRST attempt. Do not rotate the
credential and do not re-create the branch for a stale endpoint. Confirm the swap with the
prescribed 1-row SELECT through `resolveTestDbUrl`, which is also what proves the two hosts differ
after pooler normalization — the thing that tells a real fix apart from two hosts pointing at the
same database.

**A re-created branch resets its ledger to its parent's, so "019 is applied on the branch" prose
goes stale silently.** The repaired branch sat at ledger 18 with 0 of the 8 new columns, i.e. 019
AND 020 were both pending, although the docs recorded "TEST ledger = 19". After ANY branch
re-creation, re-apply the tail (`node scripts/run-migrations.js --test-db`) before trusting or
citing branch state — and expect the branch's DATA to be the parent snapshot as of the
re-creation, not the old branch's.

Measured 2026-10-15 after the repair, each on its own exit status: `--test-db --dry-run` listed
`019` then `020` IN ORDER; `--test-db` wrote both (ledger 18 -> 20); `--check` reported no pending;
all 8 columns present and nullable; 020's backfill over 100 real products = 100 slugs / 100
distinct / 100 display_names / 0 still `Seed `-prefixed / 0 format violations / 0 suffixes, with
products and offers unchanged (no row created or destroyed); `verify:replay --test-db
--reference=test` = **20 files, 0 drift** (columns 370/370, checks 79/79, fks 60/60, indexes
100/100 — the +5 columns, +1 check and +1 index over the 019-era 365/78/60/99 are exactly 020's
additions); `scripts/test-orchestrator-full-run.js` = **36 pass / 0 fail**, pass-facts read-back
included; `npm run test:api:db` = **1 passed / 0 failed**, residue 0.

## 2026-10-15 — Platform P0 Sprint 5: 019 + 020 applied to the SHARED database from a restore point, and what the guard cannot check

**A restore point had to be CREATED first, and that is the lesson.** No backup branch existed - the project
held only `production` and `test` - so the apply's precondition was unmet even though the request said "the
restore point I provide". `br-damp-grass-axyri6yl` was created from `production` at LSN `0/4C9C840` with
`create_branch(parent_id=production, no_compute=true)`: copy-on-write, no compute to pay for, `ready` in
seconds, and its id is what `--restore-point` then carried. **`run-migrations.js` cannot verify that id** -
the guard is the regex `^[A-Za-z0-9_-]{8,}$` and nothing else - so a plausible-looking string passes exactly
as well as a real branch. The discipline is the whole control, which is why an invented id must never be
used to get past it.

**Verified after the apply, each on its own exit status.** Shared ledger 18 -> 20, one transaction per file,
no pending migrations on either database. All 8 new columns present and nullable. The shared catalog: 104
products, 104 `display_name`s, **104 distinct slugs, 0 NULL, 0 format violations** - the greedy generator
needed no suffixing, exactly as the pre-flight predicted - with `chk_product_slug_format` and `uq_product_slug`
present. `verify:replay` replayed 20 files into a genuinely empty database at **0 drift** (370/370 columns,
79/79 checks, 60/60 fks, 100/100 indexes). `gen:schema` rewrote both generated docs and `verify-docs --live`
matched the new digest, which also cleared the long-standing `gen-schema-reference --check` exit 1 that had
been firing on `DATA_STATE.md` alone. `check-deferred-rules` 0 violations; `check-offer-freshness
--fail-days=14` PASS; `verify:pi1` PASS (0 of 25 drifted in both use cases, cleanup verified); the golden
harness 56 PASS / 22 EXPECTED-RED / 3 UNKNOWN, exit 0; `test:scripts` 212/0 (it validates the new
`migration-applies.jsonl` lines), `test:unit` 1149/0, `test:api` 45/0, `test:api:db` 1/0.

**The read path was proven ON SHARED, read-only, by executing the repository's own statements.**
`SELECT_QUERY_SQL` and `SELECT_BUILDS_SQL` with a random uuid: 0 rows, no error, where they previously raised
`42703`. That is the direct proof the API can now answer against shared. It deliberately stops short of a
POST: a write test against shared is prohibited, and a failed POST would leave an unmarked
`recommendation_query` row that blocks the golden harness preflight.

**Two honest gaps, recorded not buried.** (1) The `morocco_pc_api` role does not exist on shared, so Decision
46 item 7's column-scoped GRANTs remain unapplied; the script is ready in `docs/API.md` Production mode. (2)
The plan's golden leg "at the v1 pin and at `launch-v2@1.1.0`" cannot run on this instance: the only ACTIVE
scoring model is `seed-minimal-v1@1.0.0` (the `launch-v2` models are not in this branch's data after its
2026-10-15 re-creation reset it to the parent), and `--model=launch-v2@1.1.0` fails closed naming the active
model - correct behaviour, not a defect.

## 2026-10-15 — P3 Sprint 1 (first pass): the recurring job's ref choice, and the nightly gate is red by construction

**`gh` is not installed on this box**, so dispatching `recurring-gates` is genuinely owner-side: the plan marks
the dispatch OWNER-gated, and that is not a formality. Owner path: GitHub -> Actions -> `ci` -> "Run workflow"
-> choose ref `agent/platforms` (NOT the default branch; see below) -> Run.

**Local pre-flight of the three job steps, with the exact CI arguments** (all green today on the unchanged
tree): `check-offer-freshness --fail-days=14` PASS (first VERIFIED expiry 18.7 days out; 101 SEED offers
never counted as verified-fresh); `verify-migrations-replay --test-db` 0 drift (20 files into an empty
database: columns 370/370, checks 79/79, fks 60/60, indexes 100/100); `test:api:db` 1 pass / 0 fail with
residue 0. What CANNOT be checked from a checkout: that the two repository secrets exist and are correct,
and that the Neon instance accepts a GitHub runner connection - a failed run is expected to be one of those
two, not a code defect.

**The ref choice is the finding, and it corrects the plan.** The first draft of `docs/ROADMAP.md` said the
default branch lacks the API and these CI steps. Measured against `origin/master` (`c8c16b9`): it HAS
`apps/api`, `apps/api/test/db/recommendations.db.test.js`, the `test:api:db` step and the whole
`recurring-gates` job. The real reason to dispatch on this branch is different: **master's migration tail
ends at `018` while the replay's default reference (`DATABASE_URL`) stands at `020`**, and
`verify-migrations-replay.js --test-db` diffs a fresh replay against that reference. So a default-branch
dispatch fails the replay step with drift that is an ARTIFACT of this branch being unmerged - a false red,
which is worse than no run because it teaches the team to ignore the gate. **Corollary: the nightly
`schedule` runs only from the default branch, so the recurring gate is red BY CONSTRUCTION at the replay step
until this branch merges.** Making the nightly meaningful is therefore part of the merge, not a separate
task. The plan text was corrected and committed with this note.

**Gotcha that produced a silent wrong answer first (worth remembering).** `git show origin/master:path` is
mangled by Git Bash's MSYS argument conversion into `origin\master;path`, and because it failed, a `grep -c`
on empty input printed `0` and read like a real "absent" result - it very nearly confirmed the false premise.
Use `export MSYS_NO_PATHCONV=1` or name the commit SHA (`git show c8c16b9:path`), and never read a `grep -c`
result without checking the command's own exit status.

**Still owed in this sprint:** the owner dispatch and its per-step conclusion (Step 2-3), any fix if a step
fails (Step 4), and the "UNVERIFIED in CI" wording updates (Step 5) - which stay as they are until the run is
actually green.

## 2026-10-15 - P2 Sprint 1: the API use-case vocabulary comes from the model (OG-38)

**The measurement that reframed the task.** Before touching anything, the TEST
branch held ONE `scoring_model` row: `seed-minimal-v1 1.0.0`, active. There was no
`launch-v2` row at all - although OG-43, OG-44, OG-49 and CONTEXT.md (7f) all
describe the branch as the place where `launch-v2` IS active, and OG-44 calls the
seed-014/015/016 quotas "TEST branch only". So seed 013's effect had been LOST, not
merely never applied: a branch is a parent snapshot, and a reset restores the parent
state. Seed 013 was re-applied this session and confirmed idempotent by a real
second apply (row set and flags byte-identical).

**Applying a seed to the branch, the way that works.** `run-seeds.js` ignores
`--test-db` and has no routing, so it would have written to the SHARED database.
The working pattern: `getWriteTestDbUrl()` (a pg CONFIG OBJECT, never a URL string),
`SET search_path = public` first (a client's default is `pg_temp`), then the file
WHOLE via `client.query(rawText)` - never `split(';')`. Seed 013 is DML-only with no
BEGIN/COMMIT, so this is safe and re-runnable.

**Its measured consequence is the seed header's own warning.** With `launch-v2`
active, `seed-minimal-v1` is INACTIVE, so comparison harnesses on the DEFAULT pin
now fail closed on the branch: `resolvePinnedModel(branch,
`seed-minimal-v1@1.0.0`` returns "exists but is NOT ACTIVE ... Active:
launch-v2@1.0.0", while `launch-v2@1.0.0` resolves. That is the pin SELECTOR doing
its job - run those harnesses on the branch with `--model=launch-v2@1.0.0` (or
`SCORING_MODEL_PIN`). `DEFAULT_MODEL_PIN` was deliberately NOT changed: the SHARED
database still runs v1, so moving the default would break the shared runs to fix a
branch-only state.

**One boundary rule decided the shape of the change.** `import-boundary.test.js`
asserts that the engine is reachable from exactly ONE file under `apps/api/src`
(`engine.js`), and that `engine.js` requires an EXACT list of stage barrels. So
"call `listUseCases` from `meta.js`" is not implementable as written: the derivation
became `engine.js`'s `useCaseVocabulary(configuration)` (NULL - UNKNOWN, never an
empty list - when the configuration declares neither key), and `meta.js` was
narrowed to take the VALUES. The exact-barrel pin went 2 -> 3 on purpose; that pin
exists to make a reviewer notice.

**A latent defect the swap closed.** The old `meta.js` returned an empty list for a
configuration with no usable key, and the route only 503'd when the MODEL was
missing - so a model with an unusable configuration was served as **200 with an
empty `use_cases` array**, the exact "form nobody can submit" its own header says
must never happen. Both verbs now answer 503 on an UNKNOWN vocabulary, on the same
body, so a client has one state to handle.

**jsonb does not preserve key order.** The served order on the branch is GAMING,
OFFICE, WORKSTATION - not the seed's declaration order - because `jsonb` stores
keys in its own canonical order (length, then bytes) and `listUseCases` returns
`Object.keys` of the parsed value. A test must therefore compare the SET: the DB
suite sorts before comparing. Do not "fix" the order by reordering the seed.

**Verified (2026-10-15).** `npm run test:api` 49 pass / 0 fail (was 44).
`npm run test:api:db` 1 pass / 0 fail with `launch-v2` active, residue 0. Through
the real API on the branch: `GET /v1/meta/options` -> 200 GAMING / OFFICE
("Bureautique") / WORKSTATION; `POST` OFFICE@20000 -> 201 with one build;
`POST` STREAMING -> 422 naming the declared vocabulary, writing zero rows.

## 2026-10-15 — `measure-api-pass-phases.js` pins its scoring model, and the pin exposed an 18-statement difference that was invisible

It was the last comparison harness still measuring "whichever model the target
database has ACTIVE". Every other one pins a `name@version` (`scripts/lib/model-pin.js`),
and this one now does too: `--model=<name@version>`, else `SCORING_MODEL_PIN`, else
`seed-minimal-v1@1.0.0`, resolved through `resolvePinnedModel` and reported as
`scoring_model: { pin, requested, id }`. That is not cosmetic — the engine loads its
model from `recommendation_query.scoring_model_id` (Decision 11), so the pin decides
which model the pass actually runs, and a pin that matches nothing, is ambiguous, or
is INACTIVE fails closed before a single row is written.

The selector stayed a SEAM (`modelSelector.select`, still labelled `api.model_select`),
so the phase table keeps its shape: one statement under the same label, only the WHERE
clause changed — measured 1 statement / 137 ms on the pinned run, same as the baseline.

**What the pin immediately exposed.** The two databases disagree about which model is
active (shared `seed-minimal-v1@1.0.0`; TEST branch `launch-v2@1.0.0`, with
`seed-minimal-v1` present but inactive), and the recorded 2026-10-07 baseline predates
`launch-v2` entirely. Live on the branch: the default pin refuses (exit 1, "exists but is
NOT ACTIVE ... Active: launch-v2@1.0.0", zero rows in all six Layer 4 tables afterwards),
an explicit `--model=seed-minimal-v1@1.0.0` refuses identically, and
`--model=launch-v2@1.0.0` runs green with residue 0. The pinned run reports 57 statements
in a 9 588 ms wall, `engine.commit` at 19 statements / 2 607 ms — against the v1-era
baseline of 75 / 12 114 / 37 / 4 906. **Read that as "the model and the code both
changed", never as a speed-up**: the two runs are pinned differently and taken two
releases apart. The point of the pin is that the model difference can no longer hide
inside the number.

P1 Sprint 2 Step 1 asked for exactly this measurement, and its expected figure (37
statements, ~4.9 s) is now known to be a `seed-minimal-v1` figure that cannot be
re-measured on the TEST branch at all, because that model is inactive there and a pin
never activates one. The plan records the correction per pin instead of a single number.

DB-free contract: `scripts/lib/measure-phases-cli.test.js` (9 tests) pins the flag forms,
the precedence, the early refusal of a malformed or repeated pin, and that `require()`
never starts a pass — the script exports `parseArgs` behind a `require.main === module`
guard for that. Fail-first: 4 of those 9 passed before the implementation (they describe
behaviour that already existed) and 5 failed on `unknown argument: --model=...`.
Verified: `npm run test:scripts` 236 pass / 0 fail (227 before), the Node 22 leg 236/236
with `# cancelled 0`.

## 2026-10-15 — the shared-apply audit log's `target` NAMES the database (P1 Sprint 1 follow-up)

Every audit line carried `target: "shared"`, and that value was not a name but an INFERENCE from the
flag: the runner reads whichever URL `DATABASE_URL` holds, so an apply against the P1 EU project would
have appended lines claiming `shared` while `APPLY_LOG_TARGETS = ['shared','test']` refused anything
else. The `--note` flag was the workaround — it made the target's job the note's prose.

The field now names the database:

- `applyLogTarget(connectionString)` (`scripts/lib/migrations.js`) returns `db:<12 hex>` — the first 12
  hex characters of `sha256("<normalized host>/<database>")` — via `normalizeTarget`
  (`scripts/lib/db-url.js`), which reuses `normalizeHost`'s `-pooler` strip and `splitHost`'s database
  read and deliberately hands out neither the parsed URL nor its `.href` (both carry the password).
- `formatApplyLogLine` REFUSES every other shape, so an inferred role name cannot come back through a
  write; `LEGACY_APPLY_LOG_TARGETS` keeps the four pre-existing lines readable. The log is append-only
  and those lines are history — never rewrite them.
- The runner prints `AUDIT TARGET: db:…` right after it connects, in every shared-target mode and
  BEFORE the restore-point guard, so a refused apply still names its target. `--test-db` prints none
  (it writes no audit line). It is NOT dry-run-only: the state a reviewer is in when checking an
  existing line is the one with nothing pending, where a dry-run-only print never ran.
- Pooled and direct hosts of one endpoint give ONE value; two databases on one endpoint (the replay
  scratch database and the branch database) give two. Measured 2026-10-15: shared
  `db:54ff6ea3f6e6`, TEST branch `db:798b3aa04976`, each invariant across its pooled/direct pair.
- Disclosure, recorded rather than hidden: 48 bits of a hash whose input is a hostname is not
  reversible in general, but someone holding a candidate hostname can CONFIRM a match. The input is not
  a secret (hosts appear in connection errors and in the docs) and no URL, host or credential is
  persisted — the field whitelist still refuses one.

Verified: `npm run test:scripts` 227 pass / 0 fail (218 before; 9 new), the Node 22 leg 227/227 with
`# cancelled 0` (CI pins 22 where an accidentally nested test is silently CANCELLED, not failed),
`node scripts/run-migrations.js --check` against shared exits 0 and prints `AUDIT TARGET:`,
`--check --test-db` prints none, `verify:docs --offline` OK. Not proven: no apply has happened against
a database that is not shared, so the EU leg of P1 Sprint 1 Step 5 stays owner-gated, and no real line
has yet been written with a digest target — the TEST branch is a snapshot whose ledger stands at 020,
so nothing is ever pending on it.

## 2026-10-17 — the offer-freshness gate now sees non-seed offers of ANY class (Platform P3 Sprint 5)

The gate classified in SQL with one predicate — `ingestion_record_id IS NULL` is SEED, else VERIFIED — and
decided PASS/FAIL in the same query, so a non-seed offer whose recorded provenance is not `VERIFIED` had no
class of its own: it rode the seed informational line and could age out unseen (OG-52’s P4 clause).

What landed, DB-free except the one read-only proof:

- `scripts/lib/offer-freshness.js` — the pure half. `classifyOffer(row)` -> `SEED | VERIFIED | UNVERIFIED |
  NON_SEED_UNVERIFIED`; `evaluateFreshness(rows, { failDays, asOf })` -> `{ failing, warnings, firstExpiry,
  seedFirstExpiry, counts }`. `asOf` is REQUIRED, so it reads no clock and the same rows always give the same
  verdict; `failing`/`warnings` are sorted by id (code-unit, never `localeCompare`).
- `scripts/lib/offer-freshness.test.js` — 10 tests in `test:scripts` covering the plan’s scenarios 5.1-5.6.
- `scripts/check-offer-freshness.js` now reads ROWS and delegates; its printed output and exit contract are
  unchanged.

Age basis differs by class, deliberately: a SEED row is measured from `last_checked_at` (the Stage 1 column,
and the one seed 006 re-stamps), so the gate’s own historical numbers reproduce exactly; an INGESTED row is
measured from `fetched_at`, the real fetch, because `last_checked_at` is maintenance state a re-stamp can move
with no fetch having happened. A non-seed row with NULL `fetched_at` has no computable age: it is REPORTED
(`UNKNOWN_AGE`) and never counted fresh.

Schema note the plan got wrong, corrected here: `store_offer` has NO `offer_class` column. That vocabulary
lives on `build_component` (migration 018), a SNAPSHOT of a chosen offer, while the plan listed `offer_class`
among `store_offer`’s consumed fields. So every LIVE non-seed row classifies `NON_SEED_UNVERIFIED` — which is
exactly the class the old gate could not separate, and which now fails on age like any other non-seed row. The
two explicit classes (`VERIFIED` / `UNVERIFIED`) light up the moment a class is recorded, with no code change.

Verified 2026-10-17:

- `npm run test:scripts` 259 pass / 0 fail (249 before; 10 new).
- `node scripts/check-offer-freshness.js --fail-days=14` — read-only, PASS: 101 offers, 101 seed, 0 expired,
  first SEED expiry 2026-11-03 (17.2 days). The whole output diffed against the pre-change gate at HEAD on the
  same rows is IDENTICAL except the dotenv tip text and the pg warning’s PID, so the change is inert on today’s
  data — which is the point.
- Both directions on fixtures, not just the happy one: a stale non-seed row of EITHER non-verified class FAILS
  (`EXPIRED`), a fresh non-seed row passes, a NULL-`fetched_at` non-seed row WARNs, and a 400-day-old seed row
  stays informational (`seedExpired 1`, `failing 0`).

Not proven / limits: there are no live non-seed offers on either database (all 101 are seed rows), so the
non-seed branch rests on the fixtures plus the pure helper until a real ingestion lands — which is P4’s
retailer, not this sprint. No migration, no seed, no write.

## 2026-10-17 — the production role can only be dropped after a REVOKE sweep (P3 Sprint 2 Steps 1–4)

`node scripts/rehearse-api-role.js` creates `morocco_pc_api` on the TEST branch, drives the API's
whole POST write path AS that role, asserts all 20 privilege answers against a hard-coded fixture,
proves a row-wide UPDATE is denied, then removes the role and the rows. Green twice in a row with
identical hard assertions (20/20 answers, 0 × `42501` across 61 statements, 25 builds, residue back
to 0/0/0/0/0/0, role gone) — full record in `docs/API.md` § Production mode.

**Tearing the role down is the part that does NOT work the obvious way.** Measured, in this order:

- `DROP ROLE morocco_pc_api` → **`2BP01`** `role "..." cannot be dropped because some objects
  depend on it`, with a DETAIL line naming every granted object (one table per line, plus
  "privileges for schema public"). The dependencies ARE the grants: `pg_shdepend` held **44** rows
  with `deptype = 'a'` for this role.
- `DROP OWNED BY morocco_pc_api` → **`42501`** `permission denied to drop objects`. `DROP OWNED`
  (like `REASSIGN OWNED`) requires MEMBERSHIP in the named role, and the owner is not a member of a
  role it has just created — so this route is not available here at all.
- `ALTER DEFAULT PRIVILEGES … REVOKE` alone is not enough either: the table and schema ACLs still
  reference the role. The order that works is `REVOKE ALL ON ALL TABLES IN SCHEMA public` →
  `REVOKE ALL ON ALL SEQUENCES IN SCHEMA public` → `REVOKE ALL ON SCHEMA public` →
  `ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES` → `DROP ROLE`. Measured:
  `pg_shdepend` **44 → 0**, then the drop succeeds. `buildTeardownStatements()` in the rehearsal owns
  that order and a unit test pins that the sweep contains no `DROP ROLE` inside it.

**A role is a CLUSTER-scoped object, so a branch guard only guards the CONNECTION.** Neon roles are
project-wide: the role created on the TEST endpoint was also visible from the shared endpoint while
it existed (verified absent from BOTH after the run). Two consequences, both implemented: the
rehearsal REFUSES to start when the role already exists — a `DROP ROLE IF EXISTS` first would
silently destroy a role someone else created, grants and all — and it asserts the role's absence
after its own teardown rather than trusting `DROP ROLE`'s exit code.

**Two smaller traps from the same session.**

- `CREATE ROLE` needs `rolcreaterole`. Measured on the branch: `neondb_owner` is `rolsuper` f,
  `rolcreatedb` t, **`rolcreaterole` t**, so a rehearsal is possible there — but that is a separate
  attribute from `rolcreatedb`, which is the one the replay harness documents (AGENTS.md §7 item 8).
- dotenv 17 prints a tip banner to **STDOUT**, so any harness that prints a JSON report emits banner
  lines first and one of them contains braces. `JSON.parse(text.slice(text.indexOf('{')))` therefore
  lands inside the banner and throws `Expected property name`. Locate the report by its own first
  line being exactly `{`, or strip the leading banner lines.

## 2026-10-17 — fastify@5.12 DISABLES a numeric `trustProxy`, so "one hop" is not a config (P2 Sprint 2)

The plan (P2 Sprint 2) was written as "set `trustProxy` to the hop count (1 on Fly.io and
Render)". Measured against the installed `fastify@5.12.5`, a numeric hop count does NOTHING:
`node_modules/fastify/lib/request.js` `getTrustProxyFn` returns `function () { return false }` for
`typeof tp === 'number'`, with the comment "Hop-count-only trust cannot validate the immediate
peer. Fail closed so direct clients cannot spoof X-Forwarded-* values by supplying enough
hops." Its `Server.md` says the same and directs you to an IP/CIDR list, an array, or a custom
function that validates the proxy address.

Measured with `fastify.inject` (socket `127.0.0.1`), one `X-Forwarded-For: 203.0.113.9` and a
two-entry chain `192.0.2.55, 203.0.113.9`:

| `trustProxy` | single header | chained header |
|---|---|---|
| `false` | `127.0.0.1` | `127.0.0.1` (ignored) |
| `1` (number) | `127.0.0.1` | `127.0.0.1` (fail-closed) |
| `'127.0.0.1'` | `203.0.113.9` | `203.0.113.9` (prefix ignored) |
| `true` | `203.0.113.9` | `192.0.2.55` — the CLIENT-WRITTEN prefix wins |

Consequences, all implemented:

- `TRUST_PROXY` is a trusted-PROXY ADDRESS list (an address, a CIDR, or proxy-addr's
  `loopback` / `linklocal` / `uniquelocal`), comma-separated, default `false`.
  `parseTrustProxy` in `apps/api/src/app.js` is the single owner, and `buildApp` reads
  `env.TRUST_PROXY` exactly as it reads `ALLOWED_ORIGINS`, so `server.js` is unchanged.
- A hop count and `true` are REFUSED at startup with a message naming the supported form. A
  silent no-op is the worst outcome for a rate-limit key, and `true` is worse still: the table
  above shows a client choosing its own bucket. A `/0` prefix is refused too — it is `true` in
  CIDR spelling, and review caught that accepting it would have reopened the same bypass.
- Naming the proxy is also the only shape that satisfies the sprint's anti-spoofing requirement:
  with the peer trusted, Fastify stops at the first untrusted hop, so the client is the address
  the proxy appended.

Tests: `npm run test:api` **89 pass / 0 fail** (75 before; 3 bucket tests in
`rate-limit.test.js`, 11 config tests in `trust-proxy.test.js`, which replaced the plan's
non-existent `app.test.js`). The default is proven inert (two forwarded addresses share one
30/min bucket) and a spoofed prefix is proven unable to mint one.

Still open: Step 4 (measure the same behaviour on the deployed origin) needs P1's host. The
concrete value is a per-host fact — `127.0.0.1` for a same-host reverse proxy, the proxy's CIDR
for a private-network one — and none is recorded here because no host is chosen and this repo
holds no provider evidence. Pin it from the deploy's own `request.ip` evidence; do not copy a
range from memory. The contract is recorded as **Decision 49**.

## 2026-10-23 — V1's DB-side input is now measured (round-trip band, not a POST headline)

V1 promises "a recommendation POST completes in under 3 s", and it remains unmeasured for exactly
the reason the plan says: no deployed origin exists. What changed this pass is the input to that
promise: a read-only probe of the per-round-trip latency to Neon on the GitHub Actions runner that
the nightly gate runs on. `node scripts/measure-db-roundtrip.js` was added at commit [`644804d`](https://github.com/ibrahim-lahribli/morocco-pc/actions/runs/39936779287) and dispatched on `master` by workflow_dispatch run [39936779287](https://github.com/ibrahim-lahribli/morocco-pc/actions/runs/39936779287); the step ran and exited 0. The probe reports the band one pass pays (`statements x RTT`, 49 statements by default — the count `measure-api-pass-phases.js` reported for one GAMING pass at `launch-v2@1.0.0` on 2026-10-23), beside what a colocated origin would pay at 2 ms/statement.

**What was measured, verbatim from the runner:**

- `DATABASE_URL`: min 55.3, median 55.6, p95 55.9, max 62.3, band 2 724 ms.
- `TEST_DATABASE_URL`: min 56.6, median 56.8, p95 57.1, max 57.6, band 2 783 ms.

Both databases land in a tight 55–57 ms band on the runner; the same probe on this machine lands at 120–207 ms (median), so the runner is 2–4× closer to Neon than the dev box is. The comparison to 2 ms/statement is what a colocated origin would pay — roughly 98 ms for the same 49 statements — and is the figure the co-location target is measured against, not the runner's current number.

**What it does and does not claim.** It claims a floor: at 56 ms per round trip, **2.7 s of a 3 s budget is spent on I/O alone** before the engine does any work, leaving ~200–280 ms for the engine, the API hop, serialisation and the client round trip. It does NOT claim a deployed POST meets 3 s: engine time and the client RTT sit on top of the floor, and the 49-statement default is one GAMING pass at one pin — a different scenario or scoring model moves it, and `measure-api-pass-phases.js` prints its own count whenever that question comes up. It does NOT claim the runner is the deployed number: until P1 Sprint 1's Steps 7–9 land, the database lives in aws-us-east-2 (Ohio) and the real target is the co-located EU host, whose own round trip is the figure that decides the target.

So the probe is informational by design — the runner band now gives the nightly a repeatable figure and a week-over-week basis to notice drift, and it converts "we don't know" into "co-location is a requirement, not a nicety". It is not a pass on V1. The equal-form parser is mandatory (`--fail-days=N` lesson carried over), and `--target` takes an env var NAME, never a URL; neither the connection string nor the host appears in its output.

## 2026-10-18 — the commit writes three INSERTs instead of one per row (P1 Sprint 2)

Measured with `node scripts/measure-api-pass-phases.js --budget=20000 --use-case=GAMING --model=launch-v2@1.0.0`
on the TEST branch (the pin is named because `seed-minimal-v1@1.0.0` is INACTIVE there and a pin never
activates a model). One pass: 25 assembled builds, 1 selected build of 8 components, 2 rejections.

| measurement | before | after |
|---|---|---|
| `engine.commit` statements | 19 | **11** |
| `engine.commit` ms | 3 331 | 1 838 |
| whole-pass statements | 57 | 49 |
| whole-pass wall ms | 12 435 | 12 007 |

The 19 were BEGIN, the two Decision 19.2 guards, one candidate + 8 component + 1 result INSERT (one per
row), the Decision 46 floor UPDATE, one provenance UPDATE per rank, the Decision 31 rejection DELETE, 2
rejection INSERTs and COMMIT.

**The sprint's "<= 6 statements" target counts the writers, and that set is now AT MOST 5** — 3 ranked
INSERTs (one each for candidates, components and results) plus the unconditional rejection DELETE and one
rejection INSERT — where the same set issued 13 for the pass measured here (1 + 8 + 1 + the two per-row
rejection INSERTs + the DELETE). That is the set the sprint's own scenarios 2.1 and 2.4 pin (3 INSERTs for a
3-build pass with rows 3 / 22 / 3; DELETE + 1 INSERT for 4 rejections). It is NOT the whole transaction: the
remaining statements are BEGIN, the two guards and COMMIT (4, structural) plus `persist-pass-facts`' floor
UPDATE and one provenance UPDATE per rank, which Decision 46 added after this sprint was written and which is
outside its file list. Batching that writer too would put the whole commit at 12 for a 3-build pass, and is a
separate change.

Row-for-row identity was PROVEN on the branch, not asserted — and the first attempt at it was wrong in a way
worth keeping: with no `asOf`, the transaction clock leaks into `price_checked_at` and (through offer
freshness) into the score, and two runs of the SAME code differed by 0.01 on one build, which reads exactly
like a regression caused by the change under test. With Decision 38's `asOf` pinned, a throwaway probe ran one
real pass through `runRecommendationFullRun` and dumped the persisted rows ordered by rank/role/product with
generated ids excluded (candidates; components with price, provenance and NULLs; results with rank,
strategy_key and explanation; rejection reasons). Two runs of the ORIGINAL writers produced byte-identical
dumps (the control), two runs of the batched writers did too, and all four dumps agree. Cleanup was by
captured id and residue was 0 every time — an unmarked `recommendation_query` row blocks the golden harness
preflight.

Gates, all on the batched code: `npm run test:unit` **1171 pass / 0 fail / 0 cancelled on BOTH Node 24 and
Node 22** (one pre-existing assertion in `full-run.test.js` counted result INSERTs and now counts the rows in
the single batched statement instead); `node scripts/test-orchestrator-commit.js` **51 pass / 0 fail** — the
batched SQL against the real schema, which is what validates the enum casts and the NULL array elements;
`node scripts/test-orchestrator-full-run.js --model=launch-v2@1.0.0` **36 pass / 0 fail**; `npm run verify:pi1
-- --model=launch-v2@1.0.0` **PASS** (0 drifted of 25 builds, GAMING and OFFICE); `npm run eval:scenarios --
--no-baseline --no-volatile --model=launch-v2@1.0.0` **exit 0**, 55 PASS / 23 EXPECTED-RED / 3 UNKNOWN — and
all 81 of its assertion rows are IDENTICAL to a control run on HEAD's writers, so the difference against the
56 / 22 / 3 recorded in `AGENTS.md` is the pre-existing post-Decision-41 drift, not this change.

One environment note: `verify:pi1`, `eval:scenarios` and `test-orchestrator-full-run.js` all default to the
`seed-minimal-v1@1.0.0` pin and therefore REFUSE on the TEST branch until given `--model=launch-v2@1.0.0`
(the pin fails closed and prints the active list). That is the pin behaving as documented, not a defect, but
it means those three gates must be invoked with an explicit pin on this branch.

## 2026-10-18 - the frontend-development write target is its own Neon branch

The owner decided two things this session: the catalogue is **public but unlisted** for the beta
(served to the frontend, unlinked and `noindex` until prices are `VERIFIED` - a product/SEO posture,
not an API gate, since the API has no auth and CORS is not access control), and indicative prices MAY
be displayed behind the API disclaimer and a beta label. That closed **P2 Sprint 3 Step 7** (doc-only:
`docs/API.md`, `docs/ROADMAP.md`, `docs/ROADMAP.md`, `docs/OPEN_GAPS.md` OG-52); the roll-up
now reads 14 DONE / 4 PARTIAL / 3 NOT STARTED.

The same sitting created the frontend write target, because every distinct POST from a frontend leaves an
unmarked `recommendation_query` row and `npm run eval:scenarios` refuses to run while one exists:

- **Branch** `frontend-dev` (`br-proud-frog-ax80h3nv`), created from `test` (`br-odd-breeze-axklg9xd`) in
  project `gentle-fog-04615130` on the same instance. Verified after creation: ledger tail
  `022_recommendation_preset.sql`, `launch-v2@1.0.0` ACTIVE, 100 products, 101 offers, 0 queries.
- **Env file** `.env.frontend-dev` (gitignored, added to `.gitignore`). `TEST_DATABASE_URL` points at the
  new branch, `DATABASE_URL` stays the main branch so `resolveTestDbUrl` passes on distinct hosts,
  `API_ALLOW_SHARED=0`, `PORT=3100`, `ENGINE_VERSION=frontend-dev`,
  `ALLOWED_ORIGINS=http://localhost:5173,http://localhost:3000`.
- **Start** `set -a; . ./.env.frontend-dev; set +a; node apps/api/src/server.js` (the shared `.env` is not
  touched, so no other thread is affected).

**The trap that cost a cleanup: an unquoted `&` in a sourced env file backgrounds the assignment.** The
first file wrote `TEST_DATABASE_URL=postgresql://...?sslmode=require&channel_binding=require` unquoted;
`set -a; . file` therefore backgrounded the assignment in a subshell, left `TEST_DATABASE_URL` UNSET in the
parent, and `dotenv` inside `server.js` fell back to the main branch. Two POSTs landed on the TEST branch
before that was noticed (1 profile, 1 query, 1 candidate, 8 components, 1 result, 2 rejections). They were
deleted inside one transaction in FK order - `build_rejection` -> `recommendation_result` ->
`build_component` (via its candidate) -> `build_candidate` -> `recommendation_query` ->
`recommendation_profile` - and the TEST branch was re-measured at 0/0/0/0/0/0. Note the FK column is
`recommendation_query.recommendation_profile_id`, NOT `profile_id`. The env file now quotes every value.

**Isolation proven, not assumed** (2026-10-18, `launch-v2@1.0.0`, engine `frontend-dev`): a POST answers
**201** in 8.3 s with 1 build / 8 components / 19 694 MAD, a repeat answers **200 `reused: true` with the
same id** in 0.94 s, `GET /v1/recommendations/:id` answers 200 with the persisted disclaimer in 0.29 s, and
`GET /v1/presets?use_case=GAMING&currency=MAD` answers 200 with an EMPTY list and a `catalog_version`
(the route works; the ribbon is ungenerated). After the run: `recommendation_query` = 1 on `frontend-dev`,
**0 on the TEST branch and 0 on shared**, with all six Layer 4 counts 0 on both.

One operational note for monitors: the FIRST `/v1/health` after a cold Neon compute can report
`db: "down"` because the ping timeout is 2 s; a warm retry answers `db: "ok"`.

## 2026-10-18 - the EU co-location target exists, and the parity gate caught a replay drift

Platform P1 Sprint 1 **Steps 4-6 landed** (owner-authorised): the EU Neon project, the full replay
into it, and a parity gate that went DIFF -> MATCH only after a corrective seed existed. Steps 7-9
(hosting account, deploy, re-measure) are untouched, and `flyctl` / `docker` are still not installed
on this box.

- **Project** `morocco-pc-eu` (`lingering-heart-20497074`), region `aws-eu-central-1` (Frankfurt),
  Postgres **18** matching the current project, default branch `main` (`br-sweet-voice-b9fv6xx1`),
  restore point `pre-p1-replay` (`br-delicate-frog-b9d7n793`, no compute). Created through the Neon
  API: `list_regions` is HTTP 404 for this organization key, so the region id was passed explicitly
  and verified from the create response. No URL is recorded in the repository.
- **Credentials** live in a gitignored `.env.eu` (`EU_DATABASE_URL` pooled, the file's only key) - deliberately NOT the shared `.env`, because `run-seeds.js` and the write-capable tests
  read `DATABASE_URL` from there and would otherwise be silently retargeted at a non-dev database.
  Values are single-quoted: the URLs carry `&`, and an unquoted `&` in a sourced file backgrounds the
  assignment (the same trap as `.env.frontend-dev`).
- **Replay**: 22 files MIGRATED, ledger `--check` exit 0, `AUDIT TARGET: db:2d66f26d7ddc` (distinct
  from shared `db:54ff6ea3f6e6` and TEST `db:798b3aa04976`), then every seed file with
  `Seed rows: products=100, offers=101, assessments=280`. The 22 audit lines are appended to the
  tracked `database/migration-applies.jsonl`.

**THE DIFF, and why it mattered.** The parity gate returned `rows:scoring_model` **2 vs 5** with
every other check MATCH. Seeds 014-016 each INSERT a new ACTIVE `launch-v2` version (1.1.0 / 1.2.0 /
1.3.0) and declare themselves "TEST branch only" in their own headers - but `run-seeds.js` has no
branch awareness, so a fresh replay produces FOUR active models. The API resolves its model with
`ORDER BY created_at DESC, id ASC LIMIT 1`, so it would have served **`launch-v2@1.3.0`** (the E3
pair-quota experiment, `max_builds_per_pair: 1`) where the branch serves **`launch-v2@1.0.0`** -
both measured 2026-10-18. A different scoring model under the same name, not a cosmetic count: the
gate's "do not deploy on a DIFF" was doing its job.

**The fix is seed 017** (`database/seeds/017_retire_launch_v2_experiment_models.sql`): a guarded
DELETE of the three experiment versions, skipping any row a `recommendation_query` points at
(`scoring_model` has exactly one referencing FK, NO ACTION). **Proven by FIRE** inside a rolled-back
transaction: with one synthetic query referencing 1.3.0, the DELETE removed 2 rows and skipped that
one. **Idempotent**: a full `run-seeds.js` run deletes 3; a second run deletes 0 and the end state
stays 2 rows / 1 active. The mechanism is worth keeping: 014-016 re-INSERT on the second run (their
guard is "this version does not exist") and 017 deletes them again in the same pass - which is why a
new file is the fix and editing 014-016 would not have removed the rows the EU target already held.

**A latent landmine on the TEST branch, closed by the same file.** The documented cure for the
30-day offer-freshness cliff is re-applying seed 006, and `run-seeds.js` applies the whole set - so
the next branch re-seed would silently have inserted the three experiment rows and switched the
branch's served model to 1.3.0.

**Parity after the fix: `RESULT: MATCH`, exit 0** - 22-file ledger and tail `022_recommendation_preset.sql`
on both sides, 43 tables, shape digest `2006504971c70a90` on both, every row count equal, and the EU
target's served model is `launch-v2@1.0.0`, the one the branch serves. `CONTEXT.md` carries a dated
correction on the Decision 40 bullet and `docs/OPEN_GAPS.md` OG-52 records both the partial seed
retirement and the co-location progress.

**What Steps 7-9 still need:** a hosting account (Fly `fra` or Render `frankfurt`), the deploy, and
the before/after measurement at the recorded pin - `docs/RECIPES/deploy-eu-colocation.md`, whose §7
now effectively requires seed 017 to have run before parity can pass.
## 2026-10-18 - a fixture cleanup that runs at the START of a run cannot survive a crash (OG-51)

`scripts/test-compatibility.js` leaked four `TestCompat*` products into the shared catalog, and the
reason is structural rather than careless: its cleanup block ran at the BEGINNING of a run, so the
only run that can clean up is one that starts. A run killed after the inserts left the rows and
nothing ever removed them again. The fix is a `finally`, and the first run after it is its own
proof (`cleanup: 0 TestCompat product row(s) remain`, with residue asserted 0 in products,
families, the manufacturer/socket/chipset/memory_type reference rows and `spec_provenance`).

**Measuring it changed the shape of the fix twice.** (1) The leak was **27 rows across 7 tables**,
not the four products the gap named: the fixture also creates four `product_family` rows, a
manufacturer, a socket, a chipset, a `memory_type`, one spec row per product, five support rows
and one `spec_provenance` row. A cleanup that deleted only the four `product` rows would have hit
`ON DELETE NO ACTION` and reported success while deleting nothing - the AGENTS section 7 item 11
trap, this time on the shared DB. (2) The legacy `DELETE FROM spec_provenance WHERE target_table
IN (...)` was namespace-blind: it matched EVERY row of four target tables, so on a branch that
carries real provenance a test run would have erased another product's provenance. It is now
driven by the support-row ids it is about to delete. A fixture cleanup has to be keyed to the
fixture's own rows, never to a table list.

**Shared and the branch now agree on the counts the gate reads:** `product` 104 -> 100,
`motherboard_spec` 8 -> 7 with all 7 carrying the dims, and `check-deferred-rules.js` prints
`boards memory limits 7/7` where it printed 7/8. `component_assessment` 280, `store_offer` 101,
`cpu_motherboard_support` 21 and `case_radiator_support` 59 were re-read after the delete and are
unchanged, which is the check that the transaction removed fixtures and nothing else.

**Operational notes.** The guard is `getWriteTestDbUrl()`, so refusing the shared target is a
pre-connection throw - proven by exporting `TEST_DATABASE_URL` equal to the shared URL, which
exits 1 with `TEST_DATABASE_URL must not target the shared database` and connects to nothing.
Capture a URL for that kind of test with `dotenv.config({ quiet: true })`: dotenv's tip line goes
to stdout, so a plain `node -e` inside `$(...)` yields `TEST_DATABASE_URL is not a valid URL` - a
harness artifact that reads exactly like a guard failure. And the session opened by that config
object reports `search_path = "$user", public` on this branch, so no `SET search_path` is needed
here (the `pg_temp` note belongs to the manual seed-apply pattern, not to the lib).
## 2026-10-18 - the scheduled CI job ran for the first time, and one of its two gates cannot pass yet

`recurring-gates` was dispatched on `agent/platforms` - its FIRST execution ever (the schedule has
never fired and there was no earlier `workflow_dispatch`). Measured from the run log:

  * `Assert secrets are present` **PASS** - both repository secrets exist, which had been an open
    doubt since the job was written.
  * `check-offer-freshness.js --fail-days=14` **PASS** ("no expired VERIFIED offers and first
    VERIFIED expiry beyond 14 days").
  * `verify-migrations-replay.js --test-db` **FAIL** - 4 drift classes against shared: columns
    **377 vs 370**, checks **84 vs 79**, fks **61 vs 60**, indexes **102 vs 100**. That is exactly
    migrations 021+022 (021: +1 column, +1 CHECK; 022: +6 columns, +4 CHECKs, +1 FK, +2 indexes),
    i.e. the DOCUMENTED branch-only state - the runbook's "red by construction" is now measured
    rather than predicted.
  * `npm run test:api:db` was **SKIPPED**, because the replay step failed first.

**A red step must not hide an independent one.** The two gates share nothing but the checkout, so
the api:db step now carries `if: always() && steps.deps.outcome == 'success'` - gated on the
dependency install, because `always()` alone would run it after a failed `npm ci` and report a
second, misleading failure. The `npm ci` step gained `id: deps` to make that condition expressible.

**And the DB suite could not have passed anyway: it runs its files in PARALLEL against ONE
database.** `apps/api/test/run-db-tests.js` spawned `node --test <files>` with Node's default file
concurrency, while `recommendations.db.test.js` asserts on WHOLE-TABLE counts (that is its residue
check). Measured 2026-10-18: `npm run test:api:db` = **8 passed / 1 failed** ("the new deploy wrote
exactly one query row", 3 !== 4), and the same files with `--test-concurrency=1` = **9 passed / 0
failed**. A step-by-step replay of steps 1a-1e (diagnostic scratch script, deleted after use) showed
the flow itself is correct: first POST 201 and +1 query row, identical POST 200 `reused: true` and
+0 rows, different budget 201 and +1, redeploy as `db-test-sha-next` 201 and +1. The count moved
because a concurrent `presets.db.test.js` had inserted or deleted a query row under it - so the
launcher now pins `--test-concurrency=1`. Cost measured: 85 s for the suite instead of ~30 s.

**The general lesson:** a whole-table count is a claim about the entire database, so a suite that
asserts one cannot run concurrently with any other writer - not another test file, and not another
agent. Order the files, or scope the count to the rows the test owns.

## 2026-10-18 (2) - the second dispatch: api:db is GREEN on the runner, the replay is the only red

A second `workflow_dispatch` on `agent/platforms` (run **39120485573**, SHA `671b028`) re-ran the two
gates after the launcher and step-order fix. Result: **`unit-and-docs` success**, `recurring-gates`
failure - and the failure is now exactly ONE step:

| step | outcome |
|---|---|
| Assert secrets are present | PASS |
| `npm ci` | PASS |
| `check-offer-freshness.js --fail-days=14` | PASS |
| `verify-migrations-replay.js --test-db` | FAIL - the same 4 drift classes (columns 377 vs 370, checks 84 vs 79, fks 61 vs 60, indexes 102 vs 100) |
| `npm run test:api:db` | **PASS - `test:api:db: 9 passed, 0 failed`** |

So `--test-concurrency=1` was the whole defect: the runner reproduced the local 9/0 exactly, and the
`if: always() && steps.deps.outcome == 'success'` guard did what it was added for - the independent
DB gate reported instead of being skipped. `# pass 9` / `# fail 0` are in the run log at the api:db
step, so this is the child suite's own summary, not the launcher's opinion.

The remaining red is migration-ledger drift, and it can only close by applying **021** and **022** to
the SHARED database - an owner-approved apply that needs a recorded Neon restore point (AGENTS §8).
Nothing in the code should be changed to make it green: switching `--reference=test` would make the
gate compare the branch to itself, i.e. delete the check. Workaround for the interim: read the job as
green-except-replay, because `if: always()` guarantees the api:db verdict is always present.

**Worth remembering:** a downloaded job log is served as PLAIN TEXT (with a UTF-8 BOM) even though
`curl` saves it without a `.txt` extension; `unzip` on `/actions/jobs/{id}/logs` fails with
"End-of-central-directory signature not found" because there is no archive. Cat/grep it directly.

## 2026-10-19 - PR #3 is merged: the nightly fires from master and is red at exactly one step

`agent/platforms` was merged into the default branch as **`b2fe64a`** ("Merge pull request #3 from
ibrahim-lahribli/agent/platforms", a real merge of `2cd967d`). `git diff origin/master
origin/agent/platforms` is empty, so the branch and master carry identical content; the local
checkout is still on `agent/platforms` at `2cd967d` (0 ahead / 0 behind its origin), which now feeds
nothing - **cut new branches from `origin/master`**.

What the merge changed: which job runs where (`unit-and-docs` is skipped on `schedule` and runs on
push/PR/dispatch, while `recurring-gates` runs only on `schedule`/`workflow_dispatch`), so the
nightly now has a default branch to fire from. What it did NOT change: any database state. The
replay diffs the tree's migration files against `DATABASE_URL` (shared), and shared still sits at
ledger 20.

| run | ref | event | outcome |
|---|---|---|---|
| [39123812237](https://github.com/ibrahim-lahribli/morocco-pc/actions/runs/39123812237) | `b2fe64a` | workflow_dispatch | `unit-and-docs` success; `recurring-gates` **failure at step 7 only** (`verify-migrations-replay`), with freshness PASS and `test:api:db` PASS |
| push on `b2fe64a` | master | push | success (`unit-and-docs` only) |
| 2026-10-16 / 17 / 18 | `c8c16b9` | schedule | failure at the same step |
| 2026-10-15 | `c8c16b9` | schedule | success |

The pre-merge schedule failures are the **mirror image** of today's: `c8c16b9` carried 18 migration
files while shared was at 20, so the replay reported 019/020 as shared-only; `b2fe64a` carries 22
while shared is at 20, so it reports 021/022 as fresh-only. Same root cause (shared is behind the
tree), same fix (the shared apply), opposite sign - do not read either red as a code regression.

Re-measured locally today, against content identical to `master`:

- `verify:replay` -> `RESULT: 4 class(es) drift`, every object from 021/022 (columns 377 vs 370,
  checks 84 vs 79, fks 61 vs 60, indexes 102 vs 100); the scratch database was dropped.
- shared `db:54ff6ea3f6e6` ledger 20, `--check` exit 1 (pending 021, 022); TEST branch
  `db:798b3aa04976` ledger 22; EU project `db:2d66f26d7ddc` ledger 22, `check-target-parity`
  `RESULT: MATCH` against TEST.
- `verify-docs --live` PASS (digest `e56483044956491d`); `gen-decision-index --check` clean;
  `test:unit` 1171/0, `test:api` 98/0, `test:scripts` 348/0 on both Node 24 and Node 22.
- `fly.toml` is ABSENT from `master`: the recipe's step-9 commit never happened because the PR
  merged first. It exists only as an untracked working file, so it must land on a new branch off
  master.
- `morocco_pc_api` is still absent on shared; `apply-api-role.js --dry-run` prints
  `db:54ff6ea3f6e6` and the 8 statements.

**Operational trick:** the repository is public, so
`api.github.com/repos/ibrahim-lahribli/morocco-pc/actions/runs?branch=master` and
`/actions/runs/{id}/jobs` answer anonymously and give the per-step verdict. No token is needed to
read CI, and no token belongs in a file or a log to do it. (The git remote carries no embedded
credential.)

**Worth remembering:** a merged branch does not move a database. "PR merged" and "gate green" are
independent facts, and in this repo only the second one is still red.

## 2026-10-19 (2) - optional error capture is wired behind a DSN gate; no event has left the process yet

Platform P3 Sprint 4 Steps 1-2. `@sentry/node@^11.8.0` is installed and wired, and the whole
integration is OFF unless `SENTRY_DSN` is set.

**The shape.** `apps/api/src/monitoring.js` owns the decision and the config:
`sentryEnabled(env)` accepts only a non-blank STRING DSN; `buildSentryOptions(env)` is PURE (tracing
`0`, `sendDefaultPii: false`, `release` falling back to `ENGINE_VERSION`); `createCapture(env)`
returns null when disabled, and otherwise requires `@sentry/node` LAZILY, initialises once and
returns a `(error, requestId) => void`. `app.js` takes that function as an injected `captureError`
(no-op when absent) and calls it only in the generic-500 branch; `server.js` passes the real capture
or null and logs `monitoring: disabled|sentry` at startup. No route imports an SDK, so the unit
suites stay network-free.

**Why the module rather than "initialise in server.js".** The plan asked for the init in
`server.js`; the DSN gate, the options and the wrapper are exactly what the tests must assert, and
`server.js` runs `dotenv.config()` and builds a pool on import. A separate module keeps the test
import side-effect-free and still never loads the SDK outside a real DSN. The plan records the
deviation.

**What is never sent.** `beforeSend` deletes the WHOLE `request` object, so no query string, body,
header or cookie can reach a sink even if a future integration attaches one. Only unexpected 5xx are
captured; 422, 413, 429, 404 and the mapped 503 are responses, not incidents. A capture function
that throws is logged at `warn` and cannot change the response.

**Evidence.** Tests written first and seen RED (`Cannot find module ../../src/monitoring`, plus an
uncalled stub), then green: `test:api` **111 pass / 0 fail** on Node 24 AND `node@22` (CI pin),
`test:unit` and `test:scripts` 0 fail, `verify-docs` OK, `gen-decision-index --check` clean,
`npm ci --dry-run` up to date. The DSN path cannot be exercised without an account, so it was
probed once in a scratch process with a NO-OP transport: the client initialised, the options were
accepted (`tracesSampleRate 0`, `sendDefaultPii false`, `release deadbee`), `withScope` applied the
`request_id` tag, and nothing was sent.

**Still open, and it is the point of Step 3:** no event has been delivered to a real project. Until
a deployed host carries a DSN and one forced 500 arrives with its request id, this is wired and
unit-proven - not proven in production. The uptime check must assert the health BODY
(`db == "ok"`), because `/v1/health` answers `200` with `db: "down"`; that contract and the log
retention decision are Steps 4-5.

## 2026-10-19 (3) - the shared apply of 021/022 and the `morocco_pc_api` role both landed; the replay is 0 drift

Two owner-approved DDL steps on the shared dev database, both from ONE recorded restore point,
in this order: the migrations first (the API's code needs 021/022, and the smoke test refuses a
behind-schema target), then the production role.

**Restore point.** `br-ancient-cake-axh57vpj`, parent `br-proud-salad-axs4rxib` (the default
branch of project `gentle-fog-04615130`, `aws-us-east-2`), created with `no_compute` - zero
computes, so it cannot be connected to and costs nothing. Same pattern as `pre-019-020`.

**Migration apply.** `node scripts/run-migrations.js --restore-point=br-ancient-cake-axh57vpj
--note="021+022 shared apply (Decision 47 / Decision 48)"`, HEAD `3f0c166`, `AUDIT TARGET:
db:54ff6ea3f6e6` printed BEFORE anything was written. Two files MIGRATED (021, 022); shared is
now ledger **22**, tail `022_recommendation_preset.sql`; both lines are in
`database/migration-applies.jsonl` with `git_sha 3f0c166d...`, one timestamp and the restore
point. Consequences measured, not assumed:

- `run-migrations.js --check` exit 0, nothing pending.
- `npm run verify:replay` -> **0 drift over 22 files** (columns, checks, fks and indexes all
  equal). The `recurring-gates` red closed at its cause; no reference target was changed.
- `npm run gen:schema` regenerated `docs/SCHEMA_REFERENCE.md` + `docs/DATA_STATE.md`; the digest
  moved to `2006504971c70a90`, i.e. shared now equals the TEST branch and the EU project, and
  `verify-docs --live` passes against it.

**Production role.** `node scripts/apply-api-role.js --restore-point=br-ancient-cake-axh57vpj
--password-file=<gitignored>`, same sha and digest: 8 statements, self-check **20/20** (a red
self-check rolls the role back). `node scripts/smoke-api-role.js --confirm-shared` then ran the
API ITSELF as `morocco_pc_api` on the shared database: `SMOKE OK: the API ran as morocco_pc_api
on db:54ff6ea3f6e6 (health db=ok, POST 201 with 1 build, 52 statements, residue back to its
pre-run counts).` Re-read afterwards: `pg_roles` lists the role and all six Layer 4 tables are
back at 0.

**What this changes.** No branch override is needed for the REST degradations any more:
`catalog_version` is recorded on shared and `GET /v1/presets` reads a real table, so both
"branch-only so far" caveats are gone. A production connection as the role is now possible (it
still needs `API_ALLOW_SHARED=1` plus a `DATABASE_URL` authenticating as the role). The EU
project is a SEPARATE database this apply never touched; its role apply is still ahead.

**Doc propagation in the same change.** `docs/API.md` (both degradation paragraphs, the role's
status, the Production-mode heading + an APPLIED block), `AGENTS.md` (the CI paragraph and §7
item 5's ledger paragraph), `CONTEXT.md` (the Environment line and Decisions 46/47/48's
"still gated" clauses), `docs/ROADMAP.md` (verdict, matrix, totals 16/3/2, owner
backlog, blocked list), `docs/ROADMAP.md` Step 5, `docs/ROADMAP.md`'s replay-source
note, `docs/OPEN_GAPS.md` OG-52, and both recipes (deploy §0's replay-source row, the role
recipe's new APPLIED banner + its post-apply checklist). Gates after the edits:
`gen-decision-index --check` clean, `verify-docs` (offline and `--live`) OK.

**Still open after this.** No deployed origin (no Fly account, `flyctl` absent), no Sentry DSN
(no event delivered), no retailer. The next `recurring-gates` run is the first that can be
wholly green; if it is not, read the failure as new rather than as this red.

## 2026-10-19 (4) - the dispatched `recurring-gates` run is wholly GREEN

`POST /repos/{owner}/{repo}/actions/workflows/ci.yml/dispatches` with `ref: master` (the token is
in `.env`; no token, header or URL is echoed anywhere), run
[39207745723](https://github.com/ibrahim-lahribli/morocco-pc/actions/runs/39207745723), event
`workflow_dispatch`, head `3f0c166`, conclusion **success**. First wholly green `recurring-gates`
in the record, and both jobs together:

- `unit-and-docs` - `test:unit`, `test:scripts`, `test:api`, `gen-decision-index --check`,
  `verify-docs --offline`: every step PASS.
- `recurring-gates` - secrets assert, `check-offer-freshness --fail-days=14`,
  **`verify-migrations-replay --test-db`**, `test:api:db`: every step PASS.

The two red runs before it on `master` (39204059438 at 05:20:42Z and 39205063272 at 05:32:10Z)
each failed at exactly ONE step, `verify-migrations-replay --test-db`, and both predate the
05:42Z shared apply - the documented branch-behind cause, not a new defect. 39207745723 is the
first green, so the step's history now reads red-at-the-pending-apply, then green-with-no-code
change.

**Worth remembering:** that step's verdict is a pure function of (migration files in the tree,
shared ledger). It is not a test of the code under review. It went red the moment the tree reached
22 while shared sat at 20, stayed red across several dispatches, and flipped green from a
DATABASE apply alone - the same lesson as "a merged branch does not move a database", seen from
the other side. A red there means "read the two ledger tails", not "find the regression".
## 2026-10-19 (5) - the remote is two branches, and the browser contract is proven DB-free

**Repository state.** `git fetch --prune` + `git ls-remote --heads origin` now return exactly two
heads: `master` (`e95e873`) and `frontend` (`245638d`). No tags exist. Master was fast-forwarded from
`3f0c166` through the two commits that had only ever lived on `agent/shared-apply-021-022`
(`d0f3222` the 021/022 shared apply, `e95e873` the green-run record) - a fast-forward, so the linear
history is intact. Six branches were then deleted from the remote, each one proven an ancestor of
the new master first (`agent/api-sentry-capture`, `agent/engine`, `agent/platform-status`,
`agent/platforms`, `agent/shared-apply-021-022`, and the long
`freebuff/review-and-web-design-guidelines-...` name); `agent/web` was never pushed and no longer
exists. The frontend branch was renamed to `frontend` at its ORIGINAL commit, not rebased - it is
based on `c8c16b9` and is 48 commits behind master, purely additive (`apps/web/`, a path-filtered
`web-ci.yml`, `docs/plans/`), so a later rebase is expected to be conflict-free.

**CI on the pushed tip, not inferred.** The push itself triggered run
[39231281632](https://github.com/ibrahim-lahribli/morocco-pc/actions/runs/39231281632) on
`e95e873`: `unit-and-docs` success (12 steps, 0 failures), `recurring-gates` SKIPPED - the designed
trigger split (schedule/dispatch only), so a push run skipping it is not a gap.

**Gates before the push** (on the merged tree, only two files touched):
`gen-decision-index --check` clean, `verify-docs` offline OK.

**The browser contract, measured 2026-10-19 (DB-free, real `buildApp` + the unit stubs).** This is
the platform half of "can the frontend talk to the API" - the frontend half is a separate branch and
was NOT reviewed:

- preflight `OPTIONS /v1/recommendations` from an allow-listed origin -> **204**, `ACAO` echoed
  EXACTLY (never `*`);
- `POST` from that origin -> **201** with `ACAO` present;
- `POST` from a non-listed origin -> **201 with NO `ACAO`** - served, but unreadable cross-origin,
  which is the intended posture (CORS is a browser policy, not authentication);
- an invalid body -> **422 `VALIDATION_ERROR`** naming the field (`budget_amount: must be > 0`);
- `/v1/docs/json` -> OpenAPI **3.0.3**, `info.version 1.5.0`, exactly seven paths:
  `/v1/health`, `/v1/meta/options`, `/v1/presets`, `/v1/recommendations` (POST),
  `/v1/recommendations/{id}` (GET), `/v1/catalog/products`, `/v1/catalog/products/{slug}`.

**The finding that matters:** `apps/web` at `245638d` makes **no API call at all** -
`git grep` finds no `fetch`, no client library, no API base URL anywhere under `apps/web/`. So the
two apps have never spoken, and cannot be said to "communicate" yet; what IS verified is that the
API will accept the browser once an origin exists to list. The first real test needs a deployed
origin (P1 S1 Steps 7-9) and the web host added to `ALLOWED_ORIGINS`.

**Doc fix in the same pass.** `docs/RECIPES/deploy-eu-colocation.md` §8.1 still said `fly.toml`
"does not exist yet"; the file IS committed (PR #3, `8800422`) and reproduces the recipe block byte
for byte (verified by diffing the two, CRLF-normalised).

**Still open (unchanged by this pass):** no deployed origin, no hosting account, no Sentry DSN, no
retailer. P1 S1 Steps 7-9, P1 S3's latency table, P2 S2 Step 4 and P3 S3/S4 remain owner-gated.

## 2026-10-23 - `eval:scenarios` needs an explicit model pin, and the 55/23 split IS that pin

`npm run eval:scenarios` fails before it runs anything on the TEST branch today:
`scoring-model pin seed-minimal-v1@1.0.0 exists but is NOT ACTIVE ... Active: launch-v2@1.0.0`.
The branch active model is `launch-v2@1.0.0`, so a run there must carry `--model=launch-v2@1.0.0`
(or set `SCORING_MODEL_PIN`). This is unrelated to generated presets: it fires on a database with
every Layer 4 table at 0. The startup preflight itself is healthy -
`startup orphan cleanup: {"profiles":0,"queries":0,"dependents":0,"unmarked":0}`.

**The count.** A full run at `launch-v2@1.0.0` on 2026-10-23 (clean DB, residue 0 afterwards) reads
`total 81 / PASS 55 / FAIL 23 / UNKNOWN 3`, exit 0, while AGENTS.md records 56 / 22 / 3.

**The one row that moves is `A1 | S19`** - `>= 3 distinct (CPU,GPU) pairs in the selected set`.
Evidence comes from the committed baselines, not a re-measurement:

- `test/golden/baseline-2026-10.md` (v1, `seed-minimal-v1`): `A1 | S19` = PASS;
- `test/golden/baseline-launch-v2-2026-10.md`: `A1 | S19` = FAIL / EXPECTED-RED;
- those two files differ in exactly ONE disposition across their 57 rows, and it is `A1 | S19`;
- the 2026-10-23 run matches `baseline-launch-v2-2026-10.md` on all 47 rows they share:
  **0 disposition differences**, with `A1 | S19` FAIL / EXPECTED-RED in both.

So 56/22/3 is the `seed-minimal-v1` figure and 55/23/3 is its `launch-v2` counterpart: A1 is a
diversity threshold, and S19 yields 2 distinct (CPU,GPU) pairs under launch-v2 instead of 3. The
disposition is `EXPECTED-RED`, not `FAIL`, so no approved assertion failed. This is not a regression
from any 2026-10-23 change. Caveat: the v1 leg could NOT be re-measured - that pin is inactive on the
branch - so its side of the claim rests on the stored baselines.

**Left behind on purpose.** The 54 preset passes generated earlier the same day were removed with
`node scripts/generate-presets.js --cleanup` (54 presets / 54 passes / 54 results / 430 components /
54 profiles); every Layer 4 table reads 0 after both runs. Generating presets and running the golden
harness remain mutually exclusive on one branch until generated passes carry a marker.

> **Correction, 2026-11-25.** The bare `--cleanup` in the paragraph above is now REFUSED (exit 2):
> a cleanup run must state its scope. The equivalent of that historical run is
> `node scripts/generate-presets.js --cleanup=all` (every catalog version) or
> `--cleanup=<catalog-version>` for one version. The 2026-10-23 measurement is unchanged; only the
> invocation a reader should copy is.

## 2026-10-23 — environment consistency, the EU role, and offer provenance

**(1) The parity gate now compares the ACTIVE scoring model, not just its row count.**
`scripts/lib/target-parity.js` gained a `models` list (`name@version|active`) and a
`scoring-model-pins` check, and the CLI reads `scoring_model` through a `to_regclass` guard
(so a pre-008 target still compares as "absent on both"). Why: two databases can agree on the
row COUNT and still serve different scores. Measured with
`node scripts/check-target-parity.js --a=env:TEST_DATABASE_URL --b=env:TARGET_DATABASE_URL`
(driver `.env.eu`): **TEST ↔ EU RESULT: MATCH** — ledger 22/22, 43 tables, shape digest
`2006504971c70a90` on both, `launch-v2@1.0.0|active` on both, and identical catalog + Layer 4
counts. The same gate against shared reports DIFF `scoring-model-pins: count 1 vs 2`, because
shared still serves `seed-minimal-v1@1.0.0` (seed 013 unapplied there). That is now a recorded
fact (OG-54), not a surprise for the next harness.

**(2) Decision recorded by measurement, not by preference: production runs `launch-v2@1.0.0`.**
The EU database already served it (seed 013 deactivates v1 there; seed 017 removes the 1.1-1.3
experiment rows on replay), and the parity gate above proves it row for row. Nothing was
activated by hand and no seed was applied in this session — the "activation" is the already-
replayed EU seed set, verified rather than assumed.

**(3) `morocco_pc_api` was provisioned on EU; TEST keeps the rehearsal.** Both owner scripts
gained `--target-env=<NAME>` (a variable NAME, never a URL; the default stays `DATABASE_URL`,
so the shared-only guard behavior is unchanged, and the guard line prints which variable it
used). Restore point `br-late-rice-b906upai` (branch of EU `main`, no compute) was created
FIRST, then `node scripts/apply-api-role.js --target-env=TARGET_DATABASE_URL
--restore-point=br-late-rice-b906upai --password-file=~/.morocco-pc/api-role-eu.password`
reported `AUDIT TARGET: db:2d66f26d7ddc`, 8 statements and self-check **20/20**;
`node scripts/smoke-api-role.js --confirm-shared --target-env=TARGET_DATABASE_URL` then ran the
API itself as the role: health `db:"ok"`, POST 201 with **1 build**, 52 statements, no `42501`,
six Layer 4 counts back to 0. The dry run's digest matched
`DATABASE_URL="$TARGET_DIRECT_URL" node scripts/run-migrations.js --dry-run` before applying.
The branch rehearsal was re-run the same day: 8 grants, 20/20 answers, a row-wide UPDATE denied
`42501`, 53 statements as the role, residue 0, role removed. Each database has its OWN role
password; do not reuse the shared one.

**(4) Offer provenance is now measured, and it is worse than "unverified": it is absent.**
`node scripts/check-offer-provenance.js` (with `--target=env:NAME`) reports INCONCLUSIVE on
shared, TEST and EU: 101 offers, **0** with an ingestion record, listing identifier, product
URL or seller name, and 101 `price_history` rows that belong to seed offers and carry no
retailer evidence. The freshness gate was changed to say `RESULT: INCONCLUSIVE` (exit 0)
instead of `PASS` when no VERIFIED offer exists, so a green line can no longer be read as a
verified catalog. The repeatable path is documented in `docs/RECIPES/import-offers.md` ("Refresh the
catalog") and was exercised end to end on the TEST branch with a temporary CSV: dry-run
`[NEW] ... SKU_EXACT`, commit `inserted 1`, then the row carried `listing_identifier`,
`product_url`, `seller_name`, `ingestion_record_id` and `fetched_at` = the row's `observed_at`
(not the run time), `spec_provenance` = `UNVERIFIED`, and the gate returned **PASS** with
1 verified offer; the fixture was then deleted (price_history → spec_provenance → store_offer →
ingestion_record) and residue asserted 0. Note for the next reader: a NEW offer's first
observation lives on `store_offer.fetched_at`; `price_history` only appends on a price or
availability CHANGE, so an empty history is "no change yet", not "never observed". The gate is now a nightly `recurring-gates` step in `.github/workflows/ci.yml` (it exits 0 on INCONCLUSIVE, so a seed catalog does not page anyone, but an unprovenanced non-seed offer does).

**(5) Verification run this session:** `node --test scripts/lib/target-parity.test.js
offer-provenance*.test.js apply-api-role-cli.test.js smoke-api-role-cli.test.js` green;
`npm run test:scripts`; `npm run test:api`; `npm run test:unit`; `verify:docs --offline`;
`gen-decision-index --check`. Measured 2026-10-23 on Node 24: `test:scripts` 383 pass / 0 fail, `test:api` 120 pass / 0 fail, `test:unit` 1171 pass / 0 fail, `verify:docs --offline` OK, `gen-decision-index --check` clean. The live halves were exercised read-only the same day: `check-offer-provenance.js` INCONCLUSIVE (exit 0) and `check-offer-freshness.js --fail-days=14` INCONCLUSIVE (exit 0) on shared.

## 2026-10-23 (later) — the rotation's check, and why the smoke test is not its proof

The EU role's apply landed on 2026-10-23 and the app is NOT on it. The distinction this entry records:
`smoke-api-role.js` runs the API **from the operator's machine** as `morocco_pc_api`, so green there
proves the GRANT SET is sufficient. It never observes the deployed app's credential, and
`fly secrets list` shows a digest rather than a value. The readable evidence is database-side:
`apps/api/src/db.js` tags every pooled connection `application_name = 'morocco-pc-api'`.

Two things had to be measured before a gate could stand on that:

- `pg_stat_activity` exposes `usename` and `application_name` for EVERY session to any user of the
  database — only `query`, `state` and the wait events need `pg_read_all_stats` — so the owner's
  credential is enough to read the app's.
- Neon's POOLER preserves a client's `application_name`, but only once a query has run. Measured on
  shared 2026-10-23: a pooled client that only called `connect()` produced NO visible session; after
  `SELECT 1` the same client appeared as `morocco-pc-appname-probe2`, `usename neondb_owner`,
  `client_addr 127.0.0.1/32` (the pooler's local face), while a direct client showed a
  `10.51.x.x/32` container address. That is why the gate is three-valued: an idle pool is
  INVISIBLE, so "no session" can never be read as "correct credential". The running API's 15 s
  health check (`SELECT 1`) is what keeps a connection visible between requests.

`scripts/check-deployed-role.js` (pure half `scripts/lib/deployed-role.js`) prints PASS when every
tagged session is `morocco_pc_api`, FAIL naming any other user, INCONCLUSIVE when none was observed.
23 DB-free tests; `test:scripts` is 406/0 on Node 24. Live 2026-10-23: INCONCLUSIVE on shared and
on EU (0 tagged sessions on each) — nothing is deployed, which is the honest reading of OG-54 item
(1) and the reason it stays OPEN until §8.5 step 4 prints PASS and step 5 gets a POST 201.

**The check had to be fixed twice by measurement, which is the point of this entry.** First:
a pooled READ of `pg_stat_activity` is not a read at all. The pooler multiplexes clients onto one
server connection and applies `application_name` per client, so the checker's own pooled
connection reused the very server connection the app-tagged probe was on and RELABELLED it
`morocco-pc-deployed-role-check`; the check then reported INCONCLUSIVE, having destroyed the
evidence it went looking for. The read now goes through `toDirectUrl` (the same helper the apply
and the migration runner use), so it gets its own backend.

Second: a pooled server connection OUTLIVES its client and keeps the last client's tag. Measured:
after a pooled client carrying `application_name='morocco-pc-api'` disconnected, its server
connection stayed in `pg_stat_activity`, still tagged and idle, so the gate kept reporting FAIL
naming `neondb_owner` for a session with no client behind it. That is why the report prints each
app session's `backend_start` and why section 8.5 says to run it while the app is serving traffic.
The leftover was terminated and the tagged-session count asserted 0 before the session ended.

The FAIL path was then exercised end to end, read-only: a pooled probe client carrying the app's
tag, and the check printed `RESULT: FAIL - 1 of 1 morocco-pc-api session(s) are authenticated as
another role: neondb_owner (1 connection)`, exit 1; with no tagged session it prints INCONCLUSIVE,
exit 0. The PASS path is pinned by unit tests only - proving it live needs a session authenticated
AS the role, and no deployed app exists to open one.

Operational trap, same class as the empty-env `TEST_DATABASE_URL` one:
`DOTENV_CONFIG_PATH=.env.eu node scripts/<x>.js` does NOT load `.env.eu`. That variable is read only
by the `dotenv/config` PRELOAD entry (`node -r dotenv/config`); `require('dotenv').config()` inside a
script ignores it and reads `.env`. The failure is silent and looks exactly like a key that is not
in the file: `EU_DATABASE_URL is not set` while it is on the file's first line.

Naming note: the WRITE scripts take `--target-env=NAME` (it selects the database a write lands on)
and the read-only gates take `--target=env:NAME`. Two spellings, one meaning — do not "unify" them
without changing every call site in the recipes.

## 2026-10-25 — the fixture suite and a real API on port 3000 are mutually exclusive

`playwright.config.ts` starts its own fixture mock on 3211 for the SERVER (`API_BASE_URL`) and a
second one on 3000, the port `apiBaseUrl()` falls back to, and it REUSES whatever already listens on
3210 (`reuseExistingServer: !CI`). A `next start` left on 3210 by an earlier session had been started
without `API_BASE_URL`, so its server-side reads fell back to `localhost:3000` — where a REAL API
(`apps/api/src/server.js`) was running. Result: 15 fixture specs 404'd on preset, catalog, compare
and price-history routes whose real-catalog slugs differ from the fixtures, while the rest passed.
The failures name the API, not the page: `/fr/composants/<fixture-slug>` answers 404 and the
spec's own content assertions read the real catalog's values.

The two arrangements cannot coexist: `e2e/wizard-engine.spec.ts` documents a real API on 3000, and
the fixture suite needs that port free (or serving the mock). Measured 2026-10-25 on `master`: with
the leftover 3210 server stopped and the app started from the suite's own config (so
`API_BASE_URL` = the 3211 mock), the suite is **368 passed / 2 skipped, exit 0**, including 4 new
`e2e/swap.spec.ts` specs for S24's disabled swap control. Rule: before believing a web-suite red,
check what is listening on 3210 and which env it was started with.


## 2026-10-29 — the deployed origin 500s on 023's read path, and a recorded restore point is what makes the fix cheap

PR #8 merged as `e559fe6` (14 files, `apps/web` only) with `web` and `unit-and-docs` green.
The Render demo origin (`https://morocco-pc.onrender.com`, first deployed 2026-10-28) answered every
READ — `/v1/health` `db:"ok"`, `/v1/meta/options`, `/v1/catalog/products`, and a `/v1/docs/json` that
is byte-identical to the committed `openapi-v1.10.json` — but `POST /v1/recommendations` answered 500
in 4.6 s and its read-back 500'd too. Cause, measured rather than assumed: the service points at the
SHARED database (asking it for a TEST-branch pass id answers `404 NOT_FOUND` while shared held zero
passes), shared sat at ledger 022, and `repository.js` LEFT JOINs `recommendation_swap` (Decision 56),
so both verbs raise `42P01`. **A 500 is not a no-op:** that failed POST still committed 1 query, 1
candidate, 1 result, 8 components, 2 rejections and 1 profile. Cleanup is swap -> components -> result
-> rejections -> candidate -> query -> profile, and residue must be asserted 0 LAST.

Fix taken: apply 023 IN PLACE on shared rather than repoint the service at the TEST branch. Repointing
would have hidden the drift, left shared behind its own ledger, and there is no Render credential in
this checkout to change env vars anyway. Applied from restore point `br-royal-block-axu8i4a9`
(`pre-023`, parent LSN `0/5CAEEB8`, audit target `db:54ff6ea3f6e6`); EU followed the same day from
`br-cool-star-b9whdnt1` (`db:2d66f26d7ddc`). After the apply the deployed origin answered POST 201
(1 build, 19 894 MAD), GET 200, a swap-preview 200 that found a PASS CPU among FAILing AM4 parts, a
swap POST 201, and a read-back serving the DERIVED build at 18 744 MAD with `explanation: null` —
which is the LEFT JOIN resolving a REAL row, not just the null branch every fresh pass exercises.
The probe rows were then deleted and shared re-asserted at its baseline (1 pre-existing profile, 0
elsewhere).

Three things this recorded that the docs did not say:

1. `verify-migrations-replay.js --test-db` now replays 23 files at **0 drift** (columns 386/386, checks
   85/85, fks 65/65, indexes 105/105), so the nightly's replay step is green again at its cause rather
   than by moving its reference.
2. **Applying a migration makes `docs/SCHEMA_REFERENCE.md` stale**, and `gen:schema --check` then exits
   1 — which is exactly what `verify-docs --live` gates on. Regenerate it in the same session as the
   apply; the generator preserves CRLF and the diff stays small (26 lines).
3. The GRANT is now the only thing behind: `morocco_pc_api` holds SELECT on `recommendation_swap` and
   INSERT on the six pre-023 tables on BOTH databases, so a least-privilege deploy cannot commit a
   swap. `scripts/apply-api-role.js` is the owner step; Render connects as `neondb_owner` — measured, not
   inferred: `check-deployed-role.js --target=env:DATABASE_URL` answers `RESULT: FAIL - 1 of 1
   morocco-pc-api session(s) are authenticated as another role: neondb_owner` (2026-10-29, warm app,
   exit 1), which is why the deployed verbs work regardless. The 2026-10-23 text above called this
   check INCONCLUSIVE because nothing was deployed; it now has a real answer, and that answer is red.

Two comparisons worth not misreading, both measured this session: shared <-> EU is `RESULT: DIFF` on
`scoring-model-pins` alone (shared serves `seed-minimal-v1@1.0.0`, EU serves `launch-v2@1.0.0` active)
— the OG-54 residue, not schema drift — and TEST <-> EU is `RESULT: DIFF` on pins, offers (103 vs 101),
stores (5 vs 2) and the 5 unmarked test passes the branch is carrying, while ledger, tables and schema
shape all MATCH. On both pairs a `RESULT: DIFF` is the EXPECTED answer: read the per-check table, never
the exit code alone.

## 2026-10-29 (later) — the 023 re-grant, and why `apply-api-role.js` is the wrong tool for it

The GRANT that 023 left behind was closed on both databases: `GRANT INSERT ON recommendation_swap
TO morocco_pc_api`, from restore points `br-silent-cake-ax5q21at` (shared, audit target
`db:54ff6ea3f6e6`, parent LSN `0/5D29E78`) and `br-bitter-sky-b96jh91p` (EU, `db:2d66f26d7ddc`,
`0/20AA1A8`). Before: 20/21 on each, the single mismatch `recommendation_swap_insert`, 6 INSERT
tables. After: **21/21** on each, 7 INSERT tables, and `smoke-api-role.js --confirm-shared` green on
BOTH — health `db:"ok"`, POST 201 with 1 build, 52 statements, no `42501`, and the Layer 4 counts
back to their pre-run values (shared 1 pre-existing profile, EU 0). A behavioural check closed the gap
between "the catalog says yes" and "the engine can do it": connecting AS the role and inserting into
`recommendation_swap` with random foreign keys failed `23503` (referential integrity) rather than
`42501`, so the privilege check really ran and passed, and nothing was written either way.

The lesson worth keeping: **`scripts/apply-api-role.js` cannot re-grant.** It refuses an existing
role by design — a DROP-then-recreate would discard tuned grants and invalidate the password every
secret store holds — which means every doc that said "re-run apply-api-role.js" described a command
that exits 1. The additive path is an additive `GRANT` plus the contract's own self-check, now
written down as `docs/RECIPES/provision-the-api-role.md` § "Re-granting after a new Layer 4 table".

What this does NOT change: the deployed Render origin still runs as `neondb_owner`
(`check-deployed-role.js --target=env:DATABASE_URL` -> FAIL, exit 1, unchanged), so its swap verb
works because of WIDER credentials, not because of this grant. The secret rotation
(`docs/RECIPES/deploy-eu-colocation.md` §8.5) is still the open owner step.

## 2026-10-31 — platform open-points validation: the two origin defects, and the parity answer that changed shape

Read-only pass over the remaining platform open points (OG-52's owner-gated backlog, OG-53, OG-54),
leaving the engine seat to the other agent. Doc gates are green first, so nothing below is doc drift:
`node scripts/verify-docs.js --offline` OK, `node scripts/verify-docs.js --live` OK including the
schema digest (`4110c1517a14a0ef`), `node scripts/gen-decision-index.js --check` clean.

Commands and answers (all read-only):

- `node scripts/check-deployed-role.js --target=env:DATABASE_URL`, after warming `/v1/health` (HTTP 200,
  `{"status":"ok","db":"ok","engine_version":"dev"}`): **RESULT: FAIL, exit 1** - 1 of 1
  `morocco-pc-api` session authenticated as `neondb_owner`. OG-54 item 1 reproduces on a second date,
  so it is a standing defect rather than a 2026-10-29 fluke.
- `node scripts/check-target-parity.js --a=env:DATABASE_URL --b=env:TARGET_DATABASE_URL` (with `.env.eu`
  loaded through `DOTENV_CONFIG_PATH`): **DIFF**, and the reason has changed. `ledger-files` / `tables` /
  `schema-shape` MATCH (23 / 44 / 470) and every catalog count MATCHes (products 100, variants 22,
  offers 101, assessments 280, stores 2), while `scoring-model-pins` DIFFs 1 vs 2 - the documented
  OG-54 residue - and **five Layer 4 row checks now DIFF too: `recommendation_query` 9 vs 0,
  `recommendation_result` 8 vs 0, `build_candidate` 8 vs 0, `build_component` 64 vs 0,
  `build_rejection` 18 vs 0.** That is not schema drift: SHARED has accumulated 9 `api-*` passes, 8 of
  them created 2026-10-30T23:19Z-2026-10-31T00:07Z against ONE `catalog_version`, and the deployed
  Render origin is the only API serving that database. The 2026-10-29 "re-asserted at its baseline
  (1 pre-existing profile, 0 elsewhere)" no longer holds.
- `node scripts/check-target-parity.js --a=env:TEST_DATABASE_URL --b=env:TARGET_DATABASE_URL`: **DIFF**
  on pins (7 vs 2), products (113 vs 100), variants (24 vs 22), offers (116 vs 101), assessments
  (319 vs 280), stores (5 vs 2) and the branch's own Layer 4 query rows (5 vs 0) - every one of those
  is the engine seat's seed work on the branch, not a platform defect; ledger, tables and shape MATCH.
- `node scripts/check-offer-provenance.js`: INCONCLUSIVE, exit 0 - 101 offers, 2 seed stores, 0 verified,
  no retailer observation ever. `node scripts/check-offer-freshness.js --fail-days=14`: INCONCLUSIVE,
  exit 0, with `first SEED expiry 2026-11-03` (2.2 days at run time), so the nightly starts warning in
  two days unless seed 006 is re-applied or real offers land.

Two things this pass found that no register carried:

1. **The only deployed origin cannot name its build.** `/v1/health` answers `engine_version: "dev"` -
   `apps/api/.env.example`'s default, not a short SHA. P1 Sprint 1 test 1.5 ("an `engine_version` equal
   to the deployed short SHA") and P3 Sprint 3's "a deploy records the `ENGINE_VERSION` that is then
   served" are both red on the Render demo origin, and since `ENGINE_VERSION` is also the Sentry
   `release` fallback, an error from that origin could not be tied to a commit either.
2. **A public origin writes to the shared dev database.** Every POST leaves an unmarked
   `recommendation_query`; the counts above are the proof. `eval:scenarios` refuses to run while ANY
   unmarked query exists on the database it targets (AGENTS section 7 item 18), so shared is unusable
   for the golden harness until those rows are deleted in FK order (swap -> components -> result ->
   rejections -> candidate -> query -> profile), and the Render origin recreates them on the next
   visitor. Repointing that service at the TEST branch, or gating its writes, is an owner action -
   there is no Render credential in this checkout.

Open points unchanged where they could not be moved: OG-53 (no Workers environment, no deploy step in
`.github/workflows/web.yml`, `.open-next` / `.wrangler` are build directories), P3 Sprint 3 (no
`.github/workflows/deploy.yml`), P3 Sprint 4 Steps 3-6 (no `SENTRY_DSN` in `.env`), P1 Sprint 1 Steps
7-9 (no Fly app; EU `check-deployed-role.js` answers INCONCLUSIVE - 0 tagged sessions - re-confirmed),
and P1 Sprint 3, still NOT STARTED: `filtering/context-loader.js` issues 4 `db.query` calls and
`candidates/loader.js` 3, neither carries a statement-count assertion, and no commit has touched either
since Decision 45 - so the plan's "14" and "9" are premise figures, not current counts, and Step 1's
baseline must be re-measured before any loader merge.

## 2026-11-01 - one seed file, six active models: what a full `npm run seed` does to a database that never saw the tail

`database/seeds/027_ag400_lga1700_support.sql` is a correct, additive, idempotent ONE-ROW seed (the
AG400 LGA1700 mounting claim, vendor-sourced, with a type-constrained guard). Applying it to the SHARED
database did far more than that row, because `run-seeds.js` has no per-file mode: it replays EVERY
file in `database/seeds/`, and shared had never carried 023-026. Measured after the apply:

- catalog: products 100 -> 113, `store_offer` 101 -> 114, `component_assessment` 280 -> 319,
  `cooler_socket_support` 21 -> 22. `docs/DATA_STATE.md` was regenerated and
  `node scripts/gen-schema-reference.js --check` reports BOTH generated docs up to date - the
  `SCHEMA_REFERENCE.md` digest did not move, so this was DATA, not schema drift.
- models: `scoring_model` 1 -> 7. Seeds 013 and 018-022 activate `launch-v2`, so shared now holds
  SIX ACTIVE versions and `seed-minimal-v1@1.0.0` is INACTIVE.

Two consequences come straight out of that count, and both are silent:

1. **The deployed origin changed what it serves.** `apps/api/src/repository.js`
   (`SELECT_ACTIVE_SCORING_MODEL_SQL`) takes the NEWEST active row - `ORDER BY created_at DESC,
   id ASC`, a tie-break that was always deterministic - which is now `launch-v2@2.4.0`, the
   CPU-depth experiment, not the `seed-minimal-v1@1.0.0` that Decision 57 keeps production on.
   Nothing errored; the served model simply moved.
2. **The harness default pin now fails closed on shared.** `scripts/lib/model-pin.js` defaults to
   `seed-minimal-v1@1.0.0`, which is INACTIVE there, so a bare `eval:scenarios` against shared
   refuses before writing anything and needs `--model=launch-v2@2.4.0`.

The lesson is not "never apply seeds". It is that seed 013's own header rule - applying it is a
COORDINATED STEP, not a routine seed run - binds EVERY seed run aimed at a database that has never
seen the tail, because the runner offers no way to apply one file. Check `scoring_model` before and
after, and read which model the API will SELECT rather than assuming the pin is what gets served.

## 2026-11-25 — a TEST-target seed apply now needs its own attestation

`scripts/run-seeds.js --test-db` now refuses without `--confirm-test-db`. The reason is the one that
removed the loopback exemption from the `DATABASE_URL` path: `getWriteTestDbUrl()` compares normalized
hostnames, and a hostname cannot establish the destination. `DATABASE_URL` at a Neon endpoint and
`TEST_DATABASE_URL` at `127.0.0.1:55432` compare as different hosts even when that local port forwards
to the shared database, so a passing guard is not proof of an isolated branch.

`--confirm-test-db` is therefore an operator attestation, not a check: it says the destination was
verified out of band. It never bypasses the equal-host refusal, `--restore-point=<id>` never authorizes
a TEST-target apply, and `--confirm-test-db` without `--test-db` is a usage error (exit 2). The same
limitation applies to every other `getWriteTestDbUrl()` / `resolveTestDbUrl()` consumer that writes
(`apps/api/src/db.js`, `apps/api/test/run-db-tests.js`, the `*.db.test.js` suites, `eval-scenarios.js`,
`generate-presets.js`, the `measure-*` scripts, `scripts/lib/apply-seed-args.js`,
`scripts/lib/ingest-args.js`); each still rests on host comparison alone and deserves its own review.

## 2026-11-25 - the seed CLI incident, and the read-only check that has NOT run

The incident behind PR #69 is not the TEST attestation gap; that is the follow-on. The incident is
that `scripts/run-seeds.js` read argv with a single `process.argv.includes('--dry-run')` and then
connected to `process.env.DATABASE_URL`. Every other command line - `--help`, a typo, an unknown flag
- was therefore the apply path, so probing the CLI applied EVERY seed to the shared database. The
file's first statement also called `require('dotenv').config()`, so `require()`ing the module was
enough to load `.env`. `scripts/generate-presets.js --cleanup` had the same shape in the DELETE
direction: the bare flag built the empty scope `{}`, every predicate NULL, so `DELETE FROM
recommendation_preset` matched the whole table - the 52-preset EU shelf included.

At `807df24` both shapes are closed: an unknown argument exits 2, `--help` exits 0 before any file is
read, a `DATABASE_URL` write needs `--confirm-shared` or `--restore-point=<id>`, `--cleanup` requires
a stated scope (`--cleanup=<catalog-version>` or `--cleanup=all`), and `cleanupScope()` refuses a null
scope even for a caller that bypasses `parseArgs`.

**Read-only post-incident verification on the shared database: NOT RUN - UNKNOWN, not PASS.** This
work was restricted to disposable `postgres:18` containers; no `.env` was read and no shared
connection was opened, so nothing here proves the shared shelf's state after the incident. An
operator should establish it read-only before relying on the shelf: the `recommendation_preset` count
(the EU shelf was 52), the per-file statement counts from `run-seeds.js --dry-run`, and the
`recommendation_query` rows that carry no profile marker (the golden harness's blocker). Until that
is measured and recorded, treat the shared state as UNKNOWN.

## 2026-12-26 — CONTEXT.md section 5 history moved to this file

Moved verbatim from `CONTEXT.md` §5 during the final documentation audit; `CONTEXT.md` keeps current state and latest measurements only. These entries keep their original dates and wording (the one 2026-12-12 measurement reference is corrected to 2026-12-13). Extraction figures quoted here are dated measurements; `npm run verify:extraction` is the authority for current totals. The original section heading was `## 5. Measured numbers (2026-11-02; the offer-freshness date, the EU pass count and the R-14 parity DIFFs re-measured 2026-11-06; the baseline test counts re-measured 2026-11-15; test:unit, test:scripts and test:core re-measured again 2026-11-19 on master = 43fd8c8, after PR #41 merged; every suite re-measured 2026-12-13 from the CI run 49081691280 on master = bfcc7b3, Linux; the 2026-12-09 figures are kept below as dated history)`.

- **Previously recorded (2026-12-09; superseded by the 2026-12-13 measurement above, kept as dated
  history).** `ci` run **48284922911**, event `workflow_dispatch`, branch `master`, head
  `523ebde`, Linux; jobs `unit-and-docs` 148236923427, `api-standalone` 148236923401, `ephemeral-eval`
  148236923114 and `recurring-gates` 148236923628; `npm run test:unit` **725 / 0 fail / 0 skipped**,
  `npm run test:ingestion` **47 / 0 / 0**, `npm run test:scripts` **1006 / 0 / 0** (36 suites),
  `npm run test:database-guard` **15 / 0 / 0**, `npm run test:core` **697 / 0 / 0** (22 suites),
  `node packages/recommendation-core/test/hermetic-run.js` **697 / 0 / 0**, `npm run test:runtime`
  **284 / 0 / 0** (36 suites) and `npm run test:api` **198 / 0 / 0**. `recurring-gates` ran **14 steps,
  all `success`** (secrets assert, `npm ci` at the root and `apps/api`, offer freshness
  `--fail-days=14`, offer provenance, catalog identity, deferred rules, migration replay,
  DB-backed API tests, the DB round-trip band and the assessment-age warning). `ephemeral-eval` also
  ran `npm run test:api:db` **22 / 0 / 0** and `eval:scenarios` on a disposable PostgreSQL container.
- **Previously recorded (2026-11-19; superseded by the 2026-12-09 CI measurement above and kept as dated
  history).** `npm run test:unit` was **982 pass / 0 fail / 0 cancelled** (982 total); `npm run test:scripts`
  was **823 pass / 0 / 0** (823 total);
  `npm run test:api` **193 / 0 / 0**; `npm run test:database-guard` **15 / 0 / 0**; `npm run test:core`
  **432 tests: 430 pass / 0 fail / 2 skipped / 0 cancelled** (the two skipped cases need file symlinks,
  which this platform refuses); `node packages/recommendation-core/test/hermetic-run.js` **PASS**. `test:unit`, `test:scripts` and `test:core` were re-measured 2026-11-19 on `master` = `43fd8c8`
  (Node 24.21.0, npm 11.19.0); `test:api` and `test:database-guard` keep their 2026-11-15 figures. Two
  extractions have moved tests since that baseline: step 4B PR 2 moved 234 tests from `test:unit` to `test:core`
  and added 18 (26 static / 30
  effective-minimum assertions: the core surface 3, the characterization replay 12 and the ownership-split
  filtering barrel 3 — which is why the two counts moved and no test disappeared). Step 4B PR 4 then
  moved the 70 Engine 5a ranking tests from `test:unit` to `test:core` and added one `ranking` namespace
  assertion, so on merged `master` (`43fd8c8`) `test:unit` reads **982** and `test:core` **432**.
  `npm run test:api:db` **17 / 0** (nightly only — it writes to the TEST branch, and was not re-measured
  here). `test:scripts` therefore read **822** at `e8d5af9`, not the
  750 recorded on 2026-11-15: five `*.test.js` files were added under `scripts/lib/` between `4ba4122`
  and `e8d5af9` and none removed, so the suite grew rather than a count being reclassified. It reads **823**
  on merged `master` (`43fd8c8`): PR #41 added the one remaining test (`a batch tag the inventory has never
  seen cannot leak into PR 2` in `scripts/lib/test-ownership-audit-cli.test.js`).
- **Step 4B PR 3 — merged** (PR #36 merged 2026-11-18 as `57bca1c`). The figures below are the **historical
  2026-11-17 measurement** taken on the batch's implementation snapshot `89b0bb2`, which was `master` =
  `de659ad` plus the assembly batch on its branch; they were **not** re-measured after the merge. The
  implementation snapshot remains `89b0bb2`: two subsequent commits, `11ca631` and `2c19a87`, changed
  documentation only (`CONTEXT.md` and `docs/development/extraction-workflow.md`), not implementation or the
  measured counts. PR #37 (`07dfd22`) then changed the `packages/recommendation-core` package description
  without changing implementation:
  `npm run test:unit` is unchanged at **1052 pass / 0 fail** — the seven `assembly/*.test.js` files stayed
  in the runtime tree and kept their counts — and `npm run test:core` is **361 tests: 359 pass / 0 fail /
  2 skipped / 0 cancelled**. The net +1 is the key-by-key `assembly` namespace test added to
  `test/surface.test.js`; no test moved between the two commands.
- **Step 4B PR 4 — merged** (PR #41 merged 2026-11-19 as `43fd8c8`). The Engine 5a
  ranking batch (`step-4b-pr4`, baseline `07dfd22`, 4 modules byte-identical, 32 / 32 across the three
  batches) moved the ranking barrel and its three stage modules and published a fifth namespace. Measured at
  the implementation commit `64edd94`: `npm run test:unit` **982 pass / 0 fail** (was 1052 — 70 ranking tests
  moved out of `src/`), `npm run test:core` **432 tests: 430 pass / 0 fail / 2 skipped** (was 361: +70 moved,
  +1 new `ranking` namespace assertion), `npm run verify:ownership -- --inventory=pr4` **92 tests / 265
  assertions, unchanged** (3 moved, 1 stayed), `npm run check:whitespace` PASS (one blank line at EOF excused
  only because the move is proved byte-identical). The branch-scoped ownership (92 tests / 265 assertions) and
  whitespace figures above were not re-run after the merge, which moved no byte of the batch (the merged tree
  `4c005f39` is identical to the branch head `73979f8`'s tree); the test-suite counts (`test:unit` 982,
  `test:core` 432) were re-measured on merged `master` (`43fd8c8`) and are documented above.
- **Step 4B PR 5 — merged** (PR #44 merged 2026-11-19 as `1a9d8cf`). The Engine 2D retention batch
  (`step-4b-pr5`, baseline `0f439e0`, 5 modules byte-identical, 37 / 37 across the four batches at the time)
  moved the retention barrel and its four stage modules and published a sixth namespace. The figures below
  are the **historical measurement at the implementation commit `0bd7e6f`**: `npm run test:unit` **942 pass /
  0 fail** (was 982 — 40 retention tests moved out of `src/`), `npm run test:core` **473 tests: 471 pass / 0
  fail / 2 skipped** (was 432: +40 moved, +1 new `retention` namespace assertion), `npm run
  verify:ownership -- --inventory=pr5` **93 tests / 190 assertions** (4 moved, 1 stayed — `retain.test.js`
  then imported `../scoring/candidate-score`, which had not moved), `npm run verify:extraction` **PASS 37 /
  37**, `npm run check:whitespace` PASS. PR 6 moved that last retained test into the core, so the PR 5
  inventory now reports its four moved files only: **40 tests / 123 assertions**.
- **Step 4B PR 6 — branch `feat/core-scoring-extraction` (not merged when this was measured).** The Engine 4
  pure scoring half (`step-4b-pr6`, baseline `1a9d8cf`, 5 modules byte-identical — `configuration`,
  `use-cases`, `effective-score`, `candidate-score`, `build-score` — 42 / 42 across the five batches) moves
  those modules and their five test suites into the core, publishes a seventh namespace `scoring` (14 pure
  keys; `loadScoringModel`, `loadComponentAssessments` and their SQL constants stay runtime), and closes the
  deferred PR 5 ownership gap by moving `retention/retain.test.js` into the core as
  `packages/recommendation-core/test/retention-retain.test.js`. `src/recommendation/scoring/index.js` is
  unchanged and resolves through the five identity shims. Measured at the branch head: `npm run test:unit`
  **794 pass / 0 fail** (was 942 — 148 scoring and retain tests moved out of `src/`), `npm run test:core`
  **622 tests: 620 pass / 0 fail / 2 skipped** (was 473: +148 moved, +1 new `scoring` namespace assertion),
  `npm run test:scripts` **823 pass / 0 fail**, `npm run verify:ownership -- --inventory=pr6` **184 → 184
  tests and 402 → 402 assertions** (6 moved, 3 stayed: `scoring/index.test.js` and the two loader tests),
  `npm run verify:extraction` **PASS 42 / 42**, `node packages/recommendation-core/test/hermetic-run.js`
  PASS, `npm run check:whitespace` PASS.
- **Repo state, 2026-12-12 (CI diet).** `recurring-gates` is **RED** at offer freshness: nightly run
  **49008213145** failed at `check-offer-freshness.js --fail-days=14`, and the four steps after it
  (offer provenance, catalog identity, deferred rules, migration replay) were **SKIPPED** behind it, while
  the DB-backed suite, the round-trip band and the assessment-age warning still reported. Separately, the
  extraction evidence - six L2 characterization replays and seven ownership audits - left every push: a
  scope step runs them only when an extraction path changes (`packages/**`, `src/**`,
  `apps/offer-ingestion/`, `fixtures/`, `extraction-manifest.json`, the two CLIs and their libraries, this
  workflow and its pinning test), and `recurring-gates` runs all thirteen unconditionally, before its data
  gates and with `if: ${{ !cancelled() }}` on each, so neither a red data gate nor a failed install can skip them. `verify:extraction` (provenance), the contract snapshot,
  the compatibility gate, the boundary lint, `verify:docs` and every suite still run on every push.
  Measured here: every step ran, because this change touches the workflow and `scripts/lib`, so the job
  took **113 s**. The saving appears only on a change that touches no extraction path, and **no speedup is
  claimed for this run**.
- **Repo state, 2026-12-13 (nightly repair).** `recurring-gates` is **RED** on `master`: dispatch run
  **49081738031** (2026-12-13T07:25Z, head `bfcc7b3`) failed all **seven ownership audits** with
  `--base=<sha> is not a commit in this repository` — the job's checkout was shallow
  (`actions/checkout@v4` default `fetch-depth: 1`), so the immutable baselines were unreadable — and the
  five data gates (offer freshness, offer provenance, catalog identity, deferred rules, migration replay)
  were **SKIPPED** behind the failures. Scheduled runs **48612522513** (2026-12-10), **48858979536**
  (2026-12-11), **49008213145** (2026-12-12) and **49141735515** (2026-12-13T17:38Z, the same seven
  ownership failures) are all red; the last green scheduled run is **48352112629** (2026-12-09, head
  `523ebde`). Correction to the 2026-12-12 note above, from the run log: **49008213145** failed the
  freshness step with `Cannot find module '@morocco-pc/database-guard'` (MODULE_NOT_FOUND), not with an
  offer-age verdict — the gate moved into `apps/offer-ingestion/` (which declares the guard as a `file:`
  dependency) but `recurring-gates` installs only the root and `apps/api`, so the step cannot resolve it
  there; this is **pre-existing on `master`, independent of the checkout fix, and not repaired here**.
  The fix in this change: `fetch-depth: 0` on the recurring-gates checkout plus `if: ${{ !cancelled() }}`
  on each of the five data gates, both pinned by `scripts/lib/ci-workflow.test.js`; the thirteen evidence
  steps already carried the condition. Dispatch run **49170098048** (2026-12-13T22:04Z) on the PR branch
  `fix/recurring-gates-full-history`, head `03480b3a` — **not on `master`** — confirms it: all seven
  ownership audits PASS, and all five data gates now EXECUTE — offer provenance, catalog identity,
  deferred rules and migration replay PASS (`RESULT: 0 drift`), while offer freshness is still RED on the
  pre-existing MODULE_NOT_FOUND above; the `DB-backed API tests` step answered **20 passed / 0 failed**.
  Update (same day, third commit): that MODULE_NOT_FOUND is repaired in this PR as well — the cause was a
  missing `apps/offer-ingestion` install in `recurring-gates` (runs **49008213145** and **49170098048**
  failed the freshness gate identically), and the new `Install apps/offer-ingestion (offer gate package
  specifiers)` step — pinned by `scripts/lib/ci-workflow.test.js` — supersedes the "not repaired here"
  clause above. R-40's re-open trigger is met and R-40 is **RE-OPENED**; the owner closes it after a green
  recurring-gates dispatch on `master`.
- **Current extraction state:** `packages/recommendation-core/` publishes **nine** namespaces —
  `candidates`, `compatibility`, `filtering`, `assembly`, `ranking` and `retention` (PR #44, `1a9d8cf`),
  `scoring` (PR #45, `0f86f53`), and `explanation` + `offers` (PR #49 merged as `2569647`, PR #50 merged
  as `6fd3122`; the CI gates below were cut at `45133d5`, the PR #47 merge). `test/surface.test.js` and
  `test/export-surface.json` pin them key by key; the old `src/recommendation/**` shims are gone
  (step 6d). `package.json` declares the RFC §11.4 `exports` map as **exactly 11
  static subpaths**: `.` → `src/index.js`, the nine namespaces → `src/<ns>/index.js`, `./errors` →
  `src/candidates/errors.js`, and `./offers` → `src/offers/as-of.js` (there is no `offers/index.js`), with
  no `./package.json` export. **Superseded for the runtime side by the entry below; the sentence was true
  on 2026-11-20 and is kept as the dated measurement it was.**
- **Step 5 — runtime extractions complete and merged (branch `feat/step-5-w3-orchestrator`; PR #72 merged
  2026-11-27, its head re-merged as PR #75 on 2026-11-28 as `a74539a`, the audited code baseline (later commits are documentation-only)).** All 23 runtime-target modules live in `packages/recommendation-runtime/src/` on `master`: the
  eight W1 loaders (`query/`, `candidates/loader.js`, `offers/select.js`,
  `filtering/{context-loader,pipeline}.js`, `scoring/load-*.js`), the five W2 persistence modules
  (`persistence/`: `persist-ranked`, `persist-pass-facts`, `persist-rejections`, `validate-selected`,
  `validate-rejections`), and the eight W3 orchestrator modules (`orchestrator/`: `run`, `snapshot`,
  `full-run`, `commit`, `swap-preview`, `swap-commit`, `compute`, `index`). Every old path in
  `src/recommendation/**` was an identity re-export shim **until step 6d deleted all 57 of them** (R-35,
  PR #88 repointed the last consumers first), and `npm run verify:extraction` reports
  **79 blob-identical moves plus 4 recorded edits** across 13 batches (the step-5 scope is 70 moves in the 12 batches before offer-ingestion; W3's batch `step-5-w3-orchestrator`
  on baseline `598e442`: 4 blob-identical + 4 recorded edits — the step-6c consumer repoints, each proven
  from its edit+record commit pair). The entry point publishes the RFC §11.5 namespaces
  `{ loaders, orchestrator, persistence }` (the third added by W3, when its consumers existed), and
  `package.json` declares the §11.5 `exports` map — `.`, `./loaders`, `./orchestrator`, `./persistence`,
  no `./package.json`, no deep `src` path — proved through Node's resolver from a throwaway consumer by
  `scripts/lib/runtime-package-exports.test.js`. The three composite seam files
  (`src/{candidates,filtering,scoring}/index.js`, unpublished) were the legacy mixed barrels relocated so
  the byte-identical orchestrator's `require('../candidates')` resolved at both depths; that relocation
  was the **owner-approved temporary exception** (Option A, 2026-11-26; RFC §21.4), stated with its
  alternatives in `packages/recommendation-runtime/docs/MIXED_BARRELS.md` §5. **They are DELETED by step 6c
  (PR #87, head `faca77c`, merge commit `f077afa`, merged):** the four orchestrator consumers were repointed first
  through the recorded-edit chain, then the three files and their old-path shims were deleted; the
  composite-lifecycle gate runs **MIGRATED with 0 problems** and the DB acceptance is recorded 2026-12-02
  (runbook §10.8), so R-33 is **CLOSED 2026-12-02**. The resolution is recorded in
  `MIXED_BARRELS.md` §5.4.2 and RFC §21.4. The published
  surface is the one decision A2 approved as written on 2026-11-11 (§11.4/§11.5), so `master` now
  implements an approved contract and what remains is the Step 5 **acceptance review** of that
  implementation, not a ratification of the interface. Measured at the branch commit `caa236f`
  (2026-11-25; the docs-and-comment-only `b0252e0` after it changes no test): `test:unit` **774**,
  `test:scripts` **970**, `test:core` **697** (695 pass / 2 skipped on Windows), `test:runtime` **205**,
  `test:api` **193**, `test:database-guard` **15**. For comparison, the pre-merge `master` = `f1658d9`
  was measured the same way on 2026-11-26 at `test:unit` **774**, `test:scripts` **963** and `test:runtime` **173**
  (that dated figure); the audited code baseline `a74539a` measures **778 / 970 / 697 / 307** for `test:unit`, `test:scripts`, `test:core` and `test:runtime`.
  **DB half recorded 2026-11-29** on tree `ad7c077`: the three suites ran on an isolated seeded branch in
  §5.3 order, exited 0 and left residue 0 (the Step 5 database-acceptance runbook §10 records four
  deviations). The §11.5 surface
  acceptance review and its characterization/provenance record are **recorded 2026-11-29** on tree `970af61`
  (`docs/archive/acceptance/step-5-runtime-surface-acceptance.md`), closing R-34. **Step 6 is executed:** the composites are deleted (R-33 CLOSED 2026-12-02), `apps/api/src/engine.js` imports the engine and the guard by package specifier (step 6b, PR #83), and **6d deleted the 57 old-path identity shims plus `src/recommendation/core-entry.js` (R-35 CLOSED 2026-12-04)** — `test:runtime` 302 → 284, `verify-docs` check 6 rewritten to the post-shim invariant. Nothing is deployed: the image has only been built and booted in CI.
- **CI boundary gates (2026-11-20).** One contract, `scripts/lib/core-approved-interface.js`, is enforced
  by both sides: `scripts/lib/core-package-surface.test.js` compares the declared `exports` map as a
  whole (a missing, additional or wrongly mapped subpath fails; `./package.json` is rejected by name even
  when its file exists), checks every namespace's RFC exports, and **realpaths** every target so it must
  stay inside the package — a symlink escape fails and a nonexistent target fails closed.
  `.github/workflows/api-image.yml` bind-mounts that same module read-only and calls
  `runContainerGate`, which self-tests **six** tampered maps inside the container (including an
  unauthorized subpath pointing at an existing valid file) before requiring `engine.js`.
  `scripts/lib/ci-workflow.test.js` pins this wiring and forbids a literal namespace list; the
  assessment-age step stays nightly-only with `continue-on-error: true`, `set +e`, `::warning`, and never
  passes `--strict`. The explanation batch's provenance steps (`check:characterization:pr7` and
  `verify:ownership -- --inventory=pr7 --base=2683713`) run by name in `unit-and-docs`.
- **Runtime harness CI (2026-11-20).** `npm run test:runtime` runs `assert-discovery.js` (exit 1 when a
  required suite is absent, so a glob that matches nothing cannot pass vacuously) and then
  `node --test "packages/recommendation-runtime/test/*.test.js"`; it is a named `unit-and-docs` step, and
  the package declares no dependencies and touches no database.
- **Integrated measurement (2026-11-20).** On the rebased tree (`master` `6fd3122`, the PR #49 +
  PR #50 merge, plus this branch at `36641c1`), measured from the **Node 22 `ci` log** (run 44833739534,
  head `36641c1`): `test:scripts` **894 / 0 / 0**, `test:unit` **726 / 0 / 0**,
  `test:core` **697 tests: 697 pass / 0 fail / 0 skipped / 0 cancelled**, `test:api` **193 / 0 / 0**,
  `test:database-guard` **15 / 0 / 0**, `test:runtime` **85 / 0 / 0**, hermetic run **697 / 0 / 0**,
  `verify:extraction` PASS **47 / 47**, every `check:characterization` pr2–pr7 OK, and every
  `verify:ownership` inventory PASS. `test:scripts` grew from **867** pass / 27 suites on `master`
  `6fd3122` to **894** pass / 30 suites here (the new `core-package-surface.test.js` contract plus the
  added CI-wiring assertions), and `test:runtime` grew from 61 at PR #50's `89e761d` to 85 at its merged
  head. The core's 697-test
  total is the same on Node 24 (Windows) and Node 22 (Ubuntu); the split is not. On Ubuntu CI all 697
  pass; on this Windows checkout the two symlink/junction cases are SKIPPED (695 pass / 2 skipped),
  because the platform refuses the file symlinks they need. CI is the authoritative figure for a merge
  decision; a local Windows run must never be reported as 697 passed.
- **C7 — runtime package in the API image (2026-11-20).** `apps/api/Dockerfile` copies
  `packages/recommendation-runtime/package.json` and `src/` after `npm ci`, `.dockerignore` keeps
  `test`/`docs` out, and `api-image` triggers on `packages/recommendation-runtime/**` on push and PR.
  The image gate asserts presence (`package.json`, `src/index.js`, no `test/` or `docs/`) and
  loadability by path, and deliberately does NOT pin the W0 empty surface. Root `npm ci` is not
  linkage: the root manifest has no `workspaces` and no dependency on the package, so a bare
  `require('@morocco-pc/recommendation-runtime')` stays `MODULE_NOT_FOUND` and only
  `/app/packages/recommendation-runtime` resolves. Negative proof: **UNVERIFIED** —
  `api-image.yml` has no negative-build step and the image run's log contains no `c7-neg` evidence, so
  the absent-COPY failure mode (the presence gate exits 1 and `require` raises `MODULE_NOT_FOUND`) is a
  design argument, not a measurement.
- Doc gates: `gen-decision-index --check` **0**, `verify-docs --offline` **0**,
  `gen-schema-reference --check` **0**.
- `check-catalog-identity.js` **PASS on all three**: shared 113 of 113, TEST 113 of 113 and EU 113 of
  113 after the 2026-11-02 upgrade (EU was 100 of 100 before it). Restore points:
  `shared-backup-pre-028-20261102-1300`, `eu-backup-pre-028-20261102-1312`, and for the whole EU
  upgrade `eu-backup-pre-upgrade-20261102-1427` (`br-divine-king-b97uxsr5`).
- EU after seeds 023–028 (dated measurement): **113 products, 84 families, 24 variants, 114 offers, 319 assessments, 22
  cooler socket rows, 7 `scoring_model` rows (6 ACTIVE), identity gaps 0**, ledger at 23. **Seed 029
  adds `launch-v2@2.5.0`, so the repo intent is 8 rows (7 ACTIVE).** Owner-observed 2026-12-09
  (read-only): EU is at exactly that state — 8 rows / 7 ACTIVE, ledger 23, and 52 presets at
  `catalog_version` `37103c17c7797a2586ad8a02c6bb034a` — see §3. Parity with
  shared is MATCH on ledger-files, `tables` 44, `schema-shape` 470 (digest `4110c1517a14a0ef` on both
  sides), model pins, product, variant, offer, assessment, model, benchmark and store counts;
  the only differences are the six Layer-4 row DIFFs R-14 tracks, shared vs EU: query 12 vs 52,
  result 16 vs 142, candidate 16 vs 142, component 126 vs 1093, rejection 24 vs 104, preset 0 vs 52
  (the EU side is the deliberate preset shelf, the shared side the demo residue).
- `check-offer-provenance.js` **INCONCLUSIVE** everywhere: 114 seed offers, 0 verified, 2 stores on
  the reserved `example.ma` domain. `check-offer-freshness.js` reports the first SEED expiry at
  **2026-12-01** (24.3 days from 2026-11-06).
- Real passes through `orchestrator.runRecommendation`, `launch-v2@2.4.0` (dated 2026-11-06; the repo
  pin is now 2.5.0 and live state is not verifiable — see §3): GAMING 21 500 @1440p →
  25 builds over 13 distinct (CPU, GPU) pairs, rank-1 score 60.83 at 19 976; OFFICE at 12 000, 20 000
  and 30 000 all return the identical 9 076 build (score 59.60) — `build_score` carries no budget term.
- `node scripts/check-deployed-role.js` — the EU host answers **PASS** (every
  `morocco-pc-api` tagged session authenticated as `morocco_pc_api`). The demo origin answered
  **FAIL** (`neondb_owner`) until it was suspended on 2026-11-06 with deletion pending, so R-05 stays
  open until the service is deleted and the owner password rotated.
- One full pass on the EU origin: **201 in 3209 ms**, 3 builds, `catalog_version
  e9997010de60e49634396970f6b23557`; swap-preview 200 (compatibility PASS, 999 → 1499, total 20 195,
  `within_budget: false`); everything deleted back to **0/0/0/0/0/0**. The 3209 ms is on `plan: free`
  (0.1 CPU), which `render.yaml` says is not the plan to measure the API on.
