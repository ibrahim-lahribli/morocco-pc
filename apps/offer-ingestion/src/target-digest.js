'use strict';

/**
 * The `db:<12 hex>` digest of one connection target, for the app's CLI and gates.
 *
 * WHY IT HAS TWO OWNERS AT ALL, stated rather than hidden: `scripts/lib/migrations.js`
 * owns the same derivation for the migration ledger's audit log, and the two must
 * produce the SAME string or a log line written by one cannot be checked by the
 * other. The helper was not moved into `packages/database-guard` with this batch
 * because that package's seven-export surface is an owner-approved interface
 * (packages/AGENTS.md), and widening it is its own contract change. Instead this
 * file keeps the app's runtime free of `scripts/` (the app must install and run
 * without the repository root), and `apps/offer-ingestion/test/target-digest.test.js`
 * proves the two derivations agree for every shape the suite names - so drift is a
 * failing test, not a silent fork.
 *
 * Input is the guard's own `normalizeTarget`, so the `-pooler` strip and the
 * database-name read are not re-implemented here.
 */

const crypto = require('node:crypto');

const { normalizeTarget } = require('@morocco-pc/database-guard');

/** 12 hex characters = 48 bits: distinct targets cannot collide in practice. */
const TARGET_DIGEST_LENGTH = 12;

/**
 * @param {string} connectionString a PostgreSQL connection string
 * @returns {string} `db:<12 hex>`, safe to print and to paste into notes
 * @throws {TypeError} when the string is missing or its target is unidentifiable
 */
function targetDigest(connectionString) {
  if (typeof connectionString !== 'string' || connectionString.trim() === '') {
    throw new TypeError('targetDigest requires a connection string');
  }
  let target;
  try {
    target = normalizeTarget(connectionString);
  } catch (_err) {
    throw new TypeError('targetDigest could not parse a connection target');
  }
  if (!target.host || !target.database) {
    throw new TypeError('targetDigest found no database in the connection target');
  }
  const digest = crypto.createHash('sha256').update(target.host + '/' + target.database).digest('hex');
  return 'db:' + digest.slice(0, TARGET_DIGEST_LENGTH);
}

module.exports = { TARGET_DIGEST_LENGTH, targetDigest };
