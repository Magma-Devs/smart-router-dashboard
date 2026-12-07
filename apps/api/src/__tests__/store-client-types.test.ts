/**
 * The store clients take only query text the api built: `PromQL` for
 * Prometheus, `LogQL` for Loki. `pnpm typecheck` skips test files, so this
 * compiles a snippet with the TypeScript compiler against the real clients
 * and reads the errors: a request's string handed to a client must not
 * compile, as text or interpolated into a plain template. Every public method
 * of both clients is listed here, so a new one is classified before it ships.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const here = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE = path.join(here, "store-client-fixture.ts");

/** The public methods a class declares, by name. */
function publicMethods(program: ts.Program, file: string, className: string): string[] {
  const source = program.getSourceFiles().find((f) => path.resolve(f.fileName) === path.resolve(here, file));
  const names: string[] = [];
  source?.forEachChild((node) => {
    if (!ts.isClassDeclaration(node) || node.name?.text !== className) return;
    for (const member of node.members) {
      if (!ts.isMethodDeclaration(member) || !ts.isIdentifier(member.name)) continue;
      const hidden = ts.getModifiers(member)?.some((m) => m.kind === ts.SyntaxKind.PrivateKeyword || m.kind === ts.SyntaxKind.ProtectedKeyword);
      if (!hidden) names.push(member.name.text);
    }
  });
  return names.sort();
}

function compile(code: string): { line: number; code: number; message: string }[] {
  return compiled(code).errors;
}

function compiled(code: string): { program: ts.Program; errors: { line: number; code: number; message: string }[] } {
  const tsconfig = path.join(here, "../../tsconfig.json");
  const parsed = ts.parseJsonConfigFileContent(ts.readConfigFile(tsconfig, ts.sys.readFile).config, ts.sys, path.dirname(tsconfig));
  const options = { ...parsed.options, noEmit: true, declaration: false, declarationMap: false, sourceMap: false };
  const host = ts.createCompilerHost(options);
  const { getSourceFile, fileExists, readFile } = host;
  host.getSourceFile = (name, lang, ...rest) =>
    path.resolve(name) === FIXTURE ? ts.createSourceFile(name, code, lang) : getSourceFile.call(host, name, lang, ...rest);
  host.fileExists = (name) => path.resolve(name) === FIXTURE || fileExists.call(host, name);
  host.readFile = (name) => (path.resolve(name) === FIXTURE ? code : readFile.call(host, name));
  const program = ts.createProgram([FIXTURE], options, host);
  const errors = ts
    .getPreEmitDiagnostics(program)
    .filter((d) => d.file && path.resolve(d.file.fileName) === FIXTURE)
    .map((d) => ({
      line: d.file!.getLineAndCharacterOfPosition(d.start ?? 0).line + 1,
      code: d.code,
      message: ts.flattenDiagnosticMessageText(d.messageText, "\n"),
    }));
  return { program, errors };
}

/** Every public method of the Prometheus client that sends query text, called with a plain string. */
const PROM_READS: Record<string, string> = {
  query: "prom.query(raw)",
  queryRange: 'prom.queryRange(raw, 0, 1, "60s")',
  queryAtOrNull: "prom.queryAtOrNull(raw, 0)",
  queryRangeOrNull: 'prom.queryRangeOrNull(raw, 0, 1, "60s")',
  scalar: "prom.scalar(raw)",
};
/** Its methods that take no query text. */
const PROM_OTHER = ["ping", "withScope"];

/** Every public method of the Loki client that sends query text, called with a plain string. */
const LOKI_READS: Record<string, string> = {
  queryRange: 'loki.queryRange(raw, 0, 1, 1, "forward")',
  queryRangeNs: 'loki.queryRangeNs(raw, "0", "1", 1, "forward")',
  metricRange: "loki.metricRange(raw, 0, 1, 60)",
  metricAt: "loki.metricAt(raw, 0)",
  count: "loki.count(raw)",
  labelValues: 'loki.labelValues("chain", raw, 0, 1)',
  hasStreams: "loki.hasStreams(raw, 0, 1)",
  volume: "loki.volume(raw, 0, 1)",
};

describe("store clients", () => {
  it("refuse a request's string as a query, take what the builders make", { timeout: 60_000 }, () => {
    const errors = compile(
      [
        'import { logql, promql, qRequestsTotal } from "@sr/shared";', // 1
        'import type { PrometheusClient } from "../services/prometheus-client.js";', // 2
        'import type { LokiClient } from "../services/loki-client.js";', // 3
        "declare const prom: PrometheusClient;", // 4
        "declare const loki: LokiClient;", // 5
        "declare const request: { query: { query: string; spec: string } };", // 6
        "export const a = prom.query(promql`up`);", // 7: fine
        "export const b = prom.query(qRequestsTotal(request.query.spec, \"1h\"));", // 8: fine, the builder escapes the value
        "export const c = loki.count(logql`sum(count_over_time({a=\"b\"}[1m]))`);", // 9: fine
        "export const d = prom.query(request.query.query);", // 10: refused
        "export const e = prom.scalar(`count(${request.query.spec})`);", // 11: refused
        "export const f = prom.queryRange(request.query.query, 0, 1, \"60s\");", // 12: refused
        "export const g = loki.queryRange(request.query.query, 0, 1, 1, \"forward\");", // 13: refused
        "export const h = loki.count(promql`up`);", // 14: refused - PromQL is not LogQL
        "export const i = prom.query(promql`up{spec=\"${request.query.spec}\"}`);", // 15: refused
      ].join("\n"),
    );
    expect([...new Set(errors.map((e) => e.line))].sort((x, y) => x - y), JSON.stringify(errors)).toEqual([10, 11, 12, 13, 14, 15]);
    expect(errors.every((e) => e.code === 2322 || e.code === 2345), JSON.stringify(errors)).toBe(true);
  });

  it("every public method that sends query text refuses a plain string", { timeout: 60_000 }, () => {
    const calls = [...Object.values(PROM_READS), ...Object.values(LOKI_READS)];
    const { program, errors } = compiled(
      [
        'import type { PrometheusClient } from "../services/prometheus-client.js";', // 1
        'import type { LokiClient } from "../services/loki-client.js";', // 2
        "declare const prom: PrometheusClient;", // 3
        "declare const loki: LokiClient;", // 4
        "declare const raw: string;", // 5
        ...calls.map((call, i) => `export const r${i} = ${call};`), // 6 on: each refused
      ].join("\n"),
    );
    expect([...new Set(errors.map((e) => e.line))].sort((x, y) => x - y), JSON.stringify(errors)).toEqual(calls.map((_, i) => i + 6));
    expect(errors.every((e) => e.code === 2345), JSON.stringify(errors)).toBe(true);
    // A method added to a client is listed above, as a read or not, before this passes.
    expect(publicMethods(program, "../services/prometheus-client.ts", "PrometheusClient")).toEqual([...Object.keys(PROM_READS), ...PROM_OTHER].sort());
    expect(publicMethods(program, "../services/loki-client.ts", "LokiClient")).toEqual(Object.keys(LOKI_READS).sort());
  });
});
