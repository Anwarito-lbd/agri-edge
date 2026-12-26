/** The field planner: same answers as the Python original, and safe on odd input. */
import { afterEach, describe, expect, it, vi } from "vitest";

import { airframe } from "@/lib/airframe";
import { fetchHeights, groundTile, heightAt, heightsAround, readLand } from "@/lib/land";
import {
  areaHa, centreOf, crossesItself, distanceOf, flightOf, fromHash, planField, planLines, quarterAround,
  secondsFor, shiftRing, stripsOf, toHash, toKml, toLatLng, toLocal, HEIGHT, PIXELS_NEEDED, pixelAt, wattHours, type LatLng, type Plan, type XY,
} from "@/lib/planner";
import { brighten } from "@/lib/three/field-flight";
import python from "./fixtures/planner.json";

const quarter = quarterAround([50.4, -104.1]);
const plan = planField(quarter, 30) as Plan;

describe("flying after the spray", () => {
  const later = planField(quarter, HEIGHT.after) as Plan;
  it("covers the field faster and with less energy than flying low", () => {
    expect(later.seconds).toBeLessThan(plan.seconds);
    expect(wattHours(later.seconds)).toBeLessThan(wattHours(plan.seconds));
  });
  it("uses one battery's usable energy over one battery's flight", () => {
    const { endurance_min, cruise_power_w } = airframe.performance;
    expect(wattHours(endurance_min * 60)).toBeCloseTo((cruise_power_w * endurance_min) / 60, 6);
    expect(wattHours(endurance_min * 60)).toBeCloseTo(177.6, 0); // 6S, 10 Ah, 80% used
  });
  it("can find a grown plant but not a seedling", () => {
    expect(60 / pixelAt(HEIGHT.after)).toBeGreaterThan(PIXELS_NEEDED);
    expect(5 / pixelAt(HEIGHT.normal)).toBeLessThan(PIXELS_NEEDED);
    expect(later.weedCm).toBeCloseTo(pixelAt(HEIGHT.after) * PIXELS_NEEDED, 6);
  });
});

describe("the planner agrees with agri_edge.geo.coverage", () => {
  for (const c of python.cases) {
    it(c.name, () => {
      const ring = c.ring as LatLng[];
      const field = ring.map((p) => toLocal(p, centreOf(ring)));
      const lines = planLines(field, python.swath_m, python.overlap, c.heading_deg);
      expect(areaHa(field)).toBeCloseTo(c.area_ha, 3);
      expect(lines).toHaveLength(c.lines.length);
      lines.forEach((l, i) => [...l.a, ...l.b].forEach((v, k) => expect(v).toBeCloseTo(c.lines[i][k], 1)));
      expect(distanceOf(lines)).toBeCloseTo(c.total_distance_m, 0);
      expect(secondsFor(lines, python.speed_ms)).toBeCloseTo(c.duration_s, 0);
    });

    it(`${c.name}: flying along a side takes no longer than Python's choice`, () => {
      const own = planField(c.ring as LatLng[], 30) as Plan;
      const theirs = planLines(own.field, own.swath, airframe.survey.overlap, c.heading_deg);
      expect(own.seconds).toBeLessThanOrEqual(secondsFor(theirs, own.speed) * 1.02);
    });
  }
});

describe("a plan", () => {
  it("photographs all of a square-edged field, and all but slivers along slanted edges", () => {
    const slanted = [
      { name: "triangle", ring: [[-300, -200], [350, -150], [0, 380]] },
      { name: "skewed", ring: [[-400, -200], [200, -240], [420, 260], [-120, 220]] },
    ].map((c) => ({ ...c, ring: c.ring.map((p) => toLatLng(p as XY, [50.4, -104.1])) }));
    for (const c of [...python.cases, ...slanted]) {
      const p = planField(c.ring as LatLng[], 30) as Plan;
      // One pass photographs a strip a swath wide, reaching half a photo past each end.
      const seen = ([x, y]: XY) => p.lines.some(({ a, b }) => {
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const [ux, uy] = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
        const far = (x - a[0]) * ux + (y - a[1]) * uy;
        const off = Math.abs((x - a[0]) * uy - (y - a[1]) * ux);
        return off <= p.swath / 2 && far >= -p.along / 2 && far <= len + p.along / 2;
      });
      const inside = ([x, y]: XY) => p.field.reduce((odd, [x1, y1], i) => {
        const [x2, y2] = p.field[(i + 1) % p.field.length];
        return y1 > y !== y2 > y && x < ((x2 - x1) * (y - y1)) / (y2 - y1) + x1 ? !odd : odd;
      }, false);
      const reach = Math.max(...p.field.flat().map(Math.abs));
      let points = 0;
      let missed = 0;
      for (let x = -reach; x <= reach; x += 7) for (let y = -reach; y <= reach; y += 7) {
        if (!inside([x, y])) continue;
        points++;
        if (!seen([x, y])) missed++;
      }
      expect(points).toBeGreaterThan(100);
      expect(missed / points, `${c.name ?? "field"}: ${missed} of ${points} points missed`).toBeLessThan(slanted.some((x) => x.name === c.name) ? 0.005 : 0.0001);
    }
  });

  it("is a quarter section's worth of acres, batteries and photos", () => {
    expect(plan.areaHa * 2.47105).toBeGreaterThan(158);
    expect(plan.areaHa * 2.47105).toBeLessThan(162);
    // The design's own figure is about 20 ha on one battery.
    expect(plan.batteries).toBeGreaterThanOrEqual(Math.ceil(plan.areaHa / airframe.performance.ha_per_battery));
    expect(plan.batteries).toBeLessThanOrEqual(5);
    expect(plan.photos).toBeGreaterThan(900);
  });

  it("never asks one battery for more time than the design has", () => {
    for (let b = 0; b < plan.batteries; b++) {
      const mine = plan.lines.filter((_, i) => plan.battery[i] === b);
      expect(secondsFor(mine, plan.speed)).toBeLessThanOrEqual(airframe.performance.survey_min * 60);
    }
  });

  it("sees finer detail lower down, and takes longer", () => {
    const low = planField(quarter, 15) as Plan;
    expect(low.weedCm).toBeCloseTo(plan.weedCm / 2);
    expect(low.seconds).toBeGreaterThan(plan.seconds * 1.7);
  });

  it("refuses outlines it cannot plan", () => {
    expect(planField(quarter.slice(0, 2), 30)).toBe("few");
    expect(planField([quarter[0], quarter[2], quarter[1], quarter[3]], 30)).toBe("crossed");
    expect(planField([[50, -104], [50, -103.9], [50.1, -103.9]], 30)).toBe("large");
    expect(planField([[50, -104], [50, -103.9999], [50.0001, -103.9999]], 30)).toBe("small");
    expect(crossesItself(plan.field)).toBe(false);
  });

  it("starts at the first line, ends at the last, and never jumps", () => {
    const at = flightOf(plan);
    expect(at(-5).at).toEqual(plan.lines[0].a);
    expect(at(1e9).at).toEqual(plan.lines.at(-1)!.b);
    for (let s = 1; s < plan.seconds; s++) {
      const [p, q] = [at(s - 1).at, at(s).at];
      expect(Math.hypot(p[0] - q[0], p[1] - q[1])).toBeLessThanOrEqual(plan.speed + 0.01);
    }
  });
});

describe("sharing a plan", () => {
  it("puts the field in the link and reads it back", () => {
    const back = fromHash(`#${toHash(quarter, 40)}`)!;
    expect(back.height).toBe(40);
    back.ring.forEach((p, i) => {
      expect(p[0]).toBeCloseTo(quarter[i][0], 4);
      expect(p[1]).toBeCloseTo(quarter[i][1], 4);
    });
  });

  it("ignores links that are broken or not ours", () => {
    for (const bad of ["", "#", "#f=1,2;3,4", "#f=a,b;c,d;e,f", "#f=1,2;3;4,5", "#f=999,0;1,1;2,2", "#main"]) {
      expect(fromHash(bad), bad).toBeNull();
    }
    expect(fromHash("#f=50,-104;50,-103;51,-103&h=9000")!.height).toBe(30);
  });

  it("writes a drawing, with names made safe and no flight commands", () => {
    const kml = toKml(quarter, plan, { name: "A & <b>", field: "Field", line: "Line", note: "n" });
    expect(kml).toContain("A &amp; &lt;b&gt;");
    expect(kml.match(/<LineString>/g)).toHaveLength(plan.lines.length);
    expect(kml).not.toMatch(/waypoint|mission|takeoff/i);
  });
});

describe("prairie land descriptions", () => {
  // Towns and the section each sits in, from the Canadian Geographical Names Database.
  const TOWNS: [string, string, number, number][] = [
    ["Olds", "32-32-1-W5", 51.7919, -114.1075], ["Beiseker", "12-28-26-W4", 51.385, -113.5361],
    ["Two Hills", "32-54-12-W4", 53.7111, -111.7447], ["Vulcan", "5-17-24-W4", 50.4042, -113.2606],
    ["Falher", "4-78-21-W5", 55.7372, -117.2014], ["Vermilion", "32-50-6-W4", 53.3547, -110.8528],
    ["Lacombe", "30-40-26-W4", 52.4644, -113.7342], ["Taber", "5-10-16-W4", 49.7848, -112.151],
    ["Tisdale", "1-45-15-W2", 52.849, -104.0491],
  ];
  it.each(TOWNS)("%s is in %s", (_, land, lat, lng) => {
    const [x, y] = toLocal([lat, lng], readLand(land)!.centre);
    expect(Math.hypot(x, y)).toBeLessThan(1609);
  });

  it("puts the quarters on the right sides", () => {
    const at = (q: string) => readLand(`${q}-12-32-28-W4`)!.centre;
    expect(at("NW")[0]).toBeGreaterThan(at("SW")[0]);
    expect(at("NE")[1]).toBeGreaterThan(at("NW")[1]);
    const [x] = toLocal(at("NE"), at("NW"));
    expect(x).toBeGreaterThan(780);
    expect(x).toBeLessThan(840);
  });

  it("reads the ways people write it, and nothing else", () => {
    for (const ok of ["NW-12-32-28-W4", "nw 12 32 28 w4", "NW12-32-28 W4M", "NW 12-32-28 W4th", "12-32-28-W4"]) expect(readLand(ok), ok).not.toBeNull();
    for (const no of ["Regina", "NW-40-32-28-W4", "NW-12-200-28-W4", "12-32-28", "N-12-32-28-W4", "NW-12-32-28-W9", ""]) expect(readLand(no), no).toBeNull();
  });
});

describe("ground heights", () => {
  afterEach(() => void vi.unstubAllGlobals());

  /** A heights service that fails the first `bad` times it is asked. */
  function service(bad: number) {
    const ask = vi.fn(async () => {
      if (ask.mock.calls.length <= bad) return new Response("busy", { status: 503 });
      return Response.json(Array.from({ length: 3 }, () => ({ altitude: 900, vertex: true })));
    });
    vi.stubGlobal("fetch", ask);
    return ask;
  }

  it("are asked for once more when one answer fails, so one bad reply does not flatten the field", async () => {
    const ask = service(1);
    expect((await fetchHeights([51.6, -113.3], 400, undefined, 3)).z).toEqual(Array(9).fill(900));
    expect(ask).toHaveBeenCalledTimes(4);
  });

  it("give up when the service stays down", async () => {
    const ask = service(99);
    await expect(fetchHeights([51.6, -113.3], 400, undefined, 3)).rejects.toThrow("503");
    expect(ask.mock.calls.length).toBeLessThanOrEqual(6);
  });

  it("are asked for again when the service leaves one answer empty, a few rows at a time", async () => {
    let calls = 0, open = 0, most = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      most = Math.max(most, ++open);
      await new Promise((r) => setTimeout(r, 1));
      open--;
      const points = new URL(url).searchParams.get("path")!.split(",").length;
      return Response.json(calls++ === 4 ? [] : Array(points).fill({ altitude: 900, vertex: true }));
    }));
    const got = await heightsAround([50.1, -110.2], 400);
    expect(got.z).toEqual(Array(17 * 17).fill(900));
    expect([calls, most]).toEqual([18, 8]);
    expect(await heightsAround([50.1, -110.2], 400)).toBe(got);
    expect(calls).toBe(18); // remembered
  });

  it("become map tiles that say the same height at the same place", () => {
    const origin: LatLng = [51.6, -113.3];
    const h = { n: 3, half: 5000, z: [910, 925.5, 940, 900, 960, 930, 915, 905, 950] };
    const [z, x, y] = [12, 758, 1366];
    const tile = groundTile(h, origin, z, x, y);
    for (const [i, j] of [[0, 0], [130, 40], [77, 200], [255, 255]]) {
      const lng = ((x * 256 + i + 0.5) / (256 * 2 ** z)) * 360 - 180;
      const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y * 256 + j + 0.5)) / (256 * 2 ** z)))) * 180) / Math.PI;
      const [r, g, b, a] = tile.slice((j * 256 + i) * 4);
      expect(r * 256 + g + b / 256 - 32768).toBeCloseTo(heightAt(h, toLocal([lat, lng], origin)) - 900, 1);
      expect(a).toBe(255);
    }
  });

  it("lie under a picture brightened the same way in every browser", () => {
    const px = new Uint8ClampedArray([100, 100, 100, 255, 40, 80, 20, 255, 250, 250, 250, 0]);
    brighten(px);
    // The same as the CSS filter brightness(1.45) saturate(0.85); see-through stays see-through.
    expect([...px]).toEqual([145, 145, 145, 255, 64, 113, 39, 255, 255, 255, 255, 0]);
  });

  it("are read between the grid points", () => {
    const h = { n: 2, half: 100, z: [0, 10, 20, 30] };
    expect(heightAt(h, [0, 0])).toBeCloseTo(15, 1);
    expect(heightAt(h, [-100, -100])).toBeCloseTo(0, 1);
    expect(heightAt(h, [500, 500])).toBeCloseTo(30, 0);
  });

  it("survive the trip to metres and back", () => {
    const p = toLatLng(toLocal([51.6, -113.3], [51.61, -113.31]), [51.61, -113.31]);
    expect(p[0]).toBeCloseTo(51.6, 9);
    expect(p[1]).toBeCloseTo(-113.3, 9);
  });
});

describe("the outline on the map", () => {
  it("keeps its size when it is moved a long way north", () => {
    const ring = quarterAround([49.2, -104]);
    const moved = shiftRing(ring, ring[0], [58, -117]);
    const size = (r: LatLng[]) => areaHa(r.map((p) => toLocal(p, centreOf(r))));
    expect(moved[0][0]).toBeCloseTo(58, 9);
    expect(size(moved) / size(ring)).toBeCloseTo(1, 2);
  });

  it("joins the passes into one path for each battery, losing none", () => {
    const plan = planField(quarterAround([51.6, -113.3]), HEIGHT.normal) as Plan;
    const strips = stripsOf(plan);
    expect(strips.map((s) => s.battery)).toEqual(Array.from({ length: plan.batteries }, (_, i) => i));
    expect(strips.flatMap((s) => s.points)).toHaveLength(plan.lines.length * 2);
  });
});
