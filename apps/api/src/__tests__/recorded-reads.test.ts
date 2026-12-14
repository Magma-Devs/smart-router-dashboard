import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { RECORDED, RECORDED_PROBED_APART, recordedReadsFor, recordedReadsPolicy, recordedSeriesReadings, setRecordedReads } from "@sr/shared";
import { buildApp } from "../app.js";
import { config } from "../config.js";
import { MetricsService } from "../services/metrics.js";
import { MetricsDetailService } from "../services/metrics-detail.js";
import type { PrometheusClient, PromVectorSample } from "../services/prometheus-client.js";

const AGE = "time() - max(timestamp(";
const HISTORY = "time() - min(min_over_time(timestamp(";
const SCRAPE = "600 / max(count_over_time(";
/** The reads of the series probed apart: their newest samples, and their oldest in each stretch. */
const APART_AGE = "time() - max by (series) (";
const APART_HISTORY = "time() - min by (series) (";
const isApartFar = (query: string): boolean => query.startsWith(APART_HISTORY) && query.includes(" offset 30d");
/** The history probe's older stretch: the same read, ending 30 days back. */
const isFar = (query: string): boolean => query.startsWith(HISTORY) && query.includes(" offset 30d");
const isNear = (query: string): boolean => query.startsWith(HISTORY) && !isFar(query);

/** What the stubbed store answers each probe read with; a test may change it between probes. */
interface StoreState {
  age: number | null | "error";
  /** The oldest sample in the newer stretch, and in the older one. */
  near: number | null | "error";
  far: number | null | "error";
  scrape: number | null;
  /** The series probed apart, each answered with the same value; `missing` are indices the store does not hold. Absent: none held. */
  apart?: { age: number | null | "error"; near: number | null | "error"; far: number | null | "error"; missing?: number[] };
}

/** A store that answers the probe's reads from `state` and everything else empty. */
function store(state: StoreState): string[] {
  const sent: string[] = [];
  const vector = (value: number | null): Response =>
    Response.json({ status: "success", data: { resultType: "vector", result: value === null ? [] : [{ metric: {}, value: [1, String(value)] }] } });
  vi.stubGlobal("fetch", async (input: URL | string) => {
    const url = typeof input === "string" ? input : input.toString();
    const query = new URL(url).searchParams.get("query") ?? "";
    sent.push(query);
    if (query.startsWith(APART_AGE) || query.startsWith(APART_HISTORY)) {
      const value = state.apart === undefined ? null : query.startsWith(APART_AGE) ? state.apart.age : isApartFar(query) ? state.apart.far : state.apart.near;
      if (value === "error") return new Response("boom", { status: 500 });
      const held = RECORDED_PROBED_APART.map((_, i) => i).filter((i) => !(state.apart?.missing ?? []).includes(i));
      const result = value === null ? [] : held.map((i) => ({ metric: { series: String(i) }, value: [1, String(value)] }));
      return Response.json({ status: "success", data: { resultType: "vector", result } });
    }
    if (query.startsWith(AGE)) return state.age === "error" ? new Response("boom", { status: 500 }) : vector(state.age);
    if (query.startsWith(HISTORY)) {
      const oldest = isFar(query) ? state.far : state.near;
      return oldest === "error" ? new Response("boom", { status: 500 }) : vector(oldest);
    }
    // The raw sample spacing: 15 s on the fleet, whatever the test says otherwise.
    if (query.startsWith(SCRAPE)) return vector(state.scrape);
    return vector(null);
  });
  return sent;
}

/**
 * A store that answers the freshness probe with a given age and everything
 * else empty. The oldest recorded sample is thirty days back when the series
 * exist at all, and the older stretch holds none.
 */
function mockStore(ageSec: number | null | "error", historySec = 2_592_000, scrapeSec: number | null = 15): string[] {
  return store({ age: ageSec, near: ageSec === null || ageSec === "error" ? null : historySec, far: null, scrape: scrapeSec });
}

let app: FastifyInstance | null = null;

beforeEach(() => {
  vi.useRealTimers();
});

afterEach(async () => {
  await app?.close();
  app = null;
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  setRecordedReads({ from: null, available: false });
});

describe("the freshness probe", () => {
  const PROBE = "time() - max(timestamp(";

  it("is armed by the first metrics request, never at boot, and that request sees the answer", async () => {
    const sent = mockStore(40);
    app = await buildApp();
    await app.ready();
    expect(sent.filter((q) => q.startsWith(PROBE))).toHaveLength(0);
    expect(recordedReadsPolicy()).toEqual({ from: "3h", available: false, historySeconds: null });
    const res = await app.inject({ method: "GET", url: "/api/metrics/specs" });
    expect(res.statusCode).toBe(200);
    expect(recordedReadsPolicy()).toEqual({ from: "3h", available: true, historySeconds: 2_592_000 });
    // One probe, and the request's own read came after it.
    const probeAt = sent.findIndex((q) => q.startsWith(PROBE));
    expect(probeAt).toBeGreaterThanOrEqual(0);
    expect(sent.filter((q) => q.startsWith(PROBE))).toHaveLength(1);
    expect(sent.findIndex((q) => q.startsWith("count by (spec)"))).toBeGreaterThan(probeAt);
  });

  it("holds every request that arrives before the first answer, so none reads ahead of the policy", async () => {
    // A store that takes its time over the probe, as a busy one does. A page
    // sends its reads together: the second must not run while the first waits.
    const sent: string[] = [];
    const probes = [AGE, HISTORY, SCRAPE, APART_AGE, APART_HISTORY];
    vi.stubGlobal("fetch", async (input: URL | string) => {
      const query = new URL(typeof input === "string" ? input : input.toString()).searchParams.get("query") ?? "";
      sent.push(query);
      const value = query.startsWith(AGE) ? "40" : isNear(query) ? "2592000" : query.startsWith(SCRAPE) ? "15" : null;
      if (!probes.some((probe) => query.startsWith(probe))) return Response.json({ status: "success", data: { resultType: "vector", result: [] } });
      await new Promise((done) => setTimeout(done, 60));
      sent.push("<probe answered>");
      return Response.json({ status: "success", data: { resultType: "vector", result: value === null ? [] : [{ metric: {}, value: [1, value] }] } });
    });
    app = await buildApp();
    await app.ready();
    const timers = vi.spyOn(globalThis, "setInterval");
    const [first, second, third] = await Promise.all([
      app.inject({ method: "GET", url: "/api/metrics/specs" }),
      app.inject({ method: "GET", url: "/api/metrics/dashboard-summary?window=1d" }),
      app.inject({ method: "GET", url: "/api/metrics/routers-rollup?window=3d" }),
    ]);
    expect([first.statusCode, second.statusCode, third.statusCode]).toEqual([200, 200, 200]);
    // One probe for the three of them: each of its reads sent once, and one
    // timer for the probes that follow.
    const isApartNear = (q: string): boolean => q.startsWith(APART_HISTORY) && !isApartFar(q);
    for (const read of [(q: string) => q.startsWith(AGE), isNear, isFar, (q: string) => q.startsWith(SCRAPE), (q: string) => q.startsWith(APART_AGE), isApartNear, isApartFar])
      expect(sent.filter(read)).toHaveLength(1);
    const probeTimers = timers.mock.calls.filter(([, ms]) => ms === config.prometheus.recorded.probeMs);
    timers.mockRestore();
    expect(probeTimers).toHaveLength(1);
    const answered = sent.lastIndexOf("<probe answered>");
    const reads = sent.map((q, at) => ({ q, at })).filter(({ q }) => q !== "<probe answered>" && !probes.some((probe) => q.startsWith(probe)));
    expect(reads.length).toBeGreaterThan(2);
    expect(reads.filter(({ at }) => at < answered).map(({ q }) => q)).toEqual([]);
    // And what they read is what the policy says for a day and for three.
    expect(reads.some(({ q }) => q.includes(RECORDED.requests))).toBe(true);
    expect(recordedReadsPolicy()).toEqual({ from: "3h", available: true, historySeconds: 2_592_000 });
  });

  it("looks for the oldest sample in two stretches, each inside the store's 31-day span, 60 days back in all", async () => {
    const sent = mockStore(40);
    app = await buildApp();
    await app.inject({ method: "GET", url: "/api/metrics/specs" });
    const lookback = config.prometheus.recorded.historyLookback;
    expect(sent).toContain(`time() - min(min_over_time(timestamp(${RECORDED.requests})[${lookback}:1h]))`);
    expect(sent).toContain(`time() - min(min_over_time(timestamp(${RECORDED.requests})[${lookback}:1h] offset 30d))`);
    const [, d = "0", h = "0"] = /^(\d+)d(?:(\d+)h)?$/.exec(lookback) ?? [];
    const seconds = Number(d) * 86_400 + Number(h) * 3600;
    // The hourly grid sees up to an hour less than the lookback; the error
    // timeline's 30-day read reaches up to an hour past the window.
    expect(seconds - 3600).toBeGreaterThanOrEqual(30 * 86_400 + 3600);
    // The older stretch ends 30 days back, so the two see a 30-day window and
    // the one before it, less the grid's hour.
    expect(30 * 86_400 + seconds - 3600).toBeGreaterThanOrEqual(2 * 30 * 86_400);
    // The fleet store refuses a read spanning more than 31 days, and reads
    // 5 minutes before a subquery's first step: past it the probe always
    // fails and every window reads raw. Each stretch is one read.
    expect(seconds + 300).toBeLessThan(31 * 86_400);
  });

  it("counts the older stretch when the newer one is full, and a 30-day read then takes its previous window from the recorded series", async () => {
    const sent = store({ age: 40, near: 30 * 86_400 + 40_000, far: 5_190_000, scrape: 15 });
    app = await buildApp();
    const res = await app.inject({ method: "GET", url: "/api/metrics/dashboard-summary?window=30d" });
    expect(res.statusCode).toBe(200);
    expect(recordedReadsPolicy()).toEqual({ from: "3h", available: true, historySeconds: 5_190_000 });
    expect(recordedReadsFor("30d", 2)).toBe(true);
    // The families with a recorded series: requests, successes, client
    // requests and the latency buckets. None of them is read raw 30 days back.
    const previous = sent.filter((q) => q.includes("offset 2592000s"));
    for (const name of [RECORDED.requests, RECORDED.success, RECORDED.latencyBucket]) expect(previous.some((q) => q.includes(name))).toBe(true);
    const raw = /(?<![:\w])smartrouter_(requests_total|requests_success_total|end_to_end_latency_milliseconds_(bucket|count))[[{]/;
    expect(previous.filter((q) => raw.test(q))).toEqual([]);
  });

  it("leaves the older stretch out when the newer one is not full: a gap is not history", async () => {
    store({ age: 40, near: 2_000_000, far: 5_000_000, scrape: 15 });
    app = await buildApp();
    await app.inject({ method: "GET", url: "/api/metrics/specs" });
    expect(recordedReadsPolicy()).toEqual({ from: "3h", available: true, historySeconds: 2_000_000 });
    expect(recordedReadsFor("30d", 2)).toBe(false);
  });

  it("keeps them off when the sample is stale, absent, or the store fails", async () => {
    for (const age of [900, null, "error"] as const) {
      const sent = mockStore(age);
      app = await buildApp();
      await app.inject({ method: "GET", url: "/api/metrics/specs" });
      expect(sent.filter((q) => q.startsWith(PROBE))).toHaveLength(1);
      expect(recordedReadsPolicy()).toEqual({ from: "3h", available: false, historySeconds: null });
      await app.close();
      app = null;
      vi.unstubAllGlobals();
    }
  });

  it("reports the reads state for the dashboard's notice", async () => {
    // No recorded series at all: raw everywhere, reason absent, every window raw.
    mockStore(null);
    app = await buildApp();
    let res = await app.inject({ method: "GET", url: "/api/metrics/reads" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ from: "3h", chartFloor: "12h", available: false, reason: "absent", ageSec: null, historySec: null });
    expect(res.json().windows.recorded).toEqual([]);
    await app.close();
    vi.unstubAllGlobals();
    // Fresh with six hours of history: 3h and 6h read recorded, a day does not.
    mockStore(30, 6 * 3600);
    app = await buildApp();
    res = await app.inject({ method: "GET", url: "/api/metrics/reads" });
    expect(res.json()).toMatchObject({ available: true, reason: "fresh", ageSec: 30, historySec: 21600, scrapeSec: 15 });
    expect(res.json().windows.recorded).toEqual(["3h", "6h"]);
    expect(res.json().windows.raw).toContain("1d");
    await app.close();
    vi.unstubAllGlobals();
    // Stale: the series exist, the newest sample is old.
    mockStore(900);
    app = await buildApp();
    res = await app.inject({ method: "GET", url: "/api/metrics/reads" });
    expect(res.json()).toMatchObject({ available: false, reason: "stale", ageSec: 900 });
    await app.close();
    vi.unstubAllGlobals();
    // Fresh and deep, but the store scrapes the routers every 30 s: the 2m15s
    // window would be phase-biased there, so every window reads raw.
    mockStore(30, 2_592_000, 30);
    app = await buildApp();
    res = await app.inject({ method: "GET", url: "/api/metrics/reads" });
    expect(res.json()).toMatchObject({ available: false, reason: "scrape", ageSec: 30, scrapeSec: 30 });
    expect(res.json().windows.recorded).toEqual([]);
    expect(recordedReadsPolicy()).toEqual({ from: "3h", available: false, historySeconds: null });
    await app.close();
    vi.unstubAllGlobals();
    // A store with no router series yet cannot be on the wrong interval.
    mockStore(30, 6 * 3600, null);
    app = await buildApp();
    res = await app.inject({ method: "GET", url: "/api/metrics/reads" });
    expect(res.json()).toMatchObject({ available: true, reason: "fresh", scrapeSec: null });
  });

  it("is not armed when METRICS_RECORDED_FROM is never", async () => {
    vi.stubEnv("METRICS_RECORDED_FROM", "never");
    // config is read at import time; the env only reaches a fresh module graph.
    vi.resetModules();
    const { buildApp: build } = await import("../app.js");
    const { recordedReadsPolicy: policy } = await import("@sr/shared");
    const sent = mockStore(5);
    app = await build();
    await app.inject({ method: "GET", url: "/api/metrics/specs" });
    expect(policy().from).toBeNull();
    expect(sent.some((q) => q.startsWith(PROBE))).toBe(false);
    const res = await app.inject({ method: "GET", url: "/api/metrics/reads" });
    expect(res.json()).toMatchObject({ from: null, reason: "off", available: false });
  });
});

describe("the series probed apart", () => {
  const DAY = 86_400;
  /** The requests series fresh with 60 days of history; the series probed apart as `apart` says. */
  const deep = (apart: StoreState["apart"]): StoreState => ({ age: 40, near: 2_635_000, far: 5_190_000, scrape: 15, apart });
  // A raw read of the families they record, not a recorded name holding one.
  const RAW_CACHE = /(?<![:\w])smartrouter_cache_(success|requests)_total[[{]/;
  const RAW_CONSISTENCY = /(?<![:\w])smartrouter_consistency_failed_total[[{]/;
  /** What the api read for a page, its probe's reads left out. */
  const pageReads = (sent: string[]): string[] => sent.filter((q) => !q.startsWith(APART_AGE) && !q.startsWith(APART_HISTORY));

  it("are read by name with every probe, and give each its own reading", async () => {
    const sent = store(deep({ age: 50, near: 30 * DAY, far: null }));
    app = await buildApp();
    await app.inject({ method: "GET", url: "/api/metrics/specs" });
    const ages = sent.filter((q) => q.startsWith(APART_AGE));
    expect(ages).toHaveLength(1);
    for (const name of RECORDED_PROBED_APART) {
      expect(ages[0]).toContain(`timestamp(${name})`);
      expect(recordedSeriesReadings()[name]).toEqual({ available: true, historySeconds: 30 * DAY });
    }
    expect(sent.filter((q) => q.startsWith(APART_HISTORY))).toHaveLength(2);
  });

  it("let a 14-day summary read the cache ratio and the consistency failures recorded where their history covers both windows", async () => {
    const sent = store(deep({ age: 50, near: 29 * DAY, far: null }));
    app = await buildApp();
    const res = await app.inject({ method: "GET", url: "/api/metrics/dashboard-summary?window=14d" });
    expect(res.statusCode).toBe(200);
    for (const name of [RECORDED.cacheSuccess, RECORDED.cacheRequests, RECORDED.consistencyFailed]) {
      expect(pageReads(sent).some((q) => q.includes(name) && q.includes("offset 1209600s"))).toBe(true);
    }
    expect(pageReads(sent).filter((q) => RAW_CACHE.test(q) || RAW_CONSISTENCY.test(q))).toEqual([]);
    // The ratio's denominator is the primary tier's lookups, as the raw read's is.
    expect(pageReads(sent).some((q) => q.includes(`${RECORDED.cacheRequests}{cache_tier="primary"}`))).toBe(true);
  });

  it("count the older stretch only when the newer one is full", async () => {
    store(deep({ age: 50, near: 20 * DAY, far: 50 * DAY }));
    app = await buildApp();
    await app.inject({ method: "GET", url: "/api/metrics/specs" });
    expect(recordedSeriesReadings()[RECORDED.cacheRequests]?.historySeconds).toBe(20 * DAY);
    await app.close();
    vi.unstubAllGlobals();
    store(deep({ age: 50, near: 30 * DAY + 40_000, far: 50 * DAY }));
    app = await buildApp();
    await app.inject({ method: "GET", url: "/api/metrics/specs" });
    expect(recordedSeriesReadings()[RECORDED.cacheRequests]?.historySeconds).toBe(50 * DAY);
  });

  it("are read raw while their own history is short, however far the requests series reach", async () => {
    const sent = store(deep({ age: 50, near: 2 * DAY, far: null }));
    app = await buildApp();
    await app.inject({ method: "GET", url: "/api/metrics/dashboard-summary?window=14d" });
    expect(recordedReadsFor("14d", 2)).toBe(true);
    expect(pageReads(sent).some((q) => q.includes(RECORDED.cacheSuccess))).toBe(false);
    expect(pageReads(sent).some((q) => RAW_CACHE.test(q))).toBe(true);
    expect(pageReads(sent).some((q) => RAW_CONSISTENCY.test(q))).toBe(true);
    // A day and the day before fit in two days of history.
    sent.length = 0;
    await app.inject({ method: "GET", url: "/api/metrics/dashboard-summary?window=1d" });
    expect(pageReads(sent).some((q) => q.includes(RECORDED.cacheSuccess) && q.includes("offset 86400s"))).toBe(true);
    expect(pageReads(sent).filter((q) => RAW_CACHE.test(q))).toEqual([]);
  });

  it("read a name the store does not hold raw, and the others recorded", async () => {
    const consistency = RECORDED_PROBED_APART.indexOf(RECORDED.consistencyFailed);
    const sent = store(deep({ age: 50, near: 30 * DAY, far: null, missing: [consistency] }));
    app = await buildApp();
    await app.inject({ method: "GET", url: "/api/metrics/dashboard-summary?window=1d" });
    expect(recordedSeriesReadings()[RECORDED.consistencyFailed]).toEqual({ available: false, historySeconds: null });
    expect(pageReads(sent).some((q) => RAW_CONSISTENCY.test(q))).toBe(true);
    expect(pageReads(sent).some((q) => q.includes(RECORDED.consistencyFailed))).toBe(false);
    expect(pageReads(sent).some((q) => q.includes(RECORDED.cacheSuccess))).toBe(true);
  });

  it("are read raw when their newest sample is stale or the store does not answer", async () => {
    for (const age of [900, "error"] as const) {
      const sent = store(deep({ age, near: 30 * DAY, far: null }));
      app = await buildApp();
      await app.inject({ method: "GET", url: "/api/metrics/dashboard-summary?window=1d" });
      for (const name of RECORDED_PROBED_APART) expect(recordedSeriesReadings()[name]?.available).toBe(false);
      expect(pageReads(sent).some((q) => RAW_CACHE.test(q))).toBe(true);
      expect(pageReads(sent).some((q) => q.includes(RECORDED.cacheSuccess))).toBe(false);
      await app.close();
      app = null;
      vi.unstubAllGlobals();
    }
  });

  it("are read raw while the requests series are stale, however fresh they are", async () => {
    const sent = store({ ...deep({ age: 50, near: 30 * DAY, far: null }), age: 900 });
    app = await buildApp();
    await app.inject({ method: "GET", url: "/api/metrics/dashboard-summary?window=1d" });
    for (const name of RECORDED_PROBED_APART) expect(recordedSeriesReadings()[name]?.available).toBe(false);
    expect(pageReads(sent).some((q) => q.includes(RECORDED.cacheSuccess))).toBe(false);
  });

  it("are each in the reads state", async () => {
    store(deep({ age: 50, near: 3 * DAY, far: null }));
    app = await buildApp();
    const res = await app.inject({ method: "GET", url: "/api/metrics/reads" });
    for (const name of RECORDED_PROBED_APART) expect(res.json().series[name]).toEqual({ available: true, ageSec: 50, historySec: 3 * DAY });
  });
});

describe("the history reading", () => {
  /** A fresh module graph whose probe runs every `probeMs` and lets a history reading stand `historyMs`. */
  async function paced(probeMs: number, historyMs: number) {
    vi.stubEnv("METRICS_RECORDED_PROBE_MS", String(probeMs));
    vi.stubEnv("METRICS_RECORDED_HISTORY_MS", String(historyMs));
    // config is read at import time; the env only reaches a fresh module graph.
    vi.resetModules();
    const { buildApp: build } = await import("../app.js");
    const { recordedReadsPolicy: policy } = await import("@sr/shared");
    return { build, policy };
  }
  const count = (sent: string[], read: (q: string) => boolean): number => sent.filter(read).length;
  const isAge = (q: string): boolean => q.startsWith(AGE);
  /** Waits until `more` probes have run past the ones already sent. */
  async function probes(sent: string[], more: number): Promise<void> {
    const from = count(sent, isAge);
    await vi.waitFor(() => expect(count(sent, isAge)).toBeGreaterThanOrEqual(from + more), { timeout: 3000, interval: 5 });
  }
  const HOUR = 3_600_000;

  it("stands for an hour: the freshness is read with every probe, the two history stretches once", async () => {
    const sent = store({ age: 40, near: 2_592_000, far: null, scrape: 15 });
    const { build } = await paced(15, HOUR);
    app = await build();
    await app.inject({ method: "GET", url: "/api/metrics/specs" });
    await probes(sent, 4);
    expect(count(sent, isAge)).toBeGreaterThanOrEqual(5);
    expect(count(sent, isNear)).toBe(1);
    expect(count(sent, isFar)).toBe(1);
  });

  it("is read again once it is older than the time it stands", async () => {
    const state: StoreState = { age: 40, near: 7200, far: null, scrape: 15 };
    const sent = store(state);
    const { build, policy } = await paced(15, 1);
    app = await build();
    await app.inject({ method: "GET", url: "/api/metrics/specs" });
    expect(policy().historySeconds).toBe(7200);
    state.near = 10_800;
    await vi.waitFor(() => expect(policy().historySeconds).toBe(10_800), { timeout: 3000, interval: 5 });
    expect(count(sent, isNear)).toBeGreaterThanOrEqual(2);
  });

  it("keeps the last reading when the store does not answer a new one, and asks again with the next probe", async () => {
    const state: StoreState = { age: 40, near: 2_635_000, far: null, scrape: 15 };
    const sent = store(state);
    const { build, policy } = await paced(15, 1);
    app = await build();
    await app.inject({ method: "GET", url: "/api/metrics/specs" });
    expect(policy()).toEqual({ from: "3h", available: true, historySeconds: 2_635_000 });
    // One stretch fails: neither is a reading, the newer one's answer included.
    state.near = 2_700_000;
    state.far = "error";
    const asked = count(sent, isFar);
    await probes(sent, 3);
    expect(policy()).toEqual({ from: "3h", available: true, historySeconds: 2_635_000 });
    expect(count(sent, isFar)).toBeGreaterThanOrEqual(asked + 2);
    state.far = 5_190_000;
    await vi.waitFor(() => expect(policy().historySeconds).toBe(5_190_000), { timeout: 3000, interval: 5 });
  });

  it("is unknown after a first read the store does not answer, and that is not kept for the hour", async () => {
    const state: StoreState = { age: 40, near: "error", far: null, scrape: 15 };
    const sent = store(state);
    const { build, policy } = await paced(15, HOUR);
    app = await build();
    await app.inject({ method: "GET", url: "/api/metrics/specs" });
    expect(policy()).toEqual({ from: "3h", available: true, historySeconds: null });
    await probes(sent, 2);
    expect(count(sent, isNear)).toBeGreaterThanOrEqual(2);
    state.near = 2_000_000;
    await vi.waitFor(() => expect(policy().historySeconds).toBe(2_000_000), { timeout: 3000, interval: 5 });
  });

  it("of the series probed apart stands for an hour, a reading that found none too", async () => {
    const isApart = (q: string): boolean => q.startsWith(APART_HISTORY);
    const sent = store({ age: 40, near: 2_592_000, far: null, scrape: 15, apart: { age: 50, near: null, far: null } });
    const { build } = await paced(15, HOUR);
    app = await build();
    await app.inject({ method: "GET", url: "/api/metrics/specs" });
    await probes(sent, 4);
    expect(count(sent, (q) => q.startsWith(APART_AGE))).toBeGreaterThanOrEqual(5);
    expect(count(sent, isApart)).toBe(2);
  });

  it("of the series probed apart is read again once it is older than the time it stands", async () => {
    const state: StoreState = { age: 40, near: 2_592_000, far: null, scrape: 15, apart: { age: 50, near: 7200, far: null } };
    const sent = store(state);
    const { build } = await paced(15, 1);
    app = await build();
    await app.inject({ method: "GET", url: "/api/metrics/specs" });
    const { recordedSeriesReadings: readings } = await import("@sr/shared");
    expect(readings()[RECORDED.cacheRequests]?.historySeconds).toBe(7200);
    state.apart!.near = 10_800;
    await vi.waitFor(() => expect(readings()[RECORDED.cacheRequests]?.historySeconds).toBe(10_800), { timeout: 3000, interval: 5 });
    expect(count(sent, (q) => q.startsWith(APART_HISTORY))).toBeGreaterThanOrEqual(4);
  });

  it("is read again by the next probe when the store holds no sample yet", async () => {
    const state: StoreState = { age: 40, near: null, far: null, scrape: 15 };
    const sent = store(state);
    const { build, policy } = await paced(15, HOUR);
    app = await build();
    await app.inject({ method: "GET", url: "/api/metrics/specs" });
    expect(policy().historySeconds).toBeNull();
    await probes(sent, 2);
    expect(count(sent, isNear)).toBeGreaterThanOrEqual(2);
    state.near = 7200;
    await vi.waitFor(() => expect(policy().historySeconds).toBe(7200), { timeout: 3000, interval: 5 });
    // A reading with samples stands: the stretches are not read again.
    const read = count(sent, isNear);
    await probes(sent, 3);
    expect(count(sent, isNear)).toBe(read);
  });
});

describe("services under the policy", () => {
  function capturing() {
    const queries: string[] = [];
    const prom = {
      async query(expr: string): Promise<PromVectorSample[]> {
        queries.push(expr);
        if (expr.startsWith("count by (spec)")) return [{ metric: { spec: "ETH1" }, value: [1, "1"] }];
        return [];
      },
      async scalar(expr: string) {
        queries.push(expr);
        return null;
      },
      async queryRange(expr: string) {
        queries.push(expr);
        return [];
      },
      async ping() {
        return true;
      },
    } as unknown as PrometheusClient;
    return { prom, queries };
  }
  // The raw family on its own, not inside a recorded name.
  const RAW_HISTOGRAM = /(?<![:a-z_])smartrouter_end_to_end_latency_milliseconds_bucket(?![:a-z_])/;

  it("the hero summary, the routers table and the chain series read recorded series at 1d and raw at 1h", async () => {
    setRecordedReads({ from: "3h", available: true, historySeconds: 2_592_000 });
    // A day: the KPIs, the grouped per-chain reads and the chart series (the
    // chart floor is 12h) all read recorded series.
    for (const [window, recorded] of [["1d", true], ["1h", false]] as const) {
      const { prom, queries } = capturing();
      const svc = new MetricsService(prom);
      await svc.dashboardSummary(window);
      await svc.chains(window);
      await new MetricsDetailService(prom).chainSeries("ETH1", window);
      const histogramReads = queries.filter((q) => q.includes("latency_milliseconds_bucket"));
      expect(histogramReads.length).toBeGreaterThan(0);
      for (const q of histogramReads) {
        if (recorded) {
          expect(q).toContain(RECORDED.latencyBucket);
          expect(q).not.toMatch(RAW_HISTOGRAM);
        } else {
          expect(q).toMatch(RAW_HISTOGRAM);
        }
      }
    }
  });

  /** Every series probed apart fresh with `historySeconds` of history. */
  const apartReadings = (historySeconds: number) => Object.fromEntries(RECORDED_PROBED_APART.map((name) => [name, { available: true, historySeconds }]));
  /** `capturing` that also answers range reads and finds every optional family present. */
  function capturingAll() {
    const c = capturing();
    const prom = c.prom as unknown as Record<string, unknown>;
    const scalar = prom.scalar as (expr: string) => Promise<number | null>;
    prom.scalar = async (expr: string) => (expr.startsWith("count({__name__=") ? (c.queries.push(expr), 1) : scalar(expr));
    prom.queryRangeOrNull = async (expr: string) => (c.queries.push(expr), []);
    return c;
  }

  it("the roster's and the timeline's block polls and the cross-validation panel's failures read them at 1d and raw at 1h", async () => {
    setRecordedReads({ from: "3h", available: true, historySeconds: 2_592_000, series: apartReadings(2_592_000) });
    const ROSTER_RAW = /sum by \(endpoint_id, spec\) \(increase\(rpc_endpoint_fetch_latest_(success|fails)\{/;
    const TIMELINE_RAW = /sum by \(endpoint_id\) \(increase\(rpc_endpoint_fetch_latest_(success|fails)\{/;
    for (const [window, recorded] of [["1d", true], ["1h", false]] as const) {
      const { prom, queries } = capturingAll();
      await new MetricsService(prom).upstreams("ETH1", window);
      await new MetricsDetailService(prom).upstreamTimeline("ETH1", window);
      await new MetricsDetailService(prom).crossValidation(window);
      for (const name of [RECORDED.endpointPollsOk, RECORDED.endpointPollsFailed]) {
        expect(queries.some((q) => q.startsWith("sum by (endpoint_id, spec) (sum_over_time(" + name))).toBe(recorded);
        expect(queries.some((q) => q.startsWith("sum by (endpoint_id) (avg_over_time(" + name))).toBe(recorded);
      }
      expect(queries.some((q) => ROSTER_RAW.test(q))).toBe(!recorded);
      expect(queries.some((q) => TIMELINE_RAW.test(q))).toBe(!recorded);
      expect(queries.some((q) => q.includes(RECORDED.consistencyFailed))).toBe(recorded);
    }
  });

  it("the hero's cache ratio and consistency failures read their previous window raw when the history covers the window alone", async () => {
    setRecordedReads({ from: "3h", available: true, historySeconds: 2_592_000, series: apartReadings(1.5 * 86_400) });
    const { prom, queries } = capturingAll();
    await new MetricsService(prom).dashboardSummary("1d");
    for (const name of [RECORDED.cacheSuccess, RECORDED.consistencyFailed]) {
      expect(queries.some((q) => q.includes(name) && !q.includes("offset"))).toBe(true);
      expect(queries.some((q) => q.includes(name) && q.includes("offset"))).toBe(false);
    }
    expect(queries.some((q) => /(?<![:\w])smartrouter_cache_success_total\{?.*offset 86400s/.test(q))).toBe(true);
    expect(queries.some((q) => /(?<![:\w])smartrouter_consistency_failed_total.*offset 86400s/.test(q))).toBe(true);
  });

  it("a read of a series probed apart needs its own reading, beside the requests series'", () => {
    setRecordedReads({ from: "3h", available: true, historySeconds: 2_592_000 });
    expect(recordedReadsFor("1d")).toBe(true);
    expect(recordedReadsFor("1d", 1, [RECORDED.requests])).toBe(true);
    expect(recordedReadsFor("1d", 1, [RECORDED.cacheRequests])).toBe(false);
    setRecordedReads({ from: "3h", available: true, historySeconds: 2_592_000, series: apartReadings(86_400) });
    expect(recordedReadsFor("1d", 1, [RECORDED.cacheRequests, RECORDED.cacheSuccess])).toBe(true);
    expect(recordedReadsFor("1d", 2, [RECORDED.cacheRequests])).toBe(false);
    setRecordedReads({ from: "3h", available: true, historySeconds: 3600, series: apartReadings(2_592_000) });
    expect(recordedReadsFor("1d", 1, [RECORDED.cacheRequests])).toBe(false);
  });

  it("falls back to raw at 6h while the series are stale", async () => {
    setRecordedReads({ from: "3h", available: false });
    const { prom, queries } = capturing();
    await new MetricsService(prom).dashboardSummary("6h");
    expect(queries.some((q) => q.includes(":rate2m15s"))).toBe(false);
  });
});
