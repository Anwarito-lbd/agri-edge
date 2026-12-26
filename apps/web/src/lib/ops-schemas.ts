import * as v from "valibot";

/**
 * What a station's answer must look like before a page may show it.
 *
 * A page that trusts any answer can mislead: a weed at a text coordinate is a weed that is never drawn, and
 * the text "false" counts as an approved prescription. So an answer is refused whole when something in it
 * cannot be read, and the page says so. Leaving out the bad row instead would hide a weed without a word.
 *
 * Only what the pages rely on is checked. A station may always send more, so a newer one still works. The
 * station's side is held to the same shapes by tests/test_ops_web_contract.py.
 */

const text = v.string();
const maybeText = v.nullish(v.string());
const number = v.pipe(v.number(), v.finite());
const maybeNumber = v.nullish(number);
const list = <T extends v.GenericSchema>(item: T) => v.array(item);

const position = v.pipe(
  v.array(number),
  v.minLength(2),
  v.check(([lon, lat]) => Math.abs(lon) <= 180 && Math.abs(lat) <= 90, "not a place on Earth"),
);
const ring = v.pipe(v.array(position), v.minLength(4));
const polygon = v.looseObject({ type: v.literal("Polygon"), coordinates: v.pipe(v.array(ring), v.minLength(1)) });
const geometry = v.variant("type", [
  v.looseObject({ type: v.literal("Point"), coordinates: position }),
  polygon,
  v.looseObject({ type: v.literal("MultiPolygon"), coordinates: v.array(v.array(ring)) }),
]);

const collection = <T extends v.GenericSchema>(properties: T) =>
  v.looseObject({
    type: v.literal("FeatureCollection"),
    features: list(v.looseObject({ type: v.literal("Feature"), geometry: v.nullable(geometry), properties })),
    total: maybeNumber,
  });
const anyMap = collection(v.nullish(v.looseObject({})));

const weeds = collection(
  v.looseObject({
    label: maybeText,
    confidence: maybeNumber,
    count: v.nullish(v.pipe(v.number(), v.integer(), v.minValue(1))),
    labels: v.nullish(v.record(text, number)),
  }),
);

const device = v.looseObject({ device_id: text, device_type: maybeText, battery_pct: maybeNumber, last_seen: maybeText });
const alert = v.looseObject({ alert_id: text, title: maybeText, message: maybeText, severity: maybeText, state: maybeText });

const prescription = {
  prescription_id: text,
  field_id: text,
  product: text,
  unit: text,
  cells_on: number,
  treated_ha: number,
  total_product: number,
  validated: v.boolean(),
  approved: v.boolean(),
  approved_by: maybeText,
  issues: list(text),
  notes: list(text),
};

const field = v.looseObject({ field_id: text, name: text, crop: text, seeded: text, soil: text, lat: number, lon: number, boundary: v.nullish(polygon) });

const status = v.picklist(["still_there", "not_seen_again", "not_photographed", "new", "unknown_before"]);
const flight = v.nullable(v.looseObject({ from: text, to: text, photos: number, height_m: v.nullable(number) }));

/**
 * By path under /api/ops/, without its query. `*` is one part of the path. A save answers with the one thing
 * saved, so where the same path also lists them, the save has its own entry.
 */
const ANSWERS: Record<string, v.GenericSchema> = {
  live: v.looseObject({ devices: list(device), health: list(v.looseObject({ device_id: text, online: v.nullish(v.boolean()), error_code: maybeText })), open_alerts: v.nullish(list(alert)) }),
  weather: v.looseObject({
    observations: list(v.looseObject({ station_id: text, ts: text, wind_ms: maybeNumber, rh_pct: maybeNumber })),
    aggregates: list(
      v.looseObject({
        station_id: text, period: text, start_ts: text,
        air_temp_min_c: maybeNumber, air_temp_max_c: maybeNumber, precip_sum_mm: maybeNumber, wind_max_ms: maybeNumber,
      }),
    ),
  }),
  sensors: v.looseObject({
    devices: list(device),
    soil: list(
      v.looseObject({
        probe_id: text,
        depth_cm: number,
        moisture_pct: maybeNumber,
        soil_temp: v.nullish(v.looseObject({ value_c: number })),
      }),
    ),
  }),
  alerts: v.looseObject({ alerts: list(alert) }),
  "map/geojson": anyMap,
  "map/detections": weeds,
  satellite: v.looseObject({ geojson: v.nullish(anyMap) }),
  fields: v.looseObject({ fields: list(field) }),
  "POST fields": v.looseObject({ field }),
  recommendations: v.looseObject({
    recommendations: list(
      v.looseObject({
        field_id: text,
        kind: text,
        priority: v.picklist([1, 2, 3]),
        title: text,
        action: text,
        why: list(text),
        missing: list(text),
        confidence: text,
        sources: list(text),
      }),
    ),
  }),
  prescriptions: v.looseObject({ prescriptions: list(v.looseObject(prescription)) }),
  "POST prescriptions": v.looseObject(prescription),
  "prescriptions/*": v.looseObject({ ...prescription, geojson: v.nullish(anyMap) }),
  "prescriptions/*/approve": v.looseObject({ approved: v.boolean(), issues: list(text) }),
  "patches/compare": v.looseObject({
    ...collection(v.looseObject({ status, label: maybeText, stop: maybeNumber })).entries,
    before: flight,
    after: flight,
    warnings: list(text),
    counts: v.object({ still_there: number, not_seen_again: number, not_photographed: number, new: number, unknown_before: number }),
  }),
};

function answerFor(path: string, method: "GET" | "POST"): v.GenericSchema | undefined {
  const where = path.split("?")[0];
  if (method === "POST" && ANSWERS[`POST ${where}`]) return ANSWERS[`POST ${where}`];
  const parts = where.split("/");
  const key = Object.keys(ANSWERS).find((k) => {
    const want = k.split("/");
    return want.length === parts.length && want.every((w, i) => w === "*" || w === parts[i]);
  });
  return key === undefined ? undefined : ANSWERS[key];
}

/** Where the station's answer to `path` stops making sense, or null when the page can show it. */
export function unreadable(path: string, answer: unknown, method: "GET" | "POST" = "GET"): string | null {
  const schema = answerFor(path, method);
  if (!schema) return null;
  const read = v.safeParse(schema, answer, { abortEarly: true });
  return read.success ? null : `${v.getDotPath(read.issues[0]) ?? "answer"}: ${read.issues[0].message}`;
}
