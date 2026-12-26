import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";

import answers from "../tests/fixtures/station-answers.json";
import { expect, open, test } from "./site";

type Answers = Record<string, unknown>;

/** Stand in for a station: its recorded answers, with some of them replaced. */
async function station(page: Page, changed: Answers = {}) {
  const all: Answers = {};
  for (const [path, answer] of Object.entries({ ...(answers as Answers), ...changed })) all[path.split("?")[0]] = answer;
  await page.route("**/api/ops/**", (route) => {
    const path = new URL(route.request().url()).pathname.replace("/api/ops/", "");
    return path in all ? route.fulfill({ json: all[path] }) : route.fulfill({ status: 404, json: { error: "not found" } });
  });
}

test("a real station's soil readings and device status are shown", async ({ page, faults }) => {
  await station(page);
  await open(page, "/ops/sensors");
  const probe = page.getByRole("row").filter({ hasText: "soil1" }).first();
  await expect(probe).toContainText("% · 10 cm");
  await expect(page.getByRole("row").filter({ hasText: "12.5" }).first()).toBeVisible();
  await expect(page.locator(".kpis time")).not.toContainText("T"); // a date to read, not a raw timestamp

  await open(page, "/ops/live");
  await expect(page.getByRole("row").filter({ hasText: "wx1" }).last()).toContainText("OK");
  expect(faults).toEqual([]);
});

test("the weather summary is a table to read, not raw data", async ({ page }) => {
  await station(page);
  await open(page, "/ops/weather", "fr");
  const row = page.locator(".panel").last().getByRole("row").nth(1);
  await expect(row.getByRole("cell")).toHaveText([/heure/, "wx1", "18.1", "20.1", "0.0", "1.5"]);
});

test("weeds that cannot be read are reported, never counted as none", async ({ page }) => {
  const weeds = structuredClone(answers["map/detections"]);
  (weeds.features[0].geometry as { coordinates: unknown[] }).coordinates = ["-105.9985", "52.001"];
  await station(page, { "map/detections": weeds });
  await open(page, "/ops/map");
  await expect(page.getByText(/Detections: could not be loaded/)).toBeVisible();
  await expect(page.getByText("Detections (?)")).toBeVisible();
  await expect(page.getByText("Detections (0)")).toHaveCount(0);
});

test("a prescription is never shown as approved on a garbled answer", async ({ page }) => {
  const list = structuredClone(answers.prescriptions) as { prescriptions: Record<string, unknown>[] };
  list.prescriptions[0].approved = "false";
  await station(page, { prescriptions: list });
  await open(page, "/ops/prescriptions", "fr");
  await expect(page.getByText(/la station a envoyé une réponse que cette page ne peut pas lire/)).toBeVisible();
  await expect(page.getByText("ISOXML")).toHaveCount(0);
  await expect(page.getByText("Aucune prescription")).toHaveCount(0);
});

test("a station that stops answering does not turn fields, weeds or alerts into none", async ({ page }) => {
  await page.route("**/api/ops/**", (route) => route.fulfill({ status: 500, json: { error: "database is locked" } }));
  await open(page, "/ops/fields");
  await expect(page.getByRole("cell", { name: /database is locked/ })).toBeVisible();
  await open(page, "/ops/alerts");
  await expect(page.getByText(/database is locked/)).toBeVisible();
  await expect(page.getByText("No alerts")).toHaveCount(0);
});

for (const lang of ["en", "fr"] as const) {
  test(`a field outline from a file is shown, then saved, in ${lang}`, async ({ page, faults }) => {
    const [field] = answers.fields.fields;
    const outline = { name: "North", area_ha: 12.3, lat: field.lat, lon: field.lon, boundary: field.boundary };
    await station(page, {
      "fields/boundary-file": { boundaries: [outline, { ...outline, name: "South" }], crs: "NAD83 / UTM zone 13N", warnings: [], skipped: [] },
    });
    let saved: { boundary?: unknown; lat?: number } = {};
    await page.route("**/api/ops/fields", async (route) => {
      if (route.request().method() !== "POST") return route.fallback();
      saved = route.request().postDataJSON();
      await route.fulfill({ json: { field: saved } });
    });
    await open(page, "/ops/fields", lang);
    await page.locator("#boundary-file").setInputFiles({ name: "farm.geojson", mimeType: "application/json", buffer: Buffer.from("{}") });
    await expect(page.locator("form .leaflet-control-attribution")).toBeVisible();
    await expect(page.locator("form path.leaflet-interactive")).toHaveCount(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), "sideways scroll").toBeLessThanOrEqual(0);
    const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);

    await page.locator("[name=field_id]").fill("north");
    await page.locator("[name=name]").fill("North");
    await page.locator("[name=seeded]").fill("2026-05-15");
    await page.locator("form button[type=submit]").click();
    await expect(page.getByText(lang === "fr" ? "north enregistré." : "Saved north.")).toBeInViewport();
    expect(saved).toMatchObject({ boundary: field.boundary, lat: field.lat });
    expect(faults).toEqual([]);
  });
}

test("the bar fits the narrowest phone in French, also when logged in", async ({ page }) => {
  await station(page);
  await page.route("**/api/auth/me", (route) => route.fulfill({ json: { name: "Marie-Christine", role: "agronomist", kind: "user" } }));
  await open(page, "/ops", "fr");
  await expect(page.getByRole("button", { name: "Se déconnecter" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

for (const page_ of ["live", "map", "alerts", "fields", "prescriptions", "sensors", "weather"]) {
  test(`${page_} makes no claim about the farm when the station is lost`, async ({ page }) => {
    await page.route("**/api/ops/**", (route) =>
      route.fulfill({ status: 503, json: { error: "ops_unreachable", offline: true, message: "fetch failed" } }),
    );
    await open(page, `/ops/${page_}`);
    const main = page.locator("#ops-main");
    await expect(main).toContainText("fetch failed");
    await expect(main).not.toContainText(/\bNo (open )?(alerts|devices?|health|observations|aggregates|soil|readings|fields|prescriptions)\b/i);
    if (page_ === "map") for (const layer of ["Fields", "Detections", "Satellite: declining patches"]) await expect(main).toContainText(`${layer} (?)`);
    if (page_ === "sensors") await expect(main.locator(".kpi .v")).toHaveText(["—", "—", "—", "—", "—"]);
  });
}

test("Refresh brings every map layer back after a lost station", async ({ page }) => {
  await page.route("**/api/ops/**", (route) => route.fulfill({ status: 503, json: { error: "ops_unreachable", offline: true } }));
  await open(page, "/ops/map");
  await expect(page.getByText("Satellite: declining patches (?)")).toBeVisible();
  await page.unroute("**/api/ops/**");
  await station(page);
  await page.getByRole("button", { name: "Refresh" }).click();
  await expect(page.getByText("Detections (3)")).toBeVisible();
  await expect(page.getByText(/\(\?\)/)).toHaveCount(0);
});

for (const page_ of ["", "live", "alerts", "sensors", "weather"]) {
  test(`a real station's dates can be read on ${page_ || "the overview"}`, async ({ page }) => {
    // Recorded from a station with sample data in it, which hides dates. A real farm's answers are not marked so.
    const real = JSON.parse(JSON.stringify(answers), (key, value) => (key === "synthetic" || key === "simulation" ? false : value)) as Answers;
    await station(page, real);
    await open(page, `/ops/${page_}`, "fr");
    const tables = page.locator("#ops-main").locator("td, time, p, .v").filter({ hasNot: page.locator("code") });
    await expect(page.locator("#ops-main")).toContainText(/ 20\d\d/);
    expect((await tables.allInnerTexts()).filter((s) => /\d{4}-\d\d-\d\dT\d\d/.test(s) && !s.includes("{"))).toEqual([]);
  });
}
