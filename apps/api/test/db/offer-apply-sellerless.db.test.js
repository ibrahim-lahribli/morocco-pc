'use strict';

/**
 * apps/api/test/db/offer-apply-sellerless.db.test.js - R-47: the ingestion
 * apply layer against REAL rows.
 *
 * Why this file lives in the API DB-suite directory: `ephemeral-eval` is the
 * only CI job with a throwaway PostgreSQL, and it runs `npm run test:api:db`
 * (apps/api/test/run-db-tests.js), which executes every `*.db.test.js` in this
 * directory through the package guard. The ingestion application's own suites
 * (`npm run test:ingestion`, the `ingestion` CI job) are DB-free by design, so
 * a DB-backed proof of `apps/offer-ingestion/src/apply.js` runs in CI from
 * here, without a new workflow step and without a manifest record.
 *
 * What only a real database can prove:
 *
 *   1. A seller-less listing (no `seller` in the row) goes through the whole
 *      ingestion pipeline and is stored with `store_offer.seller_name IS NULL`:
 *      the column and every constraint accept NULL, and the shared VERIFIED
 *      definition refuses the row (MISSING_SELLER_NAME).
 *   2. Re-importing a listing that no longer names a seller clears a previously
 *      stored `seller_name` to SQL NULL: the plan reports it CHANGED, the apply
 *      layer updates the existing row in place, appends no `price_history` row
 *      for the seller-only change, and replaces provenance without duplicating
 *      it.
 *   3. Re-importing the same already-seller-less listing is a no-op: the plan
 *      reports it UNCHANGED, the apply layer issues no statement, no duplicate
 *      `store_offer` row and no `price_history` row appear, and the stored
 *      offer stays seller-less.
 *
 * TEST DATABASE ONLY. `resolveTestDbUrl`, the ci / `ephemeral-eval` GitHub
 * Actions job-context assertion and the strict loopback assertion run at module
 * scope: a missing or shared environment, another job context, or a
 * non-loopback target fails this file before any connection instead of skipping
 * it. The runner (`apps/api/test/run-db-tests.js`) excludes this file outside
 * that job context or target and loads no `.env`. This file does not load `.env`.
 * Every write runs inside ONE transaction on a dedicated client and is ROLLED
 * BACK; residue is asserted LAST, scoped to this test's own listing_identifier
 * and ingestion ids.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { Client } = require('pg');

const { resolveTestDbUrl } = require('@morocco-pc/database-guard');
const { targetHost, LOOPBACK_HOSTS } = require('../helpers/contract-fixture');
const { runIngestion } = require('../../../offer-ingestion/src');
const {
  PROVENANCE_CLASSES,
  classifyOffer,
} = require('../../../offer-ingestion/gates/offer-verified');

// Module scope on purpose: an unusable environment fails the file, not a test.
const POOL_CONFIG = resolveTestDbUrl(process.env);
const EPHEMERAL_EVAL_CONTEXT = process.env.GITHUB_ACTIONS === 'true'
  && process.env.GITHUB_JOB === 'ephemeral-eval'
  && process.env.GITHUB_WORKFLOW === 'ci'
  && ['push', 'pull_request', 'workflow_dispatch'].includes(process.env.GITHUB_EVENT_NAME);
if (!EPHEMERAL_EVAL_CONTEXT) {
  throw new Error(
    'offer-apply-sellerless.db.test.js is ephemeral-PostgreSQL only: refusing to run outside the ci ephemeral-eval GitHub Actions job'
  );
}
const TARGET_HOST = targetHost(POOL_CONFIG.connectionString);
if (!LOOPBACK_HOSTS.has(TARGET_HOST)) {
  throw new Error(
    'offer-apply-sellerless.db.test.js is ephemeral-PostgreSQL only: refusing a non-loopback TEST_DATABASE_URL target'
  );
}

function createClient() {
  return new Client({
    connectionString: POOL_CONFIG.connectionString,
    connectionTimeoutMillis: POOL_CONFIG.connectionTimeoutMillis,
    application_name: 'morocco-pc-offer-apply-sellerless-test',
  });
}

/**
 * A seeded active store and one ACTIVE variant-keyed catalogue entry, read from
 * the database itself so the fixture cannot drift from the seed files.
 */
async function pickStoreAndEntry(client) {
  const store = (await client.query(
    "SELECT id, name, website_url FROM store"
      + " WHERE is_active = TRUE AND website_url IS NOT NULL AND name LIKE 'Seed %'"
      + ' ORDER BY name ASC, id ASC LIMIT 1'
  )).rows[0];
  assert.ok(store, 'the database must hold at least one active seeded store (migrations + seeds applied)');

  const entry = (await client.query(
    'SELECT p.id AS product_id, p.name AS name, p.slug AS product_slug,'
      + '       pv.id AS product_variant_id, pv.sku AS variant_sku'
      + '  FROM product p'
      + '  JOIN product_variant pv ON pv.product_id = p.id'
      + " WHERE p.lifecycle_status = 'ACTIVE' AND p.slug IS NOT NULL AND pv.sku IS NOT NULL"
      + ' ORDER BY p.slug ASC, pv.sku ASC LIMIT 1'
  )).rows[0];
  assert.ok(entry, 'the database must hold at least one ACTIVE variant-keyed product with a slug');

  return { store, entry };
}

/** A raw manual-adapter row that names a seller. */
function listingWithSeller(store, entry, identifier, observedAt, seller) {
  return Object.assign(sellerlessListing(store, entry, identifier, observedAt), { seller });
}

/** A raw manual-adapter row that names NO seller. */
function sellerlessListing(store, entry, identifier, observedAt) {
  return {
    source: 'manual',
    store_name: store.name,
    listing_identifier: identifier,
    product_url: store.website_url.replace(/\/+$/, '') + '/p/' + identifier,
    raw_price: '1299',
    currency: 'MAD',
    availability: 'IN_STOCK',
    observed_at: observedAt,
    title: entry.name,
    product_slug: entry.product_slug,
    variant_sku: entry.variant_sku,
    __line: 2,
  };
}

async function fetchStoredOffer(client, storeId, identifier) {
  const rows = (await client.query(
    'SELECT id, store_id, product_id, product_variant_id, price::text AS price, currency,'
      + '       availability, product_url, seller_name, listing_identifier, fetched_at,'
      + '       updated_at, ingestion_record_id'
      + '  FROM store_offer WHERE store_id = $1 AND listing_identifier = $2',
    [storeId, identifier]
  )).rows;
  return rows;
}

function offerClassOf(offer, store) {
  return classifyOffer({
    ingestion_record_id: offer.ingestion_record_id,
    listing_identifier: offer.listing_identifier,
    product_url: offer.product_url,
    seller_name: offer.seller_name,
    fetched_at: offer.fetched_at,
    store_website_url: store.website_url,
  }, { asOf: new Date() });
}

/**
 * Open a dedicated client, run the body inside one transaction, roll it back,
 * then assert this test's own rows are gone before closing the client.
 */
async function withRolledBackClient(identifier, ingestionIds, body) {
  const client = createClient();
  let connected = false;
  let rolledBack = false;
  try {
    await client.connect();
    connected = true;
    await client.query('BEGIN');
    await body(client);
    await client.query('ROLLBACK');
    rolledBack = true;
  } finally {
    try {
      if (connected) {
        if (!rolledBack) {
          // A throw before the ROLLBACK above would otherwise leave the
          // transaction open on this connection.
          await client.query('ROLLBACK').catch(() => {});
        }
        const offers = await client.query(
          'SELECT count(*)::int AS n FROM store_offer WHERE listing_identifier = $1',
          [identifier]
        );
        assert.equal(Number(offers.rows[0].n), 0, 'the rolled-back offer is gone: ' + identifier);
        if (ingestionIds.length > 0) {
          const records = await client.query(
            'SELECT count(*)::int AS n FROM ingestion_record WHERE id = ANY($1::uuid[])',
            [ingestionIds]
          );
          assert.equal(Number(records.rows[0].n), 0, 'the rolled-back ingestion records are gone');
        }
      }
    } finally {
      await client.end().catch(() => {});
    }
  }
}

test('R-47: a seller-less listing writes a store_offer with seller_name NULL (apply.js on PostgreSQL)', async () => {
  const identifier = 'r47-sellerless-write-' + randomUUID();
  const ingestionIds = [];

  await withRolledBackClient(identifier, ingestionIds, async (client) => {
    const { store, entry } = await pickStoreAndEntry(client);
    const observedAt = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const listing = sellerlessListing(store, entry, identifier, observedAt);

    const result = await runIngestion(client, {
      rows: [listing],
      mode: 'commit',
      now: new Date(),
      sourceIdentifier: 'offer-apply-sellerless-test.csv',
      rawText: JSON.stringify(listing),
    });
    ingestionIds.push(result.ingestionRecordId);

    assert.equal(result.counts.new, 1, 'the new seller-less listing is planned as NEW');
    assert.equal(result.counts.changed, 0);
    assert.equal(result.counts.rejected, 0);
    assert.deepEqual(result.applied, { inserted: 1, updated: 0, history: 0, reviews: 0 });

    const rows = await fetchStoredOffer(client, store.id, identifier);
    assert.equal(rows.length, 1, 'exactly one store_offer row exists for the listing');
    const offer = rows[0];

    assert.equal(offer.seller_name, null, 'no seller was named, so seller_name is SQL NULL');
    assert.equal(offer.product_url, listing.product_url);
    assert.equal(Number(offer.price), 1299);
    assert.equal(offer.currency, 'MAD');
    assert.equal(offer.availability, 'IN_STOCK');
    assert.equal(offer.listing_identifier, identifier);
    assert.equal(String(offer.product_id), String(entry.product_id));
    assert.equal(String(offer.product_variant_id), String(entry.product_variant_id));
    assert.equal(String(offer.ingestion_record_id), String(result.ingestionRecordId));
    assert.ok(offer.fetched_at !== null, 'fetched_at records the observation time');

    // The shared VERIFIED definition must refuse it: condition 4 is seller_name.
    assert.equal(offerClassOf(offer, store), PROVENANCE_CLASSES.MISSING_SELLER_NAME);

    const provenance = (await client.query(
      "SELECT source_type, confidence, source_identifier FROM spec_provenance"
        + " WHERE target_table = 'store_offer' AND target_id = $1",
      [offer.id]
    )).rows;
    assert.equal(provenance.length, 1, 'the write records exactly one provenance row');
    assert.equal(provenance[0].source_type, 'RETAILER');
    assert.equal(provenance[0].confidence, 'UNVERIFIED');

    const history = (await client.query(
      'SELECT count(*)::int AS n FROM price_history WHERE store_offer_id = $1',
      [offer.id]
    )).rows[0].n;
    assert.equal(Number(history), 0, 'a first observation appends no price_history row');
  });
});

test('R-47: a seller-less re-import clears a stored seller_name to NULL without history (apply.js on PostgreSQL)', async () => {
  const identifier = 'r47-sellerless-clear-' + randomUUID();
  const ingestionIds = [];

  await withRolledBackClient(identifier, ingestionIds, async (client) => {
    const { store, entry } = await pickStoreAndEntry(client);
    const observedAt = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const withSeller = listingWithSeller(store, entry, identifier, observedAt, store.name);
    const withoutSeller = sellerlessListing(store, entry, identifier, observedAt);

    const first = await runIngestion(client, {
      rows: [withSeller],
      mode: 'commit',
      now: new Date(),
      sourceIdentifier: 'offer-apply-sellerless-test.csv',
      rawText: JSON.stringify(withSeller),
    });
    ingestionIds.push(first.ingestionRecordId);
    assert.deepEqual(first.applied, { inserted: 1, updated: 0, history: 0, reviews: 0 });

    const before = await fetchStoredOffer(client, store.id, identifier);
    assert.equal(before.length, 1, 'the first import wrote one store_offer row');
    const offerBefore = before[0];
    assert.equal(offerBefore.seller_name, store.name, 'the first import stored the named seller');

    // Same listing, now without a seller: the stored seller_name must be cleared.
    const second = await runIngestion(client, {
      rows: [withoutSeller],
      mode: 'commit',
      now: new Date(),
      sourceIdentifier: 'offer-apply-sellerless-test.csv',
      rawText: JSON.stringify(withoutSeller),
    });
    ingestionIds.push(second.ingestionRecordId);

    assert.equal(second.counts.changed, 1, 'the seller-only change is planned as CHANGED');
    assert.equal(second.counts.new, 0);
    assert.equal(second.counts.unchanged, 0);
    assert.equal(second.counts.rejected, 0);
    assert.deepEqual(second.applied, { inserted: 0, updated: 1, history: 0, reviews: 0 });

    const after = await fetchStoredOffer(client, store.id, identifier);
    assert.equal(after.length, 1, 'the re-import updates the existing row instead of inserting another');
    const offerAfter = after[0];
    assert.equal(offerAfter.id, offerBefore.id, 'the same stored offer row is updated in place');
    assert.equal(offerAfter.seller_name, null, 'the seller-less re-import clears seller_name to SQL NULL');
    assert.equal(offerClassOf(offerAfter, store), PROVENANCE_CLASSES.MISSING_SELLER_NAME);

    const history = (await client.query(
      'SELECT count(*)::int AS n FROM price_history WHERE store_offer_id = $1',
      [offerAfter.id]
    )).rows[0].n;
    assert.equal(Number(history), 0, 'a seller-only change appends no price_history row');

    const provenance = (await client.query(
      "SELECT count(*)::int AS n FROM spec_provenance"
        + " WHERE target_table = 'store_offer' AND target_id = $1",
      [offerAfter.id]
    )).rows[0].n;
    assert.equal(Number(provenance), 1, 'the changed re-import replaces provenance without duplicating it');
  });
});

test('R-47: a seller-less re-import of the same seller-less listing is UNCHANGED and writes nothing (apply.js on PostgreSQL)', async () => {
  const identifier = 'r47-sellerless-noop-' + randomUUID();
  const ingestionIds = [];

  await withRolledBackClient(identifier, ingestionIds, async (client) => {
    const { store, entry } = await pickStoreAndEntry(client);
    const observedAt = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const listing = sellerlessListing(store, entry, identifier, observedAt);
    const input = {
      rows: [listing],
      mode: 'commit',
      now: new Date(),
      sourceIdentifier: 'offer-apply-sellerless-test.csv',
      rawText: JSON.stringify(listing),
    };

    const first = await runIngestion(client, input);
    ingestionIds.push(first.ingestionRecordId);
    assert.deepEqual(first.applied, { inserted: 1, updated: 0, history: 0, reviews: 0 });

    const before = await fetchStoredOffer(client, store.id, identifier);
    assert.equal(before.length, 1, 'the first import wrote one store_offer row');
    const offerBefore = before[0];
    assert.equal(offerBefore.seller_name, null, 'the first import stored NULL seller_name');

    // Same listing, still no seller: the re-import must be a no-op.
    const second = await runIngestion(client, input);
    ingestionIds.push(second.ingestionRecordId);

    assert.equal(second.counts.unchanged, 1, 'the re-import is planned as UNCHANGED');
    assert.equal(second.counts.new, 0);
    assert.equal(second.counts.changed, 0);
    assert.equal(second.counts.rejected, 0);
    assert.deepEqual(second.applied, { inserted: 0, updated: 0, history: 0, reviews: 0 });

    const after = await fetchStoredOffer(client, store.id, identifier);
    assert.equal(after.length, 1, 'the re-import creates no duplicate row');
    const offerAfter = after[0];
    assert.equal(offerAfter.id, offerBefore.id, 'the same stored offer row is still the only one');
    assert.equal(offerAfter.seller_name, null, 'the offer stays seller-less');
    assert.equal(
      offerAfter.updated_at.getTime(),
      offerBefore.updated_at.getTime(),
      'no UPDATE statement ran, so updated_at did not move'
    );
    assert.equal(offerClassOf(offerAfter, store), PROVENANCE_CLASSES.MISSING_SELLER_NAME);

    const history = (await client.query(
      'SELECT count(*)::int AS n FROM price_history WHERE store_offer_id = $1',
      [offerAfter.id]
    )).rows[0].n;
    assert.equal(Number(history), 0, 'the unchanged re-import appends no price_history row');

    const provenance = (await client.query(
      "SELECT count(*)::int AS n FROM spec_provenance"
        + " WHERE target_table = 'store_offer' AND target_id = $1",
      [offerAfter.id]
    )).rows[0].n;
    assert.equal(Number(provenance), 1, 'the unchanged re-import does not duplicate provenance');
  });
});
