import { defineConfig, devices } from "@playwright/test";

const PORT = 3400;
const BASE_URL = `http://127.0.0.1:${PORT}`;

/**
 * Every run builds into its own dist directory and serves it on its own port.
 * That is deliberate: a suite pointed at an existing server can pass while
 * measuring code from an older build, and a build sharing `.next` with a
 * running `next dev` corrupts both.
 */
export default defineConfig({
  testDir: "./e2e",
  forbidOnly: !!process.env.CI,
  reporter: [["list"]],
  use: {
    baseURL: BASE_URL,
    trace: "off",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `npm run build && npx next start -p ${PORT}`,
    url: `${BASE_URL}/etape/1`,
    reuseExistingServer: false,
    timeout: 240_000,
    env: { NEXT_DIST_DIR: ".next-e2e", NEXT_PUBLIC_API_BASE_URL: "" },
  },
});
