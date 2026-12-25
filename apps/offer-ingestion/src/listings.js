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
 *   raw_price           the price EXACTLY as collected         (string|number)
 *   price               parsed MAD amount, 50-100000 MAD range      (number)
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
 * `raw_price` may be a string or a JSON number. A number is parsed and
 * range-checked like any other input; a boolean, object or array rejects the row
 * (`PRICE_UNPARSEABLE`) instead of being stringified into a guessed amount.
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

/** Accepted price bounds, in MAD, inclusive (owner decision 2026-12-24). */
const MIN_PRICE_MAD = 50;
const MAX_PRICE_MAD = 100000;

/**
 * Amount syntax: plain digits; space/NBSP/narrow-NBSP thousands groups of 3
 * with an optional 1-2 digit decimal; both '.' and ',' with valid thousands
 * grouping where the last separator is the decimal; and a repeated single
 * separator with >=2 groups of 3. A single '.' or ',' followed by exactly 3
 * digits is ambiguous and is deliberately absent: it must be rejected, never
 * guessed. Malformed grouping, stray separators and >2 decimals never match.
 */
const AMOUNT_PATTERN =
  '[0-9]{1,3}(?:\\.[0-9]{3})+,[0-9]{1,2}' +
  '|[0-9]{1,3}(?:,[0-9]{3})+\\.[0-9]{1,2}' +
  '|[0-9]{1,3}(?:[ \\u00A0\\u202F][0-9]{3})+(?:[.,][0-9]{1,2})?' +
  '|[0-9]{1,3}(?:\\.[0-9]{3}){2,}' +
  '|[0-9]{1,3}(?:,[0-9]{3}){2,}' +
  '|[0-9]+[.,][0-9]{1,2}' +
  '|[0-9]+';

/** Accepted MAD currency markers, matched case-insensitively. */
const MARKER_PATTERN = 'Dirhams|Dirham|DHS|DH|MAD|\\u062F\\.\\u0645\\.|\\u062F\\.\\u0645';

/**
 * The six accepted shapes, anchored so a marker can only sit at the start or
 * end of the amount, never inside it: the bare amount; '<marker> <amount>' and
 * '<amount> <marker>' with optional whitespace; 'TTC <amount>' and
 * '<amount> TTC' with TTC as a separate token; and '<amount> <marker> TTC'.
 * Exactly one group (the amount) participates in a match.
 */
const PRICE_PATTERN = new RegExp(
  '^(?:' +
    '(' + AMOUNT_PATTERN + ')' +
    '|(?:' + MARKER_PATTERN + ') *(' + AMOUNT_PATTERN + ')' +
    '|(' + AMOUNT_PATTERN + ') *(?:' + MARKER_PATTERN + ')' +
    '|TTC +(' + AMOUNT_PATTERN + ')' +
    '|(' + AMOUNT_PATTERN + ') +TTC' +
    '|(' + AMOUNT_PATTERN + ') *(?:' + MARKER_PATTERN + ') +TTC' +
  ')$',
  'i'
);

/**
 * Parse a MAD price into a finite amount within the accepted range.
 *
 * Accepts the forms a Moroccan retailer actually publishes: '1299', '1 299',
 * '1 299,00', '1,299.00', '1.234,56', '1299 MAD', '1299DH', 'MAD1299',
 * '1 299 Dirhams', 'د.م. 1299', 'TTC 1299', '1299 TTC', '1299 MAD TTC', and a
 * JSON number. The accepted markers (any case) are MAD, DH, DHS, Dirham,
 * Dirhams and the Arabic د.م or د.م. (optional trailing dot); TTC is accepted
 * only as a separate token, whitespace before it never optional when the
 * amount precedes it. Any other currency marker, symbol, glued or misplaced
 * marker, duplicate or mixed marker, unapproved ordering, leftover text,
 * ambiguous single-separator group of 3 or malformed separator use is
 * rejected, never stripped or guessed. A well-formed amount outside
 * 50-100000 MAD (inclusive) is PRICE_OUT_OF_RANGE; the format is checked
 * first, so only a syntactically valid amount can reach the range verdict,
 * including a digit string whose value overflows to Infinity.
 *
 * @returns {{ ok: boolean, amount: number|null, reason: string|null }}
 */
function parseMadAmount(raw) {
  if (raw === null || raw === undefined) {
    return priceFailure('PRICE_EMPTY');
  }
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) {
      return priceFailure('PRICE_UNPARSEABLE');
    }
    if (raw <= 0) {
      return priceFailure('PRICE_NOT_POSITIVE');
    }
    return priceInRange(raw);
  }
  if (typeof raw !== 'string') {
    return priceFailure('PRICE_UNPARSEABLE');
  }
  const s = raw.trim();
  if (s === '') {
    return priceFailure('PRICE_EMPTY');
  }
  if (s.includes('-')) {
    return priceFailure('PRICE_NOT_POSITIVE');
  }
  const match = PRICE_PATTERN.exec(s);
  if (!match) {
    return priceFailure('PRICE_UNPARSEABLE');
  }
  const amount = toNumericAmount(match.slice(1).find((group) => group !== undefined));
  // The grammar matched, so the format is valid: an amount that overflows
  // Number() to Infinity falls through to the range verdict below.
  if (amount <= 0) {
    return priceFailure('PRICE_NOT_POSITIVE');
  }
  return priceInRange(amount);
}

function priceFailure(reason) {
  return { ok: false, amount: null, reason };
}

function priceInRange(amount) {
  if (amount < MIN_PRICE_MAD || amount > MAX_PRICE_MAD) {
    return priceFailure('PRICE_OUT_OF_RANGE');
  }
  return { ok: true, amount, reason: null };
}

/**
 * Convert an AMOUNT_PATTERN-matched string to a number. The grammar already
 * pinned which separator is the decimal, so this only removes thousands
 * separators and points the decimal at '.'.
 */
function toNumericAmount(amountStr) {
  let s = amountStr.replace(/[ \u00A0\u202F]/g, '');
  const hasDot = s.includes('.');
  const hasComma = s.includes(',');
  if (hasDot && hasComma) {
    const decimal = s.lastIndexOf('.') > s.lastIndexOf(',') ? '.' : ',';
    s = s.split(decimal === '.' ? ',' : '.').join('');
    if (decimal === ',') s = s.replace(',', '.');
  } else if (hasComma) {
    const parts = s.split(',');
    if (parts.length === 2 && parts[1].length <= 2) {
      s = parts.join('.');
    } else {
      s = parts.join('');
    }
  } else if (hasDot && s.split('.').length > 2) {
    s = s.split('.').join('');
  }
  return Number(s);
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
      // A JSON number raw_price is typed input, not a missing string: it is
      // parsed, range-checked and reported by parseMadAmount below.
      if (field === 'raw_price' && typeof row[field] === 'number') continue;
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
