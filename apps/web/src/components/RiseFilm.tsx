"use client";

import Link from "next/link";
import { useRef, useState } from "react";

import { useI18n } from "@/components/I18nProvider";
import { fade, useFilm } from "@/components/useFilm";
import film from "@/lib/film.json";

/** Slow while the weeds are still hidden, and still at the end so there is time to read. */
const pace = (at: number) => (at < 0.25 ? at / 2 : 0.125 + ((at - 0.25) * 0.875) / 0.67);

/** When each caption is on screen, as fractions of the section: starts, fully in, starts to go, gone. */
const CAPTIONS = [
  { id: "ground", when: [0.15, 0.21, 0.42, 0.5] },
  { id: "found", when: [0.81, 0.87, 1.1, 1.2] },
] as const;
/** The first frame with all five patches well inside the picture. */
const BOXES_FROM = 81;

/**
 * The top of the homepage: one camera move from inside the canola to straight above it
 * (mechanical/blender_film.py). The weeds cannot be seen from the ground and can from the air.
 */
export function RiseFilm() {
  const { t, lang } = useI18n();
  const intro = useRef<HTMLDivElement>(null);
  const words = useRef<(HTMLLIElement | null)[]>([]);
  const stage = useRef<HTMLDivElement>(null);
  const [frame, setFrame] = useState(0);
  const { section, canvas, portrait } = useFilm({
    cut: (p) => (p ? "tall" : "wide"),
    count: film.height.length,
    stills: [0, 40, 95],
    pace,
    onMove(at, f) {
      setFrame(f);
      const hello = 1 - Math.min(1, Math.max(0, (at - 0.02) / 0.13));
      intro.current!.style.opacity = String(hello);
      intro.current!.style.transform = `translateY(${(hello - 1) * 40}px)`;
      intro.current!.style.pointerEvents = hello < 0.4 ? "none" : "";
      stage.current!.style.setProperty("--gauge", String(1 - hello));
      let shade = 0;
      CAPTIONS.forEach((c, i) => {
        const on = fade(at, c.when);
        if (c.id !== "found" || portrait) shade = Math.max(shade, on); // on wide screens that one has its own panel
        const el = words.current[i]!;
        el.style.opacity = String(on);
        el.style.translate = `0 ${(1 - on) * 24}px`;
      });
      stage.current!.style.setProperty("--shade", String(shade));
    },
  });

  const cut = film[portrait ? "tall" : "wide"];
  const [W, H] = cut.size;
  const metres = new Intl.NumberFormat(lang === "fr" ? "fr-CA" : "en-CA", { maximumFractionDigits: 0 }).format(film.height[frame]);

  return (
    <section ref={section} className="rise" aria-labelledby="h1">
      <div ref={stage} className="rise-stage">
        <div className="rise-picture" role="img" aria-label={t("film.alt")}>
          <picture>
            <source media="(max-aspect-ratio: 4/5)" srcSet="/film/tall/000.webp" />
            <img src="/film/wide/000.webp" alt="" fetchPriority="high" />
          </picture>
          <canvas ref={canvas} />
          <svg className={frame >= BOXES_FROM ? "on" : undefined} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
            {cut.patches[frame].map((b, i) => b && (
              <g key={i} style={{ transitionDelay: `${i * 90}ms` }}>
                <rect x={b[0] * W} y={b[1] * H} width={(b[2] - b[0]) * W} height={(b[3] - b[1]) * H} />
              </g>
            ))}
          </svg>
        </div>
        <div className="wrap">
          <div ref={intro} className="rise-intro" onFocus={() => frame > 4 && window.scrollTo({ top: 0 })}>
            <h1 className="display" id="h1">{t("home.title")}</h1>
            <p className="lede">{t("home.lede")}</p>
            <p className="rise-status">{t("home.status")}</p>
            <div className="btn-row">
              <Link href="/plan" className="btn btn-canola">{t("home.plan.cta")}</Link>
              <a href="#drone" className="btn btn-secondary">{t("home.cta.aircraft")}</a>
            </div>
          </div>
          <ol className="rise-words">
            {CAPTIONS.map((c, i) => (
              <li key={c.id} className={`rise-${c.id}`} ref={(el) => { words.current[i] = el; }}>
                <h2>{t(`film.${c.id}`)}</h2>
                <p>{t(`film.${c.id}.d`)}</p>
              </li>
            ))}
          </ol>
        </div>
        <p className="rise-height" aria-hidden="true">
          <span>{t("film.height")}</span>
          <b>{metres} m</b>
        </p>
        <p className="rise-note">{t("film.note")}</p>
      </div>
    </section>
  );
}
