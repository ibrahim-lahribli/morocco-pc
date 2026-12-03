'use strict';

// packages/recommendation-runtime/test/offers-index.test.js — the Engine 2
// stage 1 public barrel now lives in this package, batch
// `step-5-w1-final-loaders`.
//
// It is a boundary-only barrel, so what remains to pin is its key set:
// `src/recommendation/offers/select.test.js` stays at the old path and is the
// behavioural suite (Decision 65 selection order among it), and this file
// freezes the barrel's exact two-name surface.
//
// DB-free and dependency-free: loading the barrel executes no query.
//
//   npm run test:runtime        (from the repo root)

const { test } = require('node:test');
const assert = require('node:assert/strict');

const barrel = require('../src/offers');

test('offers barrel: exposes exactly the two approved names', () => {
  assert.deepEqual(Object.keys(barrel).sort(), ['SELECT_OFFER_PRICES_SQL', 'selectOfferPrices']);
});
