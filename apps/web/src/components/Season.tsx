"use client";

import type { ReactNode } from "react";

import { useI18n } from "@/components/I18nProvider";

const leaf = (x: number, y: number, w: number, h: number, turn: number) => (
  <path key={`${x},${y},${turn}`} d={`M0 0C${w * 0.3} ${-h} ${w * 0.8} ${-h} ${w} 0C${w * 0.8} ${h * 0.55} ${w * 0.3} ${h * 0.55} 0 0Z`} transform={`translate(${x} ${y}) rotate(${turn})`} />
);
const blooms = [[100, 34], [86, 46], [114, 47], [93, 58], [108, 60], [80, 64], [121, 66], [100, 72]];

/** One canola plant at five ages. The ground line is at y = 180. */
const PLANTS: ReactNode[] = [
  <g key="1"><ellipse className="grain" cx="100" cy="200" rx="11" ry="9" /><path className="stem" d="M100 208C98 216 103 220 100 228" /></g>,
  <g key="2"><path className="stem" d="M100 180V146" />{leaf(100, 148, 34, 15, -28)}{leaf(100, 148, 34, 15, -152)}</g>,
  <g key="3"><path className="stem" d="M100 180V120" />{leaf(100, 174, 62, 18, -14)}{leaf(100, 174, 62, 18, -166)}{leaf(100, 156, 54, 17, -42)}{leaf(100, 156, 54, 17, -138)}{leaf(100, 126, 38, 13, -76)}{leaf(100, 126, 34, 12, -112)}</g>,
  <g key="4"><path className="stem" d="M100 180V44M100 104L82 66M100 104L119 68" />{leaf(100, 172, 58, 16, -12)}{leaf(100, 172, 58, 16, -168)}{leaf(100, 144, 44, 13, -34)}{leaf(100, 144, 44, 13, -146)}<g className="bloom">{blooms.map(([x, y]) => <circle key={`${x}${y}`} cx={x} cy={y} r="9" />)}</g></g>,
  <g key="5" className="ripe"><path className="stem" d="M100 180V28M100 120L72 60M100 120L128 60M100 96L84 48M100 96L116 48" />{[[72, 60, -128], [78, 74, -168], [128, 60, -52], [122, 74, -12], [84, 48, -118], [116, 48, -62], [100, 30, -90], [100, 52, -150], [100, 52, -30], [100, 78, -160], [100, 78, -20]].map(([x, y, r]) => leaf(x, y, 34, 5, r))}</g>,
];

/** The project's stages as a growing season. Dashed plants have not grown yet. */
export function Season() {
  const { t } = useI18n();
  return (
    <ol className="season">
      {PLANTS.map((plant, i) => {
        const state = i < 2 ? "done" : i === 2 ? "next" : "later";
        const n = (i + 1) as 1 | 2 | 3 | 4 | 5;
        return (
          <li key={n} className={state}>
            <svg viewBox="0 0 200 240" aria-hidden="true" focusable="false">
              <rect className="soil" x="-40" y="180" width="280" height="60" />
              {plant}
            </svg>
            <p className="season-state">{t(`home.season.${state}`)}</p>
            <h3>{t(`home.season.${n}`)}</h3>
            <p>{t(`home.season.${n}.d`)}</p>
          </li>
        );
      })}
    </ol>
  );
}
