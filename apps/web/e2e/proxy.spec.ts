import { expect, test } from "@playwright/test";

/**
 * The route handler is the one part of the API path the mocked suites cannot
 * see: `e2e/api-mock.ts` answers `/v1/**` in the browser, so the request never
 * reaches `app/v1/[...path]/route.ts`. These gates use the standalone request
 * fixture and mock nothing, and the e2e server starts with
 * `API_BASE_URL=""` so the refusal below is deterministic.
 */
test.describe("proxy", () => {
  test("a path outside the contract allowlist is refused", async ({
    request,
  }) => {
    const response = await request.get("/v1/bogus");
    expect(response.status()).toBe(404);
    expect((await response.json()).error).toBe("NOT_FOUND");
  });

  test("a dotted segment never reaches the upstream tree", async ({
    request,
  }) => {
    const response = await request.get("/v1/catalog/products/foo.bar");
    expect(response.status()).toBe(404);
    expect((await response.json()).error).toBe("NOT_FOUND");
  });

  test("an unset API origin is named, not guessed", async ({ request }) => {
    const response = await request.get(
      "/v1/presets?use_case=GAMING&currency=MAD",
    );
    expect(response.status()).toBe(503);
    const body = await response.json();
    expect(body.error).toBe("API_BASE_URL_NOT_SET");
    expect(body.message).toContain("API_BASE_URL");
    expect(body.message).not.toContain("NEXT_PUBLIC");
  });
});
