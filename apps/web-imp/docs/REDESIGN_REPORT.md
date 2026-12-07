# Morocco-PC Frontend Redesign — `apps/web-imp`

**Report date:** 2026-12-07
**Scope:** the new frontend built from scratch under `apps/web-imp/` (the Morocco-PC 3-step configurator). It does not touch, read, reuse or delete `apps/web` or `apps/web-v2`, which another agent owns.
**Status:** Sprints S1–S5 are complete and reviewed. The 3-step flow runs end to end. No deployment, no commit yet.

---

## 1. What this frontend is

A mobile-first, French-language 3-step PC-build configurator for the Moroccan market:

1. `/etape/1` — "De quoi avez-vous besoin ?" — pick a usage.
2. `/etape/2` — "Votre budget" — set a budget, get a proposed build + alternatives.
3. `/etape/3` — "Votre configuration" — final summary, component table, share.

It is a presentation layer only: components, prices and totals are fixtures derived once in `lib/`, not fetched from an API. Cross-step state is not wired yet (see §9).

## 2. Stack and conventions

- **Next.js 15.5** App Router, React 19, TypeScript strict, Tailwind v4 with `@theme` tokens.
- **Own package and lockfile** (`apps/web-imp/package.json`, `apps/web-imp/package-lock.json`). No root `package.json`, workflow or config file was changed.
- **No authentication anywhere** (matches the rest of the tree).
- **Static generation:** `generateStaticParams` + `dynamicParams = false` for `/etape/[step]`; only steps 1/2/3 exist.
- **Two ports:** dev server on **3300**, Playwright/e2e server on **3400** (build dir `.next-e2e`, `reuseExistingServer: false`).
- **Shared header** with a 3-step progress indicator (labelled stepper ≥1024 px, three bars on mobile).

## 3. Design tokens (frozen)

Eight design colours live **only** in `app/globals.css` and are frozen — a script (`scripts/check-tokens.mjs`) fails the build if any other file contains a colour literal. Derived roles are computed from them: `ink`, `ink-muted`, `ink-inverse`, `ink-inverse-muted`, `border`, `clay`.

The reference of record is the **mobile** design image for any ambiguous size/state; desktop is "similar, not identical".

## 4. Architecture / file map

```
apps/web-imp/
├── app/
│   ├── globals.css              # the only file allowed to hold colour literals
│   ├── layout.tsx
│   └── etape/[step]/page.tsx    # renders hero + step content; has-action-bar only for 1|2
├── components/                   # 28 components (see §5)
├── lib/
│   ├── format.ts                # formatMad (U+00A0 separators)
│   ├── budget.ts                # 6 stops, default index 2
│   ├── usages.ts
│   ├── steps.ts
│   ├── proposal.ts              # builds, totals, shares, alternatives
│   └── configuration.ts         # step-3 fixtures (date, share URL, excluded items)
├── e2e/                         # frame, step1, step2, step3 specs
├── test/                        # token unit tests
├── scripts/                     # check-tokens.mjs, verify.mjs
├── docs/evidence/s1..s5/        # 10 screenshots (390 + 1440 per sprint)
└── playwright.config.ts
```

## 5. Components (28)

Frame: `site-header`, `step-progress`, `step-body`, `hero`, `motif`, `glyphs`.
Step 1: `option-card`, `option-group`, `trust-chips`, `action-bar`, `step1-content`.
Step 2: `budget-slider`, `number-stepper`, `budget-card`, `info-glyph`, `proposal-card`, `alternative-card`, `component-glyph`, `usage-chip`, `usage-illustration`, `step2-content`.
Step 3: `configuration-hero`, `summary-card`, `component-table`, `compatibility-note`, `excluded-card`, `excluded-glyph`, `share-panel`, `step3-content`.

Glyphs added across sprints: Calendar, Tag, Share, WhatsApp, Link, Printer, Refresh, Eye (plus earlier ones).

## 6. Sprint-by-sprint delivery

### S1 — Frame
Header + brand, StepProgress/StepBars, hero + motif. 8 e2e gates. Fixed a false-pass in the token gate (`fileURLToPath`). Semantic contract on server HTML; motif never cropped from 360 px up.

### S2 — Step 1
`OptionCard` / `OptionGroup` / `TrustChips` / `ActionBar` / `Step1Content`. 13 e2e. Usage leads are three examples on one line. Action-bar price is protected against clipping by long names. Radio group with keyboard arrows; real `<input type="radio">` semantics.

### S3 — Step 2 budget
`lib/budget.ts` (6 stops, default index 2), `BudgetSlider`, `NumberStepper`, `BudgetCard`, `InfoGlyph`. `formatMad` normalises ICU separators to U+00A0 (narrow space invisible at 11.5 px).

### S4 — Step 2 proposal
`lib/proposal.ts`, `proposal-card`, `alternative-card`, `component-glyph`, `usage-chip`. ActionBar gains `back` / `nextLabel` + 3-column desktop grid. Proposal card (total 8 910, 89 % of budget, 1 090 remaining) with a disclosure for the other four components; two alternative builds.

### S4 review (fresh eyes)
- Removed `formatDelta` (negative branch unreachable; badge is a literal `+`).
- `BUILD_COMPONENTS` → private `COMPONENTS`.
- `PROPOSAL_BUDGET` now `BUDGET_STOPS[DEFAULT_BUDGET_INDEX]`.
- Dropped dead `peer` class and `usage-chip-edit` testid.
- Delta asserted against displayed totals.
- 38/38 green, 2 mutants killed.

### S5 — Step 3
`configuration-hero`, `summary-card` ("En bref" 89 % / 40 %), `component-table` (Performances 6 090 / Plateforme & boîtier 2 820, total 8 910), `compatibility-note`, `excluded-card` + `excluded-glyph`, `share-panel` (WhatsApp / `Copier le lien` / `Imprimer / PDF`, URL `morocco-pc.ma/c/K7Q2-XM4R`), retry link to `/etape/2`. **No action bar on step 3.**

### S5 review (fresh eyes, latest)
- Copy confirmation resets after 2 s.
- `SummaryRow` 6 props → 5 (`tone` lookup + `name`-derived testids).
- Cut unused testids `summary-card` / `share-panel`.
- Group-subtotal assertion scoped to `section[aria-labelledby]` (first version returned `[8910, 8910]` — a real bug it exposed).
- Compatibility note's "8 composants" derived from table row count.
- Added overflow gates at 360/390/1440.
- 52/52 e2e, verify PASS, 3 mutants killed, files restored byte-identical. S5 screenshots were **not** re-shot (evidence slightly stale).

## 7. Derived numbers (single source of truth)

`lib/proposal.ts` holds the eight component rows once. Everything else is derived:

- Build total = sum of rows = **8 910 MAD**.
- Budget share = total / opening stop (10 000) = **89 %**.
- Graphics share = GPU row (3 590) / total = **40 %**.
- Group subtotals: Performances **6 090**, Plateforme & boîtier **2 820**.
- Remaining budget = **1 090**.
- Alternative badges = difference between two displayed totals: **+730** and **+770**.
- Step 3 fixtures: `CONFIGURED_ON` "1 décembre 2026", `SHARE_URL` `https://morocco-pc.ma/c/K7Q2-XM4R`, 5 excluded items.

Step 2 and step 3 therefore cannot disagree about a price; tests assert the relationships rather than repeating fixtures.

## 8. Accessibility decisions (tokens untouched)

Three measured contrast failures were fixed by changing the **usage**, never a token:

- White on coral pill: 2.29:1 → navy ink.
- "Modifier" on usage chip: 4.35:1 → full-strength inverse.
- Table group headers: 4.27:1 on `surface-2` → `text-ink` (design's muted grey was below 4.5).

Tokens remain final; failures are reported, not hidden.

## 9. Gates and verification

`npm run verify` = TypeScript + token unit tests + colour-literal gate (37 files) + Playwright e2e.

- **52 e2e gates** across `frame`, `step1`, `step2`, `step3` specs — all green.
- Coverage: pre-hydration HTML, no overflow at 360/390/768/1024/1440, keyboard-only operation, clipboard, every derived figure, axe (no critical/serious at 390 on all three steps).
- Mutation harness: 5 mutants killed across S4/S5 reviews; files restored byte-identical.
- Evidence: `docs/evidence/s1..s5/step{N}-{390,1440}.png` (10 files).

## 10. Deliberately excluded (by plan)

- "Aperçu des états" chips.
- UX Pilot watermark.
- Mobile sticky WhatsApp CTA on step 3 (duplicate of the share panel).
- Footer's second "Refaire" link (note shown once).

## 11. Open points / known limits

1. **No cross-step state** (biggest gap): step 2 always shows "Jeux vidéo" + 10 000 MAD; step 3 always shows the same build.
2. **No backend integration**: pure frontend with fixtures; `apps/api` is never called.
3. **No auth / no user data**; share URL and WhatsApp text are fixtures.
4. **Not deployed**, no CI for `web-imp`; folder is untracked.
5. **S5 evidence screenshots stale** (predate review edits).
6. **A11y coverage partial**: axe only at 390 px; no Lighthouse/perf budget.
7. **Share actions partial**: copy + print real; WhatsApp uses hardcoded text.
8. **No S6 scope agreed** — the flow is complete; next sprint undecided.

## 12. How to run

```bash
cd apps/web-imp
npm install
npx next dev -p 3300          # http://127.0.0.1:3300/etape/1
npm run verify                 # tsc + token tests + token gate + e2e
```

Playwright runs on port 3400 against `.next-e2e` with `reuseExistingServer: false`.

---

*Generated as part of the apps/web-imp redesign work. Tokens are final and were never adjusted to make a check pass.*
