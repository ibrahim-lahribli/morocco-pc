import { expect, test } from "@playwright/test";

/**
 * The temporary noindex directive is set on the root layout metadata. This
 * reads the raw server HTML (no JavaScript), so a client-side-only tag or a
 * missing inheritance on /c/[id] fails here.
 */
const SHARE_ID = "22222222-2222-4222-8222-222222222222";

test("raw HTML of /etape/1 and /c/<id> carries the temporary noindex", async ({
  request,
}) => {
  for (const path of ["/etape/1", `/c/${SHARE_ID}`]) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(200);
    const html = await response.text();
    expect(html, path).toMatch(
      /<meta name="robots" content="noindex, nofollow"\s*\/?>/,
    );
  }
});
