import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../app.js";

/**
 * Canned Prometheus responses. Rules are ORDERED most-specific-first because
 * compound PromQL (ratios, clamp_min) contains several metric names at once.
 * Optional families (retries/cache/cross-validation/ws/error counters) are
 * ABSENT: presence probes return an empty vector — the honesty contract the
 * tests below pin is "absent family ⇒ nulls/emitted:false, never invented".
 */
function mockPrometheus(): void {
  vi.stubGlobal("fetch", async (input: URL | string) => {
    const url = typeof input === "string" ? input : input.toString();

    const query = new URL(url).searchParams.get("query") ?? "";
    let result: unknown[] = [];

    // The chain-wide peer reads come back as ranges, one series per upstream.
    const matrix = (series: unknown[]) =>
      new Response(JSON.stringify({ status: "success", data: { resultType: "matrix", result: series } }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    // An instant read's answer, one sample per series.
    const vector = (series: unknown[]) =>
      new Response(JSON.stringify({ status: "success", data: { resultType: "vector", result: series } }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    if (new URL(url).pathname.endsWith("/query_range") && query.includes("sum by (le, endpoint_id)")) {
      return matrix([
        { metric: { endpoint_id: "eth-primary" }, values: [[1, "40"], [2, "44"]] },
        { metric: { endpoint_id: "eth-frozen" }, values: [[1, "90"], [2, "NaN"]] },
      ]);
    }
    // The incidents read: failed tries per chain and provider, a burst at eth-primary.
    if (new URL(url).pathname.endsWith("/query_range") && query.startsWith("sum by (spec, provider_address) (increase(smartrouter_requests_failed_total")) {
      const pts = (hot: (t: number) => boolean) => Array.from({ length: 31 }, (_, k) => [k * 60, hot(k * 60) ? "50" : "0"]);
      return matrix([
        { metric: { spec: "ETH1", provider_address: "eth-primary" }, values: pts((t) => t >= 1500 && t <= 1680) },
        { metric: { spec: "BTC", provider_address: "btc-node" }, values: pts((t) => t >= 300 && t <= 420) },
        { metric: { spec: "ETH1", provider_address: "Cached" }, values: pts(() => true) },
      ]);
    }
    // What clients got per chain and stretch (the log store's recorded outcomes): every request
    // answered, except half of BTC's in the stretch ending at 360.
    if (new URL(url).pathname.endsWith("/query_range") && query.startsWith("sum by (chain) (sum_over_time(smartrouter_final_")) {
      // The outcomes carry `chain` and `service_name`, no router label: under a router scope the store has none.
      if (query.includes('router="')) return matrix([]);
      const failures = query.includes("smartrouter_final_failures:count1m");
      const pts = (v: (t: number) => string) => Array.from({ length: 31 }, (_, k) => [k * 60, v(k * 60)]);
      return matrix([
        { metric: { chain: "eth1" }, values: pts(() => (failures ? "0" : "1000")) },
        { metric: { chain: "btc" }, values: pts((t) => (failures ? (t === 360 ? "500" : "0") : "1000")) },
      ]);
    }
    // Cross-validation failures per chain and method: a stretch where every ETH1 answer disagreed.
    if (new URL(url).pathname.endsWith("/query_range") && query.startsWith("sum by (spec, method) (increase(smartrouter_cross_validation_failures_total")) {
      const pts = (hot: (t: number) => boolean) => Array.from({ length: 31 }, (_, k) => [k * 60, hot(k * 60) ? "8" : "0"]);
      return matrix([
        { metric: { spec: "ETH1", method: "eth_getBlockByNumber" }, values: pts((t) => t >= 1500 && t <= 1680) },
        { metric: { spec: "ETH1", method: "eth_getBalance" }, values: pts((t) => t >= 1560 && t <= 1680) },
      ]);
    }
    // Outvoted providers over the window, an instant read.
    if (new URL(url).pathname.endsWith("/query") && query.startsWith("sum by (spec, provider_address) (") && query.includes("smartrouter_cross_validation_provider_disagreements_total")) {
      return vector([
        { metric: { spec: "ETH1", provider_address: "eth-primary" }, value: [1800, "340"] },
        { metric: { spec: "BTC", provider_address: "btc-node" }, value: [1800, "2"] },
      ]);
    }
    // Request volume: short rates averaged over what is there (see qUpstreamRpsByUpstreamSeriesExpr).
    if (new URL(url).pathname.endsWith("/query_range") && query.startsWith("avg_over_time((sum by (provider_address) (rate(")) {
      return matrix([
        { metric: { provider_address: "eth-primary" }, values: [[1, "0.5"], [2, "0.25"]] },
      ]);
    }
    // Provider share: one chain's requests per second, per upstream.
    if (new URL(url).pathname.endsWith("/query_range") && query.startsWith('sum by (provider_address) (rate(smartrouter_requests_total{spec="ETH1"}')) {
      return matrix([
        { metric: { provider_address: "eth-primary" }, values: [[1, "0.5"], [2, "0.25"]] },
        { metric: { provider_address: "Cached" }, values: [[1, "2"], [2, "2"]] },
      ]);
    }
    // Upstream timeline: failed tries and latest-block polls per upstream.
    if (new URL(url).pathname.endsWith("/query_range") && query.startsWith("clamp_min(sum by (provider_address)")) {
      return matrix([{ metric: { provider_address: "eth-primary" }, values: [[600, "0.5"], [1200, "0"]] }]);
    }
    if (new URL(url).pathname.endsWith("/query_range") && query.startsWith("sum by (endpoint_id) (increase(rpc_endpoint_fetch_latest_success")) {
      return matrix([{ metric: { endpoint_id: "eth-primary" }, values: [[600, "0"], [1200, "1"]] }]);
    }
    if (new URL(url).pathname.endsWith("/query_range") && query.startsWith("max by (endpoint_id) (max_over_time(rpc_endpoint_latest_block")) {
      return matrix([
        { metric: { endpoint_id: "eth-primary" }, values: [[1, "100"], [2, "101"]] },
        { metric: { endpoint_id: "eth-frozen" }, values: [[1, "95"], [2, "95"]] },
      ]);
    }

    if (query.startsWith("count({__name__=")) {
      result = []; // presence probes: every optional family is absent
    } else if (query.startsWith("count by (spec)")) {
      result = [{ metric: { spec: "ETH1" }, value: [1, "1"] }];
    } else if (query.includes("== bool 1")) {
      result = []; // no chain is fully down
    } else if (query.includes("clamp_min") && query.includes("sum by (spec, provider_address)")) {
      result = [{ metric: { spec: "ETH1", provider_address: "eth-primary" }, value: [1, "3"] }];
    } else if (query.includes("clamp_min") && query.includes("sum by (method)")) {
      result = [{ metric: { method: "eth_blockNumber" }, value: [1, "3"] }];
    } else if (query.includes("clamp_min") && query.includes("sum by (spec)")) {
      result = [{ metric: { spec: "ETH1" }, value: [1, "3"] }];
    } else if (query.includes("clamp_min")) {
      // Derived errors: total 100 − success 97 ⇒ 3.
      result = [{ metric: {}, value: [1, "3"] }];
    } else if (query.includes("consistency_success_total")) {
      result = [{ metric: {}, value: [1, "5"] }];
    } else if (query.includes("consistency_total")) {
      result = [{ metric: {}, value: [1, "7"] }];
    } else if (query.includes("sum by (function, le)")) {
      // Per-method p95 — the histogram's method label is named `function`.
      result = [{ metric: { function: "eth_blockNumber" }, value: [1, "42"] }];
    } else if (query.includes("histogram_quantile")) {
      result = [{ metric: {}, value: [1, "42"] }];
    } else if (query.includes("sum by (function)")) {
      // Client-scoped per-method requests (histogram _count by function).
      result = [{ metric: { function: "eth_blockNumber" }, value: [1, "100"] }];
    } else if (query.includes("smartrouter_end_to_end_latency_milliseconds_count")) {
      // Client-scoped request totals (one increment per client request).
      result = [{ metric: {}, value: [1, "1234"] }];
    } else if (query.includes("selection_score")) {
      result = [
        {
          metric: { spec: "ETH1", endpoint_id: "eth-primary", score_type: "composite" },
          value: [1, "0.9"],
        },
      ];
    } else if (query.startsWith("1 - ") && query.includes("smartrouter_csm_provider_blocked")) {
      // The health form of the blocked gauge: 1 while a provider is in rotation.
      result = [{ metric: { spec: "ETH1" }, value: [1, "1"] }];
    } else if (query.includes("smartrouter_csm_provider_blocked")) {
      // The gauge itself, keyed by endpoint_id: 0 = serving.
      result = [{ metric: { spec: "ETH1", endpoint_id: "eth-primary" }, value: [1, "0"] }];
    } else if (query.includes("deriv(rpc_endpoint_latest_block")) {
      result = [{ metric: { spec: "ETH1" }, value: [1, "0.1"] }]; // 0.1 blocks/sec
    } else if (query.includes("changes(rpc_endpoint_latest_block")) {
      // eth-frozen's tip gauge never moved over the staleness window.
      result = [
        { metric: { spec: "ETH1", endpoint_id: "eth-primary", apiInterface: "jsonrpc" }, value: [1, "12"] },
        { metric: { spec: "ETH1", endpoint_id: "eth-frozen", apiInterface: "jsonrpc" }, value: [1, "0"] },
      ];
    } else if (query.includes("max by (spec) (rpc_endpoint_latest_block")) {
      result = [{ metric: { spec: "ETH1" }, value: [1, "100"] }]; // best tip
    } else if (query.includes("max by (spec, endpoint_id, apiInterface)")) {
      result = [
        { metric: { spec: "ETH1", endpoint_id: "eth-primary", apiInterface: "jsonrpc" }, value: [1, "100"] },
        { metric: { spec: "ETH1", endpoint_id: "eth-frozen", apiInterface: "jsonrpc" }, value: [1, "95"] },
      ];
    } else if (query.includes("changes(smartrouter_latest_block")) {
      // 3 refreshes over the 15m window ⇒ a 300s cadence.
      result = [
        { metric: { spec: "ETH1", apiInterface: "jsonrpc", router: "eth-router" }, value: [1, "3"] },
      ];
    } else if (query.includes("smartrouter_latest_block")) {
      result = [
        { metric: { spec: "ETH1", apiInterface: "jsonrpc", router: "eth-router" }, value: [1, "90"] },
      ];
    } else if (query.includes("rpc_endpoint_latest_block")) {
      result = [{ metric: { spec: "ETH1", endpoint_id: "eth-primary" }, value: [1, "100"] }];
    } else if (query.includes("overall_health")) {
      result = [{ metric: {}, value: [1, "1"] }];
    } else if (query.includes("success_total") && query.includes(" / ")) {
      result = [{ metric: {}, value: [1, "0.97"] }]; // availability ratios
    } else if (query.includes("requests_read_total") && query.includes("sum by (method)")) {
      result = [{ metric: { method: "eth_blockNumber" }, value: [1, "100"] }];
    } else if (query.includes("requests_read_total")) {
      result = [{ metric: {}, value: [1, "100"] }];
    } else if (query.includes("sum by (method)")) {
      result = [{ metric: { method: "eth_blockNumber" }, value: [1, "100"] }];
    } else if (query.includes("sum by (spec, provider_address)")) {
      result = [{ metric: { spec: "ETH1", provider_address: "eth-primary" }, value: [1, "100"] }];
    } else if (query.includes("smartrouter_requests_total")) {
      result = [{ metric: { spec: "ETH1" }, value: [1, "1234"] }];
    }

    return new Response(
      JSON.stringify({ status: "success", data: { resultType: "vector", result } }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  });
}

describe("api routes", () => {
  let app: FastifyInstance;

  beforeEach(async () => {
    mockPrometheus();
    app = await buildApp();
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
    vi.unstubAllGlobals();
  });

  it("GET /health → ok", async () => {
    const res = await app.inject({ method: "GET", url: "/health" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ health: "ok" });
  });

  it("GET /version → build provenance", async () => {
    const res = await app.inject({ method: "GET", url: "/version" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toHaveProperty("uptimeSec");
  });

  it("GET /api/metrics/specs → distinct specs", async () => {
    const res = await app.inject({ method: "GET", url: "/api/metrics/specs" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ specs: ["ETH1"] });
  });

  it("GET /api/metrics/dashboard-summary → hero KPIs with priors; absent families null", async () => {
    const res = await app.inject({ method: "GET", url: "/api/metrics/dashboard-summary?window=1d" });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.requestsServed).toEqual({ value: 1234, prior: 1234 });
    expect(body.successRate.value).toBeCloseTo(0.97);
    // consistency_failed_total is absent in the mock ⇒ zero stale responses
    // caught (NOT consistency_success_total — that counts checks that PASSED).
    expect(body.staleCaught).toEqual({ value: 0, prior: 0 });
    // retries/cache families are absent on this build ⇒ null, flagged, never invented.
    expect(body.retriesRecovered).toEqual({ value: null, prior: null });
    expect(body.cacheOffloadPct).toEqual({ value: null, prior: null });
    expect(body.emitted).toEqual({ retries: false, cache: false });
    expect(body.health).toBe("operational");
  });

  it("GET /api/metrics/query is not a route: no route takes query text", async () => {
    for (const url of ["/api/metrics/query", "/api/metrics/query?query=up", "/api/metrics/query?query=up&router=eth-router"]) {
      const res = await app.inject({ method: "GET", url });
      expect(res.statusCode, url).toBe(404);
    }
  });

  it("GET /api/metrics/chains → array shape", async () => {
    const res = await app.inject({ method: "GET", url: "/api/metrics/chains?window=1h" });
    expect(res.statusCode).toBe(200);
    expect(Array.isArray(res.json().chains)).toBe(true);
  });

  it("accepts the new design windows and the 24h alias", async () => {
    for (const w of ["15m", "3h", "12h", "3d", "14d", "21d", "24h", "garbage"]) {
      const res = await app.inject({ method: "GET", url: `/api/metrics/traffic?window=${w}` });
      // "garbage" fails the enum at the schema layer on documented routes is
      // NOT desired — parseWindow falls back to the default instead.
      expect([200].includes(res.statusCode) || w === "garbage").toBe(true);
    }
  });

  it("GET /api/metrics/traffic → summary shape", async () => {
    const res = await app.inject({ method: "GET", url: "/api/metrics/traffic?window=1d" });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body).toHaveProperty("rpsNow");
    expect(body).toHaveProperty("chainCount");
    expect(Array.isArray(body.chains)).toBe(true);
    expect(Array.isArray(body.aggregate)).toBe(true);
  });

  it("GET /api/metrics/methods → rows + class totals (write/batch absent ⇒ null)", async () => {
    const res = await app.inject({ method: "GET", url: "/api/metrics/methods?window=1d" });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(Array.isArray(body.methods)).toBe(true);
    expect(body.methods[0]).toMatchObject({ method: "eth_blockNumber", class: "read" });
    // Per-method error rate is real derived math: 3 errors / 100 relays.
    expect(body.methods[0].errorRate).toBeCloseTo(0.03);
    // Per-method p95 is REAL — the histogram's method label is named `function`.
    expect(body.methods[0].p95Ms).toBe(42);
    expect(body.classTotals.read).toBe(100);
    expect(body.classTotals.write).toBeNull();
    expect(body.classTotals.batch).toBeNull();
    expect(body.classTotals.emitted).toEqual({ write: false, batch: false });
  });

  it("GET /api/metrics/pulse → the topbar's three fields", async () => {
    const res = await app.inject({ method: "GET", url: "/api/metrics/pulse" });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(["operational", "unhealthy", "unknown"]).toContain(body.health);
    expect(typeof body.upstreamHealthCounts.unhealthy).toBe("number");
    expect(typeof body.upstreamHealthCounts.unknown).toBe("number");
    expect(body.throughputRps === null || typeof body.throughputRps === "number").toBe(true);
    expect(typeof body.lastUpdated).toBe("string");
  });

  // MAG-5269: the Overview page was the route's last caller; with the page
  // gone the route is removed, and the path answers as any unknown one does.
  it("GET /api/metrics/overview → 404, the route is gone", async () => {
    const res = await app.inject({ method: "GET", url: "/api/metrics/overview?window=1d" });
    expect(res.statusCode).toBe(404);
  });

  it("GET /api/metrics/chain-series requires spec; returns the switcher bundle", async () => {
    const missing = await app.inject({ method: "GET", url: "/api/metrics/chain-series?window=1d" });
    expect(missing.statusCode).toBe(400);

    const res = await app.inject({ method: "GET", url: "/api/metrics/chain-series?spec=ETH1&window=1d" });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.spec).toBe("ETH1");
    for (const k of ["availability", "p95Ms", "errorRate", "rps"]) {
      expect(Array.isArray(body[k])).toBe(true);
    }
    // No optimizer/endpoint score series data in the mock ⇒ honest null.
    expect(body.qos).toBeNull();
    // No backup-marked config ⇒ null, not a synthetic 0%.
    expect(body.backupShare).toBeNull();
  });

  it("GET /api/metrics/upstream-mix requires spec; one series per upstream, biggest first", async () => {
    const missing = await app.inject({ method: "GET", url: "/api/metrics/upstream-mix?window=1d" });
    expect(missing.statusCode).toBe(400);

    const res = await app.inject({ method: "GET", url: "/api/metrics/upstream-mix?spec=ETH1&window=1d" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      spec: "ETH1",
      upstreams: [
        { upstream: "Cached", points: [{ t: 1, v: 2 }, { t: 2, v: 2 }] },
        { upstream: "eth-primary", points: [{ t: 1, v: 0.5 }, { t: 2, v: 0.25 }] },
      ],
    });
  });

  it("GET /api/metrics/upstream-detail requires endpointId + spec; errors stay empty until emitted", async () => {
    const missing = await app.inject({ method: "GET", url: "/api/metrics/upstream-detail?spec=ETH1&window=1d" });
    expect(missing.statusCode).toBe(400);
    // A name alone spans every chain the vendor serves — refused, not guessed.
    const noSpec = await app.inject({ method: "GET", url: "/api/metrics/upstream-detail?endpointId=eth-primary&window=1d" });
    expect(noSpec.statusCode).toBe(400);

    const res = await app.inject({ method: "GET", url: "/api/metrics/upstream-detail?endpointId=eth-primary&spec=ETH1&window=1d" });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.endpointId).toBe("eth-primary");
    expect(body.spec).toBe("ETH1");
    expect(body.health).toBe("operational");
    expect(body.scores.composite).toBeCloseTo(0.9);
    expect(body.errorsByCode).toEqual([]);
    expect(body.recentErrors).toEqual([]);
    expect(body.emitted.errorsByCode).toBe(false);
    // Errors in bars; node errors wait for their family.
    expect(body.errorsOverTime).toMatchObject({ grid: { stepSec: 1800 }, node: null });
    expect(Array.isArray(body.errorsOverTime.failed)).toBe(true);
  });

  it("GET /api/metrics/upstream-detail: error bars sit on the clock, the last one still filling", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(Date.UTC(2026, 8, 28, 15, 23, 32)));
    try {
      const res = await app.inject({ method: "GET", url: "/api/metrics/upstream-detail?endpointId=eth-primary&spec=ETH1&window=1d" });
      const eot = res.json().errorsOverTime;
      expect(eot.asOf).toBe(Date.UTC(2026, 8, 28, 15, 23, 32) / 1000);
      // A day is a bar per 30 minutes: from the one the window starts in
      // (yesterday 15:00-15:30) to the one still filling (15:00-15:30 today).
      expect(eot.grid).toEqual({ start: Date.UTC(2026, 8, 27, 15, 30) / 1000, end: Date.UTC(2026, 8, 28, 15, 30) / 1000, stepSec: 1800 });
      // The bar still filling is one instant read over the 23:32 it has run,
      // placed at the bar's end like the rest.
      expect(eot.failed.at(-1)).toEqual({ t: Date.UTC(2026, 8, 28, 15, 30) / 1000, v: 3 });
    } finally {
      vi.useRealTimers();
    }
  });

  it("GET /api/metrics/upstream-timeline requires spec; a row per upstream, a cell per stretch of the clock", async () => {
    const missing = await app.inject({ method: "GET", url: "/api/metrics/upstream-timeline?window=30m" });
    expect(missing.statusCode).toBe(400);

    // The clock at 1800 s: half an hour in 10-minute bars, ending at 600, 1200 and 1800.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(1_800_000);
    let res;
    try {
      res = await app.inject({ method: "GET", url: "/api/metrics/upstream-timeline?spec=ETH1&window=30m" });
    } finally {
      vi.useRealTimers();
    }
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.grid).toEqual({ start: 600, end: 1800, stepSec: 600 });
    expect(body.asOf).toBe(1800);
    expect(body.spec).toBe("ETH1");
    expect(body.available).toBe(true);
    // The relay cache counts in the chain's tries and gets no row.
    expect(body.upstreams.map((u: { upstream: string }) => u.upstream)).toEqual(["eth-primary"]);
    const cells = body.upstreams[0].cells;
    expect(cells).toHaveLength(3);
    // Scraped but neither tried nor polled: unknown. A poll that answered: operational.
    expect(cells[0].state).toBe("unknown");
    expect(cells[1]).toMatchObject({ t: 1200, state: "operational", pollsOk: 1 });
    // Bars the store didn't return are gaps, never a health.
    expect(cells[2].state).toBeNull();
  });

  it("GET /api/metrics/error-incidents batches one chain's errors by when they arrived", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(1_800_000);
    let res;
    try {
      res = await app.inject({ method: "GET", url: "/api/metrics/error-incidents?spec=ETH1&window=30m" });
    } finally {
      vi.useRealTimers();
    }
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body).toMatchObject({ from: 0, to: 1800, stepSec: 60, available: true, failed: [] });
    // Another chain's burst and the relay cache are left out. The providers disagreeing on two methods at once is one chain-wide line.
    expect(body.lines).toHaveLength(2);
    expect(body.lines.map((l: { kind: string }) => l.kind).sort()).toEqual(["disagreed", "failed"]);
    expect(body.lines.find((l: { kind: string }) => l.kind === "failed")).toMatchObject({ shape: "incident", providers: ["eth-primary"], start: 1500, end: 1680, count: 200, ongoing: false });
    expect(body.lines.find((l: { kind: string }) => l.kind === "disagreed")).toMatchObject({ shape: "chain-wide", providers: ["eth_getBalance", "eth_getBlockByNumber"], count: 56 });
    // Outvoted providers: the chain's only.
    expect(body.outvoted).toEqual([{ spec: "ETH1", provider: "eth-primary", count: 340 }]);
  });

  it("GET /api/metrics/downtime-avoided counts the time a provider was failing while its chain kept answering", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(1_800_000);
    let all, eth, unknown, scoped;
    try {
      scoped = await app.inject({ method: "GET", url: "/api/metrics/downtime-avoided?window=30m&router=eth-router" });
      all = await app.inject({ method: "GET", url: "/api/metrics/downtime-avoided?window=30m" });
      eth = await app.inject({ method: "GET", url: "/api/metrics/downtime-avoided?window=30m&spec=ETH1" });
      unknown = await app.inject({ method: "GET", url: "/api/metrics/downtime-avoided?window=30m&routerId=eth-prod" });
    } finally {
      vi.useRealTimers();
    }
    expect(all.statusCode).toBe(200);
    // ETH1: 4 one-minute stretches covered. BTC: 3 stretches of trouble, one with half its requests failed.
    expect(all.json()).toEqual({ from: 0, to: 1800, stepSec: 60, seconds: 360, notAvoidedSeconds: 60, incidents: 2, chains: 2, strict: true, available: true });
    expect(eth.json()).toMatchObject({ seconds: 240, notAvoidedSeconds: 0, incidents: 1, chains: 1, strict: true });
    // Under a router scope the outcomes are still read, so the count stays the strict one.
    expect(scoped.json()).toMatchObject({ seconds: 360, notAvoidedSeconds: 60, incidents: 2, chains: 2, strict: true, available: true });
    // A router the config doesn't name: zeros, without a read.
    expect(unknown.json()).toMatchObject({ seconds: 0, incidents: 0, strict: false, available: true });
  });

  it("GET /api/metrics/error-incidents?routerId= answers no lines for a router the config does not name", async () => {
    // No config is mounted in this harness: the filter empties the timeline
    // rather than ignoring the param. At this clock the store has bursts to show.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(1_800_000);
    let res;
    try {
      expect((await app.inject({ method: "GET", url: "/api/metrics/error-incidents?window=30m" })).json().lines).toHaveLength(3);
      res = await app.inject({ method: "GET", url: "/api/metrics/error-incidents?window=30m&routerId=eth-prod" });
    } finally {
      vi.useRealTimers();
    }
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ lines: [], steady: [], available: true, failed: [] });
  });

  it("GET /api/metrics/upstream-peers requires spec; one latency and one tip series per upstream", async () => {
    const missing = await app.inject({ method: "GET", url: "/api/metrics/upstream-peers?window=1d" });
    expect(missing.statusCode).toBe(400);

    const res = await app.inject({ method: "GET", url: "/api/metrics/upstream-peers?spec=ETH1&window=1d" });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    // ~300 points: a day is a point every 5 minutes.
    expect(body.grid.stepSec).toBe(300);
    expect(body.grid.end - body.grid.start).toBe(86_400);
    expect(body.upstreams).toEqual([
      // No requests at a point ⇒ no latency there: a gap, never a zero.
      { upstream: "eth-frozen", latencyP95: [{ t: 1, v: 90 }, { t: 2, v: null }], rps: [], latestBlock: [{ t: 1, v: 95 }, { t: 2, v: 95 }] },
      {
        upstream: "eth-primary", latencyP95: [{ t: 1, v: 40 }, { t: 2, v: 44 }], rps: [{ t: 1, v: 0.5 }, { t: 2, v: 0.25 }],
        latestBlock: [{ t: 1, v: 100 }, { t: 2, v: 101 }],
      },
    ]);
  });

  it("GET /api/metrics/errors → derived totals + pivots; labelled pivots wait for families", async () => {
    const res = await app.inject({ method: "GET", url: "/api/metrics/errors?window=1d" });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.total).toBe(3);
    expect(body.pivots.chain[0]).toMatchObject({ key: "ETH1", errors: 3 });
    expect(body.pivots.method[0]).toMatchObject({ key: "eth_blockNumber", errors: 3 });
    // Error classes are real: node family absent ⇒ transport only.
    expect(body.pivots.category).toEqual([
      { key: "transport", label: "Transport / routing failures", errors: 3, share: 1 },
    ]);
    // No `code` label exists on node_errors_total — per-code stays empty.
    expect(body.pivots.code).toEqual([]);
    expect(body.hotspots[0]).toMatchObject({ spec: "ETH1", upstream: "eth-primary", errors: 3, requests: 100, nodeMethods: [] });
    expect(body.hotspots[0].errorRate).toBeCloseTo(0.03);
    expect(body.families).toEqual({
      requestsFailedTotal: false,
      nodeErrorsTotal: false,
    });
  });

  it("GET /api/metrics/retries → the count cards are null until the retry family fires", async () => {
    const res = await app.inject({ method: "GET", url: "/api/metrics/retries?window=1d" });
    expect(res.statusCode).toBe(200);
    // No retry recorded yet ⇒ every value is null, never a guessed 0.
    expect(res.json()).toEqual({
      emitted: false,
      retried: null,
      recovered: null,
      failed: null,
      recoveryRate: null,
      retryRate: null,
      avgExtraAttempts: null,
    });
  });

  it("GET /api/metrics/unavailable → empty when every chain has a live endpoint", async () => {
    const res = await app.inject({ method: "GET", url: "/api/metrics/unavailable" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ unavailable: [] });
  });

  it("GET /api/metrics/cross-validation → emitted:false but real consistency counters", async () => {
    const res = await app.inject({ method: "GET", url: "/api/metrics/cross-validation?window=1d" });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.emitted).toBe(false);
    expect(body.rounds).toBeNull();
    expect(body.consensusRate).toBeNull();
    expect(body.failuresByReason).toEqual([]);
    // consistency_total IS real; caught = consistency_failed_total which is
    // absent in the mock ⇒ 0 (success_total counts checks that PASSED and
    // must never surface as "caught").
    expect(body.consistency).toEqual({ total: 7, caught: 0 });
  });

  it("GET /api/metrics/websocket → emitted:false, all nulls until ws_* fires", async () => {
    const res = await app.inject({ method: "GET", url: "/api/metrics/websocket?window=1d" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      emitted: false,
      activeConnections: null,
      subscriptions: null,
      subscriptionErrors: null,
      byChain: [],
    });
  });

  it("GET /api/metrics/dashboard → real KPIs/series; null-gated families stay null", async () => {
    const res = await app.inject({ method: "GET", url: "/api/metrics/dashboard?window=1d" });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    // Real KPIs with prior-window counterparts.
    expect(body.kpis.successRate.value).toBeCloseTo(0.97);
    expect(body.kpis.p95Ms.value).toBe(42);
    expect(body.kpis.errors).toEqual({ value: 3, prior: 3 });
    expect(body.kpis.rps.value).toBe(1234);
    // "Errors Handled" needs counters this build doesn't emit ⇒ null, never invented.
    expect(body.kpis.errorsHandled).toEqual({ value: null, prior: null });
    // Real series families are present (arrays; empty under the vector mock).
    expect(Array.isArray(body.series.throughput)).toBe(true);
    expect(Array.isArray(body.series.errors)).toBe(true);
    expect(Array.isArray(body.series.latency.p95)).toBe(true);
    expect(Array.isArray(body.series.perChain)).toBe(true);
    expect(Array.isArray(body.series.perChainSuccessRate)).toBe(true);
    expect(Array.isArray(body.series.upstreamMix)).toBe(true);
    // Chains meta list for the header multiselect.
    expect(body.chains).toEqual([
      { spec: "ETH1", name: "Ethereum", color: "#627EEA", health: "operational" },
    ]);
    // Null-gated families: absent from the router ⇒ null, trouble stays [].
    for (const k of [
      "scu",
      "regions",
      "failoverRatio",
      "internalAvailability",
      "cacheHitRate",
      "errorClasses",
      "errorsHandledBreakdown",
      "contribution",
      "upstreamAvailability",
      "scorecard",
    ]) {
      expect(body[k]).toBeNull();
    }
    expect(body.trouble).toEqual([]);
  });

  it("GET /api/metrics/block-heights → router + upstream tips, lag in seconds", async () => {
    const res = await app.inject({ method: "GET", url: "/api/metrics/block-heights" });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    // Unset ROUTER_SCOPE_LABEL resolves to `router` first (MAG-4303); the canned
    // store reports no router values, so that first candidate is what is named.
    expect(body.routerLabel).toBe("router");

    const eth = body.chains.find((c: { spec: string }) => c.spec === "ETH1");
    expect(eth.bestBlock).toBe(100);
    expect(eth.blocksPerSec).toBe(0.1);

    // Router tip 90 vs best upstream 100 = 10 blocks = 100s at 0.1 blocks/sec.
    expect(eth.routers).toEqual([
      {
        router: "eth-router",
        apiInterface: "jsonrpc",
        block: 90,
        behindBlocks: 10,
        behindSec: 100,
        // 15m ÷ 3 changes: the cadence the lag is judged against, so a lag of
        // roughly one refresh reads as healthy rather than as a fault.
        refreshSec: 300,
      },
    ]);

    const primary = eth.upstreams.find((u: { endpointId: string }) => u.endpointId === "eth-primary");
    expect(primary).toMatchObject({ block: 100, behindBlocks: 0, behindSec: 0, stale: false });
  });

  it("GET /api/metrics/block-heights → a frozen tip is stale, and 5 blocks is 50s", async () => {
    const res = await app.inject({ method: "GET", url: "/api/metrics/block-heights" });
    const eth = res.json().chains.find((c: { spec: string }) => c.spec === "ETH1");
    const frozen = eth.upstreams.find((u: { endpointId: string }) => u.endpointId === "eth-frozen");
    expect(frozen).toMatchObject({ block: 95, behindBlocks: 5, behindSec: 50, stale: true });
  });

  it("GET /api/metrics/upstreams → roster carries seconds-behind + stale", async () => {
    const res = await app.inject({ method: "GET", url: "/api/metrics/upstreams" });
    const row = res.json().upstreams.find((u: { endpointId: string }) => u.endpointId === "eth-primary");
    expect(row).toMatchObject({ blockLag: 0, behindSec: 0, stale: false });
  });


  it("GET /api/metrics/block-heights?routerId= filters upstream tips by the config router", async () => {
    // No config is mounted in this harness, so no upstream is declared by any
    // router — the filter must empty the list rather than ignore the param.
    const res = await app.inject({
      method: "GET",
      url: "/api/metrics/block-heights?routerId=eth-prod",
    });
    expect(res.statusCode).toBe(200);
    const eth = res.json().chains.find((c: { spec: string }) => c.spec === "ETH1");
    expect(eth.upstreams).toEqual([]);
    // The router rows are a chain-level series and are NOT narrowed by this axis.
    expect(eth.routers).toHaveLength(1);
  });

});
