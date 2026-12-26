"use client";

import { useRef, useState } from "react";
import { TileLayer, WMSTileLayer } from "react-leaflet";

import { BasemapSwitch, TilesDown } from "@/components/BasemapSwitch";
import { BASEMAPS, TILE_FAILURE_THRESHOLD, type BasemapId } from "@/lib/basemap";

/**
 * The basemap, the switch between them, and what the map does when one cannot load.
 *
 * If several tiles fail and none has loaded, the map keeps its neutral background and the drawn
 * features, and says so in a note. Render inside a <MapContainer>.
 */
export function BasemapTiles() {
  const [id, setChosen] = useState<BasemapId>("satellite");

  return (
    <>
      <Tiles key={id} id={id} />
      <BasemapSwitch id={id} onPick={setChosen} />
    </>
  );
}

function Tiles({ id }: { id: BasemapId }) {
  const failed = useRef(0);
  const loaded = useRef(0);
  const [down, setDown] = useState(false);
  const { host, path, attribution, maxNativeZoom } = BASEMAPS[id];
  const shared = {
    url: host + path,
    attribution,
    maxNativeZoom,
    maxZoom: 19,
    className: `tiles-${id}`,
    eventHandlers: {
      tileload: () => {
        loaded.current += 1;
        failed.current = 0;
        setDown(false);
      },
      tileerror: () => {
        failed.current += 1;
        if (loaded.current === 0 && failed.current >= TILE_FAILURE_THRESHOLD) setDown(true);
      },
    },
  };

  return (
    <>
      {id === "crops" ? <WMSTileLayer {...shared} params={{ layers: "", format: "png", transparent: true }} /> : <TileLayer {...shared} />}
      {down && <TilesDown />}
    </>
  );
}
