'use strict';

/**
 * apps/api/test/unit/frontend-fields.test.js - the v1.11 additive fields that
 * the new frontend reads (DB-free, through the real routes).
 *
 * `strategy_label` is PRESENTATION of a persisted key, so the tests pin both:
 * the three known labels, and the null answer for a null or future key. The key
 * itself is asserted unchanged, because a label must never replace it.
 *
 * `not_included` is ONE constant served by both verbs. The tests read it from
 * the contract module, so a second spelling in a route would fail here.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { Value } = require('@sinclair/typebox/value');

const contracts = require('../../src/contracts');
const stub = require('../helpers/stub');
const { strategyLabel, STRATEGY_LABELS } = require('../../src/routes/recommendations');

function contractErrors(schema, value) {
  return [...Value.Errors(schema, value)].map((error) => (error.path || '/') + ' ' + error.message);
}

async function post(app) {
  return app.inject({ method: 'POST', url: '/v1/recommendations', payload: stub.validBody() });
}

test('strategy_label maps the three known keys, and GET and POST agree', async () => {
  const app = stub.createTestApp();
  const postBody = (await post(app)).json();
  assert.deepEqual(contractErrors(contracts.RecommendationResponseSchema, postBody), []);

  assert.deepEqual(
    postBody.builds.map((build) => build.strategy_key),
    ['PERFORMANCE', 'VALUE'],
    'strategy_key is unchanged by the new label'
  );
  assert.deepEqual(
    postBody.builds.map((build) => build.strategy_label),
    ['Haut de gamme', 'Meilleur rapport qualité/prix']
  );

  const getBody = (await app.inject({ method: 'GET', url: '/v1/recommendations/' + postBody.id })).json();
  assert.deepEqual(getBody.builds, postBody.builds, 'the label is derived on the one shared read path');
  assert.deepEqual(contractErrors(contracts.RecommendationResponseSchema, getBody), []);
});

test('strategy_label is null for a null or unknown key, and the key is still served', async () => {
  const rows = stub.SAMPLE_ROWS.map((row, index) => {
    if (index === 0) return Object.assign({}, row, { strategy_key: 'FUTURE_ARCHETYPE' });
    if (index === 1) return Object.assign({}, row, { strategy_key: 'FUTURE_ARCHETYPE' });
    return Object.assign({}, row, { strategy_key: null });
  });
  const repository = stub.createRepositoryStub({
    async readRecommendationResult() {
      return { found: true, query: stub.QUERY_ROW, rows };
    },
  });
  const app = stub.createTestApp({ repository });
  const body = (await post(app)).json();

  assert.deepEqual(contractErrors(contracts.RecommendationResponseSchema, body), []);
  assert.deepEqual(
    body.builds.map((build) => build.strategy_key),
    ['FUTURE_ARCHETYPE', null],
    'an unknown key is passed through untouched, and a null one stays null'
  );
  assert.deepEqual(body.builds.map((build) => build.strategy_label), [null, null]);
});

test('strategyLabel is a pure lookup, not a guess', () => {
  assert.equal(strategyLabel('BALANCED'), 'Équilibrée');
  assert.equal(strategyLabel('PERFORMANCE'), 'Haut de gamme');
  assert.equal(strategyLabel('VALUE'), 'Meilleur rapport qualité/prix');
  assert.equal(strategyLabel(null), null);
  assert.equal(strategyLabel(undefined), null);
  assert.equal(strategyLabel('balanced'), null, 'the key is a closed vocabulary');
  assert.equal(strategyLabel(42), null);
  assert.deepEqual(Object.keys(STRATEGY_LABELS).sort(), ['BALANCED', 'PERFORMANCE', 'VALUE']);
});

test('not_included is the ONE constant on GET and POST, and no build field moves', async () => {
  const expected = ['Windows', 'Montage', 'Livraison', 'Écran', 'Clavier et souris'];
  assert.deepEqual(contracts.NOT_INCLUDED, expected, 'the contract constant is the source');

  const app = stub.createTestApp();
  const postBody = (await post(app)).json();
  assert.deepEqual(postBody.not_included, expected);
  assert.equal(postBody.builds.length, 2, 'the field never changes the number of builds');

  const getBody = (await app.inject({ method: 'GET', url: '/v1/recommendations/' + postBody.id })).json();
  assert.deepEqual(getBody.not_included, expected);
  assert.deepEqual(contractErrors(contracts.RecommendationResponseSchema, getBody), []);
});
