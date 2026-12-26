import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const app = join(__dirname, "../src/app");
const css = readdirSync(app).filter((f) => f.endsWith(".css")).map((f) => readFileSync(join(app, f), "utf8")).join("\n");
const header = readFileSync(join(__dirname, "../src/components/Header.tsx"), "utf8");

describe("the header's state classes", () => {
  // The menu once used `open`, which is also a homepage section: opening it made the bar tall and dark.
  const states = [...header.matchAll(/\? " ([\w-]+)" : ""/g)].map((m) => m[1]);
  it.each(states)("%s is only styled on the header", (name) => {
    const rules = css.match(new RegExp(`[^\\s,{}]*\\.${name}(?![\\w-])`, "g")) ?? [];
    expect(rules.length).toBeGreaterThan(0);
    for (const rule of rules) expect(rule).toBe(`.nav.${name}`);
  });
  it("covers the open menu", () => expect(states).toContain("menu-open"));
});
