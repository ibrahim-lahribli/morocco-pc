'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');

const { parseMadAmount, validateListings } = require('./listings');

const NOW = new Date('2026-10-06T12:00:00Z');

// The two approved Arabic spellings, by codepoint:
//   '\u062F.\u0645'  U+062F U+002E U+0645        (no trailing dot)
//   '\u062F.\u0645.' U+062F U+002E U+0645 U+002E (with trailing dot)
const ARABIC_DOT = '\u062F.\u0645.';
const ARABIC_NO_DOT = '\u062F.\u0645';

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

function rejectsRawPrice(invalid, index, reason) {
  return invalid[index].errors.some(
    (error) => error.field === 'raw_price' && error.reason === reason
  );
}

test('parseMadAmount parses common Moroccan price forms', () => {
  assert.equal(parseMadAmount('1299').amount, 1299);
  assert.equal(parseMadAmount('1 299').amount, 1299);
  assert.equal(parseMadAmount('1 299,00').amount, 1299);
  assert.equal(parseMadAmount('1,299.00').amount, 1299);
  assert.equal(parseMadAmount('1.234,56').amount, 1234.56);
  assert.equal(parseMadAmount('59,99').amount, 59.99);
  assert.equal(parseMadAmount('1299 MAD').amount, 1299);
  assert.equal(parseMadAmount('1 299 DH').amount, 1299);
});

test('parseMadAmount rejects empty, non-positive and unparseable prices', () => {
  assert.equal(parseMadAmount('').reason, 'PRICE_EMPTY');
  assert.equal(parseMadAmount(null).reason, 'PRICE_EMPTY');
  assert.equal(parseMadAmount(undefined).reason, 'PRICE_EMPTY');
  assert.equal(parseMadAmount('   ').reason, 'PRICE_EMPTY');
  assert.equal(parseMadAmount('-5').reason, 'PRICE_NOT_POSITIVE');
  assert.equal(parseMadAmount('0').reason, 'PRICE_NOT_POSITIVE');
  assert.equal(parseMadAmount('abc').reason, 'PRICE_UNPARSEABLE');
});

test('parseMadAmount rejects other currencies and trailing text instead of stripping them', () => {
  for (const raw of ['1299 USD', '1299 EUR', '€1299', '$1299', '£1299', 'abc1299', '1299abc', '1299 HT', '1299 TVA', 'MAD 1299 USD']) {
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
    ['1299 Dirhams', 1299],
    ['1299 dirham', 1299],
    ['1 299 DIRHAMS', 1299],
    ['Dirham 1299', 1299],
    ['DHS1299', 1299],
    ['1299DHS', 1299],
    ['dh 1299', 1299],
    ['TTC 1299', 1299],
    ['1299 TTC', 1299],
    ['1299 MAD TTC', 1299],
    ['1299MAD TTC', 1299],
    ['ttc 1 299,50', 1299.5],
    ['1299 dhs TTC', 1299],
  ];
  for (const [raw, expected] of cases) {
    const result = parseMadAmount(raw);
    assert.equal(result.ok, true, JSON.stringify(raw) + ' must parse');
    assert.equal(result.amount, expected, JSON.stringify(raw) + ' amount');
    assert.equal(result.reason, null, JSON.stringify(raw) + ' reason');
  }
});

test('accepts both Arabic spellings in marker positions with and without whitespace', () => {
  // '\u062F.\u0645.' = U+062F U+002E U+0645 U+002E (trailing dot).
  assert.equal(parseMadAmount(ARABIC_DOT + ' 1299').ok, true);
  assert.equal(parseMadAmount(ARABIC_DOT + ' 1299').amount, 1299);
  assert.equal(parseMadAmount('1299 ' + ARABIC_DOT).ok, true);
  assert.equal(parseMadAmount('1299 ' + ARABIC_DOT).amount, 1299);
  // '\u062F.\u0645' = U+062F U+002E U+0645 (no trailing dot).
  assert.equal(parseMadAmount(ARABIC_NO_DOT + ' 1299').ok, true);
  assert.equal(parseMadAmount(ARABIC_NO_DOT + ' 1299').amount, 1299);
  assert.equal(parseMadAmount('1299 ' + ARABIC_NO_DOT).ok, true);
  assert.equal(parseMadAmount('1299 ' + ARABIC_NO_DOT).amount, 1299);
  assert.equal(parseMadAmount(ARABIC_DOT + '1299').amount, 1299);
  assert.equal(parseMadAmount(ARABIC_NO_DOT + '1299').amount, 1299);
  assert.equal(parseMadAmount('1299 ' + ARABIC_DOT + ' TTC').amount, 1299);
  assert.equal(parseMadAmount('1299' + ARABIC_NO_DOT + ' TTC').amount, 1299);
});

test('rejects glued TTC, embedded, duplicated or mixed markers and unapproved orderings', () => {
  for (const raw of ['1299TTC', 'TTC1299', '12MAD99', '1299 MAD MAD', '1299 DH MAD', 'TTC MAD 1299', 'TTC 1299 MAD', 'MAD 1299 TTC', '1299 TTC MAD', 'MAD', 'TTC', '1299 MAD DH', '1299DHS DH']) {
    const result = parseMadAmount(raw);
    assert.equal(result.ok, false, raw + ' must be rejected');
    assert.equal(result.amount, null, raw + ' must not produce an amount');
    assert.equal(result.reason, 'PRICE_UNPARSEABLE', raw + ' rejection reason');
  }
});

test('rejects a single . or , with exactly 3 trailing digits as ambiguous, never guesses', () => {
  for (const raw of ['1.299', '1,299', '1.299 MAD', '1,299 MAD', '12,345', '123.456']) {
    const result = parseMadAmount(raw);
    assert.equal(result.ok, false, raw + ' is ambiguous');
    assert.equal(result.amount, null, raw + ' produces no amount');
    assert.equal(result.reason, 'PRICE_UNPARSEABLE', raw + ' rejection reason');
  }
  const unambiguous = [
    ['1.299,00', 1299],
    ['1,299.00', 1299],
    ['12.345,67', 12345.67],
    ['12,345.67', 12345.67],
    ['1,234.56', 1234.56],
  ];
  for (const [raw, expected] of unambiguous) {
    const result = parseMadAmount(raw);
    assert.equal(result.ok, true, JSON.stringify(raw) + ' is unambiguous');
    assert.equal(result.amount, expected, JSON.stringify(raw) + ' amount');
  }
});

test('rejects malformed grouping, stray separators and internal tab or newline', () => {
  for (const raw of ['1 29', '1 299 00', '1.234.56', '1,23,456', '12,3456', '123456,789', ',5', '1,,', '12.', '1,', '1.', '.99', '12\t99', '1\n299', '1 .299']) {
    const result = parseMadAmount(raw);
    assert.equal(result.ok, false, JSON.stringify(raw) + ' must be rejected');
    assert.equal(result.amount, null, JSON.stringify(raw) + ' produces no amount');
    assert.equal(result.reason, 'PRICE_UNPARSEABLE', JSON.stringify(raw) + ' rejection reason');
  }
});

test('accepts space, NBSP and narrow NBSP thousands grouping', () => {
  const cases = [
    ['12 345', 12345],
    ['1\u00A0299', 1299],
    ['1\u202F299', 1299],
    ['1\u00A0299,50', 1299.5],
    ['1 299.50', 1299.5],
    ['5\u00A0500', 5500],
  ];
  for (const [raw, expected] of cases) {
    const result = parseMadAmount(raw);
    assert.equal(result.ok, true, JSON.stringify(raw) + ' must parse');
    assert.equal(result.amount, expected, JSON.stringify(raw) + ' amount');
    assert.equal(result.reason, null, JSON.stringify(raw) + ' reason');
  }
});

test('checks the 50-100000 MAD range after the format check', () => {
  const accepted = [
    ['50', 50],
    ['50,00', 50],
    ['59,99', 59.99],
    ['100 000', 100000],
    ['100000', 100000],
    ['100 000,00', 100000],
  ];
  for (const [raw, expected] of accepted) {
    const result = parseMadAmount(raw);
    assert.equal(result.ok, true, JSON.stringify(raw) + ' is at an accepted bound');
    assert.equal(result.amount, expected, JSON.stringify(raw) + ' amount');
    assert.equal(result.reason, null, JSON.stringify(raw) + ' reason');
  }
  const outOfRange = ['49,99', '49.99', '12,34', '12.5', '12,5', '39,99', '100 000,01', '1.234.567,89', '1,234,567', '999 999'];
  for (const raw of outOfRange) {
    const result = parseMadAmount(raw);
    assert.equal(result.ok, false, JSON.stringify(raw) + ' is out of range');
    assert.equal(result.amount, null, JSON.stringify(raw) + ' produces no amount');
    assert.equal(result.reason, 'PRICE_OUT_OF_RANGE', JSON.stringify(raw) + ' rejection reason');
  }
});

test('treats an overflowing syntactically valid string amount as PRICE_OUT_OF_RANGE', () => {
  // A matched digit string can exceed the IEEE-754 double range and become
  // Infinity in Number(); the format is valid, so the range verdict applies
  // instead of PRICE_UNPARSEABLE.
  const cases = [
    '9'.repeat(400),
    '9'.repeat(400) + ' MAD',
    '1' + '.000'.repeat(200),
    '9'.repeat(400) + ',99',
  ];
  cases.forEach((raw, index) => {
    const result = parseMadAmount(raw);
    assert.equal(result.ok, false, 'overflow case ' + index + ' is out of range');
    assert.equal(result.amount, null, 'overflow case ' + index + ' produces no amount');
    assert.equal(result.reason, 'PRICE_OUT_OF_RANGE', 'overflow case ' + index + ' rejection reason');
  });
});

test('treats negative and zero strings as PRICE_NOT_POSITIVE', () => {
  for (const raw of ['-5', '-1299', '1299-5', '0', '0,00', '00']) {
    const result = parseMadAmount(raw);
    assert.equal(result.reason, 'PRICE_NOT_POSITIVE', JSON.stringify(raw) + ' reason');
    assert.equal(result.amount, null, JSON.stringify(raw) + ' produces no amount');
  }
});

test('parseMadAmount accepts JSON numbers and range-checks them', () => {
  const accepted = [[1299, 1299], [50, 50], [100000, 100000], [99.99, 99.99], [1299.5, 1299.5]];
  for (const [raw, expected] of accepted) {
    const result = parseMadAmount(raw);
    assert.equal(result.ok, true, raw + ' must parse');
    assert.equal(result.amount, expected, raw + ' amount');
    assert.equal(result.reason, null, raw + ' reason');
  }
  for (const raw of [49.99, 100000.01, 1e21]) {
    assert.equal(parseMadAmount(raw).reason, 'PRICE_OUT_OF_RANGE', raw + ' is out of range');
    assert.equal(parseMadAmount(raw).amount, null, raw + ' produces no amount');
  }
  for (const raw of [0, -0, -1299]) {
    assert.equal(parseMadAmount(raw).reason, 'PRICE_NOT_POSITIVE', raw + ' is not positive');
  }
  for (const raw of [NaN, Infinity, -Infinity]) {
    assert.equal(parseMadAmount(raw).reason, 'PRICE_UNPARSEABLE', String(raw) + ' is unparseable');
  }
});

test('rejects non-string non-number input instead of coercing it', () => {
  for (const raw of [true, false, {}, { raw_price: 1299 }, [1299], [], 1299n]) {
    const result = parseMadAmount(raw);
    assert.equal(result.ok, false, String(raw) + ' must be rejected');
    assert.equal(result.amount, null, String(raw) + ' produces no amount');
    assert.equal(result.reason, 'PRICE_UNPARSEABLE', String(raw) + ' rejection reason');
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

test('validateListings accepts a numeric raw_price and normalizes it', () => {
  const { valid, invalid } = validateListings(
    [
      baseRow({ raw_price: 1299 }),
      baseRow({ listing_identifier: 'L-2', raw_price: 50 }),
      baseRow({ listing_identifier: 'L-3', raw_price: 100000 }),
    ],
    { now: NOW, knownStores: new Set(['Seed UltraPC']) }
  );
  assert.equal(invalid.length, 0);
  assert.equal(valid.length, 3);
  assert.deepEqual(valid.map((listing) => listing.price), [1299, 50, 100000]);
  assert.deepEqual(valid.map((listing) => listing.raw_price), ['1299', '50', '100000']);
});

test('validateListings range-checks numeric raw_price without a REQUIRED error', () => {
  const cases = [
    [49.99, 'PRICE_OUT_OF_RANGE'],
    [100000.01, 'PRICE_OUT_OF_RANGE'],
    [0, 'PRICE_NOT_POSITIVE'],
    [-5, 'PRICE_NOT_POSITIVE'],
    [NaN, 'PRICE_UNPARSEABLE'],
  ];
  const rows = cases.map(([rawPrice], index) =>
    baseRow({ listing_identifier: 'N-' + index, raw_price: rawPrice })
  );
  const { valid, invalid } = validateListings(rows, { now: NOW, knownStores: new Set(['Seed UltraPC']) });
  assert.equal(valid.length, 0);
  assert.equal(invalid.length, cases.length);
  cases.forEach(([rawPrice, expectedReason], index) => {
    assert.ok(
      rejectsRawPrice(invalid, index, expectedReason),
      String(rawPrice) + ' must reject raw_price with ' + expectedReason
    );
    assert.equal(
      invalid[index].errors.some((error) => error.reason === 'REQUIRED'),
      false,
      String(rawPrice) + ' is typed input, not a missing string'
    );
  });
});

test('validateListings rejects non-string non-number raw_price as PRICE_UNPARSEABLE', () => {
  // A boolean, object or array raw_price is both "not a non-empty string" for
  // the REQUIRED probe and unparseable for the price rules; it is never
  // stringified into a guessed amount. A JSON number differs: it skips REQUIRED
  // and the parser owns the single verdict.
  const rows = [
    baseRow({ listing_identifier: 'B-1', raw_price: true }),
    baseRow({ listing_identifier: 'B-2', raw_price: { amount: 1299 } }),
    baseRow({ listing_identifier: 'B-3', raw_price: ['1299'] }),
  ];
  const { valid, invalid } = validateListings(rows, { now: NOW, knownStores: new Set(['Seed UltraPC']) });
  assert.equal(valid.length, 0);
  assert.equal(invalid.length, 3);
  invalid.forEach((entry, index) => {
    assert.ok(
      rejectsRawPrice(invalid, index, 'PRICE_UNPARSEABLE'),
      'row ' + index + ' must reject raw_price as PRICE_UNPARSEABLE'
    );
    assert.ok(
      rejectsRawPrice(invalid, index, 'REQUIRED'),
      'row ' + index + ' also reports the missing required string'
    );
  });
});

test('validateListings propagates string price rejections on the raw_price field', () => {
  const cases = [
    ['49,99', 'PRICE_OUT_OF_RANGE'],
    ['12,34', 'PRICE_OUT_OF_RANGE'],
    ['1,299', 'PRICE_UNPARSEABLE'],
    ['1299TTC', 'PRICE_UNPARSEABLE'],
    ['MAD 1299 TTC', 'PRICE_UNPARSEABLE'],
    ['1299 USD', 'PRICE_UNPARSEABLE'],
    ['1299 MAD MAD', 'PRICE_UNPARSEABLE'],
    ['9'.repeat(400), 'PRICE_OUT_OF_RANGE'],
  ];
  const rows = cases.map(([rawPrice], index) =>
    baseRow({ listing_identifier: 'S-' + index, raw_price: rawPrice })
  );
  const { valid, invalid } = validateListings(rows, { now: NOW, knownStores: new Set(['Seed UltraPC']) });
  assert.equal(valid.length, 0);
  assert.equal(invalid.length, cases.length);
  cases.forEach(([rawPrice, expectedReason], index) => {
    assert.ok(
      rejectsRawPrice(invalid, index, expectedReason),
      rawPrice + ' must reject raw_price with ' + expectedReason
    );
  });
});

test('validateListings accepts approved TTC and marker strings end to end', () => {
  const { valid, invalid } = validateListings(
    [
      baseRow({ raw_price: '1299 MAD TTC' }),
      baseRow({ listing_identifier: 'L-2', raw_price: 'TTC 1299' }),
      baseRow({ listing_identifier: 'L-3', raw_price: '1299 Dirhams' }),
      baseRow({ listing_identifier: 'L-4', raw_price: ARABIC_DOT + ' 1299' }),
      baseRow({ listing_identifier: 'L-5', raw_price: '50,00' }),
    ],
    { now: NOW, knownStores: new Set(['Seed UltraPC']) }
  );
  assert.equal(invalid.length, 0);
  assert.equal(valid.length, 5);
  assert.deepEqual(valid.map((listing) => listing.price), [1299, 1299, 1299, 1299, 50]);
});
