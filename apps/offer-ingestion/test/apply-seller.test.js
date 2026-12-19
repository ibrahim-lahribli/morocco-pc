'use strict';

/**
 * apps/offer-ingestion/test/apply-seller.test.js - C-03:
 * `store_offer.seller_name` is the listing's stated seller or NULL, never the
 * store name. Every assertion here reads the SQL the apply layer ACTUALLY issued
 * and maps the recorded parameters back to their column by parsing that SQL, so
 * a claim about `seller_name` is evidence rather than a restated assumption.
 * The classification half then feeds those recorded values to the shared VERIFIED
 * definition, which is the consequence the fix exists to produce.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');

const { applyPlan } = require('../src/apply');
const { buildPlan } = require('../src/plan');
const { validateListings } = require('../src/listings');
const {
  PROVENANCE_CLASSES,
  classifyOffer,
  isOfferVerified,
} = require('../gates/offer-verified');

const NOW = new Date('2026-10-06T12:00:00Z');
const STORE = 'Seed UltraPC';
const STORE_HOST = 'https://www.ultrapc.ma/';
const KEY_SEP = String.fromCharCode(0); // plan.js offerKey separator

const CATALOG = [
  { product_id: 'p1', product_variant_id: 'v1', sku: 'SEED-R5-7500F', mpn: null, name: 'Seed Ryzen 5 7500F' },
];

function offerKey(storeId, listingIdentifier) {
  return String(storeId) + KEY_SEP + String(listingIdentifier);
}

function context(existingByKey) {
  return {
    storesByName: new Map([[STORE, 'store-1']]),
    catalog: CATALOG,
    existingByKey: existingByKey || new Map(),
  };
}

/** Rows through the real validator, so the test uses the normalized contract. */
function listings(overrides) {
  const row = Object.assign({
    source: 'manual',
    store_name: STORE,
    listing_identifier: 'L-1',
    product_url: 'https://www.ultrapc.ma/p/L1',
    raw_price: '1299',
    currency: 'MAD',
    availability: 'IN_STOCK',
    observed_at: '2026-10-01T00:00:00Z',
    title: 'Seed Ryzen 5 7500F',
    sku: 'SEED-R5-7500F',
    __line: 2,
  }, overrides || {});
  const { valid, invalid } = validateListings([row], { now: NOW, knownStores: new Set([STORE]) });
  assert.equal(invalid.length, 0, 'the fixture row must validate');
  return valid;
}

/** A db that records every statement instead of executing it. */
function recordingDb(offerId) {
  const calls = [];
  return {
    calls,
    async query(sql, params) {
      calls.push({ sql, params });
      if (/^\s*INSERT INTO store_offer/i.test(sql)) return { rows: [{ id: offerId }] };
      return { rows: [] };
    },
  };
}

/** Map a recorded statement's parameters back to the columns they were bound to. */
function writtenColumns(call) {
  const insert = call.sql.match(/INSERT INTO \w+\s*\(([^)]*)\)\s*VALUES\s*\(([^)]*)\)/i);
  if (insert) {
    const columns = insert[1].split(',').map((c) => c.trim());
    const values = insert[2].split(',').map((c) => c.trim());
    const row = {};
    columns.forEach((column, i) => {
      const bind = values[i] && values[i].match(/^\$(\d+)$/);
      if (bind) row[column] = call.params[Number(bind[1]) - 1];
    });
    return row;
  }
  const update = call.sql.match(/UPDATE \w+\s+SET ([\s\S]*?)\s+WHERE/i);
  if (update) {
    const row = {};
    for (const bind of update[1].matchAll(/(\w+)\s*=\s*\$(\d+)/g)) {
      row[bind[1]] = call.params[Number(bind[2]) - 1];
    }
    return row;
  }
  throw new Error('unrecognised statement: ' + call.sql);
}

function statementFor(calls, pattern) {
  return calls.find((call) => pattern.test(call.sql)) || null;
}

function offerRowFrom(columns, id) {
  // The row as it stands in the database after the statement: what the statement
  // wrote, plus the stored columns it did not touch but the gate reads.
  return Object.assign({ id, store_website_url: STORE_HOST, listing_identifier: 'L-1' }, columns);
}

test('an explicit seller is written to seller_name and the store name is never written there', async () => {
  const plan = buildPlan(listings({ seller: 'TechShop' }), context());
  assert.equal(plan.newOffers.length, 1);
  const db = recordingDb('offer-1');
  await applyPlan(db, plan, { ingestionRecordId: 'ing-1', sourceIdentifier: 'file.csv' });

  const insert = statementFor(db.calls, /INSERT INTO store_offer/i);
  assert.ok(insert, 'a new offer must issue an INSERT');
  const written = writtenColumns(insert);
  assert.equal(written.seller_name, 'TechShop');
  assert.notEqual(written.seller_name, STORE);
  assert.equal(insert.params.includes(STORE), false, 'the store name is a name, not a store id');

  const offer = offerRowFrom(written, 'offer-1');
  assert.equal(classifyOffer(offer, { asOf: NOW }), PROVENANCE_CLASSES.VERIFIED);
  assert.equal(isOfferVerified(offer, [], { asOf: NOW }), true);
});

test('a listing with no seller inserts NULL and the offer can never be VERIFIED', async () => {
  const plan = buildPlan(listings(), context());
  assert.equal(plan.newOffers.length, 1);
  const db = recordingDb('offer-2');
  await applyPlan(db, plan, { ingestionRecordId: 'ing-1', sourceIdentifier: 'file.csv' });

  const insert = statementFor(db.calls, /INSERT INTO store_offer/i);
  const written = writtenColumns(insert);
  assert.equal(written.seller_name, null);

  const offer = offerRowFrom(written, 'offer-2');
  assert.equal(classifyOffer(offer, { asOf: NOW }), PROVENANCE_CLASSES.MISSING_SELLER_NAME);
  assert.equal(isOfferVerified(offer, [], { asOf: NOW }), false);
});

test('a re-import that omits the seller clears a previously fabricated seller_name to NULL', async () => {
  const existing = new Map([[offerKey('store-1', 'L-1'), {
    id: 'offer-3',
    price: 1299,
    availability: 'IN_STOCK',
    seller_name: STORE,
    product_id: 'p1',
    product_variant_id: 'v1',
  }]]);
  const plan = buildPlan(listings(), context(existing));
  assert.equal(plan.changed.length, 1, 'a stale seller is a change');
  assert.deepEqual(plan.changed[0].promotion.changedFields, ['seller']);

  const db = recordingDb('offer-3');
  await applyPlan(db, plan, { ingestionRecordId: 'ing-2', sourceIdentifier: 'file.csv' });
  const update = statementFor(db.calls, /UPDATE store_offer/i);
  assert.ok(update, 'a changed offer must issue an UPDATE');
  assert.equal(writtenColumns(update).seller_name, null);
  assert.equal(
    statementFor(db.calls, /INSERT INTO price_history/i),
    null,
    'a seller-only correction observes no price, so it appends no history row'
  );
  const cleared = offerRowFrom(writtenColumns(update), 'offer-3');
  assert.equal(classifyOffer(cleared, { asOf: NOW }), PROVENANCE_CLASSES.MISSING_SELLER_NAME);
  assert.equal(isOfferVerified(cleared, [], { asOf: NOW }), false);
});

test('a seller-only change updates the seller and appends no price_history row', async () => {
  const existing = new Map([[offerKey('store-1', 'L-1'), {
    id: 'offer-4',
    price: 1299,
    availability: 'IN_STOCK',
    seller_name: 'Other Shop',
    product_id: 'p1',
    product_variant_id: 'v1',
  }]]);
  const plan = buildPlan(listings({ seller: 'TechShop' }), context(existing));
  assert.equal(plan.changed.length, 1);

  const db = recordingDb('offer-4');
  await applyPlan(db, plan, { ingestionRecordId: 'ing-2', sourceIdentifier: 'file.csv' });
  const update = statementFor(db.calls, /UPDATE store_offer/i);
  assert.equal(writtenColumns(update).seller_name, 'TechShop');
  assert.equal(statementFor(db.calls, /INSERT INTO price_history/i), null);

  const offer = offerRowFrom(writtenColumns(update), 'offer-4');
  assert.equal(isOfferVerified(offer, [], { asOf: NOW }), true);
});

test('control: a price move still appends exactly one price_history row', async () => {
  const existing = new Map([[offerKey('store-1', 'L-1'), {
    id: 'offer-5',
    price: 1299,
    availability: 'IN_STOCK',
    seller_name: null,
    product_id: 'p1',
    product_variant_id: 'v1',
  }]]);
  const plan = buildPlan(listings({ seller: 'TechShop', raw_price: '1399', price: 1399 }), context(existing));
  assert.equal(plan.changed.length, 1);

  const db = recordingDb('offer-5');
  await applyPlan(db, plan, { ingestionRecordId: 'ing-3', sourceIdentifier: 'file.csv' });
  const history = db.calls.filter((call) => /INSERT INTO price_history/i.test(call.sql));
  assert.equal(history.length, 1);
  assert.deepEqual(writtenColumns(history[0]).price, 1399);
});
