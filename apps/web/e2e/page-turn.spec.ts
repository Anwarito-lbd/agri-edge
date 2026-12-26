import { expect, open, test } from "./site";

test.use({ contextOptions: { reducedMotion: "no-preference" } });

test("following a link turns the page, and the browser's Back button still works", async ({ page, faults, isMobile }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { turns: number };
    w.turns = 0;
    const real = document.startViewTransition?.bind(document);
    if (real) document.startViewTransition = ((...a: Parameters<typeof real>) => { w.turns++; return real(...a); }) as typeof real;
  });
  await open(page, "/pricing");
  if (isMobile) await page.locator(".burger").click();
  await page.locator('#primary-nav a[href="/proof"]').click();
  await expect(page).toHaveURL(/\/proof$/);
  await expect(page.locator("h1")).toHaveCount(1);
  const [turns, can] = await page.evaluate(() => [(window as unknown as { turns: number }).turns, "startViewTransition" in document]);
  if (can) expect(turns).toBeGreaterThan(0);
  await page.goBack();
  await expect(page).toHaveURL(/\/pricing$/);
  await expect(page.locator("h1")).toHaveCount(1);
  expect(faults).toEqual([]);
});
