/**
 * Reading the router's own log lines (Loki). The router ends each request in
 * one `relay_end` event, which is an interface (relay-end.ts): the request
 * views find and read every request from it alone. The one other line they
 * read is the cross-validation quorum line, for the rule a request failed,
 * which the event does not carry; its wording is the router's, not an
 * interface, so it is in ROUTER_MSG (router-messages.ts), checked against the
 * releases the fleet runs. A request's other lines are read only by a look-up,
 * for when the request was first seen and on which chain, never by their text.
 */
import { guidMintedSecond, WINDOWS, type RouterTopology } from "@sr/shared";
import type { LokiClient, LokiLine } from "./loki-client.js";
import type { ReadRange } from "./read-range.js";

export interface RouterLine {
  tsMs: number;
  message: string;
  guid: string;
  f: Record<string, unknown>;
  /** The spec of the router that wrote it: its stream's `chain` label (the spec lower-cased), where the log agent sets one. */
  streamSpec?: string;
}

export function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

export function parseRouterLine({ tsMs, line, labels }: LokiLine): RouterLine | null {
  let f: Record<string, unknown>;
  try {
    f = JSON.parse(line) as Record<string, unknown>;
  } catch {
    return null; // panics and banners are not JSON
  }
  const message = str(f.message);
  const guid = str(f.GUID);
  if (!message || !guid) return null;
  const chain = labels?.chain?.trim();
  return chain ? { tsMs, message, guid, f, streamSpec: chain.toUpperCase() } : { tsMs, message, guid, f };
}

export const parseAll = (lines: LokiLine[]): RouterLine[] =>
  lines.map(parseRouterLine).filter((l): l is RouterLine => l !== null);

/** The method of a REST request whose path the collector masked. */
export const METHOD_REDACTED = "(path redacted)";

/**
 * Upstream URLs routinely carry API keys in the path, and router errors quote
 * them (`Post "https://…/v2/<key>": timeout`). Everywhere else the dashboard
 * masks a node URL to scheme+host; a message shown word for word gets the
 * same treatment.
 */
export function scrubUrls(message: string): string {
  return message.replace(/\b(https?|wss?|grpcs?):\/\/[^\s"'<>]+/gi, (url) => {
    try {
      const u = new URL(url);
      return `${u.protocol}//${u.host}`;
    } catch {
      return url.replace(/^([a-z]+:\/\/[^/\s"'<>?#]+).*/i, "$1");
    }
  });
}

/** What a request ID can be: the router's are decimal, a client's may be any
 *  plain token - nothing that could reach into the LogQL around it. */
export const REQUEST_ID = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * What a look-up takes: a request ID, a transaction hash (an EVM 0x hash is
 * 66 characters, a base58 Solana signature up to 88) or the caller's own
 * request id (up to 128). Plain characters only: none a JSON string escapes,
 * none that ends a LogQL raw string, so the value matches the line as written.
 */
export const LOOKUP_ID = /^[A-Za-z0-9_.:+=@-]{1,128}$/;

/** A request value spliced into a LogQL pattern (a chain's spec) must be a
 *  plain token: LogQL raw strings are backtick-quoted and can't escape one,
 *  so a backtick would end the string and let the rest run as LogQL. */
export const LABEL_TOKEN = /^[A-Za-z0-9_-]{1,64}$/;

/** A config value (an upstream's name) that can sit in a backtick-quoted
 *  LogQL string; one that can't is left out of the query, not spliced in. */
export const inRawString = (s: string) => !s.includes("`");

/** The event a v1.6.1 router ends every request with (relay-end.ts's isRelayEnd, which imports this file). */
const isEnd = (l: RouterLine) => l.f.event === "relay_end";

/**
 * Every line of the requests a look-up names, in a range: the request with
 * that ID, and every request whose `relay_end` carries it as its transaction
 * hash or as the caller's request id. Only the event names a request by those
 * two: another line carrying a `request_id` does not. Null when Loki didn't
 * answer.
 */
export async function linesOfRequest(
  loki: LokiClient,
  selector: string,
  id: string,
  fromMs: number,
  toMs: number,
): Promise<RouterLine[] | null> {
  const found = await loki.queryRange(
    `${selector} |= \`${id}\` |~ \`"(GUID|tx_hash|request_id)":"${escapeRe(id)}"\``,
    fromMs,
    toMs,
    1000,
    "forward",
  );
  if (found === null) return null;
  const lines = parseAll(found);
  // The requests the value names: by their ID, or by a hash or caller id on their relay_end.
  const names = (l: RouterLine) => l.guid === id || (isEnd(l) && (str(l.f.tx_hash) === id || str(l.f.request_id) === id));
  const named = new Set(lines.filter(names).map((l) => l.guid));
  return lines.filter((l) => named.has(l.guid));
}

/** A request's lines come after its GUID's second; the minute before is for a log store's clock behind the router's. */
export const MINTED_BEFORE_MS = 60_000;

/**
 * How long after its GUID's second a request's lines can come: until its
 * deadline, the router's processing budget - what REQUEST_SPAN_MS and
 * REPLY_SPAN_MS reason from. At the default 30 s the longest budget is 3
 * minutes (six times it, for a write, a hanging call or a call of 100 CU or
 * more; the largest spec `timeout_ms` is 180 s too), so 5 minutes leaves 2
 * for the truncated second and log shipping. A hanging call on a slow chain
 * can run longer (BTC's adds two 10-minute blocks): its relay_end is past
 * the span, so `linesOfLookup` reads the range for it.
 */
export const MINTED_SPAN_MS = 5 * 60_000;

/** The widest range a read may ask for (read-range.ts). */
const WIDEST_MS = WINDOWS["30d"].rangeSeconds * 1000;

/**
 * Every line of the requests a look-up names (`linesOfRequest`). A request
 * ID that carries its second (guidMintedSecond) is read there first,
 * whatever the range, and that read answers once it holds the request's
 * relay_end. Otherwise the range is read as before, except a 30-day one:
 * the second already says where the request is. A random GUID decodes to a
 * plausible second about 0.06% of the time, so a miss still reads the range.
 * A transaction hash or a caller's request id never decodes and reads the
 * range. Null when Loki didn't answer.
 */
export async function linesOfLookup(
  loki: LokiClient,
  selector: string,
  id: string,
  range: ReadRange,
  nowMs: number = Date.now(),
): Promise<RouterLine[] | null> {
  const sec = guidMintedSecond(id, nowMs / 1000);
  if (sec === null) return linesOfRequest(loki, selector, id, range.startMs, range.endMs);
  const minted = await linesOfRequest(loki, selector, id, sec * 1000 - MINTED_BEFORE_MS, sec * 1000 + MINTED_SPAN_MS);
  if (minted === null || minted.some(isEnd) || range.endMs - range.startMs >= WIDEST_MS) return minted;
  const ranged = await linesOfRequest(loki, selector, id, range.startMs, range.endMs);
  // Still running, or longer than the span: the range's lines, else what its minutes hold.
  if (ranged === null || ranged.length > 0) return ranged;
  return minted;
}

/**
 * When a request a look-up names was first seen, for one whose `relay_end` the
 * read did not hold: its earliest line with that ID, whatever the line says,
 * else - no line at all, as for a request in flight whose router logs at
 * `warn` - the second its ID was minted (v1.6.1 on), while that is at most
 * MINTED_SPAN_MS ago and the request can still be running. `lines` are its
 * lines, for its router's chain (`chainOf`). Null when neither says anything.
 */
export function firstSeen(id: string, lines: RouterLine[], nowMs: number = Date.now()): { time: number; lines: RouterLine[] } | null {
  const own = lines.filter((l) => l.guid === id).sort((a, b) => a.tsMs - b.tsMs);
  if (own.length) return { time: Math.round(own[0]!.tsMs), lines: own };
  const sec = guidMintedSecond(id, nowMs / 1000);
  return sec !== null && nowMs - sec * 1000 <= MINTED_SPAN_MS ? { time: sec * 1000, lines: [] } : null;
}

/** Array#findLast, which this repo's compile target doesn't have yet. */
export function lastWhere<T>(items: T[], pred: (x: T) => boolean): T | undefined {
  for (let i = items.length - 1; i >= 0; i--) {
    const x = items[i]!;
    if (pred(x)) return x;
  }
  return undefined;
}

/** A try the router called off, in the tabs' words (relay-end.ts's `attemptsOf`). */
export const CANCELLED_NOTE = "Cancelled: another attempt had already succeeded, or the client disconnected.";

/** The GUID suffix the router appends to its own errors. */
export function withoutGuid(message: string): string {
  return message.replace(/\s*\{GUID:[^}]*\}/g, "");
}

/** What the values file says about an upstream on one chain. */
export interface UpstreamInfo {
  spec: string;
  interfaces: string[];
}

/**
 * The values file's upstreams, keyed by chain AND name: one node name can
 * serve many chains, so a name alone never says which chain a request was on.
 */
export class UpstreamIndex {
  private readonly bySpecName = new Map<string, UpstreamInfo>();
  private readonly specsByName = new Map<string, Set<string>>();

  constructor(routers: RouterTopology[]) {
    for (const r of routers) {
      for (const n of r.nodes) {
        const key = `${r.spec}\u0000${n.name}`;
        const info = this.bySpecName.get(key) ?? { spec: r.spec, interfaces: [] };
        for (const e of n.endpoints) if (!info.interfaces.includes(e.interface)) info.interfaces.push(e.interface);
        this.bySpecName.set(key, info);
        this.specsByName.set(n.name, (this.specsByName.get(n.name) ?? new Set()).add(r.spec));
      }
    }
  }

  info(spec: string, name: string): UpstreamInfo | null {
    return this.bySpecName.get(`${spec}\u0000${name}`) ?? null;
  }

  /** The chains a request can be on: those serving every configured name it used. */
  chainsOf(names: Iterable<string>): string[] {
    let chains: string[] | null = null;
    for (const name of names) {
      const specs = this.specsByName.get(name);
      if (!specs) continue;
      chains = chains === null ? [...specs] : chains.filter((s) => specs.has(s));
    }
    return (chains ?? []).sort();
  }
}

/**
 * A request's chain when its `relay_end` names none: its router's - the
 * `chain` label the log agent puts on a router's stream - else the only chain
 * serving every upstream it used. `specs` lists the candidates when several do.
 */
export function chainOf(ordered: RouterLine[], names: string[], index: UpstreamIndex): { spec: string | null; specs?: string[] } {
  // A router serves one chain, and its stream carries it: a request still in flight names it too.
  const labelled = ordered.find((l) => l.streamSpec)?.streamSpec;
  if (labelled) return { spec: labelled };
  const chains = index.chainsOf(names);
  if (chains.length === 1) return { spec: chains[0]! };
  return chains.length > 1 ? { spec: null, specs: chains } : { spec: null };
}

/** Whether a row belongs to a chain: its own, or one of its candidates when the logs can't tell. */
export const onChain = (row: { spec: string | null; specs?: string[] }, spec: string) =>
  row.spec === spec || (row.spec === null && (row.specs?.includes(spec) ?? false));

/** A cache hit's upstream, as the router names it on `relay_end`. */
export const CACHED = "Cached";

/**
 * Whether a row belongs to a config router: on its chain, and sent to one of
 * its upstreams. A request sent nowhere (no upstream could be chosen, or the
 * cache answered it) is its router's only when no other router serves that chain.
 */
export function ownRow(
  row: { spec: string | null; specs?: string[]; attempts: { upstream: string }[] },
  router: RouterTopology,
  routers: RouterTopology[],
): boolean {
  if (!onChain(row, router.spec)) return false;
  const sent = row.attempts.filter((a) => a.upstream !== CACHED);
  if (!sent.length) return !routers.some((r) => r.id !== router.id && r.spec === router.spec);
  const own = new Set(router.nodes.map((n) => n.name));
  return sent.some((a) => own.has(a.upstream));
}

export const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** GUIDs per follow-up query - they go into one regex alternation. */
const GUID_BATCH = 100;

/** The lines `linesForGuids` read, and the requests whose batch Loki didn't answer. */
export interface GuidLines {
  lines: RouterLine[];
  /** GUIDs asked for whose lines never came back - none of theirs are in `lines`. */
  unread: string[];
}

/**
 * Every line of these requests whose message matches one of `messages`, from
 * `fromMs` to `toMs` (now by default). The GUIDs go out in batches; a batch
 * Loki didn't answer leaves its GUIDs in `unread` while the others' lines are
 * kept. Null only when no batch answered. Every batch may return a full
 * batch's lines, `perGuid` per request on average: a request with many tries
 * fits beside light ones however few GUIDs its batch holds, so a poll that
 * reads three requests reads them as whole as a read of a hundred.
 */
export async function linesForGuids(
  loki: LokiClient,
  selector: string,
  guids: string[],
  fromMs: number,
  messages: string[],
  perGuid: number,
  toMs: number = Date.now(),
): Promise<GuidLines | null> {
  // IDs read back out of log lines go into the next query: plain tokens only.
  const ids = guids.filter((g) => REQUEST_ID.test(g));
  const batches: string[][] = [];
  for (let i = 0; i < ids.length; i += GUID_BATCH) batches.push(ids.slice(i, i + GUID_BATCH));
  const pattern = messages.map(escapeRe).join("|");
  const results = await Promise.all(
    batches.map((batch) =>
      loki.queryRange(
        `${selector} |~ \`"GUID":"(${batch.join("|")})"\` |~ \`${pattern}\``,
        fromMs,
        toMs,
        GUID_BATCH * perGuid,
        "forward",
      ),
    ),
  );
  if (batches.length && results.every((r) => r === null)) return null;
  return {
    lines: parseAll(results.flatMap((r) => r ?? [])),
    unread: batches.filter((_, i) => results[i] === null).flat(),
  };
}
