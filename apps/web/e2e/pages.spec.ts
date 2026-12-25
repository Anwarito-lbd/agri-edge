import AxeBuilder from "@axe-core/playwright";

import { expect, open, test } from "./site";

const PAGES = [
  "/", "/how-it-works", "/hardware", "/vision", "/proof", "/pricing", "/about", "/plan", "/app", "/login",
  "/ops", "/ops/live", "/ops/map", "/ops/alerts", "/ops/fields", "/ops/prescriptions", "/ops/recommendations", "/ops/sensors", "/ops/weather",
];

for (const path of PAGES) {
  for (const lang of ["en", "fr"] as const) {
    test(`${path} in ${lang} works and can be used by everyone`, async ({ page, faults }) => {
      await open(page, path, lang);
      await expect(page.locator("h1")).toHaveCount(1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), "sideways scroll").toBeLessThanOrEqual(0);

      const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
      expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => `${n.target.join(" ")} (${n.failureSummary})`).join("\n")}`)).toEqual([]);
      expect(faults).toEqual([]);
    });
  }
}
