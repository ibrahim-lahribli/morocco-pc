'use strict';

/**
 * apps/api/scripts/lib/openapi-validate.js - structural and example validation
 * for the standalone OpenAPI document.
 *
 * This checks the OpenAPI 3.0 structure this project emits and, more importantly,
 * validates EVERY JSON request and response example against its declared JSON
 * Schema with Ajv. A separate check validates the generated document against
 * the vendored official OpenAPI 3.0.3 JSON Schema.
 */

const Ajv = require('ajv');
const AjvDraft04 = require('ajv-draft-04');
const OFFICIAL_OAS_303_SCHEMA = require('./oas-3.0.3-schema.json');

function createAjv() {
  return new Ajv({ strict: false, allErrors: true, validateFormats: false });
}

function formatAjvError(error) {
  const at = typeof error.instancePath === 'string' && error.instancePath.length > 0
    ? error.instancePath
    : '/';
  return at + ' ' + error.message;
}

function toAjvCompatibleSchema(schema) {
  if (Array.isArray(schema)) return schema.map(toAjvCompatibleSchema);
  if (schema === null || typeof schema !== 'object') return schema;
  const result = {};
  for (const [key, value] of Object.entries(schema)) {
    if (key === 'exclusiveMinimum' && value === true && typeof schema.minimum === 'number') {
      result.exclusiveMinimum = schema.minimum;
      continue;
    }
    if (key === 'exclusiveMaximum' && value === true && typeof schema.maximum === 'number') {
      result.exclusiveMaximum = schema.maximum;
      continue;
    }
    result[key] = toAjvCompatibleSchema(value);
  }
  return result;
}

function schemaValidator(ajv, schema, cache) {
  if (cache.has(schema)) return cache.get(schema);
  let validate;
  try {
    validate = ajv.compile(toAjvCompatibleSchema(schema));
  } catch (error) {
    validate = { compileError: error && error.message ? error.message : String(error) };
  }
  cache.set(schema, validate);
  return validate;
}

function checkValueAgainstSchema(ajv, schema, value, cache, path, problems) {
  if (schema === null || typeof schema !== 'object') {
    problems.push(path + ': schema is not an object');
    return false;
  }
  const validate = schemaValidator(ajv, schema, cache);
  if (validate.compileError) {
    problems.push(path + ': schema failed to compile with Ajv: ' + validate.compileError);
    return false;
  }
  const ok = validate(value);
  if (!ok) {
    const details = (validate.errors || []).map(formatAjvError).join('; ');
    problems.push(path + ': example does not match schema: ' + details);
    return false;
  }
  return true;
}

function validateExampleMap(ajv, schema, examplesMap, cache, path, problems) {
  if (examplesMap === undefined) {
    problems.push(path + ': at least one example is required');
    return 0;
  }
  if (examplesMap === null || typeof examplesMap !== 'object' || Array.isArray(examplesMap)) {
    problems.push(path + ': examples must be an object keyed by example name');
    return 0;
  }
  const names = Object.keys(examplesMap);
  if (names.length === 0) {
    problems.push(path + ': at least one example is required');
    return 0;
  }
  let count = 0;
  for (const name of names) {
    const example = examplesMap[name];
    const examplePath = path + '.' + name;
    if (example === null || typeof example !== 'object' || Array.isArray(example)) {
      problems.push(examplePath + ': example must be an object with summary and value');
      continue;
    }
    if (typeof example.summary !== 'string' || example.summary.length === 0) {
      problems.push(examplePath + ': summary must be a non-empty string');
    }
    if (!Object.prototype.hasOwnProperty.call(example, 'value')) {
      problems.push(examplePath + ': value is required');
      continue;
    }
    count += 1;
    checkValueAgainstSchema(ajv, schema, example.value, cache, examplePath + '.value', problems);
  }
  return count;
}

function validateParameter(ajv, parameter, cache, path, problems) {
  if (parameter === null || typeof parameter !== 'object') {
    problems.push(path + ': parameter must be an object');
    return;
  }
  if (typeof parameter.name !== 'string' || parameter.name.length === 0) {
    problems.push(path + ': parameter name is required');
  }
  if (!['query', 'path', 'header', 'cookie'].includes(parameter.in)) {
    problems.push(path + ': parameter in must be query, path, header or cookie');
  }
  if (parameter.in === 'path' && parameter.required !== true) {
    problems.push(path + ': path parameters must be required');
  }
  if (typeof parameter.description !== 'string' || parameter.description.length === 0) {
    problems.push(path + ': parameter description is required');
  }
  if (parameter.schema && Object.prototype.hasOwnProperty.call(parameter, 'example')) {
    checkValueAgainstSchema(
      ajv,
      parameter.schema,
      parameter.example,
      cache,
      path + '.example',
      problems
    );
  }
}

function validateRequestBody(ajv, requestBody, operationPath, responses, cache, problems, stats) {
  if (requestBody === null || typeof requestBody !== 'object') {
    problems.push(operationPath + '.requestBody: must be an object');
    return;
  }
  const content = requestBody.content && requestBody.content['application/json'];
  if (!content || !content.schema) {
    problems.push(operationPath + '.requestBody.content["application/json"].schema: required');
    return;
  }
  stats.requestBodies += 1;
  stats.examples += validateExampleMap(
    ajv,
    content.schema,
    content.examples,
    cache,
    operationPath + '.requestBody.content["application/json"].examples',
    problems
  );

  const invalid = requestBody['x-invalid-request-examples'];
  if (invalid === undefined) return;
  if (invalid === null || typeof invalid !== 'object' || Array.isArray(invalid)) {
    problems.push(operationPath + '.requestBody["x-invalid-request-examples"]: must be an object');
    return;
  }
  const validate = schemaValidator(ajv, content.schema, cache);
  for (const [name, entry] of Object.entries(invalid)) {
    const entryPath = operationPath + '.requestBody["x-invalid-request-examples"].' + name;
    if (entry === null || typeof entry !== 'object') {
      problems.push(entryPath + ': must be an object');
      continue;
    }
    if (typeof entry.summary !== 'string' || entry.summary.length === 0) {
      problems.push(entryPath + ': summary is required');
    }
    if (!Object.prototype.hasOwnProperty.call(entry, 'requestBody')) {
      problems.push(entryPath + ': requestBody is required');
      continue;
    }
    if (entry.kind !== 'schema' && entry.kind !== 'vocabulary') {
      problems.push(entryPath + ': kind must be "schema" or "vocabulary"');
    }
    if (validate.compileError) {
      problems.push(entryPath + ': request schema failed to compile with Ajv: ' + validate.compileError);
    } else {
      const valid = validate(entry.requestBody);
      if (entry.kind === 'schema' && valid) {
        problems.push(entryPath + ': schema-invalid request body unexpectedly passed schema validation');
      }
      if (entry.kind === 'vocabulary' && !valid) {
        problems.push(entryPath + ': vocabulary-invalid request body should still pass shape validation');
      }
    }
    const status = String(entry.expectedStatus);
    const response = responses[status];
    if (!response) {
      problems.push(entryPath + ': expectedStatus ' + status + ' is not a declared response');
      continue;
    }
    const responseSchema = response.content
      && response.content['application/json']
      && response.content['application/json'].schema;
    if (!responseSchema) {
      problems.push(entryPath + ': expectedStatus ' + status + ' declares no JSON response schema');
      continue;
    }
    if (entry.expectedResponse === undefined) {
      problems.push(entryPath + ': expectedResponse is required');
    } else {
      checkValueAgainstSchema(
        ajv,
        responseSchema,
        entry.expectedResponse,
        cache,
        entryPath + '.expectedResponse',
        problems
      );
    }
    stats.invalidRequestExamples += 1;
  }
}

function validateOpenApiDocument(document) {
  const problems = [];
  const stats = {
    paths: 0,
    operations: 0,
    headOperations: 0,
    responses: 0,
    examples: 0,
    requestBodies: 0,
    invalidRequestExamples: 0,
  };

  if (document === null || typeof document !== 'object' || Array.isArray(document)) {
    return { ok: false, problems: ['document: must be an object'], stats };
  }
  if (typeof document.openapi !== 'string' || !/^3\.\d+\.\d+$/.test(document.openapi)) {
    problems.push('openapi: must be an OpenAPI 3.x version string (got ' + JSON.stringify(document.openapi) + ')');
  }
  if (document.info === null || typeof document.info !== 'object') {
    problems.push('info: must be an object');
  } else {
    if (typeof document.info.title !== 'string' || document.info.title.length === 0) {
      problems.push('info.title: must be a non-empty string');
    }
    if (typeof document.info.version !== 'string' || document.info.version.length === 0) {
      problems.push('info.version: must be a non-empty string');
    }
    if (typeof document.info.description !== 'string' || document.info.description.length === 0) {
      problems.push('info.description: must be a non-empty string');
    }
  }
  if (!Array.isArray(document.tags) || document.tags.length === 0) {
    problems.push('tags: must be a non-empty array');
  } else {
    const tagNames = new Set(document.tags.map((tag) => tag && tag.name));
    for (const tag of document.tags) {
      if (!tag || typeof tag.name !== 'string' || tag.name.length === 0) {
        problems.push('tags: every tag needs a name');
      } else if (typeof tag.description !== 'string' || tag.description.length === 0) {
        problems.push('tags.' + tag.name + ': description is required');
      }
    }
    if (Array.isArray(document.security) && document.security.length > 0) {
      problems.push('security: expected an empty array (the API has no authentication)');
    }
  }
  if (document.security !== undefined && !Array.isArray(document.security)) {
    problems.push('security: must be an array');
  }

  if (document.paths === null || typeof document.paths !== 'object' || Array.isArray(document.paths)) {
    problems.push('paths: must be an object');
    return { ok: false, problems, stats };
  }

  const ajv = createAjv();
  const schemaCache = new WeakMap();
  const operationIds = new Map();
  const tagNames = new Set(Array.isArray(document.tags) ? document.tags.map((tag) => tag && tag.name) : []);

  for (const [pathKey, pathItem] of Object.entries(document.paths)) {
    stats.paths += 1;
    if (!pathKey.startsWith('/')) {
      problems.push('paths[' + JSON.stringify(pathKey) + ']: path must start with /');
    }
    if (pathKey.includes(':')) {
      problems.push('paths[' + JSON.stringify(pathKey) + ']: path must use {param}, not :param');
    }
    if (pathItem === null || typeof pathItem !== 'object' || Array.isArray(pathItem)) {
      problems.push('paths[' + JSON.stringify(pathKey) + ']: must be an object');
      continue;
    }
    for (const [method, operation] of Object.entries(pathItem)) {
      const operationPath = 'paths[' + JSON.stringify(pathKey) + '].' + method;
      if (!['get', 'post', 'put', 'patch', 'delete', 'options', 'head', 'trace'].includes(method)) {
        problems.push(operationPath + ': unsupported path item key');
        continue;
      }
      stats.operations += 1;
      if (method === 'head') stats.headOperations += 1;
      if (operation === null || typeof operation !== 'object') {
        problems.push(operationPath + ': operation must be an object');
        continue;
      }
      if (typeof operation.summary !== 'string' || operation.summary.length === 0) {
        problems.push(operationPath + '.summary: required');
      }
      if (typeof operation.description !== 'string' || operation.description.length === 0) {
        problems.push(operationPath + '.description: required');
      }
      if (typeof operation.operationId !== 'string' || operation.operationId.length === 0) {
        problems.push(operationPath + '.operationId: required');
      } else if (operationIds.has(operation.operationId)) {
        problems.push(operationPath + '.operationId: duplicate operationId ' + operation.operationId);
      } else {
        operationIds.set(operation.operationId, operationPath);
      }
      if (!Array.isArray(operation.tags) || operation.tags.length === 0) {
        problems.push(operationPath + '.tags: required');
      } else {
        for (const tag of operation.tags) {
          if (!tagNames.has(tag)) {
            problems.push(operationPath + '.tags: unknown tag ' + JSON.stringify(tag));
          }
        }
      }
      if (operation.parameters !== undefined) {
        if (!Array.isArray(operation.parameters)) {
          problems.push(operationPath + '.parameters: must be an array');
        } else {
          for (let i = 0; i < operation.parameters.length; i += 1) {
            validateParameter(ajv, operation.parameters[i], schemaCache, operationPath + '.parameters[' + i + ']', problems);
          }
        }
      }
      if (operation.requestBody !== undefined) {
        if (method === 'head') {
          problems.push(operationPath + '.requestBody: HEAD operations must not declare a request body');
        } else {
          validateRequestBody(
            ajv,
            operation.requestBody,
            operationPath,
            operation.responses || {},
            schemaCache,
            problems,
            stats
          );
        }
      }

      if (operation.responses === null || typeof operation.responses !== 'object') {
        problems.push(operationPath + '.responses: required');
        continue;
      }
      const responseCodes = Object.keys(operation.responses);
      if (responseCodes.length === 0) {
        problems.push(operationPath + '.responses: at least one response is required');
      }
      for (const [code, response] of Object.entries(operation.responses)) {
        const responsePath = operationPath + '.responses[' + JSON.stringify(code) + ']';
        stats.responses += 1;
        if (!/^[1-5]\d\d$|^default$/.test(code)) {
          problems.push(responsePath + ': invalid status code key');
        }
        if (response === null || typeof response !== 'object') {
          problems.push(responsePath + ': response must be an object');
          continue;
        }
        if (typeof response.description !== 'string' || response.description.length === 0) {
          problems.push(responsePath + '.description: required');
        } else if (response.description === 'Default Response') {
          problems.push(responsePath + '.description: must not be the swagger placeholder');
        }
        if (response.headers !== undefined) {
          if (response.headers === null || typeof response.headers !== 'object') {
            problems.push(responsePath + '.headers: must be an object');
          } else {
            for (const [headerName, header] of Object.entries(response.headers)) {
              if (header === null || typeof header !== 'object' || !header.schema) {
                problems.push(responsePath + '.headers[' + JSON.stringify(headerName) + ']: header needs a schema');
              }
            }
          }
        }
        if (method === 'head') {
          if (response.content !== undefined) {
            problems.push(responsePath + '.content: HEAD responses must not declare a response body');
          }
          continue;
        }
        if (code === '304') {
          if (response.content !== undefined) {
            problems.push(responsePath + '.content: 304 must not declare a body');
          }
          continue;
        }
        const content = response.content && response.content['application/json'];
        if (!content || !content.schema) {
          problems.push(responsePath + '.content["application/json"].schema: required');
          continue;
        }
        stats.examples += validateExampleMap(
          ajv,
          content.schema,
          content.examples,
          schemaCache,
          responsePath + '.content["application/json"].examples',
          problems
        );
      }
    }
  }

  return { ok: problems.length === 0, problems, stats };
}

function validateValueAgainstSchema(schema, value) {
  const ajv = createAjv();
  const validate = ajv.compile(toAjvCompatibleSchema(schema));
  return { valid: Boolean(validate(value)), errors: validate.errors || [] };
}

let officialOpenApiValidator = null;

/**
 * Validate a document against the official OpenAPI 3.0.3 JSON Schema
 * (https://spec.openapis.org/oas/3.0/schema/2021-09-28, vendored in
 * ./oas-3.0.3-schema.json). This is a separate layer from the structural and
 * Ajv example checks above.
 */
function validateOpenApiAgainstOfficialSchema(document) {
  if (officialOpenApiValidator === null) {
    const ajv = new AjvDraft04({
      strict: false,
      allErrors: true,
      validateFormats: false,
      logger: false,
    });
    officialOpenApiValidator = ajv.compile(OFFICIAL_OAS_303_SCHEMA);
  }
  const valid = Boolean(officialOpenApiValidator(document));
  return {
    valid,
    errors: (officialOpenApiValidator.errors || []).map((error) => ({
      path: error.instancePath || '/',
      keyword: error.keyword,
      message: error.message,
      schemaPath: error.schemaPath,
    })),
  };
}

module.exports = {
  validateOpenApiDocument,
  validateOpenApiAgainstOfficialSchema,
  validateValueAgainstSchema,
};
