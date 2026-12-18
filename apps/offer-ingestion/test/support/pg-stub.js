'use strict';

/**
 * apps/offer-ingestion/test/support/pg-stub.js - a preload that records the
 * connection string the freshness gate selects, without opening a connection.
 *
 * Loaded with `node -r test/support/pg-stub.js gates/check-offer-freshness.js`.
 * It replaces `require('pg')` for the child only and writes one JSON array of
 * constructor options to `PG_STUB_RECORD` on exit. `query()` returns no rows by
 * default, so the gate reaches its INCONCLUSIVE verdict and never touches a
 * database. `PG_STUB_OFFERS` / `PG_STUB_HISTORY` may carry JSON row arrays to
 * drive the other verdicts (PASS, FAIL) through the same pure, DB-free path.
 */

const fs = require('node:fs');
const Module = require('node:module');

const recordPath = process.env.PG_STUB_RECORD;
const calls = [];

function flush() {
  if (!recordPath) return;
  fs.writeFileSync(recordPath, JSON.stringify(calls));
}

const offers = process.env.PG_STUB_OFFERS ? JSON.parse(process.env.PG_STUB_OFFERS) : [];
const history = process.env.PG_STUB_HISTORY ? JSON.parse(process.env.PG_STUB_HISTORY) : [];

class Client {
  constructor(options) {
    this.options = options;
    calls.push(options);
    flush();
  }

  async connect() {}

  async query(sql) {
    if (typeof sql === 'string' && sql.includes('FROM store_offer')) return { rows: offers };
    if (typeof sql === 'string' && sql.includes('FROM price_history')) return { rows: history };
    return { rows: [] };
  }

  async end() {}
}

const originalLoad = Module._load;
Module._load = function load(request, parent, isMain) {
  if (request === 'pg') return { Client };
  return originalLoad.call(this, request, parent, isMain);
};

process.on('exit', flush);
