# AGENTS.md — web frontend

Scope: `apps/web/**`. This app has its own manifest, lockfile and `.github/workflows/web.yml`.
Agent reading order: this file, then [`docs/AGENT_RULES.md`](docs/AGENT_RULES.md), then
[`docs/README.md`](docs/README.md) for the verification baseline and document index. The app
consumes the contract and never reaches a database or a live API in its tests.

## Do not read in full

- `lib/api/schema.d.ts` is generated from `contract/openapi-1.14.0.json`: search for the type you
  need; never hand-edit it; regenerate with `npm run gen:api-types`.
- `package-lock.json` is generated: search only, never hand-edit. `test/fixtures/*.json` are
  maintained test inputs: read the fixture and its consuming test; change them together.
- `docs/REDESIGN_REPORT.md` is a historical record; read it only when the task needs history.
  `docs/evidence/` images are evidence, not reading material.
- Read only the section for the changed route or rule in the larger app documents
  (`docs/SEO_GEO.md`, `docs/ARCHITECTURE.md`, `docs/OPEN_POINTS.md`,
  `docs/STATES_AND_ERRORS.md`), and search `e2e/step3.spec.ts` for the matching spec.
- Shared cross-layer long or generated documents: follow the reading rules in root `AGENTS.md` §2.
- If the task changes a file, read every affected section.

## Tests to run

Run from `apps/web/`:

- Any app change: `npm run typecheck`, `npm run test:unit`, `npm run check:tokens`.
- API type changes (`lib/api/schema.d.ts`, `lib/api/paths.ts`, `scripts/check-api-types.mjs`,
  contract drift): also `npm run check:api-types`.
- UI behavior changes: also `npm run build` and the relevant Playwright tests
  (`npx playwright test e2e/<file>.spec.ts`; or the full `npx playwright test` / `npm run verify`).
- Docs only (`apps/web/docs/**`, README or AGENTS files): run from the repository root:
  `npm run verify:docs -- --offline`, `npm run check:doc-links` and
  `node scripts/gen-decision-index.js --check`. The web workflow still runs on `apps/web/**`.
