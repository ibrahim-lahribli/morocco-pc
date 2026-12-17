'use strict';

/**
 * apps/api/test/unit/contract-fixture-guard.test.js - the target guards of
 * helpers/contract-fixture.js.
 *
 * The contract fixture runs CREATE DATABASE and DROP DATABASE ... WITH (FORCE).
 * Nothing but these guards stops that from reaching a hosted database, so they
 * are tested here as pure functions: no connection is opened.
 */

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  assertLocalTarget,
  assertDroppableName,
  isExpiredContractDatabase,
  targetHost,
  CONTRACT_DB_PREFIX,
  REMOTE_OVERRIDE_ENV,
} = require('../helpers/contract-fixture');

const NOW = 1_800_000_000_000;

test('a remote host is refused, and the message names it', () => {
  const url = 'postgres://user:pw@ep-cool-river-12345.eu-central-1.aws.neon.tech/morocco_test';
  assert.throws(
    () => assertLocalTarget(url, {}),
    (error) => {
      assert.match(error.message, /ep-cool-river-12345\.eu-central-1\.aws\.neon\.tech/);
      assert.match(error.message, new RegExp(REMOTE_OVERRIDE_ENV));
      return true;
    }
  );
});

test('every loopback form is allowed', () => {
  for (const host of ['localhost', '127.0.0.1', '::1']) {
    const url = 'postgres://postgres@' + (host.includes(':') ? '[' + host + ']' : host) + ':5432/morocco_eval';
    assert.equal(assertLocalTarget(url, {}), host);
  }
});

test('the remote override permits a remote host', () => {
  const url = 'postgres://user:pw@ep-cool-river-12345.eu-central-1.aws.neon.tech/morocco_test';
  assert.equal(assertLocalTarget(url, { [REMOTE_OVERRIDE_ENV]: '1' }), 'ep-cool-river-12345.eu-central-1.aws.neon.tech');
});

test('the remote override must be exactly "1"', () => {
  const url = 'postgres://user:pw@db.example.test/morocco_test';
  for (const value of ['0', 'true', 'yes', '', undefined]) {
    assert.throws(() => assertLocalTarget(url, { [REMOTE_OVERRIDE_ENV]: value }), /non-loopback host/);
  }
});

test('only a name this fixture creates may be dropped', () => {
  assert.equal(assertDroppableName(CONTRACT_DB_PREFIX + '1_2_abcdef01'), CONTRACT_DB_PREFIX + '1_2_abcdef01');
  for (const name of ['morocco_test', 'postgres', 'morocco_contract', 'MOROCCO_CONTRACT_1_2_abcdef01', '', null, undefined, 42]) {
    assert.throws(() => assertDroppableName(name), /name must start with morocco_contract_/);
  }
});

test('a database older than an hour is a leak; anything else is not', () => {
  const old = CONTRACT_DB_PREFIX + (NOW - 61 * 60 * 1000) + '_4242_abcdef01';
  const fresh = CONTRACT_DB_PREFIX + (NOW - 5 * 60 * 1000) + '_4242_abcdef01';
  assert.equal(isExpiredContractDatabase(old, NOW), true);
  assert.equal(isExpiredContractDatabase(fresh, NOW), false);
});

test('a name that is not the fixture pattern is never expired', () => {
  for (const name of ['morocco_contract_backup', 'morocco_contract_abc_1_abcdef01', 'postgres', 'morocco_contract_']) {
    assert.equal(isExpiredContractDatabase(name, NOW), false);
  }
});

test('targetHost strips the IPv6 brackets URL keeps', () => {
  assert.equal(targetHost('postgres://postgres@[::1]:5432/morocco_eval'), '::1');
  assert.equal(targetHost('postgres://postgres@127.0.0.1:5432/morocco_eval'), '127.0.0.1');
});

test('deceptive host spellings are judged by the parsed host, not a substring match', () => {
  for (const url of [
    'postgres://user:pw@localhost.evil.com:5432/morocco_eval',
    'postgres://user@127.0.0.1.evil.com:5432/morocco_eval',
    'postgres://localhost@evil.example:5432/morocco_eval',
  ]) {
    assert.throws(() => assertLocalTarget(url, {}), /non-loopback host/);
  }
});

test('a host query parameter cannot override the URL hostname', () => {
  for (const url of [
    'postgres://postgres@localhost:5432/morocco_eval?host=ep-cool-river-12345.eu-central-1.aws.neon.tech',
    'postgres://postgres@localhost:5432/morocco_eval?%68ost=evil.example',
    'postgres://postgres@localhost:5432/morocco_eval?HOST=evil.example',
    'postgres://postgres@localhost:5432/morocco_eval?host=127.0.0.1&host=evil.example',
  ]) {
    assert.throws(() => assertLocalTarget(url, {}), /host.*query parameter/);
  }
});
