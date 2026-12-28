'use strict';

/**
 * apps/api/src/routes/helpers.js - pure helpers shared by the route modules.
 *
 * R-46: `toNumberOrNull`, `toIsoOrNull`, `fieldError` and the offer-class price
 * status check used to be copied into catalog.js, presets.js and
 * recommendations.js. Keeping one copy of each stops a conversion or a 422
 * envelope from drifting between routes.
 *
 * Boundary: HTTP-adjacent pure functions only - no SQL, no engine import, no
 * Fastify dependency.
 */

/** pg returns a NUMERIC as a string; a missing value stays null, never 0. */
function toNumberOrNull(value) {
  if (value === null || value === undefined || value === '') {
    return null;
  }
  const numeric = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

/** Normalize a timestamp (Date or string) to an ISO string, or null. */
function toIsoOrNull(value) {
  if (value === null || value === undefined) {
    return null;
  }
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

/** 422 body for a value outside the advertised vocabulary. */
function fieldError(field, message) {
  return {
    error: 'VALIDATION_ERROR',
    message: 'Request validation failed',
    details: [{ field, message }],
  };
}

/**
 * Price provenance for a list of offer classes.
 *
 * 'verified' only when EVERY class is exactly VERIFIED; anything else (a
 * missing or unrecognized class included) is 'indicative'. Fail-safe by
 * direction: an unknown provenance must never be advertised as verified. The
 * empty-list outcome is the caller's: catalog and presets return null when
 * there is no price to claim, recommendations keep their 'verified' for an
 * empty component set.
 *
 * @param {string[]} classes offer_class values
 * @returns {'verified'|'indicative'}
 */
function priceStatusForOfferClasses(classes) {
  return classes.every((value) => value === 'VERIFIED') ? 'verified' : 'indicative';
}

module.exports = {
  toNumberOrNull,
  toIsoOrNull,
  fieldError,
  priceStatusForOfferClasses,
};
