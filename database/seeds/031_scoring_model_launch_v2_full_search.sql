-- ============================================================================
-- Seed 031: scoring model "launch-v2" 2.6.0 - full-build search ("launch-v2" 2.6.0)
-- ============================================================================
--
-- WHY THIS FILE EXISTS
--
-- Change 1 v2 (full search): the engine walks every assembled build instead of
-- stopping at candidate_caps.max_builds_per_query and keeping 2 builds per
-- (CPU, GPU) pair. Two new OPTIONAL top-level configuration keys switch it on
-- and set the VALUE threshold:
--
--   full_search: true              - run the streaming full-build search
--   value_min_score_ratio: 0.9     - VALUE requires score >= 0.9 * best score
--
-- WHAT IT CHANGES
--
-- `launch-v2` 2.6.0 = `launch-v2` 2.5.0's configuration with EXACTLY TWO
-- added top-level keys: full_search = true and value_min_score_ratio = 0.9.
-- Every other key is preserved byte-for-byte. launch-v2@2.5.0 has neither key
-- and keeps the legacy path (caps 25 builds / 2 per pair) exactly.
--
-- ACTIVATION
--
-- Inserted is_active = true, beside the rows already active, because a pin is a
-- SELECTOR, not an activation (Decision 39). render.yaml stays pinned to
-- launch-v2@2.5.0 in the code PR; the owner switches the pin in a separate step.
--
-- SCOPE AND SAFETY
--
-- * DML only; no schema change, no migration.
-- * Idempotent: the NOT EXISTS guard makes a second apply a no-op. The file
--   does NOT open its own transaction, so it can be rehearsal-wrapped.
-- * PREREQUISITE: launch-v2 2.5.0 must exist, else the INSERT selects no row
--   and writes nothing (fail-quiet). The SELECT below is the check.
-- ============================================================================

INSERT INTO scoring_model (name, version, description, configuration, is_active)
SELECT
    'launch-v2',
    '2.6.0',
    'Change 1 v2: launch-v2@2.5.0 with full_search true and value_min_score_ratio 0.9 added top-level, so the engine runs the streaming full-build search instead of the capped legacy path.',
    base.configuration || jsonb_build_object(
        'full_search', true,
        'value_min_score_ratio', 0.9
    ),
    true
FROM scoring_model AS base
WHERE base.name = 'launch-v2'
  AND base.version = '2.5.0'
  AND NOT EXISTS (
      SELECT 1 FROM scoring_model WHERE name = 'launch-v2' AND version = '2.6.0'
  );

-- ---------------------------------------------------------------------------
-- Post-apply verification (read-only)
-- ---------------------------------------------------------------------------
-- SELECT name, version, is_active,
--        configuration->'full_search' AS full_search,
--        configuration->'value_min_score_ratio' AS value_min_score_ratio
--   FROM scoring_model
--  WHERE name = 'launch-v2' AND version IN ('2.5.0', '2.6.0')
--  ORDER BY version;
--
-- Expected: 2.5.0 has neither key; 2.6.0 full_search = true,
--           value_min_score_ratio = 0.9; both is_active = true.
--
-- Every other key must be byte-identical between the two rows; prove it with a
-- jsonb diff rather than by eye:
--
-- SELECT (a.configuration - 'full_search' - 'value_min_score_ratio') = b.configuration AS same_but_search_keys
--   FROM scoring_model a, scoring_model b
--  WHERE a.name = 'launch-v2' AND a.version = '2.6.0'
--    AND b.name = 'launch-v2' AND b.version = '2.5.0';
--
-- Rollback (single statement, and only while nothing references the row):
-- DELETE FROM scoring_model s
--  WHERE s.name = 'launch-v2' AND s.version = '2.6.0'
--    AND NOT EXISTS (SELECT 1 FROM recommendation_query q WHERE q.scoring_model_id = s.id);
