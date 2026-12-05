import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../app.js";
import { buildTxRows, NOTE, summarize, TransactionsService } from "../services/transactions.js";
import type { RouterTopology } from "@sr/shared";
import { MINTED_SPAN_MS, onChain, parseRouterLine, UpstreamIndex, type RouterLine, type UpstreamInfo } from "../services/router-log.js";
import { LokiClient, msToNs, type LokiLine } from "../services/loki-client.js";
import type { ConfigurationService } from "../services/configuration.js";
import { LOG_READ_BUDGET_BYTES } from "../services/read-range.js";

/* Router log lines as a live router wrote them (smart-router :main,
   2026-09-27), cut down to the fields they carry. Every fixture except
   ETH_ACCEPTED and IN_FLIGHT is a real capture: accepting a transaction needs a
   funded, signed one, so that path follows the captured shape instead. A
   request's relay_end, which ends it, is in TX_ENDS: the tab reads a
   transaction from it alone, and its other lines change nothing. */
const at = (tsMs: number, fields: Record<string, string>): LokiLine => ({ tsMs, line: JSON.stringify(fields) });
/** A request's `relay_end`, as the router writes it at the request's end (smart-router's docs/RELAY-END-EVENT.md). */
const ev = (tsMs: number, fields: Record<string, unknown>): LokiLine => ({
  tsMs,
  line: JSON.stringify({ level: "info", event: "relay_end", schema: 1, stateful: true, api_interface: "jsonrpc", is_batch: false, error: "", error_code: "", selection: "stateful", ...fields, message: "relay_end" }),
});
const RECEIVED = "Consumer received a new JSON-RPC request";

// ETH1 - one upstream, which rejected the transaction.
const ETH_REJECTED = [
  at(1000, { GUID: "9946532266546017239", path: "/", body: '{"jsonrpc":"2.0","id":1,"method":"eth_sendRawTransaction","params":["0x00"]}', message: RECEIVED }),
  at(1003, { GUID: "9946532266546017239", validAddresses: "eth-mevblocker", chosenProviders: "eth-mevblocker", stateful: "1", message: "Choosing providers" }),
  at(1087, {
    GUID: "9946532266546017239",
    level: "error",
    error: "Request of eth_sendRawTransaction failed with: typed transaction has unknown type: 0",
    error_name: "NODE_SERVER_ERROR",
    chain_error_message: "Request of eth_sendRawTransaction failed with: typed transaction has unknown type: 0",
    chain_id: "ETH1",
    provider: "{ProviderAddress:eth-mevblocker ProviderReputationSummary:0 ProviderStake:0 ProviderGroup:mevblocker}",
    message: "received node error reply from provider",
  }),
];

// SOLANA - broadcast to two upstreams, both rejected. The router cut the long
// body short, so it is not JSON.
const SOL_REJECTED = [
  at(2000, { GUID: "6778780533849190198", path: "/", body: '{"jsonrpc":"2.0","id":1,"method":"sendTransaction","params":["AQAAAAAA...truncated...AAAA==",{"encoding":"base64"}]}', message: RECEIVED }),
  at(2001, { GUID: "6778780533849190198", chosenProviders: "sol-solana-labs,sol-publicnode", stateful: "1", message: "Choosing providers" }),
  at(2079, {
    GUID: "6778780533849190198",
    error_name: "USER_INVALID_PARAMS",
    chain_error_message: "failed to deserialize solana_transaction::versioned::VersionedTransaction: Attempting to read 32 bytes",
    chain_id: "SOLANA",
    provider: "{ProviderAddress:sol-solana-labs ProviderReputationSummary:0 ProviderStake:0 ProviderGroup:solana-labs}",
    message: "received node error reply from provider",
  }),
  at(2180, {
    GUID: "6778780533849190198",
    error_name: "USER_INVALID_REQUEST",
    chain_error_message: "unable to decode tx.Message: unable to decode mx.RecentBlockhash: short buffer",
    chain_id: "SOLANA",
    provider: "{ProviderAddress:sol-publicnode ProviderReputationSummary:0 ProviderStake:0 ProviderGroup:publicnode}",
    message: "received node error reply from provider",
  }),
];

// A read: `stateful:"0"` and not a transaction method - never a row.
const SOL_READ = [
  at(3000, { GUID: "13101775707732352358", body: '{"jsonrpc":"2.0","id":1,"method":"getSlot"}', message: RECEIVED }),
  at(3000, { GUID: "13101775707732352358", chosenProviders: "sol-solana-labs", stateful: "0", message: "Choosing providers" }),
];

// ETH1 - accepted by the upstream that answered first (its relay_end says so);
// the slower one said "already known", which the client never saw.
const ETH_ACCEPTED = [
  at(4000, { GUID: "111", body: '{"jsonrpc":"2.0","id":1,"method":"eth_sendRawTransaction","params":["0x02f8"]}', message: RECEIVED }),
  at(4002, { GUID: "111", chosenProviders: "eth-publicnode,eth-tenderly", stateful: "1", message: "Choosing providers" }),
  at(4190, { GUID: "111", error_name: "UNKNOWN_ERROR", chain_error_message: "already known", provider: "{ProviderAddress:eth-publicnode ProviderGroup:publicnode}", message: "received node error reply from provider" }),
];

// BTC - the node answered HTTP 500 (Bitcoin Core's way of returning an RPC
// error), which the router reads as a failed relay rather than a node error.
const BTC_FAILED = [
  at(5000, { GUID: "6955311520133973510", path: "/", body: '{"jsonrpc":"1.0","id":1,"method":"sendrawtransaction","params":["00"]}', message: RECEIVED }),
  at(5001, { GUID: "6955311520133973510", chosenProviders: "btc-publicnode", stateful: "1", message: "Choosing providers" }),
  at(5278, { GUID: "6955311520133973510", level: "error", error: "HTTP 500 500: Internal node error", error_name: "NODE_INTERNAL_ERROR", chain_id: "BTC", provider: "btc-publicnode", message: "could not send relay to provider" }),
  at(5296, { GUID: "6955311520133973510", level: "error", error: "HTTP 500 500: Internal node error", error_name: "NODE_INTERNAL_ERROR", chain_id: "BTC", message: "failed relay, insufficient results" }),
];

// HYPERLIQUID - its spec does not mark eth_sendRawTransaction stateful, so
// only the method name says it's a transaction.
const HL_REJECTED = [
  at(6000, { GUID: "10227923066219274059", path: "/", body: '{"jsonrpc":"2.0","id":1,"method":"eth_sendRawTransaction","params":["0x00"]}', message: RECEIVED }),
  at(6000, { GUID: "10227923066219274059", chosenProviders: "hyperliquid-official", stateful: "0", message: "Choosing providers" }),
  at(6273, {
    GUID: "10227923066219274059",
    error_name: "USER_INVALID_PARAMS",
    chain_error_message: "failed to decode signed transaction",
    chain_id: "HYPERLIQUID",
    provider: "{ProviderAddress:hyperliquid-official ProviderReputationSummary:0 ProviderStake:0 ProviderGroup:hyperliquid}",
    message: "received node error reply from provider",
  }),
];

// COSMOSHUB over Tendermint RPC - no received line at all.
const COSMOS_REPLIED = [
  at(7000, { GUID: "6810719827514354696", chosenProviders: "cosmos-tendermintrpc-publicnode,cosmos-tendermintrpc-polkachu", stateful: "1", message: "Choosing providers" }),
];

// Still in flight when the logs were read.
const IN_FLIGHT = [
  at(8000, { GUID: "333", body: '{"jsonrpc":"2.0","id":1,"method":"eth_sendRawTransaction","params":["0x02"]}', message: RECEIVED }),
  at(8001, { GUID: "333", chosenProviders: "eth-mevblocker", stateful: "1", message: "Choosing providers" }),
];

const NODE_REFUSAL = "Request of eth_sendRawTransaction failed with: typed transaction has unknown type: 0";
// The relay_end of each transaction the service reads. HL_REJECTED's says `stateful:false`: its method name makes it a transaction.
const TX_ENDS = [
  ev(1103, {
    GUID: "9946532266546017239", method: "eth_sendRawTransaction", chain: "ETH1", outcome: "node_error", stop_reason: "Stateful", served_by: "eth-mevblocker", status: 200, has_reply: true, latency_ms: 103,
    error_code: "NODE_SERVER_ERROR", error: NODE_REFUSAL,
    attempts: [{ upstream: "eth-mevblocker", outcome: "node_error", error_code: "NODE_SERVER_ERROR", message: NODE_REFUSAL, retryable: false, batch: 0, sent_ms: 3, latency_ms: 84, returned_to_client: true }],
  }),
  ev(4150, {
    GUID: "111", method: "eth_sendRawTransaction", chain: "ETH1", outcome: "ok", stop_reason: "Stateful", served_by: "eth-tenderly", status: 200, has_reply: true, latency_ms: 150,
    attempts: [
      { upstream: "eth-publicnode", outcome: "node_error", error_code: "UNKNOWN_ERROR", message: "already known", retryable: false, batch: 0, sent_ms: 2, latency_ms: 188, returned_to_client: false },
      { upstream: "eth-tenderly", outcome: "ok", error_code: "", message: "", batch: 0, sent_ms: 2, latency_ms: 148, returned_to_client: true },
    ],
  }),
  ev(5296, {
    GUID: "6955311520133973510", method: "sendrawtransaction", chain: "BTC", outcome: "no_answer", stop_reason: "Stateful", served_by: "", status: 500, has_reply: false, latency_ms: 296,
    error_code: "NODE_INTERNAL_ERROR", error: "failed relay, insufficient results ErrMsg: HTTP 500 500: Internal node error {GUID:6955311520133973510}",
    attempts: [{ upstream: "btc-publicnode", outcome: "transport_error", error_code: "NODE_INTERNAL_ERROR", node_code: 500, message: "HTTP 500 500: Internal node error", retryable: true, batch: 0, sent_ms: 1, latency_ms: 277, returned_to_client: false }],
  }),
  ev(6290, {
    GUID: "10227923066219274059", stateful: false, selection: "stateless", method: "eth_sendRawTransaction", chain: "HYPERLIQUID", outcome: "node_error", stop_reason: "NonRetryableNodeError",
    served_by: "hyperliquid-official", status: 200, has_reply: true, latency_ms: 290, error_code: "USER_INVALID_PARAMS", error: "failed to decode signed transaction",
    attempts: [{ upstream: "hyperliquid-official", outcome: "node_error", error_code: "USER_INVALID_PARAMS", message: "failed to decode signed transaction", retryable: false, batch: 0, sent_ms: 0, latency_ms: 273, returned_to_client: true }],
  }),
];
// SOL_READ's relay_end: a read, never a row.
const READ_END = ev(3093, { GUID: "13101775707732352358", stateful: false, selection: "stateless", method: "getSlot", chain: "SOLANA", outcome: "ok", served_by: "sol-solana-labs", status: 200, has_reply: true, latency_ms: 93 });
const txEndOf = (guid: string) => TX_ENDS.filter((l) => l.line.includes(`"GUID":"${guid}"`));

const ALL = [...ETH_REJECTED, ...SOL_REJECTED, ...SOL_READ, ...ETH_ACCEPTED, ...BTC_FAILED, ...HL_REJECTED, ...COSMOS_REPLIED, ...IN_FLIGHT];
const UPSTREAMS: Record<string, UpstreamInfo> = {
  "eth-mevblocker": { spec: "ETH1", interfaces: ["jsonrpc"] },
  "eth-publicnode": { spec: "ETH1", interfaces: ["jsonrpc"] },
  "eth-tenderly": { spec: "ETH1", interfaces: ["jsonrpc"] },
  "btc-publicnode": { spec: "BTC", interfaces: ["jsonrpc"] },
  "cosmos-tendermintrpc-publicnode": { spec: "COSMOSHUB", interfaces: ["tendermintrpc"] },
  "cosmos-tendermintrpc-polkachu": { spec: "COSMOSHUB", interfaces: ["tendermintrpc"] },
};
const parse = (ls: LokiLine[]) => ls.map(parseRouterLine).filter((l): l is RouterLine => l !== null);
/** An index of one single-node router per upstream - the fixtures' names are each on one chain. */
const indexOf = (ups: Record<string, UpstreamInfo>) =>
  new UpstreamIndex(
    Object.entries(ups).map(([name, u]) => ({ id: name, spec: u.spec, nodes: [{ name, endpoints: u.interfaces.map((i) => ({ interface: i })) }] })) as unknown as RouterTopology[],
  );
const rowsOf = (ls: LokiLine[]) => buildTxRows(parse(ls), indexOf(UPSTREAMS));

describe("a transaction is read from its relay_end alone", () => {
  it("the router's other lines change no row: every line, or the relay_end lines alone, read the same", () => {
    expect(rowsOf([...ALL, ...TX_ENDS, READ_END])).toEqual(rowsOf([...TX_ENDS, READ_END]));
    expect(rowsOf([...ALL, ...TX_ENDS, READ_END].reverse())).toEqual(rowsOf([...TX_ENDS, READ_END]));
  });

  it("a transaction is a write by the spec or a transaction method by name - reads are left out", () => {
    expect(rowsOf([...TX_ENDS, READ_END]).map((r) => r.guid)).toEqual([
      "10227923066219274059", "6955311520133973510", "111", "9946532266546017239", // newest first
    ]);
  });

  it("each row's time, method, tries and write flag are the event's: its time less latency_ms, method, attempts, stateful", () => {
    expect(rowsOf(TX_ENDS).find((r) => r.guid === "111")).toMatchObject({
      time: 4000,
      spec: "ETH1",
      method: "eth_sendRawTransaction",
      attempts: [
        { upstream: "eth-publicnode", batch: 0, outcome: "failed", atMs: 2, endMs: 190 },
        { upstream: "eth-tenderly", batch: 0, outcome: "ok", replied: true, atMs: 2, endMs: 150 },
      ],
      outcome: "accepted",
      answeredBy: "eth-tenderly",
      replyMs: 150,
    });
  });

  it("with its relay_end, a transaction is read from the event: who answered, and how it ended", () => {
    const [row] = rowsOf([...ETH_REJECTED, ...txEndOf("9946532266546017239")]);
    expect(row).toMatchObject({ outcome: "rejected", answeredBy: "eth-mevblocker", replyMs: 103, error: { code: "NODE_SERVER_ERROR", message: NODE_REFUSAL }, note: null });
  });

  it("finds a transaction by its method when the spec doesn't mark it a write", () => {
    expect(rowsOf(TX_ENDS).find((r) => r.guid === "10227923066219274059")).toMatchObject({ spec: "HYPERLIQUID", outcome: "rejected" });
  });

  it("a transaction without its relay_end is no row: the list shows it once it ends", () => {
    expect(rowsOf(ALL)).toEqual([]);
  });

  it("counts each result and gives no success rate", () => {
    const s = summarize(rowsOf([...ALL, ...TX_ENDS]));
    expect(s).toMatchObject({ total: 4, accepted: 1, rejected: 2, failed: 0 });
    expect(s).not.toHaveProperty("successRate");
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

describe("TransactionsService", () => {
  const node = (name: string, iface = "jsonrpc") => ({ name, endpoints: [{ interface: iface }] });
  const configSvc = {
    getRouters: () => [
      { id: "eth", spec: "ETH1", nodes: [node("eth-mevblocker"), node("eth-tenderly"), node("eth-publicnode")] },
      { id: "btc", spec: "BTC", nodes: [node("btc-publicnode")] },
    ],
  } as unknown as ConfigurationService;
  const TXS = [...ETH_REJECTED, ...ETH_ACCEPTED, ...BTC_FAILED, ...HL_REJECTED, ...TX_ENDS];
  const RANGE = { startMs: 0, endMs: 100_000 };

  it("finds transactions by their relay_end - a write by the flag, a transaction method by name - and reads no other line", async () => {
    const { loki, queries } = filteringLoki(TXS);
    const r = await new TransactionsService(loki, '{service="router"}', configSvc).report(RANGE);
    expect(queries).toHaveLength(1);
    expect(queries[0]).toContain('{service="router"} |= `"event":"relay_end"` |~ `"stateful":true|"method":"');
    expect(r).toMatchObject({ available: true, total: 4, accepted: 1, rejected: 2, failed: 0, more: false, nextBefore: null });
  });

  it("where the log agent labels relay_end lines, the finder reads only their streams", async () => {
    const { loki, queries } = filteringLoki(TXS, true);
    const r = await new TransactionsService(loki, '{service="router"}', configSvc).report(RANGE);
    expect(queries).toHaveLength(1);
    expect(queries[0]).toMatch(/^\{service="router", relay_end="1"\} \|= `"event":"relay_end"`/);
    expect(r).toMatchObject({ available: true, total: 4, accepted: 1, rejected: 2, failed: 0 });
  });

  it("a chain narrows the read to the chain the event names, so the cap applies to that chain", async () => {
    const { loki, queries } = filteringLoki(TXS);
    const r = await new TransactionsService(loki, '{service="router"}', configSvc).report(RANGE, "BTC");
    expect(queries[0]).toMatch(/\|= `"chain":"BTC"`$/);
    expect(r.rows.map((x) => x.spec)).toEqual(["BTC"]);
  });

  it("reads the newest first, and says where to read on for the older ones", async () => {
    const { loki } = filteringLoki(TXS);
    const svc = new TransactionsService(loki, '{service="router"}', configSvc, 3);
    const first = await svc.report(RANGE);
    expect(first.rows.map((x) => x.guid)).toEqual(["10227923066219274059", "6955311520133973510", "111"]);
    // The read hit its line limit at 4150: the next read ends just past it, so it includes that line.
    expect(first).toMatchObject({ more: true, nextBefore: 4150.001, total: 3 });
    const older = await svc.report(RANGE, undefined, undefined, first.nextBefore!);
    // "111" comes back on the seam, and the list keeps it once.
    expect(older.rows.map((x) => x.guid)).toEqual(["111", "9946532266546017239"]);
    expect(older).toMatchObject({ more: false, nextBefore: null });
  });

  it("an exact range reads only that range", async () => {
    const { loki } = filteringLoki(TXS);
    const r = await new TransactionsService(loki, '{service="router"}', configSvc).report({ startMs: 4500, endMs: 5500 });
    expect(r.rows.map((x) => x.method)).toEqual(["sendrawtransaction"]);
  });

  it("looks one transaction up by its request ID; a request that isn't one is found, without a row", async () => {
    const { loki, queries } = filteringLoki([...TXS, ...SOL_READ, READ_END]);
    const svc = new TransactionsService(loki, '{service="router"}', configSvc);
    expect(await svc.lookup("9946532266546017239", RANGE)).toMatchObject({
      available: true, found: true, row: { method: "eth_sendRawTransaction", outcome: "rejected", answeredBy: "eth-mevblocker" },
    });
    expect(queries.at(-1)).toBe('{service="router"} |= `9946532266546017239` |~ `"(GUID|tx_hash|request_id)":"9946532266546017239"`');
    expect(await svc.lookup("13101775707732352358", RANGE)).toEqual({ available: true, found: true, row: null }); // a read
    expect(await svc.lookup("424242", RANGE)).toEqual({ available: true, found: false, row: null });
  });

  it("a request whose relay_end the read doesn't hold has no end yet: found, no row, and whether it is a transaction is not known", async () => {
    const svc = new TransactionsService(filteringLoki(IN_FLIGHT).loki, '{service="router"}', configSvc);
    expect(await svc.lookup("333", RANGE)).toEqual({ available: true, found: true, row: null, noEnd: true });
    // No line at all: an ID minted within the processing budget is in flight; an older one is not found.
    const none = new TransactionsService(filteringLoki([]).loki, '{service="router"}', configSvc);
    expect(await none.lookup(mintedAgo(10_000), RANGE)).toEqual({ available: true, found: true, row: null, noEnd: true });
    expect(await none.lookup(mintedAgo(MINTED_SPAN_MS + 60_000), RANGE)).toEqual({ available: true, found: false, row: null });
  });

  it("a caller's id names a request on its relay_end only", async () => {
    // Another line carrying the caller's id: not how the look-up names a request.
    const named = [at(1000, { GUID: "321", request_id: "client-7", message: "some line" })];
    expect(await new TransactionsService(filteringLoki(named).loki, '{service="router"}', configSvc).lookup("client-7", RANGE)).toEqual({ available: true, found: false, row: null });
  });

  it("an ID that could reach into the query is never sent", async () => {
    const { loki, queries } = filteringLoki(TXS);
    const r = await new TransactionsService(loki, '{service="router"}', configSvc).lookup('1"} |= `x', RANGE);
    expect(r).toEqual({ available: true, found: false, row: null });
    expect(queries).toEqual([]);
  });

  it("no log store, or one that does not answer, is 'not available' - never 'no transactions'", async () => {
    expect((await new TransactionsService(null, '{service="router"}').report(RANGE)).available).toBe(false);
    const down = { async queryRange() { return null; }, async labelValues() { return null; }, async hasStreams() { return null; }, async volume() { return 0; } } as unknown as LokiClient;
    expect((await new TransactionsService(down, '{service="router"}').report(RANGE)).available).toBe(false);
    const { loki } = filteringLoki([]);
    expect(await new TransactionsService(loki, '{service="router"}').report(RANGE)).toMatchObject({ available: true, total: 0, more: false });
  });
});

describe("LokiClient", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("asks query_range in nanoseconds and reads lines back in ms; an error is null, not empty", async () => {
    const urls: URL[] = [];
    vi.stubGlobal("fetch", async (input: URL | string) => {
      const url = new URL(input.toString());
      if (url.pathname.endsWith("/loki/api/v1/index/stats")) return Response.json({ streams: 0, chunks: 0, bytes: 0, entries: 0 });
      urls.push(url);
      if (url.searchParams.get("query") === "bad") return new Response("parse error", { status: 400 });
      return Response.json({ status: "success", data: { result: [{ values: [["1790539228476571721", "a line"]] }] } });
    });
    const client = new LokiClient("http://loki:3100", 1000);
    const lines = await client.queryRange('{x="y"}', 1000, 2000, 50, "backward");
    expect(lines?.map((l) => l.line)).toEqual(["a line"]);
    expect(lines?.[0]?.tsMs).toBeCloseTo(1790539228476.57, 1); // the fraction kept, not ...476
    expect(urls[0]?.pathname).toBe("/loki/api/v1/query_range");
    expect(Object.fromEntries(urls[0]!.searchParams)).toMatchObject({
      start: "1000000000",
      end: "2000000000",
      limit: "50",
      direction: "backward",
    });
    expect(await client.queryRange("bad", 0, 1, 1, "forward")).toBeNull();
  });

  it("asks the series index whether a selector's streams hold lines in a range; no answer is null, not false", async () => {
    const urls: URL[] = [];
    vi.stubGlobal("fetch", async (input: URL | string) => {
      const url = new URL(input.toString());
      urls.push(url);
      if (url.searchParams.get("match[]") === "bad") return new Response("parse error", { status: 400 });
      if (url.searchParams.get("match[]") === "{none}") return Response.json({ status: "success", data: [] });
      return Response.json({ status: "success", data: [{ component: "router", relay_end: "1" }] });
    });
    const client = new LokiClient("http://loki:3100", 1000);
    expect(await client.hasStreams('{component="router", relay_end="1"}', 1000, 2000)).toBe(true);
    expect(urls[0]?.pathname).toBe("/loki/api/v1/series");
    expect(Object.fromEntries(urls[0]!.searchParams)).toEqual({ "match[]": '{component="router", relay_end="1"}', start: "1000000000", end: "2000000000" });
    expect(await client.hasStreams("{none}", 0, 1)).toBe(false);
    expect(await client.hasStreams("bad", 0, 1)).toBeNull();
  });

  it("keeps each line's stream labels: a router's name its chain", async () => {
    vi.stubGlobal("fetch", async () =>
      Response.json({ status: "success", data: { result: [{ stream: { chain: "xlmt", service_name: "t-stellar-testnet" }, values: [["1790539228476571721", "a line"]] }] } }));
    const lines = await new LokiClient("http://loki:3100", 1000).queryRange("q", 0, 1, 10, "forward");
    expect(lines?.[0]?.labels).toEqual({ chain: "xlmt", service_name: "t-stellar-testnet" });
  });

  it("sends Loki exact nanoseconds, fraction kept, so a read can end at a line's own time", () => {
    expect(msToNs(1790539228476)).toBe("1790539228476000000");
    expect(msToNs(1000.5)).toBe("1000500000");
    expect(msToNs(5081.094)).toBe("5081094000");
    expect(msToNs(1.9999999)).toBe("2000000"); // the fraction's rounding carries
  });

  it("keeps the fraction of a millisecond: lines one ms shares, in two streams, still sort", async () => {
    vi.stubGlobal("fetch", async () =>
      Response.json({ status: "success", data: { result: [
        { values: [["1759000970011460400", "info line"]] },
        { values: [["1759000970011320600", "debug line"]] },
      ] } }),
    );
    const lines = await new LokiClient("http://loki:3100", 1000).queryRange("q", 0, 1, 10, "forward");
    expect([...(lines ?? [])].sort((a, b) => a.tsMs - b.tsMs).map((l) => l.line)).toEqual(["debug line", "info line"]);
  });
});

describe("GET /api/transactions", () => {
  let app: FastifyInstance;
  const ns = (ls: LokiLine[]) => ls.map((l) => [`${l.tsMs}000000`, l.line]);

  beforeEach(() => {
    vi.stubGlobal("fetch", async (input: URL | string) => {
      const url = new URL(input.toString());
      if (url.pathname.endsWith("/loki/api/v1/index/stats")) return Response.json({ streams: 0, chunks: 0, bytes: 0, entries: 0 });
      if (!url.pathname.endsWith("/loki/api/v1/query_range")) {
        return Response.json({ status: "success", data: { resultType: "vector", result: [] } });
      }
      const q = url.searchParams.get("query") ?? "";
      // A look-up reads every line of the request; the list's finder, its relay_end.
      const lines = q.includes('"(GUID|tx_hash|request_id)":"')
        ? [...ETH_REJECTED, ...txEndOf("9946532266546017239")]
        : q.includes('"event":"relay_end"') ? txEndOf("9946532266546017239") : [];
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
    const res = await app.inject({ method: "GET", url: "/api/transactions?window=1h" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ available: false, total: 0, rows: [] });
  });

  it("GET /api/transactions/:guid looks one transaction up; a malformed ID is a 400", async () => {
    process.env.LOKI_URL = "http://loki.test:3100";
    app = await buildApp();
    expect((await app.inject({ method: "GET", url: "/api/transactions/not%20an%20id" })).statusCode).toBe(400);
    // A transaction hash and a caller's request id are look-ups too: 66 and 128 characters.
    expect((await app.inject({ method: "GET", url: `/api/transactions/0x${"ab".repeat(32)}?window=1d` })).statusCode).toBe(200);
    expect((await app.inject({ method: "GET", url: `/api/transactions/${"r".repeat(128)}?window=1d` })).statusCode).toBe(200);
    expect((await app.inject({ method: "GET", url: `/api/transactions/${"r".repeat(129)}?window=1d` })).statusCode).toBe(400);
    const res = await app.inject({ method: "GET", url: "/api/transactions/9946532266546017239?window=1d" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ available: true, found: true, row: { guid: "9946532266546017239", outcome: "rejected" } });
  });

  it("with LOKI_URL it lists the transactions from the router's logs", async () => {
    process.env.LOKI_URL = "http://loki.test:3100";
    app = await buildApp();
    const res = await app.inject({ method: "GET", url: "/api/transactions?window=1h" });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body).toMatchObject({ available: true, total: 1, rejected: 1 });
    expect(body.rows[0]).toMatchObject({ method: "eth_sendRawTransaction", spec: "ETH1", answeredBy: "eth-mevblocker" });
  });
});

describe("a transaction the router could not settle", () => {
  it("nothing came back after it was sent: unknown, a provider may have passed it on, with the router's error", () => {
    const lines = [
      ev(11_002, {
        GUID: "1", method: "eth_sendRawTransaction", chain: "ETH1", outcome: "no_answer", stop_reason: "AllProvidersExhausted", served_by: "", status: 504, has_reply: false, latency_ms: 10_002,
        error: "failed relay, insufficient results",
        attempts: [
          { upstream: "eth-mevblocker", outcome: "timeout", error_code: "PROTOCOL_CONTEXT_DEADLINE", message: "context deadline exceeded", retryable: true, batch: 0, sent_ms: 1, latency_ms: 9999, returned_to_client: false },
          { upstream: "eth-tenderly", outcome: "transport_error", error_code: "PROTOCOL_CONNECTION_REFUSED", message: "connection refused", retryable: true, batch: 0, sent_ms: 1, latency_ms: 10_000, returned_to_client: false },
        ],
      }),
    ];
    const [row] = rowsOf(lines);
    expect(row).toMatchObject({ outcome: "unknown", note: NOTE.mayHaveRun, error: { code: "NO_REPLY", message: "failed relay, insufficient results" }, replyMs: 10_002, spec: "ETH1" });
  });
});

describe("the chain of a transaction through a shared node name", () => {
  const node = (name: string) => ({ name, endpoints: [{ interface: "jsonrpc" }] });
  const routers = [
    { id: "eth", spec: "ETH1", nodes: [node("publicnode"), node("eth-alchemy")] },
    { id: "base", spec: "BASE", nodes: [node("publicnode"), node("base-alchemy")] },
  ];
  /** A transaction sent to the shared node, whose event names no chain - as no router's does (the contract says always): the fallbacks. */
  const sent = (guid: string, upstreams: string[]) => [
    ev(5100, {
      GUID: guid, method: "eth_sendRawTransaction", outcome: "write_unknown", latency_ms: 100, error_code: "PROTOCOL_CONTEXT_DEADLINE",
      attempts: upstreams.map((upstream) => ({ upstream, outcome: "timeout", error_code: "PROTOCOL_CONTEXT_DEADLINE", batch: 0, sent_ms: 1, latency_ms: 99 })),
    }),
  ];

  it("is the chain its upstreams belong to", () => {
    const [row] = buildTxRows(parse(sent("505", ["publicnode", "base-alchemy"])), new UpstreamIndex(routers as unknown as RouterTopology[]));
    expect(row).toMatchObject({ spec: "BASE", outcome: "unknown" });
    expect(onChain(row!, "BASE")).toBe(true);
    expect(onChain(row!, "ETH1")).toBe(false);
  });

  it("with nothing to settle it, it stays open and lists under each chain it could be on", () => {
    const [row] = buildTxRows(parse(sent("506", ["publicnode"])), new UpstreamIndex(routers as unknown as RouterTopology[]));
    expect(row).toMatchObject({ spec: null, specs: ["BASE", "ETH1"] });
    expect(onChain(row!, "BASE") && onChain(row!, "ETH1")).toBe(true);
  });

  it("its router's stream names the chain, not its node", () => {
    const labelled = sent("507", ["publicnode"]).map((l) => ({ ...l, labels: { chain: "base" } }));
    const [row] = buildTxRows(parse(labelled), new UpstreamIndex(routers as unknown as RouterTopology[]));
    expect(row).toMatchObject({ spec: "BASE", outcome: "unknown" });
    expect(row!.specs).toBeUndefined();
  });
});

describe("LokiClient credentials", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("sends basic auth only with both halves, and the org only when set", async () => {
    const sent: Headers[] = [];
    vi.stubGlobal("fetch", async (_input: URL | string, init?: RequestInit) => {
      sent.push(new Headers(init?.headers));
      return Response.json({ status: "success", data: { result: [] } });
    });
    await new LokiClient("http://loki:3100", 1000).queryRange("q", 0, 1, 1, "forward");
    await new LokiClient("http://loki:3100", 1000, undefined, { username: "acme", password: "s3cret", orgId: "acme" }).count("q");
    await new LokiClient("http://loki:3100", 1000, undefined, { username: "acme" }).queryRange("q", 0, 1, 1, "forward");
    expect(sent[0]!.get("authorization")).toBeNull();
    expect(sent[0]!.get("x-scope-orgid")).toBeNull();
    expect(sent[1]!.get("authorization")).toBe(`Basic ${Buffer.from("acme:s3cret").toString("base64")}`);
    expect(sent[1]!.get("x-scope-orgid")).toBe("acme");
    expect(sent[2]!.get("authorization")).toBeNull(); // half a pair sends nothing
  });
});

describe("a transaction no upstream could be chosen for", () => {
  it("is still a transaction, failed - nothing was sent - on the chain its relay_end names", () => {
    const lines = [
      at(1000, { GUID: "77", path: "/", body: '{"jsonrpc":"2.0","id":1,"method":"eth_sendRawTransaction","params":["0x"]}', message: RECEIVED }),
      ev(1002, {
        GUID: "77", method: "eth_sendRawTransaction", chain: "ETH1", outcome: "rejected_before_dispatch", stop_reason: "", served_by: "", status: 200, has_reply: false, latency_ms: 2,
        error_code: "PROTOCOL_NO_PROVIDERS", error: "no pairings available", attempts: [],
      }),
    ];
    const [row] = rowsOf(lines);
    expect(row).toMatchObject({ guid: "77", spec: "ETH1", outcome: "failed", attempts: [], replyMs: 2 });
  });
});

describe("a range too heavy for one read", () => {
  const HOUR = 3_600_000;
  it("reads the newest part the budget allows, and an empty part still says where to read on", async () => {
    const reads: [number, number][] = [];
    // A day that weighs four budgets: the newest six hours fit one.
    const loki = {
      async labelValues() { return null; }, async hasStreams() { return null; }, async volume(_s: string, a: number, b: number) { return ((b - a) / (24 * HOUR)) * 4 * LOG_READ_BUDGET_BYTES; },
      async queryRange(_q: string, startMs: number, endMs: number) { reads.push([startMs, endMs]); return []; },
    } as unknown as LokiClient;
    const r = await new TransactionsService(loki, '{service="router"}').report({ startMs: 0, endMs: 24 * HOUR });
    expect(reads).toEqual([[18 * HOUR, 24 * HOUR]]);
    expect(r).toMatchObject({ available: true, rows: [], total: 0, more: true, range: { startMs: 0, endMs: 24 * HOUR } });
    expect(r.nextBefore).toBeCloseTo(18 * HOUR, 0);
  });
});
