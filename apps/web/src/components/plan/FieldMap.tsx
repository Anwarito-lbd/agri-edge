"use client";

import L from "leaflet";
import { useEffect, useMemo, useRef } from "react";
import { MapContainer, Marker, Polygon, Polyline, useMap, useMapEvents } from "react-leaflet";

import { BasemapTiles } from "@/components/BasemapTiles";
import { useI18n } from "@/components/I18nProvider";
import { centreOf, toLatLng, toLocal, type LatLng, type Plan } from "@/lib/planner";

const icon = (cls: string, size: number, html = "") =>
  L.divIcon({ className: cls, html, iconSize: [size, size], iconAnchor: [size / 2, size / 2] });
const CORNER = icon("corner", 32);
const FIRST = icon("corner first", 32);
const MOVE = icon("move-all", 44,
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3"/></svg>');
const MIDDLE = icon("corner middle", 26);

const along = (a: LatLng, b: LatLng, k: number): LatLng => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
const STEPS: Record<string, [number, number]> = { ArrowUp: [0, 10], ArrowDown: [0, -10], ArrowLeft: [-10, 0], ArrowRight: [10, 0] };

type Props = {
  ring: LatLng[];
  drawing: boolean;
  plan: Plan | null;
  /** Change `key` to move the map: to a ring, or to one point. */
  view: { key: number; to: LatLng[] };
  onRing: (ring: LatLng[]) => void;
  onDone: () => void;
  onCentre: (centre: LatLng) => void;
};

function Follow({ view, onCentre }: Pick<Props, "view" | "onCentre">) {
  const map = useMap();
  useEffect(() => {
    map.invalidateSize();
    if (view.to.length > 1) map.fitBounds(L.latLngBounds(view.to), { padding: [40, 40], animate: false });
    else if (view.to.length) map.setView(view.to[0], 14, { animate: false });
    const c = map.getCenter();
    onCentre([c.lat, c.lng]);
  }, [map, view, onCentre]);
  useEffect(() => {
    // The page scrolls past the map; the wheel zooms only once someone is using it.
    const box = map.getContainer();
    const on = () => map.scrollWheelZoom.enable();
    const off = () => map.scrollWheelZoom.disable();
    box.addEventListener("pointerdown", on);
    box.addEventListener("mouseleave", off);
    return () => {
      box.removeEventListener("pointerdown", on);
      box.removeEventListener("mouseleave", off);
    };
  }, [map]);
  return null;
}

function Clicks({ onCentre, onAdd }: { onCentre: Props["onCentre"]; onAdd: ((p: LatLng) => void) | null }) {
  useMapEvents({
    click: (e) => onAdd?.([e.latlng.lat, e.latlng.lng]),
    moveend: (e) => {
      const c = (e.target as L.Map).getCenter();
      onCentre([c.lat, c.lng]);
    },
  });
  return null;
}

/** The outline, which can be drawn and dragged, with the flight lines over it. */
export default function FieldMap({ ring, drawing, plan, view, onRing, onDone, onCentre }: Props) {
  const { t } = useI18n();
  const held = useRef<{ ring: LatLng[]; from: LatLng } | null>(null);
  const shift = (from: LatLng[], a: LatLng, b: LatLng) => {
    const [x, y] = toLocal(b, a);
    onRing(from.map((p) => {
      const [px, py] = toLocal(p, a);
      return toLatLng([px + x, py + y], a);
    }));
  };
  const put = (i: number, p: LatLng) => onRing(ring.map((q, k) => (k === i ? p : q)));

  const strips = useMemo(() => {
    if (!plan) return [];
    const out: { points: LatLng[]; battery: number }[] = [];
    plan.lines.forEach((l, i) => {
      const battery = plan.battery[i];
      if (!out.length || out[out.length - 1].battery !== battery) out.push({ points: [], battery });
      out[out.length - 1].points.push(toLatLng(l.a, plan.origin), toLatLng(l.b, plan.origin));
    });
    return out;
  }, [plan]);

  return (
    <MapContainer
      center={view.to[0] ?? [51.6, -113.3]}
      zoom={14}
      scrollWheelZoom={false}
      className={`demo-map${drawing ? " drawing" : ""}`}
    >
      <BasemapTiles />
      <Follow view={view} onCentre={onCentre} />
      <Clicks onCentre={onCentre} onAdd={drawing ? (p) => onRing([...ring, p]) : null} />

      {drawing ? (
        <Polyline positions={ring} pathOptions={{ color: "#fff", weight: 3, dashArray: "8 6" }} />
      ) : (
        <Polygon positions={ring} interactive={false} pathOptions={{ color: "#fff", weight: 3, fillColor: "#173D68", fillOpacity: 0.22 }} />
      )}
      {strips.map((s, i) => (
        <Polyline key={i} positions={s.points} interactive={false}
          pathOptions={{ color: s.battery % 2 ? "#FFFFFF" : "#F5C400", weight: 2, opacity: 0.95 }} />
      ))}
      {strips.length > 1 && strips.map((s, i) => (
        <Marker key={`n${i}`} position={along(s.points[0], s.points[1], 0.1)} interactive={false} keyboard={false}
          icon={icon(`battery-no${s.battery % 2 ? " odd" : ""}`, 26, String(s.battery + 1))} />
      ))}

      {!drawing && ring.length > 2 && (
        <Marker
          position={centreOf(ring)} icon={MOVE} draggable title={t("plan.move")} alt={t("plan.move")}
          eventHandlers={{
            dragstart: () => {
              held.current = { ring, from: centreOf(ring) };
            },
            drag: (e) => {
              const q = (e.target as L.Marker).getLatLng();
              if (held.current) shift(held.current.ring, held.current.from, [q.lat, q.lng]);
            },
            keydown: (e) => {
              const step = STEPS[e.originalEvent.key];
              if (!step) return;
              e.originalEvent.preventDefault();
              e.originalEvent.stopPropagation();
              const c = centreOf(ring);
              shift(ring, c, toLatLng(step, c));
            },
          }}
        />
      )}
      {!drawing && ring.map((p, i) => (
        <Marker
          key={`m${i}-${ring.length}`} position={along(p, ring[(i + 1) % ring.length], 0.5)} icon={MIDDLE} draggable keyboard={false}
          eventHandlers={{
            dragend: (e) => {
              const q = (e.target as L.Marker).getLatLng();
              onRing([...ring.slice(0, i + 1), [q.lat, q.lng], ...ring.slice(i + 1)]);
            },
          }}
        />
      ))}
      {ring.map((p, i) => (
        <Marker
          key={`c${i}-${ring.length}`} position={p} icon={drawing && i === 0 && ring.length > 2 ? FIRST : CORNER} draggable
          title={t("plan.corner", { n: i + 1 })} alt={t("plan.corner", { n: i + 1 })}
          eventHandlers={{
            click: () => {
              if (drawing && i === 0 && ring.length > 2) onDone();
            },
            drag: (e) => {
              const q = (e.target as L.Marker).getLatLng();
              put(i, [q.lat, q.lng]);
            },
            keydown: (e) => {
              const key = e.originalEvent.key;
              const step = STEPS[key];
              if (step) {
                e.originalEvent.preventDefault();
                e.originalEvent.stopPropagation(); // the arrows would also pan the map
                put(i, toLatLng(step, p));
              } else if ((key === "Delete" || key === "Backspace") && (drawing || ring.length > 3)) {
                e.originalEvent.preventDefault();
                onRing(ring.filter((_, k) => k !== i));
              }
            },
          }}
        />
      ))}
    </MapContainer>
  );
}
