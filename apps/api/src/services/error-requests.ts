/**
 * The Errors tab's request list - every request that hit an error, read from
 * the `relay_end` event the router ends each one with (relay-end.ts): which
 * upstream each try went to, what it answered, whose reply went back, and why
 * the router stopped. The counters can't say any of it: they carry only
 * {spec, apiInterface, method}, and the router records a retry only once two
 * of a request's tries have come back. One it wanted to retry with no
 * upstream left, or whose other try never answered, is not in them at all.
 *
 * A request is listed when a try or the request failed - what the event read
 * finds - so the list does not change with the router's log level. A try the
 * router called off ("context canceled") is not a failure, and a hedge nothing
 * failed in is not listed. A request the router couldn't parse, and a
 * subscription request, are neither listed nor counted, as the server-errors
 * alert counts neither. A request is listed once its event is written: one
 * still in flight is in no list, and a look-up shows it with no end. The one
 * other line read is the cross-validation quorum line (CV_NO_QUORUM), for the
 * rule a request failed, which the event does not carry.
 */
import type {
  ErrorRequestRow,
  ErrorRequestsReport,
  FailedRequests,
  LogUnavailable,
  MetricWindow,
  RequestLookup,
  RouterTopology,
} from "@sr/shared";
import {
  duration,
  joinPromQL,
  logDuration,
  logLineFilter,
  logLineRegex,
  logql,
  metricNames,
  promql,
  promString,
  regex,
  regexAlt,
  regexLiteral,
  WINDOWS,
  type LogQL,
  type PromQL,
} from "@sr/shared";
import {
  attemptsOf,
  callFactsOf,
  FAILED_OUTCOMES,
  FAILED_PIPELINE,
  isRelayEnd,
  PARSED_PIPELINE,
  isSubscription,
  methodOf as methodOfEvent,
  methodsOf,
  parsed,
  RELAY_END,
  retried as retriedEvent,
  startMs,
  WRONG_OUTCOMES,
} from "./relay-end.js";
import { LOG_READ_BUDGET_BYTES, readEnd, readStart, type ReadRange } from "./read-range.js";
import { ListReads, readList } from "./log-list.js";
import type { LokiClient } from "./loki-client.js";
import { serviceNameClash, serviceNameMatcher, StreamScope } from "./stream-scope.js";
import type { PrometheusClient } from "./prometheus-client.js";
import type { ConfigurationService } from "./configuration.js";
import { buildTxRows, isTransaction } from "./transactions.js";
import {
  chainOf,
  firstSeen,
  LABEL_TOKEN,
  lastWhere,
  linesOfLookup,
  LOOKUP_ID,
  onChain,
  ownRow,
  scrubUrls,
  str,
  UpstreamIndex,
  withoutGuid,
  type RouterLine,
} from "./router-log.js";
import { ROUTER_MSG } from "./router-messages.js";

/** Requests one read returns; `more` says when the range holds older ones. */
export const ERROR_READ_CAP = 300;

const FAILED_SET: ReadonlySet<string> = new Set(FAILED_OUTCOMES);

export { LOOKUP_ID } from "./router-log.js";

/** A request's quorum line comes this long at most before its relay_end. */
const REQUEST_SPAN_MS = 60_000;

/** The code a request the providers disagreed on ends with: the requests whose rule `CV_NO_QUORUM` carries. */
const CV_FAILED_CODE = "PROTOCOL_HASH_CONSENSUS_ERROR";

/** The line the router writes, with the request's ID, when the providers' answers formed no quorum. */
export const CV_NO_QUORUM = ROUTER_MSG.cvNoQuorum;

/**
 * The cross-validation rule a request failed, from that line: how many
 * answers had to agree, how many providers answered, how many returned an
 * error, and the router's reason. The line's error text names two more, where
 * no answer reached the threshold: the most answers that agreed
 * (`maxMatchingResults`) and how many providers the rule asks
 * (`maxParticipants`). The event that ends the request carries none of it.
 * Undefined when the request's lines don't hold the line, or its numbers
 * don't read as numbers.
 */
function quorumOf(lines: RouterLine[]): ErrorRequestRow["quorum"] {
  const l = lines.find((x) => x.message === CV_NO_QUORUM);
  if (!l) return undefined;
  const whole = (x: number) => (Number.isInteger(x) && x >= 0 ? x : null);
  const n = (v: unknown) => (typeof v === "number" ? whole(v) : str(v).trim() ? whole(Number(str(v))) : null);
  const needed = n(l.f.agreementThreshold), answered = n(l.f.successCount), nodeErrors = n(l.f.nodeErrorCount);
  if (needed === null || answered === null) return undefined;
  // The inner error is written into the line as text: `{…,maxMatchingResults:1,…,maxParticipants:3}`.
  const text = Object.values(l.f).filter((v): v is string => typeof v === "string").join(" ");
  const inText = (key: string) => { const m = new RegExp(`\\b${key}:(\\d+)\\b`).exec(text); return m ? Number(m[1]) : undefined; };
  const agreed = inText("maxMatchingResults"), asked = inText("maxParticipants");
  return {
    needed, answered, nodeErrors: nodeErrors ?? 0, reason: str(l.f.failureReason),
    ...(agreed !== undefined ? { agreed } : {}),
    ...(asked !== undefined ? { asked } : {}),
  };
}

/**
 * One row per request that hit an error, newest first, each from its
 * `relay_end`; a request without one in `lines` is no row. `index` resolves a
 * request's chain from the mounted config when the event names none. `every`
 * keeps every request with an event - what a look-up by ID wants, for a
 * request that went fine as much as one that didn't.
 */
export function buildErrorRows(lines: RouterLine[], index: UpstreamIndex, every = false): ErrorRequestRow[] {
  const byGuid = new Map<string, RouterLine[]>();
  for (const l of lines) byGuid.set(l.guid, [...(byGuid.get(l.guid) ?? []), l]);

  const rows: ErrorRequestRow[] = [];
  for (const [guid, group] of byGuid) {
    const event = lastWhere([...group].sort((a, b) => a.tsMs - b.tsMs), isRelayEnd);
    if (!event) continue;
    const row = rowOfEvent(event, guid, index, every);
    if (!row) continue;
    const quorum = quorumOf(group);
    rows.push(quorum ? { ...row, quorum } : row);
  }
  return rows.sort((a, b) => b.time - a.time);
}

/**
 * A request a look-up names whose `relay_end` it did not read: still in
 * flight, or its event outside the read (`firstSeen`). Its result is
 * `unknown`, with no method and no tries: those are on the event.
 */
function unendedRow(id: string, lines: RouterLine[], index: UpstreamIndex): ErrorRequestRow | null {
  const seen = firstSeen(id, lines);
  if (!seen) return null;
  return {
    guid: id,
    time: seen.time,
    ...chainOf(seen.lines, [], index),
    method: "unknown",
    attempts: [],
    result: "unknown",
    resolvedBy: null,
    retried: false,
    stopReason: null,
    exhausted: false,
    totalMs: null,
    error: null,
    errorCode: null,
  };
}

/** Did any try go out, rather than every upstream being passed over? */
const sentAny = (attempts: { outcome: string }[]): boolean => attempts.some((a) => a.outcome !== "skipped");

/** A request's row from its `relay_end` alone; null when the list leaves it out. */
function rowOfEvent(e: RouterLine, guid: string, index: UpstreamIndex, every: boolean): ErrorRequestRow | null {
  if (!every && (!parsed(e) || isSubscription(e))) return null;
  const attempts = attemptsOf(e);
  const outcome = str(e.f.outcome);
  let result: ErrorRequestRow["result"] = "unknown"; // an outcome schema 2 does not have
  // A write no upstream settled: the Transactions tab's `unknown`. Still a
  // server error - the Failed requests card counts it, as the alert does.
  if (outcome === "write_unknown") result = "write-unknown";
  else if (FAILED_SET.has(outcome)) {
    // A transaction the router gave up on after sending it: a provider may still have passed it on.
    result = sentAny(attempts) && isTransaction(e.f.stateful === true, methodsOf(e)) ? "write-unknown" : "failed";
  } else if (outcome === "node_error") result = "error-reply";
  else if (outcome === "ok") result = attempts.some((a) => a.outcome === "failed") ? "recovered" : "ok";
  // Listed by what its finder reads - a failed try or request - so the list
  // does not change with the router's log level.
  if (!every && !attempts.some((a) => a.outcome === "failed") && !FAILED_SET.has(outcome)) return null;

  const chain = str(e.f.chain);
  const latency = typeof e.f.latency_ms === "number" ? Math.round(e.f.latency_ms) : null;
  const stopReason = str(e.f.stop_reason) || null;
  return {
    guid,
    time: Math.round(startMs(e)),
    ...(chain ? { spec: chain } : chainOf([e], attempts.map((a) => a.upstream), index)),
    method: methodOfEvent(e),
    attempts,
    result,
    resolvedBy: result === "failed" || result === "write-unknown" ? null : str(e.f.served_by) || null,
    retried: retriedEvent(e),
    stopReason,
    exhausted: stopReason === "AllProvidersExhausted",
    totalMs: latency,
    error: FAILED_SET.has(outcome) ? scrubUrls(withoutGuid(str(e.f.error)) || "no upstream replied") : null,
    errorCode: str(e.f.error_code) || null,
    ...callFactsOf(e),
  };
}

/** How long a failed-request count is kept before Loki is asked again - a failed read too. */
export const COUNT_TTL_MS = 30_000;

/** Counts kept at most: one per window, chain and router in use. */
const COUNT_KEEP = 256;

/**
 * The same counts, recorded once a minute by the fleet Loki's ruler into the
 * tenant's org in the metrics store (devops-magmadevs,
 * components/smart-router-fleet-loki/configs/recording-rules.yaml): one
 * sample a minute per `cluster`, `chain` (the router's network, lower case:
 * the spec lower-cased) and `service_name` (`<tenant>-<router id
 * lower-cased>`, read by `serviceNameMatcher`). The failures are the
 * server-errors alert's count, read from `relay_end` with FAILED_PIPELINE
 * exactly. Reading them costs
 * the same at a month as at five minutes; reading the logs costs the window.
 */
export const RECORDED_OUTCOMES = metricNames({
  requests: "smartrouter_final_requests:count1m",
  failures: "smartrouter_final_failures:count1m",
});

/** The newest recorded count may be this old before the counts are read from the logs instead. */
const RECORDED_STALE_SEC = 300;

/** How long one look at the recorded counts' age and history is trusted. */
const RECORDED_PROBE_MS = 60_000;

/** The recorded counts' history is read on an hourly grid, so it is known to within an hour. */
const HISTORY_GRID_SEC = 3600;

interface RecordedState {
  fresh: boolean;
  /** Seconds from the oldest recorded count to now; null when unknown. */
  historySec: number | null;
}

const unavailable = <R extends string>(reason: R) => ({ available: false as const, reason });

export class ErrorRequestsService {
  constructor(
    private readonly loki: LokiClient | null,
    private readonly selector: LogQL,
    private readonly configSvc?: ConfigurationService,
    private readonly cap: number = ERROR_READ_CAP,
    /** The metrics store holding RECORDED_OUTCOMES; null reads the count from the logs. */
    private readonly prom: Pick<PrometheusClient, "scalar"> | null = null,
  ) {}

  private routers(): RouterTopology[] {
    return this.configSvc?.getRouters() ?? [];
  }

  private streams?: StreamScope;
  /** The router's streams narrowed by their own labels (`StreamScope`), made on first use. */
  private scope(loki: LokiClient): StreamScope {
    return (this.streams ??= new StreamScope(loki, this.selector));
  }

  private probed: { at: number; state: Promise<RecordedState> } | null = null;

  /**
   * Whether the recorded counts are there and fresh, and how far back they
   * reach - looked at once a minute at most. They exist only where the fleet
   * Loki's ruler records them (not in compose, not on a store whose deployment
   * scope label they don't carry), and only from the day it started.
   */
  private recordedState(): Promise<RecordedState> {
    const prom = this.prom;
    if (!prom) return Promise.resolve({ fresh: false, historySec: null });
    if (this.probed && Date.now() - this.probed.at < RECORDED_PROBE_MS) return this.probed.state;
    const requests = RECORDED_OUTCOMES.requests;
    const state = Promise.all([
      prom.scalar(promql`time() - max(timestamp(${requests}))`).catch(() => null),
      prom.scalar(promql`time() - min(min_over_time(timestamp(${requests})[30d:1h]))`).catch(() => null),
    ]).then(([ageSec, historySec]) => ({
      fresh: ageSec !== null && ageSec <= RECORDED_STALE_SEC,
      historySec: historySec !== null && Number.isFinite(historySec) ? historySec : null,
    }));
    this.probed = { at: Date.now(), state };
    return state;
  }

  private readonly reads = new ListReads<ErrorRequestRow, ErrorRequestsReport>();
  private readonly counted = new Map<string, { at: number; result: FailedRequests }>();
  private readonly counting = new Map<string, Promise<FailedRequests>>();

  private keep(key: string, result: FailedRequests): void {
    this.counted.delete(key);
    this.counted.set(key, { at: Date.now(), result });
    if (this.counted.size > COUNT_KEEP) this.counted.delete(this.counted.keys().next().value!);
  }

  /**
   * How many client requests the router could not serve in `window`.
   * Prometheus can't give this number: the router's request counters move
   * once per ATTEMPT (and count its own relays), and its one per-request
   * series, the end-to-end latency histogram, is only observed when a request
   * succeeds. So it is the router's logs, read one of two ways:
   *
   * - The recorded counts (RECORDED_OUTCOMES), at any window, when they are
   *   fresh. They carry the router, so a router on a chain others serve too
   *   has its own count. Older than the window: `since` says where they start.
   * - Otherwise the lines themselves, counted by Loki: one failed `relay_end`
   *   (FAILED_PIPELINE) per request. Only while the window fits LOG_READ_BUDGET_BYTES: a count
   *   reads the whole window at once, and a heavier one answers `too-large`.
   *   The lines don't say which router wrote them, so a router sharing its
   *   chain answers `shared-chain`.
   *
   * Kept COUNT_TTL_MS per window, chain and router, one read in flight per key.
   */
  async failedCount(window: MetricWindow, spec?: string, routerId?: string): Promise<FailedRequests> {
    if (spec != null && !LABEL_TOKEN.test(spec)) return { available: true, value: 0 };
    const routers = this.routers();
    let chain = spec;
    let router: RouterTopology | undefined;
    if (routerId) {
      router = routers.find((r) => r.id === routerId);
      if (!router || (spec != null && spec !== router.spec)) return { available: true, value: 0 };
      chain = router.spec;
    }
    // A chain the values file doesn't serve has no listener to log it.
    if (chain != null && routers.length && !routers.some((r) => r.spec === chain)) return { available: true, value: 0 };

    const key = `${window}|${chain ?? ""}|${router?.id ?? ""}`;
    const kept = this.counted.get(key);
    if (kept && Date.now() - kept.at < COUNT_TTL_MS) return kept.result;
    const pending = this.counting.get(key);
    if (pending) return pending;

    const read = this.countFailed(WINDOWS[window].rangeSeconds, chain, router, routers)
      .then((result) => {
        this.keep(key, result);
        return result;
      })
      .finally(() => this.counting.delete(key));
    this.counting.set(key, read);
    return read;
  }

  private async countFailed(seconds: number, chain: string | undefined, router: RouterTopology | undefined, routers: RouterTopology[]): Promise<FailedRequests> {
    const recorded = await this.recordedState();
    if (recorded.fresh && this.prom) return this.countRecorded(this.prom, seconds, recorded.historySec, chain, router, routers);

    const loki = this.loki;
    if (!loki) return { ...unavailable("unconfigured"), value: null };
    if (router && routers.some((r) => r.id !== router.id && r.spec === router.spec)) return { ...unavailable("shared-chain"), value: null };
    const now = Date.now();
    const bytes = await loki.volume(this.selector, now - seconds * 1000, now);
    if (bytes === null) return { ...unavailable("unreachable"), value: null };
    if (bytes > LOG_READ_BUDGET_BYTES) return { ...unavailable("too-large"), value: null };

    const eventChain = chain ? logql` |= ${logLineFilter(`"chain":"${chain}"`)}` : logql``;
    const eventSelector = await this.scope(loki).relayEnd(this.selector, now - seconds * 1000, now);
    // `or vector(0)`: no failed request in the window is a count of 0.
    const value = await loki.count(logql`sum(count_over_time(${eventSelector}${eventChain} ${FAILED_PIPELINE} [${logDuration(seconds)}])) or vector(0)`);
    return value === null ? { ...unavailable("unreachable"), value: null } : { available: true, value };
  }

  private async countRecorded(
    prom: Pick<PrometheusClient, "scalar">,
    seconds: number,
    historySec: number | null,
    chain: string | undefined,
    router: RouterTopology | undefined,
    routers: RouterTopology[],
  ): Promise<FailedRequests> {
    const matchers: PromQL[] = [];
    if (chain) matchers.push(promql`chain=${promString(chain.toLowerCase())}`);
    if (router) {
      // `service_name` is `<tenant>-<router id lower-cased>`, and the tenant
      // isn't known here: the id is matched as its end. Another router of the
      // chain whose id ends in this one's would be counted with it - so then it
      // isn't split.
      const matcher = serviceNameMatcher(router.id);
      const others = routers.filter((r) => r.id !== router.id && r.spec === router.spec).map((r) => r.id);
      if (!matcher || serviceNameClash(router.id, others)) return { ...unavailable("shared-chain"), value: null };
      matchers.push(matcher);
    }
    // `or vector(0)`: an answer always has a sample, so none means the store didn't answer.
    const value = await prom
      .scalar(promql`sum(sum_over_time(${RECORDED_OUTCOMES.failures}{${joinPromQL(matchers, promql`, `)}}[${duration(seconds)}])) or vector(0)`)
      .catch(() => null);
    if (value === null) return { ...unavailable("unreachable"), value: null };
    const short = historySec !== null && historySec + HISTORY_GRID_SEC < seconds;
    return {
      available: true,
      value: Math.round(value),
      ...(short ? { since: new Date(Date.now() - historySec * 1000).toISOString() } : {}),
    };
  }

  /**
   * One request by its ID, its transaction hash or the caller's request id,
   * whatever happened to it: the same row the list shows, from its
   * `relay_end`. A value several requests carry answers with the newest and
   * how many there are. A request ID that carries its second (v1.6.1 on) is
   * read in its own minutes first; any other value reads every line in
   * `range` - a month is a heavy read, so the caller widens the range on
   * purpose rather than by default (`linesOfLookup`). A request with no
   * `relay_end` in the read is a row with the result `unknown`
   * (`unendedRow`).
   */
  async lookup(id: string, range: ReadRange): Promise<RequestLookup> {
    const loki = this.loki;
    if (!loki) return { ...unavailable("unconfigured"), row: null, transaction: null };
    if (!LOOKUP_ID.test(id)) return { available: true, row: null, transaction: null };
    const lines = await linesOfLookup(loki, this.selector, id, range);
    if (lines === null) return { ...unavailable("unreachable"), row: null, transaction: null };
    const index = new UpstreamIndex(this.routers());
    const rows = buildErrorRows(lines, index, true);
    const row = rows[0] ?? unendedRow(id, lines, index);
    // A transaction's own row too, from the same lines: its send outcome and hash.
    const transaction = row ? buildTxRows(lines, index).find((t) => t.guid === row.guid) ?? null : null;
    return { available: true, row, transaction, ...(rows.length > 1 ? { matches: rows.length } : {}) };
  }

  /**
   * The newest requests with an error in `range`, ending at `before` when
   * given (the previous read's `nextBefore`). A request whose lines straddle
   * two reads can come back in both; the client keeps it once, by GUID.
   * `upstream` keeps the requests whose try at that upstream failed - what
   * an errors-over-time bar counts - and narrows the read to it, so the cap
   * applies to what was asked for. One read scans at most
   * LOG_READ_BUDGET_BYTES of logs (`readStart`): on a busy deployment a long
   * range is read in parts, newest first, one per "Load older". One read per
   * list at a time on this process, its answer kept (`ListReads`); a poll of a
   * page window reads only what is new since the last (`readList`).
   */
  async report(range: ReadRange, spec?: string, routerId?: string, before?: number, upstream?: string): Promise<ErrorRequestsReport> {
    const read = { startMs: range.startMs, endMs: range.endMs };
    const none = (available: boolean, reason?: LogUnavailable): ErrorRequestsReport =>
      ({ available, ...(reason ? { reason } : { range: read }), rows: [], more: false, nextBefore: null });
    const loki = this.loki;
    if (!loki) return none(false, "unconfigured");
    const endMs = readEnd(range, before);
    if (endMs <= range.startMs) return none(true);

    return this.reads.get(range, before, [spec, routerId, upstream], async (last) => {
      // A chain, router or upstream narrows the read, so the cap applies to what was asked for.
      const routers = this.routers();
      const router = routerId ? routers.find((r) => r.id === routerId) : undefined;
      // Where the streams carry the chain or the router as a label, read only theirs: exact, and
      // Loki opens no other chain's chunks. Else the chain the event names.
      const scoped = await this.scope(loki).narrow(router?.spec ?? spec, routerId);
      const selector = scoped ?? this.selector;
      const chain = upstream || scoped ? undefined : (router?.spec ?? spec);
      // A relay_end is one line per request and names its chain and its tries' upstreams.
      const eventNarrow = upstream
        ? logql` |= ${logLineFilter(`"upstream":${JSON.stringify(upstream)}`)}`
        : chain && LABEL_TOKEN.test(chain) ? logql` |= ${logLineFilter(`"chain":"${chain}"`)}` : logql``;
      // The relay_end finder reads only those lines' streams where the log agent labels them.
      const events = await this.scope(loki).relayEnd(selector, range.startMs, endMs);
      const index = new UpstreamIndex(routers);
      const got = await readList(loki, selector, {
        finders: [
          {
            query: logql`${events} |= ${logLineFilter(RELAY_END)} != \`"selection":"subscription"\` |~ ${logLineRegex(regex`"outcome":"(${regexAlt(WRONG_OUTCOMES.map(regexLiteral))})"`)}${eventNarrow} ${PARSED_PIPELINE}`,
            limit: this.cap,
          },
        ],
        // A request is read from its relay_end alone, but a failed
        // cross-validation: its rule is on the quorum line.
        follow: { messages: [CV_NO_QUORUM], perGuid: 4, beforeMs: REQUEST_SPAN_MS, afterMs: REQUEST_SPAN_MS },
        needsRest: (end) => str(end.f.error_code) === CV_FAILED_CODE,
        cap: this.cap,
        rowsOf: (lines) => buildErrorRows(lines, index),
        basis: JSON.stringify(routers),
        // At most LOG_READ_BUDGET_BYTES of logs per whole read: the older part of the range is the next read's.
        wholeFrom: (r) => readStart(loki, selector, r, r.endMs),
      }, { startMs: range.startMs, endMs }, last);
      if (got === null) return { report: none(false, "unreachable") };
      const { nextBefore } = got.read;
      if (!got.read.found) {
        const report = nextBefore === null ? none(true) : { available: true, rows: [], more: true, nextBefore, range: read };
        return { report, head: got.head };
      }

      let rows = got.read.rows;
      if (spec) rows = rows.filter((r) => onChain(r, spec));
      if (routerId) rows = router ? rows.filter((r) => ownRow(r, router, routers)) : [];
      if (upstream) rows = rows.filter((r) => r.attempts.some((a) => a.upstream === upstream && a.outcome === "failed"));
      const unread = got.read.unread ? { unread: got.read.unread } : {};
      return { report: { available: true, rows, ...unread, more: nextBefore !== null, nextBefore, range: read }, head: got.head };
    });
  }
}
