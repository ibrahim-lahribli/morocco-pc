import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

/**
 * Sprint 2 gates: the option cards, the radio group's keyboard behaviour, the
 * trust chips and the sticky action bar.
 *
 * The numbers are matched with a whitespace class rather than an exact
 * character: French grouping uses U+202F, and an assertion that depended on the
 * literal character would be testing the fixture, not the behaviour.
 */
const MAD = (amount: string) => new RegExp(amount.replace(" ", "\\s") + "\\s*MAD");

test.describe("S2 step 1", () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/etape/1");
  });

  test("defaults to the first usage and echoes it in the action bar", async ({
    page,
  }) => {
    const bar = page.getByTestId("action-bar-summary");
    await expect(bar).toContainText("Jeux vidéo");
    await expect(bar).toContainText(MAD("5 800"));

    await expect(page.getByRole("radio", { name: /Jeux vidéo/ })).toBeChecked();
  });

  test("the selected pill appears only from 1024, as the design draws it", async ({
    page,
  }) => {
    await expect(page.getByText("Sélectionnée")).toBeHidden();

    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(page.getByText("Sélectionnée")).toBeVisible();
  });

  test("the group is a fieldset with an accessible name", async ({ page }) => {
    const group = page.getByRole("group", { name: "Votre usage" });
    await expect(group).toBeVisible();
    await expect(page.getByRole("radio")).toHaveCount(3);
  });

  test("selecting a card updates the bar and the checked state", async ({
    page,
  }) => {
    await page.getByText("Études & bureautique").click();

    await expect(page.getByRole("radio", { name: /Études/ })).toBeChecked();
    const bar = page.getByTestId("action-bar-summary");
    await expect(bar).toContainText("Études & bureautique");
    await expect(bar).toContainText(MAD("3 810"));

    await page.getByText("Création & travail intensif").click();
    await expect(bar).toContainText("Création & travail intensif");
    await expect(bar).toContainText(MAD("9 870"));
  });

  test("arrow keys move the selection without a mouse", async ({ page }) => {
    await page.getByRole("radio", { name: /Jeux vidéo/ }).focus();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");

    await expect(
      page.getByRole("radio", { name: /Création/ }),
    ).toBeChecked();
    await expect(page.getByTestId("action-bar-summary")).toContainText(
      "Création & travail intensif",
    );
  });

  test("selecting a card does not shift the layout", async ({ page }) => {
    // Scoped to the card group: the usage name also appears in the action bar,
    // and an unscoped text locator resolves to both.
    const cards = page.getByRole("group", { name: "Votre usage" });
    const second = cards.getByText("Études & bureautique");
    const before = await second.boundingBox();
    const first = await cards.getByText("Jeux vidéo").boundingBox();

    await second.click();

    const after = await second.boundingBox();
    const firstAfter = await cards.getByText("Jeux vidéo").boundingBox();

    expect(before).not.toBeNull();
    expect(after).not.toBeNull();
    expect(Math.abs((before?.x ?? 0) - (after?.x ?? 0))).toBeLessThan(1);
    expect(Math.abs((before?.y ?? 0) - (after?.y ?? 0))).toBeLessThan(1);
    expect(Math.abs((first?.y ?? 0) - (firstAfter?.y ?? 0))).toBeLessThan(1);
  });

  test("the action bar never covers the last content", async ({ page }) => {
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));

    const bar = await page.getByTestId("action-bar").boundingBox();
    const lastCard = await page
      .getByRole("radio", { name: /Création/ })
      .boundingBox();
    // The chips are the last thing on the screen, so they are the real test of
    // the reserve — checking only the radio let a covered row pass.
    // The chips container, not its inner text: its padding is the pixels that
    // would disappear first.
    const lastChip = await page.getByTestId("trust-chips").boundingBox();

    expect(bar).not.toBeNull();
    expect(lastCard).not.toBeNull();
    expect(lastChip).not.toBeNull();

    const barTop = bar?.y ?? 0;
    expect((lastCard?.y ?? 0) + (lastCard?.height ?? 0)).toBeLessThanOrEqual(barTop);
    expect((lastChip?.y ?? 0) + (lastChip?.height ?? 0)).toBeLessThanOrEqual(
      barTop,
    );
  });

  test("each option lists its three examples on one line", async ({ page }) => {
    const leads = page.getByTestId("usage-lead");
    await expect(leads).toHaveCount(3);

    // Range over the text: one client rect per line box, which is the only
    // exact count of wrapped lines (a block element reports one rect either way).
    const measured = await leads.evaluateAll((nodes) =>
      nodes.map((node) => {
        const range = document.createRange();
        range.selectNodeContents(node);
        return {
          text: (node.textContent ?? "").trim(),
          lines: range.getClientRects().length,
          overflows: node.scrollWidth > node.clientWidth + 1,
        };
      }),
    );

    expect(measured.map((entry) => entry.text)).toEqual([
      "FIFA, GTA V, Valorant",
      "Cours, internet, Office",
      "Photoshop, Blender, Premiere Pro",
    ]);
    expect(measured.map((entry) => entry.lines)).toEqual([1, 1, 1]);
    expect(measured.map((entry) => entry.overflows)).toEqual([
      false,
      false,
      false,
    ]);
  });

  test("the bar shows the whole price for every usage", async ({ page }) => {
    const cards = page.getByRole("group", { name: "Votre usage" });
    const price = page.getByTestId("action-bar-price");
    const button = page.getByRole("link", { name: /Continuer/ });

    for (const [name, amount] of [
      ["Jeux vidéo", "5 800"],
      ["Études & bureautique", "3 810"],
      ["Création & travail intensif", "9 870"],
    ] as const) {
      await cards.getByText(name).click();
      await expect(price).toContainText(MAD(amount));

      // Not clipped by its own box, and not hidden under the button beside it.
      const clipped = await price.evaluate(
        (node) => node.scrollWidth - node.clientWidth,
      );
      expect(clipped).toBeLessThanOrEqual(1);

      const priceBox = await price.boundingBox();
      const buttonBox = await button.boundingBox();
      expect(priceBox).not.toBeNull();
      expect(buttonBox).not.toBeNull();
      expect((priceBox?.x ?? 0) + (priceBox?.width ?? 0)).toBeLessThanOrEqual(
        buttonBox?.x ?? 0,
      );
    }
  });

  test("the chips and the price qualifier are present", async ({ page }) => {
    await expect(page.getByText("Prix indicatifs en MAD")).toBeVisible();
    await expect(
      page.getByText("Contrôle de compatibilité inclus"),
    ).toBeVisible();
    await expect(page.getByText("Sans inscription")).toBeVisible();
  });

  test("the advance action points at a page that exists", async ({
    page,
    request,
  }) => {
    await expect(page.getByRole("link", { name: /Continuer/ })).toHaveAttribute(
      "href",
      "/etape/2",
    );

    const destination = await request.get("/etape/2");
    expect(destination.status()).toBe(200);
  });

  test("axe finds no critical or serious issue with the cards", async ({
    page,
  }) => {
    const results = await new AxeBuilder({ page }).analyze();
    const blocking = results.violations
      .filter((v) => v.impact === "critical" || v.impact === "serious")
      .map((v) => `${v.id} (${v.nodes.length} node(s))`);

    expect(blocking).toEqual([]);
  });

  test("captures the S2 evidence screenshots", async ({ page }) => {
    for (const [name, width, height] of [
      ["step1-390", 390, 844],
      ["step1-1440", 1440, 900],
    ] as const) {
      await page.setViewportSize({ width, height });
      await page.goto("/etape/1");
      // The mobile reference is one 390×844 screen with the bar pinned to its
      // bottom, so that shot is the viewport; a full-page capture would paint
      // the fixed bar at the end of the document instead.
      await page.screenshot({
        path: `docs/evidence/s2/${name}.png`,
        fullPage: width > 390,
      });
    }
  });
});
