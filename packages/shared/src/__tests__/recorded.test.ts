import { afterEach, describe, expect, it } from "vitest";
import { applyScope } from "../promql/scope.js";
import {
  RECORDED,
  RECORDED_CHART_FLOOR,
  RECORDED_PROBED_APART,
  isRecordedMetric,
  recordedReadsFor,
  recordedReadsPolicy,
  recordedReadsReach,
  recordedSeriesFor,
  recordedWindows,
  setRecordedReads,
} from "../promql/recorded.js";
import { WINDOWS } from "../constants/windows.js";
import {
  qAvailability,
  qAvailabilitySeriesExpr,
  qBackupShareExpr,
  qCacheOffload,
  qClassifiedErrorsBy,
  qClientRequestsBy,
  qClientRequestsFromBirth,
  qClientRequestsTotal,
  qClientRpsSeriesExpr,
  qEndpointLatencyByEndpointSeriesExpr,
  qEndpointLatencyQuantile,
  qEndpointLatencyQuantileBySpec,
  qEndpointLatencySeriesExpr,
  qEndpointRelaysBySpec,
  qEndpointRequests,
  qErrorCount,
  qErrorCountSeriesExpr,
  qErrorRate,
  qErrorRateSeriesExpr,
  qErrorRepliesBySpecProvider,
  qErrorsBy,
  qErrorsByUpstream,
  qGroupedAvailability,
  qGroupedClientRequests,
  qGroupedLatencyQuantile,
  qLatencyQuantile,
  qLatencySeriesExpr,
  qMethodLatencyQuantile,
  qNodeErrorsByUpstreamMethod,
  qNodeErrorsTotal,
  qPerSpecLatencySeriesExpr,
  qPerSpecRpsExpr,
  qPerUpstreamRpsExpr,
  qPerUpstreamFailedRpsExpr,
  qPerEndpointPollsSeriesExpr,
  qReadRequestsByMethod,
  qRequestsBy,
  qRequestsByUpstream,
  qRequestsTotal,
  qRetriesByMethod,
  qRetriesTotal,
  qRetryAvgExtraAttempts,
  qRpsSeriesExpr,
  qUpstreamAvailability,
  qUpstreamErrorRate,
  qUpstreamNodeErrorCount,
  qUpstreamNodeErrorSeriesExpr,
  qUpstreamNodeErrors,
  qUpstreamNodeErrorsByMethod,
  qUpstreamResults,
  qUpstreamFailedCount,
  qUpstreamFailedSeriesExpr,
  qUpstreamRelays,
  qUpstreamRequestsTotal,
  qUpstreamRpsByUpstreamSeriesExpr,
  qUpstreamSuccesses,
  qUpstreamVolumeSeriesExpr,
} from "../promql/builders.js";

const REF = { spec: "ETH1", endpointId: "eth-primary" };
// A raw family name standing on its own — not the one inside a recorded name
// (`spec_router:smartrouter_requests_total:rate2m15s` carries it between colons).
const RAW_FAMILIES = /(?<![:a-z_])(smartrouter_requests_(?:total|success_total|read_total)|smartrouter_end_to_end_latency_milliseconds_(?:bucket|count)|rpc_endpoint_end_to_end_latency_milliseconds_bucket|rpc_endpoint_total_relays_serviced)(?![:a-z_])/;
const RECORDED_NAME = /\b[a-z_]+:(?:smartrouter|rpc_endpoint)_[a-z_]+:rate2m15s\b/;

/** Every builder that reads a family the rules record, called for one window. */
const BUILDERS: Array<[string, (w: "1h" | "6h" | "1d") => string]> = [
  ["qRequestsTotal", (w) => qRequestsTotal("ETH1", w, "21600s")],
  ["qClientRequestsTotal", (w) => qClientRequestsTotal(undefined, w)],
  ["qClientRequestsBy spec", (w) => qClientRequestsBy("spec", w)],
  ["qAvailability", (w) => qAvailability("ETH1", w, "21600s")],
  ["qErrorRate", (w) => qErrorRate(undefined, w)],
  ["qLatencyQuantile", (w) => qLatencyQuantile(0.95, "ETH1", w, "21600s")],
  ["qEndpointRequests", (w) => qEndpointRequests("ETH1", w)],
  ["qEndpointRelaysBySpec", (w) => qEndpointRelaysBySpec(w, "ETH1")],
  ["qEndpointLatencyQuantileBySpec", (w) => qEndpointLatencyQuantileBySpec(0.95, w)],
  ["qErrorCount", (w) => qErrorCount("ETH1", w, "21600s")],
  ["qErrorsBy spec", (w) => qErrorsBy("spec", w)],
  ["qErrorsBy provider_address", (w) => qErrorsBy("provider_address", w, "ETH1")],
  ["qErrorsBy method", (w) => qErrorsBy("method", w, "ETH1")],
  ["qErrorsByUpstream", (w) => qErrorsByUpstream(w, "ETH1")],
  ["qRequestsBy method", (w) => qRequestsBy("method", w, "ETH1")],
  ["qRequestsByUpstream", (w) => qRequestsByUpstream(w)],
  ["qUpstreamRelays", (w) => qUpstreamRelays(w, "ETH1")],
  ["qUpstreamSuccesses", (w) => qUpstreamSuccesses(w, "ETH1")],
  ["qReadRequestsByMethod", (w) => qReadRequestsByMethod(w, "ETH1")],
  ["qGroupedClientRequests", (w) => qGroupedClientRequests(["spec", "router"], w)],
  ["qGroupedAvailability", (w) => qGroupedAvailability(["spec"], w)],
  ["qGroupedLatencyQuantile", (w) => qGroupedLatencyQuantile(0.95, ["spec", "router"], w, "ETH1")],
  ["qEndpointLatencyQuantile", (w) => qEndpointLatencyQuantile(0.95, REF, w)],
  ["qUpstreamErrorRate", (w) => qUpstreamErrorRate(REF, w)],
  ["qUpstreamRequestsTotal", (w) => qUpstreamRequestsTotal(REF, w)],
  ["qUpstreamAvailability", (w) => qUpstreamAvailability(REF, w)],
  ["qUpstreamFailedCount", (w) => qUpstreamFailedCount(REF, w)],
];

/** Chart-series builders: recorded from the chart floor (12h) up, raw below it even under the policy. */
const SERIES: Array<[string, (w: "1h" | "6h" | "1d") => string]> = [
  ["qAvailabilitySeriesExpr", (w) => qAvailabilitySeriesExpr("2m", "ETH1", w)],
  ["qErrorRateSeriesExpr", (w) => qErrorRateSeriesExpr("2m", undefined, w)],
  ["qErrorCountSeriesExpr", (w) => qErrorCountSeriesExpr("2m", "ETH1", w)],
  ["qRpsSeriesExpr", (w) => qRpsSeriesExpr("2m", undefined, w)],
  ["qClientRpsSeriesExpr", (w) => qClientRpsSeriesExpr("2m", "ETH1", w)],
  ["qLatencySeriesExpr", (w) => qLatencySeriesExpr(0.5, "2m", "ETH1", w)],
  ["qPerSpecLatencySeriesExpr", (w) => qPerSpecLatencySeriesExpr(0.95, "2m", w)],
  ["qPerUpstreamRpsExpr", (w) => qPerUpstreamRpsExpr("2m", "ETH1", w)],
  ["qPerSpecRpsExpr", (w) => qPerSpecRpsExpr("2m", w)],
  ["qPerUpstreamFailedRpsExpr", (w) => qPerUpstreamFailedRpsExpr("2m", "ETH1", w)],
  ["qBackupShareExpr", (w) => qBackupShareExpr("ETH1", ["Blockdaemon"], "2m", w)],
  ["qEndpointLatencySeriesExpr", (w) => qEndpointLatencySeriesExpr(0.95, REF, "2m", w)],
  ["qEndpointLatencyByEndpointSeriesExpr", (w) => qEndpointLatencyByEndpointSeriesExpr(0.95, "ETH1", "10m", "2m", w)],
  ["qUpstreamRpsByUpstreamSeriesExpr", (w) => qUpstreamRpsByUpstreamSeriesExpr("ETH1", "10m", "2m", "1m", w)],
  ["qUpstreamVolumeSeriesExpr", (w) => qUpstreamVolumeSeriesExpr(REF, "2m", w)],
  ["qUpstreamFailedSeriesExpr", (w) => qUpstreamFailedSeriesExpr(REF, "2m", w)],
];

/** Builders that read a family the rules record under a label they do not keep, or one they do not record at all. */
const STAYS_RAW: Array<[string, (w: "6h") => string]> = [
  ["qClientRequestsBy function", (w) => qClientRequestsBy("function", w)],
  ["qMethodLatencyQuantile", (w) => qMethodLatencyQuantile(0.95, w, "ETH1")],
  ["qRetryAvgExtraAttempts", (w) => qRetryAvgExtraAttempts(w, "ETH1")],
  ["qClientRequestsFromBirth", (w) => qClientRequestsFromBirth(w, "ETH1")],
  ["qPerEndpointPollsSeriesExpr", () => qPerEndpointPollsSeriesExpr("ok", "ETH1", "2m")],
];

/** The node and classified families on their own, not inside a recorded name. */
const RAW_ERROR_FAMILIES = /(?<![:a-z_])smartrouter_(?:node_errors|node_results|errors)_total(?![:a-z_])/;

/** Builders that read a node or classified series, each probed apart: the series it reads, and the read for one window. */
const PROBED: Array<[string, string, (w: "1h" | "6h" | "1d") => string]> = [
  ["qUpstreamNodeErrors", RECORDED.nodeErrorsByMethod, (w) => qUpstreamNodeErrors(w, "ETH1")],
  ["qNodeErrorsTotal", RECORDED.nodeErrorsByMethod, (w) => qNodeErrorsTotal(w, "ETH1")],
  ["qNodeErrorsByUpstreamMethod", RECORDED.nodeErrorsByMethod, (w) => qNodeErrorsByUpstreamMethod(w, "ETH1")],
  ["qUpstreamNodeErrorCount", RECORDED.nodeErrorsByMethod, (w) => qUpstreamNodeErrorCount(REF, w)],
  ["qUpstreamNodeErrorsByMethod", RECORDED.nodeErrorsByMethod, (w) => qUpstreamNodeErrorsByMethod(REF, w)],
  ["qUpstreamResults", RECORDED.nodeResultsByMethod, (w) => qUpstreamResults(w, "ETH1")],
  ["qClassifiedErrorsBy error_name", RECORDED.classifiedErrors, (w) => qClassifiedErrorsBy("error_name", w, "ETH1")],
  ["qClassifiedErrorsBy error_category", RECORDED.classifiedErrors, (w) => qClassifiedErrorsBy("error_category", w, "ETH1")],
];

/** Reads of the same families that no window moves to a recorded series. */
const ERRORS_STAY_RAW: Array<[string, () => string]> = [
  ["qClassifiedErrorsBy retryable", () => qClassifiedErrorsBy("retryable", "1d", "ETH1")],
  ["qUpstreamNodeErrorSeriesExpr", () => qUpstreamNodeErrorSeriesExpr(REF, "10m")],
  ["qErrorRepliesBySpecProvider", () => qErrorRepliesBySpecProvider("3600s", "ETH1")],
];

/** The requests series fresh with 30 days behind them, and each given series with `seconds` of its own. */
function withReadings(names: readonly string[], seconds: number, available = true): void {
  setRecordedReads({
    from: "3h",
    available: true,
    historySeconds: 2_592_000,
    series: Object.fromEntries(names.map((name) => [name, { available, historySeconds: seconds }])),
  });
}
const EVERY_ERROR_SERIES = [RECORDED.nodeErrorsByMethod, RECORDED.nodeResultsByMethod, RECORDED.classifiedErrors];

afterEach(() => setRecordedReads({ from: null, available: false }));

describe("recorded reads policy", () => {
  it("is off until the api sets it", () => {
    expect(recordedReadsPolicy()).toEqual({ from: null, available: false, historySeconds: null });
    expect(recordedReadsFor("7d")).toBe(false);
  });

  it("reads recorded series only where the history covers the window — twice for a read with a prior window", () => {
    // Rules that started six hours ago: 3h and 6h windows are covered, a day is not.
    setRecordedReads({ from: "3h", available: true, historySeconds: 6 * 3600 });
    expect(recordedReadsFor("3h")).toBe(true);
    expect(recordedReadsFor("6h")).toBe(true);
    expect(recordedReadsFor("1d")).toBe(false);
    // A read that also wants the window before needs twice the history.
    expect(recordedReadsFor("3h", 2)).toBe(true);
    expect(recordedReadsFor("6h", 2)).toBe(false);
    // The builders ask that way: a KPI with an offset stays raw at 6h, its current-only form switches.
    expect(qClientRequestsTotal(undefined, "6h", "21600s")).not.toMatch(RECORDED_NAME);
    expect(qClientRequestsTotal(undefined, "6h")).toMatch(RECORDED_NAME);
    // No measurement is no history.
    setRecordedReads({ from: "3h", available: true });
    expect(recordedReadsFor("3h")).toBe(false);
    expect(recordedWindows()).toEqual({ recorded: [], raw: Object.keys(WINDOWS) });
  });

  it("reads recorded series for a read reaching past whole windows only where the history reaches that far", () => {
    // A 30-day series whose first point sums the half hour before the window.
    const reach = 30 * 86_400 + 3600;
    setRecordedReads({ from: "3h", available: true, historySeconds: 30 * 86_400 });
    expect(recordedReadsFor("30d")).toBe(true);
    expect(recordedReadsReach("30d", reach)).toBe(false);
    setRecordedReads({ from: "3h", available: true, historySeconds: reach });
    expect(recordedReadsReach("30d", reach)).toBe(true);
    // The floor and the freshness hold as for whole windows.
    expect(recordedReadsReach("1h", 3600)).toBe(false);
    setRecordedReads({ from: "3h", available: false, historySeconds: reach });
    expect(recordedReadsReach("30d", reach)).toBe(false);
    setRecordedReads({ from: null, available: true, historySeconds: reach });
    expect(recordedReadsReach("30d", reach)).toBe(false);
  });

  it("applies from the floor window up, only while the series are fresh", () => {
    setRecordedReads({ from: "3h", available: true, historySeconds: 2_592_000 });
    expect(recordedReadsFor("1h")).toBe(false);
    expect(recordedReadsFor("3h")).toBe(true);
    expect(recordedReadsFor("30d")).toBe(true);
    setRecordedReads({ from: "3h", available: false, historySeconds: 2_592_000 });
    expect(recordedReadsFor("30d")).toBe(false);
  });

  it("keeps chart series on raw reads below the chart floor", () => {
    setRecordedReads({ from: "3h", available: true, historySeconds: 2_592_000 });
    expect(RECORDED_CHART_FLOOR).toBe("12h");
    expect(recordedSeriesFor("6h")).toBe(false);
    expect(recordedSeriesFor("12h")).toBe(true);
    expect(recordedSeriesFor("7d")).toBe(true);
    expect(recordedSeriesFor(undefined)).toBe(false);
    setRecordedReads({ from: "3h", available: false, historySeconds: 2_592_000 });
    expect(recordedSeriesFor("7d")).toBe(false);
  });

  it("names exactly the recorded series", () => {
    for (const name of Object.values(RECORDED)) expect(isRecordedMetric(name)).toBe(true);
    expect(isRecordedMetric("smartrouter_requests_total")).toBe(false);
    expect(isRecordedMetric("spec_router:smartrouter_requests_total:rate5m")).toBe(false);
  });
});

describe("builders under the recorded reads policy", () => {
  it.each(BUILDERS)("%s reads the recorded series at 6h and the raw family at 1h", (_name, build) => {
    const rawSixHours = build("6h");
    const rawOneHour = build("1h");
    setRecordedReads({ from: "3h", available: true, historySeconds: 2_592_000 });
    const recorded = build("6h");
    expect(recorded).not.toBe(rawSixHours);
    expect(recorded).toMatch(RECORDED_NAME);
    expect(recorded).not.toMatch(RAW_FAMILIES);
    // Every read keeps its chain filter, grouping and offset.
    for (const token of ['spec="ETH1"', "offset 21600s", "sum by (spec, router", "provider_address", "by (method)"]) {
      if (rawSixHours.includes(token)) expect(recorded).toContain(token);
    }
    expect(build("1h")).toBe(rawOneHour);
  });

  it.each(BUILDERS)("%s reads raw while the series are stale", (_name, build) => {
    const raw = build("6h");
    setRecordedReads({ from: "3h", available: false, historySeconds: 2_592_000 });
    expect(build("6h")).toBe(raw);
  });

  it.each(SERIES)("%s reads the recorded series at 1d and raw at 6h, below the chart floor", (_name, build) => {
    const rawDay = build("1d");
    const rawSixHours = build("6h");
    setRecordedReads({ from: "3h", available: true, historySeconds: 2_592_000 });
    const recorded = build("1d");
    expect(recorded).not.toBe(rawDay);
    expect(recorded).toMatch(RECORDED_NAME);
    expect(recorded).not.toMatch(RAW_FAMILIES);
    expect(build("6h")).toBe(rawSixHours);
  });

  it.each(STAYS_RAW)("%s stays raw under the policy", (_name, build) => {
    const raw = build("6h");
    setRecordedReads({ from: "3h", available: true, historySeconds: 2_592_000 });
    expect(build("6h")).toBe(raw);
  });

  // MAG-5194: without a reading of their own the node errors read raw, so the
  // recorded success count is scaled back to whole relays to meet them, and the
  // total with it; the share itself is unchanged by the scaling.
  it("an upstream's recorded success rate meets its raw node errors in whole relays", () => {
    setRecordedReads({ from: "3h", available: true, historySeconds: 2_592_000 });
    const sel = '{spec="ETH1",provider_address="eth-primary"}';
    expect(qUpstreamAvailability(REF, "6h")).toBe(
      `clamp((sum(sum_over_time(${RECORDED.successByProvider}${sel}[21600s])) * 60 - (sum(increase(smartrouter_node_errors_total${sel}[21600s])) or vector(0))) / (sum(sum_over_time(${RECORDED.requestsByProvider}${sel}[21600s])) * 60), 0, 1)`,
    );
  });

  it("scales a count by the ruler interval and leaves a ratio and a quantile unscaled", () => {
    setRecordedReads({ from: "3h", available: true, historySeconds: 2_592_000 });
    expect(qClientRequestsTotal(undefined, "6h")).toBe(
      `round(sum(sum_over_time(${RECORDED.clientRequests}[21600s])) * 60)`,
    );
    expect(qAvailability(undefined, "1d", "86400s")).toBe(
      `clamp_max(sum(sum_over_time(${RECORDED.success}[86400s] offset 86400s)) / sum(sum_over_time(${RECORDED.requests}[86400s] offset 86400s)), 1)`,
    );
    expect(qLatencyQuantile(0.95, "ETH1", "7d")).toBe(
      `histogram_quantile(0.95, sum by (le) (sum_over_time(${RECORDED.latencyBucket}{spec="ETH1"}[604800s])))`,
    );
    expect(qLatencySeriesExpr(0.5, "10m", undefined, "1d")).toBe(
      `histogram_quantile(0.5, sum by (le) (avg_over_time(${RECORDED.latencyBucket}[10m])))`,
    );
  });
});

describe("the node and classified error reads under the policy", () => {
  it.each(PROBED)("%s reads its recorded series at 6h and the raw family at 1h", (_name, series, build) => {
    const rawSixHours = build("6h");
    const rawOneHour = build("1h");
    expect(rawSixHours).toMatch(RAW_ERROR_FAMILIES);
    withReadings([series], 21_600);
    const recorded = build("6h");
    expect(recorded).toContain(series);
    expect(recorded).not.toMatch(RAW_ERROR_FAMILIES);
    // Every read keeps its chain filter, its grouping and its sender; one upstream is the same upstream.
    for (const token of ['spec="ETH1"', "sum by (provider_address, spec)", "sum by (spec, provider_address, method)", "by (method)", "by (error_name)", "by (error_category)", 'source="client"']) {
      if (rawSixHours.includes(token)) expect(recorded).toContain(token);
    }
    if (rawSixHours.includes('provider_address="eth-primary"')) expect(recorded).toContain('endpoint_id="eth-primary"');
    expect(build("1h")).toBe(rawOneHour);
  });

  it.each(PROBED)("%s reads raw without a reading of its series, with a stale one and with one shorter than the window", (_name, series, build) => {
    const raw = build("1d");
    // Every other series has its reading: this one alone decides.
    withReadings(EVERY_ERROR_SERIES.filter((name) => name !== series), 2_592_000);
    expect(build("1d")).toBe(raw);
    withReadings([series], 2_592_000, false);
    expect(build("1d")).toBe(raw);
    withReadings([series], 86_399);
    expect(build("1d")).toBe(raw);
    withReadings([series], 86_400);
    expect(build("1d")).not.toBe(raw);
    // The requests series' own state still gates it.
    setRecordedReads({ from: "3h", available: false, historySeconds: 2_592_000, series: { [series]: { available: true, historySeconds: 2_592_000 } } });
    expect(build("1d")).toBe(raw);
  });

  it.each(ERRORS_STAY_RAW)("%s stays raw with every reading", (_name, build) => {
    const raw = build();
    withReadings(EVERY_ERROR_SERIES, 2_592_000);
    expect(build()).toBe(raw);
    expect(build()).not.toContain(":rate2m15s");
  });

  it("a per-upstream row keeps provider_address: the recorded node series name the upstream endpoint_id", () => {
    withReadings(EVERY_ERROR_SERIES, 2_592_000);
    const relabel = (series: string) => `label_replace(sum_over_time(${series}{spec="ETH1"}[86400s]), "provider_address", "$1", "endpoint_id", "(.+)")`;
    expect(qUpstreamNodeErrors("1d", "ETH1")).toBe(`sum by (provider_address, spec) (${relabel(RECORDED.nodeErrorsByMethod)}) * 60`);
    expect(qUpstreamResults("1d", "ETH1")).toBe(`round(sum by (provider_address, spec) (${relabel(RECORDED.nodeResultsByMethod)}) * 60)`);
    expect(qNodeErrorsByUpstreamMethod("1d", "ETH1")).toBe(
      `round(sum by (spec, provider_address, method) (${relabel(RECORDED.nodeErrorsByMethod)}) * 60)`,
    );
  });

  it("one upstream is selected by endpoint_id on the recorded side and by provider_address on the raw", () => {
    const raw = '{spec="ETH1",provider_address="eth-primary"}';
    expect(qUpstreamNodeErrorCount(REF, "1d")).toBe(`round(sum(increase(smartrouter_node_errors_total${raw}[86400s])))`);
    expect(qUpstreamNodeErrorsByMethod(REF, "1d")).toBe(`round(sum by (method) (increase(smartrouter_node_errors_total${raw}[86400s])))`);
    withReadings(EVERY_ERROR_SERIES, 2_592_000);
    const recorded = `${RECORDED.nodeErrorsByMethod}{spec="ETH1",endpoint_id="eth-primary"}`;
    expect(qUpstreamNodeErrorCount(REF, "1d")).toBe(`round(sum(sum_over_time(${recorded}[86400s])) * 60)`);
    expect(qUpstreamNodeErrorsByMethod(REF, "1d")).toBe(`round(sum by (method) (sum_over_time(${recorded}[86400s])) * 60)`);
  });

  it("the totals scale by the ruler interval, and the classified read selects spec where the raw selects chain_id", () => {
    expect(qNodeErrorsTotal("1d", "ETH1")).toBe('round(sum(increase(smartrouter_node_errors_total{spec="ETH1"}[86400s])))');
    expect(qNodeErrorsByUpstreamMethod("1d")).toBe("round(sum by (spec, provider_address, method) (increase(smartrouter_node_errors_total[86400s])))");
    withReadings(EVERY_ERROR_SERIES, 2_592_000);
    expect(qNodeErrorsTotal("1d", "ETH1")).toBe(`round(sum(sum_over_time(${RECORDED.nodeErrorsByMethod}{spec="ETH1"}[86400s])) * 60)`);
    expect(qClassifiedErrorsBy("error_name", "1d", "ETH1")).toBe(
      `round(sum by (error_name) (sum_over_time(${RECORDED.classifiedErrors}{spec="ETH1",source="client"}[86400s])) * 60)`,
    );
    expect(qClassifiedErrorsBy("error_category", "7d")).toBe(
      `round(sum by (error_category) (sum_over_time(${RECORDED.classifiedErrors}{source="client"}[604800s])) * 60)`,
    );
    expect(qClassifiedErrorsBy("retryable", "1d", "ETH1")).toBe(
      'round(sum by (retryable) (increase(smartrouter_errors_total{chain_id="ETH1",source="client"}[86400s])))',
    );
  });

  it("an upstream's success rate takes its recorded node errors off its recorded successes, both in whole relays", () => {
    withReadings(EVERY_ERROR_SERIES, 2_592_000);
    const sel = '{spec="ETH1",provider_address="eth-primary"}';
    const node = `sum(sum_over_time(${RECORDED.nodeErrorsByMethod}{spec="ETH1",endpoint_id="eth-primary"}[21600s])) * 60`;
    expect(qUpstreamAvailability(REF, "6h")).toBe(
      `clamp((sum(sum_over_time(${RECORDED.successByProvider}${sel}[21600s])) * 60 - (${node} or vector(0))) / (sum(sum_over_time(${RECORDED.requestsByProvider}${sel}[21600s])) * 60), 0, 1)`,
    );
    // Below the narrowest recorded window all three are raw.
    expect(qUpstreamAvailability(REF, "1h")).not.toContain(":rate2m15s");
  });

  it("the router scope reaches the recorded node and classified series, inside the relabel too", () => {
    withReadings(EVERY_ERROR_SERIES, 2_592_000);
    for (const [, series, build] of PROBED) {
      const scoped = applyScope(build("1d"), { label: "router", value: "eth-router" });
      const names = scoped.match(/[a-z_]+:smartrouter_[a-z_]+:rate2m15s(\{[^}]*\})?/g) ?? [];
      expect(names.length).toBeGreaterThan(0);
      for (const n of names) {
        expect(n).toContain(series);
        expect(n).toContain('router="eth-router"');
      }
    }
  });
});

describe("the retry counts under the policy", () => {
  const RETRIES = [
    ["recovered", RECORDED.retriesRecovered, "smartrouter_retries_success_total"],
    ["failed", RECORDED.retriesFailed, "smartrouter_retries_failed_total"],
  ] as const;

  it.each(RETRIES)("%s retries add up the recorded counts per chain and method, unscaled: each sample is a count, not a rate", (outcome, series) => {
    withReadings([series], 2_592_000);
    expect(qRetriesByMethod(outcome, "7d", "ETH1")).toBe(`sum by (spec, method) (sum_over_time(${series}{spec="ETH1"}[604800s]))`);
  });

  it.each(RETRIES)("%s retries read raw at 1h, and at 6h without their own fresh reading that holds the window", (outcome, series, family) => {
    const raw = { "1h": qRetriesByMethod(outcome, "1h"), "6h": qRetriesByMethod(outcome, "6h") } as const;
    expect(raw["6h"]).toContain(`increase(${family}[21600s])`);
    // Every other series has its reading: this one alone decides.
    withReadings(RECORDED_PROBED_APART.filter((name) => name !== series), 2_592_000);
    expect(qRetriesByMethod(outcome, "6h")).toBe(raw["6h"]);
    withReadings([series], 2_592_000, false);
    expect(qRetriesByMethod(outcome, "6h")).toBe(raw["6h"]);
    withReadings([series], 21_599);
    expect(qRetriesByMethod(outcome, "6h")).toBe(raw["6h"]);
    withReadings([series], 21_600);
    expect(qRetriesByMethod(outcome, "6h")).toBe(`sum by (spec, method) (sum_over_time(${series}[21600s]))`);
    expect(qRetriesByMethod(outcome, "1h")).toBe(raw["1h"]);
  });

  it("the hero's recovered retries are the card's rows added up, recorded and raw alike", () => {
    for (const seconds of [2_592_000, 3600]) {
      withReadings([RECORDED.retriesRecovered], seconds);
      expect(qRetriesTotal("recovered", "7d", "ETH1")).toBe(`sum(${qRetriesByMethod("recovered", "7d", "ETH1")})`);
    }
  });

  it("the window before needs twice the history", () => {
    const raw = qRetriesTotal("recovered", "1d", undefined, "86400s");
    withReadings([RECORDED.retriesRecovered], 172_799);
    expect(qRetriesTotal("recovered", "1d", undefined, "86400s")).toBe(raw);
    expect(qRetriesTotal("recovered", "1d")).toContain(RECORDED.retriesRecovered);
    withReadings([RECORDED.retriesRecovered], 172_800);
    expect(qRetriesTotal("recovered", "1d", undefined, "86400s")).toBe(`sum(sum by (spec, method) (sum_over_time(${RECORDED.retriesRecovered}[86400s] offset 86400s)))`);
  });

  it("the cache hit rate is hits on either tier over the primary's lookups, and 0 with no hits series", () => {
    withReadings([RECORDED.cacheSuccess, RECORDED.cacheRequests], 2_592_000);
    expect(qCacheOffload("6h", "ETH1")).toBe(
      `(sum(sum_over_time(${RECORDED.cacheSuccess}{spec="ETH1"}[21600s])) or vector(0)) / sum(sum_over_time(${RECORDED.cacheRequests}{spec="ETH1",cache_tier="primary"}[21600s]))`,
    );
    // Either series without its reading sends both sides to the counters.
    withReadings([RECORDED.cacheRequests], 2_592_000);
    expect(qCacheOffload("6h", "ETH1")).toBe(
      '(sum(increase(smartrouter_cache_success_total{spec="ETH1"}[21600s])) or vector(0)) / sum(increase(smartrouter_cache_requests_total{spec="ETH1",cache_tier="primary"}[21600s]))',
    );
  });

  it("the router scope reaches the recorded counts", () => {
    withReadings(RETRIES.map(([, series]) => series), 2_592_000);
    for (const [outcome, series] of RETRIES) {
      expect(applyScope(qRetriesTotal(outcome, "1d", "ETH1"), { label: "router", value: "eth-router" })).toContain(`${series}{router="eth-router",spec="ETH1"}`);
    }
  });
});

describe("router scope on recorded reads", () => {
  it("reaches every recorded series the way it reaches the raw families", () => {
    setRecordedReads({ from: "3h", available: true, historySeconds: 2_592_000 });
    const scope = { label: "router", value: "eth-router" };
    const reads = [...BUILDERS.map(([, b]) => b("6h")), ...SERIES.map(([, b]) => b("1d"))];
    for (const expr of reads) {
      const scoped = applyScope(expr, scope);
      const names = scoped.match(/[a-z_]+:(?:smartrouter|rpc_endpoint)_[a-z_]+:rate2m15s(\{[^}]*\})?/g) ?? [];
      expect(names.length).toBeGreaterThan(0);
      for (const n of names) expect(n).toContain('router="eth-router"');
    }
  });
});
