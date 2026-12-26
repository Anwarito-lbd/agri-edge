import type { Page } from "@playwright/test";

import { expect, open, test } from "./site";

test.setTimeout(120_000); // without a graphics card the map is drawn on the processor

const acres = (page: Page) => page.locator(".plan-acres b").innerText();
const firstCorner = (page: Page) => page.locator(".plan-map").getByRole("button", { name: /^Corner 1\./ });

test("the smooth map: a corner moves by keyboard, the land leans, and a drawing starts and finishes", async ({ page, faults }) => {
  await open(page, "/plan");
  await expect(page.locator(".maplibregl-canvas")).toBeVisible({ timeout: 60_000 });
  const before = await acres(page);
  await firstCorner(page).focus();
  for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowUp");
  await expect.poll(() => acres(page)).not.toBe(before);
  await expect(firstCorner(page)).toBeFocused();

  const tilt = page.getByRole("button", { name: "Tilt to see the hills" });
  await tilt.click();
  await expect(tilt).toHaveAttribute("aria-pressed", "true");
  // The tests have no network, so the heights cannot come: the map says so instead of pretending.
  await expect(page.locator(".plan-ground")).toContainText("Land heights are not available");
  await tilt.click();
  await expect(tilt).toHaveAttribute("aria-pressed", "false");

  await page.getByRole("button", { name: "Draw a new outline" }).click();
  const box = (await page.locator(".maplibregl-canvas").boundingBox())!;
  for (const [x, y] of [[0.35, 0.4], [0.65, 0.4], [0.65, 0.7]]) await page.mouse.click(box.x + box.width * x, box.y + box.height * y);
  await expect(page.locator(".plan-map .corner")).toHaveCount(3);
  await firstCorner(page).click();
  await expect(page.locator(".plan-map .move-all")).toBeVisible();
  await expect(page.locator(".plan-acres b")).toBeVisible();
  expect(faults).toEqual([]);
});

test("a browser that cannot draw the smooth map gets the flat one, with the same handles", async ({ page, faults }) => {
  await page.addInitScript(() => {
    const real = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) {
      return kind === "webgl2" ? null : (real as (...a: unknown[]) => unknown).call(this, kind, ...rest);
    } as typeof real;
  });
  await open(page, "/plan");
  await expect(page.locator(".plan-map .leaflet-container")).toBeVisible();
  await expect(page.locator(".plan-map .corner:not(.middle)")).toHaveCount(4);
  expect(faults).toEqual([]);
});
