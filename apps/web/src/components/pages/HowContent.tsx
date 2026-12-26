"use client";

import Image from "next/image";
import Link from "next/link";

import { useI18n } from "@/components/I18nProvider";
import { NextStep } from "@/components/NextStep";
import { PageTop } from "@/components/PageTop";
import { WeedSight } from "@/components/WeedSight";
import { HEIGHT, planField, quarterAround, wattHours, type Plan } from "@/lib/planner";

/** Share of sampled kochia sites with glyphosate-resistant plants: Prairie surveys, 2018 to 2021. */
const RESISTANT = [["sk", 87], ["ab", 78], ["mb", 58]] as const;
const TOOLS = ["sprayer", "sprayDrone", "ours"] as const;
const ROWS = ["puts", "good", "weak"] as const;
const THREE = [1, 2, 3] as const;

const SOURCES = [
  ["kochia", "https://saskpulse.com/resources/kochia-resistance-update-results-from-the-2019-to-2023-glyphosate-dicamba-and-fluroxypyr-resistant-kochia-prairie-surveys/"],
  ["oat", "https://www.cambridge.org/core/journals/weed-technology/article/herbicideresistant-weeds-in-the-canadian-prairies-2012-to-2017/578367F2E81B1C78C09F700EF593D66B"],
  ["seeds", "https://www.gov.mb.ca/agriculture/crops/weeds/print%2Cmanaging-kochia.html"],
  ["early", "https://doi.org/10.1139/cjps-2024-0021"],
  ["ripe", "https://www.producer.com/?p=270319"],
  ["montana", "https://agresearch.montana.edu/narc/Programs_and_projects/narc-precisionag/newsletterprecisionagupdate/august2026.html"],
  ["drift", "https://doi.org/10.1017/wet.2026.10088"],
  ["birds", "https://doi.org/10.5751/jfo-00259-940203"],
  ["nesting", "https://www.canada.ca/en/environment-climate-change/services/avoiding-harm-migratory-birds/general-nesting-periods/nesting-periods.html"],
] as const;

/** Battery energy to photograph a quarter section from the height used after spraying. */
const kwh = wattHours((planField(quarterAround([50.4, -104.1]), HEIGHT.after) as Plan).seconds) / 1000;
const FOUR = [1, 2, 3, 4] as const;
const PLACES = ["live", "see", "flow", "map", "tools", "land"] as const;

export function HowContent() {
  const { t, lang } = useI18n();
  const locale = lang === "fr" ? "fr-CA" : "en-CA";
  const percent = new Intl.NumberFormat(locale, { style: "percent" });
  const energy = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(kwh);
  return (
    <div className="v2 how-page">
      <PageTop title={t("how.title")} lede={t("how.lede")} picture="above" alt={t("why.alt")} />
      <nav className="toc" aria-label={t("how.toc")}>
        <ul className="wrap">
          {PLACES.map((p) => <li key={p}><a href={`#${p}`}>{t(`how.toc.${p}`)}</a></li>)}
        </ul>
      </nav>

      <section className="section" id="live" aria-labelledby="live-h">
        <div className="wrap live">
          <div>
            <h2 id="live-h">{t("why.live")}</h2>
            <p>{t("why.live.p1")}</p>
            <p>{t("why.live.p2")}</p>
          </div>
          <figure>
            <figcaption>{t("why.chart")}</figcaption>
            <dl>
              {RESISTANT.map(([k, v]) => (
                <div key={k}>
                  <dt>{t(`why.chart.${k}`)}</dt>
                  <dd><i style={{ width: `${v}%` }} aria-hidden="true" /><b>{percent.format(v / 100)}</b></dd>
                </div>
              ))}
            </dl>
            <p className="note">{t("why.chart.note")}</p>
          </figure>
        </div>
      </section>

      <section className="section field" id="see" aria-labelledby="see-h">
        <div className="wrap">
          <div className="section-head">
            <h2 id="see-h">{t("why.see")}</h2>
            <p>{t("why.see.p")}</p>
          </div>
          <WeedSight />
        </div>
      </section>

      <section className="section" id="flow" aria-labelledby="flow-h">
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
          <div className="rules">
            <h3>{t("pg.product.rules")}</h3>
            <ul>
              {FOUR.map((n) => (
                <li key={n}>
                  <h4>{t(`pg.product.rule.${n}`)}</h4>
                  <p>{t(`pg.product.rule.${n}.d`)}</p>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      <section className="section ground" id="map" aria-labelledby="map-h">
        <div className="wrap shots">
          <div className="shot-main">
            <div>
              <h2 id="map-h">{t("pg.product.map")}</h2>
              <p>{t("pg.product.map.d")}</p>
              <p>{t("pg.product.map.not")}</p>
              <Link href="/ops/map?spray=1" className="btn btn-secondary">{t("pg.product.map.link")}</Link>
              <p className="note">{t("pg.product.shots")}</p>
            </div>
            <Image src={`/screens/spray-${lang}.webp`} width={1280} height={800} alt={t("pg.product.map.alt")} sizes="(max-width: 900px) 100vw, 60vw" />
          </div>
          <div className="shot-side">
            <Image src={`/screens/jobs-${lang}.webp`} width={1280} height={800} alt={t("pg.product.jobs.alt")} sizes="(max-width: 900px) 100vw, 40vw" />
            <h3>{t("pg.product.jobs")}</h3>
            <p>{t("pg.product.jobs.d")}</p>
          </div>
          <div className="shot-side phone">
            <Image src={`/screens/phone-${lang}.webp`} width={780} height={1500} alt={t("pg.product.phone.alt")} sizes="300px" />
            <div>
              <h3>{t("pg.product.phone")}</h3>
              <p>{t("pg.product.phone.d")}</p>
            </div>
          </div>
        </div>
      </section>

      <section className="section" id="tools" aria-labelledby="tools-h">
        <div className="wrap">
          <div className="section-head">
            <h2 id="tools-h">{t("why.tools")}</h2>
            <p>{t("why.tools.p")}</p>
          </div>
          <table className="tools">
            <thead>
              <tr>
                <td />
                {TOOLS.map((k) => <th key={k} scope="col">{t(`why.tools.${k}`)}</th>)}
              </tr>
            </thead>
            <tbody>
              {ROWS.map((r) => (
                <tr key={r}>
                  <th scope="row">{t(`why.tools.${r}`)}</th>
                  {TOOLS.map((k) => <td key={k} data-tool={t(`why.tools.${k}`)}>{t(`why.tools.${k}.${r}`)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="section ground" id="land" aria-labelledby="land-h">
        <div className="wrap">
          <div className="section-head">
            <h2 id="land-h">{t("why.land")}</h2>
            <p>{t("why.land.p")}</p>
          </div>
          <div className="ledger">
            {(["none", "cost"] as const).map((side) => (
              <div key={side} className={side === "none" ? "yes" : "no"}>
                <h3>{t(`why.land.${side}`)}</h3>
                <ul>
                  {THREE.map((n) => (
                    <li key={n}>
                      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                        <path d={side === "none" ? "M5 12.5l4.5 4.5L19 7.5" : "M6 12h12"} />
                      </svg>
                      <span>{t(`why.land.${side}.${n}`, { kwh: energy, h: HEIGHT.after })}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <div className="not-yet">
            <h3>{t("why.proof")}</h3>
            <p>{t("why.proof.p")} <Link href="/proof">{t("why.proof.link")}</Link></p>
          </div>
          <div className="faq">
            <details>
              <summary>
                {t("why.sources")}
                <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                  <path d="M5 12h14" />
                  <path className="v" d="M12 5v14" />
                </svg>
              </summary>
              <ul className="sources">
                {SOURCES.map(([k, href]) => (
                  <li key={k}><a href={href} rel="noopener noreferrer">{t(`why.src.${k}`)}</a></li>
                ))}
              </ul>
            </details>
          </div>
        </div>
      </section>
      <NextStep after="how" />
    </div>
  );
}
