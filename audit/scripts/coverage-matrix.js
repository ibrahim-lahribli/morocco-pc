'use strict';

/**
 * audit/scripts/coverage-matrix.js - READ-ONLY empirical harness for the audit.
 *
 * WHY IT EXISTS. `POST /v1/recommendations` persists a pass, so an audit that
 * must not write cannot call it. `scripts/measure-platform-cost.js` solved the
 * same problem by replicating orchestrator stages read-only; this script does
 * the same but continues through ranking, archetype selection and explanation,
 * which is what the coverage matrix needs.
 *
 * HOW IT STAYS READ-ONLY.
 *   - the connection opens ONE `BEGIN TRANSACTION READ ONLY`; every statement
 *     (the engine's loaders included) runs inside it, so a write would raise
 *     instead of mutating the shared database;
 *   - no `recommendation_query` row is inserted: the query input is built in
 *     memory through the engine's own `createCandidateSelectionInput` validator;
 *   - it ends with ROLLBACK and never issues COMMIT/INSERT/UPDATE/DELETE.
 *
 * WHAT IT RUNS (the same order as orchestrator/run.js):
 *   loadScoringModel -> loadCandidates -> selectCandidatePool -> selectOfferPrices
 *   -> loadFilteringContext -> filterCandidates -> loadComponentAssessments
 *   -> computeFromLoaded (scoring, retention, budget floor, assembly, build score)
 *   -> rankBuilds -> selectArchetypes -> explainSelection + deriveReasons
 *
 * Usage:
 *   node --env-file=.env audit/scripts/coverage-matrix.js --use-case=GAMING \
 *     --budget=12000 [--resolution=1440p] [--priority=3] [--dump]
 *   node --env-file=.env audit/scripts/coverage-matrix.js --matrix \
 *     --out=audit/coverage_matrix.csv
 *
 * Exit codes: 0 = measured (including an empty-build cell), 1 = harness error.
 */

const path = require('path');
const crypto = require('crypto');
const fs = require('fs');
const { Client } = require('pg');

const ROOT = path.join(__dirname, '..', '..');
const core = require(path.join(ROOT, 'packages', 'recommendation-core', 'src', 'index.js'));
const runtime = require(path.join(ROOT, 'packages', 'recommendation-runtime', 'src', 'index.js'));
const computeSeam = require(path.join(ROOT, 'packages', 'recommendation-runtime', 'src', 'orchestrator', 'compute.js'));

const { loaders, orchestrator } = runtime;
const { candidates, filtering, ranking, retention, scoring, explanation, assembly } = core;

// The API's own fixed engine option (apps/api/src/engine.js): the whole catalog
// is seed data, so freshness off is the deployment's real posture.
const ENGINE_OPTIONS = Object.freeze({ allow_unverified_seed_offers: false, allow_unverified_seed_offers_audit: true });
const API_OPTIONS = Object.freeze({ allow_unverified_seed_offers: true });

const ARGS = process.argv.slice(2);
const valueOf = (flag) => {
  const i = ARGS.indexOf(flag);
  return i === -1 ? null : (ARGS[i + 1] === undefined || ARGS[i + 1].startsWith('--') ? true : ARGS[i + 1]);
};
const flagOf = (flag) => ARGS.includes(flag);
const optValue = (name) => {
  const hit = ARGS.find((a) => a.startsWith('--' + name + '='));
  return hit === undefined ? null : hit.slice(name.length + 3);
};

const USE_CASES = ['GAMING', 'OFFICE', 'WORKSTATION'];
const RESOLUTIONS = [null, '1080p', '1440p', '2160p'];
const BUDGETS = [4000, 5000, 6000, 8000, 10000, 12000, 15000, 20000, 30000];

function ms(start) {
  return Number(process.hrtime.bigint() - start) / 1e6;
}

async function main() {
  const client = new Client({
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: false },
  });
  await client.connect();
  await client.query('BEGIN TRANSACTION READ ONLY');

  const q = async (sql, params) => (await client.query(sql, params)).rows;

  // One clock for the whole run, read from the database inside the snapshot -
  // the same posture as Decision 17.2 (never the JS clock).
  const nowRow = await q('SELECT CURRENT_TIMESTAMP AS now');
  const nowMs = new Date(nowRow[0].now).getTime();

  // The model the API would serve: newest ACTIVE row (repository.js).
  const modelRow = (await q(
    "SELECT id, name, version, configuration FROM scoring_model WHERE is_active ORDER BY created_at DESC, version DESC LIMIT 1"
  ))[0];
  if (!modelRow) throw new Error('no ACTIVE scoring_model row');
  const model = {
    id: modelRow.id,
    name: modelRow.name,
    version: modelRow.version,
    configuration: modelRow.configuration,
  };
  const modelLabel = model.name + '@' + model.version;

  // Identity side-tables for the "distinct builds" test.
  const socketRows = await q('SELECT id, name FROM socket');
  const socketById = new Map(socketRows.map((r) => [r.id, r.name]));
  const cpuSockets = new Map(
    (await q('SELECT product_id, socket_id FROM cpu_spec')).map((r) => [r.product_id, socketById.get(r.socket_id) || r.socket_id])
  );
  const mbSockets = new Map(
    (await q('SELECT product_id, socket_id FROM motherboard_spec')).map((r) => [r.product_id, socketById.get(r.socket_id) || r.socket_id])
  );
  const psuClass = new Map(
    (await q('SELECT product_id, efficiency_certification FROM psu_spec')).map((r) => [r.product_id, r.efficiency_certification])
  );
  const productName = new Map(
    (await q('SELECT id, COALESCE(display_name, name) AS label FROM product')).map((r) => [r.id, r.label])
  );

  const catalogVersion = await loaders.catalogVersion(client).catch(() => null);

  /**
   * Run one pass, read-only. Returns a row for the matrix.
   */
  async function runCell({ useCase, budget, resolution, priority }) {
    const timings = {};
    const started = process.hrtime.bigint();
    const input = candidates.createCandidateSelectionInput({
      budget_amount: budget,
      currency: 'MAD',
      use_case: useCase,
      required_roles: ['CPU', 'MOTHERBOARD', 'RAM', 'GPU', 'PSU', 'CASE', 'CPU_COOLER', 'SSD_BOOT'],
    });
    const queryInput = Object.freeze({
      query_id: crypto.randomUUID(),
      scoring_model_id: model.id,
      input,
      resolution: resolution === null ? null : resolution,
      priority: priority === null ? null : priority,
    });

    const row = {
      use_case: useCase,
      budget_amount: budget,
      resolution: resolution === null ? '' : resolution,
      priority: priority === null ? '' : priority,
      model: modelLabel,
      status: 'OK',
      error_code: '',
      error_message: '',
      pool_candidates: null,
      verdict_pass: null,
      verdict_unknown: null,
      verdict_reject: null,
      retained: null,
      builds: null,
      top_price: null,
      top_score: null,
      budget_used_pct: null,
      over_budget_builds: null,
      archetypes: null,
      archetype_keys: '',
      top3_distinct: null,
      distinct_pairs: '',
      unknown_pairs_total: null,
      cheapest_floor: null,
      chicken: null,
      latency_ms: null,
      latency_load_ms: null,
      latency_assemble_ms: null,
    };

    try {
      let marker = process.hrtime.bigint();

      // Engine 2B/2C + Stage 1 + 2D + Engine 4 data: exactly run.js's loaders.
      const loaded = await loaders.loadCandidates(input, client);
      const poolResult = candidates.selectCandidatePool(loaded.input, loaded.candidates);
      const offerResult = await loaders.selectOfferPrices(poolResult, client, API_OPTIONS);
      const filteringContext = await loaders.loadFilteringContext(offerResult, client);
      const filterResult = filtering.filterCandidates(filteringContext);
      const ids = [...new Set(offerResult.pool.map((c) => c.product_id))].sort();
      const assessmentResult = await loaders.loadComponentAssessments(ids, client);
      timings.load = ms(marker);

      row.pool_candidates = offerResult.pool.length;
      const tally = { PASS: 0, UNKNOWN: 0, REJECT: 0 };
      for (const v of filterResult.results) {
        tally[v.status] = (tally[v.status] || 0) + 1;
      }
      row.verdict_pass = tally.PASS;
      row.verdict_unknown = tally.UNKNOWN;
      row.verdict_reject = tally.REJECT;

      marker = process.hrtime.bigint();
      const snap = computeSeam.computeFromLoaded({
        query: queryInput,
        scoringModel: model,
        candidatePoolResult: offerResult,
        filteringContext,
        filterResult,
        assessments: assessmentResult.assessments,
        nowMs,
      });
      timings.assemble = ms(marker);

      row.builds = snap.builds.length;
      row.cheapest_floor = snap.budget_floor ? snap.budget_floor.cheapest_total : null;
      row.chicken = snap.budget_floor ? snap.budget_floor.within_budget : null;

      marker = process.hrtime.bigint();
      const rankedResult = ranking.rankBuilds({ builds: snap.builds });
      const selection = ranking.selectArchetypes({
        ranked: rankedResult.ranked,
        budget: { amount: snap.budget_amount, currency: snap.currency },
        priority: snap.priority,
        archetypeObjectives: snap.archetype_objectives,
      });
      const explained = explanation.explainSelection({
        selected: selection.archetypes,
        builds: snap.builds,
        contributions: snap.build_contributions,
        budget: { amount: snap.budget_amount, currency: snap.currency },
      });
      timings.rank = ms(marker);

      const profile = (model.configuration.use_case_profiles || {})[useCase] || null;

      const byBuild = new Map();
      for (let i = 0; i < snap.builds.length; i += 1) {
        byBuild.set(snap.builds[i], {
          index: i,
          contributions: snap.build_contributions[i],
          build_score: snap.builds[i].build_score,
        });
      }

      const archetypes = [];
      for (const entry of explained) {
        const build = entry.build || byBuild.get(entry) ;
        const source = snap.builds.find((b) => b === build) || build;
        const meta = byBuild.get(source) || {};
        const comps = (source && source.components ? source.components : []).map((c) => ({
          role: c.component_role || c.role,
          product_id: c.product_id,
          product_variant_id: c.product_variant_id === undefined ? null : c.product_variant_id,
          name: productName.get(c.product_id) || null,
          variant: c.variant === undefined ? null : c.variant,
          status: c.status || null,
          price: c.price && c.price.selected_price !== undefined
            ? c.price.selected_price
            : (c.selected_price !== undefined ? c.selected_price : null),
        }));
        let reasons = [];
        try {
          reasons = explanation.deriveReasons({
            build: source,
            contributions: meta.contributions,
            profile,
            budget: { amount: snap.budget_amount, currency: snap.currency },
            inputs: { use_case: useCase, resolution: resolution },
            strategy: entry.strategy_key,
            catalogReasonCodes: selection.reason_codes,
          });
        } catch (err) {
          reasons = [{ code: 'HARNESS_ERROR', value: String(err.message).slice(0, 120) }];
        }
        archetypes.push({
          strategy_key: entry.strategy_key === undefined ? null : entry.strategy_key,
          persisted_rank: entry.persisted_rank === undefined ? null : entry.persisted_rank,
          total_price: source ? source.total_price : entry.total_price,
          build_score: meta.build_score === undefined ? (source ? source.build_score : null) : meta.build_score,
          unknown_pairwise_count: source ? source.unknown_pairwise_count : null,
          explanation: entry.explanation === undefined ? null : entry.explanation,
          reasons,
          components: comps,
        });
      }

      row.archetypes = archetypes.length;
      row.archetype_keys = archetypes.map((a) => a.strategy_key).join('|');
      row.unknown_pairs_total = archetypes.reduce((s, a) => s + (a.unknown_pairwise_count || 0), 0);

      const top = archetypes[0];
      row.top_price = top && top.total_price !== null ? top.total_price : null;
      row.top_score = top && top.build_score !== null ? top.build_score : null;
      row.budget_used_pct = row.top_price === null ? null : Number(((row.top_price / budget) * 100).toFixed(2));
      row.over_budget_builds = archetypes.filter((a) => a.total_price !== null && a.total_price > budget).length;

      // "Meaningfully different", the user's definition: >= 2 of
      // {CPU, GPU, socket/platform, PSU class, case} differ, OR total price
      // differs by >= 10%.
      const fingerprint = (a) => {
        const get = (role) => a.components.find((c) => c.role === role) || null;
        const cpu = get('CPU');
        const gpu = get('GPU');
        const mb = get('MOTHERBOARD');
        const psu = get('PSU');
        const kase = get('CASE');
        return {
          cpu: cpu ? cpu.product_id : null,
          gpu: gpu ? (gpu.product_id + ':' + (gpu.product_variant_id || '')) : null,
          socket: cpu ? (cpuSockets.get(cpu.product_id) || null) : null,
          boardSocket: mb ? (mbSockets.get(mb.product_id) || null) : null,
          psu: psu ? (psuClass.get(psu.product_id) || psu.product_id) : null,
          case: kase ? kase.product_id : null,
          price: a.total_price,
        };
      };
      const fp = archetypes.map(fingerprint);
      row._fingerprints = fp;
      if (fp.length < 2) {
        row.top3_distinct = fp.length === 1 ? 'NO (only 1 build)' : 'NO (0 builds)';
        row.distinct_pairs = '';
      } else {
        const diffs = [];
        for (let i = 0; i < fp.length; i += 1) {
          for (let j = i + 1; j < fp.length; j += 1) {
            const a = fp[i];
            const b = fp[j];
            let count = 0;
            const labels = [];
            if (a.cpu !== b.cpu) { count += 1; labels.push('cpu'); }
            if (a.gpu !== b.gpu) { count += 1; labels.push('gpu'); }
            if ((a.socket || a.boardSocket) !== (b.socket || b.boardSocket)) { count += 1; labels.push('platform'); }
            if (a.psu !== b.psu) { count += 1; labels.push('psu'); }
            if (a.case !== b.case) { count += 1; labels.push('case'); }
            const priceDelta = a.price !== null && b.price !== null && a.price !== 0 && b.price !== 0
              ? Math.abs(a.price - b.price) / Math.min(a.price, b.price)
              : 0;
            if (priceDelta >= 0.10) { labels.push('price>=10%'); }
            const ok = count >= 2 || priceDelta >= 0.10;
            diffs.push((ok ? 'OK' : 'WEAK') + '[' + labels.join(',') + ']');
          }
        }
        row.top3_distinct = diffs.length === 0 ? 'n/a' : diffs.join(' ; ');
        row.distinct_pairs = diffs.filter((d) => d.startsWith('OK')).length + '/' + diffs.length;
        row._archetype_summary = archetypes.map((a) => a.strategy_key + ':' + a.total_price);
      }

      // Engine 5a's full ranking (what a top-10 list would be). Saved so the
      // diversity analysis quotes the real order, not an inference.
      row._top10 = rankedResult.ranked.slice(0, 10).map((entry, i) => {
        // rankBuilds wraps each build: { rank, build, build_score, total_price, ... }
        const b = entry.build || entry;
        const get = (role) => {
          const c = (b.components || []).find((x) => (x.component_role || x.role) === role);
          return c ? c.product_id : null;
        };
        return {
          rank: i + 1,
          price: entry.total_price !== undefined ? entry.total_price : b.total_price,
          score: entry.build_score !== undefined ? entry.build_score : b.build_score,
          unknown: b.unknown_pairwise_count,
          cpu: get('CPU'),
          gpu: get('GPU'),
          motherboard: get('MOTHERBOARD'),
          socket: (() => { const id = get('CPU'); return id ? (cpuSockets.get(id) || null) : null; })(),
          psu_class: (() => { const id = get('PSU'); return id ? (psuClass.get(id) || null) : null; })(),
          case_id: get('CASE'),
          ssd: get('SSD_BOOT'),
          ram: get('RAM'),
          cooler: get('CPU_COOLER'),
          names: (b.components || []).map((c) => (c.component_role || c.role) + '=' + (productName.get(c.product_id) || c.product_id)),
          component_ids: (b.components || []).map((c) => (c.component_role || c.role) + '=' + c.product_id),
        };
      });

      row.latency_load_ms = Number(timings.load.toFixed(1));
      row.latency_assemble_ms = Number(timings.assemble.toFixed(1));
      row.latency_ms = Number(ms(started).toFixed(1));

      if (flagOf('--dump')) {
        console.log('DUMP_BUILD ' + JSON.stringify(snap.builds[0], null, 1).slice(0, 3000));
        console.log('DUMP_SELECTED ' + JSON.stringify(explained[0], null, 1).slice(0, 3000));
      }

      return { row, snap, explained, selection, archetypes };
    } catch (err) {
      row.status = 'ERROR';
      row.error_code = err.code || err.name || 'ERROR';
      row.error_message = String(err.message).replace(/\s+/g, ' ').slice(0, 220);
      row.latency_ms = Number(ms(started).toFixed(1));
      return { row, snap: null, explained: null, selection: null, archetypes: null };
    }
  }

  // ---- single-cell mode -------------------------------------------------
  if (!flagOf('--matrix')) {
    const cell = {
      useCase: optValue('use-case') || 'GAMING',
      budget: Number(optValue('budget') || 12000),
      resolution: optValue('resolution'),
      priority: optValue('priority') === null ? null : Number(optValue('priority')),
    };
    const out = await runCell(cell);
    const jsonPath = optValue('json');
    const payload = {
      cell,
      catalog_version: catalogVersion,
      measured_at: new Date(nowMs).toISOString(),
      row: out.row,
      builds: out.snap ? out.snap.builds.length : null,
      budget_floor: out.snap ? out.snap.budget_floor : null,
      archetypes: out.archetypes,
      raw_builds: out.snap ? out.snap.builds : null,
      top10: out.row._top10 || null,
    };
    if (jsonPath) {
      fs.writeFileSync(path.join(ROOT, jsonPath), JSON.stringify(payload, null, 2));
      console.log('wrote ' + jsonPath);
    }
    console.log(JSON.stringify(out.row, null, 1));
    await client.query('ROLLBACK');
    await client.end();
    return 0;
  }

  // ---- matrix mode ------------------------------------------------------
  const rows = [];
  const details = [];
  for (const useCase of USE_CASES) {
    for (const resolution of RESOLUTIONS) {
      for (const budget of BUDGETS) {
        const out = await runCell({ useCase, budget, resolution, priority: 3 });
        rows.push(out.row);
        details.push({ cell: { useCase, budget, resolution }, archetypes: out.archetypes });
        process.stderr.write('.');
      }
    }
  }
  process.stderr.write('\n');

  const header = [
    'use_case', 'resolution', 'budget_amount', 'status', 'builds', 'archetypes',
    'archetype_keys', 'top_price', 'top_score', 'budget_used_pct', 'over_budget_builds',
    'top3_distinct', 'distinct_pairs', 'unknown_pairs_total', 'cheapest_floor',
    'within_floor', 'pool_candidates', 'verdict_pass', 'verdict_unknown', 'verdict_reject',
    'latency_ms', 'latency_load_ms', 'latency_assemble_ms', 'error_code', 'error_message',
  ];
  const csvEscape = (v) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  const lines = [header.join(',')];
  for (const r of rows) {
    lines.push([
      r.use_case, r.resolution, r.budget_amount, r.status, r.builds, r.archetypes,
      r.archetype_keys, r.top_price, r.top_score, r.budget_used_pct, r.over_budget_builds,
      r.top3_distinct, r.distinct_pairs, r.unknown_pairs_total, r.cheapest_floor,
      r.chicken, r.pool_candidates, r.verdict_pass, r.verdict_unknown, r.verdict_reject,
      r.latency_ms, r.latency_load_ms, r.latency_assemble_ms, r.error_code, r.error_message,
    ].map(csvEscape).join(','));
  }
  const outCsv = optValue('out') || 'audit/coverage_matrix.csv';
  fs.writeFileSync(path.join(ROOT, outCsv), lines.join('\n') + '\n');
  fs.writeFileSync(path.join(ROOT, 'audit', 'coverage_matrix_detail.json'), JSON.stringify({
    catalog_version: catalogVersion,
    model: modelLabel,
    measured_at: new Date(nowMs).toISOString(),
    details,
  }, null, 2));
  console.log('wrote ' + outCsv + ' (' + rows.length + ' cells)');

  await client.query('ROLLBACK');
  await client.end();
  return 0;
}

main()
  .then((code) => process.exit(code))
  .catch((err) => {
    console.error('HARNESS ERROR: ' + (err && err.stack ? err.stack : err));
    process.exit(1);
  });
