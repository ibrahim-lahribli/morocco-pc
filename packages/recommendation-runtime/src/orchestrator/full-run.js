'use strict';

/**
 * Decision 21 - full-run composition (snapshot -> rank -> select -> persist).
 *
 * A thin top-level entry point that wires the already-implemented stages in
 * order on ONE caller-owned dedicated connection, reused sequentially:
 *
 *   runRecommendationSnapshot(client, queryId)   - read pass, always ends
 *     its own transaction without writing
 *     -> rankBuilds({ builds })                  - Engine 5a, pure, full
 *        ranked list plus the top_n slice
 *     -> ranking.selectArchetypes({ ranked, budget, priority, archetypeObjectives }) - E4 / Decision
 *        41, which REPLACED the Decision 20 selectDiverseTop walk here; up to
 *        three pair-distinct archetypes, output-ordered by priority
 *     -> explainSelection({ selected, builds, contributions, budget }) - Engine
 *        6, Decision 22 item 3, pure/DB-free; produces the EXPLAINED array
 *     -> runRecommendationCommit(client, queryId, explained, verdicts, passFacts) -
 *        separate
 *        later write pass on the same client, after the read pass has ended
 *        (the session is idle by then); still called with an empty array
 *        when there is nothing to persist
 *   -> frozen combined result (see below)
 *
 * Change 1 v2 adds one branch at the top: when the snapshot carries
 * `search.mode === 'full'` (a model with `configuration.full_search === true`),
 * rank -> select -> explain already ran while streaming the builds, so the
 * snapshot's `selection` and `explained` go straight to the same commit and
 * passFacts, and the result is selected-only (no `builds`, `ranked`, `top_n`).
 * The legacy path below is unchanged.
 *
 * No short-circuit anywhere: a zero-build read flows through ranking (frozen
 * empties) and selection (empty selected, dropped_count 0) into the write
 * pass with an empty selected array, and a zero-selected outcome does the
 * same. The write pass guards are query-level rules, so an unknown or
 * already-persisted query id still fails fast instead of silently passing.
 *
 * Boundary (same discipline as ./index): this module issues no statement of
 * its own and owns no transaction control, no ranking, no selection and no
 * persistence logic of its own - it only calls the three wrapper/barrel
 * entry points through their module namespaces (stub seam, same convention
 * as ./snapshot and ./commit) and freezes the combined traceable result:
 * query_id, scoring_model_id, builds, ranked, top_n, selected,
 * dropped_count, persisted_ranks, build_candidate_ids,
 * recommendation_result_ids. Intermediates stay observable by reference per
 * their own contracts; the pre-write seam is now FILLED by Engine 6
 * (../explanation, Decision 22 item 3), so the returned `selected` is the
 * explained array.
 */

const core = require('../core-entry');
const ranking = core.ranking;
const commit = require('./commit');
const snapshot = require('./snapshot');
const explanation = core.explanation;

/**
 * Run one full recommendation pass: score, rank, diversity-select, persist.
 *
 * @param {object} client pg-compatible SINGLE dedicated connection; never
 *        created, never closed, never released here - handed first to the
 *        read wrapper and then to the write wrapper, sequentially.
 * @param {string} queryId pinned recommendation_query.id.
 * @param {object} [options] Decision 35 engine options (e.g.
 *        `allow_unverified_seed_offers`), forwarded unchanged to the read
 *        wrapper and then to Stage 1. Omitted means default OFF, so existing
 *        callers keep byte-identical behaviour. Decision 46 adds ONE key this
 *        module reads itself: `engineVersion`, the caller-supplied engine
 *        build for THIS run, persisted onto the pass-facts seam. Absent means
 *        "the caller did not say" and persists SQL NULL - never a guess. The
 *        engine never reads `process.env` for it and never hardcodes one: the
 *        column answers "which deploy produced this row", which is a fact
 *        about the caller, not about this source file.
 * Decision 38: options.asOf is optional ISO time with an explicit timezone;
 * when supplied it pins scoring/offer freshness, otherwise the transaction clock remains.
 * @returns {Promise<object>} the frozen combined result (eleven fields, see
 *          above).
 */
async function runRecommendationFullRun(client, queryId, options) {
  const snap = await snapshot.runRecommendationSnapshot(client, queryId, options);
  // Change 1 v2: the full-search snapshot carries its own selected-only
  // `selection` and `explained`. Any other snapshot (including every snapshot
  // from a model without `full_search: true`, such as launch-v2@2.5.0) keeps
  // the exact legacy rank -> select -> explain path below.
  const isFullSearch = Boolean(snap.search && snap.search.mode === 'full');
  let rankedResult = null;
  let selection;
  let explained;
  if (isFullSearch) {
    selection = snap.selection;
    explained = snap.explained;
  } else {
    rankedResult = ranking.rankBuilds({ builds: snap.builds });
    selection = ranking.selectArchetypes({
      ranked: rankedResult.ranked,
      budget: { amount: snap.budget_amount, currency: snap.currency },
      priority: snap.priority,
      archetypeObjectives: snap.archetype_objectives,
    });
    explained = explanation.explainSelection({
      selected: selection.archetypes,
      builds: snap.builds,
      contributions: snap.build_contributions,
      budget: { amount: snap.budget_amount, currency: snap.currency },
    });
  }
  // Decision 46: the pass's OWN facts, threaded to the commit as a 5th
  // argument so persistPassFacts can write them inside the SAME transaction
  // as the rows they describe.
  //
  // `engineVersion` is read from the caller's option and nowhere else. It is
  // forwarded VERBATIM when present (persistPassFacts owns the value check,
  // exactly as it owns every other fact's) and becomes null when absent: SQL
  // NULL is the honest encoding of "this caller did not say", and the schema
  // is nullable precisely because history is unknowable.
  const engineVersion = options !== null && typeof options === 'object'
    && options.engineVersion !== undefined
    ? options.engineVersion
    : null;
  // `strategyKeys` is index-aligned with `explained`: select-archetypes.js
  // assigns `persisted_rank = index + 1` in output order and Engine 6
  // preserves that order, so archetype i's key belongs to rank i + 1.
  // persistPassFacts re-checks the LENGTH half of that alignment; this array
  // is the content half, which only a test can pin.
  const passFacts = Object.freeze({
    budgetFloor: snap.budget_floor,
    engineVersion,
    strategyKeys: Object.freeze(
      selection.archetypes.map((archetype) => archetype.strategy_key)
    ),
  });
  const persisted = await commit.runRecommendationCommit(
    client,
    queryId,
    explained,
    // OG-04: the pass's Engine 2D verdicts, so the commit wrapper can record
    // WHY each REJECTed candidate was rejected in build_rejection - in the SAME
    // transaction as the builds. Omitting this would leave the diagnostics
    // unwritten while everything else still committed.
    snap.filter_verdicts,
    // Decision 46: this pass's facts. persistPassFacts is UPDATE-only and runs
    // after persistRanked, inside this one transaction.
    passFacts
  );
  if (isFullSearch) {
    return Object.freeze({
      query_id: snap.query_id,
      scoring_model_id: snap.scoring_model_id,
      search: snap.search,
      selected: explained,
      archetypes: selection.archetypes,
      archetype_reason_codes: selection.reason_codes,
      dropped_count: 0,
      persisted_ranks: persisted.persisted_ranks,
      build_candidate_ids: persisted.build_candidate_ids,
      recommendation_result_ids: persisted.recommendation_result_ids,
      budget_floor: snap.budget_floor,
    });
  }
  return Object.freeze({
    query_id: snap.query_id,
    scoring_model_id: snap.scoring_model_id,
    builds: snap.builds,
    ranked: rankedResult.ranked,
    top_n: rankedResult.top_n,
    selected: explained,
    archetypes: selection.archetypes,
    archetype_reason_codes: selection.reason_codes,
    dropped_count: 0,
    persisted_ranks: persisted.persisted_ranks,
    build_candidate_ids: persisted.build_candidate_ids,
    recommendation_result_ids: persisted.recommendation_result_ids,
    budget_floor: snap.budget_floor,
  });
}

module.exports = { runRecommendationFullRun };
