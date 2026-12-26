"use client";

import { useEffect, useRef, useState } from "react";

import { useI18n } from "@/components/I18nProvider";

const PASSES = 5;
const GAP = 52; // across the field, between passes
const EDGE = 26;
/** Weed patches: how far along the field (0 to 1), which pass finds them, how big. */
const PATCHES = [
  { along: 0.71, pass: 0, size: 1 },
  { along: 0.24, pass: 1, size: 1.25 },
  { along: 0.86, pass: 3, size: 0.9 },
  { along: 0.46, pass: 4, size: 1.1 },
] as const;
const PATCH = "M-15 -3C-17 -12 -8 -16 -2 -13C4 -18 13 -13 12 -6C18 -3 17 6 11 8C8 15 -1 14 -4 11C-12 14 -18 6 -15 -3Z";

/**
 * The signature drawing: an arpent, a long strip of land, and the passes that cover it. The passes are
 * laid one after another, each from the end the last one stopped at; then the patches get their boxes.
 * `length` is along the passes. Drawn twice, lying down for wide screens and standing up for phones.
 */
function Strip({ length, upright, className }: { length: number; upright: boolean; className: string }) {
  const across = EDGE * 2 + GAP * (PASSES - 1);
  const [w, h] = upright ? [across, length] : [length, across];
  const at = (along: number, over: number) => (upright ? `${over} ${along}` : `${along} ${over}`);
  // One end is cut on a slant, the way lots meet a river.
  const end = (over: number) => length - 14 - (over / across) * 46;
  const over = (i: number) => EDGE + i * GAP;
  const start = 34;
  const lot = `M${at(0, 0)}L${at(end(0) + 14, 0)}L${at(end(across) + 14, across)}L${at(0, across)}Z`;
  return (
    <svg className={className} viewBox={`0 0 ${w} ${h}`} aria-hidden="true" focusable="false">
      <defs>
        <pattern id={`rows-${className}`} width={upright ? 9 : 40} height={upright ? 40 : 9} patternUnits="userSpaceOnUse">
          <path d={upright ? "M4 0V40" : "M0 4H40"} className="row" />
        </pattern>
        <clipPath id={`lot-${className}`}><path d={lot} /></clipPath>
      </defs>
      <path className="crop" d={lot} />
      <path fill={`url(#rows-${className})`} d={lot} />
      <g clipPath={`url(#lot-${className})`}>
        {Array.from({ length: PASSES }, (_, i) => (
          <g key={i} style={{ "--i": i } as React.CSSProperties} className={i % 2 ? "back" : "out"}>
            <path className="seen-strip" d={`M${at(0, over(i))}L${at(length, over(i))}`} strokeWidth={GAP} />
          </g>
        ))}
      </g>
      {Array.from({ length: PASSES }, (_, i) => {
        // The slant shortens the next pass, so an outward one turns where that one begins.
        const y = over(i), stop = end(i % 2 || i === PASSES - 1 ? y : y + GAP) - 26;
        return (
          <g key={i} style={{ "--i": i } as React.CSSProperties} className={i % 2 ? "back" : "out"}>
            <path className="pass" d={`M${at(start, y)}L${at(stop, y)}`} />
            {i < PASSES - 1 && (
              <path className="turn" d={i % 2
                ? `M${at(start, y)}A${GAP / 2} ${GAP / 2} 0 0 ${upright ? 1 : 0} ${at(start, y + GAP)}`
                : `M${at(stop, y)}A${GAP / 2} ${GAP / 2} 0 0 ${upright ? 0 : 1} ${at(stop, y + GAP)}`} />
            )}
          </g>
        );
      })}
      {PATCHES.map((p, i) => (
        <g key={i} transform={`translate(${at(p.along * (length - 70), over(p.pass) + (p.pass === PASSES - 1 ? -12 : 12))}) scale(${p.size})`}>
          <g className="patch" style={{ "--i": i } as React.CSSProperties}>
            <path className="weed" d={PATCH} />
            <path className="mark" d="M-24 -14V-23H-15M15 -23H24V-14M24 14V22H15M-15 22H-24V14" />
          </g>
        </g>
      ))}
    </svg>
  );
}

export function FieldPasses() {
  const { t } = useI18n();
  const box = useRef<HTMLElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const watch = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      setSeen(true);
      watch.disconnect();
    }, { threshold: 0.4 });
    watch.observe(box.current!);
    return () => watch.disconnect();
  }, []);
  return (
    <figure ref={box} className={`passes${seen ? " flown-over" : ""}`} role="img" aria-label={t("home.passes.alt")}>
      <Strip length={1200} upright={false} className="lying" />
      <Strip length={350} upright className="standing" />
    </figure>
  );
}
