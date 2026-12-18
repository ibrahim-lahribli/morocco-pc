'use strict';

/**
 * apps/offer-ingestion/gates/offer-verified.js - the authoritative, pure
 * definition of VERIFIED used by the provenance, coverage and freshness gates.
 *
 * An offer is VERIFIED only when all six offer-level conditions hold, in this
 * order:
 *
 *   1. `ingestion_record_id` is NOT NULL  - it came through an ingestion run;
 *   2. `listing_identifier` is non-empty  - the retailer's own listing key;
 *   3. `product_url` parses as http(s)    - the page a human can open;
 *   4. `seller_name` is non-empty         - the seller the price belongs to;
 *   5. the URL host belongs to the STORE's own host (`store.website_url`);
 *   6. `fetched_at` is present and not in the future.
 *
 * A row that fails a condition gets that first failure class, so reports name
 * the repair instead of a generic "not verified". A seed row (no ingestion
 * record) is SEED_UNVERIFIED.
 *
 * Price-history observations are classified here too. A non-seed history row is
 * traceable only when it carries an ingestion record and a present, non-future
 * `observed_at`. `isOfferVerified` combines the six offer conditions with that
 * traceability check, so no gate can treat an offer as VERIFIED while its
 * recorded observations are untraceable.
 *
 * PURITY. No `pg`, no clock read (`asOf` is passed in), no I/O, no mutation.
 */

/** One class per row; the enum is the report's vocabulary. */
const PROVENANCE_CLASSES = Object.freeze({
  VERIFIED: 'VERIFIED',
  SEED_UNVERIFIED: 'SEED_UNVERIFIED',
  MISSING_LISTING_IDENTIFIER: 'MISSING_LISTING_IDENTIFIER',
  MISSING_PRODUCT_URL: 'MISSING_PRODUCT_URL',
  MISSING_SELLER_NAME: 'MISSING_SELLER_NAME',
  MALFORMED_PRODUCT_URL: 'MALFORMED_PRODUCT_URL',
  STORE_WITHOUT_HOST: 'STORE_WITHOUT_HOST',
  HOST_MISMATCH: 'HOST_MISMATCH',
  MISSING_FETCHED_AT: 'MISSING_FETCHED_AT',
  FETCHED_AT_IN_FUTURE: 'FETCHED_AT_IN_FUTURE',
});

const CLASS_ORDER = Object.freeze([
  PROVENANCE_CLASSES.VERIFIED,
  PROVENANCE_CLASSES.SEED_UNVERIFIED,
  PROVENANCE_CLASSES.MISSING_LISTING_IDENTIFIER,
  PROVENANCE_CLASSES.MISSING_PRODUCT_URL,
  PROVENANCE_CLASSES.MISSING_SELLER_NAME,
  PROVENANCE_CLASSES.MALFORMED_PRODUCT_URL,
  PROVENANCE_CLASSES.STORE_WITHOUT_HOST,
  PROVENANCE_CLASSES.HOST_MISMATCH,
  PROVENANCE_CLASSES.MISSING_FETCHED_AT,
  PROVENANCE_CLASSES.FETCHED_AT_IN_FUTURE,
]);

/** Non-empty trimmed string, or null. */
function textOrNull(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

/**
 * Lower-cased host of an http(s) URL, `www.` stripped, or null.
 *
 * `new URL` rejects a URL without a scheme. A non-http scheme is malformed too:
 * a `file:` or `javascript:` "product URL" is not a listing.
 *
 * @param {unknown} value
 * @returns {string|null}
 */
function hostOf(value) {
  const raw = textOrNull(value);
  if (raw === null) return null;
  let parsed;
  try {
    parsed = new URL(raw);
  } catch (_error) {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  const host = parsed.hostname.toLowerCase();
  return host.startsWith('www.') ? host.slice(4) : host;
}

/** A Date from a pg value (Date | ISO string), or null when unparseable/absent. */
function dateOrNull(value) {
  if (value === null || value === undefined) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * Classify ONE offer row by the six offer-level conditions.
 *
 * @param {object} offer {
 *   ingestion_record_id, listing_identifier, product_url, seller_name,
 *   fetched_at, store_website_url
 * }
 * @param {{asOf?: Date}} [options]
 * @returns {string} one of PROVENANCE_CLASSES
 */
function classifyOffer(offer, options) {
  const row = offer || {};
  const asOf = (options && options.asOf) || null;

  // 1. A seed (or hand-written) row: no ingestion run behind it.
  if (row.ingestion_record_id === null || row.ingestion_record_id === undefined) {
    return PROVENANCE_CLASSES.SEED_UNVERIFIED;
  }
  // 2. The retailer's own key for the listing.
  if (textOrNull(row.listing_identifier) === null) return PROVENANCE_CLASSES.MISSING_LISTING_IDENTIFIER;
  // 3. A page a human can open.
  const productUrl = textOrNull(row.product_url);
  if (productUrl === null) return PROVENANCE_CLASSES.MISSING_PRODUCT_URL;
  const productHost = hostOf(productUrl);
  if (productHost === null) return PROVENANCE_CLASSES.MALFORMED_PRODUCT_URL;
  // 4. The seller the price belongs to.
  if (textOrNull(row.seller_name) === null) return PROVENANCE_CLASSES.MISSING_SELLER_NAME;
  // 5. The URL must belong to the store it claims. A store with no usable host is
  //    a different problem (its own row needs fixing), never a silent pass.
  const storeHost = hostOf(row.store_website_url);
  if (storeHost === null) return PROVENANCE_CLASSES.STORE_WITHOUT_HOST;
  if (productHost !== storeHost && !productHost.endsWith('.' + storeHost)) {
    return PROVENANCE_CLASSES.HOST_MISMATCH;
  }
  // 6. The observation time.
  const fetchedAt = dateOrNull(row.fetched_at);
  if (fetchedAt === null) return PROVENANCE_CLASSES.MISSING_FETCHED_AT;
  if (asOf instanceof Date && fetchedAt.getTime() > asOf.getTime()) {
    return PROVENANCE_CLASSES.FETCHED_AT_IN_FUTURE;
  }
  return PROVENANCE_CLASSES.VERIFIED;
}

/**
 * Audit the price-observation trail.
 *
 * Every `price_history` row must carry the ingestion record that observed it and
 * an `observed_at` that is present and not in the future.
 *
 * @param {Array<{store_offer_id: string, observed_at: Date|string|null, ingestion_record_id: string|null}>} history
 * @param {{asOf?: Date}} [options]
 * @returns {{total: number, traced: number, untraceable: Array<object>, newest: Date|null, oldest: Date|null}}
 */
function auditObservations(history, options) {
  const rows = Array.isArray(history) ? history : [];
  const asOf = (options && options.asOf) || null;
  const untraceable = [];
  let newest = null;
  let oldest = null;
  let traced = 0;

  for (const row of rows) {
    const observedAt = dateOrNull(row.observed_at);
    const hasRecord = row.ingestion_record_id !== null && row.ingestion_record_id !== undefined;
    const inFuture = observedAt !== null && asOf instanceof Date && observedAt.getTime() > asOf.getTime();
    if (!hasRecord || observedAt === null || inFuture) {
      untraceable.push({
        store_offer_id: row.store_offer_id,
        reason: !hasRecord ? 'NO_INGESTION_RECORD' : observedAt === null ? 'NO_OBSERVED_AT' : 'OBSERVED_AT_IN_FUTURE',
      });
      continue;
    }
    traced += 1;
    if (newest === null || observedAt > newest) newest = observedAt;
    if (oldest === null || observedAt < oldest) oldest = observedAt;
  }

  return { total: rows.length, traced, untraceable, newest, oldest };
}

/** The price-history rows that belong to one offer id. */
function observationsForOffer(history, offerId) {
  if (offerId === null || offerId === undefined || !Array.isArray(history)) return [];
  return history.filter((row) => row && String(row.store_offer_id) === String(offerId));
}

/**
 * The shared VERIFIED check: all six offer conditions plus traceable price
 * history for that offer.
 *
 * @param {object} offer row as classifyOffer takes it, with `id` for history
 * @param {object[]} [history] `price_history` rows
 * @param {{asOf?: Date}} [options]
 * @returns {boolean}
 */
function isOfferVerified(offer, history, options) {
  if (classifyOffer(offer, options) !== PROVENANCE_CLASSES.VERIFIED) return false;
  const rows = observationsForOffer(history, offer && offer.id);
  return auditObservations(rows, options).untraceable.length === 0;
}

module.exports = {
  CLASS_ORDER,
  PROVENANCE_CLASSES,
  auditObservations,
  classifyOffer,
  dateOrNull,
  hostOf,
  isOfferVerified,
  observationsForOffer,
  textOrNull,
};
