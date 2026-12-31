'use strict';

/**
 * Change 1 v2 test helper: replay one golden fixture through the real
 * orchestrator (runRecommendation / runRecommendationFullRun) with only the
 * I/O namespaces patched to return the fixture's rows.
 *
 * Used by the model-gate, launch-v2 legacy and API full-search tests.
 */

const fs = require('node:fs');
const path = require('node:path');

const runtime = path.resolve(__dirname, '../../packages/recommendation-runtime/src');
const query = require(path.join(runtime, 'query'));
const loaders = require(path.join(runtime, 'loaders'));
const offers = require(path.join(runtime, 'offers'));
const core = require(path.join(runtime, 'core-entry'));
const commit = require(path.join(runtime, 'orchestrator/commit'));

const FIXTURE_DIR = path.join(__dirname, 'fixtures');

function loadFixture(id) {
  const raw = JSON.parse(fs.readFileSync(path.join(FIXTURE_DIR, id + '.json'), 'utf8'));
  // Rehydrate the price carrier as a null-prototype object, as validatePrices
  // produces for the live path (fixture JSON has Object.prototype).
  const live = raw.candidatePoolResult.prices;
  const prices = Object.create(null);
  for (const key of Object.keys(live)) prices[key] = live[key];
  if (raw.candidatePoolResult && raw.candidatePoolResult.prices) {
    raw.candidatePoolResult = { ...raw.candidatePoolResult, prices };
  }
  return raw;
}

function setBudget(fixture, budgetAmount) {
  fixture.query = {
    ...fixture.query,
    input: { ...fixture.query.input, budget_amount: budgetAmount },
  };
  fixture.candidatePoolResult = {
    ...fixture.candidatePoolResult,
    input: { ...fixture.candidatePoolResult.input, budget_amount: budgetAmount },
  };
  return fixture;
}

function withFullSearch(fixture, ratio = 0.9) {
  fixture.scoringModel = {
    ...fixture.scoringModel,
    configuration: {
      ...fixture.scoringModel.configuration,
      full_search: true,
      value_min_score_ratio: ratio,
    },
  };
  return fixture;
}

function createFixtureClient(nowMs) {
  const queries = [];
  return {
    queries,
    async query(sql) {
      queries.push(sql);
      if (/CURRENT_TIMESTAMP AS now/.test(sql)) {
        return { rows: [{ now: new Date(nowMs) }] };
      }
      return { rows: [] };
    },
  };
}

/**
 * Run `body({ client, committed })` with the runtime I/O namespaces patched to
 * serve `fixture`. Everything is restored in finally.
 */
async function withFixtureEngine(fixture, body) {
  const saved = {
    queryLoad: query.loadQueryInput,
    loadScoringModel: loaders.loadScoringModel,
    loadCandidates: loaders.loadCandidates,
    selectOfferPrices: offers.selectOfferPrices,
    loadFilteringContext: loaders.loadFilteringContext,
    loadComponentAssessments: loaders.loadComponentAssessments,
    selectCandidatePool: core.candidates.selectCandidatePool,
    commit: commit.runRecommendationCommit,
  };
  const committed = [];
  const client = createFixtureClient(fixture.nowMs);
  try {
    query.loadQueryInput = async (queryId) => ({
      query_id: queryId,
      scoring_model_id: fixture.scoringModel.id,
      input: fixture.query.input,
      resolution: fixture.query.resolution,
      priority: fixture.query.priority,
    });
    // run.js calls query.loadQueryInput; keep the loaders alias coherent too.
    loaders.loadQueryInput = query.loadQueryInput;
    loaders.loadScoringModel = async () => fixture.scoringModel;
    loaders.loadCandidates = async () => ({
      input: fixture.candidatePoolResult.input,
      candidates: [],
    });
    core.candidates.selectCandidatePool = () => fixture.candidatePoolResult;
    offers.selectOfferPrices = async () => fixture.candidatePoolResult;
    loaders.loadFilteringContext = async () => fixture.filteringContext;
    loaders.loadComponentAssessments = async () => ({
      assessments: fixture.assessments,
    });
    commit.runRecommendationCommit = async (_client, queryId, selected, rejections, passFacts) => {
      committed.push({ queryId, selected, rejections, passFacts });
      return Object.freeze({
        query_id: queryId,
        persisted_ranks: Object.freeze(selected.map((_, i) => i + 1)),
        build_candidate_ids: Object.freeze(selected.map((_, i) => 'bc-' + (i + 1))),
        recommendation_result_ids: Object.freeze(selected.map((_, i) => 'rr-' + (i + 1))),
      });
    };
    return await body({ client, committed });
  } finally {
    query.loadQueryInput = saved.queryLoad;
    loaders.loadQueryInput = saved.queryLoad;
    loaders.loadScoringModel = saved.loadScoringModel;
    loaders.loadCandidates = saved.loadCandidates;
    offers.selectOfferPrices = saved.selectOfferPrices;
    loaders.loadFilteringContext = saved.loadFilteringContext;
    loaders.loadComponentAssessments = saved.loadComponentAssessments;
    core.candidates.selectCandidatePool = saved.selectCandidatePool;
    commit.runRecommendationCommit = saved.commit;
  }
}

module.exports = {
  loadFixture,
  setBudget,
  withFullSearch,
  withFixtureEngine,
};
