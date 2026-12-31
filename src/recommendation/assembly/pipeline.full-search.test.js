'use strict';

// ---------------------------------------------------------------------------
// Engine 3 - assembly entry point (./pipeline): end-to-end integration test.
//
// Proves the complete Engine 3 call resolves the GPU requirement from REAL
// candidate-pool-shaped input with NO manual stubbing: the fixture runs the
// implemented Engine 2 stages first
//
//   selectCandidatePool  ->  selectOfferPrices (Stage 1)  ->
//   loadFilteringContext (2D)  ->  filterCandidates (2D)
//
// and then hands the four produced sources to assembleBuildsForRecommendation.
// The iGPU values come from real cpu_spec rows through the Engine 2D context,
// `gpu_required_use_cases` comes from the scoring-model configuration, and
// `use_case` comes from the Engine 2A selection input - nothing is passed in
// pre-resolved, and resolveGpuRequirement is never called by the test.
//
// The database is a deterministic fake (SQL routed by table marker, rows scoped
// like a parameterized `= ANY($1::uuid[])` query) - no live DB, no .env.
// ---------------------------------------------------------------------------

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { assembleBuildsForRecommendation } = require('../../../packages/recommendation-core/src/assembly/pipeline');
const { EXPANSION_ORDER } = require('../../../packages/recommendation-core/src/assembly/assemble');
const { priceKey, validatePrices } = require('../../../packages/recommendation-core/src/assembly/prices');
const { selectCandidatePool } = require('../../../packages/recommendation-core/src/candidates/select');
const { selectOfferPrices } = require('../../../packages/recommendation-runtime/src/offers/select');
const { loadFilteringContext } = require('../../../packages/recommendation-runtime/src/filtering/context-loader');
const { filterCandidates } = require('../../../packages/recommendation-core/src/filtering/filter');
const { CandidateSelectionError, ERROR_CODES } = require('../../../packages/recommendation-core/src/candidates/errors');

// ---------------------------------------------------------------------------
// Deterministic ids (distinct prefixes so parameter scoping cannot collide).
// ---------------------------------------------------------------------------

const U = (n) => 'uuuuuuuu-uuuu-uuuu-uuuu-' + String(n).padStart(12, '0');
const V = (n) => 'vvvvvvvv-vvvv-vvvv-vvvv-' + String(n).padStart(12, '0');
const P = (n) => 'pppppppp-pppp-pppp-pppp-' + String(n).padStart(12, '0');
const F = (n) => 'ffffffff-ffff-4fff-8fff-' + String(n).padStart(12, '0');
const STORE = '9a9a9a9a-9a9a-4a9a-8a9a-9a9a9a9a9a9a';

const DECISION_TS = '2026-09-19T09:00:00.000Z';
const CURRENCY = 'MAD';
const BUDGET = 100000;

/** Decision 10 Rule 1 loader constant, in canonical component_role order. */
const REQUIRED_ROLES = Object.freeze([
  'CPU', 'MOTHERBOARD', 'RAM', 'GPU', 'PSU', 'CASE', 'CPU_COOLER', 'SSD_BOOT',
]);

// Product identity per role (GPU is variant-keyed).
const CPU_IGPU_TRUE = U(1);
const CPU_IGPU_FALSE = U(2);
const CPU_IGPU_NULL = U(3);
const CPU_NO_SPEC_ROW = U(4);
const MB = U(5);
const RAM = U(6);
const GPU = U(7);
const GPU_VARIANT = V(1);
const PSU = U(8);
const MB_SOCKET_MISMATCH = U(9);
const CASE = U(10);
const COOLER = U(11);
const SSD = U(12);
// Decision 16 fixture: a second CPU (family B) whose exact-SKU record fails
// on the budget board, plus a tier board that supports it via its family rule.
const MB2 = U(13);
const CPU_FAMILY_B = U(14);
const FAMILY_B = P(30);

const SOCKET_A = P(1);
const SOCKET_B = P(2);
const MEMORY_TYPE = P(20);

const PRICE = Object.freeze({
  CPU: 300,
  MOTHERBOARD: 150,
  RAM: 100,
  GPU: 500,
  PSU: 120,
  CASE: 90,
  COOLER: 60,
  SSD: 80,
});

const COMPLETE_TOTAL =
  PRICE.CPU + PRICE.MOTHERBOARD + PRICE.RAM + PRICE.GPU +
  PRICE.PSU + PRICE.CASE + PRICE.COOLER + PRICE.SSD;
const OMITTED_GPU_TOTAL = COMPLETE_TOTAL - PRICE.GPU;

// ---------------------------------------------------------------------------
// Fake database (same routing/scoping approach as filtering/integration.test.js).
// ---------------------------------------------------------------------------

const SQL = {
  CPU: 'FROM cpu_spec',
  MOTHERBOARD: 'FROM motherboard_spec',
  RAM: 'FROM ram_spec',
  COOLER: 'FROM cooler_spec',
  CASE: 'FROM case_spec',
  PSU: 'FROM psu_spec',
  GPU: 'FROM gpu_board_spec',
  CPU_MB: 'FROM cpu_motherboard_support',
  COOLER_SOCKET: 'FROM cooler_socket_support',
  CASE_FF: 'FROM case_motherboard_form_factor',
  CASE_RAD: 'FROM case_radiator_support',
  PLATFORM: 'FROM platform',
  PLATFORM_MEM: 'FROM platform_memory_support',
  MOTHERBOARD_MEM: 'FROM motherboard_memory_support',
  STORE_OFFER: 'FROM store_offer',
};

function bySql(routes) {
  const entries = Object.entries(routes)
    .map(([key, rows]) => ({ marker: SQL[key], rows }))
    .sort((a, b) => b.marker.length - a.marker.length);
  return (sql) => {
    for (const entry of entries) {
      if (sql.includes(entry.marker)) return entry.rows;
    }
    throw new Error('unexpected query: ' + sql);
  };
}

function scopeRowsByParams(rows, params) {
  const idList = Array.isArray(params?.[0]) ? params[0] : null;
  if (!idList) return rows;
  const ids = new Set(idList);
  return rows.filter((row) => Object.values(row).some((value) => ids.has(value)));
}

function createDb(routes) {
  const route = bySql(routes);
  return {
    async query(sql, params) {
      return { rows: scopeRowsByParams(route(sql), params) };
    },
  };
}

/** One eligible store_offer row per candidate (price_checked_at = decision ts). */
function offerRow(productId, variantId, price, n) {
  return {
    id: F(n),
    store_id: STORE,
    product_id: productId,
    product_variant_id: variantId,
    price,
    currency: CURRENCY,
    availability: 'IN_STOCK',
    last_checked_at: DECISION_TS,
    price_checked_at: DECISION_TS,
  };
}

const OFFERS = Object.freeze([
  offerRow(CPU_IGPU_TRUE, null, PRICE.CPU, 1),
  offerRow(CPU_IGPU_FALSE, null, PRICE.CPU, 2),
  offerRow(CPU_IGPU_NULL, null, PRICE.CPU, 3),
  offerRow(CPU_NO_SPEC_ROW, null, PRICE.CPU, 4),
  offerRow(MB, null, PRICE.MOTHERBOARD, 5),
  offerRow(MB_SOCKET_MISMATCH, null, PRICE.MOTHERBOARD, 6),
  offerRow(RAM, null, PRICE.RAM, 7),
  offerRow(GPU, GPU_VARIANT, PRICE.GPU, 8),
  offerRow(PSU, null, PRICE.PSU, 9),
  offerRow(CASE, null, PRICE.CASE, 10),
  offerRow(COOLER, null, PRICE.COOLER, 11),
  offerRow(SSD, null, PRICE.SSD, 12),
  offerRow(MB2, null, PRICE.MOTHERBOARD, 13),
  offerRow(CPU_FAMILY_B, null, PRICE.CPU, 14),
]);

function routes(cpuRows) {
  return {
    CPU: cpuRows,
    MOTHERBOARD: [
      { product_id: MB, socket_id: SOCKET_A, form_factor: 'ATX', memory_type_id: MEMORY_TYPE },
      // A definite socket mismatch with every CPU (plus the explicit support
      // FAIL row for the spec-less CPU): REJECT in Engine 2D for every CPU.
      { product_id: MB_SOCKET_MISMATCH, socket_id: SOCKET_B, form_factor: 'ATX', memory_type_id: MEMORY_TYPE },
      // Decision 16 fixture: a tier board supporting the family-B CPU.
      { product_id: MB2, socket_id: SOCKET_A, form_factor: 'ATX', memory_type_id: MEMORY_TYPE },
    ],
    RAM: [{ product_id: RAM, memory_type_id: MEMORY_TYPE }],
    GPU: [{
      product_variant_id: GPU_VARIANT,
      length_mm: 300,
      width_slots: 2,
      required_power_connectors: null,
      vram_capacity_gb: 4,
      recommended_psu_watts: 550,
    }],
    PSU: [{
      product_id: PSU, rated_wattage: 750, connector_24pin_atx: true,
      connector_eps_count: 1, connector_pcie_8pin: 2, connector_12vhpwr: false, connector_sata: 4,
    }],
    CASE: [{ product_id: CASE, max_gpu_length_mm: 350, max_gpu_thickness_slots: 3 }],
    COOLER: [{ product_id: COOLER, cooling_type: 'AIR' }],
    // Explicit FAIL support for the CPU that has NO cpu_spec row (the Decision
    // 11 "missing row" case): without it the socket comparison for that CPU is
    // indefinite (UNKNOWN) and Engine 2D's best-of-partner rule would keep the
    // mismatched board eligible. With it, the board is a definite REJECT for
    // every CPU in this fixture.
    CPU_MB: [
      {
        id: F(20),
        motherboard_product_id: MB_SOCKET_MISMATCH,
        cpu_product_id: CPU_NO_SPEC_ROW,
        cpu_product_family_id: null,
        support_status: 'FAIL',
        min_bios_version: null,
      },
      // Decision 16 fixture, seed-shaped (001_minimal_builds.sql): the budget
      // board carries an exact-SKU FAIL override for the family-B CPU, while
      // the tier board supports that family - so every candidate stays
      // individually eligible and only the DFS pair gate sees the FAIL pair.
      {
        id: F(21),
        motherboard_product_id: MB,
        cpu_product_id: CPU_FAMILY_B,
        cpu_product_family_id: null,
        support_status: 'FAIL',
        min_bios_version: null,
      },
      {
        id: F(22),
        motherboard_product_id: MB2,
        cpu_product_id: null,
        cpu_product_family_id: FAMILY_B,
        support_status: 'PASS',
        min_bios_version: null,
      },
    ],
    COOLER_SOCKET: [],
    CASE_FF: [],
    CASE_RAD: [],
    PLATFORM: [],
    PLATFORM_MEM: [],
    MOTHERBOARD_MEM: [],
    STORE_OFFER: OFFERS,
  };
}

/** cpu_spec rows for the four CPU states covered by Decision 11. */
function cpuSpecRows() {
  return [
    { product_id: CPU_IGPU_TRUE, socket_id: SOCKET_A, product_family_id: null, integrated_gpu_present: true },
    { product_id: CPU_IGPU_FALSE, socket_id: SOCKET_A, product_family_id: null, integrated_gpu_present: false },
    { product_id: CPU_IGPU_NULL, socket_id: SOCKET_A, product_family_id: null, integrated_gpu_present: null },
    // CPU_NO_SPEC_ROW deliberately has no cpu_spec row at all.
    // Decision 16 fixture: family-B CPU (pool-scoped; absent for other tests).
    { product_id: CPU_FAMILY_B, socket_id: SOCKET_A, product_family_id: FAMILY_B, integrated_gpu_present: true },
  ];
}

// ---------------------------------------------------------------------------
// Fixture wiring: the real Engine 2 stages, then the Engine 3 entry point.
// ---------------------------------------------------------------------------

function candidates({ cpus = [CPU_IGPU_TRUE], motherboards = [MB, MB_SOCKET_MISMATCH] } = {}) {
  const rows = cpus.map((productId) => ({
    product_id: productId,
    product_variant_id: null,
    category: 'CPU',
    component_role: 'CPU',
  }));
  for (const motherboardId of motherboards) {
    rows.push({
      product_id: motherboardId,
      product_variant_id: null,
      category: 'MOTHERBOARD',
      component_role: 'MOTHERBOARD',
    });
  }
  rows.push(
    { product_id: RAM, product_variant_id: null, category: 'MEMORY', component_role: 'RAM' },
    { product_id: GPU, product_variant_id: GPU_VARIANT, category: 'GPU', component_role: 'GPU' },
    { product_id: PSU, product_variant_id: null, category: 'PSU', component_role: 'PSU' },
    { product_id: CASE, product_variant_id: null, category: 'CASE', component_role: 'CASE' },
    { product_id: COOLER, product_variant_id: null, category: 'COOLER', component_role: 'CPU_COOLER' },
    { product_id: SSD, product_variant_id: null, category: 'STORAGE', component_role: 'SSD_BOOT' }
  );
  return rows;
}

/**
 * Run the whole implemented chain for one fixture: Engine 2C -> Engine 2
 * Stage 1 -> Engine 2D context -> Engine 2D verdicts -> Engine 3 assembly.
 * The Engine 3 call receives the four produced sources and nothing pre-resolved.
 */
async function runPipeline({
  useCase = 'office',
  gpuRequiredUseCases = ['GAMING', 'WORKSTATION'],
  cpus = [CPU_IGPU_TRUE],
  motherboards = [MB, MB_SOCKET_MISMATCH],
  topK = 5,
  maxBuilds = 10,
} = {}) {
  const selectionInput = {
    budget_amount: BUDGET,
    currency: CURRENCY,
    use_case: useCase,
    required_roles: REQUIRED_ROLES,
  };

  const poolResult = selectCandidatePool(selectionInput, candidates({ cpus, motherboards }));
  const db = createDb(routes(cpuSpecRows()));
  const stage1 = await selectOfferPrices(poolResult, db);
  const filteringContext = await loadFilteringContext(stage1, db);
  const filterResult = filterCandidates(filteringContext);
  const scoringModel = {
    id: '11111111-1111-4111-8111-111111111111',
    name: 'baseline',
    version: 1,
    configuration: {
      gpu_required_use_cases: gpuRequiredUseCases,
      candidate_caps: { top_k_per_role: topK, max_builds_per_query: maxBuilds },
    },
  };

  const builds = assembleBuildsForRecommendation({
    candidatePoolResult: stage1,
    filteringContext,
    filterResult,
    scoringModel,
    prices: stage1.prices,
  });

  return {
    selectionInput,
    poolResult,
    stage1,
    filteringContext,
    filterResult,
    scoringModel,
    assembled: builds,
  };
}

/** The four sources a caller hands to the Engine 3 entry point. */
function validSources(run) {
  return {
    candidatePoolResult: run.stage1,
    filteringContext: run.filteringContext,
    filterResult: run.filterResult,
    scoringModel: run.scoringModel,
    prices: run.stage1.prices,
  };
}

/** Component product id per role for one emitted build. */
function idsOf(build) {
  const ids = {};
  for (const component of build.components) {
    ids[component.component_role] = component.product_id;
  }
  return ids;
}

function rolesOf(build) {
  return build.components.map((component) => component.component_role);
}

/** The GPU product id of the first build carrying a GPU, or undefined. */
function firstGpuId(builds) {
  for (const build of builds) {
    const gpu = build.components.find((component) => component.component_role === 'GPU');
    if (gpu !== undefined) return gpu.product_id;
  }
  return undefined;
}

function expectError(code, field) {
  return (err) => {
    assert.ok(err instanceof CandidateSelectionError, 'expected CandidateSelectionError');
    assert.equal(err.code, code);
    assert.equal(err.field, field);
    return true;
  };
}

// ---------------------------------------------------------------------------
// 1. GPU-required use case: REQUIRED, sourced from the scoring model.
// ---------------------------------------------------------------------------


// ---------------------------------------------------------------------------
// Change 1 v2: pipeline forwards options { onBuild, fullSearch } to Step 4.
// ---------------------------------------------------------------------------
test('Change 1 v2: assembleBuildsForRecommendation forwards fullSearch/onBuild options', async () => {
  const run = await runPipeline({ useCase: 'office', cpus: [CPU_IGPU_TRUE, CPU_IGPU_FALSE], maxBuilds: 1 });
  assert.equal(run.assembled.builds.length, 1, 'legacy run halts at max_builds_per_query = 1');

  const streamed = [];
  const out = assembleBuildsForRecommendation(validSources(run), {
    fullSearch: true,
    onBuild: (build) => streamed.push(build),
  });
  assert.equal(streamed.length, 3, 'the full-search option reaches Step 4 and streams all builds');
  assert.equal(out.builds.length, 0);
});
