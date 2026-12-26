"use client";

import Image from "next/image";
import Link from "next/link";
import { useRef, useState } from "react";

import { useI18n } from "@/components/I18nProvider";
import { useFilm } from "@/components/useFilm";
import film from "@/lib/film.json";

const PARTS = ["gnss", "rotors", "battery", "avionics", "compute", "camera"] as const;
/** The names stand in two columns beside the aircraft; a line runs from each to its part. */
const LEFT = new Set<string>(["gnss", "battery", "avionics", "camera"]);
const COLUMN = { left: 0.2, right: 0.82 };
const { parts, size } = film.open;
const LAST = parts.length - 1;

/** The aircraft coming apart as the page scrolls, with a name on each main part (mechanical/blender_open.py). */
export function OpenFilm() {
  const { t } = useI18n();
  const names = useRef<HTMLUListElement>(null);
  const [frame, setFrame] = useState(0);
  const { section, canvas } = useFilm({
    cut: () => "open",
    count: parts.length,
    stills: [0, LAST],
    onMove(at, f) {
      setFrame(f);
      names.current!.style.opacity = String(Math.min(1, Math.max(0, (at - 0.5) / 0.25)));
    },
  });

  return (
    <section ref={section} className="open" aria-labelledby="air-h">
      <div className="open-stage">
        <div className="wrap">
          <div className="open-words">
            <h2 id="air-h">{t("home.air.title")}</h2>
            <p>{t("home.air.p")}</p>
            <Link href="/hardware" className="btn btn-canola">{t("home.air.link")}</Link>
          </div>
          <div className="open-picture" style={{ aspectRatio: `${size[0]} / ${size[1]}` }}>
            <Image src="/film/open/000.webp" width={size[0]} height={size[1]} alt={t("home.air.alt")} sizes="(max-width: 900px) 100vw, 62vw" />
            <canvas ref={canvas} aria-hidden="true" />
            <ul ref={names}>
              {PARTS.map((p) => {
                const [x, y] = parts[frame][p];
                const side = LEFT.has(p) ? "left" : "right";
                const from = Math.min(x, COLUMN[side]);
                return (
                  <li key={p} className={side} style={{ left: `${from * 100}%`, top: `${y * 100}%`, width: `${Math.abs(x - COLUMN[side]) * 100}%` }}>
                    <span>{t(`hw.part.${p}`)}</span>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}
