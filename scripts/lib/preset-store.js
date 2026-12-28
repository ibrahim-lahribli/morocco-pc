'use strict';

/**
 * scripts/lib/preset-store.js - the preset-row write SQL owned by the preset
 * generator CLI (R-46).
 *
 * The API only READS `recommendation_preset` (the `/v1/presets` route); the
 * generator in `scripts/generate-presets.js` and its DB suite are the only
 * writers. These statements moved out of `apps/api/src/repository.js` so the
 * API repository holds API SQL only and the CLI owns its preset writes.
 *
 * Like `pass-rows.js`, every function takes a pg-compatible client or pool and
 * opens nothing: the caller keeps ownership of the connection and of the
 * surrounding transaction.
 */

/**
 * The exact key's pass, or nothing - the generator's SKIP (idempotency layer 1).
 */
const FIND_PRESET_QUERY_ID_SQL = [
  'SELECT query_id',
  'FROM recommendation_preset',
  'WHERE use_case = $1',
  '  AND currency = $2',
  '  AND catalog_version = $3',
  '  AND budget_amount = $4',
].join(' ');

/**
 * How many builds a committed pass actually carries.
 *
 * R-26: a pass can COMMIT and still hold no `build_candidate` rows - every
 * assembled build was rejected - and the preset generator used to record that
 * key, so `/v1/presets` advertised a page answering `builds: []`.
 */
const COUNT_BUILD_CANDIDATES_SQL = [
  'SELECT count(*)::int AS build_count',
  'FROM build_candidate',
  'WHERE recommendation_query_id = $1',
].join(' ');

/**
 * Record the pointer, replacing an existing one (Decision 31's replace-idempotent
 * convention): the four-part key is the PRIMARY KEY, so a duplicate row is
 * unrepresentable and a re-run converges on ONE row whose pointer MOVES to the
 * new pass instead of raising 23505. `generated_at` is the row's creation time
 * (migration 022's column comment) and is deliberately not touched.
 */
const UPSERT_PRESET_SQL = [
  'INSERT INTO recommendation_preset (use_case, currency, catalog_version, budget_amount, query_id)',
  'VALUES ($1, $2, $3, $4, $5)',
  'ON CONFLICT (use_case, currency, catalog_version, budget_amount)',
  'DO UPDATE SET query_id = EXCLUDED.query_id',
  'RETURNING query_id',
].join(' ');

/**
 * Remove the preset rows of a scope and return the passes they pointed at, so
 * the caller can delete those too (the preset rows would cascade from the
 * query, but the caller owns the pass cleanup and reports it). Every scope
 * field is OPTIONAL: a null parameter widens the scope instead of filtering,
 * which is what lets
 * `generate-presets.js --cleanup-every-preset-across-all-catalog-versions` mean
 * "every preset" or "one catalog version" with one statement.
 */
const DELETE_PRESETS_SQL = [
  'DELETE FROM recommendation_preset',
  'WHERE ($1::text IS NULL OR use_case = $1)',
  '  AND ($2::text IS NULL OR currency = $2)',
  '  AND ($3::text IS NULL OR catalog_version = $3)',
  'RETURNING query_id',
].join(' ');

/**
 * Remove specific preset rows, named by the passes they point at.
 *
 * This is the DELETE a test's cleanup must use. `DELETE_PRESETS_SQL` above is
 * keyed by SCOPE, and a scope is not ownership: every sibling budget at the same
 * catalog version shares it, so a cleanup that deletes by scope destroys rows the
 * run never wrote. Naming the ids is the difference between "undo my writes" and
 * "delete this shelf".
 */
const DELETE_PRESET_BY_QUERY_ID_SQL = [
  'DELETE FROM recommendation_preset',
  'WHERE query_id = ANY($1::uuid[])',
  'RETURNING query_id',
].join(' ');

/**
 * Prune a family (use case, currency, budget) down to ONE catalog version
 * (Decision 48's retention policy): the rows of every other version go, and the
 * passes they pointed at are returned so the caller can remove those as well.
 * Plain `<>` because `catalog_version` is NOT NULL here (migration 022) - a
 * preset with no version is unrepresentable.
 */
const DELETE_SUPERSEDED_PRESETS_SQL = [
  'DELETE FROM recommendation_preset',
  'WHERE use_case = $1',
  '  AND currency = $2',
  '  AND budget_amount = $3',
  '  AND catalog_version <> $4',
  'RETURNING query_id',
].join(' ');

/**
 * The exact key's pass id, or null - the SKIP that makes a second generator run
 * write nothing. Exact on all four key parts; a partial match is no match.
 *
 * @param {object} db pool or client exposing query(sql, params)
 * @param {object} key { useCase, currency, catalogVersion, budgetAmount }
 * @returns {Promise<string|null>} the recorded pass id
 */
async function findPresetQueryId(db, key) {
  const result = await db.query(FIND_PRESET_QUERY_ID_SQL, [
    key.useCase,
    key.currency,
    key.catalogVersion,
    key.budgetAmount,
  ]);
  const rows = result && Array.isArray(result.rows) ? result.rows : [];
  return rows.length === 0 ? null : rows[0].query_id;
}

/**
 * Record (or MOVE) the key's pointer. Replace-idempotent: one row per key,
 * pointing at the pass just written.
 *
 * @param {object} client a single dedicated connection
 * @param {object} key { useCase, currency, catalogVersion, budgetAmount, queryId }
 * @returns {Promise<{queryId: string}>} the pointer the row holds after the write
 */
async function upsertPreset(client, key) {
  const result = await client.query(UPSERT_PRESET_SQL, [
    key.useCase,
    key.currency,
    key.catalogVersion,
    key.budgetAmount,
    key.queryId,
  ]);
  return { queryId: result.rows[0].query_id };
}

/**
 * Delete the preset rows of a scope - every field optional - and return the pass
 * ids they pointed at. Pass cleanup (FK order, profiles) belongs to the caller.
 *
 * @param {object} client a single dedicated connection
 * @param {object} [scope] { useCase?, currency?, catalogVersion? }; empty means
 *        every preset row
 * @returns {Promise<string[]>} the deleted rows' query ids
 */
async function deletePresets(client, scope) {
  const s = scope || {};
  const result = await client.query(DELETE_PRESETS_SQL, [
    s.useCase === undefined ? null : s.useCase,
    s.currency === undefined ? null : s.currency,
    s.catalogVersion === undefined ? null : s.catalogVersion,
  ]);
  return result.rows.map((row) => row.query_id);
}

/**
 * Delete the preset rows pointing at these passes, and only those.
 *
 * @param {object} client a single dedicated connection
 * @param {string[]} queryIds the passes whose preset rows go
 * @returns {Promise<string[]>} the deleted rows' query ids
 */
async function deletePresetByQueryId(client, queryIds) {
  if (!Array.isArray(queryIds) || queryIds.length === 0) return [];
  const result = await client.query(DELETE_PRESET_BY_QUERY_ID_SQL, [queryIds]);
  return result.rows.map((row) => row.query_id);
}

/**
 * Prune the family's superseded rows (every catalog version but the key's own)
 * and return their pass ids so the caller can delete the passes too.
 *
 * @param {object} client a single dedicated connection
 * @param {object} key { useCase, currency, catalogVersion, budgetAmount }
 * @returns {Promise<string[]>} the pruned rows' query ids
 */
async function deleteSupersededPresets(client, key) {
  const result = await client.query(DELETE_SUPERSEDED_PRESETS_SQL, [
    key.useCase,
    key.currency,
    key.budgetAmount,
    key.catalogVersion,
  ]);
  return result.rows.map((row) => row.query_id);
}

/**
 * How many builds a committed pass carries (R-26).
 *
 * A pass that assembled nothing still commits its query row and pass facts; the
 * count is what separates "the catalogue cannot build at this budget" from
 * "there is a page to serve". Returns 0 rather than null, so a caller cannot
 * read an unexpected shape as unknown.
 *
 * @param {object} db pool or client exposing query(sql, params)
 * @param {string} queryId the pass
 * @returns {Promise<number>} the number of build_candidate rows
 */
async function countBuildCandidates(db, queryId) {
  const result = await db.query(COUNT_BUILD_CANDIDATES_SQL, [queryId]);
  const row = result && Array.isArray(result.rows) ? result.rows[0] : null;
  return row && typeof row.build_count === 'number' ? row.build_count : 0;
}

module.exports = {
  FIND_PRESET_QUERY_ID_SQL,
  COUNT_BUILD_CANDIDATES_SQL,
  UPSERT_PRESET_SQL,
  DELETE_PRESETS_SQL,
  DELETE_PRESET_BY_QUERY_ID_SQL,
  DELETE_SUPERSEDED_PRESETS_SQL,
  findPresetQueryId,
  upsertPreset,
  deletePresets,
  deletePresetByQueryId,
  deleteSupersededPresets,
  countBuildCandidates,
};
