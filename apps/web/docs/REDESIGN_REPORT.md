# Morocco-PC Frontend Redesign — `apps/web`

> **HISTORICAL RECORD. Superseded as a description of the current app.**
>
> This report was written on **2026-12-07**; its original sprint content was last amended on
> **2026-12-14**. The historical banner, correction table and inline `OUTDATED` notes were added on
> **2026-12-16**. It records the S1–S6 sprints. It is **not** the current state of `apps/web`.
>
> Current truth lives in:
>
> - [README.md](README.md) — the verification baseline and the reading order
> - [ARCHITECTURE.md](ARCHITECTURE.md) — routes, proxy, environment, CI
> - [UI_RULES.md](UI_RULES.md) — every rule that must not regress, with its gate
> - [STATES_AND_ERRORS.md](STATES_AND_ERRORS.md) — every API state and what it renders
> - [OPEN_POINTS.md](OPEN_POINTS.md) — the ranked known defects
> - [SEO_GEO.md](SEO_GEO.md) — what a crawler receives, and the rules for changing it
> - [AGENT_RULES.md](AGENT_RULES.md) — scope limits and the two lessons this app paid for
>
> **Corrections, not deletions.** A statement below that is no longer true is kept as written and
> followed by an `OUTDATED` note giving the current truth and where it came from. Every correction
> was checked against `59a8b22008ea77e4ef51a6b82e8c1aca093e3a0b` on **2026-12-16**. Nothing in this
> file should be quoted as current without checking the correction next to it.
>
> Line numbers in §13 were measured at `6ababae` and are **historical**. They do not resolve at the
> current head. [UI_RULES.md](UI_RULES.md) carries the current ones.
>
> **Path convention in this file.** A path is relative to `apps/web/` unless it starts with
> `apps/`, `contract/`, `.github/`, `packages/`, `src/`, `database/` or the repository-root `docs/`.
> `docs/evidence/` in this report therefore means `apps/web/docs/evidence/`. An indented entry in
> the §4 tree is relative to the directory above it: `etape/[step]/page.tsx` is
> `app/etape/[step]/page.tsx`.

## Corrections at a glance

| § | Statement as written | Current truth | Source |
|---|---|---|---|
| 1 | Step 2's heading is "Votre budget"; step 3's is "Votre configuration" | Step 2's `<h1>` is `Quel est votre budget ?`. Step 3 renders **no** hero and therefore **no** `<h1>`; `Votre configuration` is the `<h1>` of `/c/[id]` | probe of the built server; `app/etape/[step]/page.tsx:38` |
| 2, 4, 11, 12 | The proxy reads `NEXT_PUBLIC_API_BASE_URL` | The variable is **`API_BASE_URL`**, renamed in `5ec16b6`. It has no `NEXT_PUBLIC_` prefix on purpose: it is read at **request** time, so a host value takes effect after a restart without a rebuild | `lib/api/base-url.ts:15-19` |
| 5 | `components/` holds 27 files | **29**. `motif`, `summary-card`, `component-table` and `share-panel` no longer exist; `api-alert`, `bottom-sheet`, `component-composition`, `hero-symbol`, `share-bar` and `share-sheet` were added | `ls components` |
| 6 S3 | `lib/budget.ts`, 6 stops, default index 2 | `lib/budget.ts` **does not exist**. The ladder is `FALLBACK_BUDGET_STOPS` in `lib/constants.ts:80` mapped by `budgetStopsOf` in `lib/api/views.ts:203-217`; the default is `defaultStopIndex`, which prefers 10 000 | `lib/api/views.ts:232-235` |
| 6 S4 | `lib/proposal.ts`; the card "landed as `proposal-card`" | `lib/proposal.ts` **does not exist**. The card is `components/build-card.tsx` | `ls lib components` |
| 6 S5 | `summary-card`, `component-table`, `share-panel` | All three are gone. Step 3 is `component-composition` + `share-bar` + `share-sheet` | `components/step3-content.tsx:127-175` |
| 6 S5 | "No action bar on step 3" | Still true of `ActionBar`. Step 3 now renders `ShareBar`, a fixed bottom bar of the same family | `components/share-bar.tsx:19-22` |
| 6 S6 | Naming is "Équilibrée / Graphismes / Mémoire", "Notre recommandation" | **`Équilibrée` / `Haut de gamme` / `Meilleur rapport qualité/prix`**, shortened to `Qualité/Prix` in the bottom bar only. The badge is `Recommandée` | `lib/constants.ts:12-27`; `lib/api/views.ts:127` |
| 6 S6 | The bar needed a layout change for "Graphismes · 9 640 MAD" | Superseded by `2a077f6`, which gives the bar the short labels. The current rule and its gate are in [UI_RULES.md](UI_RULES.md) rule 1.3 | `components/step2-content.tsx:258-259` |
| 9 | 26 unit tests | **36** | `npm run test:unit` at `59a8b22` |
| 9 | 39 Playwright gates, 36 fixture-mocked plus 3 in `proxy.spec.ts` | **66** browser assertions across 8 specs, including `proxy-forwarding.spec.ts`, `budget-labels.spec.ts` and `action-bar.spec.ts` | `npx playwright test` at `59a8b22` |
| 9 | CI runs install, typecheck, unit, token gate, drift gate and build | It also caches and installs Playwright browsers and runs `npx playwright test`. Its path filter also covers `.github/workflows/web.yml`, and it has `workflow_dispatch` | `.github/workflows/web.yml` |
| 9, 11 | `docs/evidence/` screenshots all predate the integration | `docs/evidence/s1`–`s6` do. `docs/evidence/step3/` holds four fresh screenshots dated 2026-12-16 | `ls -l docs/evidence/step3` |
| 11 item 7 | "`TRUST_PROXY` is off upstream" | `TRUST_PROXY` **is declared** at `render.yaml:79-80` with `sync: false` and no value. Decision 64 records that it stays empty deliberately, accepting one bucket for the whole internet | `render.yaml`; `docs/RECOMMENDATION_ENGINE_DECISIONS.md` |
| 11 item 8 | The base URL is read at build/start time; Next inlines `NEXT_PUBLIC_*` | **False since `5ec16b6`.** `apiBaseUrl()` reads `process.env.API_BASE_URL` inside the request handler. A `NEXT_PUBLIC_*` name would be inlined at build time and would leak the origin into a client bundle — which is why it was renamed | `lib/api/base-url.ts:15-19` |
| 12 | "Nothing under `.env*` is committed" | **False.** `apps/web/.env.example` is tracked and carries the live EU origin as a value. `.env.local` is gitignored by the repository root | `git ls-files apps/web/.env.example` |
| 12 | "Restart the server after editing the file, because Next inlines `NEXT_PUBLIC_*` when it builds or starts" | A running process still needs a restart to see a new environment value, but **no rebuild** is required | `lib/api/base-url.ts:16` |
| 13 | 26 unit tests, 39 Playwright gates at `6ababae` | Historical. Current counts are 36 and 66 | `npm run verify` at `59a8b22` |

---

**Report date:** 2026-12-07
**Scope:** the Morocco-PC 3-step configurator, moved from `apps/web-imp` to `apps/web` and wired to contract 1.12.0.
**Status:** Sprints S1–S6 are complete and reviewed. The 3-step flow is backed by the live API through a same-origin proxy; there is no deployment and no database contact from the app.

---

## 1. What this frontend is

A mobile-first, French-language 3-step PC-build configurator for the Moroccan market:

1. `/etape/1` — "De quoi avez-vous besoin ?" — pick a usage.
2. `/etape/2` — "Votre budget" — set a budget, then pick one of three builds from a tabbed header.
3. `/etape/3` — "Votre configuration" — final summary, component table, share.

> **OUTDATED (2026-12-16).** Step 2's `<h1>` is `Quel est votre budget ?`, not "Votre budget".
> Step 3 renders no `Hero` at all (`app/etape/[step]/page.tsx:38` renders it only when
> `meta.id !== 3`), so `/etape/3` has **no** `<h1>` in its server HTML; `Votre configuration` is the
> `<h1>` of `/c/[id]`. "Component table" is now `component-composition`, a collapsed group list.
> See [ARCHITECTURE.md](ARCHITECTURE.md) §2.1.

It is a presentation layer over the API: builds, components, prices, totals, the budget ladder and the compatibility status all come from `apps/api` through the same-origin `/v1/[...path]` proxy. Cross-step state lives in the URL (`?use_case=`, `?rec=&strategy=`). The only remaining fixtures are committed test inputs under `test/fixtures/`, never imported by app code.

> **Still true, still ungated (2026-12-16).** No module under `app/`, `components/` or `lib/`
> imports a fixture. Nothing asserts that. See [UI_RULES.md](UI_RULES.md) rule 11.1 and
> [OPEN_POINTS.md](OPEN_POINTS.md) L10.

## 2. Stack and conventions

- **Next.js 15.5** App Router, React 19, TypeScript strict, Tailwind v4 with `@theme` tokens.
- **Own package and lockfile** (`apps/web/package.json`, `apps/web/package-lock.json`). No root `package.json`, workflow or config file was changed.
- **No authentication anywhere** (matches the rest of the tree).
- **Static shells, client data:** `generateStaticParams` + `dynamicParams = false` for `/etape/[step]`; only steps 1/2/3 exist. Each shell is statically generated and the data screens fetch client-side (needed for debounce, retry and the 429 countdown). `useSearchParams()` sits inside a `<Suspense>` boundary. `/c/[id]` is the public, read-only share route.
- **Same-origin proxy:** `app/v1/[...path]/route.ts` forwards only the contract's ten paths to `NEXT_PUBLIC_API_BASE_URL`, and returns the upstream status with `Content-Type`, `Retry-After` and `X-Request-Id`. `lib/api/base-url.ts` is imported by the proxy only, so the origin never enters a client bundle. The catch-all sits under `app/v1/`, so its `path` param excludes that prefix and the handler re-adds it before the allowlist check and the upstream URL — without it every contract path is refused (§11 item 13).

> **OUTDATED (2026-12-16).** The variable is **`API_BASE_URL`**, renamed from
> `NEXT_PUBLIC_API_BASE_URL` in `5ec16b6`. Everything else in this bullet still holds: ten paths,
> the three forwarded headers, and `base-url.ts` imported by the proxy only. See
> [ARCHITECTURE.md](ARCHITECTURE.md) §4.5.

- **Two ports:** dev server on **3300**, Playwright/e2e server on **3400** (build dir `.next-e2e`, `reuseExistingServer: false`). Never redirect a running dev server's output into the project tree (`scratch/…` included): `next dev` watches every file, so each log line recompiles, each recompile logs, and an open page reload-loops. Write logs to a path outside the repo.

> **Still true (2026-12-16).** `apps/web/scratch/` is now gitignored (`apps/web/.gitignore:8`), so a
> scratch file no longer shows up as an untracked change — but the recompile loop is unchanged, so
> the log still belongs outside the tree.

- **Shared header** with a 3-step progress indicator (labelled stepper ≥1024 px, three bars on mobile).

> **Still true (2026-12-16).** `components/step-progress.tsx:25` is
> `<ol className="hidden items-center lg:flex" aria-label="Progression">` and `:73` is
> `<div className="flex gap-2 lg:hidden" aria-hidden="true">`. Note that the mobile bars are
> `aria-hidden`, so the stepper is not exposed at all below 1024 px.

## 3. Design tokens (frozen)

Eight design colours live **only** in `app/globals.css` and are frozen — a script (`scripts/check-tokens.mjs`) fails the build if any other file contains a colour literal. Derived roles are computed from them: `ink`, `ink-muted`, `ink-inverse`, `ink-inverse-muted`, `border`, `clay`.

The reference of record is the **mobile** design image for any ambiguous size/state; desktop is "similar, not identical".

> **Still true (2026-12-16).** Eight palette tokens and six derived roles, at
> `app/globals.css:15-39`. The gate also rejects raw palette utilities and physical direction
> classes, and fails when it scans zero files. See [UI_RULES.md](UI_RULES.md) §10.

## 4. Architecture / file map

```
apps/web/
├── app/
│   ├── globals.css              # the only file allowed to hold colour literals
│   ├── layout.tsx
│   ├── etape/[step]/page.tsx    # static shells; data screens suspended
│   ├── c/[id]/page.tsx          # public share route
│   └── v1/[...path]/route.ts    # same-origin API proxy
├── components/                   # frame, step and state components
├── lib/
│   ├── format.ts                # formatMad (U+00A0 separators)
│   ├── constants.ts             # strategy labels, role labels, usage map, copy
│   ├── usages.ts, steps.ts
│   ├── configuration.ts         # share route and generated-at formatting
│   └── api/
│       ├── base-url.ts          # the only reader of NEXT_PUBLIC_API_BASE_URL
│       ├── paths.ts             # the ten-path allowlist
│       ├── schema.d.ts          # generated from contract/openapi-1.12.0.json
│       ├── client.ts            # typed wrappers
│       ├── errors.ts            # one failure union
│       └── views.ts             # pure response -> screen mapping
├── e2e/                         # fixture-mocked Playwright specs
├── test/                        # unit tests + committed API fixtures
├── scripts/                     # check-tokens, check-api-types, verify
├── docs/evidence/               # sprint screenshots
└── playwright.config.ts
```

> **OUTDATED (2026-12-16).** `lib/` now also holds `budget-labels.ts` (`labelIndexes`, the ≤5
> caption rule). `base-url.ts` is the only reader of **`API_BASE_URL`**, not
> `NEXT_PUBLIC_API_BASE_URL`. `app/` has 6 files, `components/` 29, `lib/` 7 entries, `lib/api/` 6
> files, `e2e/` 8 specs plus `api-mock.ts`, `test/` 5 suites plus `tokens.snapshot.json` and 11
> fixtures. See [ARCHITECTURE.md](ARCHITECTURE.md) §1.

## 5. Components (27)

Frame: `site-header`, `step-progress`, `step-body`, `hero`, `motif`, `glyphs`.
Step 1: `option-card`, `option-group`, `trust-chips`, `action-bar`, `step1-content`.
Step 2: `budget-slider`, `number-stepper`, `budget-card`, `build-tabs`, `build-card`, `component-glyph`, `usage-illustration`, `step2-content`.
Step 3: `configuration-hero`, `summary-card`, `component-table`, `compatibility-note`, `excluded-card`, `excluded-glyph`, `share-panel`, `step3-content`.

Glyphs added across sprints: Calendar, Tag, Share, WhatsApp, Link, Printer, Refresh, Eye (plus earlier ones).

> **OUTDATED (2026-12-16).** `components/` holds **29** files. Four names above no longer exist:
> `motif`, `summary-card`, `component-table`, `share-panel`. Six were added: `api-alert`,
> `bottom-sheet`, `component-composition`, `hero-symbol`, `share-bar`, `share-sheet`. The
> surviving 23 plus the 6 new ones make 29.

## 6. Sprint-by-sprint delivery

### S1 — Frame
Header + brand, StepProgress/StepBars, hero + motif. 8 e2e gates. Fixed a false-pass in the token gate (`fileURLToPath`). Semantic contract on server HTML; motif never cropped from 360 px up.

> **Current (2026-12-16).** The motif is now `hero-symbol`, anchored identically on every step and
> gated at seven widths (`e2e/frame.spec.ts:47-113`). The `fileURLToPath` fix is still in place and
> its failure mode is proven by `test/gate.test.mjs:37-81`.

### S2 — Step 1
`OptionCard` / `OptionGroup` / `TrustChips` / `ActionBar` / `Step1Content`. 13 e2e. Usage leads are three examples on one line. Action-bar price is protected against clipping by long names. Radio group with keyboard arrows; real `<input type="radio">` semantics.

> **Current (2026-12-16).** All still true. The four step-1 rules and their gates are in
> [UI_RULES.md](UI_RULES.md) §5.

### S3 — Step 2 budget
`lib/budget.ts` (6 stops, default index 2), `BudgetSlider`, `NumberStepper`, `BudgetCard`, `InfoGlyph`. `formatMad` normalises ICU separators to U+00A0 (narrow space invisible at 11.5 px).

> **OUTDATED (2026-12-16).** `lib/budget.ts` **does not exist**. The fallback ladder is
> `FALLBACK_BUDGET_STOPS` at `lib/constants.ts:80`, mapped by `budgetStopsOf`
> (`lib/api/views.ts:203-217`); the default stop is `defaultStopIndex`, which prefers 10 000
> (`:232-235`). The live ladder comes from the API's `budget_stops` and is not limited to six
> stops — `test/fixtures/presets-seventeen.json` carries seventeen. Caption selection moved to
> `lib/budget-labels.ts`.

### S4 — Step 2 proposal
`lib/proposal.ts`, the step-2 build card (`build-card`, landed as `proposal-card`), `component-glyph`, `usage-illustration`. ActionBar gains `back` / `nextLabel` + 3-column desktop grid. Build card (total 8 910, 89 % of budget, 1 090 remaining) with a disclosure for the other four components. The two alternative cards and the hero usage chip that shipped alongside it are **gone** — S6 replaced that surface with the tabbed header.

> **OUTDATED (2026-12-16).** `lib/proposal.ts` **does not exist**; the card is
> `components/build-card.tsx`. The 8 910 / 89 % / 1 090 figures are fixture-era numbers, not
> current ones.

### S4 review (fresh eyes)
- Removed `formatDelta` (negative branch unreachable; badge is a literal `+`).
- `BUILD_COMPONENTS` → private `COMPONENTS`.
- `PROPOSAL_BUDGET` now `BUDGET_STOPS[DEFAULT_BUDGET_INDEX]`.
- Dropped dead `peer` class and `usage-chip-edit` testid.
- Delta asserted against displayed totals.
- 38/38 green, 2 mutants killed.

> **Historical (2026-12-16).** The delta is no longer a badge with a literal `+`: `signedDelta`
> (`lib/api/views.ts:273-276`) renders `+` or U+2212 MINUS SIGN and is gated at
> `test/api-views.test.mjs:55-60`.

### S5 — Step 3
`configuration-hero`, `summary-card` ("En bref" 89 % / 40 %), `component-table` (Performances 6 090 / Plateforme & boîtier 2 820, total 8 910), `compatibility-note`, `excluded-card` + `excluded-glyph`, `share-panel` (WhatsApp / `Copier le lien` / `Imprimer / PDF`, URL `morocco-pc.ma/c/K7Q2-XM4R`), retry link to `/etape/2`. **No action bar on step 3.**

> **OUTDATED (2026-12-16).** `summary-card`, `component-table` and `share-panel` are gone. Step 3 is
> `component-composition` (collapsed groups, real subtotals), `compatibility-note`, `excluded-card`,
> `share-bar` and `share-sheet`. "No action bar on step 3" still holds for `ActionBar`; the step
> now renders `ShareBar` instead. `morocco-pc.ma` is a placeholder in the historical share URL — the
> share link is built from the request origin in `lib/configuration.ts:16-22`.

### S5 review (fresh eyes)
- Copy confirmation resets after 2 s.
- `SummaryRow` 6 props → 5 (`tone` lookup + `name`-derived testids).
- Cut unused testids `summary-card` / `share-panel`.
- Group-subtotal assertion scoped to `section[aria-labelledby]` (first version returned `[8910, 8910]` — a real bug it exposed).
- Compatibility note's "8 composants" derived from table row count.
- Added overflow gates at 360/390/1440.
- 52/52 e2e, verify PASS, 3 mutants killed, files restored byte-identical. S5 screenshots were **not** re-shot (evidence slightly stale).

> **Historical (2026-12-16).** The subtotal assertion is now
> `e2e/step3.spec.ts:98-118`, and it sums against the real total rather than a hardcoded 8 910.
> Fresh step-3 screenshots exist at `docs/evidence/step3/`.

### S6 — Step 2 shortened, builds as tabs (owner brief, 2026-12-08)

Four deletions and one surface change, all on step 2:

- Hero **usage chip** ("Modifier") deleted with its component; the way back is the action bar's `Retour : Besoin` link, which was already there.
- The **"Résultat pour 10 000 MAD"** line deleted. The budget card's own headline carries `data-testid="budget-amount"`, so the gates that read it moved there rather than losing the assertion.
- Budget footnote cut to two lines at 360 px: « Uniquement les paliers prévus pour cet usage. Le budget couvre les composants du PC. »
- The proposal card + two alternative cards became **one card behind a three-tab header** (`build-tabs`): real `tablist` / `tab` / `tabpanel`, roving tabindex, arrow keys with automatic activation. The strip is one tab stop.
- Step 2 page height at 390×844: **980–991 px, from ~1 342 px** (−353 px).

Naming follows the owner's mock everywhere, including step 3's hero: **Équilibrée / Graphismes / Mémoire**, and "Notre recommandation" for the proposed build.

> **OUTDATED (2026-12-16).** The names are **`Équilibrée` / `Haut de gamme` / `Meilleur rapport
> qualité/prix`** (`lib/constants.ts:12-16`), shortened to `Équilibrée` / `Haut de gamme` /
> `Qualité/Prix` in the bottom bar only (`lib/constants.ts:23-27`). The badge is **`Recommandée`**
> and appears only on BALANCED (`lib/api/views.ts:127`). The height figures are historical; no
> current measurement was taken.

The action bar needed a layout change, not a truncation. Measured at 360 px, "Graphismes · 9 640 MAD" needs 147 px in a 129 px column, so no combination of gaps and padding fits: below 1024 the build name now sits on the small line ("Votre choix · Graphismes", 123 px) and the price keeps the 12.5 px line to itself. The bar stays 73 px tall because its height is the 48 px button plus padding, not the text — a gate asserts both (no truncation, and never taller than `main`'s 80 px reservation).

> **OUTDATED (2026-12-16).** Superseded by `2a077f6`, which gives the bar the short labels
> instead. The bar still passes `valueWide` (`components/step2-content.tsx:258-259`) so the wide
> label shows from `lg` up. The current gate is `e2e/action-bar.spec.ts:55-92`: no clipped node,
> bar height ≤ 80, amount inside the bar, at 360 px. See [UI_RULES.md](UI_RULES.md) rules 1.3
> and 8.3.

The tab header shipped through a **temporary dev-only A/B switcher** (`dev-tabs-switcher`, `lib/dev-tabs.ts`): A boxed, B underlined, one markup tree styled by `data-tabs` on the tablist. **Owner ruling 2026-12-10: variant A (encadré) is the shipped header.** The switcher, the underline variant's CSS, the `TABS_AB` build flag and `e2e/dev-tabs.spec.ts` were deleted the same day; the strip's interaction states (selected / hover / press / focus), the 4 px daylight between tabs and the stepper's matching pointer states were refined and gated in the same pass.

**Owner decisions taken in this pass:** the mock's coral delta is 2.14:1 on the strip, so inactive tabs keep `text-ink-muted` (≈4.7:1) and selection never depends on colour alone (weight + fill + ring). Step 3 still shows the recommended build whatever tab is selected — out of scope by ruling, not by oversight.

> **OUTDATED (2026-12-16).** The last sentence is superseded: step 3 honours `?strategy=`
> (`components/step3-content.tsx:32,72`), as §10 already records.

## 7. Response mapping (contract 1.12.0)
`lib/api/views.ts` maps a response to what the screens render, and nothing else in the app derives a total:

- Builds are identified by `strategy_key` only, in the fixed order BALANCED, PERFORMANCE, VALUE. A null or unknown key sorts last with a neutral label, no badge and no delta.
- The delta is against BALANCED and may be negative. The negative case is a committed fixture, not a live response: `test/fixtures/recommendation-two.json` carries PERFORMANCE 7 876 against BALANCED 7 977 (−101 MAD), pinned by `test/api-views.test.mjs:54`. The live POST below produced positive deltas only.
- Component rows come from `components[]`; the count is `components.length`; the nine engine roles split into Performances (CPU, GPU, RAM, SSD_BOOT, SSD_SECONDARY) and Plateforme & boîtier (MOTHERBOARD, PSU, CASE, CPU_COOLER), with an unknown-role fallback.
- A null `total_price` or `price_used` reads "Prix indisponible" and is left out of every sum. A null `budget_amount` omits both the share and the remainder.
- `not_included[]` fills the "Non inclus" chips; `generated_at` is formatted in French and omitted when null; the API's own `disclaimer` is printed.
- The budget ladder is `budget_stops`; an empty list falls back to a local ladder with a visible note.
- PASS renders "Aucune incompatibilité détectée"; every other value (FAIL, UNKNOWN, CONDITIONAL, an unknown string, null) renders its own warning that names the value.

The mapping is pinned by `test/api-views.test.mjs` against committed fixtures: two builds, one build, zero builds, a negative delta, a null strategy key and a non-PASS status.

- **POST fields the UI does not collect:** `currency` is the only one. The UI always sends `"MAD"`, the sole live value. `resolution` and `priority` are optional, so the request omits them.
- **Component keys:** a component carries exactly `role`, `product_id`, `name`, `slug`, `variant`, `price_used`, `offer_class` and `store_offer_id`. The response has no `store_name`, `product_url` or `image_url`, so no shop link and no product image is rendered.

**Live evidence (2026-12-14, one POST, `3d611e98-f20f-4b61-9006-f712b8a805a3`):** `POST /v1/recommendations` with `{budget_amount: 10000, currency: "MAD", use_case: "GAMING"}` answered 201 with three builds: PERFORMANCE 9 998 (rank 1), BALANCED 9 899 (rank 2), VALUE 9 928 (rank 3), all `UNKNOWN`, eight components each, `served_by.engine_version: a1f76e7`. The UI therefore renders BALANCED first, then PERFORMANCE (+99 MAD) and VALUE (+29 MAD).

> **Still true (2026-12-16), with one line number corrected.** Every mapping rule above holds.
> `test/api-views.test.mjs:54` is historical; the negative-delta assertion is now at `:55-60`. The
> live POST is a dated observation, not a current guarantee — no live call was made for this
> rewrite. The current rule set with gates is [UI_RULES.md](UI_RULES.md) §1–§4.

## 8. Accessibility decisions (tokens untouched)

Three measured contrast failures were fixed by changing the **usage**, never a token:

- White on coral pill: 2.29:1 → navy ink.
- Tab deltas: the mock's coral on the strip measures **2.14:1**, so inactive tabs keep `text-ink-muted` (≈4.7:1) instead. Coral stays on non-text accents.
- Table group headers: 4.27:1 on `surface-2` → `text-ink` (design's muted grey was below 4.5).

Non-text contrast is checked where axe does not look: the hover state's aqua edge is 1.79:1 against the strip, below WCAG 1.4.11's 3:1 for UI parts, so it is never the only signal — the fill, the bolder label and the ring carry the state too, and the strip stays legible in greyscale.

Tokens remain final; failures are reported, not hidden.

> **Still true (2026-12-16).** The token contrast gate is `test/tokens.test.mjs:70-104`. Axe coverage
> is narrower than this section implies: it runs on `/etape/1` at 390×844 only. See
> [OPEN_POINTS.md](OPEN_POINTS.md) B6.

## 9. Gates and verification

`npm run verify` = TypeScript + unit tests + colour-literal gate + contract drift gate + Playwright e2e.

- **Unit tests** (`npm run test:unit`, 26): token maths and colour pairs, the token gate's own failure modes, every response mapping rule in §7 including 0/1/2 builds, the negative delta, the null strategy key, null prices and every compatibility branch, and the proxy's allowlist plus base-URL refusals.
- **Contract drift** (`npm run check:api-types`): regenerates `lib/api/schema.d.ts` from `../../contract/openapi-1.12.0.json` and compares, normalising CRLF. A deliberate edit fails the gate.
- **Playwright** (`npm run verify`): 39 gates — 36 fixture-mocked across `frame`, `step1`, `step2`, `step3`, plus 3 in `proxy.spec.ts` that call the built server's route handler directly. No test reaches the live API. They cover URL-carried state, the preset/GET path, the POST error states (422, 429, 503), 0/1/2 builds, PASS vs UNKNOWN, the share route and the `/c/[id]` view.
- **CI:** `.github/workflows/web.yml` runs install, typecheck, unit tests, token gate, drift gate and build on `apps/web/**` and `contract/**` only. No secrets, no database, no live API.
- Evidence screenshots in `docs/evidence/` predate this integration; they are historical S1–S6 evidence, not a picture of the API-backed screens.

> **OUTDATED (2026-12-16).**
>
> - Unit tests: **36**, not 26.
> - Playwright: **66** browser assertions across 8 specs — `action-bar`, `budget-labels`, `frame`,
>   `proxy`, `proxy-forwarding`, `step1`, `step2`, `step3`. `proxy-forwarding.spec.ts` starts its
>   own server against a local stub on port 9911.
> - CI also caches and installs Playwright browsers and runs `npx playwright test`; its path filter
>   also covers `.github/workflows/web.yml`, and it has `workflow_dispatch`.
> - `docs/evidence/s1`–`s6` are still historical. `docs/evidence/step3/` holds four screenshots
>   dated 2026-12-16.
>
> See [ARCHITECTURE.md](ARCHITECTURE.md) §7 and [UI_RULES.md](UI_RULES.md) for the current gate
> map, including the ten rules that still have no gate.

## 10. Deliberately excluded (by plan)

- "Aperçu des états" chips.
- UX Pilot watermark.
- Mobile sticky WhatsApp CTA on step 3 (duplicate of the share panel).
- Footer's second "Refaire" link (note shown once).

Step 3 now honours the selected tab: `?strategy=` names the build the step renders, which supersedes the S6 fixture-era ruling recorded above.

> **Still true (2026-12-16).**

## 11. Open points / known limits

1. **Direct browser calls stay blocked**: the same-origin proxy is the working path. `ALLOWED_ORIGINS` on the API is unset, so a future direct call needs the deployed origin, `http://localhost:3300` and `http://127.0.0.1:3400` added there.
2. **Only one live POST was spent**, `3d611e98-f20f-4b61-9006-f712b8a805a3` (see §7); the zero-build, 422, 429 and 503 states are proven from committed fixtures, not live responses.
3. **No live build carried a null `strategy_key`** and no CONDITIONAL status was observed; the VALUE build and the UNKNOWN status were observed in the live POST. The null-key and CONDITIONAL branches are fixture-proven.
4. **Not deployed**: hosting is still the deferred decision, so the share route and the proxy base URL are configured per environment (`NEXT_PUBLIC_API_BASE_URL`).
5. **Screenshots stale**: `docs/evidence/` predates the API integration.
6. **A11y coverage partial**: axe on the rewritten steps is limited; no Lighthouse/perf budget.
7. **One rate-limit bucket for every user**: the proxy forwards no client IP and `TRUST_PROXY` is off upstream, so every visitor shares the API's 30/min POST bucket. A real deployment needs a forwarded-IP decision before launch.
8. **The base URL is read when the server is built or started, not when it is deployed**: `lib/api/base-url.ts` has no default — an absent or blank `NEXT_PUBLIC_API_BASE_URL` makes the proxy answer every request `503 API_BASE_URL_NOT_SET` naming the variable, instead of the earlier silent fallback to `http://127.0.0.1:3000`. Next inlines `NEXT_PUBLIC_*` at build/start time, so the variable must already be set then, and a value that appears only in the deploy environment does nothing. `apps/web/.env.example` states this; `test/proxy.test.mjs` pins the unset/empty/whitespace cases and `e2e/proxy.spec.ts` pins the 503 body.
9. **Step 1 shows no "Dès X MAD" price**: the API has no per-use-case floor, so that line is gone. It was not reviewed in a browser.
10. **No browser visual review**: the API-backed screens are gated by asserted text and layout, not by a person looking at them. Screenshots in `docs/evidence/` are older still.
11. **Deviation from the plan's commit split**: scope items 4 and 5 (URL state and step 3) shipped in one commit, `d0b402d`, because they share files. Splitting them would rewrite a pushed commit.
12. **`npm run test:scripts` is BLOCKED locally**: 690 tests passed and none failed, then the run stalled on this Windows box. CI ran the same suite and passed, so this is a local tooling limit, not a test result. Cite a run together with the head it ran: `ci` run `49193949048` was the earlier head `037852c`, and the head the follow-up commits pushed is `0adc036` (`ci` run `49195806166`, `web` run `49195806243`).
13. **The proxy never forwarded a request until `b244ec1`**: `app/v1/[...path]/route.ts` matched the catch-all's own param against the contract-shaped allowlist, but `app/v1/[...path]` excludes the `/v1` prefix from that param — so every contract path was refused `404 NOT_FOUND` before the base URL was even read. The handler has existed since `d0b402d`. `e2e/proxy.spec.ts` caught it because it is the only suite that reaches the handler: the other specs fulfil `/v1/**` in the browser through `e2e/api-mock.ts`, so the 36 gates green before it proved the components and their mappings, not the transport. Consequence for the evidence above: the live POST in §7 went to the EU origin directly, so its numbers stand, but the app-side path to the API was unproven until these gates existed.

> **Corrections (2026-12-16).**
>
> - **Item 4** — the variable is `API_BASE_URL`.
> - **Item 5** — partly stale: `docs/evidence/step3/` is fresh.
> - **Item 6** — still true, and now measured: axe runs on `/etape/1` at 390 only. There is still
>   no Lighthouse or performance budget.
> - **Item 7** — the conclusion holds, the wording does not. `TRUST_PROXY` **is declared** at
>   `render.yaml:79-80` with `sync: false` and no value; Decision 64 records that it stays empty
>   deliberately. The proxy still forwards no client address
>   (`app/v1/[...path]/route.ts:58-66`). The current entry is [OPEN_POINTS.md](OPEN_POINTS.md) B10.
> - **Item 8** — **now false.** `apiBaseUrl()` reads `process.env.API_BASE_URL` inside the request
>   handler (`lib/api/base-url.ts:15-19`); a value set on the host takes effect after a restart
>   without a rebuild. The 503 refusal itself is unchanged and still gated.
> - **Item 13** — the lesson is unchanged and is now written down as a rule: see
>   [AGENT_RULES.md](AGENT_RULES.md) §7.1.
>
> Items 1, 2, 3, 9, 10, 11 and 12 are historical and were not re-measured. The current ranked list
> is [OPEN_POINTS.md](OPEN_POINTS.md).

## 12. How to run

```bash
cd apps/web
npm install
cp .env.example .env.local         # .env.local is gitignored; .env.example is never read
npm run dev                        # next dev -p 3300
npm run verify                     # typecheck + unit + token gate + drift gate + e2e
npm run check:api-types            # drift gate only
npm run gen:api-types              # regenerate lib/api/schema.d.ts
```

Set `NEXT_PUBLIC_API_BASE_URL` in `.env.local` to the origin the proxy should forward to:
`http://127.0.0.1:3000` for a local `apps/api`, or the EU service recorded in `CONTEXT.md`. The
variable has no default in the code — with it unset, every `/v1/**` request returns
`503 API_BASE_URL_NOT_SET`, so a misconfigured run is named rather than aimed at a host nobody
started. Restart the server after editing the file, because Next inlines `NEXT_PUBLIC_*` when it
builds or starts. Nothing under `.env*` is committed.

Without the local API, point the variable at the EU origin, and remember the free plan sleeps
after ~15 idle minutes: the first request answers `503 UPSTREAM_UNAVAILABLE` and a retry after the
wake succeeds. The live API also needs this origin in its `ALLOWED_ORIGINS` only for direct
browser calls; the proxy path is server-to-server (§11 item 1).

Dev server port **3300**, Playwright server port **3400**. The e2e run builds into its own
`.next-e2e` directory with `reuseExistingServer: false`, and pins
`NEXT_PUBLIC_API_BASE_URL=""` so the proxy-refusal gate is deterministic whatever the developer's
shell exports.

> **OUTDATED (2026-12-16).**
>
> - The variable is **`API_BASE_URL`**, in all four places it appears above.
> - "Next inlines `NEXT_PUBLIC_*` when it builds or starts" no longer applies: the plain name is
>   read at request time. A running process still needs a restart to see a new environment value,
>   but no rebuild.
> - **"Nothing under `.env*` is committed" is false.** `apps/web/.env.example` is tracked and
>   carries the live EU origin as a value. `.env.local` is gitignored by the repository root.
> - Use `npm ci`, not `npm install`, to reproduce a lockfile. The current commands are in
>   [ARCHITECTURE.md](ARCHITECTURE.md) §6.

## 13. Rule and state evidence

Counts measured on 2026-12-14 against the code at head `6ababae`: **26 unit tests, 39 Playwright
gates**, 0 failures. The commits after it change documentation only, so the counts hold for the
branch head. Each line is the assertion that proves the requirement, not a description of intent.

| Requirement | Proven by |
|---|---|
| A — three builds identified by `strategy_key`, BALANCED first | `test/api-views.test.mjs:28` |
| A — the three mandated French one-liners, verbatim | `test/api-views.test.mjs:37` |
| A — delta against BALANCED, negative rendered with U+2212 | `test/api-views.test.mjs:54` (fixture; §7, §11 item 3) |
| A — null/unknown key sorts last: neutral label, no badge, no delta | `test/api-views.test.mjs:61` |
| B — the nine engine roles split into Performances / Plateforme & boîtier | `test/api-views.test.mjs:83` |
| B — the count is `components.length`, never a fixed "8" | `test/api-views.test.mjs:96`, `e2e/step3.spec.ts:51` |
| B — nine components keep the split and the sums honest | `test/api-views.test.mjs:110` (`recommendation-nine.json`) |
| B — null price reads "Prix indisponible" and leaves every sum | `test/api-views.test.mjs:127` |
| B — step 1 serves the three use-case values the API accepts | `test/api-views.test.mjs:182` |
| C — ladder from `/v1/presets`, with a fallback that never crashes | `test/api-views.test.mjs:164`, `e2e/step2.spec.ts:14` |
| C — a preset is selected by its exact amount | `test/api-views.test.mjs:173` |
| C — tabs, hero card and forward link follow the served builds | `e2e/step2.spec.ts:21,33` |
| D — PASS reassures; FAIL / UNKNOWN / CONDITIONAL / unknown string / null warn and name themselves | `test/api-views.test.mjs:152`, `e2e/step2.spec.ts:54`, `e2e/step3.spec.ts:63` |
| D — 422 inline field errors, 429 countdown from `Retry-After`, 503 one state | `test/api-views.test.mjs:194`, `e2e/step2.spec.ts:90,114,135` |
| D — 0, 1 and 2 builds each render their own state | `test/api-views.test.mjs:74`, `e2e/step2.spec.ts:65,78`, `e2e/step3.spec.ts:90` |
| D — share route by UUID from the id alone; missing id asks instead of fetching; no build errors | `e2e/step3.spec.ts:105,98,137` |
| Proxy — ten contract paths, no empty/smuggling segment, no guessed origin, named 503 | `test/proxy.test.mjs:21,28,36,43,58`, `e2e/proxy.spec.ts:11,19,27` |

Two PROVE answers that are code facts rather than assertions: the UI collects every POST field
except `currency` (always `"MAD"`; `resolution` and `priority` are optional and omitted), and the
1.12.0 component object carries no `store_name`, `product_url` or `image_url`, so no shop link and
no product image is rendered (§7).

**Not gated** — these are implemented but unproven by a test, and are reported as such rather than
counted as covered:

- The **debounce** (`components/step2-content.tsx:156`, 400 ms, bypassed when the amount is a preset)
  has no assertion about timing; `e2e/step2.spec.ts:14` only proves the final ladder.
- The **network** failure kind (`lib/api/errors.ts:106`, thrown by `lib/api/client.ts:44,57` when
  `fetch` itself rejects) is never produced by a suite, and the alert's `Référence : <request_id>`
  line (`components/api-alert.tsx:86-88`) is asserted nowhere — `test/api-views.test.mjs:200` pins
  only its absence on a 422 without a request id.
- The **30/min** ceiling is the API's, not the app's; the client enforces no local counter, so the
  429 countdown state is the app's only defence against it.

> **OUTDATED (2026-12-16).** The counts are historical: **36** unit tests and **66** browser
> assertions at `59a8b22`. Every `file:line` in the table was measured at `6ababae` and **does not
> resolve at the current head** — do not copy one forward. The current gate map, with line numbers
> read at `59a8b22`, is [UI_RULES.md](UI_RULES.md).
>
> The three "not gated" items were re-checked and are **still ungated**. The full current list is
> [UI_RULES.md](UI_RULES.md) §13 (ten rules) and [STATES_AND_ERRORS.md](STATES_AND_ERRORS.md) §8
> (eleven states).

---

*Generated as part of the apps/web redesign work. Tokens are final and were never adjusted to make a check pass.*

*Amended 2026-12-16: a historical banner, a correction table and inline `OUTDATED` notes were added.
No original statement was deleted. The current state of the app is in the other documents in this
directory.*
