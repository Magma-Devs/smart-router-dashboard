/**
 * Transactions tab - each transaction read from the `relay_end` event the
 * router ends every request with (relay-end.ts), because Prometheus holds
 * totals, never one request. A transaction is found by its event too -
 * `stateful:true`, or a transaction method by name - at any log level. The
 * event says how it ended, reads a Cosmos node's refusal out of its normal
 * reply (`tx_code`), and covers a transaction submitted over a WebSocket
 * subscription (Substrate's submit-and-watch). A transaction is listed once
 * its event is written: one still in flight is in no list, and a look-up
 * says it has no end yet.
 *
 * The counters can't do this job: a rejected transaction counts as a success
 * on `requests_success_total` (the router got a reply), and node errors on a
 * broadcast are not counted per upstream at all.
 */
import type { LogUnavailable, RouterTopology, TransactionLookup, TransactionsReport, TxLogRow, TxOutcome, TxResult } from "@sr/shared";
import {
  logLineFilter,
  logLineRegex,
  logql,
  regex,
  regexAlt,
  regexLiteral,
  WRITE_UNKNOWN_NOTE,
  type LogQL,
} from "@sr/shared";
import {
  attemptsOf,
  callFactsOf,
  FAILED_OUTCOMES,
  isRelayEnd,
  isSubscription,
  methodOf as methodOfEvent,
  methodsOf,
  nodeRefusalOf,
  RELAY_END,
  startMs as startOf,
} from "./relay-end.js";
import { readEnd, readStart, type ReadRange } from "./read-range.js";
import { ListReads, readList } from "./log-list.js";
import type { LokiClient } from "./loki-client.js";
import { StreamScope } from "./stream-scope.js";
import type { ConfigurationService } from "./configuration.js";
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

/**
 * Methods that submit a transaction, found by name as well as by the spec's
 * `stateful` flag: not every spec sets it - HYPERLIQUID's
 * `eth_sendRawTransaction` ends with `stateful: false`.
 */
export const TX_METHODS = [
  "eth_sendRawTransaction",
  "eth_sendTransaction",
  "sendTransaction",
  "sendrawtransaction",
  "broadcast_tx_sync",
  "broadcast_tx_async",
  "broadcast_tx_commit",
] as const;
const TX_METHOD_SET: ReadonlySet<string> = new Set(TX_METHODS);

/** A transaction: a request the spec marks a write, or one calling a transaction method by name. */
export const isTransaction = (stateful: boolean, methods: string[]): boolean => stateful || methods.some((m) => TX_METHOD_SET.has(m));
const FAILED_SET: ReadonlySet<string> = new Set(FAILED_OUTCOMES);

/**
 * The line filters that find a transaction's `relay_end`: a write by the spec
 * (`stateful:true`), or a transaction method by name - unlisted (`Default-`)
 * or inside a batch (`&`) too. The list's read and the chart's count share it,
 * as does the store's recording rule, `smartrouter_transactions:count1m`.
 */
const TX_METHOD_ALT = regexAlt(TX_METHODS.map(regexLiteral));
export const TX_EVENT_FILTER = logql`|= ${logLineFilter(RELAY_END)} |~ ${logLineRegex(regex`"stateful":true|"method":"([^"]*[&-])?(${TX_METHOD_ALT})[&"]`)}`;

/**
 * The transactions a node refused, `rejected` by `txResultOf`: an error reply,
 * or a normal reply that carries a refusal's code. The outcome is the event's
 * own, parsed: a transaction goes to every provider at once, so a try's
 * `node_error` sits in the line of an accepted one too.
 */
export const REJECTED_TX_PIPELINE = logql`${TX_EVENT_FILTER} | json outcome="outcome", tx_code="tx_code" | __error__="" | outcome="node_error" or (outcome="ok" and tx_code!="" and tx_code!="0")`;

/** What a transaction's `relay_end` says about how it ended - the fields the list and the chart both read. */
export interface TxEndFacts {
  /** The event's `outcome`. */
  outcome: string;
  /** A Cosmos node refused it inside a normal reply: a `tx_code` other than 0. */
  txRefused: boolean;
  /** The listener's interface: the router reads no code out of a gRPC reply. */
  apiInterface: string;
  /** `success` / `failure` where the send reply reports the on-chain result; "" otherwise. */
  txStatus?: string;
}

/**
 * A transaction's result from its `relay_end`: the one mapping the list's rows
 * and the chart's bars both use, so the two can't disagree. The list refines
 * three cases the chart's counts can't see: a subscription request the router
 * failed is `rejected` when a node refused it on a try, a router failure with
 * no try sent is `failed` (nothing reached a provider), and an outcome schema
 * 1 doesn't have is explained in its note.
 */
export function txResultOf(f: TxEndFacts): TxResult {
  if (f.outcome === "write_unknown") return "unknown";
  if (f.outcome === "node_error") return "rejected";
  // Only a write the router refused before sending it is proved not sent. Any
  // other failure came after a copy may have reached a provider, which may
  // have passed it on: the router can't tell (the error rulebook's R-L).
  if (f.outcome === "rejected_before_dispatch") return "failed";
  if (FAILED_SET.has(f.outcome)) return "unknown";
  if (f.outcome !== "ok") return "unknown";
  if (f.txRefused) return "rejected";
  // The router reads no code out of a gRPC reply: protobuf.
  if (f.apiInterface === "grpc" && !f.txStatus) return "unknown";
  if (f.txStatus === "failure") return "failed-on-chain";
  return "accepted";
}

export const NOTE = {
  replyNotLogged:
    "The node replied, but on this chain a refused transaction also gets a normal reply. The router doesn't log what the reply said, so the dashboard can't tell.",
  /** The Errors tab's `write-unknown` says the same. */
  writeUnknown: WRITE_UNKNOWN_NOTE,
  mayHaveRun:
    "No provider returned a usable answer, but the transaction was sent, so a provider may still have passed it on. The router can't tell.",
} as const;

/** Transactions one read returns; `more` says when the range holds older ones. */
export const TX_READ_CAP = 500;

/**
 * One row per transaction - a request the spec marks a write, or one calling
 * a transaction method - newest first, each from its `relay_end`; a request
 * without one in `lines` is no row. `index` resolves a request's chain from
 * the mounted config when the event names none.
 */
export function buildTxRows(lines: RouterLine[], index: UpstreamIndex): TxLogRow[] {
  const byGuid = new Map<string, RouterLine[]>();
  for (const l of lines) byGuid.set(l.guid, [...(byGuid.get(l.guid) ?? []), l]);

  const rows: TxLogRow[] = [];
  for (const [guid, unordered] of byGuid) {
    // Time order, not arrival order: each log level can be its own stream.
    const event = lastWhere([...unordered].sort((a, b) => a.tsMs - b.tsMs), isRelayEnd);
    const row = event ? rowOfEvent(event, guid, index) : null;
    if (row) rows.push(row);
  }
  return rows.sort((a, b) => b.time - a.time);
}

/** A transaction's row from its `relay_end` alone; null when the request isn't a transaction. */
function rowOfEvent(e: RouterLine, guid: string, index: UpstreamIndex): TxLogRow | null {
  if (!isTransaction(e.f.stateful === true, methodsOf(e))) return null;
  const attempts = attemptsOf(e);
  const outcome = str(e.f.outcome);
  const replied = attempts.find((a) => a.replied);
  const txCode = typeof e.f.tx_code === "number" ? e.f.tx_code : null;
  const rawStatus = str(e.f.tx_status);
  const txStatus = rawStatus === "success" || rawStatus === "failure" ? rawStatus : undefined;
  const result = txResultOf({ outcome, txRefused: txCode !== null && txCode !== 0, apiInterface: str(e.f.api_interface), txStatus });

  let txOutcome: TxOutcome = result;
  let error: TxLogRow["error"] = null;
  let note: string | null = null;
  if (outcome === "write_unknown") {
    note = NOTE.writeUnknown;
  } else if (outcome === "node_error") {
    error = { code: str(e.f.error_code) || "NODE_ERROR", message: scrubUrls(str(e.f.error)) };
  } else if (FAILED_SET.has(outcome)) {
    // A subscription request keeps a node's refusal on its try: the router
    // answers the client itself rather than pass the refusal through.
    const refusal = isSubscription(e) ? nodeRefusalOf(e) : null;
    if (refusal) txOutcome = "rejected";
    else if (!attempts.some((a) => a.outcome !== "skipped")) txOutcome = "failed";
    else if (result === "unknown") note = NOTE.mayHaveRun;
    error = refusal
      ? { code: refusal.code || "NODE_ERROR", message: scrubUrls(refusal.message) }
      : { code: str(e.f.error_code) || "NO_REPLY", message: scrubUrls(withoutGuid(str(e.f.error)) || "no upstream replied") };
  } else if (outcome === "ok" && result === "rejected") {
    // A Cosmos node refuses a transaction inside a normal reply; the router reads the code out of it.
    const space = str(e.f.tx_codespace);
    error = { code: space ? `${space}:${txCode}` : `code ${txCode}`, message: scrubUrls(str(e.f.tx_log)) || "the node refused the transaction" };
    if (replied) Object.assign(replied, { outcome: "failed", code: error.code, message: error.message });
  } else if (outcome === "ok" && result === "unknown") {
    note = NOTE.replyNotLogged;
    if (replied?.outcome === "ok") Object.assign(replied, { outcome: "no-result", note: "Responded; the response body isn't in the logs." });
  } else if (result === "unknown") {
    note = `The router ended it as "${outcome}", an outcome this dashboard doesn't know.`;
  }

  const chain = str(e.f.chain);
  const txHash = str(e.f.tx_hash).trim();
  // The chain's own words on a failure; a node URL in them is cut like any other.
  const txError = txStatus === "failure" ? scrubUrls(str(e.f.tx_error)).trim() : "";
  return {
    guid,
    time: Math.round(startOf(e)),
    ...(chain ? { spec: chain } : chainOf([e], attempts.map((a) => a.upstream), index)),
    method: methodOfEvent(e),
    attempts,
    answeredBy: str(e.f.served_by) || null,
    replyMs: typeof e.f.latency_ms === "number" ? Math.round(e.f.latency_ms) : null,
    outcome: txOutcome,
    error,
    note,
    ...(txHash ? { txHash } : {}),
    ...(txStatus ? { txStatus } : {}),
    ...(txError ? { txError } : {}),
    ...callFactsOf(e),
  };
}

/** Totals over the rows, by result. No success rate: a refused transaction is
 *  usually the client's own mistake (a used nonce, too little gas), so a rate
 *  over refusals would count those against the router. */
export function summarize(
  rows: TxLogRow[],
): Pick<TransactionsReport, "total" | "accepted" | "rejected" | "failed" | "failedOnChain"> {
  const count = (o: TxOutcome) => rows.filter((r) => r.outcome === o).length;
  const accepted = count("accepted");
  const rejected = count("rejected");
  const failed = count("failed");
  const failedOnChain = count("failed-on-chain");
  return {
    total: rows.length,
    accepted,
    rejected,
    failed,
    failedOnChain,
  };
}

function emptyReport(available: boolean, reason?: LogUnavailable): TransactionsReport {
  return { available, ...(reason ? { reason } : {}), total: 0, accepted: 0, rejected: 0, failed: 0, failedOnChain: 0, rows: [], more: false, nextBefore: null };
}

export class TransactionsService {
  constructor(
    private readonly loki: LokiClient | null,
    private readonly selector: LogQL,
    private readonly configSvc?: ConfigurationService,
    private readonly cap: number = TX_READ_CAP,
  ) {}

  private readonly reads = new ListReads<TxLogRow, TransactionsReport>();

  private routers(): RouterTopology[] {
    return this.configSvc?.getRouters() ?? [];
  }

  private streams?: StreamScope;
  /** The router's streams narrowed by their own labels (`StreamScope`), made on first use. */
  private scope(loki: LokiClient): StreamScope {
    return (this.streams ??= new StreamScope(loki, this.selector));
  }

  /**
   * One transaction by its request ID, its hash or the caller's request id,
   * as the same row the log shows, from its `relay_end` - read in the ID's
   * own minutes when it carries its second (v1.6.1 on), else in `range`
   * (`linesOfLookup`). `found` without a row: the value names a request that
   * isn't a transaction, or, with `noEnd`, one whose event the read did not
   * hold (`firstSeen`), so whether it is one isn't known yet. A value several
   * requests carry - a transaction sent again keeps its hash - answers with
   * the newest and how many there are.
   */
  async lookup(id: string, range: ReadRange): Promise<TransactionLookup> {
    const loki = this.loki;
    if (!loki) return { available: false, reason: "unconfigured", found: false, row: null };
    if (!LOOKUP_ID.test(id)) return { available: true, found: false, row: null };
    const lines = await linesOfLookup(loki, this.selector, id, range);
    if (lines === null) return { available: false, reason: "unreachable", found: false, row: null };
    const rows = buildTxRows(lines, new UpstreamIndex(this.routers()));
    const unended = lines.some(isRelayEnd) ? null : firstSeen(id, lines);
    return {
      available: true,
      found: lines.length > 0 || unended !== null,
      row: rows[0] ?? null,
      ...(unended ? { noEnd: true } : {}),
      ...(rows.length > 1 ? { matches: rows.length } : {}),
    };
  }

  /**
   * The newest transactions in `range`, ending at `before` when given (the
   * previous read's `nextBefore`). One on the seam between two reads can come
   * back in both; the client keeps it once, by GUID. One read scans at most
   * LOG_READ_BUDGET_BYTES of logs (`readStart`): on a busy deployment a long
   * range is read in parts, newest first, one per "Load older". One read per
   * list at a time on this process, its answer kept (`ListReads`); a poll of a
   * page window reads only what is new since the last (`readList`).
   */
  async report(range: ReadRange, spec?: string, routerId?: string, before?: number): Promise<TransactionsReport> {
    const loki = this.loki;
    if (!loki) return emptyReport(false, "unconfigured");
    const read = { startMs: range.startMs, endMs: range.endMs };
    const endMs = readEnd(range, before);
    if (endMs <= range.startMs) return { ...emptyReport(true), range: read };

    return this.reads.get(range, before, [spec, routerId], async (last) => {
      const routers = this.routers();
      // Where the streams carry the chain or the router as a label, read only theirs: exact, and
      // other chains' transactions stop filling the cap.
      const chain = routerId ? routers.find((r) => r.id === routerId)?.spec : spec;
      const scoped = await this.scope(loki).narrow(chain, routerId);
      const selector = scoped ?? this.selector;
      // A relay_end names its chain: a write by the spec, or a transaction
      // method by name - unlisted (`Default-`) or inside a batch (`&`) too.
      const eventNarrow = !scoped && chain && LABEL_TOKEN.test(chain) ? logql` |= ${logLineFilter(`"chain":"${chain}"`)}` : logql``;
      // The relay_end finder reads only those lines' streams where the log agent labels them.
      const events = await this.scope(loki).relayEnd(selector, range.startMs, endMs);
      const index = new UpstreamIndex(routers);
      const got = await readList(loki, selector, {
        // Every transaction is found by its relay_end, and read from it alone.
        finders: [{ query: logql`${events} ${TX_EVENT_FILTER}${eventNarrow}`, limit: this.cap }],
        cap: this.cap,
        rowsOf: (lines) => buildTxRows(lines, index),
        basis: JSON.stringify(routers),
        // At most LOG_READ_BUDGET_BYTES of logs per whole read: the older part of the range is the next read's.
        wholeFrom: (r) => readStart(loki, selector, r, r.endMs),
      }, { startMs: range.startMs, endMs }, last);
      if (got === null) return { report: emptyReport(false, "unreachable") };
      const { nextBefore } = got.read;
      if (!got.read.found) {
        return { report: { ...emptyReport(true), ...(nextBefore === null ? {} : { more: true, nextBefore }), range: read }, head: got.head };
      }

      let rows = got.read.rows;
      if (spec) rows = rows.filter((r) => onChain(r, spec));
      if (routerId) {
        const router = routers.find((r) => r.id === routerId);
        rows = router ? rows.filter((r) => ownRow(r, router, routers)) : [];
      }
      const unread = got.read.unread ? { unread: got.read.unread } : {};
      return {
        report: { available: true, ...summarize(rows), rows, ...unread, more: nextBefore !== null, nextBefore, range: read },
        head: got.head,
      };
    });
  }
}
