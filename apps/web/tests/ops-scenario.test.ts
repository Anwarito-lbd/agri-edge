/** The design's synthetic replay scenario: deterministic, bounded, and never wall-clock. */
import { describe, expect, it } from "vitest";

import { stripTimestamps } from "@/lib/map-layers";
import {
  clampT,
  detectionShowAt,
  fmtT,
  parseT,
  SCENARIO_EVENTS,
  SCENARIO_TOTAL,
  seriesAt,
  seriesText,
  surveyAt,
  tracePoints,
} from "@/lib/ops-scenario";
import { DEMO_FIELDS, demoGet } from "@/lib/ops-demo";

describe("synthetic time", () => {
  it("formats t+mm:ss and never looks like a clock time", () => {
    expect(fmtT(0)).toBe("t+00:00");
    expect(fmtT(560)).toBe("t+09:20");
    expect(fmtT(900)).toBe("t+15:00");
    expect(fmtT(75)).not.toMatch(/\d{4}-\d{2}-\d{2}|AM|PM|Z$/);
  });

  it("clamps and parses the ?t= preset", () => {
    expect(clampT(-5)).toBe(0);
    expect(clampT(5000)).toBe(SCENARIO_TOTAL);
    expect(clampT(Number.NaN)).toBe(0);
    expect(parseT("300")).toBe(300);
    expect(parseT("abc")).toBe(0);
    expect(parseT(null)).toBe(0);
    expect(parseT("")).toBe(0);
  });
});

describe("synthetic series", () => {
  it("flies the survey the aircraft is designed for", () => {
    expect(seriesAt("alt", 0)).toBe(0);
    expect(seriesAt("alt", 15)).toBe(30); // the designed survey height
    expect(seriesAt("spd", 0)).toBe(0);
    expect(seriesAt("spd", 15)).toBe(5); // the designed survey speed
    expect(seriesAt("bat", 0)).toBe(100);
    expect(seriesAt("bat", 900)).toBe(40); // 15 of 25.1 minutes
    expect(seriesAt("sat", 0)).toBe(14);
    expect(seriesText("alt", 15)).toBe("30.0");
    expect(seriesText("hdg", 0)).toMatch(/^\d+$/);
  });

  it("is deterministic, bounded and never negative", () => {
    for (let t = 0; t <= SCENARIO_TOTAL; t += 30) {
      expect(seriesAt("alt", t)).toBe(seriesAt("alt", t));
      expect(seriesAt("alt", t)).toBeGreaterThanOrEqual(0);
      expect(seriesAt("bat", t)).toBeLessThanOrEqual(100);
    }
    expect(tracePoints("alt")).toBe(tracePoints("alt"));
  });

  it("scripts only events inside the scenario, in order, using design keys", () => {
    const ats = SCENARIO_EVENTS.map((e) => e.at);
    expect([...ats].sort((a, b) => a - b)).toEqual(ats);
    expect(Math.max(...ats)).toBeLessThanOrEqual(SCENARIO_TOTAL);
    for (const e of SCENARIO_EVENTS) expect(e.key).toMatch(/^d\.k[0-9a-f]{8}$/);
  });
});

describe("simulated flight", () => {
  const field = DEMO_FIELDS[0].boundary!.coordinates[0].slice(0, -1).map(([lng, lat]) => [lat, lng] as [number, number]);
  const box = [Math.min(...field.map((p) => p[0])), Math.min(...field.map((p) => p[1])), Math.max(...field.map((p) => p[0])), Math.max(...field.map((p) => p[1]))];

  it("follows the planned passes and stays inside the field", () => {
    for (let t = 0; t <= SCENARIO_TOTAL; t += 5) {
      const { point: [lat, lng], upTo } = surveyAt(field, t)!;
      expect(lat).toBeGreaterThanOrEqual(box[0] - 1e-6);
      expect(lat).toBeLessThanOrEqual(box[2] + 1e-6);
      expect(lng).toBeGreaterThanOrEqual(box[1] - 1e-6);
      expect(lng).toBeLessThanOrEqual(box[3] + 1e-6);
      expect(upTo[upTo.length - 1]).toEqual([lat, lng]);
    }
  });

  it("starts at the first pass, waits for the climb, then moves on", () => {
    const start = surveyAt(field, 0)!;
    expect(start.point).toEqual(start.path[0]);
    expect(surveyAt(field, 15)!.point).toEqual(start.path[0]);
    expect(surveyAt(field, 600)!.upTo.length).toBeGreaterThan(surveyAt(field, 100)!.upTo.length);
  });

  it("agrees with the live screen: same heading, and passes that start when the log says", () => {
    for (const t of [60, 200, 400, 600, 700, 880]) {
      const off = Math.abs(surveyAt(field, t)!.heading - seriesAt("hdg", t)) % 360;
      expect(Math.min(off, 360 - off)).toBeLessThanOrEqual(3);
    }
    for (const at of [342, 669]) {
      expect(SCENARIO_EVENTS.some((e) => e.at === at)).toBe(true);
      expect(surveyAt(field, at + 3)!.upTo.length).toBe(surveyAt(field, at - 20)!.upTo.length + 2);
    }
  });

  it("has no answer for an outline that cannot be planned", () => {
    expect(surveyAt([[52, -106], [52, -106.01]], 0)).toBeNull();
  });

  it("reveals each demo weed as the aircraft passes it", () => {
    const weeds = (demoGet(["map", "detections"], new URLSearchParams()).body as { features: { geometry: { coordinates: number[] } }[] }).features;
    weeds.forEach((w, i) => {
      const [lat, lng] = surveyAt(field, detectionShowAt(i, weeds.length))!.point;
      expect(w.geometry.coordinates[0]).toBeCloseTo(lng, 5);
      expect(w.geometry.coordinates[1]).toBeCloseTo(lat, 5);
    });
  });

  it("reveals demo detections spread across the scenario", () => {
    const times = [0, 1, 2].map((i) => detectionShowAt(i, 3));
    expect(times).toEqual([150, 450, 750]);
  });
});

describe("demo timestamps", () => {
  it("are removed from map features so nothing looks live", () => {
    const fc = stripTimestamps({
      type: "FeatureCollection",
      features: [
        { type: "Feature", id: "d1", geometry: null, properties: { label: "x", ts: "2026-09-15T12:00:00Z", synthetic: true } },
      ],
    });
    expect(fc?.features[0].properties).toEqual({ label: "x", synthetic: true });
    expect(stripTimestamps(null)).toBeNull();
  });
});

describe("sensor state and alert severity helpers", () => {
  it("reads state from the device row only", async () => {
    const { deviceState } = await import("@/lib/ops-sensors");
    const base = { device_id: "x", device_type: "soil_probe", name: "x" };
    expect(deviceState({ ...base, last_seen: "t", battery_pct: 80 })).toBe("ok");
    expect(deviceState({ ...base, last_seen: "t", battery_pct: 18 })).toBe("warn");
    expect(deviceState({ ...base, last_seen: null, battery_pct: 80 })).toBe("critical");
    expect(deviceState({ ...base, last_seen: "t" })).toBe("ok");
  });

  it("maps API severities to badge classes", async () => {
    const { severityClass } = await import("@/lib/ops-severity");
    expect(severityClass("EMERGENCY")).toBe("critical");
    expect(severityClass("critical")).toBe("critical");
    expect(severityClass("WARNING")).toBe("warn");
    expect(severityClass("INFO")).toBe("ok");
    expect(severityClass(undefined)).toBe("neutral");
  });
});
