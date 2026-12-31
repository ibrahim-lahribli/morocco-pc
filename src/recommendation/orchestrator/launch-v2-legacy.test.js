'use strict';

// Change 1 v2 MUST HOLD: launch-v2@2.5.0 through the real full-run orchestration
// still reproduces the committed second-half golden outputs exactly.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { runRecommendationFullRun } = require('../../../packages/recommendation-runtime/src/orchestrator/full-run');
const { buildSignature } = require('../../../packages/recommendation-core/src/ranking/rank');
const { loadFixture, withFixtureEngine } = require('../../../test/golden/fixture-orchestrator');

const QUERY_ID = '11111111-1111-4111-8111-111111111111';
const MANIFEST = path.resolve(__dirname, '../../../test/golden/second-half/scenarios.json');
const EXPECTED_DIR = path.resolve(__dirname, '../../../test/golden/second-half/expected');

function projectExplained(entry) {
  return {
    strategy_key: entry.strategy_key,
    persisted_rank: entry.persisted_rank,
    build_score: entry.build_score,
    total_price: entry.total_price,
    compatibility_status: entry.compatibility_status,
    signature: buildSignature(entry.build.components),
  };
}

test('all nine second-half fixtures through runRecommendationFullRun equal the committed launch-v2@2.5.0 outputs', async () => {
  const manifest = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
  assert.equal(manifest.scenarios.length, 9);

  for (const scenario of manifest.scenarios) {
    const fixture = loadFixture(scenario.id);
    assert.equal(fixture.scoringModel.configuration.full_search, undefined);
    fixture.query = {
      ...fixture.query,
      priority: scenario.priority,
      input: { ...fixture.query.input, budget_amount: scenario.budget },
    };
    fixture.candidatePoolResult = {
      ...fixture.candidatePoolResult,
      input: { ...fixture.candidatePoolResult.input, budget_amount: scenario.budget },
    };

    const expected = JSON.parse(
      fs.readFileSync(path.join(EXPECTED_DIR, scenario.id + '.json'), 'utf8')
    );

    const result = await withFixtureEngine(fixture, async ({ client, committed }) => {
      const full = await runRecommendationFullRun(client, QUERY_ID, { engineVersion: 'test-sha' });
      return { full, committed };
    });

    const { full, committed } = result;
    assert.equal(full.builds.length > 0, expected.ranked.length > 0, scenario.id + ': build presence');
    assert.equal(full.ranked.length, expected.ranked.length, scenario.id + ': ranked length');
    assert.equal(full.top_n.length, expected.top_n.length, scenario.id + ': top_n length');
    assert.equal(full.search, undefined, scenario.id + ': legacy result has no search block');
    assert.deepEqual(
      full.selected.map(projectExplained),
      expected.explained,
      scenario.id + ': explained outputs match the committed golden'
    );
    assert.deepEqual(
      full.archetype_reason_codes,
      expected.reason_codes,
      scenario.id + ': reason codes match the committed golden'
    );
    assert.deepEqual(
      full.persisted_ranks,
      expected.explained.map((_, i) => i + 1),
      scenario.id + ': persisted ranks'
    );
    assert.equal(committed.length, 1, scenario.id + ': one commit call');
    assert.equal(committed[0].selected, full.selected, scenario.id + ': commit receives explained');
  }
});
