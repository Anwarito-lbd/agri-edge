"use client";

import { useRef, useState } from "react";
import { TileLayer, WMSTileLayer } from "react-leaflet";

import { useI18n } from "@/components/I18nProvider";
import { BASEMAPS, CROP_COLOURS, CROP_YEAR, TILE_FAILURE_THRESHOLD, type BasemapId } from "@/lib/basemap";

/**
 * The basemap, the switch between them, and what the map does when one cannot load.
 *
 * If several tiles fail and none has loaded, the map keeps its neutral background and the drawn
 * features, and says so in a note. Render inside a <MapContainer>.
 */
export function BasemapTiles({ demo }: { demo: boolean }) {
  const { t } = useI18n();
  const [chosen, setChosen] = useState<BasemapId | null>(null);
  const id = chosen ?? (demo ? "satellite" : "street");
  const choices: BasemapId[] = demo ? ["satellite", "crops", "street"] : ["street", "crops"];

  return (
    <>
      <Tiles key={id} id={id} />
      <div className="basemap-ui">
        <div role="group" aria-label={t("map.base")}>
          {choices.map((c) => (
            <button key={c} type="button" aria-pressed={c === id} onClick={() => setChosen(c)}>
              {t(`map.base.${c}`)}
            </button>
          ))}
        </div>
        {id === "crops" && (
          <ul aria-label={t("map.crops", { year: CROP_YEAR })}>
            {(Object.keys(CROP_COLOURS) as (keyof typeof CROP_COLOURS)[]).map((c) => (
              <li key={c}>
                <i style={{ background: CROP_COLOURS[c] }} aria-hidden="true" />
                {t(`map.crop.${c}`)}
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}

function Tiles({ id }: { id: BasemapId }) {
  const { t } = useI18n();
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
      {down ? (
        <div
          role="status"
          className="absolute bottom-6 left-3 z-[1000] max-w-[16rem] border border-border bg-white/95 px-3 py-2 text-xs text-ink shadow-sm"
        >
          {t("map.tilesDown")}
        </div>
      ) : null}
    </>
  );
}
