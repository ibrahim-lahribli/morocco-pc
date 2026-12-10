import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

import { formatMad } from "../lib/format";

/**
 * Sprint 5 gates: the step-3 configuration screen — its hero, the "En bref"
 * bars, the grouped table, the two notes and the share panel.
 *
 * Amounts are read from the page and re-derived rather than compared with a
 * second copy of the fixture: every total on this screen is a sum of the rows
 * above it, so the test asserts that relationship, not the numbers twice.
 */
const toNumber = (text: string) => Number(text.replace(/[^\d]/g, ""));

/** French grouping is a no-break space; match it as any whitespace. */
const grouped = (text: string) => new RegExp(text.replace(/ /g, "\\s"));

test.describe("S5 step 3 configuration", () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/etape/3");
  });

  test("server HTML carries one heading and no action bar", async ({
    request,
  }) => {
    const response = await request.get("/etape/3");
    expect(response.status()).toBe(200);
    const html = await response.text();

    expect(html.match(/<h1[\s>]/g) ?? []).toHaveLength(1);
    expect(html.match(/<main[\s>]/g) ?? []).toHaveLength(1);
    // Step 3 ends the flow: there is no bar, so nothing may reserve its height.
    expect(html).not.toContain('data-testid="action-bar"');

    expect(html).toContain("Votre configuration");
    expect(html).toContain("Total indicatif");
    expect(html).toContain("morocco-pc.ma/c/K7Q2-XM4R");
  });

  test("the hero states what was decided and the total", async ({ page }) => {
    const hero = page.getByTestId("hero");
    await expect(hero).toContainText("Notre recommandation");
    await expect(hero).toContainText("Jeux vidéo");
    await expect(hero).toContainText(grouped("Budget 10 000 MAD"));
    await expect(hero).toContainText("Calculée le 1 décembre 2026");
    await expect(hero).toContainText("Prix indicatifs, hors livraison");

    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Votre configuration",
    );
    expect(
      toNumber(await page.getByTestId("configuration-total").innerText()),
    ).toBe(8910);
  });

  test("each group's rows sum into its own subtotal, and the build into its total", async ({
    page,
  }) => {
    await expect(page.getByTestId("component-row")).toHaveCount(8);

    // Scoped to the group's own section, so a subtotal shown under the wrong
    // heading — or one group's total repeated in both — cannot pass.
    const rowsSumIn = async (title: string) => {
      // `section[aria-labelledby]` is the group itself; a bare `section` would
      // also match the page section that wraps the whole table.
      const group = page
        .locator("section[aria-labelledby]")
        .filter({ has: page.getByRole("heading", { level: 3, name: title }) });
      const prices = (
        await group.getByTestId("component-price").allInnerTexts()
      ).map(toNumber);
      return prices.reduce((sum, price) => sum + price, 0);
    };

    const groupTotals = (
      await page.getByTestId("group-total").allInnerTexts()
    ).map(toNumber);

    expect(groupTotals).toEqual([
      await rowsSumIn("Performances"),
      await rowsSumIn("Plateforme & boîtier"),
    ]);

    const rowsSum = (
      await page.getByTestId("component-price").allInnerTexts()
    )
      .map(toNumber)
      .reduce((sum, price) => sum + price, 0);

    expect(groupTotals.reduce((sum, value) => sum + value, 0)).toBe(rowsSum);
    expect(toNumber(await page.getByTestId("table-total").innerText())).toBe(
      rowsSum,
    );
    // The same build the hero priced, not a second one.
    expect(
      toNumber(await page.getByTestId("configuration-total").innerText()),
    ).toBe(rowsSum);
  });

  for (const width of [360, 390, 1440]) {
    test(`nothing overflows horizontally at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/etape/3");

      const overflow = await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      );
      expect(overflow, `horizontal overflow at ${width}px`).toBeLessThanOrEqual(
        0,
      );
    });
  }

  test("En bref agrees with the table and with itself", async ({ page }) => {
    const total = toNumber(await page.getByTestId("table-total").innerText());
    const budget = toNumber(await page.getByTestId("hero-budget").innerText());
    const graphicsPrice = toNumber(
      await page
        .getByTestId("component-row")
        .filter({ hasText: "MSI GeForce RTX 4060 Ventus 2X 8G" })
        .getByTestId("component-price")
        .innerText(),
    );

    const budgetPercent = toNumber(
      await page.getByTestId("summary-budget-percent").innerText(),
    );
    const graphicsPercent = toNumber(
      await page.getByTestId("summary-graphics-percent").innerText(),
    );

    // Both percentages are the displayed amounts divided into each other.
    expect(budgetPercent).toBe(Math.round((total / budget) * 100));
    expect(graphicsPercent).toBe(Math.round((graphicsPrice / total) * 100));

    // ... and each bar paints its own percentage.
    await expect(page.getByTestId("summary-budget-bar")).toHaveAttribute(
      "style",
      new RegExp(`width:\\s*${budgetPercent}%`),
    );
    await expect(page.getByTestId("summary-graphics-bar")).toHaveAttribute(
      "style",
      new RegExp(`width:\\s*${graphicsPercent}%`),
    );

    await expect(
      page.getByText(
        grouped(
          `${formatMad(total)} / ${formatMad(budget)} MAD · reste ${formatMad(budget - total)} MAD`,
        ),
      ),
    ).toBeVisible();
    await expect(
      page.getByText(grouped(`${formatMad(graphicsPrice)} MAD sur le total`)),
    ).toBeVisible();
  });

  test("the compatibility note names the count it checked", async ({
    page,
  }) => {
    const rows = await page.getByTestId("component-row").count();

    const note = page.getByTestId("compatibility-note");
    await expect(note).toContainText("Aucune incompatibilité détectée");
    // The count is the table's, not a second number that could drift from it.
    await expect(note).toContainText(
      `Contrôle effectué sur les ${rows} composants.`,
    );
  });

  test("the excluded list is a list of five items", async ({ page }) => {
    const card = page.getByTestId("excluded-card");
    await expect(card).toContainText("Non inclus");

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

  test("the share panel carries the public link and a real WhatsApp share", async ({
    page,
  }) => {
    await expect(page.getByTestId("share-url")).toHaveText(
      "morocco-pc.ma/c/K7Q2-XM4R",
    );

    const href = await page.getByTestId("share-whatsapp").getAttribute("href");
    expect(href).not.toBeNull();
    // A share URL whose text actually contains the link it promises.
    const shared = new URL(href ?? "").searchParams.get("text") ?? "";
    expect(new URL(href ?? "").origin).toBe("https://wa.me");
    expect(shared).toContain("https://morocco-pc.ma/c/K7Q2-XM4R");

    await expect(
      page.getByRole("button", { name: "Imprimer / PDF" }),
    ).toBeVisible();
  });

  test("copying writes the whole public URL to the clipboard", async ({
    page,
    context,
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);

    const copy = page.getByTestId("share-copy");
    await expect(copy).toHaveText(/Copier le lien/);

    await copy.click();
    await expect(copy).toHaveText(/Lien copié/);

    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
      "https://morocco-pc.ma/c/K7Q2-XM4R",
    );
  });

  test("rebuilding goes back to the budget step", async ({ page, request }) => {
    await expect(page.getByTestId("retry-link")).toHaveAttribute(
      "href",
      "/etape/2",
    );
    expect((await request.get("/etape/2")).status()).toBe(200);
  });

  test("axe finds no critical or serious issue on step 3", async ({ page }) => {
    const results = await new AxeBuilder({ page }).analyze();
    const blocking = results.violations
      .filter((v) => v.impact === "critical" || v.impact === "serious")
      .map((v) => `${v.id} (${v.nodes.length} node(s))`);

    expect(blocking).toEqual([]);
  });

  test("captures the S5 evidence screenshots", async ({ page }) => {
    for (const [name, width, height] of [
      ["step3-390", 390, 844],
      ["step3-1440", 1440, 900],
    ] as const) {
      await page.setViewportSize({ width, height });
      await page.goto("/etape/3");
      await page.screenshot({
        path: `docs/evidence/s5/${name}.png`,
        fullPage: width > 390,
      });
    }
  });
});
