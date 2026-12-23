"use client";

import { useEffect, useRef, useState } from "react";

import { useI18n } from "@/components/I18nProvider";
import { PART_IDS, type PartId } from "@/lib/airframe";
import type { DroneViewer, ViewName } from "@/lib/three/drone-viewer";

const VIEW_NAMES: ViewName[] = ["corner", "front", "side", "top", "under"];

/** The aircraft, turnable. The part buttons do everything a click on the model does. */
export function AirframeViewer() {
  const { t } = useI18n();
  const host = useRef<HTMLDivElement>(null);
  const viewer = useRef<DroneViewer | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  const [part, setPart] = useState<PartId | null>(null);
  const [explode, setExplode] = useState(0);
  const [pyramid, setPyramid] = useState(false);

  useEffect(() => {
    let gone = false;
    const el = host.current!;
    import("@/lib/three/drone-viewer")
      .then((m) => m.createDroneViewer(el, (p) => setPart(p)))
      .then((v) => {
        if (gone) return v.dispose();
        viewer.current = v;
        setState("ready");
      })
      .catch(() => {
        if (!gone) setState("failed");
      });
    return () => {
      gone = true;
      viewer.current?.dispose();
      viewer.current = null;
    };
  }, []);

  useEffect(() => viewer.current?.setPart(part), [part, state]);
  useEffect(() => viewer.current?.setExplode(explode / 100), [explode, state]);
  useEffect(() => viewer.current?.setPyramid(pyramid), [pyramid, state]);

  const off = state !== "ready";
  return (
    <div className="viewer">
      <div className="viewer-stage">
        <div ref={host} className={`viewer-canvas ${state}`} role="img" aria-label={t("hw.view.alt")} />
        <p className="viewer-hint" role="status">
          {t(state === "ready" ? "hw.view.hint" : state === "failed" ? "hw.view.failed" : "hw.view.loading")}
        </p>
      </div>

      <div className="viewer-panel">
        <h2 id="parts-h">{t("hw.parts.title")}</h2>
        <div className="viewer-parts" role="group" aria-labelledby="parts-h">
          {PART_IDS.map((id) => (
            <button key={id} type="button" aria-pressed={part === id} onClick={() => setPart(part === id ? null : id)}>
              {t(`hw.part.${id}`)}
            </button>
          ))}
        </div>
        <div className="viewer-detail" aria-live="polite">
          <h3>{t(part ? `hw.part.${part}` : "hw.part.all")}</h3>
          <p>{t(part ? `hw.part.${part}.d` : "hw.part.all.d")}</p>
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
        <label className="viewer-slider">
          <span>{t("hw.view.explode")}</span>
          <input
            type="range" min={0} max={100} value={explode} disabled={off}
            onChange={(e) => setExplode(Number(e.target.value))}
          />
        </label>
        <label className="viewer-check">
          <input type="checkbox" checked={pyramid} disabled={off} onChange={(e) => setPyramid(e.target.checked)} />
          <span>{t("hw.view.pyramid")}</span>
        </label>
      </div>
    </div>
  );
}
