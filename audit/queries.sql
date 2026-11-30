-- audit/queries.sql
--
-- Every SQL statement this audit used, in the order the report cites it.
-- READ-ONLY: run inside `BEGIN TRANSACTION READ ONLY;` ... `ROLLBACK;`.
-- Nothing here writes. `node --env-file=.env audit/scripts/*.js` runs the same
-- statements through the repo's own `pg` client; this file is the human-readable
-- copy so each number can be re-derived without reading the scripts.

BEGIN TRANSACTION READ ONLY;

-- ---------------------------------------------------------------- catalog ----
-- The derived category (mirrors apps/api/src/repository.js:543-565). `product`
-- has no category column; a product with no spec row is not a catalog product.
WITH cat AS (
  SELECT p.id, p.name, p.lifecycle_status,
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
           ELSE NULL END AS category
  FROM product p
)
SELECT category, count(*) FROM cat GROUP BY 1 ORDER BY 1;

-- Row counts per layer (report Phase 1 / Phase 2).
SELECT
  (SELECT count(*) FROM product) AS products,
  (SELECT count(*) FROM product_variant) AS variants,
  (SELECT count(*) FROM product_family) AS families,
  (SELECT count(*) FROM component_assessment) AS assessments,
  (SELECT count(*) FROM store_offer) AS offers,
  (SELECT count(*) FROM store) AS stores,
  (SELECT count(*) FROM price_history) AS price_history,
  (SELECT count(*) FROM recommendation_query) AS queries,
  (SELECT count(*) FROM recommendation_result) AS results,
  (SELECT count(*) FROM recommendation_preset) AS presets;

-- The ACTIVE scoring model the API serves (repository.js picks the newest row).
SELECT name, version, is_active, configuration
FROM scoring_model ORDER BY created_at DESC, version DESC LIMIT 1;

-- ---------------------------------------------------------------- offers -----
SELECT count(*) AS offers,
       count(*) FILTER (WHERE ingestion_record_id IS NULL) AS seed_unverified,
       count(*) FILTER (WHERE product_url IS NULL) AS no_product_url,
       count(*) FILTER (WHERE seller_name IS NULL) AS no_seller,
       min(price), max(price),
       min(last_checked_at), max(last_checked_at)
FROM store_offer;

SELECT availability::text, count(*) FROM store_offer GROUP BY 1;
SELECT currency, count(*) FROM store_offer GROUP BY 1;

-- Offer coverage per derived category (100 % here: 1 offer per product).
WITH cat AS ( /* same CASE as above */ SELECT p.id,
  CASE WHEN EXISTS (SELECT 1 FROM gpu_board_spec g JOIN product_variant v ON v.id = g.product_variant_id
                    WHERE v.product_id = p.id) THEN 'GPU' ELSE 'other' END AS category
  FROM product p )
SELECT category, count(*) FROM cat GROUP BY 1;

-- ----------------------------------------------------------- assessments -----
SELECT assessment_type::text, count(*) AS rows,
       count(DISTINCT product_id) AS products,
       min(score), round(avg(score)::numeric,1), max(score),
       count(*) FILTER (WHERE score IS NULL) AS null_scores
FROM component_assessment GROUP BY 1 ORDER BY rows DESC;

SELECT rating::text, count(*) FROM component_assessment GROUP BY 1 ORDER BY 2 DESC;
SELECT confidence::text, count(*) FROM component_assessment GROUP BY 1 ORDER BY 2 DESC;

-- -------------------------------------------------------- compatibility ------
-- The NULL-status finding: three rule families carry NO status on any row.
SELECT 'platform_memory_support' AS rule, support_status::text, count(*) FROM platform_memory_support GROUP BY 2
UNION ALL SELECT 'case_motherboard_form_factor', support_status::text, count(*) FROM case_motherboard_form_factor GROUP BY 2
UNION ALL SELECT 'case_radiator_support', support_status::text, count(*) FROM case_radiator_support GROUP BY 2
UNION ALL SELECT 'cpu_motherboard_support', support_status::text, count(*) FROM cpu_motherboard_support GROUP BY 2
UNION ALL SELECT 'cooler_socket_support', support_status::text, count(*) FROM cooler_socket_support GROUP BY 2
UNION ALL SELECT 'motherboard_memory_support', support_status::text, count(*) FROM motherboard_memory_support GROUP BY 2;

-- NULL spec operands that force UNKNOWN verdicts (R-10).
SELECT count(*) AS gpu_variants,
       count(*) FILTER (WHERE width_slots IS NULL) AS null_width_slots,
       count(*) FILTER (WHERE height_mm IS NULL) AS null_height_mm
FROM gpu_board_spec;

SELECT count(*) FILTER (WHERE connector_pcie_8pin IS NULL) AS psu_null_8pin,
       count(*) FILTER (WHERE connector_12vhpwr IS NULL) AS psu_null_12vhpwr
FROM psu_spec;

SELECT count(*) FILTER (WHERE max_tdp_watts IS NULL) AS cooler_null_tdp FROM cooler_spec;

-- ------------------------------------------------------------ data quality ---
SELECT count(*) FILTER (WHERE ean_gtin IS NULL) AS no_gtin,
       count(*) FILTER (WHERE image_url IS NULL) AS no_image,
       count(*) FILTER (WHERE name LIKE 'Seed %') AS seed_named
FROM product;

-- ---------------------------------------------------------------- presets ----
-- EMPTY on the shared dev database; the EU database carries the 52-row shelf.
SELECT use_case::text, currency, count(*), min(budget_amount), max(budget_amount)
FROM recommendation_preset GROUP BY 1,2 ORDER BY 1;

ROLLBACK;
