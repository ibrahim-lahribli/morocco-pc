# Database (`database/`)

Authoritative schema definition for morocco-pc, plus seeds, the migration apply ledger and layer
procedures. `database/migrations/*.sql` is the source of truth for structure; the generated mirror
is [`docs/SCHEMA_REFERENCE.md`](../docs/SCHEMA_REFERENCE.md) (never hand-edit it).

## Layout

| Path | Contents |
|---|---|
| `migrations/` | Sequential, immutable `NNN_*.sql` files (`001` … `023`) defining enums, Layers 1–4 tables, constraints, indexes and reconciliations |
| `seeds/` | DML-only, idempotent seed files (catalog, scoring models, corrections) |
| `migration-applies.jsonl` | Tracked, append-only audit line per shared apply (whitelisted fields, `db:<12 hex>` target digest) |
| `recipes/` | [`add-a-migration.md`](recipes/add-a-migration.md), [`add-a-seed.md`](recipes/add-a-seed.md), [`provision-the-api-role.md`](recipes/provision-the-api-role.md) |
| `AGENTS.md` | Non-negotiables, seed rules, commands and traps |

Generated state: [`docs/SCHEMA_REFERENCE.md`](../docs/SCHEMA_REFERENCE.md) and
[`docs/DATA_STATE.md`](../docs/DATA_STATE.md) (via `npm run gen:schema`). Historical migration-011
ledger: [`docs/archive/database/LAYER4_RECONCILIATION_PLAN.md`](../docs/archive/database/LAYER4_RECONCILIATION_PLAN.md).

## Schema layers

1. **Layer 1 — identity/hardware:** `product`, `product_variant`, spec tables (`cpu_spec`,
   `gpu_board_spec`, `motherboard_spec`, `ram_spec`, `ssd_spec`, `psu_spec`, `case_spec`,
   `cooler_spec`), lookups (socket, platform, memory type, chipset) and compatibility tables.
   NULL in any spec column means UNKNOWN, never permissive.
2. **Layer 2 — knowledge/assessment:** benchmarks, `component_assessment`, versioned
   `scoring_model` rows (`name`, `version`, `configuration`, `is_active`).
3. **Layer 3 — market:** `store`, `store_offer`, `price_history`, plus offer provenance
   fields added to `store_offer` by migration 017 (`listing_identifier`, `fetched_at`,
   `ingestion_record_id`) and to `price_history` (`ingestion_record_id`).
4. **Layer 4 — recommendations:** `recommendation_profile`, `recommendation_query`,
   `build_candidate`, `build_component`, `recommendation_result`, `build_rejection`,
   `recommendation_swap` (migration 023), plus pass facts (`budget_floor`, `engine_version`,
   `strategy_key`) and the migration 018 `build_component` snapshot columns (`offer_class`,
   `store_offer_id`).

Migrations 019–023 add pass facts, product identity/media, `catalog_version`, presets and
committed swaps. Always use the ledger runner; never reset, drop, truncate or restore the shared
database.

## Lifecycle and commands

```bash
node scripts/run-migrations.js --check                 # pending files (read-only)
node scripts/run-migrations.js --test-db               # apply pending tail to TEST branch
node scripts/run-migrations.js --dry-run               # preview pending, no writes
node scripts/run-migrations.js --restore-point=<id>    # shared apply (guarded; appends audit line)
node scripts/run-seeds.js --dry-run                    # statement counts only
node scripts/run-seeds.js --test-db --confirm-test-db  # TEST apply after destination attestation
npm run gen:schema                                     # regenerate schema reference + data state
npm run verify:docs -- --offline                       # migration contiguity + doc checks
```

- A shared `DATABASE_URL` apply needs `--restore-point` matching `^[A-Za-z0-9_-]{8,}$` and writes
  one line per file to `migration-applies.jsonl`; commit that line in the same change.
- `--test-db` routes through `@morocco-pc/database-guard` (`getWriteTestDbUrl()`) and needs
  `--confirm-test-db` as an operator attestation; hostname comparison is not proof of physical
  isolation.
- Seeds are never split on `;`; run the whole file with one `client.query`. A seed is never a
  schema change.
- The production API role is provisioned by [`recipes/provision-the-api-role.md`](recipes/provision-the-api-role.md);
  the API operations contract is [`apps/api/docs/OPERATIONS.md`](../apps/api/docs/OPERATIONS.md).
- Cross-layer index: [`docs/README.md`](../docs/README.md).
