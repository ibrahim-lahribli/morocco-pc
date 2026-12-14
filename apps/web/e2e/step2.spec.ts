import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

/**
 * Sprint 3 gates: the amount, the stepper and the six-stop slider. Sprint 4's
 * proposal became the tabbed build picker, so its gates now read the strip and
 * the panel it selects.
 *
 * Amounts are matched with a whitespace class because French grouping paints a
 * no-break space, and an assertion on a literal space would test the fixture
 * rather than the behaviour. The grouping test below pins the separator itself.
 */
const mad = (amount: string) => new RegExp(amount.replace(/ /g, "\\s") + "\\s*MAD");

/** Digits only: every figure on this screen is grouped with a no-break space. */
const toNumber = (text: string) => Number(text.replace(/[^\d]/g, ""));

/** The three builds, as the design states them. */
const BUILDS = [
  { id: "proposal", tab: "Équilibrée", total: "8 910", share: 89, reste: "1 090" },
  { id: "graphics", tab: "Graphismes", total: "9 640", share: 96, reste: "360" },
  { id: "memory", tab: "Mémoire", total: "9 680", share: 97, reste: "320" },
] as const;

test.describe("S3 step 2", () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/etape/2");
  });

  test("opens on the design's 10 000 MAD stop", async ({ page }) => {
    await expect(page.getByTestId("budget-card")).toContainText(mad("10 000"));
    await expect(page.getByTestId("budget-amount")).toContainText(mad("10 000"));

    const slider = page.getByRole("slider", { name: "Budget des composants" });
    // Regex, not a literal: the formatter emits U+00A0 between "10" and "000".
    await expect(slider).toHaveAttribute("aria-valuetext", mad("10 000"));
    await expect(slider).toHaveValue("2");
  });

  test("the stepper moves one stop and the amount follows", async ({ page }) => {
    await page.getByRole("button", { name: "Augmenter le budget" }).click();
    // Both places that display the amount, not just the headline.
    await expect(page.getByTestId("budget-card")).toContainText(mad("12 000"));
    await expect(page.getByTestId("budget-amount")).toContainText(mad("12 000"));

    await page.getByRole("button", { name: "Diminuer le budget" }).click();
    await page.getByRole("button", { name: "Diminuer le budget" }).click();
    await expect(page.getByTestId("budget-amount")).toContainText(mad("8 000"));
  });

  test("the stepper disables at both ends of the ladder", async ({ page }) => {
    const decrease = page.getByRole("button", { name: "Diminuer le budget" });
    const increase = page.getByRole("button", { name: "Augmenter le budget" });

    // 10 000 → 12 000 → 15 000 → 20 000 is three clicks; a fourth would be a
    // click on a disabled button and would just time out.
    for (let i = 0; i < 3; i += 1) await increase.click();
    await expect(page.getByTestId("budget-amount")).toContainText(mad("20 000"));
    await expect(increase).toBeDisabled();
    await expect(decrease).toBeEnabled();

    for (let i = 0; i < 5; i += 1) await decrease.click();
    await expect(page.getByTestId("budget-amount")).toContainText(mad("6 000"));
    await expect(decrease).toBeDisabled();
    await expect(increase).toBeEnabled();
  });

  test("the stepper offers itself to a pointer and answers a press", async ({
    page,
  }) => {
    const increase = page.getByRole("button", { name: "Augmenter le budget" });

    // At rest the button is the same mint it has always been, with no edge.
    await expect(increase).toHaveCSS("cursor", "pointer");
    await expect(increase).toHaveCSS("border-top-color", "rgba(0, 0, 0, 0)");

    await increase.hover();
    await expect(increase).toHaveCSS("border-top-color", "rgb(97, 199, 192)");
    await expect(increase).toHaveCSS("box-shadow", /1px inset/);

    // A finger gets no hover, so the press thickens the edge to 3px.
    await page.mouse.down();
    await expect(increase).toHaveCSS("box-shadow", /2px inset/);
    await page.mouse.up();

    // The press was on the button: 10 000 → 12 000.
    await expect(page.getByTestId("budget-amount")).toContainText(mad("12 000"));
  });

  test("a disabled stepper button offers nothing", async ({ page }) => {
    const increase = page.getByRole("button", { name: "Augmenter le budget" });
    for (let i = 0; i < 3; i += 1) await increase.click();
    await expect(increase).toBeDisabled();

    await increase.hover();
    await expect(increase).toHaveCSS("box-shadow", "none");
    expect(
      await increase.evaluate((node) => getComputedStyle(node).cursor),
    ).not.toBe("pointer");
  });

  test("the slider walks the six stops by keyboard alone", async ({ page }) => {
    const slider = page.getByRole("slider", { name: "Budget des composants" });
    const read = async () =>
      ((await slider.getAttribute("aria-valuetext")) ?? "").replace(/\s/g, " ");

    await slider.focus();
    await page.keyboard.press("ArrowRight");
    expect(await read()).toBe("12 000 MAD");
    await expect(page.getByTestId("budget-amount")).toContainText(mad("12 000"));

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
    await expect(page.getByTestId("budget-amount")).toContainText(mad("6 000"));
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
    await expect(page.getByTestId("budget-amount")).toContainText(amount);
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

  test("changing the amount moves neither the card nor the strip below it", async ({
    page,
  }) => {
    const card = page.getByTestId("budget-card");
    const tabs = page.getByTestId("build-tabs");
    const before = await card.boundingBox();
    const tabsBefore = await tabs.boundingBox();

    await page.getByRole("slider", { name: "Budget des composants" }).focus();
    await page.keyboard.press("End");

    const after = await card.boundingBox();
    const tabsAfter = await tabs.boundingBox();

    // Both anchors are asserted non-null first: a locator that quietly vanished
    // would make every `?? 0` below compare 0 with 0 and pass while proving
    // nothing.
    expect(before).not.toBeNull();
    expect(after).not.toBeNull();
    expect(tabsBefore).not.toBeNull();
    expect(tabsAfter).not.toBeNull();
    if (!before || !after || !tabsBefore || !tabsAfter) return;

    expect(Math.abs(before.x - after.x)).toBeLessThan(1);
    expect(Math.abs(before.y - after.y)).toBeLessThan(1);
    expect(Math.abs(before.height - after.height)).toBeLessThan(1);

    // The strip is the first thing a growing card would push down, so it is what
    // makes this test about reflow rather than about the card alone.
    expect(Math.abs(tabsBefore.y - tabsAfter.y)).toBeLessThan(1);
  });

  test("axe finds no critical or serious issue on step 2", async ({ page }) => {
    const results = await new AxeBuilder({ page }).analyze();
    const blocking = results.violations
      .filter((v) => v.impact === "critical" || v.impact === "serious")
      .map((v) => `${v.id} (${v.nodes.length} node(s))`);

    expect(blocking).toEqual([]);
  });
});

test.describe("S4 step 2 builds", () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/etape/2");
  });

  test("the budget headline is the only place the amount is stated", async ({
    page,
  }) => {
    // The "Résultat pour … MAD" restatement was removed as length, not as
    // duplication of a derived value: the card's own amount says it once.
    await expect(page.getByTestId("budget-result")).toHaveCount(0);
    await expect(page.getByTestId("budget-amount")).toHaveCount(1);
  });

  test("the usage chip is gone from the hero", async ({ page }) => {
    await expect(page.getByTestId("usage-chip")).toHaveCount(0);
    await expect(page.getByTestId("hero")).not.toContainText("Modifier");
  });

  test("the strip offers the three builds, each with its own price", async ({
    page,
  }) => {
    const tabs = page.getByRole("tab");
    await expect(tabs).toHaveCount(3);

    for (const build of BUILDS) {
      const tab = page.getByRole("tab", { name: new RegExp(build.tab) });
      await expect(tab).toHaveText(mad(build.total));
      await expect(tab).toHaveAttribute("data-choice", build.id);
    }

    // Only the recommended build is named as such, and only the alternatives
    // carry a delta.
    await expect(
      page.getByRole("tab", { name: /Équilibrée/ }),
    ).toContainText("Recommandée");
    await expect(page.getByRole("tab", { name: /Graphismes/ })).not.toContainText(
      "Recommandée",
    );
  });

  test("each delta is the difference the two displayed totals state", async ({
    page,
  }) => {
    const tabTotal = (name: RegExp) =>
      page.getByRole("tab", { name }).getByTestId("build-tab-total").innerText();

    const recommended = toNumber(await tabTotal(/Équilibrée/));

    for (const build of BUILDS.filter((row) => row.id !== "proposal")) {
      const tab = page.getByRole("tab", { name: new RegExp(build.tab) });

      // Read from the DOM, not from the fixture: a badge that no longer equals
      // the difference of the two prices beside it is the drift this catches.
      expect(toNumber(await tab.getByTestId("delta").innerText())).toBe(
        toNumber(await tabTotal(new RegExp(build.tab))) - recommended,
      );
    }
  });

  test("the selected build's figures agree with each other", async ({
    page,
  }) => {
    const budget = toNumber(
      await page.getByTestId("budget-amount").innerText(),
    );

    for (const build of BUILDS) {
      await page.getByRole("tab", { name: new RegExp(build.tab) }).click();

      const card = page.getByTestId("build-card");
      await expect(card).toHaveAttribute("data-choice", build.id);

      const total = toNumber(await page.getByTestId("build-total").innerText());
      const share = toNumber(await page.getByTestId("build-share").innerText());
      const remaining = toNumber(
        await page.getByTestId("build-remaining").innerText(),
      );

      expect(total).toBe(toNumber(build.total));
      expect(share).toBe(build.share);
      expect(remaining).toBe(toNumber(build.reste));

      // Derived, not written down twice: the share and the remainder are what
      // the two displayed amounts say they are.
      expect(share).toBe(Math.round((total / budget) * 100));
      expect(remaining).toBe(budget - total);

      // The four headline tiles are unpriced by design, so the eight rows only
      // add up once the disclosure is open.
      await expect(card.getByTestId("build-component")).toHaveCount(4);
      const toggle = page.getByRole("button", { name: /autres composants/ });
      await toggle.click();
      await expect(page.locator("#build-remaining-components")).toContainText(
        "MSI B550M PRO-VDH WiFi",
      );
      await toggle.click();
    }
  });

  test("the four remaining components are a real disclosure", async ({
    page,
  }) => {
    const toggle = page.getByRole("button", { name: /autres composants/ });
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(page.locator("#build-remaining-components")).toHaveCount(0);

    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");

    const panel = page.locator("#build-remaining-components");
    await expect(panel).toBeVisible();
    await expect(panel).toContainText("MSI B550M PRO-VDH WiFi");
    await expect(panel).toContainText("Corsair CX650");
    await expect(panel).toContainText("Deepcool CC560");
    await expect(panel).toContainText("Deepcool AK400");

    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(page.locator("#build-remaining-components")).toHaveCount(0);
  });

  test("a build marks the rows it replaced", async ({ page }) => {
    const changed = page.locator(
      "[data-testid='build-component'].ring-inset",
    );

    await expect(changed).toHaveCount(0);

    await page.getByRole("tab", { name: /Graphismes/ }).click();
    await expect(changed).toHaveCount(1);
    await expect(changed).toContainText("GeForce RTX 4060 Ti 8 Go");

    await page.getByRole("tab", { name: /Mémoire/ }).click();
    await expect(changed).toHaveCount(2);
    await expect(changed.nth(0)).toContainText("32 Go DDR4-3200");
    await expect(changed.nth(1)).toContainText("Kingston NV2 2 To");

    await page.getByRole("tab", { name: /Équilibrée/ }).click();
    await expect(changed).toHaveCount(0);
  });

  test("choosing a tab moves the card and the bar", async ({ page }) => {
    const bar = page.getByTestId("action-bar-summary");
    await expect(bar).toContainText(mad("8 910"));
    await expect(bar).toContainText("Équilibrée");

    const graphics = page.getByRole("tab", { name: /Graphismes/ });
    await graphics.click();
    await expect(graphics).toHaveAttribute("aria-selected", "true");
    await expect(bar).toContainText(mad("9 640"));
    await expect(bar).toContainText("Graphismes");
    await expect(page.getByTestId("build-card")).toHaveAttribute(
      "data-choice",
      "graphics",
    );

    await page.getByRole("tab", { name: /Mémoire/ }).click();
    await expect(bar).toContainText(mad("9 680"));
    await expect(bar).toContainText("Mémoire");

    await page.getByRole("tab", { name: /Équilibrée/ }).click();
    await expect(bar).toContainText(mad("8 910"));
    await expect(bar).toContainText("Équilibrée");
  });

  test("the bar keeps its price and shows the full name on desktop", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/etape/2");

    const bar = page.getByTestId("action-bar-summary");
    await expect(bar).toContainText(mad("8 910"));
    await expect(bar).toContainText("Notre recommandation");

    // The price is the thing the bar exists to state, so it is never the part
    // that truncates: it sits outside the shrinking name span, whole.
    const clipped = await page
      .getByTestId("action-bar-amount")
      .evaluate((node) => node.scrollWidth - node.clientWidth);
    expect(clipped).toBe(0);
  });

  test("the keyboard moves focus and selection together", async ({ page }) => {
    const first = page.getByRole("tab", { name: /Équilibrée/ });
    await first.focus();

    const selected = () =>
      page.evaluate(() => document.activeElement?.id ?? "");

    await page.keyboard.press("ArrowRight");
    expect(await selected()).toBe("build-tab-graphics");
    await expect(page.getByTestId("build-card")).toHaveAttribute(
      "data-choice",
      "graphics",
    );

    await page.keyboard.press("ArrowRight");
    expect(await selected()).toBe("build-tab-memory");

    // Wrapping, in both directions.
    await page.keyboard.press("ArrowRight");
    expect(await selected()).toBe("build-tab-proposal");
    await page.keyboard.press("ArrowLeft");
    expect(await selected()).toBe("build-tab-memory");

    await page.keyboard.press("Home");
    expect(await selected()).toBe("build-tab-proposal");
    await page.keyboard.press("End");
    expect(await selected()).toBe("build-tab-memory");

    // The arrows are consumed by the strip, so the page must not have scrolled
    // sideways to follow a focus that never left the viewport.
    const scrolled = await page.evaluate(() => window.scrollX);
    expect(scrolled).toBe(0);
  });

  test("the strip is one tab stop, not three", async ({ page }) => {
    await page.getByRole("slider", { name: "Budget des composants" }).focus();
    await page.keyboard.press("Tab");

    const role = await page.evaluate(
      () => document.activeElement?.getAttribute("role") ?? "",
    );
    expect(role).toBe("tab");

    await page.keyboard.press("Tab");
    const next = await page.evaluate(
      () => document.activeElement?.getAttribute("role") ?? "",
    );
    expect(next).not.toBe("tab");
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

  test("the action bar never covers the build card", async ({ page }) => {
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));

    const bar = await page.getByTestId("action-bar").boundingBox();
    const footer = await page.getByTestId("build-footer").boundingBox();

    expect(bar).not.toBeNull();
    expect(footer).not.toBeNull();
    if (!bar || !footer) return;
    expect(footer.y + footer.height).toBeLessThanOrEqual(bar.y);
  });

  test("the strip fits three builds at 360 without overflow", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto("/etape/2");

    const overflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);

    // Three columns in ~318 px of strip: each tab keeps its own cell and the
    // row never breaks to a second line.
    const tops: number[] = [];
    for (const tab of await page.getByRole("tab").all()) {
      const box = await tab.boundingBox();
      expect(box).not.toBeNull();
      if (!box) return;
      tops.push(box.y);
      expect(box.width).toBeGreaterThan(90);
      // A thumb has to be able to hit the whole cell, not just the label.
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
    expect(Math.max(...tops) - Math.min(...tops)).toBeLessThan(1);

    await expect(page.getByTestId("build-card")).toContainText(mad("8 910"));
  });

  test("the bar names every build at 360 without truncating or growing", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto("/etape/2");

    // `main` reserves this much space below the bar. A bar that wraps to a
    // third line grows past it and covers the card footer — and at 360 the
    // name and the price do not share a line, so the split is what is tested.
    const reserved = await page.evaluate(
      () =>
        parseFloat(
          getComputedStyle(document.querySelector("main")!).paddingBottom,
        ),
    );

    for (const { tab } of BUILDS) {
      await page.getByRole("tab", { name: new RegExp(tab) }).click();

      const bar = page.getByTestId("action-bar");
      const box = await bar.boundingBox();
      expect(box).not.toBeNull();
      if (!box) return;
      expect(box.height, `${tab}: the bar outgrew its reservation`).toBeLessThanOrEqual(
        reserved,
      );

      // Nothing may be cut short: the tab names are the point of the line.
      const clipped = await bar.evaluate((el) =>
        [...el.querySelectorAll<HTMLElement>("*")]
          .filter((node) => {
            const cs = getComputedStyle(node);
            return (
              cs.display !== "none" &&
              (cs.textOverflow === "ellipsis" || cs.textOverflow === "clip")
            );
          })
          .filter((node) => node.scrollWidth > node.clientWidth + 1)
          .map((node) => node.textContent?.trim().slice(0, 24)),
      );
      expect(clipped, `${tab}: truncated in the bar`).toEqual([]);

      await expect(bar).toContainText(tab);
    }
  });

  test("the selected tab is unmistakable, and the other two are not", async ({
    page,
  }) => {
    const selected = page.getByRole("tab", { name: /Équilibrée/ });
    const inactive = page.getByRole("tab", { name: /Graphismes/ });

    // #ff7f69 — the coral token, resolved rather than assumed. The 2px edge is
    // a 1px border plus a 1px inset ring, so the box never changes size.
    await expect(selected).toHaveCSS("border-top-color", "rgb(255, 127, 105)");
    await expect(selected).toHaveCSS("background-color", "rgb(243, 238, 233)");
    await expect(selected).toHaveCSS("color", "rgb(17, 45, 53)");
    await expect(selected).toHaveCSS("box-shadow", /1px inset/);

    // #d3deda on #f2f8f4: neutral, 1px, and nothing that could read as selected.
    await expect(inactive).toHaveCSS("border-top-color", "rgb(211, 222, 218)");
    await expect(inactive).toHaveCSS("border-top-width", "1px");
    await expect(inactive).toHaveCSS("background-color", "rgb(242, 248, 244)");
    await expect(inactive).toHaveCSS("color", "rgb(92, 111, 107)");
  });

  test("hovering offers an inactive tab and never disturbs the selected one", async ({
    page,
  }) => {
    const selected = page.getByRole("tab", { name: /Équilibrée/ });
    const inactive = page.getByRole("tab", { name: /Graphismes/ });

    await inactive.hover();
    await expect(inactive).toHaveCSS("border-top-color", "rgb(97, 199, 192)");
    await expect(inactive).toHaveCSS("background-color", "rgb(221, 231, 225)");
    await expect(inactive).toHaveCSS("color", "rgb(17, 45, 53)");
    await expect(inactive).toHaveCSS("cursor", "pointer");
    await expect(inactive).toHaveCSS("box-shadow", /1px inset/);

    // The whole point of the `:not([aria-selected="true"])` in the stylesheet.
    await selected.hover();
    await expect(selected).toHaveAttribute("aria-selected", "true");
    await expect(selected).toHaveCSS("border-top-color", "rgb(255, 127, 105)");
    await expect(selected).toHaveCSS("background-color", "rgb(243, 238, 233)");
    await expect(inactive).toHaveCSS("border-top-color", "rgb(211, 222, 218)");
  });

  test("a press is visible, because a finger never gets a hover", async ({
    page,
  }) => {
    const inactive = page.getByRole("tab", { name: /Mémoire/ });

    // `hover` scrolls the strip into view and parks the pointer on it; the
    // press then thickens the hover edge from 2px to 3px.
    await inactive.hover();
    await page.mouse.down();

    await expect(inactive).toHaveCSS("box-shadow", /2px inset/);
    await expect(inactive).toHaveCSS("border-top-color", "rgb(97, 199, 192)");
    await expect(inactive).toHaveCSS("background-color", "rgb(221, 231, 225)");

    await page.mouse.up();
    await expect(inactive).toHaveAttribute("aria-selected", "true");
  });

  test("the whole tab area takes the click, not just its label", async ({
    page,
  }) => {
    const inactive = page.getByRole("tab", { name: /Graphismes/ });

    // Centre the strip first: the fixed action bar would otherwise sit over
    // whatever the browser scrolls into view at the bottom of the page.
    await page
      .getByTestId("build-tabs")
      .evaluate((node) => node.scrollIntoView({ block: "center" }));

    // One point in each band of padding, none of them on a glyph. The extreme
    // corners are deliberately left out: a 14px radius paints them away, so
    // they belong to the strip, not to the tab.
    const points = await inactive.evaluate((node) => {
      const rect = node.getBoundingClientRect();
      return [
        { x: rect.x + rect.width / 2, y: rect.y + 4 },
        { x: rect.x + rect.width / 2, y: rect.bottom - 4 },
        { x: rect.x + 4, y: rect.y + rect.height / 2 },
        { x: rect.right - 4, y: rect.y + rect.height / 2 },
      ];
    });

    for (const point of points) {
      await page.mouse.click(point.x, point.y);
      await expect(inactive).toHaveAttribute("aria-selected", "true");
    }

    await expect(page.getByTestId("build-card")).toHaveAttribute(
      "data-choice",
      "graphics",
    );
    expect(
      toNumber(await page.getByTestId("build-total").innerText()),
    ).toBe(9640);
    await expect(page.getByTestId("build-share")).toContainText("96");
    await expect(page.getByTestId("action-bar-summary")).toContainText(
      "Graphismes",
    );
    await expect(page.getByTestId("action-bar-summary")).toContainText(
      mad("9 640"),
    );

    // "Recommandée" belongs to the build, not to the selection.
    await expect(page.getByRole("tab", { name: /Équilibrée/ })).toContainText(
      "Recommandée",
    );
    await expect(inactive).not.toContainText("Recommandée");
  });

  test("the tabs never touch, so two edges never merge", async ({ page }) => {
    const boxes: { x: number; y: number; width: number; height: number }[] =
      [];
    for (const tab of await page.getByRole("tab").all()) {
      const box = await tab.boundingBox();
      expect(box).not.toBeNull();
      if (box) boxes.push(box);
    }
    expect(boxes).toHaveLength(3);

    // A hovered tab paints a 2px aqua edge and its selected neighbour a 2px
    // coral one. Flush, the two read as one doubled border; the strip has to
    // keep daylight between them.
    for (let index = 1; index < boxes.length; index += 1) {
      const previous = boxes[index - 1];
      expect(boxes[index].x - (previous.x + previous.width)).toBeGreaterThan(3);
    }
  });

  test("selecting a tab moves no box in the strip", async ({ page }) => {
    const boxes = async () => {
      const read: { x: number; y: number; width: number; height: number }[] =
        [];
      for (const tab of await page.getByRole("tab").all()) {
        const box = await tab.boundingBox();
        expect(box).not.toBeNull();
        if (box) read.push(box);
      }
      return read;
    };

    await page.mouse.move(2, 2);
    const before = await boxes();
    expect(before).toHaveLength(3);

    await page.getByRole("tab", { name: /Mémoire/ }).click();
    await page.mouse.move(2, 2);
    const after = await boxes();

    expect(after).toHaveLength(before.length);
    before.forEach((box, index) => {
      expect(Math.abs(after[index].x - box.x)).toBeLessThan(1);
      expect(Math.abs(after[index].y - box.y)).toBeLessThan(1);
      expect(Math.abs(after[index].width - box.width)).toBeLessThan(1);
      expect(Math.abs(after[index].height - box.height)).toBeLessThan(1);
    });
  });

  test("the strip shows a focus ring when the keyboard reaches it", async ({
    page,
  }) => {
    await page.getByRole("slider", { name: "Budget des composants" }).focus();
    await page.keyboard.press("Tab");

    const tab = page.getByRole("tab", { name: /Équilibrée/ });
    await expect(tab).toBeFocused();
    await expect(tab).toHaveCSS("outline-style", "solid");
    await expect(tab).toHaveCSS("outline-width", "2px");
    await expect(tab).toHaveCSS("outline-color", "rgb(17, 45, 53)");
  });

  test("captures the three option states as evidence", async ({ page }) => {
    for (const [name, width, height] of [
      ["390", 390, 844],
      ["1440", 1440, 900],
    ] as const) {
      await page.setViewportSize({ width, height });
      await page.goto("/etape/2");

      const shoot = async (state: string) => {
        const box = await page.getByTestId("build-tabs").boundingBox();
        expect(box).not.toBeNull();
        if (!box) return;

        await page.screenshot({
          path: `docs/evidence/s6/tabs-${state}-${name}.png`,
          clip: {
            x: box.x - 8,
            y: box.y - 8,
            width: box.width + 16,
            height: box.height + 16,
          },
        });
      };

      const recommended = page.getByRole("tab", { name: /Équilibrée/ });
      const graphics = page.getByRole("tab", { name: /Graphismes/ });
      const memory = page.getByRole("tab", { name: /Mémoire/ });

      await page
        .getByTestId("build-tabs")
        .evaluate((node) => node.scrollIntoView({ block: "center" }));

      // Every shot is preceded by the settled border colours: a screenshot
      // taken mid-transition would show a half-faded edge as the shipped one.
      await page.mouse.move(2, 2);
      await expect(recommended).toHaveCSS(
        "border-top-color",
        "rgb(255, 127, 105)",
      );
      await expect(graphics).toHaveCSS(
        "border-top-color",
        "rgb(211, 222, 218)",
      );
      await shoot("selected");

      await graphics.hover();
      await expect(graphics).toHaveCSS("border-top-color", "rgb(97, 199, 192)");
      await shoot("hover");

      // The selection moved, so Équilibrée now shows the inactive state.
      await memory.click();
      await page.mouse.move(2, 2);
      await expect(recommended).toHaveCSS(
        "border-top-color",
        "rgb(211, 222, 218)",
      );
      await expect(graphics).toHaveCSS(
        "border-top-color",
        "rgb(211, 222, 218)",
      );
      await expect(memory).toHaveCSS("border-top-color", "rgb(255, 127, 105)");
      await shoot("inactive");

      // The stepper answers a pointer the same way, so it gets the same
      // evidence: resting, hovered, and the button at the end of the ladder.
      const increase = page.getByRole("button", {
        name: "Augmenter le budget",
      });
      await page
        .getByTestId("budget-card")
        .evaluate((node) => node.scrollIntoView({ block: "center" }));

      const stepper = await page.getByTestId("budget-card").boundingBox();
      expect(stepper).not.toBeNull();
      if (stepper) {
        const clip = {
          x: stepper.x,
          y: stepper.y,
          width: stepper.width,
          height: Math.min(stepper.height, 120),
        };

        await page.mouse.move(2, 2);
        await expect(increase).toHaveCSS("border-top-color", "rgba(0, 0, 0, 0)");
        await page.screenshot({
          path: `docs/evidence/s6/stepper-rest-${name}.png`,
          clip,
        });

        await increase.hover();
        await expect(increase).toHaveCSS(
          "border-top-color",
          "rgb(97, 199, 192)",
        );
        await page.screenshot({
          path: `docs/evidence/s6/stepper-hover-${name}.png`,
          clip,
        });
      }
    }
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
