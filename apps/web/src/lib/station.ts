/**
 * The solar charging station, as the website shows it.
 *
 * Numbers come from station-spec.json, which `python mechanical/solar_station.py --json` writes; a
 * Python test fails when the two differ. The panels, the tilt and the distances are the design's.
 * The trailer, the boxes, the mat and the lamp have no drawing yet, so their sizes here are a sketch.
 */
import spec from "./station-spec.json";

export const station = spec;

export const STATION_PARTS = ["panels", "battery", "lamp", "mat", "cabinet"] as const;
export type StationPart = (typeof STATION_PARTS)[number];

/** Metres: [wide, high, deep], or [wide, along the slope] for one of the two panels. */
export const SIZE = {
  panel: [spec.panel_area_m2 / 2 / spec.panel_slope_m, spec.panel_slope_m],
  deck: [1.95, 0.06, 1.3],
  box: [0.62, 0.34, 0.5],
  cabinet: [0.6, 0.8, 0.5],
  matRadius: 0.65,
} as const;

const DECK_EDGE = -SIZE.deck[2] / 2;

/** Middle of each thing on the ground: [east, south]. The panels face south, away from the drone. */
export const AT = {
  trailer: [0, 0],
  mat: [0, DECK_EDGE - spec.trailer_gap_m - SIZE.matRadius - 0.05],
  cabinet: [2.7, -3.6],
} as const;
