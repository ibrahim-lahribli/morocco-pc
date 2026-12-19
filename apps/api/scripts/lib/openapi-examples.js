'use strict';

/**
 * apps/api/scripts/lib/openapi-examples.js - fictional request/response
 * examples for docs/openapi.json.
 *
 * Every identifier, name, store, URL, price and timestamp below is FICTIONAL
 * and illustrative. URLs use the reserved `.invalid` TLD, and no value is
 * copied from a production record. The examples are derived from the route
 * schemas and handlers (apps/api/src/contracts, routes and tests), not from
 * guessing: each response body matches its declared schema, and the test
 * (apps/api/test/unit/openapi-docs.test.js) validates all of them with Ajv.
 */

const { DISCLAIMER, NOT_INCLUDED } = require('../../src/contracts/recommendations');
const { CACHE_CONTROL, CACHE_CONTROL_STALE } = require('../../src/cache');
const meta = require('../../src/meta');

const RECOMMENDATION_ID = 'f1c7a2e0-1a2b-4c3d-8e4f-000000000001';
const RECOMMENDATION_ID_2 = 'f1c7a2e0-1a2b-4c3d-8e4f-000000000002';
const CPU_PRODUCT_ID = 'f1c7a2e0-1a2b-4c3d-8e4f-000000000010';
const ALT_CPU_PRODUCT_ID = 'f1c7a2e0-1a2b-4c3d-8e4f-000000000011';
const MOTHERBOARD_PRODUCT_ID = 'f1c7a2e0-1a2b-4c3d-8e4f-000000000012';
const RAM_PRODUCT_ID = 'f1c7a2e0-1a2b-4c3d-8e4f-000000000013';
const GPU_PRODUCT_ID = 'f1c7a2e0-1a2b-4c3d-8e4f-000000000014';
const GPU_VARIANT_ID = 'f1c7a2e0-1a2b-4c3d-8e4f-000000000015';
const ALT_GPU_PRODUCT_ID = 'f1c7a2e0-1a2b-4c3d-8e4f-000000000016';
const ALT_GPU_VARIANT_ID = 'f1c7a2e0-1a2b-4c3d-8e4f-000000000017';
const PSU_PRODUCT_ID = 'f1c7a2e0-1a2b-4c3d-8e4f-000000000018';
const CASE_PRODUCT_ID = 'f1c7a2e0-1a2b-4c3d-8e4f-000000000019';
const COOLER_PRODUCT_ID = 'f1c7a2e0-1a2b-4c3d-8e4f-000000000020';
const SSD_PRODUCT_ID = 'f1c7a2e0-1a2b-4c3d-8e4f-000000000021';

const CATALOG_VERSION = '0123456789abcdef0123456789abcdef';
const PREVIOUS_CATALOG_VERSION = 'fedcba9876543210fedcba9876543210';
const ENGINE_VERSION = 'demo-2026-01-15';
const FICTIONAL_REQUEST_ID = 'req-fictional-example';
const IMAGE_CPU = 'https://example.invalid/images/fictional-cpu.png';
const IMAGE_GPU = 'https://example.invalid/images/fictional-gpu.png';
const META_USE_CASES = Object.freeze(['GAMING', 'WORKSTATION', 'OFFICE']);
const UNLISTED_USE_CASE = 'VIDEO_EDITING';

const CHEAPEST_BY_ROLE = Object.freeze({
  CPU: 1299,
  MOTHERBOARD: 649,
  RAM: 349,
  GPU: 2999,
  PSU: 549,
  CASE: 399,
  CPU_COOLER: 199,
  SSD_BOOT: 850,
});

function recommendationBody(overrides) {
  const base = {
    id: RECOMMENDATION_ID,
    budget_amount: 25000,
    currency: 'MAD',
    use_case: 'GAMING',
    generated_at: '2026-01-15T09:00:05.000Z',
    budget_floor: {
      cheapest_total: 7293,
      currency: 'MAD',
      budget_amount: 25000,
      within_budget: true,
      cheapest_by_role: Object.assign({}, CHEAPEST_BY_ROLE),
      missing_roles: [],
    },
    engine_version: ENGINE_VERSION,
    catalog_version: CATALOG_VERSION,
    reused: false,
    reason: null,
    disclaimer: DISCLAIMER,
    input_effects: [
      { input: 'use_case', effect: 'APPLIED', reason: 'USE_CASE_PROFILE' },
      { input: 'resolution', effect: 'APPLIED', reason: 'GPU_TARGET_SCALED' },
      { input: 'priority', effect: 'APPLIED', reason: 'STRATEGY_ORDER' },
    ],
    served_by: { engine_version: ENGINE_VERSION },
    builds: [
      {
        rank: 1,
        engine_version: ENGINE_VERSION,
        strategy_key: 'PERFORMANCE',
        total_price: 17792,
        build_score: 82.5,
        compatibility_status: 'PASS',
        explanation: 'Build 1: highest score among builds spending at least 85% of the budget.',
        swapped: null,
        price_status: 'indicative',
        components: [
          {
            role: 'CPU',
            product_id: CPU_PRODUCT_ID,
            name: 'Fictional Ryzen 7 Class CPU',
            slug: 'fictional-cpu-8-core',
            variant: null,
            price_used: 3299,
            offer_class: 'SEED_UNVERIFIED',
            store_offer_id: 'fictional-offer-cpu-1',
          },
          {
            role: 'GPU',
            product_id: GPU_PRODUCT_ID,
            name: 'Fictional RTX-Class 12GB GPU',
            slug: 'fictional-gpu-12gb',
            variant: 'FICT-GPU-12G',
            price_used: 8999,
            offer_class: 'SEED_UNVERIFIED',
            store_offer_id: 'fictional-offer-gpu-1',
          },
          {
            role: 'MOTHERBOARD',
            product_id: MOTHERBOARD_PRODUCT_ID,
            name: 'Fictional B650 Board',
            slug: 'fictional-board-b650',
            variant: null,
            price_used: 1449,
            offer_class: 'SEED_UNVERIFIED',
            store_offer_id: 'fictional-offer-mb-1',
          },
          {
            role: 'RAM',
            product_id: RAM_PRODUCT_ID,
            name: 'Fictional DDR5 32GB Kit',
            slug: 'fictional-ram-32gb',
            variant: null,
            price_used: 749,
            offer_class: 'SEED_UNVERIFIED',
            store_offer_id: 'fictional-offer-ram-1',
          },
          {
            role: 'SSD_BOOT',
            product_id: SSD_PRODUCT_ID,
            name: 'Fictional NVMe 1TB SSD',
            slug: 'fictional-ssd-1tb',
            variant: null,
            price_used: 1199,
            offer_class: 'SEED_UNVERIFIED',
            store_offer_id: 'fictional-offer-ssd-1',
          },
          {
            role: 'PSU',
            product_id: PSU_PRODUCT_ID,
            name: 'Fictional 750W PSU',
            slug: 'fictional-psu-750w',
            variant: null,
            price_used: 899,
            offer_class: 'SEED_UNVERIFIED',
            store_offer_id: 'fictional-offer-psu-1',
          },
          {
            role: 'CASE',
            product_id: CASE_PRODUCT_ID,
            name: 'Fictional Airflow Case',
            slug: 'fictional-case-airflow',
            variant: null,
            price_used: 649,
            offer_class: 'SEED_UNVERIFIED',
            store_offer_id: 'fictional-offer-case-1',
          },
          {
            role: 'CPU_COOLER',
            product_id: COOLER_PRODUCT_ID,
            name: 'Fictional Tower Cooler',
            slug: 'fictional-cooler-tower',
            variant: null,
            price_used: 549,
            offer_class: 'SEED_UNVERIFIED',
            store_offer_id: 'fictional-offer-cooler-1',
          },
        ],
        strategy_label: 'Haut de gamme',
      },
      {
        rank: 2,
        engine_version: ENGINE_VERSION,
        strategy_key: 'BALANCED',
        total_price: 12142,
        build_score: 76.8,
        compatibility_status: 'PASS',
        explanation: 'Build 2: highest score overall at a lower total price.',
        swapped: null,
        price_status: 'verified',
        components: [
          {
            role: 'CPU',
            product_id: ALT_CPU_PRODUCT_ID,
            name: 'Fictional Core 5 Class CPU',
            slug: 'fictional-cpu-6-core',
            variant: null,
            price_used: 2199,
            offer_class: 'VERIFIED',
            store_offer_id: 'fictional-offer-cpu-2',
          },
          {
            role: 'GPU',
            product_id: ALT_GPU_PRODUCT_ID,
            name: 'Fictional RTX-Class 8GB GPU',
            slug: 'fictional-gpu-8gb',
            variant: 'FICT-GPU-8G',
            price_used: 5999,
            offer_class: 'VERIFIED',
            store_offer_id: 'fictional-offer-gpu-2',
          },
          {
            role: 'MOTHERBOARD',
            product_id: MOTHERBOARD_PRODUCT_ID,
            name: 'Fictional B650 Board',
            slug: 'fictional-board-b650',
            variant: null,
            price_used: 999,
            offer_class: 'VERIFIED',
            store_offer_id: 'fictional-offer-mb-2',
          },
          {
            role: 'RAM',
            product_id: RAM_PRODUCT_ID,
            name: 'Fictional DDR5 32GB Kit',
            slug: 'fictional-ram-32gb',
            variant: null,
            price_used: 549,
            offer_class: 'VERIFIED',
            store_offer_id: 'fictional-offer-ram-2',
          },
          {
            role: 'SSD_BOOT',
            product_id: SSD_PRODUCT_ID,
            name: 'Fictional NVMe 1TB SSD',
            slug: 'fictional-ssd-1tb',
            variant: null,
            price_used: 799,
            offer_class: 'VERIFIED',
            store_offer_id: 'fictional-offer-ssd-2',
          },
          {
            role: 'PSU',
            product_id: PSU_PRODUCT_ID,
            name: 'Fictional 750W PSU',
            slug: 'fictional-psu-750w',
            variant: null,
            price_used: 699,
            offer_class: 'VERIFIED',
            store_offer_id: 'fictional-offer-psu-2',
          },
          {
            role: 'CASE',
            product_id: CASE_PRODUCT_ID,
            name: 'Fictional Airflow Case',
            slug: 'fictional-case-airflow',
            variant: null,
            price_used: 499,
            offer_class: 'VERIFIED',
            store_offer_id: 'fictional-offer-case-2',
          },
          {
            role: 'CPU_COOLER',
            product_id: COOLER_PRODUCT_ID,
            name: 'Fictional Tower Cooler',
            slug: 'fictional-cooler-tower',
            variant: null,
            price_used: 399,
            offer_class: 'VERIFIED',
            store_offer_id: 'fictional-offer-cooler-2',
          },
        ],
        strategy_label: 'Équilibrée',
      },
    ],
    not_included: NOT_INCLUDED.slice(),
  };
  return Object.assign(base, overrides || {});
}

const recommendationCreated = recommendationBody();
const recommendationReused = recommendationBody({ reused: true });
const recommendationGet = recommendationBody({
  builds: recommendationBody().builds.map((build) => {
    if (build.rank !== 2) return build;
    return Object.assign({}, build, {
      explanation: null,
      swapped: {
        role: 'CPU',
        committed_at: '2026-01-15T10:30:00.000Z',
        engine_version: ENGINE_VERSION,
      },
      price_status: 'indicative',
      components: build.components.map((component) => (
        component.role === 'CPU'
          ? Object.assign({}, component, { offer_class: 'SEED_UNVERIFIED' })
          : component
      )),
    });
  }),
});

const recommendationNoBuild = {
  id: RECOMMENDATION_ID_2,
  budget_amount: 3000,
  currency: 'MAD',
  use_case: 'GAMING',
  generated_at: '2026-01-15T09:10:00.000Z',
  budget_floor: {
    cheapest_total: 7293,
    currency: 'MAD',
    budget_amount: 3000,
    within_budget: false,
    cheapest_by_role: Object.assign({}, CHEAPEST_BY_ROLE),
    missing_roles: [],
  },
  engine_version: null,
  catalog_version: CATALOG_VERSION,
  reused: false,
  reason: null,
  disclaimer: DISCLAIMER,
  input_effects: [
    { input: 'use_case', effect: 'APPLIED', reason: 'USE_CASE_PROFILE' },
    { input: 'resolution', effect: 'NO_EFFECT', reason: 'NOT_PROVIDED' },
    { input: 'priority', effect: 'NO_EFFECT', reason: 'NOT_PROVIDED' },
  ],
  served_by: { engine_version: ENGINE_VERSION },
  builds: [],
  not_included: NOT_INCLUDED.slice(),
};

const catalogListPage = {
  products: [
    {
      id: CPU_PRODUCT_ID,
      slug: 'fictional-cpu-8-core',
      display_name: 'Fictional Ryzen 7 Class CPU',
      category: 'CPU',
      from_price: 3299,
      offer_class: 'SEED_UNVERIFIED',
      has_offer: true,
      variants: [],
      image_url: IMAGE_CPU,
    },
    {
      id: GPU_PRODUCT_ID,
      slug: 'fictional-gpu-12gb',
      display_name: 'Fictional RTX-Class 12GB GPU',
      category: 'GPU',
      from_price: 8999,
      offer_class: 'SEED_UNVERIFIED',
      has_offer: true,
      variants: [{ id: GPU_VARIANT_ID, sku: 'FICT-GPU-12G' }],
      image_url: IMAGE_GPU,
    },
  ],
  next_cursor: 'fictional-gpu-12gb',
};

const catalogListLastPage = {
  products: [
    {
      id: PSU_PRODUCT_ID,
      slug: 'fictional-psu-unpriced',
      display_name: 'Fictional Unpriced PSU',
      category: 'PSU',
      from_price: null,
      offer_class: null,
      has_offer: false,
      variants: [],
      image_url: null,
    },
  ],
  next_cursor: null,
};

const catalogDetail = {
  slug: 'fictional-cpu-8-core',
  display_name: 'Fictional Ryzen 7 Class CPU',
  category: 'CPU',
  specs: {
    socket_id: 'f1c7a2e0-1a2b-4c3d-8e4f-0000000000a1',
    cores: 8,
    threads: 16,
    base_clock_mhz: 3800,
    boost_clock_mhz: 5200,
    tdp_watts: 105,
    memory_channels: 2,
    integrated_gpu_present: true,
    integrated_gpu_model: 'Fictional Integrated Graphics',
  },
  offers: [
    {
      price: 3299,
      currency: 'MAD',
      offer_class: 'SEED_UNVERIFIED',
      store_name: 'Fictional Store A',
      product_url: 'https://example.invalid/stores/fictional-store-a/fictional-cpu-8-core',
      seller_name: 'Fictional Seller A',
    },
    {
      price: 3499,
      currency: 'MAD',
      offer_class: 'SEED_UNVERIFIED',
      store_name: 'Fictional Store B',
      product_url: 'https://example.invalid/stores/fictional-store-b/fictional-cpu-8-core',
      seller_name: 'Fictional Seller B',
    },
  ],
  price_status: 'indicative',
  disclaimer: DISCLAIMER,
  image_url: IMAGE_CPU,
};

const catalogDetailNoOffer = {
  slug: 'fictional-psu-unpriced',
  display_name: 'Fictional Unpriced PSU',
  category: 'PSU',
  specs: {
    rated_wattage: 650,
    efficiency_certification: 'Fictional 80 Plus Bronze',
    form_factor: 'ATX',
    modularity: 'SEMI_MODULAR',
  },
  offers: [],
  price_status: null,
  disclaimer: DISCLAIMER,
  image_url: null,
};

const priceHistoryTrend = {
  slug: 'fictional-cpu-8-core',
  currency: 'MAD',
  points: [
    {
      observed_at: '2026-01-08T10:00:00.000Z',
      price: 3499,
      offer_class: 'SEED_UNVERIFIED',
    },
    {
      observed_at: '2026-01-15T10:00:00.000Z',
      price: 3299,
      offer_class: 'SEED_UNVERIFIED',
    },
  ],
  observation_count: 2,
  latest_price: 3299,
  min_price: 3299,
  max_price: 3499,
  change_amount: -200,
  change_pct: -5.72,
  disclaimer: DISCLAIMER,
};

const priceHistorySingle = {
  slug: 'fictional-cpu-8-core',
  currency: 'MAD',
  points: [
    {
      observed_at: '2026-01-15T10:00:00.000Z',
      price: 3299,
      offer_class: 'SEED_UNVERIFIED',
    },
  ],
  observation_count: 1,
  latest_price: 3299,
  min_price: 3299,
  max_price: 3299,
  change_amount: null,
  change_pct: null,
  disclaimer: DISCLAIMER,
};

const priceHistoryEmpty = {
  slug: 'fictional-cpu-8-core',
  currency: 'MAD',
  points: [],
  observation_count: 0,
  latest_price: null,
  min_price: null,
  max_price: null,
  change_amount: null,
  change_pct: null,
  disclaimer: DISCLAIMER,
};

const healthOk = {
  status: 'ok',
  db: 'ok',
  engine_version: ENGINE_VERSION,
};

const healthDbDown = {
  status: 'ok',
  db: 'down',
  engine_version: ENGINE_VERSION,
};

const metaOptions = {
  use_cases: meta.useCaseOptions(META_USE_CASES).map((option) => Object.assign({}, option)),
  currencies: meta.CURRENCIES.map((option) => Object.assign({}, option)),
  resolutions: meta.RESOLUTIONS.map((option) => Object.assign({}, option)),
  priorities: meta.PRIORITIES.map((option) => Object.assign({}, option)),
  inputs_applied: ['use_case', 'resolution', 'priority'],
};

const presetsFresh = {
  catalog_version: CATALOG_VERSION,
  stale: false,
  generated_at: '2026-01-15T08:00:00.000Z',
  presets: [
    {
      budget_amount: 8000,
      recommendation_id: RECOMMENDATION_ID_2,
      build_score: 62.4,
      price_status: 'indicative',
    },
    {
      budget_amount: 12000,
      recommendation_id: RECOMMENDATION_ID,
      build_score: 71.2,
      price_status: 'verified',
    },
  ],
  budget_stops: [8000, 12000],
};

const presetsStale = {
  catalog_version: PREVIOUS_CATALOG_VERSION,
  stale: true,
  generated_at: '2026-01-10T08:00:00.000Z',
  presets: [
    {
      budget_amount: 10000,
      recommendation_id: RECOMMENDATION_ID_2,
      build_score: 65,
      price_status: 'indicative',
    },
  ],
  budget_stops: [10000],
};

const presetsEmpty = {
  catalog_version: CATALOG_VERSION,
  stale: false,
  generated_at: null,
  presets: [],
  budget_stops: [],
};

const swapPassPair = {
  check: 'cpu_motherboard',
  role: 'MOTHERBOARD',
  partner_role: 'CPU',
  status: 'PASS',
  reason: null,
  evidence: [
    {
      rule: 'cpu_motherboard_support_exact',
      source_table: 'cpu_motherboard_support',
      source_id: 'fictional-support-row-1',
      row_count: 1,
    },
  ],
};

const swapPreviewPass = {
  compatibility: {
    status: 'PASS',
    pairs: [swapPassPair],
    unknown_pairwise_count: 0,
  },
  price: {
    previous: 1999,
    next: 3200,
    delta: 1201,
    offer_class: 'SEED_UNVERIFIED',
    price_status: 'indicative',
  },
  budget: {
    budget_amount: 20000,
    total: 13201,
    delta: 1201,
    within_budget: true,
  },
  catalog_version: CATALOG_VERSION,
  engine_version: ENGINE_VERSION,
};

const swapPreviewUnknown = {
  compatibility: {
    status: 'UNKNOWN',
    pairs: [
      {
        check: 'cooler_tdp',
        role: 'CPU_COOLER',
        partner_role: 'CPU',
        status: 'UNKNOWN',
        reason: 'NO_EVIDENCE',
        evidence: [],
      },
    ],
    unknown_pairwise_count: 1,
  },
  price: swapPreviewPass.price,
  budget: swapPreviewPass.budget,
  catalog_version: CATALOG_VERSION,
  engine_version: ENGINE_VERSION,
};

const swapPreviewFailIncompatible = {
  compatibility: {
    status: 'FAIL',
    pairs: [
      swapPassPair,
      {
        check: 'platform_memory',
        role: 'RAM',
        partner_role: 'CPU',
        status: 'FAIL',
        reason: 'MEMORY_TYPE_MISMATCH',
        evidence: [
          {
            rule: 'motherboard_memory_type',
            source_table: 'motherboard_memory_support',
            row_count: 0,
          },
        ],
      },
    ],
    unknown_pairwise_count: 0,
  },
  price: swapPreviewPass.price,
  budget: swapPreviewPass.budget,
  catalog_version: CATALOG_VERSION,
  engine_version: ENGINE_VERSION,
};

const swapPreviewFailIneligible = {
  compatibility: {
    status: 'FAIL',
    pairs: [
      {
        check: 'eligibility',
        role: 'CPU',
        partner_role: null,
        status: 'FAIL',
        reason: 'NO_ELIGIBLE_OFFER',
        evidence: [],
      },
    ],
    unknown_pairwise_count: 0,
  },
  price: {
    previous: 1999,
    next: null,
    delta: null,
    offer_class: null,
    price_status: null,
  },
  budget: {
    budget_amount: 20000,
    total: null,
    delta: null,
    within_budget: null,
  },
  catalog_version: CATALOG_VERSION,
  engine_version: ENGINE_VERSION,
};

const swapCommitCreated = Object.assign({}, swapPreviewPass, {
  swapped: {
    role: 'CPU',
    committed_at: '2026-01-15T10:30:00.000Z',
    engine_version: ENGINE_VERSION,
  },
});

const errorValidationBudget = {
  error: 'VALIDATION_ERROR',
  message: 'Request validation failed',
  details: [{ field: 'budget_amount', message: 'must be > 0' }],
};

const errorValidationLimit = {
  error: 'VALIDATION_ERROR',
  message: 'Request validation failed',
  details: [{ field: 'limit', message: 'limit must be an integer between 1 and 100' }],
};

const errorValidationCurrency = {
  error: 'VALIDATION_ERROR',
  message: 'Request validation failed',
  details: [{ field: 'currency', message: 'currency must be one of: MAD' }],
};

const errorValidationUseCase = {
  error: 'VALIDATION_ERROR',
  message: 'Request validation failed',
  details: [{ field: 'use_case', message: 'use_case must be one of: ' + META_USE_CASES.join(', ') }],
};

const errorValidationRank = {
  error: 'VALIDATION_ERROR',
  message: 'Request validation failed',
  details: [{ field: 'rank', message: 'rank must be a positive integer' }],
};

const errorValidationRole = {
  error: 'VALIDATION_ERROR',
  message: 'Request validation failed',
  details: [{
    field: 'role',
    message: 'role must be one of: CPU, MOTHERBOARD, RAM, GPU, PSU, CASE, CPU_COOLER, SSD_BOOT',
  }],
};

const errorValidationCatalogRole = {
  error: 'VALIDATION_ERROR',
  message: 'Request validation failed',
  details: [{
    field: 'role',
    message: 'role must be one of: CPU, GPU, MOTHERBOARD, RAM, SSD_BOOT, SSD_SECONDARY, PSU, CASE, CPU_COOLER',
  }],
};

const errorValidationSlug = {
  error: 'VALIDATION_ERROR',
  message: 'Request validation failed',
  details: [{ field: 'slug', message: 'must NOT have more than 200 characters' }],
};

const errorValidationProductId = {
  error: 'VALIDATION_ERROR',
  message: 'Request validation failed',
  details: [{ field: 'product_id', message: 'product_id must be a uuid' }],
};

const errorValidationVariantOnlyGpu = {
  error: 'VALIDATION_ERROR',
  message: 'Request validation failed',
  details: [{
    field: 'product_variant_id',
    message: 'product_variant_id is only accepted for role GPU',
  }],
};

const createRecommendationBodyGaming = {
  budget_amount: 25000,
  currency: 'MAD',
  use_case: 'GAMING',
  resolution: '1440p',
  priority: 5,
};

const createRecommendationBodyMinimal = {
  budget_amount: 8000,
  currency: 'MAD',
  use_case: 'WORKSTATION',
};

const createRecommendationBodyNoBuild = {
  budget_amount: 3000,
  currency: 'MAD',
  use_case: 'GAMING',
};

const swapCommitBodyCpu = {
  role: 'CPU',
  product_id: ALT_CPU_PRODUCT_ID,
};

const swapCommitBodyGpu = {
  role: 'GPU',
  product_id: ALT_GPU_PRODUCT_ID,
  product_variant_id: ALT_GPU_VARIANT_ID,
};

const errorValidationGpuVariant = {
  error: 'VALIDATION_ERROR',
  message: 'Request validation failed',
  details: [{
    field: 'product_variant_id',
    message: 'a GPU swap must name product_variant_id: GPU candidates are variant-keyed',
  }],
};

const errorNotFoundProduct = {
  error: 'NOT_FOUND',
  message: 'No product with that slug',
};

const errorNotFoundRecommendation = {
  error: 'NOT_FOUND',
  message: 'No recommendation with that id',
};

const errorNotFoundBuild = {
  error: 'NOT_FOUND',
  message: 'No build at that rank for this recommendation',
};

const errorBuildNotEvaluable = {
  error: 'BUILD_NOT_EVALUABLE',
  message: 'This build can no longer be evaluated: the persisted GPU pick is not a candidate in the live catalog',
};

const errorMalformedBody = {
  error: 'MALFORMED_BODY',
  message: 'Request body is not valid JSON',
};

const errorUnsupportedMediaType = {
  error: 'UNSUPPORTED_MEDIA_TYPE',
  message: 'Content-Type must be application/json',
};

const errorPayloadTooLarge = {
  error: 'PAYLOAD_TOO_LARGE',
  message: 'Request body exceeds the maximum allowed size',
};

const errorRateLimited = {
  error: 'RATE_LIMITED',
  message: 'Too many requests',
  request_id: FICTIONAL_REQUEST_ID,
};

const errorInternal = {
  error: 'INTERNAL_ERROR',
  message: 'Internal server error',
  request_id: FICTIONAL_REQUEST_ID,
};

const errorScoringUnavailable = {
  error: 'SCORING_MODEL_UNAVAILABLE',
  message: 'No active scoring model is configured',
};

const errorCatalogVersionUnavailable = {
  error: 'CATALOG_VERSION_UNAVAILABLE',
  message: 'The catalog version could not be computed, so no preset can be selected',
};

const errorAlreadyCommitted = {
  error: 'SWAP_ALREADY_COMMITTED',
  message: 'This build already carries a swap; a build holds one committed replacement (Decision 56 item 6)',
};

const errorRoleAbsent = {
  error: 'SWAP_ROLE_ABSENT',
  message: 'This build has no GPU to replace',
};

const errorNotCommutableFit = {
  error: 'SWAP_NOT_COMMITTABLE',
  message: 'The replacement cannot be committed: MEMORY_TYPE_MISMATCH',
};

const errorNotCommutableIneligible = {
  error: 'SWAP_NOT_COMMITTABLE',
  message: 'The replacement cannot be committed: NO_ELIGIBLE_OFFER',
};

const openApiDocumentSample = {
  openapi: '3.0.3',
  info: {
    title: 'morocco-pc API',
    version: '1.13.0',
  },
  paths: {},
};

module.exports = {
  RECOMMENDATION_ID,
  RECOMMENDATION_ID_2,
  CPU_PRODUCT_ID,
  ALT_CPU_PRODUCT_ID,
  MOTHERBOARD_PRODUCT_ID,
  RAM_PRODUCT_ID,
  GPU_PRODUCT_ID,
  GPU_VARIANT_ID,
  ALT_GPU_PRODUCT_ID,
  ALT_GPU_VARIANT_ID,
  PSU_PRODUCT_ID,
  CASE_PRODUCT_ID,
  COOLER_PRODUCT_ID,
  SSD_PRODUCT_ID,
  CATALOG_VERSION,
  PREVIOUS_CATALOG_VERSION,
  ENGINE_VERSION,
  FICTIONAL_REQUEST_ID,
  META_USE_CASES,
  UNLISTED_USE_CASE,
  CACHE_CONTROL,
  CACHE_CONTROL_STALE,
  recommendationCreated,
  recommendationReused,
  recommendationGet,
  recommendationNoBuild,
  catalogListPage,
  catalogListLastPage,
  catalogDetail,
  catalogDetailNoOffer,
  priceHistoryTrend,
  priceHistorySingle,
  priceHistoryEmpty,
  healthOk,
  healthDbDown,
  metaOptions,
  presetsFresh,
  presetsStale,
  presetsEmpty,
  swapPreviewPass,
  swapPreviewUnknown,
  swapPreviewFailIncompatible,
  swapPreviewFailIneligible,
  swapCommitCreated,
  errorValidationBudget,
  errorValidationLimit,
  errorValidationCurrency,
  errorValidationUseCase,
  errorValidationRank,
  errorValidationRole,
  errorValidationCatalogRole,
  errorValidationSlug,
  errorValidationProductId,
  errorValidationVariantOnlyGpu,
  errorValidationGpuVariant,
  createRecommendationBodyGaming,
  createRecommendationBodyMinimal,
  createRecommendationBodyNoBuild,
  swapCommitBodyCpu,
  swapCommitBodyGpu,
  errorNotFoundProduct,
  errorNotFoundRecommendation,
  errorNotFoundBuild,
  errorBuildNotEvaluable,
  errorMalformedBody,
  errorUnsupportedMediaType,
  errorPayloadTooLarge,
  errorRateLimited,
  errorInternal,
  errorScoringUnavailable,
  errorCatalogVersionUnavailable,
  errorAlreadyCommitted,
  errorRoleAbsent,
  errorNotCommutableFit,
  errorNotCommutableIneligible,
  openApiDocumentSample,
};
