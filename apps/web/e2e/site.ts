import { test as base, expect, type Page } from "@playwright/test";

const DOT = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=", "base64");

/** A page with no outside network (map tiles are one clear pixel) that collects whatever the browser complains about. */
export const test = base.extend<{ faults: string[] }>({
  faults: [
    async ({ page, baseURL }, use) => {
      const faults: string[] = [];
      page.on("pageerror", (e) => faults.push(`error: ${e.message}`));
      page.on("console", (m) => {
        if (m.type() === "error") faults.push(`console: ${m.text()} ${m.location().url}`);
      });
      await page.route((url) => url.protocol.startsWith("http") && url.origin !== baseURL, (route) =>
        route.fulfill({ contentType: "image/png", body: DOT, headers: { "access-control-allow-origin": "*" } }),
      );
      await use(faults);
    },
    { auto: true },
  ],
});

export async function open(page: Page, path: string, lang: "en" | "fr" = "en") {
  await page.context().addCookies([{ name: "lang", value: lang, url: new URL(test.info().project.use.baseURL!).href }]);
  await page.goto(path);
  await expect(page.locator("html")).toHaveAttribute("lang", lang);
  await page.waitForLoadState("networkidle").catch(() => undefined); // the live stream never goes quiet
}

export { expect };
