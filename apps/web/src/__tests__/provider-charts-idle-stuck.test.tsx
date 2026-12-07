import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TimePoint, UpstreamMetrics, UpstreamPeers } from "@sr/shared";
import { LineChart, type Series } from "@/components/gateway/charts";
import { PMBody } from "@/components/metrics/upstream/PMBody";

const fixture = vi.hoisted(() => ({ peers: undefined as UpstreamPeers | undefined }));
vi.mock("@/hooks/use-api", () => ({
  useApi: (path: string | null) => ({
    data: path?.includes("/upstream-peers?") ? fixture.peers : undefined,
    isLoading: false,
    isValidating: false,
  }),
}));
vi.mock("@/components/gateway/FiltersProvider", () => ({
  useFilters: () => ({ scopeQ: "", routerId: null }),
}));

/** The dotted grey stretches a chart drew, as [x1, y1, x2, y2]. */
function dotted(html: string): number[][] {
  return [...html.matchAll(/<line [^>]*stroke-dasharray="1 4"[^>]*>/g)].map(([tag]) =>
    ["x1", "y1", "x2", "y2"].map((a) => Number(new RegExp(` ${a}="([^"]+)"`).exec(tag)![1])));
}

/** How many separate runs the solid line of the only series is drawn in. */
const runs = (html: string) => (/<path d="([^"]+)" fill="none"/.exec(html)?.[1]?.match(/M /g) ?? []).length;

const chart = (series: Series[], extra: Record<string, unknown> = {}) =>
  renderToStaticMarkup(createElement(LineChart, { series, height: 200, yDomain: [0, 100] as [number, number], maxGap: 5, ...extra }));

describe("LineChart - a stretch with nothing to measure (Series.idle)", () => {
  const values = [40, 50, NaN, NaN, 80, 70, 60, 60, 60, 60, 60, 60];

  it("bridges a missing stretch within maxGap when the series names no idle points", () => {
    const html = chart([{ values }]);
    expect(runs(html)).toBe(1);
    expect(dotted(html)).toEqual([]);
  });

  it("breaks the line at idle points and joins the points either side with a dotted bridge at their heights", () => {
    const idle = values.map((v) => !Number.isFinite(v));
    const html = chart([{ values, idle }]);
    expect(runs(html)).toBe(2);
    const [bridge, ...rest] = dotted(html);
    expect(rest).toEqual([]);
    const [x1, y1, x2, y2] = bridge!;
    expect(x2).toBeGreaterThan(x1!);
    // From 50 down to 80: the bridge climbs, it is not a flat line.
    expect(y2).toBeLessThan(y1!);
  });

  it("runs along the floor before the first measured point and after the last", () => {
    const edge = [NaN, NaN, 50, 60, 70, 80, 70, 60, 50, 40, NaN, NaN];
    const html = chart([{ values: edge, idle: edge.map((v) => !Number.isFinite(v)) }]);
    const segs = dotted(html);
    expect(segs).toHaveLength(2);
    for (const [, y1, , y2] of segs) expect(y1).toBe(y2);
    // Both on one floor, below every measured point (y grows downwards).
    expect(segs[0]![1]).toBe(segs[1]![1]);
    const lineYs = [.../<path d="([^"]+)" fill="none"/.exec(html)![1]!.matchAll(/[\d.]+ ([\d.]+)/g)].map((m) => Number(m[1]));
    expect(segs[0]![1]).toBeGreaterThan(Math.max(...lineYs));
  });

  it("runs along the floor across a stretch longer than a tenth of the chart, so two far points draw no trend", () => {
    const long = [20, 30, ...new Array<number>(16).fill(NaN), 90, 80];
    const html = chart([{ values: long, idle: long.map((v) => !Number.isFinite(v)) }], { maxGap: 0 });
    const [seg, ...rest] = dotted(html);
    expect(rest).toEqual([]);
    expect(seg![1]).toBe(seg![3]);
  });

  it("draws nothing dotted for a gap that is not idle - no data stays a gap", () => {
    const html = chart([{ values, idle: values.map(() => false) }], { maxGap: 0 });
    expect(runs(html)).toBe(2);
    expect(dotted(html)).toEqual([]);
  });
});

describe("LineChart - markers", () => {
  it("writes a marker's words at its point, and nothing for a point with no value", () => {
    const series: Series[] = [{ values: [10, 20, NaN, 40] }];
    const html = chart(series, { markers: [{ si: 0, i: 1, label: "alpha stuck from 15:01" }, { si: 0, i: 2, label: "never drawn" }] });
    expect(html).toContain("alpha stuck from 15:01");
    expect(html).not.toContain("never drawn");
  });
});

const STEP = 60;
const START = 1_800_000_000;
const N = 30;
const points = (at: (k: number) => number | null): TimePoint[] =>
  Array.from({ length: N }, (_, k) => ({ t: START + k * STEP, v: at(k) })).filter((p): p is TimePoint => p.v != null);

const pm = { endpointId: "alpha", spec: "ETH1" } as UpstreamMetrics;
const body = () => renderToStaticMarkup(createElement(PMBody, { pm, detail: undefined, name: "alpha", timeWindow: "1h" as const }));
const peersOf = (upstreams: UpstreamPeers["upstreams"]): UpstreamPeers => ({
  spec: "ETH1", available: true, failed: [], grid: { start: START, end: START + (N - 1) * STEP, stepSec: STEP }, upstreams,
});

beforeEach(() => {
  fixture.peers = undefined;
});

describe("PMBody - the latency chart where a provider answered nothing", () => {
  it("draws the dotted stretch and its key where a provider has a volume point and no latency", () => {
    fixture.peers = peersOf([
      { upstream: "alpha", latencyP95: points((k) => (k >= 10 && k < 14 ? null : 120)), rps: points(() => 2), latestBlock: points((k) => 100 + k) },
    ]);
    const html = body();
    expect(html).toContain("No requests answered");
    expect(dotted(html).length).toBeGreaterThan(0);
  });

  it("leaves a gap where nothing was read at all, and shows no key", () => {
    fixture.peers = peersOf([
      { upstream: "alpha", latencyP95: points((k) => (k >= 10 && k < 14 ? null : 120)), rps: points((k) => (k >= 10 && k < 14 ? null : 2)), latestBlock: points((k) => 100 + k) },
    ]);
    const html = body();
    expect(dotted(html)).toEqual([]);
    expect(html).not.toContain("No requests answered</span>");
  });

  it("gives the relay cache no dotted line: it answers without a provider and has no latency of its own", () => {
    fixture.peers = peersOf([
      { upstream: "alpha", latencyP95: points(() => 120), rps: points(() => 2), latestBlock: points((k) => 100 + k) },
      { upstream: "Cached", latencyP95: [], rps: points(() => 5), latestBlock: [] },
    ]);
    expect(dotted(body())).toEqual([]);
  });
});

describe("PMBody - a provider stuck on one block", () => {
  it("marks the point a peer's tip went flat for the alert's time while the chain moved on", () => {
    fixture.peers = peersOf([
      { upstream: "alpha", latencyP95: points(() => 120), rps: points(() => 2), latestBlock: points((k) => 100 + k) },
      // Flat from point 5: 24 minutes on one block, over ETH1's 10.
      { upstream: "beta", latencyP95: points(() => 90), rps: points(() => 1), latestBlock: points((k) => 100 + Math.min(k, 5)) },
    ]);
    const html = body();
    expect(html).toMatch(/beta stuck from \d/);
    expect(html).not.toMatch(/alpha stuck from/);
    expect(html).toContain("Stuck on one block for 10 minutes or more");
  });

  it("marks nothing while every provider climbs", () => {
    fixture.peers = peersOf([
      { upstream: "alpha", latencyP95: points(() => 120), rps: points(() => 2), latestBlock: points((k) => 100 + k) },
      { upstream: "beta", latencyP95: points(() => 90), rps: points(() => 1), latestBlock: points((k) => 100 + k) },
    ]);
    expect(body()).not.toMatch(/stuck from/);
  });
});
