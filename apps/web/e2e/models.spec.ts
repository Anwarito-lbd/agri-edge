import type { Locator, Page } from "@playwright/test";

import { expect, open, test } from "./site";

// The other tests ask for less motion, and then the 3D views wait for a button. Here they start by themselves.
test.use({ contextOptions: { reducedMotion: "no-preference" } });
// Without a graphics card the browser draws on the processor, many seconds a picture.
test.setTimeout(150_000);

/** The part of the picture that is not background, from 0 to 1. An empty or black canvas has almost none. */
async function drawn(page: Page, view: Locator) {
  const png = (await view.screenshot()).toString("base64");
  return page.evaluate(async (data) => {
    const img = new Image();
    img.src = `data:image/png;base64,${data}`;
    await img.decode();
    const c = document.createElement("canvas");
    [c.width, c.height] = [img.width, img.height];
    const g = c.getContext("2d")!;
    g.drawImage(img, 0, 0);
    const p = g.getImageData(0, 0, c.width, c.height).data;
    const seen = new Map<number, number>();
    for (let i = 0; i < p.length; i += 4) {
      const shade = ((p[i] >> 4) << 8) | ((p[i + 1] >> 4) << 4) | (p[i + 2] >> 4);
      seen.set(shade, (seen.get(shade) ?? 0) + 1);
    }
    return 1 - Math.max(...seen.values()) / (p.length / 4);
  }, png);
}

test("the aircraft on the hardware page is drawn, and comes apart", async ({ page, faults }) => {
  await open(page, "/hardware");
  const view = page.locator(".viewer-canvas").first();
  await view.scrollIntoViewIfNeeded();
  await expect(view).toHaveClass(/ready/, { timeout: 60_000 });
  await expect.poll(() => drawn(page, view), { timeout: 60_000 }).toBeGreaterThan(0.05);
  const whole = await view.screenshot();
  await page.locator(".viewer-slider input").first().fill("100");
  await expect.poll(async () => (await view.screenshot()).equals(whole), { timeout: 60_000 }).toBe(false);
  expect(faults).toEqual([]);
});

test("the charging station on the hardware page is drawn", async ({ page, faults }) => {
  await open(page, "/hardware");
  const view = page.locator(".viewer-canvas").nth(1);
  await view.scrollIntoViewIfNeeded();
  await expect(view).toHaveClass(/ready/, { timeout: 60_000 });
  await expect.poll(() => drawn(page, view), { timeout: 60_000 }).toBeGreaterThan(0.05);
  expect(faults).toEqual([]);
});

test("the aircraft on the homepage is drawn over its still picture", async ({ page, faults }) => {
  await open(page, "/");
  await page.locator("#drone").scrollIntoViewIfNeeded();
  await expect(page.locator("#drone")).toHaveAttribute("data-mode", "live", { timeout: 60_000 });
  await page.addStyleTag({ content: ".drone-picture picture { display: none } .drone-lines, .drone-names { visibility: hidden }" });
  await expect.poll(() => drawn(page, page.locator(".drone-canvas")), { timeout: 60_000 }).toBeGreaterThan(0.02);
  expect(faults).toEqual([]);
});

test("the planned flight is drawn in 3D", async ({ page, faults }) => {
  await open(page, "/plan");
  await page.locator(".plan-tabs button").nth(1).click();
  const view = page.locator(".flight3d-stage");
  await expect(page.locator(".flight3d-wait")).toHaveCount(0, { timeout: 60_000 });
  await expect.poll(() => drawn(page, view), { timeout: 60_000 }).toBeGreaterThan(0.05);
  expect(faults).toEqual([]);
});
