'use strict';

// Boundary rules for the layered tree: apps/api, the engine, the extracted
// packages and scripts/.
//
// Only the DIRECTION of a dependency is policed here. Whether an importer
// reaches core through the package entry, a declared exports subpath or a deep
// file path is deliberately not a rule (DECISIONS.md E1, revised).
//
// Known violations that predate this file live in
// .dependency-cruiser-known-violations.json and are skipped with
// `--ignore-known`; a NEW violation still fails `npm run lint:boundaries`.

module.exports = {
  forbidden: [
    {
      name: 'no-circular',
      severity: 'error',
      from: {},
      to: { circular: true },
    },
      {
      // The API reaches the engine through exactly one door: engine.js.
      // Step 6b states that door in two rules because the config schema allows
      // ONE `to` object per rule, and both spellings must stay forbidden: the old
      // relative path (the shims under src/recommendation/** still exist, so it
      // would still resolve) and the package specifier the API now writes.
      name: 'api-engine-single-door',
      severity: 'error',
      from: { path: '^apps/api/src/', pathNot: '^apps/api/src/engine\.js$' },
      to: { path: '^src/recommendation/' },
    },
    {
      // The package half of the same door. `to.path` matches the RESOLVED path
      // when the cruiser can resolve the specifier and the SPECIFIER ITSELF when
      // it cannot (apps/api carries its own node_modules; a root install does
      // not), so both spellings are in one expression. `module` is not a valid
      // restriction key in dependency-cruiser 16.10.
      name: 'api-engine-single-door-packages',
      severity: 'error',
      from: { path: '^apps/api/src/', pathNot: '^apps/api/src/engine\.js$' },
      to: { path: '^(?:packages/recommendation-(?:core|runtime)/|@morocco-pc/recommendation-(?:core|runtime)(?:/|$))' },
    },
    {
      // The engine and the pure core never read the schema themselves.
      name: 'engine-no-migrations',
      severity: 'error',
      from: { path: '^(src/recommendation|packages/recommendation-core)/' },
      to: { path: '^database/' },
    },
    {
      name: 'core-no-third-party',
      severity: 'error',
      from: { path: '^packages/recommendation-core/src/' },
      to: {
        dependencyTypes: ['npm', 'npm-dev', 'npm-peer', 'npm-optional', 'npm-unknown', 'npm-no-pkg'],
      },
    },
    {
      // One-way: nothing under apps, scripts, src or the database guard is
      // reachable from the pure core.
      name: 'core-no-outward',
      severity: 'error',
      from: { path: '^packages/recommendation-core/src/' },
      to: { path: '^(apps|scripts|src|packages/database-guard)/' },
    },
    {
      // An ingestion module may share its own app internals, never another
      // stage and never the extracted packages. RFC 12.3 PR A moved the eight
      // modules out of src/recommendation/ingestion/, so the rule follows them:
      // a path that no longer exists cannot enforce anything.
      name: 'ingestion-no-engine-stages',
      severity: 'error',
      from: { path: '^apps/offer-ingestion/src/' },
      to: { path: '^(?:src/recommendation/|packages/recommendation-(?:core|runtime)/)' },
    },
    {
      // The CLI still lives in scripts/ (PR B moves it to bin/), so it reaches
      // the app by relative path. That is ONE named door, not a general
      // allowance: every other script is forbidden from the app's internals,
      // and the door closes when the CLI moves.
      name: 'scripts-no-offer-ingestion-internals',
      severity: 'error',
      from: { path: '^scripts/', pathNot: '^scripts/ingest-offers\\.js$' },
      to: { path: '^apps/offer-ingestion/src/' },
    },
    {
      name: 'runtime-no-pg',
      severity: 'error',
      from: { path: '^packages/recommendation-runtime/src/' },
      to: { path: '(^|/)node_modules/(pg|dotenv)(/|$)|^(pg|dotenv)$' },
    },
    {
      // Warning only: scripts/ legitimately drive the API today.
      name: 'scripts-no-app-internals',
      severity: 'warn',
      from: { path: '^scripts/' },
      to: { path: '^apps/api/src/' },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: { path: 'node_modules|\\.next|test-results|coverage|dist|tmp' },
    reporterOptions: {
      dot: { collapsePattern: 'node_modules/[^/]+' },
    },
  },
};
