import { expect, test, type Page } from "@playwright/test";

import { fixture, mockApi, RECOMMENDATION_ID } from "./api-mock";

const toNumber = (text: string) => Number(text.replace(/[^\d]/g, ""));
const STEP3_URL = `/etape/3?rec=${RECOMMENDATION_ID}&strategy=PERFORMANCE`;

const groupToggle = (page: Page, name: string) =>
  page.locator(`[data-testid="group-toggle"][data-group="${name}"]`);

async function openShareSheet(page: Page) {
  await page.getByTestId("share-open").click();
  await expect(page.getByTestId("share-sheet")).toHaveJSProperty("open", true);
}

test.describe("step 3", () => {
  test.beforeEach(async ({ page }) => {
    await mockApi(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(STEP3_URL);
  });

  test("the hero states the build, usage, budget, total and budget figures", async ({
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
    await expect(page.getByTestId("budget-share")).toHaveText("79 %");
    await expect(page.getByTestId("budget-remaining")).toContainText(
      "2 124",
    );
    await expect(hero).toContainText("Budget composants 10 000 MAD");
    await expect(hero).not.toContainText("Prix indicatifs");
    await expect(page.getByTestId("recommended-badge")).toHaveCount(0);
  });

  test("the recommended badge appears only for the recommended build", async ({
    page,
  }) => {
    await page.goto(
      `/etape/3?rec=${RECOMMENDATION_ID}&strategy=BALANCED`,
    );
    await expect(page.getByTestId("recommended-badge")).toContainText(
      "Recommandée",
    );
    await expect(page.getByTestId("configuration-total")).toContainText(
      "7 977",
    );
  });

  test("the composition groups are collapsed by default and expand independently", async ({
    page,
  }) => {
    await expect(page.getByTestId("composition-count")).toHaveText(
      "8 composants",
    );
    const toggles = page.getByTestId("group-toggle");
    await expect(toggles).toHaveCount(2);
    await expect(toggles.nth(0)).toHaveAttribute("aria-expanded", "false");
    await expect(toggles.nth(1)).toHaveAttribute("aria-expanded", "false");
    await expect(page.getByTestId("component-row")).toHaveCount(0);
    await expect(page.getByTestId("table-total")).toContainText("7 876");

    const performances = groupToggle(page, "Performances");
    await performances.click();
    await expect(performances).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByTestId("component-row")).toHaveCount(4);
    const panel = page.getByTestId("group-panel");
    await expect(panel).toContainText("AMD Ryzen 5 5600");
    await expect(panel).toContainText("MSI GeForce RTX 4060 Ventus 2X 8G");
    await expect(groupToggle(page, "Plateforme & boîtier")).toHaveAttribute(
      "aria-expanded",
      "false",
    );

    await performances.click();
    await expect(performances).toHaveAttribute("aria-expanded", "false");
    await expect(page.getByTestId("component-row")).toHaveCount(0);

    const platform = groupToggle(page, "Plateforme & boîtier");
    await platform.click();
    await expect(platform).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByTestId("component-row")).toHaveCount(4);
    await expect(page.getByTestId("group-panel")).toContainText(
      "MSI B550M PRO-VDH WiFi",
    );
  });

  test("category subtotals and row prices sum to the real total", async ({
    page,
  }) => {
    await expect(page.getByTestId("group-toggle")).toHaveCount(2);
    const groupTotals = (
      await page.getByTestId("group-total").allInnerTexts()
    ).map(toNumber);
    expect(groupTotals.reduce((sum, value) => sum + value, 0)).toBe(7876);

    await groupToggle(page, "Performances").click();
    await groupToggle(page, "Plateforme & boîtier").click();

    const rows = (
      await page.getByTestId("component-price").allInnerTexts()
    ).map(toNumber);
    expect(rows).toHaveLength(8);
    expect(rows.reduce((sum, price) => sum + price, 0)).toBe(7876);
    expect(toNumber(await page.getByTestId("table-total").innerText())).toBe(
      7876,
    );
  });

  test("the count follows components.length, not a fixed 8", async ({
    page,
  }) => {
    await mockApi(page, { recommendation: "recommendation-nine" });
    await page.goto(
      `/etape/3?rec=${RECOMMENDATION_ID}&strategy=BALANCED`,
    );
    await expect(page.getByTestId("composition-count")).toHaveText(
      "9 composants",
    );
    await groupToggle(page, "Performances").click();
    await groupToggle(page, "Plateforme & boîtier").click();
    await expect(page.getByTestId("component-row")).toHaveCount(9);
    await expect(page.getByTestId("compatibility-note")).toContainText(
      "Contrôle effectué sur les 9 composants.",
    );
  });

  test("UNKNOWN is a compact warning panel that names the status", async ({
    page,
  }) => {
    const note = page.getByTestId("compatibility-note");
    await expect(note).toContainText("Compatibilité à vérifier");
    await expect(note).toContainText("UNKNOWN");
    await expect(note).not.toContainText("Aucune incompatibilité détectée");
  });

  test("FAIL is a warning panel, never a success state", async ({ page }) => {
    const failing = fixture("recommendation-two");
    failing.builds[0].compatibility_status = "FAIL";
    await mockApi(page, {
      get: (route) => route.fulfill({ json: failing }),
    });
    await page.goto(STEP3_URL);
    const note = page.getByTestId("compatibility-note");
    await expect(note).toContainText("Compatibilité à vérifier");
    await expect(note).toContainText("FAIL");
    await expect(note).not.toContainText("Aucune incompatibilité détectée");
  });

  test("PASS renders the reassurance and the checked count", async ({
    page,
  }) => {
    await mockApi(page, { recommendation: "recommendation-one" });
    await page.goto(
      `/etape/3?rec=${RECOMMENDATION_ID}&strategy=BALANCED`,
    );
    const note = page.getByTestId("compatibility-note");
    await expect(note).toContainText("Aucune incompatibilité détectée");
    await expect(note).toContainText("8 composants");
  });

  test("the excluded list is the API's five items and the explanatory copy", async ({
    page,
  }) => {
    const card = page.getByTestId("excluded-card");
    await expect(card).toContainText("À prévoir séparément");
    const items = card.getByRole("listitem");
    await expect(items).toHaveCount(5);
    expect(await items.allInnerTexts()).toEqual([
      "Windows",
      "Montage",
      "Livraison",
      "Écran",
      "Clavier et souris",
    ]);
    await expect(card).toContainText(
      "Ces éléments ne sont pas compris dans le prix des composants.",
    );
  });

  test("an over-budget configuration shows the real percentage and negative rest", async ({
    page,
  }) => {
    const over = fixture("recommendation-two");
    over.budget_amount = 5000;
    await mockApi(page, {
      get: (route) => route.fulfill({ json: over }),
    });
    await page.goto(STEP3_URL);
    await expect(page.getByTestId("budget-share")).toHaveText("158 %");
    await expect(page.getByTestId("budget-remaining")).toContainText(
      "2 876",
    );
    await expect(page.getByTestId("hero")).toContainText("Budget dépassé");
    await expect(
      page.getByRole("progressbar", { name: "Budget utilisé" }),
    ).toHaveAttribute("aria-valuenow", "100");
    expect(
      await page
        .getByTestId("budget-bar")
        .evaluate((element) => (element as HTMLElement).style.width),
    ).toBe("100%");
  });

  test("a missing budget shows a safe fallback instead of a fake percentage", async ({
    page,
  }) => {
    const missing = fixture("recommendation-two");
    missing.budget_amount = null;
    await mockApi(page, {
      get: (route) => route.fulfill({ json: missing }),
    });
    await page.goto(STEP3_URL);
    await expect(page.getByTestId("budget-missing")).toContainText(
      "Budget non communiqué",
    );
    await expect(page.getByTestId("budget-share")).toHaveCount(0);
    await expect(page.getByTestId("budget-bar")).toHaveCount(0);
  });

  test("the sticky footer carries the real total and opens the sheet", async ({
    page,
  }) => {
    await expect(page.getByTestId("share-bar")).toBeVisible();
    await expect(page.getByTestId("share-bar-total")).toContainText("7 876");
    const open = page.getByTestId("share-open");
    await expect(open).toContainText("Partager");
    await expect(open).toHaveAttribute("aria-haspopup", "dialog");
    await expect(open).toHaveAttribute("aria-expanded", "false");
    await expect(page.getByTestId("share-sheet")).toHaveJSProperty(
      "open",
      false,
    );
    await expect(page.getByText("Partager ma configuration")).toHaveCount(0);

    await openShareSheet(page);
    const dialog = page.getByRole("dialog", {
      name: "Partager ma configuration",
    });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText(
      "Envoyez votre configuration pour avoir un avis.",
    );
    const preview = page.getByTestId("share-preview");
    await expect(preview).toContainText("Votre configuration PC");
    await expect(preview).toContainText("7 876");
    await expect(preview).toContainText("Jeux vidéo");
    await expect(preview).toContainText("Budget 10 000 MAD");
    await expect(page.getByTestId("share-public-note")).toHaveText(
      "Lien public · Lecture seule",
    );
    await expect(open).toHaveAttribute("aria-expanded", "true");
  });

  test("WhatsApp shares the public URL and configuration summary", async ({
    page,
  }) => {
    await openShareSheet(page);
    const href = await page.getByTestId("share-whatsapp").getAttribute("href");
    expect(href).toBeTruthy();
    const shared = (
      new URL(href ?? "").searchParams.get("text") ?? ""
    ).replace(/[\u00a0\u202f]/g, " ");
    expect(shared).toContain(`/c/${RECOMMENDATION_ID}`);
    expect(shared).toContain("7 876");
    expect(shared).toContain("Jeux vidéo");
    expect(shared).toContain("Budget 10 000 MAD");
  });

  test("copy link copies the actual public URL", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await openShareSheet(page);
    await page.getByTestId("share-copy").click();
    await expect(page.getByTestId("share-copy")).toContainText("Lien copié");
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toBe(
      `${new URL(page.url()).origin}/c/${RECOMMENDATION_ID}`,
    );
  });

  test("copy link reports a clipboard error", async ({ page }) => {
    await openShareSheet(page);
    await page.evaluate(() => {
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          writeText: () => Promise.reject(new Error("denied")),
        },
      });
    });
    await page.getByTestId("share-copy").click();
    await expect(page.getByTestId("share-copy")).toContainText(
      "Copie impossible",
    );
  });

  test("print / PDF calls the browser print dialog", async ({ page }) => {
    await openShareSheet(page);
    await page.evaluate(() => {
      const target = window as Window & { __printed?: number };
      target.__printed = 0;
      window.print = () => {
        target.__printed = (target.__printed ?? 0) + 1;
      };
    });
    await page.getByTestId("share-print").click();
    expect(
      await page.evaluate(
        () => (window as Window & { __printed?: number }).__printed,
      ),
    ).toBe(1);
  });

  test("the sheet has dialog semantics, focuses the close button and returns focus", async ({
    page,
  }) => {
    await openShareSheet(page);
    const dialog = page.getByTestId("share-sheet");
    const ids = await dialog.evaluate((element) => ({
      labelledBy: element.getAttribute("aria-labelledby"),
      describedBy: element.getAttribute("aria-describedby"),
    }));
    expect(ids.labelledBy).toBeTruthy();
    expect(ids.describedBy).toBeTruthy();
    await expect(page.getByTestId("share-close")).toBeFocused();
    await page.getByTestId("share-close").click();
    await expect(dialog).toHaveJSProperty("open", false);
    await expect(page.getByTestId("share-open")).toBeFocused();
    await expect(page.getByTestId("share-open")).toHaveAttribute(
      "aria-expanded",
      "false",
    );
  });

  test("Escape closes the sheet on desktop", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openShareSheet(page);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("share-sheet")).toHaveJSProperty(
      "open",
      false,
    );
  });

  test("clicking the backdrop closes the sheet", async ({ page }) => {
    await openShareSheet(page);
    await page.mouse.click(5, 5);
    await expect(page.getByTestId("share-sheet")).toHaveJSProperty(
      "open",
      false,
    );
  });

  test("background scrolling is locked while open and the scroll position is restored", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 500 });
    await page.goto(STEP3_URL);
    await expect(page.getByTestId("component-composition")).toBeVisible();
    await expect
      .poll(() =>
        page.evaluate(
          () => document.documentElement.scrollHeight - window.innerHeight,
        ),
      )
      .toBeGreaterThan(120);
    await page.evaluate(() => window.scrollTo(0, 120));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(120);
    const before = await page.evaluate(() => window.scrollY);

    await openShareSheet(page);
    expect(
      await page.evaluate(() => document.documentElement.style.overflow),
    ).toBe("hidden");
    expect(await page.evaluate(() => document.body.style.overflow)).toBe(
      "hidden",
    );

    await page.getByTestId("share-close").click();
    await expect(page.getByTestId("share-sheet")).toHaveJSProperty(
      "open",
      false,
    );
    await expect
      .poll(() => page.evaluate(() => window.scrollY))
      .toBe(before);
  });

  test("the public share route renders the same view from the id alone", async ({
    page,
  }) => {
    await page.goto(`/c/${RECOMMENDATION_ID}`);
    await expect(page.getByTestId("configuration-total")).toContainText(
      "7 977",
    );
    await expect(page.getByTestId("build-tabs")).toHaveCount(0);
    await expect(page.getByTestId("share-bar-total")).toContainText("7 977");
    await openShareSheet(page);
    await expect(page.getByTestId("share-preview-total")).toContainText(
      "7 977",
    );
  });

  test("zero builds render the empty-result state without a share bar", async ({
    page,
  }) => {
    await mockApi(page, { recommendation: "recommendation-empty" });
    await page.goto(
      `/etape/3?rec=${RECOMMENDATION_ID}&strategy=BALANCED`,
    );
    await expect(page.getByTestId("no-build")).toContainText(
      "Aucune configuration compatible à ce budget",
    );
    await expect(page.getByTestId("share-bar")).toHaveCount(0);
  });

  test("no recommendation id asks for one instead of fetching", async ({
    page,
  }) => {
    await page.goto("/etape/3");
    await expect(page.getByTestId("missing-recommendation")).toBeVisible();
    await expect(page.getByTestId("share-bar")).toHaveCount(0);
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
    await expect(page.getByTestId("share-bar")).toHaveCount(0);
  });

  for (const width of [320, 360, 390, 430, 1440]) {
    test(`no overflow, footer overlap or sheet clipping at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(
        `/etape/3?rec=${RECOMMENDATION_ID}&strategy=BALANCED`,
      );
      await expect(page.getByTestId("component-composition")).toBeVisible();

      const overflow = await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      );
      expect(overflow, `overflow at ${width}`).toBeLessThanOrEqual(0);

      await groupToggle(page, "Performances").click();
      await groupToggle(page, "Plateforme & boîtier").click();

      const rowOverflow = await page.evaluate(() =>
        [...document.querySelectorAll('[data-testid="component-row"]')].map(
          (row) => row.scrollWidth - row.clientWidth,
        ),
      );
      for (const value of rowOverflow) {
        expect(value, `row overflow at ${width}`).toBeLessThanOrEqual(1);
      }

      await page.evaluate(() =>
        window.scrollTo(0, document.documentElement.scrollHeight),
      );
      const footerBox = await page.getByTestId("share-bar").boundingBox();
      const disclaimerBox = await page
        .getByTestId("pricing-disclaimer")
        .boundingBox();
      expect(footerBox).not.toBeNull();
      expect(disclaimerBox).not.toBeNull();
      if (footerBox && disclaimerBox) {
        expect(
          disclaimerBox.y + disclaimerBox.height,
          `footer covers content at ${width}`,
        ).toBeLessThanOrEqual(footerBox.y + 1);
      }

      await openShareSheet(page);
      const dialogBox = await page
        .getByTestId("share-sheet")
        .boundingBox();
      expect(dialogBox).not.toBeNull();
      if (dialogBox) {
        expect(dialogBox.x, `sheet left at ${width}`).toBeGreaterThanOrEqual(
          -1,
        );
        expect(dialogBox.y, `sheet top at ${width}`).toBeGreaterThanOrEqual(
          -1,
        );
        expect(
          dialogBox.x + dialogBox.width,
          `sheet right at ${width}`,
        ).toBeLessThanOrEqual(width + 1);
        expect(
          dialogBox.y + dialogBox.height,
          `sheet bottom at ${width}`,
        ).toBeLessThanOrEqual(844 + 1);
      }
    });
  }

  test("fixtures are not a second contract copy", async () => {
    expect(fixture("recommendation-two").builds.length).toBe(2);
  });
});
