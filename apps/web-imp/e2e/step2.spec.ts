import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

/**
 * Sprint 3 gates: the amount, the stepper, the six-stop slider and the
 * "Résultat pour …" line.
 *
 * Amounts are matched with a whitespace class because French grouping paints a
 * no-break space, and an assertion on a literal space would test the fixture
 * rather than the behaviour. The grouping test below pins the separator itself.
 */
const mad = (amount: string) => new RegExp(amount.replace(/ /g, "\\s") + "\\s*MAD");

test.describe("S3 step 2", () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/etape/2");
  });

  test("opens on the design's 10 000 MAD stop", async ({ page }) => {
    await expect(page.getByTestId("budget-card")).toContainText(mad("10 000"));
    await expect(page.getByTestId("budget-result")).toContainText(
      mad("10 000"),
    );

    const slider = page.getByRole("slider", { name: "Budget des composants" });
    // Regex, not a literal: the formatter emits U+00A0 between "10" and "000".
    await expect(slider).toHaveAttribute("aria-valuetext", mad("10 000"));
    await expect(slider).toHaveValue("2");
  });

  test("the stepper moves one stop and the result follows", async ({ page }) => {
    await page.getByRole("button", { name: "Augmenter le budget" }).click();
    // Both places that display the amount, not just the summary line.
    await expect(page.getByTestId("budget-card")).toContainText(mad("12 000"));
    await expect(page.getByTestId("budget-result")).toContainText(
      mad("12 000"),
    );

    await page.getByRole("button", { name: "Diminuer le budget" }).click();
    await page.getByRole("button", { name: "Diminuer le budget" }).click();
    await expect(page.getByTestId("budget-result")).toContainText(mad("8 000"));
  });

  test("the stepper disables at both ends of the ladder", async ({ page }) => {
    const decrease = page.getByRole("button", { name: "Diminuer le budget" });
    const increase = page.getByRole("button", { name: "Augmenter le budget" });

    // 10 000 → 12 000 → 15 000 → 20 000 is three clicks; a fourth would be a
    // click on a disabled button and would just time out.
    for (let i = 0; i < 3; i += 1) await increase.click();
    await expect(page.getByTestId("budget-result")).toContainText(mad("20 000"));
    await expect(increase).toBeDisabled();
    await expect(decrease).toBeEnabled();

    for (let i = 0; i < 5; i += 1) await decrease.click();
    await expect(page.getByTestId("budget-result")).toContainText(mad("6 000"));
    await expect(decrease).toBeDisabled();
    await expect(increase).toBeEnabled();
  });

  test("the slider walks the six stops by keyboard alone", async ({ page }) => {
    const slider = page.getByRole("slider", { name: "Budget des composants" });
    const read = async () =>
      ((await slider.getAttribute("aria-valuetext")) ?? "").replace(/\s/g, " ");

    await slider.focus();
    await page.keyboard.press("ArrowRight");
    expect(await read()).toBe("12 000 MAD");
    await expect(page.getByTestId("budget-result")).toContainText(
      mad("12 000"),
    );

    // Walk the whole ladder from the top so the test proves six stops, not the
    // three that Home, End and one arrow happen to touch.
    await page.keyboard.press("End");
    const walked: string[] = [];
    for (let position = 0; position <= 5; position += 1) {
      walked.push(await read());
      await page.keyboard.press("ArrowLeft");
    }

    expect(walked).toEqual([
      "20 000 MAD",
      "15 000 MAD",
      "12 000 MAD",
      "10 000 MAD",
      "8 000 MAD",
      "6 000 MAD",
    ]);
    await expect(page.getByTestId("budget-result")).toContainText(mad("6 000"));
  });

  test("a pointer drag on the track moves the selection", async ({ page }) => {
    const slider = page.getByRole("slider", { name: "Budget des composants" });
    const box = await slider.boundingBox();
    expect(box).not.toBeNull();
    if (!box) return;

    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width * 0.5, y);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.92, y, { steps: 6 });
    await page.mouse.up();

    // The exact stop depends on the thumb's geometry, so the assertion is that
    // the pointer moved the ladder and that the card agrees with the slider.
    const value = Number(await slider.inputValue());
    expect(value).toBeGreaterThan(2);

    const amount = ((await slider.getAttribute("aria-valuetext")) ?? "").replace(
      " MAD",
      "",
    );
    await expect(page.getByTestId("budget-card")).toContainText(amount);
    await expect(page.getByTestId("budget-result")).toContainText(amount);
  });

  test("every amount is grouped, never a bare four-digit run", async ({
    page,
  }) => {
    const card = page.getByTestId("budget-card");
    await expect(card).toContainText("10 000");

    const raw = await card.innerText();
    // A real-width no-break space, not the near-invisible U+202F ICU returns:
    // the labels render at 11.5 px, where a narrow space is not a separator you
    // can see. This assertion is what keeps the visual fix from regressing.
    expect(raw).toContain("10\u00a0000");
    expect(raw.replace(/\s/g, " ")).not.toMatch(/\d{4,}/);
  });

  test("changing the amount moves neither the card nor the line below it", async ({
    page,
  }) => {
    const card = page.getByTestId("budget-card");
    const result = page.getByTestId("budget-result");
    const before = await card.boundingBox();
    const resultBefore = await result.boundingBox();

    await page.getByRole("slider", { name: "Budget des composants" }).focus();
    await page.keyboard.press("End");

    const after = await card.boundingBox();
    const resultAfter = await result.boundingBox();
    expect(before).not.toBeNull();
    expect(after).not.toBeNull();
    expect(Math.abs((before?.x ?? 0) - (after?.x ?? 0))).toBeLessThan(1);
    expect(Math.abs((before?.y ?? 0) - (after?.y ?? 0))).toBeLessThan(1);
    expect(Math.abs((before?.height ?? 0) - (after?.height ?? 0))).toBeLessThan(
      1,
    );

    // The line below is the first thing a growing card would push down, so it
    // is what makes this test about reflow rather than about the card alone.
    expect(Math.abs((resultBefore?.y ?? 0) - (resultAfter?.y ?? 0))).toBeLessThan(
      1,
    );
  });

  test("axe finds no critical or serious issue on step 2", async ({ page }) => {
    const results = await new AxeBuilder({ page }).analyze();
    const blocking = results.violations
      .filter((v) => v.impact === "critical" || v.impact === "serious")
      .map((v) => `${v.id} (${v.nodes.length} node(s))`);

    expect(blocking).toEqual([]);
  });

});

test.describe("S4 step 2 proposal", () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/etape/2");
  });

  // Digits only: every figure on this screen is grouped with a no-break space.
  const toNumber = (text: string) => Number(text.replace(/[^\d]/g, ""));

  test("the proposal's figures agree with each other", async ({ page }) => {
    const budget = toNumber(await page.getByTestId("budget-result").innerText());
    const total = toNumber(
      await page.getByTestId("proposal-total").innerText(),
    );
    const share = toNumber(
      await page.getByTestId("proposal-share").innerText(),
    );
    const remaining = toNumber(
      await page.getByTestId("proposal-remaining").innerText(),
    );

    expect(budget).toBe(10000);
    expect(total).toBe(8910);
    // Derived, not written down twice: the share and the remainder are what the
    // two displayed amounts say they are.
    expect(share).toBe(Math.round((total / budget) * 100));
    expect(remaining).toBe(budget - total);
  });

  test("the four headline components are named", async ({ page }) => {
    const components = page.getByTestId("proposal-component");
    await expect(components).toHaveCount(4);

    const text = (await components.allInnerTexts()).join(" | ");
    for (const name of [
      "AMD Ryzen 5 5600",
      "GeForce RTX 4060 8 Go",
      "16 Go DDR4-3200",
      "Kingston NV2 1 To",
    ]) {
      expect(text).toContain(name);
    }
  });

  test("the other four components are a real disclosure", async ({ page }) => {
    const toggle = page.getByRole("button", { name: /autres composants/ });
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(page.locator("#proposal-remaining-components")).toHaveCount(0);

    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");

    const panel = page.locator("#proposal-remaining-components");
    await expect(panel).toBeVisible();
    await expect(panel).toContainText("MSI B550M PRO-VDH WiFi");
    await expect(panel).toContainText("Corsair CX650");
    await expect(panel).toContainText("Deepcool CC560");
    await expect(panel).toContainText("Deepcool AK400");

    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(page.locator("#proposal-remaining-components")).toHaveCount(0);
  });

  test("each alternative states its total and its delta", async ({ page }) => {
    const cards = page.getByTestId("alternative-card");
    await expect(cards).toHaveCount(2);

    const first = cards.nth(0);
    await expect(first).toContainText("Graphismes renforcés");
    await expect(first.getByTestId("alternative-total")).toHaveText(mad("9 640"));
    await expect(first.getByTestId("delta")).toHaveText(/\+\s*730\s*MAD/);
    await expect(first).toContainText("GeForce RTX 4060 Ti 8 Go");

    const second = cards.nth(1);
    await expect(second).toContainText("Mémoire & stockage");
    await expect(second.getByTestId("alternative-total")).toHaveText(
      mad("9 680"),
    );
    await expect(second.getByTestId("delta")).toHaveText(/\+\s*770\s*MAD/);
    await expect(second).toContainText("32 Go DDR4-3200");
    await expect(second).toContainText("Kingston NV2 2 To");

    // Each badge is the difference between the two totals it sits beside — the
    // one on its own card and the proposal's — so a badge cannot drift from a
    // price without this failing.
    const proposalTotal = toNumber(
      await page.getByTestId("proposal-total").innerText(),
    );
    for (const card of [first, second]) {
      const total = toNumber(
        await card.getByTestId("alternative-total").innerText(),
      );
      const delta = toNumber(await card.getByTestId("delta").innerText());
      expect(delta).toBe(total - proposalTotal);
    }
  });

  test("choosing an alternative moves the bar and the selection", async ({
    page,
  }) => {
    const bar = page.getByTestId("action-bar-summary");
    await expect(bar).toContainText(mad("8 910"));
    await expect(bar).toContainText("Notre proposition");
    await expect(page.getByTestId("proposal-card")).toContainText(
      "Sélectionnée",
    );

    // Clicked the way a visitor does — on the card, which is its label. The
    // radio itself is visually hidden, so it is not a click target.
    const alternatives = page.getByTestId("alternative-card");

    await alternatives.nth(0).click();
    await expect(bar).toContainText(mad("9 640"));
    await expect(bar).toContainText("Graphismes renforcés");
    await expect(
      page.getByRole("radio", { name: "Graphismes renforcés" }),
    ).toBeChecked();
    await expect(page.getByTestId("proposal-card")).not.toContainText(
      "Sélectionnée",
    );

    await alternatives.nth(1).click();
    await expect(bar).toContainText(mad("9 680"));
    await expect(bar).toContainText("Mémoire & stockage");

    await page.getByTestId("proposal-card").getByText("Notre proposition").click();
    await expect(bar).toContainText(mad("8 910"));
    await expect(bar).toContainText("Notre proposition");
  });

  test("the hero states the usage and offers the way back", async ({ page }) => {
    const chip = page.getByTestId("usage-chip");
    await expect(chip).toBeVisible();
    await expect(chip).toContainText("Jeux vidéo");
    await expect(chip).toHaveAttribute("href", "/etape/1");
  });

  test("back goes to step 1 and forward to a page that exists", async ({
    page,
    request,
  }) => {
    await expect(
      page.getByRole("link", { name: "Retour : Besoin" }),
    ).toHaveAttribute("href", "/etape/1");
    await expect(page.getByRole("link", { name: /Continuer/ })).toHaveAttribute(
      "href",
      "/etape/3",
    );
    expect((await request.get("/etape/3")).status()).toBe(200);
  });

  test("the action bar never covers the alternatives footnote", async ({
    page,
  }) => {
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));

    const bar = await page.getByTestId("action-bar").boundingBox();
    const footnote = await page
      .getByText("Seuls les composants qui changent sont affichés.")
      .boundingBox();

    expect(bar).not.toBeNull();
    expect(footnote).not.toBeNull();
    expect((footnote?.y ?? 0) + (footnote?.height ?? 0)).toBeLessThanOrEqual(
      bar?.y ?? 0,
    );
  });

  test("captures the S4 evidence screenshots", async ({ page }) => {
    for (const [name, width, height] of [
      ["step2-390", 390, 844],
      ["step2-1440", 1440, 900],
    ] as const) {
      await page.setViewportSize({ width, height });
      await page.goto("/etape/2");
      await page.screenshot({
        path: `docs/evidence/s4/${name}.png`,
        // The mobile reference is one screen; desktop is a full page.
        fullPage: width > 390,
      });
    }
  });
});
