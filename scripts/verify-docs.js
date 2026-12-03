'use strict';

/**
 * Audit A2 tooling: verify fact-shaped documentation claims against the
 * repository and (optionally, read-only) the live database.
 *
 * --offline (default; no DB, no network): parse the working tree only.
 * --live: offline checks PLUS read-only information_schema / row-count
 * queries against DATABASE_URL. Structural facts FAIL when wrong;
 * instance-specific counts are INFO only (they describe the DB, not docs).
 *
 * Exit codes: 0 = all checks pass; 1 = at least one FAIL; 2 = usage error.
 * No dependencies beyond Node built-ins (pg + dotenv only for --live).
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const ARGS = process.argv.slice(2);
const LIVE = ARGS.includes('--live');
if (ARGS.some((a) => a !== '--live' && a !== '--offline')) {
  console.error('usage: node scripts/verify-docs.js [--offline] [--live]');
  process.exit(2);
}

let failures = 0;
let warnings = 0;

function pass(name, detail) {
  console.log('PASS ' + name + (detail ? ' -- ' + detail : ''));
}

function fail(name, detail) {
  failures += 1;
  console.log('FAIL ' + name + (detail ? ' -- ' + detail : ''));
}

function info(name, detail) {
  console.log('INFO ' + name + (detail ? ' -- ' + detail : ''));
}

function warn(name, detail) {
  warnings += 1;
  console.log('WARN ' + name + (detail ? ' -- ' + detail : ''));
}

function readRepo(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

// 1. Migration filenames form a contiguous 001..NNN range.
(function checkMigrations() {
  const dir = path.join(ROOT, 'database', 'migrations');
  const files = fs.readdirSync(dir).filter((f) => /^\d+_.*\.sql$/.test(f)).sort();
  const nums = files.map((f) => parseInt(f.split('_')[0], 10));
  const contiguous = nums.length > 0 && nums.every((n, i) => n === i + 1);
  if (!contiguous) {
    fail('migrations-contiguous', 'found: ' + files.join(', '));
    return;
  }
  const first = String(nums[0]).padStart(3, '0');
  const last = String(nums[nums.length - 1]).padStart(3, '0');
  const agents = readRepo('AGENTS.md');
  if (!(agents.includes('`' + first + '`') && agents.includes('`' + last + '`'))) {
    warn('migrations-range-documented', 'tree 001->' + last + ' not visibly cited in AGENTS.md');
  }
  pass('migrations-contiguous', files.length + ' files, range ' + first + '->' + last);
})();

// 2. Decision log parses to the expected counts with Status: lines.
// 24 global headings (no ## Decision 4/5) + nested 1..5 where local 4/5
// double as global 4/5 => 26 global decisions; 24 + 5 entries plus the
// Decision 18 addendum each carry a Status: line => 30; Decision 27 added one
// => 31; Decisions 28, 29 and 30 each added one more => 34; Decision 31
// (OG-33, 2026-10-05) added one more => 35; Decision 32 (OG-32,
// 2026-10-05) added one more => 36; Decisions 33 and 34 each added one more
// => 38; Decision 35 (Decision 35 beta seed-offer freshness, 2026-10-06) added
// one more => 39; Decision 36 (the HTTP API contract, 2026-10-07) added one
// more => 40, with global headings 33 -> 34; Decision 37 (OG-39,
// 2026-10-08, scoring-model use_case_profiles) added one more => 41, with
// global headings 34 -> 35 (global + 2 = 37 global decisions).
// Decision 38 adds one heading/status => 36 headings, 42 Status lines.
// Decision 39 (E2, 2026-10-09) adds one heading/status => 37 headings, 43 Status lines.
// Decision 40 (E3, 2026-10-10) adds one heading/status => 38 headings, 44 Status lines.
// Decision 41 (E4, 2026-10-10) adds one heading/status => 39 headings, 45 Status lines.
// Decision 42 (E5, recorded 2026-10-13) adds one heading/status => 40 headings, 46 Status lines.
// Decision 43 (E6, 2026-10-14) adds one heading/status => 41 headings, 47 Status lines.
// Decision 44 (E7, 2026-10-14) adds one heading/status => 42 headings, 48 Status lines.
// Decision 45 (E8, 2026-10-14) adds one heading/status => 43 headings, 49 Status lines.
// Decision 46 (Platform P0 / 019-020 pass facts, 2026-10-14) adds one
// heading/status => 44 headings, 50 Status lines.
// Decision 47 (Platform P1 Sprint 4 / catalog_version + canonical key,
// 2026-10-16) adds one heading/status => 45 headings, 51 Status lines.
// Decision 48 (Platform P1 Sprint 6 / recommendation_preset, 2026-10-16)
// adds one heading/status => 46 headings, 52 Status lines.
// Decision 49 (Platform P2 Sprint 2 / TRUST_PROXY trusted-proxy list,
// 2026-10-17) adds one heading/status => 47 headings, 53 Status lines.
// Decision 50 (Platform P2 Sprint 3 / read-only catalog, 2026-10-17)
// adds one heading/status => 48 headings, 54 Status lines.
// Decision 51 (S25 unblock / price history, 2026-10-23) adds one
// heading/status => 49 headings, 55 Status lines.
// Decision 52 (input effects, 2026-10-24) adds one heading/status => 50
// headings, 56 Status lines.
// Decision 53 (E5 activation, 2026-10-24) adds one heading/status
// => 51 headings, 57 Status lines.
// Decision 54 (E6 retention eligibility, 2026-10-24) adds one
// heading/status => 52 headings, 58 Status lines.
// Decision 55 (CD-8 swap preview, 2026-10-25) adds one heading/status
// => 53 headings, 59 Status lines. (A contract entry first, then the UPDATE
// that records its engine half landing - the count moves on the entry, not
// on the code.)
// Decision 56 (committed swap, 2026-10-25) adds one heading/status
// => 54 headings, 60 Status lines.
// Decision 57 (production model freeze + release gate, 2026-10-26) adds one
// heading/status => 55 headings, 61 Status lines.
// Decision 58 (archetype_objectives ordering, 2026-10-29) adds one
// heading/status => 56 headings, 62 Status lines.
// Decision 59 (per-role candidate depth, 2026-10-30) adds one heading/status
// => 57 headings, 63 Status lines. Its Decision 14 amendment is an in-place
// UPDATE block with NO Status: line, so the count moves by exactly one.
// Decision 60 (OG-38 acceptance, 2026-10-31) adds one heading/status
// => 58 headings, 64 Status lines.
// Decision 62 (API served-model pin, 2026-11-01) adds one heading/status
// => 60 headings, 66 Status lines.
// Decision 61 (two catalog deferrals, 2026-10-31) adds one heading/status
// => 59 headings, 65 Status lines.
// Decision 63 (EU release model pinned at deploy, 2026-11-02) adds one
// heading/status => 61 headings, 67 Status lines.
// Decision 64 (Render inbound proxy cannot be pinned, 2026-11-03) adds one
// heading/status => 62 headings, 68 Status lines.
// Decision 65 (verified-first offer precedence, 2026-11-07) adds one
// heading/status => 63 headings, 69 Status lines.
const decisions = (function checkDecisions() {
  const raw = readRepo('docs/RECOMMENDATION_ENGINE_DECISIONS.md');
  // Line-ending tolerant: the log is stored CRLF, but a Linux checkout
  // materializes LF (Git stores text as LF, the CRLF is an autocrlf artifact).
  // Normalize to LF before splitting so the parse is identical on every OS.
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  let inEngine3 = false;
  let global = 0;
  let nested = 0;
  let status = 0;
  for (const line of lines) {
    if (/^## /.test(line)) inEngine3 = /^## Engine 3 contract decisions/.test(line);
    if (/^## Decision \d+/.test(line)) global += 1;
    if (inEngine3 && /^### Decision \d+/.test(line)) nested += 1;
    if (/^Status:/.test(line)) status += 1;
  }
  const ok = global === 63 && nested === 5 && status === 69;
  if (!ok) {
    fail('decisions-parse', 'global=' + global + ' (want 62), nested=' + nested + ' (want 5), Status:=' + status + ' (want 68)');
    return null;
  }
  pass('decisions-parse', global + ' headings + ' + nested + ' nested = ' + (global + 2) + ' global, ' + status + ' Status: lines');
  return { globalCount: global + 2 };
})();

// 3. AGENTS.md decision range matches the parsed global count.
(function checkAgentsRange() {
  if (!decisions) {
    fail('agents-decision-range', 'skipped: decision parse failed');
    return;
  }
  const agents = readRepo('AGENTS.md');
  const want = 'Decisions 1-' + decisions.globalCount;
  const wantEn = 'Decisions 1\u2013' + decisions.globalCount;
  if (agents.includes(want) || agents.includes(wantEn)) {
    pass('agents-decision-range', '"' + want + '" cited');
  } else {
    fail('agents-decision-range', 'AGENTS.md does not cite "' + want + '"');
  }
})();

// 4. The gap register's own table shape: every section 1 row has the declared
// six cells, no id is duplicated, and every OG id cited anywhere in
// docs/OPEN_GAPS.md is accounted for by a section 1 row or a closed-table row.
// Added 2026-10-02 after commit 10a8e87 registered OG-29 by editing the OG-26
// row in place and lost its ID cell, leaving OG-26 with no row at all Ã¢ÂÂ an
// IMPORTANT engine-code gap, invisible in the rendered table, caught by
// nothing. Offline: a file read plus scripts/lib/gap-register.js.
(function checkGapRegister() {
  let parsed;
  try {
    const { parseGapRegister } = require(path.join(ROOT, 'scripts', 'lib', 'gap-register'));
    parsed = parseGapRegister(readRepo('docs/OPEN_GAPS.md'));
  } catch (err) {
    fail('gap-register-shape', 'could not parse docs/OPEN_GAPS.md: ' + err.message);
    return;
  }
  if (parsed.problems.length === 0) {
    pass(
      'gap-register-shape',
      parsed.ids.length + ' rows, 6 cells each, every cited OG id has a row'
    );
    return;
  }
  for (const problem of parsed.problems) {
    const where = problem.line === 0 ? 'whole document' : 'line ' + problem.line;
    fail('gap-register-shape', problem.id + ' [' + problem.code + '] (' + where + '): ' + problem.detail);
  }
})();

// 5. Decision index freshness (same semantics as gen-decision-index --check,
// in-process so CI needs only this one script).
(function checkIndexFresh() {
  const { execFileSync } = require('child_process');
  try {
    execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'gen-decision-index.js'), '--check'], { stdio: 'pipe' });
    pass('decision-index-fresh', 'gen-decision-index --check clean');
  } catch (_err) {
    fail('decision-index-fresh', 'docs/DECISION_INDEX.md is STALE; run `npm run gen:decisions`');
  }
})();

// 6. Engine layout after the shim retirement (step 6d, R-35): the legacy tree
// holds no implementation and no stage barrel. `src/recommendation/` was the
// engine until steps 4B-6 moved every module into the two packages; once the 57
// old-path identity shims were deleted, what it may still contain is exactly
// `ingestion/` (the eight modules RFC §11.2 assigns to no package) plus the
// stage test files that stayed beside their old paths. Anything else is a
// regression, so the check fails closed on every shape it does not recognize:
// a missing directory, an implementation file, a stage barrel, a surviving
// identity re-export, the retired core-entry adapter, or a scan that found
// nothing to inspect.
//
// The former invariant was the opposite: 12 stage directories, each required to
// carry an `index.js` barrel (persistence/ instead carried persist-ranked.js),
// with the candidates/filtering/scoring barrels exempt because step 6c had
// deleted them. That layout is gone, and a check that still demanded it would
// pass only by keeping a shim alive.
(function checkEngineLayout() {
  const base = path.join(ROOT, 'src', 'recommendation');
  const STAGES = ['assembly', 'candidates', 'filtering', 'offers', 'orchestrator',
    'persistence', 'query', 'ranking', 'scoring'];
  const IMPLEMENTATION_DIR = 'ingestion';
  const INGESTION_MODULES = 8;

  if (!fs.existsSync(base) || !fs.statSync(base).isDirectory()) {
    fail('engine-layout', 'src/recommendation/ is missing');
    return;
  }

  const problems = [];
  const entries = fs.readdirSync(base, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  const expected = [...STAGES, IMPLEMENTATION_DIR].sort();
  for (const name of expected) {
    if (!entries.includes(name)) problems.push('missing directory: ' + name);
  }
  for (const name of entries) {
    if (!expected.includes(name)) problems.push('unexpected directory: ' + name);
  }

  // The retired core-entry depth adapter (its counterpart inside the runtime
  // package is a different file and is NOT this path).
  if (fs.existsSync(path.join(base, 'core-entry.js'))) {
    problems.push('core-entry.js still present (retired by step 6d)');
  }

  const identityReexport = (file) => {
    const text = fs.readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').trim();
    return /^module\.exports\s*=\s*require\(['"][^'"]*packages\/recommendation-[^'"]*['"]\);?$/.test(text);
  };

  let scanned = 0;
  for (const stage of STAGES) {
    if (!entries.includes(stage)) continue;
    const dir = path.join(base, stage);
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        problems.push('unexpected subdirectory: ' + stage + '/' + entry.name);
        continue;
      }
      if (!entry.name.endsWith('.js')) {
        problems.push('non-test file left in a stage directory: ' + stage + '/' + entry.name);
        continue;
      }
      scanned += 1;
      if (entry.name === 'index.js') problems.push('stage barrel survives: ' + stage + '/index.js');
      else if (!entry.name.endsWith('.test.js')) {
        problems.push('implementation file left in the legacy tree: ' + stage + '/' + entry.name);
      } else if (identityReexport(full)) {
        problems.push('identity re-export survives: ' + stage + '/' + entry.name);
      }
    }
  }

  // Recursive: RFC §11.2's eight modules include ingestion/adapters/manual.js.
  const countImplementationFiles = (dir) => {
    if (!fs.existsSync(dir)) return 0;
    let count = 0;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) count += countImplementationFiles(full);
      else if (entry.name.endsWith('.js') && !entry.name.endsWith('.test.js')) count += 1;
    }
    return count;
  };
  const ingestionModules = countImplementationFiles(path.join(base, IMPLEMENTATION_DIR));
  if (ingestionModules !== INGESTION_MODULES) {
    problems.push('ingestion/ holds ' + ingestionModules + ' implementation file(s), expected ' + INGESTION_MODULES);
  }

  if (scanned === 0) problems.push('no stage files scanned (a vacuous pass is not a pass)');
  if (problems.length > 0) fail('engine-layout', problems.join('; '));
  else pass('engine-layout', STAGES.length + ' stage directories hold only *.test.js (' + scanned +
    ' files); 0 stage barrels; 0 identity re-exports; ingestion/ holds ' + ingestionModules +
    ' implementation files');
})();

// 7. Documented npm scripts exist.
(function checkScripts() {
  const pkg = JSON.parse(readRepo('package.json'));
  const want = ['test:unit', 'gen:decisions', 'verify:docs'];
  const missing = want.filter((s) => !pkg.scripts || !pkg.scripts[s]);
  if (missing.length > 0) fail('npm-scripts', 'missing: ' + missing.join(', '));
  else pass('npm-scripts', want.join(', ') + ' present');
})();

// 8. Generated docs exist, carry the GENERATED banner, and their generator
// script is wired into package.json (freshness itself is asserted by
// gen-schema-reference.js --check, which needs a DB and therefore stays out
// of the offline gate; see docs/OPEN_GAPS.md maintenance rules).
(function checkGeneratedDocs() {
  const generated = ['docs/SCHEMA_REFERENCE.md', 'docs/DATA_STATE.md'];
  const problems = [];
  for (const rel of generated) {
    let text = null;
    try {
      text = readRepo(rel);
    } catch (_err) {
      problems.push(rel + ' missing (run `npm run gen:schema`)');
      continue;
    }
    if (!text.includes('GENERATED FILE')) {
      problems.push(rel + ' lacks the GENERATED banner (hand-edited?)');
    }
  }
  const recipes = path.join(ROOT, 'docs', 'RECIPES');
  if (!fs.existsSync(recipes) || fs.readdirSync(recipes).length === 0) {
    problems.push('docs/RECIPES/ missing or empty (audit A8)');
  }
  for (const rel of ['docs/GLOSSARY.md', 'docs/TEST_MAP.md']) {
    try {
      readRepo(rel);
    } catch (_err) {
      problems.push(rel + ' missing (audit A6/A7)');
    }
  }
  const pkg = JSON.parse(readRepo('package.json'));
  if (!pkg.scripts || !pkg.scripts['gen:schema']) {
    problems.push('package.json is missing the gen:schema script');
  }
  if (problems.length > 0) fail('generated-docs', problems.join('; '));
  else pass('generated-docs', generated.join(', ') + ' + GLOSSARY/TEST_MAP/RECIPES + gen:schema present');
})();

// 9. Engine enforcement claims: a document may not call an engine rule
// unenforced while that rule's module is in the tree. Added 2026-10-29 after
// the engine audit found six passages in the architecture doc still describing
// the four Decision 26 item B rules as unimplemented - sixteen days after
// Decision 45 (E8) shipped all four. That is the doc every agent reads first,
// and it was wrong in the one direction that causes a rule to be implemented
// twice. Scope is that document deliberately: it is the design baseline whose
// claims this check keeps honest, while OPEN_GAPS rows quote superseded claims
// on purpose and DEVELOPMENT_NOTES records what was believed then. Pure half:
// scripts/lib/enforcement-claims.js, tested by `npm run test:scripts`.
(function checkEnforcementClaims() {
  const rel = 'docs/engine/ARCHITECTURE.md';
  const hasModule = (modulePath) => fs.existsSync(path.join(ROOT, modulePath));
  let found;
  let missing;
  try {
    const {
      ENFORCED_RULES,
      findStaleEnforcementClaims,
      missingRegistryModules,
    } = require(path.join(ROOT, 'scripts', 'lib', 'enforcement-claims'));
    // Fail closed: a registry path that does not exist silently disables the
    // check for that rule, which is how the stale src/recommendation paths hid
    // the cooler-adequacy claim. A miss is a defect, never a deferral.
    missing = missingRegistryModules(ENFORCED_RULES, { hasModule });
    found = findStaleEnforcementClaims(readRepo(rel), { hasModule });
  } catch (err) {
    fail('engine-enforcement-claims', 'could not scan ' + rel + ': ' + err.message);
    return;
  }
  for (const rule of missing) {
    fail(
      'engine-enforcement-claims',
      'registry entry ' + rule.id + ' points at a missing module: ' + rule.module
    );
  }
  if (found.length === 0 && missing.length === 0) {
    pass('engine-enforcement-claims', rel + ': no claim contradicts an implementing module');
    return;
  }
  for (const problem of found) {
    fail(
      'engine-enforcement-claims',
      rel + ':' + problem.line + ' calls the ' + problem.rule + ' rule unenforced, but ' +
        problem.module + ' implements it'
    );
  }
})();

// 10. Live read-only structural checks (--live only).
//
// Includes the schema-digest freshness gate for the generated docs: the DB's
// structure (tables, columns, enums) is hashed and compared against a digest
// line embedded in docs/SCHEMA_REFERENCE.md. This is the CI-equivalent of
// `gen-schema-reference.js --check` for offline machines Ã¢ÂÂ the decision index
// gets this for free (its --check is DB-free); the schema reference cannot,
// so the digest is computed here read-only instead.
//
// DATA_STATE.md is deliberately NOT digest-gated: its figures (row counts,
// coverage) describe the instance and legitimately drift between generations.
// It is covered by the offline banner check above.
//
// The digest query + hash MUST stay in sync with gen-schema-reference.js
// (buildSchemaReference's digestRows block mirrors this one). If you change
// what the generator renders from the schema, change both.
function computeSchemaDigest(rows) {
  const crypto = require('crypto');
  const hash = crypto.createHash('sha256');
  for (const r of rows) hash.update(r.kind + '|' + r.a + '|' + r.b + '\n');
  return hash.digest('hex').slice(0, 16);
}

const DIGEST_MARKER = 'schema-digest:';

async function checkLive() {
  require('dotenv').config();
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    fail('live-connection', 'DATABASE_URL is not set');
    return;
  }
  let Client;
  try {
    Client = require('pg').Client; // eslint-disable-line global-require
  } catch (_err) {
    fail('live-connection', 'pg module not available');
    return;
  }
  const client = new Client({ connectionString: connectionString });
  try {
    await client.connect();
  } catch (err) {
    fail('live-connection', err.message);
    return;
  }
  try {
    const required = ['product', 'product_variant', 'cpu_spec', 'cooler_spec',
      'benchmark_result', 'component_assessment', 'scoring_model',
      'store', 'store_offer', 'price_history',
      'recommendation_profile', 'recommendation_query', 'recommendation_result',
      'build_candidate', 'build_component'];
    const res = await client.query(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'"
    );
    const have = new Set(res.rows.map((r) => r.table_name));
    const absent = required.filter((t) => !have.has(t));
    if (absent.length > 0) fail('live-tables', 'absent: ' + absent.join(', '));
    else pass('live-tables', required.length + ' core tables present');
    const counts = await client.query(
      'SELECT (SELECT count(*) FROM product) AS products,' +
      ' (SELECT count(*) FROM product_variant) AS variants,' +
      ' (SELECT count(*) FROM store_offer) AS offers,' +
      ' (SELECT count(*) FROM component_assessment) AS assessments,' +
      ' (SELECT count(*) FROM build_candidate) AS candidates'
    );
    const c = counts.rows[0];
    info('live-counts', 'products=' + c.products + ' variants=' + c.variants +
      ' offers=' + c.offers + ' assessments=' + c.assessments +
      ' build_candidates=' + c.candidates + ' (instance-specific, not asserted)');

    // Schema-digest freshness gate for docs/SCHEMA_REFERENCE.md.
    const digestRows = await client.query(
      // Tables + columns.
      "SELECT 'col' AS kind, table_name AS a, column_name || ':' || data_type || ':' || is_nullable AS b" +
      " FROM information_schema.columns WHERE table_schema = 'public'" +
      ' UNION ALL ' +
      // Enum vocabularies (typname + full ordered label list).
      "SELECT 'enum' AS kind, t.typname AS a, e.enumlabel AS b" +
      ' FROM pg_type t JOIN pg_enum e ON e.enumtypid = t.oid' +
      " JOIN pg_namespace n ON n.oid = t.typnamespace WHERE n.nspname = 'public'" +
      ' ORDER BY kind, a, b'
    );
    const liveDigest = computeSchemaDigest(digestRows.rows);
    let schemaRefText = null;
    try {
      schemaRefText = readRepo('docs/SCHEMA_REFERENCE.md');
    } catch (_err) {
      fail('schema-digest', 'docs/SCHEMA_REFERENCE.md missing (run `npm run gen:schema`)');
    }
    if (schemaRefText !== null) {
      const markerAt = schemaRefText.indexOf(DIGEST_MARKER);
      if (markerAt === -1) {
        fail('schema-digest', 'docs/SCHEMA_REFERENCE.md has no "' + DIGEST_MARKER + '" line; regenerate with `npm run gen:schema`');
      } else {
        const afterMarker = schemaRefText.slice(markerAt + DIGEST_MARKER.length, markerAt + DIGEST_MARKER.length + 40).trim();
        const docDigest = (afterMarker.match(/^[0-9a-f]+/) || [''])[0];
        if (docDigest !== liveDigest) {
          fail('schema-digest', 'docs/SCHEMA_REFERENCE.md is STALE: DB digest ' + liveDigest + ' != doc digest ' + docDigest + ' (run `npm run gen:schema`)');
        } else {
          pass('schema-digest', 'docs/SCHEMA_REFERENCE.md matches the live schema (' + liveDigest + ')');
        }
      }
    }
  } catch (err) {
    fail('live-queries', err.message);
  } finally {
    await client.end().catch(() => {});
  }
}

(async function main() {
  if (LIVE) await checkLive();
  else info('live-checks', 'skipped (offline mode); use --live for read-only DB checks');
  console.log('verify-docs: ' + (failures === 0 ? 'OK' : failures + ' FAILURE(S)') +
    (warnings === 0 ? '' : ', ' + warnings + ' warning(s)'));
  process.exit(failures === 0 ? 0 : 1);
})();

