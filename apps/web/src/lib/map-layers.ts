/**
 * Map layers from the ops API, merged into one collection the map draws.
 *
 * Each source tags its features with `properties.layer`, so the map can colour
 * them and the page can toggle them. Pure functions; tested without Leaflet.
 */

import type { Feature, FeatureCollection, Geometry, SprayStatus } from "@/lib/ops-types";

export type LayerId = "farm" | "detections" | "satellite" | "prescription" | "spray";
export const LAYER_IDS: LayerId[] = ["farm", "detections", "satellite", "prescription", "spray"];

/**
 * How each answer of the spray check looks. Filled marks are places to walk to; hollow ones are not,
 * so the two groups read apart without colour. `name` is translated by `say`.
 */
export const SPRAY_LOOK: Record<SprayStatus, { name: string; color: string; filled: boolean }> = {
  still_there: { name: "Still there", color: "#d7263d", filled: true },
  new: { name: "Not seen before", color: "#f28f3b", filled: true },
  unknown_before: { name: "There now, not photographed before", color: "#ffd166", filled: true },
  not_seen_again: { name: "Not seen again", color: "#2a9d8f", filled: false },
  not_photographed: { name: "Not photographed again", color: "#6c757d", filled: false },
};
export const SPRAY_ORDER = Object.keys(SPRAY_LOOK) as SprayStatus[];

const sprayLook = (props: Record<string, unknown>) => SPRAY_LOOK[props.status as SprayStatus];

export type LayerSources = Partial<Record<LayerId, FeatureCollection | null | undefined>>;

export function tag(fc: FeatureCollection | null | undefined, layer: LayerId): Feature[] {
  return (fc?.features ?? []).map((f, i) => ({
    ...f,
    id: `${layer}:${f.id ?? i}`,
    properties: { ...(f.properties ?? {}), source_layer: layer },
  }));
}

export function mergeLayers(sources: LayerSources, visible: Set<LayerId>): FeatureCollection {
  const features: Feature[] = [];
  for (const id of LAYER_IDS) {
    if (visible.has(id)) features.push(...tag(sources[id], id));
  }
  return { type: "FeatureCollection", features };
}

/** Every polygon ring set in a geometry, MultiPolygons flattened (W4: they were counted but never drawn). */
export function polygonsOf(g: Geometry | null): [number, number][][][] {
  if (!g) return [];
  if (g.type === "Polygon" && Array.isArray(g.coordinates)) {
    return [g.coordinates as [number, number][][]];
  }
  if (g.type === "MultiPolygon" && Array.isArray(g.coordinates)) {
    return g.coordinates as [number, number][][][];
  }
  return [];
}

/** Colour by what the feature is. Shape and a text label accompany it everywhere. */
export function colourFor(props: Record<string, unknown>): string {
  const kind = String(props.kind ?? "");
  const layer = String(props.source_layer ?? props.layer ?? "");
  if (layer === "detections") return "#d7263d";
  if (layer === "spray") return sprayLook(props)?.color ?? "#6c757d";
  if (kind === "ndvi_decline") return "#f28f3b";
  if (kind === "scout_patch") return "#ffd166";
  if (layer === "prescription") {
    const rate = Number(props.rate ?? 0);
    return rate > 0 ? "#2a9d8f" : "#6c757d";
  }
  switch (props.layer) {
    case "field":
      return "#3879C1";
    case "zone":
      return "#00A6DC";
    case "weather_station":
      return "#1FAA92";
    case "soil_probe":
      return "#F4793B";
    default:
      return "#006EB0";
  }
}

/** How many detections a dot stands for. On a crowded map the station puts close ones in one dot. */
const countIn = (f: Feature) => Number(f.properties?.count ?? 1);

export const isGrouped = (features: Feature[] | undefined): boolean => !!features?.some((f) => countIn(f) > 1);

/** On a crowded map: bigger and stronger the more a dot holds, against the fullest dot in view. */
export function dotLook(dots: Feature[]): { radius: number; opacity: number }[] {
  const most = dots.reduce((max, f) => Math.max(max, countIn(f)), 1);
  return dots.map((f) => {
    const share = Math.sqrt(countIn(f) / most);
    return { radius: 2.5 + 5 * share, opacity: 0.35 + 0.6 * share };
  });
}

/** The view and a fifth more on each side, as the station's `bbox`: west,south,east,north. */
export function boxAround(v: { west: number; south: number; east: number; north: number }): string {
  const x = (v.east - v.west) / 5;
  const y = (v.north - v.south) / 5;
  return [
    Math.max(-180, v.west - x),
    Math.max(-90, v.south - y),
    Math.min(180, v.east + x),
    Math.min(90, v.north + y),
  ].map((n) => n.toFixed(5)).join(",");
}

/** A one-line description of a feature, for popups and the list view. `say` puts its words in the reader's language. */
export function describe(f: Feature, say: (text: string) => string = (text) => text): string {
  const p = (f.properties ?? {}) as Record<string, unknown>;
  const layer = String(p.source_layer ?? "");
  if (layer === "detections" && countIn(f) > 1) {
    return Object.entries((p.labels ?? {}) as Record<string, number>).map(([name, n]) => `${n} × ${say(name)}`).join(", ");
  }
  if (layer === "detections") {
    const conf = typeof p.confidence === "number" ? ` ${Math.round(p.confidence * 100)}%` : "";
    return `${say(String(p.label ?? "detection"))}${conf}${p.ts ? ` · ${String(p.ts).slice(0, 16)}` : ""}`;
  }
  if (layer === "spray") {
    const place = [say(sprayLook(p)?.name ?? "feature"), say(String(p.label ?? "detection"))].join(": ");
    return p.stop == null ? place : `${p.stop}. ${place}`;
  }
  if (p.kind === "ndvi_decline") return `${say("Weaker growth")} · NDVI ${p.baseline} → ${p.latest}`;
  if (p.kind === "scout_patch") return `${say("Patch to check")} · ${p.area_ha} ha`;
  if (layer === "prescription") return `${p.rate} ${p.unit ?? ""}`.trim();
  return say(String(p.name ?? p.layer ?? f.id ?? "feature"));
}

/**
 * Demo data carries fixed sample timestamps that would read as "just now". Drop `ts` and `created_at`
 * style fields from every feature so the demo map and its list never show a wall-clock time.
 */
export function stripTimestamps(fc: FeatureCollection | null | undefined): FeatureCollection | null {
  if (!fc) return null;
  return {
    ...fc,
    features: fc.features.map((f) => {
      const { ts: _ts, created_at: _createdAt, ...rest } = (f.properties ?? {}) as Record<string, unknown>;
      void _ts;
      void _createdAt;
      return { ...f, properties: rest };
    }),
  };
}
