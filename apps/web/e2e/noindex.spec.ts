import { expect, test } from "@playwright/test";

/**
 * The temporary noindex directive is set on the root layout metadata. This
 * reads the raw server HTML (no JavaScript), so a client-side-only tag fails
 * here. `/c/[id]` is excluded: the shared e2e server runs with an empty
 * `API_BASE_URL`, so that route answers its error page rather than a
 * configuration. Its robots tag and its 404 page are proven against a controlled
 * upstream in `e2e/share-route.spec.ts`.
 */
test("raw HTML of /etape/1 carries the temporary noindex", async ({
  request,
}) => {
  const response = await request.get("/etape/1");
  expect(response.status()).toBe(200);
  const html = await response.text();
  expect(html).toMatch(/<meta name="robots" content="noindex, nofollow"\s*\/?>/);
});
