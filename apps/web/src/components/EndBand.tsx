"use client";

import Link from "next/link";

import { useI18n } from "@/components/I18nProvider";

/** The closing invitation, the same on every page. */
export function EndBand() {
  const { t } = useI18n();
  return (
    <section className="section canola" id="pilot" aria-labelledby="end-h">
      <div className="wrap end">
        <div>
          <h2 id="end-h">{t("home.end.title")}</h2>
          <p>{t("home.end.p")}</p>
        </div>
        <Link href="/about#contact" className="btn btn-navy">{t("home.end.cta")}</Link>
      </div>
    </section>
  );
}
