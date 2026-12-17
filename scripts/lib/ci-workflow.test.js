'use strict';

// scripts/lib/ci-workflow.test.js - workflow wiring that must not drift.
//
// Part 1: the nightly assessment-age step CANNOT fail the job, and can never
// run on push/PR.
//
// Part 2: the api-image gate derives the core namespace list from the package
// entry. A hardcoded list drifted once (scoring was missing while core already
// published it), and a static list forces every extraction batch to edit this
// shared workflow. Derivation is pinned here so a future edit cannot quietly
// restore a literal list.
//
// Why this test exists: `check-assessment-age.js` reports a data property
// (assessment staleness) that nobody agreed to gate. Wiring it into CI without
// these assertions would be one `continue-on-error:` edit away from turning an
// ageing catalogue into a red nightly, and one copy/paste away from running it
// on every push.
//
// Two halves are deliberately kept apart:
//   * THIS file pins the WORKFLOW WIRING (job placement, continue-on-error,
//     the `set +e` + `::warning` guard, and that `--strict` is never passed);
//   * scripts/lib/assessment-age-cli.test.js pins the SCRIPT's own contract
//     (exit 0 without --strict, exit 1 with it, argument refusals).
// Neither alone is enough: a warning-only script still fails a job if a step
// propagates its status, and a warning-only step still fails a job if the script
// asserts.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const WORKFLOW = path.resolve(__dirname, '../../.github/workflows/ci.yml');
const IMAGE_WORKFLOW = path.resolve(__dirname, '../../.github/workflows/api-image.yml');
const PACKAGE_JSON = path.resolve(__dirname, '../../package.json');
const APP_PACKAGE_JSON = path.resolve(__dirname, '../../apps/offer-ingestion/package.json');
const APP_LOCKFILE = path.resolve(__dirname, '../../apps/offer-ingestion/package-lock.json');
const CORE_SNAPSHOT = path.resolve(
  __dirname,
  '../../packages/recommendation-core/test/export-surface.json'
);

function readWorkflow() {
  return fs.readFileSync(WORKFLOW, 'utf8').replace(/\r\n/g, '\n');
}

function readImageWorkflow() {
  return fs.readFileSync(IMAGE_WORKFLOW, 'utf8').replace(/\r\n/g, '\n');
}

// Split the workflow into job bodies so a step's JOB is asserted, not guessed
// from line order alone. Job keys sit at exactly two spaces of indentation.
function jobs(text) {
  const lines = text.split('\n');
  const jobsStart = lines.findIndex((line) => line === 'jobs:');
  assert.ok(jobsStart >= 0, 'ci.yml has a top-level jobs: key');
  const out = {};
  let current = null;
  for (let i = jobsStart + 1; i < lines.length; i++) {
    const jobKey = /^ {2}([A-Za-z0-9_-]+):\s*$/.exec(lines[i]);
    if (jobKey) {
      current = jobKey[1];
      out[current] = [];
      continue;
    }
    if (current) out[current].push(lines[i]);
  }
  return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, v.join('\n')]));
}

function stepBlock(jobText) {
  const lines = jobText.split('\n');
  const start = lines.findIndex((line) => line.includes('- name: Assessment age'));
  if (start < 0) return null;
  // A step ends at the next `      - ` (six-space list item) at the same depth.
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (/^ {6}- /.test(lines[i])) { end = i; break; }
  }
  return lines.slice(start, end).join('\n');
}

test('the assessment-age step runs in the nightly job only, never on push or PR', () => {
  const all = jobs(readWorkflow());
  assert.deepEqual(Object.keys(all).sort(),
    ['api-standalone', 'ephemeral-eval', 'ingestion', 'recurring-gates', 'unit-and-docs']);

  const nightly = stepBlock(all['recurring-gates']);
  assert.ok(nightly, 'recurring-gates carries the Assessment age step');

  // The push/PR job must not carry it at all - not the step, not the script.
  assert.equal(stepBlock(all['unit-and-docs']), null,
    'unit-and-docs (push/PR) must not run the assessment-age step');
  assert.equal(all['unit-and-docs'].includes('check-assessment-age.js'), false,
    'unit-and-docs (push/PR) must not invoke check-assessment-age.js');

  // The nightly job's own trigger is what keeps it off push/PR.
  assert.match(all['recurring-gates'], /if: github\.event_name == 'schedule' \|\| github\.event_name == 'workflow_dispatch'/);
});

test('the assessment-age step cannot fail the job', () => {
  const nightly = stepBlock(jobs(readWorkflow())['recurring-gates']);
  assert.ok(nightly);

  // Leg 1: GitHub ignores the step's exit status entirely.
  assert.match(nightly, /^\s+continue-on-error: true\s*$/m,
    'the step must carry continue-on-error: true');

  // Leg 2: the shell cannot propagate a non-zero exit, and a failure becomes an
  // annotation instead of a red step.
  assert.match(nightly, /^\s+set \+e\s*$/m, 'the run block must disable errexit');
  assert.match(nightly, /\|\|\s*echo "::warning /,
    'a non-zero exit must be converted into a ::warning annotation');

  // Leg 3: the escalation flag is never passed - `--strict` is the only way the
  // script itself exits 1 on stale evidence.
  assert.equal(/--strict/.test(nightly), false,
    'the nightly step must never pass --strict');

  // It is still gated on `npm ci` like its neighbours, so a failed install does
  // not produce a second, misleading failure - and, since step 6b, on the
  // apps/api install too.
  assert.match(nightly,
    /if: always\(\) && steps\.deps\.outcome == 'success' && steps\.api-deps\.outcome == 'success'/);

  // And it targets the read-only shared catalogue through a variable NAME, never
  // an inline connection string.
  assert.match(nightly, /--target=env:DATABASE_URL/);
  assert.match(nightly, /DATABASE_URL: \$\{\{ secrets\.DATABASE_URL \}\}/);
});

test('the api-image gate validates the shipped exports map, not barrels', () => {
  const text = readImageWorkflow();
  const snapshot = JSON.parse(fs.readFileSync(CORE_SNAPSHOT, 'utf8'));

  // The interface is the declared exports map, and the gate is the SAME module
  // the host suite runs: the container mounts scripts/lib read-only and calls
  // runContainerGate. No map logic is inlined here, so the two checks cannot
  // drift. (scripts/ is excluded from the image; the mount is why.)
  assert.ok(text.includes('-v "$GITHUB_WORKSPACE/scripts/lib:/core-check:ro"'),
    'the container gate must mount the shared contract read-only');
  assert.ok(text.includes("require('/core-check/core-approved-interface.js')"),
    'the container gate must require the shared contract');
  assert.ok(text.includes("runContainerGate('/app/packages/recommendation-core')"),
    'the container gate must run the shared container gate');
  assert.ok(text.includes('exports-map negatives OK ('),
    'the container log must report the negative self-checks');
  assert.ok(text.includes("result.negatives + '/6"),
    'the gate must report six rejected tampered maps');
  assert.equal(text.split('"scripts/lib/core-approved-interface.js"').length - 1, 2,
    'a change to the shared contract must trigger the image workflow on push and PR');

  // The rest of the gate is intact: the core manifest, the engine graph, and
  // the fact that apps/web is not shipped.
  assert.ok(text.includes('test -f /app/packages/recommendation-core/package.json'));
  assert.ok(text.includes("require('/app/apps/api/src/engine.js');"));
  assert.ok(text.includes('test ! -e /app/apps/web'));

  // No barrel-per-namespace assumption and no literal namespace list. Either
  // one is exactly the drift this test exists to prevent. Comments may explain
  // the removed assumption; executable lines may not contain it. The ONE
  // legitimate entry-point reference is the runtime package's own
  // `src/index.js`, which is a package entry, not a per-namespace barrel.
  const code = text.split('\n').filter((line) => !/^\s*#/.test(line)).join('\n');
  const indexRefs = code.split('\n').filter((line) => line.includes('/index.js')).map((l) => l.trim());
  assert.deepEqual(indexRefs, ['test -f /app/packages/recommendation-runtime/src/index.js'],
    'the only explicit entry-point path is the runtime package entry, never a namespace barrel');
  assert.equal(code.includes('for ns in $NAMESPACES'), false,
    'the namespace loop was replaced by the declared exports map');
  assert.equal(/const required = \[/.test(text), false,
    'the in-container namespace list must not be a literal array');
  for (const name of snapshot.exports) {
    for (const quote of ["'", '"']) {
      assert.equal(text.includes(quote + name + quote), false,
        'api-image.yml must not hardcode the namespace ' + quote + name + quote);
    }
  }
});

test('the api-image gate ships the runtime package and proves it loads (C7)', () => {
  const workflow = readImageWorkflow();
  const dockerfile = fs
    .readFileSync(path.resolve(__dirname, '../../apps/api/Dockerfile'), 'utf8')
    .replace(/\r\n/g, '\n');
  const ignore = fs
    .readFileSync(path.resolve(__dirname, '../../.dockerignore'), 'utf8')
    .replace(/\r\n/g, '\n');

  // The exact COPY pair, in this spelling: package.json (cheap layer) then src.
  // Anything broader would ship test/ and docs/, anything narrower would not
  // make `/app/packages/recommendation-runtime` loadable.
  assert.ok(dockerfile.includes(
    'COPY packages/recommendation-runtime/package.json ./packages/recommendation-runtime/package.json'
  ), 'the Dockerfile must copy the runtime manifest');
  assert.ok(dockerfile.includes(
    'COPY packages/recommendation-runtime/src ./packages/recommendation-runtime/src'
  ), 'the Dockerfile must copy the runtime src tree');
  assert.equal(dockerfile.includes('COPY packages/recommendation-runtime/test'), false,
    'the runtime tests must not be copied into the image');
  assert.equal(dockerfile.includes('COPY packages/recommendation-runtime/docs'), false,
    'the runtime docs must not be copied into the image');

  // Placement, which step 6b inverted. The runtime MANIFEST must precede the
  // install: apps/api declares the package as a `file:` dependency, so the
  // directory has to exist at ../../packages/recommendation-runtime before
  // `npm ci` runs - that is what makes npm create the relative link the final
  // stage then preserves. The SOURCE tree must follow it, because src is not an
  // install input and the install is the API own, run from /app/apps/api.
  const installAt = dockerfile.indexOf('npm ci --omit=dev');
  const manifestAt = dockerfile.indexOf('COPY packages/recommendation-runtime/package.json');
  const srcAt = dockerfile.indexOf(
    'COPY packages/recommendation-runtime/src ./packages/recommendation-runtime/src');
  assert.ok(installAt >= 0, 'the Dockerfile installs dependencies');
  assert.ok(dockerfile.includes('RUN cd apps/api && npm ci --omit=dev'),
    'the install must run from apps/api, from its own lockfile');
  assert.ok(manifestAt > 0 && manifestAt < installAt,
    'the file: manifest must precede npm ci, not follow it');
  assert.ok(srcAt > installAt, 'the runtime src tree must follow the install');

  // .dockerignore must keep `src` in and `test`/`docs` out. It already lists
  // `test` and `docs`; pinning them here makes the "compatible by accident"
  // state intentional, so a later edit cannot silently ship the harness.
  for (const excluded of ['test', 'docs']) {
    assert.ok(
      ignore.split('\n').map((l) => l.trim()).includes(excluded),
      '.dockerignore must keep excluding ' + excluded
    );
  }

  // Step 6b: a local `cd apps/api && npm ci` leaves a nested node_modules whose
  // file: links point OUT of the context. A bare `node_modules` entry does not
  // match it - patterns without a slash are anchored at the context root - so
  // the nested exclusion has to be the `**/` form.
  assert.match(ignore, /^\*\*\/node_modules$/m,
    '.dockerignore must exclude nested node_modules directories');

  // A runtime change must rebuild the image: both the push and pull_request
  // path filters need the package, and the workflow file itself stays a trigger.
  // Widened on purpose (review, 2026-12-13): `packages/**` covers the runtime
  // package - and every package the Dockerfile starts copying - without this
  // file having to grow a line per package.
  assert.equal(workflow.split('"packages/**"').length - 1, 2,
    'a package change must trigger api-image on push and PR');

  // The presence gate fails closed on absence, and the load gate actually
  // requires the package. Both are needed: a successful build proves only that
  // COPY did not error, not that the path is there or loadable.
  assert.ok(workflow.includes('test -f /app/packages/recommendation-runtime/package.json'));
  assert.ok(workflow.includes('test -f /app/packages/recommendation-runtime/src/index.js'));
  assert.ok(workflow.includes('test ! -e /app/packages/recommendation-runtime/test'));
  assert.ok(workflow.includes("require('/app/packages/recommendation-runtime')"));
  assert.ok(workflow.includes("require('/app/packages/recommendation-runtime/package.json')"));

  // It must NOT pin the runtime surface at W0. The package entry is empty and
  // the surface is a W1 contract; asserting keys now would fail the moment W1
  // publishes one, or worse, enshrine emptiness as the interface.
  assert.equal(/Object\.keys\(runtime\)\s*\.\s*(sort|deepEqual)/.test(workflow), false,
    'the W0 gate must not assert the runtime export keys');
  assert.equal(/assert\.deepEqual\(runtime/.test(workflow), false,
    'the W0 gate must not assert the runtime surface');
});

test('the runtime harness runs in unit-and-docs, with discovery before the runner', () => {
  const pkg = JSON.parse(fs.readFileSync(PACKAGE_JSON, 'utf8'));
  const script = pkg.scripts['test:runtime'];

  // One command, quoted glob expanded by Node (the same mechanism test:core
  // already proves on Node 22). assert-discovery.js exits 1 when a required
  // suite is absent, so a glob that matches nothing cannot pass vacuously.
  assert.equal(
    script,
    'node packages/recommendation-runtime/test/assert-discovery.js && node --test "packages/recommendation-runtime/test/*.test.js"'
  );

  const all = jobs(readWorkflow());
  assert.deepEqual(Object.keys(all).sort(),
    ['api-standalone', 'ephemeral-eval', 'ingestion', 'recurring-gates', 'unit-and-docs'],
    'the five-job architecture must not change');
  assert.ok(all['unit-and-docs'].includes('npm run test:runtime'),
    'unit-and-docs must run the runtime harness');
  assert.equal(all['recurring-gates'].includes('test:runtime'), false,
    'the nightly job must not duplicate the runtime harness');

  // The package's own script keeps the same order: discovery guard, then runner.
  assert.ok(script.indexOf('assert-discovery.js') < script.indexOf('node --test'));
});

test('the boundary lint runs in unit-and-docs, backed by a committed baseline', () => {
  const pkg = JSON.parse(fs.readFileSync(PACKAGE_JSON, 'utf8'));
  const script = pkg.scripts['lint:boundaries'];
  assert.ok(script, 'package.json declares lint:boundaries');
  assert.ok(script.includes('depcruise'), 'the script runs dependency-cruiser');
  assert.ok(script.includes('--ignore-known'), 'the script applies the known-violations baseline');

  // Removing the CI step (or moving it to the nightly job) must fail here, not
  // silently drop the boundary ratchet from every push and PR.
  const all = jobs(readWorkflow());
  assert.ok(all['unit-and-docs'].includes('npm run lint:boundaries'),
    'unit-and-docs must run the boundary lint');
  assert.equal(all['recurring-gates'].includes('lint:boundaries'), false,
    'the nightly job must not duplicate the boundary lint');

  // The baseline is what lets CI pass today; without it every known violation
  // would fail, and an empty file would silently disable the ratchet.
  const baseline = JSON.parse(
    fs.readFileSync(path.resolve(__dirname, '../../.dependency-cruiser-known-violations.json'), 'utf8')
  );
  assert.ok(Array.isArray(baseline) && baseline.length > 0,
    'the known-violations baseline must be committed and non-empty');
});

test('the ephemeral-eval job runs the golden harness on a throwaway postgres', () => {
  const all = jobs(readWorkflow());
  const job = all['ephemeral-eval'];
  assert.ok(job, 'ci.yml carries the ephemeral-eval job');

  // The service container is pinned: major version (Neon runs PostgreSQL 18)
  // and a readiness gate, so migrations never race a booting database.
  assert.match(job, /image: postgres:18/);
  assert.match(job, /pg_isready/);

  // Provisioning order: migrations through the test-db path (which never
  // appends to the tracked database/migration-applies.jsonl audit log), then
  // the full seed tail, then the harness under an explicit pin - after seed
  // 029 the default seed-minimal-v1@1.0.0 pin is INACTIVE and fails closed.
  const migrate = job.indexOf('node scripts/run-migrations.js --test-db');
  const seed = job.indexOf('node scripts/run-seeds.js');
  const evalRun = job.indexOf(
    'npm run eval:scenarios -- --model=launch-v2@2.5.0 --no-baseline --no-volatile');
  assert.ok(migrate > -1, 'the job applies migrations 001-023 via --test-db');
  assert.ok(seed > migrate, 'the seeds follow the migrations');
  assert.ok(evalRun > seed, 'the harness follows the seeds');

  // The seed apply must STATE its opt-in. The job's DATABASE_URL is loopback,
  // and the seeder no longer reads that as authorization (a local port can
  // forward anywhere), so a bare invocation here would exit 2 and stop the job.
  assert.ok(job.includes('node scripts/run-seeds.js --confirm-shared'),
    'the ephemeral seed apply must pass --confirm-shared: loopback is not an authorization');

  // One container, two host spellings: database-guard's getWriteTestDbUrl()
  // requires TEST_DATABASE_URL and DATABASE_URL to name DIFFERENT hosts, and
  // the ephemeral job must point at the service container, never at a secret -
  // that absence is what lets fork PRs run the harness.
  assert.match(job,
    /TEST_DATABASE_URL: postgres:\/\/postgres:ephemeral@localhost:5432\/morocco_eval/);
  assert.match(job,
    /DATABASE_URL: postgres:\/\/postgres:ephemeral@127\.0\.0\.1:5432\/morocco_eval/);
  assert.equal(job.includes('secrets.DATABASE_URL'), false,
    'the ephemeral job must not read the shared DATABASE_URL secret');
  assert.equal(job.includes('secrets.TEST_DATABASE_URL'), false,
    'the ephemeral job must not read the TEST_DATABASE_URL secret');

  // Push/PR only - the nightly job keeps its own TEST-branch gates.
  assert.match(job, /if: github\.event_name != 'schedule'/);

  // No other job duplicates the harness.
  assert.equal(all['unit-and-docs'].includes('eval:scenarios'), false,
    'unit-and-docs must not run the golden harness');
  assert.equal(all['recurring-gates'].includes('eval:scenarios'), false,
    'the nightly job must not run the golden harness');
});

test('the ephemeral-eval job runs the guarded DB suite after the golden harness', () => {
  const all = jobs(readWorkflow());
  assert.deepEqual(Object.keys(all).sort(),
    ['api-standalone', 'ephemeral-eval', 'ingestion', 'recurring-gates', 'unit-and-docs'],
    'the five-job architecture must not change');
  const job = all['ephemeral-eval'];
  assert.ok(job, 'ci.yml carries the ephemeral-eval job');

  // The guarded launcher, not a raw glob: run-db-tests.js is what fails fast on
  // a missing/shared target and refuses a zero-test run.
  const dbRun = job.indexOf('npm run test:api:db');
  assert.ok(dbRun > -1, 'ephemeral-eval must run the DB-backed API suite');

  // Order is load-bearing: eval-scenarios.js preflight FAILS while any unmarked
  // recommendation_query row exists, and the DB suite creates such rows.
  const evalRun = job.indexOf('npm run eval:scenarios');
  assert.ok(evalRun > -1 && dbRun > evalRun,
    'the DB suite must follow the golden harness, never precede it');

  // The job targets the service container through the pinned env pair only.
  // Comments may explain the absence; executable lines may not reintroduce it.
  const code = job.split('\n').filter((line) => !/^\s*#/.test(line)).join('\n');
  assert.equal(code.includes('API_ALLOW_SHARED'), false,
    'the ephemeral job must never opt into the shared database');
  assert.equal(code.includes('secrets.'), false,
    'the ephemeral job must not read any DB secret');

  // Locale parity with Neon: the stock image clusters en_US.utf8, whose
  // collation ignores punctuation at the primary level and orders
  // 'g-skill-...' AFTER 'gigabyte-...'. The catalogue keyset walk asserts
  // code-unit slug order (and Neon serves it), so a fresh ephemeral DB
  // provisioned with the image default fails catalog.db.test.js. Measured
  // 2026-11-22: 16 passed / 1 failed on en_US.utf8, 17/0 on C.UTF-8.
  assert.match(job, /POSTGRES_INITDB_ARGS: "--locale=C\.UTF-8"/,
    'the ephemeral cluster must init with C.UTF-8 collation to match Neon');

  // Placement: the DB-free job never runs it; the nightly TEST-branch run stays.
  assert.equal(all['unit-and-docs'].includes('test:api:db'), false,
    'unit-and-docs is DB-free and must not run the DB suite');
  assert.ok(all['recurring-gates'].includes('npm run test:api:db'),
    'the nightly TEST-branch DB suite must remain wired');
});

// The loader parity suite is the ONLY thing that compares the real loaders to
// the frozen loader fixtures, and it needs a fresh seeded database. Its wiring
// is therefore as load-bearing as the harness it follows: it must sit in the
// ephemeral job, after the harness and before the DB API suite, carry no
// secret, and stay out of the DB-free job. The script itself must keep pointing
// at the one file, and no DB-free script may start globbing test/golden.
function namedStep(jobText, name) {
  const lines = jobText.split('\n');
  const start = lines.findIndex((line) => line.includes('- name: ' + name));
  if (start < 0) return null;
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (/^ {6}- /.test(lines[i])) { end = i; break; }
  }
  return lines.slice(start, end).join('\n');
}

test('the ephemeral-eval job runs the loader parity suite after the harness', () => {
  const all = jobs(readWorkflow());
  assert.deepEqual(Object.keys(all).sort(),
    ['api-standalone', 'ephemeral-eval', 'ingestion', 'recurring-gates', 'unit-and-docs'],
    'the five-job architecture must not change');
  const job = all['ephemeral-eval'];
  assert.ok(job, 'ci.yml carries the ephemeral-eval job');

  // Exactly one occurrence, and only in the ephemeral job.
  assert.equal(job.split('npm run test:loaders:ephemeral').length - 1, 1,
    'ephemeral-eval must run the loader parity suite exactly once');
  assert.equal(all['unit-and-docs'].includes('test:loaders:ephemeral'), false,
    'unit-and-docs is DB-free and must not run the loader parity suite');
  assert.equal(all['recurring-gates'].includes('test:loaders:ephemeral'), false,
    'the nightly job must not run the loader parity suite');

  // Order: the harness (which refuses unmarked query rows) first, then the
  // loader suite (which creates and deletes its own), then the DB API suite.
  const harness = job.indexOf('npm run eval:scenarios');
  const loaders = job.indexOf('npm run test:loaders:ephemeral');
  const dbRun = job.indexOf('npm run test:api:db');
  assert.ok(harness > -1 && loaders > harness,
    'the loader suite must follow the golden harness');
  assert.ok(dbRun > -1 && dbRun > loaders,
    'the loader suite must precede the DB-backed API suite');

  // The step targets the service container only: no secret, no shared opt-in.
  // Comments may explain an absence; executable lines may not reintroduce it.
  const step = namedStep(job, 'Loader identity and order (ephemeral)');
  assert.ok(step, 'ephemeral-eval carries the Loader identity and order step');
  const code = step.split('\n').filter((line) => !/^\s*#/.test(line)).join('\n');
  assert.equal(code.includes('secrets.'), false,
    'the loader step must not read any DB secret');
  assert.equal(code.includes('API_ALLOW_SHARED'), false,
    'the loader step must never opt into the shared database');
  assert.ok(code.includes('run: npm run test:loaders:ephemeral'),
    'the step runs the package script, not an inline node invocation');

  // The script names exactly one file (so it cannot pass by discovering
  // nothing), that file exists, and no DB-free suite reaches into test/golden.
  const pkg = JSON.parse(fs.readFileSync(PACKAGE_JSON, 'utf8'));
  assert.equal(pkg.scripts['test:loaders:ephemeral'], 'node --test "test/golden/loaders.test.js"',
    'test:loaders:ephemeral must run exactly the one golden loader suite');
  assert.ok(fs.existsSync(path.resolve(__dirname, '../../test/golden/loaders.test.js')),
    'test/golden/loaders.test.js must exist');
  for (const name of ['test:unit', 'test:scripts', 'test:core', 'test:api',
    'test:runtime', 'test:database-guard', 'test:coverage']) {
    assert.equal(String(pkg.scripts[name]).includes('test/golden'), false,
      name + ' must not include test/golden');
  }
});

// Step 6b added a SECOND install to recurring-gates (`cd apps/api && npm ci`).
// The steps that opt into `always()` are exactly the ones that would otherwise
// run after ANY earlier failure - including that install's - and since 6b the
// DB suite resolves @morocco-pc/database-guard from apps/api/node_modules. A
// condition that names only the root install therefore reports a DB result from
// a tree whose packages never installed, which reads as a real signal. This test
// is the regression: drop `steps.api-deps.outcome == 'success'` from any of the
// three conditions and it fails, naming the condition.
test('every always() step in recurring-gates also requires the apps/api install', () => {
  const job = jobs(readWorkflow())['recurring-gates'];
  assert.ok(job, 'ci.yml carries the recurring-gates job');

  // The install the conditions must name, declared with the id they reference.
  assert.match(job,
    /- id: api-deps\n\s+name: Install apps\/api \(step 6b package specifiers\)\n\s+run: cd apps\/api && npm ci/,
    'recurring-gates must declare the apps/api install as `id: api-deps`');

  // Every step that runs regardless of earlier failures must require BOTH
  // installs. Three today: the DB suite, the round-trip band, the warning step.
  const guarded = job.split('\n').filter((line) => /^\s+if: always\(\)/.test(line));
  assert.ok(guarded.length >= 3,
    'the DB suite, the round-trip band and the assessment-age step carry if: always()');
  for (const line of guarded) {
    assert.ok(line.includes("steps.deps.outcome == 'success'"),
      'the condition must keep requiring the root install: ' + line.trim());
    assert.ok(line.includes("steps.api-deps.outcome == 'success'"),
      'the condition must require the apps/api install (step 6b): ' + line.trim());
  }

  // And the DB-backed suite itself is one of them, by name: a renamed or moved
  // step must not slip past the loop above by dropping its `always()`.
  const dbStep = namedStep(job, 'DB-backed API tests');
  assert.ok(dbStep, 'recurring-gates carries the DB-backed API tests step');
  assert.match(dbStep,
    /if: always\(\) && steps\.deps\.outcome == 'success' && steps\.api-deps\.outcome == 'success'/,
    'the DB-backed suite must wait for both installs');
});

// The other two DB-free jobs run no step with `always()`, so a failed install
// stops them at the next step and no condition can go stale. Pinned rather than
// assumed: if a future edit adds `if: always()` to either job, it must carry the
// same two-install condition, and this test is what says so.
test('unit-and-docs and ephemeral-eval carry no always() step', () => {
  const all = jobs(readWorkflow());
  for (const name of ['unit-and-docs', 'ephemeral-eval']) {
    assert.ok(all[name], 'ci.yml carries the ' + name + ' job');
    assert.deepEqual(
      all[name].split('\n').filter((line) => /^\s+if: always\(\)/.test(line)), [],
      name + ' must not opt a step into always()');
    assert.ok(all[name].includes('Install apps/api (step 6b package specifiers)'),
      name + ' must install apps/api before any step that loads apps/api/src');
  }
});

// RFC 12.3 PR B completed the separation: the CLI, the three gates and their
// seven suites live in apps/offer-ingestion, which installs from its OWN
// lockfile. The suites run in the dedicated `ingestion` job, not in
// unit-and-docs: a step beside the root install proves the app works NEXT TO the
// repository, which is exactly the claim PR B makes false. The five PR A suites
// keep their src/ paths because `verify:extraction` proves them there at batch
// `offer-ingestion-a`; moving them needs a provenance amendment, not an edit.
test('the offer-ingestion application runs in its own job, from its own lockfile', () => {
  const pkg = JSON.parse(fs.readFileSync(PACKAGE_JSON, 'utf8'));
  assert.equal(
    pkg.scripts['test:ingestion'],
    'node --test "apps/offer-ingestion/src/**/*.test.js" "apps/offer-ingestion/test/**/*.test.js"',
    'test:ingestion must run the module suites AND the moved CLI/gate suites'
  );

  // The package's own script is the same suite, so `cd apps/offer-ingestion &&
  // npm test` cannot drift from what CI runs, and the app keeps working without
  // the root manifest.
  const manifest = JSON.parse(
    fs.readFileSync(path.resolve(__dirname, '../../apps/offer-ingestion/package.json'), 'utf8')
  );
  assert.equal(manifest.scripts.test, 'node --test "src/**/*.test.js" "test/**/*.test.js"',
    'apps/offer-ingestion must run both its module suites and its gate suites');
  // RFC 12.3's target shape said `database-guard` only, because the diagram was
  // written before the CLI and the gates moved. The moved code requires three
  // packages and nothing else: the guard by its REAL scoped name (the one
  // apps/api declares and packages/database-guard publishes), plus `pg` and
  // `dotenv`, which the CLI and every gate load directly. The pin is exact in
  // both directions - a fourth dependency fails here.
  assert.deepEqual(Object.keys(manifest.dependencies || {}).sort(),
    ['@morocco-pc/database-guard', 'dotenv', 'pg'],
    'apps/offer-ingestion declares exactly the three packages its runtime requires');
  // Independently installable is a claim about a LOCKFILE, not a version range.
  assert.ok(fs.existsSync(APP_LOCKFILE),
    'apps/offer-ingestion must ship its own lockfile for `npm ci`');

  const all = jobs(readWorkflow());
  assert.deepEqual(Object.keys(all).sort(),
    ['api-standalone', 'ephemeral-eval', 'ingestion', 'recurring-gates', 'unit-and-docs'],
    'the five-job architecture must not change');

  const job = all['ingestion'];
  assert.ok(job, 'ci.yml carries the ingestion job');
  assert.match(job, /run: cd apps\/offer-ingestion && npm ci/,
    'the ingestion job installs the application from its own lockfile');
  assert.match(job, /run: cd apps\/offer-ingestion && npm test/,
    'the ingestion job runs the application own suites');
  assert.match(job, /if: github\.event_name != 'schedule'/,
    'the ingestion job runs on push/PR, not only on the schedule');
  assert.equal(job.includes('secrets.'), false,
    'the ingestion job is DB-free and reads no secret');

  assert.equal(all['unit-and-docs'].includes('test:ingestion'), false,
    'unit-and-docs must not run the app suite beside the root install');
  assert.equal(all['recurring-gates'].includes('test:ingestion'), false,
    'the nightly job must not duplicate the ingestion suite');

  // The suite's files are the five suites the extraction moved, and the run is
  // not vacuous: a glob that matched nothing would exit 0.
  const appRoot = path.resolve(__dirname, '../../apps/offer-ingestion/src');
  const suites = ['listings.test.js', 'matching.test.js', 'plan.test.js',
    'promotion.test.js', path.join('adapters', 'manual.test.js')];
  for (const suite of suites) {
    assert.ok(fs.existsSync(path.join(appRoot, suite)),
      'the extracted suite must exist: ' + suite);
  }

  // PR B's own files: the CLI, the three gates and the seven suites that left
  // scripts/lib. A glob that silently stopped matching is the failure this pins.
  const appDir = path.resolve(__dirname, '../../apps/offer-ingestion');
  for (const relative of [
    path.join('bin', 'ingest-offers.js'),
    path.join('gates', 'check-offer-freshness.js'),
    path.join('gates', 'check-offer-provenance.js'),
    path.join('gates', 'check-offer-coverage.js'),
    'README.md',
    path.join('test', 'import-boundary.test.js'),
    path.join('test', 'ingest-offers-cli.test.js'),
    path.join('test', 'ingest-args.test.js'),
    path.join('test', 'offer-freshness.test.js'),
    path.join('test', 'offer-provenance.test.js'),
    path.join('test', 'offer-provenance-cli.test.js'),
    path.join('test', 'offer-coverage.test.js'),
    path.join('test', 'offer-coverage-cli.test.js'),
    path.join('test', 'target-digest.test.js'),
  ]) {
    assert.ok(fs.existsSync(path.join(appDir, relative)),
      'apps/offer-ingestion must carry: ' + relative);
  }
});

// --- CI diet (2026-12-12) ----------------------------------------------------
//
// The extraction evidence - six L2 characterization replays and seven ownership
// audits - reads GIT HISTORY and the committed fixtures. It now runs on a
// push/PR only when an extraction path is in the change, and unconditionally in
// recurring-gates (nightly or workflow_dispatch).
//
// THIS IS THE PIN THAT MAKES THE DIET SAFE, and it pins both directions:
//   * a step that LOST its scope condition is back on every doc-only push,
//     which is the diet's whole point gone without a red gate to say so;
//   * a step that vanished from recurring-gates is a SILENT DELETION, the risk
//     the diet carries - a gate that no longer runs anywhere reads exactly like
//     a gate that passes.
// Both fail here, by name.
const MOVED_EVIDENCE = [
  'Extraction characterization (L2, frozen fixture)',
  'Extraction characterization (L2, assembly fixture)',
  'Extraction characterization (L2, ranking fixture)',
  'Extraction characterization (L2, retention fixture)',
  'Extraction characterization (L2, scoring fixture)',
  'Extraction characterization (L2, explanation fixture)',
  'Extraction test ownership (immutable PR2 baseline)',
  'Extraction test ownership (assembly baseline)',
  'Extraction test ownership (ranking baseline)',
  'Extraction test ownership (retention baseline)',
  'Extraction test ownership (scoring baseline)',
  'Extraction test ownership (explanation baseline)',
  'Extraction test ownership (offer-ingestion baseline)',
];

const SCOPE_CONDITION = "if: steps.extraction-scope.outputs.run == 'true'";

// The single `run:` line of a step block, trimmed, so the two copies of a moved
// step can be compared by what they DO and not only by what they are called.
function runCommand(step) {
  const match = /^\s+run: (.+)$/m.exec(step);
  return match ? match[1].trim() : null;
}

test('the extraction evidence is path-scoped on push/PR and unconditional nightly', () => {
  const all = jobs(readWorkflow());
  const pushJob = all['unit-and-docs'];
  const nightly = all['recurring-gates'];
  assert.ok(pushJob && nightly);

  // The decision step itself. Its FAIL-SAFE DIRECTION is the load-bearing part:
  // when it cannot tell what changed it must RUN the gates. A scope filter that
  // fails closed would turn an unreadable diff into a silent pass.
  const scope = namedStep(pushJob, 'Scope the extraction evidence to this change');
  assert.ok(scope, 'unit-and-docs must carry the scope decision step');
  assert.match(scope, /id: extraction-scope/);
  for (const failSafe of ['no usable base', 'git diff failed', 'empty diff']) {
    assert.ok(scope.includes(failSafe),
      'the scope step must fail safe to run=true on: ' + failSafe);
  }
  assert.ok(scope.includes('merge-base origin/master HEAD'),
    'a branch push must be diffed against its merge base, not only the last push');
  assert.ok(scope.includes('github.event.pull_request.base.sha'),
    'a PR must be diffed against its base, cumulatively');

  // The scope is a REGEX, and its existence proves nothing: it must cover the
  // path roots this evidence depends on, and it must stay narrow enough that a
  // doc-only change still skips it. Both directions, on the same pattern.
  const scopePattern = /scope='(\^[^']+)'/.exec(scope);
  assert.ok(scopePattern, 'the scope step must define its path regex in `scope=`');
  const scopeRe = new RegExp(scopePattern[1]);
  for (const changed of [
    'packages/recommendation-core/src/scoring/build-score.js',
    'src/recommendation/engine.js',
    'apps/offer-ingestion/gates/check-offer-freshness.js',
    'fixtures/pr3/ranking.json',
    'extraction-manifest.json',
    'scripts/characterize-pr4.js',
    'scripts/verify-pr2-provenance.js',
    'scripts/audit-pr2-test-ownership.js',
    'scripts/lib/extraction-manifest.js',
    'scripts/lib/test-ownership-scan.js',
    'scripts/lib/ci-workflow.test.js',
    '.github/workflows/ci.yml',
  ]) {
    assert.ok(scopeRe.test(changed), 'the scope must cover: ' + changed);
  }
  for (const untouched of [
    'docs/development/extraction-workflow.md',
    'apps/api/src/server.js',
    'apps/web/src/app/page.tsx',
    'CONTEXT.md',
    'packages/recommendation-core/docs/ARCHITECTURE.md',
    'packages/recommendation-core/README.md',
    'packages/recommendation-core/AGENTS.md',
    'packages/recommendation-runtime/docs/ORCHESTRATOR_ENTRY_POINTS.md',
    'packages/database-guard/README.md',
    'apps/offer-ingestion/docs/PIPELINE_DESIGN.md',
    'apps/offer-ingestion/docs/recipes/import-offers.md',
    'apps/offer-ingestion/README.md',
    'apps/offer-ingestion/AGENTS.md',
    'apps/api/README.md',
    'database/README.md',
  ]) {
    assert.equal(scopeRe.test(untouched), false, 'the scope must not cover: ' + untouched);
  }

  for (const name of MOVED_EVIDENCE) {
    const pushed = namedStep(pushJob, name);
    assert.ok(pushed, 'unit-and-docs lost the step: ' + name);
    assert.ok(pushed.includes(SCOPE_CONDITION),
      'the push/PR copy must carry the scope condition: ' + name);

    const night = namedStep(nightly, name);
    assert.ok(night, 'recurring-gates lost the moved step: ' + name);
    assert.equal(night.includes('extraction-scope'), false,
      'the nightly copy must run unconditionally: ' + name);
    // Placement alone only covers the data gates: a failed secret assertion or
    // a failed install would still skip a step with the default condition.
    // Not `always()`: in this job that form is reserved for the steps that need
    // both installs (pinned above). These need neither, so `!cancelled()` says
    // exactly what is meant - run even after an earlier failure.
    assert.ok(night.includes('if: ${{ !cancelled() }}'),
      'the nightly copy must run even when an earlier step failed: ' + name);

    // Same NAME is not the guarantee - same COMMAND is. Without this, an edit
    // could keep a name in both jobs and change its command or its immutable
    // baseline, and this pin would stay green while the two copies diverged.
    const pushRun = runCommand(pushed);
    assert.ok(pushRun, 'the push/PR copy must run a command: ' + name);
    assert.equal(runCommand(night), pushRun,
      'the two copies must run the same command: ' + name);
  }

  // Exactly the moved steps are scoped - no more. A condition pasted onto a
  // suite would quietly stop running the tests the diet never touched.
  const scoped = pushJob.split('\n').filter((line) => line.trim() === SCOPE_CONDITION);
  assert.equal(scoped.length, MOVED_EVIDENCE.length,
    'exactly the moved evidence may be scoped, and nothing else');

  // The gates the diet must NOT touch. verify:extraction is provenance (L3),
  // not characterization: it stays on every push, unconditionally.
  const provenance = namedStep(pushJob, 'Extraction provenance (L3, manifest baseline)');
  assert.ok(provenance, 'unit-and-docs must keep verify:extraction');
  assert.equal(provenance.includes('extraction-scope'), false,
    'verify:extraction (provenance) must keep running on every push');
  for (const command of [
    'npm run test:unit',
    'npm run test:scripts',
    'npm run lint:boundaries',
    'npm run test:database-guard',
    'npm run test:core',
    'npm run test:runtime',
    'npm run test:api',
    'npm run check:contract',
    'node scripts/gen-decision-index.js --check',
    'npm run check:doc-links',
    'node scripts/verify-docs.js --offline',
  ]) {
    assert.ok(pushJob.includes(command), 'unit-and-docs must keep: ' + command);
  }
  assert.equal(pushJob.includes('node scripts/check-openapi-compatibility.js --base=origin/master'),
    true, 'unit-and-docs must keep the OpenAPI compatibility gate on every push');
});

test('the nightly copy of the moved evidence precedes the data gates', () => {
  const nightly = jobs(readWorkflow())['recurring-gates'];
  assert.ok(nightly);

  // A step without `if: always()` is SKIPPED once an earlier step fails, and
  // this job is red at offer freshness (2026-12-12 nightly: step 7 failed and
  // steps 8-11 were skipped). Placed after it, the moved evidence would never
  // report at all on a red night - the opposite of what the diet promises.
  const freshness = nightly.indexOf('check-offer-freshness.js');
  assert.ok(freshness > 0, 'recurring-gates must still run the freshness gate');
  for (const name of MOVED_EVIDENCE) {
    const at = nightly.indexOf('- name: ' + name);
    assert.ok(at > 0, 'recurring-gates lost the moved step: ' + name);
    assert.ok(at < freshness,
      'a red data gate must not hide the moved evidence: ' + name);
  }
});

// --- Nightly repair (2026-12-13) ---------------------------------------------
//
// The recurring-gates checkout was shallow (checkout@v4 default depth 1), so
// the seven ownership audits failed with "--base=<sha> is not a commit in this
// repository" (dispatch run 49081738031 on bfcc7b3) and the five UNNAMED data
// gates behind them were SKIPPED. Two pins: full history on the nightly
// checkout, and !cancelled() on each data gate so one red step can never hide
// the other four again. The data gates stay UNNAMED on purpose: GitHub displays
// their run command, and adding name: would change the displayed step identity.

const DATA_GATES = [
  'node apps/offer-ingestion/gates/check-offer-freshness.js --target=env:DATABASE_URL --fail-days=14',
  'node apps/offer-ingestion/gates/check-offer-provenance.js --target=env:DATABASE_URL',
  'node scripts/check-catalog-identity.js',
  'node scripts/check-deferred-rules.js',
  'node scripts/verify-migrations-replay.js --test-db',
];

// The data gates are unnamed: the exact `- run:` line IS the identity. Same
// boundary rule as namedStep (next six-space list item). runCommand() cannot
// locate these - its regex anchors on `run:` preceded only by whitespace, and
// here the line begins `- run:`.
function runStep(jobText, command) {
  const lines = jobText.split('\n');
  const start = lines.findIndex((line) => line === '      - run: ' + command);
  if (start < 0) return null;
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (/^ {6}- /.test(lines[i])) { end = i; break; }
  }
  return lines.slice(start, end).join('\n');
}

test('the recurring-gates checkout fetches the full history the ownership audits need', () => {
  const all = jobs(readWorkflow());
  const nightly = all['recurring-gates'];
  assert.ok(nightly, 'ci.yml carries the recurring-gates job');
  assert.match(nightly,
    /- uses: actions\/checkout@v4\n\s+with:\n\s+fetch-depth: 0/,
    'the nightly checkout must fetch full history: the ownership audits diff against immutable baseline SHAs a depth-1 clone does not contain');
  // The push/PR job runs the same audits plus the origin/master compatibility
  // gate; its full-history checkout is why they work there.
  assert.match(all['unit-and-docs'],
    /- uses: actions\/checkout@v4\n\s+with:\n\s+fetch-depth: 0/,
    'unit-and-docs must keep its full-history checkout');
});

test('the five data gates run even when an earlier step failed', () => {
  const nightly = jobs(readWorkflow())['recurring-gates'];
  assert.ok(nightly);
  for (const command of DATA_GATES) {
    const step = runStep(nightly, command);
    assert.ok(step, 'recurring-gates lost (or renamed) the data gate: ' + command);
    // Not always(): in this job that form is reserved for steps that need BOTH
    // installs (pinned above). The data gates use the same !cancelled() form as
    // the thirteen evidence steps. Comments are stripped first: the inter-step
    // prose below the replay gate quotes `always()` and is not a condition.
    const gateCode = step.split('\n').filter((line) => !/^\s*#/.test(line)).join('\n');
    assert.ok(gateCode.includes('if: ${{ !cancelled() }}'),
      'an earlier red step must not hide this data gate: ' + command);
    assert.equal(/if: always\(\)/.test(gateCode), false,
      'the data gate must use !cancelled(), not always(): ' + command);
  }
  // Exactly the thirteen evidence steps plus the five data gates carry the
  // condition - a paste onto an install or the secret assertion would change
  // what a failed install means. Comments may quote it; executable lines count.
  const code = nightly.split('\n').filter((line) => !/^\s*#/.test(line));
  const unconditional = code.filter((line) => line.trim() === 'if: ${{ !cancelled() }}');
  assert.equal(unconditional.length, MOVED_EVIDENCE.length + DATA_GATES.length,
    'exactly the moved evidence and the five data gates may carry !cancelled()');
});

test('recurring-gates installs apps/offer-ingestion before the offer gates', () => {
  const all = jobs(readWorkflow());
  const nightly = all['recurring-gates'];
  assert.ok(nightly);

  // The offer-freshness gate resolves @morocco-pc/database-guard by PACKAGE
  // SPECIFIER (apps/offer-ingestion/src/target-digest.js:23, a file: dependency),
  // which Node finds only from the app's own node_modules. Runs 49008213145
  // (2026-12-12) and 49170098048 (2026-12-13) failed the gate with
  // MODULE_NOT_FOUND without this install. Pinned with the id-first regex the
  // apps/api install uses - namedStep cannot see a step whose list line is
  // `- id:`.
  assert.match(nightly,
    /- id: oi-deps\n\s+name: Install apps\/offer-ingestion \(offer gate package specifiers\)\n\s+run: cd apps\/offer-ingestion && npm ci/,
    'recurring-gates must install apps/offer-ingestion from its own lockfile');

  // The ingestion job keeps its own install: recurring-gates added a copy, it did
  // not move the step.
  assert.match(all['ingestion'],
    /- name: Install apps\/offer-ingestion\n\s+run: cd apps\/offer-ingestion && npm ci/,
    'the ingestion job must keep its apps/offer-ingestion install');

  // Position: the install must precede the freshness gate it serves - an install
  // after the gates fixes nothing. The `- run: ` prefix keeps the search on the
  // gate's step line, not on prose quoting the command.
  const at = nightly.indexOf('- id: oi-deps');
  const gate = nightly.indexOf('- run: ' + DATA_GATES[0]);
  assert.ok(at > 0 && gate > 0 && at < gate,
    'the apps/offer-ingestion install must sit before the offer freshness gate');

  // A plain install carries no condition: an `if:` here (always() or
  // !cancelled()) would let a failed install produce a gate error that reads
  // like a data result. The exact-count pin above refuses the !cancelled() form;
  // this refuses every form.
  const lines = nightly.split('\n');
  const start = lines.findIndex((line) => line.trim() === '- id: oi-deps');
  assert.ok(start > 0);
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (/^ {6}- /.test(lines[i])) { end = i; break; }
  }
  const step = lines.slice(start, end).filter((line) => !/^\s*#/.test(line));
  assert.equal(step.some((line) => /^\s+if:/.test(line)), false,
    'the offer-ingestion install step must carry no condition');
});

test('the image workflow builds nightly and rebuilds on a contract change', () => {
  const text = readImageWorkflow();

  // A contract change can change what the image serves, so it must rebuild on
  // push and on PR - exactly twice, like every other path in the two lists.
  assert.equal(text.split('"contract/**"').length - 1, 2,
    'contract/** must trigger api-image on push and on PR');
  assert.equal(text.split('"apps/api/Dockerfile"').length - 1, 2,
    'the image triggers must stay path-filtered on push and PR');

  // The compensating control for the path filters: a nightly build, which a
  // path filter cannot express. `paths` does not apply to a scheduled run.
  assert.match(text, /^\s+schedule:\n\s+- cron: "[0-9]+ [0-9]+ \* \* \*"/m,
    'api-image must build nightly');
  assert.match(text, /^\s+workflow_dispatch:/m,
    'api-image must stay dispatchable by hand');

  // Only an IMAGE INPUT may trigger a rebuild. The Dockerfile installs from
  // apps/api/package-lock.json and copies the three package directories; the
  // root manifests, render.yaml and src/recommendation/** are not in the image.
  for (const trigger of ['apps/api/Dockerfile', '.dockerignore', 'apps/api/**',
    'packages/**', 'contract/**', '.github/workflows/api-image.yml']) {
    assert.equal(text.split('"' + trigger + '"').length - 1, 2,
      'api-image must trigger on push and PR for: ' + trigger);
  }
  // The three package paths ARE image inputs, through `packages/**`. They are
  // listed here only to prove the old explicit patterns are gone, so this check
  // does not claim those paths are excluded.
  for (const notExplicitTrigger of ['src/recommendation/**', 'package.json',
    'package-lock.json', 'render.yaml', 'packages/recommendation-core/**',
    'packages/recommendation-runtime/**', 'packages/database-guard/**']) {
    assert.equal(text.split('"' + notExplicitTrigger + '"').length - 1, 0,
      'api-image must not list the old explicit trigger: ' + notExplicitTrigger);
  }
});
