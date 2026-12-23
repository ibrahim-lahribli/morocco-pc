import { spawn } from "node:child_process";
import http from "node:http";

import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

import { RECOMMENDATION_ID, fixture } from "./api-mock";

/**
 * The `/c/[id]` route answers with a status, so it cannot be proven from the
 * shared e2e server: that one starts with an empty `API_BASE_URL` (see
 * `playwright.config.ts`) and `page.route()` intercepts browser requests only,
 * never a server-side fetch. Like `e2e/proxy-forwarding.spec.ts`, this suite
 * starts its own server from the same build against a local stub, so the statuses
 * measured here are the route's own answers rather than a mock's.
 */
const APP_PORT = 3412;
const STUB_PORT = 9912;
const APP_ORIGIN = `http://127.0.0.1:${APP_PORT}`;
const UNKNOWN_ID = "99999999-9999-4999-8999-999999999999";
const SHARE_PATH = `/c/${RECOMMENDATION_ID}`;

type Reply = {
  status: number;
  headers: Record<string, string>;
  body: string;
  destroy?: boolean;
};

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** `formatMad` groups money with U+00A0; compare against plain spaces. */
const flat = (text: string) =>
  text.replace(new RegExp("[\\u00a0\\u202f]", "g"), " ");

const json = (body: unknown, status = 200): Reply => ({
  status,
  headers: { "content-type": "application/json" },
  body: typeof body === "string" ? body : JSON.stringify(body),
});

const recommendationReply = () => json(fixture("recommendation-two"));
const countMatches = (text: string, pattern: RegExp) =>
  (text.match(pattern) ?? []).length;

function stopTree(child: ReturnType<typeof spawn>) {
  if (child.pid === undefined) return;
  if (process.platform === "win32") {
    spawn(`taskkill /F /T /PID ${child.pid}`, { shell: true, stdio: "ignore" });
  } else {
    child.kill("SIGTERM");
  }
}

test.describe("shared configuration route", () => {
  let stub: http.Server | null = null;
  let server: ReturnType<typeof spawn> | null = null;
  let seen: string[] = [];
  let reply: Reply = recommendationReply();

  test.beforeAll(async () => {
    stub = http.createServer((request, response) => {
      seen.push(`${request.method} ${request.url ?? ""}`);
      if (reply.destroy) {
        response.destroy();
        return;
      }
      response.writeHead(reply.status, reply.headers);
      response.end(reply.body);
    });
    await new Promise<void>((resolve, reject) => {
      if (!stub) throw new Error("stub server missing");
      stub.once("listening", resolve).once("error", reject);
      stub.listen(STUB_PORT, "127.0.0.1");
    });

    server = spawn(`npx next start -p ${APP_PORT}`, {
      env: {
        ...process.env,
        NEXT_DIST_DIR: ".next-e2e",
        API_BASE_URL: `http://127.0.0.1:${STUB_PORT}`,
      },
      stdio: "ignore",
      shell: true,
    });

    for (let attempt = 0; attempt < 90; attempt += 1) {
      try {
        const probe = await fetch(`${APP_ORIGIN}/etape/1`);
        if (probe.ok) return;
      } catch {
        /* not listening yet */
      }
      await wait(1000);
    }
    throw new Error(`next start did not come up on ${APP_PORT}`);
  });

  test.afterAll(async () => {
    if (server) stopTree(server);
    await wait(1500);
    stub?.closeAllConnections?.();
    await new Promise((resolve) => stub?.close(resolve));
  });

  test.beforeEach(() => {
    seen = [];
    reply = recommendationReply();
  });

  test("a known id is rendered on the server from one upstream read", async ({
    request,
  }) => {
    const response = await request.get(`${APP_ORIGIN}${SHARE_PATH}`);
    const html = flat(await response.text());

    expect(response.status()).toBe(200);
    expect(html).toContain("Votre configuration");
    expect(html).toContain("7 977");
    expect(countMatches(html, /<title[^>]*>/g)).toBe(1);
    expect(html).toMatch(/<title[^>]*>Configuration partagée/);
    expect(html).toMatch(
      /<meta name="robots" content="noindex, nofollow"\s*\/?>/,
    );
    expect(seen).toEqual([`GET /v1/recommendations/${RECOMMENDATION_ID}`]);
  });

  test("the build named by strategy is the one server-rendered", async ({
    request,
  }) => {
    const response = await request.get(
      `${APP_ORIGIN}${SHARE_PATH}?strategy=PERFORMANCE`,
    );
    const html = flat(await response.text());

    expect(response.status()).toBe(200);
    expect(html).toContain("7 876");
    expect(html).not.toContain("7 977");
  });

  test("the shared page needs no JavaScript to show its configuration", async ({
    browser,
  }) => {
    const context = await browser.newContext({
      javaScriptEnabled: false,
      viewport: { width: 390, height: 844 },
    });
    const page = await context.newPage();
    await page.goto(`${APP_ORIGIN}${SHARE_PATH}`);

    await expect(page.getByTestId("configuration-total")).toContainText("7 977");
    await expect(page.getByTestId("share-bar-total")).toContainText("7 977");
    await expect(page.getByTestId("budget-share")).toContainText("80 %");

    await context.close();
  });

  test("the shared page offers no build switcher and previews its own total", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${APP_ORIGIN}${SHARE_PATH}`);
    await expect(page.getByTestId("build-tabs")).toHaveCount(0);

    await page.getByTestId("share-open").click();
    await expect(page.getByTestId("share-sheet")).toHaveJSProperty("open", true);
    await expect(page.getByTestId("share-preview-total")).toContainText("7 977");
    await expect
      .poll(() => seen.length, "opening the sheet reads nothing new")
      .toBe(1);
  });

  /**
   * Each failure case is proven twice. The raw request pins what a crawler and a
   * monitoring probe see: the status, one `<title>`, the robots tag, and the
   * absence of the *other* boundary. The browser pass pins what a user sees,
   * because a dynamic route that answers with an error status is served Next's
   * own error shell - `<html id="__next_error__">`, no `<main>` - and the
   * `not-found.tsx` / `error.tsx` markup is rendered on hydration, not on the
   * server. A raw body containing the boundary is not what this app does.
   */
  test("an id the API does not know answers a real 404", async ({
    request,
  }) => {
    reply = json(
      { error: "NOT_FOUND", message: "Recommendation not found" },
      404,
    );

    const response = await request.get(`${APP_ORIGIN}/c/${UNKNOWN_ID}`);
    const html = await response.text();

    expect(response.status()).toBe(404);
    expect(countMatches(html, /<title[^>]*>/g)).toBe(1);
    expect(html).toMatch(/<title[^>]*>Page introuvable/);
    expect(html).toMatch(/<meta name="robots" content="noindex/);
    expect(html).not.toContain('data-testid="app-error"');
    expect(html).not.toContain("Votre configuration");
    expect(seen).toEqual([`GET /v1/recommendations/${UNKNOWN_ID}`]);
  });

  test("the 404 shows the not-found page with one heading", async ({
    page,
  }) => {
    reply = json(
      { error: "NOT_FOUND", message: "Recommendation not found" },
      404,
    );
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${APP_ORIGIN}/c/${UNKNOWN_ID}`);

    await expect(page.getByTestId("not-found")).toBeVisible();
    await expect(page.getByTestId("app-error")).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Page introuvable",
    );
    await expect(page.getByTestId("not-found-home")).toHaveAttribute(
      "href",
      "/etape/1",
    );
    const overflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test("a malformed id keeps the API's answer: 404, not an error page", async ({
    request,
  }) => {
    // apps/api answers a non-UUID id with 404 NOT_FOUND rather than a database
    // error, so the stub mirrors that documented behaviour.
    reply = json(
      { error: "NOT_FOUND", message: "Recommendation not found" },
      404,
    );

    const response = await request.get(`${APP_ORIGIN}/c/not-a-uuid`);

    expect(response.status()).toBe(404);
    expect(await response.text()).not.toContain('data-testid="app-error"');
    expect(seen).toEqual(["GET /v1/recommendations/not-a-uuid"]);
  });

  for (const [name, failure] of [
    ["429", json({ error: "RATE_LIMITED", message: "Trop de demandes." }, 429)],
    ["503", json({ error: "ENGINE_UNAVAILABLE" }, 503)],
    ["500", json({ error: "INTERNAL" }, 500)],
    ["a dead socket", { status: 0, headers: {}, body: "", destroy: true }],
    ["an HTML body on 200", json("<html>gateway</html>", 200)],
  ] as [string, Reply][]) {
    test(`an outage reads as a failure, never as absent: ${name}`, async ({
      request,
    }) => {
      reply = failure;

      const response = await request.get(`${APP_ORIGIN}${SHARE_PATH}`);
      const html = await response.text();

      expect(response.status()).toBe(500);
      expect(countMatches(html, /<title[^>]*>/g)).toBe(1);
      expect(html).not.toMatch(/<title[^>]*>Page introuvable/);
      expect(html).not.toContain('data-testid="not-found"');
    });
  }

  test("the outage shows the error boundary with a reference, not the API message", async ({
    page,
  }) => {
    reply = json({ error: "ENGINE_UNAVAILABLE", message: "détail interne" }, 503);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${APP_ORIGIN}${SHARE_PATH}`);

    const failure = page.getByTestId("app-error");
    await expect(failure).toBeVisible();
    await expect(failure).toHaveAttribute("role", "alert");
    await expect(failure.getByRole("heading", { level: 1 })).toHaveText(
      "Service indisponible",
    );
    await expect(page.getByTestId("error-digest")).toContainText("Référence :");
    await expect(page.getByTestId("not-found")).toHaveCount(0);
    await expect(failure).not.toContainText("détail interne");
  });

  test("retrying the error page refetches and renders the configuration", async ({
    page,
  }) => {
    reply = json({ error: "ENGINE_UNAVAILABLE" }, 503);
    await page.goto(`${APP_ORIGIN}${SHARE_PATH}`);
    await expect(page.getByTestId("app-error")).toBeVisible();
    expect(seen.length).toBe(1);

    reply = recommendationReply();
    await page.getByTestId("error-retry").click();

    await expect(page.getByTestId("configuration-total")).toContainText("7 977");
    await expect(page.getByTestId("app-error")).toHaveCount(0);
    await expect.poll(() => seen.length).toBe(2);
  });

  test("step 3 unlocks its retry when the 429 wait ends", async ({ page }) => {
    reply = {
      status: 429,
      headers: { "content-type": "application/json", "retry-after": "3" },
      body: JSON.stringify({
        error: "RATE_LIMITED",
        message: "Trop de demandes.",
      }),
    };

    await page.goto(`${APP_ORIGIN}/etape/3?rec=${RECOMMENDATION_ID}`);
    const alert = page.getByTestId("api-error");
    await expect(alert).toHaveAttribute("data-kind", "rate-limited");
    await expect(alert).toContainText("Réessayez dans 3 s");

    const retry = alert.getByRole("button", { name: "Réessayer" });
    await expect(retry).toBeDisabled();
    const duringCountdown = seen.length;

    reply = recommendationReply();
    await expect(retry).toBeEnabled({ timeout: 9_000 });
    expect(seen.length, "the wait is never retried on its own").toBe(
      duringCountdown,
    );

    await retry.click();
    await expect(page.getByTestId("configuration-total")).toContainText("7 977");
    await expect.poll(() => seen.length).toBe(duringCountdown + 1);
  });

  test("the shared page is accessible and does not overflow at 390px", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${APP_ORIGIN}${SHARE_PATH}`);
    await expect(page.getByTestId("configuration-total")).toContainText("7 977");

    const results = await new AxeBuilder({ page }).analyze();
    const blocking = results.violations
      .filter((violation) => violation.impact === "critical" || violation.impact === "serious")
      .map((violation) => `${violation.id} (${violation.nodes.length} node(s))`);
    expect(blocking).toEqual([]);

    const overflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });
});
