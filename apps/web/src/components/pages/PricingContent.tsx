"use client";

import { useI18n } from "@/components/I18nProvider";
import { NextStep } from "@/components/NextStep";
import { PageTop } from "@/components/PageTop";

const WAYS = [1, 2, 3] as const;
const QUESTIONS = [
  ["d.k7b7b2d99", "d.kae5ffbda"],
  ["pg.pricing.q.can", "pg.pricing.q.can.a"],
  ["pg.pricing.q.spray", "pg.pricing.q.spray.a"],
  ["pg.pricing.q.where", "pg.pricing.q.where.a"],
] as const;

export function PricingContent() {
  const { t } = useI18n();
  return (
    <div className="v2">
      <PageTop title={t("pg.pricing.title")} lede={t("pg.pricing.lede")} />
      <section className="section" aria-labelledby="ways-h">
        <div className="wrap">
          <div className="section-head">
            <h2 id="ways-h">{t("pg.pricing.ways")}</h2>
          </div>
          <ol className="ways">
            {WAYS.map((n) => (
              <li key={n}>
                <h3>{n}. {t(`pg.pricing.${n}`)}</h3>
                <p>{t(`pg.pricing.${n}.d`)}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>
      <section className="section ground" aria-labelledby="q-h">
        <div className="wrap">
          <div className="section-head">
            <h2 id="q-h">{t("d.k9781b374")}</h2>
          </div>
          <div className="faq">
            {QUESTIONS.map(([q, a]) => (
              <details key={q}>
                <summary>
                  {t(q)}
                  <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                    <path d="M5 12h14" />
                    <path className="v" d="M12 5v14" />
                  </svg>
                </summary>
                <p className="faq-a">{t(a)}</p>
              </details>
            ))}
          </div>
        </div>
      </section>
      <NextStep after="pricing" />
    </div>
  );
}
