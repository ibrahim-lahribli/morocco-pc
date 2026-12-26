# apps/web documentation

Start here. This directory documents the 3-step PC-build configurator in `apps/web`: what it is,
how it is built and verified, which rules must not regress, how every API state renders, and what
an SEO/GEO rule set for it would require.

## Verification baseline

Every statement in these eight documents (all except `DEPLOY_RENDER.md`) was checked against the
tree at one of the two commits below, on the date shown.

| Item | Value |
|---|---|
| Commit | `59a8b22008ea77e4ef51a6b82e8c1aca093e3a0b` (merge commit of PR #103, merged 2026-12-16T15:13:22Z) |
| Branch | `docs/web-documentation`, cut from `origin/master` at that commit |
| Date checked | 2026-12-16 |
| Next.js | 15.5.29 |
| `npm run verify` | exit 0 — final line `verify: PASS — typecheck, unit, tokens:gate, api:types, e2e` |
| Unit tests | 36 pass, 0 fail (`npm run test:unit`) |
| Browser tests | 66 pass (`npx playwright test`, part of `npm run verify`) |
| Production build | exit 0 — 7 static pages generated |
| Route probe | `npx next start` on ports 3411 and 3412 with `API_BASE_URL=""`; raw HTML and headers read |

`DEPLOY_RENDER.md` was added later and has its own verification point: commit
`5dc7b6b1dcf3cdabe1d17b11167b265c8d62b4b7` on 2026-12-17. Its local measurements and its
unverified items are listed in its §11.

The M-06 error-state work was checked against a later commit, and every file it touches was
re-measured there. `AGENTS.md`, `ARCHITECTURE.md`, `UI_RULES.md`, `SEO_GEO.md` and this file carry
that second date; the rows above are the original record and are not rewritten.

| Item | Value |
|---|---|
| Commit | `dd73fcbd8d2ead7acfde10825f607d2c52941715` (the M-06 test commit on `fix/m06-web-error-states`) |
| Date checked | 2026-12-23 |
| `npm run verify` | exit 0 — final line `verify: PASS — typecheck, unit, tokens:gate, api:types, e2e` |
| Unit tests | 52 tests, 50 pass, 0 fail, 2 skipped (`npm run test:unit`; the skips are the POSIX-signal `start` wrapper cases, which run on CI's Node 22) |
| Browser tests | 92 pass (`npx playwright test`, part of `npm run verify`) |
| Design-token gate | 49 files scanned (`npm run check:tokens`) |
| Contract-drift gate | contract `1.14.0`, 10 allowlisted paths, byte-equal `lib/api/schema.d.ts` (`npm run check:api-types`) |
| Production build | exit 0 with `API_BASE_URL=""` — `ƒ /c/[id]` (server-rendered on demand) and `○ /_not-found` in the route table |
| Route probe | the raw statuses are now asserted in `e2e/error-states.spec.ts` and `e2e/share-route.spec.ts` rather than probed by hand |

Items only re-checked where a claim in them changed: the `/c/[id]` status behaviour, the error and
not-found documents, the Retry-After parse, and the file counts in `ARCHITECTURE.md` §1 and §7. The
`robots.txt` / `sitemap.xml` rows in `SEO_GEO.md` §2 and the `Cache-Control` reading in
`ARCHITECTURE.md` §2 were **not** re-measured on 2026-12-23 and are flagged as such where they appear.

`file:line` references in these documents resolve at the commit above, unless a section says it
carries a 2026-12-16 reading. A later commit can move them; re-check before relying on one.

## What this app is

A mobile-first, French-language 3-step configurator for the Moroccan PC market:

1. `/etape/1` — pick a usage.
2. `/etape/2` — set a budget, then pick one build from a tab strip.
3. `/etape/3` — the composition, the compatibility status, the excluded list and the share controls.

It is a presentation layer. Builds, components, prices, totals, the budget ladder and the
compatibility status all come from `apps/api`. Browser traffic goes through the same-origin proxy at
`app/v1/[...path]/route.ts`; the one exception is the shared page, which reads the recommendation on
the server through `lib/api/server-recommendation.ts` so it can answer a real 404 (§4.6 of
[ARCHITECTURE.md](ARCHITECTURE.md)). Cross-step state lives in the URL. There is no authentication,
no database contact, and no fetch that puts an upstream origin in a client bundle.

## The one command that proves the tree

```bash
cd apps/web
npm ci
npm run verify
```

`npm run verify` runs, in order: `tsc --noEmit`, the unit tests, the design-token gate, the
contract-drift gate, then the Playwright suite. It contacts no database and no live API. Most of the
browser suite runs against one shared server on 3400 with `API_BASE_URL=""`, where `e2e/api-mock.ts`
answers every `/v1/**` call in the browser. Two suites deliberately do not use that mock, because a
browser-level mock cannot prove what status a route *answers*: `e2e/proxy-forwarding.spec.ts` and
`e2e/share-route.spec.ts` each start their own server against a local `node:http` stub.

## Reading order

| # | Document | Read it when |
|---|---|---|
| 1 | [ARCHITECTURE.md](ARCHITECTURE.md) | You need to know what a route renders, how the proxy works, or what CI proves |
| 2 | [UI_RULES.md](UI_RULES.md) | You are changing anything a user sees, and need to know which rule has a gate |
| 3 | [STATES_AND_ERRORS.md](STATES_AND_ERRORS.md) | You are touching a fetch, an error branch or an empty state |
| 4 | [SEO_GEO.md](SEO_GEO.md) | You are asked about indexing, metadata, structured data or AI crawlers |
| 5 | [AGENT_RULES.md](AGENT_RULES.md) | You are an agent about to change this app — read this before the others |
| 6 | [OPEN_POINTS.md](OPEN_POINTS.md) | You want the known defects, ranked, with evidence |
| 7 | [REDESIGN_REPORT.md](REDESIGN_REPORT.md) | You want the 2026-12-07 sprint record — historical, partly superseded |
| 8 | [DEPLOY_RENDER.md](DEPLOY_RENDER.md) | You are deploying the app to Render, or checking a first deployment |

Agent reading order: [`../AGENTS.md`](../AGENTS.md) → [`AGENT_RULES.md`](AGENT_RULES.md) → this
file → the document for the layer you are changing.

## Hard limits

These are not negotiable inside this app. They come from the repository's root `AGENTS.md` and
from what the app is allowed to touch.

- **No API or contract change from here.** `apps/web` consumes `contract/openapi-1.14.0.json`. A
  change to the contract, to `apps/api`, or to `packages/**` is a separate change with its own
  review. The drift gate fails if the consumed contract and `lib/api/schema.d.ts` disagree.
- **No live `POST` without owner approval.** The browser suite and the unit tests never reach a
  live API. A live `POST /v1/recommendations` spends a shared rate-limit bucket (see
  [OPEN_POINTS.md](OPEN_POINTS.md)).
- **No database contact.** Nothing in this app reads or writes a database, and no gate here may.
- **Fixtures for states, not live responses.** Every failure state is proven from
  `test/fixtures/*.json` or from a local `node:http` stub, never from a live answer. The fixtures
  drive the mocked pages; the stubs drive the two suites that assert HTTP statuses.
- **`.env` is never read, printed or copied by an agent.** Use variable names only.
  `apps/web/.env.example` is tracked and carries the live EU origin as a value; `.env.local` is
  gitignored.

## Conventions used in these documents

- `path:line` — a file and line number at the baseline commit. Paths are relative to `apps/web/`
  unless they start with `apps/`, `contract/`, `.github/` or the repository-root `docs/`, which are
  relative to the repository root. The documents in this directory and `docs/evidence/` are
  `apps/web`-relative: write `apps/web/docs/...` when the repository root could be meant.
- `PASS` / `FAIL` / `UNKNOWN` / `CONDITIONAL` — the repository's load-bearing verdict vocabulary.
  `UNKNOWN` is never `PASS` and never `FAIL`. These are also the API's compatibility status values.
- `CONFIRMED` / `UNPROVEN` — a claim about an external source. `CONFIRMED` means the source was
  opened on the stated date and still says it. `UNPROVEN` means it was not.
- `RECOMMENDED, PENDING OWNER DECISION` — a proposal, not a decision. Nothing in these documents
  decides anything on the owner's behalf.
- `UNVERIFIED` — a claim that was not checked. It is reported as unchecked rather than omitted.
