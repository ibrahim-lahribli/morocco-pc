'use strict';

// Decision 69: SSD capacity loader for spending_rules build scoring.

const { test } = require('node:test');
const assert = require('node:assert/strict');

const {
  loadSsdCapacities,
  SELECT_SSD_CAPACITIES_SQL,
} = require('../src/scoring/load-ssd-capacities');

const SSD_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const SSD_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

function makeDb(rows) {
  const calls = [];
  return {
    calls,
    async query(sql, params) {
      calls.push({ sql, params });
      return { rows };
    },
  };
}

test('SSD capacity SQL is candidate-scoped, parameterized and ordered', () => {
  assert.ok(SELECT_SSD_CAPACITIES_SQL.includes('FROM ssd_spec'));
  assert.ok(SELECT_SSD_CAPACITIES_SQL.includes('ANY($1::uuid[])'));
  assert.ok(SELECT_SSD_CAPACITIES_SQL.includes('ORDER BY product_id ASC'));
  assert.ok(!SELECT_SSD_CAPACITIES_SQL.includes('${'));
});

test('loadSsdCapacities sorts ids, returns a frozen map and keeps null capacity', async () => {
  const db = makeDb([
    { product_id: SSD_B, capacity_gb: null },
    { product_id: SSD_A, capacity_gb: 500 },
  ]);
  const out = await loadSsdCapacities([SSD_B, SSD_A, SSD_A], db);
  assert.deepEqual(db.calls, [{ sql: SELECT_SSD_CAPACITIES_SQL, params: [[SSD_A, SSD_B]] }]);
  assert.ok(Object.isFrozen(out));
  assert.ok(Object.isFrozen(out.capacities));
  assert.deepEqual(Object.keys(out.capacities), [SSD_A, SSD_B]);
  assert.deepEqual(out.capacities, { [SSD_A]: 500, [SSD_B]: null });
});

test('loadSsdCapacities rejects empty or malformed product ids', async () => {
  const db = makeDb([]);
  await assert.rejects(() => loadSsdCapacities([], db), (error) => error.field === 'product_ids');
  await assert.rejects(() => loadSsdCapacities([''], db), (error) => error.field === 'product_ids');
});
