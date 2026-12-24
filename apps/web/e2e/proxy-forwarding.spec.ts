import { spawn } from "node:child_process";
import http from "node:http";

import { expect, test } from "@playwright/test";

/**
 * The forwarded half of the proxy. `e2e/proxy.spec.ts` can only see the refusals
 * because the e2e server starts with an empty origin, and `e2e/api-mock.ts`
 * answers `/v1/**` in the browser, so nothing else ever reaches the handler with
 * an upstream in front of it. This suite starts its own server from the same
 * build the suite is running against, pointed at a local stub, so no live API is
 * involved.
 */
const APP_PORT = 3411;
const STUB_PORT = 9911;
const APP_ORIGIN = `http://127.0.0.1:${APP_PORT}`;
const PROXY_SECRET = "test-web-proxy-secret-not-real";

type Seen = {
  method: string;
  url: string;
  body: string;
  contentType: string | null;
  headers: http.IncomingHttpHeaders;
};

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function stopTree(child: ReturnType<typeof spawn>) {
  if (child.pid === undefined) return;
  if (process.platform === "win32") {
    spawn(`taskkill /F /T /PID ${child.pid}`, { shell: true, stdio: "ignore" });
  } else {
    child.kill("SIGTERM");
  }
}

test.describe("proxy forwarding", () => {
  let stub: http.Server | null = null;
  let server: ReturnType<typeof spawn> | null = null;
  let seen: Seen[] = [];
  let reply: { status: number; headers: Record<string, string>; body: string } = {
    status: 200,
    headers: { "content-type": "application/json" },
    body: "{}",
  };

  test.beforeAll(async () => {
    stub = http.createServer((request, response) => {
      const chunks: Buffer[] = [];
      request.on("data", (chunk) => chunks.push(chunk));
      request.on("end", () => {
        seen.push({
          method: request.method ?? "",
          url: request.url ?? "",
          body: Buffer.concat(chunks).toString("utf8"),
          contentType: request.headers["content-type"] ?? null,
          headers: request.headers,
        });
        response.writeHead(reply.status, reply.headers);
        response.end(reply.body);
      });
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
        WEB_PROXY_SECRET: PROXY_SECRET,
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
    await new Promise((resolve) => stub?.close(resolve));
  });

  test.beforeEach(() => {
    seen = [];
    reply = {
      status: 200,
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ok: true }),
    };
  });

  test("a successful GET is forwarded and its status and headers survive", async () => {
    reply = {
      status: 200,
      headers: {
        "content-type": "application/json",
        "retry-after": "4",
        "x-request-id": "req-get-1",
      },
      body: JSON.stringify({ budget_stops: [8000] }),
    };

    const response = await fetch(
      `${APP_ORIGIN}/v1/presets?use_case=GAMING&currency=MAD`,
    );

    expect(seen.length).toBe(1);
    expect(seen[0].method).toBe("GET");
    expect(seen[0].url).toBe("/v1/presets?use_case=GAMING&currency=MAD");
    expect(seen[0].body).toBe("");

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(response.headers.get("retry-after")).toBe("4");
    expect(response.headers.get("x-request-id")).toBe("req-get-1");
    expect(await response.json()).toEqual({ budget_stops: [8000] });
  });

  test("a successful POST forwards its body and returns the upstream answer", async () => {
    reply = {
      status: 201,
      headers: {
        "content-type": "application/json",
        "x-request-id": "req-post-1",
      },
      body: JSON.stringify({ id: "created-1" }),
    };
    const payload = JSON.stringify({ budget_amount: 10000, use_case: "GAMING" });

    const response = await fetch(`${APP_ORIGIN}/v1/recommendations`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: payload,
    });

    expect(seen.length).toBe(1);
    expect(seen[0].method).toBe("POST");
    expect(seen[0].url).toBe("/v1/recommendations");
    expect(seen[0].body).toBe(payload);
    expect(seen[0].contentType).toBe("application/json");

    expect(response.status).toBe(201);
    expect(response.headers.get("x-request-id")).toBe("req-post-1");
    expect(await response.json()).toEqual({ id: "created-1" });
  });

  test("a 429 keeps its status, Retry-After and X-Request-Id", async () => {
    reply = {
      status: 429,
      headers: {
        "content-type": "application/json",
        "retry-after": "13",
        "x-request-id": "req-ratelimit-1",
      },
      body: JSON.stringify({ error: "RATE_LIMITED" }),
    };

    const response = await fetch(
      `${APP_ORIGIN}/v1/presets?use_case=GAMING&currency=MAD`,
    );

    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("13");
    expect(response.headers.get("x-request-id")).toBe("req-ratelimit-1");
    expect(await response.json()).toEqual({ error: "RATE_LIMITED" });
  });

  test("cache headers, rate-limit headers and If-None-Match survive the proxy", async () => {
    reply = {
      status: 200,
      headers: {
        "content-type": "application/json",
        "cache-control": "public, max-age=30, stale-while-revalidate=120",
        etag: 'W/"abc123"',
        "x-ratelimit-limit": "120",
        "x-ratelimit-remaining": "119",
        "x-ratelimit-reset": "60",
        "x-request-id": "req-cache-1",
        "x-not-forwarded": "drop-me",
      },
      body: JSON.stringify({ budget_stops: [8000] }),
    };

    const response = await fetch(
      `${APP_ORIGIN}/v1/presets?use_case=GAMING&currency=MAD`,
      { headers: { "if-none-match": 'W/"abc123"' } },
    );

    expect(seen[0].headers["if-none-match"]).toBe('W/"abc123"');
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe(
      "public, max-age=30, stale-while-revalidate=120",
    );
    expect(response.headers.get("etag")).toBe('W/"abc123"');
    expect(response.headers.get("x-ratelimit-limit")).toBe("120");
    expect(response.headers.get("x-ratelimit-remaining")).toBe("119");
    expect(response.headers.get("x-ratelimit-reset")).toBe("60");
    expect(response.headers.get("x-request-id")).toBe("req-cache-1");
    expect(response.headers.get("x-not-forwarded")).toBeNull();
  });

  test("a 304 from the API survives with its validators and no body", async () => {
    reply = {
      status: 304,
      headers: {
        "cache-control": "public, max-age=30, stale-while-revalidate=120",
        etag: 'W/"abc123"',
      },
      body: "",
    };

    const response = await fetch(
      `${APP_ORIGIN}/v1/presets?use_case=GAMING&currency=MAD`,
      { headers: { "if-none-match": 'W/"abc123"' } },
    );

    expect(seen[0].headers["if-none-match"]).toBe('W/"abc123"');
    expect(response.status).toBe(304);
    expect(response.headers.get("cache-control")).toBe(
      "public, max-age=30, stale-while-revalidate=120",
    );
    expect(response.headers.get("etag")).toBe('W/"abc123"');
    expect(await response.text()).toBe("");
  });

  test("the proxy uses CF-Connecting-IP and drops browser spoofing", async () => {
    const response = await fetch(
      `${APP_ORIGIN}/v1/presets?use_case=GAMING&currency=MAD`,
      {
        headers: {
          "cf-connecting-ip": "203.0.113.9",
          // The browser wrote conflicting identity headers; none may win.
          "x-forwarded-for": "192.0.2.55, 198.51.100.9",
          "true-client-ip": "198.51.100.3",
          "x-client-ip": "198.51.100.1",
          "x-web-proxy-secret": "wrong-browser-secret",
          "x-real-ip": "198.51.100.2",
        },
      },
    );

    expect(response.status).toBe(200);
    expect(seen[0].headers["x-client-ip"]).toBe("203.0.113.9");
    expect(seen[0].headers["x-web-proxy-secret"]).toBe(PROXY_SECRET);
    expect(seen[0].headers["cf-connecting-ip"]).toBeUndefined();
    expect(seen[0].headers["true-client-ip"]).toBeUndefined();
    expect(seen[0].headers["x-real-ip"]).toBeUndefined();
    expect(seen[0].headers["x-forwarded-for"]).toBeUndefined();
  });

  test("missing or invalid CF-Connecting-IP sends no client IP and never falls back to XFF or True-Client-IP", async () => {
    for (const cfConnectingIp of [undefined, "192.0.2.55, 203.0.113.9", "not-an-ip"]) {
      const headers: Record<string, string> = {
        "x-forwarded-for": "203.0.113.9",
        "true-client-ip": "203.0.113.9",
      };
      if (cfConnectingIp !== undefined) headers["cf-connecting-ip"] = cfConnectingIp;
      const before = seen.length;

      const response = await fetch(
        `${APP_ORIGIN}/v1/presets?use_case=GAMING&currency=MAD`,
        { headers },
      );

      expect(response.status).toBe(200);
      expect(seen.length).toBe(before + 1);
      expect(seen[before].headers["x-client-ip"]).toBeUndefined();
      expect(seen[before].headers["x-web-proxy-secret"]).toBeUndefined();
      expect(seen[before].headers["x-forwarded-for"]).toBeUndefined();
      expect(seen[before].headers["true-client-ip"]).toBeUndefined();
    }
  });
});
