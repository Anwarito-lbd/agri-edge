"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

import { useI18n } from "@/components/I18nProvider";
import { useScene } from "./useScene";

const STEPS = [1, 2, 3, 4] as const;
const load = (host: HTMLElement) => import("@/lib/three/farm-scene").then((m) => m.createFarmScene(host));

/** Four steps in words; a toy farm beside them acts each one out as it is scrolled to. */
export function FarmStory({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const { host, scene, ready } = useScene(load);
  const list = useRef<HTMLOListElement>(null);
  const [step, setStep] = useState(0);

  useEffect(() => {
    let frame = 0;
    const read = () => {
      frame = 0;
      const items = Array.from(list.current!.children, (li) => li.getBoundingClientRect());
      // The reading line: below the middle beside the picture, at the bottom when the picture is on top.
      const beside = window.matchMedia("(min-width: 901px)").matches;
      const line = window.innerHeight * (beside ? 0.7 : 0.98);
      const at = items.findIndex((r) => line < r.bottom);
      const i = at < 0 ? items.length - 1 : at;
      const part = Math.min(0.999, Math.max(0, (line - items[i].top) / items[i].height));
      setStep(i);
      scene.current?.goTo(i + part);
    };
    const queue = () => {
      frame ||= requestAnimationFrame(read);
    };
    queue();
    window.addEventListener("scroll", queue, { passive: true });
    window.addEventListener("resize", queue);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", queue);
      window.removeEventListener("resize", queue);
    };
  }, [scene, ready]);

  return (
    <div className="story">
      <div className="story-head">{children}</div>
      <div className="story-stage">
        <div ref={host} className={`story-canvas${ready ? " ready" : ""}`} role="img" aria-label={t("home.flow.alt")} />
      </div>
      <ol ref={list} className="story-steps">
        {STEPS.map((n, i) => (
          <li key={n} className={i === step ? "on" : undefined}>
            <div>
              <h3>{t(`home.flow.${n}`)}</h3>
              <p>{t(`home.flow.${n}.d`)}</p>
              <p className="story-see">{t(`home.flow.${n}.see`)}</p>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
