'use strict';

// packages/recommendation-runtime/test/query-index.test.js — the query public
// barrel (Decision 10 / Decision 17.1 surface, plus the Decision 47 catalog
// digest) now lives in this package, batch `step-5-w1-final-loaders`.
//
// The barrel re-exports two already-moved loaders without wrappers, so its key
// set is the whole contract. The behavioural suites (`load-query-input.test.js`,
// `catalog-version.test.js`) stay at the old paths and exercise the
// implementation directly.
//
// DB-free and dependency-free: loading the barrel executes no query.
//
//   npm run test:runtime        (from the repo root)

const { test } = require('node:test');
const assert = require('node:assert/strict');

const barrel = require('../src/query');

test('query barrel: exposes exactly the six approved names', () => {
  assert.deepEqual(Object.keys(barrel).sort(), [
    'CATALOG_COVERED_TABLES',
    'CATALOG_VERSION_SQL',
    'REQUIRED_ROLES',
    'SELECT_QUERY_INPUT_SQL',
    'catalogVersion',
    'loadQueryInput',
  ]);
});
