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

## 1. V1 route families (15)

**What "route-defining file" means here.** The count is **21** files: 17 `page.tsx`, plus
`not-found.tsx`, plus `api/analytics/config/route.ts`, plus `robots.ts`, plus `sitemap.ts`. The full
`apps/web/app` tree contains **24** such files; the **3 excluded** are `layout.tsx` (the shell, which
defines no route of its own) and the two `opengraph-image.tsx` metadata factories, which attach to their
parent route (the results route and the preset-landing route) rather than defining a route.

The 21 files group into **15 families**:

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
13. **404 / not-found boundary** (×2) — `not-found.tsx` and the `[...rest]` catch-all.
14. **App-owned analytics API** — `app/api/analytics/config/route.ts`.
15. **SEO metadata** (×2) — `robots.ts` and `sitemap.ts`.

**The 16-vs-15 note, named explicitly.** The investigation summary counted **16** route families; this
baseline reports **15** because it groups the **404 boundary (`not-found.tsx`)** and the **`[...rest]`
catch-all** into **one family (13)**, while the summary counted them as two. This is the only grouping
difference: catalog index/detail/compare and guides index/detail are already split into separate families
here. Both files of family 13 appear in Appendix A, so neither route is lost.

## 2. API surface consumed (10 paths)

The frontend consumes exactly ten operations of `contract/openapi-1.10.0.json`:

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

Evidence: the consumer-side allowlist `apps/web/scripts/check-api-types.mjs:42-53`; the API client
`apps/web/lib/api/client.ts`; the generated types come from `contract/openapi-1.10.0.json`. The contract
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
- **Full error-state map with requestId + retry:** every API failure renders a named state and offers a
  retry — `apps/web/lib/wizard/submit.ts:136-170`, `apps/web/app/[locale]/configurer/submit-panel.tsx:100-137`,
  `apps/web/app/[locale]/config/[id]/page.tsx:152-188`, and `apps/web/e2e/states.spec.ts`.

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
  `fly.toml` / `render.yaml` — the hosting decision is deferred (D5; RFC §29).
- **V1 `package.json` scripts:** the fixed port 3210 (`dev`/`start`), the `gen:api-types` pin to
  1.10.0, `mock:api`, and `test:lighthouse`.
- **Fixture mock and the Playwright suite:** the committed fixture mock and the ~40 Playwright specs
  keyed to fixture ids and ports 3210-3211.
- **`apps/web/AGENTS.md`** and its nextjs-agent-rules block.
- **The `apps/web/design-v2/home-page-design/` prototype.**
- **CRA-era assets:** `public/*.svg` (`file`, `globe`, `next`, `vercel`, `window`).
- **Generated `lib/api/schema.d.ts`** (regenerated from whatever contract the new frontend pins).
- **French-only untranslated proof sheets** (`kit`, `tokens`).

## Appendix A — file → family map (all 21 route-defining files)

Every route-defining file in the `apps/web/app` tree at `f077afa`, mapped to its family, so no route is
lost and the 15-family count is reproducible.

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
| 17 | `app/[locale]/not-found.tsx` | 13 404 / not-found |
| 18 | `app/[locale]/[...rest]/page.tsx` | 13 404 / not-found |
| 19 | `app/api/analytics/config/route.ts` | 14 App-owned analytics API |
| 20 | `app/robots.ts` | 15 SEO metadata |
| 21 | `app/sitemap.ts` | 15 SEO metadata |

**Excluded from the 21-count (3), listed so the 24-file tree is fully accounted for:**

| File (`apps/web/`) | Role | Attaches to |
|---|---|---|
| `app/[locale]/layout.tsx` | shell, defines no route | all locale routes |
| `app/[locale]/config/[id]/opengraph-image.tsx` | metadata factory | family 3 Results |
| `app/[locale]/[presetSlug]/opengraph-image.tsx` | metadata factory | family 4 Preset landing |
