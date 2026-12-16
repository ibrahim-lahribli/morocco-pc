import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { Page, Route } from "@playwright/test";

export const RECOMMENDATION_ID = "22222222-2222-4222-8222-222222222222";

export function fixture(name: string) {
  return JSON.parse(
    readFileSync(join(process.cwd(), "test", "fixtures", `${name}.json`), "utf8"),
  );
}

/**
 * Fulfils every API call the app makes from committed fixtures. The UI never
 * reaches the live API in a test.
 */
export async function mockApi(
  page: Page,
  options: {
    recommendation?:
      | "recommendation-two"
      | "recommendation-three"
      | "recommendation-nine"
      | "recommendation-one"
      | "recommendation-empty"
      | "recommendation-unknown";
    presets?: string;
    meta?: string;
    post?: (route: Route) => Promise<void> | void;
    get?: (route: Route) => Promise<void> | void;
  } = {},
) {
  const recommendation = options.recommendation ?? "recommendation-two";

  await page.route("**/v1/meta/options", (route) =>
    route.fulfill({ json: fixture(options.meta ?? "meta-options") }),
  );

  await page.route(/\/v1\/presets(\?|$)/, (route) =>
    route.fulfill({ json: fixture(options.presets ?? "presets") }),
  );

  await page.route(/\/v1\/recommendations$/, async (route) => {
    if (route.request().method() === "POST" && options.post) {
      await options.post(route);
      return;
    }
    await route.fulfill({ json: fixture(recommendation) });
  });

  await page.route(/\/v1\/recommendations\/[^/]+$/, async (route) => {
    if (options.get) {
      await options.get(route);
      return;
    }
    await route.fulfill({ json: fixture(recommendation) });
  });
}
