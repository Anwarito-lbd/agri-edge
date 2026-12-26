"use client";

import { useI18n } from "@/components/I18nProvider";
import { airframe } from "@/lib/airframe";
import type { Key } from "@/lib/i18n";

const { performance: perf, footprint_m: photo } = airframe;

/** Figures calculated by mechanical/airframe_spec.py. `digits` is how far each can be trusted. */
const FIGURES = {
  flight: { value: perf.endurance_min, digits: 0, unit: "min", label: "fig.flight" },
  area: { value: perf.ha_per_battery, digits: 0, unit: "ha", label: "fig.area" },
  detail: { value: perf.gsd_cm_px, digits: 1, unit: "cm", label: "fig.detail" },
  mass: { value: perf.auw_kg, digits: 1, unit: "kg", label: "fig.mass" },
  rate: { value: perf.coverage_ha_h, digits: 0, unit: "ha", label: "hw.num.rate" },
  photo: { value: photo[0] * photo[1], digits: 0, unit: "m²", label: "hw.num.photo" },
} as const satisfies Record<string, { value: number; digits: number; unit: string; label: Key }>;

export function Figures({ show }: { show: (keyof typeof FIGURES)[] }) {
  const { t, lang } = useI18n();
  return (
    <dl className="figures">
      {show.map((id) => {
        const f = FIGURES[id];
        const n = new Intl.NumberFormat(lang === "fr" ? "fr-CA" : "en-CA", { maximumFractionDigits: f.digits });
        return (
          <div key={id}>
            <dt>{t(f.label)}</dt>
            <dd>
              {n.format(f.value)} <small>{f.unit}</small>
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
