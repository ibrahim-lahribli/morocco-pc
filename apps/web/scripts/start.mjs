#!/usr/bin/env node
/**
 * Production start wrapper.
 *
 * Render (and other hosts) inject the port to listen on as `PORT`. `next start`
 * ignores a hard-coded `-p` only when `-p` is absent, so this wrapper passes the
 * injected port explicitly and falls back to 3300 for local starts. It always
 * binds 0.0.0.0 so the platform's router can reach the process.
 *
 * The Playwright suite starts `next start` itself on its own port and dist
 * directory (see playwright.config.ts), so it does not use this wrapper.
 */
import { spawn } from "node:child_process";
import { createRequire } from "node:module";

const DEFAULT_PORT = 3300;
const HOST = "0.0.0.0";

function resolvePort(value = process.env.PORT) {
  if (typeof value !== "string" || value.trim() === "") return DEFAULT_PORT;
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid PORT value: ${JSON.stringify(value)}`);
  }
  return port;
}

const require = createRequire(import.meta.url);
const nextBin = require.resolve("next/dist/bin/next");
const port = resolvePort();

const child = spawn(
  process.execPath,
  [nextBin, "start", "-H", HOST, "-p", String(port)],
  { stdio: "inherit" },
);

const FORWARDED_SIGNALS = ["SIGINT", "SIGTERM"];
let stopping = false;

function forwardSignal(signal) {
  if (stopping) return;
  stopping = true;
  child.kill(signal);
}

const signalHandlers = new Map();
for (const signal of FORWARDED_SIGNALS) {
  const handler = () => forwardSignal(signal);
  signalHandlers.set(signal, handler);
  process.on(signal, handler);
}

child.on("exit", (code, signal) => {
  // Remove our handlers before re-delivering the child's termination signal so
  // the wrapper takes the default signal action instead of catching its own
  // re-delivered signal and staying alive.
  for (const [name, handler] of signalHandlers) process.off(name, handler);
  if (signal) {
    process.kill(process.pid, signal);
  } else {
    process.exit(code ?? 1);
  }
});
