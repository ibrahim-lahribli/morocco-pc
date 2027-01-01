-- ============================================================================
-- Seed 032: scoring model "launch-v2" 2.7.0 - per-use spending rules
-- ============================================================================
--
-- WHY THIS FILE EXISTS
--
-- Decision 69: a new scoring model adds per-use-case role shares and the
-- component spending caps/penalties for PSU, cooler and SSD_BOOT. Every earlier
-- version has no `spending_rules` key and keeps the legacy build-score
-- arithmetic byte-for-byte.
--
-- WHAT IT ADDS
--
-- `launch-v2` 2.7.0 = `launch-v2` 2.6.0's configuration with exactly ONE
-- top-level key appended: `spending_rules`.
--
-- Role shares (canonical roles; OFFICE GPU share is 0):
--   GAMING      CPU .18 GPU .42 MOTHERBOARD .10 RAM .07 SSD_BOOT .08 PSU .05 CASE .06 CPU_COOLER .04
--   WORKSTATION CPU .32 GPU .28 MOTHERBOARD .20 RAM .07 SSD_BOOT .06 PSU .03 CASE .02 CPU_COOLER .02
--   OFFICE      CPU .35 GPU  0  MOTHERBOARD .25 RAM .12 SSD_BOOT .15 PSU .05 CASE .05 CPU_COOLER .03
--
-- Rules:
--   PSU    need = GPU recommended watts, or max(400, CPU TDP + 200) without a GPU.
--          below need: cap 30; adequate: cap 60, -10 above 1.5x need, another
--          -10 above 2x need; unknown: cap 60.
--   cooler adequate = max_tdp_watts >= CPU TDP. Below: cap 30; adequate: cap 60,
--          then -20 for LIQUID on a CPU <= 65 W; unknown: cap 60.
--   SSD    adequate = capacity >= 500 GB (GAMING/WORKSTATION) or 250 GB (OFFICE).
--          Below: cap 30; adequate: cap 50; unknown: cap 50.
--
-- ACTIVATION
--
-- Inserted is_active = true beside the rows already active, because a pin is a
-- SELECTOR, not an activation (Decision 39). The repo pin stays
-- launch-v2@2.5.0; no seed is applied by this change.
--
-- SCOPE AND SAFETY
--
-- * DML only; no schema change, no migration.
-- * Idempotent: the NOT EXISTS guard makes a second apply a no-op. The file
--   does NOT open its own transaction, so it can be rehearsal-wrapped.
-- * PREREQUISITE: launch-v2 2.6.0 must exist, else the INSERT selects no row
--   and writes nothing (fail-quiet).
-- ============================================================================

INSERT INTO scoring_model (name, version, description, configuration, is_active)
SELECT
    'launch-v2',
    '2.7.0',
    'Decision 69: launch-v2@2.6.0 plus per-use-case role shares and PSU/cooler/SSD_BOOT spending caps and penalties.',
    base.configuration || jsonb_build_object(
        'spending_rules',
        jsonb_build_object(
            'use_cases', jsonb_build_object(
                'GAMING', jsonb_build_object(
                    'role_shares', jsonb_build_object(
                        'CPU', 0.18, 'GPU', 0.42, 'MOTHERBOARD', 0.10, 'RAM', 0.07,
                        'SSD_BOOT', 0.08, 'PSU', 0.05, 'CASE', 0.06, 'CPU_COOLER', 0.04
                    ),
                    'ssd_min_capacity_gb', 500
                ),
                'WORKSTATION', jsonb_build_object(
                    'role_shares', jsonb_build_object(
                        'CPU', 0.32, 'GPU', 0.28, 'MOTHERBOARD', 0.20, 'RAM', 0.07,
                        'SSD_BOOT', 0.06, 'PSU', 0.03, 'CASE', 0.02, 'CPU_COOLER', 0.02
                    ),
                    'ssd_min_capacity_gb', 500
                ),
                'OFFICE', jsonb_build_object(
                    'role_shares', jsonb_build_object(
                        'CPU', 0.35, 'GPU', 0.0, 'MOTHERBOARD', 0.25, 'RAM', 0.12,
                        'SSD_BOOT', 0.15, 'PSU', 0.05, 'CASE', 0.05, 'CPU_COOLER', 0.03
                    ),
                    'ssd_min_capacity_gb', 250
                )
            ),
            'psu', jsonb_build_object(
                'without_gpu_min_watts', 400,
                'cpu_tdp_headroom_watts', 200,
                'adequate_cap', 60,
                'below_need_cap', 30,
                'over_1_5x_penalty', 10,
                'over_2x_penalty', 10
            ),
            'cooler', jsonb_build_object(
                'adequate_cap', 60,
                'below_adequate_cap', 30,
                'liquid_max_cpu_tdp_watts', 65,
                'liquid_penalty', 20
            ),
            'ssd', jsonb_build_object(
                'adequate_cap', 50,
                'below_minimum_cap', 30
            )
        )
    ),
    true
FROM scoring_model AS base
WHERE base.name = 'launch-v2'
  AND base.version = '2.6.0'
  AND NOT EXISTS (
      SELECT 1 FROM scoring_model WHERE name = 'launch-v2' AND version = '2.7.0'
  );

-- ---------------------------------------------------------------------------
-- Post-apply verification (read-only)
-- ---------------------------------------------------------------------------
-- SELECT name, version, is_active,
--        configuration ? 'spending_rules' AS has_spending_rules
--   FROM scoring_model
--  WHERE name = 'launch-v2' AND version IN ('2.6.0', '2.7.0')
--  ORDER BY version;
--
-- Expected: 2.6.0 has no spending_rules; 2.7.0 has it; both is_active = true.
--
-- SELECT (a.configuration - 'spending_rules') = b.configuration AS same_but_spending_rules
--   FROM scoring_model a, scoring_model b
--  WHERE a.name = 'launch-v2' AND a.version = '2.7.0'
--    AND b.name = 'launch-v2' AND b.version = '2.6.0';
--
-- Rollback (single statement, and only while nothing references the row):
-- DELETE FROM scoring_model s
--  WHERE s.name = 'launch-v2' AND s.version = '2.7.0'
--    AND NOT EXISTS (SELECT 1 FROM recommendation_query q WHERE q.scoring_model_id = s.id);
