"use client";

import { useCallback, useEffect, useState } from "react";

import { useI18n } from "@/components/I18nProvider";
import { WEEDS } from "@/lib/weeds";
import { useScene } from "./useScene";

/** Five weeds and an innocent in a police line-up, with what our detector really scores on each. */
export function WeedLineup() {
  const { t, lang } = useI18n();
  const [chosen, setChosen] = useState(0);
  const load = useCallback(
    (host: HTMLElement) => import("@/lib/three/lineup-scene").then((m) => m.createLineupScene(host, setChosen)),
    [],
  );
  const { host, scene, ready } = useScene(load);
  useEffect(() => {
    if (ready) scene.current?.choose(chosen);
  }, [scene, ready, chosen]);

  const { id, ap50, verdict } = WEEDS[chosen];
  const score = new Intl.NumberFormat(lang === "fr" ? "fr-CA" : "en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  return (
    <div className="lineup">
      <div ref={host} className={`lineup-canvas${ready ? " ready" : ""}`} role="img" aria-label={t("home.lineup.alt")} />
      <div className="lineup-names" role="group" aria-label={t("home.lineup.pick")}>
        {WEEDS.map((w, i) => (
          <button key={w.id} type="button" aria-pressed={i === chosen} onClick={() => setChosen(i)}>
            <b>{i + 1}</b> {t(`home.weed.${w.id}`)}
          </button>
        ))}
      </div>
      <div className="lineup-card" aria-live="polite">
        <div>
          <h3>{t(`home.weed.${id}`)}</h3>
          <p className="latin" lang="la">{t(`home.weed.${id}.latin`)}</p>
        </div>
        <p>{t(`home.weed.${id}.d`)}</p>
        <div>
          <p className={`stamp ${verdict}`} key={id}>{t(`home.verdict.${verdict}`)}</p>
          {ap50 !== null && <p className="lineup-score">{t("home.lineup.score", { n: score.format(ap50) })}</p>}
          <p className="lineup-why">{t(`home.verdict.${verdict}.d`)}</p>
        </div>
      </div>
    </div>
  );
}
