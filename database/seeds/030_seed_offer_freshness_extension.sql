-- ===========================================================================
-- Seed 030: seed-offer expiry extension to 2027-03-31 (dev-stage)
--
-- Purpose: Stage 1 (offers/select.js, Decision 7) and the OG-30 offer-freshness
-- gate (apps/offer-ingestion/gates/offer-freshness.js, FRESHNESS_WINDOW_DAYS = 30)
-- measure a SEED offer (ingestion_record_id IS NULL) as fresh for 30 days from
-- store_offer.last_checked_at. The 114 seed offers' last_checked_at was last
-- stamped 2026-11-23, so the first SEED expiry was 2026-12-23. This seed moves
-- last_checked_at for SEED offers to 2027-03-01T00:00:00Z, so expiry
-- (last_checked_at plus 30 days) is 2027-03-31.
--
-- Scope: timestamp columns ONLY (last_checked_at, updated_at). Prices, currency,
-- availability, store_id, product_url, seller_name, fetched_at and
-- ingestion_record_id are untouched, so every offer remains SEED_UNVERIFIED
-- (ingestion_record_id IS NULL) and price_status stays "indicative". This is a
-- dev-stage refresh of seed data, NOT real market data and NOT a verification:
-- R-01 stays OPEN. No price_history rows are appended. No offer is verified.
--
-- Fixed future stamp: Decision 7 (F4) accepts a future last_checked_at as
-- fresh. The target expiry 2027-03-31 requires last_checked_at = 2027-03-01
-- because the window is 30 days. This is a calendar extension, not an
-- observation.
--
-- catalog_version is unchanged: CATALOG_COVERED_TABLES includes store_offer, but
-- fingerprintArm() subtracts every column whose data_type LIKE 'timestamp%'
-- before hashing (packages/recommendation-runtime/src/query/catalog-version.js),
-- so a timestamp-only UPDATE leaves the digest identical.
--
-- Idempotent: only rows with last_checked_at < 2027-03-01T00:00:00Z are updated,
-- so a second run changes zero rows. Seed rows only (product.name LIKE 'Seed %'
-- AND ingestion_record_id IS NULL).
-- ===========================================================================

BEGIN;

UPDATE store_offer o
SET last_checked_at = TIMESTAMPTZ '2027-03-01 00:00:00+00',
    updated_at = NOW()
FROM product p
WHERE o.product_id = p.id
  AND p.name LIKE 'Seed %'
  AND o.ingestion_record_id IS NULL
  AND o.last_checked_at < TIMESTAMPTZ '2027-03-01 00:00:00+00';

COMMIT;
