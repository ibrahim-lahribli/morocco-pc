'use strict';

/**
 * audit/scripts/vram-hole.js - READ-ONLY probe for the 2160p inversion
 * (GAMING @2160p: 7 builds at 12 000 MAD, 0 at 15 000, 25 at 20 000).
 *
 * The report's first pass INFERRED the cause (retention band vs VRAM floor).
 * This script measures it by replaying the orchestrator's own stage calls and
 * dumping, per budget:
 *   - every RETAINED candidate per role with its price (the set Engine 3
 *     actually sees),
 *   - the VRAM of each retained GPU,
 *   - the builds Engine 3 produced,
 *   - the arithmetic: cheapest retained non-GPU total (the Decision 27 floor)
 *     plus the cheapest retained GPU that meets the VRAM floor, versus budget.
 *
 * READ-ONLY: `BEGIN TRANSACTION READ ONLY`, ROLLBACK, no writes.
 *
 * Usage: node --env-file=.env audit/scripts/vram-hole.js
 */

const path = require('path');
const fs = require('fs');
const { Client } = require('pg');

const ROOT = path.join(__dirname, '..', '..');
const core = require(path.join(ROOT, 'packages', 'recommendation-core', 'src', 'index.js'));
const runtime = require(path.join(ROOT, 'packages', 'recommendation-runtime', 'src', 'index.js'));
const computeSeam = require(path.join(ROOT, 'packages', 'recommendation-runtime', 'src', 'orchestrator', 'compute.js'));

const { loaders } = runtime;
const { candidates, filtering, scoring, retention, assembly } = core;
const ROLES = ['CPU', 'MOTHERBOARD', 'RAM', 'GPU', 'PSU', 'CASE', 'CPU_COOLER', 'SSD_BOOT'];
const OPTIONS = Object.freeze({ allow_unverified_seed_offers: true });

const priceOf = (prices, verdict) => {
  try {
    const p = assembly.lookupPrice(prices, verdict);
    return p && p.selected_price !== undefined ? p.selected_price : p;
  } catch (_e) {
    return null;
  }
};

async function run(client, model, nowMs, names, vram, budget) {
  const input = candidates.createCandidateSelectionInput({
    budget_amount: budget,
    currency: 'MAD',
    use_case: 'GAMING',
    required_roles: ROLES,
  });
  const queryInput = Object.freeze({
    query_id: require('crypto').randomUUID(),
    scoring_model_id: model.id,
    input,
    resolution: '2160p',
    priority: 3,
  });

  const loaded = await loaders.loadCandidates(input, client);
  const poolResult = candidates.selectCandidatePool(loaded.input, loaded.candidates);
  const offerResult = await loaders.selectOfferPrices(poolResult, client, OPTIONS);
  const filteringContext = await loaders.loadFilteringContext(offerResult, client);
  const filterResult = filtering.filterCandidates(filteringContext);
  const assessments = await loaders.loadComponentAssessments(
    [...new Set(offerResult.pool.map((c) => c.product_id))].sort(), client
  );
  const configuration = model.configuration;

  const candidateScores = scoring.computeCandidateScores({
    candidates: offerResult.pool, assessments: assessments.assessments, configuration, nowMs,
  });
  const gpuPolicy = computeSeam.resolveGpuPolicy(configuration, queryInput);
  const roleTargets = computeSeam.resolveRoleTargets(configuration, queryInput);
  const vramFloorGb = computeSeam.resolveVramFloorGb(configuration, queryInput);
  const excludedCpuIds = retention.excludedCpuProductIds({ gpuPolicy, filteringContext });
  const retained = retention.retainTopKPerRole({
    filterResult,
    candidateScores,
    topKPerRole: configuration.candidate_caps.top_k_per_role,
    prices: offerResult.prices,
    roleTargets,
    roleExclusions: excludedCpuIds === null ? null : { CPU: excludedCpuIds },
    topKByRole: configuration.candidate_caps.top_k_by_role ?? null,
  });
  const floor = retention.computeBudgetFloor({
    retained: retained.results,
    prices: offerResult.prices,
    budgetAmount: budget,
    currency: 'MAD',
  });

  const byRole = {};
  for (const v of retained.results) {
    const role = v.component_role;
    const price = priceOf(offerResult.prices, v);
    (byRole[role] = byRole[role] || []).push({
      name: names.get(v.product_id) || v.product_id,
      product_id: v.product_id,
      status: v.status,
      price,
      vram_gb: role === 'GPU' ? (vram.get(`${v.product_id}|${v.product_variant_id}`) ?? null) : undefined,
    });
  }
  for (const role of Object.keys(byRole)) byRole[role].sort((a, b) => a.price - b.price);

  const gpuEligible = (byRole.GPU || []).filter((g) => g.vram_gb === null || g.vram_gb >= vramFloorGb);
  const cheapestEligibleGpu = gpuEligible.length ? gpuEligible[0].price : null;

  const built = assembly.assembleBuildsForRecommendation({
    candidatePoolResult: offerResult,
    filteringContext,
    filterResult: retained,
    scoringModel: model,
    prices: offerResult.prices,
    vramFloorGb,
    gpuPolicy,
  });

  return {
    budget,
    vram_floor_gb: vramFloorGb,
    gpu_policy: gpuPolicy,
    gpu_target: roleTargets && roleTargets.GPU ? Math.round(roleTargets.GPU.target) : null,
    retained_counts: Object.fromEntries(Object.entries(byRole).map(([r, list]) => [r, list.length])),
    retained_gpu: byRole.GPU || [],
    retained_gpu_meeting_vram_floor: gpuEligible.length,
    cheapest_eligible_gpu: cheapestEligibleGpu,
    budget_floor: floor.cheapest_total,
    floor_plus_gpu: cheapestEligibleGpu === null ? null : floor.cheapest_total + cheapestEligibleGpu,
    fits: cheapestEligibleGpu === null ? false : floor.cheapest_total + cheapestEligibleGpu <= budget,
    builds: built.builds.map((b) => {
      const gpu = b.components.find((c) => (c.component_role || c.role) === 'GPU');
      return {
        gpu: gpu ? names.get(gpu.product_id) : null,
        gpu_vram_gb: gpu ? (vram.get(`${gpu.product_id}|${gpu.product_variant_id}`) ?? null) : null,
        total: b.components.reduce((sum, c) => sum + (priceOf(offerResult.prices, c) || 0), 0),
      };
    }),
  };
}

async function main() {
  const client = new Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
  await client.connect();
  await client.query('BEGIN TRANSACTION READ ONLY');
  const q = async (sql) => (await client.query(sql)).rows;

  const nowMs = new Date((await q('SELECT CURRENT_TIMESTAMP AS now'))[0].now).getTime();
  const row = (await q("SELECT id, name, version, configuration FROM scoring_model WHERE is_active ORDER BY created_at DESC, version DESC LIMIT 1"))[0];
  const model = { id: row.id, configuration: row.configuration };
  const names = new Map((await q('SELECT id, COALESCE(display_name, name) AS label FROM product')).map((r) => [r.id, r.label]));
  const vramRows = await q(`
    SELECT v.product_id, v.id AS variant_id, c.vram_capacity_gb
    FROM product_variant v
    JOIN gpu_board_spec gb ON gb.product_variant_id = v.id
    JOIN gpu_chipset c ON c.id = gb.gpu_chipset_id`);
  const vram = new Map(vramRows.map((r) => [`${r.product_id}|${r.variant_id}`, r.vram_capacity_gb]));

  const cells = [];
  for (const budget of [12000, 15000, 20000]) cells.push(await run(client, model, nowMs, names, vram, budget));

  const payload = { measured_at: new Date().toISOString(), model: row.name + '@' + row.version, use_case: 'GAMING', resolution: '2160p', cells };
  fs.writeFileSync(path.join(ROOT, 'audit', 'vram_hole.json'), JSON.stringify(payload, null, 2));

  for (const c of cells) {
    console.log(`\n=== budget ${c.budget} | vram floor ${c.vram_floor_gb} GB | policy ${c.gpu_policy} | gpu target ${c.gpu_target} ===`);
    console.log(`retained: ${JSON.stringify(c.retained_counts)}`);
    console.log(`GPU retained (${c.retained_gpu.length}), meeting >=${c.vram_floor_gb}GB: ${c.retained_gpu_meeting_vram_floor}`);
    for (const g of c.retained_gpu) console.log(`   ${String(g.price).padStart(6)} MAD  ${String(g.vram_gb).padStart(2)}GB  ${g.status.padEnd(7)} ${g.name}`);
    console.log(`floor ${c.budget_floor} + cheapest eligible GPU ${c.cheapest_eligible_gpu} = ${c.floor_plus_gpu} vs budget ${c.budget} -> fits ${c.fits}`);
    console.log(`builds: ${c.builds.length}${c.builds.length ? ' -> ' + c.builds.map((b) => `${b.gpu} (${b.total} MAD)`).join(', ') : ''}`);
  }

  await client.query('ROLLBACK');
  await client.end();
}

main().catch((err) => {
  console.error('ERROR ' + (err && err.stack ? err.stack : err));
  process.exit(1);
});
