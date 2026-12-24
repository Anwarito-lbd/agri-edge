import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { en, fr } from "../src/lib/i18n";

const web = join(__dirname, "..");
const walk = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));

describe("the name on the website", () => {
  it("is Arpent in every sentence, in both languages", () => {
    for (const [lang, words] of Object.entries({ en, fr })) {
      const old = Object.entries(words).filter(([, v]) => /agri[- ]?edge/i.test(v));
      expect(old, lang).toEqual([]);
    }
  });
  it("is Arpent in page code, apart from technical addresses", () => {
    // The code repository, the Python package and its header keep their names.
    const technical = /github\.com\/Anwarito-lbd\/agri-edge|X-Agri-Edge-Demo|agri_edge|AGRIEDGE_|^\s*(\/\/|\*|\/\*)/;
    const left = walk(join(web, "src")).filter((f) => /\.tsx?$/.test(f)).flatMap((f) =>
      readFileSync(f, "utf8").split(/\r?\n/).filter((l) => /agri[-_ ]?edge/i.test(l) && !technical.test(l)));
    expect(left).toEqual([]);
  });
  it("is Arpent in the installed app and the logo files", () => {
    const files = ["public/manifest.webmanifest", ...["mark", "favicon", "logo-horizontal", "logo-horizontal-dark"].map((n) => `public/brand/${n}.svg`)];
    for (const f of files) {
      const text = readFileSync(join(web, f), "utf8");
      expect(text, f).toContain("Arpent");
      expect(text, f).not.toMatch(/agri-edge/i);
    }
  });
});
