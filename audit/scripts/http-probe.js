'use strict';

/**
 * audit/scripts/http-probe.js - READ-ONLY HTTP latency + response shapes.
 *
 * WHY THIS IS SAFE. It builds the real Fastify app (apps/api/src/app.js) over
 * the real repository and engine, but calls it with `app.inject()` - no socket
 * is opened and no `POST` is issued, so nothing is written and nothing listens.
 * Only GET routes are exercised: that gives the HTTP layer's own cost
 * (routing, validation, serialization) and a genuine response body, which the
 * in-process engine harness cannot show.
 *
 * POST /v1/recommendations is NOT called: it persists a pass, which this audit
 * may not do. Its latency therefore stays DOCUMENTED, not measured.
 *
 * Usage: node --env-file=.env audit/scripts/http-probe.js
 */

const path = require('path');
const fs = require('fs');
const { Pool } = require('pg');

const ROOT = path.join(__dirname, '..', '..');
const { buildApp } = require(path.join(ROOT, 'apps', 'api', 'src', 'app.js'));
const repository = require(path.join(ROOT, 'apps', 'api', 'src', 'repository.js'));
const engine = require(path.join(ROOT, 'apps', 'api', 'src', 'engine.js'));

const N = 15;
const pct = (arr, q) => {
  const s = [...arr].sort((a, b) => a - b);
  const i = (s.length - 1) * q;
  const lo = Math.floor(i);
  const hi = Math.ceil(i);
  return Number((s[lo] + (s[hi] - s[lo]) * (i - lo)).toFixed(1));
};

async function main() {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
  const app = buildApp({ pool, repository, engine, env: process.env, engineVersion: 'audit' });
  await app.ready();

  const meta = (await app.inject({ method: 'GET', url: '/v1/meta/options' })).json();
  const catalog = (await app.inject({ method: 'GET', url: '/v1/catalog/products?limit=1' })).json();
  const slug = catalog.products && catalog.products[0] ? catalog.products[0].slug : null;

  const latest = (await pool.query(
    'SELECT id FROM recommendation_query ORDER BY created_at DESC, id DESC LIMIT 1'
  )).rows[0];

  const routes = [
    '/v1/health',
    '/v1/meta/options',
    '/v1/presets?use_case=GAMING&currency=MAD',
    '/v1/catalog/products?limit=20',
    slug ? '/v1/catalog/products/' + slug : null,
    slug ? '/v1/catalog/products/' + slug + '/price-history' : null,
    latest ? '/v1/recommendations/' + latest.id : null,
  ].filter(Boolean);

  const out = {
    measured_at: new Date().toISOString(),
    transport: 'fastify.inject (no socket, no POST)',
    iterations: N,
    meta_vocabulary: {
      use_cases: meta.use_cases || meta.use_case || null,
      resolutions: meta.resolutions || null,
      priorities: meta.priorities || null,
    },
    routes: [],
  };

  for (const url of routes) {
    const times = [];
    let last = null;
    for (let i = 0; i < N; i += 1) {
      const t = process.hrtime.bigint();
      last = await app.inject({ method: 'GET', url });
      times.push(Number(process.hrtime.bigint() - t) / 1e6);
    }
    const body = last.body || '';
    out.routes.push({
      url,
      status: last.statusCode,
      p50_ms: pct(times, 0.5),
      p95_ms: pct(times, 0.95),
      bytes: body.length,
      sample: body.slice(0, 1200),
    });
    console.log(
      String(last.statusCode).padEnd(4),
      url.padEnd(55),
      'p50 ' + String(pct(times, 0.5)).padStart(7) + ' ms',
      'p95 ' + String(pct(times, 0.95)).padStart(7) + ' ms',
      String(body.length).padStart(7) + ' B'
    );
  }

  fs.writeFileSync(path.join(ROOT, 'audit', 'http_probe.json'), JSON.stringify(out, null, 2));
  await app.close();
  await pool.end();
}

main().catch((err) => {
  console.error('ERROR ' + (err && err.stack ? err.stack : err));
  process.exit(1);
});
