# audit/ — read-only engine audit (2026-11-30)

How this folder was produced, how to reproduce every number, and what each file is.
Nothing here was committed, deployed or migrated. No file outside `audit/` was modified
(`git status` shows exactly `?? audit/`).

## Read-only guarantees

- Every database statement runs inside **one** `BEGIN TRANSACTION READ ONLY` on the shared
  dev database; each script ends with `ROLLBACK`. A stray write fails instead of mutating it.
- No `recommendation_query`, `build_candidate` or any other row is inserted. The empirical
  phase cannot call `POST /v1/recommendations` (it persists a pass), so it composes the
  engine's own loaders and pure stages in memory instead.
- The HTTP probe uses `fastify.inject` and only **GET** routes: no socket is opened, nothing
  listens, nothing is written.
- `DATABASE_URL` is never printed, echoed or written to a file. Only the variable *name*
  appears in scripts. `.env` is read by Node itself (`--env-file`), never by the audit.

## Reproduce

Prerequisites: `npm ci` at the repo root (the harness uses the engine packages directly) and
a `.env` with `DATABASE_URL` (see `.env.example`).

```bash
# 3A coverage matrix: 108 cells = 3 use cases x 4 resolutions x 9 budgets (~7 min)
node --env-file=.env audit/scripts/coverage-matrix.js --matrix --out=audit/coverage_matrix.csv

# one cell, verbose (builds, totals, distinctness, UNKNOWN pairs)
node --env-file=.env audit/scripts/coverage-matrix.js --use-case=GAMING --budget=15000 --resolution=1440p --dump

# Phase 2 data reality (counts, offers, assessments, rules, quality)
node --env-file=.env audit/scripts/data-reality.js --out=audit/data_reality.json

# 3E swap probe (per-role PASS/UNKNOWN/FAIL for one build)
node --env-file=.env audit/scripts/swap-probe.js --out=audit/swap_probe.json

# gap closure: fail reasons, generation/VRAM facts, swap deltas + timing, memory
node --env-file=.env audit/scripts/close-gaps.js

# the 2160p inversion, measured (retained GPU sets at 12k / 15k / 20k)
node --env-file=.env audit/scripts/vram-hole.js

# HTTP GET latency + real response shapes (inject, no POST)
node --env-file=.env audit/scripts/http-probe.js
```

`close-gaps.js` rewrites `coverage_matrix.csv` in place, appending the `fail_reason` column
(the pre-closure copy is kept as `coverage_matrix.backup.csv`).

## Files

| File | What it holds |
|---|---|
| `REPORT.md` | the audit: map, data reality, empirical results, envelope, capability sheet, gaps, API proposals, risks, backlog, open questions |
| `coverage_matrix.csv` | 108 cells × 26 columns: builds, archetypes, keys, top price/score, % of budget, over-budget, `top3_distinct` + `distinct_pairs`, UNKNOWN pairs, pool/verdict counts, three latency fields, error fields, `fail_reason` |
| `coverage_matrix_detail.json` | per-cell archetypes with components, prices, scores, UNKNOWN counts, reasons, explanations |
| `coverage_matrix.backup.csv` | the matrix before `fail_reason` was appended |
| `api_inventory.csv` | every registered route: schema, success, auth, pagination, notes, source |
| `data_reality.json` | Phase 2 measurements (counts, offers, assessments, compatibility rows, quality checks) |
| `gap_closure.json` | generation-column check, GPU VRAM/price distribution, retention band at 12k/15k/20k, swap timings, memory, fail-reason counts |
| `vram_hole.json` | retained GPU sets and builds at 2160p for 12k/15k/20k — the measured cause of the inversion |
| `budget_boundary.json` | GAMING 7 200–8 000 MAD: where the first build actually appears (7 700) |
| `swap_probe.json` | the first 3E probe (counts + per-option status) |
| `swap_deltas.json` | the same probe with `delta_price`, `delta_performance`, `delta_power_w`, `total_with_swap`, `within_budget` |
| `http_probe.json` | GET p50/p95 per route plus one real response excerpt per route |
| `sample_responses/*.json` (5) | full read-only pass payloads: 25 raw builds, ≤3 archetypes, reasons, explanations, top 10 |
| `evidence/det1..5.json` | five identical-input runs (determinism: composition identical, scores drift ~1e-5) |
| `evidence/pert14900.json`, `pert15100.json` | ±100 MAD perturbation |
| `evidence/top10_*.json` (10) | top-10 builds for the diversity analysis, with cpu/gpu/socket/psu/case ids per build |
| `matrix-run.log` | the matrix run's own log |
| `queries.sql` | the SQL behind every Phase 2 figure, copy-paste runnable |
| `scripts/*.js` | the harnesses above |

## Numbers at a glance (all MEASURED)

- 108 cells: **39** return zero builds, **60** return three archetypes, **0** over budget.
- **61** cells carry ≥1 UNKNOWN compatibility pair (**105** pairs total).
- Arithmetic lower bound for a GPU build: **7 477 MAD** (floor 4 277 + cheapest GPU 3 200), **10 177** at 2160p; the first budget that actually returns a build is **7 700 MAD**.
- Offers: **114/114** `SEED_UNVERIFIED`, no `product_url`, both stores `example.ma`, all prices `2026-11-23`.
- Pass latency (in-process, read-only): p50 **3 658 ms**, p95 **3 838 ms**, max 8 042 ms; compute ≈ 27 ms.
- Memory: peak RSS **58.9 MB**.
- Swap: **104** evaluations, p50 **0.015 ms** — an alternatives list is cheap; the load is not.
