import fp from "fastify-plugin";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { PrometheusClient } from "../services/prometheus-client.js";
import { MetricsService } from "../services/metrics.js";
import { MetricsDetailService } from "../services/metrics-detail.js";
import { MetricsDashboardService } from "../services/metrics-dashboard.js";
import { ConfigurationService } from "../services/configuration.js";
import { RECORDED, RECORDED_CHART_FLOOR, RECORDED_PROBED_APART, ROUTER_METRICS, WINDOWS, duration, joinPromQL, promql, promString, recordedReadsPolicy, recordedSeriesReadings, recordedWindows, scrapeIntervalMatches, setRecordedReads, toMetricWindow, type PromQL, type RecordedReadsState, type RecordedSeriesReading } from "@sr/shared";
import { ROUTER_SCOPE_CANDIDATES, config, readMetricsScope } from "../config.js";

/** Services bound to one router scope (or to the whole cluster when unset). */
export interface ScopedServices {
  metrics: MetricsService;
  metricsDetail: MetricsDetailService;
  metricsDashboard: MetricsDashboardService;
}

/** How far behind now the history probe's older stretch ends: the widest window. */
const RECORDED_HISTORY_STRETCH = "30d" as const;
const RECORDED_HISTORY_STRETCH_SEC = 30 * 86_400;

/**
 * One read of every series probed apart (`RECORDED_PROBED_APART`), each row
 * labelled `series` with the name's index: `sample(name)` per name, joined
 * by `or` and reduced per name by `by`.
 */
function apartRead(by: "max" | "min", sample: (name: PromQL) => PromQL): PromQL {
  const each = RECORDED_PROBED_APART.map((name, i) => promql`label_replace(${sample(name)}, "series", ${promString(String(i))}, "", "")`);
  return by === "max" ? promql`max by (series) (${joinPromQL(each, promql` or `)})` : promql`min by (series) (${joinPromQL(each, promql` or `)})`;
}

/** The value of each series probed apart in a per-`series` answer; an absent name is null. */
function apartValues(rows: { metric: Record<string, string>; value: [number, string] }[]): Record<string, number | null> {
  const out: Record<string, number | null> = {};
  RECORDED_PROBED_APART.forEach((name, i) => {
    const row = rows.find((r) => r.metric.series === String(i));
    const n = row ? Number(row.value[1]) : NaN;
    out[name] = Number.isFinite(n) ? n : null;
  });
  return out;
}

/** What the last freshness probe saw. */
interface RecordedReadsProbe {
  at: string | null;
  ageSec: number | null;
  historySec: number | null;
  /** Each series probed apart: how old its newest sample is, seconds; null when it has none. */
  seriesAgeSec: Record<string, number | null>;
  /** Sample spacing of the densest raw router series, seconds; null when the store has none. */
  scrapeSec: number | null;
  /** The newest recorded sample is under the stale limit. */
  fresh: boolean;
  /** The spacing is the 15 s the rules' window is sized to (or unknown, with no router series). */
  scrapeOk: boolean;
}

declare module "fastify" {
  interface FastifyContextConfig {
    /**
     * A metrics route whose answer depends on the recorded-reads policy
     * whatever `?window=` says: it reads a wide window of its own, or reports
     * the policy. Its requests wait for the first probe at every window.
     */
    readsRecorded?: boolean;
  }
  interface FastifyInstance {
    prom: PrometheusClient;
    /** The recorded-reads policy as the api applies it now — for `/api/metrics/reads`. */
    recordedReads: () => RecordedReadsState;
    metrics: MetricsService;
    metricsDetail: MetricsDetailService;
    metricsDashboard: MetricsDashboardService;
    routerConfig: ConfigurationService;
    /**
     * Services restricted to the router named by `?router=` — the value of
     * the `ROUTER_SCOPE_LABEL` target label. Returns the unscoped services
     * for an absent or malformed value, so a bad query param reads
     * cluster-wide rather than silently returning a different slice.
     */
    scoped: (router?: string) => ScopedServices;
    /**
     * The target label the per-router scope selects on: `ROUTER_SCOPE_LABEL`
     * when set, else the first of `ROUTER_SCOPE_CANDIDATES` the store reports
     * values for. Resolved when a request first needs it, never at boot, and
     * remembered once found — so nobody has to tell the api which collector
     * scrapes it. Until something reports, it answers the first candidate and
     * asks again next time.
     */
    routerScopeLabel: () => Promise<string>;
  }
}

/** Decorate the app with the Prometheus client + domain services. */
export const prometheusPlugin = fp(async (app: FastifyInstance) => {
  // The deployment scope rides on the ONE client everything derives from —
  // `withScope` copies below inherit it, so the router scope stacks on top and
  // the scope-discovery query lists only this deployment's routers. A bad
  // pair throws here and the boot fails with the reason.
  const baseScope = readMetricsScope();
  const configured = config.prometheus.routerScopeLabel;
  // Two matchers on one label: the same value is redundant, different values
  // are an empty result. Neither is what anyone configured. With the router
  // label left to resolve itself, every candidate is off limits.
  const clash = configured
    ? baseScope?.label === configured
    : ROUTER_SCOPE_CANDIDATES.some((label) => label === baseScope?.label);
  if (baseScope && clash) {
    const how = configured ? "" : ` (ROUTER_SCOPE_LABEL is unset and resolves to ${ROUTER_SCOPE_CANDIDATES.join(" or ")})`;
    throw new Error(
      `METRICS_SCOPE_LABEL and ROUTER_SCOPE_LABEL are both "${baseScope.label}"${how} — the deployment scope and the per-router scope must select on different labels`,
    );
  }
  const prom = new PrometheusClient(undefined, undefined, null, undefined, { baseScope, logger: app.log });
  if (baseScope) {
    app.log.info({ scope: baseScope }, `metrics scope: every query carries ${baseScope.label}="${baseScope.value}"`);
    // A value that matches nothing is every panel empty with no error
    // anywhere — the failure the customer described, one typo away. The
    // health gauge is exported by every running router, traffic or not, so
    // a zero here means the scope selects no router. Advisory: a zone still
    // provisioning is also zero, and readiness must not hinge on it.
    app.addHook("onReady", async () => {
      const routers = await prom.scalar(promql`count(${ROUTER_METRICS.overallHealth})`);
      if (!routers) {
        app.log.warn(
          { scope: baseScope, probe: ROUTER_METRICS.overallHealth },
          `metrics scope ${baseScope.label}="${baseScope.value}" matches no router series — check METRICS_SCOPE_VALUE; every panel stays empty until a router in this scope reports`,
        );
      }
    });
  }
  // Recorded reads: windows of `recordedFrom` and up read the store's
  // recorded series (promql/recorded.ts) — but only while those are fresh.
  // The series exist where the fleet store's ruler evaluates the rules, and
  // from then on; a store without them, or a ruler that stopped, must not
  // leave the long windows empty. One cheap read a minute asks how old the
  // newest recorded sample is; past `recordedStaleMs` (or absent) every
  // builder reads raw again. Transitions are logged once, not every probe.
  // Armed by the first metrics request, never at boot — readiness must not
  // hinge on the store. A request that can read a recorded series waits for
  // the first answer, so the first page a tenant opens already reads the way
  // the policy says; one that reads raw whatever the answer does not wait.
  const recorded = config.prometheus.recorded;
  let probeTimer: NodeJS.Timeout | null = null;
  let armed = false;
  // A probe nobody waits for can answer after the app closed: it then leaves
  // the process-wide policy alone and starts no timer.
  let closed = false;
  let lastProbe: RecordedReadsProbe = { at: null, ageSec: null, historySec: null, seriesAgeSec: {}, scrapeSec: null, fresh: false, scrapeOk: true };
  // How far back the oldest recorded sample is, looked for in two stretches,
  // each inside the span the store lets one read cover. The older stretch
  // counts only when the newer one is full, so a gap between them is not
  // read as history. Undefined when the store did not answer either read.
  const readHistory = async (): Promise<number | null | undefined> => {
    const at = Date.now() / 1000;
    const stretch = duration(recorded.historyLookback);
    const oldest = (rows: { value: [number, string] }[] | null): number | null | undefined => {
      if (rows === null) return undefined;
      const n = Number(rows[0]?.value[1]);
      return rows[0] && Number.isFinite(n) ? n : null;
    };
    const [near, far] = await Promise.all([
      prom.queryAtOrNull(promql`time() - min(min_over_time(timestamp(${RECORDED.requests})[${stretch}:1h]))`, at).then(oldest, () => undefined),
      prom.queryAtOrNull(promql`time() - min(min_over_time(timestamp(${RECORDED.requests})[${stretch}:1h] offset ${duration(RECORDED_HISTORY_STRETCH)}))`, at).then(oldest, () => undefined),
    ]);
    if (near === undefined || far === undefined) return undefined;
    if (near === null) return null;
    return far !== null && near >= RECORDED_HISTORY_STRETCH_SEC ? Math.max(near, far) : near;
  };
  // The same, for each series probed apart, in one read per stretch: each
  // name's oldest sample, null for a name with none. Undefined when the store
  // did not answer either read.
  const readApartHistory = async (): Promise<Record<string, number | null> | undefined> => {
    const at = Date.now() / 1000;
    const stretch = duration(recorded.historyLookback);
    const oldest = (offset: PromQL) =>
      prom
        .queryAtOrNull(promql`time() - ${apartRead("min", (name) => promql`min_over_time(timestamp(${name})[${stretch}:1h]${offset})`)}`, at)
        .then((rows) => (rows === null ? undefined : apartValues(rows)), () => undefined);
    const [near, far] = await Promise.all([oldest(promql``), oldest(promql` offset ${duration(RECORDED_HISTORY_STRETCH)}`)]);
    if (near === undefined || far === undefined) return undefined;
    const out: Record<string, number | null> = {};
    for (const name of RECORDED_PROBED_APART) {
      const n = near[name] ?? null;
      const f = far[name] ?? null;
      out[name] = n === null ? null : f !== null && n >= RECORDED_HISTORY_STRETCH_SEC ? Math.max(n, f) : n;
    }
    return out;
  };
  // Their history reading stands for `historyMs` whatever it found: a family
  // a store never exports (no cache, no failed consistency check) is read
  // again an hour later, not with every probe.
  let apartHistory: { at: number; seconds: Record<string, number | null> } | null = null;
  // The last history reading. One that found samples stands for `historyMs`,
  // and past that until the store answers a new one: the oldest sample only
  // grows older while the series stay fresh, which the probe below checks
  // every time. One that found none is read again by the next probe.
  let historyReading: { at: number; seconds: number | null } | null = null;
  // Reads the histories that are due, one pass at a time: a caller that comes
  // while one is in flight gets that one.
  let historyPass: Promise<void> | null = null;
  const readDueHistory = (): Promise<void> => {
    if (historyPass) return historyPass;
    const due = historyReading === null || historyReading.seconds === null || Date.now() - historyReading.at >= recorded.historyMs;
    const apartDue = apartHistory === null || Date.now() - apartHistory.at >= recorded.historyMs;
    if (!due && !apartDue) return Promise.resolve();
    historyPass = Promise.all([due ? readHistory() : undefined, apartDue ? readApartHistory() : undefined])
      .then(([read, apartRead]) => {
        if (read !== undefined) historyReading = { at: Date.now(), seconds: read };
        if (apartRead !== undefined) apartHistory = { at: Date.now(), seconds: apartRead };
      })
      .finally(() => {
        historyPass = null;
      });
    return historyPass;
  };
  // `first` is the probe a page's first request starts.
  const probe = async (first = false): Promise<void> => {
    const from = recorded.from;
    if (!from) return;
    // The history takes seconds where the store holds 60 days of it, and the
    // store queues the tenant's other reads behind it. The probe waits for it
    // only with no reading to stand on. A reading that is merely old stands:
    // the first probe leaves the newer one to the next, so the page that
    // started it does not queue behind it.
    const unread = historyReading === null || historyReading.seconds === null || apartHistory === null;
    const pass = unread || !first ? readDueHistory() : undefined;
    // How old the newest recorded sample is, and how far apart the raw
    // router samples are — the rules' 2m15s window counts exactly for a
    // 15-second scrape and is phase-biased for any other. A store that
    // cannot answer the first is a store without fresh series.
    const [ageSec, scrapeSec, seriesAgeSec] = await Promise.all([
      prom.scalar(promql`time() - max(timestamp(${RECORDED.requests}))`).catch(() => null),
      prom.scalar(promql`600 / max(count_over_time(${ROUTER_METRICS.requestsTotal}[10m]))`).catch(() => null),
      prom
        .query(promql`time() - ${apartRead("max", (name) => promql`timestamp(${name})`)}`)
        .then(apartValues, () => apartValues([])),
      unread ? pass : undefined,
    ]);
    if (closed) return;
    const historySec = historyReading?.seconds ?? null;
    const fresh = ageSec !== null && Number.isFinite(ageSec) && ageSec * 1000 <= recorded.staleMs;
    // No router series at all is not a wrong interval — there is nothing to be wrong about yet.
    const scrapeOk = scrapeSec === null || !Number.isFinite(scrapeSec) || scrapeIntervalMatches(scrapeSec);
    const available = fresh && scrapeOk;
    const history = available && historySec !== null && Number.isFinite(historySec) ? Math.max(0, Math.floor(historySec)) : null;
    // A series probed apart is read where the probe allows recorded reads at
    // all and its own newest sample is fresh.
    const series: Record<string, RecordedSeriesReading> = {};
    for (const name of RECORDED_PROBED_APART) {
      const age = seriesAgeSec[name] ?? null;
      const own = available && age !== null && age * 1000 <= recorded.staleMs;
      const seconds = apartHistory?.seconds[name] ?? null;
      series[name] = { available: own, historySeconds: own && seconds !== null ? Math.max(0, Math.floor(seconds)) : null };
    }
    const was = recordedReadsPolicy();
    setRecordedReads({ from, available, historySeconds: history, series });
    lastProbe = { at: new Date().toISOString(), ageSec, historySec: history, seriesAgeSec, scrapeSec, fresh, scrapeOk };
    if (available && !was.available) {
      app.log.info({ ageSec, historySec: history, scrapeSec, from }, `recorded series are fresh — windows of ${from} and up read them where the history covers the window`);
    } else if (!available && was.available) {
      if (fresh && !scrapeOk) {
        app.log.warn({ scrapeSec, expected: 15 }, "the store does not scrape the routers every 15 s — the recorded series would be phase-biased, every window reads raw");
      } else {
        app.log.warn({ ageSec, series: RECORDED.requests }, "recorded series missing or stale — every window reads raw until they are fresh again");
      }
    }
  };
  app.decorate("recordedReads", (): RecordedReadsState => {
    const pol = recordedReadsPolicy();
    const reason: RecordedReadsState["reason"] =
      pol.from === null ? "off"
        : !armed ? "unprobed"
        : lastProbe.ageSec === null ? "absent"
        : !lastProbe.fresh ? "stale"
        : !lastProbe.scrapeOk ? "scrape"
        : "fresh";
    const windows = recordedWindows();
    const readings = recordedSeriesReadings();
    const series = Object.fromEntries(
      RECORDED_PROBED_APART.map((name) => [
        name,
        { available: readings[name]?.available ?? false, ageSec: lastProbe.seriesAgeSec[name] ?? null, historySec: readings[name]?.historySeconds ?? null },
      ]),
    );
    return { from: pol.from, chartFloor: RECORDED_CHART_FLOOR, available: pol.available, reason, ageSec: lastProbe.ageSec, historySec: pol.historySeconds, scrapeSec: lastProbe.scrapeSec, probedAt: lastProbe.at, windows, series };
  });
  // One first probe for the process. A page sends its reads together, and one
  // that ran ahead of the answer would read raw at any window: the policy
  // starts unavailable.
  let firstProbe: Promise<void> | null = null;
  const armRecordedReads = (): Promise<void> => {
    firstProbe ??= (async () => {
      armed = true;
      // A probe that throws leaves the policy where it stands; the timer still starts.
      await probe(true).catch((err: unknown) => app.log.warn({ err }, "the first recorded-reads probe failed"));
      if (closed) return;
      probeTimer = setInterval(() => void probe(), recorded.probeMs);
      probeTimer.unref();
    })();
    return firstProbe;
  };
  if (recorded.from) {
    setRecordedReads({ from: recorded.from, available: false });
    app.log.info(
      { from: recorded.from, staleMs: recorded.staleMs, probeMs: recorded.probeMs },
      `recorded reads: windows of ${recorded.from} and up read the recorded series while they are fresh`,
    );
  } else {
    setRecordedReads({ from: null, available: false });
  }
  // Whether a request's answer can depend on the policy. A window under `from`
  // reads raw whatever the probe finds, and a route that takes no window reads
  // none; the routes with a wide window of their own say so (`readsRecorded`).
  const canReadRecorded = (request: FastifyRequest): boolean => {
    if (!recorded.from) return false;
    if (request.routeOptions.config.readsRecorded) return true;
    const { window } = (request.query ?? {}) as { window?: string };
    return WINDOWS[toMetricWindow(window)].rangeSeconds >= WINDOWS[recorded.from].rangeSeconds;
  };
  app.addHook("preHandler", async (request) => {
    if (!recorded.from || !request.url.startsWith("/api/metrics")) return;
    const first = armRecordedReads();
    if (canReadRecorded(request)) await first;
  });
  // The history is read once as the server starts to listen, so a request that
  // waits for the first probe finds it read, or under way. Nothing waits for
  // this read: the port is open, and readiness does not look at it.
  app.addHook("onListen", async () => {
    if (recorded.from) void readDueHistory();
  });
  app.addHook("onClose", async () => {
    closed = true;
    if (probeTimer) clearInterval(probeTimer);
    setRecordedReads({ from: null, available: false });
  });
  const routerConfig = new ConfigurationService();
  app.decorate("prom", prom);
  app.decorate("routerConfig", routerConfig);
  // The config service feeds provider role (primary/backup) + backup-share.
  const metrics = new MetricsService(prom, routerConfig);
  const metricsDetail = new MetricsDetailService(prom, routerConfig);
  const metricsDashboard = new MetricsDashboardService(prom);
  app.decorate("metrics", metrics);
  app.decorate("metricsDetail", metricsDetail);
  app.decorate("metricsDashboard", metricsDashboard);

  // Which target label tells routers apart. Set: taken as is. Unset: the
  // first candidate the store reports values for, asked when a request first
  // needs it — never at boot, readiness must not hinge on the store — and
  // remembered once found. Until then every use asks again, so a store that
  // was still empty at the first request is picked up by a later one.
  let resolved: string | null = configured || null;
  const routerScopeLabel = async (): Promise<string> => {
    if (resolved) return resolved;
    for (const label of ROUTER_SCOPE_CANDIDATES) {
      if ((await metrics.listRouterScopes(label)).length > 0) {
        resolved = label;
        app.log.info({ label }, `router scope: the store tells routers apart on the "${label}" label`);
        return label;
      }
    }
    return ROUTER_SCOPE_CANDIDATES[0];
  };
  app.decorate("routerScopeLabel", routerScopeLabel);
  // `scoped()` is synchronous and every metrics route calls it: settle the
  // label before a `?router=` request reaches it.
  app.addHook("preHandler", async (request) => {
    const router = (request.query as { router?: unknown } | undefined)?.router;
    if (typeof router === "string" && router !== "" && !resolved) await routerScopeLabel();
  });

  const unscoped: ScopedServices = { metrics, metricsDetail, metricsDashboard };
  app.decorate("scoped", (router?: string): ScopedServices => {
    if (!router) return unscoped;
    const scopedProm = prom.withScope({ label: resolved ?? ROUTER_SCOPE_CANDIDATES[0], value: router });
    // withScope returns `this` when the scope is unusable — no point building
    // a second set of services around the same client.
    if (scopedProm === prom) return unscoped;
    return {
      metrics: new MetricsService(scopedProm, routerConfig),
      metricsDetail: new MetricsDetailService(scopedProm, routerConfig, prom),
      metricsDashboard: new MetricsDashboardService(scopedProm),
    };
  });
});
