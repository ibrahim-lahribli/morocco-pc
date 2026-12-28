# States and errors — `apps/web`

Every state a screen can be in, what produces it, and what the user sees. Checked at
`dd73fcbd8d2ead7acfde10825f607d2c52941715` on 2026-12-23. Paths are relative to `apps/web/`.

A state with no test is marked **no gate**. An ungated state is a claim.

## 1. How a failure becomes a screen

There are two paths. A browser fetch becomes an in-page alert. A server-rendered route that cannot
produce a page becomes a document boundary with a real status.

### 1.0 The client path — four files

1. `request<T>()` (`lib/api/client.ts:33-60`) calls `fetch`. A rejection becomes
   `ApiError(networkFailure())` (`:44-46`). A non-2xx becomes
   `ApiError(failureFromResponse(status, text, headers))` (`:49-53`). An empty 2xx body returns
   `undefined as T` (`:54`). A 2xx body that is not JSON becomes `ApiError(networkFailure())`
   (`:55-59`).
2. `failureFromResponse` (`lib/api/errors.ts:78-125`) picks a `kind`, a `message`, a `details[]`,
   an optional `requestId` and, for a 429, a `retryAfter`.
3. The step's `catch` converts a non-`ApiError` throw into
   `{ kind: "network", message: "Serveur injoignable.", details: [] }`
   (`components/step2-content.tsx:140-143`, `components/step3-content.tsx:68-79`).
4. `ApiAlert` (`components/api-alert.tsx:14-106`) renders one of three shapes from `kind`.

There is **no runtime schema validation** anywhere in that path: a 2xx body is cast to the
generated type (`lib/api/client.ts:56`). An unknown key is ignored; a missing key that the view
layer reads becomes a null.

### 1.0b The server path — one reader, two boundaries

1. `getSharedRecommendation(id)` (`lib/api/server-recommendation.ts:31-80`) reads the stored
   recommendation on the server and keeps three outcomes apart: `ok`, `not-found`, throw. Only an
   upstream 404 is `not-found` (`:61`). An unset origin throws `unavailable` (`:35-43`); a rejected
   fetch, a timeout at 30 s (`:29`, `:51-59`) or a body that is not a JSON object throws `network`
   (`:70-78`). Any other non-2xx goes through the same `failureFromResponse` as the client path
   (`:64-68`).
2. `app/c/[id]/page.tsx:26-30` calls `notFound()` for `not-found` and renders the view for `ok`.
   Every throw escapes to the boundary.
3. `app/not-found.tsx` is served at 404 and `app/error.tsx` at 500.

On this path the `kind` decides nothing the visitor sees: App Router gives a server-component
failure the one status 500, so a 429, a 503 and a dead upstream all render
`Service indisponible` and only an upstream 404 becomes a distinct page. `apps/api`'s 429 and 503
statuses do not reach the browser on `/c/[id]` — they reach it on `/etape/3`, through the proxy.

**What the raw document holds.** Both boundaries are client components, and a dynamic route has
already begun its response by the time one of them fires. Measured on 2026-12-23 against a local
stub: the served document is Next's error shell — `<html id="__next_error__">`, no `<main>`, no
`lang` — carrying the correct status, exactly one `<title>` (for a 404 the document title is
`Page introuvable — Morocco-PC` from `app/not-found.tsx:4-6`) and `noindex, nofollow`. The boundary
markup arrives on hydration. A visitor with JavaScript disabled sees an empty page with the right
status; the shared configuration for a **known** id is genuinely server-rendered
(`e2e/share-route.spec.ts:141-156`). `e2e/share-route.spec.ts` proves the status on raw bytes and
the boundary in a browser, separately, because conflating the two would assert something the app
does not do.


### 1.1 The failure model

`ApiFailureKind` (`lib/api/errors.ts:5-11`): `network`, `validation`, `rate-limited`,
`unavailable`, `not-found`, `server`.

| HTTP status | `kind` | `data-kind` rendered | Shape | Line |
|---|---|---|---|---|
| 422 | `validation` | `validation` | Default branch: `message`, then one `<li>` per `details[]` entry as `field : message`, then `Référence : <requestId>` when present, then an enabled retry | `errors.ts:93-101`; `api-alert.tsx:71-105` |
| 429 | `rate-limited` | `rate-limited` | Countdown branch: `Trop de demandes. Réessayez dans N s`, retry **disabled** while `countdown > 0` | `errors.ts:102-111`; `api-alert.tsx:23-45` |
| 503 | `unavailable` | `unavailable` | Unavailable branch: `Service indisponible`, a fixed explanation, an enabled retry | `errors.ts:112-114`; `api-alert.tsx:47-69` |
| 404 | `not-found` | `not-found` | Default branch | `errors.ts:115-117` |
| any other ≥ 500 | `server` | `server` | Default branch | `errors.ts:118-124` |
| any other < 500 (400, 401, 403, 405, 409 …) | `network` | `network` | Default branch — **the label is wrong; the text is the server's `message`** | `errors.ts:118-124` |
| `fetch` rejected, or a 2xx body that is not JSON | `network` | `network` | Default branch, `message` = `Impossible de joindre le serveur.` | `client.ts:44-46,55-59`; `errors.ts:127-133` |

`message` is the body's `message` when it is a non-empty string, otherwise
`La requête a échoué (<status>).` (`errors.ts:84-87`). `requestId` is the body's `request_id`
when it is a string, otherwise the `x-request-id` header (`errors.ts:88-91`).

`retryAfter` (`errors.ts:109`) is `parseRetryAfter(headers.get("retry-after"))` (`errors.ts:61-76`),
whole seconds per RFC 9110 §10.2.3: a delay-seconds number is `Math.ceil`ed, an HTTP-date is measured
against the clock, a zero delay or a date already past yields 0 so retry is offered at once, and
anything absent, blank, unparsable or negative yields the 60-second default. `Number("-5")` is finite,
so the numeric branch is tested before `Date.parse`, which reads `-5` as the year 5 BC. Both steps
and the header forms are gated in Node (`test/retry-after.test.mjs`); `apps/api` sends seconds.


## 2. Step 1 — `/etape/1`

One call: `getMetaOptions()` (`components/step1-content.tsx:21-36`).

| State | Trigger | What renders | Gate |
|---|---|---|---|
| Loading | before the response | Three enabled cards, trust chips, action bar. The server HTML already contains all of it, so there is no loading state to see | — |
| Served list present | 2xx | A card whose `use_case` is absent from `options.use_cases` is disabled and prints `Indisponible pour le moment.` (`step1-content.tsx:46`; `components/option-card.tsx:38,94-98`) | `e2e/step1.spec.ts:35-55` |
| Metadata call failed | any throw | **Silent.** `setServed(null)` (`step1-content.tsx:28-32`), every card stays selectable. No alert, no console message, no test id | **no gate** |
| Metadata body unusable | 2xx with a missing `use_cases` | `options.use_cases.map` throws inside `.then`, so the `.catch` runs and the step degrades to the silent state above | **no gate** |
| No `use_case` query | `/etape/1` | The step does not read the query at all; the selection is local state | — |

The comment at `step1-content.tsx:29-30` states the intent: a metadata failure must not block the
step. The cost is that a permanently broken `/v1/meta/options` is invisible.

## 3. Step 2 — `/etape/2`

Two calls in sequence: `getPresets(useCase, "MAD")` (`step2-content.tsx:77-101`), then either
`getRecommendation(preset.recommendation_id)` when a preset matches the selected amount or
`createRecommendation({ budget_amount, currency: "MAD", use_case })` when none does
(`step2-content.tsx:118-127`). The second is debounced 400 ms; a preset hit is not debounced
(`:156`, `DEBOUNCE_MS` at `:40`).

| State | Trigger | What renders | Gate |
|---|---|---|---|
| Presets loading | before the response | The slider is already painted with `FALLBACK_BUDGET_STOPS`; the build area shows `build-loading` only while `loading && builds.length === 0` (`:210-216`) | — |
| Ladder from the API | 2xx with usable `budget_stops` | `budgetStopsOf` (`lib/api/views.ts:203-217`) de-duplicates, sorts ascending and keeps only finite values `> 0`. Opens on 10 000 when the ladder carries it, else index 0 (`:232-235`) | `e2e/step2.spec.ts:14-19` |
| Ladder fallback | empty or unusable `budget_stops` | `FALLBACK_BUDGET_STOPS` `[8000,10000,12000,15000,20000,30000]` (`lib/constants.ts:80`) with `fallback` passed to `BudgetCard` | `test/api-views.test.mjs:190-197` |
| Stale presets | `data.stale === true` | `stale-notice` with `COPY.staleNotice` (`:198-205`) | **no gate** |
| Presets call failed | any throw | `setFailure`, `setStopsFallback(true)`, `setPresetsReady(true)`, `setLoading(false)` (`:87-97`) — then see §3.1 | **no gate** |
| Slow first response | 10 s without an answer | The loading card switches from `COPY.loading` to `COPY.waking` (`:110-112`, `:215`) | **no gate** |
| Refreshing | a new amount, builds already on screen | `build-refreshing` — `Mise à jour…` above the tabs (`:229-236`) | **no gate** |
| Three builds | 2xx with three builds | `build-tabs` with three tabs in the fixed BALANCED, PERFORMANCE, VALUE order (`lib/api/views.ts:148-155`), never the API's `rank`. Index 0 (BALANCED) is selected first; a refetch keeps the previously selected `strategy_key` and falls back to index 0 when that key is gone (`:133-137`). The badge is on BALANCED and each delta is against BALANCED (`components/build-tabs.tsx:131-145`) | `e2e/action-bar.spec.ts:55-92` asserts three tabs and clicks each one |
| Two builds | 2xx with two builds | The same tab strip with two tabs in the fixed order; index 0 selected | `e2e/step2.spec.ts:21-31` |
| One build | 2xx with one build | No tab strip: a single `tabpanel` with a visually hidden `Votre configuration` heading (`components/build-tabs.tsx:57-73`) | `e2e/step2.spec.ts:65-76` |
| Zero builds | 2xx with `builds: []` | `build-empty`: `COPY.noBuilds` + `COPY.raiseBudget` (`:217-226`) | `e2e/step2.spec.ts:78-88` |
| 422 | validation | `data-kind="validation"`, field errors inline | `e2e/step2.spec.ts:90-112` |
| 429 | rate limit | `data-kind="rate-limited"`, `Réessayez dans N s`, retry disabled, countdown ticks once per second (`:168-172`) | `e2e/step2.spec.ts:114-133` |
| 503 | unavailable | `data-kind="unavailable"` | `e2e/step2.spec.ts:135-153` |
| 404 | unknown preset id | `data-kind="not-found"`, default branch | **no gate** |
| Any failure | — | The alert **replaces** the tab strip and the card (`:208-209`), but `build` at `:174` still feeds the action bar: the bar keeps the previous build's short label, its total and a forward link to the previous recommendation (`:255-263`) | **no gate** |

### 3.1 A presets failure never reaches the screen

The presets `catch` sets `failure` and `presetsReady(true)` (`:93-95`). The follow-up effect then
runs, and its prologue is `setFailure(null)` (`:116`). The presets failure is therefore cleared
before anything paints it. What the user sees is the outcome of the follow-up call — with an empty
`presets` array, `presetFor` returns `undefined` (`lib/api/views.ts:224-229`), so the step spends a
`POST /v1/recommendations` against the fallback ladder.

The `AbortController` created at `:109` and aborted at `:160` is never passed to the client, which
accepts no `signal`. Cancellation is the `active` flag alone.

## 4. Step 3 — `/etape/3` and `/c/[id]`

One call: `getRecommendation(id)` where `id` is the `shareId` prop or the `rec` query
(`components/step3-content.tsx:42-43`, `:55-87`). On `/c/[id]` the data arrives from the server
render as `initialData`, so no second fetch runs (`:46-47`, `:53`, `:60`).

| State | Trigger | What renders | Gate |
|---|---|---|---|
| No id | `/etape/3` with no `rec` | `missing-recommendation`: `Aucune configuration sélectionnée.` and a link to `/etape/2`. **No fetch is made** (`:135-149`) | `e2e/step3.spec.ts:412-418` |
| Loading | before the response | `configuration-loading` with `COPY.loading` (`:159-165`) | — |
| Build found | 2xx, a build matches `strategy` | Hero, composition, compatibility note, excluded card, retry link, share bar and sheet (`:124-132`, `:176-224`) | `e2e/step3.spec.ts:23-44,60-96` |
| Server-rendered share | `/c/<known id>` | The build's total and budget figures in the server HTML, from exactly one upstream read | `e2e/share-route.spec.ts:111-156` |
| Zero builds | 2xx with `builds: []` | `no-build`: `COPY.noBuilds` + `COPY.raiseBudget`, **no share bar** | `e2e/step3.spec.ts:399-410` |
| 404 on `/etape/3` | unknown id in `?rec=` | `data-kind="not-found"` inside a 200 page, no share bar | `e2e/error-states.spec.ts:150-168` |
| 404 on `/c/[id]` | upstream 404 | A real **404** document; the not-found page renders on hydration | `e2e/share-route.spec.ts:182-227` |
| 429 | rate limit | `data-kind="rate-limited"` with a countdown that ends — see §4.1 | `e2e/step2.spec.ts:114-133`; `e2e/share-route.spec.ts:302-330` |
| Any failure after a success | a retry that fails | The alert renders **and** the stale hero, share bar and share sheet stay mounted — see §4.2 | **no gate** |
| Malformed `builds` | 2xx whose `builds` is not an array, or a build with no usable `components` | An empty view, or a build with zero components — see §4.3 | `test/api-views.test.mjs`; `e2e/error-states.spec.ts:107-122` |
| Outage on `/c/[id]` | 429, 503, 500, a dead socket, an HTML body on 200 | A **500** document, never a 404 and never the configuration | `e2e/share-route.spec.ts:232-284` |

### 4.1 A 429 on step 3 unlocks when the wait ends

`retryAt` is set only for a `rate-limited` failure (`step3-content.tsx:75-79`) from
`failure.retryAfter`, and the tick effect (`:94-111`) recomputes `countdown` from that deadline every
second and on every `visibilitychange`. A background tab throttles timers, so a countdown built from
repeated decrements would still be holding the button after the server-side limit had lifted.

`ApiAlert` disables retry only while a tracked countdown is running:
`disabled={(countdown ?? 0) > 0}` (`api-alert.tsx:38`). It used to be `?? 1`, which locked the button
for any caller that passed no `countdown`. Step 2 passes it (`step2-content.tsx:209`) and ticks it
(`:168-172`); step 3 now does the same (`:151-158`).

A retry press clears the deadline first (`:155`), so a second 429 starts a fresh wait instead of
inheriting a stale one. Nothing retries on its own: `e2e/share-route.spec.ts:302-330` counts the
upstream reads during the countdown and asserts the number does not move.

### 4.2 A failed refetch leaves the previous configuration on screen

`data` is set only on success (`:66`) and is never cleared. A retry that fails sets `failure`
(`:68-79`) while `builds` (`:113-116`) and `build` (`:117`) still resolve from the previous response.
The alert renders inside `StepBody`; the hero (`:126-132`), `ShareBar` and `ShareSheet` (`:208-224`)
render outside it. The user sees an error next to a share bar for a configuration that is no
longer the one being fetched.

### 4.3 A malformed response degrades to an empty state

`normalizeBuilds(data.builds)` defends against malformed API shapes (R-48 M-06): `lib/api/views.ts`
returns `[]` when `builds` is not an array, renders a build with zero components when `components`
is absent or not an array, and skips build or component entries it cannot read (arrays included,
because they are not records). A shape error therefore no longer throws from the `useMemo`
(`:113-116`) into `app/error.tsx`: a malformed payload is shown as the no-build state on step 3,
and step 2 receives an empty build list instead of reporting `Serveur injoignable.`. Regression
tests live in `test/api-views.test.mjs`, and `e2e/error-states.spec.ts` proves a build with no
`components` array renders with zero components. `app/error.tsx` still renders
`Service indisponible` with the production digest for other render throws (`error.tsx:60-73`);
`e2e/error-states.spec.ts` keeps a separate case with a non-array `not_included`.


## 5. The share route — `/c/[id]`

The route answers with the upstream's verdict, so `app/c/[id]/page.tsx:18` declares
`dynamic = "force-dynamic"`: a build with an empty `API_BASE_URL` must not bake a shell into the
output, and the origin is read per request.

| State | What happens | Gate |
|---|---|---|
| Known id | One upstream read, then the same view as `/etape/3` with no `strategy` query. The total is in the server HTML | `e2e/share-route.spec.ts:111-156` |
| `?strategy=` present | The build named by `strategy` is the one server-rendered | `e2e/share-route.spec.ts:128-139` |
| Unknown id | `notFound()` → **404** + `app/not-found.tsx` | `e2e/share-route.spec.ts:182-227` |
| Malformed id | `apps/api` answers 404 NOT_FOUND for a non-UUID, so the route 404s too — not a 500 | `e2e/share-route.spec.ts:229-243` |
| Any other upstream failure | **500** + `app/error.tsx`; the not-found page is never served for a failure | `e2e/share-route.spec.ts:232-284` |
| `API_BASE_URL` unset | `unavailable` throws → 500, no upstream read attempted | `test/server-recommendation.test.mjs` |
| A `?strategy=` that matches nothing | `buildForKey` falls back to `builds[0]` (`lib/api/views.ts:265-271`), so a wrong or empty strategy silently shows the first build instead of an error | **no gate** |
| No build switcher | The share page is read-only: `build-tabs` is absent and the sheet previews its own total without refetching | `e2e/share-route.spec.ts:158-171` |

### 5.1 The two document boundaries

| File | Serves | Content | Gate |
|---|---|---|---|
| `app/not-found.tsx` | an unmatched route and an unknown `/c/[id]` | One card, one `<h1>` `Page introuvable`, one 44 px action back to `/etape/1`; `noindex` inherited from `app/layout.tsx:18-21` | `e2e/error-states.spec.ts:27-93`; `e2e/share-route.spec.ts:202-227` |
| `app/error.tsx` | any throw during a server render or a client render failure | `role="alert"`, `Service indisponible`, the digest as `Référence : <digest>`, a retry that re-runs the server render, and a link to `/etape/1` | `e2e/error-states.spec.ts:106-169`; `e2e/share-route.spec.ts:268-284` |

`error.tsx` never prints `error.message`: production replaces it with a digest and the server text is
engineering prose, not French (`error.tsx:15-21,51-58`). A 404 and a 500 both carry
`noindex, nofollow`, so neither can be indexed.


## 6. The proxy — `/v1/[...path]`

The browser never sees an upstream status directly; it sees the proxy's. All three refusals are in
[ARCHITECTURE.md](ARCHITECTURE.md) §4.3. One server-side route reaches the upstream without the
proxy: `/c/[id]` (§1), because a page needs to tell an unknown id from an outage and the proxy answers
both with the same shape.

| State | Status | Body | Gate |
|---|---|---|---|
| Path not on the allowlist | 404 | `{"error":"NOT_FOUND","message":"Chemin non autorisé."}` | `e2e/proxy.spec.ts:11-17,19-25`; `test/proxy.test.mjs:21-41` |
| `API_BASE_URL` unset, empty or blank | 503 | `{"error":"API_BASE_URL_NOT_SET","message":"Configuration serveur incomplète : API_BASE_URL n'est pas défini."}` | `e2e/proxy.spec.ts:27-36`; `test/proxy.test.mjs:43-56` |
| Upstream `fetch` throws | 503 | `{"error":"UPSTREAM_UNAVAILABLE","message":"Service indisponible."}` | **no gate** |
| Upstream answers | the upstream status, unchanged | the upstream body, unchanged | `e2e/proxy-forwarding.spec.ts:104-178`, against a local stub on port 9911 |

A 503 from the proxy is read by the client as `kind: "unavailable"`, so an unset origin and a dead
upstream render the same `Service indisponible` panel. The two are distinguishable only in the
JSON body, which the UI does not print.

## 7. Data states inside a successful response

These are not failures. They are shapes the view layer must survive.

| State | Field | What renders | Gate |
|---|---|---|---|
| Null component price | `price_used` not a number | `null` in the view (`lib/api/views.ts:74-76`); the row prints `Prix indisponible` | **no gate on the string** |
| A group with no priced component | — | `sumPrices` returns `null`, never 0 (`views.ts:192-201`) | `test/api-views.test.mjs:128-151` |
| Null build total | `total_price` not a number | `total: null`; the delta is skipped (`views.ts:143-145`) | `test/api-views.test.mjs:128-151` |
| Null or unknown `strategy_key` | — | Sorts last, neutral label `Configuration proposée`, no badge, no delta (`views.ts:110-155`) | `test/api-views.test.mjs:62-73` |
| `strategy_label` present | — | It **overrides** the constant for both `label` and `shortLabel` (`views.ts:118-123`). The live labels match the constants today | **no gate** |
| Non-PASS compatibility | `compatibility_status` anything but `PASS`, or absent | `Compatibilité à vérifier` plus `État renvoyé par le moteur : <value>` (`views.ts:168-185`) | `test/api-views.test.mjs:153-163`; `e2e/step3.spec.ts:138-170` |
| Missing budget | `budget_amount` not a number | `budgetFigures` returns `{share: null, remaining: null}` (`views.ts:246-263`); the hero shows `Budget non communiqué` | `e2e/step3.spec.ts:215-229` |
| Over budget | total > budget | Real percentage and a negative remainder | `e2e/step3.spec.ts:191-213` |
| Empty `not_included` | `[]` or absent | `ExcludedCard` receives `[]` (`step3-content.tsx:185`) | **no gate** |
| Missing `disclaimer` | absent | `BuildCard` falls back to `Prix indicatifs.` (`step2-content.tsx:246`); step 3 prints only its own sentence (`step3-content.tsx:198-205`) | **no gate** |
| Missing `generated_at` | absent | `formatGeneratedAt(null)` | **no gate** |

## 8. What no test reaches

1. A `/v1/meta/options` failure on step 1 — the step degrades silently (§2).
2. A presets failure on step 2 — it is overwritten before it paints (§3.1).
3. `stale-notice`, `build-refreshing` and the 10-second `waking` message (§3).
4. A failed refetch on step 3 leaving the previous configuration mounted (§4.2).
5. A 404 on step 2's `getRecommendation`.
6. `UPSTREAM_UNAVAILABLE` (§6).
7. A `?strategy=` that matches no build (§5).
8. `strategy_label` overriding the constants; an empty `not_included`; a missing `disclaimer` or
    `generated_at` (§7).
9. The `data-kind="network"` mislabel for a 4xx that is not 404, 422 or 429 (§1.1).
10. A step-3 wait that expires while the tab is hidden. The deadline is recomputed on
    `visibilitychange` (`step3-content.tsx:103-106`) because browsers throttle background timers, but
    no gate backgrounds a tab — `e2e/share-route.spec.ts:302-330` waits it out in a visible one.
11. A real 30-second upstream hang. `SHARED_FETCH_TIMEOUT_MS` and an aborted fetch are gated in Node
    (`test/server-recommendation.test.mjs`); no browser test holds a connection open that long.
12. A 429, a 503 and a 500 on `/c/[id]` are one screen (§1). The distinction is deliberate; nothing
    renders the difference.
