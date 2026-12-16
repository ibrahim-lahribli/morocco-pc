import { expect, test } from "@playwright/test";

import { fixture, mockApi, RECOMMENDATION_ID } from "./api-mock";

const mad = (amount: string) => new RegExp(amount.replace(/ /g, "\\s") + "\\s*MAD");

test.describe("step 2", () => {
  test.beforeEach(async ({ page }) => {
    await mockApi(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/etape/2?use_case=GAMING");
  });

  test("the ladder comes from the API and opens on 10 000", async ({ page }) => {
    await expect(page.getByTestId("budget-amount")).toContainText(mad("10 000"));
    const slider = page.getByRole("slider", { name: "Budget des composants" });
    await expect(slider).toHaveAttribute("aria-valuetext", mad("10 000"));
    await expect(slider).toHaveValue("1");
  });

  test("two builds become tabs ordered BALANCED first", async ({ page }) => {
    const tabs = page.getByRole("tab");
    await expect(tabs).toHaveCount(2);
    await expect(tabs.nth(0)).toHaveAttribute("data-strategy", "BALANCED");
    await expect(tabs.nth(1)).toHaveAttribute("data-strategy", "PERFORMANCE");
    await expect(tabs.nth(0)).toContainText("Recommandée");
    await expect(tabs.nth(0)).toContainText(mad("7 977"));

    // The real negative delta: PERFORMANCE is cheaper than BALANCED.
    await expect(tabs.nth(1).getByTestId("delta")).toContainText("−101");
  });

  test("selecting a tab moves the card, the bar and the forward link", async ({
    page,
  }) => {
    await page.getByRole("tab", { name: /Haut de gamme/ }).click();
    await expect(page.getByTestId("build-card")).toHaveAttribute(
      "data-strategy",
      "PERFORMANCE",
    );
    await expect(page.getByTestId("build-total")).toContainText("7 876");
    await expect(page.getByTestId("action-bar-summary")).toContainText(
      "Haut de gamme",
    );
    await expect(page.getByTestId("action-bar-summary")).toContainText(
      mad("7 876"),
    );
    await expect(page.getByRole("link", { name: /Continuer/ })).toHaveAttribute(
      "href",
      `/etape/3?rec=${RECOMMENDATION_ID}&strategy=PERFORMANCE`,
    );
  });

  test("a non-PASS status renders a warning, not the reassurance", async ({
    page,
  }) => {
    await expect(page.getByTestId("build-compatibility")).toContainText(
      "Compatibilité à vérifier",
    );
    await expect(page.getByTestId("build-card")).not.toContainText(
      "Aucune incompatibilité détectée",
    );
  });

  test("one build renders no tab strip", async ({ page }) => {
    await page.unroute(/\/v1\/recommendations\/[^/]+$/);
    await page.route(/\/v1\/recommendations\/[^/]+$/, (route) =>
      route.fulfill({ json: fixture("recommendation-one") }),
    );
    await page.reload();
    await expect(page.getByTestId("build-card")).toBeVisible();
    await expect(page.getByTestId("build-tabs")).toHaveCount(0);
    await expect(page.getByTestId("build-compatibility")).toContainText(
      "Aucune incompatibilité détectée",
    );
  });

  test("zero builds explain the empty result", async ({ page }) => {
    await page.unroute(/\/v1\/recommendations\/[^/]+$/);
    await page.route(/\/v1\/recommendations\/[^/]+$/, (route) =>
      route.fulfill({ json: fixture("recommendation-empty") }),
    );
    await page.reload();
    await expect(page.getByTestId("build-empty")).toContainText(
      "Aucune configuration compatible à ce budget",
    );
    await expect(page.getByTestId("build-tabs")).toHaveCount(0);
  });

  test("422 prints its field errors inline", async ({ page }) => {
    await mockApi(page, {
      post: (route) =>
        route.fulfill({
          status: 422,
          json: {
            error: "VALIDATION_ERROR",
            message: "Le budget doit être supérieur à 0.",
            details: [
              { field: "budget_amount", message: "Doit être strictement positif." },
            ],
          },
        }),
    });
    await page.goto("/etape/2?use_case=GAMING");
    await page.getByRole("slider", { name: "Budget des composants" }).focus();
    await page.keyboard.press("Home");

    const alert = page.getByTestId("api-error");
    await expect(alert).toHaveAttribute("data-kind", "validation");
    await expect(alert).toContainText("budget_amount");
    await expect(alert).toContainText("Doit être strictement positif.");
  });

  test("429 counts down from Retry-After and does not retry itself", async ({
    page,
  }) => {
    await mockApi(page, {
      post: (route) =>
        route.fulfill({
          status: 429,
          headers: { "retry-after": "7" },
          json: { error: "RATE_LIMITED", message: "Trop de demandes." },
        }),
    });
    await page.goto("/etape/2?use_case=GAMING");
    await page.getByRole("slider", { name: "Budget des composants" }).focus();
    await page.keyboard.press("Home");

    const alert = page.getByTestId("api-error");
    await expect(alert).toHaveAttribute("data-kind", "rate-limited");
    await expect(alert).toContainText("Réessayez dans 7 s");
    await expect(alert.getByRole("button", { name: "Réessayer" })).toBeDisabled();
  });

  test("503 is one service-unavailable state", async ({ page }) => {
    await mockApi(page, {
      post: (route) =>
        route.fulfill({
          status: 503,
          json: {
            error: "SCORING_MODEL_UNAVAILABLE",
            message: "Aucun modèle actif.",
          },
        }),
    });
    await page.goto("/etape/2?use_case=GAMING");
    await page.getByRole("slider", { name: "Budget des composants" }).focus();
    await page.keyboard.press("Home");

    const alert = page.getByTestId("api-error");
    await expect(alert).toHaveAttribute("data-kind", "unavailable");
    await expect(alert).toContainText("Service indisponible");
  });
});
