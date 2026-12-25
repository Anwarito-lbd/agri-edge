import type { DeviceRow, HealthRow } from "@/lib/ops-types";

export type SensorState = "ok" | "warn" | "critical";

/** A battery under this percentage is called out (the demo data has one such probe). */
export const LOW_BATTERY_PCT = 25;

/**
 * State is read from the device row itself: no last_seen -> no signal ("critical"); a low battery -> flagged
 * ("warn"); else reporting ("ok"). Nothing here is measured by this site.
 */
export function deviceState(d: DeviceRow): SensorState {
  if (!d.last_seen) return "critical";
  if (typeof d.battery_pct === "number" && d.battery_pct < LOW_BATTERY_PCT) return "warn";
  return "ok";
}

/** One word for the device table, worst first: down, its own error, a low battery, or OK. */
export function healthWord(h: HealthRow): string {
  if (h.online === false) return "OFFLINE";
  if (h.error_code) return h.error_code;
  if (typeof h.battery_pct === "number" && h.battery_pct < LOW_BATTERY_PCT) return "LOW_BATTERY";
  return h.online ? "OK" : "—";
}
