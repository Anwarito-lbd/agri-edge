"use client";

import Image from "next/image";
import Link from "next/link";

import { Compare } from "@/components/Compare";
import { FieldFinder } from "@/components/FieldFinder";
import { FieldPasses } from "@/components/FieldPasses";
import { useI18n } from "@/components/I18nProvider";
import { RiseFilm } from "@/components/RiseFilm";
import { DroneStage } from "@/components/three/DroneStage";
import flown from "@/lib/flight-test.json";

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
        <div className="wrap">
          <div>
            <h2 id="after-h">{t("home.after.title")}</h2>
            <p>{t("home.after.p")}</p>
            <Link href="/how-it-works" className="link-cta">{t("home.after.link")}</Link>
          </div>
          <figure>
            <Compare
              before="/proof/photo_weeds_species_1.jpg" after="/proof/pred_weeds_species_1.jpg" width={1280} height={853}
              alt={t("home.found.weeds.alt")} label={`${t("home.found.weeds")}: ${t("home.found.slide")}`}
              marked={t("home.found.marked")} plain={t("home.found.plain")}
            />
            <figcaption>
              <h3>{t("home.found.weeds")}</h3>
              <p>{t("home.found.weeds.d")}</p>
              <p className="credit">{t("home.found.weeds.credit")}</p>
            </figcaption>
          </figure>
        </div>
      </section>

      <section className="section field home-flow" aria-labelledby="flow-h">
        <div className="wrap">
          <h2 id="flow-h">{t("home.flow.title")}</h2>
        </div>
        <FieldPasses />
        <div className="wrap">
          <ol className="flow-steps">
            {STEPS.map((n) => (
              <li key={n}>
                <h3>{t(`home.flow.${n}`)}</h3>
                <p>{t(`home.flow.${n}.d`)}</p>
              </li>
            ))}
          </ol>
          <p className="note">{t("home.passes.note")}</p>
        </div>
      </section>

      <section className="home-plan" aria-labelledby="plan-h">
        <div className="wrap">
          <div className="home-plan-card">
            <h2 id="plan-h">{t("home.plan.title")}</h2>
            <p>{t("home.plan.p")}</p>
            <FieldFinder />
          </div>
          <Image src="/screens/plan.webp" width={1656} height={998} alt={t("home.plan.alt")} sizes="(max-width: 980px) 96vw, 860px" />
        </div>
      </section>

      <DroneStage />

      <section className="section home-proof" aria-labelledby="proof-h">
        <div className="wrap">
          <div className="home-proof-head">
            <h2 id="proof-h">{t("home.proof.title")}</h2>
            <Link href="/proof" className="link-cta">{t("home.proof.link")}</Link>
          </div>
          <div>
            <h3>{t("home.score.caption")}</h3>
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
          <div>
            <h3>{t("home.flown.title")}</h3>
            <p className="home-flown-p">{t("home.flown.p")}</p>
            <dl className="flown">
              {FLOWN.map((f) => (
                <div key={f.id}>
                  <dt>{t(`home.flown.${f.id}`)}</dt>
                  <dd>{whole.format(f.value)} <small>{f.unit}</small></dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </section>

      <section className="section canola" aria-labelledby="end-h">
        <div className="wrap end">
          <div>
            <h2 id="end-h">{t("home.end.title")}</h2>
            <p>{t("home.end.p")}</p>
          </div>
          <Link href="/about#contact" className="btn btn-navy">{t("home.end.cta")}</Link>
        </div>
      </section>
    </div>
  );
}
