import { expect, test } from "@playwright/test";

import { fixture, mockApi, RECOMMENDATION_ID } from "./api-mock";

const toNumber = (text: string) => Number(text.replace(/[^\d]/g, ""));

test.describe("step 3", () => {
  test.beforeEach(async ({ page }) => {
    await mockApi(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/etape/3?rec=${RECOMMENDATION_ID}&strategy=PERFORMANCE`);
  });

  test("the hero states the build, the usage, the budget and the total", async ({
    page,
  }) => {
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Votre configuration",
    );
    const hero = page.getByTestId("hero");
    await expect(hero).toContainText("Haut de gamme");
    await expect(hero).toContainText("Jeux vidéo");
    await expect(hero).toContainText("Budget 10 000 MAD");
    await expect(hero).toContainText("Calculée le 14 décembre 2026");
    await expect(
      page.getByTestId("configuration-total"),
    ).toContainText("7 876");
  });

  test("the table groups the eight components and sums them", async ({
    page,
  }) => {
    await expect(page.getByTestId("component-row")).toHaveCount(8);

    const rows = (await page.getByTestId("component-price").allInnerTexts())
      .map(toNumber)
      .reduce((sum, price) => sum + price, 0);
    const groups = (await page.getByTestId("group-total").allInnerTexts())
      .map(toNumber)
      .reduce((sum, price) => sum + price, 0);

    expect(groups).toBe(rows);
    expect(toNumber(await page.getByTestId("table-total").innerText())).toBe(
      rows,
    );
    expect(toNumber(await page.getByTestId("table-total").innerText())).toBe(
      7876,
    );
  });

  test("the count follows components.length, not a fixed 8", async ({
    page,
  }) => {
    await mockApi(page, { recommendation: "recommendation-nine" });
    await page.goto(`/etape/3?rec=${RECOMMENDATION_ID}&strategy=BALANCED`);
    await expect(page.getByTestId("component-row")).toHaveCount(9);
    await expect(page.getByText("9 éléments")).toBeVisible();
    await expect(page.getByTestId("compatibility-note")).toContainText(
      "Contrôle effectué sur les 9 composants.",
    );
  });

  test("UNKNOWN is a warning panel that names the status", async ({ page }) => {
    const note = page.getByTestId("compatibility-note");
    await expect(note).toContainText("Compatibilité à vérifier");
    await expect(note).toContainText("UNKNOWN");
    await expect(note).not.toContainText("Aucune incompatibilité détectée");
  });

  test("the share panel carries the public, read-only route", async ({
    page,
  }) => {
    const link = page.getByTestId("share-url");
    await expect(link).toContainText(`/c/${RECOMMENDATION_ID}`);
    const href = await page.getByTestId("share-whatsapp").getAttribute("href");
    const shared = new URL(href ?? "").searchParams.get("text") ?? "";
    expect(shared).toContain(`/c/${RECOMMENDATION_ID}`);
  });

  test("PASS renders the reassurance and the checked count", async ({
    page,
  }) => {
    await mockApi(page, { recommendation: "recommendation-one" });
    await page.goto(`/etape/3?rec=${RECOMMENDATION_ID}&strategy=BALANCED`);
    const note = page.getByTestId("compatibility-note");
    await expect(note).toContainText("Aucune incompatibilité détectée");
    await expect(note).toContainText("8 composants");
  });

  test("zero builds render the empty-result state", async ({ page }) => {
    await mockApi(page, { recommendation: "recommendation-empty" });
    await page.goto(`/etape/3?rec=${RECOMMENDATION_ID}&strategy=BALANCED`);
    await expect(page.getByTestId("no-build")).toContainText(
      "Aucune configuration compatible à ce budget",
    );
  });

  test("no recommendation id asks for one instead of fetching", async ({
    page,
  }) => {
    await page.goto("/etape/3");
    await expect(page.getByTestId("missing-recommendation")).toBeVisible();
  });

  test("the public share route renders the same view from the id alone", async ({
    page,
  }) => {
    await page.goto(`/c/${RECOMMENDATION_ID}`);
    await expect(page.getByTestId("configuration-total")).toContainText("7 977");
    await expect(page.getByTestId("build-tabs")).toHaveCount(0);
  });

  test("no horizontal overflow at 360, 390 and 1440", async ({ page }) => {
    for (const width of [360, 390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`/etape/3?rec=${RECOMMENDATION_ID}&strategy=BALANCED`);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, `overflow at ${width}`).toBeLessThanOrEqual(0);
    }
  });

  test("the excluded list is the API's five items", async ({ page }) => {
    const card = page.getByTestId("excluded-card");
    const items = card.getByRole("listitem");
    await expect(items).toHaveCount(5);
    expect(await items.allInnerTexts()).toEqual([
      "Windows",
      "Montage",
      "Livraison",
      "Écran",
      "Clavier et souris",
    ]);
  });

  test("a share route with no build returns the error state", async ({
    page,
  }) => {
    await mockApi(page);
    await page.route(/\/v1\/recommendations\/[^/]+$/, (route) =>
      route.fulfill({
        status: 404,
        json: { error: "NOT_FOUND", message: "Recommendation not found" },
      }),
    );
    await page.goto(`/c/${RECOMMENDATION_ID}`);
    await expect(page.getByTestId("api-error")).toHaveAttribute(
      "data-kind",
      "not-found",
    );
  });

  test("fixtures are not a second contract copy", async () => {
    expect(fixture("recommendation-two").builds.length).toBe(2);
  });
});
