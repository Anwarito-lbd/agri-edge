/**
 * The farmer app's offline, French and map pieces (24 Sept 2026).
 *
 * None of these need a browser: the service worker's routing rule, the
 * dictionaries, the layer merging and the login redirect are plain functions.
 */

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { afterEach, describe, expect, it } from "vitest";

import { airframe, CHECK_KEYS, EXPLODE, PART_NODES } from "@/lib/airframe";
import { TILE_ORIGINS } from "@/lib/basemap";
import { en, fr, translate } from "@/lib/i18n";
import { advanceClock, nextStreamFrames, resetMockForTests, TICK_MS } from "@/lib/mock-pi/state";
import { mergeLayers, polygonsOf, type LayerId } from "@/lib/map-layers";
import type { FeatureCollection } from "@/lib/ops-types";
import { demoGet } from "@/lib/ops-demo";
import { safeNext } from "@/lib/safe-next";
import { stationWord } from "@/lib/station-words";

import { securityHeaders } from "../next.config";

const root = (p: string) => fileURLToPath(new URL(`../${p}`, import.meta.url));

describe("French", () => {
  it("every English string has a French one, and no French string is left empty", () => {
    for (const k of Object.keys(en)) {
      expect(fr, k).toHaveProperty(k);
      expect(fr[k as keyof typeof en].trim(), k).not.toBe("");
    }
    expect(Object.keys(fr).sort()).toEqual(Object.keys(en).sort());
  });

  it("keeps the same placeholders in both languages", () => {
    const vars = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();
    for (const k of Object.keys(en) as (keyof typeof en)[]) expect(vars(fr[k]), k).toEqual(vars(en[k]));
  });

  it("fills placeholders and leaves unknown ones visible", () => {
    expect(translate("fr", "alerts.by", { name: "Ada" })).toBe("par Ada");
    expect(translate("en", "alerts.by")).toBe("by {name}");
  });
});

// sw.js is a classic script for the browser; evaluate it with stand-ins for
// the worker globals and take its exported routing rule.
function loadServiceWorker(caches: unknown = {}, fetch: unknown = undefined) {
  const src = readFileSync(root("public/sw.js"), "utf8");
  const mod: { exports: Record<string, unknown> } = { exports: {} };
  const self = { addEventListener: () => {}, location: { origin: "https://farm.example" } };
  new Function("self", "caches", "module", "fetch", src)(self, caches, mod, fetch);
  return mod.exports as {
    classify: (r: { method: string; url: string; mode?: string }) => string;
    tile: (r: { url: string; mode: string }) => Promise<{ type: string }>;
    CACHED_AT: string;
  };
}

describe("the service worker", () => {
  const { classify, CACHED_AT } = loadServiceWorker();
  const at = (path: string, method = "GET", mode?: string) =>
    classify({ method, url: `https://farm.example${path}`, mode });

  it("never caches a write: an approval must not be queued and replayed unseen", () => {
    for (const m of ["POST", "PUT", "PATCH", "DELETE"]) expect(at("/api/ops/alerts/ack", m)).toBe("network");
  });

  it("never caches logins or prescription downloads", () => {
    expect(at("/api/auth/me")).toBe("network");
    expect(at("/api/ops/prescriptions/rx_1/export")).toBe("network");
  });

  it("keeps ops reads, tiles, static assets and pages", () => {
    expect(at("/api/ops/recommendations")).toBe("api");
    expect(classify({ method: "GET", url: "https://tile.openstreetmap.org/12/1186/1417.png" })).toBe("tile");
    expect(at("/_next/static/chunk.js")).toBe("static");
    expect(at("/ops/map", "GET", "navigate")).toBe("page");
  });

  it("never hands the 3D view a tile the browser will not let it use", async () => {
    // The flat map asks without CORS and its saved answer is opaque; the 3D view needs a readable one.
    const kept = new Map<string, { type: string }>();
    let asked = 0;
    const answer = (type: string) => ({ type, ok: type === "cors", clone: () => ({ type }) });
    const { tile } = loadServiceWorker(
      { open: async () => ({
        match: async (r: { url: string }) => kept.get(r.url),
        put: async (r: { url: string }, v: { type: string }) => void kept.set(r.url, v),
        keys: async () => [...kept.keys()],
        delete: async (k: string) => kept.delete(k),
      }) },
      async (r: { mode: string }) => { asked++; return answer(r.mode === "cors" ? "cors" : "opaque"); },
    );
    const url = "https://tiles.maps.eox.at/14/1/1.jpg";
    expect((await tile({ url, mode: "no-cors" })).type).toBe("opaque");
    expect((await tile({ url, mode: "cors" })).type).toBe("cors");
    expect((await tile({ url, mode: "cors" })).type).toBe("cors");
    expect((await tile({ url, mode: "no-cors" })).type).toBe("cors");
    expect(asked).toBe(2); // the readable copy then serves both
  });

  it("leaves other sites alone", () => {
    expect(classify({ method: "GET", url: "https://evil.example/api/ops/overview" })).toBe("network");
  });

  it("stamps with the header the pages read", async () => {
    const { CACHED_AT_HEADER } = await import("@/lib/ops-api");
    expect(CACHED_AT).toBe(CACHED_AT_HEADER);
  });
});

describe("the install manifest", () => {
  const manifest = JSON.parse(readFileSync(root("public/manifest.webmanifest"), "utf8"));

  it("has what a browser needs to install it", () => {
    expect(manifest.name).toBeTruthy();
    expect(manifest.start_url).toMatch(/^\//);
    expect(manifest.display).toBe("standalone");
    const sizes = manifest.icons.map((i: { sizes: string }) => i.sizes);
    expect(sizes).toEqual(expect.arrayContaining(["192x192", "512x512"]));
  });

  it("points at icons that exist and are PNGs of the stated size", () => {
    for (const icon of manifest.icons as { src: string; sizes: string }[]) {
      const png = readFileSync(root(`public${icon.src}`));
      expect(png.subarray(1, 4).toString("ascii")).toBe("PNG");
      const [w, h] = [png.readUInt32BE(16), png.readUInt32BE(20)];
      expect(`${w}x${h}`).toBe(icon.sizes);
    }
  });
});

describe("map layers", () => {
  const square = (x: number): number[][][] => [[[x, 0], [x + 1, 0], [x + 1, 1], [x, 0]]];
  const fc = (...features: FeatureCollection["features"]): FeatureCollection => ({ type: "FeatureCollection", features });

  it("draws every part of a MultiPolygon (they used to be counted and not drawn)", () => {
    expect(polygonsOf({ type: "MultiPolygon", coordinates: [square(0), square(2)] })).toHaveLength(2);
    expect(polygonsOf({ type: "Polygon", coordinates: square(0) })).toHaveLength(1);
    expect(polygonsOf({ type: "Point", coordinates: [0, 0] })).toHaveLength(0);
    expect(polygonsOf(null)).toHaveLength(0);
  });

  it("shows only the layers switched on, tagged with where they came from", () => {
    const sources = {
      farm: fc({ type: "Feature", id: "f1", geometry: { type: "Polygon", coordinates: square(0) }, properties: { layer: "field" } }),
      detections: fc({ type: "Feature", id: "d1", geometry: { type: "Point", coordinates: [0.5, 0.5] }, properties: {} }),
      satellite: null,
    };
    const on = (...ids: LayerId[]) => mergeLayers(sources, new Set(ids));
    expect(on("farm", "detections").features.map((f) => f.id)).toEqual(["farm:f1", "detections:d1"]);
    expect(on("detections").features[0].properties?.source_layer).toBe("detections");
    expect(on("satellite", "prescription").features).toEqual([]);
  });
});

describe("after login", () => {
  it.each([
    ["/ops/alerts", "/ops/alerts"],
    ["/ops/map?rx=rx_1", "/ops/map?rx=rx_1"],
    [null, "/ops/recommendations"],
    ["https://evil.example", "/ops/recommendations"],
    ["//evil.example", "/ops/recommendations"],
    ["/\\evil.example", "/ops/recommendations"],
    ["/\t/evil.example", "/ops/recommendations"],
    ["javascript:alert(1)", "/ops/recommendations"],
  ])("next=%s goes to %s", (value, expected) => {
    expect(safeNext(value)).toBe(expected);
  });
});

describe("the demo feed's clock", () => {
  afterEach(() => resetMockForTests());

  it("ticks once per interval however many streams ask", () => {
    resetMockForTests();
    const t0 = 1_000_000;
    expect(advanceClock(t0)).toBe(true);
    // Two more open tabs asking in the same interval do not tick again.
    expect(advanceClock(t0 + 10)).toBe(false);
    expect(advanceClock(t0 + 500)).toBe(false);
    expect(advanceClock(t0 + TICK_MS)).toBe(true);
  });

  it("a stream still gets its frames when another stream already ticked", () => {
    resetMockForTests();
    advanceClock(2_000_000);
    const topics = nextStreamFrames(2_000_010).map((f) => f.topic);
    expect(topics).toEqual(expect.arrayContaining(["heartbeat", "gps", "battery"]));
  });
});

describe("the basemap reaches the screen", () => {
  it("lets the service worker fetch tiles: its requests are judged by connect-src, not img-src", () => {
    const csp = securityHeaders.find((h) => h.key === "Content-Security-Policy")!.value;
    const allowed = (directive: string) => csp.split("; ").find((d) => d.startsWith(`${directive} `)) ?? "";
    const sw = readFileSync(root("public/sw.js"), "utf8");
    for (const origin of TILE_ORIGINS) {
      expect(allowed("img-src")).toContain(origin);
      expect(allowed("connect-src")).toContain(origin);
      expect(sw).toContain(`"${new URL(origin).hostname}"`);
    }
  });
});

describe("the aircraft on the site matches the design", () => {
  it("has the model file, with every part the viewer names", () => {
    const glb = readFileSync(root("public/models/airframe.glb"));
    const json = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString("utf8")) as { nodes: { name: string }[] };
    const names = json.nodes.map((n) => n.name).sort();
    expect(Object.values(PART_NODES).flat().sort()).toEqual(names);
    for (const n of Object.keys(EXPLODE)) expect(names).toContain(n);
  });

  it("has wording for every design check, and no check is failing", () => {
    for (const c of airframe.checks) {
      expect(CHECK_KEYS[c.label], c.label).toBeDefined();
      expect(c.pass, c.label).toBe(true);
    }
  });
});

describe("French covers the public site (1 Oct 2026)", () => {
  const siteKeys = Object.keys(en).filter((k) =>
    /^(d|pg|home|hw|fig|contact|about|nav\.site|footer|film|plan|ov|live|wx|sn|ops|map)\./.test(k),
  );

  it("has site, ops and map keys to translate", () => {
    expect(siteKeys.length).toBeGreaterThan(200);
  });

  it("French differs from English for long prose (nothing left as untranslated English)", () => {
    // Short labels and product terms may legitimately match ("Vision", "Contact", "GitHub").
    const same = siteKeys.filter(
      (k) => en[k as keyof typeof en].length > 40 && fr[k as keyof typeof en] === en[k as keyof typeof en],
    );
    expect(same).toEqual([]);
  });

  it("keeps the honesty wording in both languages", () => {
    // d.k54d1eb25 is the footer line; d.kae5ffbda answers "Has this been tested in the field?"
    expect(en["d.k54d1eb25"]).toMatch(/^Software prototype, simulated and bench-tested\./);
    expect(en["d.kae5ffbda"]).toMatch(/^Not yet\./);
    expect(fr["d.k54d1eb25"]).toMatch(/simulé et testé sur banc d’essai/);
    expect(fr["d.kae5ffbda"]).toMatch(/^Pas encore\./);
    expect(en["d.k6c1bfbe7"]).toBe("80 of 88 simulation requirements");
    expect(fr["d.k6c1bfbe7"]).toMatch(/80 exigences de simulation sur 88/);
    // "bench-tested" is never turned into "validated" in French.
    for (const k of siteKeys) expect(fr[k as keyof typeof en], k).not.toMatch(/validé en banc/);
    expect(en["shell.demo"]).toMatch(/DEMO MODE/);
    expect(fr["shell.demo"]).toMatch(/MODE DÉMO/);
  });

  it("never claims what the prototype cannot", () => {
    // A denial ("not yet field-proven", "pas éprouvé") is the honest wording; only an affirmative claim fails.
    const banned = /(?<!not yet )(?<!not )\b(field[- ]proven|flight[- ]proven|validated in the field|our customers|testimonial|\d+\s?% (accuracy|more)|revenue of|\$\s?\d)/i;
    for (const k of siteKeys) {
      expect(en[k as keyof typeof en], k).not.toMatch(banned);
      expect(fr[k as keyof typeof en], k).not.toMatch(banned);
    }
  });
});

describe("words from the station", () => {
  const SHOWN = new Set(["title", "message", "action", "why", "missing", "sources", "notes", "issues", "product", "name", "label", "ack_by"]);
  const collect = (value: unknown, key: string, out: Set<string>) => {
    if (typeof value === "string") {
      if (SHOWN.has(key)) out.add(value);
    } else if (Array.isArray(value)) value.forEach((v) => collect(v, key, out));
    else if (value && typeof value === "object") Object.entries(value).forEach(([k, v]) => collect(v, k, out));
  };

  it("every sentence of the demo has a French version", () => {
    const seen = new Set<string>();
    for (const path of ["live", "sensors", "alerts", "fields", "prescriptions", "recommendations", "map/geojson", "map/detections"]) {
      collect(demoGet(path.split("/"), new URLSearchParams()).body, "", seen);
    }
    expect(seen.size).toBeGreaterThan(25);
    expect([...seen].filter((s) => stationWord("fr", s) === s)).toEqual([]);
  });

  it("tidies codes and leaves an operator's own words alone", () => {
    expect(stationWord("en", "soil_moisture")).toBe("soil moisture");
    expect(stationWord("fr", "soil_moisture")).toBe("humidité du sol");
    expect(stationWord("fr", "Back forty")).toBe("Back forty");
    expect(stationWord("en", "SP-DEMO-01")).toBe("SP-DEMO-01");
    expect(stationWord("fr", "constructor")).toBe("constructor");
  });
});
