# Deploying `apps/web` on Render — runbook

First deployment of the frontend as a Render **Web Service (Node)**. The owner creates the
service by hand in the Render Dashboard from §1. This package is not added to `render.yaml` (see
§2). Checked against the tree on 2026-12-17; local measurements are in §5 and §9.

## 1. Service settings to enter in Render

| Setting | Value |
|---|---|
| Service type | **Web Service** (runtime **Node**, not Docker) |
| Name | `morocco-pc-web` (any name; the URL becomes `https://<name>.onrender.com`) |
| Repository / branch | `ibrahim-lahribli/morocco-pc`, branch `master` (after this PR is merged) |
| Root directory | `apps/web` |
| Build command | `npm ci && npm run build` |
| Start command | `npm run start` |
| Node version | `22` (see below) |
| Region | **Frankfurt** (the same region as the API service `morocco-pc-api-eu` in `render.yaml` and the Neon project `morocco-pc-eu`) |
| Instance type | **Free** for the first dev deployment (sleeps after idle, see §7). Paid always-on later. |
| Health check path | `/etape/1` |
| Auto-deploy | **After CI Checks Pass** on `master` (recommended, see below) |
| Environment variables | `API_BASE_URL` and `WEB_PROXY_SECRET` (see below) |

**Start command.** `npm run start` runs `node scripts/start.mjs`. The script reads Render's
`PORT` variable, falls back to `3300` when `PORT` is unset, and runs
`next start -H 0.0.0.0 -p <port>`. The old start script hard-coded `-p 3300`, which ignores
`PORT`.

**Node version.** `apps/web/package.json` declares `engines.node: ">=22"`. Render uses that
range when nothing else is set, but an open-ended range resolves to the latest Node release
(Render's current default was Node 24 at 2026-12-17), not to 22. CI (`.github/workflows/web.yml`)
uses the Node 22 line. Setting the service environment variable `NODE_VERSION=22`, or committing a
`.node-version` file containing `22` at the repository root, selects the Node 22 major line
(Render picks the latest 22.x patch), not an exact reproducible version. For a reproducible pin,
set a full `major.minor.patch` version tested for this app in `NODE_VERSION` or `.node-version`.
`NODE_VERSION` is a platform build setting, not an application variable.

**Environment variables.**
- `API_BASE_URL=https://morocco-pc-api-eu.onrender.com` — the live EU API origin (the value in
  `apps/web/.env.example`). It is read at request time by `lib/api/base-url.ts`, so changing it
  needs a restart or redeploy, not a rebuild. There is no `NEXT_PUBLIC_` variable; the browser
  calls its own origin.
- `WEB_PROXY_SECRET` — optional shared secret with the API. Set the **same** server-side value
  on both services (this web service and `morocco-pc-api-eu`). The proxy reads the visitor IP
  from `CF-Connecting-IP` only and accepts one valid IP address; a missing, blank, multi-value or
  invalid value sends no `X-Client-IP`, and it never falls back to `X-Forwarded-For` or
  `True-Client-IP`. **This assumes public requests reach the web service through Render's
  Cloudflare edge; verify that and the private-network trust boundary on the deployed service
  before setting `WEB_PROXY_SECRET`** (see §8). The proxy sends the IP with this secret; the API
  uses it for rate limiting only when the secret matches. Leave it unset to keep the previous
  single-bucket behaviour. Never commit a real value, and do not use a `NEXT_PUBLIC_` name; the
  secret is never logged.
- Do **not** set `ALLOWED_ORIGINS` on the API for this service. It is not needed: the browser
  calls `/v1/**` on the web service's own origin, and the Next route handler
  `app/v1/[...path]/route.ts` calls the API server-to-server. There is no cross-origin browser
  request.

**Health check path.** `/etape/1` returns 200 from prerendered HTML and does not call the API.
Do not use `/`: it answers 307 to `/etape/1`, and a 307 is not a healthy 200.

**Auto-deploy.** Recommended: **After CI Checks Pass** on `master`. The web job in
`.github/workflows/web.yml` runs typecheck, unit tests, the token gate, the contract-drift gate,
build and the Playwright suite, so only a commit that passes those deploys. The web service holds
no database credential, so automatic deploys are low risk. Choose **Off** if the owner wants
every frontend deploy to be manual, like the API (`autoDeployTrigger: off`).

## 2. Why `render.yaml` is not edited

`render.yaml` defines one service today: `morocco-pc-api-eu` (type `web`, runtime `docker`,
region `frankfurt`, plan `free`, health check `/v1/health`, `autoDeployTrigger: off`, one
instance). It is already a Blueprint resource.

Adding only a new web-service entry to the same Blueprint would add the web service to that
Blueprint; it would not newly put the API under Blueprint management, and the existing API
definition in `render.yaml` would remain unchanged. Render's Blueprint sync applies to changed
resources, but a future sync can still overwrite conflicting manual changes on the API service
if its live settings have drifted from `render.yaml`. Whether such drift exists cannot be
determined without inspecting Render, which this task does not do. This PR therefore leaves
`render.yaml` untouched. Creating the web service by hand from §1 creates no Blueprint link.
Moving it into a Blueprint later is a separate change with its own review.

## 3. First deploy (owner, by hand)

1. Render Dashboard → **New** → **Web Service** → connect `ibrahim-lahribli/morocco-pc`.
2. Set branch `master`, root directory `apps/web`, build command `npm ci && npm run build`, start
   command `npm run start`, region **Frankfurt**, instance type **Free**.
3. Add the environment variable `API_BASE_URL` = `https://morocco-pc-api-eu.onrender.com`, and
   (optionally, only after verifying the Cloudflare assumption in §8) `WEB_PROXY_SECRET` with a
   secret shared with the API service.
4. Set the Node version pin (§1), health check path `/etape/1`, and auto-deploy.
5. Create the service and wait for the first deploy. A clean build ends with
   `Generating static pages (7/7)` and the route table.
6. Note the service URL, for example `https://morocco-pc-web.onrender.com`. Use it as `HOST`
   below.

## 4. Post-deploy checks

Every command is a read-only GET. Replace `your-service` in `HOST` with the actual Render service
name (for example `morocco-pc-web`).

```bash
HOST="https://your-service.onrender.com"

# 1. The step 1 page returns 200.
curl -s -o /dev/null -w '%{http_code}\n' "$HOST/etape/1"
# expected: 200

# 2. The raw HTML carries the temporary noindex tag (no JavaScript).
curl -s "$HOST/etape/1" | grep -o '<meta name="robots" content="noindex, nofollow"/>'
# expected: one line, <meta name="robots" content="noindex, nofollow"/>

# 3. The same-origin proxy reaches the API: presets returns 200 with JSON.
curl -s -o /dev/null -w '%{http_code}\n' "$HOST/v1/presets?use_case=GAMING&currency=MAD"
# expected: 200
curl -s "$HOST/v1/presets?use_case=GAMING&currency=MAD" | head -c 200
# expected: JSON (budget_stops and similar), not an error object.
# If this is the first request after an idle period, the API may need about a minute to wake.

# 4. One share URL from a known recommendation id (from the 2026-12-14 live POST recorded in
# docs/REDESIGN_REPORT.md section 7).
curl -s -o /dev/null -w '%{http_code}\n' "$HOST/c/3d611e98-f20f-4b61-9006-f712b8a805a3"
# expected: 200. /c/[id] returns 200 for any id, so this proves the route renders; to check the
# record really exists on the EU API, run the read-only GET below and expect 200:
curl -s -o /dev/null -w '%{http_code}\n' "$HOST/v1/recommendations/3d611e98-f20f-4b61-9006-f712b8a805a3"
# expected: 200 if the record is still in the API's database, 404 otherwise. Replace the id with
# a current one if it is gone.

# 5. An unknown step returns 404.
curl -s -o /dev/null -w '%{http_code}\n' "$HOST/etape/9"
# expected: 404
```

If check 3 returns 503 with `API_BASE_URL_NOT_SET`, the environment variable is missing or blank
on the service. If it returns 503 with `UPSTREAM_UNAVAILABLE`, the API origin is wrong or
unreachable.

## 5. Measured build and runtime facts

Measured on 2026-12-17 from a clean export of this branch (`git archive` of `apps/web`, no
existing `node_modules`):

| Check | Result |
|---|---|
| `npm ci` | exit 0 |
| `npm run build` | exit 0; Next.js 15.5.29; 7 static pages generated; route table lists `/etape/1..3` as SSG, `/c/[id]` and `/v1/[...path]` as dynamic |
| Build output | `.next/static/media` contains four `.woff2` files for Plus Jakarta Sans (self-hosted by Next at runtime) |
| Start from the clean build on `PORT=4319` | `http://0.0.0.0:4319`, "Ready in 480ms"; `/etape/1` → 200; raw HTML has the noindex tag; `/etape/9` → 404 |
| Start on `PORT=4317` | `http://0.0.0.0:4317`; `/etape/1` → 200 |

`API_BASE_URL` is read at request time (measured with one build, unchanged `BUILD_ID`):

| Start value | `/etape/1` | `/v1/presets?use_case=GAMING&currency=MAD` |
|---|---|---|
| unset / empty | 200 (app boots) | 503 `{"error":"API_BASE_URL_NOT_SET",...}` |
| `http://127.0.0.1:9912` (local stub A) | 200 | 200, body from stub A |
| `http://127.0.0.1:9913` (local stub B) | 200 | 200, body from stub B |

**Fonts self-hosted at build time (no Google Fonts build dependency).** Since branch
`fix/web-self-hosted-fonts`, `app/layout.tsx` uses `next/font/local` instead of
`next/font/google`: the font is `app/fonts/plus-jakarta-sans-latin.woff2`, the `latin`-subset
variable file of Plus Jakarta Sans (weights `400`–`800`) under SIL Open Font License 1.1
(`app/fonts/OFL.txt`). Source URL:
`https://fonts.gstatic.com/s/plusjakartasans/v12/LDIoaomQNQcsA88c7O9yZ4KMCoOg4Ko20yygg_vb.woff2`
(SHA-256 `cd8db90cd950e26bc8761f65d323588bd5cd112d326d6d322bc7c8ea86771215`). `next build` no
longer fetches from `https://fonts.googleapis.com` or `https://fonts.gstatic.com`, so a clean
clone build needs no outbound HTTPS to Google Fonts. The build output table above (four
`.woff2` files, including non-Latin subsets) is the 2026-12-17 measurement and is kept as the
historical record; the local setup emits only the single Latin `.woff2` file.

**Port binding on the local Windows machine.** The Freebuff desktop environment injects a Node
preload that rewrites a `0.0.0.0` bind to `127.0.0.1` (plain `node` shows the same). The start
script passes `-H 0.0.0.0` to `next start`, and Next logs `http://0.0.0.0:<port>`; a local
`netstat` cannot prove the public bind here. On Render, `0.0.0.0` is the normal bind.

## 6. Temporary noindex

Commit `9ba397f` ("feat(web): add temporary noindex,nofollow metadata and raw-HTML test") adds
`robots: { index: false, follow: false }` to the root layout metadata in `app/layout.tsx` and one
Playwright test, `e2e/noindex.spec.ts`, that checks the raw HTML of `/etape/1` and `/c/<id>`.
Both routes emit `<meta name="robots" content="noindex, nofollow"/>`. It is **temporary**, until
the owner decides the indexing and domain questions in `SEO_GEO.md` §6. Revert that commit alone
when the decision is made.

## 7. Cold starts

Render's Free web service spins down after 15 minutes without inbound traffic and wakes in
about one minute; Render shows its own loading page to the browser while waking (Render docs,
checked 2026-12-17). The API service in `render.yaml` is also on the Free plan and sleeps after
15 idle minutes. When the web service is awake but the API is asleep, the first proxied call
wakes the API too. **Waking times for this deployment are UNVERIFIED** (no Render service exists
yet). Expect up to about one minute for the web service and about one minute more for the API if
both are asleep.

What the UI shows while waiting:
- Step 2 (`/etape/2`): it first requests `/v1/presets`. For that initial request the loading card
  stays on `Chargement des configurations…`; the 10-second waking timer is not armed yet. Only
  after `/v1/presets` finishes does the follow-up effect request the recommendation and start
  `WAKE_MS` (`components/step2-content.tsx`); after 10 seconds of that request the card switches
  to `Le serveur se réveille. La première réponse peut prendre une trentaine de secondes.`
  (`COPY.loading` / `COPY.waking` in `lib/constants.ts`). If `/v1/presets` fails, the follow-up
  effect clears the presets failure and falls back to the built-in budget ladder for the
  recommendation request (`STATES_AND_ERRORS.md` §3.1, `OPEN_POINTS.md` L1); whether the
  intermediate error alert is visibly painted before that effect runs has not been verified.
  Because the initial `/v1/presets` call is not covered by the timer, it can be the request that
  wakes a sleeping API without showing the waking message.
- Step 3 (`/etape/3`) and a share page (`/c/[id]`): `Chargement des configurations…` while
  loading, then the error alert or the not-found state if the call fails.
- Step 1 (`/etape/1`): the page paints immediately; its background call to `/v1/meta/options`
  fails silently and the three usage cards stay selectable (open point L19 in `OPEN_POINTS.md`).

## 8. Rate limit through the proxy

When `WEB_PROXY_SECRET` is set on both services, the proxy sends the visitor IP it reads from
`CF-Connecting-IP` — one valid IP address only — in `X-Client-IP`, with `X-Web-Proxy-Secret`
carrying the shared secret. This assumes the web service receives public traffic through
Render's Cloudflare edge, which sets `CF-Connecting-IP`. **Verify that assumption on the
deployed service before setting `WEB_PROXY_SECRET`**: confirm that public requests reach the web
service through Render's Cloudflare edge, that a public request carrying a caller-supplied
`CF-Connecting-IP` is rejected by the edge (HTTP 403, Cloudflare error 1000), and that an
ordinary request exposes the actual visitor IP through `CF-Connecting-IP` (the current routes do
not echo request headers, so this needs a temporary probe or log check). Render documents that
private-network requests bypass Cloudflare and can supply `CF-Connecting-IP` themselves; do not
treat the header as trusted for requests that may bypass the public Cloudflare ingress, and keep
`WEB_PROXY_SECRET` unset until the deployed request paths and this trust boundary have been
verified. A missing, blank, multi-value or invalid `CF-Connecting-IP` sends no `X-Client-IP`; the
proxy never falls back to `X-Forwarded-For` or `True-Client-IP`. The API keys the rate-limit
bucket on that IP only when the secret matches in constant time. Browser-supplied identity
headers are dropped, so a visitor cannot choose another visitor's bucket. The API's
`TRUST_PROXY` stays empty: it does not trust `X-Forwarded-For` directly, only the secret-bearing
header pair from the web proxy.

If either service leaves `WEB_PROXY_SECRET` unset, or the secret is wrong, or `CF-Connecting-IP`
is missing/invalid, the API falls back to `request.ip` and **all visitors share one API bucket**.
For the routes the configurator uses:
- `POST /v1/recommendations` — 30 per minute
- `GET /v1/recommendations/{id}` — 120 per minute

The swap routes are also 30 per minute. A 429 on step 2 shows a countdown and keeps Retry
disabled during it; on step 3 the Retry button stays disabled (open point B2). The proxy now
relays `Cache-Control`, `ETag`, rate-limit headers and `If-None-Match`, so browser revalidation
(304) works through it.

## 9. Rollback

- **Rollback to the previous deploy:** Render Dashboard → the web service → **Deploys** →
  open the previous deploy → **Rollback to this deploy**. Render serves the old build without
  rebuilding. On the Free plan, rollback is available for the two most recent previous deploys.
- **Or deploy a previous commit:** **Manual Deploy** → **Deploy a specific commit** → pick the
  previous commit SHA on the branch.

This service runs no migrations and holds no database credential, so a rollback is
frontend-only. To remove only the temporary noindex, revert commit `9ba397f`.

## 10. Still missing before a real launch

- Production domain, DNS and TLS on Render (owner decision; `SEO_GEO.md` §6 item 8).
- `metadataBase` and a canonical URL per route (`SEO_GEO.md` §7 PR 3).
- Indexing policy decision and removal of the temporary noindex (`SEO_GEO.md` §6 items 1-3, 9-11).
- `robots.txt` and sitemap only if the decision asks for them (`SEO_GEO.md` §7 PR 4).
- Set matching `WEB_PROXY_SECRET` values on the web and API services (owner deployment step;
  first verify on the deployed web service that public requests reach it through Render's
  Cloudflare edge and that the private-network trust boundary holds, since the proxy trusts
  `CF-Connecting-IP`; unset keeps the shared bucket).
- Paid always-on plan for the web service and the API, with measured cold-start times.
- Monitoring: uptime check, error tracking (the API's `SENTRY_DSN` is empty; the web app has no
  error tracking), and Core Web Vitals measurement (open point L15).
- `/c/[id]` soft 404 and the French not-found page (open points B1, B3).
- Arabic/RTL product decision (open point X2).

## 11. What was run and what is unverified

| Check | State |
|---|---|
| Clean export `npm ci` + `npm run build` | PASS (2026-12-17) |
| Production start on `PORT=4319` (clean build) and `PORT=4317` | PASS; `/etape/1` 200, noindex tag in raw HTML |
| Start wrapper exits on `SIGTERM` and `SIGINT` (`test/start.test.mjs`) | PASS on Node 22.24.0 (Linux); skipped on Windows, where Node does not run JS signal handlers for `process.kill` |
| `API_BASE_URL` unset (503 `API_BASE_URL_NOT_SET`), stub A and stub B (200) on one build | PASS |
| `npm run verify` in `apps/web` | PASS (typecheck, unit, tokens, api-types, Playwright) |
| The exact curl commands in §4 against a real Render URL | **UNVERIFIED** — no Render service was created and no deploy was run |
| Render cold-start and API-wake times | **UNVERIFIED** |
| Deployed web service public ingress is via Render's Cloudflare edge, caller-supplied `CF-Connecting-IP` is rejected, and private-network requests cannot bypass the trust boundary (required before `WEB_PROXY_SECRET`) | **UNVERIFIED** — verify on the deployed service |
| `0.0.0.0` bind observed by `netstat` on this machine | **UNVERIFIED** — local loopback rewriting; Next logs `0.0.0.0` |
