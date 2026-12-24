"use client";

import { useMotionValueEvent, useScroll } from "motion/react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import { useI18n } from "@/components/I18nProvider";
import type { PartId } from "@/lib/airframe";
import { wantsStill } from "@/lib/calm";
import film from "@/lib/film.json";
import type { DroneViewer } from "@/lib/three/drone-viewer";

/** Where each name stands beside the drone, as fractions of the picture. */
const LABELS = [
  { id: "gnss", side: "left", y: 0.13 },
  { id: "battery", side: "left", y: 0.33 },
  { id: "avionics", side: "left", y: 0.53 },
  { id: "rotors", side: "right", y: 0.2 },
  { id: "compute", side: "right", y: 0.62 },
  { id: "camera", side: "right", y: 0.8 },
] as const satisfies readonly { id: PartId; side: "left" | "right"; y: number }[];
type LabelId = (typeof LABELS)[number]["id"];
const EDGE = { left: 0.18, right: 0.82 };
/** The still picture is the last frame of the old opening film; it knows where its parts are. */
const STILL = film.open.parts.at(-1)! as unknown as Record<LabelId, [number, number]>;

/**
 * The drone as the homepage's centrepiece: the real design model, opened part by part by the scroll bar.
 * A picture stands in until the model is ready, and stays when the reader asked for less motion or data,
 * or the browser has no WebGL. The names are ordinary buttons in every case.
 */
export function DroneStage() {
  const { t } = useI18n();
  const section = useRef<HTMLElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const viewer = useRef<DroneViewer | null>(null);
  const lines = useRef<Partial<Record<LabelId, SVGLineElement | null>>>({});
  const pointers = useRef<SVGSVGElement>(null);
  const [mode, setMode] = useState<"waiting" | "live" | "still">("waiting");
  const [part, setPart] = useState<PartId | null>(null);
  const picked = useRef(false);

  const { scrollY } = useScroll();
  const open = useCallback(() => {
    if (!viewer.current || !section.current) return;
    const { top, height } = section.current.getBoundingClientRect();
    const screen = window.innerHeight;
    // On wide screens the stage stays put while the page moves past it. On phones it scrolls by, so it
    // opens on the way from the bottom of the screen to the top.
    const at = height > screen * 1.3 ? -top / (height - screen) : 1 - top / (screen * 0.75);
    // A picked part has to be in the open to be seen.
    viewer.current.setExplode(picked.current ? 1 : Math.min(1, Math.max(0, (at - 0.08) / 0.77)));
  }, []);
  useMotionValueEvent(scrollY, "change", open);

  useEffect(() => {
    const el = host.current!;
    let gone = false;
    const near = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      near.disconnect();
      if (wantsStill()) return setMode("still");
      import("@/lib/three/drone-viewer")
        .then((m) => m.createDroneViewer(el, {
          idle: false,
          zoom: false,
          turn: -0.5,
          onPick: setPart,
          onDraw(where, opened) {
            for (const { id } of LABELS) {
              const [x, y] = where(id);
              lines.current[id]?.setAttribute("x2", String(x * 100));
              lines.current[id]?.setAttribute("y2", String(y * 100));
            }
            pointers.current!.style.opacity = String(Math.min(1, Math.max(0, (opened - 0.45) / 0.35)));
          },
        }))
        .then((v) => {
          if (gone) return v.dispose();
          viewer.current = v;
          open();
          setMode("live");
        })
        .catch(() => {
          if (!gone) setMode("still");
        });
    }, { rootMargin: "500px 0px" });
    near.observe(el);
    return () => {
      gone = true;
      near.disconnect();
      viewer.current?.dispose();
      viewer.current = null;
    };
  }, [open]);

  useEffect(() => {
    picked.current = part !== null;
    viewer.current?.setPart(part);
    open();
  }, [part, mode, open]);

  const still = mode === "still" ? "047" : "000";

  return (
    <section ref={section} id="drone" className="drone" data-mode={mode} aria-labelledby="drone-h">
      <div className="drone-stage">
        <div className="wrap">
          <div className="drone-words">
            <h2 id="drone-h">{t("home.air.title")}</h2>
            <div className="drone-said" aria-live="polite">
              {part ? (
                <div key={part} className="appear">
                  <h3>{t(`hw.part.${part}`)}</h3>
                  <p>{t(`hw.part.${part}.d`)}</p>
                </div>
              ) : (
                <p>{t(mode === "still" ? "home.air.still" : "home.air.p")}</p>
              )}
            </div>
            <Link href="/hardware" className="link-cta">{t("home.air.link")}</Link>
          </div>
          <div className="drone-view">
            <div className="drone-picture" role="img" aria-label={t("home.air.alt")}>
              {/* Phones from before iOS 16 cannot open AVIF, so they get the WebP. */}
              <picture>
                <source type="image/avif" srcSet={`/film/open/${still}.avif`} />
                <img src={`/film/open/${still}.webp`} width={1500} height={1200} alt="" loading="lazy" />
              </picture>
              <div ref={host} className="drone-canvas" />
            </div>
            <svg ref={pointers} className="drone-lines" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" focusable="false">
              {LABELS.map(({ id, side, y }) => (
                <line key={id} ref={(el) => { lines.current[id] = el; }} className={part === id ? "on" : undefined}
                  x1={EDGE[side] * 100} y1={y * 100} x2={STILL[id][0] * 100} y2={STILL[id][1] * 100} />
              ))}
            </svg>
            <ul className="drone-names" aria-label={t("hw.parts.title")}>
              {LABELS.map(({ id, side, y }) => (
                <li key={id} className={side} style={{ top: `${y * 100}%` }}>
                  <button type="button" aria-pressed={part === id} onClick={() => setPart(part === id ? null : id)}>{t(`hw.part.${id}`)}</button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}
