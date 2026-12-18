'use strict';

/**
 * apps/offer-ingestion/test/offer-verified-gates.test.js - C-02 property:
 * one shared fixture set proves that an offer failing exactly one condition of
 * the shared VERIFIED definition (or carrying untraceable price history) is
 * never VERIFIED by the shared classifier, never counted as covered, and never
 * labeled VERIFIED by freshness.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');

const {
  PROVENANCE_CLASSES,
  classifyOffer: classifyProvenance,
  isOfferVerified,
} = require('../gates/offer-verified');
const { buildCoverage } = require('../gates/offer-coverage');
const {
  CLASSIFICATIONS,
  classifyOffer: classifyFreshness,
  evaluateFreshness,
} = require('../gates/offer-freshness');

const AS_OF = new Date('2026-11-08T12:00:00Z');
const INGESTION_ID = '11111111-1111-4111-8111-111111111111';

/** One offer fixture, fully VERIFIED unless a case overrides one field. */
function baseOffer(overrides) {
  return Object.assign({
    id: 'offer-property-1',
    product_id: 'product-ram-1',
    product_variant_id: null,
    role: 'RAM',
    store_id: 'store-1',
    ingestion_record_id: INGESTION_ID,
    listing_identifier: 'LIST-1',
    product_url: 'https://www.realstore.ma/p/1',
    seller_name: 'Real Store',
    store_website_url: 'https://www.realstore.ma/',
    fetched_at: '2026-11-08T10:00:00Z',
  }, overrides || {});
}

const PRODUCTS = [{ product_id: 'product-ram-1', product_variant_id: null, role: 'RAM' }];

function coverageOf(offer, history) {
  const report = buildCoverage({
    asOf: AS_OF,
    products: PRODUCTS,
    offers: [offer],
    history,
    minProducts: 1,
    minStores: 1,
    verifiedOffersAnywhere: 1,
  });
  const ram = report.roles.find((row) => row.role === 'RAM');
  return {
    coveredProducts: ram.covered_products,
    coveredStores: ram.covered_stores,
    eligibleOffers: report.eligible_offers,
  };
}

function freshnessLabels(offer, history) {
  const classification = classifyFreshness(offer, { asOf: AS_OF, history });
  const view = evaluateFreshness([offer], { failDays: 14, asOf: AS_OF, history });
  const reported = [...view.failing, ...view.warnings].map((item) => item.classification);
  return { classification, reported };
}

test('C-02 property: each provenance failure blocks VERIFIED, coverage and freshness', () => {
  // Positive control: the shared base fixture passes all three gates.
  const base = baseOffer();
  assert.equal(classifyProvenance(base, { asOf: AS_OF }), PROVENANCE_CLASSES.VERIFIED);
  assert.equal(isOfferVerified(base, [], { asOf: AS_OF }), true);
  const baseCoverage = coverageOf(base, []);
  assert.equal(baseCoverage.coveredProducts, 1);
  assert.equal(baseCoverage.coveredStores, 1);
  assert.equal(baseCoverage.eligibleOffers, 1);
  assert.equal(classifyFreshness(base, { asOf: AS_OF, history: [] }), CLASSIFICATIONS.VERIFIED);

  const untraceableHistory = [{
    store_offer_id: 'offer-property-1',
    observed_at: AS_OF.toISOString(),
    ingestion_record_id: null,
  }];

  const cases = [
    ['condition 1: missing ingestion_record_id', { ingestion_record_id: null }, [], true],
    ['condition 2: missing listing_identifier', { listing_identifier: '   ' }, [], true],
    ['condition 3: missing product_url', { product_url: null }, [], true],
    ['condition 3: malformed product_url', { product_url: 'realstore.ma/p/1' }, [], true],
    ['condition 4: missing seller_name', { seller_name: '' }, [], true],
    ['condition 4: NULL seller_name', { seller_name: null }, [], true],
    ['condition 5: host mismatch', { product_url: 'https://www.otherstore.ma/p/1' }, [], true],
    ['condition 5: store without host', { store_website_url: 'not-a-url' }, [], true],
    ['condition 6: missing fetched_at', { fetched_at: null }, [], true],
    ['condition 6: future fetched_at', { fetched_at: '2026-11-09T12:00:00Z' }, [], true],
    ['price history: untraceable observation', {}, untraceableHistory, false],
  ];

  for (const [label, override, history, isOfferCondition] of cases) {
    const offer = baseOffer(override);

    // (i) Shared classifier: offer conditions are not VERIFIED, and
    // isOfferVerified (which adds price-history traceability) is false.
    if (isOfferCondition) {
      assert.notEqual(
        classifyProvenance(offer, { asOf: AS_OF }),
        PROVENANCE_CLASSES.VERIFIED,
        label + ': classifier must not classify VERIFIED'
      );
    }
    assert.equal(
      isOfferVerified(offer, history, { asOf: AS_OF }),
      false,
      label + ': shared VERIFIED check must fail'
    );

    // (ii) Coverage logic: not counted as covered, no store, no eligible offer.
    const coverage = coverageOf(offer, history);
    assert.equal(coverage.coveredProducts, 0, label + ': must not count as covered');
    assert.equal(coverage.coveredStores, 0, label + ': store must not count');
    assert.equal(coverage.eligibleOffers, 0, label + ': must not count as eligible');

    // (iii) Freshness logic: never labeled VERIFIED.
    const freshness = freshnessLabels(offer, history);
    assert.notEqual(
      freshness.classification,
      CLASSIFICATIONS.VERIFIED,
      label + ': freshness must not label VERIFIED'
    );
    for (const itemClass of freshness.reported) {
      assert.notEqual(
        itemClass,
        CLASSIFICATIONS.VERIFIED,
        label + ': freshness report must not label VERIFIED'
      );
    }
  }
});
