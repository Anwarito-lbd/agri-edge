import { describe, expect, it } from "vitest";

import { en, fr } from "@/lib/i18n";
import { isSimulation } from "@/lib/ops-api";
import { OPS_BANNER_DETAIL, OPS_BANNER_HEADLINES, opsBannerHeadline, opsBannerMode, stationLost } from "@/lib/ops-banner";

const base = { cachedAt: null, offline: false, demo: false, simulation: false, known: true };
const says = (s: Partial<Parameters<typeof opsBannerHeadline>[0]>) => en[opsBannerHeadline({ ...base, ...s })];

describe("ops banner: one persistent bar that says what the data is", () => {
  it("always resolves to a mode, so the banner never disappears", () => {
    for (const cachedAt of [null, "2026-01-01T00:00:00Z"])
      for (const offline of [false, true])
        for (const demo of [false, true])
          for (const simulation of [false, true])
            for (const known of [false, true]) {
              const s = { cachedAt, offline, demo, simulation, known };
              expect(OPS_BANNER_DETAIL[opsBannerMode(s)]).toBeTruthy();
              expect(en[opsBannerHeadline(s)]).toBeTruthy();
              // Made-up data says SIMULATION whatever else is going on.
              if (demo || simulation || !known) expect(en[opsBannerHeadline(s)]).toMatch(/^SIMULATION/);
            }
  });

  it("assumes simulation until the first answer arrives", () => {
    expect(opsBannerMode({ ...base, known: false })).toBe("sim");
    expect(says({ known: false })).toMatch(/^SIMULATION/);
  });

  it("merges PR #4's DEMO banner into the same bar as its detail line", () => {
    expect(opsBannerMode({ ...base, demo: true, simulation: true })).toBe("demo");
    expect(OPS_BANNER_DETAIL.demo).toBe("shell.demo");
  });

  it("does not call a real station's data made up", () => {
    for (const s of [{}, { offline: true }, { cachedAt: "2026-01-01T00:00:00Z" }])
      expect(says(s)).not.toMatch(/SIMULATION|made-up/);
  });

  it("keeps saying SIMULATION when the connection drops with demo data on the screen", () => {
    expect(says({ offline: true, demo: true })).toMatch(/^SIMULATION/);
    expect(opsBannerMode({ ...base, offline: true, demo: true })).toBe("demo");
    expect(opsBannerMode({ ...base, offline: true })).toBe("offline");
  });

  it("still calls saved demo data a simulation", () => {
    expect(says({ cachedAt: "2026-01-01T00:00:00Z", simulation: true })).toMatch(/^SIMULATION/);
  });

  it("calls data real only when the station says so in as many words", () => {
    expect(isSimulation({ simulation: false, banner: null })).toBe(false);
    expect(isSimulation({ simulation: true })).toBe(true);
    expect(isSimulation({ simulation: false, banner: "SIMULATION" })).toBe(true);
    expect(isSimulation({})).toBe(true);
    expect(isSimulation(null)).toBe(true);
  });

  it("notices a station that stops answering while its data is on the screen", () => {
    const real = { simulation: false };
    expect(stationLost({ ok: true, data: real, offline: false })).toBe(false);
    expect(stationLost({ ok: false, error: "timeout", offline: true })).toBe(true);
    // The proxy answers with sample data when the station is gone; an old saved answer means the same.
    expect(stationLost({ ok: true, data: { demo: true }, offline: false })).toBe(true);
    expect(stationLost({ ok: true, data: real, offline: false, cachedAt: "2026-01-01T00:00:00Z" })).toBe(true);
    // Logged out, or a fault in one answer: the station is still there.
    expect(stationLost({ ok: false, error: "login", offline: false, authRequired: true })).toBe(false);
  });

  it("every headline and detail line exists in EN and FR", () => {
    for (const k of [...Object.values(OPS_BANNER_HEADLINES), ...Object.values(OPS_BANNER_DETAIL)]) {
      expect(en[k], k).toBeTruthy();
      expect(fr[k], k).toBeTruthy();
    }
    expect(fr[OPS_BANNER_HEADLINES.simulation]).toMatch(/^SIMULATION/);
  });
});
