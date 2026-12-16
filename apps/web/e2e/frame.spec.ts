import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

import { mockApi, RECOMMENDATION_ID } from "./api-mock";

const WIDTHS = [320, 360, 390, 430, 768, 1024, 1440];

const STEP_URLS = [
  "/etape/1",
  "/etape/2?use_case=GAMING",
  `/etape/3?rec=${RECOMMENDATION_ID}&strategy=PERFORMANCE`,
];

test.describe("S1 frame", () => {
  test("server HTML carries the semantic contract before JS", async ({
    request,
  }) => {
    const response = await request.get("/etape/1");
    expect(response.status()).toBe(200);
    const html = await response.text();

    expect(html).toMatch(/<html[^>]*lang="fr"/);
    expect(html).toMatch(/<html[^>]*dir="ltr"/);

    // Counted on the raw response, which is the only place the pre-hydration
    // markup can be inspected.
    expect(html.match(/<h1[\s>]/g) ?? []).toHaveLength(1);
    expect(html.match(/<main[\s>]/g) ?? []).toHaveLength(1);
    expect(html.match(/<nav[\s>]/g) ?? []).toHaveLength(0);

    expect(html).toContain("De quoi avez-vous besoin ?");
    expect(html).toContain("Morocco-PC");
  });

  test("header and hero render without JavaScript", async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    await page.goto("/etape/1");

    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "De quoi avez-vous besoin ?",
    );
    await expect(page.getByText("Morocco-PC")).toBeVisible();
    await context.close();
  });

  for (const width of WIDTHS) {
    test(`no overflow and symbol anchored at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/etape/1");

      // clientWidth, not innerWidth: the latter excludes the scrollbar, which
      // would let a real overflow slip through.
      const overflow = await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      );
      expect(overflow, `horizontal overflow at ${width}px`).toBeLessThanOrEqual(
        0,
      );

      const hero = await page.getByTestId("hero").boundingBox();
      const anchor = await page
        .getByTestId("hero-symbol-anchor")
        .boundingBox();
      expect(hero).not.toBeNull();
      expect(anchor).not.toBeNull();
      if (!hero || !anchor) return;

      // The hero is full-bleed, so being inside it is also being inside the
      // viewport. The circle must never be cropped at any width.
      expect(anchor.x, `circle clipped at ${width}px`).toBeGreaterThanOrEqual(
        hero.x,
      );
      expect(anchor.x + anchor.width).toBeLessThanOrEqual(hero.x + hero.width);
      expect(anchor.y).toBeGreaterThanOrEqual(hero.y);
      expect(anchor.y + anchor.height).toBeLessThanOrEqual(hero.y + hero.height);
    });
  }

  for (const width of [390, 1440]) {
    test(`the symbol sits at the same place on every step at ${width}px`, async ({
      page,
    }) => {
      await mockApi(page);
      await page.setViewportSize({ width, height: 900 });

      const placements: number[][] = [];
      for (const url of STEP_URLS) {
        await page.goto(url);
        const hero = await page.getByTestId("hero").boundingBox();
        const symbol = await page
          .getByTestId("hero-symbol-anchor")
          .locator("xpath=..")
          .boundingBox();
        expect(hero, `no hero on ${url}`).not.toBeNull();
        expect(symbol, `no symbol on ${url}`).not.toBeNull();
        if (!hero || !symbol) continue;

        placements.push([
          symbol.x - hero.x,
          symbol.y - hero.y,
          symbol.width,
          symbol.height,
        ]);
      }

      expect(placements).toHaveLength(STEP_URLS.length);
      expect(placements[1], "step 2 differs from step 1").toEqual(placements[0]);
      expect(placements[2], "step 3 differs from step 1").toEqual(placements[0]);
    });
  }

  test("axe finds no critical or serious issue", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/etape/1");

    const results = await new AxeBuilder({ page }).analyze();
    const blocking = results.violations
      .filter((v) => v.impact === "critical" || v.impact === "serious")
      .map((v) => `${v.id} (${v.nodes.length} node(s))`);

    expect(blocking).toEqual([]);
  });
});
