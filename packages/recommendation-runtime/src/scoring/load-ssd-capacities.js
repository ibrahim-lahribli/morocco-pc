'use strict';

/**
 * Decision 69 - SSD capacity loader for spending_rules build scoring.
 *
 * The filtering context does not load SSD specs (Engine 2D has no SSD
 * compatibility relationship). A model that declares `spending_rules` needs
 * `ssd_spec.capacity_gb` for SSD_BOOT, so this loader reads exactly that
 * column for the candidate product ids. It is loaded only for such a model;
 * earlier models never issue this query.
 *
 *   product id set -> ONE parameterized query over ssd_spec -> frozen map
 *
 * Database policy: parameterized SQL only ($1 = sorted id array); PostgreSQL
 * errors propagate unchanged; returned structures are deeply frozen and
 * caller-owned inputs are never mutated.
 */

'use strict';

const core = require('../core-entry');

const { CandidateSelectionError, ERROR_CODES } = core.candidates;

const SELECT_SSD_CAPACITIES_SQL = [
  'SELECT product_id, capacity_gb',
  'FROM ssd_spec',
  'WHERE product_id = ANY($1::uuid[])',
  'ORDER BY product_id ASC',
].join(' ');

function fail(code, field, message) {
  throw new CandidateSelectionError(code, message, field);
}

function validateDatabaseClient(db) {
  if (db === null || typeof db !== 'object' || typeof db.query !== 'function') {
    fail(ERROR_CODES.INVALID_INPUT, 'db', 'loadSsdCapacities requires a database client exposing query()');
  }
}

function validateProductIds(productIds) {
  if (productIds === undefined || productIds === null) {
    fail(ERROR_CODES.MISSING_REQUIRED_FIELD, 'product_ids', '"product_ids" is required');
  }
  if (!Array.isArray(productIds) || productIds.length === 0) {
    fail(ERROR_CODES.INVALID_FIELD_VALUE, 'product_ids', '"product_ids" must be a non-empty array of product id strings');
  }
  for (const id of productIds) {
    if (typeof id !== 'string' || id.length === 0) {
      fail(ERROR_CODES.INVALID_FIELD_VALUE, 'product_ids', '"product_ids" entries must be non-empty strings');
    }
  }
}

function normalizeCapacityRow(row) {
  if (row === null || typeof row !== 'object' || Array.isArray(row)) {
    fail(ERROR_CODES.INVALID_FIELD_VALUE, 'ssd_spec', 'SSD spec row must be an object');
  }
  const productId = row.product_id === null || row.product_id === undefined ? '' : String(row.product_id);
  if (productId.length === 0) {
    fail(ERROR_CODES.INVALID_FIELD_VALUE, 'ssd_spec.product_id', 'SSD spec row is missing "product_id"');
  }
  let capacity = null;
  if (row.capacity_gb !== null && row.capacity_gb !== undefined) {
    capacity = Number(row.capacity_gb);
    if (!Number.isFinite(capacity) || capacity <= 0) {
      fail(ERROR_CODES.INVALID_FIELD_VALUE, 'ssd_spec.capacity_gb', 'SSD capacity_gb must be a positive number or null');
    }
  }
  return { product_id: productId, capacity_gb: capacity };
}

function deepFreeze(value) {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const key of Object.keys(value)) deepFreeze(value[key]);
    Object.freeze(value);
  }
  return value;
}

/**
 * Load ssd_spec.capacity_gb for the requested product ids.
 *
 * @param {string[]} productIds non-empty product id strings
 * @param {object} db pg-compatible client exposing db.query(sql, params)
 * @returns {Promise<object>} frozen { capacities: { [product_id]: capacity_gb } }
 */
async function loadSsdCapacities(productIds, db) {
  validateProductIds(productIds);
  validateDatabaseClient(db);

  const uniqueIds = [...new Set(productIds)].sort();
  const result = await db.query(SELECT_SSD_CAPACITIES_SQL, [uniqueIds]);
  const rows = result && Array.isArray(result.rows) ? result.rows : [];

  const grouped = {};
  for (const row of rows) {
    const normalized = normalizeCapacityRow(row);
    grouped[normalized.product_id] = normalized.capacity_gb;
  }
  const capacities = {};
  for (const productId of Object.keys(grouped).sort()) {
    capacities[productId] = grouped[productId];
  }
  return deepFreeze({ capacities });
}

module.exports = { loadSsdCapacities, SELECT_SSD_CAPACITIES_SQL };
