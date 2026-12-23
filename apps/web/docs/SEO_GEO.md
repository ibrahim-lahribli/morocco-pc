# SEO and GEO — `apps/web`

What the app currently serves to a crawler, the rules an agent must follow before changing anything
that affects indexing, the indexing policy this document recommends, and the ordered backlog that
would implement it.

Checked at `dd73fcbd8d2ead7acfde10825f607d2c52941715` on 2026-12-23. The 2026-12-16 pass measured
every route with `curl`; §1 records which rows were re-measured on 2026-12-23.

**Nothing in this document has been implemented.** No robots file, sitemap, metadata, canonical or
structured data was added. §5 is a recommendation, not a decision. §6 lists what the owner must
decide. §7 is a backlog for future PRs.

## 1. Method

The current state in §2 was measured, not read from source:

```bash
cd apps/web
npm run build
API_BASE_URL="" npx next start -p 3411
```

Then each route was fetched with `curl` and the **raw response body and headers** were read — not
the hydrated DOM, not a screenshot. Query-string variants, the 404 paths, the metadata routes and
the proxy refusals were fetched the same way. Both probe servers were stopped afterwards.

The 404 and `/c/[id]` rows were re-measured on 2026-12-23 the same way — raw bytes from a live
`next start` — but with the assertions committed as gates rather than as a one-off probe:
`e2e/error-states.spec.ts` reads the served document of the not-found routes and
`e2e/share-route.spec.ts` starts its own server against a controllable stub so the statuses are the
route's own answers. The rest of the table still carries the 2026-12-16 measurement.

Every source in §9 was opened on 2026-12-16. A rule is kept only if the source still says it. A
source that could not be read is marked UNPROVEN and no rule depends on it alone.

## 2. Current state, per route

`lang="fr" dir="ltr"` is on every 200 response (`app/layout.tsx:28`). No response carries an
`X-Robots-Tag` header.

| Route | Status | `<title>` | `<h1>` | Description | Canonical | Robots meta | JSON-LD | Server HTML body |
|---|---|---|---|---|---|---|---|---|
| `/` | 307 → `/etape/1` | `Morocco-PC` | none | none | none | none | none | redirect body only |
| `/etape/1` | 200, prerendered | `Morocco-PC` | `De quoi avez-vous besoin ?` | none | none | none | none | stepper, H1, subtitle, all three usage cards with titles and descriptions, trust chips, action bar |
| `/etape/2` | 200, prerendered | `Morocco-PC` | `Quel est votre budget ?` | none | none | none | none | stepper, H1, subtitle, then the Suspense fallback `Chargement…`. **No slider, no builds, no prices** |
| `/etape/3` | 200, prerendered | `Morocco-PC` | **none** | none | none | none | none | stepper, then `Chargement…`. **No hero, no composition, no share controls** |
| `/etape/9`, `/etape/0`, `/etape/abc` | 404 | `Page introuvable — Morocco-PC` — **one** | `Page introuvable` | none | none | `noindex` (2026-12-16 reading; the gate asserts status, title count and `lang`, not the tag) | none | `app/not-found.tsx`: one card, one action back to `/etape/1` |
| `/c/<known id>` | 200, `force-dynamic` server read | `Configuration partagée — Morocco-PC` | `Votre configuration` | none | none | `noindex, nofollow` | none | stepper, H1, `Configuration`, the real total and the budget figures from the server read, the pricing disclaimer. **No component names** — the composition groups mount collapsed |
| `/c/<unknown id>` | **404** | `Page introuvable — Morocco-PC` — **one** | `Page introuvable` (on hydration) | none | none | `noindex, nofollow` | none | the status, one title and the robots tag are in the served bytes; the not-found card is rendered by the client (§2.2) |
| `/v1/[...path]` | 404 or 503, or the upstream status | — | — | — | — | — | — | JSON |
| `/robots.txt`, `/sitemap.xml`, `/favicon.ico`, `/manifest.webmanifest` | 404 | as the 404 row | — | none | none | `noindex` | none | the French not-found document. **These four URLs were not re-measured on 2026-12-23** — the gate covers `/etape/9`, `/etape/0`, `/etape/abc` and an unknown path (`e2e/error-states.spec.ts:27-42`) |

### 2.1 What this means

- **The three step routes carry one identical `<title>` and no description.** `app/layout.tsx:13-15`
  exports a single `metadata` object with `title` only; no route exports `generateMetadata`.
- **Steps 2 and 3 serve no content to a crawler.** The build's content is fetched on the client
  after hydration. `/etape/2`'s server HTML contains a heading and a loading string; `/etape/3`'s
  contains neither a heading nor any configuration data.
- **`/c/[id]` now answers the upstream's own verdict.** `app/c/[id]/page.tsx:18-30` reads the
  recommendation on the server (`lib/api/server-recommendation.ts`), calls `notFound()` for an
  upstream 404 and lets every other failure throw, so an unknown id is 404 and an outage is 500 —
  never a 404 (`e2e/share-route.spec.ts:182-266`). Its server HTML now holds the total and the
  budget figures, but still no component names, because `ComponentComposition` renders its groups
  closed until clicked (`e2e/step3.spec.ts:60-96`).
- **The 404 page is French and carries one `<title>`.** `app/not-found.tsx` replaced Next's built-in
  English page on 2026-12-23; the invalid two-`<title>` body is gone.
- **A query string changes nothing.** `/etape/1` and `/etape/1?use_case=GAMING` return
  byte-identical bodies; `?use_case=BOGUS` is also 200 with the same body. The query is read by
  `useSearchParams()` after hydration.
- **The 404 body carries `lang="fr"`.** Verified on 2026-12-23 for the static-route 404s: the raw
  document contains `lang="fr"` (`e2e/error-states.spec.ts:39`). The dynamic `/c/[id]` error shell
  does not (§2.2) — it is not the app's markup.

### 2.2 What the served bytes of a failed `/c/[id]` hold

`e2e/error-states.spec.ts:29-41` asserts one `<title>`, one `<h1>` and one `<main>` in the raw
document for the static-route 404s. The dynamic share route is different and the difference is
measured, not assumed: when `notFound()` or a throw ends a dynamic segment's render, App Router
answers with its own error document — `<html id="__next_error__">`, no `<main>`, no `lang` —
carrying the correct status, exactly one `<title>` (the segment's own metadata, so a 404 reads
`Page introuvable — Morocco-PC` and an outage keeps `Configuration partagée — Morocco-PC`) and
`noindex, nofollow`. The boundary markup from `app/not-found.tsx` / `app/error.tsx` arrives on
hydration. Measured on 2026-12-23 against a live `next start` with a stubbed upstream
(`e2e/share-route.spec.ts:182-200,246-266`; the raw bodies were compared with the hydrated DOM in
the same run). A crawler that executes JavaScript sees the boundary; a crawler that reads
only the bytes sees the status, the single title and no content — which is the correct signal for a
`noindex, nofollow` URL, and is why the status is what the route is required to get right.

## 3. What does not exist at all

| Thing | State | Evidence |
|---|---|---|
| `app/robots.ts` or a static `robots.txt` | absent | `/robots.txt` answers 404 |
| `app/sitemap.ts` or a static sitemap | absent | `/sitemap.xml` answers 404 |
| `metadataBase` | absent | `app/layout.tsx:13-15` |
| `alternates.canonical` | absent | no `rel="canonical"` in any body |
| `description` | absent | no `<meta name="description">` in any body |
| `openGraph` / `twitter` | absent | no `og:` or `twitter:` in any body |
| `application/ld+json` | absent | no JSON-LD in any body |
| `hreflang` / `alternates.languages` | absent | no `hreflang` in any body |
| `icons` / `manifest` | absent | `/favicon.ico` and `/manifest.webmanifest` answer 404 |
| A `viewport` export | absent | Next's default applies |
| `llms.txt` | absent | — |

`app/not-found.tsx` and `app/error.tsx` were listed in this table on 2026-12-16 and are not any
more: both exist since 2026-12-23 (§2.2, rule 6.3). Everything still in the table is absent.

## 4. Rules

MUST / SHOULD / SKIP is this document's recommendation for `apps/web`. **Status** is the source's:
CONFIRMED means the URL was opened on the date shown and still says it; UNPROVEN means it could
not be read.

### 4.1 Metadata

| # | Rule | Level | Why | Source | Status | How to test |
|---|---|---|---|---|---|---|
| 1.1 | Every page that should be indexed needs a unique `<title>` and a unique meta description | MUST | Google lists a missing page title and a missing meta description as errors; titles and descriptions should be unique per page | [javascript-seo-basics](https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics), [mobile-first-indexing](https://developers.google.com/search/docs/crawling-indexing/mobile/mobile-sites-mobile-first-indexing) — 2026-12-16 | CONFIRMED | `curl -s URL \| grep -o '<title>[^<]*</title>'` and `grep 'name="description"'`; compare across routes |
| 1.2 | Per-route metadata comes from `generateMetadata` or a route `metadata` export | SHOULD | It is the mechanism Next.js provides; a route cannot vary its metadata without it | [generate-metadata](https://nextjs.org/docs/app/api-reference/functions/generate-metadata) (lastUpdated 2026-12-01) — 2026-12-16 | CONFIRMED | read `app/**/page.tsx` for an exported `metadata` or `generateMetadata` |
| 1.3 | Never change a title or a canonical with client-side JavaScript | MUST | Google requires the canonical in the HTML source and says it must not be changed by JS | [consolidate-duplicate-urls](https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls), [javascript-seo-basics](https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics) — 2026-12-16 | CONFIRMED | compare `curl -s URL` with the hydrated DOM in a browser |
| 1.4 | Do not change a page's date unless its content has substantially changed | MUST | Google's guidance for content shown as a supporting link in generative AI features | [gen-ai-attribution-factuality](https://developers.google.com/search/docs/fundamentals/gen-ai-attribution-factuality) — 2026-12-16 | CONFIRMED | review any `datePublished` / `dateModified` against the diff |

### 4.2 `metadataBase` and canonical

| # | Rule | Level | Why | Source | Status | How to test |
|---|---|---|---|---|---|---|
| 2.1 | Set `metadataBase` before adding any canonical or Open Graph URL | MUST | Next.js resolves relative metadata URLs against it; a canonical must be an absolute URL | [metadata file conventions](https://nextjs.org/docs/app/api-reference/file-conventions/metadata) (lastUpdated 2026-11-07), [consolidate-duplicate-urls](https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls) — 2026-12-16 | CONFIRMED | `curl -s URL \| grep 'rel="canonical"'` — the href must be absolute |
| 2.2 | A canonical must be self-referential on the page it canonicalises, and must be in `<head>` | MUST | Google's recommended setup | [consolidate-duplicate-urls](https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls) — 2026-12-16 | CONFIRMED | fetch the page and check the tag is in `<head>` and equals the fetched URL |
| 2.3 | Never use `robots.txt` for canonicalisation | MUST NOT | Google states it explicitly | [consolidate-duplicate-urls](https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls) — 2026-12-16 | CONFIRMED | read the robots file for `Disallow` used as a canonical |
| 2.4 | Do not use `noindex` to choose a canonical page within one site | SHOULD NOT | Google does not recommend it | [consolidate-duplicate-urls](https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls) — 2026-12-16 | CONFIRMED | review every `noindex` against the canonical set |

### 4.3 Server rendering of public content

| # | Rule | Level | Why | Source | Status | How to test |
|---|---|---|---|---|---|---|
| 3.1 | Content that must be indexed must be present in the server HTML | MUST | "If the content isn't visible in the rendered HTML, Google won't be able to index it." | [javascript-seo-basics](https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics) — 2026-12-16 | CONFIRMED | `curl -s URL \| grep '<the text>'` — a miss is a fail. **`/c/[id]` now passes for the total and the budget figures with JavaScript disabled** (`e2e/share-route.spec.ts:141-156`); it still fails for the component names (rule 3.3) |
| 3.2 | Never depend on `localStorage` or `sessionStorage` for content | MUST | Google's Web Rendering Service clears both across page loads | [fix-search-javascript](https://developers.google.com/search/docs/crawling-indexing/javascript/fix-search-javascript) — 2026-12-16 | CONFIRMED | grep `app/`, `components/`, `lib/` for `localStorage` and `sessionStorage` — currently zero hits |
| 3.3 | Never lazy-load primary content on user interaction | MUST | Google's mobile-first indexing guidance | [mobile-first-indexing](https://developers.google.com/search/docs/crawling-indexing/mobile/mobile-sites-mobile-first-indexing) — 2026-12-16 | CONFIRMED | read the component; a click-to-load primary section is a fail. **`/c/[id]` fails this**: every composition group starts collapsed and its panel is not rendered until clicked (`components/component-composition.tsx:22-24,106`), so the served bytes hold the group names, counts and subtotals but no component names |
| 3.4 | Never carry content in a URL fragment | MUST NOT | Fragments are not sent to the server and are not indexed as separate pages | [fix-search-javascript](https://developers.google.com/search/docs/crawling-indexing/javascript/fix-search-javascript) — 2026-12-16 | CONFIRMED | review any `#`-based routing |
| 3.5 | Never let client-side JavaScript decide the HTTP status of an error page | MUST | A SPA that reports 200 for an error page can get its error pages indexed | [fix-search-javascript](https://developers.google.com/search/docs/crawling-indexing/javascript/fix-search-javascript), [javascript-seo-basics](https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics) — 2026-12-16 | CONFIRMED | `curl -o /dev/null -w '%{http_code}' URL` on an error URL |
| 3.6 | Server-side or pre-rendered output is still worth doing even where a crawler runs JavaScript | SHOULD | It is faster for users and crawlers, and not every bot runs JavaScript | [javascript-seo-basics](https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics), [Bing blog](https://blogs.bing.com/webmaster/2018/10/bingbot-Series-JavaScript%2C-Dynamic-Rendering%2C-and-Cloaking-Oh-My/) — 2026-12-16 | CONFIRMED | — |

### 4.4 Robots

| # | Rule | Level | Why | Source | Status | How to test |
|---|---|---|---|---|---|---|
| 4.1 | Add a robots file at the root of `app/` that matches the Robots Exclusion Standard | SHOULD | Required by the policy in §5, and `/robots.txt` currently answers 404 | [robots file convention](https://nextjs.org/docs/app/api-reference/file-conventions/metadata/robots) (lastUpdated 2026-05-01) — 2026-12-16 | CONFIRMED | `curl -s -o /dev/null -w '%{http_code}' https://host/robots.txt` |
| 4.2 | Never block a page in `robots.txt` if its `noindex` must be read | MUST NOT | "If a page is disallowed from crawling through the robots.txt file, then any information about indexing or serving rules will not be found and will therefore be ignored." | [robots-meta-tag](https://developers.google.com/search/docs/crawling-indexing/robots-meta-tag), [block-indexing](https://developers.google.com/search/docs/crawling-indexing/block-indexing) — 2026-12-16 | CONFIRMED | for each `noindex` URL, confirm robots.txt does not disallow it |
| 4.3 | Never put `noindex` in `robots.txt` | MUST NOT | "Specifying the `noindex` rule in the robots.txt file is not supported by Google." | [block-indexing](https://developers.google.com/search/docs/crawling-indexing/block-indexing) — 2026-12-16 | CONFIRMED | read the robots file |
| 4.4 | A Next.js robots file is cached by default; a change takes effect on the next deploy | note | Stated in the file convention | [robots file convention](https://nextjs.org/docs/app/api-reference/file-conventions/metadata/robots) — 2026-12-16 | CONFIRMED | — |
| 4.5 | `noindex` may make Google skip rendering and JavaScript execution | note | Stated in the JavaScript SEO guide | [javascript-seo-basics](https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics) — 2026-12-16 | CONFIRMED | — |
| 4.6 | When rules conflict, the more restrictive one wins | note | Stated in the robots meta tag guide | [robots-meta-tag](https://developers.google.com/search/docs/crawling-indexing/robots-meta-tag) — 2026-12-16 | CONFIRMED | — |
| 4.7 | `googlebot` and `googlebot-news` are the only user-agent tokens Google reads in a meta tag | note | Other tokens are ignored | [robots-meta-tag](https://developers.google.com/search/docs/crawling-indexing/robots-meta-tag) — 2026-12-16 | CONFIRMED | — |
| 4.8 | `nosnippet` also prevents the page being used as direct input for AI Overviews and AI Mode | note | Stated in the robots meta tag guide | [robots-meta-tag](https://developers.google.com/search/docs/crawling-indexing/robots-meta-tag) — 2026-12-16 | CONFIRMED | — |

### 4.5 Sitemap

| # | Rule | Level | Why | Source | Status | How to test |
|---|---|---|---|---|---|---|
| 5.1 | A sitemap is not required, does not guarantee crawling or indexing, and omitting a URL does not stop it being crawled | note | Google's overview states all three | [sitemaps overview](https://developers.google.com/search/docs/crawling-indexing/sitemaps/overview) — 2026-12-16 | CONFIRMED | — |
| 5.2 | A site of about 500 pages or fewer that is comprehensively linked internally may not need a sitemap | note | Google's stated threshold | [sitemaps overview](https://developers.google.com/search/docs/crawling-indexing/sitemaps/overview) — 2026-12-16 | CONFIRMED | count the indexable URLs |
| 5.3 | At most 50,000 URLs per sitemap | MUST | Google's limit, restated in the Next.js convention | [sitemap file convention](https://nextjs.org/docs/app/api-reference/file-conventions/metadata/sitemap) (lastUpdated 2026-11-26) — 2026-12-16 | CONFIRMED | count `<url>` elements |
| 5.4 | List only URLs that should be indexed | SHOULD | A sitemap is a statement of intent; a `noindex` URL in it is a contradiction | [sitemaps overview](https://developers.google.com/search/docs/crawling-indexing/sitemaps/overview) — 2026-12-16 | CONFIRMED | diff the sitemap against the noindex set |
| 5.5 | A localised sitemap emits `xhtml:link rel="alternate" hreflang` | note | Stated in the Next.js convention | [sitemap file convention](https://nextjs.org/docs/app/api-reference/file-conventions/metadata/sitemap) — 2026-12-16 | CONFIRMED | — |

### 4.6 Real 404s

| # | Rule | Level | Why | Source | Status | How to test |
|---|---|---|---|---|---|---|
| 6.1 | A URL that has no page must answer a real 404 | MUST | "Use meaningful HTTP status codes"; a 200 error page can be indexed | [javascript-seo-basics](https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics), [fix-search-javascript](https://developers.google.com/search/docs/crawling-indexing/javascript/fix-search-javascript) — 2026-12-16 | CONFIRMED | `curl -o /dev/null -w '%{http_code}' URL` |
| 6.2 | `notFound()` injects `<meta name="robots" content="noindex" />` and returns 404 **only if it runs before the response starts** | note | Stated in the API reference | [not-found](https://nextjs.org/docs/app/api-reference/functions/not-found) (lastUpdated 2026-10-30) — 2026-12-16 | CONFIRMED | `e2e/share-route.spec.ts:193-196` — the share route calls it before any markup is emitted (`app/c/[id]/page.tsx:26-30`), and the served bytes carry both the 404 and the tag |
| 6.3 | `/c/[id]` answered 200 for every id | **fixed 2026-12-23** | The route now reads the recommendation on the server: an upstream 404 becomes `notFound()`, every other failure throws, so 429 / 503 / 500 / a dead socket answer 500 and never render the not-found page | `app/c/[id]/page.tsx:18-30`; `lib/api/server-recommendation.ts:61-68` | — | `e2e/share-route.spec.ts:182-266`; the boundary itself at `:202-227,268-284`. Residual: the boundary body needs JavaScript (§2.2) and the outage kinds are one screen |

### 4.7 Structured data

| # | Rule | Level | Why | Source | Status | How to test |
|---|---|---|---|---|---|---|
| 7.1 | Structured data must be a true representation of the page content | MUST | Google's policy; a violation can cause a manual action | [structured data policies](https://developers.google.com/search/docs/appearance/structured-data/sd-policies) — 2026-12-16 | CONFIRMED | compare each marked-up value with the visible text |
| 7.2 | Never mark up content that is not visible to the reader | MUST NOT | Google's policy | [structured data policies](https://developers.google.com/search/docs/appearance/structured-data/sd-policies) — 2026-12-16 | CONFIRMED | render the page and check the value is on screen |
| 7.3 | Time-sensitive data must be current | MUST | "We won't show a rich result for time-sensitive content that is no longer relevant." | [structured data policies](https://developers.google.com/search/docs/appearance/structured-data/sd-policies) — 2026-12-16 | CONFIRMED | check the price and its validity fields against the source |
| 7.4 | Never block a structured-data page with `robots.txt`, `noindex` or any access control | MUST NOT | Google's policy | [structured data policies](https://developers.google.com/search/docs/appearance/structured-data/sd-policies) — 2026-12-16 | CONFIRMED | — |
| 7.5 | Validate with the Rich Results Test and the Schema Markup Validator | SHOULD | Next.js names both | [JSON-LD guide](https://nextjs.org/docs/app/guides/json-ld) (lastUpdated 2026-03-02) — 2026-12-16 | CONFIRMED | run both tools on the URL |
| 7.6 | Emit JSON-LD as a native `<script type="application/ld+json">` | SHOULD | Next.js's documented approach | [JSON-LD guide](https://nextjs.org/docs/app/guides/json-ld) — 2026-12-16 | CONFIRMED | `curl -s URL \| grep 'application/ld+json'` |
| 7.7 | No special schema.org markup is needed for generative AI search | SKIP | "Structured data isn't required for generative AI search, and there's no special schema.org markup you need to add." | [AI features](https://developers.google.com/search/docs/appearance/ai-features) — 2026-12-16 | CONFIRMED | — |

### 4.8 Prices and MAD

| # | Rule | Level | Why | Source | Status | How to test |
|---|---|---|---|---|---|---|
| 8.1 | Never add merchant-listing markup to a page where a shopper cannot buy the product | MUST NOT | "Only pages where a shopper can purchase a product are eligible for merchant listing experiences, not pages with links to other sites that sell the product." | [merchant listing](https://developers.google.com/search/docs/appearance/structured-data/merchant-listing) — 2026-12-16 | CONFIRMED | — |
| 8.2 | Product snippets are for pages where people cannot buy directly; merchant listings are for pages where they can | note | Google's own split | [product](https://developers.google.com/search/docs/appearance/structured-data/product) — 2026-12-16 | CONFIRMED | — |
| 8.3 | Product rich results only support pages that focus on a single product | MUST | A configuration page lists eight or nine components | [merchant listing](https://developers.google.com/search/docs/appearance/structured-data/merchant-listing) — 2026-12-16 | CONFIRMED | — |
| 8.4 | A price in markup must be the price the page shows, and must be current | MUST | Structured data policy | [structured data policies](https://developers.google.com/search/docs/appearance/structured-data/sd-policies) — 2026-12-16 | CONFIRMED | — |
| 8.5 | `priceValidUntil`, `validFrom` and `validThrough` are ISO 8601 | MUST | Google's format requirement | [merchant listing](https://developers.google.com/search/docs/appearance/structured-data/merchant-listing) — 2026-12-16 | CONFIRMED | — |
| 8.6 | Google may verify merchant-listing product data before showing it | note | Stated in the guide | [merchant listing](https://developers.google.com/search/docs/appearance/structured-data/merchant-listing) — 2026-12-16 | CONFIRMED | — |
| 8.7 | Never present `generated_at` as a price-verification time | MUST NOT | `generated_at` is when the recommendation was computed; the app's own disclaimer says the prices are indicative and may change | [structured data policies](https://developers.google.com/search/docs/appearance/structured-data/sd-policies) — 2026-12-16; `components/step3-content.tsx:149-156` | CONFIRMED | read the field's meaning in the contract |

### 4.9 Core Web Vitals

| # | Rule | Level | Why | Source | Status | How to test |
|---|---|---|---|---|---|---|
| 9.1 | LCP ≤ 2.5 s, INP ≤ 200 ms, CLS ≤ 0.1, at the 75th percentile, measured separately for mobile and desktop | SHOULD | "We highly recommend site owners achieve good Core Web Vitals for success with Search" | [Core Web Vitals](https://developers.google.com/search/docs/appearance/core-web-vitals), [web.dev vitals](https://web.dev/articles/vitals) (published 2020-05-04, updated 2024-10-31) — 2026-12-16 | CONFIRMED | CrUX / Search Console; lab tools are not a substitute |
| 9.2 | All three metrics are Stable | note | Stated on web.dev | [web.dev vitals](https://web.dev/articles/vitals) — 2026-12-16 | CONFIRMED | — |
| 9.3 | Lighthouse cannot measure INP; use TBT as a lab proxy | note | Stated on web.dev | [web.dev vitals](https://web.dev/articles/vitals) — 2026-12-16 | CONFIRMED | — |
| 9.4 | Nothing in this repo measures any of the three | gap | No Lighthouse budget, no CrUX, no performance test | `.github/workflows/web.yml` | — | see [OPEN_POINTS.md](OPEN_POINTS.md) |

### 4.10 Mobile parity

| # | Rule | Level | Why | Source | Status | How to test |
|---|---|---|---|---|---|---|
| 10.1 | Google indexes the mobile version of the content | MUST (parity) | "Google uses the mobile version of a site's content, crawled with the smartphone agent, for indexing and ranking." | [mobile-first-indexing](https://developers.google.com/search/docs/crawling-indexing/mobile/mobile-sites-mobile-first-indexing) — 2026-12-16 | CONFIRMED | compare the mobile and desktop DOM |
| 10.2 | Use the same robots meta tags on mobile and desktop | MUST | Google's guidance | [mobile-first-indexing](https://developers.google.com/search/docs/crawling-indexing/mobile/mobile-sites-mobile-first-indexing) — 2026-12-16 | CONFIRMED | one responsive codebase makes this structural. Every axe gate runs at 390 only: `e2e/step1.spec.ts:78-84`, `e2e/frame.spec.ts:115-125`, `e2e/share-route.spec.ts:332-351`, `e2e/error-states.spec.ts:78-93` |
| 10.3 | Never lazy-load primary content on user interaction | MUST | Google's guidance | [mobile-first-indexing](https://developers.google.com/search/docs/crawling-indexing/mobile/mobile-sites-mobile-first-indexing) — 2026-12-16 | CONFIRMED | — |

### 4.11 `lang`, `hreflang` and RTL

| # | Rule | Level | Why | Source | Status | How to test |
|---|---|---|---|---|---|---|
| 11.1 | `<html lang>` states the page's language | MUST | Accessibility and non-Google consumers. **It is not a language signal for Google** — "Google doesn't use `hreflang` or the HTML `lang` attribute to detect the language of a page." | [localized versions](https://developers.google.com/search/docs/specialty/international/localized-versions) — 2026-12-16 | CONFIRMED | `e2e/frame.spec.ts:22-23` already gates `lang="fr"` |
| 11.2 | If a second locale is added, each language version must list itself **and** every other version | MUST | "If two pages don't both point to each other, the tags will be ignored." | [localized versions](https://developers.google.com/search/docs/specialty/international/localized-versions) — 2026-12-16 | CONFIRMED | fetch both URLs and check the reciprocal links |
| 11.3 | Alternate URLs must be fully qualified | MUST | Google's requirement | [localized versions](https://developers.google.com/search/docs/specialty/international/localized-versions) — 2026-12-16 | CONFIRMED | — |
| 11.4 | Use `x-default` for an unmatched language | SHOULD | Google's guidance | [localized versions](https://developers.google.com/search/docs/specialty/international/localized-versions) — 2026-12-16 | CONFIRMED | — |
| 11.5 | Language codes are ISO 639-1 with an optional ISO 3166-1 Alpha 2 region | MUST | Google's format requirement | [localized versions](https://developers.google.com/search/docs/specialty/international/localized-versions) — 2026-12-16 | CONFIRMED | — |
| 11.6 | An `ar` locale would need `dir="rtl"` and a mirrored layout | note | The shell already declares `dir` explicitly so a future locale does not have to restructure it | `app/layout.tsx:17-21,28` | — | — |

### 4.12 Scaled content and doorway pages

| # | Rule | Level | Why | Source | Status | How to test |
|---|---|---|---|---|---|---|
| 12.1 | Never generate many pages whose primary purpose is manipulating rankings | MUST NOT | Scaled content abuse; Google's examples include generating many pages without adding value for users | [spam policies](https://developers.google.com/search/docs/essentials/spam-policies) — 2026-12-16 | CONFIRMED | — |
| 12.2 | Never create substantially similar pages that are closer to search results than a browseable hierarchy | MUST NOT | Doorway abuse | [spam policies](https://developers.google.com/search/docs/essentials/spam-policies) — 2026-12-16 | CONFIRMED | — |
| 12.3 | If such content is hosted, exclude it from Search | MUST | "If you're hosting such content on your site, exclude it from Search." | [spam policies](https://developers.google.com/search/docs/essentials/spam-policies) — 2026-12-16 | CONFIRMED | — |
| 12.4 | An unbounded set of `/c/{id}` share URLs with near-identical content is a 12.1 / 12.2 risk | note | Measured 2026-12-23: an unknown id answers 404 and an outage 500, so the set is no longer "200 for every id", and a known id's server HTML carries its own total and budget figures. The pages are still one template and `noindex, nofollow` today, so the risk is latent rather than live | `app/c/[id]/page.tsx:9-11,18-30` | — | `e2e/share-route.spec.ts:111-139,182-266`; see §5 |

### 4.13 Search crawlers and training crawlers

| # | Rule | Level | Why | Source | Status | How to test |
|---|---|---|---|---|---|---|
| 13.1 | A page must be indexed and eligible to be shown in Search with a snippet before it can appear in generative AI features | MUST | "To be eligible to be shown in generative AI features on Google Search, a page must be indexed and eligible to be shown in Google Search with a snippet." | [AI features](https://developers.google.com/search/docs/appearance/ai-features), [gen-ai attribution](https://developers.google.com/search/docs/fundamentals/gen-ai-attribution-factuality) — 2026-12-16 | CONFIRMED | — |
| 13.2 | `Google-Extended` controls Gemini training and grounding, not Search inclusion, and is not a ranking signal | note | "Google-Extended doesn't impact a site's inclusion in Google Search nor is it used as a ranking signal in Google Search." | [Google-Extended](https://developers.google.com/search/docs/crawling-indexing/google-extended), [gen-ai controls](https://developers.google.com/search/docs/fundamentals/gen-ai-controls) — 2026-12-16 | CONFIRMED | — |
| 13.3 | There is no separate Google-Extended crawler; Googlebot records the status | note | Stated in the guide | [Google-Extended](https://developers.google.com/search/docs/crawling-indexing/google-extended) — 2026-12-16 | CONFIRMED | — |
| 13.4 | Models may still output references or links to a domain that disallowed Google-Extended | note | Stated in the guide | [Google-Extended](https://developers.google.com/search/docs/crawling-indexing/google-extended) — 2026-12-16 | CONFIRMED | — |
| 13.5 | `GoogleOther` is a separate user agent | note | Stated in the controls table | [gen-ai controls](https://developers.google.com/search/docs/fundamentals/gen-ai-controls) — 2026-12-16 | CONFIRMED | — |
| 13.6 | Google intends to support the shared machine-readable training preference signal (`user-agent: __usage_ai-training`) in early 2027 | note | Stated in the controls page | [gen-ai controls](https://developers.google.com/search/docs/fundamentals/gen-ai-controls) — 2026-12-16 | CONFIRMED | — |
| 13.7 | OpenAI runs `OAI-SearchBot` (search), `GPTBot` (training), `ChatGPT-User` (user-initiated) and `OAI-AdsBot` | note | Their documented bots | [OpenAI bots](https://developers.openai.com/api/docs/bots) — 2026-12-16 | CONFIRMED | — |
| 13.8 | `ChatGPT-User` is not used to determine whether content may appear in Search, and robots.txt rules may not apply to it | note | Stated in their docs | [OpenAI bots](https://developers.openai.com/api/docs/bots) — 2026-12-16 | CONFIRMED | — |
| 13.9 | OpenAI needs about 24 hours to adjust after a robots.txt change | note | Stated in their docs | [OpenAI bots](https://developers.openai.com/api/docs/bots) — 2026-12-16 | CONFIRMED | — |
| 13.10 | Perplexity runs `PerplexityBot` (search, not foundation-model training) and `Perplexity-User` (user-initiated, generally ignores robots.txt) | note | Their documented bots | [Perplexity bots](https://docs.perplexity.ai/guides/bots) — 2026-12-16 | CONFIRMED | — |
| 13.11 | Anthropic runs `ClaudeBot` (training), `Claude-User` (user-initiated) and `Claude-SearchBot` (search quality) | note | Their documented bots | [Anthropic bots](https://support.claude.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web-and-how-can-site-owners-block-the-crawler) (modified 2026-11-04) — 2026-12-16 | CONFIRMED | — |
| 13.12 | Opting out of Anthropic's bots requires `robots.txt`; blocking their IP addresses may not work, because it stops them reading the file | MUST (if opting out) | Stated in their article | [Anthropic bots](https://support.claude.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web-and-how-can-site-owners-block-the-crawler) — 2026-12-16 | CONFIRMED | — |
| 13.13 | Anthropic supports the non-standard `Crawl-delay` directive | note | Stated in their article | [Anthropic bots](https://support.claude.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web-and-how-can-site-owners-block-the-crawler) — 2026-12-16 | CONFIRMED | — |
| 13.14 | Since 2026-10-30 Anthropic recognises a machine-readable AI-training preference signal; rules naming `ClaudeBot` take priority over it | note | Stated in their article | [Anthropic bots](https://support.claude.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web-and-how-can-site-owners-block-the-crawler) — 2026-12-16 | CONFIRMED | — |
| 13.15 | A training opt-out is a separate decision from a search opt-out | note | Each vendor separates the two agents; blocking the training bot does not remove the page from that vendor's search | [OpenAI bots](https://developers.openai.com/api/docs/bots), [Perplexity bots](https://docs.perplexity.ai/guides/bots), [Anthropic bots](https://support.claude.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web-and-how-can-site-owners-block-the-crawler) — 2026-12-16 | CONFIRMED | — |

### 4.14 Bing

| # | Rule | Level | Why | Source | Status | How to test |
|---|---|---|---|---|---|---|
| 14.1 | Do not assume bingbot renders every framework; Microsoft recommends server-side prerendering or dynamic rendering | SHOULD | "bingbot is generally able to render JavaScript. However, bingbot does not necessarily support all the same JavaScript frameworks… it is difficult for bingbot to process JavaScript at scale on every page of every website" | [Bing blog](https://blogs.bing.com/webmaster/2018/10/bingbot-Series-JavaScript%2C-Dynamic-Rendering%2C-and-Cloaking-Oh-My/) (published 2018-10-31, modified 2024-09-25) — 2026-12-16 | CONFIRMED | — |
| 14.2 | Serving server-rendered HTML to bots and client-rendered HTML to users is not cloaking, as long as the content is the same | note | Microsoft's stated position | [Bing blog](https://blogs.bing.com/webmaster/2018/10/bingbot-Series-JavaScript%2C-Dynamic-Rendering%2C-and-Cloaking-Oh-My/) — 2026-12-16 | CONFIRMED | — |
| 14.3 | The Bing Webmaster Guidelines | — | The page is a JavaScript application; the article text could not be read | `https://www.bing.com/webmasters/help/webmaster-guidelines-30fba23a` — 2026-12-16 | **UNPROVEN** | no rule in this document depends on it |

### 4.15 `llms.txt` and special AI markup

| # | Rule | Level | Why | Source | Status | How to test |
|---|---|---|---|---|---|---|
| 15.1 | Do not create `llms.txt` or any other special machine-readable file for Google Search | SKIP | "You don't need to create new machine readable files, AI text files, markup, or Markdown to appear in Google Search (including its generative AI capabilities), as Google Search itself doesn't use them." This is a Google-specific statement, not evidence that every AI search provider ignores such files (rule 15.5). | [AI features](https://developers.google.com/search/docs/appearance/ai-features) — 2026-12-16 | CONFIRMED | — |
| 15.2 | If an `llms.txt` is created anyway, expect no effect on Google Search | note | "Doing so will neither harm nor help your site's visibility or rankings in Google Search, as Google Search ignores them." | [AI features](https://developers.google.com/search/docs/appearance/ai-features) — 2026-12-16 | CONFIRMED | — |
| 15.3 | Do not chunk content or rewrite it for AI systems | SKIP | Google states neither is needed | [AI features](https://developers.google.com/search/docs/appearance/ai-features) — 2026-12-16 | CONFIRMED | — |
| 15.4 | Optimising for generative AI search is optimising for the search experience | note | "From Google Search's perspective, optimizing for generative AI search is optimizing for the search experience, and thus still SEO." | [AI features](https://developers.google.com/search/docs/appearance/ai-features) — 2026-12-16 | CONFIRMED | — |
| 15.5 | Do not add special AI markup for any AI search provider until that provider documents a requirement | SKIP | No provider-neutral markup standard was found. Rule 15.1 is Google Search's statement; the other providers' pages document crawler user agents, not a markup requirement | [Google AI features](https://developers.google.com/search/docs/appearance/ai-features), [OpenAI bots](https://developers.openai.com/api/docs/bots), [Perplexity bots](https://docs.perplexity.ai/guides/bots), [Anthropic bots](https://support.claude.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web-and-how-can-site-owners-block-the-crawler) — 2026-12-16 | **UNPROVEN** — no universal standard was found, so "no provider needs it" is not confirmed | do not implement; re-read the provider's own documentation before adding any markup |

Rule 15.1 is confirmed for Google Search only. Rule 15.5 records the separate, unproven claim that
no AI search provider needs special markup; it stays SKIP until a provider documents a requirement.

### 4.16 Crawler fundamentals

| # | Rule | Level | Why | Source | Status | How to test |
|---|---|---|---|---|---|---|
| 16.1 | Googlebot's default file-size limit is 15 MB | note | Stated in the crawler overview | [Google crawlers](https://developers.google.com/search/docs/crawling-indexing/overview-google-crawlers) — 2026-12-16 | CONFIRMED | — |
| 16.2 | Google recommends `ETag` over `Last-Modified` | SHOULD | Stated in the crawler overview | [Google crawlers](https://developers.google.com/search/docs/crawling-indexing/overview-google-crawlers) — 2026-12-16 | CONFIRMED | `curl -I URL \| grep -i etag` — the prerendered step routes send one; `/c/[id]` does not |
| 16.3 | Googlebot's default protocol is HTTP/1.1 | note | Stated in the crawler overview | [Google crawlers](https://developers.google.com/search/docs/crawling-indexing/overview-google-crawlers) — 2026-12-16 | CONFIRMED | — |

## 5. Recommended indexing policy

**RECOMMENDED, PENDING OWNER DECISION.** Nothing below has been decided or implemented.

| Surface | Recommendation | Why |
|---|---|---|
| `/etape/1`, `/etape/2`, `/etape/3` and every query state | `noindex, follow` | The step routes serve a shell; steps 2 and 3 serve no content to a crawler (§2). Indexing a page whose server HTML is `Chargement…` cannot rank for anything, and the query states are byte-identical to the base route |
| `/c/{id}` | keep `noindex` until the component list is in the server HTML | Measured 2026-12-23: it no longer answers 200 for every id (rule 6.3) and it is not a near-empty shell — one upstream read puts the total and the budget figures in the served bytes (`e2e/share-route.spec.ts:111-156`). What still blocks indexing is rule 3.3: the composition groups are collapsed, so no component name reaches a crawler |
| `/` | 307 to `/etape/1`; no separate indexing | It is a redirect |
| `/v1/**` | not indexable | JSON |
| Sitemap | only for pages the owner approves for indexing | A `noindex` URL in a sitemap is a contradiction (rule 5.4) |
| Landing pages | a small, curated set, later | Google's scaled-content and doorway policies (12.1, 12.2) make a generated set of budget × usage pages a risk |
| `Offer` / availability markup | none while prices are seed data | Rule 8.1: a shopper cannot buy from this page. Rule 7.3: stale time-sensitive data will not be shown |
| Timestamps | keep generation time and price-verification time as different fields | Rule 8.7 |

## 6. Owner decisions

These are not decided here. Each one changes what §7 can build.

1. Which surfaces, if any, may be indexed. The recommendation in §5 indexes none of the current
   routes.
2. Whether the configurator steps should ever be indexable, which requires server rendering them
   first.
3. Whether `/c/{id}` should be indexable, which requires a server-rendered page, a real 404 and a
   distinct body per id. Measured 2026-12-23, the first two are met and the third is not: the served
   bytes carry the id's own total and budget figures but no component name (rule 3.3), and the route
   still has no description or canonical (rules 1.1, 2.2).
4. Whether landing pages are wanted at all, and if so how many and how they are generated.
5. Whether any AI training crawler should be disallowed, and which — separately from search
   crawlers (rule 13.15).
6. Whether `llms.txt` should exist for non-Google consumers, knowing it has no effect on Google
   Search (rule 15.2).
7. Whether price markup is ever appropriate, which requires the prices to stop being seed data.
8. What the production domain is, which `metadataBase`, canonical and sitemap URLs all depend on.
9. Whether search-engine crawlers may access the site at all — separately from the training-crawler
   decision in item 5. This covers `Googlebot`, `bingbot` and the vendors' search agents
   (`OAI-SearchBot`, `PerplexityBot`, `Claude-SearchBot`), not only the training agents.
10. The URL and locale strategy: whether `/etape/{n}` and `/c/{id}` stay the canonical URLs, and
    whether any second locale is added. A locale change affects canonical, `hreflang` and sitemap
    URLs (rules 11.2-11.5).
11. Whether Arabic is a launch requirement, and if so whether it ships as a full `ar` locale with
    `dir="rtl"` and a mirrored layout (rule 11.6), or is deferred.
12. Which render service type the production app uses — a long-running Node server, a
    serverless/edge target, or a static export. The indexing policy in §5 and the server-rendering
    work in §7 depend on it.
13. Which port the deployed app listens on, and whether the platform injects it (`PORT`) or it is
    fixed. `metadataBase`, canonical URLs and the §8 launch checklist all assume a reachable origin.
14. The price-freshness policy: how long a price is current, who refreshes it, and whether
    `generated_at` may ever be presented as a price-verification time (rule 8.7).

Items 9-14 are cross-cutting decisions that the first eight do not cover. They are undecided, like
items 1-8.

## 7. Implementation backlog

**Out of scope for this PR.** These are future PRs, in order. Each carries the acceptance test that
would prove it.

### PR 1 — Indexing decisions

Decide §6 items 1-3 and record the decision. No code.

*Acceptance test:* a written decision that names, per route, index or noindex, with the reason.

### PR 2 — Server-rendered `/c/[id]` with a real 404

**Partly discharged on 2026-12-23.** `/c/[id]` reads the recommendation on the server, calls
`notFound()` for an id the API does not know, answers 500 for every other failure, and
`app/not-found.tsx` is in French — each gated (`e2e/share-route.spec.ts:111-284`,
`e2e/error-states.spec.ts:27-93`).

*Acceptance test:* `curl -o /dev/null -w '%{http_code}' https://host/c/<unknown-id>` returns 404 —
proven locally against a stubbed upstream, **not yet against the production origin**;
the 404 body has exactly one `<title>` and is in French — same; `curl -s https://host/c/<known-id>`
contains the build's total — **met** (`e2e/share-route.spec.ts:141-156`) — and at least one component
name without JavaScript — **not met**: the composition panels are unmounted until clicked
(rule 3.3), which is the remaining half of this PR.

### PR 3 — Metadata, canonical and Open Graph

Add `metadataBase`, a per-route `generateMetadata` with a unique title and description, a
self-referential canonical and Open Graph tags.

*Acceptance test:* for every route, `curl -s URL` shows one `<title>`, one
`<meta name="description">`, one absolute `rel="canonical"` equal to the fetched URL, and `og:title`
equal to the title. A Playwright spec asserts the same against the raw server HTML.

### PR 4 — Robots and sitemap

Add `app/robots.ts` implementing the PR 1 decision, and `app/sitemap.ts` listing only the approved
URLs.

*Acceptance test:* `curl -s https://host/robots.txt` returns 200 and matches the decision; for
every URL in the sitemap, `curl -s URL` shows no `noindex`; no URL in the sitemap is disallowed by
robots.txt (rule 4.2).

### PR 5 — Curated landing pages

Only if PR 1 approves them. A small, hand-written set with distinct content.

*Acceptance test:* every landing page has a unique title, a unique description and body content
that does not appear on any other page; the count is the number the owner approved.

### PR 6 — Production measurement

Add field measurement for Core Web Vitals and a lab budget in CI.

*Acceptance test:* a Search Console CrUX report for the production domain showing LCP, INP and CLS
at the 75th percentile for mobile and desktop; a CI step that fails on a Lighthouse budget
regression. Lighthouse cannot measure INP, so the lab gate uses TBT as a proxy (rule 9.3).

## 8. Launch checklist

Run against the production origin. Every command is read-only.

```bash
# Status and redirects  (expect 307, 200, 404, 404 — the last two since 2026-12-23)
curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' https://HOST/
curl -s -o /dev/null -w '%{http_code}\n' https://HOST/etape/1
curl -s -o /dev/null -w '%{http_code}\n' https://HOST/etape/9
curl -s -o /dev/null -w '%{http_code}\n' https://HOST/c/not-a-uuid

# Crawl directives
curl -s https://HOST/robots.txt
curl -s -o /dev/null -w '%{http_code}\n' https://HOST/sitemap.xml
curl -I https://HOST/etape/1 | grep -i 'x-robots-tag\|etag\|cache-control'

# Per-route head
for p in /etape/1 /etape/2 /etape/3 /c/KNOWN-ID; do
  echo "== $p"
  curl -s "https://HOST$p" | grep -o '<title>[^<]*</title>'
  curl -s "https://HOST$p" | grep -o '<meta name="description"[^>]*>'
  curl -s "https://HOST$p" | grep -o '<link rel="canonical"[^>]*>'
  curl -s "https://HOST$p" | grep -o '<meta name="robots"[^>]*>'
  curl -s "https://HOST$p" | grep -c 'application/ld+json'
  curl -s "https://HOST$p" | grep -o '<html[^>]*>'
done

# Does the server HTML carry the content?
curl -s https://HOST/etape/2 | grep -c 'MAD'
curl -s https://HOST/c/KNOWN-ID | grep -c '<component name>'

# A crawler that does not run JavaScript
curl -s -A 'Googlebot' https://HOST/etape/3 | grep -c 'Chargement'
```

Tools:

- Google Rich Results Test and Schema Markup Validator (rule 7.5).
- Google Search Console — URL inspection, Page indexing, Core Web Vitals report.
- `curl` with a Googlebot user agent, as above.
- A JavaScript-disabled browser profile, for the visible-content check.

## 9. Source register

Every URL was opened on **2026-12-16**.

| # | Source | URL | Status |
|---|---|---|---|
| 1 | Next.js — `generateMetadata` (lastUpdated 2026-12-01) | https://nextjs.org/docs/app/api-reference/functions/generate-metadata | CONFIRMED |
| 2 | Next.js — metadata file conventions (lastUpdated 2026-11-07) | https://nextjs.org/docs/app/api-reference/file-conventions/metadata | CONFIRMED |
| 3 | Next.js — `robots` (lastUpdated 2026-05-01) | https://nextjs.org/docs/app/api-reference/file-conventions/metadata/robots | CONFIRMED |
| 4 | Next.js — `sitemap` (lastUpdated 2026-11-26) | https://nextjs.org/docs/app/api-reference/file-conventions/metadata/sitemap | CONFIRMED |
| 5 | Next.js — fetching data (lastUpdated 2026-09-01) | https://nextjs.org/docs/app/getting-started/fetching-data | CONFIRMED |
| 6 | Next.js — JSON-LD (lastUpdated 2026-03-02) | https://nextjs.org/docs/app/guides/json-ld | CONFIRMED |
| 7 | Next.js — `notFound` (lastUpdated 2026-10-30) | https://nextjs.org/docs/app/api-reference/functions/not-found | CONFIRMED |
| 8 | Google — consolidate duplicate URLs | https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls | CONFIRMED |
| 9 | Google — robots meta tag | https://developers.google.com/search/docs/crawling-indexing/robots-meta-tag | CONFIRMED |
| 10 | Google — fix search JavaScript | https://developers.google.com/search/docs/crawling-indexing/javascript/fix-search-javascript | CONFIRMED |
| 11 | Google — JavaScript SEO basics | https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics | CONFIRMED |
| 12 | Google — block indexing | https://developers.google.com/search/docs/crawling-indexing/block-indexing | CONFIRMED |
| 13 | Google — sitemaps overview | https://developers.google.com/search/docs/crawling-indexing/sitemaps/overview | CONFIRMED |
| 14 | Google — structured data policies | https://developers.google.com/search/docs/appearance/structured-data/sd-policies | CONFIRMED |
| 15 | Google — spam policies | https://developers.google.com/search/docs/essentials/spam-policies | CONFIRMED |
| 16 | Google — Core Web Vitals | https://developers.google.com/search/docs/appearance/core-web-vitals | CONFIRMED |
| 17 | Google — mobile-first indexing | https://developers.google.com/search/docs/crawling-indexing/mobile/mobile-sites-mobile-first-indexing | CONFIRMED |
| 18 | Google — localized versions | https://developers.google.com/search/docs/specialty/international/localized-versions | CONFIRMED |
| 19 | Google — product snippets | https://developers.google.com/search/docs/appearance/structured-data/product | CONFIRMED |
| 20 | Google — merchant listing | https://developers.google.com/search/docs/appearance/structured-data/merchant-listing | CONFIRMED |
| 21 | Google — AI features | https://developers.google.com/search/docs/appearance/ai-features | CONFIRMED |
| 22 | Google — generative AI controls | https://developers.google.com/search/docs/fundamentals/gen-ai-controls | CONFIRMED |
| 23 | Google — Google-Extended | https://developers.google.com/search/docs/crawling-indexing/google-extended | CONFIRMED |
| 24 | Google — generative AI attribution and factuality | https://developers.google.com/search/docs/fundamentals/gen-ai-attribution-factuality | CONFIRMED |
| 25 | Google — crawler overview | https://developers.google.com/search/docs/crawling-indexing/overview-google-crawlers | CONFIRMED |
| 26 | web.dev — Web Vitals (published 2020-05-04, updated 2024-10-31) | https://web.dev/articles/vitals | CONFIRMED |
| 27 | OpenAI — bots | https://developers.openai.com/api/docs/bots | CONFIRMED |
| 28 | Perplexity — bots | https://docs.perplexity.ai/guides/bots | CONFIRMED |
| 29 | Anthropic — bots (modified 2026-11-04) | https://support.claude.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web-and-how-can-site-owners-block-the-crawler | CONFIRMED |
| 30 | Bing — JavaScript, dynamic rendering and cloaking (published 2018-10-31, modified 2024-09-25) | https://blogs.bing.com/webmaster/2018/10/bingbot-Series-JavaScript%2C-Dynamic-Rendering%2C-and-Cloaking-Oh-My/ | CONFIRMED |
| 31 | Bing — Webmaster Guidelines | https://www.bing.com/webmasters/help/webmaster-guidelines-30fba23a | **UNPROVEN** — the page is a JavaScript application; the article text could not be read |
| 32 | Render — deploy a Next.js app | https://render.com/docs/deploy-nextjs-app | CONFIRMED |

Source 32 is background only: Render does not persist `.next/cache`, which matters for a cached
robots file (rule 4.4). No rule in §4 depends on it alone.
