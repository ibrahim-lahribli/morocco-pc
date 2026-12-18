'use strict';

/**
 * apps/offer-ingestion/gates/offer-provenance.js - the PURE half of
 * `gates/check-offer-provenance.js`.
 *
 * WHY THIS EXISTS. The catalog holds 101 `store_offer` rows whose only link to a
 * retailer is a seed script: they were written with `last_checked_at = NOW()` at
 * seed-apply time, carry no `product_url`, no `seller_name`, no
 * `listing_identifier` and no `ingestion_record_id`, and their two `store` rows
 * point at `example.ma`. Nothing about them says which retailer page the price
 * came from, or when. Reading `last_checked_at` as "recently verified" therefore
 * overstates the data, and the age-based freshness gate cannot tell the
 * difference: it can only ask whether a timestamp is old.
 *
 * This module answers the question the freshness gate cannot: DOES THIS PRICE
 * HAVE A RETAILER BEHIND IT? The six-condition classifier and price-history
 * traceability rule live in `gates/offer-verified.js`, the shared authority used
 * by provenance, coverage and freshness. An offer is VERIFIED only when all of
 * the following hold, each of them a fact the ingestion path writes and nothing
 * else does:
 *
 *   1. `ingestion_record_id` is NOT NULL  - it came through an ingestion run,
 *      not a seed file (Decision 35's SEED/UNVERIFIED class);
 *   2. `listing_identifier` is non-empty  - the retailer's own stable key for the
 *      listing (migration 017). Without it there is no way to re-check or even
 *      discuss "the same offer";
 *   3. `product_url` parses as http(s)    - the page a human can open;
 *   4. `seller_name` is non-empty         - the marketplace seller, when the
 *      listing is not the store's own;
 *   5. the URL's host belongs to the STORE's own host (`store.website_url`), so a
 *      file cannot label a row "NextGamer" and link to another retailer;
 *   6. `fetched_at` is present and not in the future - the observation time.
 *
 * A row that fails any one of these is classified with that FIRST failure, so the
 * report names the repair rather than a generic "not verified". SEED rows are a
 * separate class, never a defect: they are the beta's deliberate fixture, and the
 * verdict is INCONCLUSIVE (never PASS) while they are the whole catalog.
 *
 * PURITY. No `pg`, no clock read (`asOf` is passed in), no I/O, no mutation.
 * `gates/check-offer-provenance.js` owns the SELECTs and the printing.
 */

const {
  CLASS_ORDER,
  PROVENANCE_CLASSES,
  auditObservations,
  classifyOffer,
  dateOrNull,
  hostOf,
  textOrNull,
} = require('./offer-verified');

/**
 * Evaluate a whole catalog.
 *
 * Verdicts:
 *   FAIL          at least one NON-SEED offer is not VERIFIED (or its history is
 *                 untraceable). This is the only class an operator can fix by
 *                 re-running a refresh, so it is the only gate failure.
 *   INCONCLUSIVE  no non-seed offers exist at all. Never PASS: there is nothing
 *                 whose provenance could have been verified, and calling that
 *                 green is how a seed catalog gets presented as recent data.
 *   PASS          every non-seed offer is VERIFIED and its observations are
 *                 traceable.
 *
 * Price-history rows belonging to SEED offers are NOT audited: their offers have no
 * retailer evidence by construction, so demanding an ingestion record from them
 * would fail the gate on the beta fixture the plan deliberately keeps. They are
 * counted (`observations.seedRows`) and reported as non-auditable, which is the
 * honest reading of "101 rows, none of them retailer observations".
 *
 * @param {object[]} offers rows as classifyOffer takes them
 * @param {object[]} [history] rows as auditObservations takes them
 * @param {{asOf?: Date}} [options]
 */
function evaluateProvenance(offers, history, options) {
  const rows = Array.isArray(offers) ? offers : [];
  const asOf = (options && options.asOf) || null;
  const counts = {};
  for (const cls of CLASS_ORDER) counts[cls] = 0;

  const stores = new Map();
  const problems = [];
  let newestFetchedAt = null;

  for (const row of rows) {
    const cls = classifyOffer(row, { asOf });
    counts[cls] += 1;

    const storeName = textOrNull(row.store_name) || '(unknown store)';
    if (!stores.has(storeName)) {
      stores.set(storeName, { name: storeName, total: 0, verified: 0, classes: {} });
    }
    const bucket = stores.get(storeName);
    bucket.total += 1;
    bucket.classes[cls] = (bucket.classes[cls] || 0) + 1;
    if (cls === PROVENANCE_CLASSES.VERIFIED) {
      bucket.verified += 1;
      const fetchedAt = dateOrNull(row.fetched_at);
      if (fetchedAt !== null && (newestFetchedAt === null || fetchedAt > newestFetchedAt)) newestFetchedAt = fetchedAt;
    } else if (cls !== PROVENANCE_CLASSES.SEED_UNVERIFIED) {
      problems.push({ id: row.id === undefined ? null : row.id, store: storeName, class: cls });
    }
  }

  // Only positive knowledge of a SEED offer excludes its history rows; a history
  // row whose offer is not in this snapshot is still audited (an orphan cannot be
  // excused as seed data without evidence).
  const seedIds = new Set();
  for (const row of rows) {
    if (row.ingestion_record_id === null || row.ingestion_record_id === undefined) seedIds.add(row.id);
  }
  const historyRows = Array.isArray(history) ? history : [];
  const auditableHistory = historyRows.filter((row) => !seedIds.has(row.store_offer_id));
  const observations = Object.assign(auditObservations(auditableHistory, { asOf }), {
    seedRows: historyRows.length - auditableHistory.length,
  });
  const nonSeedTotal = rows.length - counts[PROVENANCE_CLASSES.SEED_UNVERIFIED];
  const observationsUntraceable = observations.total - observations.traced;

  let verdict;
  if (problems.length > 0 || observationsUntraceable > 0) verdict = 'FAIL';
  else if (nonSeedTotal === 0) verdict = 'INCONCLUSIVE';
  else verdict = 'PASS';

  return {
    verdict,
    counts,
    classOrder: CLASS_ORDER,
    total: rows.length,
    seedTotal: counts[PROVENANCE_CLASSES.SEED_UNVERIFIED],
    verifiedTotal: counts[PROVENANCE_CLASSES.VERIFIED],
    nonSeedTotal,
    problems,
    stores: Array.from(stores.values()).sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0)),
    observations,
    newestFetchedAt,
  };
}

module.exports = {
  CLASS_ORDER,
  PROVENANCE_CLASSES,
  auditObservations,
  classifyOffer,
  evaluateProvenance,
  hostOf,
};
