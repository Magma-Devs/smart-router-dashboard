#!/usr/bin/env node
/**
 * Generate the full-coverage Try-it method catalog from the lava-specs repo.
 *
 *   LAVA_SPECS_DIR=~/projects/lava-specs node scripts/generate-try-me-catalog.mjs
 *
 * Reads every `*.json` proposal file in the specs dir, resolves spec `imports`
 * transitively (COSMOSHUB → COSMOSSDK50 → COSMOSSDK → IBC/TENDERMINT) plus the
 * within-spec `inheritance_apis` collection links (STRK "" ← HTTP-ONLY/WS-ONLY,
 * AVAX /C/rpc ← ""), and emits
 * `src/components/try-me/chain-methods.generated.json`:
 *
 *   { [specIndex]:
 *       string                               // alias — identical to that index
 *     | { [iface in jsonrpc|rest|tendermintrpc|grpc|graphql]?: {
 *          regular?: Cmd[]; archive?: Cmd[]; debug?: Cmd[]; trace?: Cmd[];
 *          blockbook?: Cmd[]; solidity?: Cmd[] } } }
 *
 *   Cmd = { m: string; v?: string; l?: string; p?: string; d?: string;
 *           ip?: string; a?: 1 }
 *     m  method name (JSON-RPC method / REST path template / grpc Svc/Method
 *        / GraphQL root field)
 *     v  HTTP verb for REST when not GET
 *     l  label when different from m (curated)
 *     p  example params when known (JSON string, concrete REST path, or a
 *        GraphQL query document); omitted when it equals the interface
 *        default ("[]" / the path template itself / "{}" / "{ <field> }")
 *     d  one-line description (curated)
 *     ip internal path of the collection that serves it (`/v2`, `/P`), when
 *        the method is served under one. NOT part of the identifier — see
 *        "Internal paths" below
 *     a  1 when this REST name is declared under MORE than one internal path,
 *        so the router's name-keyed lookup can only resolve it to one of them
 *
 * Tier derivation (verified against the spec data):
 *   - collection_data.add_on ""        → regular
 *   - collection_data.add_on "debug"   → debug
 *   - collection_data.add_on "trace"   → trace
 *   - collection_data.add_on "arbtrace"→ trace  (Arbitrum's trace add-on)
 *   - collection_data.add_on "blockbook" → blockbook (BTC's bb_* methods,
 *     inherited by every spec that imports BTC; a node url declares it with
 *     `addons: ["blockbook"]`)
 *   - collection_data.add_on "solidity" → solidity (TRON's /walletsolidity/*
 *     confirmed-state REST api, inherited by TRXT and TRXN; a node url
 *     declares it with `addons: ["solidity"]`)
 *   - other add_ons (bundler, warp, blockdaemon, indexer, admin,
 *     compound-v3, aave-v3) have no tier in the drawer → skipped
 *   - archive is NOT a method list in the specs: it's a collection-level
 *     extension (`api_collections[].extensions[].name === "archive"`, with a
 *     cu_multiplier + block rule). A spec/interface whose collections carry
 *     the extension (own or inherited) is archive-capable; its archive tier
 *     is synthesised from the curated ARCHIVE_HINTS below, filtered to
 *     methods that actually exist in the regular tier.
 *
 * Collection selection: for each (interface, tier) EVERY internal_path is
 * emitted. A spec that splits an interface across paths serves all of them —
 * TON's /v2 + /v3, AVAX's /C/rpc + /P + /X — and emitting one silently dropped
 * the others. All collection `type` variants merge (REST specs split GET/POST
 * into sibling collections).
 *
 * Internal paths ride as `ip` METADATA, never inside `m`. What a client sends
 * through the router is the api name exactly as the spec declares it — the
 * router matches REST by api name alone (`matchSpecApiByName`, smart-router
 * `protocol/chainlib/base_chain_parser.go`) and then dials the node-url
 * pinned to that api's collection. A prefixed identifier does not route:
 *
 *   GET /getMasterchainInfo     → 200, toncenter v2 answers
 *   GET /v2/getMasterchainInfo  → {"code":12,"message":"Not Implemented"}
 *
 * `ip` is what the DIRECT-to-upstream leg needs instead: an upstream pinned
 * to `/v2` is already the v2 root, while an unpinned one is the shared root
 * the router would have appended `/v2` to (`chain_router.go`
 * `autoGenerateMissingInternalPaths`: `nodeUrl.Url = baseUrl + internalPath`).
 * See `src/components/try-me/direct-request.ts`.
 *
 * REST emits one command per (name, internal path) — TON's `/estimateFee`
 * exists under both /v2 and /v3 and they are different calls. Both carry
 * `a: 1`, because the router's name-keyed REST lookup can reach only one of
 * them. Other interfaces emit one command per NAME (a jsonrpc method resolves
 * from the root url whatever its collection), carrying `ip` only when the
 * name is unique to one path.
 *
 * Disabled specs (enabled:false — the abstract cosmossdk/ibc/tendermint base
 * specs) are indexed for import resolution but not emitted. Disabled
 * COLLECTIONS are kept as inheritance templates but never emitted directly:
 * AVAX disables the "" path (serving happens at /C/rpc, whose
 * inheritance_apis points back at ""), and STRK's HTTP-ONLY/WS-ONLY are
 * disabled ingredient collections that the enabled "" collection inherits.
 * Disabled apis are dropped; a child spec re-declaring an api with
 * enabled:false removes the inherited one.
 *
 * Determinism: spec indices sorted; within a tier curated hints come first in
 * hint-table order, the rest alphabetically; identical entries alias to the
 * first index that produced them (testnets mostly alias their mainnet).
 */

import { readdirSync, readFileSync, writeFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// scripts/ → web → apps → smart-router-dashboard → ~/projects
const SPECS_DIR =
  process.env.LAVA_SPECS_DIR ??
  path.resolve(__dirname, "../../../../lava-specs");
const OUT_PATH =
  process.env.TRY_ME_OUT ??
  path.resolve(__dirname, "../src/components/try-me/chain-methods.generated.json");
/**
 * Committed roll-call of the method lists with NO command that can be sent
 * as-is: `INDEX/iface` for a regular tier, `INDEX/iface/tier` for an add-on
 * tier (archive, debug, trace, blockbook, solidity). The drawer opens each tier on its first
 * runnable command, so every line here is a tier it opens on one that needs
 * typing into first. It exists to be diffed: a chain family nobody has
 * curated hints for lands as a line in this file, which the drift check turns
 * into a failure instead of a silent gap in the drawer. See
 * `.claude/rules/chain-resync.md`.
 */
const NO_RUNNABLE_PATH =
  process.env.NO_RUNNABLE_OUT ??
  path.resolve(__dirname, "data/no-runnable-defaults.generated.json");
// NOTE: chain display NAMES / families / icons are produced by the separate
// generate-chain-map.mjs (→ packages/shared/.../chain-map.generated.json).
// This script owns only the per-spec METHOD catalog.

/* ── Curated hints ───────────────────────────────────────────────────────── */
/** Single source for example params / descriptions / labels. `only` scopes a
 *  hint to spec-index prefixes (used where the same method name means
 *  different things on different chains); adding `exact: true` matches the
 *  index itself instead of a prefix, for hints carrying data that is valid on
 *  ONE network only (a genesis hash — BTC's does not hold on BTCS/BTCT4).
 *  Order = display order.
 *
 *  Two flags say a command is NOT sendable as it stands, and they mean
 *  different things:
 *    `needs: true`    it wants an argument — a query parameter, a body, a
 *                     hash. The drawer labels it "Needs params".
 *    `unserved: true` it was checked and still cannot be sent from the
 *                     drawer: a WebSocket upgrade, a stream that never
 *                     closes, an authenticated route, a path the chain's
 *                     public endpoints do not serve. The `d` carries the
 *                     reason. */

const JSONRPC_HINTS = [
  // EVM
  { m: "eth_blockNumber", p: "[]", d: "Returns the latest block number." },
  { m: "eth_chainId", p: "[]", d: "Returns the chain ID of the current network." },
  { m: "eth_getBalance", p: '["0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045", "latest"]', d: "Returns the Ether balance of an address in wei." },
  { m: "eth_getBlockByNumber", p: '["latest", false]', d: "Returns block info for a given block number." },
  // ETH1 gets a WORKING stable example (the beacon deposit-contract deployment
  // tx — full nodes always serve it). The catalog is shared across the EVM
  // family, so the generic entries below ship WITHOUT params (one hash cannot
  // exist on every EVM chain — the old '["0x..."]' placeholder just produced
  // "cannot unmarshal hex string of odd length" on Send).
  { m: "eth_getTransactionByHash", p: '["0xe75fb554e433e03763a1560646ee22dcb74e5274b34c5ad644e7c0f619a7e1d0"]', d: "Returns a transaction matching the given hash.", only: ["ETH1"] },
  { m: "eth_getTransactionReceipt", p: '["0xe75fb554e433e03763a1560646ee22dcb74e5274b34c5ad644e7c0f619a7e1d0"]', d: "Returns the receipt of a transaction by hash.", only: ["ETH1"] },
  { m: "eth_getTransactionByHash", d: "Returns a transaction matching the given hash — paste a tx hash from this chain." },
  { m: "eth_getTransactionReceipt", d: "Returns the receipt of a transaction by hash — paste a tx hash from this chain." },
  { m: "eth_getTransactionCount", p: '["0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045", "latest"]', d: "Returns the number of transactions sent from an address." },
  { m: "eth_gasPrice", p: "[]", d: "Returns the current gas price in wei." },
  { m: "eth_maxPriorityFeePerGas", p: "[]", d: "Returns the current max priority fee per gas in wei." },
  { m: "eth_feeHistory", p: '["0x5", "latest", []]', d: "Returns historical gas fee data." },
  // Plain value transfer to an EOA — estimates cleanly on every EVM chain
  // (the previous USDC-contract target REVERTED: its fallback rejects ETH).
  { m: "eth_estimateGas", p: '[{"to":"0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045","value":"0x0"}]', d: "Estimates the gas needed for a transaction." },
  { m: "eth_call", p: '[{"to":"0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48","data":"0x18160ddd"}, "latest"]', d: "Executes a read-only call — great for reading contract state (e.g. ERC-20 totalSupply)." },
  { m: "eth_getLogs", p: '[{"address":"0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48","fromBlock":"latest","toBlock":"latest"}]', d: "Returns logs matching a given filter object." },
  { m: "eth_getCode", p: '["0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48", "latest"]', d: "Returns the bytecode at a given address." },
  { m: "eth_getStorageAt", p: '["0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48", "0x0", "latest"]', d: "Returns the value from a storage position at an address." },
  { m: "eth_syncing", p: "[]", d: "Returns sync status, or false when in sync." },
  { m: "net_version", p: "[]", d: "Returns the current network ID as a string." },
  { m: "web3_clientVersion", p: "[]", d: "Returns the current client version string." },
  // BSC's own reads, sent on 2026-12-16 to BNB Chain's and PublicNode's nodes
  // of both networks and answered by all four. A fixed count of validators is
  // refused on a network with fewer of them, so the two finalized reads pass
  // -1. The other parlia_* reads get no example: BNB Chain's nodes do not
  // serve them.
  { m: "eth_getFinalizedHeader", p: "[-1]", d: "Returns the newest header that enough validators have confirmed — pass how many, or -1, -2 or -3 for BSC's own thresholds.", only: ["BSC"] },
  { m: "eth_getFinalizedBlock", p: "[-1, false]", d: "Returns the newest block that enough validators have confirmed — pass how many, or -1, -2 or -3 for BSC's own thresholds.", only: ["BSC"] },
  { m: "parlia_getSnapshot", p: '["latest"]', d: "Returns the validator set and its recent signers at a block.", only: ["BSC"] },
  { m: "txpool_status", p: "[]", d: "Returns how many transactions are pending and queued.", only: ["BSC"] },
  // Neo X's own reads. Both networks' nodes answer the first with no
  // arguments, and ask the second for an address.
  { m: "eth_maxEnvelopeGas", p: "[]", d: "Returns the most gas the chain's policy allows an Envelope transaction.", only: ["NEOX"] },
  { m: "eth_isAddressAllowed", d: "Checks whether an address is a validator that may send consensus messages — pass the address.", only: ["NEOX"] },
  // WS-only (the drawer hides them on plain HTTP interfaces).
  { m: "eth_subscribe", p: '["newHeads"]', d: "Subscribe to new block headers over WebSocket." },
  { m: "eth_unsubscribe", p: '["<subscription id>"]', d: "Cancel a WebSocket subscription by id." },
  // EVM debug add-on
  // The drawer opens a tier on its first ready command, so the one-call
  // traces lead: a whole block's trace is megabytes on a busy chain (2.3 MB
  // on Ethereum), past the direct leg's body cap.
  { m: "debug_traceTransaction", p: '["0x...", {"tracer":"callTracer"}]', d: "Traces a transaction's execution with the given tracer." },
  { m: "debug_traceCall", p: '[{"to":"0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48","data":"0x18160ddd"}, "latest", {"tracer":"callTracer"}]', d: "Traces an eth_call without creating a transaction." },
  { m: "debug_traceBlockByNumber", p: '["latest", {"tracer":"callTracer"}]', d: "Traces every transaction in a block by number." },
  { m: "debug_traceBlockByHash", p: '["0x...", {"tracer":"callTracer"}]', d: "Traces every transaction in a block by hash." },
  // EVM trace add-on (OpenEthereum-style)
  { m: "trace_call", p: '[{"to":"0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48","data":"0x18160ddd"}, ["trace"], "latest"]', d: "Executes a call and returns the requested traces." },
  { m: "trace_block", p: '["latest"]', d: "Returns traces created at the given block." },
  { m: "trace_transaction", p: '["0x..."]', d: "Returns all traces of the given transaction." },
  { m: "trace_replayBlockTransactions", p: '["latest", ["trace"]]', d: "Replays all transactions in a block, returning the requested traces." },
  { m: "trace_filter", p: '[{"fromBlock":"latest","toBlock":"latest"}]', d: "Returns traces matching the given filter." },
  // Arbitrum classic trace add-on
  { m: "arbtrace_block", p: '["latest"]', d: "Arbitrum classic: traces created at the given block." },
  { m: "arbtrace_transaction", p: '["0x..."]', d: "Arbitrum classic: all traces of the given transaction." },
  { m: "arbtrace_replayBlockTransactions", p: '["latest", ["trace"]]', d: "Arbitrum classic: replay a block's transactions with traces." },
  // Solana
  { m: "getLatestBlockhash", p: "[]", d: "Returns the latest blockhash and last valid block height." },
  { m: "getSlot", p: "[]", d: "Returns the current slot." },
  { m: "getBalance", p: '["11111111111111111111111111111111"]', d: "Returns the lamport balance of the account at the provided pubkey.", only: ["SOLANA", "KOII"] },
  { m: "getBlockHeight", p: "[]", d: "Returns the current block height of the node." },
  // No static params: public Solana nodes prune aggressively, so any baked-in
  // slot/signature dies within days (slot 430 → "Block cleaned up"). The
  // description guides the caller instead of a fake placeholder.
  { m: "getBlock", d: "Returns identity and transaction information about a confirmed block — pass a recent slot (get one with getSlot), e.g. [SLOT, {\"maxSupportedTransactionVersion\":0}].", only: ["SOLANA", "KOII"] },
  { m: "getTransaction", d: "Returns transaction details for a confirmed transaction — paste a recent tx signature, e.g. [\"SIGNATURE\", {\"maxSupportedTransactionVersion\":0}].", only: ["SOLANA", "KOII"] },
  { m: "getAccountInfo", p: '["11111111111111111111111111111111"]', d: "Returns all information associated with the account.", only: ["SOLANA", "KOII"] },
  { m: "getEpochInfo", p: "[]", d: "Returns information about the current epoch." },
  // Scoped: Stellar declares `getHealth` too, and Soroban rejects the `[]`
  // this sends (see the Stellar block below).
  { m: "getHealth", p: "[]", d: "Returns the health of the node.", only: ["SOLANA", "KOII"] },
  { m: "getVersion", p: "[]", d: "Returns the software version of the node." },
  // NEAR
  { m: "status", p: "[]", d: "Returns the state of the node.", only: ["NEAR"] },
  { m: "block", p: '{"finality":"final"}', d: "Returns details of a specific block.", only: ["NEAR"] },
  { m: "gas_price", p: "[null]", d: "Returns the gas price for a specific block.", only: ["NEAR"] },
  { m: "network_info", p: "[]", d: "Returns network info such as active peers.", only: ["NEAR"] },
  { m: "validators", p: "[null]", d: "Returns the current validator set.", only: ["NEAR"] },
  // Mainnet and testnet nodes answer the first with `[null]`, and refuse the
  // rest with no arguments (-32700 "Failed parsing args").
  { m: "EXPERIMENTAL_validators_ordered", p: "[null]", d: "Returns the current epoch's validators in the order they produce blocks — pass a block hash or height for another epoch.", only: ["NEAR"] },
  { m: "maintenance_windows", d: "Returns the block ranges of the current epoch in which a validator produces no block or chunk — pass the validator's account id.", only: ["NEAR"] },
  { m: "EXPERIMENTAL_maintenance_windows", d: "Returns the block ranges of the current epoch in which a validator produces no block or chunk — pass the validator's account id.", only: ["NEAR"] },
  { m: "tx_status", d: "Returns a transaction's status with the outcome of every receipt — pass the transaction hash and the sender's account id.", only: ["NEAR"] },
  { m: "light_client_proof", d: "Returns the proof that a transaction or a receipt ran — pass its hash or id, its sender or receiver, and the light client's head block hash.", only: ["NEAR"] },
  { m: "EXPERIMENTAL_light_client_proof", d: "Returns the proof that a transaction or a receipt ran — pass its hash or id, its sender or receiver, and the light client's head block hash.", only: ["NEAR"] },
  { m: "EXPERIMENTAL_light_client_block_proof", d: "Returns the proof that a block is in the chain a light client follows — pass the block's hash and the light client's head block hash.", only: ["NEAR"] },
  { m: "EXPERIMENTAL_receipt_to_tx", d: "Returns the transaction a receipt came from — pass the receipt id.", only: ["NEAR"] },
  // Starknet. A block id goes positionally as the bare tag (`["latest"]`) or
  // by name (`{"block_id":"latest"}`); Juno and Pathfinder both answer
  // `[{"block_id":"latest"}]` with "Invalid block id".
  { m: "starknet_blockNumber", p: "[]", d: "Get the most recent accepted block number." },
  { m: "starknet_blockHashAndNumber", p: "[]", d: "Get the most recent accepted block hash and number." },
  { m: "starknet_chainId", p: "[]", d: "Return the currently configured StarkNet chain id." },
  { m: "starknet_getBlockWithTxs", p: '["latest"]', d: "Get block information with full transactions." },
  { m: "starknet_syncing", p: "[]", d: "Returns sync status, or false if not syncing." },
  { m: "starknet_getStateUpdate", p: '["latest"]', d: "Get the state changes in a given block." },
  { m: "starknet_traceTransaction", p: '["0x..."]', d: "Returns the execution trace of a transaction." },
  { m: "starknet_traceBlockTransactions", p: '["latest"]', d: "Returns the execution traces of every transaction in a block." },
  // Bitcoin-family (btc / bch / doge / litecoin)
  { m: "getblockchaininfo", p: "[]", d: "Returns blockchain state info." },
  { m: "getblockcount", p: "[]", d: "Returns the current block height." },
  { m: "getbestblockhash", p: "[]", d: "Returns the hash of the chain tip." },
  { m: "getblockhash", p: "[800000]", d: "Returns the hash of the block at the given height." },
  // BTC gets the genesis-block hash — stable forever on every full node. The
  // other bitcoin-family chains (BCH/DOGE/LTC) have different genesis hashes,
  // so their entry ships without params (the old '<blockhash>' literal just
  // errored on Send). `exact` matters here: BTC's test networks (BTCT, BTCS,
  // BTCT4) all start with "BTC" and none of them shares its genesis hash.
  { m: "getblockheader", p: '["000000000019d6689c085ae165831e934ff763ae46a2a6c172b3f1b60a8ce26f"]', d: "Returns the header of the given block.", only: ["BTC"], exact: true },
  { m: "getblockheader", d: "Returns the header of the given block — pass a block hash (get one with getbestblockhash)." },
  { m: "getnetworkinfo", p: "[]", d: "Returns P2P networking state." },
  { m: "getmempoolinfo", p: "[]", d: "Returns mempool state info." },
  { m: "getdifficulty", p: "[]", d: "Returns the current proof-of-work difficulty." },
  // Blockbook add-on (`bb_*`, the `blockbook` tier), inherited by every spec
  // that imports BTC. Argument shapes are QuickNode's, the one vendor serving
  // Blockbook over JSON-RPC (lava-specs #202), and the same on every
  // bitcoin-family chain. `bb_getBlockHash ["0"]` is the exact call the spec's
  // `enabled` verification sends, so every node admitted to the add-on has
  // answered it, and height 0 exists on every network. Every other method
  // takes an argument no single value fits across chains, so it ships as
  // "needs params", with the shape in its description.
  { m: "bb_getBlockHash", p: '["0"]', d: "Returns the hash of the block at the given height, passed as a string. 0 is the genesis block." },
  { m: "bb_getBlock", d: "Returns a block with its transactions — pass [\"<height or hash>\"], optionally followed by {\"page\": <n>}." },
  { m: "bb_getRawBlock", d: "Returns a block as serialized hex — pass [\"<height or hash>\"]." },
  { m: "bb_getFeeStats", d: "Returns a block's fee statistics: transaction count, total fees, and the fee per kB on average and by decile — pass [\"<height or hash>\"]." },
  { m: "bb_getTx", d: "Returns a transaction by id — pass [\"<txid>\"]." },
  { m: "bb_getTxSpecific", d: "Returns a transaction as the backend node returns it, with every coin-specific field — pass [\"<txid>\"]." },
  { m: "bb_getAddress", d: "Returns an address's balance and transactions — pass [\"<address>\"], optionally followed by {\"page\", \"size\", \"details\": \"basic|txids|txs\"}." },
  { m: "bb_getXPUB", d: "Returns the balance and transactions of an account-level xpub or output descriptor — pass [\"<xpub>\"], with the same options as bb_getAddress." },
  { m: "bb_getUTXOs", d: "Returns the unspent outputs of an address, xpub or output descriptor — pass [\"<address>\"], optionally followed by {\"confirmed\": true}." },
  { m: "bb_getBalanceHistory", d: "Returns the balance of an address or xpub over time — pass [\"<address>\", {\"from\": \"<unix seconds>\"}]." },
  { m: "bb_getEstimateFee", d: "Returns the estimated fee per kB for a confirmation target — pass [<blocks>], for example [4]." },
  { m: "bb_getTickers", d: "Returns the fiat rates at a moment — pass [{\"timestamp\": <unix seconds>}]." },
  { m: "bb_getMultiTickers", d: "Returns the fiat rates at several moments — pass [{\"timestamp\": \"<t1>,<t2>\"}]." },
  { m: "bb_getTickersList", d: "Lists the currencies with a rate at a moment — pass [{\"timestamp\": <unix seconds>}]." },
  { m: "bb_sendTransaction", d: "Broadcasts a signed raw transaction and returns its txid — pass [\"<signed tx hex>\"]." },
  // Filecoin
  { m: "Filecoin.ChainHead", p: "[]", d: "Returns the current head of the chain." },
  { m: "Filecoin.Version", p: "[]", d: "Returns the node version." },
  // Sent to api.node.glif.io on 2026-12-15 and answered. The F3 reads it does
  // not serve (F3GetManifest, F3GetProgress, F3IsRunning,
  // F3ListParticipants) get no example.
  { m: "Filecoin.ChainGetFinalizedTipSet", p: "[]", d: "Returns the latest finalized tipset." },
  { m: "Filecoin.EthBaseFee", p: "[]", d: "Returns the base fee, in attoFIL." },
  { m: "Filecoin.F3GetLatestCertificate", p: "[]", d: "Returns the latest F3 finality certificate." },
  // Polkadot / Substrate (relay chains, asset hubs, and the parachains whose
  // base surface is substrate — Hydration, Bittensor, Enjin, Polymesh)
  { m: "chain_getBlock", p: "[]", d: "Returns the latest block." },
  { m: "chain_getBlockHash", p: "[]", d: "Returns the hash of the latest block." },
  { m: "chain_getFinalizedHead", p: "[]", d: "Returns the hash of the last finalized block." },
  { m: "system_chain", p: "[]", d: "Returns the chain name." },
  { m: "system_health", p: "[]", d: "Returns node health information." },
  { m: "system_version", p: "[]", d: "Returns the node's client version." },
  { m: "system_properties", p: "[]", d: "Returns chain properties: token symbol, decimals, ss58 prefix." },
  { m: "state_getRuntimeVersion", p: "[]", d: "Returns the runtime version (spec name + spec version)." },
  // Bittensor, sent on 2026-12-16 to four mainnet nodes and the testnet one.
  // The archive_v1_* reads get no example: two of the four do not serve them.
  { m: "betaBasket_getTotalNav", p: "[]", d: "Returns the total net asset value of the baskets.", only: ["BITTENSOR"] },
  { m: "swap_currentAlphaPriceAll", p: "[]", d: "Returns the current alpha price of every subnet.", only: ["BITTENSOR"] },
  // Sui / IOTA
  { m: "sui_getChainIdentifier", p: "[]", d: "Returns the chain identifier." },
  { m: "sui_getLatestCheckpointSequenceNumber", p: "[]", d: "Returns the sequence number of the latest checkpoint." },
  { m: "sui_getTotalTransactionBlocks", p: "[]", d: "Returns the total number of transaction blocks." },
  { m: "iota_getChainIdentifier", p: "[]", d: "Returns the chain identifier." },
  { m: "iota_getLatestCheckpointSequenceNumber", p: "[]", d: "Returns the sequence number of the latest checkpoint." },
  // Stellar (soroban-rpc) — OBJECT params, never an array, on every method
  // including the ones that take no arguments. `[]` answers `-32602 invalid
  // parameters: cannot unmarshal array into Go value of type
  // protocol.GetHealthRequest`. Verified against mainnet.sorobanrpc.com and
  // soroban-testnet.stellar.org; `OBJECT_PARAM_JSONRPC` carries the same fact
  // to the uncurated tail.
  { m: "getHealth", p: "{}", d: "Returns the health of the node.", only: ["XLM"] },
  { m: "getVersionInfo", p: "{}", d: "Returns version information of the RPC instance.", only: ["XLM"] },
  { m: "getNetwork", p: "{}", d: "Returns network configuration info.", only: ["XLM"] },
  { m: "getLatestLedger", p: "{}", d: "Returns the latest known ledger.", only: ["XLM"] },
  { m: "getFeeStats", p: "{}", d: "Returns inclusion-fee statistics for the past 10 ledgers.", only: ["XLM"] },
  // Casper
  { m: "info_get_status", p: "[]", d: "Returns the current node status." },
  { m: "chain_get_state_root_hash", p: "[]", d: "Returns the latest state root hash." },
  // XRP Ledger — rippled's JSON-RPC takes ONE object inside the params array,
  // so `[{}]` is the empty request, not `[]`. Verified against s1.ripple.com.
  { m: "server_info", p: "[{}]", d: "Returns the server's state and the ledger range it holds.", only: ["XRP"] },
  { m: "server_state", p: "[{}]", d: "Returns machine-readable server state.", only: ["XRP"] },
  { m: "fee", p: "[{}]", d: "Returns the current transaction cost, in drops.", only: ["XRP"] },
  { m: "ledger_current", p: "[{}]", d: "Returns the index of the ledger currently being built.", only: ["XRP"] },
  { m: "ledger_closed", p: "[{}]", d: "Returns the hash and index of the most recently closed ledger.", only: ["XRP"] },
  { m: "ping", p: "[{}]", d: "Round-trip check — returns an empty success.", only: ["XRP"] },
  { m: "version", p: "[{}]", d: "Returns the API versions the server supports.", only: ["XRP"] },
  { m: "book_changes", p: "[{}]", d: "Returns the order books that changed in a ledger.", only: ["XRP"] },
  { m: "random", p: "[{}]", d: "Returns a random number from the server, for client-side seeding.", only: ["XRP"] },
  // Monero — object params, not an array. Verified against a public node;
  // `sync_info` is left out because restricted RPCs refuse it.
  { m: "get_info", p: "{}", d: "Returns node and chain state: height, difficulty, connections.", only: ["MONERO"] },
  { m: "get_block_count", p: "{}", d: "Returns the current block height.", only: ["MONERO"] },
  { m: "get_last_block_header", p: "{}", d: "Returns the header of the chain tip.", only: ["MONERO"] },
  { m: "get_fee_estimate", p: "{}", d: "Returns the estimated per-byte fee.", only: ["MONERO"] },
  { m: "get_version", p: "{}", d: "Returns the node's RPC version and hard-fork table.", only: ["MONERO"] },
  { m: "hard_fork_info", p: "{}", d: "Returns the state of the current hard fork.", only: ["MONERO"] },
  // Avalanche P-chain — object params. Only the two verified against
  // api.avax.network before it rate-limited; the rest of platform.* stays
  // uncurated rather than guessed at.
  { m: "platform.getHeight", p: "{}", d: "Returns the height of the last accepted P-chain block.", only: ["AVALANCHEP"] },
  { m: "platform.getBlockchains", p: "{}", d: "Returns every blockchain the network validates.", only: ["AVALANCHEP"] },
  // Celestia node API — the spec marks these DEFAULT (no block argument),
  // unlike header.GetByHeight and friends. NOT live-fired: the node API is
  // auth-gated, so there is no public endpoint to check against.
  { m: "header.NetworkHead", p: "[]", d: "Returns the network head the node has synced to.", only: ["CELESTIA"] },
  { m: "header.LocalHead", p: "[]", d: "Returns this node's local chain head.", only: ["CELESTIA"] },
  { m: "header.SyncState", p: "[]", d: "Returns the header sync state.", only: ["CELESTIA"] },
  { m: "node.Ready", p: "[]", d: "Reports whether the node is ready to serve requests.", only: ["CELESTIA"] },
  { m: "das.SamplingStats", p: "[]", d: "Returns data-availability sampling statistics.", only: ["CELESTIA"] },
];

/** Tron's no-argument reads, served under /wallet (both lists) and
 *  /walletsolidity (the second). */
const TRON_SOLIDITY_GET_READS = ["getassetissuelist", "getbandwidthprices", "getburntrx", "getenergyprices", "listexchanges", "listwitnesses"];
const TRON_GET_READS = [
  ...TRON_SOLIDITY_GET_READS,
  "getchainparameters", "getmemofee", "getnextmaintenancetime", "getpendingsize", "getrcm",
  "gettransactionlistfrompending", "listnodes", "listproposals",
];

const REST_HINTS = [
  // Cosmos SDK
  { m: "/cosmos/base/tendermint/v1beta1/blocks/latest", d: "Returns the latest block." },
  { m: "/cosmos/base/tendermint/v1beta1/node_info", d: "Returns connected node info." },
  { m: "/cosmos/base/tendermint/v1beta1/syncing", d: "Returns the node's syncing state." },
  // No static height: the public Cosmos REST nodes in the demo config are
  // PRUNED (skip-verifications: pruning), so a baked-in old height 500s.
  { m: "/cosmos/base/tendermint/v1beta1/blocks/{height}", d: "Returns the block at the given height — replace {height} with a recent height (see /blocks/latest). Old heights need an archive node." },
  { m: "/cosmos/staking/v1beta1/validators", d: "Returns all validators." },
  { m: "/cosmos/bank/v1beta1/supply", d: "Returns total coin supply." },
  { m: "/cosmos/bank/v1beta1/balances/{address}", d: "Returns all balances of the given address." },
  // Aptos / Movement (fullnode API is mounted under /v1 on the endpoint).
  // Scoped: `/` is also served by Arweave and Stellar, and
  // `/accounts/{address}` by VeChain, where these descriptions are wrong.
  { m: "/", d: "Returns ledger info of the node (API root).", only: ["APT", "MOVEMENT"] },
  { m: "/-/healthy", d: "Node health check.", only: ["APT", "MOVEMENT"] },
  { m: "/accounts/{address}", d: "Returns account authentication key and sequence number.", only: ["APT", "MOVEMENT"] },
  { m: "/blocks/by_height/{block_height}", d: "Returns the block at the given height.", only: ["APT", "MOVEMENT"] },
  { m: "/estimate_gas_price", d: "Returns the estimated gas price.", only: ["APT", "MOVEMENT"] },
  { m: "/info", d: "Returns the node's settings: syncing modes, indexer flags and peer id.", only: ["APT", "MOVEMENT"] },
  // On 2026-12-21 Aptos Labs' mainnet node answered a bare GET 400 naming
  // `start_version`; Movement's mainnet and testnet nodes answered 404 with it.
  { m: "/transactions/auxiliary_info", needs: true, d: "Returns each transaction's index in its block — append ?start_version=<version>&limit=10, a version newer than the node's oldest_ledger_version (see /). A bare GET answers 400.", only: ["APT"] },
  { m: "/transactions/auxiliary_info", unserved: true, d: "Not served — Movement's public nodes answer 404 on this route.", only: ["MOVEMENT"] },
  // EOS (nodeos chain API — every path is POST; only get_info needs no body).
  // `needs` marks the ones whose path is concrete but whose BODY isn't: the
  // path alone can't carry a block number or an account name.
  { m: "/v1/chain/get_info", v: "POST", d: "Returns chain state: chain id, head block, server version." },
  { m: "/v1/chain/get_block_info", v: "POST", needs: true, d: "Returns block info — POST body {\"block_num\": <height>}." },
  { m: "/v1/chain/get_account", v: "POST", needs: true, d: "Returns an account's resources and permissions — POST body {\"account_name\":\"<name>\"}." },
  { m: "/v1/chain/get_table_rows", v: "POST", needs: true, d: "Reads rows from a contract table — POST body {\"code\":…,\"scope\":…,\"table\":…,\"json\":true}." },
  { m: "/v1/chain/get_producers", v: "POST", needs: true, d: "Returns the producer schedule — POST body {\"json\":true,\"limit\":10}." },
  { m: "/v1/trace_api/get_block", v: "POST", needs: true, d: "Returns a block's action traces — POST body {\"block_num\": <height>}." },
  // VeChain Thor
  { m: "/blocks/{revision}", p: "/blocks/best", d: "Returns a block by number, id, or \"best\" for the chain head." },
  { m: "/accounts/{address}", p: "/accounts/0x0000000000000000000000000000456E65726779", d: "Returns an address's VET balance, VTHO energy and code flag.", only: ["VECHAIN"] },
  { m: "/node/network/peers", d: "Returns the node's connected peers." },
  { m: "/fees/priority", d: "Returns the suggested priority fee." },
  { m: "/fees/history", needs: true, d: "Returns recent fee history — append ?blockCount=10&newestBlock=best. A bare GET answers 400.", only: ["VECHAIN"] },
  // Thor serves /subscriptions/* as WebSocket upgrades; a plain GET answers
  // 400 Bad Request. Switch the drawer to the WS transport to use them.
  { m: "/subscriptions/beat2", unserved: true, d: "WebSocket subscription — block summaries. A plain GET answers 400; use the WS transport.", only: ["VECHAIN"] },
  { m: "/subscriptions/block", unserved: true, d: "WebSocket subscription — new blocks. A plain GET answers 400; use the WS transport.", only: ["VECHAIN"] },
  { m: "/subscriptions/event", unserved: true, d: "WebSocket subscription — contract events. A plain GET answers 400; use the WS transport.", only: ["VECHAIN"] },
  { m: "/subscriptions/transfer", unserved: true, d: "WebSocket subscription — VET transfers. A plain GET answers 400; use the WS transport.", only: ["VECHAIN"] },
  { m: "/subscriptions/txpool", unserved: true, d: "WebSocket subscription — pending transactions. A plain GET answers 400; use the WS transport.", only: ["VECHAIN"] },
  { m: "/node/txpool", unserved: true, d: "Pending-pool dump — public Thor nodes answer 503 \"txpool API is disabled\".", only: ["VECHAIN"] },
  { m: "/node/txpool/status", unserved: true, d: "Pending-pool size — public Thor nodes answer 503 \"txpool API is disabled\".", only: ["VECHAIN"] },
  // TON HTTP API — toncenter v2 (the /get* names) plus tonindex v3 (the rest).
  // Names are the SPEC's, with no version prefix: that is what the router
  // matches on, and it dials the node-url pinned to that name's collection.
  // Ice Open Network is a TON fork serving the same names, so the address
  // examples are scoped to TON (a TON address does not exist on ION) and every
  // chain gets the paramless variant below.
  { m: "/getMasterchainInfo", d: "Returns the masterchain state — the latest known block." },
  { m: "/masterchainInfo", d: "Returns the masterchain state — the latest known block.", only: ["TON", "ION"] },
  { m: "/getAddressInformation", p: "/getAddressInformation?address=EQAAFhjXzKuQ5N0c96nsdZQWATcJm909LYSaCAvWFxVJP80D", d: "Returns balance, state and code for an address.", only: ["TON"] },
  { m: "/getAddressInformation", needs: true, d: "Returns balance, state and code for an address — append ?address=<address>." },
  { m: "/addressInformation", p: "/addressInformation?address=EQAAFhjXzKuQ5N0c96nsdZQWATcJm909LYSaCAvWFxVJP80D", d: "Returns balance, state and code for an address.", only: ["TON"] },
  { m: "/addressInformation", needs: true, d: "Returns balance, state and code for an address — append ?address=<address>." },
  // Scoped: bare `/blocks` and `/transactions` are common REST names and these
  // descriptions are the TON index's.
  { m: "/blocks", d: "Lists recent blocks, newest first.", only: ["TON", "ION"] },
  { m: "/transactions", d: "Lists recent transactions, newest first.", only: ["TON", "ION"] },
  // Every TON GET below was fired at toncenter (v2 + v3) on 2026-09-16. The
  // ones with a `d` alone answered 200 bare; the `needs` ones answered 422
  // naming the query parameter they wanted. `QUERY_STRING_REST` covers the
  // uncurated tail and the ION fork, whose api names carry a `/v2` / `/v3`
  // prefix and so match none of these.
  { m: "/getConsensusBlock", d: "Returns the latest consensus (masterchain) block seqno.", only: ["TON"] },
  { m: "/actions", d: "Lists recent decoded actions, newest first.", only: ["TON"] },
  { m: "/traces", d: "Lists recent transaction traces, newest first.", only: ["TON"] },
  { m: "/topAccountsByBalance", d: "Lists accounts ordered by TON balance.", only: ["TON"] },
  { m: "/jetton/burns", d: "Lists recent jetton burns.", only: ["TON"] },
  { m: "/jetton/masters", d: "Lists jetton master contracts.", only: ["TON"] },
  { m: "/jetton/transfers", d: "Lists recent jetton transfers.", only: ["TON"] },
  { m: "/jetton/wallets", d: "Lists jetton wallet contracts.", only: ["TON"] },
  { m: "/nft/collections", d: "Lists NFT collections.", only: ["TON"] },
  { m: "/nft/items", d: "Lists NFT items.", only: ["TON"] },
  { m: "/nft/transfers", d: "Lists recent NFT transfers.", only: ["TON"] },
  // v2 — the address family.
  { m: "/getAddressBalance", needs: true, d: "Returns an address's balance — append ?address=<address>.", only: ["TON"] },
  { m: "/getAddressState", needs: true, d: "Returns an address's contract state — append ?address=<address>.", only: ["TON"] },
  { m: "/getExtendedAddressInformation", needs: true, d: "Returns extended address info — append ?address=<address>.", only: ["TON"] },
  { m: "/getWalletInformation", needs: true, d: "Returns wallet type, seqno and balance — append ?address=<address>.", only: ["TON"] },
  { m: "/getTransactions", needs: true, d: "Returns an address's transactions — append ?address=<address>.", only: ["TON"] },
  { m: "/getTokenData", needs: true, d: "Returns jetton/NFT contract data — append ?address=<address>.", only: ["TON"] },
  { m: "/detectAddress", needs: true, d: "Returns every encoding of an address — append ?address=<address>.", only: ["TON"] },
  { m: "/packAddress", needs: true, d: "Packs a raw address into user-friendly form — append ?address=<raw address>.", only: ["TON"] },
  { m: "/unpackAddress", needs: true, d: "Unpacks a user-friendly address into raw form — append ?address=<address>.", only: ["TON"] },
  // v2 — the block family. workchain/shard/seqno are required, not optional.
  { m: "/getBlockHeader", needs: true, d: "Returns a block header — append ?workchain=-1&shard=<shard>&seqno=<seqno>.", only: ["TON"] },
  { m: "/getBlockTransactions", needs: true, d: "Returns a block's transactions — append ?workchain=-1&shard=<shard>&seqno=<seqno>.", only: ["TON"] },
  { m: "/getBlockTransactionsExt", needs: true, d: "Returns a block's transactions with full data — append ?workchain=-1&shard=<shard>&seqno=<seqno>.", only: ["TON"] },
  { m: "/getShardBlockProof", needs: true, d: "Returns a shard block's proof — append ?workchain=-1&shard=<shard>&seqno=<seqno>.", only: ["TON"] },
  { m: "/lookupBlock", needs: true, d: "Finds a block by seqno, logical time or unixtime — append ?workchain=-1&shard=<shard>&seqno=<seqno>.", only: ["TON"] },
  { m: "/shards", needs: true, d: "Returns the shards of a masterchain block — append ?seqno=<masterchain seqno>.", only: ["TON"] },
  { m: "/getMasterchainBlockSignatures", needs: true, d: "Returns a masterchain block's validator signatures — append ?seqno=<seqno>.", only: ["TON"] },
  { m: "/getConfigParam", needs: true, d: "Returns one blockchain config parameter — append ?config_id=<id>.", only: ["TON"] },
  { m: "/tryLocateTx", needs: true, d: "Locates a transaction — append ?source=&destination=&created_lt=.", only: ["TON"] },
  { m: "/tryLocateResultTx", needs: true, d: "Locates the result transaction of a message — append ?source=&destination=&created_lt=.", only: ["TON"] },
  { m: "/tryLocateSourceTx", needs: true, d: "Locates the source transaction of a message — append ?source=&destination=&created_lt=.", only: ["TON"] },
  // v3 — everything here wants at least one address.
  { m: "/accountStates", needs: true, d: "Returns account states — append ?address=<address>.", only: ["TON"] },
  { m: "/addressBook", needs: true, d: "Returns address-book entries — append ?address=<address>.", only: ["TON"] },
  { m: "/metadata", needs: true, d: "Returns address metadata — append ?address=<address>.", only: ["TON"] },
  { m: "/walletStates", needs: true, d: "Returns wallet states — append ?address=<address>.", only: ["TON"] },
  { m: "/walletInformation", needs: true, d: "Returns wallet information — append ?address=<address>.", only: ["TON"] },
  { m: "/pendingActions", needs: true, d: "Returns pending actions — append ?account=<address> or ?ext_msg_hash=<hash>.", only: ["TON"] },
  { m: "/pendingTraces", needs: true, d: "Returns pending traces — append ?account=<address> or ?ext_msg_hash=<hash>.", only: ["TON"] },
  { m: "/dnsEntities", unserved: true, d: "Declared by the spec; toncenter v3 answers 500 \"Cannot GET dnsEntities\".", only: ["TON"] },
  // Stellar Horizon — these five are collection endpoints that refuse an
  // unfiltered listing (400 invalid_*), unlike /ledgers, /transactions and
  // the rest of the collections. Verified against horizon.stellar.org.
  { m: "/accounts", needs: true, d: "Lists accounts filtered by ?signer=, ?sponsor=, ?asset= or ?liquidity_pool= — one is required.", only: ["XLM"] },
  { m: "/order_book", needs: true, d: "Returns an order book — append ?selling_asset_type=native&buying_asset_type=credit_alphanum4&buying_asset_code=&buying_asset_issuer=.", only: ["XLM"] },
  { m: "/paths/strict-receive", needs: true, d: "Finds payment paths — append ?destination_asset_type=native&destination_amount=&source_account=.", only: ["XLM"] },
  { m: "/paths/strict-send", needs: true, d: "Finds payment paths — append ?source_asset_type=native&source_amount=&destination_account=.", only: ["XLM"] },
  { m: "/trade_aggregations", needs: true, d: "Returns OHLC trade buckets — append ?base_asset_type=&counter_asset_type=&resolution=.", only: ["XLM"] },
  // Tezos — octez serves these four as chunked streams that stay open for the
  // life of the chain. The drawer has one response to render, so there is
  // nothing for it to wait for. /monitor/bootstrapped and
  // /chains/main/mempool/monitor_operations do return and stay runnable.
  { m: "/monitor/active_chains", unserved: true, d: "Long-poll stream — the connection stays open indefinitely. Not a single-response call.", only: ["TEZOS"] },
  { m: "/monitor/applied_blocks", unserved: true, d: "Long-poll stream — the connection stays open indefinitely. Not a single-response call.", only: ["TEZOS"] },
  { m: "/monitor/protocols", unserved: true, d: "Long-poll stream — the connection stays open indefinitely. Not a single-response call.", only: ["TEZOS"] },
  { m: "/monitor/validated_blocks", unserved: true, d: "Long-poll stream — the connection stays open indefinitely. Not a single-response call.", only: ["TEZOS"] },
  // Arweave — declared by the spec, 404 on the public gateways. These are
  // peer-to-peer routes an arweave node serves to other nodes, not to
  // clients. Verified against arweave.net.
  { m: "/block_index", unserved: true, d: "Peer-to-peer route — public gateways answer 404.", only: ["ARWEAVE"] },
  { m: "/block_index2", unserved: true, d: "Peer-to-peer route — public gateways answer 404.", only: ["ARWEAVE"] },
  { m: "/data_sync_record", unserved: true, d: "Peer-to-peer route — public gateways answer 404.", only: ["ARWEAVE"] },
  { m: "/footprint_buckets", unserved: true, d: "Peer-to-peer route — public gateways answer 404.", only: ["ARWEAVE"] },
  { m: "/hash_list", unserved: true, d: "Peer-to-peer route — public gateways answer 404.", only: ["ARWEAVE"] },
  { m: "/recent_hash_list", unserved: true, d: "Peer-to-peer route — public gateways answer 404.", only: ["ARWEAVE"] },
  { m: "/recent_hash_list_diff", unserved: true, d: "Peer-to-peer route — public gateways answer 404.", only: ["ARWEAVE"] },
  { m: "/sync_buckets", unserved: true, d: "Peer-to-peer route — public gateways answer 404.", only: ["ARWEAVE"] },
  { m: "/time", unserved: true, d: "Peer-to-peer route — public gateways answer 404.", only: ["ARWEAVE"] },
  { m: "/wallet_list", unserved: true, d: "Peer-to-peer route — public gateways answer 404.", only: ["ARWEAVE"] },
  // Stacks — query-string routes, then five the Hiro API no longer serves.
  // Verified against api.hiro.so.
  { m: "/extended/v1/contract/by_trait", needs: true, d: "Finds contracts implementing a trait — append ?trait_abi=<json>.", only: ["STACKS"] },
  { m: "/extended/v1/tokens/nft/history", needs: true, d: "Returns an NFT's history — append ?asset_identifier=&value=.", only: ["STACKS"] },
  { m: "/extended/v1/tokens/nft/holdings", needs: true, d: "Returns an address's NFT holdings — append ?principal=<address>.", only: ["STACKS"] },
  { m: "/extended/v1/tokens/nft/mints", needs: true, d: "Returns an asset's mints — append ?asset_identifier=<identifier>.", only: ["STACKS"] },
  { m: "/extended/v1/tx/events", needs: true, d: "Returns transaction events — append ?address=<address> or ?tx_id=<id>.", only: ["STACKS"] },
  { m: "/extended/v1/tx/multiple", needs: true, d: "Returns several transactions — append ?tx_id=<id>&tx_id=<id>.", only: ["STACKS"] },
  { m: "/extended/v2/smart-contracts/status", needs: true, d: "Returns deployment status — append ?contract_id=<id>.", only: ["STACKS"] },
  { m: "/v2/attachments/inv", needs: true, d: "Returns an attachment inventory — append ?index_block_hash=&pages_indexes=.", only: ["STACKS"] },
  // The v3 routes, sent to api.hiro.so and api.testnet.hiro.so on 2026-12-16:
  // these three answered 400 naming the query parameter they wanted.
  { m: "/extended/v3/search", needs: true, d: "Finds a block, transaction, address or contract — append ?q=<term>.", only: ["STACKS"] },
  { m: "/extended/v3/transactions/batch", needs: true, d: "Returns several transactions — append ?tx_id=<id>&tx_id=<id>.", only: ["STACKS"] },
  { m: "/extended/v3/principals/{principal}/balance-changes", needs: true, d: "Returns how one transaction changed a principal's balances — append ?tx_id=<id>.", only: ["STACKS"] },
  // A faucet pays out test coins: a write, and only a testnet API has one.
  ...["/extended/v1/faucets/btc", "/extended/v1/faucets/stx", "/extended/v1/faucets/sbtc", "/extended/v3/faucets/btc", "/extended/v3/faucets/stx", "/extended/v3/faucets/sbtc"]
    .map((m) => ({ m, unserved: true, d: "Testnet faucet — sends test coins to an address. It is not a read, and mainnet has none.", only: ["STACKS"] })),
  // MultiversX — authenticated or operator-disabled on the public gateway.
  // Verified against gateway.multiversx.com.
  { m: "/network/delegated-info", unserved: true, d: "Requires Basic Authentication on the public gateway (401).", only: ["MULTIVERSX"] },
  { m: "/network/direct-staked-info", unserved: true, d: "Requires Basic Authentication on the public gateway (401).", only: ["MULTIVERSX"] },
  { m: "/about/nodes-versions", unserved: true, d: "Blocked on the public gateway (403).", only: ["MULTIVERSX"] },
  { m: "/transaction/pool", unserved: true, d: "Operator-gated — the public gateway answers 500 \"operation not allowed\".", only: ["MULTIVERSX"] },
  // The API's marketplace counts read a separate NFT service. Verified against
  // api.multiversx.com, whose `/auctions` list answers 200.
  { m: "/auctions/count", unserved: true, d: "Reads the API's NFT marketplace service — the public API answers 400 \"Count not fetch data from nft service\".", only: ["MULTIVERSXAPI"] },
  // Kaspa — query-string routes; without the query the REST server answers
  // 422 / 400. Every other GET with no path placeholder answers 200.
  // Verified against api.kaspa.org on 2026-10-05.
  { m: "/blocks", needs: true, d: "Lists blocks after a hash — append ?lowHash=<block hash> (from /info/blockdag).", only: ["KASPA"] },
  { m: "/blocks-from-bluescore", needs: true, d: "Returns blocks by blue score — append exactly one of ?blueScore=, ?blueScoreGte= or ?blueScoreLt= (see /info/virtual-chain-blue-score).", only: ["KASPA"] },
  { m: "/virtual-chain", needs: true, d: "Returns the virtual chain from a blue score — append ?blueScoreGte=<n>, divisible by the page limit (10 by default).", only: ["KASPA"] },
  // Polymesh (Substrate API Sidecar). `/blocks` and `/accounts/compare` look
  // complete but answer 400 without their query string. A `{metadataVersion}`
  // is spelled `v14`; a bare `14` answers 500. Item routes under `/pallets`
  // echo the item's name unless asked for `?metadata=true`, and the dispatchable
  // example sits on `system` because Sidecar resolves `balances` calls to the
  // wrong entry on this runtime (`transferKeepAlive` comes back as
  // `transfer_all`, `transferWithMemo` answers 500). The account examples are a
  // mainnet validator stash, so they are pinned to POLYMESH and POLYMESHT keeps
  // its placeholders. Every path checked through a production router on 2026-10-25.
  { m: "/node/version", d: "Returns the node's client name, version and chain.", only: ["POLYMESH"] },
  { m: "/runtime/spec", d: "Returns the runtime spec: spec name, spec and transaction versions, chain properties.", only: ["POLYMESH"] },
  { m: "/blocks/head", d: "Returns the latest block with its decoded extrinsics and events.", only: ["POLYMESH"] },
  { m: "/blocks/head/header", d: "Returns the header of the latest block.", only: ["POLYMESH"] },
  { m: "/blocks", p: "/blocks?range=1-2", d: "Returns the blocks in ?range=<from>-<to> (inclusive). Without the range the node answers 400.", only: ["POLYMESH"] },
  { m: "/blocks/{blockId}", p: "/blocks/1", d: "Returns a block by number or hash, with its decoded extrinsics and events. Old blocks need an archive node.", only: ["POLYMESH"] },
  { m: "/blocks/{blockId}/header", p: "/blocks/1/header", d: "Returns a block's header by number or hash.", only: ["POLYMESH"] },
  { m: "/blocks/{blockId}/extrinsics-raw", p: "/blocks/1/extrinsics-raw", d: "Returns a block's header and its extrinsics as raw SCALE hex.", only: ["POLYMESH"] },
  { m: "/blocks/{blockId}/extrinsics/{extrinsicIndex}", p: "/blocks/1/extrinsics/0", d: "Returns one decoded extrinsic of a block, by index, with its events.", only: ["POLYMESH"] },
  { m: "/node/network", d: "Returns the peer count, sync state and roles of the node.", only: ["POLYMESH"] },
  { m: "/node/transaction-pool", d: "Returns the extrinsics pending in the node's pool.", only: ["POLYMESH"] },
  { m: "/pallets/staking/progress", d: "Returns the active era, the next session estimate and the validator set.", only: ["POLYMESH"] },
  { m: "/pallets/staking/validators", d: "Returns every validator with its status and commission.", only: ["POLYMESH"] },
  { m: "/accounts/{accountId}/balance-info", p: "/accounts/2HW34bz2Ue9RicxMGfPH6HaFRQKM416cJivXdciXTYsNz3Dz/balance-info", d: "Returns an account's POLYX balance: free, reserved, locks and nonce.", only: ["POLYMESH"], exact: true },
  { m: "/accounts/{accountId}/staking-info", p: "/accounts/2HW34bz2Ue9RicxMGfPH6HaFRQKM416cJivXdciXTYsNz3Dz/staking-info", d: "Returns a stash's staking ledger: controller, bonded amount, reward destination. The account must be a stash.", only: ["POLYMESH"], exact: true },
  { m: "/accounts/{accountId}/staking-payouts", p: "/accounts/2HW34bz2Ue9RicxMGfPH6HaFRQKM416cJivXdciXTYsNz3Dz/staking-payouts", d: "Returns a stash's payouts for the last completed era (?depth=<n> for more eras).", only: ["POLYMESH"], exact: true },
  { m: "/accounts/{address}/validate", p: "/accounts/2HW34bz2Ue9RicxMGfPH6HaFRQKM416cJivXdciXTYsNz3Dz/validate", d: "Checks an SS58 address and returns its network, prefix and account id.", only: ["POLYMESH"] },
  { m: "/accounts/{accountId}/convert", p: "/accounts/0xdf8e557f44acbff666eb2825b877ee8bbd5fc87e3eba94714c0639f9aa325185/convert?prefix=12", d: "Converts a hex account id to an SS58 address. ?prefix=12 is Polymesh; without it the address comes back in the generic 42 format.", only: ["POLYMESH"] },
  { m: "/accounts/compare", p: "/accounts/compare?addresses=2HW34bz2Ue9RicxMGfPH6HaFRQKM416cJivXdciXTYsNz3Dz,5H7ppNE81NPEQP6GSdmzRKYzoxcAhVzDxwYU681ZMCi1Rdqk", d: "Checks whether the SS58 addresses in ?addresses=<a>,<b> share one public key. Without the list the node answers 400.", only: ["POLYMESH"] },
  { m: "/pallets/{palletId}/consts", p: "/pallets/balances/consts", d: "Lists a pallet's constants with their values.", only: ["POLYMESH"] },
  { m: "/pallets/{palletId}/consts/{constantItemId}", p: "/pallets/balances/consts/ExistentialDeposit?metadata=true", d: "Returns one constant of a pallet; ?metadata=true adds its value and docs.", only: ["POLYMESH"] },
  { m: "/pallets/{palletId}/storage", p: "/pallets/balances/storage", d: "Lists a pallet's storage items.", only: ["POLYMESH"] },
  { m: "/pallets/{palletId}/storage/{storageItemId}", p: "/pallets/balances/storage/TotalIssuance", d: "Reads a storage item of a pallet at the chain head.", only: ["POLYMESH"] },
  { m: "/pallets/{palletId}/dispatchables", p: "/pallets/balances/dispatchables", d: "Lists the calls a pallet exposes, with their arguments.", only: ["POLYMESH"] },
  { m: "/pallets/{palletId}/dispatchables/{dispatchableItemId}", p: "/pallets/system/dispatchables/remark?metadata=true", d: "Returns one call of a pallet; ?metadata=true adds its arguments and docs.", only: ["POLYMESH"] },
  { m: "/pallets/{palletId}/events", p: "/pallets/balances/events", d: "Lists the events a pallet emits.", only: ["POLYMESH"] },
  { m: "/pallets/{palletId}/events/{eventItemId}", p: "/pallets/balances/events/Transfer?metadata=true", d: "Returns one event of a pallet; ?metadata=true adds its fields and docs.", only: ["POLYMESH"] },
  { m: "/pallets/{palletId}/errors", p: "/pallets/balances/errors", d: "Lists the errors a pallet can raise.", only: ["POLYMESH"] },
  { m: "/pallets/{palletId}/errors/{errorItemId}", p: "/pallets/balances/errors/InsufficientBalance?metadata=true", d: "Returns one error of a pallet; ?metadata=true adds its docs.", only: ["POLYMESH"] },
  { m: "/runtime/metadata/versions", d: "Lists the metadata versions the runtime serves.", only: ["POLYMESH"] },
  { m: "/runtime/metadata", d: "Returns the full runtime metadata, about 0.8 MB.", only: ["POLYMESH"] },
  { m: "/runtime/metadata/{metadataVersion}", p: "/runtime/metadata/v15", d: "Returns the runtime metadata at one version, spelled vX (see /runtime/metadata/versions). A bare number answers 500.", only: ["POLYMESH"] },
  { m: "/runtime/code", d: "Returns the runtime Wasm blob as hex, about 3.8 MB.", only: ["POLYMESH"] },
  { m: "/transaction/material", d: "Returns what an offline signer needs: genesis hash, spec and transaction versions. ?metadata=json or ?metadata=scale adds the metadata.", only: ["POLYMESH"] },
  { m: "/transaction/material/{metadataVersion}", p: "/transaction/material/v14", d: "Returns the signing material with the metadata at one version, spelled vX. A bare number answers 500.", only: ["POLYMESH"] },
  { m: "/experimental/blocks/head/traces", unserved: true, d: "Not served — the node refuses the unsafe RPC that block traces run on (500 \"RPC call is unsafe to be called externally\").", only: ["POLYMESH"] },
  { m: "/experimental/blocks/head/traces/operations", unserved: true, d: "Not served — the node answers 400 to \"head\" here, and refuses the unsafe RPC that block traces run on for a block number.", only: ["POLYMESH"] },
  { m: "/experimental/blocks/{blockId}/traces", p: "/experimental/blocks/1/traces", unserved: true, d: "Not served — the node refuses the unsafe RPC that block traces run on (500 \"RPC call is unsafe to be called externally\").", only: ["POLYMESH"] },
  { m: "/experimental/blocks/{blockId}/traces/operations", p: "/experimental/blocks/1/traces/operations", unserved: true, d: "Not served — the node refuses the unsafe RPC that block traces run on (500 \"RPC call is unsafe to be called externally\").", only: ["POLYMESH"] },
  // Polkadot Asset Hub (Substrate API Sidecar). The relay-chain block traces
  // run on the relay node's `state_traceBlock`, which the public Polkadot,
  // Westend and Kusama relay nodes refuse as unsafe (4003). No public Sidecar
  // serves these paths, so neither was sent.
  { m: "/experimental/rc/blocks/head/traces", unserved: true, d: "Returns the traces of the relay chain's newest block. The relay node must allow the unsafe RPC that block traces run on; public nodes refuse it.", only: ["POLKADOTASSETHUB"] },
  { m: "/experimental/rc/blocks/head/traces/operations", unserved: true, d: "Returns the balance operations traced in the relay chain's newest block. The relay node must allow the unsafe RPC that block traces run on; public nodes refuse it.", only: ["POLKADOTASSETHUB"] },
  // Concordium (node REST proxy — {…} segments are placeholders to replace)
  { m: "/v0/consensusInfo", d: "Returns consensus state: best block, epoch and finalization info." },
  { m: "/v0/chainParameters", d: "Returns the current chain parameters." },
  { m: "/v0/genesisHash", d: "Returns the genesis block hash." },
  { m: "/v0/blocksAtHeight/{blockHeight}", p: "/v0/blocksAtHeight/1", d: "Returns the block hashes at the given absolute height." },
  { m: "/v0/blockInfo/{blockHash}", d: "Returns info for a block — replace {blockHash} with a hash from /v0/consensusInfo." },
  { m: "/v0/accBalance/{account address}", d: "Returns an account's balance — replace the segment with a Concordium address." },
  { m: "/v0/transactionCost", d: "Returns the current transaction cost estimate." },
  // Ethereum Beacon API
  { m: "/eth/v1/beacon/genesis", d: "Returns beacon chain genesis details." },
  { m: "/eth/v1/node/health", d: "Node health check." },
  { m: "/eth/v1/node/version", d: "Returns the beacon node version." },
  { m: "/eth/v1/beacon/headers", d: "Returns the latest block headers." },
  { m: "/eth/v1/beacon/states/{state_id}/root", p: "/eth/v1/beacon/states/head/root", d: "Returns the state root for the given state." },
  { m: "/eth/v1/beacon/states/{state_id}/finality_checkpoints", p: "/eth/v1/beacon/states/head/finality_checkpoints", d: "Returns finality checkpoints for the given state." },
  // Debug add-on. The fork-choice dump is the whole store (45 MB on mainnet,
  // lodestar-mainnet.chainsafe.io, 2026-10-29), so the heads (5 KB) lead.
  { m: "/eth/v2/debug/beacon/heads", d: "Returns the chain heads in the node's fork choice." },
  { m: "/eth/v1/debug/fork_choice", d: "Dumps the node's whole fork-choice store — tens of MB on mainnet." },
  // Tron. The spec declares each read below as GET and as POST, and the POST
  // collection is read last, so without a hint a read is a bodiless POST with
  // no runnable default. Each is pinned to GET, a whole request; the paginated
  // reads answer a NumberFormatException without ?offset and ?limit.
  { m: "/wallet/getnowblock", v: "POST", d: "Returns the latest block." },
  { m: "/wallet/getnodeinfo", v: "GET", d: "Returns node runtime info." },
  ...TRON_GET_READS.map((n) => ({ m: `/wallet/${n}`, v: "GET" })),
  { m: "/wallet/getpaginatedassetissuelist", v: "GET", p: "/wallet/getpaginatedassetissuelist?offset=0&limit=10" },
  { m: "/wallet/getpaginatednowwitnesslist", v: "GET", p: "/wallet/getpaginatednowwitnesslist?offset=0&limit=10" },
  // Tron solidity add-on (`/walletsolidity/*`, the `solidity` tier): the
  // node's api over solidified (confirmed) blocks only, declared under both
  // verbs as /wallet's is.
  { m: "/walletsolidity/getnowblock", v: "POST", d: "Returns the latest confirmed block." },
  { m: "/walletsolidity/getnodeinfo", v: "GET", d: "Returns node runtime info." },
  ...TRON_SOLIDITY_GET_READS.map((n) => ({ m: `/walletsolidity/${n}`, v: "GET" })),
  { m: "/walletsolidity/getpaginatedassetissuelist", v: "GET", p: "/walletsolidity/getpaginatedassetissuelist?offset=0&limit=10" },
  { m: "/walletsolidity/getpaginatednowwitnesslist", v: "GET", p: "/walletsolidity/getpaginatednowwitnesslist?offset=0&limit=10" },
  // Hedera mirror node
  { m: "/api/v1/accounts/{idOrAliasOrEvmAddress}", p: "/api/v1/accounts/0.0.1", d: "Returns info for the given account." },
  { m: "/api/v1/transactions", d: "Lists recent transactions." },
  // Internet Computer (Rosetta). Every Rosetta call but this one is a POST
  // carrying a JSON body — a network_identifier, and often a block or account
  // on top — and the REST drawer has no body field: it reads the params box as
  // a path and sends `body: null`. So they stay unmarked and ICP/rest is an
  // accepted gap in the roll-call, the same call Mina and Fuel get. `/status`
  // is the one GET, declared in its own collection, but the node answers 404
  // on it — without this hint it is ICP's only "press Send" command and it is
  // dead. Checked against rosetta-api.internetcomputer.org on 2026-09-17.
  { m: "/status", unserved: true, d: "Not served — the public ICP Rosetta node answers 404 on this path. Sync state comes from /network/status, a POST carrying a Rosetta network_identifier body.", only: ["ICP"] },
  // Story's consensus API and Injective's added queries: a bare GET that
  // answered something other than 200 on 2026-12-15, at itrocket's Story node
  // and at Injective's own LCD.
  { m: "/bank/supply/by_denom", needs: true, d: "Returns a denom's total supply — append ?denom=stake. A bare GET answers 500.", only: ["STORY"] },
  { m: "/evmengine/pending_upgrade", unserved: true, d: "Returns the pending upgrade. Answers 500 \"upgrade not found\" while none is pending.", only: ["STORY"] },
  { m: "/injective/auction/v1beta1/voucher", needs: true, d: "Returns an address's voucher for a denom — append ?denom=<denom>&address=<address>. A bare GET answers 500.", only: ["INJECTIVE"] },
  { m: "/injective/insurance/v1beta1/voucher", needs: true, d: "Returns an address's voucher for a denom — append ?denom=<denom>&address=<address>. A bare GET answers 500.", only: ["INJECTIVE"] },
  { m: "/injective/permissions/v1beta1/voucher", needs: true, d: "Returns an address's voucher for a denom — append ?denom=<denom>&address=<address>. A bare GET answers 500.", only: ["INJECTIVE"] },
  { m: "/injective/exchange/v2/atomic_order_fee_multiplier", needs: true, d: "Returns a market's fee multiplier for atomic orders — append ?market_id=<market id>. A bare GET answers 500.", only: ["INJECTIVE"] },
  { m: "/injective/exchange/v2/spot/swapInput", needs: true, d: "Projects the input a spot swap needs — append ?market_id=<market id>&output_denom=<denom>&amount_out=<amount>. A bare GET answers 400.", only: ["INJECTIVE"] },
  { m: "/injective/exchange/v2/spot/swapOutput", needs: true, d: "Projects a spot swap's output — append ?market_id=<market id>&input_denom=<denom>&amount_in=<amount>. A bare GET answers 400.", only: ["INJECTIVE"] },
  { m: "/injective/evm/v1/eth_call", needs: true, d: "Runs an EVM call — append ?args=<base64 call object>&gas_cap=25000000. A bare GET answers 400.", only: ["INJECTIVE"] },
  { m: "/injective/evm/v1/estimate_gas", needs: true, d: "Estimates an EVM call's gas — append ?args=<base64 call object>&gas_cap=25000000. A bare GET answers 400.", only: ["INJECTIVE"] },
  { m: "/injective/evm/v1/trace_tx", unserved: true, d: "Traces an EVM transaction. Injective's public endpoints refuse it: tracing is for clients inside their cluster.", only: ["INJECTIVE"] },
  { m: "/injective/evm/v1/trace_block", unserved: true, d: "Traces an EVM block. Injective's public endpoints refuse it: tracing is for clients inside their cluster.", only: ["INJECTIVE"] },
  { m: "/injective/evm/v1/trace_call", unserved: true, d: "Traces an EVM call. Injective's public endpoints refuse it: tracing is for clients inside their cluster.", only: ["INJECTIVE"] },
  { m: "/injective/exchange/v2/balances_with_balance_holds", unserved: true, d: "Returns every balance on the exchange. The answer is over 34 MB, past the public gateway's 10 MB limit.", only: ["INJECTIVE"] },
  { m: "/injective/exchange/v2/exchange/exchangeBalances", unserved: true, d: "Returns every balance on the exchange. The answer is over 34 MB, past the public gateway's 10 MB limit.", only: ["INJECTIVE"] },
  { m: "/injective/exchange/v2/module_state", unserved: true, d: "Returns the exchange module's whole state. Injective's public endpoints refuse it.", only: ["INJECTIVE"] },
  // Declared through COSMOSSDK50, and 501 on three public nodes of each chain
  // on 2026-12-15, with the parameter as without it.
  { m: "/cosmos/bank/v1beta1/denom_owners_by_query", unserved: true, d: "Returns the holders of a denom. Not served here: the chain's nodes answer 501.", only: ["KAVA", "SEI"] },
  { m: "/cosmos/bank/v1beta1/denoms_metadata_by_query_string", unserved: true, d: "Returns a denom's metadata. Not served here: the chain's nodes answer 501.", only: ["KAVA", "SEI"] },
  { m: "/cosmos/nft/v1beta1/nfts", unserved: true, d: "Returns the NFTs of a class or an owner. Not served here: the chain's nodes answer 501.", only: ["SEI"] },
  // Cosmos SDK queries whose argument is a query parameter, so the path shows
  // none. Sent bare on 2026-12-15 and refused: the bank two on nine chains, the
  // epoch on Akash and Fetch.ai, the NFT list on Fetch.ai.
  { m: "/cosmos/bank/v1beta1/denom_owners_by_query", needs: true, d: "Returns the holders of a denom — append ?denom=<denom>." },
  { m: "/cosmos/bank/v1beta1/denoms_metadata_by_query_string", needs: true, d: "Returns a denom's metadata — append ?denom=<denom>." },
  { m: "/cosmos/epochs/v1beta1/current_epoch", needs: true, d: "Returns an epoch's current number — append ?identifier=<identifier>, one that /cosmos/epochs/v1beta1/epochs lists." },
  { m: "/cosmos/nft/v1beta1/nfts", needs: true, d: "Returns the NFTs of a class or an owner — append ?class_id=<class id> or ?owner=<address>." },
  // A contract address computed from its parts. Sent bare on 2026-12-31 and
  // refused on Fetch.ai and Neutron; Fetch.ai answered it with the arguments.
  { m: "/cosmwasm/wasm/v1/build_address", needs: true, d: "Returns the address a contract would get — append ?code_hash=<hex>&creator_address=<address>&salt=<hex>." },
  // The older route of the same query. Refused on eight chains on 2026-12-31,
  // with the arguments as without them.
  { m: "/cosmwasm/wasm/v1/contract/build_address", unserved: true, d: "Returns the address a contract would get. Not served: nodes read build_address here as the address of /cosmwasm/wasm/v1/contract/{address}, and refuse it." },
  // Fetch.ai's mainnet serves the module; its testnet, Dorado, answered 501 on
  // 2026-12-31.
  { m: "/fetchai/blacklist/v1/accounts", unserved: true, d: "Returns the blacklisted accounts. Not served here: the testnet's node answers 501.", only: ["FETCHAIT"] },
  { m: "/fetchai/blacklist/v1/admins", unserved: true, d: "Returns the blacklist's admins. Not served here: the testnet's node answers 501.", only: ["FETCHAIT"] },
  // Declared through COSMOSSDK50, and 501 on two public nodes of each chain
  // on 2026-12-15: neither runs the module.
  { m: "/cosmos/staking/v1beta1/last_tokenize_share_record_id", unserved: true, d: "Returns the id of the last tokenized share record. Not served here: the chain's nodes answer 501.", only: ["CELESTIA"] },
  { m: "/cosmos/staking/v1beta1/tokenize_share_records", unserved: true, d: "Returns every tokenized share record. Not served here: the chain's nodes answer 501.", only: ["CELESTIA"] },
  { m: "/cosmos/staking/v1beta1/total_liquid_staked", unserved: true, d: "Returns the total of liquid staked tokens. Not served here: the chain's nodes answer 501.", only: ["CELESTIA"] },
  { m: "/cosmos/staking/v1beta1/total_tokenize_shared_assets", unserved: true, d: "Returns the total of tokenized staked assets. Not served here: the chain's nodes answer 501.", only: ["CELESTIA"] },
  { m: "/ibc/apps/fee/v1/fee_enabled", unserved: true, d: "Returns the channels with relayer fees on. Not served here: the chain's nodes answer 501.", only: ["CELESTIA"] },
  { m: "/ibc/apps/fee/v1/incentivized_packets", unserved: true, d: "Returns the packets that carry a relayer fee. Not served here: the chain's nodes answer 501.", only: ["CELESTIA"] },
  { m: "/ibc/core/channel/v1/params", unserved: true, d: "Returns the IBC channel parameters. Not served here: the chain's nodes answer 501.", only: ["JUN1", "JUNT1"] },
];

/**
 * CometBFT's JSON-RPC wants an empty OBJECT for "no arguments", never an
 * empty array: any method with optional parameters answers `params: {}` and
 * rejects `params: []` with "error converting json params to arguments:
 * expected 1 parameters ([height]), got 0". Verified against a live
 * cosmoshub-4 RPC through the router — hence `{}` throughout, and
 * `defaultParamsFor` matching it for the uncurated tail.
 */
const TENDERMINT_HINTS = [
  // WS-only (the drawer hides them on plain HTTP interfaces).
  { m: "subscribe", p: '{"query":"tm.event=\'NewBlock\'"}', d: "Subscribe to events over WebSocket (e.g. new blocks)." },
  { m: "unsubscribe", p: '{"query":"tm.event=\'NewBlock\'"}', d: "Unsubscribe from a WebSocket event query." },
  { m: "status", p: "{}", d: "Returns node status: node info, sync info, validator info." },
  { m: "health", p: "{}", d: "Returns node health — empty result means healthy." },
  { m: "abci_info", p: "{}", d: "Returns ABCI application data." },
  { m: "net_info", p: "{}", d: "Returns active peer network info." },
  { m: "block", p: "{}", d: "Returns the block at the given height — the latest when no height is given." },
  { m: "block_results", p: "{}", d: "Returns execution results for a block — the latest when no height is given." },
  { m: "blockchain", p: "{}", d: "Returns block headers for a height range — the last 20 by default." },
  { m: "header", p: "{}", d: "Returns a block header — the latest when no height is given." },
  { m: "commit", p: "{}", d: "Returns the commit for a block — the latest when no height is given." },
  { m: "consensus_params", p: "{}", d: "Returns the consensus parameters at a height — the latest by default." },
  { m: "validators", p: "{}", d: "Returns the validator set at a height — the latest by default." },
  { m: "consensus_state", p: "{}", d: "Returns a snapshot of the consensus state." },
  { m: "num_unconfirmed_txs", p: "{}", d: "Returns the number of unconfirmed transactions." },
  // `genesis` is deliberately uncurated: on any chain with a sizable genesis
  // document the node refuses it outright ("genesis response is large, please
  // use the genesis_chunked API instead"), so it can't be offered as runnable.
];

const GRPC_HINTS = [
  // Concordium — its own `concordium.v2.Queries` service, not cosmos.
  { m: "concordium.v2.Queries/GetConsensusInfo", p: "{}", d: "Returns consensus state: best block, epoch and finalization info." },
  { m: "concordium.v2.Queries/GetTokenomicsInfo", d: "Returns the reward/tokenomics state — pass {} for the last final block." },
  { m: "concordium.v2.Queries/GetCryptographicParameters", d: "Returns the chain's cryptographic parameters — pass {} for the last final block." },
  { m: "concordium.v2.Queries/GetBlockInfo", d: "Returns info for a block — pass {} for the last final block, or {\"given\":{\"hash\":\"<block hash>\"}}." },
  { m: "concordium.v2.Queries/GetBlocks", p: "{}", d: "Streams block summaries as they are baked." },
  { m: "cosmos.base.tendermint.v1beta1.Service/GetLatestBlock", p: "{}", d: "Returns the latest block." },
  { m: "cosmos.base.tendermint.v1beta1.Service/GetNodeInfo", p: "{}", d: "Returns connected node info." },
  { m: "cosmos.base.tendermint.v1beta1.Service/GetSyncing", p: "{}", d: "Returns the node's syncing state." },
  // No static height — the demo config's public nodes are pruned.
  { m: "cosmos.base.tendermint.v1beta1.Service/GetBlockByHeight", d: "Returns the block at the given height — pass a recent height, e.g. {\"height\":\"<recent>\"}." },
  { m: "cosmos.bank.v1beta1.Query/TotalSupply", p: "{}", d: "Returns total coin supply." },
  { m: "cosmos.staking.v1beta1.Query/Validators", p: "{}", d: "Returns all validators." },
  // Sui's gRPC v2 API. Each verified with `grpcurl -d '{}'` against
  // fullnode.mainnet.sui.io:443 — an empty request means "latest" here.
  // StateService/ListBalances is deliberately absent: it answers
  // "InvalidArgument: missing owner".
  { m: "sui.rpc.v2.LedgerService/GetServiceInfo", p: "{}", d: "Returns chain id, epoch and checkpoint height.", only: ["SUI"] },
  { m: "sui.rpc.v2.LedgerService/GetEpoch", p: "{}", d: "Returns the current epoch — first checkpoint, reference gas price.", only: ["SUI"] },
  { m: "sui.rpc.v2.LedgerService/GetCheckpoint", p: "{}", d: "Returns the latest checkpoint when no sequence number is given.", only: ["SUI"] },
];

/**
 * GraphQL root fields. `m` is the root field, which is the api name the router
 * resolves a GraphQL request to: smart-router's `chainlib/graphql.go` reads
 * the operation out of the body and keys each root field as its own api. `p`
 * is the query document, which the drawer sends as `{"query": p}`.
 *
 * Every query here was sent to graphql.{mainnet,testnet,devnet}.sui.io on
 * 2026-10-15. The ready ones name only system objects (0x1 / 0x2 framework,
 * 0x5 system state, 0x6 Clock) and relative windows (`last: 5`), so one table
 * holds on all three networks. The `needs` ones passed validation with dummy
 * arguments: the errors that came back were about the values, not the query.
 * `<two words>` marks the slot to fill. A single angle-bracket word is not a
 * slot, because Move types are spelled `Coin<0x2::sui::SUI>`.
 */
const GRAPHQL_HINTS = [
  { m: "chainIdentifier", p: "{ chainIdentifier }", d: "Returns the chain identifier, which is the digest of the genesis checkpoint.", only: ["SUI"] },
  { m: "checkpoint", p: "{ checkpoint { sequenceNumber digest timestamp networkTotalTransactions } }", d: "Returns the latest checkpoint when no sequence number is given.", only: ["SUI"] },
  { m: "epoch", p: "{ epoch { epochId referenceGasPrice startTimestamp totalCheckpoints } }", d: "Returns the current epoch when no id is given.", only: ["SUI"] },
  { m: "serviceConfig", p: '{ serviceConfig { availableRange(type: "Checkpoint") { first { sequenceNumber } last { sequenceNumber } } } }', d: "Returns the oldest and newest checkpoint this endpoint can answer for.", only: ["SUI"] },
  { m: "protocolConfigs", p: "{ protocolConfigs { protocolVersion } }", d: "Returns the protocol version in force.", only: ["SUI"] },
  { m: "checkpoints", p: "{ checkpoints(last: 5) { nodes { sequenceNumber digest timestamp } } }", d: "Lists the five most recent checkpoints.", only: ["SUI"] },
  { m: "transactions", p: "{ transactions(last: 5) { nodes { digest sender { address } } } }", d: "Lists the five most recent transactions.", only: ["SUI"] },
  { m: "events", p: "{ events(last: 5) { nodes { timestamp contents { type { repr } } } } }", d: "Lists the five most recent events.", only: ["SUI"] },
  { m: "coinMetadata", p: '{ coinMetadata(coinType: "0x2::sui::SUI") { name symbol decimals supply } }', d: "Returns SUI's name, symbol, decimals and total supply.", only: ["SUI"] },
  { m: "object", p: '{ object(address: "0x6") { address version digest } }', d: "Returns an object by address. 0x6 is the shared Clock.", only: ["SUI"] },
  { m: "address", p: '{ address(address: "0x5") { address objects(first: 3) { nodes { address } } } }', d: "Returns what an address owns. 0x5 is the system state object.", only: ["SUI"] },
  { m: "package", p: '{ package(address: "0x2") { address version modules(first: 5) { nodes { name } } } }', d: "Returns a package and its modules. 0x2 is the Sui framework.", only: ["SUI"] },
  { m: "type", p: '{ type(type: "0x2::coin::Coin<0x2::sui::SUI>") { repr abilities } }', d: "Resolves a Move type to its canonical form and abilities.", only: ["SUI"] },
  { m: "epochs", p: "{ epochs(last: 3) { nodes { epochId startTimestamp referenceGasPrice } } }", d: "Lists the three most recent epochs.", only: ["SUI"] },
  { m: "objects", p: '{ objects(filter: { type: "0x2::clock::Clock" }, first: 1) { nodes { address version } } }', d: "Lists objects matching a filter, here by Move type.", only: ["SUI"] },
  { m: "objectVersions", p: '{ objectVersions(address: "0x6", last: 3) { nodes { version digest } } }', d: "Lists the latest versions of an object.", only: ["SUI"] },
  { m: "packages", p: "{ packages(last: 5) { nodes { address version } } }", d: "Lists the five most recently published packages.", only: ["SUI"] },
  { m: "packageVersions", p: '{ packageVersions(address: "0x2", last: 3) { nodes { address version } } }', d: "Lists the latest versions of a package.", only: ["SUI"] },
  { m: "multiGetCheckpoints", p: "{ multiGetCheckpoints(keys: [0, 1]) { sequenceNumber digest timestamp } }", d: "Fetches several checkpoints by sequence number in one call.", only: ["SUI"] },
  { m: "multiGetEpochs", p: "{ multiGetEpochs(keys: [0, 1]) { epochId startTimestamp } }", d: "Fetches several epochs by id in one call.", only: ["SUI"] },
  { m: "multiGetObjects", p: '{ multiGetObjects(keys: [{ address: "0x5" }, { address: "0x6" }]) { address version } }', d: "Fetches several objects by address in one call.", only: ["SUI"] },
  { m: "multiGetPackages", p: '{ multiGetPackages(keys: [{ address: "0x1" }, { address: "0x2" }]) { address version } }', d: "Fetches several packages by address in one call.", only: ["SUI"] },
  { m: "multiGetTypes", p: '{ multiGetTypes(keys: ["0x2::sui::SUI", "u64"]) { repr } }', d: "Resolves several Move types in one call.", only: ["SUI"] },
  { m: "multiGetAddresses", p: '{ multiGetAddresses(keys: [{ address: "0x5" }, { address: "0x6" }]) { address } }', d: "Fetches several addresses in one call.", only: ["SUI"] },
  { m: "multiGetBalances", p: '{ multiGetBalances(keys: [{ address: "0x5", coinType: "0x2::sui::SUI" }]) { coinType { repr } totalBalance } }', d: "Returns an address's total balance of a coin type.", only: ["SUI"] },
  { m: "nameRecord", p: '{ nameRecord(name: "example.sui") { domain target { address } } }', d: "Resolves a SuiNS name. example.sui is registered on mainnet only; testnet and devnet answer null.", only: ["SUI"] },
  { m: "transaction", p: '{ transaction(digest: "<transaction digest>") { digest sender { address } effects { status timestamp } } }', needs: true, d: "Returns a transaction by digest.", only: ["SUI"] },
  { m: "transactionEffects", p: '{ transactionEffects(digest: "<transaction digest>") { status timestamp checkpoint { sequenceNumber } } }', needs: true, d: "Returns a transaction's effects by digest.", only: ["SUI"] },
  { m: "multiGetTransactions", p: '{ multiGetTransactions(keys: ["<transaction digest>"]) { digest effects { status } } }', needs: true, d: "Fetches several transactions by digest in one call.", only: ["SUI"] },
  { m: "multiGetTransactionEffects", p: '{ multiGetTransactionEffects(keys: ["<transaction digest>"]) { status timestamp } }', needs: true, d: "Fetches the effects of several transactions in one call.", only: ["SUI"] },
  { m: "node", p: '{ node(id: "<global id>") { id } }', needs: true, d: "Fetches any node by its global ID.", only: ["SUI"] },
  { m: "multiGetDynamicFields", p: '{ multiGetDynamicFields(keys: [{ parent: "<parent address>", name: { type: "<move type>", bcs: "<base64 bcs name>" } }]) { address } }', needs: true, d: "Fetches dynamic fields by parent and name.", only: ["SUI"] },
  { m: "multiGetDynamicObjectFields", p: '{ multiGetDynamicObjectFields(keys: [{ parent: "<parent address>", name: { type: "<move type>", bcs: "<base64 bcs name>" } }]) { address } }', needs: true, d: "Fetches dynamic object fields by parent and name.", only: ["SUI"] },
  { m: "multiGetDerivedObjects", p: '{ multiGetDerivedObjects(keys: [{ parent: "<parent address>", name: { type: "<move type>", bcs: "<base64 bcs name>" } }]) { address } }', needs: true, d: "Fetches derived objects by parent and key.", only: ["SUI"] },
  { m: "verifySignature", p: '{ verifySignature(message: "<base64 message>", signature: "<base64 signature>", intentScope: PERSONAL_MESSAGE, author: "<signer address>") { success } }', needs: true, d: "Checks a signature against a message and its signer.", only: ["SUI"] },
  { m: "simulateTransaction", p: "{ simulateTransaction(transaction: <transaction json>) { effects { status } } }", needs: true, d: "Dry-runs a transaction and returns its effects. Nothing is committed.", only: ["SUI"] },
  { m: "executeTransaction", p: 'mutation { executeTransaction(transactionDataBcs: "<base64 transaction bytes>", signatures: ["<base64 signature>"]) { effects { status digest } } }', needs: true, d: "Submits a signed transaction. A mutation, so the request starts with `mutation`.", only: ["SUI"] },
  // Arweave's gateway GraphQL. Each sent to arweave.net/graphql on
  // 2026-12-13; `block` with no id answers null, so it takes one.
  { m: "blocks", p: "{ blocks(first: 5) { edges { node { id height timestamp } } } }", d: "Lists the five most recent blocks.", only: ["ARWEAVE"] },
  { m: "transactions", p: "{ transactions(first: 5) { edges { node { id owner { address } block { height } } } } }", d: "Lists the five most recent transactions.", only: ["ARWEAVE"] },
  { m: "block", p: '{ block(id: "<block id>") { id height timestamp previous } }', needs: true, d: "Returns a block by id — take one from blocks.", only: ["ARWEAVE"] },
  { m: "transaction", p: '{ transaction(id: "<transaction id>") { id owner { address } block { height } } }', needs: true, d: "Returns a transaction by id — take one from transactions.", only: ["ARWEAVE"] },
  // Mina's node GraphQL. Each example without a slot was sent to
  // api.minascan.io's mainnet node on 2026-12-15 and answered; each one with a
  // slot was sent with real values, except the writes, whose shape is the
  // node's own schema.
  { m: "syncStatus", p: "{ syncStatus }", d: "Returns the node's sync status. SYNCED means it is at the tip.", only: ["MINA"] },
  { m: "bestChain", p: "{ bestChain(maxLength: 5) { stateHash protocolState { consensusState { blockHeight epoch slot } blockchainState { utcDate } } } }", d: "Lists the five most recent blocks of the node's best chain.", only: ["MINA"] },
  { m: "daemonStatus", p: "{ daemonStatus { blockchainLength highestBlockLengthReceived syncStatus stateHash chainId commitId uptimeSecs } }", d: "Returns the node's status: block height, sync state, chain id and build.", only: ["MINA"] },
  { m: "networkID", p: "{ networkID }", d: "Returns the network's id, such as mina:mainnet.", only: ["MINA"] },
  { m: "version", p: "{ version }", d: "Returns the commit the node was built from.", only: ["MINA"] },
  { m: "genesisBlock", p: "{ genesisBlock { stateHash protocolState { consensusState { blockHeight } blockchainState { utcDate } } } }", d: "Returns the genesis block of the current fork.", only: ["MINA"] },
  { m: "genesisConstants", p: "{ genesisConstants { accountCreationFee coinbase genesisTimestamp } }", d: "Returns the account creation fee, the block reward and the genesis time.", only: ["MINA"] },
  { m: "transactionPoolStatus", p: "{ transactionPoolStatus { size maxSize minimumFeePerWeightUnit } }", d: "Returns how full the transaction pool is.", only: ["MINA"] },
  { m: "pooledUserCommands", p: "{ pooledUserCommands { hash kind amount fee from to } }", d: "Lists payments and delegations waiting in the transaction pool.", only: ["MINA"] },
  { m: "pooledZkappCommands", p: "{ pooledZkappCommands { hash } }", d: "Lists zkApp transactions waiting in the transaction pool.", only: ["MINA"] },
  { m: "snarkPool", p: "{ snarkPool { fee prover workIds } }", d: "Lists finished SNARK work for sale. A long answer: hundreds of entries.", only: ["MINA"] },
  { m: "pendingSnarkWork", p: "{ pendingSnarkWork { workBundle { workId } } }", d: "Lists SNARK work that is still to be done.", only: ["MINA"] },
  { m: "scanState", p: "{ scanState { stateHash } }", d: "Returns the scan state of the best tip.", only: ["MINA"] },
  { m: "protocolState", p: "{ protocolState }", d: "Returns the best tip's protocol state, encoded as text.", only: ["MINA"] },
  { m: "blockchainVerificationKey", p: "{ blockchainVerificationKey }", d: "Returns the verification key of the chain's proof.", only: ["MINA"] },
  { m: "runtimeConfig", p: "{ runtimeConfig }", d: "Returns the node's runtime configuration.", only: ["MINA"] },
  { m: "fork_config", p: "{ fork_config }", unserved: true, d: "Returns a runtime configuration that forks from the best tip, with its whole ledger. The public node did not answer within 45 seconds.", only: ["MINA"] },
  { m: "signatureKind", p: "{ signatureKind }", d: "Returns the signature kind transactions on this network use.", only: ["MINA"] },
  { m: "timeOffset", p: "{ timeOffset }", d: "Returns the node's clock offset, in seconds.", only: ["MINA"] },
  { m: "bootstrapStatus", p: "{ bootstrapStatus { phase phaseStartedAt bootstrapAttempts } }", d: "Returns where the node is in its bootstrap.", only: ["MINA"] },
  { m: "getPeers", p: "{ getPeers { host libp2pPort peerId } }", d: "Lists the node's connected peers.", only: ["MINA"] },
  { m: "initialPeers", p: "{ initialPeers }", d: "Lists the peers the node first connects to.", only: ["MINA"] },
  { m: "trustStatusAll", p: "{ trustStatusAll { ipAddr peerId trust } }", d: "Lists the trust score of every peer the node knows. A long answer: thousands of entries.", only: ["MINA"] },
  { m: "connectionGatingConfig", p: "{ connectionGatingConfig { isolate } }", d: "Returns which peers the node accepts.", only: ["MINA"] },
  { m: "currentSnarkWorker", p: "{ currentSnarkWorker { key fee } }", d: "Returns the node's own SNARK worker, or null when it runs none.", only: ["MINA"] },
  { m: "threadGraph", p: "{ threadGraph }", d: "Returns the node's internal thread graph, in Graphviz form.", only: ["MINA"] },
  { m: "ownedWallets", p: "{ ownedWallets { publicKey } }", d: "Lists accounts whose keys the node holds.", only: ["MINA"] },
  { m: "trackedAccounts", p: "{ trackedAccounts { publicKey } }", d: "Lists accounts the node tracks.", only: ["MINA"] },
  { m: "account", p: '{ account(publicKey: "<public key>") { publicKey balance { total } nonce delegate } }', needs: true, d: "Returns an account's balance, nonce and delegate.", only: ["MINA"] },
  { m: "accounts", p: '{ accounts(publicKey: "<public key>") { publicKey tokenId balance { total } } }', needs: true, d: "Lists a public key's accounts, one per token.", only: ["MINA"] },
  { m: "block", p: "{ block(height: <block height>) { stateHash protocolState { consensusState { blockHeight } blockchainState { utcDate } } commandTransactionCount } }", needs: true, d: "Returns a block by height. A node keeps its last 290 blocks: take a height from bestChain.", only: ["MINA"] },
  { m: "transactionStatus", p: '{ transactionStatus(payment: "<transaction id>") }', needs: true, d: "Returns whether a payment is pending, included or unknown. Takes the transaction's id, not its hash.", only: ["MINA"] },
  { m: "accountActions", p: '{ accountActions(publicKey: "<zkapp public key>", maxLength: 5) { blockNumber actionSequenceNo } }', needs: true, d: "Lists a zkApp account's recent actions.", only: ["MINA"] },
  { m: "tokenOwner", p: '{ tokenOwner(tokenId: "<token id>") { publicKey } }', needs: true, d: "Returns the account that owns a token.", only: ["MINA"] },
  { m: "tokenAccounts", p: '{ tokenAccounts(tokenId: "<token id>") { publicKey balance { total } } }', needs: true, d: "Lists the accounts that hold a token.", only: ["MINA"] },
  { m: "wallet", p: '{ wallet(publicKey: "<public key>") { publicKey balance { total } } }', needs: true, d: "Returns one of the node's own accounts, by public key.", only: ["MINA"] },
  { m: "trustStatus", p: '{ trustStatus(ipAddress: "<ip address>") { ipAddr peerId trust } }', needs: true, d: "Returns the trust score of one peer.", only: ["MINA"] },
  { m: "snarkWorkRange", p: "{ snarkWorkRange(startingIndex: <start index>, endingIndex: <end index>) { workBundleSpec { spec } } }", needs: true, d: "Returns the specifications of pending SNARK work, by index.", only: ["MINA"] },
  { m: "getFilteredLogEntries", p: "{ getFilteredLogEntries(offset: <log offset>) { isCapturing logMessages } }", needs: true, d: "Returns captured log messages from an offset.", only: ["MINA"] },
  { m: "snarkedLedgerAccountMembership", p: '{ snarkedLedgerAccountMembership(stateHash: "<state hash>", accountInfos: [{ publicKey: "<public key>" }]) { nonce accountBalance { total } } }', needs: true, d: "Proves accounts against a block's snarked ledger.", only: ["MINA"] },
  { m: "encodedSnarkedLedgerAccountMembership", p: '{ encodedSnarkedLedgerAccountMembership(stateHash: "<state hash>", accountInfos: [{ publicKey: "<public key>" }]) { account } }', needs: true, d: "Proves accounts against a block's snarked ledger, with each account encoded.", only: ["MINA"] },
  { m: "validatePayment", p: '{ validatePayment(input: { from: "<sender key>", to: "<receiver key>", amount: "<nanomina amount>", fee: "<nanomina fee>", nonce: "<sender nonce>" }, signature: { rawSignature: "<raw signature>" }) }', needs: true, d: "Checks a payment's signature without sending it.", only: ["MINA"] },
  { m: "evaluateVrf", p: '{ evaluateVrf(publicKey: "<public key>", message: { globalSlot: "<global slot>", epochSeed: "<epoch seed>", delegatorIndex: <delegator index> }) { vrfOutput } }', needs: true, d: "Evaluates the block lottery for a key the node holds.", only: ["MINA"] },
  { m: "checkVrf", p: '{ checkVrf(input: { publicKey: "<public key>", message: { globalSlot: "<global slot>", epochSeed: "<epoch seed>", delegatorIndex: <delegator index> }, c: "<c scalar>", s: "<s scalar>", scaledMessageHash: ["<x coordinate>", "<y coordinate>"] }) { vrfOutput } }', needs: true, d: "Checks a block lottery evaluation.", only: ["MINA"] },
  { m: "sendPayment", p: 'mutation { sendPayment(input: { from: "<sender key>", to: "<receiver key>", amount: "<nanomina amount>", fee: "<nanomina fee>", nonce: "<sender nonce>" }, signature: { rawSignature: "<raw signature>" }) { payment { id hash } } }', needs: true, d: "Submits a signed payment. A mutation, so the request starts with `mutation`.", only: ["MINA"] },
  { m: "sendDelegation", p: 'mutation { sendDelegation(input: { from: "<sender key>", to: "<delegate key>", fee: "<nanomina fee>", nonce: "<sender nonce>" }, signature: { rawSignature: "<raw signature>" }) { delegation { id hash } } }', needs: true, d: "Submits a signed delegation.", only: ["MINA"] },
  { m: "sendZkapp", p: "mutation { sendZkapp(input: { zkappCommand: <zkapp command> }) { zkapp { id hash } } }", needs: true, d: "Submits a signed zkApp transaction.", only: ["MINA"] },
  { m: "mockZkapp", p: "mutation { mockZkapp(input: { zkappCommand: <zkapp command> }) { zkapp { id hash } } }", needs: true, d: "Runs a zkApp transaction on the node without sending it to the network.", only: ["MINA"] },
  { m: "sendRosettaTransaction", p: "mutation { sendRosettaTransaction(input: <rosetta transaction>) { userCommand { id hash } } }", needs: true, d: "Submits a transaction in Rosetta's format.", only: ["MINA"] },
  { m: "sendProofBundle", p: "mutation { sendProofBundle(input: <proof bundle>) }", needs: true, d: "Submits finished SNARK work.", only: ["MINA"] },
];

const HINTS = {
  jsonrpc: JSONRPC_HINTS,
  rest: REST_HINTS,
  tendermintrpc: TENDERMINT_HINTS,
  grpc: GRPC_HINTS,
  graphql: GRAPHQL_HINTS,
};

/** Archive-tier examples, synthesised for archive-capable interfaces from
 *  methods present in the regular tier (archive is a collection-level
 *  extension in the specs, never a method list — see header comment). */
const ARCHIVE_HINTS = {
  jsonrpc: [
    { m: "eth_getBalance", l: "Get Balance (Archive)", p: '["0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045", "0x2C2A2"]', d: "Balance at a historical block — requires an archive node." },
    { m: "eth_getStorageAt", l: "Get Storage At (Archive)", p: '["0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48", "0x0", "0x2C2A2"]', d: "Storage slot at a historical block — requires an archive node." },
    { m: "eth_getCode", l: "Get Code (Archive)", p: '["0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48", "0x2C2A2"]', d: "Bytecode at a historical block — requires an archive node." },
    { m: "eth_call", l: "Call (Archive)", p: '[{"to":"0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48","data":"0x18160ddd"}, "0x2C2A2"]', d: "Read-only call against a historical block — requires an archive node." },
    { m: "query", l: "Query (Archive)", p: '{"request_type":"view_account","account_id":"example.near","block_id":10000000}', d: "View account state at a historical block — requires an archive node.", only: ["NEAR"] },
    // The ETH token's `ERC20_name` slot, which reads back "Ether".
    { m: "starknet_getStorageAt", l: "Get Storage At (Archive)", p: '["0x049d36570d4e46f48e99674bd3fcc84644ddd6b96f7c741b1562b82f9e004dc7", "0x0341c1bdfd89f69748aa00b5742b03adbffd79b8e80cab5c50d91cd8c2a79be1", {"block_number":123456}]', d: "Storage value at a historical block — requires an archive node." },
    { m: "getblockhash", l: "Get Block Hash (Archive)", p: "[800000]", d: "Hash of a historical block." },
  ],
  rest: [
    { m: "/cosmos/base/tendermint/v1beta1/blocks/{height}", l: "Block (Archive)", p: "/cosmos/base/tendermint/v1beta1/blocks/340801", d: "Historical block — requires an archive node." },
    { m: "/blocks/by_height/{block_height}", l: "Block (Archive)", p: "/blocks/by_height/1000000", d: "Historical block — requires an archive node." },
  ],
  tendermintrpc: [
    { m: "block", l: "Block (Archive)", p: '{"height":"340801"}', d: "Historical block — requires an archive node." },
    { m: "block_results", l: "Block Results (Archive)", p: '{"height":"340801"}', d: "Historical block results — requires an archive node." },
  ],
  grpc: [
    { m: "cosmos.base.tendermint.v1beta1.Service/GetBlockByHeight", l: "Get Block By Height (Archive)", p: '{"height":"340801"}', d: "Historical block — requires an archive node." },
  ],
};

/* ── Spec loading ────────────────────────────────────────────────────────── */

const INTERFACES = ["jsonrpc", "rest", "tendermintrpc", "grpc", "graphql"];
const TIER_BY_ADDON = { "": "regular", debug: "debug", trace: "trace", arbtrace: "trace", blockbook: "blockbook", solidity: "solidity" };
const TIERS = ["regular", "archive", "debug", "trace", "blockbook", "solidity"];

const skipped = []; // { index?, file, reason }
const specsByIndex = new Map(); // index → { spec, file }

for (const file of readdirSync(SPECS_DIR).sort()) {
  if (!file.endsWith(".json")) continue;
  const full = path.join(SPECS_DIR, file);
  if (!statSync(full).isFile()) continue;
  let doc;
  try {
    doc = JSON.parse(readFileSync(full, "utf8"));
  } catch (e) {
    skipped.push({ file, reason: `unparseable JSON (${e.message})` });
    continue;
  }
  const specs = doc?.proposal?.specs;
  if (!Array.isArray(specs) || specs.length === 0) {
    skipped.push({ file, reason: "no proposal.specs[]" });
    continue;
  }
  for (const spec of specs) {
    if (!spec.index) {
      skipped.push({ file, reason: "spec without index" });
      continue;
    }
    if (specsByIndex.has(spec.index)) {
      skipped.push({ index: spec.index, file, reason: `duplicate index (kept ${specsByIndex.get(spec.index).file})` });
      continue;
    }
    specsByIndex.set(spec.index, { spec, file });
  }
}

/* ── Import + inheritance resolution ─────────────────────────────────────── */

const collKeyOf = (cd) =>
  [cd.api_interface ?? "", cd.internal_path ?? "", cd.type ?? "", cd.add_on ?? ""].join("|");

/** Deep-clone a resolved collection map so memoized parents stay pristine. */
function cloneColls(map) {
  const out = new Map();
  for (const [k, c] of map) {
    out.set(k, {
      cd: c.cd,
      disabled: c.disabled,
      extensions: new Set(c.extensions),
      apis: new Map(c.apis),
      inh: c.inh.slice(),
    });
  }
  return out;
}

const resolveMemo = new Map();

/** Merge imports transitively (cycle-safe), then overlay the spec's own
 *  collections. Returns Map<collKey, { cd, extensions, apis, inh }> where
 *  apis is Map<name, { enabled, verb }>. */
function resolveSpec(index, stack = new Set()) {
  if (resolveMemo.has(index)) return resolveMemo.get(index);
  if (stack.has(index)) return new Map(); // cycle — contribute nothing
  const entry = specsByIndex.get(index);
  if (!entry) return new Map();
  stack.add(index);

  const merged = new Map();
  for (const imp of entry.spec.imports ?? []) {
    if (!specsByIndex.has(imp)) {
      skipped.push({ index, file: entry.file, reason: `unresolvable import "${imp}"` });
      continue;
    }
    for (const [k, c] of resolveSpec(imp, stack)) {
      const existing = merged.get(k);
      if (!existing) {
        merged.set(k, { cd: c.cd, disabled: c.disabled, extensions: new Set(c.extensions), apis: new Map(c.apis), inh: c.inh.slice() });
      } else {
        existing.disabled = existing.disabled && c.disabled;
        for (const e of c.extensions) existing.extensions.add(e);
        for (const [name, api] of c.apis) existing.apis.set(name, api);
        for (const r of c.inh) if (!existing.inh.includes(r)) existing.inh.push(r);
      }
    }
  }

  for (const coll of entry.spec.api_collections ?? []) {
    const cd = coll.collection_data ?? {};
    const key = collKeyOf(cd);
    let target = merged.get(key);
    if (!target) {
      target = { cd, disabled: false, extensions: new Set(), apis: new Map(), inh: [] };
      merged.set(key, target);
    }
    // Disabled collections stay in the map as inheritance templates (see
    // header comment) — the re-declaring spec's flag wins either way.
    target.disabled = coll.enabled === false;
    for (const ext of coll.extensions ?? []) {
      if (ext?.name) target.extensions.add(ext.name);
    }
    for (const ref of coll.inheritance_apis ?? []) {
      const rk = collKeyOf(ref);
      if (!target.inh.includes(rk)) target.inh.push(rk);
    }
    for (const api of coll.apis ?? []) {
      if (!api.name) continue;
      // A child re-declaring an api with enabled:false disables the
      // inherited one — record it, filter at emit time.
      target.apis.set(api.name, {
        enabled: api.enabled !== false,
        verb: cd.type ?? "",
        // block_parsing is the only machine-readable arity signal the specs
        // carry: a PARSE_BY_ARG / PARSE_CANONICAL rule names the ARGUMENT the
        // block sits in, so the method demonstrably takes positional args.
        // DEFAULT / EMPTY say nothing either way.
        block: api.block_parsing ?? null,
      });
    }
  }

  stack.delete(index);
  const frozen = merged;
  resolveMemo.set(index, frozen);
  return cloneColls(frozen); // callers mutate their copy
}

/** Expand within-spec `inheritance_apis` (STRK "" ← HTTP-ONLY, chains of
 *  refs allowed; the referenced collections are usually disabled templates).
 *  Referenced apis come first (own apis override); referenced extensions
 *  (e.g. archive) carry over to the inheritor. */
function expandInheritance(colls) {
  const expanded = new Map(); // key → { apis, extensions }
  const visiting = new Set();
  function expand(key) {
    if (expanded.has(key)) return expanded.get(key);
    const coll = colls.get(key);
    if (!coll) return { apis: new Map(), extensions: new Set() };
    if (visiting.has(key)) return { apis: coll.apis, extensions: coll.extensions }; // cycle
    visiting.add(key);
    let result;
    if (coll.inh.length === 0) {
      result = { apis: coll.apis, extensions: coll.extensions };
    } else {
      const apis = new Map();
      const extensions = new Set(coll.extensions);
      for (const ref of coll.inh) {
        const r = expand(ref);
        for (const [n, a] of r.apis) apis.set(n, a);
        for (const e of r.extensions) extensions.add(e);
      }
      for (const [n, a] of coll.apis) apis.set(n, a);
      result = { apis, extensions };
    }
    visiting.delete(key);
    expanded.set(key, result);
    return result;
  }
  const out = new Map();
  for (const [key, coll] of colls) {
    const { apis, extensions } = expand(key);
    out.set(key, { ...coll, apis, extensions });
  }
  return out;
}

/* ── Catalog assembly ────────────────────────────────────────────────────── */

/**
 * JSON-RPC surfaces whose params are an OBJECT, never an array. Soroban
 * (`stellar-rpc`) unmarshals straight into a typed request struct and answers
 * `-32602 invalid parameters — cannot unmarshal array into Go value of type
 * protocol.GetHealthRequest` to `[]`, on EVERY method including the ones that
 * take no arguments. Verified against mainnet.sorobanrpc.com and
 * soroban-testnet.stellar.org. Matched as an index prefix, so XLMT rides XLM.
 */
const OBJECT_PARAM_JSONRPC = ["XLM"];

/**
 * REST surfaces that take their arguments in the QUERY STRING.
 *
 * The bare-GET rule below reads "a path with nothing to substitute is already
 * a whole request". That holds for path-templated REST — Cosmos, Horizon,
 * Aptos — and is false here: `/getAddressBalance` has no slot to fill and
 * means nothing without `?address=`, so toncenter answers 422. Structurally
 * every path on these specs looks complete, which made 25 of TON's 41
 * "ready" commands unsendable. Moralis is the same shape (`/dateToBlock`
 * wants `?chain=&date=`, `/erc20/metadata` wants `?addresses=`), and its
 * API key keeps a hint from being checked here, so all of it stays unmarked.
 *
 * For a spec in this list a bare, uncurated GET claims nothing. Curate the
 * ones that are checked: a hint with `d` says it runs, `needs: true` says it
 * wants a query argument.
 */
const QUERY_STRING_REST = ["TON", "ION", "MORALIS"];

const specMatches = (list, specIndex) =>
  list.some((prefix) => specIndex.startsWith(prefix));

const defaultParamsFor = (iface, method) =>
  iface === "rest"
    ? method
    // A GraphQL query selecting the root field alone. It runs as it stands
    // only on a scalar field, so an uncurated one is still left unmarked.
    : iface === "graphql"
      ? `{ ${method} }`
      // CometBFT reads an empty ARRAY as "zero arguments supplied" and errors
      // on any method with optional ones; an empty object is the no-arguments
      // call.
      : iface === "grpc" || iface === "tendermintrpc"
        ? "{}"
        : "[]";

function hintApplies(hint, specIndex) {
  if (!hint.only) return true;
  return hint.only.some((sel) =>
    hint.exact ? specIndex === sel : specIndex.startsWith(sel),
  );
}

/** Build one tier's Cmd list: hinted first (hint order), rest alphabetical. */
/** Entries sorted by name, then by internal path — a name declared under two
 *  paths keeps its alphabetical slot and its variants sit together. */
function byNameThenPath(a, b) {
  if (a.name !== b.name) return a.name < b.name ? -1 : 1;
  return (a.ip ?? "") < (b.ip ?? "") ? -1 : 1;
}

function buildCmds(iface, specIndex, entries) {
  const byName = new Map();
  for (const e of entries) {
    const list = byName.get(e.name);
    if (list) list.push(e);
    else byName.set(e.name, [e]);
  }
  const hints = HINTS[iface] ?? [];
  const cmds = [];
  const used = new Set();
  for (const hint of hints) {
    // First applicable hint per method wins — scoped hints (`only`) precede
    // their generic fallback in HINTS, so a spec never gets both. A REST name
    // declared under two internal paths takes the hint on BOTH: it describes
    // the call, and the two are the same call served by two versions.
    if (used.has(hint.m) || !byName.has(hint.m) || !hintApplies(hint, specIndex)) continue;
    for (const e of byName.get(hint.m).sort(byNameThenPath)) {
      cmds.push(makeCmd(iface, e, hint, specIndex));
    }
    used.add(hint.m);
  }
  for (const e of [...entries].sort(byNameThenPath)) {
    if (used.has(e.name)) continue;
    cmds.push(makeCmd(iface, e, null, specIndex));
  }
  return cmds;
}

/**
 * Params that still need the caller to fill something in: an ellipsis
 * stand-in (`["0x..."]`), an angle-bracket slot (`<subscription id>`), or a
 * REST path template (`/blocks/{height}`). A JSON object is NOT a
 * placeholder — `{"tracer":"callTracer"}` is a complete value — hence the
 * quote-free character class.
 *
 * The slot class is "anything but a quote", because a path template is not
 * spelled one way. `{a-z_ }` matched `{height}` and missed every slot
 * carrying a hyphen (`{asset-id}`), a dot (`{packet_id.channel_id}`), a digit
 * (`{token0_address}`) or a grpc-gateway wildcard (`{denom=**}`) — 123
 * commands across 28 specs sat in "Ready to send" and fired a URL with a
 * literal brace in it. `{}` stays out on its own: the empty object is a
 * complete value, and a JSON object always carries a quoted key.
 */
const PLACEHOLDER = /\.\.\.|<[^>]{2,}>|\{[^}"]+\}/;

/**
 * The GraphQL slot: two or more lowercase words in angle brackets
 * (`<transaction digest>`). PLACEHOLDER above cannot be used there, because
 * every GraphQL query is a `{ … }` selection set, `...` spreads a fragment,
 * and a Move type is spelled `Coin<0x2::sui::SUI>` or `Table<address, u64>`.
 * None of those has a lowercase word, a space and another word between the
 * brackets.
 */
const GRAPHQL_PLACEHOLDER = /<[a-z][a-z0-9-]* [a-z0-9 -]+>/;

/** Does the spec's block_parsing prove the method takes positional args? */
function specTakesArgs(block) {
  const func = block?.parser_func ?? "";
  if (func !== "PARSE_BY_ARG" && func !== "PARSE_CANONICAL") return false;
  return /^\d+$/.test(String(block?.parser_arg?.[0] ?? ""));
}

/**
 * Can this command be sent AS IS, or does the caller have to type something
 * first? Three states, and the third admits to not knowing:
 *
 *   r=1  ready    — what ships with it is already a complete request.
 *   n=1  needs    — it demonstrably takes input we cannot supply: a
 *                   placeholder, a hint that documents the argument instead
 *                   of curating one, or the spec's own arity rule.
 *   —    unknown  — no hint, no arity rule. Rendered unmarked; claiming
 *                   either way would go past what the data says.
 *
 * This cannot be recovered from the emitted JSON later: a hint of `p: "[]"`
 * is dropped for equalling the default, which leaves a no-argument method
 * indistinguishable from an uncurated one. So it is decided here, while the
 * hint is still in hand.
 */
function runnability(iface, cmd, hint, api, specIndex) {
  const params = cmd.p ?? defaultParamsFor(iface, cmd.m);
  const placeholder = iface === "graphql" ? GRAPHQL_PLACEHOLDER : PLACEHOLDER;
  if (hint?.needs || placeholder.test(params)) return { n: 1 };
  // Checked, and it still cannot be sent from here — a WebSocket upgrade, a
  // chunked stream that never closes, an authenticated route, a path the
  // public endpoints of this chain do not serve. None of those is "needs
  // params", and none of them belongs in a list headed "press Send". The
  // command keeps its `d`, which is where the reason is.
  if (hint?.unserved) return {};
  if (iface === "rest") {
    // A write endpoint never runs out of the box — it wants a signed payload,
    // and several specs declare one as GET (Aptos's encode_submission answers
    // 405 to the GET its own collection type implies). A list of signers is a
    // read.
    if (/(submit|broadcast|simulate|encode|sign(?!er)|estimate_gas_unit)/i.test(cmd.m)) return {};
    // A GET path with nothing to substitute is already a whole request —
    // unless the arguments live in the query string, where no path ever has
    // anything to substitute. There, only a curated hint proves anything.
    const verb = cmd.v ?? "GET";
    if (!hint && specMatches(QUERY_STRING_REST, specIndex)) return {};
    return verb === "GET" || hint ? { r: 1 } : {};
  }
  // Elsewhere the params ARE the request, so only a curated example proves it.
  if (hint?.p !== undefined) return { r: 1 };
  // A hint that describes the argument instead of curating one is this
  // table's way of saying no static value can work here.
  if (hint) return { n: 1 };
  return specTakesArgs(api?.block) ? { n: 1 } : {};
}

/**
 * One catalog command from one resolved api.
 *
 * `entry` is `{ api, name, ip, ambiguous }` — the api as its collection
 * declares it, plus that collection's internal path. The path never enters
 * `m`: `m` is what the caller sends THROUGH THE ROUTER, and the router
 * matches REST by api name alone.
 */
function makeCmd(iface, entry, hint, specIndex) {
  const { name, api, ip } = entry;
  const cmd = { m: iface === "rest" && !name.startsWith("/") ? `/${name}` : name };
  const effVerb = hint?.v ?? api?.verb;
  if (iface === "rest" && effVerb && effVerb !== "GET") cmd.v = effVerb;
  if (hint?.l && hint.l !== cmd.m) cmd.l = hint.l;
  if (hint?.p !== undefined && hint.p !== defaultParamsFor(iface, cmd.m)) cmd.p = hint.p;
  if (hint?.d) cmd.d = hint.d;
  // Emitted, not folded into `defaultParamsFor`: the runtime expander reads
  // the interface and not the spec, so an elided `{}` would come back as the
  // `[]` that Soroban rejects.
  if (cmd.p === undefined && iface === "jsonrpc" && specMatches(OBJECT_PARAM_JSONRPC, specIndex)) {
    cmd.p = "{}";
  }
  Object.assign(cmd, runnability(iface, cmd, hint, api, specIndex));
  if (ip) cmd.ip = ip;
  if (entry.ambiguous) cmd.a = 1;
  return cmd;
}

/** Every collection for (iface, tier), ordered "" first then by path, so the
 *  root path's methods keep their historical position in the emitted list. */
function byInternalPath(collList) {
  return [...collList].sort((a, b) => {
    const pa = a.cd.internal_path ?? "";
    const pb = b.cd.internal_path ?? "";
    if (pa === pb) return 0;
    if (pa === "") return -1;
    if (pb === "") return 1;
    return pa < pb ? -1 : 1;
  });
}


/**
 * Flatten the collections of one (interface, tier) into catalog entries.
 *
 * REST keys on (internal path, name): TON declares `/estimateFee` under both
 * /v2 and /v3 and they are different calls with different bodies. Every other
 * interface keys on the name alone — a jsonrpc method resolves from the root
 * url whichever collection declares it, because the spec loader registers each
 * internal-path api under the empty path too (smart-router
 * `protocol/chainlib/base_chain_parser.go`, `getServiceApis`).
 *
 * `ip` is set when the name is served under exactly ONE internal path, which
 * is the only case where it identifies an upstream. A jsonrpc name repeated
 * across versioned paths (STRK's /rpc/v0_8 … /rpc/v0_10) gets none — no single
 * upstream owns it.
 *
 * `ambiguous` marks REST names the router cannot disambiguate: its REST lookup
 * is keyed by (name, connection type) with no internal path, so one of the two
 * collections wins and the other is unreachable through the router.
 */
function collectEntries(iface, tierColls) {
  const pathsByKey = new Map(); // name\0verb → Set(internal path)
  const entries = new Map();
  for (const c of byInternalPath(tierColls)) {
    const ip = c.cd.internal_path ?? "";
    for (const [n, a] of c.apis) {
      if (!a.enabled) continue;
      const verbKey = `${n}\u0000${a.verb ?? ""}`;
      if (!pathsByKey.has(verbKey)) pathsByKey.set(verbKey, new Set());
      pathsByKey.get(verbKey).add(ip);
      entries.set(iface === "rest" ? `${ip}\u0000${n}` : n, { name: n, api: a, ip });
    }
  }
  return [...entries.values()].map((e) => {
    const paths = pathsByKey.get(`${e.name}\u0000${e.api.verb ?? ""}`) ?? new Set();
    const ambiguous = iface === "rest" && paths.size > 1;
    // A name served from several paths names no single upstream.
    const ip = iface === "rest" || paths.size === 1 ? e.ip : "";
    return ambiguous ? { ...e, ip, ambiguous: true } : { ...e, ip };
  });
}

function buildSpecEntry(index) {
  const colls = expandInheritance(resolveSpec(index));
  const entry = {};
  for (const iface of INTERFACES) {
    // Disabled collections were only kept as inheritance templates — they
    // are never directly servable, so they never reach the catalog.
    const ifaceColls = [...colls.values()].filter(
      (c) => c.cd.api_interface === iface && !c.disabled,
    );
    if (ifaceColls.length === 0) continue;
    const ifaceEntry = {};
    let regularNames = new Set();
    let regularByName = new Map();
    for (const tier of ["regular", "debug", "trace", "blockbook", "solidity"]) {
      const tierColls = ifaceColls.filter(
        (c) => TIER_BY_ADDON[c.cd.add_on ?? ""] === tier,
      );
      // EVERY internal path is emitted, not one. A spec that splits an
      // interface across paths (TON's /v2 + /v3, AVAX's /C/rpc + /P + /X)
      // serves all of them, and keeping one silently dropped the rest — TON
      // lost 22 methods that way the moment its "" path went.
      //
      // The path rides as `ip` metadata; see the "Internal paths" note in the
      // header for why it must not be spliced into the identifier.
      const entries = collectEntries(iface, tierColls);
      if (entries.length === 0) continue;
      const cmds = buildCmds(iface, index, entries);
      if (tier === "regular") {
        regularNames = new Set(entries.map((e) => e.name));
        regularByName = new Map(entries.map((e) => [e.name, e]));
      }
      ifaceEntry[tier] = cmds;
    }
    // Archive: capability flag lives on collection extensions (own or
    // inherited, any add_on / internal_path of this interface).
    const archiveCapable = ifaceColls.some((c) => c.extensions.has("archive"));
    if (archiveCapable && regularNames.size > 0) {
      const cmds = [];
      for (const hint of ARCHIVE_HINTS[iface] ?? []) {
        const m = iface === "rest" && !hint.m.startsWith("/") ? `/${hint.m}` : hint.m;
        if (!regularNames.has(hint.m) && !regularNames.has(m)) continue;
        if (!hintApplies(hint, index)) continue;
        // Same api as the regular tier, so it inherits that entry's internal
        // path — an archive read of a /v2 method is still a /v2 call.
        const regular = regularByName.get(hint.m) ?? regularByName.get(m);
        cmds.push(makeCmd(iface, { name: hint.m, api: null, ip: regular?.ip ?? "" }, hint));
      }
      if (cmds.length > 0) ifaceEntry.archive = cmds;
    }
    if (Object.keys(ifaceEntry).length > 0) entry[iface] = ifaceEntry;
  }
  return entry;
}

/* ── Emit ────────────────────────────────────────────────────────────────── */

const out = {};
const aliasOf = new Map(); // canonical JSON → first index
let aliased = 0;
const tierTotals = { regular: 0, archive: 0, debug: 0, trace: 0, blockbook: 0, solidity: 0 };
let ifaceEntries = 0;
const emptySpecs = [];

for (const index of [...specsByIndex.keys()].sort()) {
  const { spec, file } = specsByIndex.get(index);
  if (spec.enabled === false) {
    skipped.push({ index, file, reason: "spec disabled (abstract base spec)" });
    continue;
  }
  const entry = buildSpecEntry(index);
  if (Object.keys(entry).length === 0) {
    emptySpecs.push(index);
    skipped.push({ index, file, reason: "no enabled methods after resolution" });
    continue;
  }
  const sig = JSON.stringify(entry);
  const canonical = aliasOf.get(sig);
  if (canonical) {
    out[index] = canonical; // alias — identical catalog
    aliased += 1;
    continue;
  }
  aliasOf.set(sig, index);
  out[index] = entry;
  for (const iface of Object.keys(entry)) {
    ifaceEntries += 1;
    for (const tier of TIERS) tierTotals[tier] += entry[iface][tier]?.length ?? 0;
  }
}

const json = JSON.stringify(out);
writeFileSync(OUT_PATH, `${json}\n`);

/* ── Runnable-defaults roll-call ─────────────────────────────────────────── */

/* Which method lists ended up with nothing the drawer can offer as a working
   default. Aliases resolve to their canonical entry, so a chain that aliases a
   covered one is covered too. */
const noRunnable = [];
let readyTotal = 0;
for (const index of Object.keys(out).sort()) {
  let entry = out[index];
  for (let hops = 0; typeof entry === "string" && hops < 4; hops++) entry = out[entry];
  if (typeof entry !== "object") continue;
  for (const iface of Object.keys(entry).sort()) {
    for (const tier of TIERS) {
      const cmds = entry[iface][tier];
      // An empty regular tier is a gap too; an absent add-on tier is not one.
      if (tier !== "regular" && !cmds?.length) continue;
      const ready = (cmds ?? []).filter((c) => c.r).length;
      readyTotal += ready;
      if (ready === 0) noRunnable.push(tier === "regular" ? `${index}/${iface}` : `${index}/${iface}/${tier}`);
    }
  }
}
writeFileSync(NO_RUNNABLE_PATH, `${JSON.stringify(noRunnable, null, 2)}\n`);

/* ── Summary ─────────────────────────────────────────────────────────────── */

const kb = (n) => `${(n / 1024).toFixed(1)} KB`;
console.log(`specs dir        ${SPECS_DIR}`);
console.log(`specs indexed    ${specsByIndex.size}`);
console.log(`specs emitted    ${Object.keys(out).length} (${aliased} aliased to an identical entry)`);
console.log(`iface entries    ${ifaceEntries} (canonical, aliases excluded)`);
console.log(`methods by tier  regular=${tierTotals.regular} archive=${tierTotals.archive} debug=${tierTotals.debug} trace=${tierTotals.trace} blockbook=${tierTotals.blockbook} solidity=${tierTotals.solidity}`);
console.log(`runnable         ${readyTotal} commands can be sent as-is`);
console.log(`output           ${OUT_PATH} (${kb(Buffer.byteLength(json))})`);
console.log(`no runnable      ${noRunnable.length} method lists → ${NO_RUNNABLE_PATH}`);
for (const pair of noRunnable) console.log(`  - ${pair}: no command runs without caller input`);
if (skipped.length > 0) {
  console.log(`skipped          ${skipped.length}`);
  for (const s of skipped) console.log(`  - ${s.index ?? s.file}: ${s.reason}`);
}
