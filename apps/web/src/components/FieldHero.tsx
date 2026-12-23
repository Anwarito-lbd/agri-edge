"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";

import { useI18n } from "@/components/I18nProvider";
import picture from "@/lib/field-picture.json";

type Eye = { x: number; y: number; r: number };
type Shot = { width: number; height: number; eyes: Eye[][]; lens: number[] };

/**
 * The homepage picture: a Blender render of the aircraft as designed, over a canola field
 * (mechanical/blender_field.py). The weeds are rendered with blank eyeballs; their pupils are drawn
 * here so they can watch the pointer, and the aircraft picks out whichever weed is pointed at.
 */
export function FieldHero() {
  const { t } = useI18n();
  return (
    <div className="field-pic" role="img" aria-label={t("home.scene.alt")}>
      <picture>
        <source media="(max-width: 900px)" srcSet="/models/field-hero-tall-1200.webp" />
        <img src="/models/field-hero-2560.webp" srcSet="/models/field-hero-1440.webp 1440w, /models/field-hero-2560.webp 2560w" sizes="100vw" alt="" fetchPriority="high" />
      </picture>
      <Watchers shot={picture.wide} className="wide" />
      <Watchers shot={picture.tall} className="tall" />
      <picture className="field-drone">
        <source media="(max-width: 900px)" srcSet="/models/field-hero-tall-drone-1200.webp" />
        <img src="/models/field-hero-drone-2560.webp" srcSet="/models/field-hero-drone-1440.webp 1440w, /models/field-hero-drone-2560.webp 2560w" sizes="100vw" alt="" />
      </picture>
    </div>
  );
}

function Watchers({ shot, className }: { shot: Shot; className: string }) {
  const { width: W, height: H } = shot;
  const svg = useRef<SVGSVGElement>(null);
  const [look, setLook] = useState({ x: shot.lens[0] * W, y: shot.lens[1] * H });
  const [spotted, setSpotted] = useState(0);
  const weeds = shot.eyes.map((pair) => {
    const x = ((pair[0].x + pair[1].x) / 2) * W;
    const y = ((pair[0].y + pair[1].y) / 2) * H;
    return { x, y, size: pair[0].r * W * 5.4 };
  });

  useEffect(() => {
    let frame = 0;
    const move = (e: PointerEvent) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const toPicture = svg.current?.getScreenCTM()?.inverse();
        if (!toPicture) return;
        const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(toPicture);
        setLook({ x: p.x, y: p.y });
        const near = weeds.findIndex((w) => Math.abs(p.x - w.x) < w.size * 1.2 && Math.abs(p.y - w.y) < w.size * 1.2);
        if (near >= 0) setSpotted(near);
      });
    };
    window.addEventListener("pointermove", move, { passive: true });
    window.addEventListener("pointerdown", move, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerdown", move);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `weeds` is derived from the constant `shot`
  }, []);

  const [lx, ly] = [shot.lens[0] * W, shot.lens[1] * H];
  const w = weeds[spotted];
  const box = { left: w.x - w.size, right: w.x + w.size, top: w.y - w.size * 0.75, bottom: Math.min(w.y + w.size * 1.25, H * 0.985) };
  const c = w.size * 0.45;
  const corners = [
    `M${box.left} ${box.top + c}V${box.top}H${box.left + c}`, `M${box.right - c} ${box.top}H${box.right}V${box.top + c}`,
    `M${box.right} ${box.bottom - c}V${box.bottom}H${box.right - c}`, `M${box.left + c} ${box.bottom}H${box.left}V${box.bottom - c}`,
  ].join("");

  return (
    <svg ref={svg} className={className} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMaxYMax slice" aria-hidden="true" focusable="false">
      <g className="spot" key={spotted} style={{ "--w": `${W / 340}px` } as CSSProperties}>
        <path className="beam" d={`M${lx} ${ly}L${box.left} ${box.top}H${box.right}Z`} />
        <path className="box" d={corners} />
      </g>
      {shot.eyes.flat().map((e, i) => {
        const [x, y, r] = [e.x * W, e.y * H, e.r * W];
        const [dx, dy] = [look.x - x, look.y - y];
        const reach = Math.min(1, Math.hypot(dx, dy) / (r * 6)) * r * 0.42;
        const a = Math.atan2(dy, dx);
        return <circle key={i} cx={x + Math.cos(a) * reach} cy={y + Math.sin(a) * reach} r={r * 0.48} />;
      })}
    </svg>
  );
}
