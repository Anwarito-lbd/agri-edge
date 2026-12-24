"use client";

import Link from "next/link";

import { EndBand } from "@/components/EndBand";
import { useI18n } from "@/components/I18nProvider";
import { PageTop } from "@/components/PageTop";
import { WeedSight } from "@/components/why/WeedSight";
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

export function WhyContent() {
  const { t, lang } = useI18n();
  const locale = lang === "fr" ? "fr-CA" : "en-CA";
  const percent = new Intl.NumberFormat(locale, { style: "percent" });
  const energy = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(kwh);
  return (
    <div className="v2 why-page">
      <PageTop title={t("why.title")} lede={t("why.lede")} picture="above" alt={t("why.alt")} />

      <section className="section" aria-labelledby="live-h">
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

      <section className="section dark" aria-labelledby="see-h">
        <div className="wrap">
          <div className="section-head">
            <h2 id="see-h">{t("why.see")}</h2>
            <p>{t("why.see.p")}</p>
          </div>
          <WeedSight />
        </div>
      </section>

      <section className="section" aria-labelledby="tools-h">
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

      <section className="section sky" aria-labelledby="land-h">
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
        </div>
      </section>

      <section className="section" aria-labelledby="proof-h">
        <div className="wrap why">
          <h2 id="proof-h">{t("why.proof")}</h2>
          <div>
            <p>{t("why.proof.p")}</p>
            <Link href="/proof" className="link-cta">{t("why.proof.link")}</Link>
            <h3 className="sources-h">{t("why.sources")}</h3>
            <ul className="sources">
              {SOURCES.map(([k, href]) => (
                <li key={k}><a href={href} rel="noopener noreferrer">{t(`why.src.${k}`)}</a></li>
              ))}
            </ul>
          </div>
        </div>
      </section>
      <EndBand />
    </div>
  );
}
