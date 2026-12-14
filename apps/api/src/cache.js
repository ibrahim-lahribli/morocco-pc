'use strict';

/**
 * apps/api/src/cache.js - HTTP cache headers for the read-only GET surface.
 *
 * ONLY THE FOUR PUBLIC READS ARE CACHEABLE (contract v1.11): the catalog list,
 * the product detail, the price history and the presets ribbon. A POST, a swap
 * preview or a swap commit is never cached - the first two can be expensive and
 * the third mutates - and an ERROR is never cached, because a short-lived 404
 * or 503 would outlive the condition that caused it.
 *
 * THE ETAG IS WEAK, not strong. The hash is taken over the JSON value the
 * handler passes in; the response is then serialized by the route's schema, so
 * the tag does not name the exact wire bytes. A WEAK validator (`W/"..."`) is
 * the honest form: it still changes with the value, a GET compares it weakly,
 * and a client's `If-None-Match` is answered with 304 and no body.
 *
 * `stale-while-revalidate` is short on purpose: the catalog is seed data today
 * (Decision 35), so a 30 second fresh window cannot advertise a price the
 * database never held for long, and the stale window keeps a burst of readers
 * off the pool without serving a 6-hour-old price.
 */

const { createHash } = require('node:crypto');

/** The one Cache-Control value a FRESH cacheable GET serves. */
const CACHE_CONTROL = 'public, max-age=30, stale-while-revalidate=120';

/**
 * A STALE shelf is still useful, but it must not look fresh for as long: its
 * max-age is 10 seconds instead of 30 (contract v1.12, R-27). The
 * stale-while-revalidate window is the same - the shelf is already stale, so
 * the extra 120 seconds only keep a burst of readers off the pool. The ETag
 * differs from the fresh shelf's because the body differs, so a client that
 * has the fresh bytes is never told 304 for the stale ones, and the reverse.
 */
const CACHE_CONTROL_STALE = 'public, max-age=10, stale-while-revalidate=120';

/**
 * The headers the cacheable 200 responses declare in OpenAPI. Both are
 * OPTIONAL response headers: a client that ignores caching loses nothing.
 */
const CACHEABLE_HEADERS_SCHEMA = Object.freeze({
  ETag: { type: 'string' },
  'Cache-Control': { type: 'string' },
});

/**
 * A weak entity tag for one JSON value.
 *
 * Weak on purpose: the value is hashed before the route's serializer produces
 * the wire bytes, so two byte-different serializations of the same value share
 * this tag. `W/` says exactly that.
 *
 * @param {unknown} body the value the handler is about to send
 * @returns {string} a quoted, weak ETag
 */
function etagFor(body) {
  return 'W/"' + createHash('sha1').update(JSON.stringify(body)).digest('hex') + '"';
}

/**
 * Does an `If-None-Match` header name this tag?
 *
 * The header is a comma-separated list, the weak marker `W/` is ignored on
 * both sides (a GET compares weakly), and `*` matches any current
 * representation. This helper is reached only on a successful read, so a
 * representation always exists. A malformed header simply does not match,
 * which is the safe direction: the full 200 is served.
 *
 * @param {string|undefined} header the raw `If-None-Match` value
 * @param {string} etag the response's own tag
 * @returns {boolean}
 */
function ifNoneMatchMatches(header, etag) {
  if (typeof header !== 'string') {
    return false;
  }
  const trimmed = header.trim();
  if (trimmed === '*') {
    return true;
  }
  const normalize = (value) => value.trim().replace(/^W\//, '');
  return trimmed
    .split(',')
    .map(normalize)
    .includes(normalize(etag));
}

/**
 * Send a 200 with cache headers, or a 304 when the caller already has these
 * bytes. The caller must only use this on a successful read: a route that
 * answers 404 or 422 through `reply.code(...).send(...)` never reaches here.
 *
 * @param {object} request the Fastify request (for `If-None-Match`)
 * @param {object} reply the Fastify reply
 * @param {object} body the response body
 * @param {object} [options] `cacheControl` overrides the fresh policy; the
 *   presets route uses it for a stale shelf (contract v1.12)
 * @returns {object} the reply
 */
function sendCacheable(request, reply, body, options) {
  const etag = etagFor(body);
  const cacheControl = options && options.cacheControl ? options.cacheControl : CACHE_CONTROL;
  reply.header('Cache-Control', cacheControl).header('ETag', etag);
  if (ifNoneMatchMatches(request.headers['if-none-match'], etag)) {
    return reply.code(304).send();
  }
  return reply.code(200).send(body);
}

module.exports = {
  CACHE_CONTROL,
  CACHE_CONTROL_STALE,
  CACHEABLE_HEADERS_SCHEMA,
  etagFor,
  ifNoneMatchMatches,
  sendCacheable,
};
