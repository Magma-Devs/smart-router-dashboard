/**
 * Deep-dive metrics behind the design's drill-in surfaces: ChainDetail series,
 * the upstream PMBody, the Errors-breakdown tab, CurrentlyUnavailable, and the
 * cross-validation / websocket Traffic panels. Same honesty contract as
 * MetricsService: absent families ⇒ nulls/empty + `emitted:false`, never
 * invented numbers. Optional families are probed with qPresence so panels
 * light up automatically the first time the router registers them.
 */
import {
  ENDPOINT_METRICS,
  OPTIONAL_METRICS,
  ERROR_INCIDENTS_RECORDED_ABOVE_SEC,
  detectErrorIncidents,
  downtimeAvoided,
  downtimeAvoidedRead,
  type DowntimeAvoidedReport,
  type ServedStretch,
  errorIncidentsRead,
  qErrorRepliesBySpecProvider,
  qFailedTriesBySpecProvider,
  qDisagreementsBySpecMethod,
  qOutvotedBySpecProvider,
  qFailedTriesBySpecProviderRecorded,
  qRecordedSamplesPerStep,
  RECORDED_INTERVAL_SECONDS,
  recordedReadsReach,
  type OutvotedProvider,
  type ErrorIncidentKind,
  type ErrorIncidentSeries,
  type ErrorIncidentsReport,
  ROUTER_METRICS,
  buildChainMetaByIndex,
  qAvailabilitySeriesExpr,
  qBackupShareExpr,
  qChainDown,
  qEndpointBlockLagSeriesExpr,
  qEndpointLatencyQuantile,
  qEndpointLatencySeriesExpr,
  qEndpointLatencyByEndpointSeriesExpr,
  qEndpointTipsSeriesExpr,
  qUpstreamFailedSeriesExpr,
  qUpstreamNodeErrorSeriesExpr,
  qUpstreamRpsByUpstreamSeriesExpr,
  qErrorCount,
  qErrorCountSeriesExpr,
  qErrorRateSeriesExpr,
  qClassifiedErrorsBy,
  type ClassifiedErrorsGroupBy,
  qErrorsBy,
  qErrorsByUpstream,
  qLatencySeriesExpr,
  qOptimizerScore,
  qPerUpstreamRpsExpr,
  qPerUpstreamFailedRpsExpr,
  qPerEndpointPollsSeriesExpr,
  upstreamCellState,
  qPresence,
  qRetriesByMethod,
  qRetryAvgExtraAttempts,
  qUpstreamErrorRate,
  qUpstreamRequestsTotal,
  qUpstreamAvailability,
  qUpstreamFailedCount,
  qRequestsByUpstream,
  qUpstreamReadVolumeSeriesExpr,
  qUpstreamVolumeSeriesExpr,
  qClientRequestsFromBirth,
  increaseFromBirth,
  qClientRpsSeriesExpr,
  qScoreExpr,
  rangeFor,
  selector,
  upstreamEndpointSelector,
  upstreamProviderSelector,
  SCORE_TYPES,
  type ChainSeries,
  type CrossValidationReport,
  type ErrorsReport,
  type MetricWindow,
  type RetriesReport,
  type UpstreamDetail,
  type UpstreamRef,
  type UpstreamPeers,
  type UpstreamTimeline,
  type UpstreamMix,
  type ChartGrid,
  type ScoreType,
  type TimePoint,
  type UnavailableChain,
  type WebSocketReport,
} from "@sr/shared";
import { WINDOWS, alignedBounds, bucketGrid, chartSampling, errorBuckets, stepSeconds } from "@sr/shared/constants";
import type { PrometheusClient, PromMatrixSample, PromVectorSample } from "./prometheus-client.js";
import type { ConfigurationService } from "./configuration.js";
import { health, toPoints } from "./metrics.js";
import { CACHED as CACHED_UPSTREAM, LABEL_TOKEN } from "./router-log.js";
import { RECORDED_OUTCOMES } from "./error-requests.js";
import { serviceNameClash, serviceNameMatcher } from "./stream-scope.js";

/**
 * How the error timeline reads raw what its recorded counts miss: one read per
 * run of stretches the ruler skipped minutes of, runs up to `PATCH_JOIN_SEC`
 * apart read as one (a store restart is often a few gaps in an afternoon),
 * and past `PATCH_READS` reads the whole read is raw.
 */
const PATCH_READS = 8;
const PATCH_JOIN_SEC = 6 * 3600;

export class MetricsDetailService {
  constructor(
    private readonly prom: PrometheusClient,
    private readonly configSvc?: ConfigurationService,
    /** The client without the router scope, for series that carry no router label: the recorded request outcomes are split by `service_name`. */
    private readonly unscoped: PrometheusClient = prom,
  ) {}

  /** Does this config router declare an upstream by that name? The metrics
   *  carry `provider_address` (the node name) and nothing about routers, so the
   *  mounted values file is the only place the question can be answered. */
  private declaredBy(routerId: string, upstream: string): boolean {
    const router = this.configSvc?.getRouters().find((r) => r.id === routerId);
    return router ? router.nodes.some((n) => n.name === upstream) : false;
  }

  /** The window at its own step, ending on a step boundary (`alignedBounds`). */
  private windowBounds(window: MetricWindow): { start: number; end: number; step: string } {
    const win = WINDOWS[window];
    return { ...alignedBounds(win.rangeSeconds, stepSeconds(window), Date.now() / 1000), step: win.step };
  }

  private async familyPresent(metricName: string): Promise<boolean> {
    const v = await this.prom.scalar(qPresence(metricName));
    return v !== null && v > 0;
  }

  /** The grid a window is sampled on at `stepSec`: the same start and end every series of one read shares, on that step's boundaries. */
  private grid(window: MetricWindow, stepSec: number): ChartGrid {
    return { ...alignedBounds(WINDOWS[window].rangeSeconds, stepSec, Date.now() / 1000), stepSec };
  }

  private async seriesOn(expr: string, grid: ChartGrid): Promise<TimePoint[]> {
    const matrix = await this.prom.queryRange(expr, grid.start, grid.end, `${grid.stepSec}s`);
    return toPoints(matrix[0]?.values);
  }

  /** One errors-over-time series: the whole bars from a range read, then the
   *  bar still filling from one instant read over the seconds it has run. */
  private async barsOf(exprFor: (step: string, single: boolean) => string, step: string, bars: ReturnType<typeof bucketGrid>): Promise<TimePoint[]> {
    const { grid, lastFull, partialSec } = bars;
    const [whole, filling] = await Promise.all([
      lastFull >= grid.start ? this.seriesOn(exprFor(step, false), { ...grid, end: lastFull }) : Promise.resolve([] as TimePoint[]),
      partialSec > 0 ? this.prom.scalar(exprFor(`${partialSec}s`, true)) : Promise.resolve(null),
    ]);
    return filling == null ? whole : [...whole, { t: grid.end, v: filling }];
  }

  private async series(expr: string, window: MetricWindow): Promise<TimePoint[]> {
    const { start, end, step } = this.windowBounds(window);
    const matrix = await this.prom.queryRange(expr, start, end, step);
    return toPoints(matrix[0]?.values);
  }

  /**
   * Every upstream of one chain side by side: p95 latency, requests per
   * second and the tip each reports, one series per upstream - what the
   * deep-dive's charts read an upstream against its peers with. Three range
   * queries, whatever the count.
   */
  async upstreamPeers(spec: string, window: MetricWindow): Promise<UpstreamPeers> {
    // ~300 points whatever the window, each averaging a 24th of it (see
    // chartSampling): dense, smooth lines rather than a few coarse steps.
    const { stepSec, step, lookback, rateWindow } = chartSampling(window);
    const grid = this.grid(window, stepSec);
    const range = (expr: string) => this.prom.queryRangeOrNull(expr, grid.start, grid.end, step);
    const reads = await Promise.all([
      range(qEndpointLatencyByEndpointSeriesExpr(0.95, spec, lookback, rateWindow, window)),
      range(qUpstreamRpsByUpstreamSeriesExpr(spec, lookback, rateWindow, step, window)),
      range(qEndpointTipsSeriesExpr(spec, step)),
    ]);
    const [latency = [], rps = [], tips = []] = reads.map((r) => r ?? []);
    const by = new Map<string, { latencyP95: TimePoint[]; rps: TimePoint[]; latestBlock: TimePoint[] }>();
    const entry = (u: string) => {
      const e = by.get(u) ?? { latencyP95: [], rps: [], latestBlock: [] };
      by.set(u, e);
      return e;
    };
    for (const s of latency) if (s.metric.endpoint_id) entry(s.metric.endpoint_id).latencyP95 = toPoints(s.values);
    for (const s of rps) if (s.metric.provider_address) entry(s.metric.provider_address).rps = toPoints(s.values);
    for (const s of tips) if (s.metric.endpoint_id) entry(s.metric.endpoint_id).latestBlock = toPoints(s.values);
    return {
      spec,
      available: reads.every((r) => r !== null),
      failed: (["latencyP95", "rps", "latestBlock"] as const).filter((_, i) => reads[i] === null),
      grid,
      upstreams: [...by].map(([upstream, v]) => ({ upstream, ...v })).sort((a, b) => a.upstream.localeCompare(b.upstream)),
    };
  }

  /**
   * The Errors tab's incidents (MAG-5263): failed tries and error replies per
   * chain and provider, two range reads at the window's step reaching at
   * least a day back for each series' usual level, batched by
   * `detectErrorIncidents`. Windows longer than a week read the failed tries
   * from the recorded series where those reach back far enough
   * (`failedTriesRecorded`), in the same counts per stretch; error replies
   * always read raw. A chain reads one chain's series; a config router
   * reads its chain and keeps the providers it declares, and a router the
   * config doesn't name declares none - no lines, as the other routes answer
   * it - without a read.
   */
  async errorIncidents(window: MetricWindow, spec?: string, routerId?: string): Promise<ErrorIncidentsReport> {
    const range = WINDOWS[window].rangeSeconds;
    const { stepSec, readSeconds } = errorIncidentsRead(range);
    const step = `${stepSec}s`;
    const nowSec = Date.now() / 1000;
    const end = Math.floor(nowSec / stepSec) * stepSec;
    const start = end - readSeconds;
    const router = routerId ? (this.configSvc?.getRouters() ?? []).find((r) => r.id === routerId) : undefined;
    if (routerId && !router) return { from: end - range, to: end, stepSec, lines: [], steady: [], outvoted: [], available: true, failed: [] };
    const chain = router?.spec ?? spec;
    const declared = router ? new Set(router.nodes.map((n) => n.name.toLowerCase())) : null;
    // Past a week, failed tries from the recorded series where their history
    // reaches the first point's stretch, the step before `start`.
    const recorded = range > ERROR_INCIDENTS_RECORDED_ABOVE_SEC && recordedReadsReach(window, Math.ceil(nowSec) - start + stepSec);
    const kinds: ErrorIncidentKind[] = ["failed", "reply", "disagreed"];
    // Disagreements name no provider: their second axis is the method. The
    // outvoted providers are one instant count over the window.
    const [outvotedRows, ...reads] = await Promise.all([
      this.prom.queryAtOrNull(qOutvotedBySpecProvider(`${range}s`, chain), end),
      recorded
        ? this.failedTriesRecorded(step, stepSec, start, end, chain)
        : this.prom.queryRangeOrNull(qFailedTriesBySpecProvider(step, chain), start, end, step),
      this.prom.queryRangeOrNull(qErrorRepliesBySpecProvider(step, chain), start, end, step),
      this.prom.queryRangeOrNull(qDisagreementsBySpecMethod(step, chain), start, end, step),
    ]);
    const series: ErrorIncidentSeries[] = [];
    reads.forEach((rows, i) => {
      const kind = kinds[i]!;
      for (const r of rows ?? []) {
        const s = r.metric.spec ?? "", provider = (kind === "disagreed" ? r.metric.method : r.metric.provider_address) ?? "";
        if (!s || !provider || provider.toLowerCase() === CACHED_UPSTREAM.toLowerCase()) continue;
        if (chain && s.toUpperCase() !== chain.toUpperCase()) continue;
        if (kind !== "disagreed" && declared && !declared.has(provider.toLowerCase())) continue;
        series.push({
          kind, spec: s, provider,
          points: (r.values ?? []).map(([t, v]) => [Number(t), Number(v)] as [number, number]).filter(([, v]) => Number.isFinite(v)),
        });
      }
    });
    const { lines, steady } = detectErrorIncidents(series, stepSec, start, end, end - range);
    const outvoted: OutvotedProvider[] = [];
    for (const r of outvotedRows ?? []) {
      const s = r.metric.spec ?? "", provider = r.metric.provider_address ?? "", count = Math.round(Number(r.value[1]));
      if (!s || !provider || !(count > 0)) continue;
      if (chain && s.toUpperCase() !== chain.toUpperCase()) continue;
      if (declared && !declared.has(provider.toLowerCase())) continue;
      outvoted.push({ spec: s, provider, count });
    }
    outvoted.sort((a, b) => b.count - a.count || a.provider.localeCompare(b.provider) || a.spec.localeCompare(b.spec));
    return {
      from: end - range, to: end, stepSec, lines, steady, outvoted,
      // The outvoted count is a side note: a refused read there empties it without failing the timeline.
      available: reads.every((r) => r !== null),
      failed: kinds.filter((_, i) => reads[i] === null),
    };
  }

  /**
   * Downtime avoided over the window (`downtimeAvoided` in `@sr/shared`): how
   * long a provider was failing while its chain kept answering. The failed
   * tries per chain and provider are the Errors timeline's read (the raw
   * counters at a 5-minute step, a minute up to 3 hours), batched into its
   * bursts; a window past a week is read in pieces of a week at most, one
   * after the other (`downtimeAvoidedRead`), so a short burst is never
   * counted as a 30-minute stretch;
   * what clients got on each chain in each stretch is the log store's
   * recorded request outcomes (`RECORDED_OUTCOMES`, two range reads summed
   * per chain, without the router scope: they carry `chain` and
   * `service_name`, not the router's label). A store without those - no
   * log ruler - or a router whose requests can't be told from another's on
   * its chain answers `strict: false`: the time a provider was failing, whatever its chain did. A
   * router the config doesn't name answers zeros without a read.
   */
  async downtimeAvoided(window: MetricWindow, spec?: string, routerId?: string): Promise<DowntimeAvoidedReport> {
    const range = WINDOWS[window].rangeSeconds;
    const nowSec = Date.now() / 1000;
    const stepOf = downtimeAvoidedRead(range, 0).stepSec;
    const end = Math.floor(nowSec / stepOf) * stepOf;
    const { stepSec, pieces } = downtimeAvoidedRead(range, end);
    const step = `${stepSec}s`;
    const from = end - range;
    const none = (available: boolean): DowntimeAvoidedReport =>
      ({ from, to: end, stepSec, seconds: 0, notAvoidedSeconds: 0, incidents: 0, chains: 0, strict: false, available });
    const routers = this.configSvc?.getRouters() ?? [];
    const router = routerId ? routers.find((r) => r.id === routerId) : undefined;
    if (routerId && !router) return none(true);
    const chain = router?.spec ?? spec;
    const declared = router ? new Set(router.nodes.map((n) => n.name.toLowerCase())) : null;
    // The request outcomes, per chain: a router is its `service_name`, unless another of the chain's ends in its id.
    const byRouter = router ? serviceNameMatcher(router.id) : null;
    const splittable = !router || (byRouter !== null && !serviceNameClash(router.id, routers.filter((r) => r.spec === router.spec && r.id !== router.id).map((r) => r.id)));
    const readable = splittable && (!chain || LABEL_TOKEN.test(chain));
    const matchers = [chain ? `chain="${chain.toLowerCase()}"` : null, byRouter].filter(Boolean).join(", ");
    const outcomes = (metric: string) => `sum by (chain) (sum_over_time(${metric}${matchers ? `{${matchers}}` : ""}[${step}]))`;

    let seconds = 0, notAvoidedSeconds = 0, incidents = 0, strict = true;
    const chains = new Set<string>();
    // One piece at a time: a month is five reads of a week's size, never five at once.
    for (const piece of pieces) {
      const [rows, requested, unserved] = await Promise.all([
        this.prom.queryRangeOrNull(qFailedTriesBySpecProvider(step, chain), piece.readFrom, piece.to, step),
        readable ? this.unscoped.queryRangeOrNull(outcomes(RECORDED_OUTCOMES.requests), piece.from, piece.to, step) : null,
        readable ? this.unscoped.queryRangeOrNull(outcomes(RECORDED_OUTCOMES.failures), piece.from, piece.to, step) : null,
      ]);
      if (rows === null) return none(false);
      const series: ErrorIncidentSeries[] = [];
      for (const r of rows) {
        const s = r.metric.spec ?? "", provider = r.metric.provider_address ?? "";
        if (!s || !provider || provider.toLowerCase() === CACHED_UPSTREAM.toLowerCase()) continue;
        if (chain && s.toUpperCase() !== chain.toUpperCase()) continue;
        if (declared && !declared.has(provider.toLowerCase())) continue;
        series.push({
          kind: "failed", spec: s, provider,
          points: (r.values ?? []).map(([t, v]) => [Number(t), Number(v)] as [number, number]).filter(([, v]) => Number.isFinite(v)),
        });
      }
      const { lines } = detectErrorIncidents(series, stepSec, piece.readFrom, piece.to, piece.from);
      // No recorded requests in the piece at all: a store without the ruler, not idle chains.
      let served: Map<string, Map<number, ServedStretch>> | null = null;
      if (requested && unserved && requested.length) {
        served = new Map();
        for (const r of requested) {
          const key = (r.metric.chain ?? "").toUpperCase();
          if (!key) continue;
          const at = served.get(key) ?? served.set(key, new Map()).get(key)!;
          for (const [t, v] of r.values ?? []) if (Number.isFinite(Number(v))) at.set(Number(t), { requests: Number(v), failed: 0 });
        }
        for (const r of unserved) {
          const at = served.get((r.metric.chain ?? "").toUpperCase());
          if (!at) continue;
          for (const [t, v] of r.values ?? []) {
            const cell = at.get(Number(t));
            if (cell && Number.isFinite(Number(v))) cell.failed = Number(v);
          }
        }
      }
      const got = downtimeAvoided({ lines, series, stepSec, windowFrom: piece.from, to: piece.to, served });
      seconds += got.seconds;
      notAvoidedSeconds += got.notAvoidedSeconds;
      // A burst across the seam of two pieces is counted in each: the count is of bursts per piece.
      incidents += got.incidents;
      got.chainNames.forEach((c) => chains.add(c));
      // One piece without the recorded outcomes and the whole count is the looser one.
      if (!got.strict) strict = false;
    }
    // Strict pieces count answered stretches only; mixed with loose ones the sum would be neither.
    if (!strict && pieces.length > 1) return this.downtimeLoose(pieces, step, stepSec, chain, declared, from, end);
    return { from, to: end, stepSec, seconds, notAvoidedSeconds, incidents, chains: chains.size, strict, available: true };
  }

  /** The looser count over every piece - the time a provider was failing - for a store that records no request outcomes for part of the window. */
  private async downtimeLoose(
    pieces: { readFrom: number; from: number; to: number }[], step: string, stepSec: number,
    chain: string | undefined, declared: Set<string> | null, from: number, end: number,
  ): Promise<DowntimeAvoidedReport> {
    let seconds = 0, incidents = 0;
    const chains = new Set<string>();
    for (const piece of pieces) {
      const rows = await this.prom.queryRangeOrNull(qFailedTriesBySpecProvider(step, chain), piece.readFrom, piece.to, step);
      if (rows === null) return { from, to: end, stepSec, seconds: 0, notAvoidedSeconds: 0, incidents: 0, chains: 0, strict: false, available: false };
      const series: ErrorIncidentSeries[] = [];
      for (const r of rows) {
        const s = r.metric.spec ?? "", provider = r.metric.provider_address ?? "";
        if (!s || !provider || provider.toLowerCase() === CACHED_UPSTREAM.toLowerCase()) continue;
        if (chain && s.toUpperCase() !== chain.toUpperCase()) continue;
        if (declared && !declared.has(provider.toLowerCase())) continue;
        series.push({ kind: "failed", spec: s, provider, points: (r.values ?? []).map(([t, v]) => [Number(t), Number(v)] as [number, number]).filter(([, v]) => Number.isFinite(v)) });
      }
      const { lines } = detectErrorIncidents(series, stepSec, piece.readFrom, piece.to, piece.from);
      const got = downtimeAvoided({ lines, series, stepSec, windowFrom: piece.from, to: piece.to, served: null });
      seconds += got.seconds;
      incidents += got.incidents;
      got.chainNames.forEach((c) => chains.add(c));
    }
    return { from, to: end, stepSec, seconds, notAvoidedSeconds: 0, incidents, chains: chains.size, strict: false, available: true };
  }

  /**
   * Failed tries per chain and provider in each stretch from the recorded
   * series, with the stretches the ruler skipped minutes of read raw: the
   * recorded series hold nothing for a minute the ruler didn't evaluate,
   * while the raw counters do (`qRecordedSamplesPerStep`). The newest
   * stretch is one of them for a minute or two after it closes, until the
   * ruler has written it. Null when a read was refused.
   */
  private async failedTriesRecorded(step: string, stepSec: number, start: number, end: number, chain?: string): Promise<PromMatrixSample[] | null> {
    const [rows, samples] = await Promise.all([
      this.prom.queryRangeOrNull(qFailedTriesBySpecProviderRecorded(step, chain), start, end, step),
      this.prom.queryRangeOrNull(qRecordedSamplesPerStep(step, chain), start, end, step),
    ]);
    if (!rows || !samples) return null;
    const whole = stepSec / RECORDED_INTERVAL_SECONDS;
    const seen = new Map((samples[0]?.values ?? []).map(([t, v]) => [Number(t), Number(v)]));
    const runs: [number, number][] = [];
    for (let t = start; t <= end; t += stepSec) {
      if ((seen.get(t) ?? 0) >= whole) continue;
      const last = runs[runs.length - 1];
      if (last && t - last[1] <= PATCH_JOIN_SEC) last[1] = t;
      else runs.push([t, t]);
    }
    if (!runs.length) return rows;
    const raw = qFailedTriesBySpecProvider(step, chain);
    if (runs.length > PATCH_READS) return this.prom.queryRangeOrNull(raw, start, end, step);
    const patches = await Promise.all(runs.map(([a, b]) => this.prom.queryRangeOrNull(raw, a, b, step)));
    if (patches.some((p) => p === null)) return null;
    const patched = (t: number) => runs.some(([a, b]) => t >= a && t <= b);
    const key = (r: PromMatrixSample) => `${r.metric.spec ?? ""}|${r.metric.provider_address ?? ""}`;
    const merged = new Map(rows.map((r) => [key(r), { metric: r.metric, values: r.values.filter(([t]) => !patched(Number(t))) }]));
    for (const r of patches.flatMap((p) => p ?? [])) {
      const kept = merged.get(key(r));
      if (kept) kept.values.push(...r.values);
      else merged.set(key(r), { metric: r.metric, values: [...r.values] });
    }
    return [...merged.values()];
  }

  /** ChainDetail metric-switcher bundle (fetched on row expand only). */
  async chainSeries(spec: string, window: MetricWindow): Promise<ChainSeries> {
    const { step } = this.windowBounds(window);

    // Backup share only exists when the config marks backups (helm format).
    const backupNames = (this.configSvc?.getRouters() ?? [])
      .filter((r) => r.spec === spec)
      .flatMap((r) => r.nodes.filter((n) => n.isBackup).map((n) => n.name));

    const [availability, p95Ms, errorRate, rps, qosProbe, backupProbe] = await Promise.all([
      this.series(qAvailabilitySeriesExpr(step, spec, window), window),
      this.series(qLatencySeriesExpr(0.95, step, spec, window), window),
      this.series(qErrorRateSeriesExpr(step, spec, window), window),
      // CLIENT-scoped, matching the hero "Requests served" card. The relay-scoped counter (qRpsSeriesExpr) counts health probes
      // and one increment per cross-validation participant, so this chart used
      // to show a permanent non-zero floor on an idle chain (MAG-2737).
      this.series(qClientRpsSeriesExpr(step, spec, window), window),
      this.series(qOptimizerScore("composite", spec), window),
      backupNames.length
        ? this.series(qBackupShareExpr(spec, backupNames, step, window), window)
        : Promise.resolve(null),
    ]);

    // Optimizer score may be absent (older builds) — fall back to the
    // endpoint-scope composite; both empty ⇒ null (honest "no QoS data").
    let qos: TimePoint[] | null = qosProbe.some((p) => p.v !== null) ? qosProbe : null;
    if (!qos) {
      const endpointScore = await this.series(qScoreExpr("composite", spec), window);
      qos = endpointScore.some((p) => p.v !== null) ? endpointScore : null;
    }

    // A backup selector that matched nothing is "no data", NOT "0% backup".
    // Collapsing the empty matrix to null here keeps the two cases distinct for
    // the UI — same treatment `qos` above already gets.
    const backupShare =
      backupProbe && backupProbe.some((p) => p.v !== null) ? backupProbe : null;

    return { spec, availability, p95Ms, errorRate, rps, qos, backupShare };
  }

  /**
   * Every upstream of one chain over the window, a cell per stretch of the
   * clock (`bucketGrid`, the errors-over-time bars' grid): its tries, failed
   * tries and share of the chain's tries, its latest-block polls, and the
   * state those read as (`upstreamCellState`). Stretches, not points: on a
   * quiet chain one failed try in a 15-second point is a 50% availability.
   * Four range reads grouped by upstream, whatever the count; the stretch
   * still filling is one more read of each at now. There is no health-over-time series per
   * upstream, so this is the honest one: what the router sent it and what
   * came back, plus the chain tracker's polls for an upstream that took
   * nothing. `smartrouter_csm_provider_blocked` is not read - it says only
   * whether the router took the provider out, not whether a url answers.
   *
   * Rows are the config's nodes on this chain (one router's with `routerId`,
   * since the series can't say which router sent a try), matched to the
   * series case-insensitively as `qBackupShareExpr` matches them, plus, with
   * no `routerId`, any upstream the metrics name that the config doesn't.
   * The relay cache (`Cached`) is no upstream: it counts in the chain's tries
   * and gets no row.
   */
  async upstreamTimeline(spec: string, window: MetricWindow, routerId?: string): Promise<UpstreamTimeline> {
    const asOf = Math.floor(Date.now() / 1000);
    const { grid, lastFull, partialSec } = bucketGrid(window, asOf);
    const { start, end } = grid;
    const step = errorBuckets(window).step;
    // The whole bars from a range read, then the bar still filling from one read at now over the
    // seconds it has run, laid at its end - as `barsOf` reads the errors-over-time bars.
    const range = async (exprFor: (step: string) => string): Promise<PromMatrixSample[] | null> => {
      const [whole, filling] = await Promise.all([
        lastFull >= start ? this.prom.queryRangeOrNull(exprFor(step), start, lastFull, step) : Promise.resolve([] as PromMatrixSample[]),
        partialSec > 0 ? this.prom.queryRangeOrNull(exprFor(`${partialSec}s`), asOf, asOf, step) : Promise.resolve([] as PromMatrixSample[]),
      ]);
      if (whole === null || filling === null) return null;
      const out = new Map<string, PromMatrixSample>();
      const key = (m: Record<string, string>) => JSON.stringify(m);
      for (const s of whole) out.set(key(s.metric), { metric: s.metric, values: [...s.values] });
      for (const s of filling) {
        const e = out.get(key(s.metric)) ?? { metric: s.metric, values: [] };
        for (const [, v] of s.values) e.values.push([end, v]);
        out.set(key(s.metric), e);
      }
      return [...out.values()];
    };
    const reads = await Promise.all([
      range((st) => qPerUpstreamRpsExpr(st, spec, window)),
      range((st) => qPerUpstreamFailedRpsExpr(st, spec, window)),
      range((st) => qPerEndpointPollsSeriesExpr("ok", spec, st)),
      range((st) => qPerEndpointPollsSeriesExpr("failed", spec, st)),
    ]);
    const kinds = ["rps", "failedRps", "pollsOk", "pollsFailed"] as const;

    // What clients got, per stretch: requests and the ones the router couldn't serve - the counts the
    // fleet Loki's ruler records once a minute (RECORDED_OUTCOMES, the Failed requests card's). A router
    // is its `service_name` (<tenant>-<id lower-cased>, the id matched as its end), unless another router
    // id of the chain ends in its: then it can't be split, and nothing is said rather than the chain's figure.
    const router = routerId ? (this.configSvc?.getRouters() ?? []).find((r) => r.id === routerId) : undefined;
    const siblings = (this.configSvc?.getRouters() ?? []).filter((r) => r.spec === spec && r.id !== routerId).map((r) => r.id);
    const byRouter = router ? serviceNameMatcher(router.id) : null;
    const splittable = !router || (byRouter !== null && !serviceNameClash(router.id, siblings));
    const outcomeSel = `{chain="${spec.toLowerCase()}"${byRouter ? `, ${byRouter}` : ""}}`;
    const [requested, unserved] = LABEL_TOKEN.test(spec) && splittable
      ? await Promise.all([RECORDED_OUTCOMES.requests, RECORDED_OUTCOMES.failures].map((m) => range((st) => `sum(sum_over_time(${m}${outcomeSel}[${st}]))`)))
      : [null, null];
    const byTime = (m: typeof requested) => new Map(toPoints(m?.[0]?.values).map((p) => [p.t, p.v]));
    const reqAt = byTime(requested);
    const failAt = byTime(unserved);
    // No recorded requests in the window at all: a store without the ruler, not an idle chain.
    const served = requested && unserved && requested.length
      ? Array.from({ length: Math.floor((end - start) / grid.stepSec) + 1 }, (_, k) => {
        const t = start + k * grid.stepSec;
        const requests = reqAt.get(t) ?? null;
        const failed = requests === null ? null : Math.min(requests, Math.round(failAt.get(t) ?? 0));
        return { t, requests: requests === null ? null : Math.round(requests), failed };
      })
      : null;

    // name (lower-cased) → t → value, per read.
    const byName = reads.map((matrix, i) => {
      const label = i < 2 ? "provider_address" : "endpoint_id";
      const out = new Map<string, Map<number, number | null>>();
      for (const s of matrix ?? []) {
        const name = s.metric[label];
        if (!name) continue;
        const key = name.toLowerCase();
        const at = out.get(key) ?? new Map<number, number | null>();
        for (const p of toPoints(s.values)) at.set(p.t, p.v);
        out.set(key, at);
      }
      return out;
    });
    const seriesName = new Map<string, string>();
    reads.forEach((matrix, i) => {
      for (const s of matrix ?? []) {
        const name = s.metric[i < 2 ? "provider_address" : "endpoint_id"];
        if (name && !seriesName.has(name.toLowerCase())) seriesName.set(name.toLowerCase(), name);
      }
    });

    // The chain's tries at each point, the relay cache's included: the
    // denominator `qBackupShareExpr` divides by.
    const chainTries = new Map<number, number>();
    for (const at of byName[0]!.values())
      for (const [t, v] of at) if (v !== null) chainTries.set(t, (chainTries.get(t) ?? 0) + v);

    const all = this.configSvc?.getRouters() ?? [];
    const isHelm = all.some((rt) => rt.localPort === null && rt.nodes.length > 0);
    const declared = new Map<string, { name: string; backup: boolean }>();
    for (const router of all) {
      if (router.spec !== spec || (routerId && router.id !== routerId)) continue;
      for (const node of router.nodes) {
        const key = node.name.toLowerCase();
        const seen = declared.get(key);
        // A node one router marks primary is a primary.
        declared.set(key, { name: seen?.name ?? node.name, backup: (seen?.backup ?? true) && node.isBackup });
      }
    }
    const keys = new Set(declared.keys());
    if (!routerId) for (const key of seriesName.keys()) if (key !== CACHED_UPSTREAM.toLowerCase()) keys.add(key);

    const at = (i: number, key: string, t: number): number | null => byName[i]!.get(key)?.get(t) ?? null;
    const points = Math.floor((end - start) / grid.stepSec) + 1;
    const rank = { primary: 0, backup: 1 } as const;
    const upstreams = [...keys]
      .map((key) => {
        const cfg = declared.get(key);
        const role: "primary" | "backup" | null = cfg && isHelm ? (cfg.backup ? "backup" : "primary") : null;
        const cells = Array.from({ length: points }, (_, k) => {
          const t = start + k * grid.stepSec;
          const [rps, failedRps, pollsOk, pollsFailed] = kinds.map((_, i) => at(i, key, t)) as [number | null, number | null, number | null, number | null];
          const total = chainTries.get(t);
          const share = rps !== null && total !== undefined && total > 0 ? Math.min(1, rps / total) : null;
          return { t, state: upstreamCellState({ rps, failedRps, pollsOk, pollsFailed }), rps, failedRps, share, pollsOk, pollsFailed };
        });
        return { upstream: cfg?.name ?? seriesName.get(key) ?? key, role, inConfig: !!cfg, cells };
      })
      .sort((a, b) =>
        (a.role ? rank[a.role] : 2) - (b.role ? rank[b.role] : 2) ||
        Number(b.inConfig) - Number(a.inConfig) ||
        a.upstream.localeCompare(b.upstream));

    return {
      spec,
      available: reads.every((r) => r !== null),
      failed: kinds.filter((_, i) => reads[i] === null),
      grid,
      asOf,
      served,
      upstreams,
    };
  }

  /**
   * Which upstream took one chain's traffic: requests per second per upstream,
   * the relay cache's included, biggest first. One range read - the
   * per-upstream read (`qPerUpstreamRpsExpr`, recorded series on long windows)
   * scoped to the chain. Its own route rather than part of the chain-series
   * bundle: the card shows whenever a chain is picked, and the bundle's other
   * reads are only wanted once a row is expanded.
   */
  async upstreamMix(spec: string, window: MetricWindow): Promise<UpstreamMix> {
    const { start, end, step } = this.windowBounds(window);
    const matrix = await this.prom.queryRange(qPerUpstreamRpsExpr(step, spec, window), start, end, step);
    const volume = (points: TimePoint[]) => points.reduce((a, p) => a + (p.v ?? 0), 0);
    const upstreams = matrix
      .filter((m) => m.metric.provider_address)
      .map((m) => ({ upstream: m.metric.provider_address!, points: toPoints(m.values) }))
      .sort((a, b) => volume(b.points) - volume(a.points));
    return { spec, upstreams };
  }

  /**
   * PMBody payload for ONE upstream on ONE chain. The chain is part of the
   * address, not a filter: vendors reuse a node name on every chain they
   * serve, and a name-only read summed all of them — Solana's deep-dive showed
   * Base's errors because Base happened to be the first series back.
   */
  async upstreamDetail(ref: UpstreamRef, window: MetricWindow): Promise<UpstreamDetail> {
    const { endpointId, spec } = ref;
    const { step } = this.windowBounds(window);
    const r = rangeFor(window);
    const epSel = upstreamEndpointSelector(ref);
    const provSel = upstreamProviderSelector(ref);

    // One blocked gauge per api interface; blocked on any of them is the upstream's health.
    const healthVal = await this.prom.scalar(`1 - max(${ROUTER_METRICS.csmProviderBlocked}${provSel})`);

    const [
      requests,
      rpsNow,
      availability,
      errorRate,
      p50,
      p95,
      p99,
      inFlight,
      scoreRows,
      blockLagNow,
    ] = await Promise.all([
      this.prom.scalar(qUpstreamRequestsTotal(ref, window)),
      this.prom.scalar(`sum(rate(${ROUTER_METRICS.requestsTotal}${provSel}[5m]))`),
      this.prom.scalar(qUpstreamAvailability(ref, window)),
      this.prom.scalar(qUpstreamErrorRate(ref, window)),
      this.prom.scalar(qEndpointLatencyQuantile(0.5, ref, window)),
      this.prom.scalar(qEndpointLatencyQuantile(0.95, ref, window)),
      this.prom.scalar(qEndpointLatencyQuantile(0.99, ref, window)),
      this.prom.scalar(`sum(${ENDPOINT_METRICS.requestsInFlight}${epSel})`),
      this.prom.query(`${ENDPOINT_METRICS.selectionScore}${epSel}`),
      this.prom.scalar(qEndpointBlockLagSeriesExpr(ref)),
    ]);

    const scores: Partial<Record<ScoreType, number>> = {};
    for (const s of scoreRows) {
      const type = s.metric.score_type as ScoreType | undefined;
      if (type) scores[type] = Number(s.value[1]);
    }

    // Bars on the clock (bucketGrid): the whole ones, then the one filling.
    const asOf = Math.floor(Date.now() / 1000);
    const bars = bucketGrid(window, asOf);
    const errStep = errorBuckets(window).step;
    const [latP50, latP95, latP99, volTotal, volRead, blockLagSeries, failedSeries] = await Promise.all([
      this.series(qEndpointLatencySeriesExpr(0.5, ref, step, window), window),
      this.series(qEndpointLatencySeriesExpr(0.95, ref, step, window), window),
      this.series(qEndpointLatencySeriesExpr(0.99, ref, step, window), window),
      this.series(qUpstreamVolumeSeriesExpr(ref, step, window), window),
      this.series(qUpstreamReadVolumeSeriesExpr(ref, step), window),
      this.series(qEndpointBlockLagSeriesExpr(ref), window),
      this.barsOf((range, single) => qUpstreamFailedSeriesExpr(ref, range, window, single), errStep, bars),
    ]);

    const scoreSeries: Partial<Record<ScoreType, TimePoint[]>> = {};
    await Promise.all(
      SCORE_TYPES.map(async (type) => {
        if (scores[type] === undefined) return; // only chart emitted score types
        scoreSeries[type] = await this.series(
          qScoreExpr(type, spec, endpointId),
          window,
        );
      }),
    );

    const [nodeErrs, protoErrs] = await Promise.all([
      this.familyPresent(OPTIONAL_METRICS.nodeErrorsTotal),
      this.familyPresent(OPTIONAL_METRICS.protocolErrorsTotal),
    ]);
    const nodeSeries = nodeErrs ? await this.barsOf((range, single) => qUpstreamNodeErrorSeriesExpr(ref, range, single), errStep, bars) : null;

    const availOver = (w: MetricWindow) => this.prom.scalar(qUpstreamAvailability(ref, w));

    const [
      last1h,
      last24h,
      last7d,
      transportErrors,
      nodeErrorCount,
      protoErrorCount,
      nodeByMethodRows,
      cvAgree,
      cvDisagree,
    ] = await Promise.all([
      availOver("1h"),
      availOver("1d"),
      availOver("7d"),
      this.prom.scalar(qUpstreamFailedCount(ref, window)),
      nodeErrs
        ? this.prom.scalar(
            `round(sum(increase(${OPTIONAL_METRICS.nodeErrorsTotal}${provSel}[${r}])))`,
          )
        : Promise.resolve(0),
      protoErrs
        ? this.prom.scalar(
            `round(sum${increaseFromBirth(`${OPTIONAL_METRICS.protocolErrorsTotal}${provSel}`, r)})`,
          )
        : Promise.resolve(0),
      nodeErrs
        ? this.prom.query(
            `round(sum by (method) (increase(${OPTIONAL_METRICS.nodeErrorsTotal}${provSel}[${r}])))`,
          )
        : Promise.resolve([] as Awaited<ReturnType<PrometheusClient["query"]>>),
      this.prom.scalar(
        `round(sum(increase(${OPTIONAL_METRICS.crossValidationAgreementsTotal}${provSel}[${r}])))`,
      ),
      this.prom.scalar(
        `round(sum(increase(${OPTIONAL_METRICS.crossValidationDisagreementsTotal}${provSel}[${r}])))`,
      ),
    ]);

    const nodeErrorsByMethod = nodeByMethodRows
      .map((s) => ({ method: s.metric.method ?? "unknown", count: Number(s.value[1]) || 0 }))
      .filter((x) => x.count > 0)
      .sort((a, b) => b.count - a.count)
      .slice(0, 8);
    const agree = cvAgree ?? 0;
    const disagree = cvDisagree ?? 0;
    // A protocol error is a failed attempt too: the router books it in
    // requests_failed_total, so it is already inside total − success. Take it
    // out of transport so the three classes stay disjoint and add up to the
    // upstream's errors (MAG-3847). With the family absent this is a no-op.
    // Protocol is counted from birth: the router creates a series on its first
    // error, so plain increase() would drop the first error of every burst on
    // a fresh series and leave it in transport.
    const protocol = protoErrorCount ?? 0;
    const transport = Math.max(0, (transportErrors ?? 0) - protocol);

    return {
      endpointId,
      spec,
      health: health(healthVal),
      availability,
      requests: Math.round(requests ?? 0),
      rpsNow,
      p50Ms: p50,
      p95Ms: p95,
      p99Ms: p99,
      errorRate,
      blockLag: blockLagNow,
      inFlight: inFlight ?? 0,
      scores,
      scoreSeries,
      latencySeries: { p50: latP50, p95: latP95, p99: latP99 },
      volume: { total: volTotal, read: volRead, write: null, batch: null },
      blockLagSeries,
      errorsOverTime: { grid: bars.grid, failed: failedSeries, node: nodeSeries, asOf },
      availabilityWindows: { last1h, last24h, last7d },
      errorSplit: {
        node: nodeErrorCount ?? 0,
        protocol,
        transport,
      },
      nodeErrorsByMethod,
      crossValidation: {
        agreements: agree,
        disagreements: disagree,
        disagreementRate: agree + disagree > 0 ? disagree / (agree + disagree) : null,
      },
      // The classified errors_total carries codes but NO provider label, so a
      // per-UPSTREAM by-code catalog still can't be built honestly;
      // nodeErrorsByMethod above is the per-upstream breakdown.
      errorsByCode: [],
      recentErrors: [],
      emitted: { errorsByCode: nodeErrs || protoErrs, recentErrors: false },
    };
  }

  /** Errors-breakdown tab. Derived math is real; labelled pivots wait for
   *  their counter families. */
  /**
   * @param routerId Keep only the hotspots whose upstream the named CONFIG
   *   router declares. Hotspots are (chain × upstream) pairs, and the config
   *   says which router declares an upstream — so unlike the pivots below them,
   *   they CAN be attributed. The pivots stay deployment-wide: they aggregate by
   *   chain / method / error code, and no series says which router served a
   *   request. Callers narrow those by chain instead (a config router serves
   *   one chain, so selecting it implies its spec).
   */
  async errors(window: MetricWindow, spec?: string, routerId?: string): Promise<ErrorsReport> {
    const { start, end, step } = this.windowBounds(window);

    const [total, trendMatrix, byChainRows, byMethodRows, byPairRows, families] =
      await Promise.all([
        this.prom.scalar(qErrorCount(spec, window)),
        this.prom.queryRange(qErrorCountSeriesExpr(step, spec, window), start, end, step),
        this.prom.query(qErrorsBy("spec", window, spec)),
        this.prom.query(qErrorsBy("method", window, spec)),
        // Hotspots need BOTH labels on one vector.
        this.prom.query(qErrorsByUpstream(window, spec)),
        Promise.all([
          this.familyPresent(OPTIONAL_METRICS.requestsFailedTotal),
          this.familyPresent(OPTIONAL_METRICS.nodeErrorsTotal),
          this.familyPresent(OPTIONAL_METRICS.protocolErrorsTotal),
        ]),
      ]);

    const requestsByPair = await this.prom.query(qRequestsByUpstream(window, spec));

    // Real error-class breakdown. `transport` = derived relay failures
    // (total − success; node errors count as transport SUCCESS — verified
    // empirically: a -32601 reply increments requests_success_total), less the
    // protocol errors, which are failed attempts too (MAG-3847). node /
    // protocol come from the labelled counters; absent family ⇒ zero events.
    // Protocol reads from birth, as the upstream split does (see there).
    const [nodePresent, protoPresent] = [families[1], families[2]];
    const sel = selector({ spec });
    const rr = rangeFor(window);

    // Classified errors — smartrouter_errors_total carries {chain_id (NOT
    // spec), error_category ∈ internal|external, error_name, retryable,
    // apiInterface, source}. When present it powers the code / category /
    // retryability pivots the design asked for, over the clients' own
    // attempts (qClassifiedErrorsBy).
    const classifiedPresent = await this.familyPresent(
      OPTIONAL_METRICS.errorsClassifiedTotal,
    );
    const clQ = (by: ClassifiedErrorsGroupBy) => this.prom.query(qClassifiedErrorsBy(by, window, spec));
    const [byName, byCategory, byRetryable] = classifiedPresent
      ? await Promise.all([clQ("error_name"), clQ("error_category"), clQ("retryable")])
      : [[], [], []];
    const classifiedRows = (
      rows: Awaited<ReturnType<PrometheusClient["query"]>>,
      label: string,
      pretty: (v: string) => string,
    ) => {
      const parsed = rows
        .map((s) => ({ key: s.metric[label] ?? "", errors: Number(s.value[1]) || 0 }))
        .filter((r) => r.key && r.errors > 0);
      const sum = parsed.reduce((a, r) => a + r.errors, 0);
      return parsed
        .map((r) => ({ key: r.key, label: pretty(r.key), errors: r.errors, share: sum > 0 ? r.errors / sum : null }))
        .sort((a, b) => b.errors - a.errors);
    };
    const codePivot = classifiedRows(byName, "error_name", (v) => v);
    const categoryClassified = classifiedRows(byCategory, "error_category", (v) =>
      v === "internal" ? "Internal (router / transport)" : v === "external" ? "External (upstream)" : v,
    );
    const retryabilityPivot = classifiedRows(byRetryable, "retryable", (v) =>
      v === "true" ? "Retryable" : "Non-retryable",
    );
    const [nodeTotal, protoTotal, nodeByPairMethod] = await Promise.all([
      nodePresent
        ? this.prom.scalar(
            `round(sum(increase(${OPTIONAL_METRICS.nodeErrorsTotal}${sel}[${rr}])))`,
          )
        : Promise.resolve(0),
      protoPresent
        ? this.prom.scalar(
            `round(sum${increaseFromBirth(`${OPTIONAL_METRICS.protocolErrorsTotal}${sel}`, rr)})`,
          )
        : Promise.resolve(0),
      nodePresent
        ? this.prom.query(
            `round(sum by (spec, provider_address, method) (increase(${OPTIONAL_METRICS.nodeErrorsTotal}${sel}[${rr}])))`,
          )
        : Promise.resolve([] as Awaited<ReturnType<PrometheusClient["query"]>>),
    ]);
    const nodeMethodsByPair = new Map<string, { method: string; count: number }[]>();
    for (const s of nodeByPairMethod) {
      const key = `${s.metric.spec ?? ""}|${s.metric.provider_address ?? ""}`;
      const count = Number(s.value[1]) || 0;
      if (count <= 0) continue;
      const list = nodeMethodsByPair.get(key) ?? [];
      list.push({ method: s.metric.method ?? "unknown", count });
      nodeMethodsByPair.set(key, list);
    }
    for (const list of nodeMethodsByPair.values()) list.sort((a, b) => b.count - a.count);
    const reqByPair = new Map(
      requestsByPair.map((s) => [
        `${s.metric.spec ?? ""}|${s.metric.provider_address ?? ""}`,
        Number(s.value[1]) || 0,
      ]),
    );

    const totalErrors = total ?? 0;
    const pivotRows = (
      rows: { metric: Record<string, string | undefined>; value: [number, string] }[],
      label: "spec" | "method",
    ) =>
      rows
        .map((s) => {
          const key = s.metric[label] ?? "";
          const errors = Number(s.value[1]) || 0;
          return {
            key,
            label: label === "spec" ? buildChainMetaByIndex(key).name : key,
            errors,
            share: totalErrors > 0 ? errors / totalErrors : null,
          };
        })
        .filter((p) => p.key && p.errors > 0)
        .sort((a, b) => b.errors - a.errors);

    // Hotspots: (chain × upstream) pairs with errors, worst first; sparkline
    // trends only for the top rows (bounded fan-out).
    const hotspotRows = byPairRows
      .map((s) => {
        const pairSpec = s.metric.spec ?? "";
        const upstream = s.metric.provider_address ?? "";
        const errors = Number(s.value[1]) || 0;
        const requests = reqByPair.get(`${pairSpec}|${upstream}`) ?? 0;
        const meta = buildChainMetaByIndex(pairSpec);
        return {
          spec: pairSpec,
          name: meta.name,
          color: meta.color,
          upstream,
          errors,
          requests,
          errorRate: requests > 0 ? errors / requests : null,
          trend: [] as TimePoint[],
          nodeMethods: (nodeMethodsByPair.get(`${pairSpec}|${upstream}`) ?? []).slice(0, 5),
          // Every node error on the pair, not just the top-5 methods shown.
          nodeErrors: (nodeMethodsByPair.get(`${pairSpec}|${upstream}`) ?? []).reduce(
            (sum, m) => sum + m.count,
            0,
          ),
        };
      })
      .filter((h) => h.spec && h.upstream && (h.errors > 0 || h.nodeMethods.length > 0))
      .filter((h) => routerId === undefined || this.declaredBy(routerId, h.upstream))
      // Pairs that FAILED first, worst first; then the node-error-only pairs,
      // which are here for a different reason and shouldn't outrank a failure.
      .sort((a, b) => b.errors - a.errors || b.nodeErrors - a.nodeErrors);

    await Promise.all(
      hotspotRows.slice(0, 5).map(async (h) => {
        // The points add up to the pair's errors (countRangeSec), so the trend reconciles with the total.
        h.trend = await this.series(qUpstreamFailedSeriesExpr({ spec: h.spec, endpointId: h.upstream }, step, window), window);
      }),
    );

    // Error classes: transport failures (derived), node errors (upstream
    // answered with a JSON-RPC error), protocol errors. All whole numbers, and
    // disjoint: a protocol error is also a failed attempt, so it comes out of
    // the derived transport count rather than being counted twice (MAG-3847).
    const protocolErrors = protoTotal ?? 0;
    const classCounts = [
      { key: "node-error", label: "Node errors (upstream JSON-RPC)", errors: nodeTotal ?? 0 },
      { key: "protocol-error", label: "Protocol errors", errors: protocolErrors },
      {
        key: "transport",
        label: "Transport / routing failures",
        errors: Math.max(0, totalErrors - protocolErrors),
      },
    ].filter((c) => c.errors > 0);
    const classSum = classCounts.reduce((s, c) => s + c.errors, 0);

    return {
      total: totalErrors,
      trend: toPoints(trendMatrix[0]?.values),
      hotspots: hotspotRows,
      pivots: {
        chain: pivotRows(byChainRows, "spec"),
        method: pivotRows(byMethodRows, "method"),
        // Design semantics: WHO caused it (internal vs external), from the
        // classified counter; the node/protocol/transport class split is the
        // honest fallback until that family fires.
        category: categoryClassified.length
          ? categoryClassified
          : classCounts.map((c) => ({
              key: c.key,
              label: c.label,
              errors: c.errors,
              share: classSum > 0 ? c.errors / classSum : null,
            })),
        // Real per-code catalog from smartrouter_errors_total{error_name}.
        code: codePivot,
        retryability: retryabilityPivot,
      },
      families: {
        requestsFailedTotal: families[0],
        nodeErrorsTotal: families[1],
        protocolErrorsTotal: families[2],
      },
    };
  }

  /**
   * Retry-breakdown tab's count cards, from the router's retry counters. The
   * table of retried requests comes from the router's logs instead
   * (`RetryLogService`): the counters carry only {spec, apiInterface, method}.
   */
  async retries(window: MetricWindow, spec?: string): Promise<RetriesReport> {
    const emitted = await this.familyPresent(OPTIONAL_METRICS.retriesTotal);
    if (!emitted) {
      return { emitted, retried: null, recovered: null, failed: null, recoveryRate: null, retryRate: null, avgExtraAttempts: null };
    }
    const [recoveredRows, failedRows, avgExtraAttempts, served] = await Promise.all([
      this.prom.query(qRetriesByMethod("recovered", window, spec)),
      this.prom.query(qRetriesByMethod("failed", window, spec)),
      this.prom.scalar(qRetryAvgExtraAttempts(window, spec)),
      this.prom.scalar(qClientRequestsFromBirth(window, spec)),
    ]);
    // Summed from the per-(chain × method) rows, each already rounded, so the
    // three cards add up on screen.
    const total = (rows: PromVectorSample[]) => rows.reduce((s, r) => s + (Number(r.value[1]) || 0), 0);
    const recovered = total(recoveredRows);
    const failed = total(failedRows);
    const retried = recovered + failed;
    // The latency histogram counts only the requests that got a reply, so
    // the ones that failed after their retries are added to reach every request.
    const requests = served != null ? served + failed : null;
    return {
      emitted,
      retried,
      recovered,
      failed,
      recoveryRate: retried ? recovered / retried : null,
      retryRate: requests ? retried / requests : null,
      avgExtraAttempts,
    };
  }

  /** Chains whose every backing endpoint reports down. */
  async unavailable(): Promise<UnavailableChain[]> {
    const rows = await this.prom.query(qChainDown());
    return rows
      .filter((s) => Number(s.value[1]) === 1)
      .map((s) => {
        const spec = s.metric.spec ?? "";
        const meta = buildChainMetaByIndex(spec);
        return {
          spec,
          name: meta.name,
          color: meta.color,
          // "down since" needs a subquery; null is the honest first pass.
          sinceSeconds: null,
        };
      })
      .filter((c) => c.spec);
  }

  /**
   * Cross-validation panel — built on the families the router ACTUALLY
   * registers (`…cross_validation_requests_total` etc.; there is no bare
   * `…cross_validation_total`, which is why this panel used to stay dark
   * forever). consistency_* is real and reported alongside.
   */
  async crossValidation(window: MetricWindow): Promise<CrossValidationReport> {
    const r = rangeFor(window);
    const [emitted, consistencyFailedPresent] = await Promise.all([
      this.familyPresent(OPTIONAL_METRICS.crossValidationRequestsTotal),
      this.familyPresent(OPTIONAL_METRICS.consistencyFailedTotal),
    ]);

    // total = checks run; caught = checks that FAILED (an absent
    // consistency_failed_total family means zero failures since boot).
    // consistency_success_total counts checks that PASSED — never "caught".
    const [consTotal, consCaught] = await Promise.all([
      this.prom.scalar(`round(sum(increase(${ROUTER_METRICS.consistencyTotal}[${r}])))`),
      consistencyFailedPresent
        ? this.prom.scalar(
            `round(sum(increase(${OPTIONAL_METRICS.consistencyFailedTotal}[${r}])))`,
          )
        : Promise.resolve(0),
    ]);
    const consistency = { total: consTotal ?? 0, caught: consCaught ?? 0 };

    if (!emitted) {
      return {
        emitted: false,
        rounds: null,
        consensusRate: null,
        disagreements: null,
        failuresByReason: [],
        byChain: [],
        consistency,
      };
    }

    const [rounds, ok, reasonRows, bySpecRounds, bySpecOk, bySpecNoAgree] = await Promise.all([
      this.prom.scalar(
        `round(sum(increase(${OPTIONAL_METRICS.crossValidationRequestsTotal}[${r}])))`,
      ),
      this.prom.scalar(
        `round(sum(increase(${OPTIONAL_METRICS.crossValidationSuccessTotal}[${r}])))`,
      ),
      this.prom.query(
        `round(sum by (reason) (increase(${OPTIONAL_METRICS.crossValidationFailuresTotal}[${r}])))`,
      ),
      this.prom.query(
        `round(sum by (spec) (increase(${OPTIONAL_METRICS.crossValidationRequestsTotal}[${r}])))`,
      ),
      this.prom.query(
        `round(sum by (spec) (increase(${OPTIONAL_METRICS.crossValidationSuccessTotal}[${r}])))`,
      ),
      this.prom.query(
        `round(sum by (spec) (increase(${OPTIONAL_METRICS.crossValidationFailuresTotal}{reason="no-agreement"}[${r}])))`,
      ),
    ]);

    const okBySpec = new Map(
      bySpecOk.map((s) => [s.metric.spec ?? "", Number(s.value[1]) || 0]),
    );
    const noAgreeBySpec = new Map(
      bySpecNoAgree.map((s) => [s.metric.spec ?? "", Number(s.value[1]) || 0]),
    );
    const failuresByReason = reasonRows
      .map((s) => ({ reason: s.metric.reason ?? "unknown", count: Number(s.value[1]) || 0 }))
      .filter((x) => x.count > 0)
      .sort((a, b) => b.count - a.count);
    // True disagreements = rounds that failed because responses didn't match —
    // NOT rounds−success (that would count capacity/timeout failures too).
    const disagreements =
      failuresByReason.find((x) => x.reason === "no-agreement")?.count ?? 0;

    return {
      emitted: true,
      rounds,
      consensusRate: rounds && rounds > 0 && ok !== null ? ok / rounds : null,
      disagreements,
      failuresByReason,
      byChain: bySpecRounds
        .map((s) => {
          const spec = s.metric.spec ?? "";
          const rds = Number(s.value[1]) || 0;
          const okc = okBySpec.get(spec) ?? 0;
          return {
            spec,
            rounds: rds,
            consensusRate: rds > 0 ? okc / rds : null,
            disagreements: noAgreeBySpec.get(spec) ?? 0,
          };
        })
        .filter((c) => c.spec && c.rounds > 0),
      consistency,
    };
  }

  /**
   * WebSocket panel; ws_* counters appear once a subscription opens.
   *
   * Totals are LIFETIME (instant sums), not windowed increase(): these
   * counters are tiny and a windowed increase() misses a young counter's
   * first increment entirely (counter birth), showing "0 subscriptions"
   * right after a real subscription fired. The UI labels them
   * "since router start".
   */
  async websocket(_window: MetricWindow): Promise<WebSocketReport> {
    const emitted = await this.familyPresent(OPTIONAL_METRICS.wsSubscriptionsTotal);
    if (!emitted) {
      return {
        emitted: false,
        activeConnections: null,
        subscriptions: null,
        subscriptionErrors: null,
        byChain: [],
      };
    }
    const [active, subs, errs, byChainRows, errsByChainRows, activeByChainRows] =
      await Promise.all([
        this.prom.scalar(`sum(${OPTIONAL_METRICS.wsConnectionsActive})`),
        this.prom.scalar(`round(sum(${OPTIONAL_METRICS.wsSubscriptionsTotal}))`),
        this.prom.scalar(`round(sum(${OPTIONAL_METRICS.wsSubscriptionErrorsTotal}))`),
        this.prom.query(`round(sum by (spec) (${OPTIONAL_METRICS.wsSubscriptionsTotal}))`),
        this.prom.query(`round(sum by (spec) (${OPTIONAL_METRICS.wsSubscriptionErrorsTotal}))`),
        // Live per-chain connections — the gauge carries `spec`.
        this.prom.query(`sum by (spec) (${OPTIONAL_METRICS.wsConnectionsActive})`),
      ]);
    const errsBySpec = new Map(
      errsByChainRows.map((s) => [s.metric.spec ?? "", Number(s.value[1]) || 0]),
    );
    const activeBySpec = new Map(
      activeByChainRows.map((s) => [s.metric.spec ?? "", Number(s.value[1]) || 0]),
    );
    return {
      emitted: true,
      activeConnections: active,
      subscriptions: subs,
      // Errors counter absent (never fired) ⇒ zero errors, not unknown.
      subscriptionErrors: errs ?? 0,
      byChain: byChainRows.map((s) => ({
        spec: s.metric.spec ?? "",
        active: activeBySpec.get(s.metric.spec ?? "") ?? 0,
        subscriptions: Number(s.value[1]) || 0,
        errors: errsBySpec.get(s.metric.spec ?? "") ?? 0,
      })),
    };
  }
}
