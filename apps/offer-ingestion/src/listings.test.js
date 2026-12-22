'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');

const { parseMadAmount, validateListings } = require('./listings');

const NOW = new Date('2026-10-06T12:00:00Z');

function baseRow(overrides) {
  return Object.assign({
    source: 'manual',
    store_name: 'Seed UltraPC',
    listing_identifier: 'L-1',
    raw_price: '1299',
    currency: 'MAD',
    availability: 'IN_STOCK',
    observed_at: '2026-10-01T00:00:00Z',
    title: 'Seed Ryzen 5 7500F',
    __line: 2,
  }, overrides || {});
}

test('parseMadAmount parses common Moroccan price forms', () => {
  assert.equal(parseMadAmount('1299').amount, 1299);
  assert.equal(parseMadAmount('1 299').amount, 1299);
  assert.equal(parseMadAmount('1 299,00').amount, 1299);
  assert.equal(parseMadAmount('1,299.00').amount, 1299);
  assert.equal(parseMadAmount('1.234,56').amount, 1234.56);
  assert.equal(parseMadAmount('39,99').amount, 39.99);
  assert.equal(parseMadAmount('1299 MAD').amount, 1299);
  assert.equal(parseMadAmount('1 299 DH').amount, 1299);
});

test('parseMadAmount rejects empty, non-positive and unparseable prices', () => {
  assert.equal(parseMadAmount('').reason, 'PRICE_EMPTY');
  assert.equal(parseMadAmount(null).reason, 'PRICE_EMPTY');
  assert.equal(parseMadAmount('-5').reason, 'PRICE_NOT_POSITIVE');
  assert.equal(parseMadAmount('0').reason, 'PRICE_NOT_POSITIVE');
  assert.equal(parseMadAmount('abc').reason, 'PRICE_UNPARSEABLE');
});

test('parseMadAmount rejects other currencies and trailing text instead of stripping them', () => {
  for (const raw of ['1299 USD', '1299 EUR', '€1299', '$1299', 'abc1299', '1299abc', 'MAD 1299 USD']) {
    const result = parseMadAmount(raw);
    assert.equal(result.ok, false, raw + ' must be rejected');
    assert.equal(result.amount, null, raw + ' must not produce an amount');
    assert.equal(result.reason, 'PRICE_UNPARSEABLE', raw + ' must be unparseable');
  }
});

test('parseMadAmount parses documented MAD marker formats to exact amounts', () => {
  const cases = [
    ['1 299,00 MAD', 1299],
    ['1299 DH', 1299],
    ['1299 Dhs', 1299],
    ['MAD1299', 1299],
    ['MAD 1299', 1299],
    ['1.299,00 DH', 1299],
    ['1\u00A0299 MAD', 1299],
    ['1\u202F299 MAD', 1299],
    ['  \n1299 MAD\n  ', 1299],
  ];
  for (const [raw, expected] of cases) {
    const result = parseMadAmount(raw);
    assert.equal(result.ok, true, JSON.stringify(raw) + ' must parse');
    assert.equal(result.amount, expected, JSON.stringify(raw) + ' amount');
    assert.equal(result.reason, null, JSON.stringify(raw) + ' reason');
  }
});

test('pins pending owner decision: undocumented markers and trailing TTC text', () => {
  // Currently accepted: the Arabic marker is in the accepted-marker set.
  assert.equal(parseMadAmount('د.م. 1299').ok, true);
  assert.equal(parseMadAmount('د.م. 1299').amount, 1299);
  assert.equal(parseMadAmount('1299 د.م.').ok, true);
  assert.equal(parseMadAmount('1299 د.م.').amount, 1299);

  // Currently rejected: "Dirhams"/"dirham" and trailing "TTC" are not markers.
  for (const raw of ['1299 MAD TTC', '1299,00 DH TTC', '1299 Dirhams', '1299 dirham']) {
    const result = parseMadAmount(raw);
    assert.equal(result.ok, false, raw + ' is currently rejected');
    assert.equal(result.amount, null, raw + ' produces no amount');
    assert.equal(result.reason, 'PRICE_UNPARSEABLE', raw + ' rejection reason');
  }
});

test('pins pending owner decision: separator ambiguity reads 3 trailing digits as thousands', () => {
  const cases = [
    ['1.299', 1299],
    ['1,299', 1299],
    ['1.299 MAD', 1299],
    ['1,299 MAD', 1299],
    ['1.299,00', 1299],
    ['1,299.00', 1299],
    ['12.5', 12.5],
    ['12,5', 12.5],
  ];
  for (const [raw, expected] of cases) {
    const result = parseMadAmount(raw);
    assert.equal(result.ok, true, JSON.stringify(raw) + ' currently parses');
    assert.equal(result.amount, expected, JSON.stringify(raw) + ' amount');
  }
});

test('validateListings accepts a well-formed row and normalizes it', () => {
  const { valid, invalid } = validateListings([baseRow()], {
    now: NOW,
    knownStores: new Set(['Seed UltraPC']),
  });
  assert.equal(invalid.length, 0);
  assert.equal(valid.length, 1);
  assert.equal(valid[0].price, 1299);
  assert.equal(valid[0].observed_at, '2026-10-01T00:00:00.000Z');
  assert.equal(valid[0].line, 2);
  assert.ok(Object.isFrozen(valid[0]));
});

test('validateListings reports required fields with their line number', () => {
  const { valid, invalid } = validateListings(
    [baseRow({ store_name: '', raw_price: '', __line: 7 })],
    { now: NOW }
  );
  assert.equal(valid.length, 0);
  assert.equal(invalid.length, 1);
  assert.equal(invalid[0].line, 7);
  const fields = invalid[0].errors.map((e) => e.field);
  assert.ok(fields.includes('store_name'));
  assert.ok(fields.includes('raw_price'));
});

test('validateListings rejects unknown store, unknown currency and future observed_at', () => {
  const { invalid } = validateListings(
    [
      baseRow({ store_name: 'Not A Store', __line: 2 }),
      baseRow({ listing_identifier: 'L-2', currency: 'EUR', __line: 3 }),
      baseRow({ listing_identifier: 'L-3', observed_at: '2027-01-01T00:00:00Z', __line: 4 }),
    ],
    { now: NOW, knownStores: new Set(['Seed UltraPC']) }
  );
  assert.equal(invalid.length, 3);
  assert.equal(invalid[0].errors[0].reason, 'UNKNOWN_STORE');
  assert.equal(invalid[1].errors[0].reason, 'UNKNOWN_CURRENCY');
  assert.equal(invalid[2].errors[0].reason, 'OBSERVED_AT_IN_FUTURE');
});

test('validateListings rejects a duplicate listing_identifier within the file', () => {
  const { valid, invalid } = validateListings(
    [baseRow({ __line: 2 }), baseRow({ __line: 3 })],
    { now: NOW, knownStores: new Set(['Seed UltraPC']) }
  );
  assert.equal(valid.length, 1);
  assert.equal(invalid.length, 1);
  assert.equal(invalid[0].errors[0].reason, 'DUPLICATE_LISTING_IDENTIFIER');
});

test('a zero price row is REJECTED as PRICE_NOT_POSITIVE, never written as 0', () => {
  // The pilot hit exactly this: a retailer publishing schema.org price 0 for an
  // out-of-stock item. 0 is not a cheap price, it is no price.
  const { valid, invalid } = validateListings([baseRow({ raw_price: '0' })], {
    now: NOW,
    knownStores: new Set(['Seed UltraPC']),
  });
  assert.equal(valid.length, 0);
  assert.equal(invalid.length, 1);
  assert.equal(invalid[0].errors[0].reason, 'PRICE_NOT_POSITIVE');
});

test('validateListings carries an explicit seller, trimmed, and never derives one', () => {
  // A seller identical to the store name is accepted ONLY because the file says
  // so: the field is the operator's statement, not something to infer.
  const { valid, invalid } = validateListings(
    [baseRow({ seller: '  TechShop  ' }), baseRow({ listing_identifier: 'L-2', seller: 'Seed UltraPC' })],
    { now: NOW, knownStores: new Set(['Seed UltraPC']) }
  );
  assert.equal(invalid.length, 0);
  assert.equal(valid.length, 2);
  assert.equal(valid[0].seller, 'TechShop');
  assert.equal(valid[1].seller, 'Seed UltraPC');
});

test('an absent, empty, blank or null seller normalizes to null', () => {
  const { valid, invalid } = validateListings(
    [
      baseRow(),
      baseRow({ listing_identifier: 'L-2', seller: '   ' }),
      baseRow({ listing_identifier: 'L-3', seller: '' }),
      baseRow({ listing_identifier: 'L-4', seller: null }),
    ],
    { now: NOW, knownStores: new Set(['Seed UltraPC']) }
  );
  assert.equal(invalid.length, 0);
  assert.deepEqual(valid.map((listing) => listing.seller), [null, null, null, null]);
});

test('a non-string seller rejects the row instead of becoming seller evidence', () => {
  // JSON files carry typed values. String() would turn them into a non-empty
  // seller_name, and condition 4 of the VERIFIED gate accepts any non-empty
  // string - so a value the file never stated as text must not survive here.
  const rows = [
    baseRow({ listing_identifier: 'L-1', seller: 123 }),
    baseRow({ listing_identifier: 'L-2', seller: 0 }),
    baseRow({ listing_identifier: 'L-3', seller: false }),
    baseRow({ listing_identifier: 'L-4', seller: { name: 'TechShop' } }),
    baseRow({ listing_identifier: 'L-5', seller: ['TechShop'] }),
  ];
  const { valid, invalid } = validateListings(rows, { now: NOW, knownStores: new Set(['Seed UltraPC']) });
  assert.equal(valid.length, 0);
  assert.equal(invalid.length, 5);
  invalid.forEach((entry) => {
    assert.deepEqual(entry.errors, [{ field: 'seller', reason: 'SELLER_NOT_A_STRING' }]);
  });
});

test('a non-string product_url rejects the row instead of becoming a link', () => {
  const rows = [
    baseRow({ listing_identifier: 'L-1', product_url: 123 }),
    baseRow({ listing_identifier: 'L-2', product_url: 0 }),
    baseRow({ listing_identifier: 'L-3', product_url: false }),
    baseRow({ listing_identifier: 'L-4', product_url: { href: 'https://example.test/p' } }),
    baseRow({ listing_identifier: 'L-5', product_url: ['https://example.test/p'] }),
  ];
  const { valid, invalid } = validateListings(rows, { now: NOW, knownStores: new Set(['Seed UltraPC']) });
  assert.equal(valid.length, 0);
  assert.equal(invalid.length, 5);
  invalid.forEach((entry) => {
    assert.deepEqual(entry.errors, [{ field: 'product_url', reason: 'PRODUCT_URL_NOT_A_STRING' }]);
  });
});

test('an absent, null or blank product_url normalizes to null and a string is trimmed', () => {
  const { valid, invalid } = validateListings(
    [
      baseRow(),
      baseRow({ listing_identifier: 'L-2', product_url: null }),
      baseRow({ listing_identifier: 'L-3', product_url: '' }),
      baseRow({ listing_identifier: 'L-4', product_url: '   ' }),
      baseRow({ listing_identifier: 'L-5', product_url: '  https://example.test/p  ' }),
    ],
    { now: NOW, knownStores: new Set(['Seed UltraPC']) }
  );
  assert.equal(invalid.length, 0);
  assert.deepEqual(
    valid.map((listing) => listing.product_url),
    [null, null, null, null, 'https://example.test/p']
  );
});
