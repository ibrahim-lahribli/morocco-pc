# AGENTS.md — web frontend

Scope: `apps/web/**`. This app has its own manifest, lockfile and `.github/workflows/web.yml`.
Read [`docs/AGENT_RULES.md`](docs/AGENT_RULES.md) first, then [`docs/README.md`](docs/README.md)
for the reading order and verification baseline. The app consumes the contract and never reaches a
database or a live API in its tests.

## Do not read in full

- `lib/api/schema.d.ts` (1851 lines) is generated from `contract/openapi-1.14.0.json`: search for
  the type you need; never hand-edit it; regenerate with `npm run gen:api-types`.
- `package-lock.json` (2275 lines), manifests, `test/fixtures/*.json` and golden fixtures: search
  only. Never hand-edit generated files.
- `docs/REDESIGN_REPORT.md` is a historical record; read it only when the task needs history.
  `docs/evidence/` images are evidence, not reading material.
- Read only the section for the changed route or rule in the larger app documents
  (`docs/SEO_GEO.md`, `docs/ARCHITECTURE.md`, `docs/OPEN_POINTS.md`,
  `docs/STATES_AND_ERRORS.md`), and search `e2e/step3.spec.ts` for the matching spec.
- Shared cross-layer, historical and generated files (with line counts and ownership) are
  inventoried in root `AGENTS.md` §2. Start with `docs/DECISION_INDEX.md`, then read only the
  needed decision in `docs/RECOMMENDATION_ENGINE_DECISIONS.md` (6435); search
  `DEVELOPMENT_NOTES.md` by topic; search only generated `docs/SCHEMA_REFERENCE.md` (982) and
  `docs/openapi.json` (10820), root lockfiles and manifests; use `docs/archive/` only when the
  task needs history.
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
