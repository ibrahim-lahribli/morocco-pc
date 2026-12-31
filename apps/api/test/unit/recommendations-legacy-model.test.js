'use strict';

// Change 1 v2 MUST HOLD through the real API app, real engine and real
// orchestrator (only the DB I/O namespaces and repository are faked):
//   - launch-v2@2.5.0 still serves today's persisted picks.
//   - launch-v2@2.6.0 serves the full-search picks and returns search.mode 'full'.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const stub = require('../helpers/stub');
const realEngine = require('../../src/engine');
const {
  loadFixture,
  withFullSearch,
  withFixtureEngine,
} = require('../../../../test/golden/fixture-orchestrator');

const QUERY_ID = stub.QUERY_ROW.id;
const EXPECTED_DIR = path.resolve(__dirname, '../../../../test/golden/second-half/expected');

function queryRowFor(fixture) {
  return {
    ...stub.QUERY_ROW,
    id: QUERY_ID,
    budget_amount: String(fixture.query.input.budget_amount),
    currency: fixture.query.input.currency,
    use_case: fixture.query.input.use_case,
    resolution: fixture.query.resolution,
    priority: fixture.query.priority,
    scoring_model_id: fixture.scoringModel.id,
    configuration: fixture.scoringModel.configuration,
  };
}

function rowsFor(fixture, committed) {
  const last = committed[committed.length - 1];
  const rows = [];
  for (let i = 0; i < last.selected.length; i += 1) {
    const entry = last.selected[i];
    const base = {
      rank: entry.persisted_rank,
      explanation: entry.explanation,
      result_created_at: new Date(fixture.nowMs),
      build_candidate_id: 'bc-' + (i + 1),
      total_price: Number(entry.total_price).toFixed(2),
      build_score: String(entry.build_score),
      compatibility_status: entry.compatibility_status || 'UNKNOWN',
      engine_version: last.passFacts.engineVersion,
      strategy_key: entry.strategy_key,
    };
    for (const component of entry.build.components) {
      rows.push({
        ...base,
        component_id: 'c-' + (i + 1) + '-' + component.component_role,
        role: component.component_role,
        product_id: component.product_id,
        product_variant_id: component.product_variant_id,
        selected_price: Number(component.price.selected_price).toFixed(2),
        offer_class: component.price.offer_class,
        store_offer_id: component.price.offer_id || null,
        product_name: component.product_name || component.product_id,
        product_slug: component.product_slug || null,
        variant_sku: component.variant_sku || null,
      });
    }
  }
  return rows;
}

function bodyFor(fixture) {
  const body = {
    budget_amount: fixture.query.input.budget_amount,
    currency: fixture.query.input.currency,
    use_case: fixture.query.input.use_case,
    priority: fixture.query.priority,
  };
  if (fixture.query.resolution !== null && fixture.query.resolution !== undefined) {
    body.resolution = fixture.query.resolution;
  }
  return body;
}

async function postFixture(fixture) {
  return withFixtureEngine(fixture, async ({ client, committed }) => {
    const model = {
      id: fixture.scoringModel.id,
      name: 'launch-v2',
      version: fixture.scoringModel.configuration.full_search === true ? '2.6.0' : '2.5.0',
      is_active: true,
      configuration: fixture.scoringModel.configuration,
    };
    const repository = stub.createRepositoryStub({
      async selectActiveScoringModel() {
        return model;
      },
      async createRecommendationQuery() {
        return Object.freeze({ profileId: 'prof-1', queryId: QUERY_ID });
      },
      async findReusableQuery() {
        return null;
      },
      async readRecommendationResult() {
        return { found: true, query: queryRowFor(fixture), rows: rowsFor(fixture, committed) };
      },
    });
    const pool = {
      async connect() { return client; },
      async end() {},
    };
    const app = stub.createTestApp({
      pool,
      repository,
      engine: realEngine,
      engineVersion: 'test-sha',
    });
    const response = await app.inject({
      method: 'POST',
      url: '/v1/recommendations',
      payload: bodyFor(fixture),
    });
    return { response, committed, app };
  });
}

function buildProjection(body) {
  return body.builds.map((build) => ({
    strategy_key: build.strategy_key,
    total_price: build.total_price,
    build_score: build.build_score,
  }));
}

test('launch-v2@2.5.0 serves today\'s picks through POST /v1/recommendations', async () => {
  const fixture = loadFixture('S03');
  const expected = JSON.parse(fs.readFileSync(path.join(EXPECTED_DIR, 'S03.json'), 'utf8'));
  assert.equal(fixture.scoringModel.configuration.full_search, undefined);

  const { response, committed } = await postFixture(fixture);
  assert.equal(response.statusCode, 201);
  const body = response.json();
  assert.equal(body.reason, null);
  assert.equal(body.engine_version, 'test-sha');
  assert.deepEqual(
    buildProjection(body),
    expected.explained.map((entry) => ({
      strategy_key: entry.strategy_key,
      total_price: entry.total_price,
      build_score: entry.build_score,
    }))
  );
  assert.equal(committed.length, 1);
  assert.equal(committed[0].selected.length, expected.explained.length);
});

test('launch-v2@2.6.0 serves full-search picks through the API and full-run reports search.mode full', async () => {
  const fixture = withFullSearch(loadFixture('S03'), 0.9);
  const expectedPicks = [
    { strategy_key: 'PERFORMANCE', total_price: 11997, build_score: 67.37 },
    { strategy_key: 'BALANCED', total_price: 11647, build_score: 67.07 },
    { strategy_key: 'VALUE', total_price: 9297, build_score: 61.04 },
  ];

  const { response, committed, app } = await postFixture(fixture);
  assert.equal(response.statusCode, 201);
  const body = response.json();
  assert.deepEqual(buildProjection(body), expectedPicks);
  assert.ok(committed[0].selected.length <= 3);

  // Direct full-run trace: search.mode 'full', selected-only result shape.
  const direct = await withFixtureEngine(fixture, async ({ client }) =>
    realEngine.runFullRun(client, QUERY_ID, 'test-sha')
  );
  assert.equal(direct.search.mode, 'full');
  assert.equal(direct.builds, undefined);
  assert.equal(direct.ranked, undefined);
  assert.deepEqual(
    direct.selected.map((entry) => ({
      strategy_key: entry.strategy_key,
      total_price: entry.total_price,
      build_score: entry.build_score,
    })),
    expectedPicks
  );
  assert.equal(app.engineVersion, 'test-sha');
});
