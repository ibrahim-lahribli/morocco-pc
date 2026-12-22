/**
 * Ingestion — normalized listing shape, MAD price parsing and validation.
 *
 * Boundary: turns raw adapter rows (CSV/JSON fields as strings) into validated,
 * normalized listing records. PURE: no DB, no network, no clock reads — the
 * caller supplies `now` so validation is deterministic and testable.
 *
 * A normalized listing is the ingestion-layer input contract shared by every
 * adapter (docs/PIPELINE_DESIGN.md section 2.3):
 *
 *   source              adapter/source name, e.g. 'manual'          (string)
 *   store_name          must resolve to an existing store.name      (string)
 *   seller              the seller named by the file, never derived (string|null)
 *   listing_identifier  retailer-side stable id (SKU or canonical URL) (string)
 *   product_url         source URL, reused as store_offer.product_url (string|null)
 *   raw_price           the price EXACTLY as collected              (string)
 *   price               parsed MAD amount, finite and > 0           (number)
 *   currency            ISO-ish currency code, must equal expected  (string)
 *   availability        free text; 'OUT_OF_STOCK' is the engine's sentinel (string)
 *   observed_at         ISO timestamp, never in the future          (string)
 *   title               listing title, used for matching            (string|null)
 *   sku                 retailer SKU, used for matching             (string|null)
 *   mpn                 manufacturer part number, used for matching (string|null)
 *   product_slug        catalogue product slug - curated identity  (string|null)
 *   variant_sku         catalogue variant sku - curated identity   (string|null)
 *   source_note         where/when the row was collected            (string|null) *     raw_data            original row object, kept for staging       (object)
 *     line                1-based source line/index, for reports        (number)
 *
 * `seller` is the only source of a `store_offer.seller_name`. It is never derived
 * from `store_name` or any other field: absent or whitespace-only normalizes to
 * null, and a null seller keeps the offer out of VERIFIED (condition 4 of
 * `apps/offer-ingestion/gates/offer-verified.js`) - an unproven seller is a
 * finding, not something to repair here. A `seller` that is neither a string nor
 * absent is malformed input and rejects the row (`SELLER_NOT_A_STRING`); it is
 * never stringified, because `123` or `[object Object]` would satisfy condition 4
 * as seller evidence the file never stated.
 *
 * `product_url` is the source link reused as `store_offer.product_url`. An absent,
 * null or blank value normalizes to null and a string is trimmed. A `product_url`
 * that is not a string (a JSON number, boolean, object or array) rejects the row
 * (`PRODUCT_URL_NOT_A_STRING`) instead of being stringified into a link. No URL
 * format validation is done here.
 *
 * Validation never silently drops or repairs a row: every rejected row is
 * returned with its line number and one or more { field, reason } errors.
 */

'use strict';

const DEFAULT_CURRENCY = 'MAD';

/** Row fields that must be present and non-empty. */
const REQUIRED_FIELDS = [
  'source',
  'store_name',
  'listing_identifier',
  'raw_price',
  'currency',
  'availability',
  'observed_at',
];

/** Optional fields, defaulted to null when absent. */
const OPTIONAL_FIELDS = ['product_url', 'title', 'sku', 'mpn', 'source_note', 'product_slug', 'variant_sku', 'seller'];

/**
 * Parse a MAD price string into a finite positive number.
 *
 * Accepts the forms a Moroccan retailer actually publishes: '1 299',
 * '1 299,00', '1,299.00', '1.234,56', '1299', '1299 MAD', '1 299 DH'.
 * The only currency markers accepted are MAD, DH, DHS and د.م. (with optional
 * trailing dot). Spaces (including non-breaking) are thousands separators. When
 * both '.' and ',' appear the LAST one is the decimal separator; with a single
 * separator a group of exactly 3 trailing digits is read as thousands,
 * otherwise as a decimal. Any other currency marker, symbol or letter left after
 * removing an accepted MAD marker is rejected, never stripped or guessed.
 *
 * @returns {{ ok: boolean, amount: number|null, reason: string|null }}
 */
function parseMadAmount(raw) {
  if (raw === null || raw === undefined) {
    return { ok: false, amount: null, reason: 'PRICE_EMPTY' };
  }
  let s = String(raw).trim();
  if (s === '') {
    return { ok: false, amount: null, reason: 'PRICE_EMPTY' };
  }
  s = s.replace(/MAD|DHS?|د\.م\.?/gi, '').trim();
  if (s.includes('-')) {
    return { ok: false, amount: null, reason: 'PRICE_NOT_POSITIVE' };
  }
  if (!/^[0-9.,\s\u00A0\u202F]+$/.test(s)) {
    return { ok: false, amount: null, reason: 'PRICE_UNPARSEABLE' };
  }
  s = s.replace(/[\s\u00A0\u202F]/g, '');
  if (s === '') {
    return { ok: false, amount: null, reason: 'PRICE_UNPARSEABLE' };
  }

  const hasDot = s.includes('.');
  const hasComma = s.includes(',');
  let normalized = s;

  if (hasDot && hasComma) {
    const lastDot = s.lastIndexOf('.');
    const lastComma = s.lastIndexOf(',');
    const decimal = lastDot > lastComma ? '.' : ',';
    const thousands = decimal === '.' ? ',' : '.';
    normalized = s.split(thousands).join('');
    if (decimal === ',') normalized = normalized.replace(',', '.');
  } else if (hasComma) {
    const parts = s.split(',');
    if (parts.length === 2 && parts[1].length > 0 && parts[1].length <= 2) {
      normalized = parts[0] + '.' + parts[1];
    } else {
      normalized = s.split(',').join('');
    }
  } else if (hasDot) {
    const parts = s.split('.');
    const looksLikeThousands = parts.length > 2 || (parts.length === 2 && parts[1].length === 3);
    if (looksLikeThousands) normalized = s.split('.').join('');
  }

  const amount = Number(normalized);
  if (!Number.isFinite(amount)) {
    return { ok: false, amount: null, reason: 'PRICE_UNPARSEABLE' };
  }
  if (amount <= 0) {
    return { ok: false, amount: null, reason: 'PRICE_NOT_POSITIVE' };
  }
  return { ok: true, amount, reason: null };
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim() !== '';
}

function toNullableString(value) {
  if (value === null || value === undefined) return null;
  const s = String(value).trim();
  return s === '' ? null : s;
}

function pushError(errors, field, reason) {
  errors.push({ field, reason });
}

/**
 * Validate and normalize a set of raw rows.
 *
 * @param {Array<object>} rows raw rows; each may carry `__line` (1-based).
 * @param {object} ctx
 *   @param {Date|string} ctx.now       validation reference time
 *   @param {string}      [ctx.expectedCurrency='MAD']
 *   @param {Set<string>} [ctx.knownStores] known store names (trimmed exact match)
 * @returns {{ valid: Array<object>, invalid: Array<{line:number, errors:Array<{field:string,reason:string}>}> }}
 */
function validateListings(rows, ctx) {
  const options = ctx || {};
  const expectedCurrency = options.expectedCurrency || DEFAULT_CURRENCY;
  const knownStores = options.knownStores || null;
  const nowMs = options.now instanceof Date ? options.now.getTime() : new Date(options.now).getTime();

  const valid = [];
  const invalid = [];
  const seenIdentifiers = new Set();

  rows.forEach((row, index) => {
    const line = typeof row.__line === 'number' ? row.__line : index + 1;
    const errors = [];

    for (const field of REQUIRED_FIELDS) {
      if (!isNonEmptyString(row[field])) pushError(errors, field, 'REQUIRED');
    }

    const priceResult = parseMadAmount(row.raw_price);
    if (!priceResult.ok) pushError(errors, 'raw_price', priceResult.reason);

    if (isNonEmptyString(row.currency) && String(row.currency).trim() !== expectedCurrency) {
      pushError(errors, 'currency', 'UNKNOWN_CURRENCY');
    }

    if (isNonEmptyString(row.store_name) && knownStores && !knownStores.has(String(row.store_name).trim())) {
      pushError(errors, 'store_name', 'UNKNOWN_STORE');
    }

    if (row.seller !== undefined && row.seller !== null && typeof row.seller !== 'string') {
      pushError(errors, 'seller', 'SELLER_NOT_A_STRING');
    }

    if (row.product_url !== undefined && row.product_url !== null && typeof row.product_url !== 'string') {
      pushError(errors, 'product_url', 'PRODUCT_URL_NOT_A_STRING');
    }

    let observedAt = null;
    if (isNonEmptyString(row.observed_at)) {
      const parsed = new Date(String(row.observed_at).trim());
      if (Number.isNaN(parsed.getTime())) {
        pushError(errors, 'observed_at', 'UNPARSEABLE_TIMESTAMP');
      } else if (Number.isFinite(nowMs) && parsed.getTime() > nowMs) {
        pushError(errors, 'observed_at', 'OBSERVED_AT_IN_FUTURE');
      } else {
        observedAt = parsed.toISOString();
      }
    }

    const identifier = isNonEmptyString(row.listing_identifier)
      ? String(row.listing_identifier).trim()
      : null;
    if (identifier !== null) {
      if (seenIdentifiers.has(identifier)) {
        pushError(errors, 'listing_identifier', 'DUPLICATE_LISTING_IDENTIFIER');
      } else {
        seenIdentifiers.add(identifier);
      }
    }

    if (errors.length > 0) {
      invalid.push({ line, errors });
      return;
    }

    valid.push(Object.freeze({
      line,
      source: String(row.source).trim(),
      store_name: String(row.store_name).trim(),
      seller: toNullableString(row.seller),
      listing_identifier: identifier,
      product_url: toNullableString(row.product_url),
      raw_price: String(row.raw_price),
      price: priceResult.amount,
      currency: String(row.currency).trim(),
      availability: String(row.availability).trim(),
      observed_at: observedAt,
      title: toNullableString(row.title),
      sku: toNullableString(row.sku),
      mpn: toNullableString(row.mpn),
      product_slug: toNullableString(row.product_slug),
      variant_sku: toNullableString(row.variant_sku),
      source_note: toNullableString(row.source_note),
      raw_data: row.raw_data && typeof row.raw_data === 'object' ? row.raw_data : null,
    }));
  });

  return { valid, invalid };
}

module.exports = {
  DEFAULT_CURRENCY,
  REQUIRED_FIELDS,
  OPTIONAL_FIELDS,
  parseMadAmount,
  validateListings,
};
