'use strict';

/**
 * apps/api/test/helpers/contract-fixture.js - the isolated database used by the
 * API contract suite.
 *
 * The contract tests must be repeatable in any order, so they never share the
 * suite's single TEST database: this helper creates a throwaway database from
 * the migration ledger and seed 001, applies one deterministic fixture set, and
 * drops the database afterwards. The fixture owns every value the assertions
 * pin (slugs, display names, prices, observation timestamps) so a change to the
 * seed files cannot quietly move an expected number.
 *
 * Not a `*.test.js` file, so `npm run test:api:db` does not discover it.
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { Client, Pool } = require('pg');

const REPO_ROOT = path.resolve(__dirname, '../../../..');
const STATEMENT_TIMEOUT_MS = 10000;

const CONTRACT_DB_PREFIX = 'morocco_contract_';
const CONTRACT_DB_NAME_RE = /^morocco_contract_(\d+)_(\d+)_[0-9a-f]{8}$/;
const LEAKED_DB_MAX_AGE_MS = 60 * 60 * 1000;
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);
const REMOTE_OVERRIDE_ENV = 'CONTRACT_TEST_ALLOW_REMOTE';

/**
 * The host a connection string targets, without the IPv6 brackets `URL` keeps.
 *
 * pg-connection-string lets a `host` query parameter override the URL
 * hostname, so a URL whose hostname is loopback could still connect elsewhere.
 * Refuse any such override rather than trusting only the URL hostname.
 */
function targetHost(connectionString) {
  const url = new URL(connectionString);
  for (const key of url.searchParams.keys()) {
    if (key.toLowerCase() === 'host') {
      throw new Error('refusing a connection string with a "host" query parameter');
    }
  }
  return url.hostname.replace(/^\[|\]$/g, '');
}

/**
 * Refuse a non-loopback target. This fixture runs CREATE DATABASE and
 * DROP DATABASE ... WITH (FORCE), which is destructive on anything that is not
 * a disposable local cluster, so the host must be loopback unless the operator
 * sets CONTRACT_TEST_ALLOW_REMOTE=1 for a database they own.
 */
function assertLocalTarget(connectionString, env) {
  const host = targetHost(connectionString);
  if (LOOPBACK_HOSTS.has(host)) {
    return host;
  }
  if (env && env[REMOTE_OVERRIDE_ENV] === '1') {
    return host;
  }
  throw new Error(
    'refusing to run the contract fixture against non-loopback host "' + host
    + '"; set ' + REMOTE_OVERRIDE_ENV + '=1 only for a disposable database you own'
  );
}

/**
 * Refuse to drop anything this fixture did not name. Checked inside
 * dropDatabase so no caller can drop an arbitrary database even if the host
 * guard above is bypassed.
 */
function assertDroppableName(database) {
  if (typeof database !== 'string' || !database.startsWith(CONTRACT_DB_PREFIX)) {
    throw new Error(
      'refusing to drop database "' + database + '"; name must start with ' + CONTRACT_DB_PREFIX
    );
  }
  return database;
}

/**
 * Whether a database name is one this fixture created and is old enough to be
 * a leak from a crashed run. A name that does not match the exact creation
 * pattern is never expired, so an unrelated database is never a candidate.
 */
function isExpiredContractDatabase(datname, nowMs) {
  const match = CONTRACT_DB_NAME_RE.exec(datname);
  if (match === null) {
    return false;
  }
  const createdAt = Number(match[1]);
  return Number.isFinite(createdAt) && nowMs - createdAt > LEAKED_DB_MAX_AGE_MS;
}

const PRODUCT_IDENTITY = Object.freeze([
  ['Seed Ryzen 5 7500F', 'ryzen-5-7500f', 'Ryzen 5 7500F', 'https://example.test/img/ryzen-5-7500f.png'],
  ['Seed Ryzen 5 8600G', 'ryzen-5-8600g', 'Ryzen 5 8600G', null],
  ['Seed MSI PRO B650M-P', 'msi-pro-b650m-p', 'MSI PRO B650M-P', null],
  ['Seed Gigabyte B650 AORUS ELITE AX', 'gigabyte-b650-aorus-elite-ax', 'Gigabyte B650 AORUS ELITE AX', null],
  ['Seed Corsair Vengeance 16GB DDR5-5200', 'corsair-vengeance-16gb-ddr5-5200', 'Corsair Vengeance 16GB DDR5-5200', null],
  ['Seed G.Skill Flare X5 32GB DDR5-6000', 'g-skill-flare-x5-32gb-ddr5-6000', 'G.Skill Flare X5 32GB DDR5-6000', null],
  ['Seed RTX 4060 8GB', 'rtx-4060-8gb', 'RTX 4060 8GB', null],
  ['Seed WD Blue SN580 1TB', 'wd-blue-sn580-1tb', 'WD Blue SN580 1TB', null],
  ['Seed Samsung 990 Pro 2TB', 'samsung-990-pro-2tb', 'Samsung 990 Pro 2TB', null],
  ['Seed Corsair CX550M 550W', 'corsair-cx550m-550w', 'Corsair CX550M 550W', null],
  ['Seed MSI MAG A750GL 750W', 'msi-mag-a750gl-750w', 'MSI MAG A750GL 750W', null],
  ['Seed NZXT H5 Flow Compact', 'nzxt-h5-flow-compact', 'NZXT H5 Flow Compact', null],
  ['Seed Fractal Pop XL', 'fractal-pop-xl', 'Fractal Pop XL', null],
  ['Seed DeepCool AG400', 'deepcool-ag400', 'DeepCool AG400', null],
  ['Seed Noctua NH-U12S SE-AM5', 'noctua-nh-u12s-se-am5', 'Noctua NH-U12S SE-AM5', null],
]);

function replaceDatabase(connectionString, database) {
  const url = new URL(connectionString);
  url.pathname = '/' + database;
  return url.toString();
}

async function dropDatabase(baseConnectionString, database) {
  assertDroppableName(database);
  const admin = new Client({
    connectionString: baseConnectionString,
    connectionTimeoutMillis: 15000,
  });
  await admin.connect();
  try {
    await admin.query('DROP DATABASE IF EXISTS "' + database + '" WITH (FORCE)');
  } finally {
    await admin.end();
  }
}

/**
 * Drop databases a previous run leaked. A crash, SIGKILL or a throw inside
 * drop() leaves the throwaway database behind and nothing else ever removes it,
 * so each run sweeps its own stale names first. Only names this fixture created
 * and that are older than an hour are candidates, and every drop still goes
 * through the name guard.
 */
async function reapLeakedDatabases(baseConnectionString, nowMs) {
  const admin = new Client({
    connectionString: baseConnectionString,
    connectionTimeoutMillis: 15000,
  });
  await admin.connect();
  let expired = [];
  try {
    const result = await admin.query(
      'SELECT datname FROM pg_database WHERE datname LIKE $1',
      [CONTRACT_DB_PREFIX + '%']
    );
    expired = result.rows
      .map((row) => row.datname)
      .filter((datname) => isExpiredContractDatabase(datname, nowMs));
  } finally {
    await admin.end();
  }
  const reaped = [];
  for (const datname of expired) {
    try {
      await dropDatabase(baseConnectionString, datname);
      reaped.push(datname);
    } catch (error) {
      console.error('contract-fixture: could not reap ' + datname + ': ' + error.message);
    }
  }
  return reaped;
}

async function offerId(pool, slug, sku) {
  const result = await pool.query(
    'SELECT o.id FROM store_offer o'
    + ' JOIN product p ON p.id = o.product_id'
    + ' LEFT JOIN product_variant v ON v.id = o.product_variant_id'
    + ' WHERE p.slug = $1 AND ($2::text IS NULL OR v.sku = $2)'
    + ' ORDER BY o.id ASC LIMIT 1',
    [slug, sku === undefined ? null : sku]
  );
  if (result.rows.length === 0) {
    throw new Error('fixture offer missing for ' + slug + (sku ? '/' + sku : ''));
  }
  return result.rows[0].id;
}

async function insertHistory(pool, id, price, observedAt) {
  await pool.query(
    "INSERT INTO price_history (store_offer_id, price, currency, availability, observed_at)"
      + " VALUES ($1, $2, 'MAD', 'IN_STOCK', $3::timestamptz)",
    [id, price, observedAt]
  );
}

async function createEdgeCpu(pool, options) {
  const productResult = await pool.query(
    'INSERT INTO product (product_family_id, manufacturer_id, name, display_name, slug, lifecycle_status)'
      + " SELECT pf.id, pf.manufacturer_id, $1, $2, $3, $4::lifecycle_status"
      + " FROM product_family pf WHERE pf.name = 'Seed AMD AM5 Budget CPUs'"
      + ' RETURNING id',
    [options.name, options.displayName, options.slug, options.lifecycle]
  );
  const id = productResult.rows[0].id;
  await pool.query(
    'INSERT INTO cpu_spec (product_id, socket_id, cores, threads, base_clock_mhz, boost_clock_mhz,'
      + ' tdp_watts, memory_channels, max_official_memory_speed_mtps, pcie_generation,'
      + ' integrated_gpu_present, integrated_gpu_model)'
      + " SELECT $1, s.id, 4, 8, 3000, 4000, 65, 2, 5200, 5, false, NULL"
      + " FROM socket s WHERE s.name = 'AM5'",
    [id]
  );
  return id;
}

async function insertEdgeOffer(pool, productId, price, availability, url) {
  const result = await pool.query(
    'INSERT INTO store_offer (store_id, product_id, product_variant_id, price, currency,'
      + ' availability, last_checked_at, product_url, seller_name)'
      + " SELECT st.id, $1, NULL, $2, 'MAD', $3, now(), $4, st.name"
      + " FROM store st WHERE st.name = 'Seed NextGamer'"
      + ' RETURNING id',
    [productId, price, availability, url]
  );
  return result.rows[0].id;
}

async function applyContractFixtures(pool) {
  const placeholders = PRODUCT_IDENTITY.map((_, index) => {
    const base = index * 4;
    return '($' + (base + 1) + '::text, $' + (base + 2) + '::text, $' + (base + 3) + '::text, $' + (base + 4) + '::text)';
  }).join(', ');
  const identity = await pool.query(
    'UPDATE product p SET slug = v.slug, display_name = v.display_name, image_url = v.image_url'
      + ' FROM (VALUES ' + placeholders + ') AS v(name, slug, display_name, image_url)'
      + ' WHERE p.name = v.name',
    PRODUCT_IDENTITY.flat()
  );
  if (identity.rowCount !== PRODUCT_IDENTITY.length) {
    throw new Error('fixture identity update matched ' + identity.rowCount + ' products');
  }

  const offers = await pool.query(
    "UPDATE store_offer o SET"
      + " product_url = 'https://example.test/offers/' || p.slug"
      + "   || COALESCE('/' || (SELECT pv.sku FROM product_variant pv WHERE pv.id = o.product_variant_id), ''),"
      + ' seller_name = st.name,'
      + ' last_checked_at = now()'
      + ' FROM product p, store st'
      + ' WHERE p.id = o.product_id AND st.id = o.store_id'
  );
  if (offers.rowCount !== 16) {
    throw new Error('fixture offer update matched ' + offers.rowCount + ' offers');
  }

  await pool.query('DELETE FROM price_history');

  const cpu7500f = await offerId(pool, 'ryzen-5-7500f');
  await insertHistory(pool, cpu7500f, 1700, '2026-11-01T10:00:00Z');
  await insertHistory(pool, cpu7500f, 1800, '2026-11-15T10:00:00Z');
  await insertHistory(pool, cpu7500f, 1600, '2026-12-01T10:00:00Z');

  const boardMsi = await offerId(pool, 'msi-pro-b650m-p');
  await insertHistory(pool, boardMsi, 1500, '2026-11-10T10:00:00Z');

  const gpuDual = await offerId(pool, 'rtx-4060-8gb', 'SEED-RTX4060-DUAL-8G');
  const gpuTrio = await offerId(pool, 'rtx-4060-8gb', 'SEED-RTX4060-TRIO-OC-8G');
  await insertHistory(pool, gpuDual, 3200, '2026-11-20T10:00:00Z');
  await insertHistory(pool, gpuTrio, 4800, '2026-11-20T10:00:00Z');
  await insertHistory(pool, gpuDual, 3000, '2026-12-02T10:00:00Z');
  await insertHistory(pool, gpuTrio, 4600, '2026-12-02T10:00:00Z');

  const bareId = await createEdgeCpu(pool, {
    name: 'Test Bare CPU',
    displayName: 'Bare CPU',
    slug: 'test-bare-cpu',
    lifecycle: 'ACTIVE',
  });

  const outOfStockId = await createEdgeCpu(pool, {
    name: 'Test Out Of Stock CPU',
    displayName: 'Out Of Stock CPU',
    slug: 'test-out-of-stock-cpu',
    lifecycle: 'ACTIVE',
  });
  const outOfStockOffer = await insertEdgeOffer(
    pool, outOfStockId, 1000, 'OUT_OF_STOCK', 'https://example.test/offers/test-out-of-stock-cpu'
  );
  await insertHistory(pool, outOfStockOffer, 1000, '2026-11-05T10:00:00Z');

  const discontinuedId = await createEdgeCpu(pool, {
    name: 'Test Discontinued CPU',
    displayName: 'Discontinued CPU',
    slug: 'test-discontinued-cpu',
    lifecycle: 'DISCONTINUED',
  });
  const discontinuedOffer = await insertEdgeOffer(
    pool, discontinuedId, 1200, 'IN_STOCK', 'https://example.test/offers/test-discontinued-cpu'
  );
  await insertHistory(pool, discontinuedOffer, 1200, '2026-11-06T10:00:00Z');

  await pool.query(
    "INSERT INTO product (product_family_id, manufacturer_id, name, display_name, slug, lifecycle_status)"
      + " SELECT pf.id, pf.manufacturer_id, 'Test Uncategorized', 'Uncategorized', 'test-uncategorized', 'ACTIVE'"
      + " FROM product_family pf WHERE pf.name = 'Seed AMD AM5 Budget CPUs'"
  );

  return { bareId, outOfStockId, discontinuedId };
}

async function provisionContractDatabase(baseConfig) {
  const baseConnectionString = baseConfig.connectionString;
  assertLocalTarget(baseConnectionString, process.env);
  const dbName = 'morocco_contract_' + Date.now() + '_' + process.pid + '_'
    + crypto.randomBytes(4).toString('hex');
  await reapLeakedDatabases(baseConnectionString, Date.now());
  const admin = new Client({
    connectionString: baseConnectionString,
    connectionTimeoutMillis: 15000,
  });
  await admin.connect();
  try {
    await admin.query('CREATE DATABASE "' + dbName + '"');
  } finally {
    await admin.end();
  }

  const connectionString = replaceDatabase(baseConnectionString, dbName);
  const pool = new Pool({
    connectionString,
    connectionTimeoutMillis: baseConfig.connectionTimeoutMillis || 15000,
    statement_timeout: STATEMENT_TIMEOUT_MS,
    application_name: 'morocco-pc-contract-test',
  });

  try {
    const migrationsDir = path.join(REPO_ROOT, 'database', 'migrations');
    const files = fs.readdirSync(migrationsDir).filter((name) => name.endsWith('.sql')).sort();
    for (const file of files) {
      await pool.query(fs.readFileSync(path.join(migrationsDir, file), 'utf8'));
    }
    await pool.query(
      fs.readFileSync(path.join(REPO_ROOT, 'database', 'seeds', '001_minimal_builds.sql'), 'utf8')
    );
    await applyContractFixtures(pool);
  } catch (error) {
    await pool.end().catch(() => {});
    await dropDatabase(baseConnectionString, dbName).catch(() => {});
    throw error;
  }

  return {
    dbName,
    connectionString,
    pool,
    async drop() {
      await pool.end().catch(() => {});
      await dropDatabase(baseConnectionString, dbName);
    },
  };
}

module.exports = {
  provisionContractDatabase,
  applyContractFixtures,
  assertLocalTarget,
  assertDroppableName,
  isExpiredContractDatabase,
  targetHost,
  CONTRACT_DB_PREFIX,
  LOOPBACK_HOSTS,
  REMOTE_OVERRIDE_ENV,
};
