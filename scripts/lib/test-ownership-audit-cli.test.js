'use strict';

// scripts/lib/test-ownership-audit-cli.test.js - the ownership audit's BASELINE
// SELECTION is evidence, so it is tested rather than assumed.
//
// What is pinned:
//   * the default baseline is the manifest's PR 2 batch baseline, printed in
//     full so a run is reproducible;
//   * --base=<ref> selects another revision explicitly, and the resolved SHA is
//     what the before-counts were read from;
//   * a base that cannot be resolved, is not an ancestor of HEAD, or does not
//     contain a baseline test file FAILS closed - it is never measured as an
//     empty file and never reported as a clean relocation;
//   * moved/stayed rows keep identical test and assertion counts, and split rows
//     keep identical assertion counts, so the audit cannot pass by dropping
//     assertions it used to count.
//
// DB-free, dependency-free, read-only. The audit itself delegates the L2/L3
// claims to scripts/verify-pr2-provenance.js, which the provenance suite covers.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');

const { REPO_ROOT, loadManifest, manifestFile } = require('./extraction-manifest');

const SCRIPT = path.resolve(__dirname, '..', 'audit-pr2-test-ownership.js');
const { countDeclarations } = require(SCRIPT);
const PR2_BASELINE = 'afccc671dae5abe6df80ad56dfcbc231d7947c7a';

function git(args) {
  return execFileSync('git', args, { cwd: REPO_ROOT, encoding: 'utf8' }).trim();
}

function run(args) {
  return spawnSync(process.execPath, [SCRIPT, ...args], { cwd: REPO_ROOT, encoding: 'utf8' });
}

// Run the audit IN PROCESS with an injected inventory and captured output, so a
// negative case can assert the exit code and the exact failure line. main()
// takes the inventory as an argument and there is no CLI flag for it, so the
// gate CI runs always measures the committed inventory.
function runMain(args, rows, provenance) {
  const audit = require(SCRIPT);
  const stdout = [];
  const stderr = [];
  const writeStdout = process.stdout.write;
  const writeStderr = process.stderr.write;
  process.stdout.write = (chunk) => { stdout.push(String(chunk)); return true; };
  process.stderr.write = (chunk) => { stderr.push(String(chunk)); return true; };
  try {
    return {
      status: audit.main(args, rows, provenance),
      stdout: stdout.join(''),
      stderr: stderr.join(''),
    };
  } finally {
    process.stdout.write = writeStdout;
    process.stderr.write = writeStderr;
  }
}

// Most cases exercise the audit's own argument, inventory and accounting rules,
// not the delegated Git-history scan. They run in process with a passing
// provenance runner; the dedicated delegation test below still drives the real
// CLI and the real scripts/verify-pr2-provenance.js subprocess end to end.
function runStubbed(args, rows) {
  return runMain(args, rows, () => ({ status: 0 }));
}

function tableRows(stdout) {
  const rows = [];
  const pattern = /^\| (moved|stayed|split|retired) \| (.+?) \| (\d+) -> (\d+) \| (\d+) -> (\d+) \|/gm;
  let match;
  while ((match = pattern.exec(stdout)) !== null) {
    rows.push({
      kind: match[1],
      location: match[2],
      testsBefore: Number(match[3]),
      testsAfter: Number(match[4]),
      assertsBefore: Number(match[5]),
      assertsAfter: Number(match[6]),
    });
  }
  return rows;
}

test('the default baseline is the manifest PR 2 batch baseline', () => {
  const result = runStubbed([]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, new RegExp('^baseline: ' + PR2_BASELINE + '$', 'm'));
  assert.match(result.stdout, /^baseline source: manifest batch step-4b-pr2 \(default\)$/m);
  assert.ok(result.stdout.includes('files: 19 (moved 11, stayed 5, split 0, added 3)'), result.stdout);
  // The offer-ingestion batch is a SEVENTH, tagged inventory: its five rows must
  // not join PR 2's measured set (docs/development/extraction-workflow.md §4), so PR 2 keeps the 19 files it measured before that batch existed.
  const audit = require(SCRIPT);
  assert.equal(audit.INVENTORIES.pr2.length, 20, 'PR 2 measures 19 files plus its own retirement');
  assert.equal(audit.INVENTORIES.ingest.length, 5, 'the ingestion batch has its own five-row inventory');
  assert.match(result.stdout, /audit: PASS/);
});

test('the default baseline is the same commit the L2 fixture was captured at', () => {
  const result = runStubbed([]);
  assert.equal(result.status, 0, result.stderr);
  const fixtureSha = JSON.parse(
    require('node:fs').readFileSync(
      path.join(REPO_ROOT, 'packages/recommendation-core/test/fixtures/pr2-characterization.json'),
      'utf8'
    )
  ).provenance.baseline_sha;
  assert.equal(fixtureSha, PR2_BASELINE);
  assert.match(result.stdout, new RegExp('^baseline: ' + fixtureSha + '$', 'm'));
});

test('moved and stayed rows keep their counts, and split rows keep their assertions', () => {
  const result = runStubbed(['--base=' + PR2_BASELINE]);
  assert.equal(result.status, 0, result.stderr);

  const rows = tableRows(result.stdout);
  const moved = rows.filter((row) => row.kind === 'moved');
  const stayed = rows.filter((row) => row.kind === 'stayed');
  const split = rows.filter((row) => row.kind === 'split');
  assert.equal(moved.length, 11);
  assert.equal(stayed.length, 5);
  assert.equal(split.length, 0, 'step 6c retired the split runtime half; the core owner keeps it');

  for (const row of [...moved, ...stayed]) {
    assert.equal(row.testsAfter, row.testsBefore, 'test count changed for ' + row.location);
    assert.equal(row.assertsAfter, row.assertsBefore, 'assertion count changed for ' + row.location);
  }
  for (const row of split) {
    assert.equal(row.assertsAfter, row.assertsBefore, 'a split dropped assertions in ' + row.location);
  }

  assert.match(result.stdout, /reconciliation: .*: PASS/);
  assert.match(result.stdout, /nothing is unaccounted for/);
});

test('--base selects another revision explicitly and prints the resolved SHA', () => {
  const explicit = git(['rev-parse', '581ee73']);
  const result = runStubbed(['--base=581ee73']);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, new RegExp('^baseline: ' + explicit + '$', 'm'));
  assert.match(result.stdout, /^baseline source: --base=581ee73$/m);
  assert.notEqual(explicit, PR2_BASELINE);
});

test('an unresolvable --base is refused', () => {
  const result = run(['--base=definitely-not-a-commit']);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /audit: FAIL/);
  assert.match(result.stderr, /is not a commit in this repository/);
});

test('a --base that cannot contain the baseline inventory fails closed', () => {
  const result = runStubbed(['--base=HEAD']);
  assert.equal(result.status, 1);
  assert.match(
    result.stderr,
    /has no file at src\/recommendation\/candidates\/candidates\.test\.js, so this row cannot be measured/
  );
});

test('--base without a value is an argument error', () => {
  const result = run(['--base=']);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /--base= needs a git reference/);
  assert.match(result.stderr, /usage: node scripts\/audit-pr2-test-ownership\.js/);
});

// The PR 2 inventory is defined by the ABSENCE of a batch tag, not by a list of
// the tags to exclude. This is the regression that keeps it that way: a batch
// appended by a future extraction PR (step-4b-pr8) must not become a PR 2 row
// merely because the filter never named it.
test('a batch tag the inventory has never seen cannot leak into PR 2', () => {
  const audit = require(SCRIPT);

  const future = {
    batch: 'step-4b-pr8',
    kind: 'moved',
    baseline: 'src/recommendation/scoring/scoring.test.js',
    current: 'packages/recommendation-core/test/scoring.test.js',
  };

  for (const row of audit.INVENTORIES.pr2) {
    if (row.kind === 'retired') {
      // The one tagged row PR 2 may carry: the file this batch deleted (R-33).
      // Any other tag here would be a later batch leaking in.
      assert.equal(
        row.batch,
        audit.PR2_BATCH,
        'PR 2 carries only its own retirements among tagged rows: ' + (row.current || row.baseline)
      );
    } else {
      assert.equal(row.batch, undefined, 'PR 2 carries only untagged rows: ' + (row.current || row.baseline));
    }
  }

  const rowsWithFuture = [...audit.INVENTORY, future];
  assert.equal(
    audit.selectInventoryRows(rowsWithFuture, 'pr2').includes(future),
    false,
    'a hypothetical future batch (step-4b-pr8) leaked into PR 2'
  );
  assert.deepEqual(
    audit.selectInventoryRows(rowsWithFuture, 'pr2'),
    audit.INVENTORIES.pr2,
    'a row PR 2 does not own must not change the PR 2 inventory'
  );
  for (const name of Object.keys(audit.INVENTORIES)) {
    assert.deepEqual(
      audit.selectInventoryRows([future], name),
      [],
      'an unknown batch must not be reachable from inventory ' + name
    );
  }
});

// A `retired` row records a file this batch deleted. It is the one kind whose
// current file must be ABSENT, so its presence rule is tested directly: a
// retired file that still exists (or a retired row with no recorded reason)
// must fail rather than pass as a normal row.
test('retired rows: a recorded reason with an absent file passes', () => {
  const audit = require(SCRIPT);
  const entry = {
    kind: 'retired',
    batch: 'step-4b-pr8',
    baseline: 'src/recommendation/scoring/scoring.test.js',
    current: 'src/recommendation/scoring/scoring.test.js',
    reason: 'superseded by the moved scoring tests',
  };
  assert.deepEqual(audit.inventoryPresenceFailures(entry, false), []);
});

test('retired rows: a missing reason fails', () => {
  const audit = require(SCRIPT);
  const entry = {
    kind: 'retired',
    batch: 'step-4b-pr8',
    baseline: 'src/recommendation/scoring/scoring.test.js',
    current: 'src/recommendation/scoring/scoring.test.js',
  };
  const failures = audit.inventoryPresenceFailures(entry, false);
  assert.equal(failures.length, 1);
  assert.match(failures[0], /no recorded reason/);
});

test('retired rows: a file that still exists fails', () => {
  const audit = require(SCRIPT);
  const entry = {
    kind: 'retired',
    batch: 'step-4b-pr8',
    baseline: 'src/recommendation/scoring/scoring.test.js',
    current: 'src/recommendation/scoring/scoring.test.js',
    reason: 'superseded by the moved scoring tests',
  };
  const failures = audit.inventoryPresenceFailures(entry, true);
  assert.equal(failures.length, 1);
  assert.match(failures[0], /still exists; a retired file must be deleted/);
});

test('retired rows: a missing or blank batch tag fails', () => {
  const audit = require(SCRIPT);
  for (const batch of [undefined, '', '   ']) {
    const entry = {
      kind: 'retired',
      batch,
      baseline: 'src/recommendation/scoring/scoring.test.js',
      current: 'src/recommendation/scoring/scoring.test.js',
      reason: 'superseded by the moved scoring tests',
    };
    const failures = audit.inventoryPresenceFailures(entry, false);
    assert.equal(failures.length, 1, 'batch ' + JSON.stringify(batch));
    assert.match(failures[0], /no batch tag; a retired row must name the batch that deleted it/);
  }
});

test('retired rows: a whitespace-only reason fails', () => {
  const audit = require(SCRIPT);
  const entry = {
    kind: 'retired',
    batch: 'step-4b-pr8',
    baseline: 'src/recommendation/scoring/scoring.test.js',
    current: 'src/recommendation/scoring/scoring.test.js',
    reason: '   ',
  };
  const failures = audit.inventoryPresenceFailures(entry, false);
  assert.equal(failures.length, 1);
  assert.match(failures[0], /no recorded reason/);
});

test('a properly tagged retired row is excluded from PR 2', () => {
  const audit = require(SCRIPT);
  const retired = {
    kind: 'retired',
    batch: 'step-4b-pr8',
    baseline: 'src/recommendation/scoring/scoring.test.js',
    current: 'src/recommendation/scoring/scoring.test.js',
    reason: 'superseded by the moved scoring tests',
  };
  const rows = [...audit.INVENTORY, retired];

  assert.equal(
    audit.selectInventoryRows(rows, 'pr2').includes(retired),
    false,
    'a tagged retired row leaked into PR 2'
  );
  assert.deepEqual(audit.selectInventoryRows(rows, 'pr2'), audit.INVENTORIES.pr2);
  assert.deepEqual(audit.selectInventoryRows(rows, 'pr8'), []);
  for (const name of Object.keys(audit.INVENTORIES)) {
    assert.equal(
      audit.selectInventoryRows([retired], name).includes(retired),
      false,
      'an unknown batch reached inventory ' + name
    );
  }
  assert.deepEqual(audit.inventoryPresenceFailures(retired, false), []);
});

// A whitespace-only tag is truthy, so a plain `!row.batch` PR 2 filter would
// exclude it while no named batch matched it either: the row would be selected
// by NO inventory, and the presence validator would never run on it. The fix
// treats a blank tag as untagged, so the row enters PR 2 and is rejected there.
test('a whitespace-only batch tag cannot disappear from every ownership audit', () => {
  const audit = require(SCRIPT);
  const retired = {
    kind: 'retired',
    batch: '   ',
    baseline: 'src/recommendation/scoring/scoring.test.js',
    current: 'src/recommendation/scoring/scoring.test.js',
    reason: 'superseded by the moved scoring tests',
  };
  const rows = [...audit.INVENTORY, retired];

  const selected = Object.keys(audit.INVENTORIES)
    .flatMap((name) => audit.selectInventoryRows(rows, name));
  assert.equal(
    selected.includes(retired),
    true,
    'a whitespace-only batch tag was selected by no ownership inventory'
  );
  assert.equal(
    audit.selectInventoryRows(rows, 'pr2').includes(retired),
    true,
    'a whitespace-only batch tag must be treated as untagged and enter PR 2'
  );
  for (const name of Object.keys(audit.INVENTORIES).filter((entry) => entry !== 'pr2')) {
    assert.equal(
      audit.selectInventoryRows([retired], name).includes(retired),
      false,
      'a whitespace-only batch tag reached named inventory ' + name
    );
  }

  const failures = audit.inventoryPresenceFailures(retired, false);
  assert.equal(failures.length, 1);
  assert.match(failures[0], /no batch tag/);
});

test('non-retired rows: a missing file keeps the original failure wording', () => {
  const audit = require(SCRIPT);
  const entry = { kind: 'stayed', baseline: 'src/x.test.js', current: 'src/x.test.js' };
  assert.deepEqual(
    audit.inventoryPresenceFailures(entry, false),
    ['inventory file is missing: src/x.test.js']
  );
  assert.deepEqual(audit.inventoryPresenceFailures(entry, true), []);
});

test('the audit delegates provenance instead of re-implementing it', () => {
  const result = run([]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /### Provenance \(delegated to scripts\/verify-pr2-provenance\.js\)/);
  assert.match(result.stdout, /: \*\*PASS\*\*/);

  const failed = runMain([], undefined, () => ({ status: 1 }));
  assert.equal(failed.status, 1, failed.stdout);
  assert.match(failed.stdout, /extraction-manifest\.json\): \*\*FAIL\*\*/);
  assert.match(failed.stderr, /scripts\/verify-pr2-provenance\.js failed \(L2\/L3\)/);
});


// ---------------------------------------------------------------------------
// Step 6c follow-up (R-33): the retired runtime half of the split
//
// The runtime half of the filtering barrel split, src/recommendation/filtering/
// index.test.js, was deleted with its composite barrel. It is PR 2's OWN file,
// so PR 2 must account for it: a tagged retired row is admitted by selection,
// while another batch's retired row still cannot enter. The core half keeps the
// contract, and its facts are checked whether or not the runtime half exists.
// ---------------------------------------------------------------------------

test('PR 2 selects the retired row of its own batch, and no other batch\'s', () => {
  const audit = require(SCRIPT);
  const own = {
    kind: 'retired',
    batch: audit.PR2_BATCH,
    baseline: 'src/recommendation/filtering/index.test.js',
    current: 'src/recommendation/filtering/index.test.js',
    reason: 'deleted with the composite barrel it pinned (R-33)',
  };
  const other = {
    kind: 'retired',
    batch: 'step-4b-pr8',
    baseline: 'src/recommendation/scoring/scoring.test.js',
    current: 'src/recommendation/scoring/scoring.test.js',
    reason: 'superseded by the moved scoring tests',
  };
  const taggedLive = {
    kind: 'stayed',
    batch: 'step-4b-pr8',
    baseline: 'src/recommendation/scoring/load-assessments.test.js',
    current: 'src/recommendation/scoring/load-assessments.test.js',
  };
  const selected = audit.selectInventoryRows([...audit.INVENTORY, own, other, taggedLive], 'pr2');

  assert.ok(selected.includes(own), 'PR 2 must account for the file it retired');
  assert.equal(selected.includes(other), false, 'another batch\'s retired row leaked into PR 2');
  assert.equal(selected.includes(taggedLive), false, 'a tagged live row leaked into PR 2');
  // Selection is not a bypass: the row still needs a recorded reason.
  assert.match(
    audit.inventoryPresenceFailures({ ...own, reason: '   ' }, false)[0],
    /no recorded reason/
  );
});

test('the real PR 2 run accounts for the retired runtime half', () => {
  const result = runStubbed([]);
  assert.equal(result.status, 0, result.stderr);
  assert.ok(
    result.stdout.includes('files: 19 (moved 11, stayed 5, split 0, added 3); retired 1'),
    result.stdout
  );
  assert.match(result.stdout, /every absent one has a row/);
  assert.match(result.stdout, /audit: PASS/);
});

test('accounting: an absent baseline test file with no row fails', () => {
  const audit = require(SCRIPT);
  const file = 'src/recommendation/filtering/index.test.js';
  const missing = audit.accountingFailures([file], [], () => false);
  assert.equal(missing.length, 1);
  assert.match(missing[0], /is absent from the tree and no row owns it/);
  assert.deepEqual(
    audit.accountingFailures(
      [file],
      [{ kind: 'retired', batch: audit.PR2_BATCH, baseline: file, current: file, reason: 'deleted with its barrel (R-33)' }],
      () => false
    ),
    []
  );
  assert.deepEqual(audit.accountingFailures([file], [], () => true), []);
});

// The row rules are only real if the COMMAND fails on them, so these cases run
// main() with a mutated inventory and assert exit code 1. The first one is the
// accounting bypass: a PR 2-tagged LIVE row is selected by no inventory, so only
// the accounting rule can notice its missing file - and only when PR 2's own
// batch is not set aside as "owned by another batch".
const RETIRED_HALF = 'src/recommendation/filtering/index.test.js';

function mutatePr2RetiredRow(change) {
  const audit = require(SCRIPT);
  return audit.INVENTORY.map((row) =>
    row.baseline === RETIRED_HALF ? { ...row, ...change } : { ...row }
  );
}

test('the command fails when a PR 2 row is tagged live and its file is gone', () => {
  const audit = require(SCRIPT);
  const rows = mutatePr2RetiredRow({ kind: 'stayed' });
  assert.equal(
    audit.selectInventoryRows(rows, 'pr2').some((row) => row.baseline === RETIRED_HALF),
    false,
    'the fixture must be a row PR 2 does not select'
  );
  const result = runStubbed([], rows);
  assert.equal(result.status, 1, result.stdout);
  assert.match(
    result.stderr,
    /baseline test file is not accounted for: src\/recommendation\/filtering\/index\.test\.js/
  );
});

test('the command fails when a retired row has no recorded reason', () => {
  const result = runStubbed([], mutatePr2RetiredRow({ reason: '   ' }));
  assert.equal(result.status, 1, result.stdout);
  assert.match(
    result.stderr,
    /retired row src\/recommendation\/filtering\/index\.test\.js has no recorded reason/
  );
});

test('the command fails when a retired row still exists', () => {
  const result = runStubbed(
    [],
    mutatePr2RetiredRow({ current: 'packages/recommendation-core/test/filtering-barrel.test.js' })
  );
  assert.equal(result.status, 1, result.stdout);
  assert.match(result.stderr, /still exists; a retired file must be deleted/);
});

test('the command fails when a baseline test file has no row at all', () => {
  const audit = require(SCRIPT);
  const rows = audit.INVENTORY.filter((row) => row.baseline !== RETIRED_HALF);
  const result = runStubbed([], rows);
  assert.equal(result.status, 1, result.stdout);
  assert.match(
    result.stderr,
    /baseline test file is not accounted for: src\/recommendation\/filtering\/index\.test\.js/
  );
});

test('the core half of the split is checked after the runtime half is retired', () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ownership-audit-'));
  try {
    for (const file of git(['ls-files', '-z']).split('\u0000').filter(Boolean)) {
      const target = path.join(tmp, file);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.copyFileSync(path.join(REPO_ROOT, file), target);
    }
    const coreTest = path.join(tmp, 'packages/recommendation-core/test/filtering-barrel.test.js');
    const source = fs.readFileSync(coreTest, 'utf8');
    assert.ok(source.includes('  it('), 'the fixture expects it() declarations');
    fs.writeFileSync(coreTest, source.replace('  it(', '  xit('));

    const result = runStubbed(['--current-tree=' + tmp]);
    assert.equal(
      result.status,
      1,
      'the audit must fail on a changed core test after the runtime half is retired'
    );
    assert.match(result.stderr, /core filtering-barrel tests: expected 3, found 2/);
    assert.equal(
      result.stdout.includes('split facts retired'),
      false,
      'the audit must not claim the split facts are retired when the core facts failed'
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// Recorded edits (C-01/C-02 follow-up)
//
// The manifest records a sanctioned edit to a moved test destination. The
// ownership audit may accept that destination's changed counts ONLY when the
// edit belongs to this inventory's batch, is measured against that batch's own
// baseline, and the working-tree counts exactly equal the certified destination
// blob at HEAD. Every other count change still fails as before.
// ---------------------------------------------------------------------------

const INGEST_BASELINE = 'e070472b1241f9c46d451db343815eb882eb62af';
const LISTINGS_TEST = 'apps/offer-ingestion/src/listings.test.js';
const MATCHING_TEST = 'apps/offer-ingestion/src/matching.test.js';

function tempCurrentTree(relativePath, transform) {
  const fs = require('node:fs');
  const os = require('node:os');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ownership-recorded-edit-'));
  const target = path.join(tmp, relativePath);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const source = fs.readFileSync(path.join(REPO_ROOT, relativePath), 'utf8');
  fs.writeFileSync(target, transform(source));
  return tmp;
}

function manifestBatch(batchId) {
  const loaded = loadManifest(manifestFile(REPO_ROOT));
  assert.deepEqual(loaded.errors, []);
  const batch = loaded.batches.find((entry) => entry.id === batchId);
  assert.ok(batch, 'manifest batch missing: ' + batchId);
  return batch;
}

function countsAt(batch, destination) {
  const module = batch.modules.find((entry) => entry.destination === destination);
  assert.ok(module, 'manifest module missing: ' + destination);
  const before = countDeclarations(git(['show', batch.baseline_sha + ':' + module.source]));
  const edits = (batch.edits || []).filter((event) => event.destination === destination);
  if (edits.length === 0) return { before, certified: before };
  const certified = countDeclarations(git(['cat-file', 'blob', edits[edits.length - 1].new_blob]));
  return { before, certified };
}

function editedTestDelta(batch) {
  const destinations = new Set((batch.edits || []).map((event) => event.destination));
  const totals = { tests: 0, assertions: 0 };
  for (const destination of destinations) {
    if (!destination.endsWith('.test.js')) continue;
    const { before, certified } = countsAt(batch, destination);
    totals.tests += certified.tests - before.tests;
    totals.assertions += certified.assertions - before.assertions;
  }
  return totals;
}

test('the ingest inventory reconciles the manifest-recorded listings.test.js edit', () => {
  const result = runStubbed(['--inventory=ingest', '--base=' + INGEST_BASELINE]);
  assert.equal(result.status, 0, result.stderr);

  const batch = manifestBatch('offer-ingestion-a');
  const listingsCounts = countsAt(batch, LISTINGS_TEST);
  const recordedAssertDelta = editedTestDelta(batch).assertions;

  const rows = tableRows(result.stdout);
  assert.equal(rows.length, 5);
  const listings = rows.find((row) => row.location.includes('`' + LISTINGS_TEST + '`'));
  assert.ok(listings, result.stdout);
  assert.equal(listings.kind, 'moved');
  assert.equal(listings.testsBefore, listingsCounts.before.tests);
  assert.equal(listings.testsAfter, listingsCounts.certified.tests);
  assert.equal(listings.assertsBefore, listingsCounts.before.assertions);
  assert.equal(listings.assertsAfter, listingsCounts.certified.assertions);

  assert.match(result.stdout, /### Manifest-recorded edits \(batch offer-ingestion-a\)/);
  assert.match(result.stdout, /offer-ingestion-a-listings-test-edit/);
  assert.match(result.stdout, /offer-ingestion-a-listings-test-c03-edit/);
  assert.match(result.stdout, /offer-ingestion-a-listings-test-c03-type-edit/);
  assert.match(result.stdout, /offer-ingestion-a-promotion-test-c03-edit/);
  assert.match(result.stdout, /offer-ingestion-a-plan-test-c03-edit/);
  assert.match(result.stdout, /offer-ingestion-a-manual-test-c03-edit/);
  assert.match(result.stdout, /offer-ingestion-a-manual-test-c03-type-edit/);
  assert.ok(
    result.stdout.includes(
      'working tree equals destination blob at HEAD (' +
      listingsCounts.certified.tests + ' tests, ' + listingsCounts.certified.assertions + ' assertions)'
    ),
    result.stdout
  );
  assert.ok(
    result.stdout.includes('(' + recordedAssertDelta + ' == 0 + ' + recordedAssertDelta + ')'),
    result.stdout
  );
  assert.match(result.stdout, /reconciliation: .*: PASS/);
  assert.match(result.stdout, /nothing is unaccounted for/);
  assert.match(result.stdout, /audit: PASS/);
});

test('a recorded edit does not authorize working-tree drift from the certified HEAD blob', () => {
  const audit = require(SCRIPT);
  const fs = require('node:fs');
  const row = audit.INVENTORY.find((entry) => entry.current === LISTINGS_TEST);
  assert.ok(row, 'fixture row missing');
  const { certified } = countsAt(manifestBatch('offer-ingestion-a'), LISTINGS_TEST);
  const extraTest = "\ntest('extra', () => { assert.equal(1, 1); });\n";
  const drifted = countDeclarations(fs.readFileSync(path.join(REPO_ROOT, LISTINGS_TEST), 'utf8') + extraTest);
  const tmp = tempCurrentTree(LISTINGS_TEST, (source) => source + extraTest);
  try {
    const result = runStubbed(
      ['--inventory=ingest', '--base=' + INGEST_BASELINE, '--current-tree=' + tmp],
      [row]
    );
    assert.equal(result.status, 1, result.stdout);
    assert.match(
      result.stderr,
      new RegExp('working-tree test count \\(' + drifted.tests + '\\) does not match the manifest-recorded destination at HEAD \\(' + certified.tests + '\\)')
    );
    assert.match(
      result.stderr,
      new RegExp('working-tree assertion count \\(' + drifted.assertions + '\\) does not match the manifest-recorded destination at HEAD \\(' + certified.assertions + '\\)')
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('a moved test without a recorded edit still fails when its count changes', () => {
  const audit = require(SCRIPT);
  const fs = require('node:fs');
  const row = audit.INVENTORY.find((entry) => entry.current === MATCHING_TEST);
  assert.ok(row, 'fixture row missing');
  const { before } = countsAt(manifestBatch('offer-ingestion-a'), MATCHING_TEST);
  const extraTest = "\ntest('extra', () => { assert.equal(1, 1); });\n";
  const drifted = countDeclarations(fs.readFileSync(path.join(REPO_ROOT, MATCHING_TEST), 'utf8') + extraTest);
  const tmp = tempCurrentTree(MATCHING_TEST, (source) => source + extraTest);
  try {
    const result = runStubbed(
      ['--inventory=ingest', '--base=' + INGEST_BASELINE, '--current-tree=' + tmp],
      [row]
    );
    assert.equal(result.status, 1, result.stdout);
    assert.match(result.stderr, new RegExp('moved changed its test count \\(' + before.tests + ' -> ' + drifted.tests + '\\)'));
    assert.match(result.stderr, new RegExp('moved changed its assertion count \\(' + before.assertions + ' -> ' + drifted.assertions + '\\)'));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('a recorded edit cannot authorize a test or assertion count decrease', () => {
  const audit = require(SCRIPT);
  const row = audit.INVENTORY.find((entry) => entry.current === LISTINGS_TEST);
  assert.ok(row, 'fixture row missing');
  const { certified } = countsAt(manifestBatch('offer-ingestion-a'), LISTINGS_TEST);
  // A larger baseline file makes the same certified HEAD blob look like a
  // decrease, which the old count-equality-only path accepted.
  const baselinePath = 'src/recommendation/assembly/assemble.test.js';
  const before = countDeclarations(git(['show', INGEST_BASELINE + ':' + baselinePath]));
  assert.ok(before.tests > certified.tests, 'fixture baseline must have more tests');
  assert.ok(before.assertions > certified.assertions, 'fixture baseline must have more assertions');

  const result = runStubbed(
    ['--inventory=ingest', '--base=' + INGEST_BASELINE],
    [{ ...row, baseline: baselinePath }]
  );
  assert.equal(result.status, 1, result.stdout);
  assert.match(
    result.stderr,
    new RegExp('manifest-recorded edit authorizes a test count decrease \\(' + before.tests + ' -> ' + certified.tests + '\\)')
  );
  assert.match(
    result.stderr,
    new RegExp('manifest-recorded edit authorizes an assertion count decrease \\(' + before.assertions + ' -> ' + certified.assertions + '\\)')
  );
});