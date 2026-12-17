# apps/web documentation

Start here. This directory documents the 3-step PC-build configurator in `apps/web`: what it is,
how it is built and verified, which rules must not regress, how every API state renders, and what
an SEO/GEO rule set for it would require.

## Verification baseline

Every statement in these eight documents (all except `DEPLOY_RENDER.md`) was checked against the
tree at this commit, on this date.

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

`file:line` references in these documents resolve at the commit above. A later commit can move
them; re-check before relying on one.

## What this app is

A mobile-first, French-language 3-step configurator for the Moroccan PC market:

1. `/etape/1` — pick a usage.
2. `/etape/2` — set a budget, then pick one build from a tab strip.
3. `/etape/3` — the composition, the compatibility status, the excluded list and the share controls.

It is a presentation layer. Builds, components, prices, totals, the budget ladder and the
compatibility status all come from `apps/api` through a same-origin proxy at
`app/v1/[...path]/route.ts`. Cross-step state lives in the URL. There is no authentication, no
database contact and no server-side data fetching from the app.

## The one command that proves the tree

```bash
cd apps/web
npm ci
npm run verify
```

`npm run verify` runs, in order: `tsc --noEmit`, the unit tests, the design-token gate, the
contract-drift gate, then the Playwright suite. It contacts no database and no live API — the
browser suite starts its own server with `API_BASE_URL=""` and answers every `/v1/**` call from
`e2e/api-mock.ts`.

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

An agent should read [AGENT_RULES.md](AGENT_RULES.md) first, then the document for the layer it is
changing.

## Hard limits

These are not negotiable inside this app. They come from the repository's root `AGENTS.md` and
from what the app is allowed to touch.

- **No API or contract change from here.** `apps/web` consumes `contract/openapi-1.12.0.json`. A
  change to the contract, to `apps/api`, or to `packages/**` is a separate change with its own
  review. The drift gate fails if the consumed contract and `lib/api/schema.d.ts` disagree.
- **No live `POST` without owner approval.** The browser suite and the unit tests never reach a
  live API. A live `POST /v1/recommendations` spends a shared rate-limit bucket (see
  [OPEN_POINTS.md](OPEN_POINTS.md)).
- **No database contact.** Nothing in this app reads or writes a database, and no gate here may.
- **Fixtures for states, not live responses.** Every failure state is proven from
  `test/fixtures/*.json`, never from a live answer.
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
