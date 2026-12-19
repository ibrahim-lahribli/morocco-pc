#!/usr/bin/env node
/**
 * Contract drift gate: regenerate the types from the committed contract and
 * compare them with the committed `lib/api/schema.d.ts`.
 *
 * The contract is read directly from ../../contract/openapi-1.12.0.json — never
 * a copy, because `check:contract` fails on any second openapi-*.json.
 *
 * Three things are asserted, each fatal on its own:
 *   1. `info.version` is exactly EXPECTED_VERSION.
 *   2. the contract's path set equals ALLOWED_PATHS in lib/api/paths.ts, so a
 *      regenerated file can never leave the hand-maintained proxy allowlist
 *      stale.
 *   3. the generated types equal the committed ones.
 *
 * Only CRLF is normalised to LF before the compare, because this checkout is
 * Windows and `.ts` is not pinned by .gitattributes. Nothing else is trimmed:
 * after the newline normalisation the compare is byte-equal, so a whitespace
 * change is a real difference.
 *
 * `--write` regenerates the file; without it a difference exits 1.
 */
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const CONTRACT = fileURLToPath(
  new URL("../../../contract/openapi-1.13.0.json", import.meta.url),
);
const TARGET = fileURLToPath(
  new URL("../lib/api/schema.d.ts", import.meta.url),
);
const PATHS_SOURCE = fileURLToPath(new URL("../lib/api/paths.ts", import.meta.url));

const EXPECTED_VERSION = "1.13.0";

const normalize = (text) => text.replace(/\r\n/g, "\n");

const fail = (...lines) => {
  console.error("check:api-types FAIL");
  for (const line of lines) console.error(`  ${line}`);
  process.exit(1);
};

const contract = JSON.parse(readFileSync(CONTRACT, "utf8"));

if (contract?.info?.version !== EXPECTED_VERSION) {
  fail(
    `contract version is ${JSON.stringify(contract?.info?.version)}, expected "${EXPECTED_VERSION}"`,
    "update EXPECTED_VERSION and the contract filename together",
  );
}

/** Reads the string literals of `export const ALLOWED_PATHS` from paths.ts. */
function allowedPathsOf(source) {
  const start = source.indexOf("export const ALLOWED_PATHS");
  if (start < 0) throw new Error("ALLOWED_PATHS not found in lib/api/paths.ts");
  const body = source.slice(start, source.indexOf("];", start));
  return [...body.matchAll(/"([^"]+)"/g)].map((match) => match[1]);
}

const allowed = allowedPathsOf(readFileSync(PATHS_SOURCE, "utf8"));
const published = Object.keys(contract?.paths ?? {});

const missingFromProxy = published.filter((path) => !allowed.includes(path));
const unknownToContract = allowed.filter((path) => !published.includes(path));

if (missingFromProxy.length > 0 || unknownToContract.length > 0) {
  fail(
    "the proxy allowlist does not match the contract paths",
    ...missingFromProxy.map((path) => `missing from ALLOWED_PATHS: ${path}`),
    ...unknownToContract.map((path) => `not in the contract: ${path}`),
  );
}

const generated = spawnSync(
  process.execPath,
  [
    fileURLToPath(new URL("../node_modules/openapi-typescript/bin/cli.js", import.meta.url)),
    CONTRACT,
  ],
  { cwd: ROOT, encoding: "utf8", maxBuffer: 20 * 1024 * 1024 },
);

if (generated.status !== 0) {
  fail("generation failed", generated.stderr || generated.stdout);
}

const next = normalize(generated.stdout);

if (process.argv.includes("--write")) {
  writeFileSync(TARGET, next);
  console.log("check:api-types WRITE — lib/api/schema.d.ts regenerated");
  process.exit(0);
}

const current = normalize(readFileSync(TARGET, "utf8"));

if (current !== next) {
  const a = current.split("\n");
  const b = next.split("\n");
  const at = a.findIndex((line, index) => line !== b[index]);
  fail(
    "lib/api/schema.d.ts does not match contract/openapi-1.12.0.json",
    `first difference at line ${at + 1}`,
    `committed: ${JSON.stringify(a[at] ?? "<end>")}`,
    `generated: ${JSON.stringify(b[at] ?? "<end>")}`,
  );
}

console.log(
  `check:api-types PASS — contract ${EXPECTED_VERSION}, ${published.length} paths, types match`,
);
