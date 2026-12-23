# Open points — `apps/web`

Frontend first. Ranked. Every item carries the evidence it rests on and a suggested fix; the last
section records two cross-boundary items that affect the frontend but are not fixed in this package.
Checked at `59a8b22008ea77e4ef51a6b82e8c1aca093e3a0b` on 2026-12-16.

Paths are relative to `apps/web/` unless they start with `apps/`, `contract/`, `.github/` or the
repository-root `docs/`, which are relative to the repository root.

A suggested fix is a proposal. Nothing here has been implemented, and nothing here is an owner
decision.

## BEFORE LAUNCH

### B1 — `/c/[id]` answers 200 for an id that does not exist

**Evidence.** `app/c/[id]/page.tsx:11-27` has no `generateStaticParams`, no `notFound()` and no
fetch. A probe of the built server returned **200** for a random UUID and for `not-a-uuid`, with
`Cache-Control: private, no-cache, no-store, max-age=0, must-revalidate` and no `ETag`. The body
carries `Votre configuration`, `Prix indisponible`, `Budget non communiqué` and the full pricing
disclaimer for a recommendation that was never loaded. Only after hydration does the client fetch
and, on a 404, render `data-kind="not-found"` inside a 200 page.

**Why it matters.** It is a soft 404: a crawler can index an error page. Google's guidance is
"Use meaningful HTTP status codes" and a SPA that reports 200 for an error page "can lead to error
pages being indexed" ([SEO_GEO.md](SEO_GEO.md) rule 6.1).

**Suggested fix.** Server-render the configuration, call `notFound()` when the API answers 404, and
add `app/not-found.tsx`. That is PR 2 in [SEO_GEO.md](SEO_GEO.md) §7.

### B2 — A 429 on step 3 disables retry for ever

**Evidence.** `components/step3-content.tsx:106-109` renders `ApiAlert` without a `countdown` prop.
`components/api-alert.tsx:27` falls back to `failure.retryAfter ?? 60` for the label, but
`components/api-alert.tsx:33` is `disabled={(countdown ?? 1) > 0}` — with `countdown` undefined that
is `1 > 0`, always true. Step 3 has no tick effect. Step 2 does not have the problem: it passes
`countdown={countdown}` (`components/step2-content.tsx:209`) and ticks it (`:168-172`).

**Why it matters.** The user reads `Réessayez dans 7 s` that never changes and cannot press retry.
The only escape is reloading the page.

**Suggested fix.** Either pass a countdown and add the tick effect on step 3, or change the disabled
expression to `disabled={(countdown ?? failure.retryAfter ?? 0) > 0}` so an untracked 429 still
unlocks when its own delay elapses. Add an e2e case for a 429 on `/etape/3`.

### B3 — No `not-found.tsx`: the 404 page is English and has two `<title>` elements

**Evidence.** The probe of `/etape/9`, `/etape/0` and `/etape/abc` returned Next's built-in
not-found page: `<meta name="robots" content="noindex"/>`, `<title>404: This page could not be
found.</title>` **and** a second `<title>Morocco-PC</title>` from the root layout. Two `<title>`
elements in one document is invalid HTML. The same body answers `/robots.txt`, `/sitemap.xml`,
`/favicon.ico` and `/manifest.webmanifest`.

**Suggested fix.** Add `app/not-found.tsx` in French with one title.

### B4 — No `error.tsx`: a malformed response crashes the render

**Evidence.** `components/step3-content.tsx:68-71` calls `normalizeBuilds(data.builds)` in a
`useMemo`, outside the fetch's `try`. Inside, `builds.map` (`lib/api/views.ts:111`) throws when
`builds` is not an array and `build.components.map` (`:114`) throws when `components` is absent.
The app has no `error.tsx` and no error boundary, so the throw reaches Next's default error page.
Step 2 calls the same function inside its `try` (`components/step2-content.tsx:130`), so the same
shape error is caught and rendered as `Serveur injoignable.` — a network label for a data error.

**Suggested fix.** Add `app/error.tsx`, and move the step-3 normalisation into the fetch's `try` so
a shape error becomes a failure state rather than a crash.

### B5 — Nothing tells a crawler what to do

**Evidence.** `/robots.txt` and `/sitemap.xml` answer 404. No response carries a `description`, a
`canonical`, `og:*`, `twitter:*`, `application/ld+json`, `hreflang` or an `X-Robots-Tag`. All three
step routes serve the same `<title>Morocco-PC</title>` (`app/layout.tsx:13-15`).

**Suggested fix.** Decide the indexing policy first ([SEO_GEO.md](SEO_GEO.md) §6), then PR 3 and
PR 4 of §7. Do not add a robots file before the decision: a robots file that blocks a page also
stops its `noindex` being read (rule 4.2).

### B6 — Axe runs on one route at one width

**Evidence.** `e2e/step1.spec.ts:78-84` and `e2e/frame.spec.ts:115-125` both run axe on `/etape/1`
at 390×844, filtering `critical` and `serious`. Nothing runs axe on `/etape/2`, `/etape/3` or
`/c/[id]`, and nothing runs it at any other width.

**Suggested fix.** Extend the axe gate to the three step routes and `/c/[id]` at 360, 390 and 1440.
This is a test-only change inside `apps/web`.

### B7 — No skip link, and `id="main"` is never targeted

**Evidence.** Every route renders `<main id="main">` (`app/etape/[step]/page.tsx:34-35`,
`app/c/[id]/page.tsx:21`). A search of `app/` and `components/` for `skip` or `#main` returns
nothing, and the probe found no skip link in any body.

**Suggested fix.** Add a visually-hidden-until-focused skip link in `app/layout.tsx` pointing at
`#main`.

### B8 — The stepper is not a `<nav>`

**Evidence.** `e2e/frame.spec.ts:29` asserts that `/etape/1`'s server HTML contains **zero**
`<nav>` elements. A stepper is a navigation landmark; without one, a screen-reader user has no
landmark for moving between steps.

**Why it matters.** The gate currently pins the gap. Adding a `<nav>` breaks `e2e/frame.spec.ts:29`.

**Suggested fix.** Decide whether the stepper should be a landmark. If yes, wrap it in `<nav>` with
an accessible name and update the assertion to expect exactly one.

### B9 — Every unknown step path logs a server error while returning a correct 404

**Evidence.** A probe of `/etape/9`, `/etape/0` and `/etape/abc` returned a correct 404 each time
**and** logged `Error: Internal: NoFallbackError` to the server's stderr — one line per request, six
lines for six requests.

**Suggested fix.** UNVERIFIED. This is a Next.js internal log for a `dynamicParams = false` route
with no fallback (`app/etape/[step]/page.tsx:15`). Adding `app/not-found.tsx` is not known to
remove it. The fix needs its own investigation; do not assume B3 fixes this.

### B10 — The proxy relays no client address, so every visitor shares the API's rate-limit buckets

**Evidence.** `app/v1/[...path]/route.ts:58-66` forwards only `Accept` and, when there is a body,
`Content-Type`. No `X-Forwarded-For`, no `X-Real-IP`, no client IP. `apps/api` keys every rate-limit
bucket on `request.ip` (`apps/api/src/app.js:83`), with `trustProxy` off unless `TRUST_PROXY` names
the proxy's address (`apps/api/src/app.js:219-226`); `render.yaml:79-80` declares `TRUST_PROXY` with
`sync: false` and no value. The API's own test records the consequence:
`apps/api/test/unit/rate-limit.test.js:135-149` — "trustProxy off (the default) ignores
X-Forwarded-For: two addresses share one bucket".

**Why it matters.** Every visitor to the deployed frontend shares the API's bucket for each route.
The two buckets the configurator uses have different limits: `POST /v1/recommendations` is **30 per
minute** and `GET /v1/recommendations/:id` is **120 per minute**
(`apps/api/src/routes/recommendations.js:108-109,544,679`). The limit is per route, not per visitor
(`apps/api/src/app.js:20`), so one busy visitor can exhaust either bucket for everyone. The swap
routes are also 30 per minute (`:115,737,896`), but no app code calls them today; the proxy allowlist
still names them (`lib/api/paths.ts:20-21`).

**Suggested fix.** This crosses the boundary: either the proxy sends a forwarding header, or the API
sets `TRUST_PROXY` to the proxy's address. Both are outside `apps/web`'s scope; raise it as an
owner decision rather than fixing it here.

## LATER

### L1 — A presets failure never reaches the screen

**Evidence.** The presets `catch` sets `failure` and `presetsReady(true)`
(`components/step2-content.tsx:93-95`). The follow-up effect then runs and its prologue is
`setFailure(null)` (`:116`). With an empty `presets` array, `presetFor` returns `undefined`
(`lib/api/views.ts:224-229`), so the step spends a `POST /v1/recommendations` against the fallback
ladder instead.

**Suggested fix.** Keep the presets failure in its own state, or gate the follow-up effect on the
presets call having succeeded.

### L2 — A failed refetch on step 3 leaves the previous configuration mounted

**Evidence.** `data` is set only on success (`components/step3-content.tsx:50`) and never cleared.
A retry that fails sets `failure` (`:54-58`) while `builds` (`:68-71`) and `build` (`:72`) still
resolve from the previous response. The alert renders inside `StepBody`; the hero (`:81-87`),
`ShareBar` and `ShareSheet` (`:159-175`) render outside it.

**Suggested fix.** Clear `data` when a fetch starts, or gate the hero and the share controls on
`!failure`.

### L3 — An unknown `?strategy=` silently shows the first build

**Evidence.** `buildForKey` falls back to `builds[0]` when the key matches nothing
(`lib/api/views.ts:265-271`). An empty `strategy` parameter is not `null`, so it also falls through
to `builds[0]`.

**Suggested fix.** Render an explicit state for an unmatched strategy, or drop the parameter from
the share URL.

### L4 — A 4xx that is not 404, 422 or 429 is labelled `network`

**Evidence.** `lib/api/errors.ts:97-103` returns `kind: status >= 500 ? "server" : "network"` for
every other status. A 400, 401 or 403 therefore renders `data-kind="network"` with the server's own
message. The text is right; the label is wrong.

**Suggested fix.** Add a `client` kind, or map 4xx to `validation`.

### L5 — `Prix indisponible` is hardcoded at seven sites and uses the constant once

**Evidence.** `COPY.priceUnavailable` (`lib/constants.ts:88`) is referenced once, at
`components/component-composition.tsx:90`. The same string is a literal at
`components/build-card.tsx:69` and `:164`, `components/component-composition.tsx:136` and `:164`,
`components/configuration-hero.tsx:78`, `components/share-bar.tsx:33` and
`components/share-sheet.tsx:142`. No test asserts the rendered string.

**Suggested fix.** Use the constant at all eight sites and add one assertion on the rendered text.

### L6 — Two dead copy constants and two dead client exports

**Evidence.** `COPY.noBudget` (`lib/constants.ts:89`) and `COPY.shareUnreadable`
(`lib/constants.ts:94`) have no references; the strings they hold are hardcoded at their render
sites. `getHealth` (`lib/api/client.ts:93-95`) and the `Health` type (`:20-21`) have no caller.

**Suggested fix.** Use the constants or delete them; delete `getHealth` and `Health` unless a caller
is planned.

### L7 — Step 2's `AbortController` is never passed to the client

**Evidence.** `components/step2-content.tsx:109` creates one and `:160` aborts it, but
`lib/api/client.ts` accepts no `signal`. Cancellation is the `active` flag alone.

**Suggested fix.** Thread an optional `signal` through `request<T>()`, or delete the controller.

### L8 — FIXED (PR #128; contract v1.14.0) — The forwarded `x-request-id` is live

**Evidence.** `app/v1/[...path]/route.ts:12-16` forwards `x-request-id`, and since PR #128
`apps/api` sends a server-generated `X-Request-Id` response header on every response
(`apps/api/src/app.js` `onRequest` hook, plus the malformed-URL `frameworkErrors` path), matching
the request id in its logs; contract v1.14.0 declares it on every declared response. The forwarding is
proven against a mocked upstream (`e2e/proxy-forwarding.spec.ts:159-178`), not against the API;
`lib/api/errors.ts` already falls back to the `x-request-id` header when the body has no
`request_id`.

**Suggested fix.** No action remains.

### L9 — `UPSTREAM_UNAVAILABLE` has no gate

**Evidence.** `app/v1/[...path]/route.ts:67-72` returns 503 with that code when the upstream
`fetch` throws. No spec or unit test reaches it.

**Suggested fix.** Add a case to `e2e/proxy-forwarding.spec.ts` that stops the stub before the
request.

### L10 — Nothing asserts that app code imports no fixture

**Evidence.** `e2e/api-mock.ts:8-12` reads `test/fixtures/*.json`; no module under `app/`,
`components/` or `lib/` imports one. The only related assertion is
`e2e/step3.spec.ts:522-524`, which checks that `recommendation-two` has two builds.

**Suggested fix.** A unit test that greps `app/`, `components/` and `lib/` for `test/fixtures` and
fails on a hit — the same shape as `scripts/check-tokens.mjs`, including the zero-files-are-a-failure
rule.

### L11 — Escape closes the share sheet at 1440 only

**Evidence.** `e2e/step3.spec.ts:345-353` asserts Escape at the desktop width. No mobile case.

**Suggested fix.** Parameterise the test over 390 and 1440.

### L12 — The action bar summary's width on mobile has no gate

**Evidence.** `e2e/action-bar.spec.ts:26-52` scans for clipped nodes inside the summary and checks
the bar's height and the amount's position. Nothing measures the summary's own width.

**Suggested fix.** Assert the summary's `boundingBox().width` against the bar's content box at 360.

### L13 — The compatibility tone's colour classes have no gate

**Evidence.** `e2e/step3.spec.ts:138-170` asserts the text of each tone. Nothing asserts the colour
classes or the "compact" geometry of the UNKNOWN panel
(`components/compatibility-note.tsx:16-34`).

**Suggested fix.** Assert the class set for `ok` and `warning`, and the panel's bounding box for
the UNKNOWN case.

### L14 — Three step-2 notices have no gate

**Evidence.** `stale-notice` (`components/step2-content.tsx:198-205`), `build-refreshing`
(`:229-236`) and the 10-second `waking` message (`:110-112`, `:215`) are rendered but never
asserted.

**Suggested fix.** One e2e case per notice, using the existing `presets` override and a delayed
route handler for `waking`.

### L15 — No performance measurement of any kind

**Evidence.** `.github/workflows/web.yml` runs typecheck, unit, tokens, api-types, build and
Playwright. There is no Lighthouse budget, no CrUX report and no performance assertion anywhere in
the repository.

**Suggested fix.** PR 6 in [SEO_GEO.md](SEO_GEO.md) §7. Lighthouse cannot measure INP; use TBT as a
lab proxy and CrUX for the field numbers.

### L16 — The 80 px bottom reservation is dead in four step-3 states

**Evidence.** `.has-action-bar` reserves `calc(5rem + env(safe-area-inset-bottom))`
(`app/globals.css:81-83`) and is applied unconditionally (`app/etape/[step]/page.tsx:36`,
`app/c/[id]/page.tsx:21`). `ShareBar` renders only when `build` is truthy
(`components/step3-content.tsx:159`), so the reservation is empty in the missing-recommendation,
failure, loading and no-build states.

**Suggested fix.** Apply the class only when a bar renders.

### L17 — An HTTP-date `Retry-After` is ignored

**Evidence.** `lib/api/errors.ts:80-89` parses the header with `Number()`. An HTTP-date parses to
`NaN`, so the countdown falls back to 60. `apps/api` sends seconds, so this is latent.

**Suggested fix.** Parse both forms, or document that only seconds are supported.

### L18 — `/v1/health` is on the allowlist with no caller

**Evidence.** `lib/api/paths.ts:11-22` allows `/v1/health`; `lib/api/client.ts:93-95` wraps it;
nothing calls it.

**Suggested fix.** Use it for a liveness check, or remove it from the allowlist — which also means
updating the pinned set in `scripts/check-api-types.mjs:63-75`.

### L19 — Step 1's metadata failure is silent

**Evidence.** `components/step1-content.tsx:21-36` catches any failure of `getMetaOptions()` and calls
`setServed(null)` (`:28-32`), so every usage card stays selectable. There is no alert, no console
message and no test id. A 2xx whose body lacks `use_cases` throws inside the `.then` (`:26`), so the
same `.catch` runs and the step degrades to the same state.
[STATES_AND_ERRORS.md](STATES_AND_ERRORS.md) §2 records both.

**Why it matters.** A permanently broken `/v1/meta/options` is invisible: the step looks healthy and
the user gets the full three-card choice even when the API no longer offers one of the usages.

**Suggested fix.** Render a non-blocking notice when the metadata call fails, and add an e2e case
that fails the route and asserts the notice. The three cards may stay selectable; the point is that
the degradation is visible.

## Cross-boundary and product

These affect what `apps/web` shows, but the fix is not in this package. They are recorded here so the
frontend documents do not imply the issue is solved or that it is the frontend's fault.

### X1 — Default builds came back with UNKNOWN compatibility (engine/data; status UNKNOWN)

**Evidence.** The one live POST recorded in [REDESIGN_REPORT.md](REDESIGN_REPORT.md) §7
(2026-12-14, `3d611e98-f20f-4b61-9006-f712b8a805a3`) returned three builds — PERFORMANCE, BALANCED
and VALUE — all with `compatibility_status: "UNKNOWN"`. The frontend renders UNKNOWN correctly:
`compatibilityOf` (`lib/api/views.ts:168-185`) produces the warning panel that names the value, and
`e2e/step3.spec.ts:138-170` gates it.

**Why it matters.** UNKNOWN is a valid engine result, not a UI failure. If the default GAMING path
always returns UNKNOWN, the configurator can never reassure a user that a build is compatible, and
the cause is in the engine's compatibility inputs, not in this package.

**Status.** **UNKNOWN.** The observation is a single dated response. No fresh API call was made for
this documentation, and the current engine/data status is not asserted. Re-check with a new POST
before treating it as fixed or as still present.

**Suggested fix.** Out of scope here. Investigate the engine's compatibility inputs for the default
GAMING preset; the frontend already renders every status it can receive.

### X2 — Arabic and RTL are not implemented (product)

**Evidence.** `app/layout.tsx:28` hardcodes `<html lang="fr" dir="ltr">`; the comment at `:17-21`
says `fr` is the only locale in this phase and `dir` is declared explicitly so a future `ar` locale
does not have to restructure the shell. There is no `ar` locale, no message catalogue and no
RTL-specific layout. [SEO_GEO.md](SEO_GEO.md) §4.11 rule 11.6 records the requirement if Arabic is
added.

**Why it matters.** The Moroccan market is bilingual. If Arabic is a launch requirement, the app
does not meet it; if it is not, the gap should be an explicit product decision rather than an
unstated omission.

**Status.** Not implemented. Whether it blocks launch is an owner decision
([SEO_GEO.md](SEO_GEO.md) §6 item 11).

**Suggested fix.** Decide whether Arabic is in scope. If yes, add an `ar` locale with `dir="rtl"`,
mirror the layout and gate both directions; if no, record the deferral.

## Not an open point

- **The live API is slow on the first proxied call.** The app already says so: `COPY.waking`
  (`lib/constants.ts:84`) is shown after 10 seconds. It is a known behaviour with a UI state, not a
  defect.
- **The V1 frontend was removed on 2026-12-04.** It is archived at the tag `archive/web-v1-final`.
  That is history, not a gap in this app.
