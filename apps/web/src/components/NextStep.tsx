"use client";

import Link from "next/link";

import { useI18n } from "@/components/I18nProvider";

const STEPS = {
  how: "/plan",
  drone: "/proof",
  proof: "/about#contact",
  plan: "/about#contact",
  vision: "/proof",
  pricing: "/about#contact",
} as const;

/** The end of a page: the one thing to do next, different on each. */
export function NextStep({ after }: { after: keyof typeof STEPS }) {
  const { t } = useI18n();
  return (
    <section className="next-step" aria-labelledby="next-h">
      <div className="wrap">
        <h2 id="next-h">{t(`next.${after}`)}</h2>
        <Link href={STEPS[after]} className="btn btn-canola">{t(`next.${after}.cta`)}</Link>
      </div>
    </section>
  );
}
