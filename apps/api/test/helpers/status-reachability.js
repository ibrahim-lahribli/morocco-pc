'use strict';

/**
 * apps/api/test/helpers/status-reachability.js - one DB-free provocation for
 * every (operation, status) pair the served contract declares.
 *
 * The table is keyed by "METHOD /path" and then by the declared status code,
 * and every value is a function that drives the real Fastify app through
 * `app.inject` and returns that response. The companion test fails when a
 * declared pair has no entry, when an entry names a status the contract no
 * longer declares, and when an exception is stale or already has an entry.
 * An exception is allowed only for a pair that cannot be provoked DB-free, and
 * it must name a one-line reason.
 */

const stub = require('./stub');

const QUERY_ID = stub.QUERY_ROW.id;
const CPU_PRODUCT = '11111111-1111-4111-8111-000000000001';
const SWAP_URL = '/v1/recommendations/' + QUERY_ID + '/builds/1/swap';
const PREVIEW_URL = '/v1/recommendations/' + QUERY_ID + '/builds/1/swap-preview?role=CPU&product_id=' + CPU_PRODUCT;

const PRODUCT = Object.freeze({
  slug: 'rtx-4060-8gb',
  display_name: 'RTX 4060 8GB',
  category: 'GPU',
  image_url: null,
});

const CATALOG_ROW = Object.freeze({
  id: 'p-1',
  slug: 'rtx-4060-8gb',
  display_name: 'RTX 4060 8GB',
  category: 'GPU',
  from_price: '3200.00',
  offer_class: 'SEED_UNVERIFIED',
  variants: [],
  image_url: null,
});

function swapBody(overrides) {
  return Object.assign({ role: 'CPU', product_id: CPU_PRODUCT }, overrides || {});
}

function repository(overrides) {
  return stub.createRepositoryStub(overrides);
}

function catalogFoundRepository() {
  return repository({
    async selectCatalogProducts() {
      return [CATALOG_ROW];
    },
    async readCatalogProduct() {
      return { found: true, product: PRODUCT, offers: [], specs: {} };
    },
    async readPriceHistory() {
      return { found: true, product: PRODUCT, points: [] };
    },
  });
}

function buildRepository() {
  return repository({
    async readBuildForSwap(_db, _queryId, rank) {
      return { found: true, build: Object.assign({}, stub.SWAP_BUILD, { rank }) };
    },
  });
}

function noModelRepository() {
  return repository({
    async selectActiveScoringModel() {
      return null;
    },
  });
}

function repositoryThrowing(method) {
  return repository({
    [method]: async function throwing() {
      throw new Error('stubbed repository failure');
    },
  });
}

function engineThrowing() {
  return stub.createEngineStub(async function throwing() {
    throw new Error('stubbed engine failure');
  });
}

function engineEmptyPool() {
  return stub.createEngineStub(async function emptyPool() {
    const error = new Error('no candidates');
    error.code = 'EMPTY_CANDIDATE_POOL';
    throw error;
  });
}

function zeroBuildRepository() {
  return repository({
    async readRecommendationResult() {
      return {
        found: true,
        query: Object.assign({}, stub.QUERY_ROW, { budget_floor: null }),
        rows: [],
      };
    },
  });
}

/** A function that injects one request into a fresh app and returns the response. */
function request(spec, appOptions) {
  return async function provokeStatus() {
    const app = stub.createTestApp(appOptions);
    try {
      return await app.inject(spec);
    } finally {
      await app.close();
    }
  };
}

/** A function that repeats one request until the per-route limiter answers 429. */
function rateLimited(spec, appOptions) {
  return async function provokeRateLimited() {
    const app = stub.createTestApp(appOptions);
    try {
      for (let index = 0; index < 200; index += 1) {
        const response = await app.inject(spec);
        if (response.statusCode === 429) {
          return response;
        }
      }
      throw new Error('the request was never rate limited');
    } finally {
      await app.close();
    }
  };
}

const POST_RECOMMENDATION_OK = { method: 'POST', url: '/v1/recommendations', payload: stub.validBody() };

const REACHABILITY = Object.freeze({
  'GET /v1/catalog/products': Object.freeze({
    200: request({ method: 'GET', url: '/v1/catalog/products' }),
    304: request({ method: 'GET', url: '/v1/catalog/products', headers: { 'if-none-match': '*' } }),
    422: request({ method: 'GET', url: '/v1/catalog/products?limit=0' }),
    429: rateLimited({ method: 'GET', url: '/v1/catalog/products' }),
    500: request(
      { method: 'GET', url: '/v1/catalog/products' },
      { repository: repositoryThrowing('selectCatalogProducts') }
    ),
  }),
  'GET /v1/catalog/products/{slug}': Object.freeze({
    200: request({ method: 'GET', url: '/v1/catalog/products/rtx-4060-8gb' }, { repository: catalogFoundRepository() }),
    304: request(
      { method: 'GET', url: '/v1/catalog/products/rtx-4060-8gb', headers: { 'if-none-match': '*' } },
      { repository: catalogFoundRepository() }
    ),
    404: request({ method: 'GET', url: '/v1/catalog/products/unknown' }),
    422: request({ method: 'GET', url: '/v1/catalog/products/' + 'a'.repeat(201) }),
    429: rateLimited({ method: 'GET', url: '/v1/catalog/products/rtx-4060-8gb' }),
    500: request(
      { method: 'GET', url: '/v1/catalog/products/rtx-4060-8gb' },
      { repository: repositoryThrowing('readCatalogProduct') }
    ),
  }),
  'GET /v1/catalog/products/{slug}/price-history': Object.freeze({
    200: request(
      { method: 'GET', url: '/v1/catalog/products/rtx-4060-8gb/price-history' },
      { repository: catalogFoundRepository() }
    ),
    304: request(
      { method: 'GET', url: '/v1/catalog/products/rtx-4060-8gb/price-history', headers: { 'if-none-match': '*' } },
      { repository: catalogFoundRepository() }
    ),
    404: request(
      { method: 'GET', url: '/v1/catalog/products/unknown/price-history' },
      { repository: repository({ async readPriceHistory() { return { found: false }; } }) }
    ),
    422: request({ method: 'GET', url: '/v1/catalog/products/' + 'a'.repeat(201) + '/price-history' }),
    429: rateLimited({ method: 'GET', url: '/v1/catalog/products/rtx-4060-8gb/price-history' }),
    500: request(
      { method: 'GET', url: '/v1/catalog/products/rtx-4060-8gb/price-history' },
      { repository: repositoryThrowing('readPriceHistory') }
    ),
  }),
  'GET /v1/health': Object.freeze({
    200: request({ method: 'GET', url: '/v1/health' }),
    429: rateLimited({ method: 'GET', url: '/v1/health' }),
  }),
  'GET /v1/meta/options': Object.freeze({
    200: request({ method: 'GET', url: '/v1/meta/options' }),
    429: rateLimited({ method: 'GET', url: '/v1/meta/options' }),
    500: request(
      { method: 'GET', url: '/v1/meta/options' },
      { repository: repositoryThrowing('selectActiveScoringModel') }
    ),
    503: request({ method: 'GET', url: '/v1/meta/options' }, { repository: noModelRepository() }),
  }),
  'GET /v1/presets': Object.freeze({
    200: request({ method: 'GET', url: '/v1/presets?use_case=GAMING&currency=MAD' }),
    304: request({
      method: 'GET',
      url: '/v1/presets?use_case=GAMING&currency=MAD',
      headers: { 'if-none-match': '*' },
    }),
    422: request({ method: 'GET', url: '/v1/presets?use_case=OFFICE&currency=MAD' }),
    429: rateLimited({ method: 'GET', url: '/v1/presets?use_case=GAMING&currency=MAD' }),
    500: request(
      { method: 'GET', url: '/v1/presets?use_case=GAMING&currency=MAD' },
      { repository: repositoryThrowing('selectActiveScoringModel') }
    ),
    503: request(
      { method: 'GET', url: '/v1/presets?use_case=GAMING&currency=MAD' },
      { repository: noModelRepository() }
    ),
  }),
  'POST /v1/recommendations': Object.freeze({
    200: request(POST_RECOMMENDATION_OK, { repository: zeroBuildRepository(), engine: engineEmptyPool() }),
    201: request(POST_RECOMMENDATION_OK),
    400: request({
      method: 'POST',
      url: '/v1/recommendations',
      headers: { 'content-type': 'application/json' },
      payload: '{"budget_amount":',
    }),
    413: request({
      method: 'POST',
      url: '/v1/recommendations',
      payload: stub.validBody({ padding: 'x'.repeat(20000) }),
    }),
    415: request({
      method: 'POST',
      url: '/v1/recommendations',
      headers: { 'content-type': 'text/plain' },
      payload: JSON.stringify(stub.validBody()),
    }),
    422: request({ method: 'POST', url: '/v1/recommendations', payload: { budget_amount: 20000, currency: 'MAD' } }),
    429: rateLimited(POST_RECOMMENDATION_OK),
    500: request(POST_RECOMMENDATION_OK, { engine: engineThrowing() }),
    503: request(POST_RECOMMENDATION_OK, { repository: noModelRepository() }),
  }),
  'GET /v1/recommendations/{id}': Object.freeze({
    200: request({ method: 'GET', url: '/v1/recommendations/' + QUERY_ID }),
    404: request({ method: 'GET', url: '/v1/recommendations/not-a-uuid' }),
    429: rateLimited({ method: 'GET', url: '/v1/recommendations/' + QUERY_ID }),
    500: request(
      { method: 'GET', url: '/v1/recommendations/' + QUERY_ID },
      { repository: repositoryThrowing('readRecommendationResult') }
    ),
  }),
  'GET /v1/recommendations/{id}/builds/{rank}/swap-preview': Object.freeze({
    200: request({ method: 'GET', url: PREVIEW_URL }, { repository: buildRepository() }),
    404: request({ method: 'GET', url: PREVIEW_URL }),
    422: request({
      method: 'GET',
      url: '/v1/recommendations/' + QUERY_ID + '/builds/0/swap-preview?role=CPU&product_id=' + CPU_PRODUCT,
    }),
    429: rateLimited({ method: 'GET', url: PREVIEW_URL }),
    500: request(
      { method: 'GET', url: PREVIEW_URL },
      { repository: repositoryThrowing('readBuildForSwap') }
    ),
  }),
  'POST /v1/recommendations/{id}/builds/{rank}/swap': Object.freeze({
    201: request({ method: 'POST', url: SWAP_URL, payload: swapBody() }, { repository: buildRepository() }),
    400: request({
      method: 'POST',
      url: SWAP_URL,
      headers: { 'content-type': 'application/json' },
      payload: '{"role":',
    }),
    404: request({ method: 'POST', url: SWAP_URL, payload: swapBody() }),
    409: request(
      { method: 'POST', url: SWAP_URL, payload: swapBody() },
      {
        repository: buildRepository(),
        engine: Object.assign(stub.createEngineStub(), {
          async readCommittedSwap() {
            return { found: true, swap: { id: 'swap-1', component_role: 'CPU' } };
          },
        }),
      }
    ),
    413: request({
      method: 'POST',
      url: SWAP_URL,
      payload: swapBody({ padding: 'x'.repeat(20000) }),
    }),
    415: request({
      method: 'POST',
      url: SWAP_URL,
      headers: { 'content-type': 'text/plain' },
      payload: JSON.stringify(swapBody()),
    }),
    422: request({ method: 'POST', url: SWAP_URL, payload: swapBody({ role: 'MEMORY' }) }),
    429: rateLimited({ method: 'POST', url: SWAP_URL, payload: swapBody() }),
    500: request(
      { method: 'POST', url: SWAP_URL, payload: swapBody() },
      { repository: repositoryThrowing('readBuildForSwap') }
    ),
  }),
});

/**
 * The only declared pair that cannot be provoked DB-free.
 *
 * 500 and 503 in this suite:
 *   - 503 is exercised for the only three operations that declare it: POST
 *     /v1/recommendations, GET /v1/meta/options and GET /v1/presets, by
 *     returning null from the stubbed selectActiveScoringModel.
 *   - 500 is exercised for every operation that declares it except
 *     GET /v1/health: a stubbed repository or engine throws, and the app's
 *     generic error handler answers 500.
 *   - GET /v1/health 500 cannot be provoked DB-free: the handler awaits
 *     ping(), which catches every pool error and always answers 200 with
 *     db:"down" (apps/api/src/db.js; pinned by surface.test.js).
 */
const STATUS_EXCEPTIONS = Object.freeze([
  Object.freeze({
    pair: 'GET /v1/health 500',
    reason: 'the health handler awaits ping(), which catches every pool error and always answers 200 (db.js; surface.test.js); no request can make it throw',
  }),
]);

const HTTP_METHODS = new Set(['get', 'post', 'put', 'delete', 'patch', 'head', 'options']);

/** Every (operation, status) pair declared by an OpenAPI document, sorted. */
function declaredStatusPairs(document) {
  if (document === null || typeof document !== 'object' || typeof document.paths !== 'object' || document.paths === null) {
    throw new TypeError('declaredStatusPairs requires an OpenAPI document with a paths object');
  }
  const pairs = [];
  for (const [pathKey, pathItem] of Object.entries(document.paths)) {
    for (const [method, operation] of Object.entries(pathItem || {})) {
      if (!HTTP_METHODS.has(method)) continue;
      const responses = operation && operation.responses;
      if (responses === null || typeof responses !== 'object') continue;
      for (const status of Object.keys(responses)) {
        pairs.push(method.toUpperCase() + ' ' + pathKey + ' ' + status);
      }
    }
  }
  return pairs.sort();
}

/** Flatten the table to a Map keyed by "METHOD /path STATUS". */
function flattenStatusTable(table) {
  const entries = new Map();
  for (const [operation, statuses] of Object.entries(table || {})) {
    for (const [status, provoke] of Object.entries(statuses || {})) {
      entries.set(operation + ' ' + status, { operation, status, provoke });
    }
  }
  return entries;
}

/**
 * Every way the table and the document disagree, or an exception is stale.
 * An empty array means the table covers exactly the declared pairs.
 */
function statusCoverageProblems(document, table, exceptions) {
  const expected = declaredStatusPairs(document);
  const expectedSet = new Set(expected);
  const entries = flattenStatusTable(table);
  const exceptionMap = new Map();
  const problems = [];

  for (const exception of exceptions || []) {
    if (
      !exception
      || typeof exception.pair !== 'string'
      || exception.pair.length === 0
      || typeof exception.reason !== 'string'
      || exception.reason.trim().length === 0
      || exception.reason.includes('\n')
    ) {
      problems.push('exception must carry a pair and a one-line reason');
      continue;
    }
    if (exceptionMap.has(exception.pair)) {
      problems.push('duplicate exception: ' + exception.pair);
      continue;
    }
    exceptionMap.set(exception.pair, exception);
  }

  for (const pair of expected) {
    if (!entries.has(pair) && !exceptionMap.has(pair)) {
      problems.push('missing provocation: ' + pair);
    }
  }
  for (const pair of entries.keys()) {
    if (!expectedSet.has(pair)) {
      problems.push('table entry for undeclared status: ' + pair);
    }
  }
  for (const pair of exceptionMap.keys()) {
    if (!expectedSet.has(pair)) {
      problems.push('exception for undeclared status: ' + pair);
    }
    if (entries.has(pair)) {
      problems.push('exception already has a table entry: ' + pair);
    }
  }
  return problems;
}

module.exports = {
  REACHABILITY,
  STATUS_EXCEPTIONS,
  declaredStatusPairs,
  flattenStatusTable,
  statusCoverageProblems,
};
