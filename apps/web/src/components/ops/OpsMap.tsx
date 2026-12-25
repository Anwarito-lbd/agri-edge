"use client";

import { useEffect, useMemo } from "react";
import {
  MapContainer,
  Popup,
  Polygon,
  Polyline,
  CircleMarker,
  Tooltip,
  useMap,
  useMapEvents,
} from "react-leaflet";
import L, { type LatLngExpression } from "leaflet";
import { BasemapTiles } from "@/components/BasemapTiles";
import { useI18n } from "@/components/I18nProvider";
import { boxAround, colourFor, describe, dotLook, isGrouped, polygonsOf, SPRAY_LOOK } from "@/lib/map-layers";
import type { Feature, FeatureCollection, Geometry, SprayStatus } from "@/lib/ops-types";

type OpsFeatureProps = {
  name?: string;
  layer?: string;
  device_type?: string;
  synthetic?: boolean;
  [key: string]: unknown;
};

function FitGeo({ features }: { features: Feature[] }) {
  const map = useMap();
  useEffect(() => {
    const pts: [number, number][] = [];
    for (const f of features) {
      const g = f.geometry;
      if (!g) continue;
      if (g.type === "Point" && Array.isArray(g.coordinates)) {
        const [lng, lat] = g.coordinates as [number, number];
        pts.push([lat, lng]);
      } else if (g.type === "Polygon" && Array.isArray(g.coordinates)) {
        for (const ring of g.coordinates as [number, number][][]) {
          for (const [lng, lat] of ring) pts.push([lat, lng]);
        }
      } else if (g.type === "MultiPolygon" && Array.isArray(g.coordinates)) {
        for (const poly of g.coordinates as [number, number][][][]) {
          for (const ring of poly) {
            for (const [lng, lat] of ring) pts.push([lat, lng]);
          }
        }
      }
    }
    if (!pts.length) {
      map.setView([52.336, -106.082], 14, { animate: false });
      return;
    }
    const bounds = L.latLngBounds(pts.map(([lat, lng]) => [lat, lng]));
    // Room for the buttons along the top and the credits along the bottom.
    map.fitBounds(bounds, { animate: false, paddingTopLeft: [16, 60], paddingBottomRight: [16, 40] });
  }, [map, features]);
  return null;
}

/** Tells the page which part of the map is on screen, each time the reader moves or zooms it. */
function TellView({ onView }: { onView: (box: string) => void }) {
  const map = useMapEvents({
    moveend: () => {
      const b = map.getBounds();
      onView(boxAround({ west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth() }));
    },
  });
  return null;
}

export type LatLngTuple = [number, number];

export function OpsMap({
  geojson,
  focus = null,
  onView,
  className = "",
  flightLine = null,
  flightProgress = null,
  aircraft = null,
}: {
  geojson: FeatureCollection | null;
  /** Zoom to these instead of to everything. */
  focus?: Feature[] | null;
  onView?: (box: string) => void;
  className?: string;
  /** Demo only: the simulated survey path, its flown part, and the simulated aircraft position (lat, lng). */
  flightLine?: LatLngTuple[] | null;
  flightProgress?: LatLngTuple[] | null;
  aircraft?: LatLngTuple | null;
}) {
  const { t, say } = useI18n();
  const features = useMemo(() => geojson?.features ?? [], [geojson]);

  const polygons = useMemo(
    () =>
      features.filter(
        (f) =>
          f.geometry?.type === "Polygon" || f.geometry?.type === "MultiPolygon",
      ),
    [features],
  );
  const points = useMemo(
    () => features.filter((f) => f.geometry?.type === "Point"),
    [features],
  );
  // Full-size dots on a whole flight merge into one block and hide where the weeds are.
  const dot = points.length > 500 ? 3 : 8;
  /** On a crowded map, how each detection's dot looks, by its place in `points`. */
  const crowd = useMemo(() => {
    if (!isGrouped(points)) return null;
    const at = points.flatMap((f, i) => (f.properties?.source_layer === "detections" ? [i] : []));
    const looks = dotLook(at.map((i) => points[i]));
    return new Map(at.map((i, n) => [i, looks[n]]));
  }, [points]);

  return (
    <div className={`relative h-full w-full ${className}`}>
      <MapContainer
        center={[52.336, -106.082]}
        zoom={14}
        zoomSnap={0.25}
        scrollWheelZoom
        className="demo-map h-full min-h-[22rem] w-full"
        attributionControl
        style={{ height: "100%", width: "100%" }}
      >
        <BasemapTiles />
        {onView ? <TellView onView={onView} /> : null}
        <FitGeo features={focus ?? features} />

        {polygons.flatMap((f, i) => {
          const props = (f.properties || {}) as OpsFeatureProps;
          const color = colourFor(props);
          const scout = props.kind === "scout_patch";
          return polygonsOf(f.geometry as Geometry).map((rings, j) => {
            const positions = rings.map((ring) =>
              ring.map(([lng, lat]) => [lat, lng] as [number, number]),
            ) as LatLngExpression[][];
            return (
              <Polygon
                key={`${String(f.id ?? `poly-${i}`)}-${j}`}
                positions={positions}
                pathOptions={{
                  color,
                  weight: scout ? 3 : props.source_layer === "prescription" ? 0.5 : 2.5,
                  dashArray: scout ? "6 4" : undefined,
                  fillColor: color,
                  fillOpacity: scout ? 0.05 : props.rate === 0 ? 0 : Number(props.rate) > 0 ? 0.75 : 0.25,
                }}
              >
                <Popup>
                  <strong>{describe(f, say)}</strong>
                  {props.synthetic ? ` · ${t("map.synthetic")}` : ""}
                </Popup>
              </Polygon>
            );
          });
        })}

        {points.map((f, i) => {
          const props = (f.properties || {}) as OpsFeatureProps;
          const geom = f.geometry as Geometry;
          if (geom.type !== "Point" || !Array.isArray(geom.coordinates)) {
            return null;
          }
          const [lng, lat] = geom.coordinates as [number, number];
          const color = colourFor({ ...props, layer: props.layer || props.device_type });
          const look = crowd?.get(i);
          const spray = SPRAY_LOOK[props.status as SprayStatus];
          return (
            <CircleMarker
              key={String(f.id ?? `pt-${i}`)}
              center={[lat, lng]}
              radius={spray?.filled ? 12 : spray ? 8 : (look?.radius ?? dot)}
              pathOptions={
                spray && !spray.filled
                  ? { color, weight: 3, fillColor: "#fff", fillOpacity: 0.25, dashArray: props.status === "not_photographed" ? "4 3" : undefined }
                  : look
                  ? { stroke: false, fillColor: color, fillOpacity: look.opacity }
                  : { color: "#0B101C", weight: dot > 3 ? 1 : 0.5, fillColor: color, fillOpacity: 0.95 }
              }
            >
              {spray && props.stop != null ? (
                <Tooltip permanent direction="center" className={props.status === "still_there" ? "stop-no on-red" : "stop-no"}>{String(props.stop)}</Tooltip>
              ) : null}
              <Popup>
                <strong>{describe(f, say)}</strong>
                {props.synthetic ? ` · ${t("map.synthetic")}` : ""}
              </Popup>
            </CircleMarker>
          );
        })}
        {flightLine && flightLine.length > 1 ? (
          <Polyline positions={flightLine} pathOptions={{ color: "#fff", weight: 1.5, opacity: 0.8 }} />
        ) : null}
        {flightProgress && flightProgress.length > 1 ? (
          <Polyline positions={flightProgress} pathOptions={{ color: "#F5C400", weight: 4 }} />
        ) : null}
        {aircraft ? (
          <CircleMarker
            center={aircraft}
            radius={8}
            pathOptions={{ color: "#fff", weight: 2.5, fillColor: "#006EB0", fillOpacity: 1 }}
          >
            <Popup>
              <strong>{t("d.k4dacb97d")}</strong> · {t("map.synthetic")}
            </Popup>
          </CircleMarker>
        ) : null}
      </MapContainer>
    </div>
  );
}
