"use client";

import Link from "next/link";

import { Figures } from "@/components/Figures";
import { useI18n } from "@/components/I18nProvider";
import { NextStep } from "@/components/NextStep";
import { AirframeViewer } from "@/components/three/AirframeViewer";
import { StationViewer } from "@/components/three/StationViewer";
import { airframe, CHECK_KEYS } from "@/lib/airframe";
import { station } from "@/lib/station";

/** Rough costs in Canadian dollars, [low, high]. */
const BUILD = [[400], [150], [1200, 2500], [750, 1950]] as const;

export function HardwareContent() {
  const { t, lang } = useI18n();
  const cost = (range: readonly number[]) => {
    const n = new Intl.NumberFormat(lang === "fr" ? "fr-CA" : "en-CA");
    const amount = range.map((v) => n.format(v)).join(" – ");
    return lang === "fr" ? `${amount} $ CA` : `C$${amount}`;
  };
  const number = (value: number, options?: Intl.NumberFormatOptions) =>
    new Intl.NumberFormat(lang === "fr" ? "fr-CA" : "en-CA", options).format(value);
  const flights = number(station.flights_wanted);
  return (
    <div className="v2 aircraft">
      <section className="aircraft-top">
        <div className="wrap">
          <h1>{t("hw.title")}</h1>
          <p className="lede">{t("hw.lede")}</p>
          <AirframeViewer />
        </div>
      </section>

      <section className="section" aria-labelledby="num-h">
        <div className="wrap">
          <div className="section-head">
            <h2 id="num-h">{t("hw.num.title")}</h2>
            <p>{t("hw.num.p")}</p>
          </div>
          <Figures show={["flight", "area", "rate", "detail", "photo", "mass"]} />
        </div>
      </section>

      <section className="section field" aria-labelledby="check-h">
        <div className="wrap checks">
          <div>
            <h2 id="check-h">{t("hw.check.title")}</h2>
            <p>{t("hw.check.p")}</p>
          </div>
          <ul className="check-list">
            {airframe.checks.filter((c) => c.pass).map((c) => (
              <li key={c.label}>
                <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                  <path d="M5 12.5l4.5 4.5L19 7.5" />
                </svg>
                <span>{t(CHECK_KEYS[c.label])}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="section" aria-labelledby="flight-h">
        <div className="wrap why">
          <h2 id="flight-h">{t("hw.flight.title")}</h2>
          <div>
            <p>{t("hw.flight.p")}</p>
            <Link href="/proof#flight-h" className="link-cta">{t("hw.flight.link")}</Link>
          </div>
        </div>
      </section>

      <section className="section ground" id="station" aria-labelledby="station-h">
        <div className="wrap">
          <div className="section-head">
            <h2 id="station-h">{t("st.title")}</h2>
            <p>{t("st.p")}</p>
          </div>
          <StationViewer />
          <dl className="figures station-figures">
            <div>
              <dt>{t("st.fig.sun", { flights })}</dt>
              <dd>{number(station.days_with_enough_sun, { style: "percent", maximumFractionDigits: 1 })}</dd>
            </div>
            <div>
              <dt>{t("st.fig.time", { flights })}</dt>
              <dd>{number(station.hours_with_three_packs, { maximumFractionDigits: 1 })} <small>h</small></dd>
            </div>
            <div>
              <dt>{t("st.fig.plug")}</dt>
              <dd>{number(Math.round(station.days_to_beat_yard_plug / 10) * 10)}</dd>
            </div>
          </dl>
          <p className="note">{t("st.note")}</p>
        </div>
      </section>

      <section className="section" aria-labelledby="build-h">
        <div className="wrap">
          <div className="section-head">
            <h2 id="build-h">{t("hw.build.title")}</h2>
            <p>{t("hw.build.p")}</p>
          </div>
          <ol className="build">
            {BUILD.map((range, i) => (
              <li key={i}>
                <h3>{t("hw.build.stage", { n: i + 1 })}</h3>
                <p>{t(`hw.build.${i as 0 | 1 | 2 | 3}`)}</p>
                <p className="build-cost">{cost(range)}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>
      <NextStep after="drone" />
    </div>
  );
}
