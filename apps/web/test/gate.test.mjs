/**
 * Proves the token gate detects what it claims: a planted colour literal in
 * `app/` must make it exit 1, and a clean tree must exit 0. Without this, a
 * gate that scans nothing is indistinguishable from a passing one.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { test } from "node:test";

const GATE = fileURLToPath(new URL("../scripts/check-tokens.mjs", import.meta.url));

function run(root) {
  try {
    const stdout = execFileSync(process.execPath, [GATE, "--root", root], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    return { status: 0, output: stdout };
  } catch (error) {
    return { status: error.status ?? 1, output: `${error.stdout}${error.stderr}` };
  }
}

function fixture(files) {
  const root = mkdtempSync(join(tmpdir(), "webimp-gate-"));
  mkdirSync(join(root, "app"), { recursive: true });
  for (const [name, body] of Object.entries(files)) {
    writeFileSync(join(root, "app", name), body);
  }
  return root;
}

test("passes on a token-only tree", () => {
  const root = fixture({
    "page.tsx": 'export const a = "var(--color-navy)";\n',
  });
  try {
    const { status, output } = run(root);
    assert.equal(status, 0, output);
    assert.match(output, /PASS/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("fails on a hex literal", () => {
  const root = fixture({ "page.tsx": 'export const a = "bg-[#ff0000]";\n' });
  try {
    const { status, output } = run(root);
    assert.equal(status, 1, output);
    assert.match(output, /hex colour literal/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("fails on a physical direction class", () => {
  const root = fixture({ "page.tsx": 'export const a = "ml-4";\n' });
  try {
    const { status, output } = run(root);
    assert.equal(status, 1, output);
    assert.match(output, /physical direction class/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("fails when there is nothing to scan", () => {
  const root = mkdtempSync(join(tmpdir(), "webimp-empty-"));
  try {
    const { status, output } = run(root);
    assert.equal(status, 1, output);
    assert.match(output, /scanned no files/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
