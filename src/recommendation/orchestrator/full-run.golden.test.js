'use strict';

// full-run.golden.test.js — the second half of the pipeline, rank -> select ->
// explain, must reproduce, exactly, the frozen second-half outputs.
//
// First half: compute.golden.test.js replays assemble -> score from
// test/golden/fixtures/<ID>.json into test/golden/expected/<ID>.json. This suite
// reads result.builds (the SAME array instance) plus the result's budget,
// priority, archetype objectives and build contributions from those committed
// files, and calls the three stages full-run.js calls:
//
//   rankBuilds({ builds }) -> ranked, top_n
//   selectArchetypes({ ranked, budget, priority, archetypeObjectives })
//   explainSelection({ selected, builds, contributions, budget })
//
// It calls the stages directly: full-run.js is DB-bound only around them
// (snapshot before, commit after), so no client and no fake client are needed.
//
// Pinned (compared exactly):
//   - rankBuilds: every ranked entry's rank, build_score, total_price,
//     compatibility_status and signature; top_n's length and the ranks it
//     selects. signature is one ROLE:product_id:variant segment per
//     EXPANSION_ORDER role, so it pins component identity without embedding the
//     whole build.
//   - selectArchetypes: the ordered archetypes[] projected to strategy_key,
//     persisted_rank, build_score, total_price, compatibility_status and
//     signature, plus the whole ordered reason_codes array (degradation order,
//     never sorted).
//   - explainSelection: the same projection again (proving order and values
//     survive Engine 6), plus explanation asserted only as a non-empty string
//     (validate-selected.js requires non-empty after trim).
//   - explanation_facts: the structured data behind the explanation string,
//     derived from build-facts (never parsed from prose): budget amount and
//     currency, each explained entry's build currency, dominant role/type,
//     UNKNOWN roles in EXPANSION_ORDER, and BIOS requirement versions in
//     first-seen, de-duplicated order. A handcrafted BIOS-bearing case pins a
//     non-empty BIOS version list and its order, plus UNKNOWN role order.
//   - numeric comparison reuses DECIMAL_PLACES = 6 + roundDeep on both sides,
//     exactly like compute.golden.test.js (rankBuilds already emits round2
//     values; this is belt-and-braces, not a loosened tolerance).
//
// Excluded (named, frozen): TEXT_EXCLUDED_FIELDS = ['explanation']. Every actual
// entry is checked to carry no key outside its pinned projection other than the
// named excluded field (and the by-reference `build`, asserted to be one of the
// input builds). The presence and literal rendering of each explanation clause
// are not asserted; only the structured facts behind them are pinned. What
// remains unpinned is the prose: clause labels, clause order and separators in
// the explanation string. Currency is MAD in every scenario (R-20 single
// currency, no discriminating case), so the pinned currency values cannot catch
// a currency-formatting defect against another currency.
//
// Volatile fields:
//   - explanation: excluded (free text, Option B).
//   - build_candidate_ids / recommendation_result_ids: out of scope — minted by
//     randomUUID() in persistence/persist-ranked.js, which this golden never
//     calls.
//   - engine_version: out of scope — supplied by full-run.js
//     options.engineVersion, not produced by the three stages.
//   - timestamps: none exist — the three stages read no clock; nowMs is already
//     frozen in the first-half fixture.
//   - ordering of ranked / archetypes / reason_codes: pinned as arrays, never
//     sorted — each order is a decision, not an unordered collection.
//
// Regenerate only through the guarded capture script; it defaults to --check
// and never writes:
//   node test/golden/second-half/capture.js --check
//
// DB-free, environment-free, network-free: the committed first-half expected
// files are the whole world.
//   npm run test:unit

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ranking = require('../../../packages/recommendation-core/src/ranking/index');
const explanation = require('../../../packages/recommendation-core/src/explanation/index');
const { projectExplanationFacts } = require('../../../test/golden/second-half/explanation-facts');

const GOLDEN_DIR = path.resolve(__dirname, '..', '..', '..', 'test', 'golden');
const FIRST_HALF_EXPECTED_DIR = path.join(GOLDEN_DIR, 'expected');
const SECOND_HALF_DIR = path.join(GOLDEN_DIR, 'second-half');
const MANIFEST_FILE = path.join(SECOND_HALF_DIR, 'scenarios.json');
const EXPECTED_DIR = path.join(SECOND_HALF_DIR, 'expected');

const DECIMAL_PLACES = 6;

const TEXT_EXCLUDED_FIELDS = Object.freeze(['explanation']);
const BUILD_REFERENCE_KEY = 'build';

const RANKED_PINNED_KEYS = Object.freeze([
  'rank',
  'build_score',
  'total_price',
  'compatibility_status',
  'signature',
]);

const ARCHETYPE_PINNED_KEYS = Object.freeze([
  'strategy_key',
  'persisted_rank',
  'build_score',
  'total_price',
  'compatibility_status',
  'signature',
]);

/** Compare at the stated precision without touching the fixtures. */
function roundDeep(value) {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? Number(value.toFixed(DECIMAL_PLACES)) : value;
  }
  if (Array.isArray(value)) return value.map(roundDeep);
  if (value !== null && typeof value === 'object') {
    const out = {};
    for (const key of Object.keys(value)) out[key] = roundDeep(value[key]);
    return out;
  }
  return value;
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function readExpected(id) {
  return readJson(path.join(EXPECTED_DIR, id + '.json'));
}

function projectRankedEntry(entry) {
  return {
    rank: entry.rank,
    build_score: entry.build_score,
    total_price: entry.total_price,
    compatibility_status: entry.compatibility_status,
    signature: entry.signature,
  };
}

function projectArchetypeEntry(entry) {
  return {
    strategy_key: entry.strategy_key,
    persisted_rank: entry.persisted_rank,
    build_score: entry.build_score,
    total_price: entry.total_price,
    compatibility_status: entry.compatibility_status,
    signature: entry.signature,
  };
}

/**
 * Assert the entry carries the pinned projection, the named excluded fields,
 * and the by-reference build — nothing else. The exclusion list therefore
 * cannot silently grow.
 */
function assertEntryShape(entry, pinnedKeys, builds, where) {
  const allowed = new Set([...pinnedKeys, ...TEXT_EXCLUDED_FIELDS, BUILD_REFERENCE_KEY]);
  const unexpected = Object.keys(entry).filter((key) => !allowed.has(key)).sort();
  assert.deepEqual(
    unexpected,
    [],
    where + ': unexpected entry fields present; add to the pinned projection or the named exclusion list'
  );

  const missing = pinnedKeys.filter((key) => !Object.prototype.hasOwnProperty.call(entry, key));
  assert.deepEqual(missing, [], where + ': pinned fields missing from the entry');

  const excluded = Object.keys(entry)
    .filter((key) => TEXT_EXCLUDED_FIELDS.includes(key))
    .sort();
  assert.deepEqual(
    excluded,
    TEXT_EXCLUDED_FIELDS.slice().sort(),
    where + ': the named exclusion list no longer matches the entry keys'
  );

  assert.ok(
    Object.prototype.hasOwnProperty.call(entry, BUILD_REFERENCE_KEY),
    where + ': the build reference is missing'
  );
  assert.ok(
    builds.includes(entry.build),
    where + ': build must be the original input build, by reference'
  );
}

/**
 * Read the committed first-half output and feed its SAME builds array instance
 * through all three stages. `rankBuilds` deep-freezes the builds it validates,
 * so the fixture is read fresh for every call and never shared across runs.
 */
function runScenario(id) {
  const firstHalf = readJson(path.join(FIRST_HALF_EXPECTED_DIR, id + '.json')).result;
  const builds = firstHalf.builds;
  const budget = { amount: firstHalf.budget_amount, currency: firstHalf.currency };

  const ranked = ranking.rankBuilds({ builds });
  const selection = ranking.selectArchetypes({
    ranked: ranked.ranked,
    budget,
    priority: firstHalf.priority,
    archetypeObjectives: firstHalf.archetype_objectives,
  });
  const explained = explanation.explainSelection({
    selected: selection.archetypes,
    builds,
    contributions: firstHalf.build_contributions,
    budget,
  });
  const explanationFacts = projectExplanationFacts({
    builds,
    contributions: firstHalf.build_contributions,
    explained,
    budget,
  });

  return { builds, ranked, selection, explained, explanationFacts };
}

const scenarioIds = fs.readdirSync(EXPECTED_DIR)
  .filter((name) => name.endsWith('.json'))
  .map((name) => name.slice(0, -'.json'.length))
  .sort();

describe('full-run.golden: every frozen second-half scenario replays to its captured output', () => {
  it('covers the whole second-half manifest', () => {
    assert.ok(scenarioIds.length > 0, 'the second-half expected set must not be empty');
    const suite = readJson(MANIFEST_FILE);
    assert.ok(Array.isArray(suite.scenarios) && suite.scenarios.length > 0,
      'the second-half manifest must list scenarios');
    for (const scenario of suite.scenarios) {
      assert.equal(typeof scenario.id, 'string', 'every manifest scenario needs an id');
      assert.ok(scenario.id.length > 0, 'every manifest scenario id must be non-empty');
      assert.equal(typeof scenario.why, 'string', scenario.id + ' needs a why');
      assert.ok(scenario.why.trim().length > 0, scenario.id + ' needs a non-empty why');
    }
    assert.deepEqual(
      scenarioIds,
      suite.scenarios.map((scenario) => scenario.id).sort(),
      'every second-half manifest scenario needs one expected file, no more and no fewer'
    );
  });

  for (const id of scenarioIds) {
    it(id + ': the ranked order moved', () => {
      const run = runScenario(id);
      const expected = readExpected(id);

      const actualRanked = run.ranked.ranked.map((entry, index) => {
        assertEntryShape(entry, RANKED_PINNED_KEYS, run.builds, id + ' ranked[' + index + ']');
        return projectRankedEntry(entry);
      });
      assert.deepEqual(
        roundDeep(actualRanked),
        roundDeep(expected.ranked),
        id + ': the ranked order moved'
      );

      const actualTopN = {
        length: run.ranked.top_n.length,
        ranks: run.ranked.top_n.map((entry) => entry.rank),
      };
      assert.deepEqual(
        roundDeep(actualTopN),
        roundDeep(expected.top_n),
        id + ': the ranked order moved (top_n)'
      );
    });

    it(id + ': archetype selection moved', () => {
      const run = runScenario(id);
      const expected = readExpected(id);

      const actualArchetypes = run.selection.archetypes.map((entry, index) => {
        assertEntryShape(entry, ARCHETYPE_PINNED_KEYS, run.builds, id + ' archetypes[' + index + ']');
        return projectArchetypeEntry(entry);
      });
      assert.deepEqual(
        roundDeep(actualArchetypes),
        roundDeep(expected.archetypes),
        id + ': archetype selection moved'
      );
    });

    it(id + ': reason codes moved', () => {
      const run = runScenario(id);
      const expected = readExpected(id);
      assert.deepEqual(
        Array.from(run.selection.reason_codes),
        expected.reason_codes,
        id + ': reason codes moved'
      );
    });

    it(id + ': the explained entries moved', () => {
      const run = runScenario(id);
      const expected = readExpected(id);

      const actualExplained = run.explained.map((entry, index) => {
        assertEntryShape(entry, ARCHETYPE_PINNED_KEYS, run.builds, id + ' explained[' + index + ']');
        assert.equal(typeof entry.explanation, 'string', id + ': explanation must be a string');
        assert.ok(
          entry.explanation.trim().length > 0,
          id + ': explanation must be non-empty after trim'
        );
        return projectArchetypeEntry(entry);
      });
      assert.deepEqual(
        roundDeep(actualExplained),
        roundDeep(expected.explained),
        id + ': the explained entries moved'
      );
    });

    it(id + ': explanation structured facts moved', () => {
      const run = runScenario(id);
      const expected = readExpected(id);
      assert.deepEqual(
        roundDeep(run.explanationFacts),
        roundDeep(expected.explanation_facts),
        id + ': explanation structured facts moved'
      );
    });

    it(id + ' is deterministic across two freshly read runs', () => {
      const first = runScenario(id);
      const second = runScenario(id);
      assert.deepEqual(second, first, id + ': the second half is not deterministic');
    });
  }
});

describe('full-run.golden: handcrafted BIOS-bearing case', () => {
  function component(role, status, notes = []) {
    return {
      component_role: role,
      product_id: role + '-product',
      product_variant_id: null,
      category: 'x',
      status,
      price: { selected_price: 100, currency: 'MAD', store_id: null, price_checked_at: null },
      compatibility_notes: notes,
    };
  }

  it('pins BIOS requirement versions and order, plus UNKNOWN role order, from build-facts', () => {
    const build = {
      components: [
        component('CPU', 'PASS', [{ source_status: 'CONDITIONAL', min_bios_version: '1.2.3' }]),
        component('MOTHERBOARD', 'PASS', [{ source_status: 'CONDITIONAL', min_bios_version: '2.0' }]),
        component('RAM', 'UNKNOWN'),
        component('GPU', 'PASS', [{ source_status: 'CONDITIONAL', min_bios_version: '1.2.3' }]),
        component('PSU', 'UNKNOWN'),
        component('SSD_BOOT', 'PASS', [{ source_status: 'CONDITIONAL', min_bios_version: '3.1' }]),
      ],
      total_price: 9000,
      currency: 'MAD',
      unknown_pairwise_count: 0,
    };
    const entry = {
      persisted_rank: 1,
      build_score: 80,
      total_price: 9000,
      compatibility_status: 'UNKNOWN',
      signature: 'CPU:cpu-product:|MOTHERBOARD:motherboard-product:|',
      explanation: null,
      build,
    };
    const contributions = [[
      { role: 'CPU', type: 'PERFORMANCE', effective_score: 80, weight: 0.2 },
    ]];
    const budget = { amount: 10000, currency: 'MAD' };

    const explained = explanation.explainSelection({
      selected: [entry],
      builds: [build],
      contributions,
      budget,
    });

    assert.equal(typeof explained[0].explanation, 'string');
    assert.ok(explained[0].explanation.trim().length > 0);

    const facts = projectExplanationFacts({
      builds: [build],
      contributions,
      explained,
      budget,
    });

    assert.deepEqual(facts, {
      budget: { amount: 10000, currency: 'MAD' },
      entries: [{
        persisted_rank: 1,
        build_currency: 'MAD',
        dominant: { role: 'CPU', type: 'PERFORMANCE' },
        unknown_roles: ['RAM', 'PSU'],
        bios_requirements: ['1.2.3', '2.0', '3.1'],
      }],
    });
  });
});

// ---------------------------------------------------------------------------
// Change 1 v2: full-search full-run branch persists the S03 full-search picks.
// ---------------------------------------------------------------------------
describe('Change 1 v2 full-search full-run', () => {
  it('persists the S03 full-search selection with search.mode full and no full build list', async () => {
    const { runRecommendationFullRun } = require('../../../packages/recommendation-runtime/src/orchestrator/full-run');
    const { loadFixture, withFullSearch, withFixtureEngine } = require('../../../test/golden/fixture-orchestrator');
    const fixture = withFullSearch(loadFixture('S03'), 0.9);
    const QUERY = '11111111-1111-4111-8111-111111111111';

    const { full, committed } = await withFixtureEngine(fixture, async ({ client, committed: calls }) => ({
      full: await runRecommendationFullRun(client, QUERY, { engineVersion: 'test-sha' }),
      committed: calls,
    }));

    assert.equal(full.search.mode, 'full');
    assert.equal(full.builds, undefined);
    assert.equal(full.ranked, undefined);
    assert.equal(full.top_n, undefined);
    assert.deepEqual(
      full.selected.map((entry) => ({
        strategy_key: entry.strategy_key,
        total_price: entry.total_price,
        build_score: entry.build_score,
      })),
      [
        { strategy_key: 'PERFORMANCE', total_price: 11997, build_score: 67.37 },
        { strategy_key: 'BALANCED', total_price: 11647, build_score: 67.07 },
        { strategy_key: 'VALUE', total_price: 9297, build_score: 61.04 },
      ]
    );
    assert.equal(committed.length, 1);
    assert.equal(committed[0].selected, full.selected);
    assert.deepEqual(committed[0].passFacts.strategyKeys, ['PERFORMANCE', 'BALANCED', 'VALUE']);
    assert.deepEqual(full.persisted_ranks, [1, 2, 3]);
  });
});
