"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

import { LangSwitch } from "@/components/LangSwitch";
import { useI18n } from "@/components/I18nProvider";
import type { Key } from "@/lib/i18n";

/** Primary nav. Vision, Pricing and Companion live in the footer. */
const NAV: { href: string; label: Key; match: (p: string) => boolean }[] = [
  { href: "/why", label: "nav.site.why", match: (p) => p.startsWith("/why") },
  { href: "/product", label: "d.k616d2d03", match: (p) => p.startsWith("/product") },
  { href: "/plan", label: "nav.site.plan", match: (p) => p.startsWith("/plan") },
  { href: "/hardware", label: "nav.site.aircraft", match: (p) => p.startsWith("/hardware") },
  { href: "/proof", label: "nav.site.evidence", match: (p) => p.startsWith("/proof") },
  { href: "/about", label: "d.k5f39f8e2", match: (p) => p.startsWith("/about") },
  { href: "/ops", label: "d.k97217927", match: (p) => p.startsWith("/ops") },
];

/**
 * Sticky nav with the language switch. Not shown on /ops/*: the ops screens
 * have their own top bar and the persistent SIMULATION banner (OpsShell).
 */
export function Header() {
  const pathname = usePathname();
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  // On the homepage the bar is clear until the page moves, so the film starts at the top of the window.
  const [top, setTop] = useState(true);
  useEffect(() => {
    const read = () => setTop(window.scrollY < 24);
    read();
    window.addEventListener("scroll", read, { passive: true });
    return () => window.removeEventListener("scroll", read);
  }, []);

  if (pathname.startsWith("/ops")) return null;

  return (
    <div className="v2 contents">
      <a className="skip" href="#main">
        {t("d.k9a0a553d")}
      </a>
      <header className={`nav${open ? " menu-open" : ""}${pathname === "/" && top ? " over" : ""}`}>
        <div className="wrap">
          <Link className="logo" href="/" aria-label={t("d.kba5fd0cd")} onClick={() => setOpen(false)}>
            <Image src="/brand/logo-horizontal.svg" alt="Arpent" width={150} height={40} priority unoptimized />
          </Link>
          <button
            className="burger"
            type="button"
            aria-expanded={open}
            aria-controls="primary-nav"
            aria-label={t("d.k2f0587e7")}
            onClick={() => setOpen((o) => !o)}
            onKeyDown={(e) => {
              if (e.key === "Escape") setOpen(false);
            }}
          >
            <svg className="i-open" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <path d="M4 7h16M4 12h16M4 17h16" />
            </svg>
            <svg className="i-close" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
          <nav
            id="primary-nav"
            aria-label={t("d.ka9b86a28")}
            onKeyDown={(e) => {
              if (e.key === "Escape") setOpen(false);
            }}
          >
            <ul>
              {NAV.map((item) => {
                const on = item.match(pathname);
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      className={on ? "on" : undefined}
                      aria-current={on ? "page" : undefined}
                      onClick={() => setOpen(false)}
                    >
                      {t(item.label)}
                    </Link>
                  </li>
                );
              })}
              <li className="nav-cta">
                <Link className="login" href="/about#contact" onClick={() => setOpen(false)}>
                  {t("d.k6dbdb8ea")}
                </Link>
              </li>
              <li>
                <LangSwitch />
              </li>
            </ul>
          </nav>
        </div>
      </header>
    </div>
  );
}
