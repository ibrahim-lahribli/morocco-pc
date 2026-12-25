# @morocco-pc/database-guard

The write-target guard for the recommendation platform: it decides whether an environment's
`TEST_DATABASE_URL` is provably an isolated write-test database rather than the shared
`DATABASE_URL`. It performs **no I/O**, loads no `.env`, and has zero third-party runtime
dependencies.

## Public contract

The package publishes **seven exports and no others**:

| Export | Purpose |
|---|---|
| `CONNECTION_TIMEOUT_MILLIS` | `15000`, matching the existing scripts convention |
| `normalizeHost(url)` | Parse a URL, lowercase the host, strip a `-pooler` suffix from the first label so pooled/direct forms of the same endpoint compare equal |
| `resolveTestDbUrl(env)` | Return `{ connectionString, connectionTimeoutMillis }` for `TEST_DATABASE_URL`, throwing fixed-message errors when it is missing, malformed, or has the same normalized host as `DATABASE_URL` |
| `getWriteTestDbUrl(env)` | Same resolution; explicit `env` argument, defaults to `process.env` only when called with no argument |
| `describeTarget(url)` | `{ endpointId, pooled, database }` for startup/audit lines |
| `toDirectUrl(url)` | Swap the pooled host for the direct host, preserving credentials |
| `normalizeTarget(url)` | Credential-free `{ host, database }` identity for audit-log digests |

## Fail-closed rules

- `TEST_DATABASE_URL` unset, empty, or unparseable → throw.
- `DATABASE_URL` unset → throw (needed as the comparison baseline).
- Normalized hosts equal → throw (`TEST_DATABASE_URL must not target the shared database`).
- Error and log messages are fixed strings: never include a URL, host, credential or connection
  string.
- The guard never loads `.env`; the API server and each CLI load dotenv in their own bootstrap.

**Stated limit:** comparing hostnames is not proof of physical isolation. A tunnel or forwarding
process can make another database compare as different. The guard refuses the obvious shared
target and nothing more; a caller authorizing a write still needs its own operator attestation.

## Dependents

- `apps/api` and `apps/offer-ingestion` depend on the guard by package specifier
  (`@morocco-pc/database-guard`, declared as a `file:` dependency in their manifests).
- `scripts/` CLIs use it for write-capable test and seed runs, by relative path into
  `packages/database-guard/src` (the root manifest has no npm workspaces and does not declare this
  package as a dependency).
- `apps/api/test/unit/db-guard.test.js` stays in the API: it validates the API's pool configuration
  (`resolvePoolConfig`, `STATEMENT_TIMEOUT_MS`, `APPLICATION_NAME`), not this package.

## Tests and commands

```bash
npm run test:database-guard                          # this package's suite (from repo root)
cd packages/database-guard && npm test               # same suite from the package
npm run test:scripts                                 # does not include this package's suite
```

`test/db-url.test.js` uses `node:test`/`node:assert` only, passes env objects explicitly, reads no
`.env` and opens no database. It asserts the exact export list and scans the source for
`require(...)` to keep the zero-dependency rule.

Do not add an npm workspace or a third-party dependency; the package must stay independent of
`pg`, `dotenv`, the API and the engine packages.
