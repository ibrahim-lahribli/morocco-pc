'use strict';

/**
 * apps/api/test/unit/openapi-docs.test.js - the standalone OpenAPI document in
 * docs/openapi.json.
 *
 * The committed document is generated from the Fastify app's served swagger
 * output plus the enrichment in apps/api/scripts/lib/openapi-docs.js. These
 * tests fail when the committed file is stale, when the OpenAPI 3.0 structure
 * is invalid, or when any documented example stops matching its schema. They do
 * not touch the served contract (contract/openapi-1.14.0.json), which remains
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
  validateOpenApiAgainstOfficialSchema,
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
      if (method === 'get' || method === 'post' || method === 'head') {
        list.push({ pathKey, method, operation });
      }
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
  assert.equal(result.stats.operations, 20);
  assert.equal(result.stats.headOperations, 9);
  assert.equal(result.stats.requestBodies, 2);
  assert.equal(result.stats.responses, 102);
  assert.equal(result.stats.examples, 91);
  assert.equal(result.stats.invalidRequestExamples, 7);
});

test('the committed document is valid against the official OpenAPI 3.0.3 JSON Schema', () => {
  const document = readCommitted();
  const result = validateOpenApiAgainstOfficialSchema(document);
  assert.deepEqual(result.errors, [], 'official schema errors: ' + JSON.stringify(result.errors));
  assert.equal(result.valid, true);

  const invalid = structuredClone(document);
  invalid.paths['/v1/recommendations'].post.requestBody.content['application/json']
    .schema.properties.budget_amount = { exclusiveMinimum: 0, maximum: 1000000, type: 'number' };
  const invalidResult = validateOpenApiAgainstOfficialSchema(invalid);
  assert.equal(invalidResult.valid, false, 'numeric exclusiveMinimum violates OpenAPI 3.0.3');
  assert.ok(
    invalidResult.errors.some((error) => (
      error.path.includes('budget_amount/exclusiveMinimum')
    )),
    'the schema violation points at budget_amount.exclusiveMinimum: ' + JSON.stringify(invalidResult.errors)
  );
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
    headOperationsInStandaloneOpenApi: 9,
    wildcardRoutes: 1,
  });
  assert.equal(inventory.handlerRoutes.length, 11);
  assert.equal(inventory.synthesizedHeadRoutes.length, 9);
  assert.equal(inventory.wildcardRoutes.length, 1);
  assert.equal(inventory.wildcardRoutes[0].method, 'OPTIONS');
  assert.equal(inventory.wildcardRoutes[0].url, '*');
  assert.equal(inventory.wildcardRoutes[0].openapiPath, null);
  assert.equal(inventory.wildcardRoutes[0].representableAsOpenApiPath, false);
  assert.equal(inventory.wildcardRoutes[0].conditionalOnCorsConfiguration, true);
  assert.deepEqual(
    Object.keys(inventory.wildcardRoutes[0].responseSemantics).sort(),
    ['corsDisabledDefault', 'corsEnabledInvalidPreflight', 'corsEnabledPreflight']
  );
  for (const description of Object.values(inventory.wildcardRoutes[0].responseSemantics)) {
    assert.ok(typeof description === 'string' && description.length > 0);
  }
  assert.ok(inventory.wildcardRoutes[0].responseSemantics.corsDisabledDefault.includes('404'));
  assert.ok(inventory.wildcardRoutes[0].responseSemantics.corsEnabledPreflight.includes('204'));
  assert.ok(inventory.wildcardRoutes[0].responseSemantics.corsEnabledInvalidPreflight.includes('400'));
  assert.ok(inventory.synthesizedHeadRoutes.every((route) => route.method === 'HEAD' && route.synthesizedByFastify));
  for (const route of inventory.synthesizedHeadRoutes) {
    assert.equal(route.includedInStandaloneOpenApi, true);
    assert.equal(route.representedAs, 'head operation on the same Path Item as the GET route');
    assert.equal(route.responseBody, false);
  }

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

  let headOperationCount = 0;
  for (const [pathKey, pathItem] of Object.entries(document.paths)) {
    if (!pathItem.get) {
      assert.equal(pathItem.head, undefined, pathKey + ' without GET has no HEAD operation');
      continue;
    }
    const get = pathItem.get;
    const head = pathItem.head;
    assert.ok(head, pathKey + ' GET has a matching HEAD operation');
    headOperationCount += 1;
    assert.equal(head.operationId, 'head' + get.operationId.charAt(0).toUpperCase() + get.operationId.slice(1));
    assert.equal(head.summary, get.summary + ' (HEAD)');
    assert.deepEqual(head.tags, get.tags);
    assert.deepEqual(head.parameters, get.parameters, pathKey + ' HEAD accepts the same parameters');
    assert.equal(head.requestBody, undefined, pathKey + ' HEAD declares no request body');
    assert.deepEqual(
      Object.keys(head.responses).sort(),
      Object.keys(get.responses).sort(),
      pathKey + ' HEAD declares the same status codes as GET'
    );
    for (const [status, response] of Object.entries(head.responses)) {
      assert.equal(response.content, undefined, pathKey + ' HEAD ' + status + ' has no response body');
      assert.equal(typeof response.description, 'string');
      assert.ok(response.description.length > 0);
      assert.deepEqual(
        response.headers,
        get.responses[status].headers,
        pathKey + ' HEAD ' + status + ' declares the same headers as GET'
      );
      if (status !== '304') {
        assert.ok(response.description.startsWith('No response body. '));
      }
    }
  }
  assert.equal(headOperationCount, 9, 'every GET path has exactly one HEAD operation, including docs');
  assert.ok(document.paths['/v1/docs/json'].get);
  assert.ok(document.paths['/v1/docs/json'].head);
  assert.equal(document.paths['/v1/recommendations'].head, undefined);
  assert.equal(document.paths['/v1/recommendations/{id}/builds/{rank}/swap'].head, undefined);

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
  assert.equal(document.info.version, '1.14.0');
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
    'request.ip',
    'TRUST_PROXY',
    'in-memory',
    'not shared across separate API instances',
    'dynamic',
    'OPTIONS *',
    'HEAD',
    'budget_stops[]',
    'budget amount in MAD',
    'observation_count',
    'number of price-history observations',
    'unknown_pairwise_count',
    'number of unknown compatibility pairs',
    'not monetary amounts',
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
  assert.deepEqual(
    Object.keys(requestContent.examples).sort(),
    ['gaming1440p', 'minimalWorkstation', 'validNoBuild']
  );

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

  const validNoBuild = requestContent.examples.validNoBuild;
  const noBuildResponse = reused.examples.noBuild.value;
  assert.deepEqual(validNoBuild.value, {
    budget_amount: noBuildResponse.budget_amount,
    currency: noBuildResponse.currency,
    use_case: noBuildResponse.use_case,
  });
  assert.equal(validateValueAgainstSchema(requestContent.schema, validNoBuild.value).valid, true);
  assert.ok(validNoBuild.description.includes('noBuild'), 'validNoBuild links to noBuild response example');
  assert.ok(reused.examples.noBuild.description.includes('validNoBuild'), 'noBuild links to validNoBuild request example');

  const commit = document.paths['/v1/recommendations/{id}/builds/{rank}/swap'].post;
  const commitContent = commit.requestBody.content['application/json'];
  assert.deepEqual(Object.keys(commitContent.examples).sort(), ['cpuSwap', 'gpuSwap']);
  assert.deepEqual(
    Object.keys(commit.requestBody['x-invalid-request-examples']).sort(),
    ['malformedProductId', 'missingGpuVariant', 'unexpectedVariant', 'unknownRole']
  );
});

test('the document records 400/413/415, cache, conditional-request and rate-limit behaviour', () => {
  const document = readCommitted();

  for (const url of ['/v1/recommendations', '/v1/recommendations/{id}/builds/{rank}/swap']) {
    const operation = document.paths[url].post;
    for (const [code, exampleName] of [
      ['400', 'malformedBody'],
      ['413', 'payloadTooLarge'],
      ['415', 'unsupportedMediaType'],
    ]) {
      const response = operation.responses[code];
      assert.ok(response, url + ' declares ' + code);
      assert.ok(response.content['application/json'].schema, url + ' ' + code + ' carries the error envelope');
      assert.ok(
        response.content['application/json'].examples[exampleName],
        url + ' ' + code + ' carries its example'
      );
    }
  }

  for (const url of CACHEABLE_GETS) {
    const operation = document.paths[url].get;
    const headerParameters = operation.parameters.filter((parameter) => parameter.in === 'header');
    assert.equal(headerParameters.length, 1, url + ' declares exactly one header parameter');
    const headerParameter = headerParameters[0];
    assert.equal(headerParameter.name, 'if-none-match');
    assert.equal(headerParameter.required, false);
    assert.deepEqual(headerParameter.schema, { type: 'string' });
    assert.ok(typeof headerParameter.description === 'string' && headerParameter.description.length > 0);
    assert.ok(typeof headerParameter.example === 'string' && headerParameter.example.length > 0);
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
        assert.deepEqual(
          response.headers[headerName].schema,
          { type: 'string' },
          method + ' ' + pathKey + ' ' + status + ' ' + headerName + ' is typed as the wire header string'
        );
      }
      if (status === '429') {
        assert.ok(response.headers['Retry-After'], method + ' ' + pathKey + ' 429 declares Retry-After');
        assert.deepEqual(
          response.headers['Retry-After'].schema,
          { type: 'string' },
          method + ' ' + pathKey + ' 429 Retry-After is typed as the wire header string'
        );
        assert.ok(
          response.headers['Retry-After'].description.includes('Dynamic')
            && response.headers['Retry-After'].description.includes('seconds remaining'),
          method + ' ' + pathKey + ' 429 Retry-After is documented as dynamic remaining seconds'
        );
      }
    }
  }
});

test('both documents declare complete if-none-match metadata on the four cacheable GETs', async () => {
  const standalone = readCommitted();
  const app = stub.createTestApp();
  try {
    await app.ready();
    const served = app.swagger();
    for (const [label, document] of [['served', served], ['standalone', standalone]]) {
      for (const url of CACHEABLE_GETS) {
        const operation = document.paths[url] && document.paths[url].get;
        assert.ok(operation, label + ' documents GET ' + url);
        const headerParameters = operation.parameters.filter((parameter) => parameter.in === 'header');
        assert.equal(headerParameters.length, 1, label + ' ' + url + ' declares exactly one header parameter');
        const parameter = headerParameters[0];
        assert.equal(parameter.name, 'if-none-match', label + ' ' + url + ' keeps the lowercase header name');
        assert.equal(parameter.required, false, label + ' ' + url + ' header parameter is optional');
        assert.deepEqual(parameter.schema, { type: 'string' }, label + ' ' + url + ' header parameter is a string');
        assert.ok(
          typeof parameter.description === 'string'
            && parameter.description.includes('Conditional')
            && parameter.description.includes('ETag')
            && parameter.description.includes('304'),
          label + ' ' + url + ' documents the conditional-request description'
        );
        assert.equal(
          parameter.example,
          'W/"0123456789abcdef0123456789abcdef01234567"',
          label + ' ' + url + ' carries an ETag example'
        );
      }
    }
  } finally {
    await app.close();
  }
});

test('the health endpoint returns rate-limit headers, and both documents declare them consistently', async () => {
  const app = stub.createTestApp();
  try {
    const ok = await app.inject({ method: 'GET', url: '/v1/health' });
    assert.equal(ok.statusCode, 200);
    assert.equal(ok.headers['x-ratelimit-limit'], '120');
    assert.equal(ok.headers['x-ratelimit-remaining'], '119');
    assert.equal(typeof ok.headers['x-ratelimit-reset'], 'string');
    assert.equal(typeof ok.headers['x-request-id'], 'string');
    assert.ok(ok.headers['x-request-id'].length > 0, 'health carries the request id header');
    assert.equal(ok.headers['retry-after'], undefined, 'a non-limited response sends no Retry-After');

    let limited = null;
    for (let index = 0; index <= 120; index += 1) {
      const response = await app.inject({ method: 'GET', url: '/v1/health' });
      if (response.statusCode === 429) {
        limited = response;
        break;
      }
    }
    assert.ok(limited, 'health keeps its 120/min limit');
    assert.equal(limited.headers['retry-after'], '60');
    assert.equal(limited.headers['x-ratelimit-remaining'], '0');

    const served = app.swagger();
    const standalone = readCommitted();
    for (const [label, document] of [['served', served], ['standalone', standalone]]) {
      const operation = document.paths['/v1/health'].get;
      for (const status of ['200', '429', '500']) {
        for (const name of ['x-ratelimit-limit', 'x-ratelimit-remaining', 'x-ratelimit-reset']) {
          assert.deepEqual(
            operation.responses[status].headers[name].schema,
            { type: 'string' },
            label + ' health ' + status + ' declares ' + name + ' as a string header'
          );
        }
      }
      assert.deepEqual(
        operation.responses['429'].headers['Retry-After'].schema,
        { type: 'string' },
        label + ' health 429 declares Retry-After as a string header'
      );
      for (const status of ['200', '429', '500']) {
        assert.deepEqual(
          operation.responses[status].headers['X-Request-Id'].schema,
          { type: 'string' },
          label + ' health ' + status + ' declares X-Request-Id as a string header'
        );
      }
    }

    for (const [pathKey, pathItem] of Object.entries(served.paths)) {
      for (const [method, servedOperation] of Object.entries(pathItem)) {
        const standaloneOperation = standalone.paths[pathKey] && standalone.paths[pathKey][method];
        assert.ok(standaloneOperation, 'standalone lacks ' + method + ' ' + pathKey);
        for (const [status, servedResponse] of Object.entries(servedOperation.responses)) {
          const standaloneResponse = standaloneOperation.responses[status];
          assert.ok(standaloneResponse, 'standalone lacks ' + method + ' ' + pathKey + ' ' + status);
          const servedHeaders = servedResponse.headers || {};
          const standaloneHeaders = standaloneResponse.headers || {};
          assert.ok(
            servedHeaders['X-Request-Id'],
            'served lacks X-Request-Id on ' + method + ' ' + pathKey + ' ' + status
          );
          for (const [name, servedHeader] of Object.entries(servedHeaders)) {
            assert.ok(
              standaloneHeaders[name],
              'standalone lacks ' + name + ' on ' + method + ' ' + pathKey + ' ' + status
            );
            assert.deepEqual(
              standaloneHeaders[name].schema,
              servedHeader.schema,
              name + ' schema differs on ' + method + ' ' + pathKey + ' ' + status
            );
          }
          for (const name of Object.keys(standaloneHeaders)) {
            assert.ok(
              servedHeaders[name],
              'served lacks ' + name + ' on ' + method + ' ' + pathKey + ' ' + status
            );
          }
        }
      }
    }
  } finally {
    await app.close();
  }
});

test('the meta options vocabulary, valid requests, invalid requests and expected errors agree', () => {
  const document = readCommitted();
  const meta = document.paths['/v1/meta/options'].get.responses['200']
    .content['application/json'].examples.options.value;
  const metaUseCases = meta.use_cases.map((option) => option.value);
  assert.deepEqual(metaUseCases, ['GAMING', 'WORKSTATION', 'OFFICE']);
  const expectedUseCaseError = 'use_case must be one of: ' + metaUseCases.join(', ');

  const createRecommendation = document.paths['/v1/recommendations'].post;
  const requestContent = createRecommendation.requestBody.content['application/json'];
  for (const [name, example] of Object.entries(requestContent.examples)) {
    assert.ok(
      metaUseCases.includes(example.value.use_case),
      'request example ' + name + ' uses a declared meta use_case'
    );
  }

  const invalidUseCase = createRecommendation.requestBody['x-invalid-request-examples'].unknownUseCase;
  assert.equal(metaUseCases.includes(invalidUseCase.requestBody.use_case), false);
  assert.match(invalidUseCase.requestBody.use_case, /^[A-Z_]+$/);
  assert.equal(
    invalidUseCase.expectedResponse.details.find((detail) => detail.field === 'use_case').message,
    expectedUseCaseError
  );

  for (const [operation, label] of [
    [createRecommendation, 'POST /v1/recommendations'],
    [document.paths['/v1/presets'].get, 'GET /v1/presets'],
  ]) {
    const example = operation.responses['422'].content['application/json'].examples.unknownUseCase;
    assert.equal(
      example.value.details.find((detail) => detail.field === 'use_case').message,
      expectedUseCaseError,
      label + ' 422 example agrees with meta options vocabulary'
    );
  }

  const presetsUseCaseParameter = document.paths['/v1/presets'].get.parameters
    .find((parameter) => parameter.in === 'query' && parameter.name === 'use_case');
  assert.ok(metaUseCases.includes(presetsUseCaseParameter.example));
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

  const headWithBody = structuredClone(document);
  headWithBody.paths['/v1/health'].head.responses['200'].content = {
    'application/json': { schema: { type: 'object' } },
  };
  const headBodyResult = validateOpenApiDocument(headWithBody);
  assert.equal(headBodyResult.ok, false);
  assert.ok(
    headBodyResult.problems.some((problem) => problem.includes('HEAD responses must not declare a response body')),
    'a HEAD response with a body is reported'
  );
});
