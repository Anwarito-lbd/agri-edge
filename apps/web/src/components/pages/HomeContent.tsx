"use client";

import Image from "next/image";
import Link from "next/link";

import { EndBand } from "@/components/EndBand";
import { FieldHero } from "@/components/FieldHero";
import { Figures } from "@/components/Figures";
import { Goals } from "@/components/Goals";
import { useI18n } from "@/components/I18nProvider";
import { Season } from "@/components/Season";
import { FarmStory } from "@/components/three/FarmStory";
import { WeedLineup } from "@/components/three/WeedLineup";

const FOUND = [
  { id: "weeds", src: "/proof/pred_weeds_species_1.jpg", width: 1280, height: 853 },
  { id: "sheep", src: "/proof/pred_sheep_1.jpg", width: 600, height: 600 },
] as const;

/** AP50 on each model's held-out test photos: models/*_CARD.md. */
const SCORES = [
  { id: "sheep", ap50: 0.905 },
  { id: "weed", ap50: 0.673 },
  { id: "species", ap50: 0.457 },
] as const;

export function HomeContent() {
  const { t, lang } = useI18n();
  const score = new Intl.NumberFormat(lang === "fr" ? "fr-CA" : "en-CA", { minimumFractionDigits: 3 });

  return (
    <div className="v2 home">
      <section className="field-hero" aria-labelledby="h1">
        <FieldHero />
        <div className="wrap">
          <div className="field-hero-copy">
            <h1 className="display" id="h1">{t("home.title")}</h1>
            <p className="lede">{t("home.lede")}</p>
            <div className="btn-row">
              <Link href="/ops/map" className="btn btn-canola">{t("home.cta.map")}</Link>
              <Link href="/hardware" className="btn btn-secondary">{t("home.cta.aircraft")}</Link>
            </div>
            <p className="field-hero-stage">{t("home.stage")}</p>
          </div>
        </div>
        <p className="scene-note">{t("home.scene.note")}</p>
      </section>

      <section className="section sky story-section" aria-labelledby="flow-h">
        <FarmStory>
          <h2 id="flow-h">{t("home.flow.title")}</h2>
          <p>{t("home.flow.p")}</p>
        </FarmStory>
      </section>

      <section className="section" aria-labelledby="lineup-h">
        <div className="wrap">
          <div className="section-head">
            <h2 id="lineup-h">{t("home.lineup.title")}</h2>
            <p>{t("home.lineup.p")}</p>
          </div>
          <WeedLineup />
          <p className="note">{t("home.lineup.note")}</p>
        </div>
      </section>

      <section className="section" aria-labelledby="found-h">
        <div className="wrap">
          <div className="section-head">
            <h2 id="found-h">{t("home.found.title")}</h2>
            <p>{t("home.found.p")}</p>
          </div>
          <div className="found">
            {FOUND.map((f) => (
              <figure key={f.id}>
                <Image src={f.src} width={f.width} height={f.height} alt={t(`home.found.${f.id}.alt`)} sizes="(max-width: 820px) 100vw, 60vw" />
                <figcaption>
                  <h3>{t(`home.found.${f.id}`)}</h3>
                  <p>{t(`home.found.${f.id}.d`)}</p>
                  <p className="credit">{t(`home.found.${f.id}.credit`)}</p>
                </figcaption>
              </figure>
            ))}
          </div>

          <table className="scores">
            <caption>{t("home.score.caption")}</caption>
            <thead>
              <tr>
                <th scope="col">{t("home.score.model")}</th>
                <th scope="col">{t("home.score.score")}</th>
                <th scope="col">{t("home.score.means")}</th>
              </tr>
            </thead>
            <tbody>
              {SCORES.map((s) => (
                <tr key={s.id}>
                  <th scope="row">{t(`home.score.${s.id}`)}</th>
                  <td>
                    <span className="score-n">{score.format(s.ap50)}</span>
                    <span className="score-bar" aria-hidden="true">
                      <i style={{ width: `${s.ap50 * 100}%` }} />
                    </span>
                  </td>
                  <td>{t(`home.score.${s.id}.d`)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="note">{t("home.score.note")}</p>
        </div>
      </section>

      <section className="section" aria-labelledby="goals-h">
        <div className="wrap">
          <div className="section-head">
            <h2 id="goals-h">{t("home.goals.title")}</h2>
            <p>{t("home.goals.p")}</p>
          </div>
          <Goals />
        </div>
      </section>

      <section className="section season-section" aria-labelledby="season-h">
        <div className="wrap">
          <div className="section-head">
            <h2 id="season-h">{t("home.season.title")}</h2>
            <p>{t("home.season.p")}</p>
          </div>
          <Season />
        </div>
      </section>

      <section className="section" aria-labelledby="air-h">
        <div className="wrap">
          <div className="air">
            <div>
              <h2 id="air-h">{t("home.air.title")}</h2>
              <p>{t("home.air.p")}</p>
              <Link href="/hardware" className="btn btn-primary">{t("home.air.link")}</Link>
            </div>
            <Image src="/models/airframe-poster.webp" width={1310} height={850} alt={t("home.air.alt")} sizes="(max-width: 900px) 100vw, 60vw" />
          </div>
          <Figures show={["flight", "area", "detail", "mass"]} />
        </div>
      </section>

      <EndBand />
    </div>
  );
}
