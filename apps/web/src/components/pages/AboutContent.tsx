"use client";

import { useI18n } from "@/components/I18nProvider";
import { PageTop } from "@/components/PageTop";
import { CONTACT_EMAIL, contactHref } from "@/lib/contact";

const HOW = [1, 2, 3] as const;

export function AboutContent() {
  const { t } = useI18n();
  const mailto = contactHref("Arpent");
  return (
    <div className="v2">
      <PageTop title={t("pg.about.title")} lede={t("about.team")} picture="dusk" alt={t("pg.about.alt")} />
      <section className="section" aria-labelledby="why-h">
        <div className="wrap why">
          <h2 id="why-h">{t("pg.about.why")}</h2>
          <p>{t("pg.about.why.p")}</p>
        </div>
        <div className="wrap why about-name">
          <h2>{t("pg.about.name")}</h2>
          <p>{t("about.name")}</p>
        </div>
      </section>
      <section className="section field" aria-labelledby="how-h">
        <div className="wrap rules">
          <h2 id="how-h">{t("pg.about.how")}</h2>
          <ul>
            {HOW.map((n) => (
              <li key={n}>
                <h3>{t(`pg.about.how.${n}`)}</h3>
                <p>{t(`pg.about.how.${n}.d`)}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>
      <section className="section canola" id="contact" aria-labelledby="ct-h">
        <div className="wrap end">
          <div>
            <h2 id="ct-h">{t("pg.about.contact")}</h2>
            <p>{t("pg.about.contact.p")}</p>
            {/* Until NEXT_PUBLIC_CONTACT_EMAIL is set (see src/lib/contact.ts). */}
            {!mailto && <p>{t("contact.none")}</p>}
          </div>
          {mailto ? (
            <a href={mailto} className="btn btn-navy">{CONTACT_EMAIL}</a>
          ) : (
            <a href="https://github.com/Anwarito-lbd/agri-edge/issues" rel="noopener noreferrer" className="btn btn-navy">{t("contact.github")}</a>
          )}
        </div>
      </section>
    </div>
  );
}
