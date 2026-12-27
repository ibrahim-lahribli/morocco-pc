# Agent rules — `apps/web`

Read this before touching anything in `apps/web`. Checked at
`dd73fcbd8d2ead7acfde10825f607d2c52941715` on 2026-12-23. Paths are relative to `apps/web/` unless
they start with `apps/`, `contract/`, `.github/` or the repository-root `docs/`, which are relative
to the repository root. `docs/evidence/` and the other documents in this directory are
`apps/web`-relative.

## 1. Scope

| You may change | You may not change |
|---|---|
| `app/`, `components/`, `lib/`, `e2e/`, `test/`, `scripts/`, `docs/`, `package.json`, `next.config.ts`, `playwright.config.ts`, `tsconfig.json` | `apps/api/**`, `packages/**`, `src/**`, `database/**`, `contract/**`, `.github/workflows/**`, the root `docs/**`, `AGENTS.md`, `CLAUDE.md` |

A change outside the left column is a separate change with its own review. If a task appears to
need one, stop and say so.

## 2. Hard limits

1. **No API or contract change from here.** The app consumes `contract/openapi-1.14.0.json`.
   `scripts/check-api-types.mjs` pins the version (`:36`), the ten-path allowlist by set equality
   (`:63-75`) and a byte-equal regeneration of `lib/api/schema.d.ts` (`:98-110`). Regenerate with
   `npm run gen:api-types`; never hand-edit `lib/api/schema.d.ts`.
2. **No live `POST` without owner approval.** `POST /v1/recommendations` spends a shared rate-limit
   bucket (30 per minute, `apps/api/src/routes/recommendations.js:108`). The browser suite and the
   unit tests never reach a live API.
3. **No database contact.** Nothing in this app reads or writes a database, and no gate here may.
4. **No Render API, no deploy.**
5. **`.env` is never read, printed or copied.** Use variable names only. `apps/web/.env.example` is
   tracked and carries the live EU origin as a value; `.env.local` is gitignored by the repository
   root.
6. **No secret, no `node_modules`, no `.next` in a commit.**
7. **Never amend or force-push after the first push.**

## 3. Read before you change

Agent reading order: [`../AGENTS.md`](../AGENTS.md) → this file (`AGENT_RULES.md`) →
[`README.md`](README.md) → the document for the layer you are changing.

The table below lists what to read after that order (after `AGENTS.md`, then `AGENT_RULES.md`,
then `README.md`).

| Order | Document | Why |
|---|---|---|
| 1 | [README.md](README.md) | the verification baseline and the conventions |
| 2 | [ARCHITECTURE.md](ARCHITECTURE.md) | what each route renders, how the proxy works, what CI proves |
| 3 | [UI_RULES.md](UI_RULES.md) | which rule has a gate and which does not |
| 4 | [STATES_AND_ERRORS.md](STATES_AND_ERRORS.md) | what each API state renders, and the known defects in that path |
| 5 | [OPEN_POINTS.md](OPEN_POINTS.md) | the ranked known defects |
| 6 | [SEO_GEO.md](SEO_GEO.md) | only if the change affects what a crawler receives |

Then read the code. A `file:line` in these documents resolves at the baseline commit; re-check it
before relying on it.

## 4. Change rules by layer

### 4.1 Design tokens

- Every colour comes from a token in `app/globals.css`. `scripts/check-tokens.mjs` fails on a
  colour literal, a raw palette utility or a physical direction class (`ml-*`, `mr-*`, `left-*`,
  `right-*`) outside `app/globals.css`, in `app/`, `components/` or `lib/`, for `.ts`, `.tsx`,
  `.css` and `.mjs`.
- Adding a token means changing `app/globals.css:15-39` **and** `test/tokens.snapshot.json`. The
  snapshot gate is a `deepEqual` (`test/tokens.test.mjs:63-68`), so a token added on one side only
  fails.
- A new text pair must clear WCAG AA. `test/tokens.test.mjs:70-93` checks ten pairs at ≥ 4.5 and
  `:95-104` checks the stepper's 60 % inverse text on navy.
- Markdown is not scanned, so a document cannot break this gate.

### 4.2 Copy and constants

- One-line strings live in `lib/constants.ts`. `COPY` is the shared copy block (`:82-95`).
- `STRATEGY_SHORT_LABELS` is the bar's vocabulary and nothing else's. Tabs, cards and step 3 keep
  `STRATEGY_LABELS`. The bar has about 140 px at 360 px where the tabs do not.
- A price difference uses U+2212 MINUS SIGN, never a hyphen (`lib/api/views.ts:275`). A hyphen
  renders as a different glyph and fails `test/api-views.test.mjs:55-60`.
- Do not add a string to `COPY` and leave it unreferenced. `COPY.noBudget` (`:89`) and
  `COPY.shareUnreadable` (`:94`) are already dead; do not add a third.

### 4.3 The proxy

- `app/v1/[...path]/route.ts` re-adds the `v1` prefix at `:37` before both the allowlist check and
  the upstream URL. Removing that line refuses every contract path. This was a real defect, fixed
  in `b244ec1`.
- Adding a path means adding it to `lib/api/paths.ts:11-22` **and** to the pinned set in
  `scripts/check-api-types.mjs:63-75`. The two must agree, and `test/proxy.test.mjs:22` pins the
  count.
- The forwarded response header set is exactly `cache-control`, `content-type`, `etag`,
  `retry-after`, `x-ratelimit-limit`, `x-ratelimit-remaining`, `x-ratelimit-reset`,
  `x-request-id` (`lib/api/proxy-policy.ts:24-33,81-88`). Adding a header is a contract change
  for every consumer.
- Visitor identity is Cloudflare-assumed, secret-gated M-05 option B: the proxy reads
  `CF-Connecting-IP` ONLY and accepts one valid IP address. A missing, blank, multi-value or
  invalid value sends no `X-Client-IP`; it never falls back to `X-Forwarded-For` or
  `True-Client-IP`. This assumes public requests reach the web service through Render's
  Cloudflare edge; private-network requests bypass Cloudflare and can supply this header
  themselves, so verify that trust boundary on the deployed service before `WEB_PROXY_SECRET`
  is set. It drops every browser-supplied identity header and sends `X-Client-IP` +
  `X-Web-Proxy-Secret` only when `WEB_PROXY_SECRET` is set. The secret is server-only: no
  `NEXT_PUBLIC_`, never logged.
- `API_BASE_URL` has no `NEXT_PUBLIC_` prefix on purpose: it is read at request time
  (`lib/api/base-url.ts:15-19`), so a value set on the host takes effect after a restart without a
  rebuild. A `NEXT_PUBLIC_*` name would be inlined at build time and would leak the origin into a
  client bundle.

### 4.4 The API client

- `lib/api/client.ts` has **no runtime schema validation**: a 2xx body is cast. Every field the view
  layer reads must be treated as possibly absent. `lib/api/views.ts` is where that is done.
- `request<T>()` accepts no `AbortController` signal. `components/step2-content.tsx:109` creates one
  and never passes it; cancellation is the `active` flag. Do not add a second dead controller.
- All five wrappers use `cache: "no-store"` and relative `/v1/**` paths. No absolute origin may
  enter a client bundle.
- `lib/api/server-recommendation.ts` is the one module that reads `API_BASE_URL` itself. It is
  server-only: `app/c/[id]/page.tsx` imports it and nothing under `components/` may, because that
  would put the origin in a client bundle. If you widen its use, re-read §4.6 of
  [ARCHITECTURE.md](ARCHITECTURE.md) first.
- `getHealth` (`:93-95`) and the `Health` type (`:20-21`) have no caller. Do not wire them into a
  page without saying so in the PR.

### 4.5 Components

- Cross-step state lives in the URL (`use_case`, `rec`, `strategy`). Do not introduce
  `localStorage`, `sessionStorage` or a context for it: Google's Web Rendering Service clears both
  storage APIs across page loads, and the app is server-prerendered.
- Step 2's forward link carries `rec` and `strategy` (`components/step2-content.tsx:179-182`). A
  change to that URL shape is a change to step 3's contract.
- `app/etape/[step]/page.tsx:38` renders the hero only when `meta.id !== 3`, so `/etape/3` has no
  `<h1>` in its server HTML. `e2e/frame.spec.ts:27` asserts exactly one `<h1>` and `:29` asserts
  zero `<nav>` on `/etape/1` — adding a `<nav>` to the stepper breaks that gate.
- `main` carries `has-action-bar` on every step, including step 3, which renders no action bar
  (`app/etape/[step]/page.tsx:34-37`, `app/c/[id]/page.tsx:35`).

## 5. Tests

### 5.1 What a new visual rule needs

A rule about where something sits is not proven by a document-level overflow number. The suite
already shows the pattern:

| What you are proving | What to measure | Example |
|---|---|---|
| Nothing overflows the viewport | `documentElement.scrollWidth - documentElement.clientWidth`, using `clientWidth`, not `innerWidth` — the latter excludes the scrollbar and lets a real overflow through | `e2e/frame.spec.ts:52-61` |
| One element sits inside another | `boundingBox()` on both, compared edge to edge | `e2e/frame.spec.ts:63-78` |
| Two elements do not overlap | `boundingBox()` on both; `scrollWidth` cannot see a sticky footer covering content | `e2e/step3.spec.ts:485-496` |
| Text is not truncated | `innerText` for what is actually rendered, plus a per-node scan for `scrollWidth > clientWidth + 1` over every node with a non-zero width | `e2e/action-bar.spec.ts:26-52` |
| Something is in the server HTML | the raw response text from `request.get()`, before hydration | `e2e/frame.spec.ts:18-33` |
| The same placement on several routes | collect the relative boxes and `toEqual` them | `e2e/frame.spec.ts:89-111` |

If you cannot state which of these your assertion uses, the assertion probably does not prove the
rule.

### 5.2 Fixtures

- Every state is proven from `test/fixtures/*.json` through `e2e/api-mock.ts`. Never from a live
  answer.
- Adding a state means adding a fixture and a route override. `mockApi` takes `recommendation`,
  `presets`, `meta`, `post` and `get` (`e2e/api-mock.ts:20-34`). To override a route the mock
  already registered, `page.unroute` it first (`e2e/step2.spec.ts:66-69`).
- A fixture is a test input, never a second copy of the contract. No module under `app/`,
  `components/` or `lib/` may import one. **Nothing enforces that today** — `e2e/step3.spec.ts:522-524`
  asserts only that `recommendation-two` has two builds.
- Playwright matches routes in reverse registration order, so a `page.route` registered after
  `mockApi` wins.

### 5.3 Accessibility

Axe runs at 390×844 on `/etape/1` (`e2e/step1.spec.ts:78-84`, `e2e/frame.spec.ts:115-125`), on
`/c/[id]` (`e2e/share-route.spec.ts:332-351`) and on the not-found page
(`e2e/error-states.spec.ts:78-93`), filtering `critical` and `serious`. No other route and no other
width has an axe gate. A green axe run is not an accessibility statement about the app.
If you add an axe assertion, add it for the route you changed, not for `/etape/1` again.

### 5.4 The one command

```bash
cd apps/web
npm ci
npm run verify      # typecheck → unit → tokens:gate → api:types → e2e
```

It contacts no database and no live API. Playwright builds into `.next-e2e` and serves it on 3400
with `API_BASE_URL=""` and `reuseExistingServer: false` (`playwright.config.ts:21-27`).

**Never write a `next dev` log inside the project tree.** `next dev` watches every file, so each
log line triggers a recompile, each recompile logs, and an open page reload-loops. Write logs to a
path outside the repository.

## 6. Documentation

- A change to a rule in [UI_RULES.md](UI_RULES.md) is documented in the same PR, with the gate that
  enforces it, or the words **no gate**.
- A change to a state is documented in [STATES_AND_ERRORS.md](STATES_AND_ERRORS.md).
- A change to what a crawler receives is documented in [SEO_GEO.md](SEO_GEO.md), and the source for
  any new SEO claim is re-opened and dated.
- A `file:line` you cite must resolve at the PR head. Re-read the file; do not carry a line number
  over from an older document.
- Do not present a recommendation as an owner decision. The vocabulary is in
  [README.md](README.md): `RECOMMENDED, PENDING OWNER DECISION`, `CONFIRMED`, `UNPROVEN`,
  `UNVERIFIED`, and the repository's `PASS | FAIL | UNKNOWN | CONDITIONAL`.

## 7. Two lessons this app has already paid for

### 7.1 A mocked browser suite can hide a dead proxy

`e2e/api-mock.ts` answers every `/v1/**` call **in the browser**, so nothing in the main suite ever
reaches the route handler with an upstream in front of it. A proxy that refused every contract path
would still have produced a green suite. That is exactly what happened: the handler did not re-add
the `v1` prefix, every path was refused, and the suite did not notice until a live run
(`b244ec1`).

The fix was a second suite that starts its own server against a local stub —
`e2e/proxy-forwarding.spec.ts:46-87`, stub on 9911, app on 3411 — plus `e2e/proxy.spec.ts`, which
is the only spec that reaches the handler at all. `e2e/share-route.spec.ts` applies the same pattern
to a page: stub on 9912, app on 3412, because a `page.route()` mock intercepts browser requests only
and can never prove what status a server render answers.

**The rule:** a mock that intercepts below the layer you are testing proves nothing about that
layer. When you change the proxy, the assertion must go through the handler. When you change what a
route *answers*, the assertion must go through the route.

### 7.2 A green gate is not proof of a rule

`npm run verify` proves the rules in [UI_RULES.md](UI_RULES.md) that have a gate. It proves nothing
about §13 of that document — the fourteen ungated rules — and nothing about the states listed in §8 of
[STATES_AND_ERRORS.md](STATES_AND_ERRORS.md).

Two gates in this app have already reported PASS while measuring nothing:

- `scripts/check-tokens.mjs` derived its root from `URL.pathname`, which is percent-encoded. On a
  path containing a space every directory read failed, and the gate reported PASS while scanning
  zero files. It now uses `fileURLToPath`, and scanning zero files is a failure
  (`scripts/check-tokens.mjs:81-84`, proven by `test/gate.test.mjs:37-81`).
- A suite pointed at an already-running server can pass while measuring an older build. Playwright
  therefore sets `reuseExistingServer: false` and builds into its own directory.

**The rule:** when you add a gate, add a case that proves the gate fails. Report what ran, not what
should have run.

## 8. Prompt checklist

Before you start, the task should answer these. If it does not, ask.

- [ ] Which route or component is in scope, and which are explicitly out?
- [ ] May the change touch `apps/api`, `packages/**`, `contract/**` or a workflow? (Default: no.)
- [ ] Does the change need a live API call? (Default: no. A live `POST` needs owner approval.)
- [ ] Which existing gate covers the change, and which new gate is required?
- [ ] Which fixture proves the new state?
- [ ] Which document in `docs/` changes with it?
- [ ] What must be reported at the end: gate verdicts, what was not run, what is unverified?

## 9. What to report

- The gate verdicts, with the command and the final line. `PASS | FAIL | UNKNOWN | CONDITIONAL` is
  load-bearing: `UNKNOWN` is never `PASS` and never `FAIL`.
- What was **not** run, and why.
- Anything you could not verify, marked `UNVERIFIED` rather than omitted.
- Every file changed, and confirmation that nothing outside `apps/web` changed.
- Whether CI ran the `web` job or skipped it, with the run id and the head SHA.
