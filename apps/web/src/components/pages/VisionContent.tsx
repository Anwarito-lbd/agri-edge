"use client";

import Link from "next/link";

import { EndBand } from "@/components/EndBand";
import { useI18n } from "@/components/I18nProvider";
import { PageTop } from "@/components/PageTop";
import { Season } from "@/components/Season";

const STAGES = [1, 2, 3, 4, 5] as const;

export function VisionContent() {
  const { t } = useI18n();
  return (
    <div className="v2">
      <PageTop title={t("pg.vision.title")} lede={t("pg.vision.lede")} picture="under" alt={t("pg.vision.alt")} />
      <section className="section season-section" aria-labelledby="season-h">
        <div className="wrap">
          <div className="section-head">
            <h2 id="season-h">{t("home.season.title")}</h2>
            <p>{t("home.season.p")}</p>
          </div>
          <Season />
        </div>
      </section>
      <section className="section" aria-labelledby="need-h">
        <div className="wrap">
          <div className="section-head">
            <h2 id="need-h">{t("pg.vision.need")}</h2>
            <p>{t("pg.vision.need.p")}</p>
          </div>
          <ol className="tests">
            {STAGES.map((n) => (
              <li key={n}>
                <h3>{t(`home.season.${n}`)}</h3>
                <p className="test">{t(`pg.vision.${n}.test`)}</p>
                <p><b>{t("pg.vision.now")}</b> {n === 1 ? `${t("d.k6c1bfbe7")}.` : t(`pg.vision.${n}.now`)}</p>
              </li>
            ))}
          </ol>
          <Link href="/proof" className="link-cta">{t("nav.site.evidence")}</Link>
        </div>
      </section>
      <EndBand />
    </div>
  );
}
