/**
 * "Did the spray work?" on the station map. The comparison itself is the station's
 * (tests/test_ops_spray_check.py); this holds the map to saying no more than it does.
 */

import { describe as group, expect, it } from "vitest";

import { en, fr } from "@/lib/i18n";
import { colourFor, describe, mergeLayers, SPRAY_LOOK, SPRAY_ORDER } from "@/lib/map-layers";
import { DEMO_FIELDS, demoGet } from "@/lib/ops-demo";
import type { SprayReport } from "@/lib/ops-types";
import { stationWord } from "@/lib/station-words";

const report = (field: string) =>
  demoGet(["patches", "compare"], new URLSearchParams({ field })).body as unknown as SprayReport;

group("the sample comparison", () => {
  it.each(DEMO_FIELDS.map((f) => f.field_id))("adds up, inside %s", (id) => {
    const r = report(id);
    for (const s of SPRAY_ORDER)
      expect(r.features.filter((f) => f.properties?.status === s).length, s).toBe(r.counts[s]);
    const ring = DEMO_FIELDS.find((f) => f.field_id === id)!.boundary!.coordinates[0];
    const [lons, lats] = [ring.map((p) => p[0]), ring.map((p) => p[1])];
    for (const f of r.features) {
      const [lon, lat] = f.geometry!.coordinates as [number, number];
      expect(lon).toBeGreaterThan(Math.min(...lons));
      expect(lon).toBeLessThan(Math.max(...lons));
      expect(lat).toBeGreaterThan(Math.min(...lats));
      expect(lat).toBeLessThan(Math.max(...lats));
      expect(f.properties?.synthetic).toBe(true);
    }
  });

  it("numbers exactly the places worth walking to", () => {
    const stops = report("demo-field-a").features.map((f) => f.properties!);
    for (const p of stops) expect(p.stop != null, String(p.status)).toBe(SPRAY_LOOK[p.status as keyof typeof SPRAY_LOOK].filled);
    const numbers = stops.flatMap((p) => (p.stop == null ? [] : [p.stop]));
    expect(numbers).toEqual(numbers.map((_, i) => i + 1));
  });
});

group("what the map says about a place", () => {
  const all = mergeLayers({ spray: report("demo-field-a") }, new Set(["spray"])).features;

  it("names the answer, with its stop number, and gives each answer its own colour", () => {
    expect(describe(all.find((f) => f.properties?.stop === 1)!)).toBe("1. Still there: weed cluster (sample)");
    expect(describe(all.find((f) => f.properties?.status === "not_photographed")!)).toBe("Not photographed again: weed cluster (sample)");
    const used = all.map((f) => colourFor(f.properties!));
    expect(new Set(used).size).toBe(new Set(all.map((f) => f.properties?.status)).size);
  });

  it("has a French name for every answer", () => {
    for (const s of SPRAY_ORDER) expect(stationWord("fr", SPRAY_LOOK[s].name), s).not.toBe(SPRAY_LOOK[s].name);
  });

  it("never calls a weed dead", () => {
    for (const s of SPRAY_ORDER) expect(SPRAY_LOOK[s].name).not.toMatch(/dead|killed|gone/i);
    expect(en["spray.notDead"]).toMatch(/does not mean dead/);
    expect(fr["spray.notDead"]).toMatch(/ne veut pas dire morte/);
  });
});
