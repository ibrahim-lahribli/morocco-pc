Superseded by: apps/web/docs/README.md on 2026-12-04 (V1 was removed; kept as the dated starting baseline).

# Frontend reset — STARTING requirements baseline (V1 inventory)

**Status: STARTING requirements baseline adopted under owner decision D2 (2026-12-02, RFC Revision 22
§29).** This is a baseline the owner will refine, **not a frozen specification**. It records what V1
(`apps/web`) does today so the new frontend starts from evidence rather than from memory. It is
documentation only: it touches no code, CI, gate, config, contract or `apps/web` file, contacts no
database, and gates nothing. RFC §14.7 is the design-side statement of this same inventory; §29 is the
owner-decision record that adopts it.

Evidence was gathered **read-only at SHA `f077afa`** (the `master` commit that contains `apps/web` after
PR #87). The analysis was re-checked unchanged at the branch base `d3e1207` (PR #88, which repointed
source and test files only); no file under `apps/web`, `contract/` or the cited gates moved between the
two. The route enumeration below is the `apps/web/app` tree at that SHA.

## 1. V1 route families (16)

**What "route-defining file" means here.** The count is **21** files: 17 `page.tsx`, plus
`not-found.tsx`, plus `api/analytics/config/route.ts`, plus `robots.ts`, plus `sitemap.ts`. The full
`apps/web/app` tree contains **24** such files; the **3 excluded** are `layout.tsx` (the shell, which
defines no route of its own) and the two `opengraph-image.tsx` metadata factories, which attach to their
parent route (the results route and the preset-landing route) rather than defining a route.

The 21 files group into **16 families**:

1. **Home** — `app/[locale]/page.tsx`.
2. **Configurator / wizard** — `app/[locale]/configurer/page.tsx`.
3. **Results** — `app/[locale]/config/[id]/page.tsx`.
4. **Preset landing** — `app/[locale]/[presetSlug]/page.tsx`.
5. **Catalog index** — `app/[locale]/composants/page.tsx`.
6. **Catalog detail** — `app/[locale]/composants/[slug]/page.tsx`.
7. **Catalog compare** — `app/[locale]/composants/comparer/page.tsx`.
8. **Saved builds** — `app/[locale]/enregistrements/page.tsx`.
9. **Guides index** — `app/[locale]/guides/page.tsx`.
10. **Guides detail** — `app/[locale]/guides/[slug]/page.tsx`.
11. **Legal pages** (×3) — `confidentialite`, `contact`, `mentions-legales`.
12. **Proof sheets** (×3, noindex) — `kit`, `tokens`, `format`.
13. **404 boundary** — `app/[locale]/not-found.tsx`.
14. **Catch-all** — `app/[locale]/[...rest]/page.tsx`.
15. **App-owned analytics API** — `app/api/analytics/config/route.ts`.
16. **SEO metadata** (×2) — `robots.ts` and `sitemap.ts`.

**Route-count note.** This baseline reports **16** route families, matching the investigation summary's
count: the **404 boundary (`not-found.tsx`)** and the **`[...rest]` catch-all** are counted as **two
separate families (13 and 14)**, not one. Catalog index/detail/compare and guides index/detail are
likewise split. Every file appears in Appendix A, so no route is lost.

## 2. V1 contract path allowlist (10 paths)

V1's consumer-side allowlist names exactly ten operations of the then-current `contract/openapi-1.10.0.json` (the live contract is now `contract/openapi-1.12.0.json`) — the
count the consumer gate pins. Not all are called by the user-facing UI: `getHealth()` is exported by
the client but no application caller uses it, so health is exercised only by test and server-readiness
infrastructure:

- `GET /v1/health`
- `GET /v1/meta/options`
- `POST /v1/recommendations`
- `GET /v1/recommendations/{id}`
- `GET /v1/presets`
- `GET /v1/catalog/products`
- `GET /v1/catalog/products/{slug}`
- `GET /v1/catalog/products/{slug}/price-history`
- `GET /v1/recommendations/{id}/builds/{rank}/swap-preview`
- `POST /v1/recommendations/{id}/builds/{rank}/swap`

Evidence: V1's consumer-side allowlist `apps/web/scripts/check-api-types.mjs:42-53` and the API client
`apps/web/lib/api/client.ts`, both removed with V1 on 2026-12-04; V1's generated types came from the
then-current contract. The live contract is `contract/openapi-1.12.0.json`. The contract
stays authoritative and is untouched by the reset; the new frontend's gate must pin whatever contract
version it consumes (see §5).

## 3. Environment-variable NAMES (never values)

Names only; no value, host or secret is recorded here.

**Runtime:**

- `NEXT_PUBLIC_API_BASE_URL`
- `API_BASE_URL`
- `NEXT_PUBLIC_SITE_URL`
- `ANALYTICS_PROVIDER`
- `ANALYTICS_DOMAIN`
- `ANALYTICS_WEBSITE_ID`
- `ANALYTICS_SCRIPT_URL`

**Tooling and tests:**

- `MOCK_API_PORT`
- `MOCK_CATALOG_SLOW`
- `MOCK_CATALOG_SLOW_SIZE`
- `MOCK_CATALOG_SLOW_DELAY_MS`
- `CI`
- `E2E_APP_API_BASE_URL`
- `E2E_BROWSER_API`
- `E2E_ENGINE_API`
- `SCREENSHOT_DIR`

Evidence: `apps/web/.env.example`, `apps/web/README.md`, and the e2e specs that read the `E2E_*`,
`MOCK_CATALOG_SLOW*` and `SCREENSHOT_DIR` names.

## 4. Quality budgets to carry over

These are requirements. The tools that enforce them in V1 are V1 implementations that may be
re-implemented for the new frontend; the budget values are not to be relaxed.

- **Accessibility:** axe WCAG 2.0/2.1/2.2 level A + AA, both locales (`fr`, `ar`)
  — `apps/web/e2e/a11y.spec.ts:31,34` (locales and WCAG tag set), `:52` (the audited route list).
- **Lighthouse:** error-level assertions aggregated as the median of three runs
  — `apps/web/lighthouserc.cjs:73` LCP ≤ 2500 ms, `:74` CLS ≤ 0.1, `:75` script transfer
  ≤ 174080 B (170 KB), `:78` performance category score ≥ 0.9.
- **i18n parity:** `messages/fr.json` and `messages/ar.json` must carry the same keys **and** the same
  ICU placeholders per key — `apps/web/scripts/check-i18n.mjs` rule 5, lines 24-35.
- **Design-token gate:** no raw hex colours and no raw palette utilities outside the token file
  — `apps/web/scripts/check-tokens.mjs:35-59` (tokens live in `app/globals.css`).
- **RTL logical properties:** no physical side/alignment utilities — `apps/web/scripts/check-tokens.mjs`
  rules 3-4 (lines 48-58) plus `apps/web/e2e/rtl.spec.ts`.
- **Error-state map (required):** the new frontend must keep one alert primitive and a consistent
  voice, and render a named state for every failure on every API-consuming surface. A universal
  request-reference-plus-retry rule is a **new requirement**: V1 does **not** meet it today, because it
  surfaces a request id only on wizard-submit server errors and the results loader's unavailable
  outcome exposes status and `Retry-After` but no request id. The new frontend must either meet the
  stronger rule wherever the API supplies a request id, or record an explicit per-state exception;
  retry is required for transient failures, while a rate-limited response stays a wait state
  (countdown), not an immediate retry.

The table records what V1 actually does today, for every operation named in §2's allowlist, per
surface and state. Where an operation has no user-visible failure state, the row says so.
Request ids are surfaced only in the wizard-submit server-error alert, when the API supplies one
(`submit.ts:167-168`, `submit-panel.tsx:118-126`); no other surface renders one — the results-page
unavailable outcome exposes status and `Retry-After` but not the request id.

| Surface / operation | Failure | V1 behaviour today | Source |
|---|---|---|---|
| Wizard submit, `POST /v1/recommendations` | 422 validation | inline per-field messages; a general sentence only for a field with no control | `submit-panel.tsx:100-137`, `submit.ts:154` |
| | 413 too large | error alert | `submit.ts:152` |
| | 429 rate limited | warning with a `Retry-After` countdown; a wait state, not an immediate retry | `submit.ts:161`, `submit-panel.tsx:109`, `e2e/states.spec.ts` |
| | 503 or network (`status 0`) | "unavailable" alert with retry | `submit.ts:163-166` |
| | other 5xx | "server" alert showing the request id when present, with retry | `submit.ts:167-168`, `submit-panel.tsx:118-125` |
| Wizard options, `GET /v1/meta/options` | any | error alert plus a "Réessayer" retry button | `configurer/wizard.tsx:434-442`, `e2e/states.spec.ts` |
| Results, `GET /v1/recommendations/{id}` | 404 or 400 | styled not-found | `config/[id]/page.tsx:152-188` |
| | 429 | alert with the supplied wait time as static text (no live timer; a missing `Retry-After` gets its own sentence) | `config/[id]/page.tsx:155-166` |
| | other | "unavailable" alert with a retry link; the request id is not surfaced | `lib/result/load.ts:42-62`, `config/[id]/page.tsx:152-188` |
| Catalog index, `GET /v1/catalog/products` | any | "unavailable" copy; no explicit retry control | `composants/page.tsx:27-28,96` |
| Compare, `GET /v1/catalog/products/{slug}` per sibling | 404 | that sibling becomes `missing`; the page shows its separate missing warning; readable siblings still render | `lib/catalog/load.ts:564`, `comparer/page.tsx:105,164` |
| | any other failure (thrown) | that sibling becomes `unavailable`; the page shows its unavailable warning; readable siblings still render; no retry | `lib/catalog/load.ts:571`, `comparer/page.tsx:106,165` |
| Catalog detail, `GET /v1/catalog/products/{slug}` | 404 | converted to `missing`; the page calls `notFound()` and renders the locale's styled 404 | `lib/catalog/load.ts:74-84`, `composants/[slug]/page.tsx:128` |
| | any other failure | the failure propagates so ISR keeps the last good copy; no error screen | `lib/catalog/load.ts:544-548` |
| Preset landing, `GET /v1/presets` | unreadable ribbon | falls back to committed fixtures and renders; no error state | `lib/presets/load.ts:78,104,145-152` |
| | ribbon names the preset, then `GET /v1/recommendations/{id}` fails | the failure propagates so ISR keeps the last good page; **no** fixture fallback (a named preset is real data, not demo data) | `lib/presets/load.ts:176-182` |
| | the named recommendation has no builds | treated as `missing` → 404 | `lib/presets/load.ts:185,202` |
| Product price history, `GET /v1/catalog/products/{slug}/price-history` | 404 | treated as an empty series; the section renders its "no reading" sentence | `lib/catalog/load.ts:405`, `components/price-history.tsx:176-179` |
| | network, other non-2xx, or a 2xx that is not JSON | the failure propagates so ISR keeps the last good page; no error screen, no retry control | `lib/catalog/load.ts:396-424`, `composants/[slug]/page.tsx:152` |
| Swap picker, candidate load `GET /v1/catalog/products?role=…` | any | inline "could not load" warning asking the reader to retry; no retry control (re-selecting the role re-reads) | `components/result/swap-panel.tsx:274-285,409-417` |
| Swap preview, `GET /v1/recommendations/{id}/builds/{rank}/swap-preview` | 404 `BUILD_NOT_EVALUABLE` | distinct "cannot be evaluated" sentence; the reader may press preview again (manual retry) | `lib/result/swap.ts:319-326`, `swap-panel.tsx:294-304,452-454` |
| | 429 | static "wait a moment" sentence, not a countdown; no automatic retry | same |
| | 422 | "invalid request" sentence | same |
| | other or network | generic failure sentence; manual retry | same |
| Swap commit, `POST /v1/recommendations/{id}/builds/{rank}/swap` | 409 `SWAP_ALREADY_COMMITTED` | dedicated "already replaced" sentence; the page refreshes to the server's build | `lib/result/swap.ts:298-308`, `swap-panel.tsx:320-333,458-462` |
| | 409 `SWAP_NOT_COMMITTABLE` or `SWAP_ROLE_ABSENT` | "refused" sentence (the catalogue or compatibility moved) | same |
| | 404 | "cannot be evaluated" sentence | same |
| | 429 | static "wait a moment" sentence | same |
| | 422 | "invalid request" sentence | same |
| | other or network | generic failure sentence; manual retry by pressing Apply again | same |
| Health, `GET /v1/health` | any | none — `getHealth()` is exported by the client but no UI calls it, so there is no user-visible failure state | `lib/api/client.ts:267` |

## 5. Gates the new frontend must re-introduce

- **Consumer-side contract-drift gate.** It replaces `apps/web/scripts/check-api-types.mjs`: a pinned
  contract version (1.10.0 at line 37), a ten-path allowlist (lines 42-53), and a byte-equal regeneration
  comparison (lines 90-110). Paired with the compile gate `apps/web/lib/api/compile-gate.ts`. This is
  the gate that R-38's re-open names.
- **Contract → frontend CI trigger.** A workflow that runs the frontend's gates when `contract/**`
  moves, not only when the frontend's own files move — `.github/workflows/web.yml:18` (push paths) and
  `:23` (pull-request paths).

## 6. What is NOT carried over

The reset abandons the V2 direction and starts a new frontend; the following are V1/V2 implementation
detail, not requirements:

- **Next.js 16 / App Router specifics:** `proxy.ts`, the `next.config.ts` rewrite-plus-plugins setup,
  `mdx-components.tsx`, the `[...rest]` 404 trick, and the two Satori `opengraph-image.tsx` factories.
- **Deployment targets:** `open-next.config.ts`, `wrangler.jsonc`, and the frontend descriptors in
  `render.yaml` — the hosting decision for the new frontend is deferred (D5; RFC §29). API hosting
  is Render recommended, owner decision pending (B6); `fly.toml` was never used and was deleted
  2026-12-07 after the owner verified no Fly app exists.
- **V1 `package.json` scripts:** the fixed port 3210 (`dev`/`start`), the `gen:api-types` pin to
  1.10.0, `mock:api`, and `test:lighthouse`.
- **Fixture mock and the Playwright suite:** the committed fixture mock and the ~40 Playwright specs
  keyed to fixture ids and ports 3210-3211.
- **`apps/web/AGENTS.md`** and its nextjs-agent-rules block.
- **The `apps/web/design-v2/home-page-design/` prototype.**
- **Starter/template SVG assets:** `public/*.svg` (`file`, `globe`, `next`, `vercel`, `window`).
- **Generated `lib/api/schema.d.ts`** (regenerated from whatever contract the new frontend pins).
- **French-only untranslated proof sheets** (`kit`, `tokens`).

## Appendix A — file → family map (all 21 route-defining files)

Every route-defining file in the `apps/web/app` tree at `f077afa`, mapped to its family, so no route is
lost and the 16-family count is reproducible.

| # | File (`apps/web/`) | Family |
|---|---|---|
| 1 | `app/[locale]/page.tsx` | 1 Home |
| 2 | `app/[locale]/configurer/page.tsx` | 2 Configurator / wizard |
| 3 | `app/[locale]/config/[id]/page.tsx` | 3 Results |
| 4 | `app/[locale]/[presetSlug]/page.tsx` | 4 Preset landing |
| 5 | `app/[locale]/composants/page.tsx` | 5 Catalog index |
| 6 | `app/[locale]/composants/[slug]/page.tsx` | 6 Catalog detail |
| 7 | `app/[locale]/composants/comparer/page.tsx` | 7 Catalog compare |
| 8 | `app/[locale]/enregistrements/page.tsx` | 8 Saved builds |
| 9 | `app/[locale]/guides/page.tsx` | 9 Guides index |
| 10 | `app/[locale]/guides/[slug]/page.tsx` | 10 Guides detail |
| 11 | `app/[locale]/confidentialite/page.tsx` | 11 Legal |
| 12 | `app/[locale]/contact/page.tsx` | 11 Legal |
| 13 | `app/[locale]/mentions-legales/page.tsx` | 11 Legal |
| 14 | `app/[locale]/kit/page.tsx` | 12 Proof sheets |
| 15 | `app/[locale]/tokens/page.tsx` | 12 Proof sheets |
| 16 | `app/[locale]/format/page.tsx` | 12 Proof sheets |
| 17 | `app/[locale]/not-found.tsx` | 13 404 boundary |
| 18 | `app/[locale]/[...rest]/page.tsx` | 14 Catch-all |
| 19 | `app/api/analytics/config/route.ts` | 15 App-owned analytics API |
| 20 | `app/robots.ts` | 16 SEO metadata |
| 21 | `app/sitemap.ts` | 16 SEO metadata |

**Excluded from the 21-count (3), listed so the 24-file tree is fully accounted for:**

| File (`apps/web/`) | Role | Attaches to |
|---|---|---|
| `app/[locale]/layout.tsx` | shell, defines no route | all locale routes |
| `app/[locale]/config/[id]/opengraph-image.tsx` | metadata factory | family 3 Results |
| `app/[locale]/[presetSlug]/opengraph-image.tsx` | metadata factory | family 4 Preset landing |
