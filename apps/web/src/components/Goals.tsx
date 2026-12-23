"use client";

import { useI18n } from "@/components/I18nProvider";

const GOALS = ["canola", "crop", "kochia", "sky", "navy"] as const;

/** Our goals as fields seen from the air: one field, one colour, one goal. */
export function Goals() {
  const { t } = useI18n();
  return (
    <div className="quilt">
      <ul>
        {GOALS.map((g) => (
          <li key={g} className={g}>
            <h3>{t(`home.goal.${g}`)}</h3>
            <p>{t(`home.goal.${g}.d`)}</p>
            <p className="quilt-colour">{t(`home.goal.${g}.colour`)}</p>
          </li>
        ))}
      </ul>
      {/* The aircraft's shadow crosses the fields as the page scrolls. */}
      <svg className="quilt-shadow" viewBox="-60 -60 120 120" aria-hidden="true" focusable="false">
        <path d="M-32-32L32 32M32-32L-32 32" fill="none" stroke="currentColor" strokeWidth="6" />
        <rect x="-15" y="-11" width="30" height="22" rx="5" />
        {[[-32, -32], [32, -32], [-32, 32], [32, 32]].map(([x, y]) => <circle key={`${x}${y}`} cx={x} cy={y} r="21" opacity=".55" />)}
      </svg>
    </div>
  );
}
