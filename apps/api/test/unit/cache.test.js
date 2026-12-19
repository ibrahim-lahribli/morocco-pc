'use strict';

/**
 * apps/api/test/unit/cache.test.js - the v1.11 HTTP cache headers.
 *
 * FOUR GETs are cacheable: the catalog list, the product detail, the price
 * history and the presets ribbon. Everything else is not - a POST, a swap and a
 * recommendation GET answer facts that must not sit in a shared cache, and an
 * ERROR must never be cached, because a short-lived 404 or 503 would outlive
 * the condition that produced it.
 *
 * The tests drive the real routes with stubs, so what is pinned is the served
 * headers and the 304, not an internal helper call.
 */

const test = require('node:test');
const assert = require('node:assert/strict');

const stub = require('../helpers/stub');
const { CACHE_CONTROL, CACHE_CONTROL_STALE, etagFor, ifNoneMatchMatches } = require('../../src/cache');

const PRODUCT = { slug: 'rtx-4060-8gb', display_name: 'RTX 4060 8GB', category: 'GPU', image_url: null };

function appWithCatalog() {
  return stub.createTestApp({
    repository: stub.createRepositoryStub({
      async selectCatalogProducts() {
        return [{
          id: 'p-1',
          slug: 'rtx-4060-8gb',
          display_name: 'RTX 4060 8GB',
          category: 'GPU',
          from_price: '3200.00',
          offer_class: 'SEED_UNVERIFIED',
          variants: [],
          image_url: null,
        }];
      },
      async readCatalogProduct(_db, key) {
        if (key.slug !== PRODUCT.slug) {
          return { found: false };
        }
        return { found: true, product: PRODUCT, offers: [], specs: { tdp_watts: 115 } };
      },
      async readPriceHistory() {
        return { found: true, product: PRODUCT, points: [] };
      },
    }),
  });
}

test('the four cacheable GETs send Cache-Control and an ETag', async () => {
  const app = appWithCatalog();

  for (const url of [
    '/v1/catalog/products',
    '/v1/catalog/products/rtx-4060-8gb',
    '/v1/catalog/products/rtx-4060-8gb/price-history',
    '/v1/presets?use_case=GAMING&currency=MAD',
  ]) {
    const response = await app.inject({ method: 'GET', url });
    assert.equal(response.statusCode, 200, url);
    assert.equal(response.headers['cache-control'], CACHE_CONTROL, url + ' sends the one policy');
    assert.match(response.headers.etag, /^W\/"[0-9a-f]{40}"$/, url + ' sends a weak quoted ETag');
  }

  await app.close();
});

test('If-None-Match with the served ETag is a bodiless 304 that keeps the cache headers', async () => {
  const app = appWithCatalog();
  const first = await app.inject({ method: 'GET', url: '/v1/catalog/products' });
  const etag = first.headers.etag;

  const second = await app.inject({
    method: 'GET',
    url: '/v1/catalog/products',
    headers: { 'if-none-match': etag },
  });
  assert.equal(second.statusCode, 304);
  assert.equal(second.body, '');
  assert.equal(second.headers.etag, etag);
  assert.equal(second.headers['cache-control'], CACHE_CONTROL);

  // A strong form of a weak validator compares equal for a GET, and a list may
  // carry several tags.
  const weak = await app.inject({
    method: 'GET',
    url: '/v1/catalog/products',
    headers: { 'if-none-match': '"nope", ' + etag.slice(2) },
  });
  assert.equal(weak.statusCode, 304);

  // Duplicate If-None-Match headers still match as a comma-separated list and
  // must not fail the request-header schema.
  const duplicated = await app.inject({
    method: 'GET',
    url: '/v1/catalog/products',
    headers: { 'if-none-match': [etag, '"different"'] },
  });
  assert.equal(duplicated.statusCode, 304);
  assert.equal(duplicated.body, '');

  // `*` matches any current representation, so the body is not re-sent.
  const wildcard = await app.inject({
    method: 'GET',
    url: '/v1/catalog/products',
    headers: { 'if-none-match': '*' },
  });
  assert.equal(wildcard.statusCode, 304);
  assert.equal(wildcard.body, '');

  // A different tag is a miss, and the full body comes back.
  const missed = await app.inject({
    method: 'GET',
    url: '/v1/catalog/products',
    headers: { 'if-none-match': '"different"' },
  });
  assert.equal(missed.statusCode, 200);
  assert.ok(missed.body.length > 0);

  await app.close();
});

test('a stale presets shelf sends a shorter max-age and a different ETag than the fresh shelf', async () => {
  // The two answers describe different shelves, so a client holding the fresh
  // bytes must not be told 304 for the stale ones. The body carries `stale` and
  // the other `catalog_version`, so the weak tag changes with it.
  const row = {
    budget_amount: '8000.00',
    recommendation_id: '11111111-1111-4111-8111-111111111111',
    generated_at: new Date('2026-10-16T09:00:00.000Z'),
    build_score: '61.25',
    build_count: 1,
    rank1_component_count: 8,
    rank1_unverified_count: 0,
  };
  const STALE_VERSION = 'f'.repeat(32);
  const freshApp = stub.createTestApp({
    repository: stub.createRepositoryStub({ async selectPresets() { return [row]; } }),
  });
  const staleApp = stub.createTestApp({
    repository: stub.createRepositoryStub({
      async selectPresets(_db, key) {
        return key.catalogVersion === STALE_VERSION ? [row] : [];
      },
      async selectPreviousPresetVersion() {
        return STALE_VERSION;
      },
    }),
  });
  const url = '/v1/presets?use_case=GAMING&currency=MAD';

  const fresh = await freshApp.inject({ method: 'GET', url });
  const stale = await staleApp.inject({ method: 'GET', url });
  assert.equal(fresh.statusCode, 200);
  assert.equal(stale.statusCode, 200);
  assert.equal(fresh.headers['cache-control'], CACHE_CONTROL);
  assert.equal(stale.headers['cache-control'], CACHE_CONTROL_STALE, 'a stale shelf is fresh for less time');
  assert.notEqual(fresh.headers.etag, stale.headers.etag, 'the two shelves are different representations');
  assert.equal(fresh.json().stale, false);
  assert.equal(stale.json().stale, true);

  // Each tag revalidates its own representation with a bodiless 304 and keeps
  // the cache policy it was served with.
  for (const [app, response, policy] of [
    [freshApp, fresh, CACHE_CONTROL],
    [staleApp, stale, CACHE_CONTROL_STALE],
  ]) {
    const again = await app.inject({
      method: 'GET',
      url,
      headers: { 'if-none-match': response.headers.etag },
    });
    assert.equal(again.statusCode, 304);
    assert.equal(again.body, '');
    assert.equal(again.headers['cache-control'], policy);
    assert.equal(again.headers.etag, response.headers.etag);
  }

  await freshApp.close();
  await staleApp.close();
});

test('the ETag is a content hash: same bytes, same tag; different bytes, different tag', () => {
  assert.equal(etagFor({ a: 1 }), etagFor({ a: 1 }));
  assert.notEqual(etagFor({ a: 1 }), etagFor({ a: 2 }));
  assert.equal(ifNoneMatchMatches(undefined, '"x"'), false);
  assert.equal(ifNoneMatchMatches('"x"', '"x"'), true);
  assert.equal(ifNoneMatchMatches('W/"x"', '"x"'), true);
  assert.equal(ifNoneMatchMatches('"y", "x"', '"x"'), true);
  assert.equal(ifNoneMatchMatches('*', '"x"'), true);
  assert.equal(ifNoneMatchMatches(' * ', '"x"'), true);
  assert.equal(ifNoneMatchMatches('"x"', 'W/"x"'), true);
});

test('an error is never cached: 404 and 422 carry no cache headers', async () => {
  const app = appWithCatalog();

  const missing = await app.inject({ method: 'GET', url: '/v1/catalog/products/unknown' });
  assert.equal(missing.statusCode, 404);
  assert.equal(missing.headers['cache-control'], undefined);
  assert.equal(missing.headers.etag, undefined);

  const invalid = await app.inject({ method: 'GET', url: '/v1/catalog/products?limit=0' });
  assert.equal(invalid.statusCode, 422);
  assert.equal(invalid.headers['cache-control'], undefined);
  assert.equal(invalid.headers.etag, undefined);

  await app.close();
});

test('a POST, a recommendation GET and a swap route are never cached', async () => {
  const app = stub.createTestApp();

  const post = await app.inject({
    method: 'POST',
    url: '/v1/recommendations',
    payload: stub.validBody(),
  });
  assert.equal(post.statusCode, 201);
  assert.equal(post.headers['cache-control'], undefined);
  assert.equal(post.headers.etag, undefined);

  const id = post.json().id;
  const get = await app.inject({ method: 'GET', url: '/v1/recommendations/' + id });
  assert.equal(get.statusCode, 200);
  assert.equal(get.headers['cache-control'], undefined);
  assert.equal(get.headers.etag, undefined);

  const swap = await app.inject({
    method: 'GET',
    url: '/v1/recommendations/' + id + '/builds/1/swap-preview?role=CPU&product_id=p-cpu-2',
  });
  assert.equal(swap.headers['cache-control'], undefined, 'a preview is not a cacheable read');
  assert.equal(swap.headers.etag, undefined);

  await app.close();
});
