# Morocco-PC Frontend Redesign — `apps/web-imp`

**Report date:** 2026-12-07
**Scope:** the new frontend built from scratch under `apps/web-imp/` (the Morocco-PC 3-step configurator). It does not touch, read, reuse or delete `apps/web` or `apps/web-v2`, which another agent owns.
**Status:** Sprints S1–S5 are complete and reviewed, plus one redesign pass on step 2 (S6, committed 2026-12-10). The 3-step flow runs end to end. No deployment.

---

## 1. What this frontend is

A mobile-first, French-language 3-step PC-build configurator for the Moroccan market:

1. `/etape/1` — "De quoi avez-vous besoin ?" — pick a usage.
2. `/etape/2` — "Votre budget" — set a budget, then pick one of three builds from a tabbed header.
3. `/etape/3` — "Votre configuration" — final summary, component table, share.

It is a presentation layer only: components, prices and totals are fixtures derived once in `lib/`, not fetched from an API. Cross-step state is not wired yet (see §9).

## 2. Stack and conventions

- **Next.js 15.5** App Router, React 19, TypeScript strict, Tailwind v4 with `@theme` tokens.
- **Own package and lockfile** (`apps/web-imp/package.json`, `apps/web-imp/package-lock.json`). No root `package.json`, workflow or config file was changed.
- **No authentication anywhere** (matches the rest of the tree).
- **Static generation:** `generateStaticParams` + `dynamicParams = false` for `/etape/[step]`; only steps 1/2/3 exist.
- **Two ports:** dev server on **3300**, Playwright/e2e server on **3400** (build dir `.next-e2e`, `reuseExistingServer: false`). Never redirect a running dev server's output into the project tree (`scratch/…` included): `next dev` watches every file, so each log line recompiles, each recompile logs, and an open page reload-loops. Write logs to a path outside the repo.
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
├── components/                   # 27 components (see §5)
├── lib/
│   ├── format.ts                # formatMad (U+00A0 separators)
│   ├── budget.ts                # 6 stops, default index 2
│   ├── usages.ts
│   ├── steps.ts
│   ├── proposal.ts              # one set of priced rows; the three builds derive from it
│   └── configuration.ts         # step-3 fixtures (date, share URL, excluded items)
├── e2e/                         # frame, step1, step2, step3 specs
├── test/                        # token + build-derivation unit tests
├── scripts/                     # check-tokens.mjs, verify.mjs
├── docs/evidence/s1..s5/        # 10 screenshots (390 + 1440 per sprint)
└── playwright.config.ts
```

## 5. Components (27)

Frame: `site-header`, `step-progress`, `step-body`, `hero`, `motif`, `glyphs`.
Step 1: `option-card`, `option-group`, `trust-chips`, `action-bar`, `step1-content`.
Step 2: `budget-slider`, `number-stepper`, `budget-card`, `build-tabs`, `build-card`, `component-glyph`, `usage-illustration`, `step2-content`.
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
`lib/proposal.ts`, the step-2 build card (`build-card`, landed as `proposal-card`), `component-glyph`, `usage-illustration`. ActionBar gains `back` / `nextLabel` + 3-column desktop grid. Build card (total 8 910, 89 % of budget, 1 090 remaining) with a disclosure for the other four components. The two alternative cards and the hero usage chip that shipped alongside it are **gone** — S6 replaced that surface with the tabbed header.

### S4 review (fresh eyes)
- Removed `formatDelta` (negative branch unreachable; badge is a literal `+`).
- `BUILD_COMPONENTS` → private `COMPONENTS`.
- `PROPOSAL_BUDGET` now `BUDGET_STOPS[DEFAULT_BUDGET_INDEX]`.
- Dropped dead `peer` class and `usage-chip-edit` testid.
- Delta asserted against displayed totals.
- 38/38 green, 2 mutants killed.

### S5 — Step 3
`configuration-hero`, `summary-card` ("En bref" 89 % / 40 %), `component-table` (Performances 6 090 / Plateforme & boîtier 2 820, total 8 910), `compatibility-note`, `excluded-card` + `excluded-glyph`, `share-panel` (WhatsApp / `Copier le lien` / `Imprimer / PDF`, URL `morocco-pc.ma/c/K7Q2-XM4R`), retry link to `/etape/2`. **No action bar on step 3.**

### S5 review (fresh eyes)
- Copy confirmation resets after 2 s.
- `SummaryRow` 6 props → 5 (`tone` lookup + `name`-derived testids).
- Cut unused testids `summary-card` / `share-panel`.
- Group-subtotal assertion scoped to `section[aria-labelledby]` (first version returned `[8910, 8910]` — a real bug it exposed).
- Compatibility note's "8 composants" derived from table row count.
- Added overflow gates at 360/390/1440.
- 52/52 e2e, verify PASS, 3 mutants killed, files restored byte-identical. S5 screenshots were **not** re-shot (evidence slightly stale).

### S6 — Step 2 shortened, builds as tabs (owner brief, 2026-12-08)

Four deletions and one surface change, all on step 2:

- Hero **usage chip** ("Modifier") deleted with its component; the way back is the action bar's `Retour : Besoin` link, which was already there.
- The **"Résultat pour 10 000 MAD"** line deleted. The budget card's own headline carries `data-testid="budget-amount"`, so the gates that read it moved there rather than losing the assertion.
- Budget footnote cut to two lines at 360 px: « Uniquement les paliers prévus pour cet usage. Le budget couvre les composants du PC. »
- The proposal card + two alternative cards became **one card behind a three-tab header** (`build-tabs`): real `tablist` / `tab` / `tabpanel`, roving tabindex, arrow keys with automatic activation. The strip is one tab stop.
- Step 2 page height at 390×844: **980–991 px, from ~1 342 px** (−353 px).

Naming follows the owner's mock everywhere, including step 3's hero: **Équilibrée / Graphismes / Mémoire**, and "Notre recommandation" for the proposed build.

The action bar needed a layout change, not a truncation. Measured at 360 px, "Graphismes · 9 640 MAD" needs 147 px in a 129 px column, so no combination of gaps and padding fits: below 1024 the build name now sits on the small line ("Votre choix · Graphismes", 123 px) and the price keeps the 12.5 px line to itself. The bar stays 73 px tall because its height is the 48 px button plus padding, not the text — a gate asserts both (no truncation, and never taller than `main`'s 80 px reservation).

The tab header shipped through a **temporary dev-only A/B switcher** (`dev-tabs-switcher`, `lib/dev-tabs.ts`): A boxed, B underlined, one markup tree styled by `data-tabs` on the tablist. **Owner ruling 2026-12-10: variant A (encadré) is the shipped header.** The switcher, the underline variant's CSS, the `TABS_AB` build flag and `e2e/dev-tabs.spec.ts` were deleted the same day; the strip's interaction states (selected / hover / press / focus), the 4 px daylight between tabs and the stepper's matching pointer states were refined and gated in the same pass.

**Owner decisions taken in this pass:** the mock's coral delta is 2.14:1 on the strip, so inactive tabs keep `text-ink-muted` (≈4.7:1) and selection never depends on colour alone (weight + fill + ring). Step 3 still shows the recommended build whatever tab is selected — out of scope by ruling, not by oversight.

## 7. Derived numbers (single source of truth)
`lib/proposal.ts` holds the eight component rows once, and the substitutions that make the other two builds. Everything else is derived:

- Build total = sum of rows = **8 910 MAD**.
- Budget share = total / opening stop (10 000) = **89 %**.
- Graphics share = GPU row (3 590) / total = **40 %**.
- Group subtotals: Performances **6 090**, Plateforme & boîtier **2 820**.
- Remaining budget = **1 090**.
- Tab deltas = each build's derived total minus 8 910: **+730** and **+770**. They are no longer stored: `buildFor` merges the priced substitutions into the rows, the total is their sum, and the delta is that sum minus the recommended build's — so a price edit cannot leave a badge disagreeing with its own rows. `test/build-invariants.test.mjs` asserts all of it for the three builds.
- Step 3 fixtures: `CONFIGURED_ON` "1 décembre 2026", `SHARE_URL` `https://morocco-pc.ma/c/K7Q2-XM4R`, 5 excluded items.

Step 2 and step 3 therefore cannot disagree about a price; tests assert the relationships rather than repeating fixtures.

## 8. Accessibility decisions (tokens untouched)

Three measured contrast failures were fixed by changing the **usage**, never a token:

- White on coral pill: 2.29:1 → navy ink.
- Tab deltas: the mock's coral on the strip measures **2.14:1**, so inactive tabs keep `text-ink-muted` (≈4.7:1) instead. Coral stays on non-text accents.
- Table group headers: 4.27:1 on `surface-2` → `text-ink` (design's muted grey was below 4.5).

Non-text contrast is checked where axe does not look: the hover state's aqua edge is 1.79:1 against the strip, below WCAG 1.4.11's 3:1 for UI parts, so it is never the only signal — the fill, the bolder label and the ring carry the state too, and the strip stays legible in greyscale.

Tokens remain final; failures are reported, not hidden.

## 9. Gates and verification

`npm run verify` = TypeScript + unit tests (13: token maths, colour pairs, build derivation) + colour-literal gate (36 files) + Playwright e2e.

- **69 e2e gates** across `frame`, `step1`, `step2`, `step3` specs, all green by default — the 5 temporary `dev-tabs` gates left with the A/B control when the owner picked variant A.
- Coverage: pre-hydration HTML, no overflow at 360/390/768/1024/1440, keyboard-only operation, clipboard, every derived figure, the action bar at 360 (no truncated name, never taller than its reservation), the strip's selected/hover/press/focus states and its 4 px inter-tab gap, the stepper's pointer states, axe with no critical/serious at 390 on all three steps.
- Mutation harness: 5 mutants killed across S4/S5 reviews; files restored byte-identical.
- Evidence: `docs/evidence/s1..s5/step{N}-{390,1440}.png` (10 files) plus `docs/evidence/s6/` (the strip's three states and the stepper's two at 390 and 1440, 14 files).

## 10. Deliberately excluded (by plan)

- "Aperçu des états" chips.
- UX Pilot watermark.
- Mobile sticky WhatsApp CTA on step 3 (duplicate of the share panel).
- Footer's second "Refaire" link (note shown once).
- Step 3 honouring the selected tab (owner ruling, S6): the chosen build's name and price reach the action bar, but `/etape/3` still renders the recommended build.

## 11. Open points / known limits

1. **No cross-step state** (biggest gap): step 2 always shows "Jeux vidéo" + 10 000 MAD; step 3 always shows the same build.
2. **No backend integration**: pure frontend with fixtures; `apps/api` is never called.
3. **No auth / no user data**; share URL and WhatsApp text are fixtures.
4. **Not deployed**, no CI for `web-imp`; committed on `apps/web-imp`, not merged to `master`.
5. **S5 evidence screenshots stale** (predate review edits).
6. **A11y coverage partial**: axe only at 390 px; no Lighthouse/perf budget.
7. **Share actions partial**: copy + print real; WhatsApp uses hardcoded text.
8. **Next sprint undecided** — S6 is complete; the flow is done.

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
