"use client";

import { useEffect, useRef, useState } from "react";

import { useI18n } from "@/components/I18nProvider";
import { drawWeed, shrink } from "@/components/plan/WeedPixels";
import { HEIGHT, PIXELS_NEEDED, pixelAt } from "@/lib/planner";

/** The picture shows this much ground, in cm. */
const GROUND_CM = 140;
const BIG = 1120;
const CASES = { seedling: { size: 5, height: HEIGHT.normal }, survivor: { size: 60, height: HEIGHT.after } } as const;

/** Bare ground early in the season, ripe crop once the weed has grown. */
function drawGround(g: CanvasRenderingContext2D, ripe: boolean) {
  g.fillStyle = ripe ? "#c9a75a" : "#8a7355";
  g.fillRect(0, 0, BIG, BIG);
  const strokes = ripe ? 2600 : 500;
  for (let i = 0; i < strokes; i++) {
    // The same scatter every time, so moving a slider changes only the camera.
    const x = (Math.sin(i * 12.9898) * 43758.5453) % 1, y = (Math.sin(i * 78.233) * 24634.6345) % 1;
    g.fillStyle = ripe ? ["#dcbd74", "#b18e45", "#e6cd8e"][i % 3] : ["#7b6549", "#9a8364"][i % 2];
    const px = Math.abs(x) * BIG, py = Math.abs(y) * BIG;
    if (ripe) g.fillRect(px, py, 5, 44);
    else g.fillRect(px, py, 16, 11);
  }
}

/** One weed at the camera's true resolution. Slide its size and the flying height. */
export function WeedSight() {
  const { t, lang } = useI18n();
  const [size, setSize] = useState<number>(CASES.survivor.size);
  const [height, setHeight] = useState<number>(CASES.survivor.height);
  const ref = useRef<HTMLCanvasElement>(null);
  const across = Math.round(size / pixelAt(height));
  const found = across >= PIXELS_NEEDED;

  useEffect(() => {
    const big = document.createElement("canvas");
    big.width = big.height = BIG;
    const g = big.getContext("2d")!;
    drawGround(g, size > 20);
    g.translate(BIG / 2, BIG / 2);
    const scale = ((size / GROUND_CM) * BIG) / 300;
    g.scale(scale, scale);
    drawWeed(g);
    shrink(big, ref.current!, Math.round(GROUND_CM / pixelAt(height)));
  }, [size, height]);

  const n = new Intl.NumberFormat(lang === "fr" ? "fr-CA" : "en-CA");
  const verdict = t(found ? "why.see.found" : "why.see.missed", { n: n.format(across) });
  const box = `${Math.min(96, ((size * 1.12) / GROUND_CM) * 100)}%`;
  return (
    <div className="sight">
      <div className="sight-view">
        <canvas ref={ref} role="img" aria-label={t("why.see.alt", { s: size, h: height, n: across })} />
        {found && <i style={{ width: box, height: box }} aria-hidden="true" />}
        <p>{t("why.see.scale")}</p>
      </div>
      <div className="sight-controls">
        <div className="sight-cases">
          {(Object.keys(CASES) as (keyof typeof CASES)[]).map((k) => (
            <button key={k} type="button" aria-pressed={size === CASES[k].size && height === CASES[k].height}
              onClick={() => { setSize(CASES[k].size); setHeight(CASES[k].height); }}>
              {t(`why.see.${k}`)}
            </button>
          ))}
        </div>
        <label htmlFor="sight-size">{t("why.see.size")} <b>{size} cm</b></label>
        <input id="sight-size" type="range" min={3} max={100} value={size} aria-valuetext={`${size} cm`}
          onChange={(e) => setSize(Number(e.target.value))} />
        <label htmlFor="sight-height">{t("plan.height")} <b>{height} m</b></label>
        <input id="sight-height" type="range" min={HEIGHT.min} max={HEIGHT.max} value={height} aria-valuetext={`${height} m`}
          onChange={(e) => setHeight(Number(e.target.value))} />
        <p className="sight-verdict" role="status">{verdict}</p>
        <p className="note">{t("why.see.note", { n: PIXELS_NEEDED })}</p>
      </div>
    </div>
  );
}
