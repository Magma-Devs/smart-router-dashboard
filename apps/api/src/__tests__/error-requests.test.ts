import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../app.js";
import { buildErrorRows, ErrorRequestsService } from "../services/error-requests.js";
import { LOG_READ_BUDGET_BYTES, readRange, readStart, UNSIZED_READ_SPAN_MS } from "../services/read-range.js";
import type { RouterTopology } from "@sr/shared";
import { MINTED_SPAN_MS, onChain, ownRow, parseRouterLine, scrubUrls, UpstreamIndex, type RouterLine, type UpstreamInfo } from "../services/router-log.js";
import type { LokiClient, LokiLine } from "../services/loki-client.js";
import type { ConfigurationService } from "../services/configuration.js";
import { selectorMatches } from "./label-matchers.js";

/* Router log lines as a live router wrote them (smart-router :main,
   2026-09-27), cut down to the fields they carry. Real captures unless the
   comment says otherwise. Each request's relay_end, which ends it, is in
   ENDS: the list reads a request from it alone, and its other lines - the
   arrival, the choice of upstreams, the per-try lines - change nothing. */
const at = (tsMs: number, fields: Record<string, string>): LokiLine => ({ tsMs, line: JSON.stringify(fields) });
/** A request's `relay_end`, as the router writes it at the request's end (smart-router's docs/RELAY-END-EVENT.md). */
const ev = (tsMs: number, fields: Record<string, unknown>): LokiLine => ({
  tsMs,
  line: JSON.stringify({ level: "info", event: "relay_end", schema: 1, stateful: false, api_interface: "jsonrpc", is_batch: false, error: "", error_code: "", selection: "stateless", ...fields, message: "relay_end" }),
});
const RECEIVED = "Consumer received a new JSON-RPC request";
const DECIDE = "[StateMachine] policy.Decide";
const struct = (name: string, group: string) => `{ProviderAddress:${name} ProviderReputationSummary:0 ProviderStake:0 ProviderGroup:${group}}`;
const PRUNED_1000 = "Block 1000 cleaned up, does not exist on node. First available block: 450467753";
const RATE_LIMITED = "HTTP 429: Disallowed status code error (429), retry after 10s";

// Solana getBlock: sol-publicnode had pruned the block → retry → sol-solana-labs answered.
const PRUNED_THEN_OK = [
  at(1000, { GUID: "2933472877181550523", path: "/", body: '{"jsonrpc":"2.0","id":1,"method":"getBlock","params":[1000,{"transactionDetails":"none"}]}', message: RECEIVED }),
  at(1009, { GUID: "2933472877181550523", chosenProviders: "sol-publicnode", stateful: "0", message: "Choosing providers" }),
  at(1119, { GUID: "2933472877181550523", error: PRUNED_1000, error_name: "CHAIN_STATE_PRUNED", retryable: "true", chain_error_message: PRUNED_1000, chain_id: "SOLANA", provider: struct("sol-publicnode", "publicnode"), message: "received node error reply from provider" }),
  at(1120, { GUID: "2933472877181550523", Error: PRUNED_1000, provider: struct("sol-publicnode", "publicnode"), Request: "getBlock", message: "Relay received a node error" }),
  at(1120, { GUID: "2933472877181550523", action: "retry", reason: "Default", batchNumber: "1", message: DECIDE }),
  at(1121, { GUID: "2933472877181550523", chosenProviders: "sol-solana-labs", stateful: "0", message: "Choosing providers" }),
];

// Solana getSlot: sol-solana-labs answered HTTP 429 → retry → sol-publicnode answered.
const RATE_LIMITED_THEN_OK = [
  at(2000, { GUID: "15972212763463815960", path: "/", body: '{"jsonrpc":"2.0","id":1,"method":"getSlot"}', message: RECEIVED }),
  at(2000, { GUID: "15972212763463815960", chosenProviders: "sol-solana-labs", stateful: "0", message: "Choosing providers" }),
  at(2064, { GUID: "15972212763463815960", endpoint: "sol-solana-labs", error: RATE_LIMITED, latency: "63.978875ms", message: "direct RPC relay failed in goroutine" }),
  at(2064, { GUID: "15972212763463815960", error: RATE_LIMITED, error_name: "NODE_RATE_LIMITED", retryable: "true", chain_id: "SOLANA", provider: "sol-solana-labs", message: "could not send relay to provider" }),
  at(2064, { GUID: "15972212763463815960", action: "retry", reason: "Default", batchNumber: "1", message: DECIDE }),
  at(2065, { GUID: "15972212763463815960", chosenProviders: "sol-publicnode", stateful: "0", message: "Choosing providers" }),
];

// Solana getBlock: pruned → retry → 429 → retry → no one left.
const ERROR_REPLY = [
  at(3000, { GUID: "7523410479464486944", path: "/", body: '{"jsonrpc":"2.0","id":1,"method":"getBlock","params":[13000]}', message: RECEIVED }),
  at(3000, { GUID: "7523410479464486944", chosenProviders: "sol-publicnode", stateful: "0", message: "Choosing providers" }),
  at(3085, { GUID: "7523410479464486944", error_name: "CHAIN_STATE_PRUNED", chain_error_message: "Block 13000 cleaned up, does not exist on node. First available block: 450476234", chain_id: "SOLANA", provider: struct("sol-publicnode", "publicnode"), message: "received node error reply from provider" }),
  at(3085, { GUID: "7523410479464486944", Error: "Block 13000 cleaned up, does not exist on node. First available block: 450476234", provider: struct("sol-publicnode", "publicnode"), Request: "getBlock", message: "Relay received a node error" }),
  at(3085, { GUID: "7523410479464486944", action: "retry", reason: "Default", batchNumber: "1", message: DECIDE }),
  at(3086, { GUID: "7523410479464486944", chosenProviders: "sol-solana-labs", stateful: "0", message: "Choosing providers" }),
  at(3161, { GUID: "7523410479464486944", endpoint: "sol-solana-labs", error: RATE_LIMITED, message: "direct RPC relay failed in goroutine" }),
  at(3161, { GUID: "7523410479464486944", error: RATE_LIMITED, error_name: "NODE_RATE_LIMITED", chain_id: "SOLANA", provider: "sol-solana-labs", message: "could not send relay to provider" }),
  at(3162, { GUID: "7523410479464486944", action: "retry", reason: "Default", batchNumber: "2", message: DECIDE }),
  at(3162, { GUID: "7523410479464486944", batchNumber: "2", message: "Circuit breaker: all providers exhausted, stopping" }),
];

// ETH1 eth_gasPrice, captured whole: eth-mevblocker never answered; eth-tenderly
// was passed over (154 blocks behind), then - no one else left - sent to anyway,
// and its TLS handshake timed out. eth-mevblocker's try was cut off at the
// router's 30 s processing timeout.
// Six of these lines share one millisecond, at three log levels (three Loki
// streams): only the fraction puts them in order.
const TLS_TIMEOUT = 'http request failed: Post "https://mainnet.gateway.tenderly.co": net/http: TLS handshake timeout: Network operation timed out connecting to provider';
const DEADLINE = 'http request failed: Post "https://rpc.mevblocker.io": context deadline exceeded: Caller\'s context.Context deadline expired before the relay completed (can fire at any layer - consumer request timeout, processing timeout, subrequest timeout)';
const G = "14201510179726267290";
const BEHIND = { endpoint: "eth-tenderly", endpointLatest: "26069373", chainTip: "26069527", lag: "154", threshold: "10", source: "endpointtip_store" };
const FAILED = [
  at(4000, { GUID: G, path: "/", body: '{"jsonrpc":"2.0","id":1,"method":"eth_gasPrice"}', message: RECEIVED }),
  at(4000.557, { GUID: G, chosenProviders: "eth-mevblocker", stateful: "0", message: "Choosing providers" }),
  at(5010.6483, { GUID: G, chosenProviders: "eth-tenderly", stateful: "0", message: "Choosing providers" }),
  at(5010.7881, { GUID: G, ...BEHIND, message: "skipping endpoint due to consistency check" }),
  at(5011.1101, { GUID: G, fallbackProviders: "eth-tenderly", message: "all selectable providers failed consistency validation; serving from stale fallback" }),
  at(5011.1882, { GUID: G, chosenProviders: "eth-tenderly", stateful: "0", message: "Choosing providers" }),
  at(5011.2253, { GUID: G, ...BEHIND, message: "skipping endpoint due to consistency check" }),
  at(5011.2471, { GUID: G, promotedEndpoints: "1", message: "consistency fallback accepted stale endpoint batch" }),
  at(6007.3871, { GUID: G, batchNumber: "3", stillInFlight: "2", message: "Circuit breaker: all providers exhausted, stopping new attempts - relays already in flight may still answer" }),
  at(15232.087, { GUID: G, endpoint: "eth-tenderly", error: TLS_TIMEOUT, latency: "10.210899797s", message: "direct RPC relay failed in goroutine" }),
  at(15232.8483, { GUID: G, error: TLS_TIMEOUT, error_code: "1001", error_name: "PROTOCOL_CONNECTION_TIMEOUT", retryable: "true", chain_id: "ETH1", provider: "eth-tenderly", message: "could not send relay to provider" }),
  at(15233.186, { GUID: G, action: "retry", reason: "Default", batchNumber: "3", message: DECIDE }),
  at(34272.1817, { GUID: G, endpoint: "eth-mevblocker", error: DEADLINE, latency: "30.001915013s", message: "direct RPC relay failed in goroutine" }),
];

// A 1.5.x router writes only "Relay received a node error": the error's text,
// no code. Built from PRUNED_THEN_OK without the classified line.
const NO_CODE = PRUNED_THEN_OK.filter((l) => !l.line.includes("received node error reply from provider"))
  .map((l) => ({ tsMs: l.tsMs + 500, line: l.line.replace("2933472877181550523", "555") }));

// ETH1 eth_getLogs over an archive range: eth-publicnode refused it, and the
// router judged the error not retryable - one try, no retry.
const ARCHIVE_REFUSED = "Archive requests require a personal token. Get one at: https://www.allnodes.com/[redacted]";
const NON_RETRYABLE = [
  at(5000, { GUID: "1798399298462960308", path: "/", body: '{"jsonrpc":"2.0","id":1,"method":"eth_getLogs","params":[{"fromBlock":"0x1","toBlock":"latest"}]}', message: RECEIVED }),
  at(5000.4033, { GUID: "1798399298462960308", chosenProviders: "eth-publicnode", stateful: "0", message: "Choosing providers" }),
  at(5081.094, {
    GUID: "1798399298462960308",
    error: ARCHIVE_REFUSED,
    error_name: "USER_INVALID_PARAMS",
    error_category: "external",
    retryable: "false",
    chain_error_message: ARCHIVE_REFUSED,
    chain_id: "ETH1",
    provider: struct("eth-publicnode", "publicnode"),
    message: "received node error reply from provider",
  }),
  at(5081.156, { GUID: "1798399298462960308", Error: ARCHIVE_REFUSED, provider: struct("eth-publicnode", "publicnode"), Request: "eth_getLogs", message: "Relay received a node error" }),
];

// Solana getSlot sent to two upstreams at once: the router called
// sol-solana-labs' try off. Built from the shapes of the captured lines;
// nothing went wrong, so never a row.
const CANCELED = 'http request failed: Post "https://api.mainnet-beta.solana.com": context canceled: Request context was canceled (client disconnect or relay race resolved)';
const CALLED_OFF = [
  at(9000, { GUID: "444", body: '{"jsonrpc":"2.0","id":1,"method":"getSlot"}', message: RECEIVED }),
  at(9000.5, { GUID: "444", chosenProviders: "sol-solana-labs,sol-publicnode", stateful: "0", message: "Choosing providers" }),
  at(9081, { GUID: "444", endpoint: "sol-solana-labs", error: CANCELED, message: "direct RPC relay failed in goroutine" }),
  at(9081.2, { GUID: "444", error: CANCELED, error_name: "PROTOCOL_CONTEXT_CANCELED", retryable: "false", chain_id: "SOLANA", provider: "sol-solana-labs", message: "could not send relay to provider" }),
];

// One of the router's own relays (a health check): no arrival, and
// "[-] failed sending init relay" once its tries ran out. Built from the shape
// of the lines captured on 2026-09-28, while the host's network was down.
const INIT_RELAY = [
  at(8000, { GUID: "9201381641782795540", chosenProviders: "sol-publicnode", stateful: "0", message: "Choosing providers" }),
  at(8100, { GUID: "9201381641782795540", error: "dial tcp: lookup solana-rpc.publicnode.com: no such host", error_name: "UNKNOWN_ERROR", retryable: "true", chain_id: "SOLANA", provider: "sol-publicnode", message: "could not send relay to provider" }),
  at(8101, { GUID: "9201381641782795540", chainID: "SOLANA", APIInterface: "jsonrpc", message: "[-] failed sending init relay" }),
];

// A read that went fine - never a row.
const NOT_RETRIED = [
  at(6000, { GUID: "13101775707732352358", body: '{"jsonrpc":"2.0","id":1,"method":"getSlot"}', message: RECEIVED }),
  at(6000, { GUID: "13101775707732352358", chosenProviders: "sol-solana-labs", stateful: "0", message: "Choosing providers" }),
];

// Each request's relay_end, with the facts its lines hold and how it ended.
const ENDS = [
  ev(1243, {
    GUID: "2933472877181550523", method: "getBlock", chain: "SOLANA", outcome: "ok", stop_reason: "Success", served_by: "sol-solana-labs", status: 200, has_reply: true, latency_ms: 243,
    attempts: [
      { upstream: "sol-publicnode", outcome: "node_error", error_code: "CHAIN_STATE_PRUNED", message: PRUNED_1000, retryable: true, batch: 0, sent_ms: 9, latency_ms: 110, returned_to_client: false },
      { upstream: "sol-solana-labs", outcome: "ok", error_code: "", message: "", batch: 1, sent_ms: 121, latency_ms: 122, returned_to_client: true },
    ],
  }),
  ev(2158, {
    GUID: "15972212763463815960", method: "getSlot", chain: "SOLANA", outcome: "ok", stop_reason: "Success", served_by: "sol-publicnode", status: 200, has_reply: true, latency_ms: 158,
    attempts: [
      { upstream: "sol-solana-labs", outcome: "rate_limited", error_code: "NODE_RATE_LIMITED", message: RATE_LIMITED, retryable: true, batch: 0, sent_ms: 0, latency_ms: 64, returned_to_client: false },
      { upstream: "sol-publicnode", outcome: "ok", error_code: "", message: "", batch: 1, sent_ms: 65, latency_ms: 93, returned_to_client: true },
    ],
  }),
  ev(34271.6469, {
    GUID: G, method: "eth_gasPrice", chain: "ETH1", outcome: "no_answer", stop_reason: "ProcessingTimeout", served_by: "", status: 504, has_reply: false, latency_ms: 30271.6469,
    error_code: "PROTOCOL_CONNECTION_TIMEOUT", error: `failed relay, insufficient results ErrMsg: ${TLS_TIMEOUT} {GUID:${G}}`,
    skipped: [{ upstream: "eth-tenderly", lag: 154, threshold: 10, batch: 1 }],
    attempts: [
      { upstream: "eth-mevblocker", outcome: "timeout", error_code: "PROTOCOL_CONTEXT_DEADLINE", message: DEADLINE, retryable: true, batch: 0, sent_ms: 1, latency_ms: 30271, returned_to_client: false },
      { upstream: "eth-tenderly", outcome: "timeout", error_code: "PROTOCOL_CONNECTION_TIMEOUT", message: TLS_TIMEOUT, retryable: true, batch: 2, sent_ms: 1011, latency_ms: 10221, stale_fallback: true, returned_to_client: false },
    ],
  }),
  ev(5097.95, {
    GUID: "1798399298462960308", method: "eth_getLogs", chain: "ETH1", outcome: "node_error", stop_reason: "NonRetryableNodeError", served_by: "eth-publicnode", status: 403, has_reply: true, latency_ms: 97.95,
    error_code: "USER_INVALID_PARAMS", error: ARCHIVE_REFUSED,
    attempts: [{ upstream: "eth-publicnode", outcome: "node_error", error_code: "USER_INVALID_PARAMS", message: ARCHIVE_REFUSED, retryable: false, batch: 0, sent_ms: 0, latency_ms: 81, returned_to_client: true }],
  }),
  ev(9080, {
    GUID: "444", method: "getSlot", chain: "SOLANA", outcome: "ok", stop_reason: "Success", served_by: "sol-publicnode", status: 200, has_reply: true, latency_ms: 80,
    attempts: [
      { upstream: "sol-solana-labs", outcome: "cancelled", error_code: "PROTOCOL_CONTEXT_CANCELED", message: CANCELED, retryable: false, batch: 0, sent_ms: 0, latency_ms: 81, returned_to_client: false },
      { upstream: "sol-publicnode", outcome: "ok", error_code: "", message: "", batch: 0, sent_ms: 0, latency_ms: 80, returned_to_client: true },
    ],
  }),
  ev(6093, { GUID: "13101775707732352358", method: "getSlot", chain: "SOLANA", outcome: "ok", stop_reason: "Success", served_by: "sol-solana-labs", status: 200, has_reply: true, latency_ms: 93 }),
];
const endOf = (guid: string) => ENDS.filter((l) => l.line.includes(`"GUID":"${guid}"`));

const UPSTREAMS: Record<string, UpstreamInfo> = {
  "sol-publicnode": { spec: "SOLANA", interfaces: ["jsonrpc"] },
  "sol-solana-labs": { spec: "SOLANA", interfaces: ["jsonrpc"] },
  "eth-mevblocker": { spec: "ETH1", interfaces: ["jsonrpc"] },
  "eth-tenderly": { spec: "ETH1", interfaces: ["jsonrpc"] },
  "eth-publicnode": { spec: "ETH1", interfaces: ["jsonrpc"] },
};
const parse = (ls: LokiLine[]) => ls.map(parseRouterLine).filter((l): l is RouterLine => l !== null);
/** An index of one single-node router per upstream - the fixtures' names are each on one chain. */
const indexOf = (ups: Record<string, UpstreamInfo>) =>
  new UpstreamIndex(
    Object.entries(ups).map(([name, u]) => ({ id: name, spec: u.spec, nodes: [{ name, endpoints: u.interfaces.map((i) => ({ interface: i })) }] })) as unknown as RouterTopology[],
  );
const rowsOf = (ls: LokiLine[]) => buildErrorRows(parse(ls), indexOf(UPSTREAMS));
const ALL = [...PRUNED_THEN_OK, ...RATE_LIMITED_THEN_OK, ...ERROR_REPLY, ...FAILED, ...NO_CODE, ...NON_RETRYABLE, ...CALLED_OFF, ...INIT_RELAY, ...NOT_RETRIED];

describe("a request is read from its relay_end alone", () => {
  const everyRow = (ls: LokiLine[]) => buildErrorRows(parse(ls), indexOf(UPSTREAMS), true);

  it("the router's other lines change no row: every line, or the relay_end lines alone, read the same", () => {
    expect(rowsOf([...ALL, ...ENDS])).toEqual(rowsOf(ENDS));
    expect(everyRow([...ALL, ...ENDS])).toEqual(everyRow(ENDS));
    // In any order the log streams hand them over.
    expect(rowsOf([...ALL, ...ENDS].reverse())).toEqual(rowsOf(ENDS));
  });

  it("a row per request that hit an error, newest first; one that went fine, or only called a try off, is not a row", () => {
    expect(rowsOf(ENDS).map((r) => r.guid)).toEqual(["1798399298462960308", G, "15972212763463815960", "2933472877181550523"]);
    // A look-up keeps every request with an event.
    expect(everyRow(ENDS).map((r) => [r.guid, r.result])).toEqual([
      ["444", "ok"], ["13101775707732352358", "ok"], ["1798399298462960308", "error-reply"], [G, "failed"], ["15972212763463815960", "recovered"], ["2933472877181550523", "recovered"],
    ]);
  });

  it("each row's time, method, tries and write flag are the event's: its time less latency_ms, method, attempts, stateful", () => {
    expect(rowsOf(ENDS).find((r) => r.guid === "2933472877181550523")).toMatchObject({
      time: 1000,
      spec: "SOLANA",
      method: "getBlock",
      attempts: [
        { upstream: "sol-publicnode", batch: 0, outcome: "failed", atMs: 9, endMs: 119 },
        { upstream: "sol-solana-labs", batch: 1, outcome: "ok", replied: true, atMs: 121, endMs: 243 },
      ],
      result: "recovered",
      retried: true,
    });
  });

  it("a request without its relay_end is no row: the list shows it once it ends", () => {
    expect(rowsOf(ALL)).toEqual([]);
    expect(everyRow(ALL)).toEqual([]);
  });

  it("a keyed upstream URL in a try's message keeps only its scheme and host", () => {
    const keyed = endOf("15972212763463815960").map((l) => ({ ...l, line: l.line.replace(RATE_LIMITED, 'Post \\"https://solana.example.com/v2/SECRETKEY123?x=1\\": timeout') }));
    const message = rowsOf(keyed)[0]?.attempts[0]?.message ?? "";
    expect(message).not.toContain("SECRETKEY123");
    expect(message).toContain("https://solana.example.com");
  });
});

describe("scrubUrls", () => {
  it("keeps scheme and host, drops path and query, for every scheme a node URL uses", () => {
    expect(scrubUrls('Post "https://a.example.com/v2/KEY": x')).toBe('Post "https://a.example.com": x');
    expect(scrubUrls("dial wss://b.example.com:8546/ws/KEY failed")).toBe("dial wss://b.example.com:8546 failed");
    expect(scrubUrls("grpcs://c.example.com:443/path")).toBe("grpcs://c.example.com:443");
    expect(scrubUrls("no url here")).toBe("no url here");
  });
});

/** A Loki stub that applies a query's own line filters, as regexes and substrings, newest first up to the limit. */
function filteringLoki(lines: LokiLine[], relayEnd: boolean | null = null) {
  const queries: string[] = [];
  const loki = {
    async labelValues() { return null; }, async hasStreams() { return relayEnd; }, async volume() { return 0; },
    async queryRange(query: string, startMs: number, endMs: number, limit: number) {
      queries.push(query);
      const filters = [...query.matchAll(/(\|~|!~|\|=|!=) (`[^`]*`|"[^"]*")/g)].map(([, op, q]) => ({ op, text: q!.slice(1, -1) }));
      const keep = (line: string) => filters.every(({ op, text }) =>
        op === "|=" ? line.includes(text) : op === "!=" ? !line.includes(text) : op === "|~" ? new RegExp(text).test(line) : !new RegExp(text).test(line));
      return lines
        .filter((l) => l.tsMs >= startMs && l.tsMs < endMs && keep(l.line))
        .sort((a, b) => b.tsMs - a.tsMs)
        .slice(0, limit);
    },
  } as unknown as LokiClient;
  return { loki, queries };
}

/** A recent request ID: the router's (v1.6.1 on) carries the second it was minted in its top 32 bits. */
const mintedAgo = (ms: number) => ((BigInt(Math.floor((Date.now() - ms) / 1000)) << 32n) | 12345n).toString();

describe("ErrorRequestsService", () => {
  const node = (name: string) => ({ name, endpoints: [{ interface: "jsonrpc" }] });
  const configSvc = {
    getRouters: () => [
      { id: "sol", spec: "SOLANA", nodes: [node("sol-publicnode"), node("sol-solana-labs")] },
      { id: "eth", spec: "ETH1", nodes: [node("eth-mevblocker"), node("eth-tenderly"), node("eth-publicnode")] },
    ],
  } as unknown as ConfigurationService;
  const LINES = [...PRUNED_THEN_OK, ...RATE_LIMITED_THEN_OK, ...FAILED, ...NON_RETRYABLE, ...CALLED_OFF, ...NOT_RETRIED, ...ENDS];
  const RANGE = { startMs: 0, endMs: 100_000 };

  it("finds requests by their relay_end, and reads no other line of them", async () => {
    const { loki, queries } = filteringLoki(LINES);
    const r = await new ErrorRequestsService(loki, '{service="router"}', configSvc).report(RANGE);
    expect(queries).toHaveLength(1);
    expect(queries[0]).toContain('|= `"event":"relay_end"`');
    expect(r).toMatchObject({ available: true, more: false, nextBefore: null });
    expect(r.rows.map((x) => [x.method, x.result])).toEqual([
      ["eth_getLogs", "error-reply"], ["eth_gasPrice", "failed"], ["getSlot", "recovered"], ["getBlock", "recovered"],
    ]);
  });

  it("where the log agent labels relay_end lines, the finder reads only their streams", async () => {
    const { loki, queries } = filteringLoki(LINES, true);
    const r = await new ErrorRequestsService(loki, '{service="router"}', configSvc).report(RANGE);
    expect(queries).toHaveLength(1);
    expect(queries[0]).toMatch(/^\{service="router", relay_end="1"\} \|= `"event":"relay_end"`/);
    expect(r.rows).toHaveLength(4);
  });

  it("a chain or a config router narrows the read to the chain the event names, and keeps only its own requests", async () => {
    const { loki, queries } = filteringLoki(LINES);
    const svc = new ErrorRequestsService(loki, '{service="router"}', configSvc);
    expect((await svc.report(RANGE, "ETH1")).rows.map((x) => x.method)).toEqual(["eth_getLogs", "eth_gasPrice"]);
    expect(queries[0]).toContain('|= `"chain":"ETH1"`');
    expect((await svc.report(RANGE, undefined, "sol")).rows.map((x) => x.method)).toEqual(["getSlot", "getBlock"]);
  });

  it("reads the newest first, and says where to read on for the older ones", async () => {
    const { loki } = filteringLoki(LINES);
    const svc = new ErrorRequestsService(loki, '{service="router"}', configSvc, 2);
    const first = await svc.report(RANGE);
    expect(first.rows.map((x) => x.method)).toEqual(["eth_getLogs", "eth_gasPrice"]);
    expect(first.more).toBe(true);
    // The finder stopped at its limit: the next read ends just past the oldest
    // line it read, so that line is read again and nothing between is lost.
    expect(first.nextBefore).toBeCloseTo(5097.951, 6);
    const seen = new Map(first.rows.map((x) => [x.guid, x.method]));
    let before = first.nextBefore;
    for (let n = 0; n < 5 && before !== null; n++) {
      const older = await svc.report(RANGE, undefined, undefined, before);
      for (const x of older.rows) seen.set(x.guid, x.method);
      before = older.nextBefore;
    }
    expect(before).toBeNull();
    expect([...seen.values()]).toEqual(["eth_getLogs", "eth_gasPrice", "getSlot", "getBlock"]);
  });

  it("an exact range reads only that range", async () => {
    const { loki } = filteringLoki(LINES);
    const r = await new ErrorRequestsService(loki, '{service="router"}', configSvc).report({ startMs: 1500, endMs: 2500 });
    expect(r.rows.map((x) => x.method)).toEqual(["getSlot"]);
  });

  it("looks one request up by its ID - a request that went fine too", async () => {
    const { loki, queries } = filteringLoki(LINES);
    const svc = new ErrorRequestsService(loki, '{service="router"}', configSvc);
    expect((await svc.lookup("15972212763463815960", RANGE)).row).toMatchObject({ method: "getSlot", result: "recovered", retried: true });
    expect(queries.at(-1)).toBe('{service="router"} |= `15972212763463815960` |~ `"(GUID|tx_hash|request_id)":"15972212763463815960"`');
    // Nothing failed on the way: answered, not "recovered".
    expect((await svc.lookup("13101775707732352358", RANGE)).row).toMatchObject({ method: "getSlot", result: "ok", retried: false });
    expect(await svc.lookup("999", RANGE)).toEqual({ available: true, row: null, transaction: null });
  });

  it("a request whose relay_end the read doesn't hold is a row with no end: when it was first seen, its router's chain, no method and no tries", async () => {
    // Its lines so far, on a stream the log agent labelled with its router's chain.
    const inFlight = PRUNED_THEN_OK.map((l) => ({ ...l, labels: { chain: "solana" } }));
    const { loki } = filteringLoki(inFlight);
    const r = await new ErrorRequestsService(loki, '{service="router"}', configSvc).lookup("2933472877181550523", RANGE);
    expect(r.row).toEqual({
      guid: "2933472877181550523", time: 1000, spec: "SOLANA", method: "unknown", attempts: [], result: "unknown",
      resolvedBy: null, retried: false, stopReason: null, exhausted: false, totalMs: null, error: null, errorCode: null,
    });
    // Without that label its chain is not known: a `chain_id` on one of its other lines is not read.
    const unlabelled = await new ErrorRequestsService(filteringLoki(PRUNED_THEN_OK).loki, '{service="router"}', configSvc).lookup("2933472877181550523", RANGE);
    expect(unlabelled.row).toMatchObject({ spec: null, result: "unknown" });
  });

  it("with no line at all, an ID minted within the processing budget is a request in flight; an older one is not found", async () => {
    const { loki } = filteringLoki([]);
    const svc = new ErrorRequestsService(loki, '{service="router"}', configSvc);
    const recent = mintedAgo(10_000);
    expect((await svc.lookup(recent, RANGE)).row).toMatchObject({ guid: recent, result: "unknown", method: "unknown", attempts: [], spec: null });
    expect((await svc.lookup(recent, RANGE)).row?.time).toBe(Math.floor((Date.now() - 10_000) / 1000) * 1000);
    expect((await svc.lookup(mintedAgo(MINTED_SPAN_MS + 60_000), RANGE)).row).toBeNull();
  });

  it("a caller's id or a hash names a request on its relay_end only", async () => {
    // A line other than the event carrying the caller's id: not how the look-up names a request.
    const named = [at(1000, { GUID: "321", request_id: "client-7", message: "some line" })];
    const { loki } = filteringLoki(named);
    const svc = new ErrorRequestsService(loki, '{service="router"}', configSvc);
    expect((await svc.lookup("client-7", RANGE)).row).toBeNull();
    const ended = [...named, ev(1050, { GUID: "321", request_id: "client-7", method: "getSlot", chain: "SOLANA", outcome: "ok", served_by: "sol-publicnode", latency_ms: 50 })];
    expect((await new ErrorRequestsService(filteringLoki(ended).loki, '{service="router"}', configSvc).lookup("client-7", RANGE)).row).toMatchObject({ guid: "321", result: "ok" });
  });

  it("an ID that could reach into the query is never sent", async () => {
    const { loki, queries } = filteringLoki(LINES);
    const r = await new ErrorRequestsService(loki, '{service="router"}', configSvc).lookup('1"} |= `x', RANGE);
    expect(r).toEqual({ available: true, row: null, transaction: null });
    expect(queries).toEqual([]);
  });

  it("a failed cross-validation reads its quorum line; a batch of those Loki doesn't answer leaves its requests without their rule, never out", async () => {
    // 150 requests the providers disagreed on - more than one follow-up batch of GUIDs holds.
    const many = Array.from({ length: 150 }, (_, i) => {
      const g = String(700_000 + i);
      return [
        at(40_000 + i * 10, { GUID: g, agreementThreshold: 2, successCount: 3, nodeErrorCount: 0, failureReason: "no-agreement", message: "cross-validation failed: successful responses did not reach a diverse quorum" }),
        ev(40_005 + i * 10, {
          GUID: g, method: "eth_blockNumber", chain: "ETH1", outcome: "no_answer", selection: "cross_validation", stop_reason: "CrossValidation", latency_ms: 5,
          error_code: "PROTOCOL_HASH_CONSENSUS_ERROR", error: "no quorum",
          attempts: [{ upstream: "eth-tenderly", outcome: "ok", batch: 0, sent_ms: 0, latency_ms: 4, returned_to_client: false }],
        }),
      ];
    }).flat();
    const { loki, queries } = filteringLoki(many);
    // The second batch holds the 50 oldest: 700000..700049.
    const late = {
      async labelValues() { return null; }, async hasStreams() { return null; }, async volume() { return 0; },
      queryRange: (query: string, ...rest: [number, number, number, "forward" | "backward"]) =>
        query.includes('"GUID":"(') && query.includes("|700000)") ? Promise.resolve(null) : loki.queryRange(query, ...rest),
    } as unknown as LokiClient;
    const r = await new ErrorRequestsService(late, '{service="router"}', configSvc).report(RANGE);
    expect(r.unread).toBeUndefined();
    expect(r.rows).toHaveLength(150);
    expect(r.rows.filter((x) => x.quorum)).toHaveLength(100);
    expect(r.rows.find((x) => x.guid === "700000")?.quorum).toBeUndefined();
    expect(r.rows.find((x) => x.guid === "700149")?.quorum).toEqual({ needed: 2, answered: 3, nodeErrors: 0, reason: "no-agreement" });
    // The follow-up asks for the quorum line alone (the batch Loki answered).
    const follow = queries.filter((q) => q.includes('"GUID":"('));
    expect(follow).toHaveLength(1);
    for (const q of follow) expect(q).toMatch(/\|~ `cross-validation failed: successful responses did not reach a diverse quorum`$/);
  });

  it("no log store, or one that does not answer, is 'not available' - never 'no errors'", async () => {
    expect((await new ErrorRequestsService(null, '{service="router"}').report(RANGE)).available).toBe(false);
    const down = { async queryRange() { return null; }, async labelValues() { return null; }, async hasStreams() { return null; }, async volume() { return 0; } } as unknown as LokiClient;
    expect((await new ErrorRequestsService(down, '{service="router"}').report(RANGE)).available).toBe(false);
    const { loki } = filteringLoki([]);
    expect(await new ErrorRequestsService(loki, '{service="router"}').report(RANGE)).toEqual({ available: true, rows: [], more: false, nextBefore: null, range: RANGE });
  });
});

describe("readRange", () => {
  const NOW = 1_800_000_000_000;
  it("an exact from-to, never past now", () => {
    expect(readRange({ from: NOW - 3_600_000, to: NOW - 60_000 }, NOW)).toEqual({ startMs: NOW - 3_600_000, endMs: NOW - 60_000 });
    expect(readRange({ from: NOW - 3_600_000, to: NOW + 3_600_000 }, NOW)).toEqual({ startMs: NOW - 3_600_000, endMs: NOW });
  });
  it("a pair it can't read is an error - never a quiet read of another range", () => {
    expect(readRange({ window: "1d", from: NOW - 1000, to: NOW - 2000 }, NOW)).toEqual({ error: "from must be before to" });
    expect(readRange({ window: "1d", from: NOW - 40 * 86_400_000, to: NOW }, NOW)).toEqual({ error: "a range is at most 30 days" });
    expect(readRange({ window: "1d", from: NOW - 1000 }, NOW)).toEqual({ error: "from and to go together" });
    expect(readRange({ from: NOW + 60_000, to: NOW + 120_000 }, NOW)).toEqual({ error: "from must be in the past" });
  });
  it("without from and to it is the page's window back from now; an unknown window is the default", () => {
    expect(readRange({ window: "1d" }, NOW)).toEqual({ startMs: NOW - 86_400_000, endMs: NOW });
    expect(readRange({ window: "nope" }, NOW)).toEqual({ startMs: NOW - 1_800_000, endMs: NOW });
  });
});

describe("readStart", () => {
  const HOUR = 3_600_000;
  /** A Loki whose logs weigh `perHour(t)` bytes an hour at time t, weighed to the minute. */
  const sized = (perHour: (tMs: number) => number | null) => {
    const asked: [number, number][] = [];
    const loki = {
      async labelValues() { return null; }, async hasStreams() { return null; }, async volume(_s: string, a: number, b: number) {
        asked.push([a, b]);
        let bytes = 0;
        for (let t = a; t < b; t += 60_000) {
          const rate = perHour(t);
          if (rate === null) return null;
          bytes += (rate * Math.min(60_000, b - t)) / HOUR;
        }
        return bytes;
      },
    } as unknown as LokiClient;
    return { loki, asked };
  };
  const B = LOG_READ_BUDGET_BYTES;

  it("a stretch within the budget is read whole", async () => {
    const { loki, asked } = sized(() => B / 24);
    expect(await readStart(loki, SEL, { startMs: 0, endMs: 24 * HOUR }, 24 * HOUR)).toBe(0);
    expect(asked).toEqual([[0, 24 * HOUR]]);
  });

  it("a heavier one is read from its newest part, sized to the budget", async () => {
    // Four budgets a day: the newest six hours.
    const { loki } = sized(() => B / 6);
    expect(await readStart(loki, SEL, { startMs: 0, endMs: 24 * HOUR }, 24 * HOUR)).toBeCloseTo(18 * HOUR, 0);
    // Read on from `before`: the stretch left is what is weighed.
    expect(await readStart(loki, SEL, { startMs: 0, endMs: 24 * HOUR }, 12 * HOUR)).toBeCloseTo(6 * HOUR, 0);
  });

  it("a part sized from a quiet average is weighed again: the newest hours can be far heavier", async () => {
    // Quiet for 13 days, then three times as busy - as a growing deployment is.
    const { loki } = sized((t) => (t < 13 * 24 * HOUR ? B / 4 : (3 * B) / 4));
    const end = 14 * 24 * HOUR;
    const start = await readStart(loki, SEL, { startMs: 0, endMs: end }, end);
    const { loki: weigh } = sized((t) => (t < 13 * 24 * HOUR ? B / 4 : (3 * B) / 4));
    expect(await weigh.volume(SEL, start, end)).toBeLessThanOrEqual(B * 1.05);
    expect(end - start).toBeGreaterThan(HOUR);
  });

  it("however heavy, a read covers a minute", async () => {
    const { loki } = sized(() => 1e15);
    expect(await readStart(loki, SEL, { startMs: 0, endMs: HOUR }, HOUR)).toBe(HOUR - 60_000);
  });

  it("without a weight from Loki, a read covers half an hour", async () => {
    const { loki } = sized(() => null);
    expect(await readStart(loki, SEL, { startMs: 0, endMs: 24 * HOUR }, 24 * HOUR)).toBe(24 * HOUR - UNSIZED_READ_SPAN_MS);
    expect(await readStart(loki, SEL, { startMs: 0, endMs: 10 * 60_000 }, 10 * 60_000)).toBe(0);
  });

  it("a minute or less is not weighed at all", async () => {
    const { loki, asked } = sized(() => 1e15);
    expect(await readStart(loki, SEL, { startMs: 0, endMs: 60_000 }, 60_000)).toBe(0);
    expect(asked).toHaveLength(0);
  });
});

describe("a range too heavy for one read", () => {
  // A failed request every ten minutes over a day, on a deployment whose day
  // weighs four budgets: the first read covers the newest six hours.
  const HOUR = 3_600_000;
  const lines = Array.from({ length: 144 }, (_, i) => {
    const t = i * 600_000 + 1000;
    const GUID = String(5000 + i);
    return [
      ev(t + 1, {
        GUID, method: "eth_call", chain: "ETH1", outcome: "no_answer", stop_reason: "AllProvidersExhausted", served_by: "", status: 504, has_reply: false, latency_ms: 1,
        error_code: "PROTOCOL_CONNECTION_TIMEOUT", error: "dial tcp: i/o timeout",
        attempts: [{ upstream: "eth-a", outcome: "transport_error", error_code: "PROTOCOL_CONNECTION_TIMEOUT", message: "dial tcp: i/o timeout", retryable: true, batch: 0, sent_ms: 0, latency_ms: 1, returned_to_client: false }],
      }),
    ];
  }).flat();
  const reads: [number, number][] = [];
  const loki = {
    async labelValues() { return null; }, async hasStreams() { return null; }, async volume(_s: string, a: number, b: number) { return ((b - a) / (24 * HOUR)) * 4 * LOG_READ_BUDGET_BYTES; },
    async queryRange(query: string, startMs: number, endMs: number, limit: number) {
      if (!query.includes('"GUID":"(')) reads.push([startMs, endMs]);
      return lines
        .filter((l) => l.tsMs >= startMs && l.tsMs < endMs)
        .sort((a, b) => b.tsMs - a.tsMs)
        .slice(0, limit);
    },
  } as unknown as LokiClient;

  it("is read in parts, newest first, and every request comes back once - by Load older", async () => {
    reads.length = 0;
    const svc = new ErrorRequestsService(loki, SEL);
    const range = { startMs: 0, endMs: 24 * HOUR };
    const first = await svc.report(range);
    expect(first.more).toBe(true);
    expect(first.rows).toHaveLength(36);
    expect(reads[0]).toEqual([18 * HOUR, 24 * HOUR]);
    // The range itself comes back unchanged: older reads pin it.
    expect(first.range).toEqual(range);
    const seen = new Set(first.rows.map((r) => r.guid));
    let before = first.nextBefore!;
    for (let n = 0; n < 10 && before != null; n++) {
      const r = await svc.report(range, undefined, undefined, before);
      for (const row of r.rows) seen.add(row.guid);
      if (!r.more) break;
      before = r.nextBefore!;
    }
    expect(seen.size).toBe(144);
    // No read covered more than the budget's six hours.
    for (const [a, b] of reads) expect(b - a).toBeLessThanOrEqual(6 * HOUR + 1);
  });

  it("an empty part still says where to read on", async () => {
    const quiet = { ...loki, async queryRange() { return []; } } as unknown as LokiClient;
    const r = await new ErrorRequestsService(quiet, SEL).report({ startMs: 0, endMs: 24 * HOUR });
    expect(r).toMatchObject({ available: true, rows: [], more: true });
    expect(r.nextBefore).toBeCloseTo(18 * HOUR, 0);
  });
});

describe("GET /api/error-requests", () => {
  let app: FastifyInstance;
  const ns = (ls: LokiLine[]) => ls.map((l) => [String(BigInt(Math.round(l.tsMs * 1000)) * 1000n), l.line]);

  beforeEach(() => {
    vi.stubGlobal("fetch", async (input: URL | string) => {
      const url = new URL(input.toString());
      if (url.pathname.endsWith("/loki/api/v1/index/stats")) return Response.json({ streams: 0, chunks: 0, bytes: 0, entries: 0 });
      if (!url.pathname.endsWith("/loki/api/v1/query_range")) {
        return Response.json({ status: "success", data: { resultType: "vector", result: [] } });
      }
      const q = url.searchParams.get("query") ?? "";
      // Every line of the request asked for - by the list's batch or a look-up by ID.
      // A look-up reads every line of the request; the list's finder, its relay_end.
      const lines = q.includes('"(GUID|tx_hash|request_id)":"')
        ? [...RATE_LIMITED_THEN_OK, ...endOf("15972212763463815960")]
        : endOf("15972212763463815960");
      return Response.json({ status: "success", data: { resultType: "streams", result: [{ stream: { service: "router" }, values: ns(lines) }] } });
    });
  });

  afterEach(async () => {
    await app.close();
    delete process.env.LOKI_URL;
    vi.unstubAllGlobals();
  });

  it("without LOKI_URL it answers, and says the logs are not available", async () => {
    app = await buildApp();
    const res = await app.inject({ method: "GET", url: "/api/error-requests?window=1h" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ available: false, reason: "unconfigured", rows: [], more: false, nextBefore: null });
  });

  it("GET /api/requests/:guid looks one request up; a malformed ID is a 400", async () => {
    process.env.LOKI_URL = "http://loki.test:3100";
    app = await buildApp();
    const bad = await app.inject({ method: "GET", url: "/api/requests/not%20an%20id" });
    expect(bad.statusCode).toBe(400);
    expect((await app.inject({ method: "GET", url: "/api/requests/acme-req-0192?window=1d" })).statusCode).toBe(200);
    expect((await app.inject({ method: "GET", url: "/api/requests/a%60b?window=1d" })).statusCode).toBe(400);
    const res = await app.inject({ method: "GET", url: "/api/requests/15972212763463815960?window=1d" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ available: true, row: { guid: "15972212763463815960", method: "getSlot", resolvedBy: "sol-publicnode" }, transaction: null });
  });

  it("with LOKI_URL it lists each request's tries - for the window, or an exact range", async () => {
    process.env.LOKI_URL = "http://loki.test:3100";
    app = await buildApp();
    for (const url of ["/api/error-requests?window=1h", `/api/error-requests?from=${Date.now() - 3_600_000}&to=${Date.now()}`]) {
      const res = await app.inject({ method: "GET", url });
      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body.available).toBe(true);
      expect(body.rows[0]).toMatchObject({ method: "getSlot", spec: "SOLANA", result: "recovered", resolvedBy: "sol-publicnode", retried: true });
      expect(body.rows[0].attempts.map((a: { upstream: string }) => a.upstream)).toEqual(["sol-solana-labs", "sol-publicnode"]);
    }
  });
});

describe("GET /api/error-requests/count", () => {
  let app: FastifyInstance;
  const queries: string[] = [];
  let answer: (q: string) => { metric: Record<string, string>; value: [number, string] }[] = () => [];

  beforeEach(() => {
    queries.length = 0;
    vi.stubGlobal("fetch", async (input: URL | string) => {
      const url = new URL(input.toString());
      if (url.pathname.endsWith("/loki/api/v1/index/stats")) return Response.json({ streams: 0, chunks: 0, bytes: 0, entries: 0 });
      if (!url.pathname.endsWith("/loki/api/v1/query")) {
        return Response.json({ status: "success", data: { resultType: "streams", result: [] } });
      }
      const q = url.searchParams.get("query") ?? "";
      queries.push(q);
      return Response.json({ status: "success", data: { resultType: "vector", result: answer(q) } });
    });
  });

  afterEach(async () => {
    await app.close();
    delete process.env.LOKI_URL;
    vi.unstubAllGlobals();
  });

  it("without LOKI_URL it answers, and says the logs are not available", async () => {
    app = await buildApp();
    const res = await app.inject({ method: "GET", url: "/api/error-requests/count?window=1d" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ available: false, reason: "unconfigured", value: null });
  });

  it("counts the failed relay_end - one per request the router could not serve, the alert's count", async () => {
    process.env.LOKI_URL = "http://loki.test:3100";
    answer = () => [{ metric: {}, value: [0, "4"] }];
    app = await buildApp();
    const res = await app.inject({ method: "GET", url: "/api/error-requests/count?window=1d&spec=ETH1" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ available: true, value: 4 });
    expect(queries).toHaveLength(1);
    // The default selector - the label the fleet's log agent and compose's promtail share - on the chain the event names.
    expect(queries[0]!.startsWith('sum(count_over_time({component="router"} |= `"chain":"ETH1"` |= `"event":"relay_end"`')).toBe(true);
    expect(queries[0]).toContain("[86400s]");
    // No failed request is a count of 0.
    expect(queries[0]!.endsWith(" or vector(0)")).toBe(true);
  });

  it("keeps a count for 30 seconds, so every open page shares one scan", async () => {
    process.env.LOKI_URL = "http://loki.test:3100";
    answer = () => [{ metric: {}, value: [0, "2"] }];
    app = await buildApp();
    for (let k = 0; k < 3; k++) {
      const res = await app.inject({ method: "GET", url: "/api/error-requests/count?window=7d" });
      expect(res.json()).toEqual({ available: true, value: 2 });
    }
    expect(queries).toHaveLength(1);
    // Another window or chain is its own count.
    await app.inject({ method: "GET", url: "/api/error-requests/count?window=7d&spec=BTC" });
    expect(queries).toHaveLength(2);
  });

  it("a spec that isn't a plain token is refused before it can reach the LogQL", async () => {
    process.env.LOKI_URL = "http://loki.test:3100";
    app = await buildApp();
    // A backtick would end the raw string the spec sits in, and run the rest as LogQL.
    const res = await app.inject({ method: "GET", url: `/api/error-requests/count?window=1d&spec=${encodeURIComponent("ETH1` or {job=\"other\"} |= `")}` });
    expect(res.statusCode).toBe(400);
    expect(queries).toHaveLength(0);
  });

  it("nothing matched is zero requests, not an unknown", async () => {
    process.env.LOKI_URL = "http://loki.test:3100";
    answer = () => [];
    app = await buildApp();
    const res = await app.inject({ method: "GET", url: "/api/error-requests/count?window=1h" });
    expect(res.json()).toEqual({ available: true, value: 0 });
    expect(queries.every((q) => !q.includes("| ep=~"))).toBe(true);
  });
});

const SEL = '{service="router"}';
const nodeOf = (name: string) => ({ name, endpoints: [{ interface: "jsonrpc" }] });

describe("reading on with Load older", () => {
  // Request 1 took from 960 to 1000; request 2 from 980 to 985, in between.
  const lines = [
    ev(1000, {
      GUID: "1", method: "eth_call", chain: "ETH1", outcome: "node_error", served_by: "eth-tenderly", latency_ms: 40, error_code: "NODE_ERR",
      attempts: [
        { upstream: "eth-publicnode", outcome: "timeout", error_code: "PROTOCOL_CONTEXT_DEADLINE", batch: 0, sent_ms: 1, latency_ms: 9 },
        { upstream: "eth-tenderly", outcome: "node_error", error_code: "NODE_ERR", batch: 1, sent_ms: 11, latency_ms: 29, returned_to_client: true },
      ],
    }),
    ev(985, {
      GUID: "2", method: "eth_getLogs", chain: "ETH1", outcome: "node_error", served_by: "eth-publicnode", latency_ms: 5, error_code: "NODE_ERR",
      attempts: [{ upstream: "eth-publicnode", outcome: "node_error", error_code: "NODE_ERR", batch: 0, sent_ms: 1, latency_ms: 4, returned_to_client: true }],
    }),
  ];

  it("lists every request once, each by its relay_end, one per read", async () => {
    const cfg = { getRouters: () => [{ id: "eth", spec: "ETH1", nodes: [nodeOf("eth-publicnode"), nodeOf("eth-tenderly")] }] } as unknown as ConfigurationService;
    const svc = new ErrorRequestsService(filteringLoki(lines).loki, SEL, cfg, 1);
    const listed: string[] = [];
    let before: number | undefined;
    for (let read = 0; read < 5; read++) {
      const r = await svc.report({ startMs: 0, endMs: 10_000 }, undefined, undefined, before);
      for (const row of r.rows) if (!listed.includes(row.guid)) listed.push(row.guid);
      if (!r.more) break;
      before = r.nextBefore!;
    }
    expect(listed).toEqual(["1", "2"]);
  });
});

describe("which chain a request was on", () => {
  // One node name serving two chains, as vendors' do in production.
  const index = new UpstreamIndex([
    { id: "eth", spec: "ETH1", nodes: [nodeOf("publicnode"), nodeOf("eth-alchemy")] },
    { id: "base", spec: "BASE", nodes: [nodeOf("publicnode"), nodeOf("base-alchemy")] },
  ] as unknown as RouterTopology[]);
  // An event that names no chain, as no router does (the contract says always): the fallbacks.
  const failedAt = (guid: string, upstreams: string[]) => [
    ev(3, {
      GUID: guid, method: "eth_call", outcome: "no_answer", latency_ms: 2, error_code: "NODE_UNAVAILABLE",
      attempts: upstreams.map((upstream, batch) => ({ upstream, outcome: "transport_error", error_code: "NODE_UNAVAILABLE", batch, sent_ms: 0, latency_ms: 1 })),
    }),
  ];

  it("the event's chain is the chain", () => {
    const named = failedAt("6", ["publicnode"]).map((l) => ({ ...l, line: l.line.replace('"GUID":"6"', '"GUID":"6","chain":"ETH1"') }));
    expect(buildErrorRows(parse(named), index)[0]).toMatchObject({ spec: "ETH1" });
  });

  it("else the upstreams it used settle a shared name", () => {
    const [row] = buildErrorRows(parse(failedAt("7", ["publicnode", "base-alchemy"])), index);
    expect(row).toMatchObject({ spec: "BASE" });
    expect(row!.specs).toBeUndefined();
  });

  it("when nothing settles it, the chain stays open and the request shows under each - never under the first alone", () => {
    const [row] = buildErrorRows(parse(failedAt("8", ["publicnode"])), index);
    expect(row).toMatchObject({ spec: null, specs: ["BASE", "ETH1"] });
    expect(onChain(row!, "BASE") && onChain(row!, "ETH1")).toBe(true);
  });

  it("the router's stream settles it: the log agent labels it with the router's chain", () => {
    const labelled = failedAt("9", ["publicnode"]).map((l) => ({ ...l, labels: { chain: "eth1" } }));
    const [row] = buildErrorRows(parse(labelled), index);
    expect(row).toMatchObject({ spec: "ETH1" });
    expect(row!.specs).toBeUndefined();
  });
});

describe("the Failed requests count", () => {
  const counter = (value: number | null, bytes: number | null = 0, relayEnd: boolean | null = null) => {
    const queries: string[] = [];
    const loki = {
      async count(q: string) { queries.push(q); return value; },
      async labelValues() { return null; }, async hasStreams() { return relayEnd; }, async volume() { return bytes; },
    } as unknown as LokiClient;
    return { loki, queries };
  };
  const cfg = {
    getRouters: () => [
      { id: "eth-a", spec: "ETH1", nodes: [nodeOf("a")] },
      { id: "eth-b", spec: "ETH1", nodes: [nodeOf("b")] },
      { id: "btc", spec: "BTC", nodes: [nodeOf("c")] },
    ],
  } as unknown as ConfigurationService;
  /** A metrics store holding the recorded counts: their age, how far back they reach, and the failures any read asks for. */
  const store = ({ ageSec = 30, historySec = 40 * 86400, failures = 7 as number | null } = {}) => {
    const queries: string[] = [];
    const prom = {
      async scalar(q: string) {
        queries.push(q);
        if (q.startsWith("time() - max(timestamp(")) return ageSec;
        if (q.startsWith("time() - min(min_over_time(")) return historySec;
        return failures;
      },
    };
    return { prom, queries, counts: () => queries.filter((q) => q.startsWith("sum(sum_over_time(")) };
  };
  /** The same store holding the failures per series: a count sums the series its matchers select, as the store does. */
  const labelled = (series: { labels: Record<string, string>; failures: number }[]) => {
    const queries: string[] = [];
    const prom = {
      async scalar(q: string) {
        queries.push(q);
        if (q.startsWith("time() - max(timestamp(")) return 30;
        if (q.startsWith("time() - min(min_over_time(")) return 40 * 86400;
        return series.filter((s) => selectorMatches(q, s.labels)).reduce((n, s) => n + s.failures, 0);
      },
    };
    return { prom, counts: () => queries.filter((q) => q.startsWith("sum(sum_over_time(")) };
  };
  /** A recorded series of one router on ETH1: the label carries the id as the chart labels the pods, lower-cased. */
  const onEth1 = (id: string, failures: number) => ({ labels: { cluster: "example", chain: "eth1", service_name: `example-${id}` }, failures });
  const routersOf = (...ids: string[]) =>
    ({ getRouters: () => ids.map((id, i) => ({ id, spec: "ETH1", nodes: [nodeOf(`n${i}`)] })) }) as unknown as ConfigurationService;

  it("a router id with capitals is counted by its service_name, which carries the id lower-cased", async () => {
    const { prom, counts } = labelled([onEth1("eth-a", 3), onEth1("eth-b", 5)]);
    const svc = new ErrorRequestsService(counter(9).loki, SEL, routersOf("ETH-A", "Eth-B"), undefined, prom);
    expect(await svc.failedCount("1h", undefined, "ETH-A")).toEqual({ available: true, value: 3 });
    expect(await svc.failedCount("1h", undefined, "Eth-B")).toEqual({ available: true, value: 5 });
    expect(counts()[0]).toContain('{chain="eth1", service_name=~".+-eth-a"}');
  });

  it("another router whose id ends in this one's, in another case, can't be told apart from it", async () => {
    const { prom } = labelled([onEth1("eth-a", 3), onEth1("archive-eth-a", 5)]);
    const svc = new ErrorRequestsService(counter(9).loki, SEL, routersOf("eth-a", "Archive-ETH-A"), undefined, prom);
    expect(await svc.failedCount("1h", undefined, "eth-a")).toEqual({ available: false, reason: "shared-chain", value: null });
    expect(await svc.failedCount("1h", undefined, "Archive-ETH-A")).toEqual({ available: true, value: 5 });
  });

  it("a dot in a router id matches only a dot", async () => {
    const { prom } = labelled([onEth1("eth.a", 3), onEth1("ethxa", 5)]);
    const svc = new ErrorRequestsService(counter(9).loki, SEL, routersOf("Eth.A", "ethxa"), undefined, prom);
    expect(await svc.failedCount("1h", undefined, "Eth.A")).toEqual({ available: true, value: 3 });
  });

  it("a router alone on its chain is counted by that chain; one sharing it can't be told apart, and says so", async () => {
    const { loki, queries } = counter(2);
    const svc = new ErrorRequestsService(loki, SEL, cfg);
    expect(await svc.failedCount("1h", undefined, "btc")).toEqual({ available: true, value: 2 });
    expect(queries[0]).toContain('|= `"chain":"BTC"`');
    expect(await svc.failedCount("1h", undefined, "eth-a")).toEqual({ available: false, reason: "shared-chain", value: null });
    expect(queries).toHaveLength(1);
  });

  it("where the log agent labels relay_end lines, the count reads only their streams", async () => {
    const { loki, queries } = counter(2, 0, true);
    expect(await new ErrorRequestsService(loki, SEL, cfg).failedCount("1h")).toEqual({ available: true, value: 2 });
    expect(queries[0]).toContain('count_over_time({service="router", relay_end="1"} |= `"event":"relay_end"`');
  });

  it("a chain the values file doesn't serve is zero, without reading the logs", async () => {
    const { loki, queries } = counter(9);
    expect(await new ErrorRequestsService(loki, SEL, cfg).failedCount("1h", "NOPE")).toEqual({ available: true, value: 0 });
    expect(queries).toHaveLength(0);
  });

  it("one read in flight per window and chain, and a failed read is kept too: a down Loki isn't asked on every poll", async () => {
    let calls = 0;
    let settle: (v: number | null) => void = () => {};
    const loki = {
      count: () => { calls += 1; return new Promise<number | null>((r) => { settle = r; }); },
      async labelValues() { return null; }, async hasStreams() { return null; }, async volume() { return 0; },
    } as unknown as LokiClient;
    const svc = new ErrorRequestsService(loki, SEL, cfg);
    const first = svc.failedCount("1h");
    const second = svc.failedCount("1h");
    await vi.waitFor(() => expect(calls).toBe(1));
    settle(null);
    const down = { available: false, reason: "unreachable", value: null };
    expect(await first).toEqual(down);
    expect(await second).toEqual(down);
    expect(await svc.failedCount("1h")).toEqual(down);
    expect(calls).toBe(1);
  });

  it("from the lines, a window heavier than one read may scan isn't counted - it says so, and Loki is not asked for it", async () => {
    // 14 days of a busy deployment's router lines: hundreds of gigabytes.
    const { loki, queries } = counter(5, 800e9);
    expect(await new ErrorRequestsService(loki, SEL, cfg).failedCount("14d")).toEqual({ available: false, reason: "too-large", value: null });
    expect(queries).toHaveLength(0);
  });

  it("from the lines, a Loki that can't say what the window weighs is not answering", async () => {
    const { loki, queries } = counter(5, null);
    expect(await new ErrorRequestsService(loki, SEL, cfg).failedCount("1h")).toEqual({ available: false, reason: "unreachable", value: null });
    expect(queries).toHaveLength(0);
  });

  it("with fresh recorded counts, any window reads them instead of the logs", async () => {
    const { loki, queries } = counter(5);
    const { prom, counts } = store({ failures: 7 });
    const svc = new ErrorRequestsService(loki, SEL, cfg, undefined, prom);
    expect(await svc.failedCount("30d", "ETH1")).toEqual({ available: true, value: 7 });
    expect(counts()).toEqual(['sum(sum_over_time(smartrouter_final_failures:count1m{chain="eth1"}[2592000s])) or vector(0)']);
    // Every deployment's count: no matcher at all.
    expect(await svc.failedCount("5m")).toEqual({ available: true, value: 7 });
    expect(counts()[1]).toBe("sum(sum_over_time(smartrouter_final_failures:count1m{}[300s])) or vector(0)");
    expect(queries).toHaveLength(0);
  });

  it("a router is counted on its own even on a shared chain - unless another router's id ends in its", async () => {
    const { loki } = counter(5);
    const { prom, counts } = store({ failures: 3 });
    const svc = new ErrorRequestsService(loki, SEL, cfg, undefined, prom);
    expect(await svc.failedCount("1h", undefined, "eth-a")).toEqual({ available: true, value: 3 });
    expect(counts()[0]).toContain('{chain="eth1", service_name=~".+-eth-a"}');
    const twins = {
      getRouters: () => [
        { id: "eth-a", spec: "ETH1", nodes: [nodeOf("a")] },
        { id: "archive-eth-a", spec: "ETH1", nodes: [nodeOf("b")] },
      ],
    } as unknown as ConfigurationService;
    const shared = new ErrorRequestsService(loki, SEL, twins, undefined, prom);
    expect(await shared.failedCount("1h", undefined, "eth-a")).toEqual({ available: false, reason: "shared-chain", value: null });
    expect(await shared.failedCount("1h", undefined, "archive-eth-a")).toEqual({ available: true, value: 3 });
  });

  it("recorded counts that start inside the window say where", async () => {
    const { loki } = counter(5);
    const { prom } = store({ historySec: 10 * 86400, failures: 4 });
    const svc = new ErrorRequestsService(loki, SEL, cfg, undefined, prom);
    const r = await svc.failedCount("30d");
    expect(r).toMatchObject({ available: true, value: 4 });
    expect(Date.now() - Date.parse(r.since!)).toBeGreaterThan(10 * 86400 * 1000 - 60_000);
    // Within the hour the history is read to, a window is covered.
    expect((await svc.failedCount("7d")).since).toBeUndefined();
  });

  it("stale recorded counts - a stopped ruler - fall back to the lines", async () => {
    const { loki, queries } = counter(5);
    const { prom, counts } = store({ ageSec: 900 });
    expect(await new ErrorRequestsService(loki, SEL, cfg, undefined, prom).failedCount("1h")).toEqual({ available: true, value: 5 });
    expect(counts()).toHaveLength(0);
    expect(queries).toHaveLength(1);
  });

  it("a store that doesn't answer the count is not answering - never a zero", async () => {
    const { loki } = counter(5);
    const { prom } = store({ failures: null });
    expect(await new ErrorRequestsService(loki, SEL, cfg, undefined, prom).failedCount("1d")).toEqual({ available: false, reason: "unreachable", value: null });
  });

  it("looks at the recorded counts' age and history once a minute, whatever is counted", async () => {
    const { loki } = counter(5);
    const { prom, queries } = store();
    const svc = new ErrorRequestsService(loki, SEL, cfg, undefined, prom);
    await svc.failedCount("1h");
    await svc.failedCount("1d", "BTC");
    await svc.failedCount("7d", undefined, "btc");
    expect(queries.filter((q) => q.startsWith("time() - "))).toHaveLength(2);
  });
});

describe("a bar's requests", () => {
  it("an upstream narrows the read to the events that name it, and keeps the requests whose try at it failed", async () => {
    const queries: string[] = [];
    const loki = {
      async labelValues() { return null; }, async hasStreams() { return null; }, async volume() { return 0; },
      async queryRange(query: string) {
        queries.push(query);
        return [...PRUNED_THEN_OK, ...endOf("2933472877181550523")];
      },
    } as unknown as LokiClient;
    const cfg = { getRouters: () => [{ id: "sol", spec: "SOLANA", nodes: [nodeOf("sol-publicnode"), nodeOf("sol-solana-labs")] }] } as unknown as ConfigurationService;
    const svc = new ErrorRequestsService(loki, SEL, cfg);
    const r = await svc.report({ startMs: 0, endMs: 100_000 }, undefined, undefined, undefined, "sol-publicnode");
    expect(queries[0]).toContain('|= `"upstream":"sol-publicnode"`');
    expect(r.rows.map((x) => x.guid)).toEqual(["2933472877181550523"]);
    const other = await svc.report({ startMs: 0, endMs: 100_000 }, undefined, undefined, undefined, "sol-solana-labs");
    expect(other.rows).toEqual([]); // its try answered; it didn't fail there
  });
});

describe("GET /api/error-requests - ranges it can't read", () => {
  let app: FastifyInstance;
  afterEach(async () => {
    await app.close();
    delete process.env.LOKI_URL;
  });

  it("answers 400 rather than listing another range under the picked times", async () => {
    process.env.LOKI_URL = "http://loki.test:3100";
    app = await buildApp();
    const now = Date.now();
    for (const url of [
      `/api/error-requests?from=${now + 3_600_000}&to=${now + 7_200_000}`,
      `/api/error-requests?from=${now - 1000}`,
      `/api/transactions?from=${now - 1000}&to=${now - 2000}`,
      "/api/requests/123?from=-5&to=10",
    ]) {
      expect((await app.inject({ method: "GET", url })).statusCode, url).toBe(400);
    }
  });
});

describe("a request no upstream could be chosen for", () => {
  // With an empty pool the router sends nothing: its relay_end names the chain and no try.
  const SENT_NOWHERE = [
    at(9000, { GUID: "404", path: "/", body: '{"jsonrpc":"2.0","id":1,"method":"eth_call"}', message: RECEIVED }),
    ev(9001, {
      GUID: "404", method: "eth_call", chain: "ETH1", outcome: "rejected_before_dispatch", stop_reason: "", served_by: "", status: 0, has_reply: false, latency_ms: 1,
      error_code: "PROTOCOL_NO_PROVIDERS", error: "no pairings available {GUID:404}", attempts: [],
    }),
  ];
  it("takes its chain from its relay_end", () => {
    expect(rowsOf(SENT_NOWHERE)[0]).toMatchObject({ spec: "ETH1", result: "failed", error: "no pairings available", attempts: [] });
  });

  it("is listed under its chain and its router, when the router is alone on the chain", async () => {
    const cfg = { getRouters: () => [{ id: "eth", spec: "ETH1", nodes: [nodeOf("eth-publicnode")] }] } as unknown as ConfigurationService;
    const svc = new ErrorRequestsService(filteringLoki(SENT_NOWHERE).loki, SEL, cfg);
    expect((await svc.report({ startMs: 0, endMs: 100_000 }, "ETH1")).rows.map((r) => r.guid)).toEqual(["404"]);
    expect((await svc.report({ startMs: 0, endMs: 100_000 }, undefined, "eth")).rows.map((r) => r.guid)).toEqual(["404"]);
  });

  it("belongs to no one router on a chain several serve: the lines can't say which", () => {
    const [row] = rowsOf(SENT_NOWHERE);
    const a = { id: "a", spec: "ETH1", nodes: [{ name: "x", endpoints: [] }] } as unknown as RouterTopology;
    const b = { id: "b", spec: "ETH1", nodes: [{ name: "y", endpoints: [] }] } as unknown as RouterTopology;
    expect(ownRow(row!, a, [a])).toBe(true);
    expect(ownRow(row!, a, [a, b])).toBe(false);
  });
});

describe("a router with a bar's upstream", () => {
  it("keeps the router's own requests, not those of another router on the chain sent to the same upstream", () => {
    const row = { spec: "ETH1", attempts: [{ upstream: "c" }] };
    const r1 = { id: "r1", spec: "ETH1", nodes: [{ name: "a" }] } as unknown as RouterTopology;
    const r2 = { id: "r2", spec: "ETH1", nodes: [{ name: "c" }] } as unknown as RouterTopology;
    expect(ownRow(row, r1, [r1, r2])).toBe(false);
    expect(ownRow(row, r2, [r1, r2])).toBe(true);
  });
});

describe("the range a read covers", () => {
  it("comes back with the read, so older reads can ask for the same times", async () => {
    const loki = { async queryRange() { return []; }, async labelValues() { return null; }, async hasStreams() { return null; }, async volume() { return 0; } } as unknown as LokiClient;
    const r = await new ErrorRequestsService(loki, SEL).report({ startMs: 1000, endMs: 5000 }, undefined, undefined, 3000);
    expect(r.range).toEqual({ startMs: 1000, endMs: 5000 });
  });
});
