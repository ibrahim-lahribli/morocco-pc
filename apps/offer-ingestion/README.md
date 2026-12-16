# apps/offer-ingestion

Operator-supplied listings become Layer 3 rows (`store`, `store_offer`,
`price_history`, `ingestion_record`), and three read-only gates answer whether the
catalog behind them is fresh, provenanced and covered.

RFC §12.3 PR B moved the CLI and the gates here from `scripts/`. The eight
ingestion modules and their five suites moved here in PR A.

## Layout

| Path | What lives there |
|---|---|
| `src/` | the eight ingestion modules and their five suites (PR A, byte-identical) |
| `src/ingest-args.js` | CLI argument parsing, target resolution and the shared-commit guard (pure) |
| `src/target-digest.js` | the `db:<12 hex>` digest of one connection target, for the reports |
| `bin/ingest-offers.js` | the CLI (`--dry-run` is the default) |
| `gates/check-offer-freshness.js` | read-only: is any non-seed offer inside the 30-day window? |
| `gates/check-offer-provenance.js` | read-only: does each price have a retailer behind it? |
| `gates/check-offer-coverage.js` | read-only: does each build role have eligible VERIFIED offers? |
| `gates/offer-*.js` | the pure classification and verdict logic each gate prints |
| `test/` | the CLI and gate suites that left `scripts/lib/` in PR B |
| `AGENTS.md` | working rules, commands and traps |
| `docs/PIPELINE_DESIGN.md` | design record for the ingestion pipeline (F8 / OG-06) |
| `docs/recipes/import-offers.md` | operator recipe for importing and refreshing offers |

## Safety rules (unchanged by the move)

- **A write needs an approval.** `--commit` against the shared `DATABASE_URL`
  needs `--confirm-shared`. A named release target (`--target-env=NAME`) needs
  `--restore-point=ID`, and must prove a different `db:<12 hex>` digest from the
  shared database. `--test-db` uses the branch guard in
  `packages/database-guard`.
- **Tenant the target through a variable NAME.** A URL on the command line
  carries a password. `--target-env` and `--target=env:NAME` take names only.
- **The gates never write.** They are SELECT-only, so they do not carry a write
  guard; they still never print a host or a credential, only the digest.
- **A seed catalog is INCONCLUSIVE, never PASS.** Provenance and freshness both
  refuse to certify a catalog that has never been refreshed, and the wording
  says so.
- **Coverage is not in CI by owner choice (R-30).** A seed-only catalog would
  report INCONCLUSIVE on every push.

## Commands

```bash
cd apps/offer-ingestion && npm ci

# dry-run (default): validate a file, write nothing
node bin/ingest-offers.js --adapter=manual --file=<path> --test-db

# commit to the TEST branch
node bin/ingest-offers.js --adapter=manual --file=<path> --commit --test-db

# the three gates, same target form
node gates/check-offer-provenance.js --target=env:DATABASE_URL
node gates/check-offer-freshness.js --target=env:DATABASE_URL --fail-days=14
node gates/check-offer-coverage.js --target=env:DATABASE_URL

# the app's own suites (DB-free)
npm test
```

`--fail-days=14` is the equals form on purpose; `--fail-days 14` is a usage
error (exit 2). The release procedure that uses these commands is
`docs/RECIPES/release-in-two-stages.md`; the operator recipe is
[`docs/recipes/import-offers.md`](docs/recipes/import-offers.md). The system documentation index is
[`docs/README.md`](../../docs/README.md).

## Dependency boundary

`src/` and `gates/` require `@morocco-pc/database-guard`, `pg` and `dotenv` and
nothing else. `lint:boundaries` forbids any path under `recommendation-core` or
`recommendation-runtime`, and `test/import-boundary.test.js` pins it from
inside the package.

`src/target-digest.js` deliberately repeats the digest derivation that
`scripts/lib/migrations.js` owns for the migration ledger, because the app must
run without the repository root and the guard's seven-export surface is an
owner-approved interface. The two are pinned equal by
`test/target-digest.test.js`; drift fails a test rather than splitting a format.
