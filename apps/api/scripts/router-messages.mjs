#!/usr/bin/env node
/**
 * Writes the log messages a smart-router release writes, one file per release:
 * `apps/api/router-messages/<tag>.tsv`, one `<level>\t<message>` a line,
 * sorted by message. The files are the releases the fleet runs, from its
 * router floor (v1.7.6) up; router-messages.test.ts checks every message the
 * request views match (`ROUTER_MSG`) against them, with no network.
 *
 *   node apps/api/scripts/router-messages.mjs v1.7.6
 *   node apps/api/scripts/router-messages.mjs --repo ~/projects/smart-router v1.7.6
 *
 * The tags given are the whole set: a file for any other release is removed.
 * `--repo` (default: the public smart-router repo) takes a url or a local
 * checkout; each tag is shallow-cloned into a temporary directory.
 *
 * The rules and the file format are smart-router-infrastructure's
 * (scripts/router_messages.py), so a release's list is the same in both
 * repositories:
 *
 * - A message is the first argument of a `utils.Format*` call (the level is
 *   the function's: Error, Warning, Info, Debug, Trace, Fatal, Production), of
 *   a zerolog `.Info()`…`.Msg()` chain, of a function or closure that passes
 *   its string parameter on to one of those (`LogCodedError`,
 *   `logReceivedWithSeedAfterDapp`), or of a variable assigned a
 *   `utils.Format*` (`logDecision := utils.FormatDebug`). A wrapper call
 *   counts when its first argument starts with a string literal; any other
 *   `log…` / `Log…` helper called with one is level `any`.
 *   `FormatErrorSilent` writes no line, so its text is not a message.
 * - A message built from parts keeps its literal parts, a string constant
 *   resolved to its value, a `fmt.Sprintf` format with `{*}` for each verb,
 *   and `{*}` for each other part the code computes. A message with no
 *   literal text is not listed.
 * - A field escapes backslash, tab and line breaks, and writes a trailing
 *   space as `\s`.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const DEFAULT_REPO = "https://github.com/Magma-Devs/smart-router.git";
export const OUT_DIR = fileURLToPath(new URL("../router-messages/", import.meta.url));
export const HOLE = "{*}";
const TAG = /^v\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;

const LEVELS = {
  Error: "error", Warning: "warn", Info: "info", Debug: "debug", DebugErr: "debug",
  Trace: "trace", Fatal: "fatal", Production: "production",
};
const ZEROLOG_LEVELS = { Trace: "trace", Debug: "debug", Info: "info", Warn: "warn", Error: "error", Fatal: "fatal", Panic: "fatal" };
/** The levels a router at `info` writes; `any` is a helper whose level is decided at run time. */
export const SHIPPED = new Set(["info", "warn", "error", "fatal", "production", "any"]);
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

// --- Go source ---------------------------------------------------------------------

const GO_ESCAPES = { a: "\x07", b: "\b", f: "\f", n: "\n", r: "\r", t: "\t", v: "\v", "\\": "\\", "'": "'", '"': '"' };

export function goUnquote(tok) {
  if (tok.startsWith("`")) return tok.slice(1, -1);
  const body = tok.slice(1, -1);
  let out = "";
  for (let i = 0; i < body.length; ) {
    const c = body[i];
    if (c !== "\\") { out += c; i += 1; continue; }
    const n = body[i + 1];
    if (own(GO_ESCAPES, n)) { out += GO_ESCAPES[n]; i += 2; }
    else if (n === "x") { out += String.fromCodePoint(parseInt(body.slice(i + 2, i + 4), 16)); i += 4; }
    else if (n === "u") { out += String.fromCodePoint(parseInt(body.slice(i + 2, i + 6), 16)); i += 6; }
    else if (n === "U") { out += String.fromCodePoint(parseInt(body.slice(i + 2, i + 10), 16)); i += 10; }
    else { out += String.fromCodePoint(parseInt(body.slice(i + 1, i + 4), 8)); i += 4; }
  }
  return out;
}

const TOKEN = new RegExp(
  [
    String.raw`(?<comment>\/\/[^\n]*|\/\*[\s\S]*?\*\/)`,
    String.raw`(?<string>"(?:[^"\\\n]|\\.)*"|` + "`[^`]*`)",
    String.raw`(?<rune>'(?:[^'\\\n]|\\.)*')`,
    String.raw`(?<ident>[A-Za-z_][A-Za-z0-9_]*)`,
    String.raw`(?<number>[0-9][0-9A-Za-z_.]*)`,
    String.raw`(?<punct>:=|\.\.\.|&&|\|\||[-+*/%&|^<>=!]=?|[()\[\]{},;.:~])`,
    String.raw`(?<space>\s+)`,
  ].join("|"),
  "y",
);

/** Go tokens as [kind, text], comments and spaces dropped. */
export function tokens(src) {
  const out = [];
  let pos = 0;
  while (pos < src.length) {
    TOKEN.lastIndex = pos;
    const m = TOKEN.exec(src);
    if (!m) { pos += 1; continue; }
    pos = TOKEN.lastIndex;
    const kind = Object.keys(m.groups).find((k) => m.groups[k] !== undefined);
    if (kind !== "comment" && kind !== "space") out.push([kind, m[0]]);
  }
  return out;
}

const text = (toks, i) => (i >= 0 && i < toks.length ? toks[i][1] : "");
const kindOf = (toks, i) => (i >= 0 && i < toks.length ? toks[i][0] : "");

function addTo(map, key, values) {
  if (!map.has(key)) map.set(key, new Set());
  for (const v of values) map.get(key).add(v);
}

/** name → values, for `Name = "lit"` and `Name Type = "lit"` in const blocks and lines. */
function stringConsts(toks) {
  const found = new Map();
  const at = (k) => {
    if (kindOf(toks, k) !== "ident") return;
    for (const skip of [1, 2]) {
      if (k + skip + 1 < toks.length && text(toks, k + skip) === "=" && kindOf(toks, k + skip + 1) === "string") {
        if (text(toks, k + skip + 2) !== "+") addTo(found, text(toks, k), [goUnquote(text(toks, k + skip + 1))]);
        return;
      }
    }
  };
  for (let i = 0; i < toks.length; i++) {
    if (text(toks, i) !== "const") continue;
    const j = i + 1;
    if (text(toks, j) === "(") {
      let k = j + 1;
      while (k < toks.length && text(toks, k) !== ")") { at(k); k += 1; }
      i = k;
    } else at(j);
  }
  return found;
}

const OPEN = new Set(["(", "[", "{"]);
const CLOSE = new Set([")", "]", "}"]);

/** The tokens of the first argument of the call whose '(' is at openIdx. */
function firstArgument(toks, openIdx) {
  let depth = 0;
  const out = [];
  for (let j = openIdx + 1; j < toks.length; j++) {
    const [kind, t] = toks[j];
    if (kind === "punct" && OPEN.has(t)) depth += 1;
    else if (kind === "punct" && CLOSE.has(t)) {
      if (depth === 0) return out;
      depth -= 1;
    } else if (t === "," && depth === 0) return out;
    out.push(toks[j]);
  }
  return out;
}

function splitTop(arg, sep) {
  const parts = [];
  let cur = [];
  let depth = 0;
  for (const tok of arg) {
    const [kind, t] = tok;
    if (kind === "punct" && OPEN.has(t)) depth += 1;
    else if (kind === "punct" && CLOSE.has(t)) depth -= 1;
    if (kind === "punct" && t === sep && depth === 0) { parts.push(cur); cur = []; }
    else cur.push(tok);
  }
  parts.push(cur);
  return parts;
}

const VERB = /%(?:%|[-+# 0]*(?:\d+|\*)?(?:\.(?:\d+|\*))?[a-zA-Z])/g;

/** A message pattern: literal text with HOLE for each computed part. */
function patternOf(arg, consts) {
  let out = "";
  for (const operand of splitTop(arg, "+")) {
    if (operand.length === 1 && operand[0][0] === "string") { out += goUnquote(operand[0][1]); continue; }
    const names = operand.filter(([k]) => k === "ident").map(([, t]) => t);
    if (operand.length && operand.every(([k, t]) => k === "ident" || t === ".") && names.length) {
      const values = consts.get(names[names.length - 1]);
      if (values && values.size === 1) { out += [...values][0]; continue; }
    }
    if (operand.length > 4 && operand[0][1] === "fmt" && operand[1][1] === "." && operand[2][1] === "Sprintf"
        && operand[3][1] === "(" && operand[4][0] === "string") {
      out += goUnquote(operand[4][1]).replace(VERB, (m) => (m === "%%" ? "%" : HOLE));
      continue;
    }
    out += HOLE;
  }
  while (out.includes(HOLE + HOLE)) out = out.split(HOLE + HOLE).join(HOLE);
  return out;
}

/** The level of a `.Info()...Msg(` chain, read back to the statement start. */
function zerologLevel(toks, msgIdx) {
  const stops = new Set([";", "{", "}", "=", ":="]);
  for (let j = msgIdx - 1; j > Math.max(0, msgIdx - 60) && !stops.has(text(toks, j)); j--) {
    const [kind, t] = toks[j];
    if (kind === "ident" && own(ZEROLOG_LEVELS, t) && text(toks, j - 1) === "." && text(toks, j + 1) === "(") return ZEROLOG_LEVELS[t];
  }
  return null;
}

/** The levels of a direct log call at toks[i] (an ident before '('), or null. */
function directLevel(toks, i) {
  const t = text(toks, i);
  const prev = i ? text(toks, i - 1) : "";
  if (t.startsWith("Format") && own(LEVELS, t.slice(6))) {
    if ((prev === "." && i >= 2 && text(toks, i - 2) === "utils") || prev !== ".") return new Set([LEVELS[t.slice(6)]]);
  }
  if (t === "Msg" && prev === ".") {
    const level = zerologLevel(toks, i);
    return level ? new Set([level]) : null;
  }
  return null;
}

function blockEnd(toks, openIdx) {
  let depth = 0;
  for (let j = openIdx; j < toks.length; j++) {
    if (text(toks, j) === "{") depth += 1;
    else if (text(toks, j) === "}") {
      depth -= 1;
      if (depth === 0) return j;
    }
  }
  return toks.length - 1;
}

/** Levels at which the body toks[lo:hi] logs its string parameter `param`. */
function forwardedLevels(toks, lo, hi, param, wrappers) {
  const levels = new Set();
  for (let j = lo; j < hi; j++) {
    if (kindOf(toks, j) !== "ident" || text(toks, j + 1) !== "(" || text(toks, j - 1) === "func") continue;
    const arg = firstArgument(toks, j + 1);
    if (arg.length !== 1 || arg[0][1] !== param) continue;
    for (const l of directLevel(toks, j) ?? wrappers.get(text(toks, j)) ?? []) levels.add(l);
  }
  return levels;
}

/**
 * Functions that log their first string parameter: `func name(p string…` whose
 * body passes p to a log call (added to `wrappers`), and in one file
 * `name := utils.FormatX` or `name = func(p string…) {…}` (returned, per file).
 */
function findWrappers(parsed, wrappers) {
  const local = [];
  for (const toks of parsed) {
    const mine = new Map();
    for (let i = 0; i < toks.length - 4; i++) {
      const [kind, t] = toks[i];
      if (t === "func" && kind === "ident") {
        let j = i + 1;
        if (text(toks, j) === "(") {
          // A method's receiver, or a literal's parameters.
          let depth = 0;
          while (j < toks.length) {
            depth += text(toks, j) === "(" ? 1 : text(toks, j) === ")" ? -1 : 0;
            j += 1;
            if (depth === 0) break;
          }
          if (!(kindOf(toks, j) === "ident" && text(toks, j + 1) === "(")) j = i;
        }
        const name = j > i && kindOf(toks, j) === "ident" ? text(toks, j) : null;
        const params = j + 1;
        if (params + 2 < toks.length && text(toks, params) === "(" && kindOf(toks, params + 1) === "ident" && text(toks, params + 2) === "string") {
          let body = params;
          while (body < toks.length && text(toks, body) !== "{") body += 1;
          const end = blockEnd(toks, body);
          const levels = forwardedLevels(toks, body, end, text(toks, params + 1), new Map([...wrappers, ...mine]));
          let target = name;
          if (!name && i >= 2 && (text(toks, i - 1) === "=" || text(toks, i - 1) === ":=")) target = text(toks, i - 2);
          if (target && levels.size) addTo(name ? wrappers : mine, target, levels);
        }
      } else if (kind === "ident" && (text(toks, i + 1) === "=" || text(toks, i + 1) === ":=") && text(toks, i + 2) === "utils"
          && text(toks, i + 3) === "." && text(toks, i + 4).startsWith("Format") && own(LEVELS, text(toks, i + 4).slice(6))) {
        addTo(mine, t, [LEVELS[text(toks, i + 4).slice(6)]]);
      }
    }
    local.push(mine);
  }
  return local;
}

const snapshot = (m) => JSON.stringify([...m].map(([k, v]) => [k, [...v].sort()]).sort());
/** Python's string order: by code point. */
const byCodePoint = (a, b) => {
  const x = [...a], y = [...b];
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    const d = x[i].codePointAt(0) - y[i].codePointAt(0);
    if (d) return d;
  }
  return x.length - y.length;
};

/**
 * Every [level, message] the Go sources write, sorted by message, then level.
 * `files` is `[{ path, text }]`; test files and vendored code are left out.
 */
export function messagesOf(files) {
  const sources = files.filter((f) => f.path.endsWith(".go") && !f.path.endsWith("_test.go") && !/(^|\/)vendor\//.test(f.path));
  const parsed = [];
  const consts = new Map();
  for (const f of sources) {
    const toks = tokens(f.text);
    parsed.push(toks);
    for (const [name, values] of stringConsts(toks)) addTo(consts, name, values);
  }
  // Wrappers of wrappers: until nothing new is found.
  const wrappers = new Map();
  let before = null;
  let local = [];
  while (before !== snapshot(wrappers)) {
    before = snapshot(wrappers);
    local = findWrappers(parsed, wrappers);
  }
  const found = new Map();
  parsed.forEach((toks, n) => {
    const mine = local[n];
    for (let i = 0; i < toks.length; i++) {
      if (kindOf(toks, i) !== "ident" || i + 1 >= toks.length || text(toks, i + 1) !== "(") continue;
      if (i && text(toks, i - 1) === "func") continue;
      const arg = firstArgument(toks, i + 1);
      const literal = arg.length > 0 && arg[0][0] === "string";
      const name = text(toks, i);
      let levels = directLevel(toks, i);
      if (levels === null && literal) {
        levels = mine.get(name) ?? wrappers.get(name) ?? null;
        if ((!levels || !levels.size) && /^[lL]og[A-Z]/.test(name) && name !== "LogAttr" && name !== "LoggingLevel") levels = new Set(["any"]);
      }
      if (!levels || !levels.size) continue;
      const pattern = patternOf(arg, consts);
      if (!pattern.split(HOLE).join("").trim()) continue;
      for (const level of levels) found.set(`${level}\t${pattern}`, [level, pattern]);
    }
  });
  return [...found.values()].sort((a, b) => byCodePoint(a[1], b[1]) || byCodePoint(a[0], b[0]));
}

// --- The files ---------------------------------------------------------------------

export function escapeField(value) {
  const t = value.replace(/\\/g, "\\\\").replace(/\t/g, "\\t").replace(/\n/g, "\\n").replace(/\r/g, "\\r");
  const body = t.replace(/ +$/, "");
  return body + "\\s".repeat(t.length - body.length);
}

export function unescapeField(value) {
  return value.replace(/\\(.)/g, (_, c) => ({ t: "\t", n: "\n", r: "\r", s: " " })[c] ?? c);
}

/** A release file's [level, message] pairs. */
export function readList(path) {
  return readFileSync(path, "utf8").split("\n").filter((l) => l && !l.startsWith("#")).map((l) => {
    const tab = l.indexOf("\t");
    return [l.slice(0, tab), unescapeField(l.slice(tab + 1))];
  });
}

/** Every `.go` file under `dir`, as `messagesOf` takes them. */
export function goFilesUnder(dir) {
  const files = [];
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      if (name === ".git" || name === "vendor" || name === "node_modules") continue;
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (name.endsWith(".go")) files.push({ path: p.slice(dir.length + 1), text: readFileSync(p, "utf8") });
    }
  };
  walk(dir);
  return files;
}

function main(argv) {
  let repo = DEFAULT_REPO;
  const tags = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--repo") repo = argv[++i] ?? "";
    else tags.push(argv[i]);
  }
  if (!repo || !tags.length || tags.some((t) => !TAG.test(t))) {
    console.error("usage: router-messages.mjs [--repo <url|path>] <tag> [<tag>...]   e.g. v1.7.6");
    process.exit(2);
  }
  mkdirSync(OUT_DIR, { recursive: true });
  // A local checkout clones shallow only as a file:// url.
  const source = existsSync(repo) ? pathToFileURL(resolve(repo)).href : repo;
  for (const tag of tags) {
    const dir = mkdtempSync(join(tmpdir(), "router-messages-"));
    try {
      execFileSync("git", ["-c", "advice.detachedHead=false", "clone", "--quiet", "--depth", "1", "--branch", tag, source, dir], { stdio: ["ignore", "ignore", "inherit"] });
      const commit = execFileSync("git", ["-C", dir, "rev-parse", "HEAD"], { encoding: "utf8" }).trim().slice(0, 12);
      const messages = messagesOf(goFilesUnder(dir));
      writeFileSync(join(OUT_DIR, `${tag}.tsv`), [
        `# Written by \`node apps/api/scripts/router-messages.mjs\` from smart-router ${tag} (${commit}). Do not edit by hand.`,
        "# <level>\\t<message>; {*} is a part the code computes. apps/api/scripts/router-messages.mjs says how each is read.",
        ...messages.map(([level, message]) => `${level}\t${escapeField(message)}`),
      ].join("\n") + "\n");
      console.log(`${tag}: ${messages.length} messages`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  for (const name of readdirSync(OUT_DIR)) {
    if (/\.(tsv|txt)$/.test(name) && !tags.includes(name.replace(/\.(tsv|txt)$/, ""))) {
      rmSync(join(OUT_DIR, name));
      console.log(`${name}: removed`);
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
