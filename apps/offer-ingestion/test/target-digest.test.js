'use strict';

/**
 * apps/offer-ingestion/test/target-digest.test.js - the app's digest and the
 * migration ledger's digest are the SAME string.
 *
 * They have two owners on purpose (see `src/target-digest.js`): the app must run
 * without the repository root, and widening `packages/database-guard`'s pinned
 * seven-export surface is its own contract change. A duplicated derivation is
 * only acceptable while something fails when the two drift - this is that thing.
 *
 * The ledger copy is `scripts/lib/migrations.js:applyLogTarget`, which has six
 * other consumers, so it is read here rather than moved.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const { targetDigest } = require('../src/target-digest');
const { applyLogTarget } = require(path.resolve(__dirname, '..', '..', '..', 'scripts', 'lib', 'migrations'));

const URLS = [
  'postgres://u:p@ep-shared-1.eu-central-1.aws.neon.tech/neondb?sslmode=require',
  'postgres://u:p@ep-shared-1-pooler.eu-central-1.aws.neon.tech/neondb?sslmode=require',
  'postgres://u:p@ep-eu-1.eu-central-1.aws.neon.tech/neondb?sslmode=require',
  'postgresql://user:p%40ss-w0rd@ep-cool-name-12345678.c-4.us-east-2.aws.neon.tech:5432/other_db',
];

test('the app and the ledger derive the same db:<12 hex> for every shape', () => {
  for (const url of URLS) {
    assert.equal(targetDigest(url), applyLogTarget(url), url);
    assert.match(targetDigest(url), /^db:[0-9a-f]{12}$/);
  }
});

test('the pooled and direct spellings digest the same, and two databases do not', () => {
  assert.equal(targetDigest(URLS[0]), targetDigest(URLS[1]));
  assert.notEqual(targetDigest(URLS[0]), targetDigest(URLS[2]));
});

test('an unusable string is refused, never hashed into a plausible label', () => {
  for (const bad of ['', '   ', 'not a url']) {
    assert.throws(() => targetDigest(bad), TypeError, JSON.stringify(bad));
  }
});
