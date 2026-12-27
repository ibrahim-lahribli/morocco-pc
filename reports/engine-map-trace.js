'use strict';

// Read-only trace of three existing golden fixtures (S03 GAMING, S14 WORKSTATION,
// S19 OFFICE) through the pure core. No repo writes, no DB, no network, no .env.

const fs = require('node:fs');
const path = require('node:path');

const REPO = 'C:/Users/lahribli/.freebuff/worktrees/a8634007/morocco-pc---Copy';
const core = require(path.join(REPO, 'packages/recommendation-core'));
const compute = require(path.join(REPO, 'packages/recommendation-runtime/src/orchestrator/compute'));

function readJson(p) {
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

function rehydrate(fixture) {
  const live = fixture.candidatePoolResult.prices;
  const prices = Object.create(null);
  for (const key of Object.keys(live)) prices[key] = live[key];
  fixture.candidatePoolResult.prices = prices;
  return fixture;
}

function tally(items, fn) {
  const out = {};
  for (const item of items) {
    const k = fn(item);
    out[k] = (out[k] || 0) + 1;
  }
  return out;
}

function trace(id) {
  const fixture = rehydrate(readJson(path.join(REPO, 'test/golden/fixtures', id + '.json')));
  const expected = readJson(path.join(REPO, 'test/golden/expected', id + '.json'));
  const shPath = path.join(REPO, 'test/golden/second-half/expected', id + '.json');
  const secondHalf = fs.existsSync(shPath) ? readJson(shPath) : null;

  const configuration = fixture.scoringModel.configuration;
  const query = fixture.query;
  const offerResult = fixture.candidatePoolResult;
  const prices = offerResult.prices;
  const budgetAmount = query.input.budget_amount;
  const currency = query.input.currency;
  const nowMs = fixture.nowMs;

  // Engine 2D: replay filter from raw context (same as golden test).
  const filtered = core.filtering.filterCandidates(fixture.filteringContext);
  const verdicts = filtered.results;

  // Stage boundaries.
  const derived = {
    gpu_policy: compute.resolveGpuPolicy(configuration, query),
    role_targets: compute.resolveRoleTargets(configuration, query),
    vram_floor_gb: compute.resolveVramFloorGb(configuration, query),
    archetype_objectives: compute.resolveArchetypeObjectives(configuration, query),
  };
  const excludedCpuIds = core.retention.excludedCpuProductIds({
    gpuPolicy: derived.gpu_policy,
    filteringContext: fixture.filteringContext,
  });

  const candidateScores = core.scoring.computeCandidateScores({
    candidates: offerResult.pool,
    assessments: fixture.assessments,
    configuration,
    nowMs,
  });

  const retentionResult = core.retention.retainTopKPerRole({
    filterResult: filtered,
    candidateScores,
    topKPerRole: configuration.candidate_caps.top_k_per_role,
    prices,
    roleTargets: derived.role_targets,
    roleExclusions: excludedCpuIds === null ? null : { CPU: excludedCpuIds },
    topKByRole: configuration.candidate_caps.top_k_by_role ?? null,
  });
  const retained = retentionResult.results;

  const budgetFloor = core.retention.computeBudgetFloor({
    retained,
    prices,
    budgetAmount,
    currency,
  });

  const assemblyResult = core.assembly.assembleBuildsForRecommendation({
    candidatePoolResult: offerResult,
    filteringContext: fixture.filteringContext,
    filterResult: retentionResult,
    scoringModel: fixture.scoringModel,
    prices,
    vramFloorGb: derived.vram_floor_gb,
    gpuPolicy: derived.gpu_policy,
  });
  const rawBuilds = assemblyResult.builds;

  const buildScores = core.scoring.computeBuildScores({
    builds: rawBuilds,
    assessments: fixture.assessments,
    configuration,
    nowMs,
  });
  const buildContributions = core.scoring.computeBuildScoreContributions({
    builds: rawBuilds,
    assessments: fixture.assessments,
    configuration,
    nowMs,
  });
  const builds = rawBuilds.map((b, i) => ({ ...b, build_score: buildScores.scores[i].build_score }));

  const rankedResult = core.ranking.rankBuilds({ builds });
  const selection = core.ranking.selectArchetypes({
    ranked: rankedResult.ranked,
    budget: { amount: budgetAmount, currency },
    priority: query.priority,
    archetypeObjectives: derived.archetype_objectives,
  });
  const explained = core.explanation.explainSelection({
    selected: selection.archetypes,
    builds,
    contributions: buildContributions.contributions,
    budget: { amount: budgetAmount, currency },
  });

  // Retention detail: which eligible candidates were dropped by the K cap.
  const roleOf = {};
  for (const v of verdicts) roleOf[v.product_id + '|' + (v.product_variant_id ?? '') + '|' + v.component_role] = v.component_role;
  const verdictKey = (v) => v.product_id + '|' + (v.product_variant_id ?? '') + '|' + v.component_role;
  const retainedKeys = new Set(retained.map(verdictKey));
  const excludedSet = new Set(excludedCpuIds || []);
  const eligibleNotRetained = verdicts.filter((v) => {
    if (retainedKeys.has(verdictKey(v))) return false;
    if (v.status !== 'PASS' && v.status !== 'UNKNOWN') return false;
    if (v.component_role === 'CPU' && excludedSet.has(v.product_id)) return false;
    return true;
  });
  const rejectedByRoleReason = {};
  for (const v of verdicts.filter((x) => x.status === 'REJECT')) {
    const k = v.component_role + ':' + (v.reason || 'REJECT');
    rejectedByRoleReason[k] = (rejectedByRoleReason[k] || 0) + 1;
  }

  // Build pair / shape analysis.
  function roleOfComponent(c) {
    return c.component_role || c.role;
  }
  function compMap(build) {
    const m = {};
    for (const c of build.components) m[roleOfComponent(c)] = c;
    return m;
  }
  const pairs = tally(rawBuilds, (b) => {
    const m = compMap(b);
    const cpu = m.CPU ? m.CPU.product_id : 'NONE';
    const gpu = m.GPU ? (m.GPU.product_variant_id || m.GPU.product_id) : 'OMITTED';
    return cpu + '|' + gpu;
  });
  const perPairCounts = tally(rawBuilds, (b) => {
    const m = compMap(b);
    const cpu = m.CPU ? m.CPU.product_id : 'NONE';
    const gpu = m.GPU ? (m.GPU.product_variant_id || m.GPU.product_id) : 'OMITTED';
    return cpu + '|' + gpu;
  });
  const maxBuildsPerPair = Math.max(0, ...Object.values(perPairCounts));
  const omittedGpu = rawBuilds.filter((b) => !compMap(b).GPU).length;

  // Rank/archetype summary.
  const ranked = rankedResult.ranked;
  const archetypes = selection.archetypes.map((a) => ({
    strategy_key: a.strategy_key,
    persisted_rank: a.persisted_rank,
    build_score: a.build_score,
    total_price: a.total_price,
    compatibility_status: a.compatibility_status,
    explanation: a.explanation,
  }));

  const out = {
    id,
    query: {
      use_case: query.input.use_case,
      budget_amount: budgetAmount,
      currency,
      resolution: query.resolution,
      priority: query.priority,
      scoring_model: fixture.scoringModel.name || fixture.scoringModel.model_key || fixture.scoringModel.id || null,
      required_roles: query.input.required_roles,
    },
    caps: {
      candidate_caps: configuration.candidate_caps,
      apply_archetype_objectives: configuration.apply_archetype_objectives,
    },
    derived: {
      gpu_policy: derived.gpu_policy,
      role_targets: derived.role_targets,
      vram_floor_gb: derived.vram_floor_gb,
      archetype_objectives: derived.archetype_objectives,
    },
    stages: {
      pool_after_offer_selection: offerResult.pool.length,
      filter: {
        context_candidates: fixture.filteringContext.candidates.length,
        verdicts: verdicts.length,
        by_status: tally(verdicts, (v) => v.status),
        by_role_status: tally(verdicts, (v) => v.component_role + ':' + v.status),
        rejected_reasons: rejectedByRoleReason,
      },
      excluded_cpu_ids: {
        count: excludedCpuIds === null ? null : excludedCpuIds.length,
        excluded_candidate_verdicts: excludedCpuIds === null ? null : verdicts.filter((v) => v.component_role === 'CPU' && excludedSet.has(v.product_id)).length,
      },
      candidate_scores: {
        count: candidateScores.scores.length,
        range: candidateScores.scores.length
          ? [Math.min(...candidateScores.scores.map((s) => s.candidate_score)), Math.max(...candidateScores.scores.map((s) => s.candidate_score))]
          : [],
      },
      retention: {
        in: verdicts.length,
        eligible_before_k: verdicts.filter((v) => (v.status === 'PASS' || v.status === 'UNKNOWN') && !(v.component_role === 'CPU' && excludedSet.has(v.product_id))).length,
        out: retained.length,
        by_role_out: tally(retained, (v) => v.component_role),
        by_status_out: tally(retained, (v) => v.status),
        dropped_eligible_not_retained: eligibleNotRetained.length,
        dropped_eligible_by_role: tally(eligibleNotRetained, (v) => v.component_role),
        retained_top_score_by_role: Object.fromEntries(
          Object.keys(tally(retained, (v) => v.component_role)).map((role) => {
            const list = retained.filter((v) => v.component_role === role);
            return [role, list.length];
          })
        ),
      },
      budget_floor: budgetFloor,
      assembly: {
        builds_out: rawBuilds.length,
        distinct_pairs: Object.keys(pairs).length,
        max_builds_per_pair_observed: maxBuildsPerPair,
        builds_with_omitted_gpu: omittedGpu,
        max_builds_per_query_cap: configuration.candidate_caps.max_builds_per_query,
        max_builds_per_pair_cap: configuration.candidate_caps.max_builds_per_pair ?? null,
        price_range: rawBuilds.length
          ? [Math.min(...rawBuilds.map((b) => b.total_price)), Math.max(...rawBuilds.map((b) => b.total_price))]
          : [],
        within_budget: rawBuilds.every((b) => b.total_price <= budgetAmount),
      },
      build_scores: {
        count: buildScores.scores.length,
        range: buildScores.scores.length
          ? [Math.min(...buildScores.scores.map((s) => s.build_score)), Math.max(...buildScores.scores.map((s) => s.build_score))]
          : [],
        contributions_count: buildContributions.contributions.length,
      },
      ranking: {
        ranked_out: ranked.length,
        top_n_out: rankedResult.top_n.length,
        statuses: tally(ranked, (r) => r.compatibility_status),
        first: ranked.length
          ? { rank: ranked[0].rank, build_score: ranked[0].build_score, total_price: ranked[0].total_price, status: ranked[0].compatibility_status, signature: ranked[0].signature }
          : null,
      },
      archetypes: {
        out: archetypes.length,
        strategies: archetypes.map((a) => a.strategy_key),
        reason_codes: selection.reason_codes,
        archetypes,
      },
      explanation: {
        count: explained.length,
        first_explanation: explained.length ? explained[0].explanation : null,
      },
    },
    cross_check: {
      expected_retention_out: expected.retention.results.length,
      expected_assembly_builds: expected.assembly.builds.length,
      expected_ranked: secondHalf ? secondHalf.ranked.length : null,
      expected_second_half_keys: secondHalf ? Object.keys(secondHalf) : null,
      expected_strategies: secondHalf && secondHalf.archetypes ? secondHalf.archetypes.map((a) => a.strategy_key) : null,
      expected_reason_codes: secondHalf ? (secondHalf.archetype_reason_codes || (secondHalf.selection && secondHalf.selection.reason_codes) || null) : null,
      matches_fixture_filter_result: JSON.stringify(filtered) === JSON.stringify(fixture.filterResult),
    },
  };
  return out;
}

const results = ['S03', 'S14', 'S19'].map(trace);
const outFile = path.join(__dirname, 'trace-results.json');
fs.writeFileSync(outFile, JSON.stringify(results, null, 2));
console.log(JSON.stringify(results.map((r) => ({
  id: r.id,
  use_case: r.query.use_case,
  budget: r.query.budget_amount,
  resolution: r.query.resolution,
  priority: r.query.priority,
  stages: r.stages,
  cross_check: r.cross_check,
  derived: r.derived,
})), null, 2));
console.log('written', outFile);
