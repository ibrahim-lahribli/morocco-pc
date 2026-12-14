import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

import { mockApi } from "./api-mock";

test.describe("step 1", () => {
  test.beforeEach(async ({ page }) => {
    await mockApi(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/etape/1");
  });

  test("defaults to gaming and carries the use case into step 2", async ({
    page,
  }) => {
    await expect(page.getByRole("radio", { name: /Jeux vidéo/ })).toBeChecked();
    await expect(page.getByTestId("action-bar-summary")).toContainText(
      "Jeux vidéo",
    );
    await expect(page.getByRole("link", { name: /Continuer/ })).toHaveAttribute(
      "href",
      "/etape/2?use_case=GAMING",
    );
  });

  test("the injected API list keeps all three cards enabled", async ({
    page,
  }) => {
    await expect(page.getByRole("radio")).toHaveCount(3);
    for (const radio of await page.getByRole("radio").all()) {
      await expect(radio).toBeEnabled();
    }
  });

  test("a card whose use case is missing from the served list is disabled", async ({
    page,
  }) => {
    await page.unroute("**/v1/meta/options");
    await page.route("**/v1/meta/options", (route) =>
      route.fulfill({
        json: {
          use_cases: [{ value: "GAMING", label: "Jeux vidéo" }],
          currencies: [],
          resolutions: [],
          priorities: [],
          inputs_applied: [],
        },
      }),
    );
    await page.reload();

    await expect(page.getByRole("radio", { name: /Jeux vidéo/ })).toBeEnabled();
    await expect(page.getByRole("radio", { name: /Études/ })).toBeDisabled();
    await expect(page.getByText("Indisponible pour le moment.")).toHaveCount(2);
  });

  test("selecting a card moves the bar and the forward link", async ({
    page,
  }) => {
    await page.getByText("Études & bureautique").click();
    await expect(page.getByRole("radio", { name: /Études/ })).toBeChecked();
    await expect(page.getByTestId("action-bar-summary")).toContainText(
      "Études & bureautique",
    );
    await expect(page.getByRole("link", { name: /Continuer/ })).toHaveAttribute(
      "href",
      "/etape/2?use_case=OFFICE",
    );
  });

  test("arrow keys move the selection", async ({ page }) => {
    await page.getByRole("radio", { name: /Jeux vidéo/ }).focus();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    await expect(page.getByRole("radio", { name: /Création/ })).toBeChecked();
  });

  test("axe finds no critical or serious issue", async ({ page }) => {
    const results = await new AxeBuilder({ page }).analyze();
    const blocking = results.violations
      .filter((v) => v.impact === "critical" || v.impact === "serious")
      .map((v) => `${v.id} (${v.nodes.length} node(s))`);
    expect(blocking).toEqual([]);
  });
});
