/**
 * Per-(spec × interface) catalog of RPC methods used by the "Try it" drawer.
 *
 * Two sources, in priority order:
 *
 *  1. `chain-methods.generated.json` — full lava-specs coverage, produced by
 *     `scripts/generate-try-me-catalog.mjs` from the spec proposals in
 *     `lava-specs/` (imports resolved transitively, debug/trace/blockbook/
 *     solidity add-on collections mapped to tiers, archive synthesised from the collection
 *     `archive` extension + curated hints). Keyed by exact spec index
 *     (`ETH1`, `COSMOSHUB`, …); a string value is an alias to an identical
 *     entry (testnets mostly alias their mainnet).
 *
 *  2. The hand-curated FAMILY_METHODS below — fallback for spec indices the
 *     generated catalog doesn't know (or interfaces a spec doesn't declare),
 *     resolved by `familyForSpec` prefix matching. This is the pre-generator
 *     catalog, kept so nothing regresses when the JSON lacks an index.
 *
 * The generated JSON is ~590 KB — well over the ~300 KB static-import budget —
 * so it is loaded with a dynamic `import()` (its own async chunk) kicked off
 * at module load. Until it resolves, `getInterfaceConfig` serves the family
 * fallback; components can re-render on arrival via
 * `subscribeCatalog`/`getCatalogVersion` (see `useSyncExternalStore` in
 * `EndpointRow`). Tests should `await catalogReady`.
 *
 * `params` is intentionally a JSON string so the drawer can render it directly
 * in a single editable textarea (preserves the user's edits even when the JSON
 * isn't currently valid). It's parsed at submit time.
 *
 * For REST commands `command.method` is the HTTP verb (GET/POST/...) and
 * `command.params` is the path appended to the local endpoint URL. For GraphQL
 * commands `command.method` is the root field and `command.params` is the
 * query document.
 */

import { familyForSpecIndex, isKnownSpecIndex } from "@sr/shared";

export interface AddonCommand {
  /** JSON-RPC method name, HTTP verb for REST commands, or the root field
   *  for GraphQL commands. */
  method: string;
  label: string;
  /** JSON string for JSON-RPC params, path string for REST, or the query
   *  document for GraphQL. */
  params: string;
  /** One-line human description (from the curated hints). */
  desc?: string;
  /** Runs as-is: the params it ships with are already a complete request.
   *  These are the commands the drawer opens on. */
  ready?: boolean;
  /** Demonstrably needs the caller to fill something in first — a
   *  placeholder, a documented argument, or a spec arity rule. Neither flag
   *  means the catalog doesn't know, and nothing is claimed. */
  needsInput?: boolean;
  /** Internal path of the spec collection that serves this command (`/v2`,
   *  `/P`), when it is served under one. NOT part of what the caller sends
   *  through the router — the router matches on the method/api name and dials
   *  the upstream pinned to that name's collection. It is what the DIRECT
   *  leg needs, where the caller addresses one upstream url by hand. */
  internalPath?: string;
  /** REST only: this name is declared under more than one internal path, and
   *  the router's REST lookup is keyed by (name, verb) with no path — so one
   *  collection wins and the other is only reachable direct. */
  ambiguous?: boolean;
}

export type Tier = "regular" | "archive" | "debug" | "trace" | "blockbook" | "solidity";

export interface InterfaceConfig {
  regular: AddonCommand[];
  archive: AddonCommand[] | null;
  debug: AddonCommand[] | null;
  trace: AddonCommand[] | null;
  /** BTC-family `bb_*` methods, from the spec's `blockbook` add-on. */
  blockbook: AddonCommand[] | null;
  /** TRON's `/walletsolidity/*` REST methods, from the spec's `solidity` add-on. */
  solidity: AddonCommand[] | null;
}

/**
 * Split a command list into its internal-path groups, in first-appearance
 * order — the dropdown renders each as an `<optgroup>`.
 *
 * A single group means the interface is served from one place, which is every
 * chain but the handful that split one across paths (TON's REST /v2 + /v3,
 * AVAX's jsonrpc /C/rpc + /P + /X). Those get `[null, rows]`: a heading that
 * says nothing is worse than no heading. Commands with no path of their own
 * sit under "root" once anything else is grouped, because unlabelled rows
 * next to labelled ones read as belonging to the group above them.
 */
export function groupByInternalPath<T extends { cmd: AddonCommand }>(
  rows: T[],
): (readonly [string | null, T[]])[] {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const path = row.cmd.internalPath ?? "";
    const list = groups.get(path);
    if (list) list.push(row);
    else groups.set(path, [row]);
  }
  if (groups.size <= 1) return [[null, rows] as const];
  return [...groups.entries()].map(
    ([path, group]) => [path === "" ? "root" : path, group] as const,
  );
}

/** Chain families the static fallback catalog covers. */
export type ChainFamily =
  | "evm"
  | "solana"
  | "near"
  | "starknet"
  | "cosmos"
  | "bitcoin";

/** Storage key for the methods catalog. WS variants share the catalog of their
 *  HTTP counterpart; `grpc-web` shares with `grpc`. The drawer accepts the
 *  wider `CatalogInterface` and we collapse to a storage key via `storageKey`. */
export type CatalogStorageKey = "jsonrpc" | "tendermintrpc" | "rest" | "grpc" | "graphql";

/** Interface ids the Try-it drawer recognises. Wider than `CatalogStorageKey`
 *  because WS variants and `grpc-web` are valid drawer inputs even though they
 *  read methods from the HTTP/gRPC catalogs. */
export type CatalogInterface =
  | "jsonrpc"
  | "jsonrpc-ws"
  | "tendermintrpc"
  | "tendermintrpc-ws"
  | "rest"
  | "grpc"
  | "grpc-web"
  | "graphql";

/* ── Generated catalog (full lava-specs coverage) ────────────────────────── */

/** Compact command shape emitted by the generator — see the script header. */
interface GeneratedCmd {
  /** Method name / REST path template / grpc `pkg.Service/Method` /
   *  GraphQL root field. */
  m: string;
  /** HTTP verb for REST when not GET. */
  v?: string;
  /** Curated label when different from `m`. */
  l?: string;
  /** Example params (JSON string / concrete REST path) when curated. */
  p?: string;
  /** Curated one-line description. */
  d?: string;
  /** 1 when the command runs as-is (see the generator's `runnability`). */
  r?: 1;
  /** 1 when it demonstrably needs caller input first. */
  n?: 1;
  /** Internal path of the collection serving it (`/v2`, `/P`), when there is
   *  exactly one. */
  ip?: string;
  /** 1 when this REST name is served under more than one internal path. */
  a?: 1;
}

type GeneratedTiers = Partial<Record<Tier, GeneratedCmd[]>>;
type GeneratedEntry = Partial<Record<CatalogStorageKey, GeneratedTiers>>;
/** String values alias another index with an identical catalog. */
type GeneratedCatalog = Record<string, GeneratedEntry | string>;

let generatedCatalog: GeneratedCatalog | null = null;
let catalogVersion = 0;
const catalogListeners = new Set<() => void>();

/**
 * Resolves once the generated catalog chunk has loaded (or failed — the
 * family fallback then stays in effect). Kicked off at module load.
 */
export const catalogReady: Promise<void> = import(
  "./chain-methods.generated.json"
).then(
  (mod) => {
    generatedCatalog = mod.default as unknown as GeneratedCatalog;
    catalogVersion = 1;
    for (const listener of catalogListeners) listener();
  },
  () => {
    /* chunk failed to load — keep serving the family fallback */
  },
);

/** Subscribe to catalog arrival — `useSyncExternalStore`-compatible. */
export function subscribeCatalog(listener: () => void): () => void {
  catalogListeners.add(listener);
  return () => catalogListeners.delete(listener);
}

/** 0 until the generated catalog is loaded, 1 after. */
export function getCatalogVersion(): number {
  return catalogVersion;
}

/** Follow alias strings (`SEP1` → `ETH1`) to the canonical entry. */
function resolveGeneratedEntry(
  spec: string,
): { index: string; entry: GeneratedEntry } | null {
  if (!generatedCatalog) return null;
  let index = spec;
  let entry = generatedCatalog[index];
  for (let hops = 0; typeof entry === "string" && hops < 4; hops++) {
    index = entry;
    entry = generatedCatalog[index];
  }
  return entry !== undefined && typeof entry === "object"
    ? { index, entry }
    : null;
}

function expandCommand(cmd: GeneratedCmd, key: CatalogStorageKey): AddonCommand {
  const method = key === "rest" ? (cmd.v ?? "GET") : cmd.m;
  // Same defaults the generator drops: an empty object for gRPC and for
  // CometBFT (which rejects `[]` on any method with optional arguments), an
  // empty array elsewhere, the path itself for REST, and a query selecting
  // the bare root field for GraphQL.
  const params =
    cmd.p ??
    (key === "rest"
      ? cmd.m
      : key === "graphql"
        ? `{ ${cmd.m} }`
        : key === "grpc" || key === "tendermintrpc"
          ? "{}"
          : "[]");
  const out: AddonCommand = { method, label: cmd.l ?? cmd.m, params };
  if (cmd.d) out.desc = cmd.d;
  if (cmd.r) out.ready = true;
  if (cmd.n) out.needsInput = true;
  if (cmd.ip) out.internalPath = cmd.ip;
  if (cmd.a) out.ambiguous = true;
  return out;
}

function expandTier(
  cmds: GeneratedCmd[] | undefined,
  key: CatalogStorageKey,
): AddonCommand[] | null {
  if (!cmds || cmds.length === 0) return null;
  return cmds.map((c) => expandCommand(c, key));
}

/** Expanded `{m,p,d}` → `AddonCommand` configs, memoized per canonical
 *  (index, storage key) so React memos keyed on the object don't churn. */
const EXPANDED_CACHE = new Map<string, InterfaceConfig>();

function generatedInterfaceConfig(
  spec: string,
  key: CatalogStorageKey,
): InterfaceConfig | null {
  const resolved = resolveGeneratedEntry(spec);
  if (!resolved) return null;
  const tiers = resolved.entry[key];
  if (!tiers) return null;
  const cacheKey = `${resolved.index}|${key}`;
  let cfg = EXPANDED_CACHE.get(cacheKey);
  if (!cfg) {
    cfg = {
      regular: expandTier(tiers.regular, key) ?? [],
      archive: expandTier(tiers.archive, key),
      debug: expandTier(tiers.debug, key),
      trace: expandTier(tiers.trace, key),
      blockbook: expandTier(tiers.blockbook, key),
      solidity: expandTier(tiers.solidity, key),
    };
    EXPANDED_CACHE.set(cacheKey, cfg);
  }
  return cfg;
}

/* ── Static fallback catalogs (family-keyed, pre-generator) ──────────────── */

const EVM_JSONRPC: InterfaceConfig = {
  regular: [
    { method: "eth_blockNumber", label: "eth_blockNumber", params: "[]", desc: "Returns the latest block number." },
    {
      method: "eth_getBalance",
      label: "eth_getBalance",
      params: '["0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045", "latest"]',
      desc: "Returns the Ether balance of an address in wei.",
    },
    {
      method: "eth_getBlockByNumber",
      label: "eth_getBlockByNumber",
      params: '["latest", false]',
      desc: "Returns block info for a given block number.",
    },
    {
      method: "eth_getTransactionByHash",
      label: "eth_getTransactionByHash",
      params: '["0x..."]',
      desc: "Returns a transaction matching the given hash.",
    },
    { method: "eth_gasPrice", label: "eth_gasPrice", params: "[]", desc: "Returns the current gas price in wei." },
    {
      method: "eth_estimateGas",
      label: "eth_estimateGas",
      params: '[{"to":"0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48","value":"0x0"}]',
      desc: "Estimates the gas needed for a transaction.",
    },
    {
      method: "eth_call",
      label: "eth_call",
      params: '[{"to":"0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48","data":"0x18160ddd"}, "latest"]',
      desc: "Executes a read-only call — great for reading contract state (e.g. ERC-20 totalSupply).",
    },
    {
      method: "eth_getLogs",
      label: "eth_getLogs",
      params: '[{"address":"0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48","fromBlock":"latest","toBlock":"latest"}]',
      desc: "Returns logs matching a given filter object.",
    },
    {
      method: "eth_getCode",
      label: "eth_getCode",
      params: '["0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48", "latest"]',
      desc: "Returns the bytecode at a given address.",
    },
    { method: "net_version", label: "net_version", params: "[]", desc: "Returns the current network ID as a string." },
    { method: "web3_clientVersion", label: "web3_clientVersion", params: "[]", desc: "Returns the current client version string." },
  ],
  archive: [
    {
      method: "eth_getBalance",
      label: "Get Balance (Archive)",
      params: '["0x0000000000000000000000000000000000000000", "0x2C2A2"]',
    },
    {
      method: "eth_getStorageAt",
      label: "Get Storage At",
      params: '["0x0000000000000000000000000000000000000000", "0x0", "0x2C2A2"]',
    },
    {
      method: "eth_getCode",
      label: "Get Code",
      params: '["0x0000000000000000000000000000000000000000", "0x2C2A2"]',
    },
  ],
  debug: null,
  trace: null,
  blockbook: null,
  solidity: null,
};

const SOLANA_JSONRPC: InterfaceConfig = {
  regular: [
    { method: "getLatestBlockhash", label: "getLatestBlockhash", params: "[]", desc: "Returns the latest blockhash and last valid block height." },
    { method: "getSlot", label: "getSlot", params: "[]", desc: "Returns the current slot." },
    {
      method: "getBalance",
      label: "getBalance",
      params: '["11111111111111111111111111111111"]',
      desc: "Returns the lamport balance of the account at the provided pubkey.",
    },
    { method: "getBlockHeight", label: "getBlockHeight", params: "[]", desc: "Returns the current block height of the node." },
    {
      method: "getTransaction",
      label: "getTransaction",
      params: '["base58 tx signature…"]',
      desc: "Returns transaction details for a confirmed transaction.",
    },
    {
      method: "getAccountInfo",
      label: "getAccountInfo",
      params: '["11111111111111111111111111111111"]',
      desc: "Returns all information associated with the account.",
    },
    { method: "getEpochInfo", label: "getEpochInfo", params: "[]", desc: "Returns information about the current epoch." },
    { method: "getHealth", label: "getHealth", params: "[]", desc: "Returns the health of the node." },
  ],
  archive: null,
  debug: null,
  trace: null,
  blockbook: null,
  solidity: null,
};

const NEAR_JSONRPC: InterfaceConfig = {
  regular: [
    { method: "status", label: "status", params: "[]", desc: "Returns the state of the node." },
    { method: "block", label: "block", params: '{"block_id":"latest"}', desc: "Returns details of a specific block." },
    { method: "gas_price", label: "gas_price", params: '{"block_id":"latest"}', desc: "Returns the gas price for a specific block." },
    { method: "network_info", label: "network_info", params: "[]", desc: "Returns network info such as active peers." },
  ],
  archive: [
    {
      method: "query",
      label: "Query (Archive)",
      params: '{"request_type":"view_account","account_id":"example.testnet","block_id":10000000}',
    },
  ],
  debug: null,
  trace: null,
  blockbook: null,
  solidity: null,
};

const STARKNET_JSONRPC: InterfaceConfig = {
  regular: [
    { method: "starknet_blockNumber", label: "starknet_blockNumber", params: "[]", desc: "Get the most recent accepted block number." },
    {
      method: "starknet_getBlockWithTxs",
      label: "starknet_getBlockWithTxs",
      params: '["latest"]',
      desc: "Get block information with full transactions.",
    },
    { method: "starknet_syncing", label: "starknet_syncing", params: "[]", desc: "Returns sync status, or false if not syncing." },
    { method: "starknet_chainId", label: "starknet_chainId", params: "[]", desc: "Return the currently configured StarkNet chain id." },
  ],
  archive: [
    {
      method: "starknet_getStorageAt",
      label: "Get Storage At",
      params: '{"contract_address":"0x049d36570d4e46f48e99674bd3fcc84644ddd6b96f7c741b1562b82f9e004dc7","key":"0x0341c1bdfd89f69748aa00b5742b03adbffd79b8e80cab5c50d91cd8c2a79be1","block_id":{"block_number":123456}}',
    },
  ],
  debug: null,
  trace: null,
  blockbook: null,
  solidity: null,
};

const COSMOS_TENDERMINT: InterfaceConfig = {
  regular: [
    { method: "abci_info", label: "abci_info", params: "[]", desc: "Returns ABCI application data." },
    { method: "net_info", label: "net_info", params: "[]", desc: "Returns active peer network info." },
    { method: "health", label: "health", params: "[]", desc: "Returns node health — empty = healthy." },
  ],
  archive: [{ method: "block", label: "Block (Archive)", params: '{"height":"340801"}' }],
  debug: null,
  trace: null,
  blockbook: null,
  solidity: null,
};

const COSMOS_REST: InterfaceConfig = {
  regular: [
    {
      method: "GET",
      label: "/blocks/latest",
      params: "/cosmos/base/tendermint/v1beta1/blocks/latest",
      desc: "Returns the latest block.",
    },
    {
      method: "GET",
      label: "/node_info",
      params: "/cosmos/base/tendermint/v1beta1/node_info",
      desc: "Returns connected node info.",
    },
    {
      method: "GET",
      label: "/validators",
      params: "/cosmos/staking/v1beta1/validators",
      desc: "Returns all validators.",
    },
    {
      method: "GET",
      label: "/supply",
      params: "/cosmos/bank/v1beta1/supply",
      desc: "Returns total coin supply.",
    },
  ],
  archive: [
    {
      method: "GET",
      label: "Block (Archive)",
      params: "/cosmos/base/tendermint/v1beta1/blocks/340801",
    },
  ],
  debug: null,
  trace: null,
  blockbook: null,
  solidity: null,
};

const BITCOIN_JSONRPC: InterfaceConfig = {
  regular: [
    { method: "getblockchaininfo", label: "getblockchaininfo", params: "[]", desc: "Returns blockchain state info." },
    { method: "getblockcount", label: "getblockcount", params: "[]", desc: "Returns the current block height." },
    { method: "getbestblockhash", label: "getbestblockhash", params: "[]", desc: "Returns the hash of the chain tip." },
    { method: "getnetworkinfo", label: "getnetworkinfo", params: "[]", desc: "Returns P2P networking state." },
    { method: "getmempoolinfo", label: "getmempoolinfo", params: "[]", desc: "Returns mempool state info." },
  ],
  archive: [{ method: "getblockhash", label: "Get Block Hash", params: "[800000]" }],
  debug: null,
  trace: null,
  blockbook: null,
  solidity: null,
};

/**
 * Params that still need the caller to fill something in — the same rule the
 * generator applies (`PLACEHOLDER` in generate-try-me-catalog.mjs). The static
 * catalogs below predate the flags and are all hand-curated, so "has a
 * placeholder" is the whole question for them.
 */
const PLACEHOLDER = /\.\.\.|<[^>]{2,}>|\{[a-z_ ]+\}/i;

/** Stamp ready / needsInput onto a hand-written config, so the fallback
 *  catalog answers "does this run as-is?" the same way the generated one does. */
function classify(cfg: InterfaceConfig): InterfaceConfig {
  const mark = (list: AddonCommand[] | null): AddonCommand[] | null =>
    list?.map((cmd) =>
      PLACEHOLDER.test(cmd.params)
        ? { ...cmd, needsInput: true }
        : { ...cmd, ready: true },
    ) ?? null;
  return {
    regular: mark(cfg.regular) ?? [],
    archive: mark(cfg.archive),
    debug: mark(cfg.debug),
    trace: mark(cfg.trace),
    blockbook: mark(cfg.blockbook),
    solidity: mark(cfg.solidity),
  };
}

export const FAMILY_METHODS: Record<
  ChainFamily,
  Partial<Record<CatalogStorageKey, InterfaceConfig>>
> = {
  evm: { jsonrpc: classify(EVM_JSONRPC) },
  solana: { jsonrpc: classify(SOLANA_JSONRPC) },
  near: { jsonrpc: classify(NEAR_JSONRPC) },
  starknet: { jsonrpc: classify(STARKNET_JSONRPC) },
  cosmos: { tendermintrpc: classify(COSMOS_TENDERMINT), rest: classify(COSMOS_REST) },
  bitcoin: { jsonrpc: classify(BITCOIN_JSONRPC) },
};

/**
 * Map a spec label (the Prometheus `spec` label: `ETH1`, `SOLANA`, …) to
 * a catalog family via its uppercase prefix. Returns null when no prefix
 * matches — callers fall back per-interface (jsonrpc → evm, rest /
 * tendermintrpc → cosmos) so unknown chains still get a sensible catalog.
 */
/** The generated chain-map assigns each index a chain-type family (from
 *  lava-specs + the v1 overlay; `ChainFamily` in @sr/shared lists them). The try-me catalog only curates method
 *  sets for these 6; every other family collapses to its closest match so an
 *  unknown index still gets a sensible fallback drawer. (The generated
 *  per-spec catalog is tried first anyway — this only fires for indices the
 *  generator didn't emit.) */
const MAP_FAMILY_TO_CATALOG: Record<string, ChainFamily> = {
  evm: "evm",
  "evm-arbitrum": "evm",
  avalanchep: "evm",
  cosmos: "cosmos",
  solana: "solana",
  near: "near",
  starknet: "starknet",
  bitcoin: "bitcoin",
};

export function familyForSpec(spec: string): ChainFamily | null {
  return MAP_FAMILY_TO_CATALOG[familyForSpecIndex(spec)] ?? null;
}

/** Fallback family per storage key for specs no prefix rule covers. GraphQL
 *  has none: a GraphQL schema is the chain's own, so no other chain's root
 *  fields would answer. */
const FALLBACK_FAMILY: Partial<Record<CatalogStorageKey, ChainFamily>> = {
  jsonrpc: "evm",
  rest: "cosmos",
  tendermintrpc: "cosmos",
  grpc: "cosmos",
};

/** Every interface the drawer accepts. The drawer renders snippets for all
 *  of them; whether Send is wired up is decided by `ifaceCanFire` below. */
const SUPPORTED_CATALOG_INTERFACES: CatalogInterface[] = [
  "jsonrpc",
  "jsonrpc-ws",
  "rest",
  "tendermintrpc",
  "tendermintrpc-ws",
  "grpc",
  "grpc-web",
  "graphql",
];

/** True when the iface is something the Try-it drawer can handle today. */
export function isCatalogInterface(iface: string): iface is CatalogInterface {
  return (SUPPORTED_CATALOG_INTERFACES as string[]).includes(iface);
}

/**
 * The WebSocket twin of an interface, or null when it has none. The router
 * serves the upgrade on the SAME listen address as the base interface (path
 * -scoped: `/ws`, `/websocket`), so the two are one endpoint with two
 * transports — which is what the Try-it drawer's transport toggle switches
 * between. REST, gRPC and GraphQL have no ws form: the router serves GraphQL
 * over HTTP POST only.
 */
export function wsVariantOf(iface: CatalogInterface): CatalogInterface | null {
  if (iface === "jsonrpc" || iface === "jsonrpc-ws") return "jsonrpc-ws";
  if (iface === "tendermintrpc" || iface === "tendermintrpc-ws") return "tendermintrpc-ws";
  return null;
}

/** The plain-HTTP twin of an interface — identity for the ones already HTTP. */
export function httpVariantOf(iface: CatalogInterface): CatalogInterface {
  if (iface === "jsonrpc-ws") return "jsonrpc";
  if (iface === "tendermintrpc-ws") return "tendermintrpc";
  return iface;
}

/** Collapse the drawer-facing iface to the storage key the catalog is keyed by. */
export function storageKey(iface: CatalogInterface): CatalogStorageKey {
  if (iface === "jsonrpc-ws") return "jsonrpc";
  if (iface === "tendermintrpc-ws") return "tendermintrpc";
  if (iface === "grpc-web") return "grpc";
  return iface;
}

/** Whether the drawer's Send button can actually dial this transport from
 *  the browser. gRPC needs HTTP/2 trailers (not exposed to fetch) and
 *  gRPC-Web needs protobuf-encoded payloads — neither is feasible without
 *  generated stubs. Both still get a drawer with copy-pasteable snippets. */
export function ifaceCanFire(iface: CatalogInterface): boolean {
  return iface !== "grpc" && iface !== "grpc-web";
}

/**
 * A gRPC surface the catalog knows no methods for. EMPTY, not null: the
 * generator only emits a `grpc` entry for the 28 spec indices whose proposals
 * declare a gRPC collection, but a deployment can publish a GRPCRoute for any
 * chain it likes — and the drawer has something honest to say about all of
 * them (the dial address, and the server-reflection call that asks the
 * endpoint itself what it serves). Hiding "Try now" for want of a method list
 * left those endpoints with no console at all.
 */
const GRPC_NO_CATALOG: InterfaceConfig = {
  regular: [],
  archive: null,
  debug: null,
  trace: null,
  blockbook: null,
  solidity: null,
};

/** Identity-stable add-on-stripped variants, so React memos keyed on the
 *  config object don't churn when a deployment declares no add-ons. Keyed by
 *  (config, the add-ons it was filtered against). */
const STRIPPED_CACHE = new Map<InterfaceConfig, Map<string, InterfaceConfig>>();

/** Add-on tiers are a DEPLOYMENT capability, not a chain one: the spec knows
 *  `debug_*` exists, but a router with no debug upstream answers every one of
 *  them with "No Providers For Addon". Offer only what the mounted config
 *  declares. */
function withAddons(cfg: InterfaceConfig, addons: readonly string[]): InterfaceConfig {
  const has = (addon: string) => addons.some((a) => a.toLowerCase() === addon);
  const wanted = {
    archive: has("archive"),
    debug: has("debug"),
    trace: has("trace"),
    blockbook: has("blockbook"),
    solidity: has("solidity"),
  };
  const drops = (["archive", "debug", "trace", "blockbook", "solidity"] as const).filter(
    (tier) => cfg[tier] !== null && !wanted[tier],
  );
  if (drops.length === 0) return cfg;
  const cacheKey = drops.join(",");
  let perConfig = STRIPPED_CACHE.get(cfg);
  if (!perConfig) {
    perConfig = new Map();
    STRIPPED_CACHE.set(cfg, perConfig);
  }
  let stripped = perConfig.get(cacheKey);
  if (!stripped) {
    stripped = { ...cfg };
    for (const tier of drops) stripped[tier] = null;
    perConfig.set(cacheKey, stripped);
  }
  return stripped;
}

/**
 * Look up the per-tier method catalog for a (spec, iface) pair. Exact spec
 * index in the generated catalog wins; the family heuristic covers unknown
 * indices and interfaces the spec doesn't declare. Returns null when neither
 * source has a catalog — caller (`EndpointRow`) hides the Try-it action in
 * that case. `addons` are the ones the mounted config declares on this
 * endpoint's upstreams; add-on tiers the deployment can't serve are dropped.
 */
export function getInterfaceConfig(
  spec: string,
  iface: string,
  addons: readonly string[],
): InterfaceConfig | null {
  if (!isCatalogInterface(iface)) return null;
  const key = storageKey(iface);
  let cfg = generatedInterfaceConfig(spec, key);
  if (!cfg) {
    // Fallback catalog for a spec the generator didn't emit. Use the spec's
    // own family; if that family lacks a method set for THIS interface, use
    // the per-interface default family (rest/tendermintrpc/grpc → cosmos) so
    // an unknown chain a router exposes over any interface still gets a
    // drawer. `getKnownFamily` returns null for a genuinely-known spec
    // (already in the map) so we don't invent a rest catalog for an
    // EVM-only chain that merely happens to be missing from the JSON.
    const family = familyForSpec(spec);
    cfg = family ? FAMILY_METHODS[family][key] ?? null : null;
    const fallback = FALLBACK_FAMILY[key];
    if (!cfg && fallback && !isKnownSpecIndex(spec)) {
      cfg = FAMILY_METHODS[fallback][key] ?? null;
    }
    // Never borrow another chain's gRPC methods — an EVM chain's gRPC surface
    // is not cosmos's — but never hide the console either.
    if (!cfg && key === "grpc") return GRPC_NO_CATALOG;
  }
  if (!cfg) return null;
  return withAddons(cfg, addons);
}

export const TIER_ORDER: Tier[] = ["regular", "archive", "debug", "trace", "blockbook", "solidity"];

/** How many commands the dropdown opens on before "Show all". A chain can
 *  have hundreds of runnable paths (a Cosmos LCD has ~100); past a dozen it
 *  stops being a short list you scan and becomes the long list again. */
export const HEAD_LIMIT = 12;

/**
 * The commands the dropdown opens on: only ones that can be SENT AS-IS.
 *
 * That is the whole contract of this list — everything in it works on the
 * chain it is shown for, with the params it arrives with. `preferred` (the
 * curated name map's key order) decides which ready commands lead; the rest
 * of the ready set fills up to `HEAD_LIMIT` behind them, in catalog order,
 * which puts the curated hints first because that is how they are emitted.
 *
 * Empty when nothing in the tier is known-runnable — the caller then shows
 * the full list rather than a head that promises something it can't keep.
 */
export function headCommands(
  commands: AddonCommand[],
  preferred: (cmd: AddonCommand) => boolean = () => false,
): AddonCommand[] {
  const ready = commands.filter((cmd) => cmd.ready);
  const leading = ready.filter(preferred);
  const rest = ready.filter((cmd) => !leading.includes(cmd));
  return [...leading, ...rest].slice(0, HEAD_LIMIT);
}

/**
 * The command a tier preselects: its first one that can be sent as-is, in
 * catalog order (curated hints lead it). The catalog's first entry is no
 * guide on its own: every EVM debug tier leads with `debug_traceTransaction`,
 * which wants a hash.
 *
 * A tier with nothing runnable opens on its first command, which is a
 * roll-call gap (`no-runnable-defaults.generated.json`). Null for an empty
 * tier.
 */
export function defaultCommand(commands: AddonCommand[]): AddonCommand | null {
  return commands.find((cmd) => cmd.ready) ?? commands[0] ?? null;
}

/** Flatten the InterfaceConfig into `[tier, command, indexInTier]` triples in
 *  the order the drawer should render. Used to power the method dropdown. */
export function listMethods(
  cfg: InterfaceConfig,
): { tier: Tier; index: number; command: AddonCommand }[] {
  const out: { tier: Tier; index: number; command: AddonCommand }[] = [];
  for (const tier of TIER_ORDER) {
    const list = cfg[tier];
    if (!list) continue;
    list.forEach((command, index) => out.push({ tier, index, command }));
  }
  return out;
}
