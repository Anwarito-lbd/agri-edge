import type { NextConfig } from "next";

import { LAND_ORIGINS, TILE_ORIGINS } from "./src/lib/basemap";

/**
 * Security headers on every response.
 *
 * The CSP keeps 'unsafe-inline' for scripts and styles because the App Router
 * inlines its bootstrap and Tailwind emits inline styles; moving to nonces is
 * the next step. What it does pin down: nothing loads from anywhere but this
 * origin and the map tile servers, nothing can frame the app (so no
 * clickjacking of the approve buttons), and forms post only here.
 */
const isDev = process.env.NODE_ENV !== "production";
const TILES = TILE_ORIGINS.join(" ");

const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: ${TILES}`,
  "font-src 'self' data:",
  // The tile hosts are here too: the service worker fetches tiles itself, and a fetch answers to connect-src.
  // The other two answer the field planner: place names and ground heights (Natural Resources Canada).
  `connect-src 'self' ${TILES} ${LAND_ORIGINS.join(" ")}${isDev ? " ws: wss:" : ""}`,
  "worker-src 'self'",
  "manifest-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join("; ");

export const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(self)" },
];

const nextConfig: NextConfig = {
  // The old mock dashboard repeated the station demo with less in it.
  async redirects() {
    return [
      { source: "/dashboard", destination: "/ops", permanent: false },
      // Two pages that made one argument between them.
      { source: "/why", destination: "/how-it-works", permanent: false },
      { source: "/product", destination: "/how-it-works", permanent: false },
    ];
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
