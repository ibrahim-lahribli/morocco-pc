# States and errors — `apps/web`

Every state a screen can be in, what produces it, and what the user sees. Checked at
`59a8b22008ea77e4ef51a6b82e8c1aca093e3a0b` on 2026-12-16. Paths are relative to `apps/web/`.

A state with no test is marked **no gate**. An ungated state is a claim.

## 1. How a failure becomes a screen

One path, four files:

1. `request<T>()` (`lib/api/client.ts:33-60`) calls `fetch`. A rejection becomes
   `ApiError(networkFailure())` (`:44-46`). A non-2xx becomes
   `ApiError(failureFromResponse(status, text, headers))` (`:49-53`). An empty 2xx body returns
   `undefined as T` (`:54`). A 2xx body that is not JSON becomes `ApiError(networkFailure())`
   (`:55-59`).
2. `failureFromResponse` (`lib/api/errors.ts:55-104`) picks a `kind`, a `message`, a `details[]`,
   an optional `requestId` and, for a 429, a `retryAfter`.
3. The step's `catch` converts a non-`ApiError` throw into
   `{ kind: "network", message: "Serveur injoignable.", details: [] }`
   (`components/step2-content.tsx:140-143`, `components/step3-content.tsx:55-58`).
4. `ApiAlert` (`components/api-alert.tsx:9-101`) renders one of three shapes from `kind`.

There is **no runtime schema validation** anywhere in that path: a 2xx body is cast to the
generated type (`lib/api/client.ts:56`). An unknown key is ignored; a missing key that the view
layer reads becomes a null.

### 1.1 The failure model

`ApiFailureKind` (`lib/api/errors.ts:5-11`): `network`, `validation`, `rate-limited`,
`unavailable`, `not-found`, `server`.

| HTTP status | `kind` | `data-kind` rendered | Shape | Line |
|---|---|---|---|---|
| 422 | `validation` | `validation` | Default branch: `message`, then one `<li>` per `details[]` entry as `field : message`, then `Référence : <requestId>` when present, then an enabled retry | `errors.ts:70-78`; `api-alert.tsx:66-100` |
| 429 | `rate-limited` | `rate-limited` | Countdown branch: `Trop de demandes. Réessayez dans N s`, retry **disabled** while `countdown > 0` | `errors.ts:79-90`; `api-alert.tsx:18-40` |
| 503 | `unavailable` | `unavailable` | Unavailable branch: `Service indisponible`, a fixed explanation, an enabled retry | `errors.ts:91-93`; `api-alert.tsx:42-64` |
| 404 | `not-found` | `not-found` | Default branch | `errors.ts:94-96` |
| any other ≥ 500 | `server` | `server` | Default branch | `errors.ts:97-103` |
| any other < 500 (400, 401, 403, 405, 409 …) | `network` | `network` | Default branch — **the label is wrong; the text is the server's `message`** | `errors.ts:97-103` |
| `fetch` rejected, or a 2xx body that is not JSON | `network` | `network` | Default branch, `message` = `Impossible de joindre le serveur.` | `client.ts:44-46,55-59`; `errors.ts:106-112` |

`message` is the body's `message` when it is a non-empty string, otherwise
`La requête a échoué (<status>).` (`errors.ts:61-64`). `requestId` is the body's `request_id`
when it is a string, otherwise the `x-request-id` header (`errors.ts:65-68`).

`retryAfter` is `Math.ceil(Number(retry-after))` when that is finite and `> 0`, otherwise `60`
(`errors.ts:80-89`). `Number(null)` is `0`, so an absent header yields 60. An HTTP-date
`Retry-After` parses to `NaN` and also yields 60; `apps/api` sends seconds.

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
(`components/step3-content.tsx:31`, `:40-66`).

| State | Trigger | What renders | Gate |
|---|---|---|---|
| No id | `/etape/3` with no `rec` | `missing-recommendation`: `Aucune configuration sélectionnée.` and a link to `/etape/2`. **No fetch is made** (`:41-44`) | `e2e/step3.spec.ts:427-433` |
| Loading | before the response | `configuration-loading` with `COPY.loading` (`:110-116`) | — |
| Build found | 2xx, a build matches `strategy` | Hero, composition, compatibility note, excluded card, retry link, share bar and sheet (`:127-147`, `:159-175`) | `e2e/step3.spec.ts:23-44,60-96` |
| Zero builds | 2xx with `builds: []` | `no-build`: `COPY.noBuilds` + `COPY.raiseBudget`, **no share bar** | `e2e/step3.spec.ts:414-425` |
| 404 | unknown id on `/c/[id]` | `data-kind="not-found"`, no share bar | `e2e/step3.spec.ts:435-452` |
| 429 | rate limit | `data-kind="rate-limited"` — see §4.1 | **no gate** |
| Any failure after a success | a retry that fails | The alert renders **and** the stale hero, share bar and share sheet stay mounted — see §4.2 | **no gate** |
| Malformed `builds` | 2xx whose `builds` is not an array | A render-time throw — see §4.3 | **no gate** |

### 4.1 A 429 on step 3 disables retry for ever

`ApiAlert` is rendered without a `countdown` prop (`step3-content.tsx:106-109`). The label falls
back to `failure.retryAfter ?? 60` (`api-alert.tsx:27`), but the button's
`disabled={(countdown ?? 1) > 0}` (`:33`) evaluates `1 > 0` and stays `true`. There is no tick
effect on step 3, so nothing ever lowers it. The user reads a countdown that never moves and cannot
press retry.

Step 2 does not have this problem: it passes `countdown={countdown}` (`step2-content.tsx:209`) and
ticks it (`:168-172`).

### 4.2 A failed refetch leaves the previous configuration on screen

`data` is set only on success (`:50`) and is never cleared. A retry that fails sets `failure`
(`:54-58`) while `builds` (`:68-71`) and `build` (`:72`) still resolve from the previous response.
The alert renders inside `StepBody`; the hero (`:81-87`), `ShareBar` and `ShareSheet` (`:159-175`)
render outside it. The user sees an error next to a share bar for a configuration that is no
longer the one being fetched.

### 4.3 A malformed response crashes the render

`normalizeBuilds(data.builds)` runs in a `useMemo` (`:68-71`), outside the fetch's `try`. Inside
`normalizeBuilds`, `build.components.map` (`lib/api/views.ts:114`) throws when `components` is
absent, and `builds.map` (`:111`) throws when `builds` is not an array. The app has no `error.tsx`
and no `error` boundary, so the throw reaches Next's default error page.

Step 2 calls the same function inside its `try` (`step2-content.tsx:130`), so the same shape error
is caught at `:138` and rendered as `Serveur injoignable.` — a network label for a data error.

## 5. The share route — `/c/[id]`

| State | What happens | Gate |
|---|---|---|
| Any id | `app/c/[id]/page.tsx` has no `generateStaticParams`, no `notFound()` and no fetch. It answers **200 for every id**, including `not-a-uuid` | — |
| The API answers | `Step3Content` renders the same view as `/etape/3`, with no `strategy` query | `e2e/step3.spec.ts:399-412` |
| The API 404s | `data-kind="not-found"` inside a 200 page | `e2e/step3.spec.ts:435-452` |
| A `?strategy=` that matches nothing | `buildForKey` falls back to `builds[0]` (`lib/api/views.ts:265-271`), so a wrong or empty strategy silently shows the first build instead of an error | **no gate** |

## 6. The proxy — `/v1/[...path]`

The browser never sees an upstream status directly; it sees the proxy's. All three refusals are in
[ARCHITECTURE.md](ARCHITECTURE.md) §4.3.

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
| Empty `not_included` | `[]` or absent | `ExcludedCard` receives `[]` (`step3-content.tsx:136`) | **no gate** |
| Missing `disclaimer` | absent | `BuildCard` falls back to `Prix indicatifs.` (`step2-content.tsx:246`); step 3 prints only its own sentence (`step3-content.tsx:153`) | **no gate** |
| Missing `generated_at` | absent | `formatGeneratedAt(null)` | **no gate** |

## 8. What no test reaches

1. A `/v1/meta/options` failure on step 1 — the step degrades silently (§2).
2. A presets failure on step 2 — it is overwritten before it paints (§3.1).
3. `stale-notice`, `build-refreshing` and the 10-second `waking` message (§3).
4. A 429 on step 3 — and with it the permanently disabled retry (§4.1).
5. A failed refetch on step 3 leaving the previous configuration mounted (§4.2).
6. A malformed `builds` or `components` array (§4.3).
7. A 404 on step 2's `getRecommendation`.
8. `UPSTREAM_UNAVAILABLE` (§6).
9. A `?strategy=` that matches no build (§5).
10. `strategy_label` overriding the constants; an empty `not_included`; a missing `disclaimer` or
    `generated_at` (§7).
11. The `data-kind="network"` mislabel for a 4xx that is not 404, 422 or 429 (§1.1).
