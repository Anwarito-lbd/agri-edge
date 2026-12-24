/**
 * The aircraft, as the website shows it.
 *
 * Numbers come from airframe-spec.json, which `python mechanical/airframe_spec.py --json`
 * writes; a Python test fails when the two differ, so nothing here is typed in by hand.
 * Node names are the ones mechanical/handoff/scripts/export_airframe.py puts in the model.
 */
import spec from "./airframe-spec.json";
import type { Key } from "./i18n";

export const airframe = spec;
export const MODEL_URL = "/models/airframe.glb";

export const PART_IDS = [
  "camera", "compute", "battery", "rotors", "gnss", "avionics",
  "weather", "rangefinder", "mount", "gear", "frame",
] as const;
export type PartId = (typeof PART_IDS)[number];

/** Model nodes belonging to each part a visitor can pick. */
export const PART_NODES: Record<PartId, readonly string[]> = {
  camera: ["camera"],
  compute: ["compute", "enclosure"],
  battery: ["battery"],
  rotors: ["motors", "prop_1", "prop_2", "prop_3", "prop_4"],
  gnss: ["gnss"],
  avionics: ["avionics", "wiring"],
  weather: ["weather"],
  rangefinder: ["rangefinder"],
  mount: ["mount"],
  gear: ["gear"],
  frame: ["frame", "arms"],
};

/** How far each node travels when the model is pulled apart: metres, y up. */
export const EXPLODE: Record<string, readonly [number, number, number]> = {
  prop_1: [0, 0.2, 0], prop_2: [0, 0.2, 0], prop_3: [0, 0.2, 0], prop_4: [0, 0.2, 0],
  motors: [0, 0.09, 0],
  gnss: [0.05, 0.24, 0.05],
  weather: [-0.1, 0.2, 0],
  battery: [0, 0.17, 0],
  avionics: [0, 0.06, 0],
  mount: [0, -0.03, 0],
  compute: [0, -0.13, 0],
  rangefinder: [0.04, -0.2, 0],
  camera: [0, -0.2, 0],
  enclosure: [0, -0.29, 0],
};

/** When each node moves, as fractions of the whole opening: from the top of the aircraft down. */
export const OPENS: Record<string, readonly [number, number]> = {
  prop_1: [0, 0.4], prop_2: [0.03, 0.43], prop_3: [0.06, 0.46], prop_4: [0.09, 0.49],
  gnss: [0.12, 0.52], weather: [0.16, 0.56],
  battery: [0.22, 0.62],
  motors: [0.3, 0.66],
  avionics: [0.36, 0.72],
  enclosure: [0.44, 0.88],
  rangefinder: [0.5, 0.92], camera: [0.52, 0.94],
  compute: [0.58, 1],
  mount: [0.62, 1],
};
/** The aircraft rises this far while it opens, so the lowest part stays above the floor. */
export const OPEN_LIFT_M = 0.2;

export const ALL_NODES = [
  "frame", "arms", "motors", "prop_1", "prop_2", "prop_3", "prop_4", "wiring", "battery",
  "avionics", "gnss", "mount", "enclosure", "compute", "camera", "rangefinder", "gear", "weather",
] as const;

/** Wording for each design check, by the label the spec gives it. */
export const CHECK_KEYS: Record<string, Key> = {
  "Under 25 kg (Transport Canada small RPAS)": "hw.check.mass",
  "Thrust-to-weight at least 2.0": "hw.check.thrust",
  "Hover under 60% of available thrust": "hw.check.hover",
  "Propeller tip gap at least 10% of diameter": "hw.check.tips",
  "Landing gear outside the view pyramid": "hw.check.gear",
  "Enclosure opening outside the view pyramid": "hw.check.opening",
  "Isolator at least 3x below blade-pass": "hw.check.shake",
  "Exposure achievable at survey speed": "hw.check.blur",
};
