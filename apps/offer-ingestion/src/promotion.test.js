'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');

const { decidePromotion } = require('./promotion');

test('a new offer is an INSERT with no price_history row', () => {
  const d = decidePromotion({ price: 1299, availability: 'IN_STOCK' }, null);
  assert.equal(d.action, 'INSERT');
  assert.equal(d.appendHistory, false);
  assert.deepEqual(d.changedFields, []);
});

test('a price change is an UPDATE and appends exactly one history row', () => {
  const d = decidePromotion({ price: 1399, availability: 'IN_STOCK' }, { price: 1299, availability: 'IN_STOCK' });
  assert.equal(d.action, 'UPDATE');
  assert.equal(d.appendHistory, true);
  assert.deepEqual(d.changedFields, ['price']);
});

test('an availability change is an UPDATE and appends history', () => {
  const d = decidePromotion({ price: 1299, availability: 'OUT_OF_STOCK' }, { price: 1299, availability: 'IN_STOCK' });
  assert.equal(d.action, 'UPDATE');
  assert.deepEqual(d.changedFields, ['availability']);
});

test('an unchanged price and availability appends nothing', () => {
  const d = decidePromotion({ price: 1299, availability: 'IN_STOCK' }, { price: '1299', availability: 'IN_STOCK' });
  assert.equal(d.action, 'UNCHANGED');
  assert.equal(d.appendHistory, false);
});

test('NULL availability never equals a string availability', () => {
  const d = decidePromotion({ price: 1299, availability: 'IN_STOCK' }, { price: 1299, availability: null });
  assert.equal(d.action, 'UPDATE');
  assert.deepEqual(d.changedFields, ['availability']);
});

// --- the seller: a change is a correction, not a price observation -----------

test('a seller change is an UPDATE that appends NO price_history row', () => {
  const d = decidePromotion(
    { price: 1299, availability: 'IN_STOCK', seller: 'TechShop' },
    { price: 1299, availability: 'IN_STOCK', seller_name: 'Other Shop' }
  );
  assert.equal(d.action, 'UPDATE');
  assert.deepEqual(d.changedFields, ['seller']);
  assert.equal(d.appendHistory, false);
});

test('a stored seller cleared to NULL and a NULL seller filled in are both changes', () => {
  const toNull = decidePromotion(
    { price: 1299, availability: 'IN_STOCK', seller: null },
    { price: 1299, availability: 'IN_STOCK', seller_name: 'Seed UltraPC' }
  );
  assert.equal(toNull.action, 'UPDATE');
  assert.deepEqual(toNull.changedFields, ['seller']);
  const toValue = decidePromotion(
    { price: 1299, availability: 'IN_STOCK', seller: 'TechShop' },
    { price: 1299, availability: 'IN_STOCK', seller_name: null }
  );
  assert.equal(toValue.action, 'UPDATE');
  assert.deepEqual(toValue.changedFields, ['seller']);
});

test('the same seller with the same price is UNCHANGED, so a re-import writes nothing', () => {
  const d = decidePromotion(
    { price: 1299, availability: 'IN_STOCK', seller: 'TechShop' },
    { price: 1299, availability: 'IN_STOCK', seller_name: 'TechShop' }
  );
  assert.equal(d.action, 'UNCHANGED');
  assert.equal(d.changedFields.length, 0);
});

test('a price move and a seller correction list both fields and still append history', () => {
  const d = decidePromotion(
    { price: 1399, availability: 'IN_STOCK', seller: 'TechShop' },
    { price: 1299, availability: 'IN_STOCK', seller_name: null }
  );
  assert.deepEqual(d.changedFields, ['price', 'seller']);
  assert.equal(d.appendHistory, true);
});
