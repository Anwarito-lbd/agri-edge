/**
 * DEMO / SIMULATED sample data for the Ops Station.
 *
 * Served by /api/ops/* when no live ops API is configured or reachable (see
 * ops-mode.ts). Everything here is synthetic and says so: every payload
 * carries `demo: true, simulation: true, synthetic: true, banner: "SIMULATION"`
 * and every row carries `synthetic: true`.
 *
 * It is deterministic -- fixed timestamps, closed-form numbers, no Math.random
 * and no Date.now -- so a reload shows the same thing and tests can pin it.
 * It is a software prototype's sample data: it is not a farm, not telemetry,
 * not a measurement, and no accuracy or performance should be read into it.
 * Detections deliberately carry no confidence scores for that reason.
 */

import type {
  AlertRow,
  DeviceRow,
  FieldProfile,
  Feature,
  FeatureCollection,
  PrescriptionSummary,
  Recommendation,
  SoilRow,
  SprayReport,
  SprayStatus,
  WeatherObs,
} from "@/lib/ops-types";
import { detectionShowAt, surveyAt } from "@/lib/ops-scenario";
import { areaHa, centreOf, toLatLng, toLocal, type LatLng } from "@/lib/planner";

export const DEMO_TS = "2026-09-15T12:00:00Z";

const FLAGS = { demo: true, simulation: true, synthetic: true, banner: "SIMULATION" } as const;

/** Rough ellipse, `rx` by `ry` metres, as a closed [lon, lat] ring. Real patches are not square. */
function patch([lat, lon]: LatLng, rx: number, ry: number): number[][] {
  const ring = Array.from({ length: 24 }, (_, i) => {
    const a = (i / 24) * 2 * Math.PI;
    const r = 1 + 0.1 * Math.sin(3 * a + 1);
    return toLatLng([rx * r * Math.cos(a), ry * r * Math.sin(a)], [lat, lon]);
  });
  return closed(ring);
}
const closed = (ring: LatLng[]) => [...ring, ring[0]].map(([lat, lon]) => [round(lon, 6), round(lat, 6)]);

const round = (n: number, d = 1) => Math.round(n * 10 ** d) / 10 ** d;

// --- Fields ---------------------------------------------------------------
// Three outlines traced over the satellite picture of open prairie in Saskatchewan, so the
// map looks like farmland. Everything said about them is made up; they stand for no real farm.

const FIELD_SPECS = [
  { id: "demo-field-a", name: "Demo field A (canola)", crop: "canola", seeded: "2026-05-12", soil: "loam", irrigated: false, box: [52.3326, -106.0819, 52.3468, -106.0762], weak: [52.339, -106.0801], size: [115, 130] },
  { id: "demo-field-b", name: "Demo field B (spring wheat)", crop: "spring_wheat", seeded: "2026-05-06", soil: "silt_loam", irrigated: false, box: [52.3327, -106.088, 52.3396, -106.0821], weak: [52.3336, -106.0866], size: [70, 80] },
  { id: "demo-field-c", name: "Demo field C (potato)", crop: "potato", seeded: "2026-05-20", soil: "sandy_loam", irrigated: true, box: [52.3254, -106.0879, 52.3324, -106.0763], weak: [52.331, -106.0859], size: [120, 110] },
] as const;

type Spec = (typeof FIELD_SPECS)[number];

/** Corners as [lat, lng], from the box [south, west, north, east]. */
const ringOf = ({ box: [s, w, n, e] }: Spec): LatLng[] => [[s, w], [s, e], [n, e], [n, w]];

export const DEMO_FIELDS: FieldProfile[] = FIELD_SPECS.map((f) => ({
  field_id: f.id,
  name: f.name,
  crop: f.crop,
  seeded: f.seeded,
  soil: f.soil,
  lat: round(centreOf(ringOf(f))[0], 5),
  lon: round(centreOf(ringOf(f))[1], 5),
  irrigated: f.irrigated,
  boundary: { type: "Polygon", coordinates: [closed(ringOf(f))] },
}));

// --- Devices --------------------------------------------------------------

export const DEMO_DEVICES: DeviceRow[] = [
  { device_id: "WX-DEMO-01", device_type: "weather_station", name: "Demo weather station", zone_id: "demo-field-a", battery_pct: 87, signal_rssi: -71, last_seen: DEMO_TS, synthetic: true },
  { device_id: "SP-DEMO-01", device_type: "soil_probe", name: "Demo soil probe A", zone_id: "demo-field-a", battery_pct: 74, signal_rssi: -78, last_seen: DEMO_TS, synthetic: true },
  { device_id: "SP-DEMO-02", device_type: "soil_probe", name: "Demo soil probe B", zone_id: "demo-field-b", battery_pct: 91, signal_rssi: -69, last_seen: DEMO_TS, synthetic: true },
  { device_id: "SP-DEMO-03", device_type: "soil_probe", name: "Demo soil probe C", zone_id: "demo-field-c", battery_pct: 18, signal_rssi: -84, last_seen: DEMO_TS, synthetic: true },
];

const PROBE_POINT: Record<string, [number, number]> = {
  "WX-DEMO-01": [-106.0765, 52.3465],
  "SP-DEMO-01": [-106.0785, 52.3425],
  "SP-DEMO-02": [-106.085, 52.337],
  "SP-DEMO-03": [-106.0815, 52.329],
};

function health() {
  return DEMO_DEVICES.map((d) => ({
    device_id: d.device_id,
    ts: DEMO_TS,
    online: true,
    error_code: null,
    battery_pct: d.battery_pct,
    signal_rssi: d.signal_rssi,
    synthetic: true,
  }));
}

// --- Alerts ---------------------------------------------------------------

export const DEMO_ALERTS: AlertRow[] = [
  { alert_id: "A-DEMO-001", title: "Soil moisture trending low at 20 cm (sample)", message: "Sample alert from the simulated station.", severity: "WARNING", category: "soil_moisture", state: "OPEN", created_at: "2026-09-15T09:30:00Z", synthetic: true },
  { alert_id: "A-DEMO-002", title: "Wind picked up at the weather station (sample)", message: "Sample alert; already acknowledged.", severity: "INFO", category: "weather", state: "ACKNOWLEDGED", ack_by: "demo user", created_at: "2026-09-15T07:10:00Z", synthetic: true },
  { alert_id: "A-DEMO-003", title: "Probe C battery low (sample)", message: "Sample alert; escalated in the simulation.", severity: "CRITICAL", category: "device", state: "ESCALATED", created_at: "2026-09-14T22:45:00Z", synthetic: true },
];

// --- Weather --------------------------------------------------------------

function weatherObs(): WeatherObs[] {
  const out: WeatherObs[] = [];
  for (let h = 1; h <= 12; h++) {
    const ts = `2026-09-15T${String(h).padStart(2, "0")}:00:00Z`;
    out.push({
      obs_id: `obs-demo-${String(h).padStart(2, "0")}`,
      station_id: "WX-DEMO-01",
      ts,
      air_temp: { value_c: round(11 + 7 * Math.sin(((h - 3) / 12) * Math.PI), 1), kind: "MEASURED", origin: "SYNTHETIC" },
      rh_pct: Math.round(78 - 22 * Math.sin(((h - 3) / 12) * Math.PI)),
      wind_ms: round(2 + 1.5 * Math.abs(Math.sin(h / 3)), 1),
      precip_mm: 0,
      quality: "SAMPLE",
      synthetic: true,
    });
  }
  return out;
}

function derivedWeather() {
  const latest = weatherObs()[11];
  const t = latest.air_temp?.value_c ?? 15;
  const rh = latest.rh_pct ?? 60;
  // Magnus approximation for dewpoint; Tetens for saturation vapour pressure.
  const a = 17.62;
  const b = 243.12;
  const g = Math.log(rh / 100) + (a * t) / (b + t);
  const dew = (b * g) / (a - g);
  const es = 0.6108 * Math.exp((17.27 * t) / (t + 237.3));
  const vpd = es * (1 - rh / 100);
  return {
    ...FLAGS,
    dewpoint: { value_c: round(dew, 1), kind: "DERIVED", origin: "DERIVED" },
    vpd: { vpd_kpa: round(vpd, 3), origin: "DERIVED", algorithm_version: "demo-fixture-1" },
    origin: "DERIVED",
    algorithm_version: "demo-fixture-1",
    gdd_stub: { note: "stub, not computed in the demo", synthetic: true },
  };
}

// --- Soil / sensors -------------------------------------------------------

function soilRows(): SoilRow[] {
  const rows: SoilRow[] = [];
  const base: Record<string, number> = { "SP-DEMO-01": 24, "SP-DEMO-02": 31, "SP-DEMO-03": 19 };
  for (const dev of DEMO_DEVICES.filter((d) => d.device_type === "soil_probe")) {
    for (const [i, depth] of [10, 20, 40].entries()) {
      rows.push({
        obs_id: `soil-${dev.device_id}-${depth}`,
        probe_id: dev.device_id,
        zone_id: dev.zone_id ?? undefined,
        depth_cm: depth,
        moisture_pct: base[dev.device_id] + i * 3,
        soil_temp: { value_c: round(13.5 - i * 0.9, 1), kind: "MEASURED" },
        quality: "SAMPLE",
        ts: DEMO_TS,
        synthetic: true,
      });
    }
  }
  return rows;
}

// --- Map ------------------------------------------------------------------

function farmGeo(): FeatureCollection {
  const features: Feature[] = [];
  for (const f of DEMO_FIELDS) {
    features.push({
      type: "Feature",
      id: f.field_id,
      geometry: f.boundary as Feature["geometry"],
      properties: { layer: "field", name: f.name, synthetic: true },
    });
  }
  // One management zone inside field A.
  features.push({
    type: "Feature",
    id: "zone-demo-a1",
    geometry: { type: "Polygon", coordinates: [patch([52.334, -106.0778], 90, 110)] },
    properties: { layer: "zone", name: "Demo zone A1", synthetic: true },
  });
  for (const d of DEMO_DEVICES) {
    features.push({
      type: "Feature",
      id: d.device_id,
      geometry: { type: "Point", coordinates: PROBE_POINT[d.device_id] },
      properties: { layer: d.device_type, device_type: d.device_type, name: d.name, synthetic: true },
    });
  }
  return { type: "FeatureCollection", features };
}

/** Three weeds, each where the simulated aircraft is when the replay reveals it (lib/ops-scenario.ts). */
const WEEDS: { id: string; label: string; at: LatLng }[] = ["weed cluster (sample)", "weed cluster (sample)", "weed candidate (sample)"].map(
  (label, i, all) => ({ id: `det-demo-${i + 1}`, label, at: surveyAt(ringOf(FIELD_SPECS[0]), detectionShowAt(i, all.length))!.point }),
);

function detectionsGeo(): FeatureCollection {
  return {
    type: "FeatureCollection",
    features: WEEDS.map(({ id, label, at }) => ({
      type: "Feature" as const,
      id,
      geometry: { type: "Point" as const, coordinates: [round(at[1], 6), round(at[0], 6)] as [number, number] },
      properties: { label, ts: DEMO_TS, synthetic: true },
    })),
  };
}

/** Made-up places in a field: how far across and up it (0 to 1), and what the second flight found there. */
const SPRAY_PLACES: [number, number, SprayStatus][] = [
  [0.22, 0.12, "not_seen_again"], [0.55, 0.16, "not_seen_again"], [0.8, 0.22, "not_seen_again"],
  [0.35, 0.3, "still_there"], [0.44, 0.33, "still_there"], [0.4, 0.38, "still_there"],
  [0.72, 0.42, "not_seen_again"], [0.18, 0.5, "not_seen_again"], [0.6, 0.55, "not_seen_again"],
  [0.85, 0.6, "new"], [0.3, 0.68, "not_seen_again"], [0.66, 0.74, "not_seen_again"],
  [0.93, 0.9, "not_photographed"], [0.95, 0.95, "not_photographed"],
];

function sprayReport(fieldId: string): SprayReport {
  const { id, box: [s, w, n, e] } = FIELD_SPECS.find((f) => f.id === fieldId) ?? FIELD_SPECS[0];
  const counts = { still_there: 0, new: 0, unknown_before: 0, not_seen_again: 0, not_photographed: 0 };
  let stop = 0;
  const features = SPRAY_PLACES.map(([x, y, status], i) => {
    counts[status] += 1;
    return {
      type: "Feature" as const,
      id: `${id}-place-${i + 1}`,
      geometry: { type: "Point" as const, coordinates: [round(w + x * (e - w), 6), round(s + y * (n - s), 6)] as [number, number] },
      properties: {
        status,
        stop: status === "still_there" || status === "new" ? ++stop : null,
        label: "weed cluster (sample)",
        search_radius_m: 3,
        synthetic: true,
      },
    };
  });
  const flight = (day: string) => ({ from: `${day}T15:00:00Z`, to: `${day}T15:40:00Z`, photos: 640, height_m: 17 });
  return {
    type: "FeatureCollection", features, counts, warnings: [],
    sprayed: "2026-06-20T14:00:00Z", before: flight("2026-06-19"), after: flight("2026-07-04"),
  };
}

function satelliteGeo(fieldId: string): FeatureCollection {
  const { id, weak, size } = FIELD_SPECS.find((f) => f.id === fieldId) ?? FIELD_SPECS[0];
  const at: LatLng = [weak[0], weak[1]];
  const walk = patch(at, size[0] * 1.25, size[1] * 1.25);
  const ha = areaHa(walk.map(([lon, lat]) => toLocal([lat, lon], at)));
  return {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        id: `${id}-ndvi-1`,
        geometry: { type: "Polygon", coordinates: [patch(at, size[0], size[1])] },
        properties: { kind: "ndvi_decline", baseline: 0.72, latest: 0.58, residual: -0.09, synthetic: true },
      },
      {
        type: "Feature",
        id: `${id}-scout-1`,
        geometry: { type: "Polygon", coordinates: [walk] },
        properties: { kind: "scout_patch", area_ha: round(ha), synthetic: true },
      },
    ],
  };
}

/** Field A in cells of about 40 m; only those next to a weed are sprayed. */
const SPRAY_RATE = 1.5;
const CELLS = (() => {
  const [s, w, n, e] = FIELD_SPECS[0].box;
  const [cols, rows] = [10, 40];
  const [dLon, dLat] = [(e - w) / cols, (n - s) / rows];
  return Array.from({ length: cols * rows }, (_, i) => {
    const lat = s + Math.floor(i / cols) * dLat;
    const lon = w + (i % cols) * dLon;
    const ring: LatLng[] = [[lat, lon], [lat, lon + dLon], [lat + dLat, lon + dLon], [lat + dLat, lon]];
    const mid = centreOf(ring);
    return { ring, ha: areaHa(ring.map((p) => toLocal(p, mid))), on: WEEDS.some((x) => Math.hypot(...toLocal(x.at, mid)) < 40) };
  });
})();
const SPRAYED = CELLS.filter((c) => c.on);
const SPRAYED_HA = SPRAYED.reduce((sum, c) => sum + c.ha, 0);

function prescriptionGeo(): FeatureCollection {
  return {
    type: "FeatureCollection",
    features: CELLS.map((c, i) => ({
      type: "Feature" as const,
      id: `cell-${i}`,
      geometry: { type: "Polygon" as const, coordinates: [closed(c.ring)] },
      properties: { rate: c.on ? SPRAY_RATE : 0, unit: "L/ha", synthetic: true },
    })),
  };
}

// --- Prescriptions / recommendations --------------------------------------

const PRESCRIPTIONS: PrescriptionSummary[] = [
  {
    prescription_id: "rx-demo-001",
    field_id: "demo-field-a",
    product: "herbicide (sample)",
    unit: "L/ha",
    source: "detections",
    cells_on: SPRAYED.length,
    treated_ha: round(SPRAYED_HA),
    total_product: round(SPRAYED_HA * SPRAY_RATE),
    validated: true,
    issues: [],
    approved: false,
    approved_by: null,
    approved_at: null,
    notes: ["Sample prescription. Nothing is sent to any machine."],
  },
  {
    prescription_id: "rx-demo-002",
    field_id: "demo-field-b",
    product: "nitrogen (sample)",
    unit: "kg/ha",
    source: "satellite",
    cells_on: 0,
    treated_ha: 0,
    total_product: 0,
    validated: false,
    issues: ["No treatment zone has been validated locally (sample)."],
    approved: false,
    approved_by: null,
    approved_at: null,
    notes: ["Sample prescription that fails closed."],
  },
];

const RECOMMENDATIONS: Recommendation[] = [
  {
    field_id: "demo-field-c",
    kind: "irrigation",
    priority: 2,
    title: "Soil moisture is trending low (sample)",
    action: "Check the probe and the soil before the next irrigation window.",
    why: ["The simulated probe shows lower moisture at 20 cm than the other fields."],
    missing: ["No rainfall forecast in the demo", "No irrigation records"],
    confidence: "low",
    sources: ["made-up demo data"],
    data: { synthetic: true },
  },
  {
    field_id: "demo-field-b",
    kind: "scouting",
    priority: 2,
    title: "Walk the flagged patch (sample)",
    action: "Scout the highlighted patch on the map and record what you see.",
    why: ["A simulated satellite layer flags a declining patch."],
    missing: ["No ground truth", "No imagery of the patch from the aircraft"],
    confidence: "low",
    sources: ["made-up demo data"],
    data: { synthetic: true },
  },
  {
    field_id: "demo-field-a",
    kind: "spray",
    priority: 3,
    title: "Check the spot-spray map (sample)",
    action: "Have an agronomist check the marked squares before anything is approved.",
    why: ["The simulated flight marked three weeds in this field."],
    missing: ["No wind reading taken at the field"],
    confidence: "medium",
    sources: ["made-up demo data"],
    data: { synthetic: true },
  },
];

// --- Router ---------------------------------------------------------------

export type DemoReply = { status: number; body: unknown };

export function demoGet(segments: string[], search: URLSearchParams): DemoReply {
  const path = segments.join("/");
  const ok = (body: Record<string, unknown>): DemoReply => ({ status: 200, body: { ...FLAGS, ...body } });

  switch (path) {
    case "overview": {
      const soil = soilRows();
      return ok({
        device_count: DEMO_DEVICES.length,
        weather_count: weatherObs().length,
        soil_count: soil.length,
        open_alerts: DEMO_ALERTS.filter((a) => a.state !== "RESOLVED").length,
        map_layers_enabled: 3,
        tasks_open: 2,
        ts: DEMO_TS,
        retention: {},
      });
    }
    case "live":
      return ok({
        devices: DEMO_DEVICES,
        health: health(),
        open_alerts: DEMO_ALERTS.filter((a) => a.state !== "RESOLVED"),
        latest_weather: weatherObs()[11],
        ts: DEMO_TS,
      });
    case "weather":
      return ok({
        observations: weatherObs(),
        aggregates: [
          { agg_id: "agg-demo-1", period: "day", start_ts: "2026-09-14T06:00:00Z", station_id: "WX-DEMO-01", air_temp_min_c: 8.2, air_temp_max_c: 17.9, precip_sum_mm: 0, wind_max_ms: 6.1, synthetic: true },
          { agg_id: "agg-demo-2", period: "day", start_ts: "2026-09-13T06:00:00Z", station_id: "WX-DEMO-01", air_temp_min_c: 9.1, air_temp_max_c: 16.4, precip_sum_mm: 1.2, wind_max_ms: 7.4, synthetic: true },
        ],
        note: "Synthetic sample observations. Not a real station.",
      });
    case "weather/derived":
      return { status: 200, body: derivedWeather() };
    case "sensors": {
      const soil = soilRows();
      return ok({
        soil,
        readings: soil.map((s) => ({ device_id: s.probe_id, depth_cm: s.depth_cm, moisture_pct: s.moisture_pct, ts: s.ts, synthetic: true })),
        devices: DEMO_DEVICES,
      });
    }
    case "alerts":
      return ok({ alerts: DEMO_ALERTS });
    case "map/geojson":
      return { status: 200, body: { ...FLAGS, ...farmGeo() } };
    case "map/detections":
      return { status: 200, body: { ...FLAGS, ...detectionsGeo() } };
    case "patches/compare":
      return ok(sprayReport(search.get("field") ?? ""));
    case "map/layers":
      return ok({
        layers: [
          { asset_id: "layer-fields", name: "Fields", layer_kind: "field", enabled: true, synthetic: true },
          { asset_id: "layer-detections", name: "Detections", layer_kind: "detections", enabled: true, synthetic: true },
          { asset_id: "layer-satellite", name: "Satellite: declining patches", layer_kind: "satellite", enabled: true, synthetic: true },
        ],
        time_ranges: ["24h", "7d"],
      });
    case "fields":
      return ok({ fields: DEMO_FIELDS });
    case "satellite":
      return ok({ geojson: satelliteGeo(search.get("field") ?? "") });
    case "prescriptions":
      return ok({ prescriptions: PRESCRIPTIONS });
    case "recommendations":
      return ok({ recommendations: RECOMMENDATIONS });
    case "auth/me":
      return ok({ name: "demo", role: "viewer", kind: "demo", auth_enabled: false });
  }

  const rx = /^prescriptions\/([^/]+)$/.exec(path);
  if (rx) {
    const found = PRESCRIPTIONS.find((p) => p.prescription_id === rx[1]);
    if (found) return ok({ ...found, geojson: prescriptionGeo() });
  }
  if (/^prescriptions\/[^/]+\/export$/.test(path)) {
    return {
      status: 404,
      body: { ...FLAGS, error: "demo_no_export", message: "Demo mode has no downloadable prescription files." },
    };
  }
  return {
    status: 404,
    body: { ...FLAGS, error: "demo_no_such_route", message: `No sample data for /api/ops/${path} in demo mode.` },
  };
}

/** What a write gets in demo mode: refused, nothing is stored or sent anywhere. */
export function demoWriteRefusal(path: string): DemoReply {
  return {
    status: 405,
    body: {
      ...FLAGS,
      error: "demo_read_only",
      message: `Demo mode is read-only: POST /api/ops/${path} was not applied. Nothing is saved or sent.`,
    },
  };
}
