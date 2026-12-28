import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

import { RECOMMENDATION_ID, fixture, mockApi } from "./api-mock";

/**
 * The two document boundaries. These pages carry no data of their own, so they
 * are proven against the shared e2e server; the statuses `/c/[id]` answers
 * themselves live in `e2e/share-route.spec.ts`, which controls the upstream.
 */
const MISSING_PATHS = [
  "/etape/9",
  "/etape/0",
  "/etape/abc",
  "/this-page-does-not-exist-m06",
];

const countMatches = (text: string, pattern: RegExp) =>
  (text.match(pattern) ?? []).length;

/** A build with no `components` array: the view layer renders zero components. */
const buildWithoutComponents = () => ({
  ...fixture("recommendation-two"),
  builds: [{ strategy_key: "BALANCED", total_price: 7977 }],
});

/**
 * A non-array `not_included`: `ExcludedCard` still maps it, so render throws and
 * the app error boundary takes over. This is a genuine render failure, not a
 * malformed `builds` shape.
 */
const unrenderableRecommendation = () => ({
  ...fixture("recommendation-two"),
  not_included: "not-an-array",
});

test.describe("not-found boundary", () => {
  for (const path of MISSING_PATHS) {
    test(`${path} answers 404 with the not-found page`, async ({ request }) => {
      const response = await request.get(path);
      const html = await response.text();

      expect(response.status(), path).toBe(404);
      expect(html).toContain('data-testid="not-found"');
      expect(html).not.toContain('data-testid="app-error"');
      expect(countMatches(html, /<title[^>]*>/g)).toBe(1);
      expect(countMatches(html, /<h1[\s>]/g)).toBe(1);
      expect(countMatches(html, /<main[\s>]/g)).toBe(1);
      expect(html).toContain('lang="fr"');
      expect(html).toContain("Page introuvable");
    });
  }

  test("the call to action returns to step 1", async ({ page }) => {
    await page.goto("/etape/9");
    const link = page.getByTestId("not-found-home");
    await expect(link).toHaveText("Créer une configuration");
    await link.click();
    await expect(page).toHaveURL(/\/etape\/1$/);
  });

  for (const width of [320, 360, 390]) {
    test(`the page fits ${width}px and its action is tappable`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 640 });
      await page.goto("/etape/9");
      await expect(page.getByTestId("not-found")).toBeVisible();

      const overflow = await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      );
      expect(overflow, `overflow at ${width}`).toBeLessThanOrEqual(0);

      const box = await page.getByTestId("not-found-home").boundingBox();
      expect(box).not.toBeNull();
      expect(box?.height, `touch target at ${width}`).toBeGreaterThanOrEqual(44);
      expect(box?.x, `inside viewport at ${width}`).toBeGreaterThanOrEqual(-1);
      expect(
        (box?.x ?? 0) + (box?.width ?? 0),
        `inside viewport at ${width}`,
      ).toBeLessThanOrEqual(width + 1);
    });
  }

  test("the not-found page is accessible at a phone width", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/etape/9");
    await expect(page.getByTestId("not-found")).toBeVisible();

    const results = await new AxeBuilder({ page }).analyze();
    const blocking = results.violations
      .filter(
        (violation) =>
          violation.impact === "critical" || violation.impact === "serious",
      )
      .map((violation) => `${violation.id} (${violation.nodes.length} node(s))`);
    expect(blocking).toEqual([]);
  });
});

test.describe("error boundary", () => {
  test("a build with no components array renders safely with zero components", async ({
    page,
  }) => {
    await mockApi(page, {
      get: (route) => route.fulfill({ json: buildWithoutComponents() }),
    });

    await page.goto(`/etape/3?rec=${RECOMMENDATION_ID}&strategy=BALANCED`);
    await expect(page.getByTestId("app-error")).toHaveCount(0);
    await expect(page.getByTestId("no-build")).toHaveCount(0);
    await expect(page.getByTestId("component-composition")).toBeVisible();
    await expect(page.getByTestId("composition-count")).toHaveText(
      "0 composants",
    );
    await expect(page.getByTestId("group-toggle")).toHaveCount(0);
  });

  test("a render failure shows the error page and recovers on retry", async ({
    page,
  }) => {
    let broken = true;
    await mockApi(page, {
      get: (route) =>
        route.fulfill({
          json: broken ? unrenderableRecommendation() : fixture("recommendation-two"),
        }),
    });

    await page.goto(`/etape/3?rec=${RECOMMENDATION_ID}&strategy=BALANCED`);
    const failure = page.getByTestId("app-error");
    await expect(failure).toBeVisible();
    await expect(failure).toHaveAttribute("role", "alert");
    await expect(failure.getByRole("heading", { level: 1 })).toHaveText(
      "Service indisponible",
    );
    await expect(page.getByTestId("configuration-total")).toHaveCount(0);

    broken = false;
    await page.getByTestId("error-retry").click();
    await expect(page.getByTestId("component-composition")).toBeVisible();
    await expect(page.getByTestId("app-error")).toHaveCount(0);
  });

  test("a client-side 404 on step 3 stays the in-page not-found alert", async ({
    page,
  }) => {
    await mockApi(page, {
      get: (route) =>
        route.fulfill({
          status: 404,
          json: { error: "NOT_FOUND", message: "Recommendation not found" },
        }),
    });
    await page.goto(`/etape/3?rec=${RECOMMENDATION_ID}&strategy=BALANCED`);

    await expect(page.getByTestId("api-error")).toHaveAttribute(
      "data-kind",
      "not-found",
    );
    await expect(page.getByTestId("app-error")).toHaveCount(0);
    await expect(page.getByTestId("share-bar")).toHaveCount(0);
  });
});
