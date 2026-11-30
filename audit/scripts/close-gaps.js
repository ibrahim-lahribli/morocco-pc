'use strict';

/**
 * audit/scripts/close-gaps.js - READ-ONLY closure of the four gaps the first
 * pass left open:
 *
 *   1. 3A "fail reason when empty" - the matrix recorded 0 builds but no
 *      reason. This script derives one per empty cell from measured numbers
 *      (budget vs the Engine 2D budget floor, plus the cheapest GPU that
 *      satisfies the resolution's VRAM floor) and writes it as a new CSV
 *      column `fail_reason`.
 *   2. Phase 2.1 "per generation" - proves whether any product-generation
 *      column exists at all (information_schema), and why 2160p is thin
 *      (count and price of >=16 GB GPUs).
 *   3. The 2160p hole (GAMING: 7 builds at 12 000, 0 at 15 000) - prints the
 *      retention GPU target band at both budgets against the real >=16 GB GPU
 *      prices, so the cause stops being INFERRED.
 *   4. 3E deltas + latency, 3F memory - every alternative for the probe build
 *      with price / PERFORMANCE / power deltas, per-call timing, full-list
 *      timing, and the process memory a pass costs.
 *
 * READ-ONLY: one `BEGIN TRANSACTION READ ONLY`, ROLLBACK at the end. It writes
 * only files under audit/.
 *
 * Usage:
 *   node --env-file=.env audit/scripts/close-gaps.js
 */

const path = require('path');
const fs = require('fs');
const { Client } = require('pg');

const ROOT = path.join(__dirname, '..', '..');
const core = require(path.join(ROOT, 'packages', 'recommendation-core', 'src', 'index.js'));
const runtime = require(path.join(ROOT, 'packages', 'recommendation-runtime', 'src', 'index.js'));
const computeSeam = require(path.join(ROOT, 'packages', 'recommendation-runtime', 'src', 'orchestrator', 'compute.js'));

const { loaders } = runtime;
const { candidates, filtering, ranking, assembly, retention } = core;

const ROLES = ['CPU', 'MOTHERBOARD', 'RAM', 'GPU', 'PSU', 'CASE', 'CPU_COOLER', 'SSD_BOOT'];
const OPTIONS = Object.freeze({ allow_unverified_seed_offers: true });

const parseLine = (line) => {
  const out = [];
  let cur = '';
  let q = false;
  for (const ch of line) {
    if (ch === '"') { q = !q; continue; }
    if (ch === ',' && !q) { out.push(cur); cur = ''; continue; }
    cur += ch;
  }
  out.push(cur);
  return out;
};
const toCsv = (value) => (/[",\n]/.test(String(value)) ? '"' + String(value).replace(/"/g, '""') + '"' : String(value));

const ms = (start) => Number(process.hrtime.bigint() - start) / 1e6;
const pct = (arr, q) => {
  if (!arr.length) return null;
  const s = [...arr].sort((a, b) => a - b);
  const i = (s.length - 1) * q;
  const lo = Math.floor(i);
  const hi = Math.ceil(i);
  return Number((s[lo] + (s[hi] - s[lo]) * (i - lo)).toFixed(3));
};

async function main() {
  const client = new Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
  await client.connect();
  await client.query('BEGIN TRANSACTION READ ONLY');
  const q = async (sql) => (await client.query(sql)).rows;

  const out = { measured_at: new Date().toISOString() };

  // ---------------------------------------------------------------- schema --
  // Is there a product-generation column anywhere? Phase 2.1 asked for
  // counts per brand/generation; this settles whether the schema can answer it.
  out.generation_columns = await q(`
    SELECT table_name, column_name FROM information_schema.columns
    WHERE table_schema = 'public' AND column_name ILIKE '%generation%'
    ORDER BY 1, 2`);

  // ------------------------------------------------------------ GPU prices --
  // >16 GB floor at 2160p: which GPUs clear it and what do they cost?
  out.gpu_vram = await q(`
    WITH gpu_product AS (
      SELECT DISTINCT v.product_id
      FROM gpu_board_spec gb JOIN product_variant v ON v.id = gb.product_variant_id
    ), gpu_price AS (
      SELECT gp.product_id, min(o.price)::float AS price
      FROM gpu_product gp JOIN store_offer o ON o.product_id = gp.product_id
      WHERE o.currency = 'MAD' AND o.availability <> 'OUT_OF_STOCK'
      GROUP BY 1
    )
    SELECT c.vram_capacity_gb AS vram_gb,
           count(DISTINCT pv.id)::int AS variants,
           count(DISTINCT p.id)::int AS products,
           min(gp.price)::float AS cheapest_mad,
           max(gp.price)::float AS dearest_mad
    FROM product_variant pv
    JOIN gpu_board_spec gb ON gb.product_variant_id = pv.id
    JOIN gpu_chipset c ON c.id = gb.gpu_chipset_id
    JOIN product p ON p.id = pv.product_id
    LEFT JOIN gpu_price gp ON gp.product_id = p.id
    GROUP BY 1 ORDER BY 1`);

  out.gpu_16gb_min_price = (await q(`
    WITH gpu_product AS (
      SELECT DISTINCT v.product_id
      FROM gpu_board_spec gb JOIN product_variant v ON v.id = gb.product_variant_id
    ), gpu_price AS (
      SELECT gp.product_id, min(o.price)::float AS price
      FROM gpu_product gp JOIN store_offer o ON o.product_id = gp.product_id
      WHERE o.currency = 'MAD' AND o.availability <> 'OUT_OF_STOCK'
      GROUP BY 1
    )
    SELECT min(gp.price)::float AS cheapest
    FROM product_variant pv
    JOIN gpu_board_spec gb ON gb.product_variant_id = pv.id
    JOIN gpu_chipset c ON c.id = gb.gpu_chipset_id
    JOIN gpu_price gp ON gp.product_id = pv.product_id
    WHERE c.vram_capacity_gb >= 16`))[0].cheapest;

  out.gpu_any_min_price = (await q(`
    SELECT min(o.price)::float AS cheapest FROM store_offer o
    WHERE o.currency = 'MAD' AND o.availability <> 'OUT_OF_STOCK'
      AND EXISTS (
        SELECT 1 FROM gpu_board_spec gb JOIN product_variant v ON v.id = gb.product_variant_id
        WHERE v.product_id = o.product_id)`))[0].cheapest;

  // ---------------------------------------------- retention band at 12k/15k --
  const modelRow = (await q(
    "SELECT id, name, version, configuration FROM scoring_model WHERE is_active ORDER BY created_at DESC, version DESC LIMIT 1"
  ))[0];
  const gaming = modelRow.configuration.use_case_profiles.GAMING;
  const bands = {};
  for (const budget of [12000, 15000, 20000]) {
    const targets = retention.computeRoleTargets({
      spendTargets: gaming.spend_targets,
      budgetAmount: budget,
      resolution: '2160p',
    });
    const gpuTarget = targets.GPU.target;
    const lo = gpuTarget * (1 - retention.BAND_TOLERANCE);
    const hi = gpuTarget * (1 + retention.BAND_TOLERANCE);
    const ceiling = targets.GPU.ceiling;
    const inBand = (await q(`
      WITH gpu_product AS (
        SELECT DISTINCT v.product_id
        FROM gpu_board_spec gb JOIN product_variant v ON v.id = gb.product_variant_id
      ), gpu_price AS (
        SELECT gp.product_id, min(o.price)::float AS price
        FROM gpu_product gp JOIN store_offer o ON o.product_id = gp.product_id
        WHERE o.currency = 'MAD' AND o.availability <> 'OUT_OF_STOCK'
        GROUP BY 1
      )
      SELECT DISTINCT p.id, COALESCE(p.display_name, p.name) AS name, gp.price, c.vram_capacity_gb
      FROM product_variant pv
      JOIN gpu_board_spec gb ON gb.product_variant_id = pv.id
      JOIN gpu_chipset c ON c.id = gb.gpu_chipset_id
      JOIN product p ON p.id = pv.product_id
      JOIN gpu_price gp ON gp.product_id = p.id
      WHERE c.vram_capacity_gb >= 16
      ORDER BY gp.price`)).map((g) => ({
        name: g.name,
        price: g.price,
        vram_gb: g.vram_capacity_gb,
        in_band: g.price >= lo && g.price <= hi,
        within_ceiling: g.price <= ceiling,
      }));
    bands[budget] = { gpu_target: Number(gpuTarget.toFixed(2)), band_lo: Number(lo.toFixed(2)), band_hi: Number(hi.toFixed(2)), ceiling: Number(ceiling.toFixed(2)), sixteen_gb: inBand };
  }
  out.retention_band_2160p = { use_case: 'GAMING', multiplier: retention.RESOLUTION_MULTIPLIERS['2160p'], tolerance: retention.BAND_TOLERANCE, by_budget: bands };
  out.budget_floor_roles = retention.BUDGET_FLOOR_ROLES;

  // ------------------------------------------------------- swap deltas/time --
  const nowMs = new Date((await q('SELECT CURRENT_TIMESTAMP AS now'))[0].now).getTime();
  const productName = new Map((await q('SELECT id, COALESCE(display_name, name) AS label FROM product')).map((r) => [r.id, r.label]));
  const performance = new Map(
    (await q("SELECT product_id, avg(score)::float AS s FROM component_assessment WHERE assessment_type = 'PERFORMANCE' GROUP BY 1")).map((r) => [r.product_id, r.s])
  );
  const power = new Map([
    ...(await q('SELECT product_id, board_tgp_watts AS w FROM gpu_board_spec gb JOIN product_variant pv ON pv.id = gb.product_variant_id')).map((r) => [r.product_id, r.w]),
    ...(await q('SELECT product_id, tdp_watts AS w FROM cpu_spec')).map((r) => [r.product_id, r.w]),
    ...(await q('SELECT product_id, rated_wattage AS w FROM psu_spec')).map((r) => [r.product_id, r.w]),
  ]);

  const input = candidates.createCandidateSelectionInput({
    budget_amount: 15000,
    currency: 'MAD',
    use_case: 'GAMING',
    required_roles: ROLES,
  });
  const queryInput = Object.freeze({
    query_id: require('crypto').randomUUID(),
    scoring_model_id: modelRow.id,
    input,
    resolution: '1440p',
    priority: 3,
  });

  const memBefore = process.memoryUsage();
  const tLoad = process.hrtime.bigint();
  const loaded = await loaders.loadCandidates(input, client);
  const poolResult = candidates.selectCandidatePool(loaded.input, loaded.candidates);
  const offerResult = await loaders.selectOfferPrices(poolResult, client, OPTIONS);
  const filteringContext = await loaders.loadFilteringContext(offerResult, client);
  const filterResult = filtering.filterCandidates(filteringContext);
  const assessmentResult = await loaders.loadComponentAssessments(
    [...new Set(offerResult.pool.map((c) => c.product_id))].sort(), client
  );
  const loadMs = ms(tLoad);
  const memAfterLoad = process.memoryUsage();

  const tCompute = process.hrtime.bigint();
  const snap = computeSeam.computeFromLoaded({
    query: queryInput,
    scoringModel: { id: modelRow.id, configuration: modelRow.configuration },
    candidatePoolResult: offerResult,
    filteringContext,
    filterResult,
    assessments: assessmentResult.assessments,
    nowMs,
  });
  const computeMs = ms(tCompute);
  const ranked = ranking.rankBuilds({ builds: snap.builds }).ranked;
  if (!ranked.length) throw new Error('no builds for the probe cell');

  const verdicts = new Map();
  const byRole = new Map();
  for (const v of filterResult.results) {
    verdicts.set(JSON.stringify([v.component_role, v.product_id, v.product_variant_id === undefined ? null : v.product_variant_id]), v);
    const bucket = byRole.get(v.component_role) || [];
    bucket.push(v);
    byRole.set(v.component_role, bucket);
  }

  const build = ranked[0].build || ranked[0];
  const picked = {};
  const currentById = new Map();
  for (const c of build.components) {
    const role = c.component_role || c.role;
    const key = JSON.stringify([role, c.product_id, c.product_variant_id === undefined ? null : c.product_variant_id]);
    if (verdicts.has(key)) picked[role] = verdicts.get(key);
    currentById.set(role, c.product_id);
  }
  const totalPrice = ranked[0].total_price !== undefined ? ranked[0].total_price : build.total_price;

  const swap = { cell: { use_case: 'GAMING', budget: 15000, resolution: '1440p', priority: 3 }, total_price: totalPrice, roles: {} };
  const evalTimes = [];
  let listTotalStart = process.hrtime.bigint();

  for (const role of ROLES) {
    const currentKey = picked[role] ? JSON.stringify([role, picked[role].product_id, picked[role].product_variant_id === undefined ? null : picked[role].product_variant_id]) : null;
    const options = [];
    let scanned = 0;
    for (const candidate of byRole.get(role) || []) {
      scanned += 1;
      const key = JSON.stringify([role, candidate.product_id, candidate.product_variant_id === undefined ? null : candidate.product_variant_id]);
      if (key === currentKey) continue;
      let verdict;
      const t = process.hrtime.bigint();
      try {
        verdict = assembly.evaluateBuildReplacement({ picked, filteringContext, role, candidate });
      } catch (err) {
        options.push({ product: productName.get(candidate.product_id), refused: String(err.message).slice(0, 80) });
        continue;
      }
      evalTimes.push(ms(t));
      let price = null;
      try {
        const p = assembly.lookupPrice(offerResult.prices, candidate);
        price = p && p.selected_price !== undefined ? p.selected_price : p;
      } catch (_e) { price = null; }
      const curPrice = (() => {
        const v = picked[role];
        if (!v) return null;
        try {
          const p = assembly.lookupPrice(offerResult.prices, v);
          return p && p.selected_price !== undefined ? p.selected_price : p;
        } catch (_e) { return null; }
      })();
      options.push({
        product: productName.get(candidate.product_id),
        product_id: candidate.product_id,
        status: verdict.status,
        unknown_pairs: verdict.unknown_pairwise_count,
        price,
        delta_price: price !== null && curPrice !== null ? price - curPrice : null,
        total_with_swap: price !== null && totalPrice !== null ? totalPrice - (curPrice || 0) + price : null,
        within_budget: price !== null ? totalPrice - (curPrice || 0) + price <= 15000 : null,
        delta_performance: (() => {
          const cur = performance.get(currentById.get(role));
          const next = performance.get(candidate.product_id);
          return cur === undefined || next === undefined ? null : Number((next - cur).toFixed(2));
        })(),
        delta_power_w: (() => {
          const cur = power.get(currentById.get(role));
          const next = power.get(candidate.product_id);
          return cur === undefined || next === undefined ? null : next - cur;
        })(),
      });
    }
    const counts = { PASS: 0, UNKNOWN: 0, FAIL: 0, refused: 0 };
    for (const o of options) o.status ? (counts[o.status] += 1) : (counts.refused += 1);
    swap.roles[role] = {
      current: currentById.get(role) ? { product: productName.get(currentById.get(role)), price: options.length ? null : null } : null,
      pool_size: scanned,
      evaluated: options.length - counts.refused,
      counts,
      with_performance_delta: options.filter((o) => o.delta_performance !== null).length,
      with_power_delta: options.filter((o) => o.delta_power_w !== null).length,
      options: options.sort((a, b) => (a.delta_price === null ? Infinity : a.delta_price) - (b.delta_price === null ? Infinity : b.delta_price)),
    };
  }
  const listTotalMs = ms(listTotalStart);
  const memAfterAll = process.memoryUsage();

  out.swap_timing = {
    load_ms: Number(loadMs.toFixed(1)),
    compute_ms: Number(computeMs.toFixed(1)),
    evaluate_p50_ms: pct(evalTimes, 0.5),
    evaluate_p95_ms: pct(evalTimes, 0.95),
    evaluate_max_ms: Math.max(...evalTimes),
    evaluations: evalTimes.length,
    full_list_all_roles_ms: Number(listTotalMs.toFixed(1)),
  };
  out.memory = {
    rss_before_mb: Number((memBefore.rss / 1048576).toFixed(1)),
    rss_after_load_mb: Number((memAfterLoad.rss / 1048576).toFixed(1)),
    rss_after_pass_mb: Number((memAfterAll.rss / 1048576).toFixed(1)),
    heap_used_after_pass_mb: Number((memAfterAll.heapUsed / 1048576).toFixed(1)),
    peak_rss_mb: Number((process.resourceUsage().maxRSS / 1024).toFixed(1)),
  };
  swap.roles_summary = Object.fromEntries(
    Object.entries(swap.roles).map(([role, r]) => [role, { pool: r.pool_size, evaluated: r.evaluated, ...r.counts }])
  );

  // ------------------------------------------------------------ fail reasons --
  const csvPath = path.join(ROOT, 'audit', 'coverage_matrix.csv');
  const lines = fs.readFileSync(csvPath, 'utf8').trim().split(/\r?\n/);
  const header = parseLine(lines[0]);
  if (!header.includes('fail_reason')) header.push('fail_reason');
  const gpuRequired = new Set(Object.entries(modelRow.configuration.use_case_profiles)
    .filter(([, p]) => p.gpu_policy !== 'IGPU_ALLOWED')
    .map(([name]) => name));

  const reasonCounts = {};
  const csvRows = lines.slice(1).map((line) => {
    const cells = parseLine(line);
    const row = {};
    header.forEach((k, i) => { row[k] = cells[i] === undefined ? '' : cells[i]; });
    let reason = '';
    const builds = Number(row.builds) || 0;
    if (builds === 0) {
      const floor = Number(row.cheapest_floor) || 0;
      const budget = Number(row.budget_amount) || 0;
      const gpuUnit = row.use_case && gpuRequired.has(row.use_case)
        ? (row.resolution === '2160p' ? out.gpu_16gb_min_price : out.gpu_any_min_price)
        : 0;
      const minTotal = floor + (gpuUnit || 0);
      if (budget < floor) {
        reason = `BUDGET_BELOW_FLOOR(${floor})`;
      } else if (gpuUnit && budget < minTotal) {
        reason = `BUDGET_BELOW_FLOOR_PLUS_GPU(${minTotal})`;
      } else {
        reason = 'POLICY_NO_COMBINATION';
      }
    }
    reasonCounts[reason || '(builds returned)'] = (reasonCounts[reason || '(builds returned)'] || 0) + 1;
    row.fail_reason = reason;
    return header.map((k) => toCsv(row[k] === undefined ? '' : row[k])).join(',');
  });
  fs.writeFileSync(csvPath, [header.join(','), ...csvRows].join('\n') + '\n');
  out.fail_reason_counts = reasonCounts;
  out.fail_reason_note = 'Derived, not an engine code: BUDGET_BELOW_FLOOR(b) = budget < Engine 2D budget floor b (floor excludes GPU by design); BUDGET_BELOW_FLOOR_PLUS_GPU(t) = budget < floor + cheapest GPU meeting the resolution VRAM floor (t); POLICY_NO_COMBINATION = budget covers that lower bound but retention/assembly/pairing produced no build.';

  fs.writeFileSync(path.join(ROOT, 'audit', 'gap_closure.json'), JSON.stringify(out, null, 2));
  fs.writeFileSync(path.join(ROOT, 'audit', 'swap_deltas.json'), JSON.stringify(swap, null, 2));

  console.log(JSON.stringify({
    generation_columns: out.generation_columns,
    gpu_vram: out.gpu_vram,
    gpu_16gb_min_price: out.gpu_16gb_min_price,
    gpu_any_min_price: out.gpu_any_min_price,
    band_2160p_12k: out.retention_band_2160p.by_budget[12000],
    band_2160p_15k: out.retention_band_2160p.by_budget[15000],
    swap_timing: out.swap_timing,
    memory: out.memory,
    roles: swap.roles_summary,
    fail_reason_counts: reasonCounts,
  }, null, 2));

  await client.query('ROLLBACK');
  await client.end();
}

main().catch((err) => {
  console.error('ERROR ' + (err && err.stack ? err.stack : err));
  process.exit(1);
});
