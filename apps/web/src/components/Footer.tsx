"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { useI18n } from "@/components/I18nProvider";
import type { Key } from "@/lib/i18n";

/** What the header does not carry. */
const MORE: { href: string; label: Key }[] = [
  { href: "/about", label: "d.k5f39f8e2" },
  { href: "/pricing", label: "d.k3a7e0c0f" },
  { href: "/vision", label: "d.kc464de0c" },
  { href: "/ops", label: "d.k97217927" },
  { href: "/app", label: "nav.site.phone" },
];

/** Hidden on /ops/*, which has its own shell. */
export function Footer() {
  const { t, lang } = useI18n();
  const pathname = usePathname();
  if (pathname.startsWith("/ops")) return null;
  return (
    <div className="v2">
      <footer className="footer">
        <div className="wrap">
          <div className="footer-top">
            <div>
              <Image src="/brand/logo-horizontal-dark.svg" alt="Arpent" width={150} height={40} unoptimized />
              <p className="fsign">{t("brand.signature")}</p>
            </div>
            <nav aria-label={t("footer.more")}>
              <ul>
                {MORE.map((l) => (
                  <li key={l.href}><Link href={l.href} prefetch={false}>{t(l.label)}</Link></li>
                ))}
                <li><a href="https://github.com/Anwarito-lbd/agri-edge" rel="noopener noreferrer">{t("footer.github")}</a></li>
              </ul>
            </nav>
          </div>
          <div className="legal">
            <p>{t("d.k6a14b6be")} {t("d.kf863020a")} {t("footer.legal")}</p>
            {lang === "fr" && <p>{t("d.k4f36afc7")}</p>}
          </div>
        </div>
      </footer>
    </div>
  );
}
