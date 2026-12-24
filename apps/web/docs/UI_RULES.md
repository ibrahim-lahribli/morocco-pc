# UI rules — `apps/web`

Every rule in this app that must not regress, with the test that enforces it. A rule with no test
is listed as **no gate** rather than omitted: an ungated rule is a claim, not a proof.

Checked at `dd73fcbd8d2ead7acfde10825f607d2c52941715` on 2026-12-23. Line numbers in the "gate"
column were read, not inferred.

Paths are relative to `apps/web/`.

## How to read a row

- **Where** — the constant or component that owns the rule. Change the rule here, not in a copy.
- **Gate** — the assertion that fails if the rule breaks, with `file:line`. "no gate" means nothing
  in `test/` or `e2e/` asserts it.
- A rule may be gated in one place and ungated in another; the row says which part is which.

## 1. Strategy identity and ordering

| # | Rule | Where | Gate |
|---|---|---|---|
| 1.1 | Builds are identified by `strategy_key` only, never by the API's `rank`. Order is the array `["BALANCED","PERFORMANCE","VALUE"]` | `lib/constants.ts:8`; rank stripped `lib/api/views.ts:137,155`; ordering `:148-155`; tabs map `components/build-tabs.tsx:88` | `test/api-views.test.mjs:29-36` — the fixture's ranks are PERFORMANCE=1, BALANCED=2, so rank-independence is genuinely exercised. `e2e/step2.spec.ts:21-31` — two tabs, `data-strategy` BALANCED then PERFORMANCE |
| 1.2 | Long labels are `Équilibrée` / `Haut de gamme` / `Meilleur rapport qualité/prix` | `lib/constants.ts:12-16`; applied `lib/api/views.ts:118-123` | `e2e/action-bar.spec.ts:7-18,64-91` — the tab contains the full label |
| 1.3 | The bottom bar uses the short labels, and only VALUE is shortened there (`Qualité/Prix`) | `lib/constants.ts:23-27`; bar reads `shortLabel` at `components/step2-content.tsx:258-259` | `e2e/action-bar.spec.ts:64-91` — the bar text contains the short name and, for VALUE, does **not** contain the full label |
| 1.4 | The three one-line descriptions are fixed strings | `lib/constants.ts:29-34`; applied `lib/api/views.ts:124-126` | `test/api-views.test.mjs:38-53` asserts the three exact strings. **The rendered description in the DOM has no gate** (`components/build-card.tsx:59`) |
| 1.5 | The `Recommandée` badge appears only on BALANCED | `lib/api/views.ts:127`; rendered `components/build-tabs.tsx:131-135`, `components/build-card.tsx:51-56`, `components/configuration-hero.tsx:44-52` | `test/api-views.test.mjs:34-35,69`; `e2e/step3.spec.ts:43` (zero badges on PERFORMANCE) and `:46-58` (badge on BALANCED); `e2e/step2.spec.ts:26` |
| 1.6 | A null or unknown `strategy_key` sorts last with a neutral label, no badge and no delta | `lib/constants.ts:36-38`; `lib/api/views.ts:112,118-126,152` | `test/api-views.test.mjs:62-73` — label `Configuration proposée`, no badge, no delta, sorts last |

## 2. Prices and totals

| # | Rule | Where | Gate |
|---|---|---|---|
| 2.1 | A signed price difference uses U+2212 MINUS SIGN, never a hyphen | `lib/api/views.ts:275` — bytes `e2 88 92` verified | `test/api-views.test.mjs:55-60` (`"−101 MAD"`, `"+730 MAD"`); `e2e/step2.spec.ts:30` (`delta` contains `−101`) |
| 2.2 | A null `total_price` or `price_used` is excluded from every sum, never rendered as 0 | `lib/api/views.ts` (`sumPrices`) | `test/api-views.test.mjs:128-151` — `total`/`price` map to `null` and `sumPrices` returns `null`, not 0 |
| 2.3 | A null price reads `Prix indisponible` | `COPY.priceUnavailable` at `lib/constants.ts:88`; **one** use at `components/component-composition.tsx:90`; the same string hardcoded at `components/build-card.tsx:69,164`, `components/component-composition.tsx:136,164`, `components/configuration-hero.tsx:78`, `components/share-bar.tsx:33`, `components/share-sheet.tsx:142` | **no gate on the rendered string.** No spec or unit test contains `Prix indisponible` |
| 2.4 | Category subtotals and row prices sum to the real total | `components/component-composition.tsx:89-93,135-145,163` | `e2e/step3.spec.ts:98-118` — subtotals and 8 row prices sum to 7876 |
| 2.5 | The component count follows `components.length`, never a fixed 8 | `components/component-composition.tsx` | `test/api-views.test.mjs:96`; `e2e/step3.spec.ts:120-136` (nine-component fixture) |
| 2.6 | An over-budget configuration shows the real percentage and a negative remainder | `components/configuration-hero.tsx:26-167` | `e2e/step3.spec.ts:191-213` — 158 %, 2 876, progressbar 100 |
| 2.7 | A missing budget shows a safe fallback, never a fabricated percentage | `components/configuration-hero.tsx` | `e2e/step3.spec.ts:215-229` — `budget-missing`, no share bar |

`COPY.noBudget` (`lib/constants.ts:89`) and `COPY.shareUnreadable` (`lib/constants.ts:94`) are
declared and referenced **nowhere**. The strings they hold are hardcoded at their render sites
instead. This is dead code, not a rule.

## 3. Compatibility status

| # | Rule | Where | Gate |
|---|---|---|---|
| 3.1 | PASS renders a reassurance; FAIL, UNKNOWN, CONDITIONAL, an unknown string and null each render a warning that names the value | `lib/api/views.ts:168-185`; styling `components/compatibility-note.tsx:16-34`, `components/build-card.tsx:176-192` | `test/api-views.test.mjs:153-163` (PASS → `ok`; every other value → `warning` plus a self-naming detail); `e2e/step3.spec.ts:138-145` (UNKNOWN), `:147-158` (FAIL never the reassurance), `:160-170` (PASS); `e2e/step2.spec.ts:54-63` |
| 3.2 | FAIL is never styled as a success state | as 3.1 | `e2e/step3.spec.ts:147-158` — asserted on text. **The tone's colour classes and the "compact" geometry of the UNKNOWN panel have no gate** |
| 3.3 | The excluded list is the API's `not_included[]`, not a hardcoded set | `components/step3-content.tsx:185` (`data?.not_included ?? []`); `components/excluded-card.tsx:16,27` | `e2e/step3.spec.ts:172-189` — five `listitem`s equal the fixture's exact array, plus the explanatory copy |

## 4. Budget ladder

| # | Rule | Where | Gate |
|---|---|---|---|
| 4.1 | The ladder comes from the API's `budget_stops`; an empty list falls back to a local ladder with a visible note | `FALLBACK_BUDGET_STOPS` at `lib/constants.ts:80`; `test/fixtures/presets-seventeen.json` | `test/api-views.test.mjs:190-197`; `e2e/step2.spec.ts:14-19` |
| 4.2 | At most five stops are captioned under the slider; index 0 and the last stop are always captioned; every printed index addresses a real stop | `labelIndexes` at `lib/budget-labels.ts:8-16` — `step = max(1, ceil(last / 4))`, then push `last` | `test/label-indexes.test.mjs:8-55` — ≤5, first and last always, ordered, unique, real stops; empty ladder prints nothing; 17 stops collapse to a quarter ladder |
| 4.3 | No two captions collide, and every caption sits inside the slider row, at 360 px and 390 px | `components/budget-slider.tsx:59-78` | `e2e/budget-labels.spec.ts:8-14,17-51` — five labels, inside the row, no overlap at both widths |

## 5. Step 1

| # | Rule | Where | Gate |
|---|---|---|---|
| 5.1 | With no served use-case list, all three cards stay selectable | `components/step1-content.tsx:19,26,28-32` | `e2e/step1.spec.ts:26-33` — three radios, all enabled |
| 5.2 | A card whose use case is missing from the served list is disabled and says so | `components/step1-content.tsx:46`; `components/option-card.tsx:38,94-98` | `e2e/step1.spec.ts:35-55` — served GAMING only: OFFICE disabled, two `Indisponible pour le moment.` |
| 5.3 | Selecting a card moves the action bar and the forward link | `components/step1-content.tsx:67` | `e2e/step1.spec.ts:57-69` |
| 5.4 | Arrow keys move the selection (real radio semantics, not a custom widget) | `components/option-card.tsx:33-41` | `e2e/step1.spec.ts:71-76` — two `ArrowDown` presses check `Création` |

## 6. Step 2

| # | Rule | Where | Gate |
|---|---|---|---|
| 6.1 | Two builds become tabs, BALANCED first | `components/build-tabs.tsx:88` | `e2e/step2.spec.ts:21-31` |
| 6.2 | Selecting a tab moves the card, the bar and the forward link | `components/step2-content.tsx:179-182,258-259` | `e2e/step2.spec.ts:33-52` |
| 6.3 | One build renders no tab strip | `components/build-tabs.tsx:57-73` | `e2e/step2.spec.ts:65-76` — no `build-tabs` |
| 6.4 | Zero builds explain the empty result | `components/step2-content.tsx` | `e2e/step2.spec.ts:78-88` — `build-empty` |
| 6.5 | A non-PASS status renders a warning, not the reassurance | as 3.1 | `e2e/step2.spec.ts:54-63` |
| 6.6 | A 422 prints its field errors inline | `components/api-alert.tsx:71-105` (details `:80-89`, request id `:91-95`); `lib/api/errors.ts:93-101` | `e2e/step2.spec.ts:90-112` |
| 6.7 | A 429 keeps its retry disabled only while a caller is counting the wait down | `components/api-alert.tsx:23-45` (`disabled={(countdown ?? 0) > 0}` at `:38`, docblock `:9-12`); step-2 tick `components/step2-content.tsx:168-172`; step-3 deadline `components/step3-content.tsx:94-111` | `e2e/step2.spec.ts:114-133` — `data-kind=rate-limited`, `Réessayez dans 7 s`, retry disabled. The step-3 unlock is gated by rule 7.15 |
| 6.8 | A 503 is one service-unavailable state | `components/api-alert.tsx:47-69`; `lib/api/errors.ts:112-114` | `e2e/step2.spec.ts:135-153` |
| 6.9 | `Retry-After` is read the way RFC 9110 §10.2.3 allows — delay-seconds or HTTP-date — and anything absent, blank, negative or unparsable means 60 s | `parseRetryAfter` at `lib/api/errors.ts:61-76`; read only on the 429 branch `:102-111`. The numeric branch is tested before `Date.parse`, which reads `"-5"` as the year 5 BC | `test/retry-after.test.mjs:11-69` — six cases: seconds kept, zero means now, blank/garbage/negative → 60, HTTP-date measured against `now`, a 429 failure carries it, a non-429 does not read it |

## 7. Step 3 and sharing

| # | Rule | Where | Gate |
|---|---|---|---|
| 7.1 | The hero states the build, the usage, the budget, the total and the budget figures | `components/configuration-hero.tsx:26-167` | `e2e/step3.spec.ts:23-44` |
| 7.2 | Composition groups are collapsed by default and expand independently | `components/component-composition.tsx:22-33,55` | `e2e/step3.spec.ts:60-96` |
| 7.3 | The sticky footer carries the real total and opens the sheet | `components/share-bar.tsx:32,48-49` | `e2e/step3.spec.ts:231-263` — footer total, `aria-haspopup`, sheet opens |
| 7.4 | The share sheet has dialog semantics, focuses its close button and returns focus | `components/bottom-sheet.tsx:28-66` | `e2e/step3.spec.ts:324-343` — `aria-labelledby`, `aria-describedby`, focus close, focus return |
| 7.5 | Escape closes the sheet | as 7.4 | `e2e/step3.spec.ts:345-353` — **asserted at 1440 only. No gate at a mobile width** |
| 7.6 | Clicking the backdrop closes the sheet | as 7.4 | `e2e/step3.spec.ts:355-362` |
| 7.7 | Background scrolling is locked while the sheet is open and the scroll position is restored | as 7.4 | `e2e/step3.spec.ts:364-397` |
| 7.8 | WhatsApp shares the public URL and a configuration summary | `lib/configuration.ts:16-22`; `components/share-sheet.tsx` | `e2e/step3.spec.ts:265-278` |
| 7.9 | Copy link copies the actual public URL, and reports a clipboard error | `components/share-sheet.tsx` | `e2e/step3.spec.ts:280-289` (copies), `:291-305` (error) |
| 7.10 | Print / PDF calls the browser print dialog | `components/share-sheet.tsx` | `e2e/step3.spec.ts:307-322` |
| 7.11 | The public share route renders the same view from the id alone, in one upstream read | `app/c/[id]/page.tsx:20-38`; `components/step3-content.tsx:35-53` (`initialData` seeding, `seededFor` at `:53`, guard at `:60`) | `e2e/share-route.spec.ts:111-126` — one `GET /v1/recommendations/<id>`, the total in the server HTML, one `<title>`; `:141-156` — total, bar and budget figures with JavaScript disabled; `:158-171` — no `build-tabs`, sheet previews its own total without refetching |
| 7.12 | Zero builds render the empty state with no share bar | `components/step3-content.tsx:166-175,208-224` | `e2e/step3.spec.ts:399-410` |
| 7.13 | With no recommendation id, the step asks for one instead of fetching | `components/step3-content.tsx:135-149` | `e2e/step3.spec.ts:412-418` — `missing-recommendation`, no fetch |
| 7.14 | A browser-side read of an unknown recommendation on step 3 stays the in-page `not-found` alert | `components/step3-content.tsx:150-158`; `lib/api/errors.ts:115-117` | `e2e/error-states.spec.ts:123-141` — `data-kind=not-found`, no `app-error`, no share bar. On `/c/[id]` the same id is a document 404 (rule 7.16) |
| 7.15 | A step-3 429 unlocks its retry when the wait ends and never refetches during it | `components/step3-content.tsx:75-79` (`retryAt`), `:94-111` (deadline + `visibilitychange`), `:151-158` | `e2e/share-route.spec.ts:302-330` — counts stub requests: disabled while `Réessayez dans 3 s` runs, the count unchanged when it expires, +1 on the click, total rendered after |
| 7.16 | An unknown `/c/[id]` answers a real 404, and a malformed id keeps the API's 404 rather than a 500 | `app/c/[id]/page.tsx:26-30`; `lib/api/server-recommendation.ts:61` | `e2e/share-route.spec.ts:182-200` (raw 404, one title, `noindex`, no `app-error`, one read), `:202-227` (browser shows the not-found page with one `<h1>`, no overflow at 390), `:229-243` (`/c/not-a-uuid`) |
| 7.17 | An outage on `/c/[id]` answers 500 and is never served as absent | `lib/api/server-recommendation.ts:64-78` — only `status === 404` returns `not-found` | `e2e/share-route.spec.ts:246-266` — 429, 503, 500, a destroyed socket and an HTML body on 200 each: 500, one `<title>`, no not-found title, no `data-testid="not-found"` |

## 8. Frame

| # | Rule | Where | Gate |
|---|---|---|---|
| 8.1 | One shared symbol is anchored to the same place on every step | `components/hero-symbol.tsx:5-14,23,33-40` — no props, fixed `-top-28 -end-28` | `e2e/frame.spec.ts:82-113` — placements equal across `/etape/1`, `/etape/2`, `/etape/3` at 390 and 1440 |
| 8.2 | The symbol sits inside the hero and nothing overflows | as 8.1 | `e2e/frame.spec.ts:47-80` — 320, 360, 390, 430, 768, 1024, 1440 |
| 8.3 | The compact bottom bar never truncates or overflows at 360 px, and is never taller than `main`'s 80 px reservation | `components/action-bar.tsx:36,50-95` | `e2e/action-bar.spec.ts:26-52,55-92` — clipped-node scan, bar height ≤ 80, amount inside the bar, at 360 px. **The summary's width on mobile has no gate** — no spec measures `action-bar-summary` |
| 8.4 | `<html>` carries `lang="fr"` and `dir="ltr"` | `app/layout.tsx:28` | `e2e/frame.spec.ts:22-23` — matches the raw server HTML |
| 8.5 | Step 3 renders `ShareBar`, not `ActionBar`, and no step-3 state renders both | `components/step3-content.tsx:208-224`; `components/share-bar.tsx:19-22`; `app/etape/[step]/page.tsx:34-37` renders no `ActionBar` for `meta.id === 3` | no gate |
| 8.6 | `main` keeps the 80 px bottom reservation in every step-3 state, including the four where no bar renders | `.has-action-bar` at `app/globals.css:81-83` — `padding-block-end: calc(5rem + env(safe-area-inset-bottom))`; applied unconditionally at `app/etape/[step]/page.tsx:36` and `app/c/[id]/page.tsx:35` | no gate |
| 8.7 | Every unmatched route serves the French not-found document: one `<title>`, one `<h1>`, one `<main>`, `lang="fr"`, and a 44 px action back to step 1 | `app/not-found.tsx:4-6` (metadata), `:16-43` — `max-w-[480px]` card at `:22-40`, `h-11` CTA at `:33-39`, `min-h-[60svh]`, token colours only | `e2e/error-states.spec.ts:27-50` — `/etape/9`, `/etape/0`, `/etape/abc`, an unknown path: 404 + the boundary, counts of each element, CTA navigates; `:52-75` — no overflow and a ≥ 44 px target at 320/360/390 |
| 8.8 | A render failure serves the error document with a support reference and never the upstream's own text | `app/error.tsx:34-82` — `role="alert"`, `COPY.serviceUnavailable`, digest at `:51-58`, recovery at `:60-73` | `e2e/error-states.spec.ts:96-121` — a build that throws in the view layer shows the boundary and a retry restores it; `e2e/share-route.spec.ts:268-284` — on `/c/[id]` a 503 shows `Référence : <digest>` and not the injected `détail interne` |
| 8.9 | On a dynamic route the boundary is a client render: the served bytes are Next's error shell (`<html id="__next_error__">`, no `<main>`) carrying the correct status, one `<title>` and `noindex` | Consequence of throwing before flush — `app/c/[id]/page.tsx:18,30`; measured in `node_modules/next/dist/server/app-render/app-render.js` (`getErrorRSCPayload`) | `e2e/share-route.spec.ts:182-200,246-266` — the raw-document assertions pin the status, the single title and the absence of the *other* boundary; the visible boundary is gated at `:202-227,268-284`. A route that server-rendered the boundary instead would answer 200, so the two cannot both hold |

## 9. Transport

| # | Rule | Where | Gate |
|---|---|---|---|
| 9.1 | A path outside the ten-path allowlist is refused 404 `NOT_FOUND` | `app/v1/[...path]/route.ts:39-44`; `lib/api/paths.ts:11-22,37-44` | `e2e/proxy.spec.ts:11-17` (unlisted path), `:19-25` (dotted segment); `test/proxy.test.mjs:21-41` — every allowlisted path resolves, an unlisted or empty path is refused, a dot or encoded separator cannot smuggle a segment |
| 9.2 | An unset or blank `API_BASE_URL` is named, never guessed | `lib/api/base-url.ts:15-19`; `app/v1/[...path]/route.ts:46-56` | `e2e/proxy.spec.ts:27-36` — 503, `API_BASE_URL_NOT_SET`, message names `API_BASE_URL` and does **not** contain `NEXT_PUBLIC`; `test/proxy.test.mjs:43-56` — unset, empty and whitespace all return `null`; a set value is trimmed of trailing slashes |
| 9.3 | Forwarded response headers are exactly `cache-control`, `content-type`, `etag`, `retry-after`, the three `x-ratelimit-*` headers and `x-request-id`; `If-None-Match` is relayed and a 304 survives; visitor identity comes only from one valid `CF-Connecting-IP` when `WEB_PROXY_SECRET` is set (assumes public requests via Render's Cloudflare edge; private-network requests bypass Cloudflare and are not trusted; verify on the deployed service before setting), never falls back to `X-Forwarded-For`/`True-Client-IP`, and browser spoofing is dropped | `lib/api/proxy-policy.ts:24-33,46-78,81-88`; `app/v1/[...path]/route.ts:69-77,85-90` | `e2e/proxy-forwarding.spec.ts:108-133` (GET), `:135-161` (POST), `:163-182` (429), `:184-216` (cache/limit headers and `If-None-Match`), `:218-240` (304), `:242-265` (`CF-Connecting-IP`, secret, spoofed headers dropped), `:267-289` (missing/invalid header sends no client IP and never falls back); `test/proxy-policy.test.mjs` (header sets, single `CF-Connecting-IP`, secret unset) — **all against a mocked upstream** |
| 9.4 | An upstream throw is refused 503 `UPSTREAM_UNAVAILABLE` | `app/v1/[...path]/route.ts:78-83` | **no gate** |
| 9.5 | The contract-drift gate pins the contract version, the ten-path allowlist and a byte-equal regeneration | `scripts/check-api-types.mjs:28-34,36,48-53,63-75,98-110` | Runs as step 4 of `scripts/verify.mjs:19`. Path count also pinned by `test/proxy.test.mjs:22` |
| 9.6 | The share route is the one server-side read that reaches `API_BASE_URL` directly, and it separates an unknown id from an outage | `lib/api/server-recommendation.ts:31-79` — origin `:35-43`, `encodeURIComponent` `:47`, `cache: "no-store"` + `AbortSignal.timeout` `:51-56`, 404 `:61`, every other non-ok `:64-68`, non-JSON `:70-78` | `test/server-recommendation.test.mjs:37-200` — a 200 body passes through unchanged, the id is encoded, only an upstream 404 is `not-found`, a 429 keeps its parsed wait, a refused connection / a timeout / a non-JSON 200 / an unset origin are failures and never `not-found`; `e2e/share-route.spec.ts:111-126` — the route performs exactly one such read per request |

## 10. Design tokens

| # | Rule | Where | Gate |
|---|---|---|---|
| 10.1 | The token set is frozen | `app/globals.css:15-39`; snapshot `test/tokens.snapshot.json` | `test/tokens.test.mjs:63-68` — `deepEqual` on the parsed `--color-*` hex set |
| 10.2 | The text pairs the shell paints meet WCAG AA | `app/globals.css` | `test/tokens.test.mjs:70-93` — ten pairs ≥ 4.5 |
| 10.3 | The 60 % inverse text used by the stepper meets WCAG AA | `app/globals.css` | `test/tokens.test.mjs:95-104` — composite on navy ≥ 4.5 |
| 10.4 | No colour literal, raw palette utility or physical direction class appears outside `app/globals.css` | `scripts/check-tokens.mjs:20-22,30-41,54-79` — scans `app/`, `components/`, `lib/` for `.ts`/`.tsx`/`.css`/`.mjs`, skipping `app/globals.css` | Runs as step 3 of `scripts/verify.mjs:18`. The gate's own failure modes are proven by `test/gate.test.mjs:37-81` |
| 10.5 | Scanning zero files is a failure, not a pass | `scripts/check-tokens.mjs:81-84` | `test/gate.test.mjs` |

`scripts/check-tokens.mjs` does not scan `.md`, so no document in `docs/` can break it. Its root
comes from `fileURLToPath`, not `URL.pathname`: the latter is percent-encoded, so on a path
containing a space every directory read failed and the gate reported PASS while scanning nothing.

## 11. Fixtures

| # | Rule | Where | Gate |
|---|---|---|---|
| 11.1 | Committed fixtures are test inputs, never a second copy of the contract | `e2e/api-mock.ts:8-12,36-58` reads `test/fixtures/*.json`; app code imports none of them | **no gate on the property itself.** `e2e/step3.spec.ts:522-524` asserts only that `recommendation-two` has two builds; nothing asserts that no app module imports a fixture |

## 12. Accessibility

| # | Rule | Where | Gate |
|---|---|---|---|
| 12.1 | No critical or serious axe finding on `/etape/1` at 390×844 | — | `e2e/step1.spec.ts:78-84` and `e2e/frame.spec.ts:115-125`, both filtering `critical`/`serious` |
| 12.2 | No critical or serious axe finding on `/etape/2`, `/etape/3` or `/c/[id]`, at any width | — | **partial.** `/c/[id]` at 390×844 is gated (`e2e/share-route.spec.ts:332-351`) and so is the not-found page at the same size (`e2e/error-states.spec.ts:78-93`). `/etape/2` and `/etape/3` have **no gate** |
| 12.3 | No critical or serious axe finding at any width other than 390 | — | **no gate** |

Axe passes on one route at one width is not an accessibility statement about the app. See
[OPEN_POINTS.md](OPEN_POINTS.md).

## 13. Ungated rules — the complete list

These are implemented but unproven by any test. They are reported, not counted as covered.

1. The rendered `Prix indisponible` string, at all seven hardcoded sites and at the one `COPY` site
   (rule 2.3).
2. The rendered strategy description text in the DOM (rule 1.4).
3. The compatibility tone's colour classes, and the "compact" geometry of the UNKNOWN panel
   (rule 3.2).
4. The action bar summary's width on mobile (rule 8.3).
5. Step 2's own absence of a self-retry after a 429 (rule 6.7). The test at `e2e/step2.spec.ts:114`
   is named "…and does not retry itself"; its assertions do not prove that half. The equivalent claim
   is proven for step 3 only (`e2e/share-route.spec.ts:302-330`).
6. Escape closing the share sheet at a mobile width (rule 7.5).
7. The upstream-throw refusal `UPSTREAM_UNAVAILABLE` (rule 9.4).
8. That no app module imports a committed fixture (rule 11.1).
9. Axe on `/etape/2` and `/etape/3`, and axe at every width except 390 (rules 12.2, 12.3).
10. Step 3 rendering `ShareBar` and never `ActionBar`, and the 80 px reservation applying in every
    step-3 state (rules 8.5, 8.6).
11. A step-3 wait that expires while the tab is hidden (rule 7.15). The `visibilitychange` recompute
    at `components/step3-content.tsx:103-106` is never exercised: `e2e/share-route.spec.ts:302-330`
    waits it out in a visible tab.
12. A real 30-second upstream hang (rule 9.6). The abort is proven against an injected `fetch`
    (`test/server-recommendation.test.mjs:145-177`), never against a browser holding a connection
    open that long.
13. That a 429, a 503 and a 500 on `/c/[id]` render one screen (rules 7.17, 8.8). The collapse is
    asserted; nothing renders the difference, so nothing can regress it.
14. The two document boundaries at a desktop width (rules 8.7, 8.8).
    `e2e/error-states.spec.ts:52-75` measures 320, 360 and 390 only.

A green `npm run verify` proves the gated rules. It proves nothing about this list.
