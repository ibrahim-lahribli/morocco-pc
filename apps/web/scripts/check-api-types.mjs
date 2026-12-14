#!/usr/bin/env node
/**
 * Contract drift gate: regenerate the types from the committed contract and
 * compare them with the committed `lib/api/schema.d.ts`.
 *
 * The contract is read directly from ../../contract/openapi-1.12.0.json — never
 * a copy, because `check:contract` fails on any second openapi-*.json.
 *
 * CRLF is normalised to LF on both sides before the compare: this checkout is
 * Windows and `.ts` is not pinned by .gitattributes.
 *
 * `--write` regenerates the file; without it a difference exits 1.
 */
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const CONTRACT = fileURLToPath(
  new URL("../../../contract/openapi-1.12.0.json", import.meta.url),
);
const TARGET = fileURLToPath(
  new URL("../lib/api/schema.d.ts", import.meta.url),
);

const normalize = (text) =>
  text.replace(/\r\n/g, "\n").replace(/\s+$/, "") + "\n";

const generated = spawnSync(
  process.execPath,
  [
    fileURLToPath(new URL("../node_modules/openapi-typescript/bin/cli.js", import.meta.url)),
    CONTRACT,
  ],
  { cwd: ROOT, encoding: "utf8", maxBuffer: 20 * 1024 * 1024 },
);

if (generated.status !== 0) {
  console.error("check:api-types FAIL — generation failed");
  console.error(generated.stderr || generated.stdout);
  process.exit(1);
}

const next = normalize(generated.stdout);

if (process.argv.includes("--write")) {
  writeFileSync(TARGET, next);
  console.log("check:api-types WRITE — lib/api/schema.d.ts regenerated");
  process.exit(0);
}

const current = normalize(readFileSync(TARGET, "utf8"));

if (current !== next) {
  console.error(
    "check:api-types FAIL — lib/api/schema.d.ts does not match contract/openapi-1.12.0.json",
  );
  const a = current.split("\n");
  const b = next.split("\n");
  const at = a.findIndex((line, index) => line !== b[index]);
  console.error(`  first difference at line ${at + 1}`);
  console.error(`  committed: ${a[at] ?? "<end>"}`);
  console.error(`  generated: ${b[at] ?? "<end>"}`);
  process.exit(1);
}

console.log("check:api-types PASS — generated types match contract 1.12.0");
