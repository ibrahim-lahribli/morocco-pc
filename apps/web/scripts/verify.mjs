#!/usr/bin/env node
/**
 * The regression gate. One command string per step so `shell: true` gets no
 * argument list (Node deprecates that), inherited stdio so the real failure text
 * is visible, and the first failure stops the run.
 *
 * The e2e step builds into its own `.next-e2e` directory (see
 * `playwright.config.ts`), so it can never measure a stale build and never
 * collides with a running `npm run dev` on 3300.
 */
import { spawnSync } from "node:child_process";

const steps = [
  ["typecheck", "npx tsc --noEmit"],
  // `lib/api/views.ts` is loaded through Node's own type stripping, and
  // package.json stays CommonJS for Next, hence the one muted warning.
  ["unit", 'node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test test/*.test.mjs'],
  ["tokens:gate", "node scripts/check-tokens.mjs"],
  ["api:types", "node scripts/check-api-types.mjs"],
  ["e2e", "npx playwright test"],
];

for (const [name, command] of steps) {
  process.stdout.write(`\n=== ${name} ===\n`);
  const { status } = spawnSync(command, { stdio: "inherit", shell: true });

  if (status !== 0) {
    console.error(`\nverify: FAIL at ${name} (exit ${status ?? 1})`);
    process.exit(status ?? 1);
  }
}

console.log("\nverify: PASS — " + steps.map(([name]) => name).join(", "));
