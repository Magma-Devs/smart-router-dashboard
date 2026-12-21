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
/** The probe's widest reads: how far back the recorded series reach. */
const isHistory = (query: string): boolean => query.startsWith(HISTORY) || query.startsWith(APART_HISTORY);
/** Any read of the probe, as against a page's own. */
const isProbe = (query: string): boolean => isHistory(query) || [AGE, SCRAPE, APART_AGE].some((probe) => query.startsWith(probe));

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

/**
 * Keeps the answers to the reads `which` names until the returned function is
 * called, as a store that takes its time over them does. The reads are still
 * sent, so the list `store()` returned names them at once.
 */
function hold(which: (query: string) => boolean): () => void {
  const answer = globalThis.fetch;
  let release = (): void => {};
  const released = new Promise<void>((done) => {
    release = done;
  });
  vi.stubGlobal("fetch", async (input: URL | string) => {
    const query = new URL(typeof input === "string" ? input : input.toString()).searchParams.get("query") ?? "";
    const reply = await answer(input);
    if (which(query)) await released;
    return reply;
  });
  return release;
}

/** The text of every recorded series name, for "this read is a recorded one". */
const RECORDED_READ = new RegExp(Object.values(RECORDED).join("|"));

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
    const res = await app.inject({ method: "GET", url: "/api/metrics/dashboard-summary?window=1d" });
    expect(res.statusCode).toBe(200);
    expect(recordedReadsPolicy()).toEqual({ from: "3h", available: true, historySeconds: 2_592_000 });
    // One probe, and the request's own reads came after it.
    const probeAt = sent.findIndex((q) => q.startsWith(PROBE));
    expect(probeAt).toBeGreaterThanOrEqual(0);
    expect(sent.filter((q) => q.startsWith(PROBE))).toHaveLength(1);
    const own = sent.findIndex((q) => !isProbe(q));
    expect(own).toBeGreaterThan(probeAt);
    expect(own).toBeGreaterThan(sent.findLastIndex(isProbe));
  });

  it("holds every request that can read a recorded series until the first answer, so none reads ahead of the policy", async () => {
    // A store that takes its time over the probe, as a busy one does. A page
    // sends its reads together: the second must not run while the first waits.
    const sent: string[] = [];
    vi.stubGlobal("fetch", async (input: URL | string) => {
      const query = new URL(typeof input === "string" ? input : input.toString()).searchParams.get("query") ?? "";
      sent.push(query);
      const value = query.startsWith(AGE) ? "40" : isNear(query) ? "2592000" : query.startsWith(SCRAPE) ? "15" : null;
      if (!isProbe(query)) return Response.json({ status: "success", data: { resultType: "vector", result: [] } });
      await new Promise((done) => setTimeout(done, 60));
      sent.push("<probe answered>");
      return Response.json({ status: "success", data: { resultType: "vector", result: value === null ? [] : [{ metric: {}, value: [1, value] }] } });
    });
    app = await buildApp();
    await app.ready();
    const timers = vi.spyOn(globalThis, "setInterval");
    const [first, second, third] = await Promise.all([
      app.inject({ method: "GET", url: "/api/metrics/chains?window=3h" }),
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
    const reads = sent.map((q, at) => ({ q, at })).filter(({ q }) => q !== "<probe answered>" && !isProbe(q));
    expect(reads.length).toBeGreaterThan(2);
    expect(reads.filter(({ at }) => at < answered).map(({ q }) => q)).toEqual([]);
    // And what they read is what the policy says for a day and for three.
    expect(reads.some(({ q }) => q.includes(RECORDED.requests))).toBe(true);
    expect(recordedReadsPolicy()).toEqual({ from: "3h", available: true, historySeconds: 2_592_000 });
  });

  it("looks for the oldest sample in two stretches, each inside the store's 31-day span, 60 days back in all", async () => {
    const sent = mockStore(40);
    app = await buildApp();
    await app.inject({ method: "GET", url: "/api/metrics/reads" });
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
    await app.inject({ method: "GET", url: "/api/metrics/reads" });
    expect(recordedReadsPolicy()).toEqual({ from: "3h", available: true, historySeconds: 2_000_000 });
    expect(recordedReadsFor("30d", 2)).toBe(false);
  });

  it("keeps them off when the sample is stale, absent, or the store fails", async () => {
    for (const age of [900, null, "error"] as const) {
      const sent = mockStore(age);
      app = await buildApp();
      await app.inject({ method: "GET", url: "/api/metrics/reads" });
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
    await app.inject({ method: "GET", url: "/api/metrics/reads" });
    expect(policy().from).toBeNull();
    expect(sent.some((q) => q.startsWith(PROBE))).toBe(false);
    const res = await app.inject({ method: "GET", url: "/api/metrics/reads" });
    expect(res.json()).toMatchObject({ from: null, reason: "off", available: false });
  });
});

describe("who waits for the first probe", () => {
  const DEEP: StoreState = { age: 40, near: 2_635_000, far: 5_190_000, scrape: 15, apart: { age: 50, near: 2_635_000, far: 5_190_000 } };
  const get = (url: string) => app!.inject({ method: "GET", url });
  /** Whether a request has been answered, once every reply the store is not holding has had time to land. */
  async function answered(pending: Promise<unknown>): Promise<boolean> {
    let done = false;
    void pending.then(() => {
      done = true;
    });
    await new Promise((later) => setTimeout(later, 50));
    return done;
  }

  it.each([
    "/api/metrics/specs",
    "/api/metrics/pulse",
    "/api/metrics/dashboard-summary",
    "/api/metrics/dashboard-summary?window=30m",
    "/api/metrics/chains?window=1h",
  ])("%s reads raw whatever the answer, so it starts the probe and does not wait for it", async (url) => {
    const sent = store(DEEP);
    const release = hold(isProbe);
    app = await buildApp();
    const res = await get(url);
    expect(res.statusCode).toBe(200);
    // Its own reads went out, with the probe's still unanswered.
    expect(sent.some((q) => !isProbe(q))).toBe(true);
    expect(sent.filter((q) => q.startsWith(AGE))).toHaveLength(1);
    expect(sent.filter(isHistory)).toHaveLength(4);
    expect(recordedReadsPolicy().available).toBe(false);
    release();
    await vi.waitFor(() => expect(recordedReadsPolicy()).toEqual({ from: "3h", available: true, historySeconds: 5_190_000 }));
  });

  it.each([
    "/api/metrics/dashboard-summary?window=3h",
    "/api/metrics/chains?window=24h",
    "/api/metrics/errors?window=30d",
    // Its 1-day and 7-day availability are read at every window.
    "/api/metrics/upstream-detail?spec=ETH1&endpointId=node-a&window=30m",
    "/api/metrics/upstream-detail?spec=ETH1&endpointId=node-a",
  ])("%s can read a recorded series, so it waits and then reads it", async (url) => {
    const sent = store(DEEP);
    const release = hold(isProbe);
    app = await buildApp();
    const page = get(url);
    expect(await answered(page)).toBe(false);
    expect(sent.filter((q) => !isProbe(q))).toEqual([]);
    release();
    expect((await page).statusCode).toBe(200);
    expect(sent.some((q) => !isProbe(q) && RECORDED_READ.test(q))).toBe(true);
  });

  it("the reads state waits: what it reports is the answer", async () => {
    store(DEEP);
    const release = hold(isProbe);
    app = await buildApp();
    const state = get("/api/metrics/reads");
    expect(await answered(state)).toBe(false);
    release();
    expect((await state).json()).toMatchObject({ available: true, reason: "fresh", historySec: 5_190_000 });
  });

  it("a path no route serves is a 404, at any window", async () => {
    store(DEEP);
    app = await buildApp();
    for (const url of ["/api/metrics/nope", "/api/metrics/nope?window=30d", "/api/metrics/nope?window=constructor"]) expect((await get(url)).statusCode).toBe(404);
  });

  it("a wide window waits for a probe that a narrow one started, and none is sent twice", async () => {
    const sent = store(DEEP);
    const release = hold(isProbe);
    app = await buildApp();
    const wide = get("/api/metrics/chains?window=7d");
    expect((await get("/api/metrics/chains?window=30m")).statusCode).toBe(200);
    expect(await answered(wide)).toBe(false);
    expect(sent.filter((q) => RECORDED_READ.test(q) && !isProbe(q))).toEqual([]);
    release();
    expect((await wide).statusCode).toBe(200);
    expect(sent.some((q) => !isProbe(q) && RECORDED_READ.test(q))).toBe(true);
    for (const read of [(q: string) => q.startsWith(AGE), (q: string) => q.startsWith(SCRAPE), isNear, isFar]) expect(sent.filter(read)).toHaveLength(1);
  });

  // A route that reads a wide window of its own under a narrow `?window=` has
  // to say so (`readsRecorded`), or a new pod's first answer reads it raw.
  it("no route that answers ahead of the probe reads a recorded series", async () => {
    const urls = (window: string): string[] =>
      Object.entries((app!.swagger().paths ?? {}) as Record<string, { get?: { parameters?: { name: string }[] } }>)
        .filter(([path, at]) => path.startsWith("/api/metrics/") && at.get)
        .map(([path, at]) => {
          const takes = new Set((at.get!.parameters ?? []).map((p) => p.name));
          const query = Object.entries({ window, spec: "ETH1", endpointId: "node-a" }).filter(([name]) => takes.has(name));
          return `${path}?${new URLSearchParams(query).toString()}`;
        });
    /** One row and one series for every read, so a route goes on past its first. */
    const metric = { spec: "ETH1", router: "r1", endpoint_id: "node-a", provider_address: "node-a", method: "eth_call", le: "+Inf", score_type: "latency" };
    const rows = (): string[] => {
      const sent = store(DEEP);
      const answer = globalThis.fetch;
      vi.stubGlobal("fetch", async (input: URL | string) => {
        const url = new URL(typeof input === "string" ? input : input.toString());
        if (isProbe(url.searchParams.get("query") ?? "")) return answer(input);
        sent.push(url.searchParams.get("query") ?? "");
        const range = url.pathname.endsWith("query_range");
        const at = Math.floor(Date.now() / 1000);
        const result = range ? [{ metric, values: [[at - 60, "1"], [at, "1"]] }] : [{ metric, value: [at, "1"] }];
        return Response.json({ status: "success", data: { resultType: range ? "matrix" : "vector", result } });
      });
      return sent;
    };
    for (const window of ["30m", "1h"]) {
      rows();
      const release = hold(isProbe);
      app = await buildApp();
      await app.ready();
      const all = urls(window);
      expect(all.length).toBeGreaterThan(15);
      const ahead: string[] = [];
      for (const url of all) if (await Promise.race([get(url).then(() => true), new Promise<false>((no) => setTimeout(() => no(false), 100))])) ahead.push(url);
      release();
      await app.close();
      vi.unstubAllGlobals();

      const sent = rows();
      app = await buildApp();
      await get("/api/metrics/reads");
      expect(recordedReadsPolicy().available).toBe(true);
      const recorded: string[] = [];
      for (const url of all) {
        sent.length = 0;
        await get(url);
        if (sent.some((q) => !isProbe(q) && RECORDED_READ.test(q))) recorded.push(url);
      }
      expect(recorded.map((url) => new URL(url, "http://x").pathname)).toEqual(["/api/metrics/upstream-detail"]);
      expect(ahead.filter((url) => recorded.includes(url))).toEqual([]);
      expect(all.filter((url) => !ahead.includes(url)).map((url) => new URL(url, "http://x").pathname).sort()).toEqual(["/api/metrics/reads", "/api/metrics/upstream-detail"]);
      await app.close();
      app = null;
      vi.unstubAllGlobals();
    }
  }, 30_000);

  it("a probe that answers after the app closed leaves the policy alone and starts no timer", async () => {
    store(DEEP);
    const release = hold(isProbe);
    app = await buildApp();
    expect((await get("/api/metrics/specs")).statusCode).toBe(200);
    await app.close();
    app = null;
    const timers = vi.spyOn(globalThis, "setInterval");
    release();
    await new Promise((later) => setTimeout(later, 50));
    const started = timers.mock.calls.filter(([, ms]) => ms === config.prometheus.recorded.probeMs);
    timers.mockRestore();
    expect(started).toEqual([]);
    expect(recordedReadsPolicy()).toEqual({ from: null, available: false, historySeconds: null });
  });
});

describe("the history read at the start", () => {
  const DEEP: StoreState = { age: 40, near: 2_635_000, far: 5_190_000, scrape: 15, apart: { age: 50, near: 2_635_000, far: 5_190_000 } };
  const listen = () => app!.listen({ port: 0, host: "127.0.0.1" });
  const get = (url: string) => app!.inject({ method: "GET", url });

  it("goes out as the server starts to listen, alone, and holds nothing up", async () => {
    const sent = store(DEEP);
    const release = hold(isProbe);
    app = await buildApp();
    await app.ready();
    expect(sent).toEqual([]);
    await listen();
    await vi.waitFor(() => expect(sent.filter(isHistory)).toHaveLength(4));
    // The freshness is for the first request to ask: a server nobody opens probes nothing.
    expect(sent.filter((q) => !isHistory(q))).toEqual([]);
    expect((await get("/health")).statusCode).toBe(200);
    expect((await get("/health/ready")).statusCode).toBe(200);
    release();
  });

  it("is the one the first request waits for while it is under way", async () => {
    const sent = store(DEEP);
    const release = hold(isHistory);
    app = await buildApp();
    await listen();
    await vi.waitFor(() => expect(sent.filter(isHistory)).toHaveLength(4));
    const page = get("/api/metrics/dashboard-summary?window=30d");
    await vi.waitFor(() => expect(sent.filter((q) => q.startsWith(AGE))).toHaveLength(1));
    expect(sent.filter((q) => !isProbe(q))).toEqual([]);
    release();
    expect((await page).statusCode).toBe(200);
    expect(sent.filter(isHistory)).toHaveLength(4);
    expect(recordedReadsPolicy()).toEqual({ from: "3h", available: true, historySeconds: 5_190_000 });
  });

  it("stands for a first request that comes later, however old it is: the next probe reads a newer one, and no request waits for it", async () => {
    vi.stubEnv("METRICS_RECORDED_HISTORY_MS", "1");
    vi.stubEnv("METRICS_RECORDED_PROBE_MS", "300");
    // config is read at import time; the env only reaches a fresh module graph.
    vi.resetModules();
    const { buildApp: build } = await import("../app.js");
    const { recordedReadsPolicy: policy } = await import("@sr/shared");
    const state: StoreState = { ...DEEP };
    const sent = store(state);
    app = await build();
    await listen();
    await vi.waitFor(() => expect(sent.filter(isHistory)).toHaveLength(4));
    await new Promise((later) => setTimeout(later, 20));
    state.far = 5_250_000;
    const res = await get("/api/metrics/dashboard-summary?window=30d");
    expect(res.statusCode).toBe(200);
    expect(policy()).toEqual({ from: "3h", available: true, historySeconds: 5_190_000 });
    expect(sent.some((q) => !isProbe(q) && q.includes(RECORDED.requests))).toBe(true);
    // The page's reads reach the store without the history beside them.
    expect(sent.filter(isHistory)).toHaveLength(4);
    await vi.waitFor(() => expect(sent.filter(isHistory).length).toBeGreaterThanOrEqual(8), { timeout: 3000, interval: 5 });
    await vi.waitFor(() => expect(policy().historySeconds).toBe(5_250_000), { timeout: 3000, interval: 5 });
  });

  it("that the store does not answer, or that finds no sample, is read again by the first request, which waits for it", async () => {
    for (const near of ["error", null] as const) {
      const state: StoreState = { ...DEEP, near, far: null };
      const sent = store(state);
      app = await buildApp();
      await listen();
      await vi.waitFor(() => expect(sent.filter(isHistory)).toHaveLength(4));
      await new Promise((later) => setTimeout(later, 20));
      state.near = 2_000_000;
      await get("/api/metrics/dashboard-summary?window=7d");
      expect(recordedReadsPolicy()).toEqual({ from: "3h", available: true, historySeconds: 2_000_000 });
      await app.close();
      app = null;
      vi.unstubAllGlobals();
    }
  });

  it("of the series probed apart that the store does not answer is read again by the first request, which waits for it", async () => {
    const state: StoreState = { ...DEEP, apart: { age: 50, near: "error", far: "error" } };
    const sent = store(state);
    app = await buildApp();
    await listen();
    await vi.waitFor(() => expect(sent.filter(isHistory)).toHaveLength(4));
    await new Promise((later) => setTimeout(later, 20));
    state.apart = DEEP.apart;
    await get("/api/metrics/dashboard-summary?window=7d");
    expect(recordedSeriesReadings()[RECORDED.cacheRequests]).toEqual({ available: true, historySeconds: 5_190_000 });
  });

  it("is not sent when METRICS_RECORDED_FROM is never", async () => {
    vi.stubEnv("METRICS_RECORDED_FROM", "never");
    vi.resetModules();
    const { buildApp: build } = await import("../app.js");
    const sent = store(DEEP);
    app = await build();
    await listen();
    await new Promise((later) => setTimeout(later, 20));
    expect(sent.filter(isProbe)).toEqual([]);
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
    await app.inject({ method: "GET", url: "/api/metrics/reads" });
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
    await app.inject({ method: "GET", url: "/api/metrics/reads" });
    expect(recordedSeriesReadings()[RECORDED.cacheRequests]?.historySeconds).toBe(20 * DAY);
    await app.close();
    vi.unstubAllGlobals();
    store(deep({ age: 50, near: 30 * DAY + 40_000, far: 50 * DAY }));
    app = await buildApp();
    await app.inject({ method: "GET", url: "/api/metrics/reads" });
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
    await app.inject({ method: "GET", url: "/api/metrics/reads" });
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
    await app.inject({ method: "GET", url: "/api/metrics/reads" });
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
    await app.inject({ method: "GET", url: "/api/metrics/reads" });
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
    await app.inject({ method: "GET", url: "/api/metrics/reads" });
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
    await app.inject({ method: "GET", url: "/api/metrics/reads" });
    await probes(sent, 4);
    expect(count(sent, (q) => q.startsWith(APART_AGE))).toBeGreaterThanOrEqual(5);
    expect(count(sent, isApart)).toBe(2);
  });

  it("of the series probed apart is read again once it is older than the time it stands", async () => {
    const state: StoreState = { age: 40, near: 2_592_000, far: null, scrape: 15, apart: { age: 50, near: 7200, far: null } };
    const sent = store(state);
    const { build } = await paced(15, 1);
    app = await build();
    await app.inject({ method: "GET", url: "/api/metrics/reads" });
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
    await app.inject({ method: "GET", url: "/api/metrics/reads" });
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

  const REF = { spec: "ETH1", endpointId: "eth-primary" };

  it("the roster's node errors and results, the Errors report's node and classified errors and the provider page's node errors read them at 1d and raw at 1h", async () => {
    setRecordedReads({ from: "3h", available: true, historySeconds: 2_592_000, series: apartReadings(2_592_000) });
    const node = RECORDED.nodeErrorsByMethod;
    const relabelled = (by: string, name: string) => `sum by (${by}) (label_replace(sum_over_time(${name}{spec="ETH1"}[86400s]), "provider_address", "$1", "endpoint_id", "(.+)")) * 60`;
    const READS: [recorded: string, raw: string][] = [
      [relabelled("provider_address, spec", node), "sum by (provider_address, spec) (increase(smartrouter_node_errors_total{spec=\"ETH1\"}[3600s]))"],
      [`round(${relabelled("provider_address, spec", RECORDED.nodeResultsByMethod)})`, "round(sum by (provider_address, spec) (increase(smartrouter_node_results_total{spec=\"ETH1\"}[3600s])))"],
      [`round(sum(sum_over_time(${node}{spec="ETH1"}[86400s])) * 60)`, "round(sum(increase(smartrouter_node_errors_total{spec=\"ETH1\"}[3600s])))"],
      [`round(${relabelled("spec, provider_address, method", node)})`, "round(sum by (spec, provider_address, method) (increase(smartrouter_node_errors_total{spec=\"ETH1\"}[3600s])))"],
      [
        `round(sum(sum_over_time(${node}{spec="ETH1",endpoint_id="eth-primary"}[86400s])) * 60)`,
        "round(sum(increase(smartrouter_node_errors_total{spec=\"ETH1\",provider_address=\"eth-primary\"}[3600s])))",
      ],
      [
        `round(sum by (method) (sum_over_time(${node}{spec="ETH1",endpoint_id="eth-primary"}[86400s])) * 60)`,
        "round(sum by (method) (increase(smartrouter_node_errors_total{spec=\"ETH1\",provider_address=\"eth-primary\"}[3600s])))",
      ],
      ...(["error_name", "error_category"] as const).map((by): [string, string] => [
        `round(sum by (${by}) (sum_over_time(${RECORDED.classifiedErrors}{spec="ETH1",source="client"}[86400s])) * 60)`,
        `round(sum by (${by}) (increase(smartrouter_errors_total{chain_id="ETH1",source="client"}[3600s])))`,
      ]),
    ];
    for (const [window, recorded] of [["1d", true], ["1h", false]] as const) {
      const { prom, queries } = capturingAll();
      await new MetricsService(prom).upstreams("ETH1", window);
      await new MetricsDetailService(prom).errors(window, "ETH1");
      await new MetricsDetailService(prom).upstreamDetail(REF, window);
      for (const [recordedRead, rawRead] of READS) {
        expect(queries.includes(recordedRead), recordedRead).toBe(recorded);
        expect(queries.includes(rawRead), rawRead).toBe(!recorded);
      }
      // The retryability pivot and the provider page's error bars read the routers' counters at every window.
      const range = recorded ? "86400s" : "3600s";
      expect(queries).toContain(`round(sum by (retryable) (increase(smartrouter_errors_total{chain_id="ETH1",source="client"}[${range}])))`);
      expect(queries.some((q) => q.includes(RECORDED.classifiedErrors) && q.includes("retryable"))).toBe(false);
      expect(queries.some((q) => q.startsWith('round(sum((rate(smartrouter_node_errors_total{spec="ETH1",provider_address="eth-primary"}['))).toBe(true);
      expect(queries.filter((q) => q.includes(node) && !q.includes(`sum_over_time(${node}`))).toEqual([]);
    }
  });

  it("the same reads stay on the routers' counters at 1d while their own history is shorter than a day, beside the recorded relays", async () => {
    setRecordedReads({ from: "3h", available: true, historySeconds: 2_592_000, series: apartReadings(43_200) });
    const { prom, queries } = capturingAll();
    await new MetricsService(prom).upstreams("ETH1", "1d");
    await new MetricsDetailService(prom).errors("1d", "ETH1");
    await new MetricsDetailService(prom).upstreamDetail(REF, "1d");
    for (const name of [RECORDED.nodeErrorsByMethod, RECORDED.nodeResultsByMethod, RECORDED.classifiedErrors]) {
      expect(queries.filter((q) => q.includes(name))).toEqual([]);
    }
    expect(queries).toContain('sum by (provider_address, spec) (increase(smartrouter_node_errors_total{spec="ETH1"}[86400s]))');
    expect(queries).toContain('round(sum by (provider_address, spec) (increase(smartrouter_node_results_total{spec="ETH1"}[86400s])))');
    expect(queries).toContain('round(sum by (error_name) (increase(smartrouter_errors_total{chain_id="ETH1",source="client"}[86400s])))');
    expect(queries).toContain('round(sum(increase(smartrouter_node_errors_total{spec="ETH1",provider_address="eth-primary"}[86400s])))');
    expect(queries.some((q) => q.includes(RECORDED.requestsByProvider))).toBe(true);
  });

  /** One series of a recorded family as the store holds it: its labels, and its samples summed over the window. */
  interface Held {
    labels: Record<string, string>;
    sum: number;
  }
  /**
   * The store's answer to a window total of `name`, from the series it holds.
   * A matcher on a label a series lacks selects nothing, and a row carries
   * `provider_address` only where the query copies it from `endpoint_id`.
   * Null for a read of anything else, or one that folds `name` into a ratio.
   */
  function windowTotal(query: string, name: string, held: Held[]): PromVectorSample[] | null {
    const read = `sum_over_time(${name}`;
    const at = query.indexOf(read);
    if (at < 0 || query.includes(" / ")) return null;
    const matchers = [...(/^\{([^}]*)\}/.exec(query.slice(at + read.length))?.[1] ?? "").matchAll(/(\w+)="([^"]*)"/g)];
    const relabels = query.includes(', "provider_address", "$1", "endpoint_id", "(.+)")');
    const by = /sum by \(([^)]*)\)/.exec(query.slice(0, at))?.[1]?.split(",").map((label) => label.trim()) ?? [];
    const scale = query.includes(" * 60") ? 60 : 1;
    const groups = new Map<string, { metric: Record<string, string>; total: number }>();
    for (const series of held) {
      if (!matchers.every(([, label, value]) => series.labels[label!] === value)) continue;
      const labels = relabels && series.labels.endpoint_id ? { ...series.labels, provider_address: series.labels.endpoint_id } : series.labels;
      const metric = Object.fromEntries(by.filter((label) => labels[label] !== undefined).map((label) => [label, labels[label]!]));
      const key = JSON.stringify(metric);
      const group = groups.get(key) ?? { metric, total: 0 };
      group.total += series.sum;
      groups.set(key, group);
    }
    return [...groups.values()].map((g) => ({ metric: g.metric, value: [1, String(g.total * scale)] }));
  }

  const nodeSeries = (endpoint_id: string, spec: string, method: string, sum: number): Held => ({ labels: { endpoint_id, spec, method, router: "r1" }, sum });
  const HELD: Record<string, Held[]> = {
    [RECORDED.nodeErrorsByMethod]: [
      nodeSeries("eth-primary", "ETH1", "eth_call", 2),
      nodeSeries("eth-primary", "ETH1", "eth_getLogs", 0.5),
      nodeSeries("eth-backup", "ETH1", "eth_call", 1),
      nodeSeries("eth-primary", "BASE", "eth_call", 3),
    ],
    [RECORDED.nodeResultsByMethod]: [
      nodeSeries("eth-primary", "ETH1", "eth_call", 90),
      nodeSeries("eth-primary", "ETH1", "eth_getLogs", 10),
      nodeSeries("eth-backup", "ETH1", "eth_call", 10),
      nodeSeries("eth-primary", "BASE", "eth_call", 500),
    ],
    [RECORDED.classifiedErrors]: [
      { labels: { spec: "ETH1", router: "r1", error_name: "USER_INVALID_REQUEST", error_category: "external", source: "client" }, sum: 4 },
      { labels: { spec: "ETH1", router: "r1", error_name: "NODE_UNAVAILABLE", error_category: "external", source: "client" }, sum: 1 },
      { labels: { spec: "ETH1", router: "r1", error_name: "INTERNAL_TIMEOUT", error_category: "internal", source: "client" }, sum: 0.5 },
      { labels: { spec: "ETH1", router: "r1", error_name: "USER_INVALID_REQUEST", error_category: "external", source: "relay" }, sum: 7 },
      { labels: { spec: "BASE", router: "r1", error_name: "USER_INVALID_REQUEST", error_category: "external", source: "client" }, sum: 9 },
    ],
  };
  /** A store holding `HELD` and a day of two upstreams' relays on ETH1. */
  function holding() {
    const c = capturingAll();
    const prom = c.prom as unknown as Record<string, unknown>;
    const empty = { query: prom.query as (expr: string) => Promise<PromVectorSample[]>, scalar: prom.scalar as (expr: string) => Promise<number | null> };
    const recorded = (expr: string): PromVectorSample[] | null => {
      for (const [name, held] of Object.entries(HELD)) {
        const rows = windowTotal(expr, name, held);
        if (rows) return rows;
      }
      return null;
    };
    const pair = (label: string, value: number, upstream: string): PromVectorSample => ({ metric: { [label]: upstream, spec: "ETH1" }, value: [1, String(value)] });
    prom.query = async (expr: string) => {
      const rows = recorded(expr);
      if (rows) return c.queries.push(expr), rows;
      if (expr.startsWith(`sum by (endpoint_id, spec) (sum_over_time(${RECORDED.endpointRelays}`)) return [pair("endpoint_id", 1000, "eth-primary"), pair("endpoint_id", 100, "eth-backup")];
      if (expr.startsWith(`sum by (provider_address, spec) (sum_over_time(${RECORDED.requestsByProvider}`)) return [pair("provider_address", 1000, "eth-primary"), pair("provider_address", 100, "eth-backup")];
      if (expr.startsWith(`sum by (provider_address, spec) (sum_over_time(${RECORDED.successByProvider}`)) return [pair("provider_address", 900, "eth-primary"), pair("provider_address", 100, "eth-backup")];
      if (expr.startsWith("round(clamp_min((sum by (spec, provider_address)")) return [pair("provider_address", 100, "eth-primary"), pair("provider_address", 0, "eth-backup")];
      if (expr.startsWith("round(sum by (retryable) (increase(smartrouter_errors_total{")) return [{ metric: { retryable: "true" }, value: [1, "330"] }];
      return empty.query(expr);
    };
    prom.scalar = async (expr: string) => {
      const rows = recorded(expr);
      if (rows) return c.queries.push(expr), rows.length ? Number(rows[0]!.value[1]) : null;
      return empty.scalar(expr);
    };
    return c;
  }

  it("the roster takes each upstream's node errors off its successes and counts its results from the recorded rows", async () => {
    setRecordedReads({ from: "3h", available: true, historySeconds: 2_592_000, series: apartReadings(2_592_000) });
    const { prom, queries } = holding();
    const rows = await new MetricsService(prom).upstreams("ETH1", "1d");
    expect(queries.some((q) => q.includes(RECORDED.nodeErrorsByMethod))).toBe(true);
    const row = (id: string) => rows.find((r) => r.endpointId === id && r.spec === "ETH1");
    // 150 node errors in 900 successes of 1,000 relays; 60 in 100 of 100. The BASE series are another chain's.
    expect(row("eth-primary")).toMatchObject({ requests: 1000, uptime: 0.75, errorRate: 0.25, results: 6000 });
    expect(row("eth-backup")).toMatchObject({ requests: 100, uptime: 0.4, results: 600 });
    expect(row("eth-backup")?.errorRate).toBeCloseTo(0.6, 10);
    expect(rows.filter((r) => r.spec === "BASE")).toEqual([]);
  });

  it("the Errors report names each pair's node errors by method and counts the classified errors from the recorded rows", async () => {
    setRecordedReads({ from: "3h", available: true, historySeconds: 2_592_000, series: apartReadings(2_592_000) });
    const { prom } = holding();
    const report = await new MetricsDetailService(prom).errors("1d", "ETH1");
    const hotspot = (upstream: string) => report.hotspots.find((h) => h.upstream === upstream && h.spec === "ETH1");
    expect(hotspot("eth-primary")).toMatchObject({ errors: 100, nodeErrors: 150, nodeMethods: [{ method: "eth_call", count: 120 }, { method: "eth_getLogs", count: 30 }] });
    // A pair no attempt failed on is listed for its node errors.
    expect(hotspot("eth-backup")).toMatchObject({ errors: 0, nodeErrors: 60, nodeMethods: [{ method: "eth_call", count: 60 }] });
    // The clients' own attempts on this chain: the relay-sourced series and BASE's are left out.
    expect(report.pivots.code.map((p) => [p.key, p.errors])).toEqual([["USER_INVALID_REQUEST", 240], ["NODE_UNAVAILABLE", 60], ["INTERNAL_TIMEOUT", 30]]);
    expect(report.pivots.category.map((p) => [p.key, p.errors])).toEqual([["external", 300], ["internal", 30]]);
    expect(report.pivots.retryability.map((p) => [p.key, p.errors])).toEqual([["true", 330]]);
  });

  it("the Errors report's node error class is the recorded total where no classified error is held", async () => {
    setRecordedReads({ from: "3h", available: true, historySeconds: 2_592_000, series: apartReadings(2_592_000) });
    const classified = HELD[RECORDED.classifiedErrors]!;
    HELD[RECORDED.classifiedErrors] = [];
    try {
      const { prom } = holding();
      const report = await new MetricsDetailService(prom).errors("1d", "ETH1");
      expect(report.pivots.category.find((p) => p.key === "node-error")?.errors).toBe(210);
    } finally {
      HELD[RECORDED.classifiedErrors] = classified;
    }
  });

  it("the provider page counts one upstream's node errors on one chain, and names them by method, from the recorded rows", async () => {
    setRecordedReads({ from: "3h", available: true, historySeconds: 2_592_000, series: apartReadings(2_592_000) });
    const { prom } = holding();
    const detail = await new MetricsDetailService(prom).upstreamDetail(REF, "1d");
    expect(detail.errorSplit.node).toBe(150);
    expect(detail.nodeErrorsByMethod).toEqual([{ method: "eth_call", count: 120 }, { method: "eth_getLogs", count: 30 }]);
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

  it("the hero's recovered retries and the Errors tab's card read the recorded counts at 1d and give one number", async () => {
    setRecordedReads({ from: "3h", available: true, historySeconds: 2_592_000, series: apartReadings(2_592_000) });
    const { prom, queries } = capturingAll();
    // What the store answers for each read's rows: the recovered ones of two methods, and one failed.
    const rows = (expr: string): number[] => (expr.includes(RECORDED.retriesRecovered) ? (expr.includes("offset") ? [5] : [12, 3]) : expr.includes(RECORDED.retriesFailed) ? [1] : []);
    const p = prom as unknown as { query: (expr: string) => Promise<PromVectorSample[]>; scalar: (expr: string) => Promise<number | null> };
    const empty = { query: p.query, scalar: p.scalar };
    p.query = async (expr) => {
      const held = rows(expr);
      if (!held.length) return empty.query(expr);
      queries.push(expr);
      return held.map((n, i) => ({ metric: { spec: "ETH1", method: `m${i}` }, value: [1, String(n)] }));
    };
    p.scalar = async (expr) => {
      const held = rows(expr);
      if (!held.length) return empty.scalar(expr);
      queries.push(expr);
      return held.reduce((a, b) => a + b, 0);
    };
    const summary = await new MetricsService(prom).dashboardSummary("1d");
    const card = await new MetricsDetailService(prom).retries("1d");
    expect(summary.retriesRecovered).toEqual({ value: 15, prior: 5 });
    expect(card).toMatchObject({ emitted: true, recovered: 15, failed: 1, retried: 16 });
    // Now and the window before on the hero, recovered and failed on the card: none scaled, none raw.
    const recorded = queries.filter((q) => q.includes(":increase1m"));
    expect(recorded).toHaveLength(4);
    for (const q of recorded) expect(q).not.toContain("* 60");
    expect(queries.some((q) => /increase\(smartrouter_retries_/.test(q))).toBe(false);
  });

  it("the retry counts read the routers' counters at 1h, and at 1d while their own history is short", async () => {
    for (const [window, history] of [["1h", 2_592_000], ["1d", 43_200]] as const) {
      setRecordedReads({ from: "3h", available: true, historySeconds: 2_592_000, series: apartReadings(history) });
      const { prom, queries } = capturingAll();
      await new MetricsService(prom).dashboardSummary(window);
      await new MetricsDetailService(prom).retries(window);
      expect(queries.some((q) => q.includes(":increase1m"))).toBe(false);
      for (const family of ["smartrouter_retries_success_total", "smartrouter_retries_failed_total"]) expect(queries.some((q) => q.includes(`increase(${family}[`))).toBe(true);
    }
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
