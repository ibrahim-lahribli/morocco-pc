'use strict';

/**
 * apps/api/test/db/contract.db.test.js - API boundary contract tests.
 *
 * Every test runs against a throwaway database created by
 * `helpers/contract-fixture.js` from the migration ledger, seed 001 and one
 * deterministic fixture set. The suite never touches the shared TEST database
 * and every pass it creates is removed in the test's `finally` block, so the
 * file is repeatable and order-independent.
 *
 * Assertions cover status codes, response shapes, stable error codes, cache
 * headers and boundary arithmetic. Error wording is only asserted where the
 * message carries a documented vocabulary (validation details); stack traces,
 * SQL and filesystem paths are never allowed in a response body.
 *
 * Suspected product defects are pinned as `todo` tests with a BUG-n reference
 * in the option string; see BUG_REPORT.md. A todo test asserts the behaviour
 * the contract promises and fails until the defect is fixed.
 */

require('dotenv').config();

const test = require('node:test');
const assert = require('node:assert/strict');

const { resolveTestDbUrl } = require('@morocco-pc/database-guard');
const passRows = require('../../../../scripts/lib/pass-rows');
const { provisionContractDatabase } = require('../helpers/contract-fixture');
const { buildApp } = require('../../src/app');
const repository = require('../../src/repository');
const engine = require('../../src/engine');

const ENGINE_VERSION = 'contract-test-sha';
const POOL_CONFIG = resolveTestDbUrl(process.env);

const FRESH_CACHE = 'public, max-age=30, stale-while-revalidate=120';
const STALE_CACHE = 'public, max-age=10, stale-while-revalidate=120';
const WEAK_ETAG = /^W\/"[0-9a-f]{40}"$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DIGEST_RE = /^[0-9a-f]{32}$/;
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const UNKNOWN_ID = '00000000-0000-4000-8000-000000000000';

const EXPECTED_CHEAPEST_BY_ROLE = {
  CPU: 1800,
  GPU: 3200,
  MOTHERBOARD: 1500,
  RAM: 700,
  SSD_BOOT: 800,
  PSU: 650,
  CASE: 900,
  CPU_COOLER: 350,
};

const EXPECTED_CHEAPEST_BUILD = [
  ['CPU', 'ryzen-5-7500f', 1800],
  ['GPU', 'rtx-4060-8gb', 3200],
  ['MOTHERBOARD', 'msi-pro-b650m-p', 1500],
  ['RAM', 'corsair-vengeance-16gb-ddr5-5200', 700],
  ['SSD_BOOT', 'wd-blue-sn580-1tb', 800],
  ['PSU', 'corsair-cx550m-550w', 650],
  ['CASE', 'nzxt-h5-flow-compact', 900],
  ['CPU_COOLER', 'deepcool-ag400', 350],
];

const BUILD_KEYS = [
  'rank', 'engine_version', 'strategy_key', 'total_price', 'build_score',
  'compatibility_status', 'explanation', 'swapped', 'price_status', 'components',
  'strategy_label',
].sort();

const COMPONENT_KEYS = [
  'role', 'product_id', 'name', 'slug', 'variant', 'price_used', 'offer_class',
  'store_offer_id',
].sort();

const RECOMMENDATION_KEYS = [
  'id', 'budget_amount', 'currency', 'use_case', 'generated_at', 'budget_floor',
  'engine_version', 'catalog_version', 'reused', 'reason', 'disclaimer',
  'input_effects', 'served_by', 'builds', 'not_included',
].sort();

const SWAP_RESPONSE_KEYS = ['compatibility', 'price', 'budget', 'catalog_version', 'engine_version'].sort();
const SWAP_COMMIT_KEYS = ['compatibility', 'price', 'budget', 'swapped', 'catalog_version', 'engine_version'].sort();
const COMPATIBILITY_PAIR_KEYS = ['check', 'role', 'partner_role', 'status', 'reason', 'evidence'].sort();

let contract = null;
let pool = null;
const fixture = {
  ids: Object.create(null),
  variantsBySlug: Object.create(null),
  variantIds: Object.create(null),
};

test.before(async () => {
  contract = await provisionContractDatabase(POOL_CONFIG);
  pool = contract.pool;

  const products = (await pool.query('SELECT slug, id FROM product ORDER BY slug')).rows;
  for (const row of products) {
    fixture.ids[row.slug] = row.id;
  }

  const variants = (await pool.query(
    'SELECT v.id, v.sku, p.slug FROM product_variant v'
    + ' JOIN product p ON p.id = v.product_id ORDER BY p.slug, v.id'
  )).rows;
  for (const row of variants) {
    if (!fixture.variantsBySlug[row.slug]) fixture.variantsBySlug[row.slug] = [];
    fixture.variantsBySlug[row.slug].push({ id: row.id, sku: row.sku });
    fixture.variantIds[row.slug + ':' + row.sku] = row.id;
  }
});

test.after(async () => {
  if (contract !== null) {
    await contract.drop();
    contract = null;
    pool = null;
  }
});

function makeApp(overrides) {
  return buildApp(Object.assign({
    pool,
    repository,
    engine,
    engineVersion: ENGINE_VERSION,
    env: { ENGINE_VERSION, ALLOWED_ORIGINS: '' },
    logger: false,
  }, overrides || {}));
}

function createTracker() {
  const ids = new Set();
  return {
    track(id) {
      if (typeof id === 'string' && id.length > 0) ids.add(id);
    },
    values() {
      return [...ids];
    },
  };
}

async function cleanupQueries(ids) {
  const queryIds = [...new Set(ids)].filter((id) => typeof id === 'string' && UUID_RE.test(id));
  if (queryIds.length === 0) return;
  await pool.query('DELETE FROM recommendation_preset WHERE query_id = ANY($1::uuid[])', [queryIds]);
  for (const queryId of queryIds) {
    const attached = (await pool.query(
      'SELECT recommendation_profile_id FROM recommendation_query WHERE id = $1::uuid',
      [queryId]
    )).rows[0];
    await passRows.deletePassRows(pool, {
      queryId,
      profileId: attached ? attached.recommendation_profile_id : null,
    });
  }
}

async function counts() {
  const layer4 = await passRows.layer4Counts(pool);
  const swaps = (await pool.query('SELECT count(*)::int AS n FROM recommendation_swap')).rows[0].n;
  const presets = (await pool.query('SELECT count(*)::int AS n FROM recommendation_preset')).rows[0].n;
  return Object.assign({}, layer4, { recommendation_swap: swaps, recommendation_preset: presets });
}

async function withAllOffersUnavailable(fn) {
  const saved = (await pool.query('SELECT id, availability FROM store_offer')).rows;
  await pool.query("UPDATE store_offer SET availability = 'OUT_OF_STOCK'");
  try {
    return await fn();
  } finally {
    for (const row of saved) {
      await pool.query('UPDATE store_offer SET availability = $2 WHERE id = $1', [row.id, row.availability]);
    }
  }
}

function assertNoInternalLeak(body) {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  assert.doesNotMatch(text, /\b(SELECT|INSERT|UPDATE|DELETE)\b/i, 'error body leaked SQL: ' + text);
  assert.doesNotMatch(text, /node_modules|\.js:\d+|\/srv\/|\/data\/|\/tmp\/|\\\\|relation "/, 'error body leaked a path/detail: ' + text);
  assert.doesNotMatch(text, /\bat\s+\w+\s+\(|\bstack\b|\bTypeError\b|\bError:/, 'error body leaked a stack: ' + text);
}

function assertErrorEnvelope(res, expectedError, options) {
  const opts = options || {};
  if (opts.status !== undefined) assert.equal(res.statusCode, opts.status);
  const body = res.json();
  assert.equal(typeof body.error, 'string', 'error must be a string');
  assert.equal(body.error, expectedError);
  assert.equal(typeof body.message, 'string', 'message must be a string');
  assert.ok(body.message.length > 0, 'message must not be empty');
  if (opts.details !== undefined) {
    assert.ok(Array.isArray(body.details), 'details must be an array');
    if (opts.details === true) assert.ok(body.details.length > 0, 'details must not be empty');
    if (typeof opts.details === 'number') assert.equal(body.details.length, opts.details);
    if (opts.fields !== undefined) {
      const fields = body.details.map((detail) => detail.field);
      for (const field of opts.fields) {
        assert.ok(fields.includes(field), 'expected detail field ' + field + ' in ' + JSON.stringify(body.details));
      }
    }
    for (const detail of body.details) {
      assert.equal(typeof detail.field, 'string');
      assert.equal(typeof detail.message, 'string');
      assert.ok(detail.message.length > 0);
    }
  }
  if (opts.requestId === true) {
    assert.equal(typeof body.request_id, 'string');
    assert.ok(body.request_id.length > 0);
  }
  if (opts.forbidden !== undefined) {
    assert.ok(!JSON.stringify(body).includes(opts.forbidden), 'error body leaked forbidden detail');
  }
  assertNoInternalLeak(body);
  return body;
}

function assertValidation(res, fields) {
  const body = assertErrorEnvelope(res, 'VALIDATION_ERROR', {
    status: 422,
    details: true,
    fields: Array.isArray(fields) ? fields : [fields],
  });
  return body;
}

function assertFreshCache(res) {
  assert.equal(res.headers['cache-control'], FRESH_CACHE);
  assert.match(String(res.headers.etag), WEAK_ETAG);
}

function assertStaleCache(res) {
  assert.equal(res.headers['cache-control'], STALE_CACHE);
  assert.match(String(res.headers.etag), WEAK_ETAG);
}

function assertNotIncluded(value) {
  assert.deepEqual(value, ['Windows', 'Montage', 'Livraison', 'Écran', 'Clavier et souris']);
}

function assertInputEffects(value) {
  assert.ok(Array.isArray(value));
  assert.equal(value.length, 3);
  assert.deepEqual(value.map((entry) => entry.input), ['use_case', 'resolution', 'priority']);
  for (const entry of value) {
    assert.deepEqual(Object.keys(entry).sort(), ['effect', 'input', 'reason']);
    assert.ok(['APPLIED', 'NO_EFFECT', 'UNKNOWN'].includes(entry.effect));
    assert.equal(typeof entry.reason, 'string');
    assert.ok(entry.reason.length > 0);
  }
}

function assertRecommendationBody(body, expected) {
  assert.deepEqual(Object.keys(body).sort(), RECOMMENDATION_KEYS);
  assert.match(body.id, UUID_RE);
  assert.equal(body.budget_amount, expected.budget_amount);
  assert.equal(body.currency, expected.currency);
  assert.equal(body.use_case, expected.use_case);
  assert.ok(!Number.isNaN(Date.parse(body.generated_at)), 'generated_at is ISO-8601');
  assert.equal(body.reused, optionalBool(expected.reused, body.reused));
  assert.match(body.catalog_version, DIGEST_RE);
  assert.equal(body.disclaimer, 'Prix indicatifs, non actualisés.');
  assert.deepEqual(body.served_by, { engine_version: ENGINE_VERSION });
  assertNotIncluded(body.not_included);
  assertInputEffects(body.input_effects);

  if (expected.builds === 0) {
    assert.deepEqual(body.builds, []);
  } else {
    assert.ok(body.builds.length > 0);
  }

  for (const build of body.builds) {
    assert.deepEqual(Object.keys(build).sort(), BUILD_KEYS);
    assert.ok(Number.isInteger(build.rank) && build.rank >= 1);
    assert.equal(build.engine_version, ENGINE_VERSION);
    assert.ok(['PERFORMANCE', 'BALANCED', 'VALUE'].includes(build.strategy_key));
    assert.equal(build.strategy_label, ({
      BALANCED: 'Équilibrée',
      PERFORMANCE: 'Haut de gamme',
      VALUE: 'Meilleur rapport qualité/prix',
    })[build.strategy_key]);
    assert.equal(typeof build.total_price, 'number');
    assert.ok(build.total_price > 0 && build.total_price <= body.budget_amount);
    assert.equal(typeof build.build_score, 'number');
    assert.equal(typeof build.compatibility_status, 'string');
    assert.equal(typeof build.explanation, 'string');
    assert.equal(build.swapped, null);
    assert.ok(['indicative', 'verified'].includes(build.price_status));
    assert.equal(build.price_status, 'indicative');
    assert.ok(Array.isArray(build.components) && build.components.length > 0);
    for (const component of build.components) {
      assert.deepEqual(Object.keys(component).sort(), COMPONENT_KEYS);
      assert.equal(typeof component.role, 'string');
      assert.match(component.product_id, UUID_RE);
      assert.equal(typeof component.name, 'string');
      assert.ok(component.name.length > 0);
      assert.ok(!component.name.startsWith('Seed '), 'display name must not carry the Seed prefix');
      assert.match(component.slug, SLUG_RE);
      assert.ok(component.variant === null || typeof component.variant === 'string');
      assert.equal(typeof component.price_used, 'number');
      assert.ok(component.price_used > 0);
      assert.equal(component.offer_class, 'SEED_UNVERIFIED');
      assert.ok(component.store_offer_id === null || UUID_RE.test(component.store_offer_id));
    }
  }
}

function optionalBool(expected, actual) {
  return expected === undefined ? actual : expected;
}

function assertFloor(body, expected) {
  assert.equal(body.budget_floor.cheapest_total, expected.cheapest_total);
  assert.equal(body.budget_floor.currency, 'MAD');
  assert.equal(body.budget_floor.budget_amount, expected.budget_amount);
  assert.equal(body.budget_floor.within_budget, expected.within_budget);
  assert.deepEqual(body.budget_floor.cheapest_by_role, EXPECTED_CHEAPEST_BY_ROLE);
  assert.deepEqual(body.budget_floor.missing_roles, []);
}

/* -------------------------------------------------------------------------- */
/* health, meta, docs                                                         */
/* -------------------------------------------------------------------------- */

test('GET /v1/health reports liveness, database reachability and db outage without leaking', async () => {
  const app = makeApp();
  try {
    const ok = await app.inject({ method: 'GET', url: '/v1/health' });
    assert.equal(ok.statusCode, 200);
    assert.deepEqual(ok.json(), { status: 'ok', db: 'ok', engine_version: ENGINE_VERSION });
  } finally {
    await app.close();
  }

  const failingPool = {
    query: async () => { throw new Error('connect ECONNREFUSED 10.0.0.5:5432 secret_db'); },
  };
  const broken = makeApp({ pool: failingPool });
  try {
    const down = await broken.inject({ method: 'GET', url: '/v1/health' });
    assert.equal(down.statusCode, 200);
    assert.deepEqual(down.json(), { status: 'ok', db: 'down', engine_version: ENGINE_VERSION });
    assertNoInternalLeak(down.body);
  } finally {
    await broken.close();
  }
});

test('GET /v1/meta/options advertises the active model vocabulary and fixed options', async () => {
  const app = makeApp();
  try {
    const res = await app.inject({ method: 'GET', url: '/v1/meta/options' });
    assert.equal(res.statusCode, 200);
    const body = res.json();
    assert.deepEqual(Object.keys(body).sort(), ['currencies', 'inputs_applied', 'priorities', 'resolutions', 'use_cases']);
    assert.deepEqual(body.use_cases.map((option) => option.value), ['GAMING', 'WORKSTATION']);
    assert.equal(body.use_cases.find((option) => option.value === 'GAMING').label, 'Jeux vidéo');
    assert.equal(body.use_cases.find((option) => option.value === 'WORKSTATION').label, 'Travail professionnel');
    assert.deepEqual(body.currencies.map((option) => option.value), ['MAD']);
    assert.deepEqual(body.resolutions.map((option) => option.value), ['1080p', '1440p', '2160p']);
    assert.deepEqual(body.priorities.map((option) => option.value), [1, 2, 3, 4, 5]);
    assert.deepEqual(body.inputs_applied, ['use_case', 'priority']);
    for (const list of [body.use_cases, body.currencies, body.resolutions, body.priorities]) {
      for (const option of list) {
        assert.deepEqual(Object.keys(option).sort(), ['label', 'value']);
        assert.equal(typeof option.label, 'string');
        assert.ok(option.label.length > 0);
      }
    }
  } finally {
    await app.close();
  }
});

test('model-side 503s: no active scoring model and a null vocabulary are unavailable, not empty', async () => {
  const app = makeApp();
  try {
    await pool.query('UPDATE scoring_model SET is_active = false');
    try {
      assertErrorEnvelope(
        await app.inject({ method: 'GET', url: '/v1/meta/options' }),
        'SCORING_MODEL_UNAVAILABLE',
        { status: 503 }
      );
      assertErrorEnvelope(
        await app.inject({ method: 'GET', url: '/v1/presets?use_case=GAMING&currency=MAD' }),
        'SCORING_MODEL_UNAVAILABLE',
        { status: 503 }
      );
      assertErrorEnvelope(
        await app.inject({
          method: 'POST',
          url: '/v1/recommendations',
          payload: { budget_amount: 9900, currency: 'MAD', use_case: 'GAMING' },
        }),
        'SCORING_MODEL_UNAVAILABLE',
        { status: 503 }
      );
      assert.equal((await app.inject({ method: 'GET', url: '/v1/health' })).statusCode, 200);
      assert.equal((await app.inject({ method: 'GET', url: '/v1/catalog/products' })).statusCode, 200);
    } finally {
      await pool.query('UPDATE scoring_model SET is_active = true');
    }
  } finally {
    await app.close();
  }

  const nullVocabularyEngine = Object.assign({}, engine, { useCaseVocabulary: () => null });
  const nullApp = makeApp({ engine: nullVocabularyEngine });
  try {
    assertErrorEnvelope(
      await nullApp.inject({ method: 'GET', url: '/v1/meta/options' }),
      'SCORING_MODEL_UNAVAILABLE',
      { status: 503 }
    );
    assertErrorEnvelope(
      await nullApp.inject({ method: 'GET', url: '/v1/presets?use_case=GAMING&currency=MAD' }),
      'SCORING_MODEL_UNAVAILABLE',
      { status: 503 }
    );
    assertErrorEnvelope(
      await nullApp.inject({
        method: 'POST',
        url: '/v1/recommendations',
        payload: { budget_amount: 9900, currency: 'MAD', use_case: 'GAMING' },
      }),
      'SCORING_MODEL_UNAVAILABLE',
      { status: 503 }
    );
  } finally {
    await nullApp.close();
  }
});

test('GET /v1/docs/json serves a complete OpenAPI document and hides itself', async () => {
  const app = makeApp();
  try {
    const res = await app.inject({ method: 'GET', url: '/v1/docs/json' });
    assert.equal(res.statusCode, 200);
    assert.match(String(res.headers['content-type']), /^application\/json/);
    const doc = res.json();
    assert.equal(doc.openapi, '3.0.3');
    assert.equal(doc.info.version, '1.12.0');
    assert.equal(doc.info.title, 'morocco-pc API');
    const expectedPaths = [
      '/v1/catalog/products',
      '/v1/catalog/products/{slug}',
      '/v1/catalog/products/{slug}/price-history',
      '/v1/health',
      '/v1/meta/options',
      '/v1/presets',
      '/v1/recommendations',
      '/v1/recommendations/{id}',
      '/v1/recommendations/{id}/builds/{rank}/swap-preview',
      '/v1/recommendations/{id}/builds/{rank}/swap',
    ];
    assert.deepEqual(Object.keys(doc.paths).sort(), expectedPaths.slice().sort());
    assert.equal(doc.paths['/v1/docs/json'], undefined, 'the document route is hidden from itself');
    assert.ok(doc.paths['/v1/recommendations'].post.responses['201']);
    assert.ok(doc.paths['/v1/recommendations'].post.responses['422']);
    assert.ok(doc.paths['/v1/recommendations/{id}'].get.responses['200']);
    assert.ok(doc.paths['/v1/recommendations/{id}'].get.responses['404']);
    assert.ok(doc.paths['/v1/recommendations/{id}/builds/{rank}/swap-preview'].get.responses['200']);
    assert.ok(doc.paths['/v1/recommendations/{id}/builds/{rank}/swap-preview'].get.responses['422']);
    assert.ok(doc.paths['/v1/recommendations/{id}/builds/{rank}/swap'].post.responses['201']);
    assert.ok(doc.paths['/v1/recommendations/{id}/builds/{rank}/swap'].post.responses['409']);
    assert.ok(doc.paths['/v1/catalog/products'].get.responses['200']);
    assert.ok(doc.paths['/v1/catalog/products'].get.responses['422']);
    assert.ok(doc.paths['/v1/catalog/products/{slug}'].get.responses['404']);
    assert.ok(doc.paths['/v1/catalog/products/{slug}/price-history'].get.responses['404']);
    assert.ok(doc.paths['/v1/presets'].get.responses['200']);
    assert.ok(doc.paths['/v1/presets'].get.responses['422']);
    assert.ok(doc.paths['/v1/meta/options'].get.responses['503']);
    assert.ok(doc.paths['/v1/health'].get.responses['429']);
  } finally {
    await app.close();
  }
});

/* -------------------------------------------------------------------------- */
/* recommendations: happy path, dedupe, GET, budgets                          */
/* -------------------------------------------------------------------------- */

test('POST /v1/recommendations returns the full contract, dedupes, and GET reproduces it', async () => {
  const app = makeApp();
  const tracker = createTracker();
  try {
    const created = await app.inject({
      method: 'POST',
      url: '/v1/recommendations',
      payload: { budget_amount: 20000, currency: 'MAD', use_case: 'GAMING' },
    });
    assert.equal(created.statusCode, 201);
    const post = created.json();
    tracker.track(post.id);
    assert.equal(post.reused, false);
    assert.equal(post.reason, null);
    assert.equal(post.engine_version, ENGINE_VERSION);
    assertRecommendationBody(post, { budget_amount: 20000, currency: 'MAD', use_case: 'GAMING', reused: false });
    assertFloor(post, {
      cheapest_total: 6700, budget_amount: 20000, within_budget: true,
    });
    assert.ok(Date.parse(post.generated_at) > Date.parse('2020-01-01T00:00:00Z'));

    const repeated = await app.inject({
      method: 'POST',
      url: '/v1/recommendations',
      payload: { budget_amount: 20000, currency: 'MAD', use_case: 'GAMING' },
    });
    assert.equal(repeated.statusCode, 200);
    const reused = repeated.json();
    assert.equal(reused.reused, true);
    assert.equal(reused.id, post.id);
    assert.equal(reused.catalog_version, post.catalog_version);
    assert.deepEqual(reused.builds, post.builds);
    assert.deepEqual(reused.budget_floor, post.budget_floor);
    assert.equal(
      (await pool.query('SELECT count(*)::int AS n FROM recommendation_query WHERE id = $1', [post.id])).rows[0].n,
      1,
      'a reused POST writes no second pass'
    );

    const fetched = await app.inject({ method: 'GET', url: '/v1/recommendations/' + post.id });
    assert.equal(fetched.statusCode, 200);
    assert.deepEqual(fetched.json(), post, 'GET returns exactly the persisted POST payload');
    assert.equal(fetched.json().reused, false);

    const refetched = await app.inject({ method: 'GET', url: '/v1/recommendations/' + post.id });
    assert.deepEqual(refetched.json(), fetched.json(), 'a second GET is identical');

    assertErrorEnvelope(
      await app.inject({ method: 'GET', url: '/v1/recommendations/' + UNKNOWN_ID }),
      'NOT_FOUND',
      { status: 404 }
    );
    assertErrorEnvelope(
      await app.inject({ method: 'GET', url: '/v1/recommendations/not-a-uuid' }),
      'NOT_FOUND',
      { status: 404 }
    );
  } finally {
    await cleanupQueries(tracker.values());
    await app.close();
  }
});

test('impossible and boundary budgets: 200 with empty builds, floor preserved, cheapest build at 9900', async () => {
  const app = makeApp();
  const tracker = createTracker();
  try {
    const tooLow = await app.inject({
      method: 'POST',
      url: '/v1/recommendations',
      payload: { budget_amount: 1, currency: 'MAD', use_case: 'GAMING' },
    });
    assert.equal(tooLow.statusCode, 200);
    const low = tooLow.json();
    tracker.track(low.id);
    assertRecommendationBody(low, { budget_amount: 1, currency: 'MAD', use_case: 'GAMING', builds: 0, reused: false });
    assert.equal(low.engine_version, null);
    assert.equal(low.reason, null);
    assertFloor(low, { cheapest_total: 6700, budget_amount: 1, within_budget: false });

    const fetchedLow = await app.inject({ method: 'GET', url: '/v1/recommendations/' + low.id });
    assert.equal(fetchedLow.statusCode, 200);
    assert.deepEqual(fetchedLow.json(), low, 'GET preserves the zero-build floor and empty builds');

    const workstation = await app.inject({
      method: 'POST',
      url: '/v1/recommendations',
      payload: { budget_amount: 100, currency: 'MAD', use_case: 'WORKSTATION' },
    });
    assert.equal(workstation.statusCode, 200);
    const ws = workstation.json();
    tracker.track(ws.id);
    assert.equal(ws.use_case, 'WORKSTATION');
    assert.deepEqual(ws.builds, []);
    assertFloor(ws, { cheapest_total: 6700, budget_amount: 100, within_budget: false });

    const justBelow = await app.inject({
      method: 'POST',
      url: '/v1/recommendations',
      payload: { budget_amount: 9899, currency: 'MAD', use_case: 'GAMING' },
    });
    assert.equal(justBelow.statusCode, 200);
    const below = justBelow.json();
    tracker.track(below.id);
    assert.deepEqual(below.builds, []);
    assert.equal(below.engine_version, null);
    assertFloor(below, { cheapest_total: 6700, budget_amount: 9899, within_budget: true });

    const exact = await app.inject({
      method: 'POST',
      url: '/v1/recommendations',
      payload: { budget_amount: 9900, currency: 'MAD', use_case: 'GAMING' },
    });
    assert.equal(exact.statusCode, 201);
    const at = exact.json();
    tracker.track(at.id);
    assert.equal(at.builds.length, 1);
    const build = at.builds[0];
    assert.equal(build.rank, 1);
    assert.equal(build.total_price, 9900);
    assert.equal(build.compatibility_status, 'PASS');
    assert.equal(build.components.length, 8);
    const actualComponents = build.components
      .map((component) => [component.role, component.slug, component.price_used])
      .sort((a, b) => a[0].localeCompare(b[0]));
    assert.deepEqual(actualComponents, EXPECTED_CHEAPEST_BUILD.slice().sort((a, b) => a[0].localeCompare(b[0])));
    const gpu = build.components.find((component) => component.role === 'GPU');
    assert.equal(gpu.variant, 'SEED-RTX4060-DUAL-8G');
    for (const component of build.components) {
      assert.equal(component.offer_class, 'SEED_UNVERIFIED');
    }

    const justAbove = await app.inject({
      method: 'POST',
      url: '/v1/recommendations',
      payload: { budget_amount: 9901, currency: 'MAD', use_case: 'GAMING' },
    });
    assert.equal(justAbove.statusCode, 201);
    const above = justAbove.json();
    tracker.track(above.id);
    assert.equal(above.builds[0].total_price, 9900);
    assert.ok(above.builds.every((item) => item.total_price <= 9901));

    const maxBudget = await app.inject({
      method: 'POST',
      url: '/v1/recommendations',
      payload: { budget_amount: 1000000, currency: 'MAD', use_case: 'GAMING' },
    });
    assert.equal(maxBudget.statusCode, 201);
    tracker.track(maxBudget.json().id);
    assertFloor(maxBudget.json(), { cheapest_total: 6700, budget_amount: 1000000, within_budget: true });
  } finally {
    await cleanupQueries(tracker.values());
    await app.close();
  }
});

test('POST validation rejects missing fields, wrong types and non-object bodies with 422 and zero writes', async () => {
  const app = makeApp();
  const before = await counts();
  try {
    const required = { budget_amount: 20000, currency: 'MAD', use_case: 'GAMING' };
    const cases = [
      ['missing budget_amount', { currency: 'MAD', use_case: 'GAMING' }, 'budget_amount'],
      ['missing currency', { budget_amount: 20000, use_case: 'GAMING' }, 'currency'],
      ['missing use_case', { budget_amount: 20000, currency: 'MAD' }, 'use_case'],
      ['budget string', { ...required, budget_amount: '20000' }, 'budget_amount'],
      ['budget boolean', { ...required, budget_amount: true }, 'budget_amount'],
      ['budget null', { ...required, budget_amount: null }, 'budget_amount'],
      ['budget array', { ...required, budget_amount: [20000] }, 'budget_amount'],
      ['budget object', { ...required, budget_amount: { amount: 20000 } }, 'budget_amount'],
      ['currency number', { ...required, currency: 123 }, 'currency'],
      ['use_case number', { ...required, use_case: 5 }, 'use_case'],
      ['resolution number', { ...required, resolution: 1080 }, 'resolution'],
      ['priority string', { ...required, priority: '3' }, 'priority'],
      ['priority float', { ...required, priority: 1.5 }, 'priority'],
      ['extra field', { ...required, extra: true }, 'extra'],
    ];
    for (const [label, payload, field] of cases) {
      const res = await app.inject({ method: 'POST', url: '/v1/recommendations', payload });
      assert.equal(res.statusCode, 422, label + ': ' + res.body);
      assertValidation(res, field);
    }

    for (const payload of ['"hello"', '123', 'true', '[]', 'null']) {
      const res = await app.inject({
        method: 'POST',
        url: '/v1/recommendations',
        headers: { 'content-type': 'application/json' },
        payload,
      });
      assert.equal(res.statusCode, 422, 'non-object JSON body: ' + payload);
      assertValidation(res, '');
    }

    assert.deepEqual(await counts(), before, 'validation failures write no Layer 4 rows');
  } finally {
    await app.close();
  }
});

test('POST validation rejects unknown vocabulary and out-of-range numbers with 422 and zero writes', async () => {
  const app = makeApp();
  const before = await counts();
  try {
    const base = { budget_amount: 20000, currency: 'MAD', use_case: 'GAMING' };
    const cases = [
      ['unknown use_case', { ...base, use_case: 'OFFICE' }, 'use_case'],
      ['currency EUR', { ...base, currency: 'EUR' }, 'currency'],
      ['currency US', { ...base, currency: 'US' }, 'currency'],
      ['currency lowercase', { ...base, currency: 'mad' }, 'currency'],
      ['unknown resolution', { ...base, resolution: '4320p' }, 'resolution'],
      ['priority zero', { ...base, priority: 0 }, 'priority'],
      ['priority six', { ...base, priority: 6 }, 'priority'],
      ['priority negative', { ...base, priority: -1 }, 'priority'],
      ['budget zero', { ...base, budget_amount: 0 }, 'budget_amount'],
      ['budget negative', { ...base, budget_amount: -1 }, 'budget_amount'],
      ['budget above maximum', { ...base, budget_amount: 1000001 }, 'budget_amount'],
      ['budget huge', { ...base, budget_amount: 1e12 }, 'budget_amount'],
    ];
    for (const [label, payload, field] of cases) {
      const res = await app.inject({ method: 'POST', url: '/v1/recommendations', payload });
      assert.equal(res.statusCode, 422, label + ': ' + res.body);
      const body = assertValidation(res, field);
      if (label === 'unknown use_case') {
        assert.match(body.details[0].message, /GAMING/);
        assert.match(body.details[0].message, /WORKSTATION/);
      }
    }
    assert.deepEqual(await counts(), before, 'vocabulary/range failures write no Layer 4 rows');
  } finally {
    await app.close();
  }
});

test('EMPTY_CANDIDATE_POOL is a 200 empty answer with reason on POST and null reason on GET', async () => {
  const app = makeApp();
  const tracker = createTracker();
  try {
    const res = await withAllOffersUnavailable(() => app.inject({
      method: 'POST',
      url: '/v1/recommendations',
      payload: { budget_amount: 9900, currency: 'MAD', use_case: 'GAMING' },
    }));
    assert.equal(res.statusCode, 200);
    const body = res.json();
    tracker.track(body.id);
    assertRecommendationBody(body, { budget_amount: 9900, currency: 'MAD', use_case: 'GAMING', builds: 0, reused: false });
    assert.equal(body.reason, 'EMPTY_CANDIDATE_POOL');
    assert.equal(body.budget_floor, null);
    assert.equal(body.engine_version, null);

    const fetched = await app.inject({ method: 'GET', url: '/v1/recommendations/' + body.id });
    assert.equal(fetched.statusCode, 200);
    const getBody = fetched.json();
    assert.deepEqual(getBody.builds, []);
    assert.equal(getBody.budget_floor, null);
    assert.equal(getBody.reason, null, 'reason is a POST-only explanation of the failed pass');
    assert.equal(getBody.reused, false);
  } finally {
    await cleanupQueries(tracker.values());
    await app.close();
  }
});

/* -------------------------------------------------------------------------- */
/* error envelope, rate limiting, payload size                                */
/* -------------------------------------------------------------------------- */

test('unexpected errors return a sanitized 500 envelope and are captured once', async () => {
  const secret = 'relation "secret_table" does not exist at /srv/app/repository.js:42 SELECT * FROM secret_table';
  const failingPool = {
    query: async () => { throw new Error(secret); },
    connect: async () => { throw new Error(secret); },
  };
  const captured = [];
  const app = makeApp({
    pool: failingPool,
    captureError: (error, requestId) => captured.push({ message: error.message, requestId }),
  });
  try {
    const res = await app.inject({ method: 'GET', url: '/v1/catalog/products' });
    assert.equal(res.statusCode, 500);
    const body = assertErrorEnvelope(res, 'INTERNAL_ERROR', { status: 500, requestId: true, forbidden: secret });
    assert.deepEqual(Object.keys(body).sort(), ['error', 'message', 'request_id']);
    assert.equal(body.message, 'Internal server error');
    assert.equal(captured.length, 1);
    assert.equal(captured[0].message, secret);
    assert.equal(captured[0].requestId, body.request_id);

    const post = await app.inject({
      method: 'POST',
      url: '/v1/recommendations',
      payload: { budget_amount: 9900, currency: 'MAD', use_case: 'GAMING' },
    });
    assert.equal(post.statusCode, 500);
    assertErrorEnvelope(post, 'INTERNAL_ERROR', { status: 500, requestId: true, forbidden: secret });
    assert.equal(captured.length, 2);
  } finally {
    await app.close();
  }
});

test('body over 10 KB returns 413 PAYLOAD_TOO_LARGE in the app envelope', async () => {
  const app = makeApp();
  try {
    const res = await app.inject({
      method: 'POST',
      url: '/v1/recommendations',
      headers: { 'content-type': 'application/json' },
      payload: JSON.stringify({
        budget_amount: 20000,
        currency: 'MAD',
        use_case: 'GAMING',
        padding: 'x'.repeat(11000),
      }),
    });
    assert.equal(res.statusCode, 413);
    assertErrorEnvelope(res, 'PAYLOAD_TOO_LARGE', { status: 413 });
  } finally {
    await app.close();
  }
});

test('GET rate limit answers 429 RATE_LIMITED with request_id and Retry-After', async () => {
  const app = makeApp();
  try {
    const fresh = await app.inject({ method: 'GET', url: '/v1/health' });
    assert.equal(fresh.statusCode, 200);
    for (let i = 1; i < 120; i += 1) {
      const res = await app.inject({ method: 'GET', url: '/v1/health' });
      assert.equal(res.statusCode, 200, 'request ' + (i + 1) + ' remains under the 120/min GET limit');
    }
    const limited = await app.inject({ method: 'GET', url: '/v1/health' });
    assert.equal(limited.statusCode, 429);
    assertErrorEnvelope(limited, 'RATE_LIMITED', { status: 429, requestId: true });
    assert.match(String(limited.headers['retry-after']), /^[0-9]+$/);
  } finally {
    await app.close();
  }
});

test('GET /v1/docs/json rate limit answers 429 RATE_LIMITED with request_id and Retry-After', async () => {
  const app = makeApp();
  try {
    const fresh = await app.inject({ method: 'GET', url: '/v1/docs/json' });
    assert.equal(fresh.statusCode, 200);
    for (let i = 1; i < 120; i += 1) {
      const res = await app.inject({ method: 'GET', url: '/v1/docs/json' });
      assert.equal(res.statusCode, 200, 'request ' + (i + 1) + ' remains under the docs 120/min limit');
    }
    const limited = await app.inject({ method: 'GET', url: '/v1/docs/json' });
    assert.equal(limited.statusCode, 429);
    assertErrorEnvelope(limited, 'RATE_LIMITED', { status: 429, requestId: true });
    assert.match(String(limited.headers['retry-after']), /^[0-9]+$/);
  } finally {
    await app.close();
  }
});

test('assertNoInternalLeak rejects lowercase SQL and stack or path leakage', () => {
  assert.throws(
    () => assertNoInternalLeak({ error: 'INTERNAL_ERROR', message: 'select * from secret_table' }),
    /error body leaked SQL/
  );
  assert.throws(
    () => assertNoInternalLeak({ error: 'INTERNAL_ERROR', message: 'delete from recommendation_query' }),
    /error body leaked SQL/
  );
  assert.throws(
    () => assertNoInternalLeak({ error: 'INTERNAL_ERROR', message: 'boom at handler (/srv/app/file.js:12)' }),
    /error body leaked/
  );
});

/* -------------------------------------------------------------------------- */
/* known contract defects (todo until fixed)                                  */
/* -------------------------------------------------------------------------- */

test('BUG-1: malformed JSON answers 400 in the app error envelope', {
  todo: 'BUG-1: Fastify JSON parse error falls through to 500 INTERNAL_ERROR',
}, async () => {
  const app = makeApp();
  try {
    const res = await app.inject({
      method: 'POST',
      url: '/v1/recommendations',
      headers: { 'content-type': 'application/json' },
      payload: '{"budget_amount":',
    });
    assert.equal(res.statusCode, 400);
    const body = res.json();
    assert.equal(typeof body.error, 'string');
    assert.equal(typeof body.message, 'string');
    assertNoInternalLeak(body);
  } finally {
    await app.close();
  }
});

test('BUG-1: empty JSON body answers 400 in the app error envelope', {
  todo: 'BUG-1: empty JSON body falls through to 500 INTERNAL_ERROR',
}, async () => {
  const app = makeApp();
  try {
    const res = await app.inject({
      method: 'POST',
      url: '/v1/recommendations',
      headers: { 'content-type': 'application/json' },
      payload: '',
    });
    assert.equal(res.statusCode, 400);
    const body = res.json();
    assert.equal(typeof body.error, 'string');
    assert.equal(typeof body.message, 'string');
    assertNoInternalLeak(body);
  } finally {
    await app.close();
  }
});

test('BUG-1: absent content-type on a JSON body answers 415 in the app envelope', {
  todo: 'BUG-1: absent content-type falls through to 500 INTERNAL_ERROR',
}, async () => {
  const app = makeApp();
  try {
    const res = await app.inject({
      method: 'POST',
      url: '/v1/recommendations',
      payload: JSON.stringify({ budget_amount: 9900, currency: 'MAD', use_case: 'GAMING' }),
    });
    assert.equal(res.statusCode, 415);
    const body = res.json();
    assert.equal(typeof body.error, 'string');
    assert.equal(typeof body.message, 'string');
    assertNoInternalLeak(body);
  } finally {
    await app.close();
  }
});

test('BUG-3: text/plain JSON body is rejected as unsupported media type, not as a validation error', {
  todo: 'BUG-3: wrong content-type is parsed as JSON and returns 422 VALIDATION_ERROR',
}, async () => {
  const app = makeApp();
  try {
    const res = await app.inject({
      method: 'POST',
      url: '/v1/recommendations',
      headers: { 'content-type': 'text/plain' },
      payload: JSON.stringify({ budget_amount: 9900, currency: 'MAD', use_case: 'GAMING' }),
    });
    assert.equal(res.statusCode, 415);
    const body = res.json();
    assert.equal(typeof body.error, 'string');
    assert.equal(typeof body.message, 'string');
    assertNoInternalLeak(body);
  } finally {
    await app.close();
  }
});

test('BUG-2: unknown routes answer 404 with the app NOT_FOUND envelope', {
  todo: 'BUG-2: unknown routes use the default Fastify 404 shape, not the app envelope',
}, async () => {
  const app = makeApp();
  try {
    const res = await app.inject({ method: 'GET', url: '/v1/does-not-exist' });
    assert.equal(res.statusCode, 404);
    const body = res.json();
    assert.equal(body.error, 'NOT_FOUND');
    assert.equal(typeof body.message, 'string');
    assert.equal(body.statusCode, undefined, 'the default Fastify statusCode field must not be served');
    assertNoInternalLeak(body);
  } finally {
    await app.close();
  }
});

test('BUG-2: a missing rank path segment answers 404 with the app NOT_FOUND envelope', {
  todo: 'BUG-2: /builds/swap-preview misses the route and returns the default Fastify 404 shape',
}, async () => {
  const app = makeApp();
  try {
    const url = '/v1/recommendations/' + UNKNOWN_ID + '/builds/swap-preview'
      + '?role=SSD_BOOT&product_id=' + fixture.ids['samsung-990-pro-2tb'];
    const res = await app.inject({ method: 'GET', url });
    assert.equal(res.statusCode, 404);
    const body = res.json();
    assert.equal(body.error, 'NOT_FOUND');
    assert.equal(typeof body.message, 'string');
    assert.equal(body.statusCode, undefined);
    assertNoInternalLeak(body);
  } finally {
    await app.close();
  }
});

test('BUG-4: a 101-character catalog slug answers 404 NOT_FOUND, not default 414', {
  todo: 'BUG-4: Fastify maxParamLength rejects long path params with default 414 before the route schema',
}, async () => {
  const app = makeApp();
  try {
    const missing = await app.inject({
      method: 'GET',
      url: '/v1/catalog/products/' + 'a'.repeat(101),
    });
    assert.equal(missing.statusCode, 404, 'the route schema allows a slug up to 200 characters');
    assertErrorEnvelope(missing, 'NOT_FOUND', { status: 404 });
  } finally {
    await app.close();
  }
});

test('BUG-4: a 201-character catalog slug answers 422 VALIDATION_ERROR, not default 414', {
  todo: 'BUG-4: Fastify maxParamLength rejects long path params with default 414 before the route schema',
}, async () => {
  const app = makeApp();
  try {
    const invalid = await app.inject({
      method: 'GET',
      url: '/v1/catalog/products/' + 'a'.repeat(201),
    });
    assert.equal(invalid.statusCode, 422);
    assertValidation(invalid, 'slug');
  } finally {
    await app.close();
  }
});

test('BUG-4: a 101-character price-history slug answers 404 NOT_FOUND, not default 414', {
  todo: 'BUG-4: Fastify maxParamLength rejects long path params with default 414 before the route schema',
}, async () => {
  const app = makeApp();
  try {
    const history = await app.inject({
      method: 'GET',
      url: '/v1/catalog/products/' + 'a'.repeat(101) + '/price-history',
    });
    assert.equal(history.statusCode, 404);
    assertErrorEnvelope(history, 'NOT_FOUND', { status: 404 });
  } finally {
    await app.close();
  }
});

test('BUG-4: long recommendation ids are a 404 NOT_FOUND, not a default 414', {
  todo: 'BUG-4: Fastify maxParamLength rejects long path params with default 414 before the route schema',
}, async () => {
  const app = makeApp();
  try {
    const res = await app.inject({ method: 'GET', url: '/v1/recommendations/' + 'a'.repeat(101) });
    assert.equal(res.statusCode, 404);
    assertErrorEnvelope(res, 'NOT_FOUND', { status: 404 });
  } finally {
    await app.close();
  }
});

/* -------------------------------------------------------------------------- */
/* swap preview                                                               */
/* -------------------------------------------------------------------------- */

function previewUrl(id, rank, params) {
  return '/v1/recommendations/' + id + '/builds/' + rank + '/swap-preview?'
    + new URLSearchParams(params).toString();
}

async function createCheapestRecommendation(app, tracker) {
  const res = await app.inject({
    method: 'POST',
    url: '/v1/recommendations',
    payload: { budget_amount: 9900, currency: 'MAD', use_case: 'GAMING' },
  });
  assert.equal(res.statusCode, 201, res.body);
  const body = res.json();
  tracker.track(body.id);
  return body;
}

function assertSwapShape(body, keys) {
  assert.deepEqual(Object.keys(body).sort(), keys);
  assert.deepEqual(Object.keys(body.compatibility).sort(), ['pairs', 'status', 'unknown_pairwise_count']);
  assert.ok(['PASS', 'UNKNOWN', 'FAIL'].includes(body.compatibility.status));
  assert.ok(Array.isArray(body.compatibility.pairs));
  assert.ok(Number.isInteger(body.compatibility.unknown_pairwise_count));
  for (const pair of body.compatibility.pairs) {
    assert.deepEqual(Object.keys(pair).sort(), COMPATIBILITY_PAIR_KEYS);
    assert.equal(typeof pair.check, 'string');
    assert.equal(typeof pair.role, 'string');
    assert.ok(pair.partner_role === null || typeof pair.partner_role === 'string');
    assert.ok(['PASS', 'UNKNOWN', 'FAIL'].includes(pair.status));
    assert.ok(pair.reason === null || typeof pair.reason === 'string');
    assert.ok(Array.isArray(pair.evidence));
  }
  assert.deepEqual(Object.keys(body.price).sort(), ['delta', 'next', 'offer_class', 'previous', 'price_status']);
  assert.deepEqual(Object.keys(body.budget).sort(), ['budget_amount', 'delta', 'total', 'within_budget']);
  assert.match(body.catalog_version, DIGEST_RE);
  assert.equal(body.engine_version, ENGINE_VERSION);
}

test('swap preview returns 200 verdicts for compatible, incompatible and ineligible candidates without writing', async () => {
  const app = makeApp();
  const tracker = createTracker();
  try {
    const rec = await createCheapestRecommendation(app, tracker);
    const before = await counts();

    const ssdPreview = await app.inject({
      method: 'GET',
      url: previewUrl(rec.id, 1, { role: 'SSD_BOOT', product_id: fixture.ids['samsung-990-pro-2tb'] }),
    });
    assert.equal(ssdPreview.statusCode, 200);
    assert.equal(ssdPreview.headers['cache-control'], 'no-store');
    const ssd = ssdPreview.json();
    assertSwapShape(ssd, SWAP_RESPONSE_KEYS);
    assert.ok(['PASS', 'UNKNOWN'].includes(ssd.compatibility.status));
    assert.equal(ssd.price.previous, 800);
    assert.equal(ssd.price.next, 1500);
    assert.equal(ssd.price.delta, 700);
    assert.equal(ssd.price.offer_class, 'SEED_UNVERIFIED');
    assert.equal(ssd.price.price_status, 'indicative');
    assert.equal(ssd.budget.budget_amount, 9900);
    assert.equal(ssd.budget.total, 10600);
    assert.equal(ssd.budget.delta, 700);
    assert.equal(ssd.budget.within_budget, false);

    const cpuPreview = await app.inject({
      method: 'GET',
      url: previewUrl(rec.id, 1, { role: 'CPU', product_id: fixture.ids['ryzen-5-8600g'] }),
    });
    assert.equal(cpuPreview.statusCode, 200);
    const cpu = cpuPreview.json();
    assertSwapShape(cpu, SWAP_RESPONSE_KEYS);
    assert.equal(cpu.compatibility.status, 'FAIL');
    const failing = cpu.compatibility.pairs.filter((pair) => pair.status === 'FAIL');
    assert.ok(failing.length > 0);
    assert.ok(failing.some((pair) => pair.check === 'cpu_motherboard'));
    for (const pair of failing) {
      assert.equal(typeof pair.reason, 'string');
      assert.ok(pair.reason.length > 0);
    }
    assert.equal(cpu.price.previous, 1800);
    assert.equal(cpu.price.next, 2800);
    assert.equal(cpu.price.delta, 1000);
    assert.equal(cpu.budget.total, 10900);
    assert.equal(cpu.budget.delta, 1000);
    assert.equal(cpu.budget.within_budget, false);

    const barePreview = await app.inject({
      method: 'GET',
      url: previewUrl(rec.id, 1, { role: 'CPU', product_id: fixture.ids['test-bare-cpu'] }),
    });
    assert.equal(barePreview.statusCode, 200);
    const bare = barePreview.json();
    assertSwapShape(bare, SWAP_RESPONSE_KEYS);
    assert.equal(bare.compatibility.status, 'FAIL');
    const barePair = bare.compatibility.pairs.find((pair) => pair.check === 'eligibility');
    assert.ok(barePair);
    assert.equal(barePair.role, 'CPU');
    assert.equal(barePair.partner_role, null);
    assert.equal(barePair.status, 'FAIL');
    assert.equal(barePair.reason, 'NO_ELIGIBLE_OFFER');
    assert.deepEqual(barePair.evidence, []);
    assert.equal(bare.price.previous, 1800);
    assert.equal(bare.price.next, null);
    assert.equal(bare.price.delta, null);
    assert.equal(bare.price.offer_class, null);
    assert.equal(bare.price.price_status, null);
    assert.equal(bare.budget.total, null);
    assert.equal(bare.budget.delta, null);
    assert.equal(bare.budget.within_budget, null);

    const unknownPreview = await app.inject({
      method: 'GET',
      url: previewUrl(rec.id, 1, { role: 'CPU', product_id: UNKNOWN_ID }),
    });
    assert.equal(unknownPreview.statusCode, 200);
    const unknown = unknownPreview.json();
    assertSwapShape(unknown, SWAP_RESPONSE_KEYS);
    assert.equal(unknown.compatibility.status, 'FAIL');
    assert.equal(unknown.compatibility.pairs[0].check, 'eligibility');
    assert.equal(unknown.compatibility.pairs[0].reason, 'PRODUCT_NOT_CANDIDATE');
    assert.equal(unknown.price.next, null);
    assert.equal(unknown.budget.total, null);

    const gpuPreview = await app.inject({
      method: 'GET',
      url: previewUrl(rec.id, 1, {
        role: 'GPU',
        product_id: fixture.ids['rtx-4060-8gb'],
        product_variant_id: fixture.variantIds['rtx-4060-8gb:SEED-RTX4060-TRIO-OC-8G'],
      }),
    });
    assert.equal(gpuPreview.statusCode, 200);
    const gpu = gpuPreview.json();
    assertSwapShape(gpu, SWAP_RESPONSE_KEYS);
    assert.equal(gpu.price.previous, 3200);
    assert.equal(gpu.price.next, 4800);
    assert.equal(gpu.price.delta, 1600);
    assert.equal(gpu.price.offer_class, 'SEED_UNVERIFIED');
    assert.equal(gpu.price.price_status, 'indicative');
    assert.equal(gpu.budget.total, 11500);
    assert.equal(gpu.budget.delta, 1600);
    assert.equal(gpu.budget.within_budget, false);

    assert.deepEqual(await counts(), before, 'every preview is read-only');
  } finally {
    await cleanupQueries(tracker.values());
    await app.close();
  }
});

test('swap preview validates ids, rank, role, product, variant and extra query parameters', async () => {
  const app = makeApp();
  const tracker = createTracker();
  try {
    const rec = await createCheapestRecommendation(app, tracker);
    const samsung = fixture.ids['samsung-990-pro-2tb'];
    const variant = fixture.variantIds['rtx-4060-8gb:SEED-RTX4060-DUAL-8G'];

    assertErrorEnvelope(
      await app.inject({ method: 'GET', url: previewUrl(UNKNOWN_ID, 1, { role: 'SSD_BOOT', product_id: samsung }) }),
      'NOT_FOUND',
      { status: 404 }
    );
    assertErrorEnvelope(
      await app.inject({ method: 'GET', url: previewUrl('not-a-uuid', 1, { role: 'SSD_BOOT', product_id: samsung }) }),
      'NOT_FOUND',
      { status: 404 }
    );
    assertErrorEnvelope(
      await app.inject({ method: 'GET', url: previewUrl(rec.id, 99, { role: 'SSD_BOOT', product_id: samsung }) }),
      'NOT_FOUND',
      { status: 404 }
    );

    for (const rank of ['0', '-1', '1.5', 'abc']) {
      const res = await app.inject({
        method: 'GET',
        url: previewUrl(rec.id, rank, { role: 'SSD_BOOT', product_id: samsung }),
      });
      assert.equal(res.statusCode, 422, 'rank ' + rank);
      assertValidation(res, 'rank');
    }

    for (const [label, params, field] of [
      ['bad role', { role: 'BOGUS', product_id: samsung }, 'role'],
      ['missing role', { product_id: samsung }, 'role'],
      ['bad product id', { role: 'SSD_BOOT', product_id: 'not-a-uuid' }, 'product_id'],
      ['missing product id', { role: 'SSD_BOOT' }, 'product_id'],
      ['empty product id', { role: 'SSD_BOOT', product_id: '' }, 'product_id'],
      ['gpu missing variant', { role: 'GPU', product_id: fixture.ids['rtx-4060-8gb'] }, 'product_variant_id'],
      ['gpu bad variant', { role: 'GPU', product_id: fixture.ids['rtx-4060-8gb'], product_variant_id: 'nope' }, 'product_variant_id'],
      ['non-gpu variant', { role: 'SSD_BOOT', product_id: samsung, product_variant_id: variant }, 'product_variant_id'],
      ['extra query param', { role: 'SSD_BOOT', product_id: samsung, extra: '1' }, 'extra'],
    ]) {
      const res = await app.inject({ method: 'GET', url: previewUrl(rec.id, 1, params) });
      assert.equal(res.statusCode, 422, label + ': ' + res.body);
      assertValidation(res, field);
    }
  } finally {
    await cleanupQueries(tracker.values());
    await app.close();
  }
});

test('swap preview reports BUILD_NOT_EVALUABLE when the live catalog loses the persisted build or all offers', async () => {
  const app = makeApp();
  const tracker = createTracker();
  try {
    const rec = await createCheapestRecommendation(app, tracker);
    const samsung = fixture.ids['samsung-990-pro-2tb'];

    await pool.query(
      "UPDATE store_offer SET availability = 'OUT_OF_STOCK' WHERE product_id = $1",
      [fixture.ids['ryzen-5-7500f']]
    );
    try {
      const res = await app.inject({
        method: 'GET',
        url: previewUrl(rec.id, 1, { role: 'SSD_BOOT', product_id: samsung }),
      });
      assert.equal(res.statusCode, 404);
      const body = assertErrorEnvelope(res, 'BUILD_NOT_EVALUABLE', { status: 404 });
      assert.match(body.message, /CPU/);
    } finally {
      await pool.query(
        "UPDATE store_offer SET availability = 'IN_STOCK' WHERE product_id = $1",
        [fixture.ids['ryzen-5-7500f']]
      );
    }

    const allGone = await withAllOffersUnavailable(() => app.inject({
      method: 'GET',
      url: previewUrl(rec.id, 1, { role: 'SSD_BOOT', product_id: samsung }),
    }));
    assert.equal(allGone.statusCode, 404);
    assertErrorEnvelope(allGone, 'BUILD_NOT_EVALUABLE', { status: 404 });
  } finally {
    await cleanupQueries(tracker.values());
    await app.close();
  }
});

/* -------------------------------------------------------------------------- */
/* swap commit                                                                */
/* -------------------------------------------------------------------------- */

function commitUrl(id, rank) {
  return '/v1/recommendations/' + id + '/builds/' + rank + '/swap';
}

test('swap commit refuses incompatible and ineligible candidates, commits once, and GET serves the swapped build', async () => {
  const app = makeApp();
  const tracker = createTracker();
  try {
    const rec = await createCheapestRecommendation(app, tracker);
    const beforeRefusals = await counts();

    const incompatible = await app.inject({
      method: 'POST',
      url: commitUrl(rec.id, 1),
      payload: { role: 'CPU', product_id: fixture.ids['ryzen-5-8600g'] },
    });
    assert.equal(incompatible.statusCode, 409);
    assertErrorEnvelope(incompatible, 'SWAP_NOT_COMMITTABLE', { status: 409 });
    assert.deepEqual(await counts(), beforeRefusals, 'an incompatible commit writes nothing');

    const ineligible = await app.inject({
      method: 'POST',
      url: commitUrl(rec.id, 1),
      payload: { role: 'CPU', product_id: fixture.ids['test-bare-cpu'] },
    });
    assert.equal(ineligible.statusCode, 409);
    const ineligibleBody = assertErrorEnvelope(ineligible, 'SWAP_NOT_COMMITTABLE', { status: 409 });
    assert.match(ineligibleBody.message, /NO_ELIGIBLE_OFFER/);
    assert.deepEqual(await counts(), beforeRefusals, 'an ineligible commit writes nothing');

    const committed = await app.inject({
      method: 'POST',
      url: commitUrl(rec.id, 1),
      payload: { role: 'SSD_BOOT', product_id: fixture.ids['samsung-990-pro-2tb'] },
    });
    assert.equal(committed.statusCode, 201, committed.body);
    assert.equal(committed.headers['cache-control'], 'no-store');
    const body = committed.json();
    assertSwapShape(body, SWAP_COMMIT_KEYS);
    assert.equal(body.price.previous, 800);
    assert.equal(body.price.next, 1500);
    assert.equal(body.price.delta, 700);
    assert.equal(body.price.offer_class, 'SEED_UNVERIFIED');
    assert.equal(body.price.price_status, 'indicative');
    assert.equal(body.budget.budget_amount, 9900);
    assert.equal(body.budget.total, 10600);
    assert.equal(body.budget.delta, 700);
    assert.equal(body.budget.within_budget, false);
    assert.deepEqual(Object.keys(body.swapped).sort(), ['committed_at', 'engine_version', 'role']);
    assert.equal(body.swapped.role, 'SSD_BOOT');
    assert.equal(body.swapped.engine_version, ENGINE_VERSION);
    assert.ok(!Number.isNaN(Date.parse(body.swapped.committed_at)));

    const second = await app.inject({
      method: 'POST',
      url: commitUrl(rec.id, 1),
      payload: { role: 'SSD_BOOT', product_id: fixture.ids['samsung-990-pro-2tb'] },
    });
    assert.equal(second.statusCode, 409);
    assertErrorEnvelope(second, 'SWAP_ALREADY_COMMITTED', { status: 409 });

    const fetched = await app.inject({ method: 'GET', url: '/v1/recommendations/' + rec.id });
    assert.equal(fetched.statusCode, 200);
    const served = fetched.json();
    assert.equal(served.builds.length, 1);
    const build = served.builds[0];
    assert.equal(build.rank, 1);
    assert.equal(build.total_price, 10600);
    assert.equal(build.explanation, null);
    assert.deepEqual(build.swapped, body.swapped);
    assert.equal(build.price_status, 'indicative');
    const ssd = build.components.find((component) => component.role === 'SSD_BOOT');
    assert.equal(ssd.product_id, fixture.ids['samsung-990-pro-2tb']);
    assert.equal(ssd.slug, 'samsung-990-pro-2tb');
    assert.equal(ssd.name, 'Samsung 990 Pro 2TB');
    assert.equal(ssd.price_used, 1500);
    assert.equal(ssd.offer_class, 'SEED_UNVERIFIED');
    assert.equal(build.components.length, 8);

    const reverse = await app.inject({
      method: 'GET',
      url: previewUrl(rec.id, 1, { role: 'SSD_BOOT', product_id: fixture.ids['wd-blue-sn580-1tb'] }),
    });
    assert.equal(reverse.statusCode, 200);
    const reverseBody = reverse.json();
    assert.equal(reverseBody.price.previous, 1500);
    assert.equal(reverseBody.price.next, 800);
    assert.equal(reverseBody.price.delta, -700);
    assert.equal(reverseBody.budget.total, 9900);
    assert.equal(reverseBody.budget.within_budget, true);
  } finally {
    await cleanupQueries(tracker.values());
    await app.close();
  }
});

test('swap commit validates id, rank, body fields and GPU variant rules', async () => {
  const app = makeApp();
  const tracker = createTracker();
  try {
    const rec = await createCheapestRecommendation(app, tracker);
    const samsung = fixture.ids['samsung-990-pro-2tb'];
    const variant = fixture.variantIds['rtx-4060-8gb:SEED-RTX4060-DUAL-8G'];

    assertErrorEnvelope(
      await app.inject({ method: 'POST', url: commitUrl('not-a-uuid', 1), payload: { role: 'SSD_BOOT', product_id: samsung } }),
      'NOT_FOUND',
      { status: 404 }
    );
    assertErrorEnvelope(
      await app.inject({ method: 'POST', url: commitUrl(UNKNOWN_ID, 1), payload: { role: 'SSD_BOOT', product_id: samsung } }),
      'NOT_FOUND',
      { status: 404 }
    );
    assertErrorEnvelope(
      await app.inject({ method: 'POST', url: commitUrl(rec.id, 99), payload: { role: 'SSD_BOOT', product_id: samsung } }),
      'NOT_FOUND',
      { status: 404 }
    );

    for (const rank of ['0', '-1', '1.5', 'abc']) {
      const res = await app.inject({
        method: 'POST',
        url: commitUrl(rec.id, rank),
        payload: { role: 'SSD_BOOT', product_id: samsung },
      });
      assert.equal(res.statusCode, 422, 'rank ' + rank);
      assertValidation(res, 'rank');
    }

    const cases = [
      ['missing role', { product_id: samsung }, 'role'],
      ['missing product_id', { role: 'SSD_BOOT' }, 'product_id'],
      ['bad role', { role: 'BOGUS', product_id: samsung }, 'role'],
      ['bad product_id', { role: 'SSD_BOOT', product_id: 'nope' }, 'product_id'],
      ['gpu missing variant', { role: 'GPU', product_id: fixture.ids['rtx-4060-8gb'] }, 'product_variant_id'],
      ['gpu bad variant', { role: 'GPU', product_id: fixture.ids['rtx-4060-8gb'], product_variant_id: 'nope' }, 'product_variant_id'],
      ['non-gpu variant', { role: 'SSD_BOOT', product_id: samsung, product_variant_id: variant }, 'product_variant_id'],
      ['extra body field', { role: 'SSD_BOOT', product_id: samsung, extra: true }, 'extra'],
    ];
    for (const [label, payload, field] of cases) {
      const res = await app.inject({ method: 'POST', url: commitUrl(rec.id, 1), payload });
      assert.equal(res.statusCode, 422, label + ': ' + res.body);
      assertValidation(res, field);
    }

    const notEvaluable = await app.inject({
      method: 'POST',
      url: commitUrl(rec.id, 1),
      payload: { role: 'SSD_BOOT', product_id: samsung },
    });
    assert.equal(notEvaluable.statusCode, 201, 'validation failures left the build untouched');
    tracker.track(rec.id);
  } finally {
    await cleanupQueries(tracker.values());
    await app.close();
  }
});

test('swap commit returns BUILD_NOT_EVALUABLE when the persisted build cannot be reconstructed', async () => {
  const app = makeApp();
  const tracker = createTracker();
  try {
    const rec = await createCheapestRecommendation(app, tracker);
    const samsung = fixture.ids['samsung-990-pro-2tb'];

    await pool.query(
      "UPDATE store_offer SET availability = 'OUT_OF_STOCK' WHERE product_id = $1",
      [fixture.ids['ryzen-5-7500f']]
    );
    try {
      const before = await counts();
      const res = await app.inject({
        method: 'POST',
        url: commitUrl(rec.id, 1),
        payload: { role: 'SSD_BOOT', product_id: samsung },
      });
      assert.equal(res.statusCode, 404);
      const body = assertErrorEnvelope(res, 'BUILD_NOT_EVALUABLE', { status: 404 });
      assert.match(body.message, /CPU/);
      assert.deepEqual(await counts(), before, 'a 404 commit writes nothing');
    } finally {
      await pool.query(
        "UPDATE store_offer SET availability = 'IN_STOCK' WHERE product_id = $1",
        [fixture.ids['ryzen-5-7500f']]
      );
    }

    const allGone = await withAllOffersUnavailable(() => app.inject({
      method: 'POST',
      url: commitUrl(rec.id, 1),
      payload: { role: 'SSD_BOOT', product_id: samsung },
    }));
    assert.equal(allGone.statusCode, 404);
    assertErrorEnvelope(allGone, 'BUILD_NOT_EVALUABLE', { status: 404 });
  } finally {
    await cleanupQueries(tracker.values());
    await app.close();
  }
});

test('a persisted build without GPU role previews null arithmetic and commits with SWAP_ROLE_ABSENT', async () => {
  const app = makeApp();
  const tracker = createTracker();
  try {
    const model = await repository.selectActiveScoringModel(pool, null);
    const version = await engine.catalogVersion(pool);
    const queryId = (await pool.query(
      'INSERT INTO recommendation_query'
      + ' (scoring_model_id, budget_amount, currency, use_case, catalog_version)'
      + " VALUES ($1, 5000, 'MAD', 'GAMING', $2) RETURNING id",
      [model.id, version]
    )).rows[0].id;
    tracker.track(queryId);
    const candidateId = (await pool.query(
      "INSERT INTO build_candidate (recommendation_query_id, total_price, score, compatibility_status)"
      + " VALUES ($1, 2500, 40, 'PASS') RETURNING id",
      [queryId]
    )).rows[0].id;
    await pool.query(
      'INSERT INTO recommendation_result'
      + ' (recommendation_query_id, build_candidate_id, rank, engine_version, explanation)'
      + " VALUES ($1, $2, 1, $3, 'manual fixture')",
      [queryId, candidateId, ENGINE_VERSION]
    );
    await pool.query(
      'INSERT INTO build_component'
      + ' (build_candidate_id, product_id, component_role, selected_price, currency, offer_class)'
      + " VALUES ($1, $2, 'CPU', 1800, 'MAD', 'SEED_UNVERIFIED'),"
      + "        ($1, $3, 'SSD_BOOT', 800, 'MAD', 'SEED_UNVERIFIED')",
      [candidateId, fixture.ids['ryzen-5-7500f'], fixture.ids['wd-blue-sn580-1tb']]
    );

    const gpuPreview = await app.inject({
      method: 'GET',
      url: previewUrl(queryId, 1, {
        role: 'GPU',
        product_id: fixture.ids['rtx-4060-8gb'],
        product_variant_id: fixture.variantIds['rtx-4060-8gb:SEED-RTX4060-DUAL-8G'],
      }),
    });
    assert.equal(gpuPreview.statusCode, 200);
    const preview = gpuPreview.json();
    assertSwapShape(preview, SWAP_RESPONSE_KEYS);
    assert.ok(['PASS', 'UNKNOWN'].includes(preview.compatibility.status));
    assert.equal(preview.price.previous, null);
    assert.equal(preview.price.next, 3200);
    assert.equal(preview.price.delta, null);
    assert.equal(preview.price.offer_class, 'SEED_UNVERIFIED');
    assert.equal(preview.price.price_status, 'indicative');
    assert.equal(preview.budget.budget_amount, 5000);
    assert.equal(preview.budget.total, null);
    assert.equal(preview.budget.delta, null);
    assert.equal(preview.budget.within_budget, null);

    const before = await counts();
    const gpuCommit = await app.inject({
      method: 'POST',
      url: commitUrl(queryId, 1),
      payload: {
        role: 'GPU',
        product_id: fixture.ids['rtx-4060-8gb'],
        product_variant_id: fixture.variantIds['rtx-4060-8gb:SEED-RTX4060-DUAL-8G'],
      },
    });
    assert.equal(gpuCommit.statusCode, 409);
    assertErrorEnvelope(gpuCommit, 'SWAP_ROLE_ABSENT', { status: 409 });
    assert.deepEqual(await counts(), before, 'a role-absent commit writes nothing');

    const cpuPreview = await app.inject({
      method: 'GET',
      url: previewUrl(queryId, 1, { role: 'CPU', product_id: fixture.ids['ryzen-5-8600g'] }),
    });
    assert.equal(cpuPreview.statusCode, 200);
    const cpu = cpuPreview.json();
    assert.equal(cpu.price.previous, 1800);
    assert.equal(cpu.price.next, 2800);
    assert.equal(cpu.price.delta, 1000);
    assert.equal(cpu.budget.total, 3500);
    assert.equal(cpu.budget.delta, 1000);
    assert.equal(cpu.budget.within_budget, true);
  } finally {
    await cleanupQueries(tracker.values());
    await app.close();
  }
});

/* -------------------------------------------------------------------------- */
/* catalog: list, detail, price history                                       */
/* -------------------------------------------------------------------------- */

test('catalog list is complete, sorted, paginated by keyset and cacheable', async () => {
  const app = makeApp();
  try {
    const res = await app.inject({ method: 'GET', url: '/v1/catalog/products?limit=100' });
    assert.equal(res.statusCode, 200);
    assertFreshCache(res);
    const body = res.json();
    assert.deepEqual(Object.keys(body).sort(), ['next_cursor', 'products']);
    assert.equal(body.next_cursor, null);
    assert.equal(body.products.length, 17);
    const slugs = body.products.map((product) => product.slug);
    assert.deepEqual(slugs, [...slugs].sort(), 'products are ordered by slug ascending');
    assert.equal(new Set(slugs).size, slugs.length);
    assert.ok(!slugs.includes('test-discontinued-cpu'));
    assert.ok(!slugs.includes('test-uncategorized'));

    for (const product of body.products) {
      assert.deepEqual(Object.keys(product).sort(), [
        'category', 'display_name', 'from_price', 'has_offer', 'id', 'image_url',
        'offer_class', 'slug', 'variants',
      ]);
      assert.match(product.id, UUID_RE);
      assert.match(product.slug, SLUG_RE);
      assert.equal(typeof product.display_name, 'string');
      assert.ok(product.display_name.length > 0);
      assert.ok(!product.display_name.startsWith('Seed '));
      assert.equal(typeof product.category, 'string');
      assert.ok(Array.isArray(product.variants));
      for (const variant of product.variants) {
        assert.deepEqual(Object.keys(variant).sort(), ['id', 'sku']);
        assert.match(variant.id, UUID_RE);
        assert.equal(typeof variant.sku, 'string');
        assert.ok(variant.sku.length > 0);
      }
      assert.equal(product.has_offer, product.from_price !== null);
      if (product.has_offer) {
        assert.equal(typeof product.from_price, 'number');
        assert.ok(product.from_price > 0);
        assert.equal(product.offer_class, 'SEED_UNVERIFIED');
      } else {
        assert.equal(product.from_price, null);
        assert.equal(product.offer_class, null);
      }
    }

    const bySlug = Object.fromEntries(body.products.map((product) => [product.slug, product]));
    assert.equal(bySlug['ryzen-5-7500f'].display_name, 'Ryzen 5 7500F');
    assert.equal(bySlug['ryzen-5-7500f'].category, 'CPU');
    assert.equal(bySlug['ryzen-5-7500f'].from_price, 1800);
    assert.equal(bySlug['ryzen-5-7500f'].offer_class, 'SEED_UNVERIFIED');
    assert.equal(bySlug['ryzen-5-7500f'].image_url, 'https://example.test/img/ryzen-5-7500f.png');
    assert.deepEqual(bySlug['ryzen-5-7500f'].variants, []);
    assert.equal(bySlug['test-bare-cpu'].has_offer, false);
    assert.equal(bySlug['test-out-of-stock-cpu'].has_offer, false);
    assert.equal(bySlug['rtx-4060-8gb'].category, 'GPU');
    assert.equal(bySlug['rtx-4060-8gb'].from_price, 3200);
    assert.deepEqual(bySlug['rtx-4060-8gb'].variants, fixture.variantsBySlug['rtx-4060-8gb']);

    const seen = [];
    let cursor = null;
    for (let page = 0; page < 5; page += 1) {
      const url = '/v1/catalog/products?limit=7' + (cursor === null ? '' : '&cursor=' + encodeURIComponent(cursor));
      const pageRes = await app.inject({ method: 'GET', url });
      assert.equal(pageRes.statusCode, 200);
      const pageBody = pageRes.json();
      assert.ok(pageBody.products.length <= 7);
      seen.push(...pageBody.products.map((product) => product.slug));
      if (pageBody.next_cursor === null) {
        assert.ok(pageBody.products.length <= 7);
        cursor = null;
        break;
      }
      assert.equal(pageBody.next_cursor, pageBody.products[pageBody.products.length - 1].slug);
      cursor = pageBody.next_cursor;
    }
    assert.deepEqual(seen, slugs, 'walking the cursor visits every product once in order');

    const beyond = await app.inject({ method: 'GET', url: '/v1/catalog/products?cursor=zzzzzz' });
    assert.equal(beyond.statusCode, 200);
    assert.deepEqual(beyond.json(), { products: [], next_cursor: null });

    const gpuOnly = await app.inject({ method: 'GET', url: '/v1/catalog/products?role=GPU' });
    assert.equal(gpuOnly.statusCode, 200);
    assert.deepEqual(gpuOnly.json().products.map((product) => product.slug), ['rtx-4060-8gb']);

    const cpuOnly = await app.inject({ method: 'GET', url: '/v1/catalog/products?role=CPU' });
    assert.equal(cpuOnly.statusCode, 200);
    assert.deepEqual(
      cpuOnly.json().products.map((product) => product.slug),
      ['ryzen-5-7500f', 'ryzen-5-8600g', 'test-bare-cpu', 'test-out-of-stock-cpu']
    );
    assert.ok(cpuOnly.json().products.every((product) => product.category === 'CPU'));

    const notModified = await app.inject({
      method: 'GET',
      url: '/v1/catalog/products?limit=100',
      headers: { 'if-none-match': res.headers.etag },
    });
    assert.equal(notModified.statusCode, 304);
    assert.equal(notModified.body, '');
    assertFreshCache(notModified);

    const wildcard = await app.inject({
      method: 'GET',
      url: '/v1/catalog/products?limit=100',
      headers: { 'if-none-match': '*' },
    });
    assert.equal(wildcard.statusCode, 304);

    const otherTag = await app.inject({
      method: 'GET',
      url: '/v1/catalog/products?limit=100',
      headers: { 'if-none-match': 'W/"0000000000000000000000000000000000000000"' },
    });
    assert.equal(otherTag.statusCode, 200);
    assert.deepEqual(otherTag.json(), body);
  } finally {
    await app.close();
  }
});

test('catalog list rejects invalid query parameters with 422', async () => {
  const app = makeApp();
  try {
    for (const [label, query, field] of [
      ['bad role', 'role=BOGUS', 'role'],
      ['limit 0', 'limit=0', 'limit'],
      ['limit 101', 'limit=101', 'limit'],
      ['limit negative', 'limit=-1', 'limit'],
      ['limit non numeric', 'limit=abc', 'limit'],
      ['limit huge', 'limit=9999', 'limit'],
      ['extra query param', 'use_case=GAMING', 'use_case'],
      ['empty cursor', 'cursor=', 'cursor'],
      ['long cursor', 'cursor=' + 'a'.repeat(201), 'cursor'],
    ]) {
      const res = await app.inject({ method: 'GET', url: '/v1/catalog/products?' + query });
      assert.equal(res.statusCode, 422, label + ': ' + res.body);
      assertValidation(res, field);
    }
  } finally {
    await app.close();
  }
});

test('catalog detail serves specs, priced offers, provenance and cache validators', async () => {
  const app = makeApp();
  try {
    const ryzen = await app.inject({ method: 'GET', url: '/v1/catalog/products/ryzen-5-7500f' });
    assert.equal(ryzen.statusCode, 200);
    assertFreshCache(ryzen);
    const detail = ryzen.json();
    assert.deepEqual(Object.keys(detail).sort(), [
      'category', 'disclaimer', 'display_name', 'image_url', 'offers', 'price_status', 'slug', 'specs',
    ]);
    assert.equal(detail.slug, 'ryzen-5-7500f');
    assert.equal(detail.display_name, 'Ryzen 5 7500F');
    assert.equal(detail.category, 'CPU');
    assert.equal(detail.price_status, 'indicative');
    assert.equal(detail.disclaimer, 'Prix indicatifs, non actualisés.');
    assert.equal(detail.image_url, 'https://example.test/img/ryzen-5-7500f.png');
    assert.equal(typeof detail.specs, 'object');
    assert.ok(detail.specs !== null && !Array.isArray(detail.specs));
    for (const identity of ['id', 'product_id', 'slug']) {
      assert.equal(detail.specs[identity], undefined, 'identity column ' + identity + ' must be stripped');
    }
    assert.equal(detail.specs.cores, 6);
    assert.equal(detail.specs.threads, 12);
    assert.equal(detail.specs.tdp_watts, 65);
    assert.equal(detail.specs.integrated_gpu_present, false);
    assert.match(detail.specs.socket_id, UUID_RE);
    assert.deepEqual(detail.offers, [{
      price: 1800,
      currency: 'MAD',
      offer_class: 'SEED_UNVERIFIED',
      store_name: 'Seed NextGamer',
      product_url: 'https://example.test/offers/ryzen-5-7500f',
      seller_name: 'Seed NextGamer',
    }]);

    const gpu = await app.inject({ method: 'GET', url: '/v1/catalog/products/rtx-4060-8gb' });
    assert.equal(gpu.statusCode, 200);
    const gpuDetail = gpu.json();
    assert.equal(gpuDetail.category, 'GPU');
    assert.equal(gpuDetail.price_status, 'indicative');
    assert.equal(gpuDetail.image_url, null);
    assert.equal(gpuDetail.specs.product_variant_id, undefined);
    assert.equal(gpuDetail.specs.length_mm, 240);
    assert.deepEqual(gpuDetail.offers.map((offer) => offer.price), [3200, 4800]);
    assert.ok(gpuDetail.offers.every((offer) => offer.currency === 'MAD'));
    assert.ok(gpuDetail.offers.every((offer) => offer.offer_class === 'SEED_UNVERIFIED'));
    assert.equal(gpuDetail.offers[0].store_name, 'Seed NextGamer');
    assert.equal(gpuDetail.offers[0].seller_name, 'Seed NextGamer');
    assert.equal(gpuDetail.offers[0].product_url, 'https://example.test/offers/rtx-4060-8gb/SEED-RTX4060-DUAL-8G');
    assert.equal(gpuDetail.offers[1].store_name, 'Seed UltraPC');
    assert.equal(gpuDetail.offers[1].seller_name, 'Seed UltraPC');
    assert.equal(gpuDetail.offers[1].product_url, 'https://example.test/offers/rtx-4060-8gb/SEED-RTX4060-TRIO-OC-8G');

    const bare = await app.inject({ method: 'GET', url: '/v1/catalog/products/test-bare-cpu' });
    assert.equal(bare.statusCode, 200);
    const bareDetail = bare.json();
    assert.deepEqual(bareDetail.offers, []);
    assert.equal(bareDetail.price_status, null);
    assert.equal(bareDetail.specs.cores, 4);

    const oos = await app.inject({ method: 'GET', url: '/v1/catalog/products/test-out-of-stock-cpu' });
    assert.equal(oos.statusCode, 200);
    assert.deepEqual(oos.json().offers, []);
    assert.equal(oos.json().price_status, null);

    for (const slug of ['no-such-product', 'test-discontinued-cpu', 'test-uncategorized']) {
      const res = await app.inject({ method: 'GET', url: '/v1/catalog/products/' + slug });
      assert.equal(res.statusCode, 404);
      assertErrorEnvelope(res, 'NOT_FOUND', { status: 404 });
    }

    const notModified = await app.inject({
      method: 'GET',
      url: '/v1/catalog/products/ryzen-5-7500f',
      headers: { 'if-none-match': ryzen.headers.etag },
    });
    assert.equal(notModified.statusCode, 304);
    assert.equal(notModified.body, '');
    assertFreshCache(notModified);
    const wildcard = await app.inject({
      method: 'GET',
      url: '/v1/catalog/products/ryzen-5-7500f',
      headers: { 'if-none-match': '*' },
    });
    assert.equal(wildcard.statusCode, 304);
  } finally {
    await app.close();
  }
});

test('catalog price history collapses moments, serves thin data honestly and rejects unknown slugs', async () => {
  const app = makeApp();
  try {
    const ryzen = await app.inject({ method: 'GET', url: '/v1/catalog/products/ryzen-5-7500f/price-history' });
    assert.equal(ryzen.statusCode, 200);
    assertFreshCache(ryzen);
    const history = ryzen.json();
    assert.deepEqual(Object.keys(history).sort(), [
      'change_amount', 'change_pct', 'currency', 'disclaimer', 'latest_price',
      'max_price', 'min_price', 'observation_count', 'points', 'slug',
    ]);
    assert.equal(history.slug, 'ryzen-5-7500f');
    assert.equal(history.currency, 'MAD');
    assert.equal(history.observation_count, 3);
    assert.deepEqual(history.points, [
      { observed_at: '2026-11-01T10:00:00.000Z', price: 1700, offer_class: 'SEED_UNVERIFIED' },
      { observed_at: '2026-11-15T10:00:00.000Z', price: 1800, offer_class: 'SEED_UNVERIFIED' },
      { observed_at: '2026-12-01T10:00:00.000Z', price: 1600, offer_class: 'SEED_UNVERIFIED' },
    ]);
    assert.equal(history.latest_price, 1600);
    assert.equal(history.min_price, 1600);
    assert.equal(history.max_price, 1800);
    assert.equal(history.change_amount, -100);
    assert.equal(history.change_pct, -5.88);
    assert.equal(history.disclaimer, 'Prix indicatifs, non actualisés.');

    const msi = (await app.inject({ method: 'GET', url: '/v1/catalog/products/msi-pro-b650m-p/price-history' })).json();
    assert.equal(msi.observation_count, 1);
    assert.equal(msi.latest_price, 1500);
    assert.equal(msi.min_price, 1500);
    assert.equal(msi.max_price, 1500);
    assert.equal(msi.change_amount, null);
    assert.equal(msi.change_pct, null);

    const empty = (await app.inject({ method: 'GET', url: '/v1/catalog/products/ryzen-5-8600g/price-history' })).json();
    assert.deepEqual(empty.points, []);
    assert.equal(empty.observation_count, 0);
    for (const field of ['latest_price', 'min_price', 'max_price', 'change_amount', 'change_pct']) {
      assert.equal(empty[field], null);
    }

    const gpu = (await app.inject({ method: 'GET', url: '/v1/catalog/products/rtx-4060-8gb/price-history' })).json();
    assert.equal(gpu.observation_count, 2);
    assert.deepEqual(gpu.points.map((point) => [point.observed_at, point.price]), [
      ['2026-11-20T10:00:00.000Z', 3200],
      ['2026-12-02T10:00:00.000Z', 3000],
    ]);
    assert.equal(gpu.change_amount, -200);
    assert.equal(gpu.change_pct, -6.25);

    const oos = (await app.inject({ method: 'GET', url: '/v1/catalog/products/test-out-of-stock-cpu/price-history' })).json();
    assert.equal(oos.observation_count, 1);
    assert.equal(oos.points[0].price, 1000);

    for (const slug of ['no-such-product', 'test-discontinued-cpu', 'test-uncategorized']) {
      const res = await app.inject({ method: 'GET', url: '/v1/catalog/products/' + slug + '/price-history' });
      assert.equal(res.statusCode, 404);
      assertErrorEnvelope(res, 'NOT_FOUND', { status: 404 });
    }

    const notModified = await app.inject({
      method: 'GET',
      url: '/v1/catalog/products/ryzen-5-7500f/price-history',
      headers: { 'if-none-match': ryzen.headers.etag },
    });
    assert.equal(notModified.statusCode, 304);
    assert.equal(notModified.body, '');
    assertFreshCache(notModified);
  } finally {
    await app.close();
  }
});

/* -------------------------------------------------------------------------- */
/* presets                                                                    */
/* -------------------------------------------------------------------------- */

async function insertQueryRow(tracker, options) {
  const model = options.model;
  const id = (await pool.query(
    'INSERT INTO recommendation_query'
    + ' (scoring_model_id, budget_amount, currency, use_case, catalog_version, created_at)'
    + ' VALUES ($1, $2, $3, $4, $5, $6::timestamptz) RETURNING id',
    [model.id, options.budget, options.currency || 'MAD', options.useCase, options.catalogVersion, options.createdAt]
  )).rows[0].id;
  tracker.track(id);
  return id;
}

async function insertRank1Build(queryId, options) {
  const candidateId = (await pool.query(
    'INSERT INTO build_candidate (recommendation_query_id, total_price, score, compatibility_status)'
    + " VALUES ($1, 9000, $2, 'PASS') RETURNING id",
    [queryId, options.score]
  )).rows[0].id;
  await pool.query(
    'INSERT INTO recommendation_result (recommendation_query_id, build_candidate_id, rank, engine_version)'
    + ' VALUES ($1, $2, 1, $3)',
    [queryId, candidateId, ENGINE_VERSION]
  );
  await pool.query(
    'INSERT INTO build_component'
    + ' (build_candidate_id, product_id, component_role, selected_price, currency, offer_class)'
    + " VALUES ($1, $2, 'CPU', 1800, 'MAD', $3)",
    [candidateId, fixture.ids['ryzen-5-7500f'], options.offerClass]
  );
}

async function insertPresetRow(key, queryId) {
  await pool.query(
    'INSERT INTO recommendation_preset'
    + ' (use_case, currency, catalog_version, budget_amount, query_id, generated_at)'
    + ' VALUES ($1, $2, $3, $4, $5, $6::timestamptz)',
    [key.useCase, key.currency, key.catalogVersion, key.budget, queryId, key.generatedAt]
  );
}

test('GET /v1/presets serves the current shelf cheapest-first, falls back to stale, and handles empty', async () => {
  const app = makeApp();
  const tracker = createTracker();
  try {
    const model = await repository.selectActiveScoringModel(pool, null);
    const currentVersion = await engine.catalogVersion(pool);
    const oldVersion = 'c'.repeat(32);

    const q9000 = await insertQueryRow(tracker, {
      model, budget: 9000, useCase: 'GAMING', catalogVersion: currentVersion, createdAt: '2026-12-01T00:00:00Z',
    });
    const q12000 = await insertQueryRow(tracker, {
      model, budget: 12000, useCase: 'GAMING', catalogVersion: currentVersion, createdAt: '2026-12-01T00:00:00Z',
    });
    const q15000 = await insertQueryRow(tracker, {
      model, budget: 15000, useCase: 'GAMING', catalogVersion: currentVersion, createdAt: '2026-12-01T00:00:00Z',
    });
    await insertRank1Build(q12000, { score: '61.25', offerClass: 'VERIFIED' });
    await insertRank1Build(q15000, { score: '58.15', offerClass: 'SEED_UNVERIFIED' });

    await insertPresetRow({
      useCase: 'GAMING', currency: 'MAD', catalogVersion: currentVersion, budget: 15000, generatedAt: '2026-12-05T00:00:00Z',
    }, q15000);
    await insertPresetRow({
      useCase: 'GAMING', currency: 'MAD', catalogVersion: currentVersion, budget: 9000, generatedAt: '2026-12-03T00:00:00Z',
    }, q9000);
    await insertPresetRow({
      useCase: 'GAMING', currency: 'MAD', catalogVersion: currentVersion, budget: 12000, generatedAt: '2026-12-04T00:00:00Z',
    }, q12000);

    const decoyCase = await insertQueryRow(tracker, {
      model, budget: 7000, useCase: 'WORKSTATION', catalogVersion: currentVersion, createdAt: '2026-12-06T00:00:00Z',
    });
    await insertPresetRow({
      useCase: 'WORKSTATION', currency: 'MAD', catalogVersion: currentVersion, budget: 7000, generatedAt: '2026-12-06T00:00:00Z',
    }, decoyCase);

    const oldQuery = await insertQueryRow(tracker, {
      model, budget: 8000, useCase: 'GAMING', catalogVersion: oldVersion, createdAt: '2026-12-07T00:00:00Z',
    });
    await insertPresetRow({
      useCase: 'GAMING', currency: 'MAD', catalogVersion: oldVersion, budget: 8000, generatedAt: '2026-12-07T00:00:00Z',
    }, oldQuery);

    const fresh = await app.inject({ method: 'GET', url: '/v1/presets?use_case=GAMING&currency=MAD' });
    assert.equal(fresh.statusCode, 200);
    assertFreshCache(fresh);
    const freshBody = fresh.json();
    assert.deepEqual(Object.keys(freshBody).sort(), [
      'budget_stops', 'catalog_version', 'generated_at', 'presets', 'stale',
    ]);
    assert.equal(freshBody.catalog_version, currentVersion);
    assert.equal(freshBody.stale, false);
    assert.equal(freshBody.generated_at, '2026-12-05T00:00:00.000Z');
    assert.deepEqual(freshBody.budget_stops, [9000, 12000, 15000]);
    assert.deepEqual(freshBody.presets, [
      { budget_amount: 9000, recommendation_id: q9000, build_score: null, price_status: null },
      { budget_amount: 12000, recommendation_id: q12000, build_score: 61.25, price_status: 'verified' },
      { budget_amount: 15000, recommendation_id: q15000, build_score: 58.15, price_status: 'indicative' },
    ]);

    const notModified = await app.inject({
      method: 'GET',
      url: '/v1/presets?use_case=GAMING&currency=MAD',
      headers: { 'if-none-match': fresh.headers.etag },
    });
    assert.equal(notModified.statusCode, 304);
    assert.equal(notModified.body, '');
    assertFreshCache(notModified);

    const wildcard = await app.inject({
      method: 'GET',
      url: '/v1/presets?use_case=GAMING&currency=MAD',
      headers: { 'if-none-match': '*' },
    });
    assert.equal(wildcard.statusCode, 304);

    const other = await app.inject({
      method: 'GET',
      url: '/v1/presets?use_case=GAMING&currency=MAD',
      headers: { 'if-none-match': 'W/"0000000000000000000000000000000000000000"' },
    });
    assert.equal(other.statusCode, 200);
    assert.deepEqual(other.json(), freshBody);

    await pool.query(
      'DELETE FROM recommendation_preset WHERE catalog_version = $1 AND use_case = $2',
      [currentVersion, 'GAMING']
    );
    const stale = await app.inject({ method: 'GET', url: '/v1/presets?use_case=GAMING&currency=MAD' });
    assert.equal(stale.statusCode, 200);
    assertStaleCache(stale);
    const staleBody = stale.json();
    assert.equal(staleBody.catalog_version, oldVersion);
    assert.equal(staleBody.stale, true);
    assert.equal(staleBody.generated_at, '2026-12-07T00:00:00.000Z');
    assert.deepEqual(staleBody.presets, [
      { budget_amount: 8000, recommendation_id: oldQuery, build_score: null, price_status: null },
    ]);
    assert.deepEqual(staleBody.budget_stops, [8000]);
    assert.notEqual(stale.headers.etag, fresh.headers.etag);

    const staleNotModified = await app.inject({
      method: 'GET',
      url: '/v1/presets?use_case=GAMING&currency=MAD',
      headers: { 'if-none-match': stale.headers.etag },
    });
    assert.equal(staleNotModified.statusCode, 304);
    assert.equal(staleNotModified.body, '');

    await pool.query('DELETE FROM recommendation_preset WHERE catalog_version = $1', [oldVersion]);
    const empty = await app.inject({ method: 'GET', url: '/v1/presets?use_case=GAMING&currency=MAD' });
    assert.equal(empty.statusCode, 200);
    assertFreshCache(empty);
    const emptyBody = empty.json();
    assert.equal(emptyBody.catalog_version, currentVersion);
    assert.equal(emptyBody.stale, false);
    assert.equal(emptyBody.generated_at, null);
    assert.deepEqual(emptyBody.presets, []);
    assert.deepEqual(emptyBody.budget_stops, []);
  } finally {
    await cleanupQueries(tracker.values());
    await app.close();
  }
});

test('GET /v1/presets validates query parameters and fails closed on digest errors', async () => {
  const app = makeApp();
  try {
    for (const [label, query, field] of [
      ['no params', '', 'use_case'],
      ['missing use_case', '?currency=MAD', 'use_case'],
      ['missing currency', '?use_case=GAMING', 'currency'],
      ['unknown use_case', '?use_case=OFFICE&currency=MAD', 'use_case'],
      ['unknown currency', '?use_case=GAMING&currency=EUR', 'currency'],
      ['lowercase currency', '?use_case=GAMING&currency=mad', 'currency'],
      ['extra param', '?use_case=GAMING&currency=MAD&extra=1', 'extra'],
    ]) {
      const res = await app.inject({ method: 'GET', url: '/v1/presets' + query });
      assert.equal(res.statusCode, 422, label + ': ' + res.body);
      const body = assertValidation(res, field);
      if (label === 'unknown use_case') {
        assert.match(body.details[0].message, /GAMING/);
        assert.match(body.details[0].message, /WORKSTATION/);
      }
    }
  } finally {
    await app.close();
  }

  const secret = 'digest SQL failure SELECT catalog FROM /srv/app/engine.js';
  const failingDigestEngine = Object.assign({}, engine, {
    catalogVersion: async () => { throw new Error(secret); },
  });
  const digestApp = makeApp({ engine: failingDigestEngine });
  try {
    const res = await digestApp.inject({
      method: 'GET',
      url: '/v1/presets?use_case=GAMING&currency=MAD',
    });
    assert.equal(res.statusCode, 503);
    const body = assertErrorEnvelope(res, 'CATALOG_VERSION_UNAVAILABLE', {
      status: 503,
      forbidden: secret,
    });
    assertNoInternalLeak(body);
    assert.equal(
      (await digestApp.inject({ method: 'GET', url: '/v1/catalog/products' })).statusCode,
      200,
      'a digest failure does not break the catalog reads'
    );
  } finally {
    await digestApp.close();
  }
});

/* -------------------------------------------------------------------------- */
/* suite-level residue check                                                  */
/* -------------------------------------------------------------------------- */

test('contract suite left no Layer 4 or preset rows behind', async () => {
  assert.deepEqual(await counts(), {
    recommendation_profile: 0,
    recommendation_query: 0,
    build_candidate: 0,
    build_component: 0,
    recommendation_result: 0,
    build_rejection: 0,
    recommendation_swap: 0,
    recommendation_preset: 0,
  });
});
