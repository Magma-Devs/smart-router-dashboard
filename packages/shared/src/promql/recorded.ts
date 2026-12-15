/**
 * The recorded series the fleet store's ruler evaluates once a minute in every
 * tenant's org (devops-magmadevs, `components/smart-router-fleet-mimir/configs/
 * recording-rules.yaml`), and the policy that decides when a builder reads
 * them instead of the raw families.
 *
 * Every recorded series is a 2m15s rate of one counter family, summed to
 * `cluster, chain, spec, router` and the labels its level names. A window total is
 * `sum_over_time(rule[W]) * RECORDED_INTERVAL_SECONDS` (one sample a minute,
 * each a per-second rate); a ratio is the ratio of two such sums; a quantile is
 * `histogram_quantile` over the summed bucket rates; a series point is
 * `avg_over_time(rule[step])`, the mean rate across the step. The two
 * `:increase1m` series, the retries by outcome, are counts instead: what the
 * counters rose by in the minute, the first value of a new counter included, so
 * a window total is `sum_over_time(rule[W])` as it stands.
 *
 * Why 2m15s: the routers are scraped every SCRAPE_INTERVAL_SECONDS, so a
 * counter step sits inside a window of W seconds for W − 15 s, and the
 * one-minute evaluation grid hits that span (W − 15) / 60 times. At W = 120
 * that is 1.75 — a busy series averages out, a quiet one always meets the grid
 * at the same phase and counts every step once or twice (0.571 or 1.143 of a
 * step, at every window). At W = 135 the span is exactly two evaluations at
 * half a step each, for every phase: the sum over a window counts the same
 * steps as a raw `increase()`, shifted one minute earlier. The one assumption
 * is the 15-second scrape, which the api's probe checks — a store on another
 * interval reads raw, as it does without the rules at all.
 *
 * The policy is process-wide state, set by the api (`plugins/prometheus.ts`)
 * from `METRICS_RECORDED_FROM` and a probe: when the recorded series are
 * missing or stale — the ruler not deployed, stopped, or behind — or the
 * store does not scrape every 15 s, every builder falls back to raw. Slow
 * again, never wrong.
 */
import { WINDOWS, type MetricWindow } from "../constants/windows.js";
import { metricNames, type PromQL } from "./query-text.js";

/** The ruler's evaluation interval. Coupled to `interval: 1m` in the rules file. */
export const RECORDED_INTERVAL_SECONDS = 60;

/** The router scrape interval the rules' 2m15s window is sized to: (135 − 15) s = two evaluations. */
export const SCRAPE_INTERVAL_SECONDS = 15;

/**
 * Whether a measured sample spacing is the one the rules assume. A ten-minute
 * count of a 15-second series is 39 to 41 samples (600 / 41 = 14.6 s, 600 / 39
 * = 15.4 s); anything outside 15 ± 1.5 s is another scrape interval, and the
 * recorded sums would be phase-biased there.
 */
export function scrapeIntervalMatches(seconds: number): boolean {
  return Math.abs(seconds - SCRAPE_INTERVAL_SECONDS) <= 1.5;
}

/** Recorded series names, `level:family:operation`. */
export const RECORDED = metricNames({
  /** Client requests served (histogram _count), by spec, router. */
  clientRequests: "spec_router:smartrouter_end_to_end_latency_milliseconds_count:rate2m15s",
  /** Relays, by spec, router. */
  requests: "spec_router:smartrouter_requests_total:rate2m15s",
  /** Successful relays, by spec, router. */
  success: "spec_router:smartrouter_requests_success_total:rate2m15s",
  /** Router latency histogram buckets, by spec, router, le. */
  latencyBucket: "spec_router_le:smartrouter_end_to_end_latency_milliseconds_bucket:rate2m15s",
  /** Relays by spec, router, provider_address. */
  requestsByProvider: "spec_router_provider:smartrouter_requests_total:rate2m15s",
  /** Successful relays by spec, router, provider_address. */
  successByProvider: "spec_router_provider:smartrouter_requests_success_total:rate2m15s",
  /** Relays by spec, router, method. */
  requestsByMethod: "spec_router_method:smartrouter_requests_total:rate2m15s",
  /** Successful relays by spec, router, method. */
  successByMethod: "spec_router_method:smartrouter_requests_success_total:rate2m15s",
  /** Read relays by spec, router, method. */
  readByMethod: "spec_router_method:smartrouter_requests_read_total:rate2m15s",
  /** Upstream latency histogram buckets, by spec, router, endpoint_id, le. */
  endpointLatencyBucket: "spec_endpoint_le:rpc_endpoint_end_to_end_latency_milliseconds_bucket:rate2m15s",
  /** Relays served per upstream, by spec, router, endpoint_id. */
  endpointRelays: "spec_endpoint:rpc_endpoint_total_relays_serviced:rate2m15s",
  /** Relays errored per upstream, by spec, router, endpoint_id. */
  endpointErrored: "spec_endpoint:rpc_endpoint_total_errored:rate2m15s",
  /** Cache lookups, by spec, router, cache_tier. */
  cacheRequests: "spec_router_tier:smartrouter_cache_requests_total:rate2m15s",
  /** Cache lookups a cache answered, by spec, router, cache_tier. */
  cacheSuccess: "spec_router_tier:smartrouter_cache_success_total:rate2m15s",
  /** Consistency-enforced requests that failed, by spec, router. */
  consistencyFailed: "spec_router:smartrouter_consistency_failed_total:rate2m15s",
  /** Latest-block polls an upstream answered, by spec, router, endpoint_id. */
  endpointPollsOk: "spec_endpoint:rpc_endpoint_fetch_latest_success:rate2m15s",
  /** Latest-block polls an upstream failed, by spec, router, endpoint_id. */
  endpointPollsFailed: "spec_endpoint:rpc_endpoint_fetch_latest_fails:rate2m15s",
  /** Node error replies an upstream sent, by spec, router, endpoint_id, method. */
  nodeErrorsByMethod: "spec_endpoint_method:smartrouter_node_errors_total:rate2m15s",
  /** Clients' reads an upstream answered with a result, by spec, router, endpoint_id, method. */
  nodeResultsByMethod: "spec_endpoint_method:smartrouter_node_results_total:rate2m15s",
  /** Classified errors, by spec, router, error_name, error_category, source. */
  classifiedErrors: "spec_router_error:smartrouter_errors_total:rate2m15s",
  /** Retried requests that got a reply in the end, a count per minute, by spec, router, method. */
  retriesRecovered: "spec_router_method:smartrouter_retries_success_total:increase1m",
  /** Retried requests that ended in an error, a count per minute, by spec, router, method. */
  retriesFailed: "spec_router_method:smartrouter_retries_failed_total:increase1m",
});

const RECORDED_NAMES: ReadonlySet<string> = new Set(Object.values(RECORDED));

/**
 * The recorded series the api probes one by one. Each has its own freshness
 * and history reading, and a read of one needs that reading as well as the
 * requests series' that every recorded read needs: their rules evaluate in
 * other groups, and their history does not reach as far back.
 */
export const RECORDED_PROBED_APART: readonly PromQL[] = [
  RECORDED.cacheRequests,
  RECORDED.cacheSuccess,
  RECORDED.consistencyFailed,
  RECORDED.endpointPollsOk,
  RECORDED.endpointPollsFailed,
  RECORDED.nodeErrorsByMethod,
  RECORDED.nodeResultsByMethod,
  RECORDED.classifiedErrors,
  RECORDED.retriesRecovered,
  RECORDED.retriesFailed,
];
const PROBED_APART: ReadonlySet<string> = new Set(RECORDED_PROBED_APART);

/** True for a recorded series name — the scope rewriter treats these as router series. */
export function isRecordedMetric(name: string): boolean {
  return RECORDED_NAMES.has(name);
}

/**
 * The read policy. `from` is the narrowest window read from recorded series
 * (null: never). `available` says the newest recorded sample is fresh.
 * `historySeconds` says how far back the recorded series reach — a store
 * whose rules started an hour ago has an hour of them, and a 3-day read over
 * that would sum one hour and call it three days; so a window reads recorded
 * series only when the history covers it (twice, when the read also wants
 * the window before, for a delta). Null history means "not measured", which
 * reads as none.
 */
export interface RecordedReadsPolicy {
  from: MetricWindow | null;
  available: boolean;
  historySeconds: number | null;
}

/** One series probed apart: whether its newest sample is fresh, and how far back it reaches. */
export interface RecordedSeriesReading {
  available: boolean;
  historySeconds: number | null;
}

let policy: RecordedReadsPolicy = { from: null, available: false, historySeconds: null };
let readings: Readonly<Record<string, RecordedSeriesReading>> = {};

/**
 * Replace the policy. The api sets it at boot and on every freshness probe;
 * tests reset it. `series` holds the readings of `RECORDED_PROBED_APART`; a
 * name without one is read raw.
 */
export function setRecordedReads(next: {
  from: MetricWindow | null;
  available: boolean;
  historySeconds?: number | null;
  series?: Readonly<Record<string, RecordedSeriesReading>>;
}): void {
  policy = { from: next.from, available: next.available, historySeconds: next.historySeconds ?? null };
  readings = { ...(next.series ?? {}) };
}

/** The current policy, as last set. */
export function recordedReadsPolicy(): RecordedReadsPolicy {
  return { ...policy };
}

/** The readings of the series probed apart, as last set. */
export function recordedSeriesReadings(): Record<string, RecordedSeriesReading> {
  return { ...readings };
}

/**
 * Whether a builder should read the recorded series for this window.
 * `spans` is how many windows of history the read needs: 1 for the window
 * itself, 2 when it also reads the window before (`offset`). `names` are the
 * recorded series the read uses; one probed apart needs its own reading too.
 */
export function recordedReadsFor(window: MetricWindow, spans = 1, names: readonly string[] = []): boolean {
  return recordedReadsReach(window, WINDOWS[window].rangeSeconds * spans, names);
}

/**
 * Whether a read of this window that reaches `seconds` back from now may read
 * the recorded series: `recordedReadsFor` for a read whose reach is not a whole
 * number of windows - a series on a grid that ends up to a step before now,
 * whose first point sums the step before it.
 */
export function recordedReadsReach(window: MetricWindow, seconds: number, names: readonly string[] = []): boolean {
  if (policy.from === null || !policy.available) return false;
  if (WINDOWS[window].rangeSeconds < WINDOWS[policy.from].rangeSeconds) return false;
  if (policy.historySeconds === null || policy.historySeconds < seconds) return false;
  return names.every((name) => {
    if (!PROBED_APART.has(name)) return true;
    const reading = readings[name];
    return reading !== undefined && reading.available && reading.historySeconds !== null && reading.historySeconds >= seconds;
  });
}

/**
 * The narrowest window whose CHART series read the recorded series. A chart
 * point is `avg_over_time(rule[step])`: a two-minute rate sampled every
 * minute, averaged over the step, covers one minute more than the raw
 * `rate(x[step])` it replaces. On a 1–2 minute step that shift is a few
 * percent of a fast-moving line; from a 5-minute step up it is under 2.6 %
 * on a signal that swings 50 % every 90 minutes, and the raw read it
 * replaces is the one that costs seconds. Window totals, ratios and
 * quantiles are not affected: they sum the whole window.
 */
export const RECORDED_CHART_FLOOR: MetricWindow = "12h";

/** Whether a chart-series builder should read the recorded series for this window. */
export function recordedSeriesFor(window: MetricWindow | undefined, names: readonly string[] = []): boolean {
  if (!window || !recordedReadsFor(window, 1, names)) return false;
  return WINDOWS[window].rangeSeconds >= WINDOWS[RECORDED_CHART_FLOOR].rangeSeconds;
}

/** The windows a reader may ask for, narrowest first — for the reads-state report. */
export function recordedWindows(): { recorded: MetricWindow[]; raw: MetricWindow[] } {
  const all = Object.keys(WINDOWS) as MetricWindow[];
  return { recorded: all.filter((w) => recordedReadsFor(w)), raw: all.filter((w) => !recordedReadsFor(w)) };
}
