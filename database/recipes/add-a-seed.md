# Recipe: add a seed

Seeds are DML-only and **idempotent** (`COALESCE`-based updates; re-running is safe).

1. `git status` first. Decide the filename: next `NNN_name.sql` in `database/seeds/`.
2. Write the seed (CRLF). Rules from precedent (seeds 002/003):
   - cite source URLs in header comments (provenance currently lives in comments — U12);
   - never invent data: real research only, NULL with a stated reason when unknown (D4/D5 style);
   - `COALESCE` existing values; `INSERT ... ON CONFLICT DO UPDATE` where a key exists;
   - note forward-looking data explicitly ("seeded but NOT consumed by any engine code").
3. **Trigger check:** if the seed touches cooler/RAM/case/motherboard rows, Decision 26's
   binding trigger applies. All four rules are enforced (Decision 45): run
   `node scripts/check-deferred-rules.js` (OG-09…12) BEFORE merging; a non-zero count is a live
   data defect, not a deferral.
4. Dry-run first: `node scripts/run-seeds.js --dry-run` (note: statement counting uses a
   naive `split(';')` — a semicolon in a comment inflates the count; harmless).
5. Apply to TEST first: `node scripts/run-seeds.js --test-db --confirm-test-db`; seeds must never be
   destructive. A shared `DATABASE_URL` apply needs the owner's approval and a recorded restore
   point: `node scripts/run-seeds.js --restore-point=<id>` (or `--confirm-shared` after the owner
   approves). The runner refuses a plain `npm run seed` against `DATABASE_URL`.

Verify:

```bash
node scripts/run-seeds.js --dry-run
node scripts/run-seeds.js --test-db --confirm-test-db   # TEST branch; re-run to prove idempotency
node scripts/run-seeds.js --restore-point=<id>          # shared, only after owner approval
npm run gen:schema      # DATA_STATE.md now reflects the new rows
npm run test:unit
```
