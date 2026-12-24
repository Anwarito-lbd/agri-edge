"use client";

import { useState } from "react";

import { useI18n } from "@/components/I18nProvider";
import { SPRAY_LOOK, SPRAY_ORDER } from "@/lib/map-layers";
import { opsGet } from "@/lib/ops-api";
import type { SprayReport, SprayStatus } from "@/lib/ops-types";

/** The mark a place gets on the map, for the legend and the counts. */
export function SprayMark({ status }: { status: SprayStatus }) {
  const { color, filled } = SPRAY_LOOK[status];
  return (
    <svg width="16" height="16" aria-hidden="true" style={{ flex: "none" }}>
      <circle cx="8" cy="8" r="6" fill={filled ? color : "none"} stroke={color} strokeWidth="2.5" strokeDasharray={status === "not_photographed" ? "3 2" : undefined} />
    </svg>
  );
}

/** "Did the spray work?": asks the station to compare the flights either side of a date. */
export function SprayCheck({ field, demo, report, onReport }: {
  field: string;
  /** The sample station has one made-up spraying, so there is no date to ask for. */
  demo: boolean;
  report: SprayReport | null;
  onReport: (report: SprayReport | null) => void;
}) {
  const { t, say } = useI18n();
  const [when, setWhen] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function compare(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const q = new URLSearchParams();
    if (field) q.set("field", field);
    if (!demo) q.set("sprayed", new Date(when).toISOString());
    const res = await opsGet<SprayReport>(`patches/compare?${q}`);
    setBusy(false);
    if (res.ok) onReport(res.data);
    else setError(res.error);
  }

  return (
    <section className="panel" aria-labelledby="spray-h">
      <header>
        <h2 id="spray-h">{t("spray.title")}</h2>
      </header>
      <div className="pb">
        <form className="spray" onSubmit={compare}>
          <p>{t(demo ? "spray.demo" : "spray.how")}</p>
          {demo ? null : (
            <label>
              {t("spray.when")}
              <input type="datetime-local" required value={when} onChange={(e) => setWhen(e.target.value)} />
            </label>
          )}
          <button type="submit" className="btn-sm" disabled={busy}>
            {t(busy ? "common.loading" : "spray.go")}
          </button>
        </form>
        <div aria-live="polite">
          {error ? <p className="spray-note">{t("common.error", { error })}</p> : null}
          {report && !error ? (
            !report.before || !report.after ? (
              <p className="spray-note">{t(report.before ? "spray.noAfter" : "spray.noBefore")}</p>
            ) : (
              <>
                <ul className="spray-counts">
                  {SPRAY_ORDER.filter((s) => s !== "unknown_before" || report.counts[s]).map((s) => (
                    <li key={s}>
                      <SprayMark status={s} />
                      <span>{say(SPRAY_LOOK[s].name)}</span>
                      <b>{report.counts[s]}</b>
                    </li>
                  ))}
                </ul>
                <p className="spray-note">{t("spray.notDead")}</p>
                {report.warnings.includes("flown_higher") ? <p className="spray-note">{t("spray.higher")}</p> : null}
              </>
            )
          ) : null}
        </div>
      </div>
    </section>
  );
}
