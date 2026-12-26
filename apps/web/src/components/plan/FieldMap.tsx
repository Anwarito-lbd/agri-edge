"use client";

import "maplibre-gl/dist/maplibre-gl.css";

import type { Feature, FeatureCollection, Position } from "geojson";
import {
  addProtocol, AttributionControl, LngLatBounds, Map as GlMap, Marker, NavigationControl, removeProtocol, setWorkerUrl,
  type GeoJSONSource, type LayerSpecification, type RasterDEMSourceSpecification, type StyleSpecification,
} from "maplibre-gl";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { BasemapSwitch, TilesDown } from "@/components/BasemapSwitch";
import { useI18n } from "@/components/I18nProvider";
import { BASEMAPS, TILE_FAILURE_THRESHOLD, type BasemapId } from "@/lib/basemap";
import { groundTile, heightsAround } from "@/lib/land";
import { centreOf, shiftRing, stripsOf, toLatLng, type LatLng, type Plan } from "@/lib/planner";
import type { FieldMapProps } from "./FlatFieldMap";
import { along, MOVE_ICON, STEPS } from "./handles";

setWorkerUrl(new URL("maplibre-gl/dist/maplibre-gl-worker.mjs", import.meta.url).toString());

const LEAN = 62; // degrees back from straight down
/** Room for the buttons round the edge, so that none lies over a corner of the field when it comes into view. */
const fit = (width: number) => ({
  padding: width < 480 ? { top: 78, bottom: 128, left: 78, right: 30 } : { top: 84, bottom: 104, left: 78, right: 78 },
  maxZoom: 16,
});

const lngLat = ([lat, lng]: LatLng): [number, number] => [lng, lat];
const collection = (features: Feature[]): FeatureCollection => ({ type: "FeatureCollection", features });
const path = (points: LatLng[]): Position[] => points.map(lngLat);

/**
 * Each picture under the map, to look as it does on the flat map (.tiles-* in globals.css). Contrast and brightness
 * together make the satellite 1.6 times brighter: neither can do that alone.
 */
const PAINT: Record<BasemapId, Extract<LayerSpecification, { type: "raster" }>["paint"]> = {
  satellite: { "raster-brightness-min": 0.69, "raster-contrast": 0.807, "raster-saturation": 0.09 },
  crops: { "raster-opacity": 0.75, "raster-resampling": "nearest" },
  street: { "raster-saturation": -0.55 },
};
const PICTURES = Object.keys(BASEMAPS) as BasemapId[];

const STYLE: StyleSpecification = {
  version: 8,
  sources: {
    ...Object.fromEntries(PICTURES.map((id) => {
      const { host, path: rest, maxNativeZoom, attribution } = BASEMAPS[id];
      const tile = host + rest + (id === "crops" ? "&format=png&transparent=true&bbox={bbox-epsg-3857}" : "");
      return [id, { type: "raster" as const, tiles: [tile], tileSize: 256, maxzoom: maxNativeZoom, attribution }];
    })),
    ring: { type: "geojson", data: collection([]) },
    passes: { type: "geojson", data: collection([]) },
  },
  layers: [
    { id: "plain", type: "background", paint: { "background-color": "#dde3ea" } },
    ...PICTURES.map((id) => ({
      id, type: "raster" as const, source: id, paint: PAINT[id],
      layout: { visibility: id === "satellite" ? "visible" as const : "none" as const },
    })),
    { id: "inside", type: "fill", source: "ring", filter: ["==", ["geometry-type"], "Polygon"], paint: { "fill-color": "#173D68", "fill-opacity": 0.2 } },
    { id: "passes", type: "line", source: "passes", paint: { "line-color": ["case", ["get", "odd"], "#FFFFFF", "#F5C400"], "line-width": 2 } },
    { id: "edge", type: "line", source: "ring", filter: ["==", ["geometry-type"], "Polygon"], layout: { "line-join": "round" }, paint: { "line-color": "#FFFFFF", "line-width": 3 } },
    { id: "sketch", type: "line", source: "ring", filter: ["==", ["geometry-type"], "LineString"], paint: { "line-color": "#FFFFFF", "line-width": 3, "line-dasharray": [2.6, 2] } },
  ],
  sky: { "sky-color": "#8DBBE0", "horizon-color": "#EAF3FA", "fog-color": "#DCE9F2", "sky-horizon-blend": 0.6, "horizon-fog-blend": 0.6, "fog-ground-blend": 0.75 },
};

/** A handle on the ground, for the hand, the mouse and the arrow keys. Without a label it is not offered to the keyboard. */
function Handle({ map, at, look, size, label, icon = "", onStart, onDrag, onEnd, onKey, onPress }: {
  map: GlMap; at: LatLng; look: string; size: number; label?: string; icon?: string;
  onStart?: () => void; onDrag?: (p: LatLng) => void; onEnd?: (p: LatLng) => void;
  onKey?: (e: KeyboardEvent) => void; onPress?: () => void;
}) {
  const pin = useRef<Marker | null>(null);
  const start = useEffectEvent(() => onStart?.());
  const drag = useEffectEvent((p: LatLng) => onDrag?.(p));
  const end = useEffectEvent((p: LatLng) => onEnd?.(p));
  const key = useEffectEvent((e: KeyboardEvent) => onKey?.(e));
  const press = useEffectEvent(() => onPress?.());
  const first = useEffectEvent(() => lngLat(at));
  const fixed = !onDrag && !onEnd;
  useEffect(() => {
    const el = document.createElement(label ? "button" : "span");
    if (el instanceof HTMLButtonElement) el.type = "button";
    if (label) el.setAttribute("aria-label", (el.title = label));
    el.className = look;
    el.style.width = el.style.height = `${size}px`;
    if (fixed) el.style.pointerEvents = "none";
    el.innerHTML = icon; // our own drawing or a number, never something typed
    el.addEventListener("keydown", (e) => key(e as KeyboardEvent));
    el.addEventListener("click", (e) => {
      e.stopPropagation(); // or the map would take it for a new corner
      press();
    });
    const made = new Marker({ element: el, draggable: !fixed, opacityWhenCovered: "0.35", subpixelPositioning: true }).setLngLat(first()).addTo(map);
    const where = (): LatLng => [made.getLngLat().lat, made.getLngLat().lng];
    made.on("dragstart", () => start());
    made.on("drag", () => drag(where()));
    made.on("dragend", () => end(where()));
    pin.current = made;
    return () => void made.remove();
  }, [map, look, size, label, icon, fixed]);
  const [lat, lng] = at;
  useEffect(() => void pin.current?.setLngLat([lng, lat]), [lat, lng]);
  return null;
}

let grounds = 0;

/** While the map leans, the rise and fall of the land around the field. True to scale. */
function useGround(map: GlMap | null, plan: Plan | null, on: boolean): boolean {
  const { t } = useI18n();
  const [failed, setFailed] = useState(false);
  const credit = t("plan.3d.source");
  const [lat, lng] = plan?.origin ?? [];
  // Well past the field, in steps, so that pulling a corner does not ask for it all again.
  const reach = plan ? Math.max(500, Math.ceil(Math.max(...plan.field.flat().map(Math.abs)) / 250) * 250) * 1.6 : 0;
  useEffect(() => {
    if (!map || !on || lat === undefined || lng === undefined) return;
    const stop = new AbortController();
    const id = `ground${++grounds}`;
    const rest = setTimeout(async () => {
      try {
        const heights = await heightsAround([lat, lng], reach, stop.signal);
        if (stop.signal.aborted) return;
        addProtocol(id, async ({ url }) => {
          const [z, x, y] = url.split("://")[1].split("/").map(Number);
          return { data: await createImageBitmap(new ImageData(groundTile(heights, [lat, lng], z, x, y), 256, 256)) };
        });
        // The shading and the ground each want a source of their own; zoom 12 is already finer than the heights.
        const source: RasterDEMSourceSpecification = { type: "raster-dem", tiles: [`${id}://{z}/{x}/{y}`], tileSize: 256, minzoom: 9, maxzoom: 12, encoding: "terrarium" };
        map.addSource(id, { ...source, attribution: credit });
        map.addSource(`${id}-shade`, source);
        map.addLayer({ id, type: "hillshade", source: `${id}-shade`, paint: { "hillshade-exaggeration": 0.35, "hillshade-shadow-color": "#1B2A18" } }, "inside");
        map.setTerrain({ source: id });
        setFailed(false);
      } catch {
        if (!stop.signal.aborted) setFailed(true);
      }
    }, 250);
    return () => {
      clearTimeout(rest);
      stop.abort();
      removeProtocol(id);
      if (!map.style || !map.getSource(id)) return;
      map.setTerrain(null);
      map.removeLayer(id);
      map.removeSource(id);
      map.removeSource(`${id}-shade`);
    };
  }, [map, on, lat, lng, reach, credit]);
  return on && failed;
}

/**
 * The planner's map: the outline, which can be drawn and dragged, with the flight lines over it. It glides, turns and
 * leans under the hand. Where the browser has no WebGL 2, `onFail` puts FlatFieldMap.tsx in its place.
 */
export default function FieldMap({ ring, drawing, plan, view, onRing, onDone, onCentre, onFail }: FieldMapProps & { onFail: () => void }) {
  const { t, lang } = useI18n();
  const host = useRef<HTMLDivElement>(null);
  const held = useRef<{ ring: LatLng[]; from: LatLng } | null>(null);
  const seen = useRef<GlMap | null>(null); // the map whose first view has been set
  const [map, setMap] = useState<GlMap | null>(null);
  const [base, setBase] = useState<BasemapId>("satellite");
  const [leaning, setLeaning] = useState(false);
  const [down, setDown] = useState<BasemapId | null>(null);
  const flat = useGround(map, plan, leaning);

  const word = useEffectEvent(t);
  const failed = useEffectEvent(onFail);
  const add = useEffectEvent((p: LatLng) => drawing && onRing([...ring, p]));
  const moved = useEffectEvent((m: GlMap) => onCentre([m.getCenter().lat, m.getCenter().lng]));

  useEffect(() => {
    let made: GlMap;
    try {
      made = new GlMap({
        container: host.current!, style: STYLE, center: [-113.3, 51.6], zoom: 13, maxZoom: 18, maxPitch: 75,
        attributionControl: false, scrollZoom: false,
        locale: {
          "Map.Title": word("plan.map.label"), "NavigationControl.ZoomIn": word("plan.zoom.in"),
          "NavigationControl.ZoomOut": word("plan.zoom.out"), "NavigationControl.ResetBearing": word("plan.north"),
        },
      });
    } catch {
      failed();
      return;
    }
    made.addControl(new NavigationControl({ visualizePitch: true }), "top-left");
    made.addControl(new AttributionControl({ compact: false }));
    made.once("style.load", () => setMap(made));
    made.on("click", (e) => add([e.lngLat.lat, e.lngLat.lng]));
    made.on("moveend", () => moved(made));
    made.on("pitch", () => setLeaning(made.getPitch() > 3));

    // Several tiles failed and none came: say so. One missing tile is only a plain patch.
    const came = new Set<string>();
    const lost: Record<string, number> = {};
    made.on("error", (e) => {
      const id = (e as unknown as { sourceId?: string }).sourceId as BasemapId;
      if (!PICTURES.includes(id) || came.has(id)) return;
      lost[id] = (lost[id] ?? 0) + 1;
      if (lost[id] >= TILE_FAILURE_THRESHOLD) setDown(id);
    });
    made.on("sourcedata", (e) => {
      if (!e.tile || e.tile.state !== "loaded" || came.has(e.sourceId)) return;
      came.add(e.sourceId);
      setDown((d) => (d === e.sourceId ? null : d));
    });

    // The page scrolls past the map; the wheel zooms only once someone is using it. A trackpad pinch always does.
    const box = made.getContainer();
    const wheel = () => made.scrollZoom.enable();
    box.addEventListener("pointerdown", wheel);
    box.addEventListener("wheel", (e) => e.ctrlKey && wheel(), { capture: true, passive: true });
    box.addEventListener("mouseleave", () => made.scrollZoom.disable());
    return () => {
      setMap(null);
      made.remove();
    };
  }, [lang]);

  // The first view is simply there. After that the map travels, so people see where they went.
  useEffect(() => {
    if (!map || !view.to.length) return;
    const bounds = view.to.reduce((b, p) => b.extend(lngLat(p)), new LngLatBounds());
    const to = view.to.length > 1 ? map.cameraForBounds(bounds, fit(map.getContainer().clientWidth)) : { center: lngLat(view.to[0]), zoom: 13 };
    if (!to) return;
    if (seen.current === map) map.flyTo({ ...to, bearing: 0, maxDuration: 2600 });
    else map.jumpTo(to);
    seen.current = map;
  }, [map, view]);

  useEffect(() => {
    const shape: Feature["geometry"] = drawing || ring.length < 3
      ? { type: "LineString", coordinates: path(ring) }
      : { type: "Polygon", coordinates: [path([...ring, ring[0]])] };
    map?.getSource<GeoJSONSource>("ring")?.setData(collection(ring.length > 1 ? [{ type: "Feature", properties: {}, geometry: shape }] : []));
  }, [map, ring, drawing]);
  useEffect(() => {
    map?.getSource<GeoJSONSource>("passes")?.setData(collection((plan ? stripsOf(plan) : []).map((s) => (
      { type: "Feature", properties: { odd: s.battery % 2 === 1 }, geometry: { type: "LineString", coordinates: path(s.points) } }))));
  }, [map, plan]);
  useEffect(() => {
    for (const id of PICTURES) map?.setLayoutProperty(id, "visibility", id === base ? "visible" : "none");
  }, [map, base]);
  useEffect(() => {
    if (drawing) map?.doubleClickZoom.disable();
    else map?.doubleClickZoom.enable();
  }, [map, drawing]);

  const put = (i: number, p: LatLng) => onRing(ring.map((q, k) => (k === i ? p : q)));
  const nudge = (e: KeyboardEvent, go: (step: [number, number]) => void) => {
    const step = STEPS[e.key];
    if (!step) return false;
    e.preventDefault();
    e.stopPropagation(); // the arrows would also pan the map
    go(step);
    return true;
  };
  const strips = plan ? stripsOf(plan) : [];
  const middle = centreOf(ring);
  return (
    <>
      <div ref={host} className={`demo-map${drawing ? " drawing" : ""}`} />
      <BasemapSwitch id={base} onPick={setBase} />
      {map && (
        <>
          {strips.length > 1 && strips.map((s, i) => (
            <Handle key={`n${i}`} map={map} at={along(s.points[0], s.points[1], 0.1)} size={26}
              look={`battery-no${s.battery % 2 ? " odd" : ""}`} icon={String(s.battery + 1)} />
          ))}
          {!drawing && ring.length > 2 && (
            <Handle map={map} at={middle} look="move-all" size={44} label={t("plan.move")} icon={MOVE_ICON}
              onStart={() => { held.current = { ring, from: middle }; }}
              onDrag={(p) => held.current && onRing(shiftRing(held.current.ring, held.current.from, p))}
              onKey={(e) => nudge(e, (step) => onRing(shiftRing(ring, middle, toLatLng(step, middle))))} />
          )}
          {!drawing && ring.map((p, i) => (
            <Handle key={`m${i}-${ring.length}`} map={map} at={along(p, ring[(i + 1) % ring.length], 0.5)} look="corner middle" size={26}
              onEnd={(q) => onRing([...ring.slice(0, i + 1), q, ...ring.slice(i + 1)])} />
          ))}
          {ring.map((p, i) => {
            const closes = drawing && i === 0 && ring.length > 2;
            return (
              <Handle key={`c${i}-${ring.length}`} map={map} at={p} look={closes ? "corner first" : "corner"} size={32} label={t("plan.corner", { n: i + 1 })}
                onPress={() => closes && onDone()}
                onDrag={(q) => put(i, q)}
                onKey={(e) => {
                  if (nudge(e, (step) => put(i, toLatLng(step, p)))) return;
                  if ((e.key !== "Delete" && e.key !== "Backspace") || (!drawing && ring.length <= 3)) return;
                  e.preventDefault();
                  onRing(ring.filter((_, k) => k !== i));
                }} />
            );
          })}
          {/* In the map's own corner, so that it always sits above the credits, however many lines they take. */}
          {createPortal(
            <div className="plan-foot">
              {down === base && <TilesDown />}
              <p className="plan-ground" role="status">{flat ? t("plan.3d.flat") : ""}</p>
              <button type="button" className="plan-tilt" aria-pressed={leaning}
                onClick={() => map.easeTo({ pitch: leaning ? 0 : LEAN, bearing: leaning ? 0 : -20, duration: 900 })}>
                {t("plan.tilt")}
              </button>
            </div>,
            map.getContainer().querySelector(".maplibregl-ctrl-bottom-right")!,
          )}
        </>
      )}
    </>
  );
}
