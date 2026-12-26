# AGENTS.md — offer ingestion

Scope: `apps/offer-ingestion/**` — the eight modules and their five suites (RFC §12.3 PR A moved them
there byte-identically) plus, since PR B, the CLI (`bin/ingest-offers.js`), the three gates
(`gates/`) and the suites that used to live in `scripts/lib/`. Nothing offer-ingestion remains under
`scripts/`, and no script may reach into the app (`.dependency-cruiser.js`). The design is
`docs/PIPELINE_DESIGN.md` (F8 / OG-06); start with `README.md`, and see the cross-layer index at `docs/README.md`.

## Non-negotiables

- **Never invent, infer or "fix" a price.** An unverified observation stays unverified; the offer
  class records it, and no seed price becomes VERIFIED by re-stamping.
- **An offer is VERIFIED only with all of**: an ingestion record, a listing identifier, an http(s)
  `product_url` whose host belongs to its own store, a `seller_name`, and a non-future `fetched_at`.
  Anything less is not provenance.
- **Identity matching is strict.** Product-keyed offers require `product_variant_id IS NULL`;
  variant-keyed candidates require an exact variant match. No cross-variant fallback.
- **Invalid rows are reported, never dropped or silently corrected.** A refusal is a finding.
- **Freshness is a gate, not an opinion.** Offers age out of the Decision 7 window; a beta on seed data
  fails loud rather than re-stamping to stay green.

## Do not read in full

- This layer has no file over 500 lines. Read only the section for your adapter or gate in
  `docs/PIPELINE_DESIGN.md` (408 lines) and `docs/recipes/import-offers.md` (270 lines); search the
  app source and tests for the module or test name. Generated lockfile: `package-lock.json` (192
  lines); search only, never hand-edit.
- Shared cross-layer, historical and generated files (with line counts and ownership) are
  inventoried in root `AGENTS.md` §2. Start with `docs/DECISION_INDEX.md`, then read only the
  needed decision in `docs/RECOMMENDATION_ENGINE_DECISIONS.md` (6435); search
  `DEVELOPMENT_NOTES.md` by topic; search `docs/SCHEMA_REFERENCE.md`, `docs/openapi.json`,
  lockfiles, manifests and golden fixtures only; never hand-edit generated files; use
  `docs/archive/` only when the task needs history.
- If the task changes a file, read every affected section.

## Tests to run

- `apps/offer-ingestion/**`: `npm run test:ingestion` (or `cd apps/offer-ingestion && npm test`).
- Workflow or manifest wiring changes: also `node --test scripts/lib/ci-workflow.test.js`.
- Docs only: `npm run verify:docs -- --offline`, `npm run check:doc-links`,
  `node scripts/gen-decision-index.js --check`.

## Commands

```bash
node apps/offer-ingestion/gates/check-offer-provenance.js --target=env:DATABASE_URL   # read-only: does each price have a retailer behind it?
node apps/offer-ingestion/gates/check-offer-freshness.js --fail-days=14   # equals form is mandatory
node apps/offer-ingestion/bin/ingest-offers.js --dry-run                  # validate an import file without writing
```

`check-offer-provenance.js` answers **INCONCLUSIVE** (exit 0) when no non-seed offer exists — never
PASS over a seed catalogue. `check-offer-freshness.js` is likewise INCONCLUSIVE on seeds. Both run
nightly in `recurring-gates`.

## Recipe

`docs/recipes/import-offers.md` — adapter interface, file format, validation, matching, curated identity,
and the refresh procedure. Read it before writing an importer or refreshing the catalog.
