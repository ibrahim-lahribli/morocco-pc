'use strict';

/**
 * apps/api/test/unit/openapi-docs.test.js - the standalone OpenAPI document in
 * docs/openapi.json.
 *
 * The committed document is generated from the Fastify app's served swagger
 * output plus the enrichment in apps/api/scripts/lib/openapi-docs.js. These
 * tests fail when the committed file is stale, when the OpenAPI 3.0 structure
 * is invalid, or when any documented example stops matching its schema. They do
 * not touch the served contract (contract/openapi-1.12.0.json), which remains
 * pinned by openapi-snapshot.test.js.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const stub = require('../helpers/stub');
const {
  buildOpenApiDocument,
  serializeDocument,
} = require('../../scripts/lib/openapi-docs');
const {
  validateOpenApiDocument,
  validateValueAgainstSchema,
} = require('../../scripts/lib/openapi-validate');

const REPO_ROOT = path.resolve(__dirname, '..', '..', '..', '..');
const DOC_PATH = path.join(REPO_ROOT, 'docs', 'openapi.json');

const EXPECTED_PATHS = [
  '/v1/catalog/products',
  '/v1/catalog/products/{slug}',
  '/v1/catalog/products/{slug}/price-history',
  '/v1/docs/json',
  '/v1/health',
  '/v1/meta/options',
  '/v1/presets',
  '/v1/recommendations',
  '/v1/recommendations/{id}',
  '/v1/recommendations/{id}/builds/{rank}/swap',
  '/v1/recommendations/{id}/builds/{rank}/swap-preview',
];

const CACHEABLE_GETS = [
  '/v1/catalog/products',
  '/v1/catalog/products/{slug}',
  '/v1/catalog/products/{slug}/price-history',
  '/v1/presets',
];

function readCommitted() {
  return JSON.parse(fs.readFileSync(DOC_PATH, 'utf8'));
}

function firstDifferingLine(actualText, expectedText) {
  const actual = actualText.split('\n');
  const expected = expectedText.split('\n');
  const total = Math.max(actual.length, expected.length);
  for (let index = 0; index < total; index += 1) {
    if (actual[index] !== expected[index]) {
      return {
        line: index + 1,
        committed: expected[index] === undefined ? '<end of file>' : expected[index],
        generated: actual[index] === undefined ? '<end of file>' : actual[index],
      };
    }
  }
  return null;
}

function operations(document) {
  const list = [];
  for (const [pathKey, pathItem] of Object.entries(document.paths)) {
    for (const [method, operation] of Object.entries(pathItem)) {
      if (method === 'get' || method === 'post') list.push({ pathKey, method, operation });
    }
  }
  return list;
}

test('docs/openapi.json is up to date with the export script', async () => {
  const generated = serializeDocument(await buildOpenApiDocument());
  const committed = fs.readFileSync(DOC_PATH, 'utf8');
  const difference = firstDifferingLine(committed, generated);
  assert.equal(
    difference,
    null,
    difference === null
      ? ''
      : 'docs/openapi.json is stale at line ' + difference.line + '\n'
        + '  committed: ' + difference.committed + '\n'
        + '  generated: ' + difference.generated + '\n'
        + 'Run `npm run export:openapi` and commit docs/openapi.json.'
  );
});

test('the committed document is valid OpenAPI 3.x and every JSON example matches its schema', () => {
  const document = readCommitted();
  const result = validateOpenApiDocument(document);
  assert.deepEqual(result.problems, [], 'validation problems: ' + result.problems.join('; '));
  assert.equal(result.ok, true);
  assert.equal(result.stats.paths, 11);
  assert.equal(result.stats.operations, 11);
  assert.equal(result.stats.requestBodies, 2);
  assert.ok(result.stats.responses >= 50, 'every operation declares its response statuses');
  assert.ok(result.stats.examples >= 80, 'every JSON response and request body has examples');
  assert.equal(result.stats.invalidRequestExamples, 7);
});

test('every registered handler route is in the standalone document, including hidden docs', async () => {
  const document = readCommitted();
  assert.deepEqual(Object.keys(document.paths).sort(), EXPECTED_PATHS.slice().sort());

  const inventory = document['x-route-inventory'];
  assert.deepEqual(inventory.counts, {
    totalRegisteredRoutes: 21,
    handlerRoutes: 11,
    servedOpenApiPaths: 10,
    standaloneOpenApiPaths: 11,
    synthesizedHeadRoutes: 9,
    wildcardRoutes: 1,
  });
  assert.equal(inventory.handlerRoutes.length, 11);
  assert.equal(inventory.synthesizedHeadRoutes.length, 9);
  assert.equal(inventory.wildcardRoutes.length, 1);
  assert.equal(inventory.wildcardRoutes[0].method, 'OPTIONS');
  assert.equal(inventory.wildcardRoutes[0].url, '*');
  assert.ok(inventory.synthesizedHeadRoutes.every((route) => route.method === 'HEAD' && route.synthesizedByFastify));

  const docsRoute = inventory.handlerRoutes.find((route) => route.url === '/v1/docs/json');
  assert.ok(docsRoute, 'the docs route is recorded in the inventory');
  assert.equal(docsRoute.hiddenFromServedOpenApi, true);
  assert.equal(docsRoute.includedInStandaloneOpenApi, true);

  for (const route of inventory.handlerRoutes) {
    const pathItem = document.paths[route.openapiPath];
    assert.ok(pathItem, route.method + ' ' + route.url + ' has a paths entry');
    const operation = pathItem[route.method.toLowerCase()];
    assert.ok(operation, route.method + ' ' + route.url + ' has an operation');
    assert.ok(typeof operation.operationId === 'string' && operation.operationId.length > 0);
    assert.ok(typeof operation.summary === 'string' && operation.summary.length > 0);
    assert.ok(typeof operation.description === 'string' && operation.description.length > 0);
    assert.ok(Array.isArray(operation.tags) && operation.tags.length === 1);
  }

  const app = stub.createTestApp();
  await app.ready();
  try {
    const served = app.swagger();
    assert.equal(served.paths['/v1/docs/json'], undefined, 'served document still hides the docs route');
    assert.equal(Object.keys(served.paths).length, 10);
    assert.equal(
      served.info.description,
      'Recommendation API over the morocco-pc engine. Prices are indicative.',
      'served document keeps its own short description'
    );
    assert.equal(served.tags, undefined, 'tags are only added by the standalone export');
    assert.equal(served.security, undefined, 'security is only added by the standalone export');
    assert.equal(served['x-route-inventory'], undefined, 'inventory is only added by the standalone export');
  } finally {
    await app.close();
  }
});

test('the document declares no authentication and explains status, ranking and units', () => {
  const document = readCommitted();
  assert.deepEqual(document.security, []);
  assert.equal(document.openapi, '3.0.3');
  assert.equal(document.info.version, '1.12.0');
  assert.ok(document.tags.length >= 5);
  for (const snippet of [
    'No authentication',
    'MAD',
    'not cents',
    'UNKNOWN',
    'PASS',
    'FAIL',
    'explanation',
    'input_effects',
    'fictional',
    '10 KiB',
    'request_id',
  ]) {
    assert.ok(
      document.info.description.includes(snippet),
      'info.description explains ' + JSON.stringify(snippet)
    );
  }
});

test('request and response examples cover success, invalid input and a valid no-build result', () => {
  const document = readCommitted();
  const createRecommendation = document.paths['/v1/recommendations'].post;
  const requestContent = createRecommendation.requestBody.content['application/json'];
  assert.deepEqual(Object.keys(requestContent.examples).sort(), ['gaming1440p', 'minimalWorkstation']);

  for (const name of Object.keys(requestContent.examples)) {
    const value = requestContent.examples[name].value;
    assert.equal(validateValueAgainstSchema(requestContent.schema, value).valid, true, name + ' is valid');
  }

  const invalid = createRecommendation.requestBody['x-invalid-request-examples'];
  assert.deepEqual(Object.keys(invalid).sort(), ['invalidBudget', 'unknownCurrency', 'unknownUseCase']);
  assert.equal(invalid.invalidBudget.kind, 'schema');
  assert.equal(invalid.unknownCurrency.kind, 'vocabulary');
  assert.equal(invalid.unknownUseCase.kind, 'vocabulary');
  for (const entry of Object.values(invalid)) {
    assert.equal(validateValueAgainstSchema(requestContent.schema, entry.requestBody).valid, entry.kind === 'vocabulary');
    assert.equal(entry.expectedStatus, 422);
  }

  const statusResponseSchema = (operation, status) => operation.responses[status]
    .content['application/json'].schema;
  for (const entry of Object.values(invalid)) {
    assert.equal(
      validateValueAgainstSchema(statusResponseSchema(createRecommendation, '422'), entry.expectedResponse).valid,
      true
    );
  }

  const validExample = structuredClone(requestContent.examples.gaming1440p.value);
  validExample.budget_amount = 0;
  assert.equal(
    validateValueAgainstSchema(requestContent.schema, validExample).valid,
    false,
    'budget_amount 0 violates exclusiveMinimum and must be rejected'
  );

  const created = createRecommendation.responses['201'].content['application/json'];
  const reused = createRecommendation.responses['200'].content['application/json'];
  assert.deepEqual(Object.keys(created.examples), ['created']);
  assert.deepEqual(Object.keys(reused.examples).sort(), ['noBuild', 'reused']);
  assert.equal(reused.examples.noBuild.value.builds.length, 0);
  assert.equal(reused.examples.noBuild.value.budget_floor.within_budget, false);
  assert.equal(reused.examples.noBuild.value.reason, null);
  assert.equal(created.examples.created.value.builds.length > 0, true);

  const commit = document.paths['/v1/recommendations/{id}/builds/{rank}/swap'].post;
  const commitContent = commit.requestBody.content['application/json'];
  assert.deepEqual(Object.keys(commitContent.examples).sort(), ['cpuSwap', 'gpuSwap']);
  assert.deepEqual(
    Object.keys(commit.requestBody['x-invalid-request-examples']).sort(),
    ['malformedProductId', 'missingGpuVariant', 'unexpectedVariant', 'unknownRole']
  );
});

test('the document records 413, cache, conditional-request and rate-limit behaviour', () => {
  const document = readCommitted();

  for (const url of ['/v1/recommendations', '/v1/recommendations/{id}/builds/{rank}/swap']) {
    const operation = document.paths[url].post;
    const response = operation.responses['413'];
    assert.ok(response, url + ' declares 413');
    assert.ok(response.content['application/json'].schema, url + ' 413 carries the error envelope');
    assert.ok(response.content['application/json'].examples.payloadTooLarge);
  }

  for (const url of CACHEABLE_GETS) {
    const operation = document.paths[url].get;
    const headerParameter = operation.parameters.find((parameter) => parameter.in === 'header');
    assert.equal(headerParameter.name, 'If-None-Match');
    assert.equal(headerParameter.required, false);
    assert.deepEqual(headerParameter.schema, { type: 'string' });
    assert.ok(typeof headerParameter.description === 'string' && headerParameter.description.length > 0);
  }

  for (const response of [
    document.paths['/v1/recommendations/{id}/builds/{rank}/swap-preview'].get.responses['200'],
    document.paths['/v1/recommendations/{id}/builds/{rank}/swap'].post.responses['201'],
  ]) {
    assert.equal(response.headers['Cache-Control'].example, 'no-store');
  }

  for (const { pathKey, method, operation } of operations(document)) {
    for (const [status, response] of Object.entries(operation.responses)) {
      assert.notEqual(response.description, 'Default Response', method + ' ' + pathKey + ' ' + status);
      assert.ok(typeof response.description === 'string' && response.description.length > 0);
      for (const headerName of ['x-ratelimit-limit', 'x-ratelimit-remaining', 'x-ratelimit-reset']) {
        assert.ok(
          response.headers && response.headers[headerName] && response.headers[headerName].schema,
          method + ' ' + pathKey + ' ' + status + ' declares ' + headerName
        );
      }
      if (status === '429') {
        assert.ok(response.headers['Retry-After'], method + ' ' + pathKey + ' 429 declares Retry-After');
      }
    }
  }
});

test('the validator fails on an invalid example or a missing example', () => {
  const document = readCommitted();

  const badExample = structuredClone(document);
  badExample.paths['/v1/recommendations'].post.responses['201']
    .content['application/json'].examples.created.value.builds = 'not-an-array';
  const badResult = validateOpenApiDocument(badExample);
  assert.equal(badResult.ok, false);
  assert.ok(
    badResult.problems.some((problem) => problem.includes('example does not match schema')),
    'an example that violates its schema is reported'
  );

  const missingExample = structuredClone(document);
  delete missingExample.paths['/v1/health'].get.responses['200']
    .content['application/json'].examples;
  const missingResult = validateOpenApiDocument(missingExample);
  assert.equal(missingResult.ok, false);
  assert.ok(
    missingResult.problems.some((problem) => problem.includes('at least one example is required')),
    'a JSON response without examples is reported'
  );
});
