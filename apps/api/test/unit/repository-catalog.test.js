'use strict';

/**
 * apps/api/test/unit/repository-catalog.test.js - the product-detail read path.
 *
 * v1.11 changed HOW the detail is read, not WHAT it serves. Two properties are
 * load-bearing and each has its own test:
 *
 *   1. The offers read and the spec read depend only on the identity row, so
 *      they run TOGETHER. The fake `db.query` never resolves on its own: the
 *      test proves both statements are issued before either is answered, which
 *      a sequential implementation cannot do.
 *   2. The served bytes for the OLD fields are unchanged. The golden string
 *      below was captured from the presenter BEFORE this change; the test strips
 *      the three new optional keys and compares the exact JSON text. A field
 *      that moved, or a value that changed, fails.
 */

const test = require('node:test');
const assert = require('node:assert/strict');

const { readCatalogProduct } = require('../../src/repository');
const { presentCatalogProduct } = require('../../src/routes/catalog');

/** Captured before the v1.11 edit, from the old three-query read + presenter. */
const GOLDEN_DETAIL = '{"slug":"amd-ryzen-5-5600","display_name":"AMD Ryzen 5 5600","category":"CPU","specs":{"socket":"AM4","tdp_watts":65},"offers":[{"price":899,"currency":"MAD","offer_class":"SEED_UNVERIFIED"},{"price":949.5,"currency":"MAD","offer_class":"VERIFIED"}],"price_status":"indicative","disclaimer":"Prix indicatifs, non actualisés."}';

function tick() {
  return new Promise((resolve) => setImmediate(resolve));
}

test('the offers and spec reads are both in flight before either answers', async () => {
  const pending = [];
  const db = {
    query(sql, params) {
      let resolve;
      const promise = new Promise((done) => { resolve = done; });
      pending.push({ sql, params, resolve });
      return promise;
    },
  };

  const reading = readCatalogProduct(db, { slug: 'rtx-4060-8gb', currency: 'MAD' });
  await tick();
  assert.equal(pending.length, 1, 'the identity statement goes first - it is the only key');

  pending[0].resolve({
    rows: [{ id: 'p-gpu', slug: 'rtx-4060-8gb', display_name: 'RTX 4060 8GB', category: 'GPU', image_url: null }],
  });
  await tick();

  // The proof: two statements are pending at the same time. The old code
  // waited for the offers row before it even built the spec params.
  assert.equal(pending.length, 3, 'offers and spec are both issued without waiting for each other');
  assert.match(pending[1].sql, /FROM store_offer o/);
  assert.match(pending[1].sql, /s\.name AS store_name/, 'the offer read joins the store name');
  assert.deepEqual(pending[1].params, ['p-gpu', 'MAD']);
  assert.match(pending[2].sql, /FROM gpu_board_spec s/);
  assert.deepEqual(
    pending[2].params,
    ['p-gpu', 'MAD'],
    'the GPU spec statement is self-sufficient: it takes the currency, not the offers result'
  );

  pending[1].resolve({
    rows: [{
      id: 'o-1',
      product_variant_id: 'v-1',
      price: '3200.00',
      currency: 'MAD',
      ingestion_record_id: null,
      product_url: null,
      seller_name: null,
      store_name: null,
    }],
  });
  pending[2].resolve({ rows: [{ specs: { tdp_watts: 115 } }] });

  const snapshot = await reading;
  assert.equal(snapshot.found, true);
  assert.equal(snapshot.offers.length, 1);
  assert.deepEqual(snapshot.offers[0].store_name, null);
  assert.deepEqual(snapshot.specs, { tdp_watts: 115 });
});

test('the served bytes for the pre-v1.11 fields are identical, and the new keys are only added', async () => {
  // A simple sequential responder: identity, then whichever of the two parallel
  // reads asks about offers or specs.
  const db = {
    calls: [],
    async query(sql, params) {
      this.calls.push({ sql, params });
      if (this.calls.length === 1) {
        return {
          rows: [{
            id: 'p-cpu',
            slug: 'amd-ryzen-5-5600',
            display_name: 'AMD Ryzen 5 5600',
            category: 'CPU',
            image_url: null,
          }],
        };
      }
      if (/FROM store_offer o/.test(sql)) {
        return {
          rows: [
            { id: 'o-1', price: '899.00', currency: 'MAD', ingestion_record_id: null },
            { id: 'o-2', price: '949.50', currency: 'MAD', ingestion_record_id: 'ing-1' },
          ],
        };
      }
      return { rows: [{ specs: { socket: 'AM4', tdp_watts: 65 } }] };
    },
  };

  const snapshot = await readCatalogProduct(db, { slug: 'amd-ryzen-5-5600', currency: 'MAD' });
  assert.equal(db.calls.length >= 2, true);
  const body = presentCatalogProduct(snapshot);

  // Strip ONLY the new keys, then compare the exact JSON text.
  delete body.image_url;
  for (const offer of body.offers) {
    delete offer.store_name;
    delete offer.product_url;
    delete offer.seller_name;
  }
  assert.equal(JSON.stringify(body), GOLDEN_DETAIL, 'the old fields keep their values AND their order');
});

test('the GPU spec statement never skips an offer whose variant is null', async () => {
  // Regression for the v1.11 rewrite: the spec read used to wait for the
  // offers read and take the cheapest offer's variant explicitly. The parallel
  // version must NOT filter `product_variant_id IS NOT NULL` - that would skip
  // a null-variant cheapest offer and serve a MORE EXPENSIVE offer's spec.
  const calls = [];
  const db = {
    query(sql, params) {
      calls.push({ sql, params });
      if (calls.length === 1) {
        return Promise.resolve({
          rows: [{ id: 'p-gpu', slug: 'gpu-null-variant', display_name: 'GPU', category: 'GPU', image_url: null }],
        });
      }
      return Promise.resolve({ rows: [] });
    },
  };

  await readCatalogProduct(db, { slug: 'gpu-null-variant', currency: 'MAD' });
  const specCall = calls.find((call) => /AS specs FROM gpu_board_spec s/.test(call.sql));
  assert.ok(specCall, 'the GPU spec statement was issued');
  assert.doesNotMatch(
    specCall.sql,
    /o\.product_variant_id IS NOT NULL/,
    'a null variant must not be filtered out before the cheapest offer is chosen'
  );
  assert.match(specCall.sql, /COALESCE\(/);
  assert.match(
    specCall.sql,
    /ORDER BY \(o\.ingestion_record_id IS NULL\) ASC, o\.price ASC, o\.id ASC LIMIT 1/
  );
  assert.match(specCall.sql, /ORDER BY v\.id ASC LIMIT 1/, 'the fallback is the product\u2019s lowest-id variant');
});

test('an unknown slug is still one identity query and a miss', async () => {
  const calls = [];
  const db = {
    async query(sql, params) {
      calls.push({ sql, params });
      return { rows: [] };
    },
  };

  const snapshot = await readCatalogProduct(db, { slug: 'nope', currency: 'MAD' });
  assert.deepEqual(snapshot, { found: false });
  assert.equal(calls.length, 1);
});
