#!/usr/bin/env node
/**
 * Token gate: fails when a colour literal or a physical direction class appears
 * outside `app/globals.css`, the one file allowed to declare values.
 *
 * Two hard-won details:
 * - the root comes from `fileURLToPath`, not `URL.pathname`; the latter is
 *   percent-encoded (`%20` for a space), so on a path like "morocco-pc - Copy"
 *   every directory read failed and the script reported PASS while scanning
 *   nothing;
 * - scanning zero files is a failure, not a pass.
 *
 * `--root <dir>` scans another tree; `test/gate.test.mjs` uses it to prove the
 * gate really fails on a planted violation.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join, relative, resolve } from "node:path";

const TOKEN_FILE = "app/globals.css";
const COMPONENT_DIRS = ["app", "components", "lib"];
const EXTENSIONS = /\.(tsx?|css|mjs)$/;

const rootFlag = process.argv.indexOf("--root");
const ROOT =
  rootFlag > -1
    ? resolve(process.argv[rootFlag + 1] ?? ".")
    : fileURLToPath(new URL("..", import.meta.url));

const FORBIDDEN = [
  { rule: "hex colour literal", test: /#[0-9a-fA-F]{3,8}\b/ },
  { rule: "rgb()/hsl() colour", test: /\b(?:rgb|rgba|hsl|hsla|oklch)\(/ },
  {
    rule: "raw palette utility",
    test: /\b(?:bg|text|border|stroke|fill)-(?:slate|gray|stone|zinc|neutral|red|blue|green|teal|indigo|amber)-\d/,
  },
  {
    rule: "physical direction class",
    test: /\b(?:ml|mr|pl|pr|left|right|text-left|text-right|border-l|border-r)-/,
  },
];

function walk(dir) {
  return readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) return walk(full);
    return EXTENSIONS.test(entry) ? [full] : [];
  });
}

const findings = [];
let scanned = 0;

for (const dir of COMPONENT_DIRS) {
  let files;
  try {
    files = walk(join(ROOT, dir));
  } catch (error) {
    if (error.code === "ENOENT") continue;
    throw error;
  }

  for (const file of files) {
    const rel = relative(ROOT, file).split("\\").join("/");
    if (rel === TOKEN_FILE) continue;
    scanned += 1;

    readFileSync(file, "utf8")
      .split(/\r?\n/)
      .forEach((line, index) => {
        for (const { rule, test } of FORBIDDEN) {
          const match = test.exec(line);
          if (match) {
            findings.push({ file: rel, line: index + 1, rule, text: match[0] });
          }
        }
      });
  }
}

if (scanned === 0) {
  console.error(`check:tokens FAIL — scanned no files under ${ROOT}`);
  process.exit(1);
}

if (findings.length > 0) {
  console.error(`check:tokens FAIL — ${findings.length} finding(s)`);
  for (const { file, line, rule, text } of findings) {
    console.error(`  ${file}:${line}  ${rule}: ${text}`);
  }
  process.exit(1);
}

console.log(
  `check:tokens PASS — ${scanned} file(s), no literal outside ${TOKEN_FILE}`,
);
