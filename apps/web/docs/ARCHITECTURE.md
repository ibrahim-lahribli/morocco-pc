# Architecture — `apps/web`

What exists, how each route renders, how the app reaches the API, and what CI proves.
Every claim was checked at `59a8b22008ea77e4ef51a6b82e8c1aca093e3a0b` on 2026-12-16; see
[README.md](README.md) for the baseline.

## 1. Directory map

| Path | Contents | Count |
|---|---|---|
| `app/` | 6 files: `layout.tsx`, `page.tsx`, `globals.css`, `etape/[step]/page.tsx`, `c/[id]/page.tsx`, `v1/[...path]/route.ts` | 6 |
| `components/` | Frame, step and state components | 29 files |
| `lib/` | `api/`, `budget-labels.ts`, `configuration.ts`, `constants.ts`, `format.ts`, `steps.ts`, `usages.ts` | 7 entries |
| `lib/api/` | `base-url.ts`, `client.ts`, `errors.ts`, `paths.ts`, `schema.d.ts`, `views.ts` | 6 files |
| `e2e/` | 8 Playwright specs plus `api-mock.ts` | 9 files |
| `test/` | 5 unit suites, `tokens.snapshot.json`, 11 fixtures under `test/fixtures/` | — |
| `scripts/` | `check-api-types.mjs`, `check-tokens.mjs`, `verify.mjs` | 3 files |
| `docs/` | These documents, plus `docs/evidence/` screenshots | — |

There is no `public/` directory, no `middleware.ts`, no `error.tsx`, no `loading.tsx`, no
`not-found.tsx`, no `robots.ts`, no `sitemap.ts` and no `icon`/`opengraph-image` file.

A file name inside a row is relative to that row's path: `etape/[step]/page.tsx` in the `app/` row
is `app/etape/[step]/page.tsx`.

## 2. Routes and rendering mode

From `npm run build` (Next.js 15.5.29) and from a live probe of the built server on port 3411 with
`API_BASE_URL=""`.

| Route | Build symbol | Mode | HTTP status (probed) | `Cache-Control` (probed) |
|---|---|---|---|---|
| `/` | `○` Static | Prerendered redirect to `/etape/1` | 307, `location: /etape/1` | `s-maxage=31536000` |
| `/etape/1` | `●` SSG | Prerendered shell, client-fetched data | 200 | `s-maxage=31536000`, `x-nextjs-prerender: 1` |
| `/etape/2` | `●` SSG | Prerendered shell, client-fetched data | 200 | `s-maxage=31536000` |
| `/etape/3` | `●` SSG | Prerendered shell, client-fetched data | 200 | `s-maxage=31536000` |
| `/etape/9`, `/etape/0`, `/etape/abc` | — | `dynamicParams = false` → `notFound()` | 404 | `private, no-cache, no-store, max-age=0, must-revalidate` |
| `/c/[id]` | `ƒ` Dynamic | Server-rendered on demand; no fetch on the server | 200 for **any** id | `private, no-cache, no-store, max-age=0, must-revalidate` |
| `/c/` | — | Trailing-slash redirect | 308 | — |
| `/v1/[...path]` | `ƒ` Dynamic | Route handler, `dynamic = "force-dynamic"` | 404 for a non-allowlisted path; 503 when `API_BASE_URL` is unset | none set by the handler |
| `/robots.txt`, `/sitemap.xml`, `/favicon.ico`, `/manifest.webmanifest` | — | No route exists; Next's default not-found answers | 404 | `private, no-cache, no-store, …` |

`/etape/[step]` declares `generateStaticParams()` from `STEP_IDS`
(`app/etape/[step]/page.tsx:11-13`) and `dynamicParams = false` (`:15`); `parseStep` calls
`notFound()` for anything that is not a step id (`:17-21`).

`/c/[id]` has no `generateStaticParams`, no `notFound()`, no fetch and no `robots` metadata
(`app/c/[id]/page.tsx`). It answers 200 for a random UUID and for `not-a-uuid` alike.

### 2.1 What the server HTML actually contains

This is what a client that does not execute JavaScript receives. Read from the raw response body of
the built app.

| Route | `<title>` | `<h1>` | Body text present in server HTML |
|---|---|---|---|
| `/` | `Morocco-PC` | none | Redirect body only; `<html id="__next_error__">` |
| `/etape/1` | `Morocco-PC` | `De quoi avez-vous besoin ?` | Full step: stepper, the H1 and its subtitle, all three usage cards with titles and descriptions, the trust chips, the action bar |
| `/etape/2` | `Morocco-PC` | `Quel est votre budget ?` | Stepper, the H1 and its subtitle, then the Suspense fallback `Chargement…`. No slider, no builds, no prices |
| `/etape/3` | `Morocco-PC` | **none** | Stepper, then the Suspense fallback `Chargement…`. No hero, no composition, no share controls |
| `/c/<any id>` | `Configuration partagée — Morocco-PC` | `Votre configuration` | Stepper, `Configuration`, `Prix indisponible`, `Budget non communiqué`, `Chargement des configurations…`, and the full pricing disclaimer paragraph |

`/etape/3` renders no `Hero` (`app/etape/[step]/page.tsx:38` renders it only when
`meta.id !== 3`), so its server HTML has no heading at all.

Every 404 — `/etape/9` and the missing metadata routes alike — is Next's built-in not-found page: it
carries `<meta name="robots" content="noindex"/>`, the English title
`404: This page could not be found.`, and a second `<title>Morocco-PC</title>` from the root
layout. Two `<title>` elements in one document is invalid HTML; the app has no `not-found.tsx` of
its own, so the 404 body is English on a French site.

Every request to an `/etape/*` path outside the three generated params logs
`Error: Internal: NoFallbackError` to the server's stderr while still returning a correct 404. One
line per request; six lines for six such requests.

### 2.2 Query strings do not change the response

`/etape/1` and `/etape/1?use_case=GAMING` return **byte-identical** bodies. The query is read by
`useSearchParams()` on the client, after hydration. `?use_case=BOGUS` is also 200 with the same
body.

## 3. API client and the contract-drift gate

`lib/api/client.ts` holds five typed wrappers, all `cache: "no-store"` and all relative
`/v1/**` — no absolute origin is ever in a client bundle:

| Wrapper | Method and path | Line |
|---|---|---|
| `getMetaOptions` | `GET /v1/meta/options` | `lib/api/client.ts:62-64` |
| `getPresets(useCase, currency)` | `GET /v1/presets?use_case=&currency=` | `lib/api/client.ts:66-74` |
| `createRecommendation(body)` | `POST /v1/recommendations` | `lib/api/client.ts:76-84` |
| `getRecommendation(id)` | `GET /v1/recommendations/{id}` | `lib/api/client.ts:86-91` |
| `getHealth` | `GET /v1/health` | `lib/api/client.ts:93-95` — **no caller** |

`request<T>()` (`lib/api/client.ts:33-60`) has **no runtime schema validation**: a 2xx body is
parsed as JSON and cast. A `fetch` rejection, or a 2xx body that is not JSON, becomes
`ApiError(networkFailure())`. An empty body returns `undefined as T`.

Types come from `paths` in `lib/api/schema.d.ts`, generated by `openapi-typescript` 7.10.1
(exact pin) from `contract/openapi-1.14.0.json`.

**The drift gate** — `scripts/check-api-types.mjs`, run as `npm run check:api-types` and as step 4
of `npm run verify`:

- pins the contract version at `:36`;
- pins the ten-path allowlist by set equality at `:63-75` — a missing path and an unknown path are
  both fatal;
- regenerates `lib/api/schema.d.ts` and compares byte-for-byte, normalising CRLF to LF only
  (`:38`, `:98-110`). A deliberate hand edit fails the gate.

`npm run gen:api-types` writes the regenerated file instead of comparing.

## 4. The same-origin proxy

`app/v1/[...path]/route.ts`. `export const dynamic = "force-dynamic"` at `:10`; only `GET` and
`POST` are exported (`:87-99`).

### 4.1 Path handling

The catch-all sits under `app/v1/`, so its `path` param excludes the `/v1` prefix. The handler
re-adds it before both the allowlist check and the upstream URL: `const segments = ["v1", ...path]`
(`:28`). Without that line every contract path is refused — this was a real defect, fixed in
`b244ec1`.

### 4.2 The allowlist

`lib/api/paths.ts:11-22` names exactly ten paths:

```
/v1/catalog/products
/v1/catalog/products/{slug}
/v1/catalog/products/{slug}/price-history
/v1/health
/v1/meta/options
/v1/presets
/v1/recommendations
/v1/recommendations/{id}
/v1/recommendations/{id}/builds/{rank}/swap-preview
/v1/recommendations/{id}/builds/{rank}/swap
```

`{slug}` matches `SEGMENT = "[A-Za-z0-9_~-]+"` (`:9`); `{rank}` matches `[0-9]+` (`:24-35`).
`isAllowedPath` (`:37-44`) rejects empty segments and any segment containing `.`. Anything not on
the list is refused before the base URL is read.

### 4.3 The three refusals

| Condition | Status | Body | Line |
|---|---|---|---|
| Path not on the allowlist | 404 | `{"error":"NOT_FOUND","message":"Chemin non autorisé."}` | `route.ts:30-35` |
| `API_BASE_URL` unset or blank | 503 | `{"error":"API_BASE_URL_NOT_SET","message":"Configuration serveur incomplète : API_BASE_URL n'est pas défini."}` | `route.ts:37-47` |
| Upstream `fetch` throws | 503 | `{"error":"UPSTREAM_UNAVAILABLE","message":"Service indisponible."}` | `route.ts:67-72` |

The first two were observed live: `GET /v1/bogus` → 404 `NOT_FOUND`, `GET /v1/health` with
`API_BASE_URL=""` → 503 `API_BASE_URL_NOT_SET`. The third has **no gate** (see
[UI_RULES.md](UI_RULES.md) rule 17).

### 4.4 What is forwarded

| Direction | Headers | Line |
|---|---|---|
| Request → upstream | `Accept: application/json`, plus `Content-Type: application/json` when there is a body | `route.ts:58-66` |
| Upstream → response | `content-type`, `retry-after`, `x-request-id` — nothing else | `route.ts:12-16`, `:74-78` |

The query string is forwarded unvalidated (`:49`). The request body is read with
`await request.text()` with no size cap (`:51-54`). There is no timeout and no `AbortController`
(`:58-66`). The upstream status is preserved, including 429.

**No client IP and no `X-Forwarded-For` / `X-Real-IP` header is relayed.** See
[OPEN_POINTS.md](OPEN_POINTS.md) for what that costs.

`x-request-id` is in the forwarding list, and since PR #128 `apps/api` sets `X-Request-Id` on every
response (`apps/api/src/app.js` `onRequest` hook, plus the malformed-URL `frameworkErrors` path),
matching the request id in its logs; contract v1.14.0 declares the header on every declared response. The
browser suite still proves the forwarding against a mocked upstream
(`e2e/proxy-forwarding.spec.ts:159-178`), not against the API.

### 4.5 `API_BASE_URL` is read at request time

`lib/api/base-url.ts:15-19` reads `process.env.API_BASE_URL` inside `apiBaseUrl()`, returns `null`
when it is not a string or is blank after trimming, and strips trailing slashes. The plain name has
no `NEXT_PUBLIC_` prefix on purpose: a `NEXT_PUBLIC_*` value is inlined at build time, while this
one is read from the server environment when the request arrives, so a value set on the host takes
effect after a restart without a rebuild. The module is imported by the proxy route only, so the
origin never enters a client bundle.

The variable was renamed from `NEXT_PUBLIC_API_BASE_URL` to `API_BASE_URL` in `5ec16b6`. Documents
written before that commit still use the old name — see [REDESIGN_REPORT.md](REDESIGN_REPORT.md).

## 5. Environment variables

Exactly three are read by `apps/web` source. `npm run verify` and every gate here need none of them
set except where stated.

| Name | Read at | Purpose | Default |
|---|---|---|---|
| `API_BASE_URL` | `lib/api/base-url.ts:16`, at request time | The origin the proxy forwards to. Required for any `/v1/**` call to succeed | none — unset means every proxied request answers 503 |
| `NEXT_DIST_DIR` | `next.config.ts:12`, at build | Build output directory | `.next` |
| `CI` | `playwright.config.ts:14` | Sets `forbidOnly` | unset |

`test/proxy.test.mjs:44-67` sets and deletes `API_BASE_URL` in-process to prove the unset, empty,
whitespace and trailing-slash cases.

`apps/web/.env.example` is **tracked** and carries the live EU origin as its value. `.env.local` is
gitignored by the repository root. An agent never reads, prints or copies `.env`; use the variable
names only.

## 6. Run, test, build

```bash
cd apps/web
npm ci
npm run dev              # next dev -p 3300
npm run build            # next build
npm run start            # next start -p 3300
npm run typecheck        # tsc --noEmit
npm run test:unit        # node --test test/*.test.mjs
npm run check:tokens     # design-token literal gate
npm run check:api-types  # contract-drift gate
npm run test             # playwright test
npm run verify           # typecheck → unit → tokens → api-types → e2e
```

| Port | Used by |
|---|---|
| 3300 | `npm run dev` and `npm run start` |
| 3400 | Playwright's own server (`playwright.config.ts:3`) |

The Playwright run builds into its own `.next-e2e` directory and serves it on 3400 with
`reuseExistingServer: false` and `env: { NEXT_DIST_DIR: ".next-e2e", API_BASE_URL: "" }`
(`playwright.config.ts:21-27`). That is deliberate: a suite pointed at an existing server can pass
while measuring an older build, and a build sharing `.next` with a running `next dev` corrupts
both.

**Never write a `next dev` log inside the project tree.** `next dev` watches every file, so each log
line triggers a recompile, each recompile logs, and an open page reload-loops. Write logs to a path
outside the repository.

## 7. CI

### 7.1 `.github/workflows/web.yml` — one job, `web`

Triggers on `push` and `pull_request` to `apps/web/**`, `contract/**` and
`.github/workflows/web.yml`, plus `workflow_dispatch`. `working-directory: apps/web`, Node 22,
`permissions: contents: read`.

| Step | Command | What it proves |
|---|---|---|
| Install | `npm ci` | The lockfile resolves |
| Typecheck | `npm run typecheck` | No TypeScript error |
| Unit tests | `npm run test:unit` | The 36 unit assertions, including the proxy allowlist and the token maths |
| Design tokens | `npm run check:tokens` | No colour literal or physical direction class outside `app/globals.css` |
| Contract types | `npm run check:api-types` | The consumed contract, the ten-path allowlist and `lib/api/schema.d.ts` agree |
| Build | `npm run build` | The app compiles and its routes generate |
| Cache + install Playwright browsers | `actions/cache@v4`, `npx playwright install --with-deps chromium` | Chromium is available |
| Browser tests | `npx playwright test` | The 66 browser assertions, against a self-started server with `API_BASE_URL=""` |

No secrets, no database, no live API.

### 7.2 `.github/workflows/ci.yml` — no path filter, and it never touches `apps/web`

`ci.yml` declares no `paths:` filter, so it runs on every push and pull request regardless of what
changed, and none of its jobs reads `apps/web`. Its jobs are `unit-and-docs`, `ingestion`,
`ephemeral-eval`, `api-standalone` and `recurring-gates` (the last skipped by its own `if:`).

Two consequences:

- A docs-only change under `apps/web/docs/` still runs the **whole** `ci` workflow *and* the whole
  `web` job, because `apps/web/**` matches the `web` filter.
- `ci`'s `unit-and-docs` job runs read-only gates against the shared dev database. That is CI, not
  the agent; a PR body must say so explicitly (see [AGENT_RULES.md](AGENT_RULES.md)).

### 7.3 What CI does not prove

- Nothing in CI exercises the upstream-throw refusal (`UPSTREAM_UNAVAILABLE`).
- Nothing in CI runs axe on `/etape/2`, `/etape/3` or `/c/[id]`, or at any width other than 390.
- Nothing in CI measures Core Web Vitals; there is no Lighthouse budget.
- Nothing in CI reaches the live API, so a green run is not evidence that the proxy works against
  the deployed API — only that it works against the mocked upstream.
