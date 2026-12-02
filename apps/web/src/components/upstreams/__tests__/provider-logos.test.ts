import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PROVIDER_LOGOS, UPSTREAM_CATALOG } from "@/components/upstreams/catalog";
import { UpstreamLogo } from "@/components/upstreams/UpstreamLogo";

/* MAG-4269: provider logos are vendored SVGs, served by the dashboard itself,
 * in the chain icons' house style. These pin the files to the catalogue, their
 * shape to the house style, and the component to the local file. */

const DIR = fileURLToPath(new URL("../../../../public/providers/", import.meta.url));
const SRC = fileURLToPath(new URL("../../../", import.meta.url));
const files = readdirSync(DIR).filter((f) => f.endsWith(".svg"));

describe("provider logos", () => {
  it("every vendored logo is a catalogue provider, and every listed one has its file", () => {
    const ids = new Set(UPSTREAM_CATALOG.map((c) => c.id));
    for (const id of PROVIDER_LOGOS) expect(ids.has(id), id).toBe(true);
    expect(files.map((f) => f.slice(0, -".svg".length)).sort()).toEqual([...PROVIDER_LOGOS].sort());
  });

  it("each logo is the 24x24 house style and holds only shapes", () => {
    // QuickNode's brand rules forbid its mark inside a rounded container, so its
    // icon is its own app icon's square tile rather than the circle (README).
    const squareTiles = new Set(["quicknode.svg"]);
    for (const f of files) {
      const svg = readFileSync(DIR + f, "utf8");
      expect(svg.startsWith('<svg width="24" height="24" viewBox="0 0 24 24"'), f).toBe(true);
      expect(svg, f).toContain(squareTiles.has(f) ? '<rect width="24" height="24"' : '<circle cx="12" cy="12" r="12"');
      expect(svg, f).toContain("translate(12 12) scale(0.72) translate(-12 -12)");
      const tags = new Set([...svg.matchAll(/<([a-zA-Z]+)/g)].map((m) => m[1] ?? ""));
      expect([...tags].filter((t) => !["svg", "circle", "rect", "g", "path"].includes(t)), f).toEqual([]);
      // Served from the dashboard's own origin, so nothing that could run or fetch.
      expect(svg, f).not.toMatch(/script|href|style|url\(|foreignObject|\son[a-z]+=/i);
    }
  });

  it("the folder's README records every logo's source", () => {
    const readme = readFileSync(DIR + "README.md", "utf8");
    for (const id of PROVIDER_LOGOS) expect(readme, id).toContain(`| \`${id}\` |`);
  });

  it("renders the local file for a vendored provider and the server icon for the rest", () => {
    const logo = renderToStaticMarkup(createElement(UpstreamLogo, { id: "alchemy", size: 18 }));
    expect(logo).toContain('src="/providers/alchemy.svg"');

    for (const id of ["blockpi", "not-a-provider", null]) {
      const fallback = renderToStaticMarkup(createElement(UpstreamLogo, { id, size: 18 }));
      expect(fallback, String(id)).not.toContain("<img");
      expect(fallback, String(id)).toContain("<svg");
    }
  });

  it("asks no external logo service", () => {
    const sources = readdirSync(SRC, { recursive: true, encoding: "utf8" })
      .filter((f) => /\.(ts|tsx)$/.test(f) && !f.includes("__tests__"));
    expect(sources.length).toBeGreaterThan(50);
    const offenders = sources.filter((f) => readFileSync(SRC + f, "utf8").includes("clearbit"));
    expect(offenders).toEqual([]);
  });
});
