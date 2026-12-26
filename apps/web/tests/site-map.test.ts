import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import config from "../next.config";

const root = join(__dirname, "..");
const read = (file: string) => readFileSync(join(root, file), "utf8");
const isPage = (path: string) => existsSync(join(root, "src/app", path, "page.tsx"));
const links = (file: string) => [...read(file).matchAll(/href: "(\/[^"#]*)"/g)].map((m) => m[1]);

/** Every address the public site has had. People have links to them. */
const OLD = ["/", "/why", "/product", "/hardware", "/proof", "/plan", "/about", "/pricing", "/vision", "/app", "/ops", "/dashboard"];

describe("the site map", () => {
  it.each(OLD)("%s still leads to a page", async (path) => {
    const redirects = await config.redirects!();
    const to = redirects.find((r) => r.source === path)?.destination ?? path;
    expect(isPage(to)).toBe(true);
  });

  it("keeps the menu to four links", () => expect(links("src/components/Header.tsx")).toHaveLength(4));

  it.each([...links("src/components/Header.tsx"), ...links("src/components/Footer.tsx")])("%s in the menu or footer is a page", (path) => {
    expect(isPage(path)).toBe(true);
  });
});
