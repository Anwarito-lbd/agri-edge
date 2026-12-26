"use client";

import Image from "next/image";
import Link from "next/link";

import { EndBand } from "@/components/EndBand";
import { useI18n } from "@/components/I18nProvider";
import { PageTop } from "@/components/PageTop";

/** Pictures of the demo station, taken in both languages (public/shots). */
const SHOTS = [
  { id: "map", href: "/ops/map", width: 1280, height: 800 },
  { id: "jobs", href: "/ops/recommendations", width: 1280, height: 800 },
  { id: "phone", href: "/ops", width: 780, height: 1500 },
] as const;
const FOUR = [1, 2, 3, 4] as const;

export function ProductContent() {
  const { t, lang } = useI18n();
  return (
    <div className="v2">
      <PageTop title={t("pg.product.title")} lede={t("pg.product.lede")} picture="above" alt={t("pg.product.alt")}>
        <Link href="/ops/map" className="btn btn-canola">{t("home.cta.map")}</Link>
      </PageTop>

      <section className="section">
        <div className="wrap shots">
          {SHOTS.map((s) => (
            <div key={s.id} className={`shot ${s.id}`}>
              <div>
                <h2>{t(`pg.product.${s.id}`)}</h2>
                <p>{t(`pg.product.${s.id}.d`)}</p>
                <Link href={s.href} className="link-cta">{t(`pg.product.${s.id}.link`)}</Link>
              </div>
              <Image src={`/screens/${s.id}-${lang}.webp`} width={s.width} height={s.height} alt={t(`pg.product.${s.id}.alt`)} sizes="(max-width: 900px) 100vw, 60vw" />
            </div>
          ))}
          <p className="note">{t("pg.product.shots")}</p>
        </div>
      </section>

      <section className="section sky" aria-labelledby="flow-h">
        <div className="wrap">
          <div className="section-head">
            <h2 id="flow-h">{t("pg.product.flow")}</h2>
            <p>{t("pg.product.flow.p")}</p>
          </div>
          <ol className="oneway">
            {FOUR.map((n) => (
              <li key={n}>
                <h3>{t(`pg.product.flow.${n}`)}</h3>
                <p>{t(`pg.product.flow.${n}.d`)}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="section navy" aria-labelledby="rules-h">
        <div className="wrap rules">
          <h2 id="rules-h">{t("pg.product.rules")}</h2>
          <ul>
            {FOUR.map((n) => (
              <li key={n}>
                <h3>{t(`pg.product.rule.${n}`)}</h3>
                <p>{t(`pg.product.rule.${n}.d`)}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>
      <EndBand />
    </div>
  );
}
