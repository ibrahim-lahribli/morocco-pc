import { expect, test } from "@playwright/test";

import { mockApi } from "./api-mock";

const EPSILON = 0.5;

/** Every budget caption, with the box it actually occupies. */
async function labelBoxes(page: import("@playwright/test").Page) {
  const labels = page.getByTestId("budget-label");
  await expect(labels).toHaveCount(5);
  return Promise.all(
    (await labels.all()).map(async (label) => await label.boundingBox()),
  );
}

test.describe("budget slider labels", () => {
  for (const width of [360, 390]) {
    test(`a 17-stop ladder captions five stops and none collides at ${width}px`, async ({
      page,
    }) => {
      await mockApi(page, { presets: "presets-seventeen" });
      await page.setViewportSize({ width, height: 844 });
      await page.goto("/etape/2?use_case=GAMING");

      const row = await page.getByTestId("budget-labels").boundingBox();
      expect(row).not.toBeNull();
      const boxes = (await labelBoxes(page)).filter(
        (box): box is { x: number; y: number; width: number; height: number } =>
          box !== null,
      );
      expect(boxes.length).toBe(5);
      boxes.sort((a, b) => a.x - b.x);

      for (const [index, box] of boxes.entries()) {
        expect(
          box.x,
          `label ${index} starts ${row!.x - box.x}px before the slider`,
        ).toBeGreaterThanOrEqual(row!.x - EPSILON);
        expect(
          box.x + box.width,
          `label ${index} ends past the slider at ${box.x + box.width}`,
        ).toBeLessThanOrEqual(row!.x + row!.width + EPSILON);
        if (index === 0) continue;
        const previous = boxes[index - 1];
        expect(
          box.x,
          `label ${index - 1} (ends ${previous.x + previous.width}) overlaps label ${index} (starts ${box.x})`,
        ).toBeGreaterThanOrEqual(previous.x + previous.width - EPSILON);
      }
    });
  }
});
