/**
 * Proves the production start wrapper exits when the platform sends SIGTERM or
 * SIGINT: it forwards the signal to the child and, once the child exits by that
 * signal, takes the default signal action itself instead of catching its own
 * re-delivered signal and staying alive.
 *
 * A fake `next` binary is installed in a temporary copy of the real wrapper so
 * no build or server is needed. POSIX signal delivery is required; Windows
 * terminates a process on process.kill without running JS signal handlers, so
 * the test is skipped there.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

const START = fileURLToPath(new URL("../scripts/start.mjs", import.meta.url));

const FAKE_NEXT = `
process.stdout.write(\`FAKE_NEXT_PID=\${process.pid}\\n\`);
setInterval(() => {}, 1000);
`;

function makeFixture() {
  const root = mkdtempSync(join(tmpdir(), "web-start-"));
  const script = join(root, "start.mjs");
  writeFileSync(script, readFileSync(START));
  const bin = join(root, "node_modules", "next", "dist", "bin");
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, "next.js"), FAKE_NEXT);
  return { root, script };
}

function waitForChildPid(wrapper) {
  return new Promise((resolve, reject) => {
    let stdout = "";
    const timer = setTimeout(() => {
      reject(new Error(`fake next did not start; output: ${stdout}`));
    }, 5_000);
    wrapper.stdout.on("data", (chunk) => {
      stdout += chunk;
      const match = stdout.match(/FAKE_NEXT_PID=(\d+)/);
      if (match) {
        clearTimeout(timer);
        resolve(Number(match[1]));
      }
    });
    wrapper.once("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
  });
}

function waitForExit(wrapper, timeoutMs = 3_000) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), timeoutMs);
    wrapper.once("exit", (code, signal) => {
      clearTimeout(timer);
      resolve({ code, signal });
    });
  });
}

async function assertWrapperExitsOn(signal) {
  const { root, script } = makeFixture();
  const wrapper = spawn(process.execPath, [script], {
    cwd: root,
    env: { ...process.env, PORT: "4319" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let childPid = null;
  try {
    childPid = await waitForChildPid(wrapper);
    const exited = waitForExit(wrapper);
    wrapper.kill(signal);
    const outcome = await exited;
    assert.deepEqual(
      outcome,
      { code: null, signal },
      `wrapper did not exit by ${signal} after forwarding it to its child`,
    );
  } finally {
    if (wrapper.exitCode === null && wrapper.signalCode === null) {
      wrapper.kill("SIGKILL");
    }
    if (childPid !== null) {
      try {
        process.kill(childPid, "SIGKILL");
      } catch {
        // already exited
      }
    }
    rmSync(root, { recursive: true, force: true });
  }
}

for (const signal of ["SIGTERM", "SIGINT"]) {
  test(
    `start wrapper exits when it receives ${signal}`,
    { skip: process.platform === "win32" ? "POSIX signals required" : false },
    async () => {
      await assertWrapperExitsOn(signal);
    },
  );
}
