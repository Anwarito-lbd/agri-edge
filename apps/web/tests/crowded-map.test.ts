/** A crowded map: one dot may stand for several weeds, and it must say so. */

import { describe, expect, it } from "vitest";

import { boxAround, describe as words, dotLook, isGrouped } from "@/lib/map-layers";
import type { Feature } from "@/lib/ops-types";

const dot = (properties: Record<string, unknown>): Feature => ({
  type: "Feature",
  geometry: { type: "Point", coordinates: [-106, 52] },
  properties: { source_layer: "detections", ...properties },
});

describe("a dot that stands for several weeds", () => {
  const group = dot({ count: 37, labels: { kochia: 30, wild_oat: 7 } });

  it("says how many of each, in the reader's language", () => {
    expect(words(group, (w) => w.toUpperCase())).toBe("30 × KOCHIA, 7 × WILD_OAT");
  });

  it("is bigger and stronger the more it holds, so the worst patches stand out", () => {
    const [one, some, most] = dotLook([dot({}), dot({ count: 40 }), dot({ count: 160 })]);
    expect(some.radius).toBeGreaterThan(one.radius);
    expect(most.radius).toBeGreaterThan(some.radius);
    expect(some.opacity).toBeGreaterThan(one.opacity);
    expect(most.opacity).toBeGreaterThan(some.opacity);
    expect(one.opacity).toBeGreaterThanOrEqual(0.35); // a lone weed is still seen
  });

  it("is judged against the densest dot in view, whatever the size of the farm", () => {
    const look = (counts: number[]) => dotLook(counts.map((count) => dot({ count })));
    expect(look([10, 40])).toEqual(look([1000, 4000]));
  });

  it("is noticed, and a single weed is not", () => {
    expect(isGrouped([dot({}), group])).toBe(true);
    expect(isGrouped([dot({ confidence: 0.8 })])).toBe(false);
    expect(isGrouped(undefined)).toBe(false);
  });
});

describe("the part of the map to ask for", () => {
  it("is a little larger than the view, so a short drag shows no gap", () => {
    expect(boxAround({ west: -106.1, south: 52, east: -106, north: 52.1 })).toBe("-106.12000,51.98000,-105.98000,52.12000");
  });

  it("stays on the globe when zoomed right out", () => {
    expect(boxAround({ west: -400, south: -89, east: 400, north: 89 })).toBe("-180.00000,-90.00000,180.00000,90.00000");
  });
});
