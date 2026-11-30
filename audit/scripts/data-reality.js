'use strict';

/**
 * audit/scripts/data-reality.js - READ-ONLY Phase 2 data audit.
 *
 * Every statement runs inside ONE `BEGIN TRANSACTION READ ONLY` and the script
 * ends with ROLLBACK. Output is JSON (stdout, or --out=<path>).
 *
 * Schema facts this script relies on (verified against the live catalog):
 *   - `product` has NO category column; the category is DERIVED from spec-table
 *     presence, exactly as apps/api/src/repository.js does it (the same CASE).
 *   - the brand table is `manufacturer` (there is no `brand` table).
 *   - assessments are one row per (product, assessment_type), not per dimension
 *     column: VALUE / QUALITY / PERFORMANCE / THERMALS / EFFICIENCY /
 *     UPGRADEABILITY.
 *   - `store_offer` prices are `price` + `currency`; freshness is
 *     `last_checked_at`; provenance is `ingestion_record_id`.
 *
 * Usage:
 *   node --env-file=.env audit/scripts/data-reality.js --out=audit/data_reality.json
 */

const path = require('path');
const fs = require('fs');
const { Client } = require('pg');

const ROOT = path.join(__dirname, '..', '..');
const ARGS = process.argv.slice(2);
const optValue = (name) => {
  const hit = ARGS.find((a) => a.startsWith('--' + name + '='));
  return hit === undefined ? null : hit.slice(name.length + 3);
};

// The catalog's derived category (apps/api/src/repository.js:543-565), reduced
// to a CTE so every aggregate below can group by it.
const CATALOG_CTE = `
  WITH cat AS (
    SELECT p.id, p.name, p.display_name, p.slug, p.lifecycle_status,
           p.manufacturer_id, p.ean_gtin,
           CASE
             WHEN EXISTS (SELECT 1 FROM cpu_spec s WHERE s.product_id = p.id) THEN 'CPU'
             WHEN EXISTS (SELECT 1 FROM motherboard_spec s WHERE s.product_id = p.id) THEN 'MOTHERBOARD'
             WHEN EXISTS (SELECT 1 FROM ram_spec s WHERE s.product_id = p.id) THEN 'MEMORY'
             WHEN EXISTS (SELECT 1 FROM gpu_board_spec s JOIN product_variant v ON v.id = s.product_variant_id
                          WHERE v.product_id = p.id) THEN 'GPU'
             WHEN EXISTS (SELECT 1 FROM ssd_spec s WHERE s.product_id = p.id) THEN 'STORAGE'
             WHEN EXISTS (SELECT 1 FROM psu_spec s WHERE s.product_id = p.id) THEN 'PSU'
             WHEN EXISTS (SELECT 1 FROM case_spec s WHERE s.product_id = p.id) THEN 'CASE'
             WHEN EXISTS (SELECT 1 FROM cooler_spec s WHERE s.product_id = p.id) THEN 'COOLER'
             ELSE NULL
           END AS category
    FROM product p
  )
`;

async function main() {
  const client = new Client({
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: false },
  });
  await client.connect();
  await client.query('BEGIN TRANSACTION READ ONLY');
  const q = async (sql, params) => (await client.query(sql, params)).rows;
  const out = {};

  out.totals = (await q(`
    SELECT
      (SELECT count(*)::int FROM product) AS products,
      (SELECT count(*)::int FROM product WHERE lifecycle_status = 'ACTIVE') AS products_active,
      (SELECT count(*)::int FROM product_variant) AS variants,
      (SELECT count(*)::int FROM product_family) AS families,
      (SELECT count(*)::int FROM manufacturer) AS manufacturers,
      (SELECT count(*)::int FROM component_assessment) AS assessments,
      (SELECT count(*)::int FROM store_offer) AS offers,
      (SELECT count(*)::int FROM store) AS stores,
      (SELECT count(*)::int FROM benchmark) AS benchmarks,
      (SELECT count(*)::int FROM benchmark_result) AS benchmark_results,
      (SELECT count(*)::int FROM recommendation_query) AS queries,
      (SELECT count(*)::int FROM recommendation_result) AS results,
      (SELECT count(*)::int FROM build_candidate) AS candidates,
      (SELECT count(*)::int FROM recommendation_preset) AS presets,
      (SELECT count(*)::int FROM price_history) AS price_history
  `))[0];

  out.tables = (await q(`
    SELECT table_name FROM information_schema.tables
    WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name
  `)).map((r) => r.table_name);

  // --- catalog coverage (derived category) ------------------------------
  out.by_category = await q(CATALOG_CTE + `
    SELECT category, count(*)::int AS products,
           count(*) FILTER (WHERE lifecycle_status = 'ACTIVE')::int AS active
    FROM cat GROUP BY category ORDER BY category NULLS LAST
  `);

  out.products_without_category = (await q(CATALOG_CTE + `
    SELECT count(*)::int AS n FROM cat WHERE category IS NULL
  `))[0].n;

  out.by_manufacturer = await q(`
    SELECT m.name AS manufacturer, count(*)::int AS products
    FROM product p JOIN manufacturer m ON m.id = p.manufacturer_id
    GROUP BY m.name ORDER BY products DESC, m.name
  `);

  out.by_category_manufacturer = await q(CATALOG_CTE + `
    SELECT c.category, m.name AS manufacturer, count(*)::int AS products
    FROM cat c LEFT JOIN manufacturer m ON m.id = c.manufacturer_id
    GROUP BY c.category, m.name ORDER BY c.category, products DESC
  `);

  out.variants_per_gpu = await q(`
    SELECT p.name, count(v.id)::int AS variants
    FROM product p JOIN product_variant v ON v.product_id = p.id
    GROUP BY p.id, p.name ORDER BY variants DESC, p.name
  `);

  // --- offers -----------------------------------------------------------
  out.offer_columns = await q(`
    SELECT column_name, data_type FROM information_schema.columns
    WHERE table_name = 'store_offer' ORDER BY ordinal_position
  `);

  out.offer_shape = (await q(`
    SELECT count(*)::int AS total,
           count(*) FILTER (WHERE ingestion_record_id IS NULL)::int AS seed_unverified,
           count(*) FILTER (WHERE ingestion_record_id IS NOT NULL)::int AS verified,
           count(DISTINCT store_id)::int AS stores,
           count(*) FILTER (WHERE product_url IS NULL)::int AS missing_product_url,
           count(*) FILTER (WHERE seller_name IS NULL)::int AS missing_seller,
           count(*) FILTER (WHERE product_variant_id IS NOT NULL)::int AS variant_keyed,
           min(price)::float AS min_price, max(price)::float AS max_price,
           min(last_checked_at) AS oldest_check, max(last_checked_at) AS newest_check,
           count(*) FILTER (WHERE last_checked_at >= now() - interval '30 days')::int AS fresh_30d,
           count(*) FILTER (WHERE last_checked_at < now() - interval '30 days')::int AS stale_30d,
           count(*) FILTER (WHERE last_checked_at < now() - interval '180 days')::int AS stale_180d
    FROM store_offer
  `))[0];

  out.offer_availability = await q(`
    SELECT availability::text AS availability, count(*)::int AS n
    FROM store_offer GROUP BY 1 ORDER BY n DESC
  `);

  out.offer_age_histogram = await q(`
    SELECT CASE
             WHEN now() - last_checked_at <= interval '7 days' THEN '0-7d'
             WHEN now() - last_checked_at <= interval '30 days' THEN '8-30d'
             WHEN now() - last_checked_at <= interval '90 days' THEN '31-90d'
             WHEN now() - last_checked_at <= interval '180 days' THEN '91-180d'
             ELSE '>180d' END AS band,
           count(*)::int AS n
    FROM store_offer GROUP BY 1 ORDER BY 1
  `);

  out.offer_coverage_by_category = await q(CATALOG_CTE + `
    SELECT c.category,
           count(*)::int AS products,
           count(*) FILTER (WHERE EXISTS (
             SELECT 1 FROM store_offer o WHERE o.product_id = c.id
               AND o.availability <> 'OUT_OF_STOCK'
           ))::int AS with_purchasable_offer,
           count(*) FILTER (WHERE EXISTS (
             SELECT 1 FROM store_offer o WHERE o.product_id = c.id
           ))::int AS with_any_offer
    FROM cat c GROUP BY c.category ORDER BY c.category
  `);

  out.offers_per_product = await q(`
    SELECT offers_per_product, count(*)::int AS products FROM (
      SELECT p.id, count(o.id)::int AS offers_per_product
      FROM product p LEFT JOIN store_offer o ON o.product_id = p.id
      GROUP BY p.id
    ) t GROUP BY 1 ORDER BY 1
  `);

  out.stores = await q(`
    SELECT s.name, s.website_url, s.country_code, s.currency_code, s.is_active,
           count(o.id)::int AS offers
    FROM store s LEFT JOIN store_offer o ON o.store_id = s.id
    GROUP BY s.id, s.name, s.website_url, s.country_code, s.currency_code, s.is_active
    ORDER BY offers DESC
  `);

  out.currency = await q(`SELECT currency, count(*)::int AS n FROM store_offer GROUP BY 1 ORDER BY n DESC`);

  out.price_outliers = await q(CATALOG_CTE + `
    SELECT c.category, count(o.id)::int AS offers,
           min(o.price)::float AS min_price,
           percentile_cont(0.5) WITHIN GROUP (ORDER BY o.price)::float AS median_price,
           max(o.price)::float AS max_price
    FROM store_offer o JOIN cat c ON c.id = o.product_id
    WHERE o.availability <> 'OUT_OF_STOCK'
    GROUP BY c.category ORDER BY c.category
  `);

  // --- assessments ------------------------------------------------------
  out.assessment_coverage = (await q(`
    SELECT count(*)::int AS rows,
           count(DISTINCT product_id)::int AS products_covered,
           (SELECT count(*)::int FROM product) AS products_total
    FROM component_assessment
  `))[0];

  out.assessment_by_type = await q(`
    SELECT assessment_type::text AS assessment_type, count(*)::int AS rows,
           count(DISTINCT product_id)::int AS products,
           min(score)::float AS min_score,
           round(avg(score)::numeric, 1)::float AS avg_score,
           max(score)::float AS max_score,
           count(*) FILTER (WHERE score IS NULL)::int AS null_scores
    FROM component_assessment GROUP BY 1 ORDER BY rows DESC
  `);

  out.assessment_rating = await q(`
    SELECT rating::text AS rating, count(*)::int AS n
    FROM component_assessment GROUP BY 1 ORDER BY n DESC
  `);

  out.assessment_confidence = await q(`
    SELECT confidence::text AS confidence, count(*)::int AS n
    FROM component_assessment GROUP BY 1 ORDER BY n DESC
  `);

  out.assessment_unrated = await q(CATALOG_CTE + `
    SELECT c.category,
           count(DISTINCT c.id)::int AS products,
           count(DISTINCT c.id) FILTER (WHERE NOT EXISTS (
             SELECT 1 FROM component_assessment a WHERE a.product_id = c.id
           ))::int AS products_without_any_assessment
    FROM cat c GROUP BY c.category ORDER BY c.category
  `);

  // --- compatibility ----------------------------------------------------
  out.compat_tables = (await q(`
    SELECT table_name FROM information_schema.tables
    WHERE table_schema = 'public' AND (
      table_name LIKE '%_support' OR table_name LIKE '%form_factor%'
      OR table_name LIKE 'case_radiator%' OR table_name = 'gpu_board_spec')
    ORDER BY 1
  `)).map((r) => r.table_name);

  // `support_status` is the `compatibility_status` enum (PASS|FAIL|UNKNOWN|
  // CONDITIONAL), not ACTIVE/INACTIVE - a row's mere existence is a rule.
  out.compat_rule_rows = await q(`
    SELECT 'cpu_motherboard_support' AS rule, count(*)::int AS rows,
           count(*) FILTER (WHERE support_status = 'PASS')::int AS pass,
           count(*) FILTER (WHERE support_status = 'UNKNOWN')::int AS unknown,
           count(*) FILTER (WHERE support_status = 'FAIL')::int AS fail,
           count(*) FILTER (WHERE support_status = 'CONDITIONAL')::int AS conditional
    FROM cpu_motherboard_support
    UNION ALL SELECT 'motherboard_memory_support', count(*),
           count(*) FILTER (WHERE support_status = 'PASS'),
           count(*) FILTER (WHERE support_status = 'UNKNOWN'),
           count(*) FILTER (WHERE support_status = 'FAIL'),
           count(*) FILTER (WHERE support_status = 'CONDITIONAL')
    FROM motherboard_memory_support
    UNION ALL SELECT 'cooler_socket_support', count(*),
           count(*) FILTER (WHERE support_status = 'PASS'),
           count(*) FILTER (WHERE support_status = 'UNKNOWN'),
           count(*) FILTER (WHERE support_status = 'FAIL'),
           count(*) FILTER (WHERE support_status = 'CONDITIONAL')
    FROM cooler_socket_support
    UNION ALL SELECT 'platform_memory_support', count(*),
           count(*) FILTER (WHERE support_status = 'PASS'),
           count(*) FILTER (WHERE support_status = 'UNKNOWN'),
           count(*) FILTER (WHERE support_status = 'FAIL'),
           count(*) FILTER (WHERE support_status = 'CONDITIONAL')
    FROM platform_memory_support
    UNION ALL SELECT 'case_motherboard_form_factor', count(*),
           count(*) FILTER (WHERE support_status = 'PASS'),
           count(*) FILTER (WHERE support_status = 'UNKNOWN'),
           count(*) FILTER (WHERE support_status = 'FAIL'),
           count(*) FILTER (WHERE support_status = 'CONDITIONAL')
    FROM case_motherboard_form_factor
    UNION ALL SELECT 'case_radiator_support', count(*),
           count(*) FILTER (WHERE support_status = 'PASS'),
           count(*) FILTER (WHERE support_status = 'UNKNOWN'),
           count(*) FILTER (WHERE support_status = 'FAIL'),
           count(*) FILTER (WHERE support_status = 'CONDITIONAL')
    FROM case_radiator_support
  `);

  // R-10's NULL operands: these are the columns whose absence forces UNKNOWN.
  out.gpu_variant_null_specs = (await q(`
    SELECT count(*)::int AS variants,
           count(*) FILTER (WHERE length_mm IS NULL)::int AS null_length_mm,
           count(*) FILTER (WHERE width_slots IS NULL)::int AS null_width_slots,
           count(*) FILTER (WHERE height_mm IS NULL)::int AS null_height_mm,
           count(*) FILTER (WHERE required_power_connectors IS NULL)::int AS null_connectors,
           count(*) FILTER (WHERE recommended_psu_watts IS NULL)::int AS null_psu_watts
    FROM gpu_board_spec
  `))[0];

  out.null_operand_specs = await q(`
    SELECT 'psu_spec' AS table_name, count(*)::int AS rows,
           count(*) FILTER (WHERE connector_pcie_8pin IS NULL)::int AS null_pcie_8pin,
           count(*) FILTER (WHERE connector_12vhpwr IS NULL)::int AS null_12vhpwr,
           count(*) FILTER (WHERE rated_wattage IS NULL)::int AS null_wattage
    FROM psu_spec
    UNION ALL SELECT 'cooler_spec', count(*), 0, 0,
           count(*) FILTER (WHERE max_tdp_watts IS NULL)
    FROM cooler_spec
  `);

  // --- data quality -----------------------------------------------------
  out.orphans = (await q(`
    SELECT
      (SELECT count(*)::int FROM store_offer o LEFT JOIN product p ON p.id = o.product_id WHERE p.id IS NULL) AS offers_without_product,
      (SELECT count(*)::int FROM store_offer o LEFT JOIN store s ON s.id = o.store_id WHERE s.id IS NULL) AS offers_without_store,
      (SELECT count(*)::int FROM product_variant v LEFT JOIN product p ON p.id = v.product_id WHERE p.id IS NULL) AS variants_without_product,
      (SELECT count(*)::int FROM component_assessment a LEFT JOIN product p ON p.id = a.product_id WHERE p.id IS NULL) AS assessments_without_product
  `))[0];

  out.duplicates = (await q(`
    SELECT
      (SELECT count(*)::int FROM (SELECT slug FROM product WHERE slug IS NOT NULL GROUP BY slug HAVING count(*) > 1) t) AS dup_slugs,
      (SELECT count(*)::int FROM (SELECT sku FROM product_variant GROUP BY sku HAVING count(*) > 1) t) AS dup_variant_skus,
      (SELECT count(*)::int FROM (SELECT lower(name), manufacturer_id FROM product GROUP BY 1,2 HAVING count(*) > 1) t) AS dup_product_names
  `))[0];

  out.identity = (await q(`
    SELECT count(*)::int AS products,
           count(*) FILTER (WHERE slug IS NULL)::int AS null_slug,
           count(*) FILTER (WHERE display_name IS NULL)::int AS null_display_name,
           count(*) FILTER (WHERE ean_gtin IS NULL)::int AS null_gtin,
           count(*) FILTER (WHERE image_url IS NULL)::int AS null_image,
           count(*) FILTER (WHERE name LIKE 'Seed %')::int AS seed_prefixed
    FROM product
  `))[0];

  out.presets = await q(`
    SELECT use_case::text AS use_case, currency, count(*)::int AS n,
           min(budget_amount)::float AS min_budget, max(budget_amount)::float AS max_budget,
           max(generated_at) AS newest
    FROM recommendation_preset GROUP BY 1,2 ORDER BY 1
  `).catch(() => []);

  const outPath = optValue('out');
  const text = JSON.stringify(out, null, 2);
  if (outPath) {
    fs.writeFileSync(path.join(ROOT, outPath), text);
    console.log('wrote ' + outPath);
  } else {
    console.log(text);
  }

  await client.query('ROLLBACK');
  await client.end();
}

main().catch((err) => {
  console.error('ERROR ' + (err && err.stack ? err.stack : err));
  process.exit(1);
});
