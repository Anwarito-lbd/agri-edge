/**
 * Answers recorded from the real station code (tests/test_ops_web_contract.py keeps them current), the demo
 * data, and answers that would mislead if a page showed them.
 */

import { afterEach, describe, expect, it, vi } from "vitest";

import { stationWord } from "@/lib/station-words";
import { opsGet, opsPost, UNREADABLE } from "@/lib/ops-api";
import { demoGet } from "@/lib/ops-demo";
import { unreadable } from "@/lib/ops-schemas";
import { healthWord } from "@/lib/ops-sensors";
import type { HealthRow } from "@/lib/ops-types";
import station from "./fixtures/station-answers.json";

type Json = Record<string, unknown>;
const recorded = station as unknown as Record<string, Json>;
const copy = (path: string) => structuredClone(recorded[path]) as never;

describe("answers a page can show", () => {
  it.each(Object.keys(station))("reads the station's own answer to %s", (path) => {
    expect(unreadable(path, recorded[path])).toBeNull();
  });

  it.each(Object.keys(station).filter((p) => !p.endsWith("/approve")))("reads the demo answer to %s", (path) => {
    const [where, query] = path.replace("/one", "/rx-demo-001").split("?");
    const demo = demoGet(where.split("/"), new URLSearchParams(query));
    expect(demo.status).toBe(200);
    expect(unreadable(where, demo.body)).toBeNull();
  });

  it("has real rows to check, not empty lists", () => {
    const list = (path: string, key: string) => (recorded[path][key] as unknown[]).length;
    expect(list("map/detections", "features")).toBeGreaterThan(0);
    expect(list("prescriptions", "prescriptions")).toBeGreaterThan(0);
    expect(list("recommendations", "recommendations")).toBeGreaterThan(0);
    expect(list("fields", "fields")).toBeGreaterThan(0);
    expect(list("sensors", "soil")).toBeGreaterThan(0);
  });

  it("lets a newer station send more than this site knows", () => {
    expect(unreadable("alerts", { alerts: [{ alert_id: "a", colour: "blue" }], extra: 1 })).toBeNull();
    expect(unreadable("something/new", { any: "thing" })).toBeNull();
  });
});

describe("answers that would mislead", () => {
  const broken: [string, string, (a: never) => void][] = [
    ["a prescription approved in words", "prescriptions", (a: { prescriptions: Json[] }) => { a.prescriptions[0].approved = "false"; }],
    ["an approval in words", "prescriptions/one/approve", (a: Json) => { a.approved = "no"; }],
    ["a weed at a text coordinate", "map/detections", (a: { features: { geometry: Json }[] }) => { a.features[0].geometry.coordinates = ["-105.9", "52.0"]; }],
    ["a weed off the Earth", "map/detections", (a: { features: { geometry: Json }[] }) => { a.features[0].geometry.coordinates = [52, 1059]; }],
    ["no list of weeds at all", "map/detections", (a: Json) => { delete a.features; }],
    ["advice of an unknown urgency", "recommendations", (a: { recommendations: Json[] }) => { a.recommendations[0].priority = 0; }],
    ["a spray check with a count missing", "patches/compare", (a: { counts: Json }) => { delete a.counts.still_there; }],
  ].map((x) => x as [string, string, (a: never) => void]);

  it.each(broken)("refuses %s", (_, path, spoil) => {
    const answer = copy(path === "patches/compare" ? "patches/compare?field=north" : path);
    spoil(answer);
    expect(unreadable(path, answer)).not.toBeNull();
  });
});

describe("through the client", () => {
  afterEach(() => vi.restoreAllMocks());
  const reply = (body: unknown) => vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json(body));

  it("reports a bad answer as an error, not as an empty farm or a lost station", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    reply({ type: "FeatureCollection", features: "none" });
    expect(await opsGet("map/detections?bbox=1,2,3,4")).toEqual({ ok: false, offline: false, error: UNREADABLE });
    expect(log.mock.calls[0][0]).toContain("features");
    reply({ approved: "true", issues: [] });
    expect((await opsPost("prescriptions/x/approve")).ok).toBe(false);
  });

  it("reads the answer to a save, which is the one saved thing and not the list", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const [field] = (recorded.fields as { fields: Json[] }).fields;
    reply({ field });
    expect(await opsPost("fields", field)).toMatchObject({ ok: true, data: { field } });
    const [made] = (recorded.prescriptions as { prescriptions: Json[] }).prescriptions;
    reply(made);
    expect(await opsPost("prescriptions", {})).toMatchObject({ ok: true, data: made });
    reply({ ...made, approved: "false" });
    expect((await opsPost("prescriptions", {})).ok).toBe(false);
  });

  it("passes a good answer through untouched, and can say the error in French", async () => {
    reply(recorded.sensors);
    expect(await opsGet("sensors")).toMatchObject({ ok: true, data: recorded.sensors });
    expect(stationWord("fr", UNREADABLE)).not.toBe(UNREADABLE);
  });
});

describe("advice when the growth stage is not known or the season is over", () => {
  it("has French for the station's own recorded advice", () => {
    const [advice] = (recorded.recommendations as { recommendations: Record<string, string & string[]>[] }).recommendations;
    expect(advice.title).toBe("Canola: season over");
    for (const text of [advice.title, advice.action, ...advice.why, ...advice.missing]) {
      expect(stationWord("fr", text), text).not.toBe(text);
      expect(stationWord("en", text)).toBe(text);
    }
  });

  // The recording has only the season-over case; these sentences are in agri_edge/agronomy/engine.py and frost.py.
  it.each([
    ["50 days of weather missing since seeding", "50 jours de météo manquants depuis le semis"],
    ["Weather covers 30 of 80 days since seeding.", "La météo couvre 30 des 80 jours depuis le semis."],
    ["The growth stage is not known. Damage is likely at any stage at about -4.0 C.",
      "Le stade de croissance n’est pas connu. Des dommages sont probables à tout stade à environ -4,0 °C."],
    ["1104 growing degree days (base 5 C) since seeding on 2026-05-15.",
      "1104 degrés-jours de croissance (base 5 °C) depuis le semis du 2026-05-15."],
  ])("says %s in French", (english, french) => {
    expect(stationWord("fr", english)).toBe(french);
  });
});

describe("device status from the station's own names", () => {
  it("is never blank for a device the station knows about", () => {
    const rows = (recorded.live as { health: HealthRow[] }).health;
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.map(healthWord)).not.toContain("—");
  });
  it("puts the worst first", () => {
    const row = { device_id: "x", online: true, battery_pct: 90 };
    expect(healthWord({ ...row, online: false, error_code: "E1", battery_pct: 3 })).toBe("OFFLINE");
    expect(healthWord({ ...row, error_code: "E1", battery_pct: 3 })).toBe("E1");
    expect(healthWord({ ...row, battery_pct: 3 })).toBe("LOW_BATTERY");
  });
});
