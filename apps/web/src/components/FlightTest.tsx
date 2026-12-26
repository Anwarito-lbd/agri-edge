"use client";

import { useEffect, useRef, useState } from "react";

import { useI18n } from "@/components/I18nProvider";
import flown from "@/lib/flight-test.json";

type Case = keyof typeof flown.paths;
const FIELD = flown.field_m as [number, number][];
/** Metres from take-off to picture units: north is up. */
const at = ([x, y]: number[]) => `${x} ${900 - y}`;
const line = (points: number[][]) => `M${points.map(at).join("L")}`;
const AGL_M = 30;

/** The simulated test flight: the paths scripts/sitl_airframe.py recorded, and what they measured. */
export function FlightTest() {
  const { t, lang } = useI18n();
  const [air, setAir] = useState<Case>("calm");
  const [seen, setSeen] = useState(false);
  const map = useRef<SVGSVGElement>(null);
  useEffect(() => {
    const watch = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      setSeen(true);
      watch.disconnect();
    }, { threshold: 0.35 });
    watch.observe(map.current!);
    return () => watch.disconnect();
  }, []);

  const n = (value: number, digits = 0) =>
    new Intl.NumberFormat(lang === "fr" ? "fr-CA" : "en-CA", { maximumFractionDigits: digits }).format(value);
  const { survey, home } = flown.paths[air];
  const f = flown.flights[air];
  const wind = n(flown.wind_ms.wind * 3.6);
  const lean = flown.flights.wind.lean_p95_deg;
  const percent = (v: number) => new Intl.NumberFormat(lang === "fr" ? "fr-CA" : "en-CA", { style: "percent" }).format(v);
  const figures = [
    [`${n(f.minutes)} min`, t("pg.flight.minutes")],
    [`${n(f.area_ha)} ha`, t("pg.flight.area")],
    [percent(f.battery_left), t("pg.flight.left")],
    [`${n(f.lean_p95_deg)}°`, t("pg.flight.lean")],
  ];

  return (
    <div className="flight">
      <div>
        <h2 id="flight-h">{t("pg.flight.title")}</h2>
        <p>{t("pg.flight.p")}</p>
        <div className="flight-pick" role="group" aria-label={t("pg.flight.pick")}>
          {(["calm", "wind"] as const).map((c) => (
            <button key={c} type="button" aria-pressed={air === c} onClick={() => setAir(c)}>
              {c === "calm" ? t("pg.flight.calm") : t("pg.flight.wind", { n: wind })}
            </button>
          ))}
        </div>
        <dl className="flight-figures" aria-live="polite">
          {figures.map(([value, label]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        <p>{t("pg.flight.ends")} {t("pg.flight.learn", { n: wind, deg: n(lean), m: n(AGL_M * Math.tan((lean * Math.PI) / 180)) })}</p>
      </div>
      <figure>
        <svg ref={map} viewBox="0 0 900 900" role="img" aria-label={t("pg.flight.alt")} className={seen ? "seen" : undefined}>
          <rect className="ground" width="900" height="900" />
          <path className="road" d="M0 885H900M15 0V900" />
          <path className="crop" d={`${line(FIELD)}Z`} />
          <path className="swath" d={line(survey)} key={`s-${air}`} style={{ strokeWidth: 41 }} />
          <path className="survey" d={line(survey)} key={`l-${air}`} />
          <path className="crop cover" d={`${line(FIELD)}Z`} key={`c-${air}`} aria-hidden="true" />
          <path className="home" d={line(home)} key={`h-${air}`} />
          <circle cx={0} cy={900} r="26" className="pad" />
          {air === "wind" && <path className="gusts" d="M70 120h150m-28-22l28 22-28 22M70 190h100m-28-22l28 22-28 22" />}
        </svg>
        <figcaption>
          <span><i className="k-survey" aria-hidden="true" />{t("pg.flight.survey")}</span>
          <span><i className="k-home" aria-hidden="true" />{t("pg.flight.home")}</span>
          {air === "wind" && <span>{t("pg.flight.fromwest")}</span>}
        </figcaption>
      </figure>
      <p className="note">{t("pg.flight.note")}</p>
    </div>
  );
}
