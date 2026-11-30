# morocco-pc — read-only engine audit

**Date:** 2026-11-30 · **Gap-closure pass:** 2026-11-30 (empty-cell fail reasons, the 2160p cause measured, swap deltas, memory, HTTP GET latency — `gap_closure.json`, `vram_hole.json`, `swap_deltas.json`, `http_probe.json`) · **Model served:** `launch-v2@2.4.0` (newest ACTIVE row) · **Catalog digest:** `4c47fd266dac2ce744b64075fcc789a2` · **Database:** shared dev (`neondb`), read-only · **Schema:** migrations `001`–`023`

Every figure is labelled:

- **MEASURED** — produced by a script in this folder, during this audit, against the shared dev database in a `READ ONLY` transaction.
- **DOCUMENTED** — an existing dated measurement in the repository (`CONTEXT.md`, `docs/OPEN_POINTS.md`), quoted as such and not re-measured here.
- **INFERRED** — a reasoning step from the code, with the file:line it rests on.
- **UNKNOWN** — not determinable from this checkout/run; what would settle it is stated.

Nothing was written. No `recommendation_query` row was inserted; the empirical phase composes the engine's own loaders and stages in memory (`audit/scripts/coverage-matrix.js`, header explains why POST cannot be used). Nothing was deployed, and no secret was read or printed (`.env` is only loaded by `node --env-file`).

---

## 1. Executive summary

1. **The engine runs, deterministically in composition, and returns three archetypes for 60 of 108 tested cells.** It is not a stub: 113 products, 24 variants, 319 assessments, 114 offers, real assembly with compatibility rules (MEASURED).
2. **No price it prints is real.** 114/114 offers are `SEED_UNVERIFIED`, `product_url` is NULL on all of them, both stores are `example.ma`, and every price is 7 days old from a single seed write (MEASURED). "Availability" and "store link" cannot be shown honestly today.
3. **The budget→build curve is broken at both ends.** 39/108 cells return zero builds (all GAMING/WORKSTATION cells at 4000–6000), and above ~20 000 MAD the engine saturates: 100 000 MAD returns the same 22 444 build as 30 000 (MEASURED). This confirms and quantifies R-02 (`build_score` has no price/budget term). The arithmetic floor for a GPU build is **7 477 MAD** (budget floor 4 277 + cheapest GPU 3 200), not the 4 277 the API reports as `cheapest_total`; the first budget that actually returns a build is **7 700 MAD** (MEASURED, §2.5).
4. **Diversity fails on the axis users care about.** The top-10 builds at 15 000 @1440p share **one GPU** (Arc B580, 23.6 % of the build); the three archetypes differ mainly by CPU and SSD (MEASURED). Three labelled proposals are technically produced; three *meaningfully different* proposals are not.
5. **Resolution is nearly inert.** GAMING 8000/10000/12000/15000/20000 return **byte-identical** builds for no-resolution, 1080p and 1440p; only 2160p (16 GB VRAM floor) changes anything (MEASURED). An "outcome label" such as *smooth 1440p* cannot be derived from the engine's resolution input.
6. **One-component swap is implemented, not missing.** The preview/commit endpoints exist and the engine evaluator returns per-alternative PASS/UNKNOWN/FAIL (MEASURED: GPU 15 PASS of 23; CPU 10 FAIL of 21 — socket cascade). What is missing is a *list* endpoint: the API answers one candidate per request.

Top 5 blockers for the V1 flow: (a) fictional prices/provenance; (b) zero-build band and budget saturation; (c) diversity collapses onto one GPU; (d) explanations are generic sentences with no trade-off; (e) no alternatives list and no per-build label ("best value"/"max performance"/"upgrade-friendly").

**Corrections to the brief's premises** (all VERIFIED, see §2 and §6):

| Brief said | Reality |
|---|---|
| "no frontend" | `apps/web/` is a Next.js App Router package: wizard (`app/[locale]/configurer`), result page, preset landing pages, FR + AR RTL, SEO helpers, Playwright + Lighthouse budgets (`apps/web/README.md:1-20`) |
| "migrations 001→018" | `001`–`023` (`database/migrations/`); 44 tables, ledger at 23 (`CONTEXT.md` §1) |
| "swap may not be supported" | Implemented: `GET .../swap-preview` and `POST .../swap` (`apps/api/src/routes/recommendations.js:694,853`) |
| "gaming / study / creation" | Engine vocabulary is `GAMING / OFFICE / WORKSTATION`; there is no study or creation profile (`R-17` open) |
| "engine returns THREE proposals" | `selectArchetypes` returns **≤3**, fewer when (CPU,GPU) pairs are not distinct (`select-archetypes.js:18-19`) — measured: 60/108 cells return 3, 9 return 1–2 |
| "catalog ~100 products / 22 GPU variants" | 113 products, **24** variants (23 GPU products), 84 families |

---

## 2. Phase 1 — the system map

### 2.1 Entry points and how to run

| Thing | Command | Source |
|---|---|---|
| Engine tests (no DB) | `npm run test:unit` | `package.json` |
| Pure-core harness | `npm run test:core` | `package.json` |
| API unit tests (no DB) | `npm run test:api` | `package.json` |
| API server | `npm run start:api` (refuses the shared DB unless `API_ALLOW_SHARED=1`) | `apps/api/src/server.js` |
| Web app | `cd apps/web && npm run dev` (port 3210, `/` → `/fr`) | `apps/web/README.md` |
| One pass, read-only | `node --env-file=.env audit/scripts/coverage-matrix.js --use-case=GAMING --budget=15000 --resolution=1440p` | this folder |

The API's only engine door is `apps/api/src/engine.js` (it requires six stage barrels and re-exports them); an import-boundary test enforces that no other API file reaches into `src/recommendation/**` (INFERRED from `apps/api/src/engine.js` header).

### 2.2 API inventory

Full table: [`api_inventory.csv`](api_inventory.csv). Summary: **11 registered routes, 10 in the published contract v1.10.0** (`/v1/docs/json` is served but deliberately undocumented). No authentication anywhere (per-IP rate limit only); the catalog is keyset-paginated on `slug`; every route declares a shared error envelope `{ error, message, details?, request_id? }` (`apps/api/src/contracts/errors.js`).

| Method + path | Writes? | Purpose |
|---|---|---|
| `GET /v1/health` | no | DB status, engine/model identity, catalog version |
| `GET /v1/meta/options` | no | vocabulary the wizard must offer (`use_case`, `resolution`, `priority`, roles, `inputs_applied`) |
| `GET /v1/presets?use_case&currency` | no | landing-page ribbon: budget → `recommendation_id` |
| `GET /v1/catalog/products?role&limit&cursor` | no | catalogue page (derived category, provenance-labelled `from_price`) |
| `GET /v1/catalog/products/:slug` | no | product detail |
| `GET /v1/catalog/products/:slug/price-history` | no | observation series |
| `POST /v1/recommendations` | **YES** | runs and persists a pass; ≤3 builds (archetypes) |
| `GET /v1/recommendations/:id` | no | the same read path as POST |
| `GET /v1/recommendations/:id/builds/:rank/swap-preview` | no | one hypothetical swap |
| `POST /v1/recommendations/:id/builds/:rank/swap` | **YES** | append one derived build |
| `GET /v1/docs/json` | no | OpenAPI document |

### 2.3 Input model vs the product's UI inputs

`CreateRecommendationBodySchema` (`apps/api/src/contracts/recommendations.js`):

| Field | Type / constraint | Engine meaning (MEASURED in the live model configuration) |
|---|---|---|
| `budget_amount` | number, `>0`, `≤ 1 000 000` | hard cap on **sum of selected component prices**; not "≤" enforced as a filter — assembly simply never forms a build above it |
| `currency` | 3 chars, must be in `meta.CURRENCIES` (MAD) | one currency per query; only MAD offers exist (MEASURED: 114/114 `MAD`) |
| `use_case` | string, checked against the ACTIVE model vocabulary → 422 otherwise | `use_case_profiles` key: selects `gpu_policy`, `spend_targets`, `archetype_objectives`. Vocabulary = `GAMING`, `OFFICE`, `WORKSTATION` |
| `resolution` | optional string (`1080p`, `1440p`, `2160p`) | two readers only: VRAM floor 8/12/16 GB, and a GPU spend multiplier 1.0/1.25/1.5 (`retention/targets.js:45-47`) |
| `priority` | optional integer 1–5 | archetype output order; `3` is byte-identical to omitting it (documented in `apps/api/src/inputs.js`) |

**Mapping to the intended UI:**

| UI input | Engine equivalent | Verdict |
|---|---|---|
| gaming | `use_case=GAMING` | Ready |
| study | none. `OFFICE` is the closest profile (iGPU allowed, cheap) | **Gap** — a label change is not enough; `OFFICE` optimises for a different thing |
| creation | none. `WORKSTATION` is GPU+CPU heavy but not creator-calibrated | **Gap** (R-17) |
| budget in MAD | `budget_amount` + `currency=MAD` | Ready, but see §5 envelope |
| optional resolution | `resolution` | Partial: only matters at 2160p (MEASURED §4) |

**Engine inputs the UI would have to expose or hide deliberately:**

- `priority` 1–5 — the only lever on archetype *order*. If the UI does not expose it, the order is the default (BALANCED first for OFFICE/WORKSTATION, PERFORMANCE first for GAMING).
- `resolution` — asking it sets a VRAM floor; at 1080p vs 1440p the answer today is identical, so asking it is user effort with no visible effect (MEASURED).
- `allow_unverified_seed_offers` — **not** a request field on purpose: the API always sets it `true` (`apps/api/src/engine.js`), because the whole catalog is seed data. A client cannot turn freshness back on.

### 2.4 Pipeline stages, files, tunables, hard-coded assumptions

| # | Stage | Where | Key functions | Tunables (live values) | Hard-coded assumptions |
|---|---|---|---|---|---|
| 1 | Query input | `packages/recommendation-runtime/src/query/load-query-input.js` | `loadQueryInput` | — | 8 required roles fixed; `SSD_SECONDARY` excluded; budget parsed from a NUMERIC string |
| 2 | Offer pre-selection | `.../offers/select.js` | `selectOfferPrices` | 30-day freshness window; seed waiver | one cheapest offer per candidate; `price>0`; `availability<>OUT_OF_STOCK` |
| 3 | Candidate pool | `.../candidates/loader.js` + core `candidates` | `loadCandidates`, `selectCandidatePool` | — | category derived from spec presence; GPU is variant-keyed |
| 4 | Compatibility | core `filtering`, `compatibility` | `filterCandidates`, pair evaluators | — | FAIL beats UNKNOWN beats PASS; NULL operand ⇒ UNKNOWN |
| 5 | Candidate scoring | core `scoring` | `computeCandidateScores` | role weights, type weights, `confidence_multipliers` (UNVERIFIED=0), `staleness` 180 d @0.005/day | score 0–100, `neutral_baseline` 50 |
| 6 | Retention | core `retention` | `retainTopKPerRole`, `computeRoleTargets`, `computeBudgetFloor` | `top_k_per_role` 5, `top_k_by_role.CPU` 10, band tolerance 0.15, ceiling 2.0 | cheapest-per-role reservation (Decision 27) |
| 7 | Assembly | core `assembly` | `assembleBuildsForRecommendation` | `max_builds_per_query` 25, `max_builds_per_pair` 2 | deterministic DFS in `EXPANSION_ORDER`; VRAM floor; GPU policy |
| 8 | Build scoring | core `scoring` | `computeBuildScores` | `unknown_compat_penalty` 5, `no_evidence_penalty` 10 | **no price/budget term** (R-02) |
| 9 | Ranking / archetypes | core `ranking` | `rankBuilds`, `selectArchetypes` | `PERFORMANCE_FLOOR` 0.85; `archetype_objectives` GAMING .2/.3/.5 | ties break on `product_id` ASC |
| 10 | Explanation | core `explanation` | `explainSelection`, `deriveReasons` | — | prose + reason codes; codes are **not persisted** (R-18) |
| 11 | Persistence | `.../orchestrator/commit.js` | `runRecommendationCommit` | — | one write transaction |

Currency is a per-query string with **no conversion**; the build total is a plain sum of `selected_price` in that currency. Nothing about OS, assembly, shipping or peripherals is modelled — "budget" means *parts only* (MEASURED: build totals equal the sum of the 8 component prices in `sample_responses/*.json`).

### 2.5 Budget semantics (what the code actually does)

- **Which price:** `store_offer.price` for the cheapest eligible offer per candidate (Stage 1), carried through assembly. Not a reference/MSRP price.
- **Hard cap?** Assembly emits a build only if the sum fits; measured: `over_budget_builds = 0` in all 108 cells.
- **The floor is not a feasibility answer.** `computeBudgetFloor` sums `BUDGET_FLOOR_ROLES` — every role **except GPU** (`gap_closure.json.budget_floor_roles`), because the Step 3 GPU policy may omit one. For a GPU-required use case the arithmetic lower bound is `floor + cheapest GPU meeting the VRAM floor`: **7 477 MAD** at 1080p/1440p (4 277 + 3 200) and **10 177 MAD** at 2160p (4 277 + 5 900). That bound is necessary, not sufficient: MEASURED (`budget_boundary.json`), `within_budget` reads `true` at GAMING 5 000, 6 000, 7 200, 7 500 and 7 600 — all returning zero builds — and the **first build appears at 7 700 MAD** (1 build, 7 677 MAD); 7 800 gives 3, 7 900 gives 4.
- **Budget is not an objective:** `build_score` has no budget term (code: `packages/recommendation-core/src/scoring/build-score.js`; evidence: identical 9 076 build at OFFICE 12 000/15 000/20 000/30 000, MEASURED).
- **Currency:** `MAD` only, no FX, no rounding policy beyond NUMERIC storage.

### 2.6 Schema summary

44 tables (MEASURED `information_schema`). Layers as documented: catalog (`product`, `product_variant`, `product_family`, 8 `<role>_spec` tables, compatibility tables), assessment (`component_assessment`, `benchmark*`, `scoring_model`), market (`store`, `store_offer`, `price_history`), recommendation (`recommendation_profile|query|result|preset|swap`, `build_candidate`, `build_component`, `build_rejection`).

Row counts (MEASURED, shared dev):

| Table | Rows | Table | Rows |
|---|---|---|---|
| `product` | 113 | `component_assessment` | 319 |
| `product_variant` | 24 | `store_offer` | 114 |
| `product_family` | 84 | `store` | 2 |
| `recommendation_query` | 12 | `price_history` | 114 |
| `recommendation_result` | 16 | `build_candidate` | 16 |
| `recommendation_preset` | **0** | `benchmark_result` | 2 |

`recommendation_preset` is **empty on the shared database**; `CONTEXT.md` records 52 rows on the EU database (DOCUMENTED). So the preset ribbon is not testable from this checkout's DB.

---

## 3. Phase 2 — data reality

All MEASURED on 2026-11-30.

### 3.1 Catalog coverage

| Category | Products | Variants | Thin? |
|---|---|---|---|
| GPU | 23 | 24 | ok |
| CPU | 22 | — | ok |
| STORAGE | 17 | — | ok |
| MOTHERBOARD | 11 | — | borderline |
| PSU | 11 | — | borderline |
| MEMORY | 10 | — | thin |
| CASE | 10 | — | thin |
| COOLER | 9 | — | thin |

No category is empty. Every product resolves to a derived category (0 uncategorised). Manufacturers: 31, dominated by MSI (27) and AMD (19); the tail is one product per brand.

**No product-generation column exists** (MEASURED: `information_schema` has only `cpu_spec.pcie_generation`, `motherboard_spec.pcie_slot_generation`, `ssd_spec.pcie_generation` and `benchmark.frame_generation_enabled`). The brief's "counts per brand/generation" therefore has no answer from this schema: generation would have to be derived from the GPU chipset name or added as a column.

GPU VRAM distribution (MEASURED — it decides 2160p feasibility): 8 GB × 7 variants (3 200–5 349 MAD), 12 GB × 5 (3 299–9 000), **16 GB × 11 (5 900–17 499)**, 32 GB × 1 (39 990). The cheapest 16 GB card is the ASROCK RX 9060 XT at **5 900 MAD**.

**The thinness that matters is not row count but compatibility breadth:** 22 coolers ↔ sockets pairs, 21 CPU↔motherboard pairs (of which 3 FAIL, 1 CONDITIONAL), and exactly one GPU clears the 16 GB floor needed for 2160p at low budgets (see §5).

### 3.2 Pricing and offers

| Fact | Value |
|---|---|
| Offers | 114 for 113 products → **1.01 offers/product** (112 products with 1, one with 2) |
| Provenance | `SEED_UNVERIFIED` **114 / 114**, `VERIFIED` 0 |
| Store links | `product_url` NULL **114/114**; `seller_name` NULL **114/114** |
| Stores | 2 — `Seed NextGamer`, `Seed UltraPC`, both `https://example.ma/...` |
| Stock | `IN_STOCK` 114/114 (no other state exists in the data) |
| Currency | `MAD` 114/114 |
| Freshness | every `last_checked_at` = **2026-11-23** (7 days old, 114/114). 30-day window closes **2026-12-23** |
| Price range | 350 MAD (cheapest cooler) → 39 990 MAD (priciest GPU) |

**Coverage is 100 % and meaningless at the same time**: every product has exactly one price, so every build is decided by 8 numbers, and a missing/cheap/stale row is immediately decisive. There is no stock variation, no condition field in use, no warranty field, and no link a user could click.

### 3.3 Assessments

319 rows over 112 of 113 products. Dimensions are **rows by type**, not columns:

| Type | Rows | Avg score | Range | NULL scores |
|---|---|---|---|---|
| VALUE | 105 | 66.5 | 55–76 | 13 |
| QUALITY | 103 | 73.7 | 58–88 | 4 |
| PERFORMANCE | 73 | 76.3 | 48–95 | 3 |
| THERMALS | 17 | 83.4 | 76–88 | 0 |
| EFFICIENCY | 11 | 75.5 | 64–85 | 0 |
| UPGRADEABILITY | 10 | 73.3 | 58–92 | 0 |

Confidence: MEDIUM 148, LOW 84, HIGH 81, CONFIRMED 6 — i.e. **73 % of the model's inputs are LOW/MEDIUM confidence**, and the live `confidence_multipliers` scale LOW to 0.3. Labels: Good 165, Average 90, Great 37, **Unrated 20**, Poor 7.

The gaps that shape builds: PERFORMANCE exists for 72 of 113 products (so CPU/GPU-heavy scoring is partial), THERMALS for 17 (coolers/cases), EFFICIENCY for 11 (PSUs), UPGRADEABILITY for 10 (motherboards) — exactly the roles the "built to last" archetype would need.

**Sanity check against public knowledge:** spot values are *plausible but coarse* — `PERFORMANCE` 48–95 with avg 76 puts a Ryzen 9 5950X and a Ryzen 5 5500 within ~15 points of each other, which cannot be right on a 0–100 scale (MEASURED spread in `sample_responses/gaming_15000_1440p.json`: the 5950X build scores 54.2, the 5500 build 53.3 — a 0.9 point difference for a 3× CPU). That is the single largest explanation for the diversity failure in §4.

### 3.4 Compatibility rules and UNKNOWN

| Rule family | Rows | PASS | FAIL | CONDITIONAL | UNKNOWN |
|---|---|---|---|---|---|
| `cpu_motherboard_support` | 21 | 17 | 3 | 1 | 0 |
| `motherboard_memory_support` | 11 | 11 | 0 | 0 | 0 |
| `cooler_socket_support` | 22 | 22 | 0 | 0 | 0 |
| `platform_memory_support` | 4 | 0 | 0 | 0 | **4 (status NULL)** |
| `case_motherboard_form_factor` | 27 | 0 | 0 | 0 | **27 (status NULL)** |
| `case_radiator_support` | 59 | 0 | 0 | 0 | **59 (status NULL)** |

**Findings:**

- Three rule families store **no status at all** (NULL on every row). Under the project's own "NULL is UNKNOWN" rule, those relationships can never be PASS — they contribute UNKNOWN pairs and the 5-point penalty, and they never block a build.
- Runs confirm it: **61 of 108 cells carry at least one UNKNOWN pair, 105 UNKNOWN pairs in total** (MEASURED). The top build at 15 000 @1440p carries 1 UNKNOWN pair, its motherboard verdict is `UNKNOWN`.
- NULL spec operands also force UNKNOWN: 6/24 GPU variants without `width_slots`, 7/24 without `height_mm`, 2/11 PSUs without connector counts, 1/9 coolers without `max_tdp_watts` (MEASURED; matches R-10, now quantified).

### 3.5 Data-quality issues

| Check | Result |
|---|---|
| Orphans (offers/variants/assessments → product/store) | 0 |
| Duplicate slugs / variant SKUs / (name, manufacturer) | 0 / 0 / 0 |
| Prices per category (min–median–max) | CASE 849–949–1 699 · COOLER 350–799–1 699 · CPU 899–2 049–5 160 · GPU 3 200–8 495–39 990 · MEMORY 399–1 099–1 400 · MOTHERBOARD 582–1 349–2 649 · PSU 599–999–1 899 · STORAGE 599–800–5 999 |
| Identity | 113/113 `ean_gtin` NULL, 113/113 `image_url` NULL, 113/113 names still `Seed *` |
| Naming | no inconsistency found (0 duplicates), but no real-world identifiers either |

Suspicious prices: the GPU spread (3 200 → 39 990) is plausible for the market; the cooler spread (350 → 1 699, both used in the *same* 15 000 build) drives the "expensive accessories, cheap GPU" pathology in §4.

---

## 4. Phase 3 — empirical results

**Harness:** `audit/scripts/coverage-matrix.js` — one `BEGIN TRANSACTION READ ONLY`, then the real loaders (`loadCandidates` → `selectCandidatePool` → `selectOfferPrices` → `loadFilteringContext` → `filterCandidates` → `loadComponentAssessments`) and the real pure stages (`computeFromLoaded` → `rankBuilds` → `selectArchetypes` → `explainSelection` + `deriveReasons`). No `recommendation_query` row, no write, `ROLLBACK` at the end. Full data: [`coverage_matrix.csv`](coverage_matrix.csv), [`coverage_matrix_detail.json`](coverage_matrix_detail.json).

### 4.1 Coverage matrix (MEASURED)

108 cells = 3 use cases × 4 resolution settings (none/1080p/1440p/2160p) × 9 budgets.

Legend: **G** ≥ 3 archetypes, all distinct; **A** builds but weak/1–2 archetypes; **R** zero builds.

| Budget (MAD) | GAMING — | GAMING 1080p | GAMING 1440p | GAMING 2160p | OFFICE — | OFFICE 2160p | WORKSTATION — | WORKSTATION 1080p | WORKSTATION 1440p | WORKSTATION 2160p |
|---|---|---|---|---|---|---|---|---|---|---|
| 4 000 | R | R | R | R | R | R | R | R | R | R |
| 5 000 | R | R | R | R | R | R | R | R | R | R |
| 6 000 | R | R | R | R | **G** 5 995 | **G** | R | R | R | R |
| 8 000 | **A** 7 876 (2) | A | **A** (1 build) | R | G 7 826 | G | **A** (1 build) | A | R | R |
| 10 000 | G 9 825 | G | G | R | G 9 076 | G | G 9 875 | G | G | R |
| 12 000 | G 11 775 | G | G | **A** 11 976 (7) | G 9 076 | G | G 11 875 | G | G | R |
| 15 000 | G 14 843 | G | G 13 975 | **R** | G 9 076 | G | G 12 375 | G | G | **G** 14 976 |
| 20 000 | G 19 343 | G | G 19 976 | G 19 976 | G 9 076 | G | G 14 843 | G | G 19 976 | G 19 976 |
| 30 000 | G 26 944 | G | G 26 944 | G 29 476 | **A** 9 076 (2) | A | G 22 444 | G | G 19 976 | G 19 976 |

(Every OFFICE 1080p/1440p cell equals the OFFICE "—" cell: OFFICE allows an iGPU, so no VRAM floor applies.)

**Empty cells now carry a reason.** `coverage_matrix.csv` has a `fail_reason` column (derived, not an engine code): **8** cells `BUDGET_BELOW_FLOOR(4277)`, **12** `BUDGET_BELOW_FLOOR_PLUS_GPU(7477)`, **8** `BUDGET_BELOW_FLOOR_PLUS_GPU(10177)`, **4** `BUDGET_BELOW_FLOOR(4777)` (OFFICE), and **7** `POLICY_NO_COMBINATION` (budget clears the arithmetic lower bound but retention/assembly produced nothing) — 39 total. `gap_closure.json` holds the counts and the definition of each code.

**Aggregates:** 39/108 cells have zero builds; 69 have ≥1; 60 have exactly 3 archetypes. GAMING 419 builds / 36 cells, OFFICE 504/36, WORKSTATION 424/36. `over_budget_builds = 0` everywhere.

**The three pathological regions, all MEASURED:**

1. **Zero-build floor.** GAMING and WORKSTATION build nothing at 4 000–6 000 MAD at any resolution; at 8 000 GAMING returns 4 builds (no res), 2 (1440p), 1 (2160p) and WORKSTATION returns exactly 1. This confirms R-09 ("zero-build band between 4 277 and ~7 877") and extends it: the band is use-case dependent (OFFICE builds at 6 000).
2. **Non-monotonic 2160p hole — now MEASURED, not inferred.** GAMING 2160p: 0 builds at 8k and 10k, **7 at 12k, then 0 again at 15k**, 25 at 20k. WORKSTATION 2160p: 0 up to 12k, then 20 at 15k. `vram_hole.json` replays the pass and dumps the **retained** set:
   - at **12 000** retention keeps 5 GPUs — 3 200 (8 GB), 3 299 (12 GB), **5 900 (16 GB)**, 10 900 (16 GB), 11 500 (16 GB) — so floor 4 277 + 5 900 = 10 177 ≤ 12 000 and all 7 builds use the 5 900 card;
   - at **15 000** the GPU target rises to 8 550 ± 15 % (7 267–9 833) and the 5 900 card **falls out of the retained set**; the five slots go to 3 200 (8 GB), 3 299 (12 GB), 9 000 (12 GB), 10 900 (16 GB), 11 500 (16 GB), so floor + cheapest retained 16 GB = 4 277 + 10 900 = **15 177 > 15 000** → 0 builds;
   - at **20 000** 10 900 is still retained → 15 177 ≤ 20 000 → 25 builds.
   The mechanism is the fixed per-role cap (`top_k_per_role` 5) plus the budget-scaled price band: a budget increase raises the band past the only affordable 16 GB card and evicts it. Nothing warns the user, and `budget_floor.within_budget` still reads `true` at 15 000.
3. **Saturation.** GAMING 100 000 → 25 builds, top **22 444** (22.4 % of budget). OFFICE 12k/15k/20k → the identical 9 076 build; 30k → 2 archetypes of the same build. WORKSTATION 20k and 30k @1440p → identical 19 976. The engine's ceiling is ~22–30k of components, and it cannot spend more.

**Resolution is inert below 2160p** (MEASURED): GAMING no-resolution, 1080p and 1440p return identical top builds and archetype keys at 8k, 10k, 12k, 15k and 20k (e.g. 11 775 at 12k in all three). The only reader that changes an answer is the VRAM floor (16 GB at 2160p).

### 4.2 Diversity and ranking (MEASURED)

Per-cell "top 3 meaningfully different" (≥2 of {CPU, GPU, platform, PSU class, case} differ, or ≥10 % price gap): **59 of the 60 three-archetype cells have at least one qualifying pair**; **one cell has none** (WORKSTATION 2160p @15 000 — 20 builds, all three labelled `WEAK[cpu]`); the other 48 cells cannot be judged at all (39 return zero builds, 9 return fewer than three archetypes). The modal pattern is *CPU differs, GPU identical*.

Top-10 inspection (10 representative cells, [`evidence/top10_*.json`](evidence/)):

| Cell | builds | distinct (CPU,GPU) pairs | CPUs | GPUs | boards | sockets | price range |
|---|---|---|---|---|---|---|---|
| GAMING 15 000 @1440p | 10 | 6 | 6 | **1** | 3 | 3 | 11 375–14 843 |
| GAMING 20 000 @1440p | 10 | 6 | 4 | 3 | 3 | 3 | 12 375–19 976 |
| GAMING 30 000 | 10 | 6 | 3 | 2 | 2 | 2 | 13 543–26 944 |
| GAMING 10 000 | 10 | 6 | 4 | 2 | 3 | 3 | 9 726–9 993 |
| OFFICE 20 000 | 10 | 6 | 6 | 1 | 3 | 3 | 9 076–17 337 |
| WORKSTATION 20 000 @1440p | 10 | 7 | 4 | 2 | 3 | 3 | 13 543–19 976 |

**Why diversity is poor — code path, not tuning.** `selectArchetypes` claims one (CPU,GPU) pair per archetype and `max_builds_per_pair` is 2, so the pool is structurally ~5–7 pairs; the top 10 therefore always contains 6–7 pairs with one GPU repeated. Within a cell the archetypes differ almost only in CPU/SSD because:

- PERFORMANCE/BALANCED/VALUE are chosen by `build_score`, and `build_score` has **no price term** (R-02) — VALUE is not actually cheaper, it is a lower-scoring build with a cheaper CPU;
- assessment scores are compressed (5950X 54.2 vs 5500 53.3, §3.3), so "max performance" is not measurably more performant;
- GPU spend targets (38 % for GAMING) are applied at retention, but the *chosen* build at 15 000 spends 23.6 % on a 3 299 GPU and 1 699 + 1 699 on cooler and case — the score prefers thermal/quality assessments of accessories over GPU performance.

**The engine already has the signals for three labelled archetypes**: `STRATEGIES` = PERFORMANCE/BALANCED/VALUE, plus `archetype_objectives` weights per use case, plus per-role target shares. What is missing is an **objective per archetype** (score maximisation, price-per-frame, upgradeability) and a price term. Smallest change that would produce three distinct archetypes: (1) add a budget-utilisation term to `build_score`; (2) give each strategy its own objective function instead of one score + ordering; (3) raise `max_builds_per_pair` or make the pair quota GPU-distinct for the top 3. All three are engine changes with rebaseline cost, not config.

### 4.3 Determinism and stability (MEASURED)

- **Same query 5× (5 separate processes, same DB):** identical builds, prices, archetype keys, component identities, reasons and explanation strings. **`build_score` differs in the 5th significant digit every time** (rank 1: 54.19505388685993 in `evidence/det1.json` vs 54.1949836447565 in `det5.json`, Δ ≈ 7.0e-5) because scoring decays by `staleness.per_day_decay` against the transaction clock. → Composition is cacheable; **scores are not bit-reproducible**, and near-ties can flip.
- **±100 MAD:** `PERFORMANCE` and `BALANCED` unchanged at 14 900 and 15 100; `VALUE` changed SSD only at 15 100 (1TB 999 → 2TB 1 499, total 11 375 → 11 875). Sensitivity is low but not zero, and the change is invisible to the user unless the UI diffs components.
- **Versioning:** the response carries `catalog_version` (digest, MEASURED `4c47fd26…`), `engine_version`, and persists `scoring_model_id`. So a stored pass *is* attributable to a catalog + model + deploy. There is no cache key for "the same answer for the same inputs" beyond the pass id, and `engine_version` defaults to `dev` unless the deploy sets it (R-22 records it as served-but-unconsumed).

### 4.4 Explanations (MEASURED)

Five real payloads: [`sample_responses/`](sample_responses/) (103–141 KB each: all 25 raw builds, the ≤3 archetypes, the reasons and the top 10). Structure: `explanation` is a **single free-text sentence**; `deriveReasons` produces structured codes but they are **not persisted** (R-18) — my harness recomputes them, the API does not serve them.

Verbatim, GAMING 15 000 @1440p rank 1:

> `Ranked 1: best weighted score 54.2; PASS compatibility; 13975 MAD of 15000 MAD budget; GPU PERFORMANCE dominant`

**That sentence is false on its own claim:** in this cell the BALANCED archetype scores **54.47** and is ranked 2, while rank 1 scores 54.19. The rank is the strategy order (`PERFORMANCE` first for GAMING), not score order, so "best weighted score" is wrong whenever another archetype outscores the first.

Reasons: `STRATEGY=PERFORMANCE`, `BUDGET_USED_PCT=93.17`, `GPU_SHARE=0.236`, `DOMINANT_ROLE=GPU`, `INPUT_APPLIED={use_case:GAMING,resolution:1440p,priority:null,gpu_policy:REQUIRED}`.

Assessment for the UI:

- **3 reasons:** yes, derivable (`STRATEGY`, `BUDGET_USED_PCT`, `DOMINANT_ROLE`, `GPU_SHARE`) — but only if the UI recomputes them; the stored payload has prose only.
- **1 trade-off:** **no**. There is no trade-off code at all; nothing says "cheaper CPU, same GPU" or "no upgrade path".
- **Compatibility status:** yes (`compatibility_status` per build), and UNKNOWN pairs are counted per build.
- **UNKNOWN warnings:** the count is served; the *which part* is not (no per-pair detail in the recommendation response, only in the swap preview).
- **Accuracy:** the prose is true but generic — "GPU PERFORMANCE dominant" while the GPU is 23.6 % of the build and an equally priced cooler/case sit beside it is *formally* true and rhetorically misleading. No hallucination; no specificity either.

### 4.5 One-component swap (MEASURED)

Probe: `audit/scripts/swap-probe.js` → [`swap_probe.json`](swap_probe.json). Cell: GAMING 15 000 @1440p, the **BALANCED** build (12 375 MAD, score 54.47 — rank 1 of the score-ordered top-10, rank 2 of the archetype list). The probe records **price only**: its `note` states that no performance or power delta is computed. Alternatives are the live candidate pool for that role, each judged by the engine's own `evaluateBuildReplacement`.

| Role | Alternatives | PASS | UNKNOWN | FAIL | Cascade in practice |
|---|---|---|---|---|---|
| GPU | 23 | 15 | 6 | 0 | none — GPU swaps are safe; 6 carry UNKNOWN (case clearance/PSU) |
| SSD_BOOT | 16 | 16 | 0 | 0 | none (no relationship keys) |
| CPU | 21 | 10 | 1 | **10** | socket + cooler: 10 alternatives FAIL |
| MOTHERBOARD | 10 | 2 | 0 | **8** | socket: 8 FAIL |
| RAM | 9 | 5 | 0 | **4** | memory type/generation: 4 FAIL |
| PSU | 10 | 7 | 2 | 1 | wattage/connectors |
| CASE | 9 | 8 | 1 | 0 | form factor/clearance |
| CPU_COOLER | 8 | 4 | 4 | 0 | socket/TDP; 4 UNKNOWN |

`alternatives_evaluated` counts every pool entry, including the ones the evaluator **refuses**: 2 of the 23 GPUs are REJECT candidates (not previewable by design), so 21 were scored (15 PASS + 6 UNKNOWN).

**Deltas and latency (MEASURED, `swap_deltas.json`).** Every alternative now carries `delta_price`, `delta_performance` (the PERFORMANCE assessment delta the engine itself scores with) and `delta_power_w` (GPU `board_tgp_watts`, CPU `tdp_watts`, PSU `rated_wattage`). Coverage: performance deltas exist for **CPU, GPU, RAM, SSD only** (0 for motherboard, case, cooler — no PERFORMANCE assessment on those roles); power deltas for GPU, CPU, PSU only. The GPU list is the clearest evidence of assessment compression: across 21 evaluable GPUs from 3 200 to 16 499 MAD, `delta_performance` spans **0 to +2 points**. Latency: **104 evaluations**, p50 **0.015 ms**, p95 **0.046 ms**, max 0.19 ms — the whole 8-role alternatives list (**3 ms**) is noise next to one load (**4 961 ms**), so an alternatives endpoint costs one read, not N.

**Answer to E as asked:** the "re-validate the whole build" half **exists and is correct** (preview + commit). The "list compatible alternatives with deltas" half **does not exist as an endpoint** — the API answers one candidate per request, so a UI must loop over the catalogue and call the preview N times (N ≈ 10–23 per role, each ≈ a pass's read half). Latency per preview is INFERRED from the pass read half: ~3.9 s on this connection (MEASURED p50 pass latency 3 658 ms), so a 20-alternative list is ~20 HTTP round trips today.

### 4.6 Performance and robustness (MEASURED)

| Metric | Value | Caveat |
|---|---|---|
| p50 pass latency (in-process, read-only) | **3 658 ms** | dominated by DB round trips (load median 3 653 ms; assemble median 7 ms, max 17.6 ms) over the internet to Neon; the engine's own compute is ~10–20 ms |
| p95 / max | 3 838 ms (nearest-rank) / 8 041 ms | linear-interpolated p95 is 3 921 ms; first cell pays connection setup |
| API latency, `POST /v1/recommendations` | **DOCUMENTED** 3 209 ms on the EU free plan (0.1 CPU); R-08 says a real figure needs `0.5c-512mb` | not re-measured (a POST writes) |
| API latency, GET routes (MEASURED, `fastify.inject`) | health 149 · meta/options 150 · presets 495 · catalog list 151 · product detail 445 · price-history 296 · recommendation read 300 ms (p50, 15 iterations each) | in-process, no socket, no POST; every figure is one Neon round trip plus serialization |
| Memory | **MEASURED**: RSS 54.7 MB before → 58.6 MB after a pass; heap used 11.3 MB; peak RSS **58.9 MB** | `gap_closure.json.memory`; one pass, one process |
| DFS timeout | none observed | 108/108 cells completed; `max_builds_per_query` 25 caps the walk |

**Impossible / hostile inputs:**

| Input | Result |
|---|---|
| budget 500 MAD | 0 builds, `budget_floor.cheapest_total = 4 277`, `within_budget: false` (clean, explainable) |
| budget 1 000 000 MAD (API max) | 25 builds, top 22 444 → silently "budget ignored" (the real failure mode) |
| budget 100 000 | same, 22 444 |
| `use_case: "STUDY"` | **engine accepts it and returns 25 builds, top 11 875** — there is no vocabulary guard in the engine; only the HTTP route rejects it (422, `apps/api/src/routes/recommendations.js:535`) |
| missing `use_case` | `MISSING_REQUIRED_FIELD` field `use_case` |
| budget 0 / `"12000"` (string) | `INVALID_FIELD_VALUE` field `budget_amount` (two distinct messages) |
| `currency: "EUR"` | engine validates the shape, then fails `EMPTY_CANDIDATE_POOL` (no EUR offers); the route 422s first |
| missing currency | `MISSING_REQUIRED_FIELD` field `currency` |

Error messages are precise and field-scoped (`{ error, message, details:[{field,message}] }`) — good enough for form-level UI copy; but `EMPTY_CANDIDATE_POOL` ("No candidate has an eligible offer") is the wrong message for "your budget is too low", which is what a user with 500 MAD needs to read.

---

## 5. Supported envelope — what to expose today

**Trustworthy (engine returns 3 distinct-ish archetypes, prices consistent):**

| Use case | Budgets | Resolutions | Note |
|---|---|---|---|
| GAMING | 10 000 – 30 000 | none / 1080p / 1440p | 15 000 @1440p is the best-populated cell |
| GAMING | 20 000 – 30 000 | 2160p | only above 20k |
| WORKSTATION | 10 000 – 30 000 | none / 1080p / 1440p | 12 000 is the practical floor |
| WORKSTATION | 15 000 + | 2160p | 15k is thin (20 builds, weak distinctness) |
| OFFICE | 6 000 – 20 000 | any | builds everywhere, but **budget-insensitive** above ~9 000 |

**Must NOT be exposed without a guard:**

- any GPU use case below **7 700 MAD** — the first budget that returns a build (MEASURED: 7 600 → 0, 7 700 → 1 at 7 677, 7 800 → 3). The arithmetic bound is 7 477 MAD, but 7 500/7 600 also return zero while `within_budget` reads `true`.
- **GAMING 2160p between 8 000 and 15 000** — zero or non-monotonic (7 builds at 12k, 0 at 15k). Below **10 177 MAD** no 16 GB GPU fits at all; at 15 000 retention evicts the 5 900 MAD 16 GB card (§4.1, measured). Safe 2160p exposure starts at **20 000**.
- **WORKSTATION 2160p below 15 000**.
- **budget > 30 000** (saturation: the answer stops changing; a user paying 60 000 gets a 22 444 build).
- **"study" / "creation"** as labels — no profile exists; mapping them to OFFICE/WORKSTATION is a product decision, and the engine will not optimise for creator workloads.
- **resolution 1080p vs 1440p** as a *differentiating* choice — today the answers are identical; asking is friction without value.

---

## 6. Capability sheet for the frontend

| Frontend feature | Engine support | Evidence | What the UI can safely show | Gap to close |
|---|---|---|---|---|
| Need + budget input | **Ready** | `CreateRecommendationBodySchema`; vocabulary via `GET /v1/meta/options` | budget slider ≥ 8 000 MAD; use case from `inputs_applied` vocabulary | a "study/creation" mapping decision |
| Budget feasibility message | **Partial** | `budget_floor` with `cheapest_total` + `within_budget`; measured 4 277 floor vs 0 builds at 6 000 | "cheapest compatible build ≈ 4 277 MAD" — *not* "you can build at 4 277" | a real feasibility answer (floor = build existence) |
| 3 distinct proposals | **Partial** | 60/108 cells → 3 archetypes; top-3 differ mostly in CPU (measured) | 3 labelled cards, honest about sharing a GPU | engine: budget term + per-archetype objective (§4.2) |
| Outcome label ("smooth 1080p") | **Missing** | no performance-prediction stage anywhere in `src/` | none — do not invent one | a benchmarking/prediction model (R-01 first) |
| Total price in MAD | **Ready** | `total_price` = sum of 8 `selected_price`; 0 over-budget builds | exact number + "hors OS/assemblage" | — |
| Price freshness | **Missing (honest)** | 114/114 offers `SEED_UNVERIFIED`, all 2026-11-23; API always waives the 30-day rule | "prix indicatifs" disclaimer (`DISCLAIMER` constant) | real ingestion (R-01) |
| Availability badge | **Missing** | `availability` is `IN_STOCK` on 114/114 — no variation | nothing; showing "in stock" would be a fiction | stock ingestion |
| Store links | **Missing** | `product_url` NULL on 114/114; stores are `example.ma` | none | `store` rows for real retailers + URL capture |
| Reasons + trade-off | **Partial** | `explanation` string + `deriveReasons` codes (not persisted, R-18) | 3 reasons if recomputed; **no trade-off exists** | trade-off code + persist reasons |
| Compatibility badge | **Ready** | `compatibility_status` per build; UNKNOWN counted | PASS/CONDITIONAL/UNKNOWN badge | per-pair detail only in swap preview |
| One-component swap | **Partial** | preview + commit implemented; 8 roles; measured PASS/FAIL per alternative; an alternatives list costs **3 ms** of engine time after one 4 961 ms load | "swap this GPU" with re-validation after the fact | alternatives-list endpoint; cascade warnings before submit |
| Compare view | **Missing** | no endpoint, no client shape | nothing | derive from 3 archetypes (client-side) |
| Shareable result URL | **Ready** | `GET /v1/recommendations/:id` is public and stable; a real call returned 200 / 5 127 B / 300 ms p50 (`http_probe.json`); `catalog_version` recorded | `/resultat/<id>` page | — (web app already has saved/result routes) |
| PDF / WhatsApp export | **Missing** | nothing in the API | browser print of the result page | client-side export |
| Pre-rendered SEO landing pages | **Partial** | `recommendation_preset` **0 rows on shared** (52 on EU, DOCUMENTED); `GET /v1/presets` **requires both `use_case` and `currency`** (422 otherwise, measured) and returns an empty 87 B list in 495 ms | only budget bands that exist | generate presets for the shared/preview DB |
| FR / AR explanations | **Missing** for explanations; **Ready** for vocabulary | `GET /v1/meta/options` already returns French labels ("Jeux vidéo", "Bureautique", "Dirham marocain", priorities 1–5) — no Arabic; the explanation sentence itself is English-only and server-side | FR/AR must be client-side templates over reason codes | i18n over `deriveReasons`, not over prose |

---

## 7. Data gaps, ranked by user impact

| Rank | Gap | Impact | Effort | Minimum viable fix |
|---|---|---|---|---|
| 1 | No real offers (0/114 provenance, no URL, `example.ma`) | The product cannot show a price or a link honestly | **L** | ingest 1 retailer (identity via operator `product_slug` + `variant_sku`, per R-01's decided route) for the 30 roles the engine actually retains |
| 2 | Prices frozen at one seed instant (all 2026-11-23) | 30-day window closes 2026-12-23; then the API's seed waiver is the only thing keeping builds alive | S (with 1) | one refresh run + `check-offer-freshness --fail-days=14` |
| 3 | Assessment compression (PERFORMANCE spread 48–95, 5950X vs 5500 = 0.9 pts) | Directly causes the weak diversity and generic explanations | **M** | recalibrate PERFORMANCE per role from a benchmark set for the ~30 retained parts |
| 4 | NULL rule statuses (90 rows across 3 families) | Rules never PASS; UNKNOWN penalty applied blindly | S | set statuses, or stop counting a NULL-status rule as a pairwise UNKNOWN |
| 5 | NULL spec operands (6 slots, 7 heights, 2 PSU connectors, 1 cooler TDP) | UNKNOWN pairs in a third of cells | S | fill from datasheets (citable) or exclude those parts from the affected rules |
| 6 | Catalog thinness on MEMORY/CASE/COOLER (9–10 each) | Builds repeat the same RAM/case/cooler across archetypes | M | add 5–10 options per thin role, chosen for compatibility coverage |
| 7 | No presets in shared DB | Landing pages serve an empty ribbon locally | S | run `generate-presets.js --target-env` for the preview environment |
| 8 | No images, no GTINs | SEO and trust | M | image pipeline (cols already exist) + MPN/GTIN sourcing (R-15: blocked in this environment) |

---

## 8. API gaps — proposed endpoints

These are proposals, not implemented (read-only audit).

**A. Label the archetypes** (smallest change, biggest UI win) — `POST /v1/recommendations` already returns ≤3 builds; add an additive field:

```json
{
  "id": "…",
  "builds": [
    {
      "rank": 1,
      "strategy_key": "PERFORMANCE",
      "archetype_label": { "key": "MAX_PERFORMANCE", "fr": "Puissance maximale", "ar": "أقصى أداء" },
      "total_price": 13975,
      "build_score": 54.2,
      "compatibility_status": "PASS",
      "price_status": "indicative",
      "components": [ { "role": "GPU", "name": "Intel Arc B580 12 GB", "price_used": 3299 } ]
    }
  ]
}
```

**B. Alternatives list** (the V1 step-3 gap):

```
GET /v1/recommendations/:id/builds/:rank/alternatives?role=GPU&limit=8
200
{
  "role": "GPU",
  "current": { "product_id": "…", "name": "Intel Arc B580 12 GB", "price": 3299 },
  "alternatives": [
    { "product_id": "…", "product_variant_id": "…", "name": "…", "price": 4599,
      "delta_price": 1300, "compatibility": "PASS", "unknown_pairs": 0,
      "cascades": [], "total_with_swap": 15275, "within_budget": false }
  ]
}
```

**C. Swap commit** — exists (`POST …/swap`). Only need the UI to call preview → commit.

**D. Trade-off reason** — additive on the build object:

```json
{ "reasons": [ { "code": "STRATEGY", "value": "PERFORMANCE" },
               { "code": "BUDGET_USED_PCT", "value": 93.2 },
               { "code": "GPU_SHARE", "value": 0.236 } ],
  "trade_off": { "code": "ASSET_SPEND", "value": { "cooler": 1699, "case": 1699, "gpu_share": 0.236 } } }
```

**E. Preset generation for the preview DB** — operational, not a new route: `recommendation_preset` is empty on shared (MEASURED), so `/v1/presets` cannot serve a ribbon there.

---

## 9. Risks

| Risk | Severity | Evidence |
|---|---|---|
| Stale/fictional prices reaching users as if real | **high** | 114/114 SEED_UNVERIFIED; the only protection is the disclaimer string |
| Budget ignored above ~20k (user pays more, gets the same) | **high** | 100 000 → 22 444; OFFICE identical build 12k→30k |
| Zero results inside the advertised budget range | **high** | 39/108 cells; non-monotonic 2160p hole at 15k |
| Diversity promise ("three proposals") | high | top-10 shares 1 GPU; archetypes differ by CPU |
| Score not bit-reproducible (clock decay) | medium | Δ ≈ 1.9e-5 across 5 runs; ranking stable in the sample, unproven at ties |
| UNKNOWN handling surfaces as a silent 5-point penalty | medium | 105 UNKNOWN pairs across 61 cells; NULL-status rules |
| Generic explanations read as marketing filler | medium | measured prose strings |
| Latency | medium | 3.7 s p50 in-process read; DOCUMENTED 3.2 s per POST on a free plan |
| Engine has no vocabulary guard | low (API has one) | `use_case: "STUDY"` → 25 builds |

---

## 10. Prioritised engine backlog for a beta (max 10)

| # | Item | Unblocks |
|---|---|---|
| 1 | Real offers for the ~30 parts the engine retains (1 retailer, `product_slug` identity) | price, availability, store links, freshness |
| 2 | Budget-utilisation term in `build_score` + rebaseline | "max performance for the budget" archetype; fixes saturation |
| 3 | Per-archetype objective (score / price-perf / upgradeability) instead of one score + ordering | 3 genuinely distinct proposals |
| 4 | `archetype_label` on the response (additive) | card titles without engine work |
| 5 | `GET …/alternatives?role=` (one call, engine-evaluated) | V1 step 3 as a list, not 20 round trips |
| 6 | Trade-off reason code + persist `reasons[]` | "1 trade-off" line on the result page |
| 7 | Feasibility answer: cheapest **build** (not floor) + a `NO_BUILD_IN_BUDGET` code | honest budget guard, no zero-result cells |
| 8 | Fix the 2160p retention hole: reserve the cheapest GPU that meets the VRAM floor (or keep one slot per VRAM class) instead of letting the budget-scaled price band evict it | monotonic results at 2160p |
| 9 | Set the 90 NULL rule statuses | fewer UNKNOWN penalties, cleaner compatibility badge |
| 10 | Regenerate presets for the preview DB | pre-rendered SEO pages that are not empty |

---

## 11. Open questions for the product owner

1. **"Study" and "creation":** map study → `OFFICE`, creation → `WORKSTATION`, or fund a creator profile (new scoring work, R-17)? The engine will otherwise optimise for the wrong thing.
2. **Exposure floor:** is the product willing to start the budget slider at ~8 000 MAD (where builds exist), or must 4–6k be served with a "no compatible build" state?
3. **Above 30 000 MAD:** accept saturation, or is a "why we cannot spend your budget" message acceptable?
4. **Prices:** is a beta acceptable with `SEED_UNVERIFIED` prices behind the disclaimer, or is one real retailer a launch blocker?
5. **Resolution:** keep asking it when 1080p and 1440p return identical builds, or drop it until a performance model exists?
6. **Pre-rendering:** which environments get presets — preview only, or production at launch?
7. **UNKNOWN pairs:** should the UI show "1 uncertain compatibility check" on a build (honest), or hide it until statuses are filled?

---

## 12. What was not covered

- **`POST /v1/recommendations` latency and rate limits** — a POST writes, so it was not exercised; that figure stays DOCUMENTED. Every GET route was measured through `fastify.inject` (no socket, no write) — see §4.6.
- **The EU database** (`TARGET_DATABASE_URL` absent from this checkout) — preset shelf, deployed role and the 52 presets were not inspected.
- **`apps/web` runtime behaviour** — the frontend's code was read for existence/capability, not run; its claims against the API are unverified.
- **Allocation-level memory profiling** — peak RSS and heap are measured for one pass (§4.6); per-stage allocation and GC pressure are not.
- **Real-market price/assessment accuracy beyond 10 spot parts** — no external data was fetched during the audit.
