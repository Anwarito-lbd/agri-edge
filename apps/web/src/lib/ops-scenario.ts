/**
 * The design's synthetic replay scenario, ported from the design's js/ops.js.
 *
 * ALL OF THIS IS SIMULATED. It is a deterministic function of "synthetic seconds" (t+00:00 .. t+15:00),
 * with no randomness, no clock and no network. It exists only to drive the demo scrubber on /ops/map and
 * /ops/live. It is never shown when a live Ops API is answering: there is no aircraft telemetry endpoint,
 * and nothing here is a measurement. Times are "t+mm:ss", never wall-clock.
 */

import { airframe } from "@/lib/airframe";
import { flightOf, HEIGHT, planField, toLatLng, type LatLng, type XY } from "@/lib/planner";

/** Length of the synthetic scenario in synthetic seconds (15 minutes). */
export const SCENARIO_TOTAL = 900;
/** Synthetic seconds advanced per 100 ms tick while playing (the design's pace). */
export const SCENARIO_STEP = 6;

export function clampT(t: number): number {
  if (!Number.isFinite(t)) return 0;
  return Math.max(0, Math.min(SCENARIO_TOTAL, Math.round(t)));
}

/** "t+mm:ss" */
export function fmtT(t: number): string {
  const s = Math.round(t);
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `t+${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
}

/** ?t=300 preset, same as the design. Anything unusable is 0. */
export function parseT(raw: string | null | undefined): number {
  if (raw == null || raw.trim() === "") return 0;
  return clampT(Number(raw));
}

export type SeriesKey = "alt" | "spd" | "hdg" | "bat" | "sat";

const AGL = airframe.survey.agl_m;
/** Seconds the simulated aircraft spends climbing before the first pass. */
const CLIMB_S = 15;
/** One pass of demo field A and the turn after it. tests/ops-scenario.test.ts holds these to the planned flight. */
const PASS_S = 327;

const SERIES: Record<SeriesKey, (t: number) => number> = {
  // The designed survey: airframe-spec.json gives its height, speed and time on one battery.
  alt: (t) => (t < CLIMB_S ? (AGL * t) / CLIMB_S : AGL + 0.4 * Math.sin((t - CLIMB_S) / 45)),
  spd: (t) => (t < CLIMB_S ? 0 : airframe.survey.speed_ms + 0.2 * Math.sin((t - CLIMB_S) / 30)),
  hdg: (t) => {
    const pass = Math.floor(Math.max(0, t - CLIMB_S) / PASS_S);
    return Math.round((pass % 2 ? 180 : 360) + 2 * Math.sin(t / 9)) % 360;
  },
  bat: (t) => Math.round(100 - (100 * t) / (airframe.performance.endurance_min * 60)),
  sat: (t) => 14 + Math.round(Math.sin(t / 120)),
};

export function seriesAt(key: SeriesKey, t: number): number {
  return SERIES[key](clampT(t));
}

/** Display string of a series value (alt and speed to one decimal, the rest whole). */
export function seriesText(key: SeriesKey, t: number): string {
  const v = seriesAt(key, t);
  return key === "alt" || key === "spd" ? v.toFixed(1) : String(v);
}

/** Polyline points of the synthetic trace (design: 640 px wide, 14 px apart) for one series, scaled to a y-range. */
export function tracePoints(key: "alt" | "spd", x0 = 20, width = 640, step = 14): string {
  const out: string[] = [];
  for (let x = 0; x <= width; x += step) {
    const t = (x / width) * SCENARIO_TOTAL;
    const v = seriesAt(key, t);
    // alt 0..40 m plotted on y 190..30; speed 0..8 m/s plotted on y 190..30.
    const max = key === "alt" ? 40 : 8;
    const y = 190 - (v / max) * 160;
    out.push(`${(x0 + x).toFixed(1)},${y.toFixed(1)}`);
  }
  return out.join(" ");
}

export type ScenarioEvent = {
  /** Synthetic second the event happens at. */
  at: number;
  /** Design i18n key for the event text. */
  key: string;
  level: "ok" | "warn" | "critical";
};

/** Scripted event log (live screen); the passes start when the planned flight starts them. Keys are design keys, "d.k…". */
export const SCENARIO_EVENTS: readonly ScenarioEvent[] = [
  { at: 0, key: "d.k7e3c3499", level: "ok" },
  { at: 15, key: "d.k743db1ec", level: "ok" },
  { at: 342, key: "d.kcfb0d39c", level: "ok" },
  { at: 560, key: "d.kae57df91", level: "warn" },
  { at: 669, key: "d.k78f3e374", level: "ok" },
  { at: 720, key: "d.k9b5b3e4e", level: "critical" },
];

export type Survey = { path: LatLng[]; upTo: LatLng[]; point: LatLng; heading: number };

/**
 * The simulated aircraft `t` seconds in, on the passes the field planner draws for this outline: the whole
 * path, the part flown, the position and the compass heading. Null when the outline cannot be planned.
 */
export function surveyAt(ring: LatLng[], t: number): Survey | null {
  const plan = planField(ring, HEIGHT.normal);
  if (typeof plan === "string") return null;
  const place = (p: XY) => toLatLng(p, plan.origin);
  const now = flightOf(plan)(t - CLIMB_S);
  const point = place(now.at);
  const flown = plan.lines.slice(0, now.line).flatMap((l) => [place(l.a), place(l.b)]);
  if (!now.turning) flown.push(place(plan.lines[now.line].a));
  return {
    path: plan.lines.flatMap((l) => [place(l.a), place(l.b)]),
    upTo: [...flown, point],
    point,
    heading: (Math.round(90 - (now.heading * 180) / Math.PI) + 360) % 360,
  };
}

/** The n-th of `count` demo detections becomes visible this many synthetic seconds in (evenly spread). */
export function detectionShowAt(index: number, count: number): number {
  return Math.round(((index + 0.5) / count) * SCENARIO_TOTAL);
}
