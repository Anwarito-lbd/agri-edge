import type { Key } from "@/lib/i18n";
import { isDemo, type OpsBannerFields, type OpsResult } from "@/lib/ops-api";

/**
 * The ops screens show ONE persistent banner (design v2): amber and headed SIMULATION for made-up
 * data, and also until a station says otherwise. There is deliberately no "no banner" outcome, and no
 * second banner: PR #4's DEMO banner is the "demo" detail of this same bar.
 */
export type OpsBannerMode = "cached" | "offline" | "demo" | "sim" | "live";

type OpsBannerState = {
  cachedAt: string | null;
  offline: boolean;
  demo: boolean;
  simulation: boolean;
  /** Whether the first status answer has arrived; until then, assume simulation. */
  known: boolean;
};

export const OPS_BANNER_HEADLINES = {
  simulation: "d.k78b3a344", // SIMULATION: made-up demo data, no aircraft connected
  offline: "shell.head.offline",
  cached: "shell.head.cached",
  live: "shell.head.live",
} as const satisfies Record<string, Key>;

/** Made-up data, or not yet known to be anything else. */
export function isMadeUp(s: Pick<OpsBannerState, "demo" | "simulation" | "known">): boolean {
  return s.demo || s.simulation || !s.known;
}

/** With a station's own data on the screen: does this answer show that the station is out of reach? */
export function stationLost(answer: OpsResult<OpsBannerFields>): boolean {
  return answer.ok ? isDemo(answer.data) || !!answer.cachedAt : answer.offline;
}

export function opsBannerHeadline(s: OpsBannerState): Key {
  if (isMadeUp(s)) return OPS_BANNER_HEADLINES.simulation;
  if (s.cachedAt) return OPS_BANNER_HEADLINES.cached;
  return s.offline ? OPS_BANNER_HEADLINES.offline : OPS_BANNER_HEADLINES.live;
}

export function opsBannerMode(s: OpsBannerState): OpsBannerMode {
  if (s.cachedAt) return "cached";
  if (s.offline && !s.demo && !s.simulation) return "offline"; // its line says nothing here is invented
  if (s.demo) return "demo";
  if (s.simulation || !s.known) return "sim";
  return "live";
}

export const OPS_BANNER_DETAIL: Record<OpsBannerMode, Key> = {
  cached: "shell.offlineCached",
  offline: "shell.unreachable",
  demo: "shell.demo",
  sim: "d.k2009a7c9", // Nothing on this screen is measured
  live: "shell.live",
};
