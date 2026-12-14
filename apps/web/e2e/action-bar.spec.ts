import { expect, test } from "@playwright/test";

import { mockApi } from "./api-mock";

const mad = (amount: string) => new RegExp(amount.replace(/ /g, "\\s") + "\\s*MAD");

const FULL_VALUE = "Meilleur rapport qualité/prix";

const BUILDS = [
  { strategy: "BALANCED", full: "Équilibrée", name: "Équilibrée", price: "39 885" },
  {
    strategy: "PERFORMANCE",
    full: "Haut de gamme",
    name: "Haut de gamme",
    price: "39 380",
  },
  { strategy: "VALUE", full: FULL_VALUE, name: "Qualité/prix", price: "39 000" },
];

/**
 * The bar as the user actually sees it. `innerText` skips nodes hidden by the
 * responsive classes, and every laid-out node is measured, so a name loses
 * characters to an ellipsis wherever it is printed rather than wherever the
 * test expects it.
 */
function barReport() {
  const bar = document.querySelector('[data-testid="action-bar"]');
  const summary = document.querySelector('[data-testid="action-bar-summary"]');
  const amount = document.querySelector('[data-testid="action-bar-amount"]');
  if (!bar || !summary || !amount) throw new Error("action bar not rendered");
  const barBox = bar.getBoundingClientRect();
  const amountBox = amount.getBoundingClientRect();

  const clipped = [...summary.querySelectorAll("*")]
    .filter((node) => node.getBoundingClientRect().width > 0)
    .filter((node) => node.scrollWidth > node.clientWidth + 1)
    .map((node) => ({
      text: node.textContent?.trim().slice(0, 40) ?? "",
      scrollWidth: node.scrollWidth,
      clientWidth: node.clientWidth,
    }));

  return {
    rendered: (summary as HTMLElement).innerText.replace(/\s+/g, " ").trim(),
    barHeight: barBox.height,
    clipped,
    amountInside:
      amountBox.left >= barBox.left - 0.5 &&
      amountBox.right <= barBox.right + 0.5 &&
      amount.scrollWidth <= amount.clientWidth + 1,
  };
}

test.describe("step 2 bottom bar", () => {
  test("names every build without truncation at 360px", async ({ page }) => {
    await mockApi(page, {
      recommendation: "recommendation-three",
      presets: "presets-seventeen",
    });
    await page.setViewportSize({ width: 360, height: 844 });
    await page.goto("/etape/2?use_case=GAMING");
    await expect(page.getByRole("tab")).toHaveCount(3);

    for (const build of BUILDS) {
      const tab = page.locator(
        `[data-testid="build-tab"][data-strategy="${build.strategy}"]`,
      );
      await expect(tab).toContainText(build.full);
      await tab.click();

      const report = await page.evaluate(barReport);
      expect(report.rendered, `${build.strategy}: bar text`).toContain(
        build.name,
      );
      expect(report.rendered).toMatch(mad(build.price));
      if (build.strategy === "VALUE") {
        expect(
          report.rendered,
          `VALUE keeps its full label for the tabs, not the bar: ${report.rendered}`,
        ).not.toContain(FULL_VALUE);
      }
      expect(
        report.barHeight,
        `${build.strategy}: bar grew to ${report.barHeight}px`,
      ).toBeLessThanOrEqual(80);
      expect(report.amountInside, `${build.strategy}: price clipped`).toBe(true);
      expect(
        report.clipped,
        `${build.strategy}: clipped nodes ${JSON.stringify(report.clipped)}`,
      ).toEqual([]);
    }
  });
});
