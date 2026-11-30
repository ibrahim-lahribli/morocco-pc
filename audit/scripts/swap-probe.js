'use strict';

/**
 * audit/scripts/swap-probe.js - READ-ONLY 3E probe: what does the engine say
 * about replacing ONE component of a real build?
 *
 * WHY NOT THE HTTP ROUTE. `GET .../swap-preview` needs a persisted
 * `recommendation_query` row and a persisted build; this audit may not write
 * one, and the shared database's 12 rows are demo residue with unknown
 * catalogs. The probe therefore runs the pass's own loaders, rebuilds the same
 * `picked` map the preview builds (live Engine 2D verdicts keyed by identity)
 * and calls the SAME engine export the route uses:
 * `assembly.evaluateBuildReplacement`, priced through `assembly.lookupPrice`.
 * Semantics are the route's; only the composition is local.
 *
 * Usage:
 *   node --env-file=.env audit/scripts/swap-probe.js [--use-case=GAMING]
 *     [--budget=15000] [--resolution=1440p] [--out=audit/swap_probe.json]
 */

const path = require('path');
const fs = require('fs');
const { Client } = require('pg');

const ROOT = path.join(__dirname, '..', '..');
const core = require(path.join(ROOT, 'packages', 'recommendation-core', 'src', 'index.js'));
const runtime = require(path.join(ROOT, 'packages', 'recommendation-runtime', 'src', 'index.js'));
const computeSeam = require(path.join(ROOT, 'packages', 'recommendation-runtime', 'src', 'orchestrator', 'compute.js'));

const { loaders } = runtime;
const { candidates, filtering, ranking, assembly, explanation } = core;

const ARGS = process.argv.slice(2);
const optValue = (name) => {
  const hit = ARGS.find((a) => a.startsWith('--' + name + '='));
  return hit === undefined ? null : hit.slice(name.length + 3);
};
const OPTIONS = { allow_unverified_seed_offers: true };

async function main() {
  const client = new Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
  await client.connect();
  await client.query('BEGIN TRANSACTION READ ONLY');
  const q = async (sql) => (await client.query(sql)).rows;

  const nowMs = new Date((await q('SELECT CURRENT_TIMESTAMP AS now'))[0].now).getTime();
  const modelRow = (await q(
    "SELECT id, name, version, configuration FROM scoring_model WHERE is_active ORDER BY created_at DESC, version DESC LIMIT 1"
  ))[0];
  const model = { id: modelRow.id, configuration: modelRow.configuration };

  const productName = new Map((await q('SELECT id, COALESCE(display_name, name) AS label FROM product')).map((r) => [r.id, r.label]));

  const useCase = optValue('use-case') || 'GAMING';
  const budget = Number(optValue('budget') || 15000);
  const resolution = optValue('resolution') === null ? '1440p' : optValue('resolution');

  const input = candidates.createCandidateSelectionInput({
    budget_amount: budget,
    currency: 'MAD',
    use_case: useCase,
    required_roles: ['CPU', 'MOTHERBOARD', 'RAM', 'GPU', 'PSU', 'CASE', 'CPU_COOLER', 'SSD_BOOT'],
  });
  const queryInput = Object.freeze({
    query_id: require('crypto').randomUUID(),
    scoring_model_id: model.id,
    input,
    resolution,
    priority: 3,
  });

  const loaded = await loaders.loadCandidates(input, client);
  const poolResult = candidates.selectCandidatePool(loaded.input, loaded.candidates);
  const offerResult = await loaders.selectOfferPrices(poolResult, client, OPTIONS);
  const filteringContext = await loaders.loadFilteringContext(offerResult, client);
  const filterResult = filtering.filterCandidates(filteringContext);
  const assessmentResult = await loaders.loadComponentAssessments(
    [...new Set(offerResult.pool.map((c) => c.product_id))].sort(),
    client
  );

  const snap = computeSeam.computeFromLoaded({
    query: queryInput,
    scoringModel: model,
    candidatePoolResult: offerResult,
    filteringContext,
    filterResult,
    assessments: assessmentResult.assessments,
    nowMs,
  });
  const ranked = ranking.rankBuilds({ builds: snap.builds }).ranked;
  if (ranked.length === 0) {
    console.log(JSON.stringify({ status: 'NO_BUILDS', useCase, budget, resolution }, null, 1));
    await client.query('ROLLBACK');
    await client.end();
    return;
  }

  // The verdict index the preview builds (same key).
  const verdicts = new Map();
  const byRole = new Map();
  for (const v of filterResult.results) {
    const key = JSON.stringify([v.component_role, v.product_id, v.product_variant_id === undefined ? null : v.product_variant_id]);
    verdicts.set(key, v);
    const bucket = byRole.get(v.component_role) || [];
    bucket.push(v);
    byRole.set(v.component_role, bucket);
  }

  // rankBuilds wraps each build: { rank, build, build_score, total_price, ... }
  const build = ranked[0].build || ranked[0];
  const picked = {};
  const components = [];
  for (const c of build.components) {
    const role = c.component_role || c.role;
    const key = JSON.stringify([role, c.product_id, c.product_variant_id === undefined ? null : c.product_variant_id]);
    const verdict = verdicts.get(key);
    if (verdict) picked[role] = verdict;
    components.push({ role, product_id: c.product_id, product_variant_id: c.product_variant_id || null, name: productName.get(c.product_id) || null });
  }

  const perRole = {};
  for (const role of assembly.EXPANSION_ORDER) {
    const currentKey = picked[role]
      ? JSON.stringify([role, picked[role].product_id, picked[role].product_variant_id === undefined ? null : picked[role].product_variant_id])
      : null;
    const options = [];
    for (const candidate of byRole.get(role) || []) {
      const key = JSON.stringify([role, candidate.product_id, candidate.product_variant_id === undefined ? null : candidate.product_variant_id]);
      if (key === currentKey) continue;
      let verdict;
      try {
        verdict = assembly.evaluateBuildReplacement({ picked, filteringContext, role, candidate });
      } catch (err) {
        options.push({ product: productName.get(candidate.product_id) || null, error: String(err.message).slice(0, 100) });
        continue;
      }
      let price = null;
      try {
        price = assembly.lookupPrice(offerResult.prices, candidate);
      } catch (_e) { price = null; }
      options.push({
        product: productName.get(candidate.product_id) || null,
        product_id: candidate.product_id,
        product_variant_id: candidate.product_variant_id || null,
        status: verdict.status,
        unknown_pairs: verdict.unknown_pairwise_count,
        checks: verdict.pairs.map((p) => p.check + '=' + p.status + (p.reason ? '(' + p.reason + ')' : '')),
        price: price === null ? null : (price.selected_price === undefined ? price : price.selected_price),
        delta: price === null || build.total_price === null ? null : null,
      });
    }
    const counts = { PASS: 0, UNKNOWN: 0, FAIL: 0 };
    for (const o of options) if (o.status) counts[o.status] += 1;
    perRole[role] = {
      current: components.find((c) => c.role === role) || null,
      alternatives_evaluated: options.length,
      pass: counts.PASS,
      unknown: counts.UNKNOWN,
      fail: counts.FAIL,
      options: options.sort((a, b) => (a.price || 0) - (b.price || 0)),
    };
  }

  const payload = {
    measured_at: new Date(nowMs).toISOString(),
    cell: { useCase, budget, resolution, priority: 3, model: modelRow.name + '@' + modelRow.version },
    build: {
      rank: 1,
      total_price: ranked[0].total_price !== undefined ? ranked[0].total_price : build.total_price,
      build_score: build.build_score,
      unknown_pairwise_count: build.unknown_pairwise_count,
      components,
    },
    roles: perRole,
    note: 'delta is null here: the probe reports each alternative price; the build total with the swap applied is previous-price - next-price relative to build.total_price.',
  };
  const outPath = optValue('out') || 'audit/swap_probe.json';
  fs.writeFileSync(path.join(ROOT, outPath), JSON.stringify(payload, null, 2));
  console.log('wrote ' + outPath);
  for (const [role, r] of Object.entries(perRole)) {
    console.log(role.padEnd(12), 'alts', String(r.alternatives_evaluated).padStart(3), 'PASS', String(r.pass).padStart(3), 'UNK', String(r.unknown).padStart(3), 'FAIL', String(r.fail).padStart(3));
  }

  await client.query('ROLLBACK');
  await client.end();
}

main().catch((err) => {
  console.error('ERROR ' + (err && err.stack ? err.stack : err));
  process.exit(1);
});
