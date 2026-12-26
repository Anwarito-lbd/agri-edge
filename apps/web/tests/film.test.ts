import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { fade } from "@/components/useFilm";
import film from "@/lib/film.json";
import { coarseToFine } from "@/lib/frames";

const root = (p: string) => fileURLToPath(new URL(`../${p}`, import.meta.url));

describe("the homepage films", () => {
  it("has a picture for every frame", () => {
    for (const [cut, count] of [["wide", film.wide.patches.length], ["tall", film.tall.patches.length], ["open", film.open.parts.length]] as const) {
      for (let i = 0; i < count; i++) expect(existsSync(root(`public/film/${cut}/${String(i).padStart(3, "0")}.avif`)), `${cut} ${i}`).toBe(true);
    }
    expect(film.height).toHaveLength(film.wide.patches.length);
    expect(film.tall.patches).toHaveLength(film.wide.patches.length);
  });

  it("has a WebP of each picture a browser without AVIF falls back to", () => {
    for (const f of ["wide/000", "tall/000", "open/000", "open/047"]) expect(existsSync(root(`public/film/${f}.webp`)), f).toBe(true);
  });

  it("only ever climbs, and ends with all five patches in view", () => {
    film.height.forEach((h, i) => i && expect(h).toBeGreaterThanOrEqual(film.height[i - 1]));
    for (const cut of [film.wide, film.tall]) {
      const last = cut.patches.at(-1)!;
      expect(last).toHaveLength(5);
      for (const box of last) for (const v of box!) {
        expect(v).toBeGreaterThan(0);
        expect(v).toBeLessThan(1);
      }
    }
  });

  it("fetches each frame once, ends and middle first", () => {
    const order = coarseToFine(96);
    expect(order.slice(0, 3)).toEqual([0, 95, 64]);
    expect([...order].sort((a, b) => a - b)).toEqual(Array.from({ length: 96 }, (_, i) => i));
  });

  it("fades a caption in, holds it, and fades it out", () => {
    const when = [0.2, 0.4, 0.6, 0.8] as const;
    expect([0.1, 0.3, 0.5, 0.7, 0.9].map((t) => Number(fade(t, when).toFixed(2)))).toEqual([0, 0.5, 1, 0.5, 0]);
  });
});

describe("the detector scores on the homepage", () => {
  it("are the ones in the repository's own results table", () => {
    const page = readFileSync(root("src/components/pages/HomeContent.tsx"), "utf8");
    const results = readFileSync(root("../../HANDOFF.md"), "utf8");
    const scores = [...page.matchAll(/ap50: ([\d.]+)/g)].map((m) => m[1]);
    expect(scores).toHaveLength(2);
    for (const score of scores) expect(results, score).toContain(score);
  });
});
