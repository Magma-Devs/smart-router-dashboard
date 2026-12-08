import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { isTrackName } from "@sr/shared";

/**
 * Every button, link and clicked element carries a stable `data-track` name,
 * so Mixpanel's clicks, dead clicks and rage clicks say which element it was
 * (docs/analytics.md). A session replay is masked, so without the name a rage
 * click says only "a span".
 */
const SRC = join(__dirname, "../..");

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "__tests__" ? [] : files(path);
    return path.endsWith(".tsx") ? [path] : [];
  });
}

/** A click handler on a tag: the `onClick=` attribute, or an `onClick:` key of an object spread into it. */
const CLICKED = /\sonClick=|[\s{,]onClick\s*:/;

/** Each JSX opening tag of a button or link, or of anything clicked: its text up to the closing `>`. */
function clickableTags(source: string): { tag: string; line: number }[] {
  const out: { tag: string; line: number }[] = [];
  const open = /<([A-Za-z][\w.]*)(?=[\s>/])/g;
  for (let m = open.exec(source); m; m = open.exec(source)) {
    let depth = 0;
    let i = m.index + m[0].length;
    let quote: string | null = null;
    for (; i < source.length; i++) {
      const c = source[i];
      if (quote) {
        if (c === quote && source[i - 1] !== "\\") quote = null;
        continue;
      }
      if (depth > 0 && (c === '"' || c === "'" || c === "`")) quote = c;
      else if (depth === 0 && c === '"') quote = c;
      else if (c === "{") depth++;
      else if (c === "}") depth--;
      else if (c === ">" && depth === 0) break;
    }
    const tag = source.slice(m.index, i + 1);
    const name = m[1]!;
    const isLink = name === "button" || name === "a" || name === "Link";
    if (isLink || CLICKED.test(tag)) out.push({ tag, line: source.slice(0, m.index).split("\n").length });
  }
  return out;
}

describe("data-track names", () => {
  const all = files(SRC).flatMap((file) =>
    clickableTags(readFileSync(file, "utf8")).map((t) => ({ ...t, file: relative(SRC, file) })),
  );

  it("finds the clickable elements", () => {
    expect(all.length).toBeGreaterThan(150);
  });

  it("names every button, link and clicked element", () => {
    const unnamed = all.filter((t) => !/\sdata-track=/.test(t.tag)).map((t) => `${t.file}:${t.line}`);
    expect(unnamed).toEqual([]);
  });

  it("writes every literal name as <area>.<element>", () => {
    const bad = all
      .map((t) => ({ ...t, name: /\sdata-track="([^"]*)"/.exec(t.tag)?.[1] }))
      .filter((t) => t.name !== undefined && !isTrackName(t.name))
      .map((t) => `${t.file}:${t.line} ${t.name}`);
    expect(bad).toEqual([]);
  });
});
