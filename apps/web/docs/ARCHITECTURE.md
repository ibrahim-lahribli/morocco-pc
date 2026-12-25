# Architecture — `apps/web`

What exists, how each route renders, how the app reaches the API, and what CI proves.
Every claim was checked at `59a8b22008ea77e4ef51a6b82e8c1aca093e3a0b` on 2026-12-16 and the
error-state rows again at `dd73fcbd8d2ead7acfde10825f607d2c52941715` on 2026-12-23; see
[README.md](README.md) for the baseline.

## 1. Directory map

| Path | Contents | Count |
|---|---|---|
| `app/` | 8 route and style files: `layout.tsx`, `page.tsx`, `globals.css`, `error.tsx`, `not-found.tsx`, `etape/[step]/page.tsx`, `c/[id]/page.tsx`, `v1/[...path]/route.ts`; plus `fonts/` (`plus-jakarta-sans-latin.woff2`, `OFL.txt`) | 10 files |
| `components/` | Frame, step and state components | 29 files |
| `lib/` | `api/`, `budget-labels.ts`, `configuration.ts`, `constants.ts`, `format.ts`, `steps.ts`, `usages.ts` | 7 entries |
| `lib/api/` | `base-url.ts`, `client.ts`, `errors.ts`, `paths.ts`, `proxy-policy.ts`, `schema.d.ts`, `server-recommendation.ts`, `views.ts` | 8 files |
| `e2e/` | 11 Playwright specs plus `api-mock.ts` | 12 files |
| `test/` | 9 unit suites, `tokens.snapshot.json`, 11 fixtures under `test/fixtures/` | — |
| `scripts/` | `check-api-types.mjs`, `check-tokens.mjs`, `start.mjs`, `verify.mjs` | 4 files |
| `docs/` | These documents, plus `docs/evidence/` screenshots | — |

There is no `public/` directory, no `middleware.ts`, no `loading.tsx`, no `robots.ts`, no
`sitemap.ts` and no `icon`/`opengraph-image` file. `app/error.tsx` and `app/not-found.tsx` were
added on 2026-12-23 (§2.1); the rest of that list is still absent.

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
| `/c/[id]` | `ƒ` Dynamic | `dynamic = "force-dynamic"`; one upstream read per request, then the same client view | 200 for a known id, **404 for an id the API does not know, 500 for every other upstream outcome** — measured 2026-12-23 | `private, no-cache, no-store, max-age=0, must-revalidate` (2026-12-16 reading, not re-measured) |
| `/c/` | — | Trailing-slash redirect | 308 | — |
| `/v1/[...path]` | `ƒ` Dynamic | Route handler, `dynamic = "force-dynamic"` | 404 for a non-allowlisted path; 503 when `API_BASE_URL` is unset | none set by the handler |
| `/robots.txt`, `/sitemap.xml`, `/favicon.ico`, `/manifest.webmanifest` | — | No route exists; `app/not-found.tsx` answers since 2026-12-23 | 404 | `private, no-cache, no-store, …` |

`/etape/[step]` declares `generateStaticParams()` from `STEP_IDS`
(`app/etape/[step]/page.tsx:11-13`) and `dynamicParams = false` (`:15`); `parseStep` calls
`notFound()` for anything that is not a step id (`:17-21`).

`/c/[id]` declares no `generateStaticParams` and `dynamic = "force-dynamic"`
(`app/c/[id]/page.tsx:18`), because the answer depends on the upstream at request time and a build
with an empty `API_BASE_URL` must not bake a shell into the output. It reads the recommendation once
on the server (`lib/api/server-recommendation.ts`), calls `notFound()` **only** for an upstream 404
(`:26-30`), and lets every other outcome throw to `app/error.tsx`. Its metadata is a page title
(`:9-11`); the root layout's `noindex, nofollow` (`app/layout.tsx:18-21`) is what excludes it.

### 2.1 What the server HTML actually contains

This is what a client that does not execute JavaScript receives. Read from the raw response body of
the built app.

| Route | `<title>` | `<h1>` | Body text present in server HTML |
|---|---|---|---|
| `/` | `Morocco-PC` | none | Redirect body only; `<html id="__next_error__">` |
| `/etape/1` | `Morocco-PC` | `De quoi avez-vous besoin ?` | Full step: stepper, the H1 and its subtitle, all three usage cards with titles and descriptions, the trust chips, the action bar |
| `/etape/2` | `Morocco-PC` | `Quel est votre budget ?` | Stepper, the H1 and its subtitle, then the Suspense fallback `Chargement…`. No slider, no builds, no prices |
| `/etape/3` | `Morocco-PC` | **none** | Stepper, then the Suspense fallback `Chargement…`. No hero, no composition, no share controls |
| `/c/<known id>` | `Configuration partagée — Morocco-PC` | `Votre configuration` | Stepper, the H1, `Configuration`, the build's real total and the budget figures, and the full pricing disclaimer paragraph. **No component names** — every composition group is collapsed until clicked. Measured 2026-12-23 with JavaScript disabled (`e2e/share-route.spec.ts:141-156`) |
| `/c/<unknown id>` | `Page introuvable — Morocco-PC` | none in the served bytes | Next's error document: the 404, the single `<title>` and `noindex, nofollow`. The not-found card arrives on hydration (§2.3) |
| `/c/<id>` during an outage | `Configuration partagée — Morocco-PC` | none in the served bytes | The same error document at 500; the error boundary arrives on hydration (§2.3) |

`/etape/3` renders no `Hero` (`app/etape/[step]/page.tsx:38` renders it only when
`meta.id !== 3`), so its server HTML has no heading at all.

A 404 from a **static** route — `/etape/9`, `/etape/0`, `/etape/abc`, and the missing metadata routes
— is `app/not-found.tsx` served under the root layout: French, one `<title>`, one `<h1>`, one `<main>`,
`lang="fr"`, `noindex` (`e2e/error-states.spec.ts:27-42`). Until 2026-12-23 this was Next's built-in
English page carrying `404: This page could not be found.` plus the layout's own `<title>` — two
`<title>` elements in one document, invalid HTML. A 404 from the **dynamic** `/c/[id]` is a different
document (§2.3).

Every request to an `/etape/*` path outside the three generated params logs
`Error: Internal: NoFallbackError` to the server's stderr while still returning a correct 404. One
line per request; six lines for six such requests.

### 2.2 Query strings do not change the response

`/etape/1` and `/etape/1?use_case=GAMING` return **byte-identical** bodies. The query is read by
`useSearchParams()` on the client, after hydration. `?use_case=BOGUS` is also 200 with the same
body.

### 2.3 The two document boundaries

| File | Applies to | Status it produces | Gate |
|---|---|---|---|
| `app/not-found.tsx` | any `notFound()` — an unmatched route, and an unknown `/c/[id]` | 404 | `e2e/error-states.spec.ts:27-93` — four paths, one `<title>`/`<h1>`/`<main>`, `lang="fr"`, a ≥ 44 px action at 320/360/390, axe at 390; `e2e/share-route.spec.ts:202-227` |
| `app/error.tsx` | any throw in a server or client render below the root layout | 500 on a server render, unchanged on a client navigation | `e2e/error-states.spec.ts:96-121`; `e2e/share-route.spec.ts:268-284` |

Both are mobile-first: one `max-w-[480px]` card inside `min-h-[60svh]`, a full-width `h-11` action,
token colours only. `app/error.tsx` prints `error.digest` as `Référence : <digest>` and never
`error.message` — in production the message is engineering prose, not French.

On a **static** route the not-found markup is in the served bytes. On the **dynamic** `/c/[id]` it is
not: App Router answers the throw with its own error document — `<html id="__next_error__">`, no
`<main>`, no `lang` — carrying the correct status, exactly one `<title>` and `noindex, nofollow`, and
the boundary renders on hydration. Both halves are asserted separately in
`e2e/share-route.spec.ts:182-284`; the reason a route cannot have a real status and a
server-rendered boundary at once is [STATES_AND_ERRORS.md](STATES_AND_ERRORS.md) §5.1.

## 3. API client and the contract-drift gate

`lib/api/client.ts` holds five typed wrappers, all `cache: "no-store"` and all relative `/v1/**`, so
no absolute origin ever reaches a client bundle:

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

`app/v1/[...path]/route.ts`. `export const dynamic = "force-dynamic"` at `:25`; only `GET` and
`POST` are exported (`:93-105`).

### 4.1 Path handling

The catch-all sits under `app/v1/`, so its `path` param excludes the `/v1` prefix. The handler
re-adds it before both the allowlist check and the upstream URL: `const segments = ["v1", ...path]`
(`:37`). Without that line every contract path is refused — this was a real defect, fixed in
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
| Path not on the allowlist | 404 | `{"error":"NOT_FOUND","message":"Chemin non autorisé."}` | `route.ts:39-44` |
| `API_BASE_URL` unset or blank | 503 | `{"error":"API_BASE_URL_NOT_SET","message":"Configuration serveur incomplète : API_BASE_URL n'est pas défini."}` | `route.ts:46-56` |
| Upstream `fetch` throws | 503 | `{"error":"UPSTREAM_UNAVAILABLE","message":"Service indisponible."}` | `route.ts:78-83` |

The first two were observed live: `GET /v1/bogus` → 404 `NOT_FOUND`, `GET /v1/health` with
`API_BASE_URL=""` → 503 `API_BASE_URL_NOT_SET`. The third has **no gate** (see
[UI_RULES.md](UI_RULES.md) rule 9.4).

### 4.4 What is forwarded

| Direction | Headers | Line |
|---|---|---|
| Request → upstream | `Accept: application/json`, `Content-Type: application/json` when there is a body, `If-None-Match` when the browser sent it, and `X-Client-IP` + `X-Web-Proxy-Secret` when `CF-Connecting-IP` is one valid IP and `WEB_PROXY_SECRET` exists | `route.ts:69-74`; `proxy-policy.ts:59-78` |
| Upstream → response | `cache-control`, `content-type`, `etag`, `retry-after`, `x-ratelimit-limit`, `x-ratelimit-remaining`, `x-ratelimit-reset`, `x-request-id` — nothing else | `route.ts:85-90`; `proxy-policy.ts:24-33,81-88` |

The query string is forwarded unvalidated (`:58`). The request body is read with
`await request.text()` with no size cap (`:60-63`). There is no timeout and no `AbortController`
(`:67-77`). The upstream status is preserved, including 429 and 304.

**Visitor identity is opt-in, Cloudflare-assumed and secret-gated (M-05 option B).** The proxy
reads the visitor IP from `CF-Connecting-IP` ONLY and accepts one valid IP address (IPv4 or IPv6);
it sends that IP as `X-Client-IP` with `X-Web-Proxy-Secret` read from `WEB_PROXY_SECRET`. This
assumes public requests reach the web service through Render's Cloudflare edge, which sets
`CF-Connecting-IP` to the connecting visitor address. Render documents that private-network
requests bypass Cloudflare and can supply this header themselves, so it is not trusted for
requests that may bypass the public Cloudflare ingress; that assumption and trust boundary must
be verified on the deployed service before `WEB_PROXY_SECRET` is set. A missing, blank,
multi-value or invalid header sends no `X-Client-IP`, and the proxy never falls back to
`X-Forwarded-For` or `True-Client-IP`. Browser-supplied identity headers are dropped because the
upstream headers are built fresh. The API keys on that IP only when the secret matches in
constant time; otherwise it falls back to `request.ip`, and `TRUST_PROXY` stays empty. The secret
is server-only and never logged.

`x-request-id` is in the forwarding list, and since PR #128 `apps/api` sets `X-Request-Id` on every
response (`apps/api/src/app.js` `onRequest` hook, plus the malformed-URL `frameworkErrors` path),
matching the request id in its logs; contract v1.14.0 declares the header on every declared response. The
browser suite still proves the forwarding against a mocked upstream
(`e2e/proxy-forwarding.spec.ts:108-289`), not against the API.

### 4.5 `API_BASE_URL` is read at request time

`lib/api/base-url.ts:15-19` reads `process.env.API_BASE_URL` inside `apiBaseUrl()`, returns `null`
when it is not a string or is blank after trimming, and strips trailing slashes. The plain name has
no `NEXT_PUBLIC_` prefix on purpose: a `NEXT_PUBLIC_*` value is inlined at build time, while this
one is read from the server environment when the request arrives, so a value set on the host takes
effect after a restart without a rebuild. Two modules import it — `app/v1/[...path]/route.ts` and
`lib/api/server-recommendation.ts` — and both are server-only: the first is a route handler, the
second is imported solely by `app/c/[id]/page.tsx`. Nothing under `components/` and nothing the
browser boots imports `base-url.ts`, so the origin never enters a client bundle.
`test/proxy.test.mjs:43-56` and `test/server-recommendation.test.mjs:191-200` prove the unset and
blank cases; the browser-facing refusal is gated by `e2e/proxy.spec.ts:27-36`.

The variable was renamed from `NEXT_PUBLIC_API_BASE_URL` to `API_BASE_URL` in `5ec16b6`. Documents
written before that commit still use the old name — see [REDESIGN_REPORT.md](REDESIGN_REPORT.md).

### 4.6 The one server-side read that skips the proxy

`lib/api/server-recommendation.ts` (added 2026-12-23) is the only upstream call that does not go
through `app/v1/[...path]/route.ts`. It exists because a page needs to tell an absent resource from a
failing service, and the proxy deliberately cannot: it forwards the upstream status verbatim, and
`/v1/recommendations/{id}` answers 404 `NOT_FOUND` for an unknown id and 503 `ENGINE_UNAVAILABLE` for
an outage — a loopback `fetch` to the app's own handler would return both through the same shape, and
the route would have to parse a body to decide what status to answer. Calling the origin directly
keeps the distinction in one place.

| Property | Value | Line |
|---|---|---|
| Path | `GET {origin}/v1/recommendations/{encodeURIComponent(id)}` | `:47` |
| Cache | `cache: "no-store"`, `Accept: application/json` | `:51-56` |
| Timeout | `AbortSignal.timeout(30_000)` — a cold upstream wake is documented near thirty seconds | `:29,55` |
| Unknown id | returns `{ status: "not-found" }`; the caller decides the status | `:61` |
| Any other non-ok | throws `ApiError(failureFromResponse(...))`, so a 429 keeps its `Retry-After` | `:64-68` |
| Refused connection, abort, non-JSON 200 | throws `ApiError(networkFailure())` — never a not-found | `:57,74,77` |
| Unset origin | throws `unavailable` before any fetch | `:35-43` |

It sends no cookie and no `Authorization` header, and it relays nothing about the visitor — the same
stance the proxy takes (§4.4), reached a different way. [AGENT_RULES.md](AGENT_RULES.md) §4.4 forbids
an absolute origin in a **client bundle**; this module is not in one, and `e2e/share-route.spec.ts`
proves the route makes exactly one such read per request (`:111-126`).

## 5. Environment variables

Exactly four are read by `apps/web` source. `npm run verify` and every gate here need none of them
set except where stated.

| Name | Read at | Purpose | Default |
|---|---|---|---|
| `API_BASE_URL` | `lib/api/base-url.ts:16`, at request time | The origin the proxy forwards to, and the origin `/c/[id]` reads on the server (§4.6). Required for any `/v1/**` call to succeed | none — unset means every proxied request answers 503, and a shared page renders the error boundary |
| `WEB_PROXY_SECRET` | `lib/api/proxy-policy.ts:35`, at request time | Shared secret with the API for `X-Client-IP` + `X-Web-Proxy-Secret`; the proxy reads one valid `CF-Connecting-IP` (assumes public requests via Render's Cloudflare edge; private-network requests bypass Cloudflare and are not trusted; verify before setting); server-only, never logged | none — unset relays no visitor identity, so the API keeps its shared bucket |
| `NEXT_DIST_DIR` | `next.config.ts:12`, at build | Build output directory | `.next` |
| `CI` | `playwright.config.ts:14` | Sets `forbidOnly` | unset |

`test/proxy.test.mjs:44-67` sets and deletes `API_BASE_URL` in-process to prove the unset, empty,
whitespace and trailing-slash cases; `test/proxy-policy.test.mjs` pins the secret, the single
valid `CF-Connecting-IP` rule (no fallback to `X-Forwarded-For` or `True-Client-IP`), and the
forwarded header sets.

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
| 3411 / 9911 | `e2e/proxy-forwarding.spec.ts` — its own `next start` and its upstream stub |
| 3412 / 9912 | `e2e/share-route.spec.ts` — the same pattern, because a page's status cannot be proven through a browser mock |

Both self-hosted suites set `NEXT_DIST_DIR=.next-e2e`, so neither rebuilds the shared `.next`, and
both stop their child process in `afterAll` (`taskkill /F /T /PID` on Windows) and close the stub's
keep-alive connections before `close()`, or the worker teardown hangs.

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
| Unit tests | `npm run test:unit` | The 52 unit tests (50 run, 2 skipped: the POSIX `start` wrapper cases), including the proxy allowlist, the token maths, the `Retry-After` parse and the shared server reader |
| Design tokens | `npm run check:tokens` | No colour literal or physical direction class outside `app/globals.css` |
| Contract types | `npm run check:api-types` | The consumed contract, the ten-path allowlist and `lib/api/schema.d.ts` agree |
| Build | `npm run build` | The app compiles and its routes generate |
| Cache + install Playwright browsers | `actions/cache@v4`, `npx playwright install --with-deps chromium` | Chromium is available |
| Browser tests | `npx playwright test` | The 92 browser tests, against a self-started server with `API_BASE_URL=""` — and, in `e2e/share-route.spec.ts`, against a local stub on 9912 so the statuses are the route's own answers |

No secrets, no database, no live API.

The job runs Node 22 and the development host these documents were measured on runs Node 24, so a
unit case must pass on both. One of them depends on that difference.
`test/server-recommendation.test.mjs:145-177` holds a ref'd watchdog timer on purpose: the signal
from `AbortSignal.timeout` carries an **unref'd** timer, so a fetch mock that never settles leaves
the event loop with nothing to wait on, and the Node 22 runner answers
`Promise resolution is still pending but the event loop has already resolved`, cancelling the last
three cases of the file (`pass 49, cancelled 3`, exit 1, run `51351754705`). The Node 24 runner keeps
a handle of its own, so the same code passes locally and the defect is invisible there. On Node 22 the
two POSIX `start` wrapper cases run instead of skipping, so CI reports 52 pass and 0 skipped where the
local run above reports 50 and 2.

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
- Nothing in CI runs axe on `/etape/2` or `/etape/3`, or at any width other than 390. `/c/[id]` and
  the not-found page have an axe gate at 390×844 since 2026-12-23.
- Nothing in CI measures Core Web Vitals; there is no Lighthouse budget.
- Nothing in CI reaches the live API, so a green run is not evidence that the proxy works against
  the deployed API — only that it works against a local stub.
- Nothing in CI holds a connection open for the 30-second `AbortSignal.timeout` on the share read, or
  backgrounds a tab while a 429 counts down. Both are listed in
  [STATES_AND_ERRORS.md](STATES_AND_ERRORS.md) §8.
