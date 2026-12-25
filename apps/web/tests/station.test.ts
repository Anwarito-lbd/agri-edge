import { describe, expect, it } from "vitest";

import { AT, SIZE, station } from "../src/lib/station";

const [mat, trailer, cabinet] = [AT.mat, AT.trailer, AT.cabinet];
const deckEdge = trailer[1] - SIZE.deck[2] / 2;

describe("the solar station model keeps the design's safety distances", () => {
  it("draws the panels at their real area", () => {
    const [wide, deep] = SIZE.panel;
    expect(2 * wide * deep).toBeCloseTo(station.panel_area_m2, 2);
  });
  it("puts the trailer 5 m or more from the landing mat", () => {
    expect(deckEdge - (mat[1] + SIZE.matRadius)).toBeGreaterThanOrEqual(station.trailer_gap_m);
  });
  it("keeps the charging cabinet clear of the mat and the trailer", () => {
    expect(Math.hypot(cabinet[0] - mat[0], cabinet[1] - mat[1])).toBeGreaterThan(SIZE.matRadius + 2);
    expect(deckEdge - cabinet[1]).toBeGreaterThan(2);
  });
  it("has a mat wider than the blades sweep, and boxes in the shade of the panels", () => {
    expect(SIZE.matRadius).toBeGreaterThan(station.swept_radius_m);
    expect(SIZE.box[0]).toBeLessThan(2 * SIZE.panel[0]);
    expect(SIZE.box[2]).toBeLessThan(SIZE.panel[1]);
  });
});
