"use client";

import Image from "next/image";
import Link from "next/link";

import { Compare } from "@/components/Compare";
import { EndBand } from "@/components/EndBand";
import { useI18n } from "@/components/I18nProvider";
import { OpenFilm } from "@/components/OpenFilm";
import { RiseFilm } from "@/components/RiseFilm";
import flown from "@/lib/flight-test.json";

const FOUND = [
  { id: "weeds", photo: "/proof/photo_weeds_species_1.jpg", boxes: "/proof/pred_weeds_species_1.jpg", width: 1280, height: 853 },
  { id: "sheep", photo: "/proof/photo_sheep_1.jpg", boxes: "/proof/pred_sheep_1.jpg", width: 600, height: 600 },
] as const;

/** AP50 on each model's held-out test photos: models/*_CARD.md. */
const SCORES = [
  { id: "sheep", ap50: 0.905 },
  { id: "weed", ap50: 0.673 },
  { id: "species", ap50: 0.457 },
] as const;

const STEPS = [1, 2, 3, 4] as const;

const { calm } = flown.flights;
/** The calm simulated flight (scripts/sitl_airframe.py). */
const FLOWN = [
  { id: "minutes", value: calm.minutes, unit: "min" },
  { id: "area", value: calm.area_ha, unit: "ha" },
  { id: "line", value: calm.off_line_p95_m * 100, unit: "cm" },
  { id: "home", value: calm.landed_from_home_m * 100, unit: "cm" },
] as const;

export function HomeContent() {
  const { t, lang } = useI18n();
  const locale = lang === "fr" ? "fr-CA" : "en-CA";
  const score = new Intl.NumberFormat(locale, { minimumFractionDigits: 3 });
  const whole = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });

  return (
    <div className="v2 home">
      <RiseFilm />

      <section className="section home-after" aria-labelledby="after-h">
        <div className="wrap why">
          <h2 id="after-h">{t("home.after.title")}</h2>
          <div>
            <p>{t("home.after.p")}</p>
            <Link href="/why" className="link-cta">{t("home.after.link")}</Link>
          </div>
        </div>
      </section>

      <section className="section home-plan" aria-labelledby="plan-h">
        <div className="wrap">
          <div>
            <h2 id="plan-h">{t("home.plan.title")}</h2>
            <p>{t("home.plan.p")}</p>
            <Link href="/plan" className="btn btn-canola">{t("home.plan.cta")}</Link>
          </div>
          <Image src="/screens/plan.webp" width={1656} height={998} alt={t("home.plan.alt")} sizes="(max-width: 980px) 96vw, 800px" />
        </div>
      </section>

      <section className="section dark" aria-labelledby="found-h">
        <div className="wrap">
          <div className="section-head">
            <h2 id="found-h">{t("home.found.title")}</h2>
            <p>{t("home.found.p")}</p>
          </div>
          <div className="found">
            {FOUND.map((f) => (
              <figure key={f.id}>
                <Compare
                  before={f.photo} after={f.boxes} width={f.width} height={f.height}
                  alt={t(`home.found.${f.id}.alt`)} label={`${t(`home.found.${f.id}`)}: ${t("home.found.slide")}`}
                  marked={t("home.found.marked")} plain={t("home.found.plain")}
                />
                <figcaption>
                  <h3>{t(`home.found.${f.id}`)}</h3>
                  <p>{t(`home.found.${f.id}.d`)}</p>
                  <p className="credit">{t(`home.found.${f.id}.credit`)}</p>
                </figcaption>
              </figure>
            ))}
          </div>

          <h3 className="scores-title">{t("home.score.caption")}</h3>
          <dl className="scores">
            {SCORES.map((s) => (
              <div key={s.id}>
                <dt>{t(`home.score.${s.id}`)}</dt>
                <dd>
                  <b>{score.format(s.ap50)}</b>
                  <i aria-hidden="true"><i style={{ width: `${s.ap50 * 100}%` }} /></i>
                  <span>{t(`home.score.${s.id}.d`)}</span>
                </dd>
              </div>
            ))}
          </dl>
          <p className="note">{t("home.score.note")}</p>
        </div>
      </section>

      <section className="section station" aria-labelledby="flow-h">
        <div className="wrap">
          <h2 id="flow-h">{t("home.flow.title")}</h2>
          <ol className="station-steps">
            {STEPS.map((n) => (
              <li key={n}>
                <h3>{t(`home.flow.${n}`)}</h3>
                <p>{t(`home.flow.${n}.d`)}</p>
              </li>
            ))}
          </ol>
        </div>
        <Link href="/ops/map" className="station-shot">
          <Image src={`/screens/map-${lang}.webp`} width={1920} height={1200} alt={t("pg.product.map.alt")} sizes="(max-width: 1400px) 96vw, 1320px" />
          <span className="btn btn-canola">{t("home.cta.map")}</span>
        </Link>
      </section>

      <OpenFilm />

      <section className="section flown" aria-labelledby="flown-h">
        <div className="wrap">
          <div className="flown-words">
            <h2 id="flown-h">{t("home.flown.title")}</h2>
            <p>{t("home.flown.p")}</p>
            <Link href="/hardware#flight-h" className="link-cta">{t("home.flown.link")}</Link>
          </div>
          <dl>
            {FLOWN.map((f) => (
              <div key={f.id}>
                <dt>{t(`home.flown.${f.id}`)}</dt>
                <dd>{whole.format(f.value)} <small>{f.unit}</small></dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <EndBand />
    </div>
  );
}
