"use client";

import Image from "next/image";
import Link from "next/link";

import { FlightTest } from "@/components/FlightTest";
import { useI18n } from "@/components/I18nProvider";
import { NextStep } from "@/components/NextStep";
import { PageTop } from "@/components/PageTop";

const ITEMS = [1, 2, 3, 4, 5] as const;
const PHOTOS = [
  { id: "sheep_gt", src: "/proof/sheep_gt.jpg" },
  { id: "sheep", src: "/proof/pred_sheep_1.jpg" },
  { id: "weed", src: "/proof/pred_weeds_species_1.jpg" },
  { id: "gob", src: "/proof/gob_vs_yolox.jpg" },
] as const;
const CHARTS = [
  { id: "endurance", src: "/proof/airframe_endurance_physics.png", width: 1836, height: 1318 },
  { id: "route", src: "/proof/georef_3d_trajectory.png", width: 1844, height: 900 },
  { id: "spray", src: "/proof/spray_drift_envelope.png", width: 1904, height: 785 },
  { id: "optics", src: "/proof/ml_models_optics_envelope.png", width: 2264, height: 742 },
] as const;

export function ProofContent() {
  const { t } = useI18n();
  return (
    <div className="v2">
      <PageTop title={t("pg.proof.title")} lede={t("pg.proof.lede")} />
      <section className="section">
        <div className="wrap ledger">
          {(["yes", "no"] as const).map((side) => (
            <div key={side} className={side}>
              <h2>{t(`pg.proof.${side}`)}</h2>
              <ul>
                {ITEMS.map((n) => (
                  <li key={n}>
                    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                      <path d={side === "yes" ? "M5 12.5l4.5 4.5L19 7.5" : "M6 12h12"} />
                    </svg>
                    {t(`pg.proof.${side}.${n}`)}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>

      <section className="section ground" aria-labelledby="flight-h">
        <div className="wrap">
          <FlightTest />
          <Link href="/hardware" className="link-cta">{t("home.cta.aircraft")}</Link>
        </div>
      </section>

      <section className="section" aria-labelledby="photos-h">
        <div className="wrap">
          <div className="section-head">
            <h2 id="photos-h">{t("pg.proof.photos")}</h2>
            <p>{t("pg.proof.photos.p")}</p>
          </div>
          <Gallery items={PHOTOS} className="photos" />
          <p className="note">{t("home.found.weeds.credit")} {t("home.found.sheep.credit")}</p>
        </div>
      </section>

      <section className="section ground" aria-labelledby="charts-h">
        <div className="wrap">
          <div className="section-head">
            <h2 id="charts-h">{t("pg.proof.charts")}</h2>
            <p>{t("pg.proof.charts.p")}</p>
          </div>
          <Gallery items={CHARTS} className="charts" />
        </div>
      </section>
      <NextStep after="proof" />
    </div>
  );
}

function Gallery({ items, className }: { items: readonly { id: (typeof PHOTOS | typeof CHARTS)[number]["id"]; src: string; width?: number; height?: number }[]; className: string }) {
  const { t } = useI18n();
  return (
    <div className={`gallery ${className}`}>
      {items.map((p) => (
        <figure key={p.id}>
          <a href={p.src} target="_blank" rel="noopener">
            <Image src={p.src} width={p.width ?? 1200} height={p.height ?? 800} alt={t(`pg.proof.${p.id}`)} sizes="(max-width: 900px) 100vw, 66vw" />
          </a>
          <figcaption>
            <h3>{t(`pg.proof.${p.id}`)}</h3>
            <p>{t(`pg.proof.${p.id}.d`)}</p>
          </figcaption>
        </figure>
      ))}
    </div>
  );
}
