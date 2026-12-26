/**
 * Where the aircraft would fly over a field, and what that costs in time, batteries and photos.
 *
 * The line maths is a port of src/agri_edge/geo/coverage.py; tests/planner.test.ts holds it to the
 * Python original's answers. The aircraft figures come from airframe-spec.json.
 *
 * This draws a plan. Nothing here reaches an aircraft.
 */
import { airframe } from "./airframe";

export type LatLng = [number, number];
export type XY = [number, number];
export type Line = { a: XY; b: XY };

const EARTH_R = 6_378_137;
const RAD = Math.PI / 180;
/** Slowing down, turning and speeding up again. The Python planner's placeholder, not a measurement. */
const TURN_S = 4;
/** Pixels a weed must span before the detector has a fair chance (docs/EDGE_PIPELINE.md). */
export const PIXELS_NEEDED = 20;
/** `after` is for grown plants left standing: over 50 m, where a review of 17 studies saw no sign of disturbing nesting birds. */
export const HEIGHT = { min: 15, max: 60, normal: airframe.survey.agl_m, after: 55 };
/** One section, 640 acres. Beyond it a small aircraft is the wrong tool, and out of its pilot's sight. */
export const MAX_HA = 262;
export const HA_TO_ACRES = 2.47105;

export function centreOf(ring: LatLng[]): LatLng {
  const n = ring.length;
  return [ring.reduce((s, p) => s + p[0], 0) / n, ring.reduce((s, p) => s + p[1], 0) / n];
}

/** Degrees to metres east and north of `origin`. Never do arithmetic on the degrees themselves. */
export function toLocal([lat, lng]: LatLng, [lat0, lng0]: LatLng): XY {
  return [(lng - lng0) * RAD * EARTH_R * Math.cos(lat0 * RAD), (lat - lat0) * RAD * EARTH_R];
}

export function toLatLng([x, y]: XY, [lat0, lng0]: LatLng): LatLng {
  return [lat0 + y / EARTH_R / RAD, lng0 + x / (EARTH_R * Math.cos(lat0 * RAD)) / RAD];
}

/** The outline moved so that the place `from` lands on `to`, keeping its size in metres. */
export function shiftRing(ring: LatLng[], from: LatLng, to: LatLng): LatLng[] {
  return ring.map((p) => toLatLng(toLocal(p, from), to));
}

export function areaHa(poly: XY[]): number {
  let twice = 0;
  poly.forEach(([x, y], i) => {
    const [x2, y2] = poly[(i + 1) % poly.length];
    twice += x * y2 - x2 * y;
  });
  return Math.abs(twice) / 2 / 10_000;
}

const cross = (o: XY, a: XY, b: XY) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

/** True when two sides of the outline cross, as in a figure of eight. */
export function crossesItself(poly: XY[]): boolean {
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue; // neighbours, round the end
      const [a, b, c, d] = [poly[i], poly[i + 1], poly[j], poly[(j + 1) % n]];
      if (cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0) return true;
    }
  }
  return false;
}

const rotate = ([x, y]: XY, deg: number): XY => {
  const c = Math.cos(deg * RAD);
  const s = Math.sin(deg * RAD);
  return [x * c - y * s, x * s + y * c];
};
const dist = (a: XY, b: XY) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Parallel lines over a field. `heading` runs counter-clockwise from east, in degrees. */
export function planLines(poly: XY[], swath: number, overlap: number, heading: number): Line[] {
  const spacing = swath * (1 - overlap);
  const rot = poly.map((p) => rotate(p, -heading));
  const ys = rot.map((p) => p[1]);
  const low = Math.min(...ys);
  const span = Math.max(...ys) - low;
  const n = Math.max(1, Math.ceil(span / spacing));
  // Exact spacing, centred: the half gap left at each edge is covered by the photo's own width.
  const first = low + (span - (n - 1) * spacing) / 2;
  const lines: Line[] = [];
  for (let i = 0; i < n; i++) {
    const y = first + i * spacing;
    const xs: number[] = [];
    rot.forEach(([x1, y1], k) => {
      const [x2, y2] = rot[(k + 1) % rot.length];
      if (y1 > y !== y2 > y) xs.push(((x2 - x1) * (y - y1)) / (y2 - y1) + x1);
    });
    xs.sort((a, b) => a - b);
    let runs: [number, number][] = [];
    // A notch or a slough splits one line into several runs.
    for (let k = 0; k + 1 < xs.length; k += 2) if (xs[k + 1] > xs[k]) runs.push([xs[k], xs[k + 1]]);
    if (i % 2) runs = runs.reverse().map(([a, b]) => [b, a]);
    for (const [a, b] of runs) lines.push({ a: rotate([a, y], heading), b: rotate([b, y], heading) });
  }
  return lines;
}

export function distanceOf(lines: Line[]): number {
  return lines.reduce((s, l, i) => s + dist(l.a, l.b) + (i ? dist(lines[i - 1].b, l.a) : 0), 0);
}

export function secondsFor(lines: Line[], speed: number): number {
  return distanceOf(lines) / speed + Math.max(0, lines.length - 1) * TURN_S;
}

/** Battery energy for a flight, in watt-hours. Charging loses some more. */
export const wattHours = (seconds: number) => (seconds / 3600) * airframe.performance.cruise_power_w;

/** Width of one camera pixel on the ground, in cm. */
export const pixelAt = (height: number) => (airframe.performance.gsd_cm_px * height) / airframe.survey.agl_m;

export type Plan = {
  origin: LatLng;
  field: XY[];
  lines: Line[];
  /** Battery number, from 0, that each line is flown on. */
  battery: number[];
  height: number;
  speed: number;
  swath: number;
  /** Ground covered by one photo along the line. */
  along: number;
  areaHa: number;
  seconds: number;
  batteries: number;
  photos: number;
  /** Ground size of one camera pixel, and the smallest weed worth looking for, in cm. */
  pixelCm: number;
  weedCm: number;
};
export type Problem = "few" | "crossed" | "large" | "small";

export function planField(ring: LatLng[], height: number): Plan | Problem {
  if (ring.length < 3) return "few";
  const origin = centreOf(ring);
  const field = ring.map((p) => toLocal(p, origin));
  if (crossesItself(field)) return "crossed";
  const ha = areaHa(field);
  if (ha > MAX_HA) return "large";
  if (ha < 0.1) return "small";

  const scale = height / airframe.survey.agl_m;
  const { speed_ms: speed, overlap } = airframe.survey;
  const swath = airframe.performance.swath_m * scale;
  const along = airframe.footprint_m[1] * scale;

  // Fly along one of the field's own sides: whichever takes least time.
  let lines: Line[] = [];
  field.forEach((p, i) => {
    const q = field[(i + 1) % field.length];
    const tried = planLines(field, swath, overlap, Math.atan2(q[1] - p[1], q[0] - p[0]) / RAD);
    if (tried.length && (!lines.length || secondsFor(tried, speed) < secondsFor(lines, speed) - 0.5)) lines = tried;
  });

  const full = airframe.performance.survey_min * 60;
  let used = 0;
  let n = 0;
  const battery = lines.map((l, i) => {
    const s = dist(l.a, l.b) / speed + (i ? dist(lines[i - 1].b, l.a) / speed + TURN_S : 0);
    if (used && used + s > full) {
      n++;
      used = 0;
    }
    used += s;
    return n;
  });

  const pixelCm = pixelAt(height);
  return {
    origin, field, lines, battery, height, speed, swath, along,
    areaHa: ha,
    seconds: secondsFor(lines, speed),
    batteries: n + 1,
    photos: lines.reduce((s, l) => s + Math.ceil(dist(l.a, l.b) / (along * (1 - overlap))) + 1, 0),
    pixelCm,
    weedCm: pixelCm * PIXELS_NEEDED,
  };
}

export type Moment = { at: XY; heading: number; line: number; done: number; turning: boolean };

/** Where the aircraft is, by seconds into the flight. */
export function flightOf(plan: Plan): (seconds: number) => Moment {
  type Leg = { from: number; to: number; a: XY; b: XY; line: number; turning: boolean };
  const legs: Leg[] = [];
  let t = 0;
  const add = (a: XY, b: XY, s: number, line: number, turning: boolean) => {
    legs.push({ from: t, to: t + s, a, b, line, turning });
    t += s;
  };
  plan.lines.forEach((l, i) => {
    if (i) {
      const last = plan.lines[i - 1].b;
      add(last, l.a, dist(last, l.a) / plan.speed + TURN_S, i, true);
    }
    add(l.a, l.b, dist(l.a, l.b) / plan.speed, i, false);
  });
  return (seconds) => {
    const s = Math.max(0, Math.min(t, seconds));
    const leg = legs.find((l) => s <= l.to) ?? legs[legs.length - 1];
    const k = leg.to > leg.from ? (s - leg.from) / (leg.to - leg.from) : 0;
    return {
      at: [leg.a[0] + (leg.b[0] - leg.a[0]) * k, leg.a[1] + (leg.b[1] - leg.a[1]) * k],
      heading: Math.atan2(leg.b[1] - leg.a[1], leg.b[0] - leg.a[0]),
      line: leg.line,
      done: leg.turning ? 0 : k,
      turning: leg.turning,
    };
  };
}

/** A square quarter section, half a mile on a side, around a point. */
export function quarterAround(centre: LatLng): LatLng[] {
  const h = 402;
  return ([[-h, -h], [h, -h], [h, h], [-h, h]] as XY[]).map((p) => toLatLng(p, centre));
}

const f5 = (n: number) => String(Math.round(n * 1e5) / 1e5);

/** The field in a link. It goes after the #, which browsers do not send to the server. */
export function toHash(ring: LatLng[], height: number): string {
  return `f=${ring.map(([a, b]) => `${f5(a)},${f5(b)}`).join(";")}&h=${height}`;
}

export function fromHash(hash: string): { ring: LatLng[]; height: number } | null {
  const q = new URLSearchParams(hash.replace(/^#/, ""));
  const ring = (q.get("f") ?? "").split(";").map((p) => p.split(",").map(Number));
  const good = (p: number[]) => p.length === 2 && p.every(Number.isFinite) && Math.abs(p[0]) < 85 && Math.abs(p[1]) <= 180;
  if (ring.length < 3 || ring.length > 100 || !ring.every(good)) return null;
  const h = Number(q.get("h"));
  return { ring: ring as LatLng[], height: h >= HEIGHT.min && h <= HEIGHT.max ? Math.round(h) : HEIGHT.normal };
}

/** The outline and the lines for Google Earth or a farm map. A drawing: it holds no flight commands. */
export function toKml(ring: LatLng[], plan: Plan, words: { name: string; field: string; line: string; note: string }): string {
  const safe = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const c = ([lat, lng]: LatLng) => `${lng.toFixed(6)},${lat.toFixed(6)}`;
  const lines = plan.lines.map((l, i) =>
    `<Placemark><name>${safe(words.line)} ${i + 1}</name><styleUrl>#line</styleUrl><LineString><tessellate>1</tessellate><coordinates>${c(toLatLng(l.a, plan.origin))} ${c(toLatLng(l.b, plan.origin))}</coordinates></LineString></Placemark>`);
  return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${safe(words.name)}</name><description>${safe(words.note)}</description>
<Style id="field"><LineStyle><color>ffffffff</color><width>3</width></LineStyle><PolyStyle><fill>0</fill></PolyStyle></Style>
<Style id="line"><LineStyle><color>ff00c4f5</color><width>2</width></LineStyle></Style>
<Placemark><name>${safe(words.field)}</name><styleUrl>#field</styleUrl><Polygon><outerBoundaryIs><LinearRing><coordinates>${[...ring, ring[0]].map(c).join(" ")}</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>
${lines.join("\n")}
</Document></kml>
`;
}

/** The passes joined up, one path for each battery. */
export function stripsOf(plan: Plan): { points: LatLng[]; battery: number }[] {
  const out: { points: LatLng[]; battery: number }[] = [];
  plan.lines.forEach((l, i) => {
    const battery = plan.battery[i];
    if (out.at(-1)?.battery !== battery) out.push({ points: [], battery });
    out.at(-1)!.points.push(toLatLng(l.a, plan.origin), toLatLng(l.b, plan.origin));
  });
  return out;
}
