"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { useI18n } from "@/components/I18nProvider";

/** Starts the planner from another page. The place travels after the #, so it is never sent to our server. */
export function FieldFinder() {
  const { t } = useI18n();
  const router = useRouter();
  const [place, setPlace] = useState("");
  return (
    <form
      className="finder"
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        const q = place.trim();
        router.push(q ? `/plan#find=${encodeURIComponent(q)}` : "/plan");
      }}
    >
      <label htmlFor="finder-q">{t("plan.find")}</label>
      <div>
        <input id="finder-q" type="search" value={place} onChange={(e) => setPlace(e.target.value)} aria-describedby="finder-hint" autoComplete="off" />
        <button type="submit" className="btn btn-canola">{t("home.plan.cta")}</button>
      </div>
      <p id="finder-hint">{t("plan.find.hint")}</p>
    </form>
  );
}
