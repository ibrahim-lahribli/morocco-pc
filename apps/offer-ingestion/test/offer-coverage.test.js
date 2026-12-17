'use strict';

/**
 * apps/offer-ingestion/test/offer-coverage.test.js - the pure half of
 * `check-offer-coverage.js`: verdicts, thresholds, INCONCLUSIVE, and the wording
 * of the report.
 *
 * The INCONCLUSIVE wording is pinned because it is the product claim: a
 * seed-only catalog must never be described as "coverage FAIL" (there is nothing
 * verified to count) and must never be described as covered either.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');

const {
  COVERAGE_ROLES,
  VERDICTS,
  buildCoverage,
  formatReport,
  reasonOf,
} = require('../gates/offer-coverage');

const AS_OF = new Date('2026-11-08T12:00:00Z');

function product(id, role) {
  return { product_id: id, role };
}

function provenanceFields(id) {
  return {
    id,
    ingestion_record_id: '11111111-1111-4111-8111-111111111111',
    listing_identifier: 'LIST-' + id,
    product_url: 'https://www.realstore.ma/p/' + id,
    seller_name: 'Real Store',
    store_website_url: 'https://www.realstore.ma/',
    fetched_at: new Date(AS_OF.getTime() - 60 * 60 * 1000).toISOString(),
  };
}

function offer(productId, role, storeId) {
  return Object.assign(
    provenanceFields(productId + '|' + role + '|' + storeId),
    { product_id: productId, role, store_id: storeId }
  );
}

/** 5 products + 2 stores in every role: the default thresholds, met exactly. */
function fullCatalog() {
  const products = [];
  const offers = [];
  for (const role of COVERAGE_ROLES) {
    for (let i = 0; i < 5; i += 1) {
      products.push(product(role + '-p' + i, role));
      offers.push(offer(role + '-p' + i, role, 'store-' + (i % 2)));
    }
  }
  return { products, offers };
}

test('every role at both thresholds is PASS, and the catalog verdict is PASS', () => {
  const catalog = fullCatalog();
  const report = buildCoverage({ asOf: AS_OF,
    products: catalog.products,
    offers: catalog.offers,
    minProducts: 5,
    minStores: 2,
    verifiedOffersAnywhere: catalog.offers.length,
  });
  assert.equal(report.verdict, VERDICTS.PASS);
  assert.equal(report.roles.length, 8);
  for (const row of report.roles) {
    assert.equal(row.active_products, 5, row.role);
    assert.equal(row.covered_products, 5, row.role);
    assert.equal(row.covered_stores, 2, row.role);
    assert.equal(row.verdict, VERDICTS.PASS, row.role);
  }
  assert.deepEqual(report.roles.map((row) => row.role), [...COVERAGE_ROLES]);
});

test('a role below the product threshold FAILs and names the shortfall', () => {
  const catalog = fullCatalog();
  // Drop two GPU products' offers: 3 covered < 5 required.
  const offers = catalog.offers.filter((row) => row.role !== 'GPU' || row.product_id === 'GPU-p0'
    || row.product_id === 'GPU-p1' || row.product_id === 'GPU-p2');
  const report = buildCoverage({ asOf: AS_OF,
    products: catalog.products,
    offers,
    minProducts: 5,
    minStores: 2,
    verifiedOffersAnywhere: offers.length,
  });
  const gpu = report.roles.find((row) => row.role === 'GPU');
  assert.equal(gpu.covered_products, 3);
  assert.equal(gpu.missing_products, 2);
  assert.equal(gpu.verdict, VERDICTS.FAIL);
  // 'candidate' not 'product': for GPU the counted unit is a variant identity.
  assert.match(reasonOf(gpu), /needs 2 more candidate\(s\)/);
  assert.equal(report.verdict, VERDICTS.FAIL);
});

test('products met but one store FAILs the store threshold alone', () => {
  const catalog = fullCatalog();
  // One storefront for every CPU product: 5 products, 1 store.
  const offers = catalog.offers.map((row) => (
    row.role === 'CPU' ? { ...row, store_id: 'only-store' } : row
  ));
  const report = buildCoverage({ asOf: AS_OF,
    products: catalog.products,
    offers,
    minProducts: 5,
    minStores: 2,
    verifiedOffersAnywhere: offers.length,
  });
  const cpu = report.roles.find((row) => row.role === 'CPU');
  assert.equal(cpu.covered_products, 5);
  assert.equal(cpu.covered_stores, 1);
  assert.equal(cpu.missing_products, 0);
  assert.equal(cpu.missing_stores, 1);
  assert.equal(cpu.verdict, VERDICTS.FAIL);
  assert.match(reasonOf(cpu), /1 more distinct store/);
});

test('zero VERIFIED offers anywhere is INCONCLUSIVE, never PASS and never FAIL', () => {
  const catalog = fullCatalog();
  const report = buildCoverage({ asOf: AS_OF,
    products: catalog.products,
    offers: [],
    verifiedOffersAnywhere: 0,
  });
  // Every role is 0/0 on evidence, so the per-role rows would all read FAIL;
  // the catalog verdict must not turn that into a coverage verdict.
  assert.equal(report.verdict, VERDICTS.INCONCLUSIVE);
  assert.equal(report.eligible_offers, 0);
  assert.equal(report.minProducts, 5);
  assert.deepEqual(report.unbalanced_roles, [...COVERAGE_ROLES]);

  const lines = formatReport(report, { asOf: AS_OF, windowDays: 30, currency: 'MAD', label: 'env:TEST' }).join('\n');
  assert.match(lines, /RESULT: INCONCLUSIVE/);
  assert.match(lines, /ZERO VERIFIED offers/);
  assert.match(lines, /NOT a coverage verdict/);
  assert.match(lines, /R-01/);
  assert.doesNotMatch(lines, /RESULT: PASS/);
  assert.doesNotMatch(lines, /RESULT: FAIL/);
});

test('a FAIL report lists the failing roles and the roles reachable only through seeds', () => {
  const catalog = fullCatalog();
  const offers = catalog.offers.filter((row) => row.role !== 'CASE');
  const report = buildCoverage({ asOf: AS_OF,
    products: catalog.products,
    offers,
    minProducts: 5,
    minStores: 2,
    verifiedOffersAnywhere: 10,
  });
  const lines = formatReport(report, { asOf: AS_OF, windowDays: 30, currency: 'MAD', label: 'env:DATABASE_URL' }).join('\n');
  assert.match(lines, /RESULT: FAIL/);
  assert.match(lines, /Roles below threshold: CASE/);
  assert.match(lines, /only come from a seed offer/);
  assert.match(lines, /Counted identity: \(product, variant\) for GPU; product only \(NULL variant\)/);
  assert.match(lines, /30-day window/);
  assert.match(lines, /window starts 2026-10-09T12:00:00\.000Z/);
});

test('duplicate offer rows count once per product and once per store', () => {
  const report = buildCoverage({ asOf: AS_OF,
    products: [product('p1', 'RAM'), product('p2', 'RAM')],
    offers: [
      offer('p1', 'RAM', 's1'),
      offer('p1', 'RAM', 's1'),
      offer('p1', 'RAM', 's2'),
      offer('p2', 'RAM', 's2'),
    ],
    minProducts: 2,
    minStores: 2,
    verifiedOffersAnywhere: 4,
  });
  const ram = report.roles.find((row) => row.role === 'RAM');
  assert.equal(ram.covered_products, 2);
  assert.equal(ram.covered_stores, 2);
  assert.equal(ram.verdict, VERDICTS.PASS);
  assert.equal(report.eligible_offers, 4);
});

test('a role with no ACTIVE product at all says so', () => {
  const report = buildCoverage({ asOf: AS_OF,
    products: [product('p1', 'PSU')],
    offers: [offer('p1', 'PSU', 's1')],
    minProducts: 1,
    minStores: 1,
    verifiedOffersAnywhere: 1,
  });
  const fan = report.roles.find((row) => row.role === 'CPU_COOLER');
  assert.equal(fan.active_products, 0);
  assert.match(reasonOf(fan), /no ACTIVE product in the catalog/);
  assert.equal(fan.verdict, VERDICTS.FAIL);
});

test('unknown roles and malformed rows are ignored rather than counted', () => {
  const report = buildCoverage({ asOf: AS_OF,
    products: [product('p1', 'CPU'), null, { product_id: 'p2', role: 'STORAGE' }],
    offers: [offer('p1', 'CPU', 's1'), offer(null, 'CPU', 's1'), { role: 'CPU', store_id: 's9' }],
    minProducts: 1,
    minStores: 1,
    verifiedOffersAnywhere: 1,
  });
  const cpu = report.roles.find((row) => row.role === 'CPU');
  assert.equal(cpu.active_products, 1);
  assert.equal(cpu.covered_products, 1);
  assert.equal(report.active_products, 1);
});

// --- Variant identity (2026-11-10 review) -------------------------------------
//
// Stage 1 matches an offer to a CANDIDATE: GPU candidates carry a non-NULL
// variant and match an offer only on the exact (product, variant) pair, while the
// other seven roles carry a NULL variant and match product-keyed offers only.
// These five cases pin that a coverage count can never credit an unselectable
// offer, which is what "coverage" is supposed to mean (R-30).

/** A GPU candidate: variant-keyed, because gpu_board_spec lives on the variant. */
function gpuProduct(productId, variantId) {
  return { product_id: productId, product_variant_id: variantId, role: 'GPU' };
}

function variantOffer(productId, variantId, role, storeId) {
  return Object.assign(
    provenanceFields(productId + '|' + variantId + '|' + role + '|' + storeId),
    { product_id: productId, product_variant_id: variantId, role, store_id: storeId }
  );
}

function gpuReport(offers, products) {
  return buildCoverage({ asOf: AS_OF,
    products: products || [gpuProduct('gpu-1', 'v1')],
    offers,
    minProducts: 1,
    minStores: 1,
    verifiedOffersAnywhere: offers.length,
  }).roles.find((row) => row.role === 'GPU');
}

test('a GPU offer with a NULL variant is never counted as coverage', () => {
  const gpu = gpuReport([variantOffer('gpu-1', null, 'GPU', 's1')]);
  assert.equal(gpu.active_products, 1);
  assert.equal(gpu.covered_products, 0);
  assert.equal(gpu.verdict, VERDICTS.FAIL);
});

test('a GPU offer for a different variant is never counted as coverage', () => {
  const gpu = gpuReport([variantOffer('gpu-1', 'v-other', 'GPU', 's1')]);
  assert.equal(gpu.covered_products, 0);
  assert.equal(gpu.verdict, VERDICTS.FAIL);
});

test('a GPU offer on the candidate\'s own variant counts', () => {
  const gpu = gpuReport([variantOffer('gpu-1', 'v1', 'GPU', 's1')]);
  assert.equal(gpu.covered_products, 1);
  assert.equal(gpu.covered_stores, 1);
  assert.equal(gpu.verdict, VERDICTS.PASS);
});

test('two GPU variants are two candidate identities, each counted on its own offer', () => {
  const products = [gpuProduct('gpu-1', 'v1'), gpuProduct('gpu-1', 'v2')];
  const both = gpuReport([variantOffer('gpu-1', 'v1', 'GPU', 's1')], products);
  assert.equal(both.active_products, 2, 'a two-variant GPU product is two candidates');
  assert.equal(both.covered_products, 1, 'only the variant with an offer is covered');

  const all = gpuReport([
    variantOffer('gpu-1', 'v1', 'GPU', 's1'),
    variantOffer('gpu-1', 'v2', 'GPU', 's2'),
  ], products);
  assert.equal(all.covered_products, 2);
  assert.equal(all.covered_stores, 2);
  assert.equal(all.verdict, VERDICTS.PASS);
});

test('a variant-keyed offer on a non-GPU product is never counted as coverage', () => {
  const report = buildCoverage({ asOf: AS_OF,
    products: [{ product_id: 'cpu-1', product_variant_id: null, role: 'CPU' }],
    offers: [variantOffer('cpu-1', 'v1', 'CPU', 's1')],
    minProducts: 1,
    minStores: 1,
    verifiedOffersAnywhere: 1,
  });
  const cpu = report.roles.find((row) => row.role === 'CPU');
  assert.equal(cpu.active_products, 1);
  assert.equal(cpu.covered_products, 0, 'a product-keyed candidate needs a NULL-variant offer');
  assert.equal(cpu.verdict, VERDICTS.FAIL);
});

test('a product-keyed offer on a non-GPU product counts', () => {
  const report = buildCoverage({ asOf: AS_OF,
    products: [{ product_id: 'cpu-1', product_variant_id: null, role: 'CPU' }],
    offers: [variantOffer('cpu-1', null, 'CPU', 's1')],
    minProducts: 1,
    minStores: 1,
    verifiedOffersAnywhere: 1,
  });
  const cpu = report.roles.find((row) => row.role === 'CPU');
  assert.equal(cpu.covered_products, 1);
  assert.equal(cpu.verdict, VERDICTS.PASS);
});

test('each of the six provenance conditions blocks coverage when it fails', () => {
  const cases = [
    ['missing ingestion record', { ingestion_record_id: null }],
    ['missing listing identifier', { listing_identifier: null }],
    ['missing product URL', { product_url: null }],
    ['malformed product URL', { product_url: 'realstore.ma/p/1' }],
    ['missing seller name', { seller_name: '   ' }],
    ['host mismatch', { store_website_url: 'https://otherstore.ma/' }],
    ['missing fetched_at', { fetched_at: null }],
    ['future fetched_at', { fetched_at: '2026-11-09T12:00:00Z' }],
  ];
  for (const [label, override] of cases) {
    const row = offer('p1', 'RAM', 's1');
    Object.assign(row, override);
    const report = buildCoverage({
      asOf: AS_OF,
      products: [product('p1', 'RAM')],
      offers: [row],
      minProducts: 1,
      minStores: 1,
      verifiedOffersAnywhere: 1,
    });
    const ram = report.roles.find((role) => role.role === 'RAM');
    assert.equal(ram.covered_products, 0, label + ' must not count as covered');
    assert.equal(report.eligible_offers, 0, label + ' must not count as eligible');
  }
});

test('an offer with an untraceable price-history row is not counted as covered', () => {
  const row = offer('p1', 'RAM', 's1');
  const report = buildCoverage({
    asOf: AS_OF,
    products: [product('p1', 'RAM')],
    offers: [row],
    history: [{ store_offer_id: row.id, observed_at: AS_OF.toISOString(), ingestion_record_id: null }],
    minProducts: 1,
    minStores: 1,
    verifiedOffersAnywhere: 1,
  });
  assert.equal(report.roles.find((role) => role.role === 'RAM').covered_products, 0);
  assert.equal(report.eligible_offers, 0);
});

test('coverage requires asOf so the classifier can reject future observations', () => {
  assert.throws(() => buildCoverage({ products: [], offers: [] }), /requires asOf/);
});

test('a non-integer threshold is refused instead of silently coerced', () => {
  assert.throws(() => buildCoverage({ asOf: AS_OF, products: [], offers: [], minProducts: 1.5, minStores: 2 }),
    /minProducts must be a non-negative integer/);
  assert.throws(() => buildCoverage({ asOf: AS_OF, products: [], offers: [], minProducts: 1, minStores: -1 }),
    /minStores must be a non-negative integer/);
});
