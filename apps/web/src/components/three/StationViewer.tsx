"use client";

import { useEffect, useRef, useState } from "react";

import { useI18n } from "@/components/I18nProvider";
import { wantsStill } from "@/lib/calm";
import { station, STATION_PARTS, type StationPart } from "@/lib/station";
import type { StationView, StationViewer as Viewer } from "@/lib/three/station-viewer";

const HINTS = { loading: "hw.view.loading", paused: "hw.view.paused", ready: "st.hint", failed: "hw.view.failed" } as const;
const VIEW_NAMES: StationView[] = ["corner", "side", "top"];

/** The charging station, turnable. It loads when the reader comes near it, or on a press if they asked for less motion. */
export function StationViewer() {
  const { t, lang } = useI18n();
  const host = useRef<HTMLDivElement>(null);
  const viewer = useRef<Viewer | null>(null);
  const [state, setState] = useState<"loading" | "paused" | "ready" | "failed">("loading");
  const [wanted, setWanted] = useState(false);
  const [part, setPart] = useState<StationPart | null>(null);
  const [folded, setFolded] = useState(false);

  useEffect(() => {
    if (!wanted && wantsStill()) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the preference exists only in the browser
      setState("paused");
      return;
    }
    let gone = false;
    const el = host.current!;
    const near = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      near.disconnect();
      import("@/lib/three/station-viewer")
        .then((m) => m.createStationViewer(el, setPart))
        .then((v) => {
          if (gone) return v.dispose();
          viewer.current = v;
          setState("ready");
        })
        .catch(() => {
          if (!gone) setState("failed");
        });
    }, { rootMargin: "500px 0px" });
    near.observe(el);
    return () => {
      gone = true;
      near.disconnect();
      viewer.current?.dispose();
      viewer.current = null;
    };
  }, [wanted]);

  useEffect(() => viewer.current?.setPart(part), [part, state]);
  useEffect(() => viewer.current?.setFolded(folded), [folded, state]);

  const n = new Intl.NumberFormat(lang === "fr" ? "fr-CA" : "en-CA");
  const numbers = {
    watts: n.format(station.panel_w), tilt: n.format(station.tilt_deg), kwh: n.format(station.battery_kwh),
    gust: n.format(station.fold_gust_kmh), gap: n.format(station.trailer_gap_m), flights: n.format(station.flights_wanted),
  };
  const off = state !== "ready";
  return (
    <div className="viewer station">
      <div className="viewer-stage">
        <div ref={host} className={`viewer-canvas ${state}`} role="img" aria-label={t("st.alt")} />
        <p className="viewer-hint" role="status">{t(HINTS[state])}</p>
        {state === "paused" && (
          <button type="button" className="btn btn-navy viewer-start" onClick={() => { setState("loading"); setWanted(true); }}>
            {t("hw.view.start")}
          </button>
        )}
      </div>

      <div className="viewer-panel">
        <h3 id="station-parts-h">{t("st.parts")}</h3>
        <div className="viewer-parts" role="group" aria-labelledby="station-parts-h">
          {STATION_PARTS.map((id) => (
            <button key={id} type="button" aria-pressed={part === id} onClick={() => setPart(part === id ? null : id)}>
              {t(`st.part.${id}`)}
            </button>
          ))}
        </div>
        <div className="viewer-detail" aria-live="polite">
          <h4>{t(part ? `st.part.${part}` : "st.part.all")}</h4>
          <p>{t(part ? `st.part.${part}.d` : "st.part.all.d", numbers)}</p>
        </div>
      </div>

      <div className="viewer-controls">
        <div className="viewer-views" role="group" aria-label={t("hw.view.angles")}>
          {VIEW_NAMES.map((v) => (
            <button key={v} type="button" disabled={off} onClick={() => viewer.current?.setView(v)}>
              {t(`hw.view.${v}`)}
            </button>
          ))}
        </div>
        <label className="viewer-check">
          <input type="checkbox" checked={folded} disabled={off} onChange={(e) => setFolded(e.target.checked)} />
          <span>{t("st.fold")}</span>
        </label>
      </div>
    </div>
  );
}
