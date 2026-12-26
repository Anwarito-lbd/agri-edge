"use client";

import { useI18n } from "@/components/I18nProvider";
import { CROP_COLOURS, CROP_YEAR, type BasemapId } from "@/lib/basemap";

const CHOICES: BasemapId[] = ["satellite", "crops", "street"];

/** Which picture lies under the map, and what the crop colours mean. */
export function BasemapSwitch({ id, onPick }: { id: BasemapId; onPick: (id: BasemapId) => void }) {
  const { t } = useI18n();
  return (
    <div className="basemap-ui">
      <div role="group" aria-label={t("map.base")}>
        {CHOICES.map((c) => (
          <button key={c} type="button" aria-pressed={c === id} onClick={() => onPick(c)}>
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
  );
}

/** Said when no tile will load. The drawing still shows, on a plain background. */
export function TilesDown() {
  const { t } = useI18n();
  return (
    <div
      role="status"
      className="absolute bottom-6 left-3 z-[1000] max-w-[16rem] border border-border bg-white/95 px-3 py-2 text-xs text-ink shadow-sm"
    >
      {t("map.tilesDown")}
    </div>
  );
}
