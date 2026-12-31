import { beforeAll, describe, expect, it } from "vitest";
import noRunnable from "../../../../scripts/data/no-runnable-defaults.generated.json";
import generated from "../chain-methods.generated.json";
import {
  catalogReady,
  defaultCommand,
  groupByInternalPath,
  headCommands,
  httpVariantOf,
  HEAD_LIMIT,
  wsVariantOf,
  FAMILY_METHODS,
  familyForSpec,
  getInterfaceConfig,
  ifaceCanFire,
  isCatalogInterface,
  listMethods,
  storageKey,
  TIER_ORDER,
} from "../chain-methods";

// The full spec-index catalog is dynamically imported — make sure it's in
// place before any getInterfaceConfig assertion runs.
beforeAll(() => catalogReady);

describe("runnable defaults", () => {
  const head = (spec: string, iface: "jsonrpc" | "rest" | "tendermintrpc", addons: string[] = []) => {
    const cfg = getInterfaceConfig(spec, iface, addons);
    return headCommands(cfg?.regular ?? []);
  };

  it("opens on commands that can be sent as-is, and only those", () => {
    for (const [spec, iface] of [
      ["ETH1", "jsonrpc"],
      ["SOLANA", "jsonrpc"],
      ["BTC", "jsonrpc"],
      ["COSMOSHUB", "rest"],
      ["COSMOSHUB", "tendermintrpc"],
      ["APT1", "rest"],
      ["NEAR", "jsonrpc"],
      ["STRK", "jsonrpc"],
      ["XRP", "jsonrpc"],
      ["XLM", "jsonrpc"],
      ["XLM", "rest"],
      ["TON", "rest"],
      ["VECHAIN", "rest"],
      ["POLYMESH", "rest"],
      ["TEZOS", "rest"],
      ["STACKS", "rest"],
      ["ARWEAVE", "rest"],
      ["MULTIVERSX", "rest"],
      ["ALGORAND", "rest"],
    ] as const) {
      const commands = head(spec, iface);
      expect(commands.length, `${spec}/${iface} has no runnable default`).toBeGreaterThan(0);
      for (const cmd of commands) {
        expect(cmd.ready, `${spec}/${iface} ${cmd.method}`).toBe(true);
        expect(cmd.needsInput, `${spec}/${iface} ${cmd.method}`).toBeUndefined();
        // Nothing in the head may carry a slot the caller has to fill in.
        // The slot class is "anything but a quote": `{asset-id}`,
        // `{packet_id.channel_id}` and `{denom=**}` are placeholders too, and
        // 123 commands rode into the head while the class was `{a-z_ }`.
        expect(cmd.params, `${spec}/${iface} ${cmd.method}`).not.toMatch(/\.\.\.|<[^>]{2,}>|\{[^}"]+\}/);
      }
    }
  });

  it("caps the head so it stays a short list", () => {
    // A Cosmos LCD serves ~100 runnable paths; the dropdown opens on a dozen.
    const commands = head("COSMOSHUB", "rest");
    expect(commands.length).toBe(HEAD_LIMIT);
  });

  it("marks the ones that demonstrably need input", () => {
    const cfg = getInterfaceConfig("ETH1", "jsonrpc", ["debug"]);
    const byName = (name: string) => cfg?.debug?.find((c) => c.method === name);
    // A placeholder in the curated params is proof.
    expect(byName("debug_traceTransaction")?.needsInput).toBe(true);
    expect(byName("debug_traceTransaction")?.ready).toBeUndefined();
    // Concrete params on the same tier are not.
    expect(byName("debug_traceBlockByNumber")?.ready).toBe(true);
  });

  it("says nothing about a method the catalog can't classify", () => {
    const cfg = getInterfaceConfig("ETH1", "jsonrpc", []);
    const unhinted = cfg?.regular.find((c) => c.method === "eth_accounts");
    expect(unhinted).toBeDefined();
    expect(unhinted?.ready).toBeUndefined();
    expect(unhinted?.needsInput).toBeUndefined();
  });

  it("sends CometBFT an empty object, which is its no-arguments call", () => {
    // `params: []` is rejected by any method with optional arguments:
    // "expected 1 parameters ([height]), got 0". Subscriptions are excluded
    // the way the drawer excludes them on a plain-HTTP transport — they carry
    // a real query object, not an empty call.
    const cfg = getInterfaceConfig("COSMOSHUB", "tendermintrpc", []);
    const overHttp = (cfg?.regular ?? []).filter((c) => !/(un)?subscribe$/i.test(c.method));
    for (const cmd of headCommands(overHttp)) {
      expect(cmd.params, cmd.method).toBe("{}");
    }
  });

  it("leaves write endpoints out of the head", () => {
    const cfg = getInterfaceConfig("APT1", "rest", []);
    const submission = cfg?.regular.find((c) => c.label.includes("encode_submission"));
    expect(submission).toBeDefined();
    // Aptos declares it under a GET collection but answers 405 — a write
    // endpoint never runs without a payload.
    expect(submission?.ready).toBeUndefined();
  });

  it("sends Soroban an empty object — it rejects an array on every method", () => {
    // stellar-rpc unmarshals params straight into a typed request struct, so
    // `[]` answers `-32602 cannot unmarshal array into Go value of type
    // protocol.GetHealthRequest` even for the methods that take nothing.
    // Every XLM jsonrpc command carries an object, curated or not.
    const cfg = getInterfaceConfig("XLM", "jsonrpc", []);
    expect(cfg?.regular.length).toBeGreaterThan(0);
    for (const cmd of cfg!.regular) {
      expect(cmd.params, `XLM/jsonrpc ${cmd.method}`).not.toMatch(/^\s*\[/);
    }
    expect(cfg?.regular.find((c) => c.method === "getHealth")?.params).toBe("{}");
    // The testnet aliases the mainnet entry, so it inherits the fix.
    expect(getInterfaceConfig("XLMT", "jsonrpc", [])).toBe(cfg);
  });

  it("keeps Solana's getHealth hint off Stellar", () => {
    // One unscoped hint reached both chains and handed Stellar Solana's `[]`
    // — on the very method the drawer opens on.
    expect(getInterfaceConfig("SOLANA", "jsonrpc", [])?.regular
      .find((c) => c.method === "getHealth")?.params).toBe("[]");
  });

  it("does not call a query-string REST path complete just because it is a GET", () => {
    // toncenter takes its arguments in the query string, so every path looks
    // structurally complete and 25 of TON's 41 "ready" commands answered 422.
    const cfg = getInterfaceConfig("TON", "rest", []);
    // For REST the catalog's `method` is the HTTP verb — the path is `label`.
    const byName = (name: string) => cfg?.regular.find((c) => c.label === name);
    expect(byName("/getAddressBalance")?.needsInput).toBe(true);
    expect(byName("/getAddressBalance")?.ready).toBeUndefined();
    expect(byName("/getBlockHeader")?.needsInput).toBe(true);
    // The ones that DO answer bare keep their place.
    expect(byName("/getMasterchainInfo")?.ready).toBe(true);
    expect(byName("/getConsensusBlock")?.ready).toBe(true);
  });

  it("claims nothing for Moralis, whose arguments are all query parameters", () => {
    // `/dateToBlock` was the "ready" default, and it takes `chain` and `date`
    // as required query parameters. Without an API key no hint can be fired,
    // so the surface is a written-down gap instead.
    const cfg = getInterfaceConfig("MORALIS", "rest", [])!;
    expect(headCommands(cfg.regular)).toEqual([]);
    expect(cfg.regular.find((c) => c.label === "/dateToBlock")?.ready).toBeUndefined();
  });

  it("sends Polymesh's Sidecar routes with the query and the arguments they need", () => {
    // `/blocks` and `/accounts/compare` look complete, but Sidecar answers 400
    // without `?range=` / `?addresses=`. Both were "ready" and both failed.
    const cfg = getInterfaceConfig("POLYMESH", "rest", []);
    const byName = (name: string) => cfg?.regular.find((c) => c.label === name);
    expect(byName("/blocks")?.params).toBe("/blocks?range=1-2");
    expect(byName("/accounts/compare")?.params).toMatch(/^\/accounts\/compare\?addresses=\w+,\w+$/);
    // Every GET with a path template ships a filled-in example.
    for (const cmd of cfg!.regular.filter((c) => c.method === "GET" && /\{/.test(c.label))) {
      expect(cmd.params, cmd.label).not.toMatch(/\{[^}"]+\}/);
    }
    // A metadata version is `v14`; a bare `14` answers 500.
    expect(byName("/runtime/metadata/{metadataVersion}")?.params).toMatch(/\/v\d+$/);
    // Block traces need an unsafe RPC the node refuses: no ready mark, no "needs params".
    const traces = byName("/experimental/blocks/{blockId}/traces");
    expect(traces?.ready).toBeUndefined();
    expect(traces?.needsInput).toBeUndefined();
    expect(traces?.desc).toMatch(/unsafe/);
    // The account examples are a mainnet stash, so the testnet keeps its placeholders.
    const testnet = getInterfaceConfig("POLYMESHT", "rest", []);
    const stakingInfo = testnet?.regular.find((c) => c.label === "/accounts/{accountId}/staking-info");
    expect(stakingInfo?.needsInput).toBe(true);
    expect(testnet?.regular.find((c) => c.label === "/blocks")?.params).toBe("/blocks?range=1-2");
  });

  it("keeps endpoints that were checked and still cannot be sent out of the head", () => {
    const vechain = getInterfaceConfig("VECHAIN", "rest", []);
    // A WebSocket upgrade — a plain GET answers 400.
    const subscription = vechain?.regular.find((c) => c.label === "/subscriptions/block");
    expect(subscription?.ready).toBeUndefined();
    expect(subscription?.needsInput).toBeUndefined();
    expect(subscription?.desc).toMatch(/WebSocket/);

    // A chunked stream that never closes — Send would spin forever.
    const tezos = getInterfaceConfig("TEZOS", "rest", []);
    expect(tezos?.regular.find((c) => c.label === "/monitor/applied_blocks")?.ready).toBeUndefined();
    // The two monitor routes that DO return stay runnable.
    expect(tezos?.regular.find((c) => c.label === "/monitor/bootstrapped")?.ready).toBe(true);
  });

  it("classifies the static fallback catalog the same way", () => {
    const evm = FAMILY_METHODS.evm.jsonrpc!;
    expect(evm.regular.find((c) => c.method === "eth_blockNumber")?.ready).toBe(true);
    expect(evm.regular.find((c) => c.method === "eth_getTransactionByHash")?.needsInput).toBe(true);
  });

  it("sends Starknet a block id as the bare tag", () => {
    // Juno and Pathfinder both answer `[{"block_id":"latest"}]` with "Invalid
    // block id" — two "ready" commands failed on every node.
    const cfg = getInterfaceConfig("STRK", "jsonrpc", ["trace"])!;
    for (const cmd of [...cfg.regular, ...cfg.trace!]) {
      expect(cmd.params, cmd.method).not.toContain('{"block_id"');
    }
    expect(cfg.regular.find((c) => c.method === "starknet_getBlockWithTxs")?.params).toBe('["latest"]');
    expect(FAMILY_METHODS.starknet.jsonrpc!.regular
      .find((c) => c.method === "starknet_getBlockWithTxs")?.params).toBe('["latest"]');
    // The Trace tier gets a command that runs as-is.
    expect(cfg.trace!.find((c) => c.method === "starknet_traceBlockTransactions")?.ready).toBe(true);
  });
});

describe("defaultCommand", () => {
  it("opens a tier on its first command that runs as-is", () => {
    // The EVM debug tier leads with debug_traceTransaction, which wants a hash.
    const eth = getInterfaceConfig("ETH1", "jsonrpc", ["archive", "debug", "trace"])!;
    expect(eth.debug![0]?.method).toBe("debug_traceTransaction");
    expect(defaultCommand(eth.debug!)?.method).toBe("debug_traceCall");
    expect(defaultCommand(eth.trace!)?.method).toBe("trace_call");
    expect(defaultCommand(getInterfaceConfig("STRK", "jsonrpc", ["trace"])!.trace!)?.method)
      .toBe("starknet_traceBlockTransactions");
  });

  it("opens on one call's answer, not a whole block or store", () => {
    // A block's trace is 2.3 MB on Ethereum and the beacon fork-choice dump
    // 45 MB: past the direct leg's body cap, and a stall in the browser.
    const eth = getInterfaceConfig("ETH1", "jsonrpc", ["debug", "trace"])!;
    for (const tier of [eth.debug!, eth.trace!]) {
      expect(defaultCommand(tier)?.params).not.toMatch(/^\["latest"/);
    }
    const beacon = getInterfaceConfig("ETHBEACON", "rest", ["debug"])!.debug!;
    expect(defaultCommand(beacon)?.label).toBe("/eth/v2/debug/beacon/heads");
    expect(beacon.find((c) => c.label === "/eth/v1/debug/fork_choice")?.desc).toMatch(/MB/);
  });

  it("keeps a tier's first command when it already runs", () => {
    const eth = getInterfaceConfig("ETH1", "jsonrpc", ["archive"])!;
    expect(defaultCommand(eth.regular)).toBe(eth.regular[0]);
    expect(defaultCommand(eth.archive!)).toBe(eth.archive![0]);
  });

  it("falls back to the tier's first command when nothing in it is ready", () => {
    const needs = { method: "a", label: "a", params: '["0x..."]', needsInput: true };
    const unverified = { method: "b", label: "b", params: "[]" };
    const ready = { method: "c", label: "c", params: "[]", ready: true };
    expect(defaultCommand([needs, unverified, ready])).toBe(ready);
    expect(defaultCommand([needs, unverified])).toBe(needs);
    expect(defaultCommand([])).toBeNull();
  });

  it("opens every tier on a runnable command, but the roll-call's gaps", () => {
    // Every chain, interface and add-on in the catalog, filtered the way the
    // drawer filters a plain-HTTP transport. A tier with nothing runnable has
    // to be written down in the roll-call the drift check diffs.
    const gaps = new Set<string>(noRunnable);
    const notRunnable: string[] = [];
    for (const [spec, entry] of Object.entries(generated as Record<string, unknown>)) {
      if (typeof entry === "string") continue;
      for (const iface of Object.keys(entry as object)) {
        const cfg = getInterfaceConfig(spec, iface, ["archive", "debug", "trace"]);
        for (const tier of TIER_ORDER) {
          const list = cfg?.[tier]?.filter((c) => !/(un)?subscribe$/i.test(c.method));
          if (!list?.length) continue;
          const id = tier === "regular" ? `${spec}/${iface}` : `${spec}/${iface}/${tier}`;
          if (!defaultCommand(list)?.ready && !gaps.has(id)) notRunnable.push(id);
        }
      }
    }
    expect(notRunnable).toEqual([]);
  });
});

describe("transport twins", () => {
  it("pairs the ws-capable interfaces both ways", () => {
    expect(wsVariantOf("jsonrpc")).toBe("jsonrpc-ws");
    expect(wsVariantOf("jsonrpc-ws")).toBe("jsonrpc-ws");
    expect(wsVariantOf("tendermintrpc")).toBe("tendermintrpc-ws");
    expect(httpVariantOf("jsonrpc-ws")).toBe("jsonrpc");
    expect(httpVariantOf("tendermintrpc-ws")).toBe("tendermintrpc");
    expect(httpVariantOf("rest")).toBe("rest");
  });

  it("has no ws form for REST, gRPC or GraphQL", () => {
    expect(wsVariantOf("graphql")).toBeNull();
    expect(httpVariantOf("graphql")).toBe("graphql");
    expect(wsVariantOf("rest")).toBeNull();
    expect(wsVariantOf("grpc")).toBeNull();
    expect(wsVariantOf("grpc-web")).toBeNull();
  });

  it("both transports read the same catalog", () => {
    // The drawer keeps one cfg across a transport switch — it must be the
    // same object, or the toggle would silently change the method list.
    expect(getInterfaceConfig("ETH1", "jsonrpc-ws", [])).toBe(
      getInterfaceConfig("ETH1", "jsonrpc", []),
    );
    expect(storageKey("jsonrpc-ws")).toBe(storageKey("jsonrpc"));
  });

  it("offers subscriptions in the catalog for the ws transport to expose", () => {
    const cfg = getInterfaceConfig("ETH1", "jsonrpc-ws", []);
    const subs = listMethods(cfg!).filter((m) => /^eth_(un)?subscribe$/.test(m.command.method));
    expect(subs.length).toBe(2);
  });
});

describe("gRPC surfaces with no method catalog", () => {
  it("returns an EMPTY config, never null — the console still opens", () => {
    // APT1 is a known spec whose proposal declares rest only. A deployment can
    // still publish a GRPCRoute for it.
    const cfg = getInterfaceConfig("APT1", "grpc", []);
    expect(cfg).not.toBeNull();
    expect(cfg?.regular).toEqual([]);
    expect(listMethods(cfg!)).toEqual([]);
  });

  it("does not borrow another chain's gRPC methods", () => {
    const cosmos = getInterfaceConfig("COSMOSHUB", "grpc", []);
    expect((cosmos?.regular.length ?? 0) > 0).toBe(true);
    expect(getInterfaceConfig("APT1", "grpc", [])?.regular).toEqual([]);
  });

  it("still hides the console for a non-gRPC interface with no catalog", () => {
    // LTC is bitcoin-family and JSON-RPC only — no REST in its spec, and the
    // bitcoin fallback curates none. Nothing honest to render.
    expect(getInterfaceConfig("LTC", "rest", [])).toBeNull();
  });

  it("serves a REST console only to the bitcoin-family chains whose spec has one", () => {
    // BTC and BCH gained a Rosetta REST collection upstream; the rest of the
    // family did not. The per-spec generated catalog is what keeps them
    // apart — a family-wide bitcoin REST fallback would offer Bitcoin's
    // Rosetta paths to chains that answer none of them.
    for (const spec of ["BTC", "BCH"]) {
      const cfg = getInterfaceConfig(spec, "rest", []);
      expect(cfg, `${spec} should serve REST`).not.toBeNull();
      expect(cfg!.regular.map((c) => c.params)).toContain("/sync/block_number");
    }
    for (const spec of ["LTC", "DOGE", "DASH", "ZCASH"]) {
      expect(getInterfaceConfig(spec, "rest", []), `${spec} has no REST surface`).toBeNull();
    }
  });
});

describe("FAMILY_METHODS catalog", () => {
  it("each family has a non-empty regular list for at least one interface", () => {
    for (const [family, interfaces] of Object.entries(FAMILY_METHODS)) {
      const ifaces = Object.values(interfaces).filter(Boolean);
      expect(ifaces.length).toBeGreaterThan(0);
      const someRegular = ifaces.some((i) => (i?.regular?.length ?? 0) > 0);
      expect(someRegular, `${family} has no regular methods`).toBe(true);
    }
  });

  it("every params string is a valid JSON document or a /path (REST)", () => {
    for (const interfaces of Object.values(FAMILY_METHODS)) {
      for (const [key, cfg] of Object.entries(interfaces)) {
        if (!cfg) continue;
        for (const tier of TIER_ORDER) {
          for (const cmd of cfg[tier] ?? []) {
            if (key === "rest") {
              expect(cmd.params.startsWith("/"), `${cmd.label} path`).toBe(true);
            } else {
              expect(() => JSON.parse(cmd.params), `${cmd.method} params`).not.toThrow();
            }
          }
        }
      }
    }
  });
});

describe("familyForSpec", () => {
  it("maps each spec index onto a catalog family via the generated chain map", () => {
    expect(familyForSpec("ETH1")).toBe("evm");
    expect(familyForSpec("BASE")).toBe("evm");
    expect(familyForSpec("ARBITRUM")).toBe("evm"); // evm-arbitrum collapses to evm
    expect(familyForSpec("OPTM")).toBe("evm");
    expect(familyForSpec("POLYGON")).toBe("evm");
    expect(familyForSpec("BSC")).toBe("evm");
    expect(familyForSpec("HYPERLIQUID")).toBe("evm");
    expect(familyForSpec("SOLANA")).toBe("solana");
    expect(familyForSpec("NEAR")).toBe("near");
    expect(familyForSpec("STRK")).toBe("starknet");
    expect(familyForSpec("COSMOSHUB")).toBe("cosmos");
    expect(familyForSpec("LAVA")).toBe("cosmos");
    expect(familyForSpec("OSMOSIS")).toBe("cosmos");
    expect(familyForSpec("AXELAR")).toBe("cosmos");
    expect(familyForSpec("BTC")).toBe("bitcoin");
  });

  it("returns null for map families the static catalog doesn't curate", () => {
    // The chain map assigns 31 chain-type families; FAMILY_METHODS curates
    // method sets for 6. The rest resolve to null *on purpose* — serving a
    // near-miss family here would offer methods the chain cannot answer.
    // Regression: these all used to derive as `evm`, so the drawer offered
    // eth_* for Monero and Stacks whenever the generated chunk hadn't landed.
    // ICP is the same case, caught when Internet Computer landed: a Rosetta
    // node serves `/block` and `/mempool` and nothing that names an ecosystem,
    // so it fell through every marker to the map's `evm` tail.
    for (const spec of ["MONERO", "STACKS", "ALGORAND", "ARWEAVE", "MINA", "ALEO", "MULTIVERSX", "ENJIN", "POLYMESH", "CONCORDIUM", "EOS", "VECHAIN", "ION", "ICP"]) {
      expect(familyForSpec(spec), `${spec} should not borrow a catalog family`).toBeNull();
    }
  });

  it("defaults an unknown index to evm (the map's fallback family)", () => {
    // The generated per-spec catalog is tried before this fallback ever
    // fires, so a coarse default is safe here.
    expect(familyForSpec("TOTALLY_UNKNOWN")).toBe("evm");
    expect(familyForSpec("")).toBe("evm");
  });
});

describe("isCatalogInterface", () => {
  it("admits every transport the drawer recognises", () => {
    expect(isCatalogInterface("jsonrpc")).toBe(true);
    expect(isCatalogInterface("jsonrpc-ws")).toBe(true);
    expect(isCatalogInterface("rest")).toBe(true);
    expect(isCatalogInterface("tendermintrpc")).toBe(true);
    expect(isCatalogInterface("tendermintrpc-ws")).toBe(true);
    expect(isCatalogInterface("grpc")).toBe(true);
    expect(isCatalogInterface("grpc-web")).toBe(true);
    expect(isCatalogInterface("graphql")).toBe(true);
  });

  it("rejects raw config ids that aren't drawer transports", () => {
    expect(isCatalogInterface("websocket")).toBe(false);
    expect(isCatalogInterface("")).toBe(false);
  });
});

describe("storageKey", () => {
  it("collapses WS variants to their HTTP counterpart", () => {
    expect(storageKey("jsonrpc-ws")).toBe("jsonrpc");
    expect(storageKey("tendermintrpc-ws")).toBe("tendermintrpc");
  });
  it("collapses grpc-web to grpc", () => {
    expect(storageKey("grpc-web")).toBe("grpc");
  });
  it("is identity for HTTP catalog keys", () => {
    expect(storageKey("jsonrpc")).toBe("jsonrpc");
    expect(storageKey("rest")).toBe("rest");
    expect(storageKey("tendermintrpc")).toBe("tendermintrpc");
    expect(storageKey("grpc")).toBe("grpc");
    expect(storageKey("graphql")).toBe("graphql");
  });
});

describe("ifaceCanFire", () => {
  it("returns true for HTTP and WS transports", () => {
    expect(ifaceCanFire("jsonrpc")).toBe(true);
    expect(ifaceCanFire("jsonrpc-ws")).toBe(true);
    expect(ifaceCanFire("rest")).toBe(true);
    expect(ifaceCanFire("tendermintrpc")).toBe(true);
    expect(ifaceCanFire("tendermintrpc-ws")).toBe(true);
    expect(ifaceCanFire("graphql")).toBe(true);
  });
  it("returns false for gRPC variants the browser can't dial", () => {
    expect(ifaceCanFire("grpc")).toBe(false);
    expect(ifaceCanFire("grpc-web")).toBe(false);
  });
});

describe("getInterfaceConfig", () => {
  it.each([
    { spec: "ETH1", iface: "jsonrpc" },
    { spec: "ETH1", iface: "jsonrpc-ws" },
    { spec: "BASE", iface: "jsonrpc" },
    { spec: "SOLANA", iface: "jsonrpc" },
    { spec: "NEAR", iface: "jsonrpc" },
    { spec: "STRK", iface: "jsonrpc" },
    { spec: "BTC", iface: "jsonrpc" },
    { spec: "LAVA", iface: "tendermintrpc" },
    { spec: "LAVA", iface: "tendermintrpc-ws" },
    { spec: "COSMOSHUB", iface: "rest" },
  ])("returns a non-null config for $spec / $iface", ({ spec, iface }) => {
    const cfg = getInterfaceConfig(spec, iface, []);
    expect(cfg).not.toBeNull();
    expect(cfg?.regular.length).toBeGreaterThan(0);
  });

  it("returns null for interfaces with no catalog", () => {
    // Raw config ids that aren't drawer transports never resolve.
    expect(getInterfaceConfig("ETH1", "websocket", [])).toBeNull();
    // A known spec with no such interface anywhere: ETH1 declares jsonrpc
    // only, and the evm fallback family has no rest either.
    expect(getInterfaceConfig("ETH1", "rest", [])).toBeNull();
  });

  it("serves grpc for cosmos-family specs from the generated catalog", () => {
    // Pre-generator the cosmos family had no grpc catalog; the lava-specs
    // grpc collections now provide one.
    const cfg = getInterfaceConfig("LAVA", "grpc", []);
    expect(cfg?.regular.length).toBeGreaterThan(0);
    expect(cfg?.regular[0]?.method).toContain("/");
  });

  it("falls back per-interface for unknown specs (jsonrpc→evm, rest/tendermintrpc→cosmos)", () => {
    // "NOPE" is in no spec file and matches no family prefix.
    const jsonrpc = getInterfaceConfig("NOPE", "jsonrpc", []);
    expect(jsonrpc?.regular[0]?.method).toBe("eth_blockNumber");
    const rest = getInterfaceConfig("NOPE", "rest", []);
    expect(rest?.regular[0]?.params).toBe("/cosmos/base/tendermint/v1beta1/blocks/latest");
    const tm = getInterfaceConfig("NOPE", "tendermintrpc", []);
    expect(tm?.regular[0]?.method).toBe("abci_info");
  });

  it("does NOT invent a catalog for an interface a KNOWN spec doesn't serve", () => {
    // FVM (Filecoin) is in the chain map as jsonrpc-only. A router wouldn't
    // expose it over rest/tendermintrpc, so those return null rather than a
    // bogus cosmos catalog (the per-interface fallback is for UNKNOWN specs).
    expect(getInterfaceConfig("FVM", "rest", [])).toBeNull();
    expect(getInterfaceConfig("FVM", "tendermintrpc", [])).toBeNull();
  });

  it("WS variants reuse the catalog of their HTTP counterpart", () => {
    const http = getInterfaceConfig("ETH1", "jsonrpc", ["archive"]);
    const ws = getInterfaceConfig("ETH1", "jsonrpc-ws", ["archive"]);
    expect(ws).not.toBeNull();
    expect(ws).toBe(http);
  });

  it("offers the archive tier only when the config marks the archive addon", () => {
    const without = getInterfaceConfig("ETH1", "jsonrpc", []);
    expect(without?.archive).toBeNull();
    const withArchive = getInterfaceConfig("ETH1", "jsonrpc", ["archive"]);
    expect(withArchive?.archive?.length).toBeGreaterThan(0);
    // Regular methods are identical either way.
    expect(without?.regular).toEqual(withArchive?.regular);
  });

  it("keeps archive-stripped configs identity-stable across calls", () => {
    const a = getInterfaceConfig("ETH1", "jsonrpc", []);
    const b = getInterfaceConfig("ETH1", "jsonrpc", []);
    expect(a).toBe(b);
  });

  it("families with no archive list stay archive-null even with the addon", () => {
    const cfg = getInterfaceConfig("SOLANA", "jsonrpc", ["archive"]);
    expect(cfg?.archive).toBeNull();
  });
});

describe("listMethods", () => {
  it("flattens tiers in TIER_ORDER and exposes (tier, index, command)", () => {
    const cfg = getInterfaceConfig("ETH1", "jsonrpc", ["archive"]);
    expect(cfg).not.toBeNull();
    if (!cfg) return;
    const methods = listMethods(cfg);
    const tiers = [...new Set(methods.map((m) => m.tier))];
    // Tiers preserve TIER_ORDER (regular first, etc.).
    const expected = TIER_ORDER.filter((t) => (cfg[t]?.length ?? 0) > 0);
    expect(tiers).toEqual(expected);
    // First entry is regular index 0.
    expect(methods[0]?.tier).toBe("regular");
    expect(methods[0]?.index).toBe(0);
  });

  it("skips nulled tiers — a deployment with no add-ons is regular only", () => {
    const cfg = getInterfaceConfig("ETH1", "jsonrpc", []);
    expect(cfg).not.toBeNull();
    if (!cfg) return;
    const tiers = [...new Set(listMethods(cfg).map((m) => m.tier))];
    expect(tiers).toEqual(["regular"]);
  });

  it("offers exactly the add-on tiers the mounted config declares", () => {
    const tiersFor = (addons: string[]) => {
      const cfg = getInterfaceConfig("ETH1", "jsonrpc", addons);
      return [...new Set(listMethods(cfg!).map((m) => m.tier))];
    };
    // The spec knows debug_* and trace_* exist; a router with no such upstream
    // answers every one of them "No Providers For Addon", so they aren't shown.
    expect(tiersFor(["debug"])).toEqual(["regular", "debug"]);
    expect(tiersFor(["archive", "trace"])).toEqual(["regular", "archive", "trace"]);
    expect(tiersFor(["archive", "debug", "trace"])).toEqual([
      "regular",
      "archive",
      "debug",
      "trace",
    ]);
    // Case-insensitive, and unknown add-ons are ignored rather than throwing.
    expect(tiersFor(["ARCHIVE", "bundler"])).toEqual(["regular", "archive"]);
  });

  it("returns an identity-stable config per add-on set (React memo keys)", () => {
    expect(getInterfaceConfig("ETH1", "jsonrpc", [])).toBe(
      getInterfaceConfig("ETH1", "jsonrpc", []),
    );
    expect(getInterfaceConfig("ETH1", "jsonrpc", ["debug"])).toBe(
      getInterfaceConfig("ETH1", "jsonrpc", ["debug"]),
    );
    expect(getInterfaceConfig("ETH1", "jsonrpc", [])).not.toBe(
      getInterfaceConfig("ETH1", "jsonrpc", ["debug"]),
    );
  });
});

describe("generated lava-specs catalog", () => {
  it("ETH1 jsonrpc regular includes eth_blockNumber with empty params", () => {
    const cfg = getInterfaceConfig("ETH1", "jsonrpc", []);
    const blockNumber = cfg?.regular.find((c) => c.method === "eth_blockNumber");
    expect(blockNumber).toBeDefined();
    expect(blockNumber?.params).toBe("[]");
    // Full spec coverage — way beyond the 11-method curated fallback list.
    expect(cfg?.regular.length).toBeGreaterThan(20);
  });

  it("ETH1 exposes debug and trace tiers from the spec's add_on collections", () => {
    const cfg = getInterfaceConfig("ETH1", "jsonrpc", ["debug", "trace"]);
    expect(cfg?.debug?.length).toBeGreaterThan(0);
    expect(cfg?.debug?.some((c) => c.method === "debug_traceTransaction")).toBe(true);
    expect(cfg?.trace?.length).toBeGreaterThan(0);
    expect(cfg?.trace?.some((c) => c.method === "trace_block")).toBe(true);
  });

  it("offers the Blockbook tier only where an upstream declares the blockbook add-on", () => {
    const tiersFor = (spec: string, addons: string[]) => {
      const cfg = getInterfaceConfig(spec, "jsonrpc", addons);
      return [...new Set(listMethods(cfg!).map((m) => m.tier))];
    };
    // bb_* sit in BTC's `blockbook` add-on collection. A router with no node
    // url declaring that add-on answers every one of them "No Providers For
    // Addon", so the tier is not offered.
    expect(tiersFor("BTC", [])).not.toContain("blockbook");
    expect(tiersFor("BTC", ["blockbook"])).toContain("blockbook");
    // Inherited by every spec that imports BTC, directly (Litecoin) or through
    // another import (Pepecoin imports DOGE). Case-insensitive, like the rest.
    expect(tiersFor("LTC", ["Blockbook"])).toContain("blockbook");
    expect(tiersFor("PEP", ["blockbook"])).toContain("blockbook");
    // A spec with no such collection offers nothing, whatever the config says.
    expect(tiersFor("ETH1", ["blockbook"])).not.toContain("blockbook");
  });

  it("opens the Blockbook tier on the call the spec's add-on verification makes", () => {
    const bb = getInterfaceConfig("BTC", "jsonrpc", ["blockbook"])!.blockbook!;
    expect(bb).toHaveLength(15);
    // `bb_getBlockHash ["0"]` is what every node passes to be admitted to the
    // add-on, so it is the one command that runs as-is on any router serving it.
    const first = defaultCommand(bb);
    expect(first?.method).toBe("bb_getBlockHash");
    expect(first?.params).toBe('["0"]');
    expect(first?.ready).toBe(true);
    // Every other bb_* method takes an argument no static value fits.
    expect(bb.filter((c) => c.ready).map((c) => c.method)).toEqual(["bb_getBlockHash"]);
    expect(bb.filter((c) => c.needsInput)).toHaveLength(14);
  });

  it("offers the Solidity tier only where an upstream declares the solidity add-on", () => {
    const tiersFor = (spec: string, addons: string[]) => {
      const cfg = getInterfaceConfig(spec, "rest", addons);
      return [...new Set(listMethods(cfg!).map((m) => m.tier))];
    };
    // /walletsolidity/* sit in TRX's `solidity` add-on collections. A router
    // with no node url declaring that add-on answers every one of them "No
    // Providers For Addon", so the tier is not offered.
    expect(tiersFor("TRX", [])).not.toContain("solidity");
    expect(tiersFor("TRX", ["solidity"])).toContain("solidity");
    // Inherited by the testnets that import TRX. Case-insensitive.
    expect(tiersFor("TRXN", ["Solidity"])).toContain("solidity");
    expect(tiersFor("TRXT", ["solidity"])).toContain("solidity");
    // A spec with no such collection offers nothing, whatever the config says.
    expect(tiersFor("COSMOSHUB", ["solidity"])).not.toContain("solidity");
  });

  it("keeps /walletsolidity/* in the Solidity tier and opens it on the latest confirmed block", () => {
    // A REST command carries its path in `params` and its verb in `method`.
    const cfg = getInterfaceConfig("TRX", "rest", ["solidity"])!;
    const sol = cfg.solidity!;
    expect(sol.length).toBeGreaterThan(30);
    expect(sol.every((c) => c.params.startsWith("/walletsolidity/"))).toBe(true);
    // The regular tier holds the /wallet api and none of the solidity one.
    expect(cfg.regular.some((c) => c.params.startsWith("/walletsolidity/"))).toBe(false);
    // Declared as GET and as POST, the method is one command.
    expect(sol.filter((c) => c.params === "/walletsolidity/getnowblock")).toHaveLength(1);
    const first = defaultCommand(sol);
    expect(first?.params).toBe("/walletsolidity/getnowblock");
    expect(first?.method).toBe("POST");
    expect(first?.ready).toBe(true);
  });

  it("sends Tron's no-argument reads as GET, ready, on both tiers", () => {
    // The spec declares each of them as GET and as POST; a bodiless POST is
    // not a whole request, the GET is.
    const cfg = getInterfaceConfig("TRX", "rest", ["solidity"])!;
    const ready = (tier: typeof cfg.regular) =>
      tier.filter((c) => c.ready).map((c) => `${c.method} ${c.params}`);
    expect(ready(cfg.regular)).toHaveLength(18);
    expect(ready(cfg.regular)).toContain("GET /wallet/getchainparameters");
    expect(ready(cfg.regular)).toContain("GET /wallet/getmemofee");
    expect(ready(cfg.regular)).toContain("GET /wallet/getpaginatednowwitnesslist?offset=0&limit=10");
    expect(ready(cfg.solidity!)).toHaveLength(10);
    expect(ready(cfg.solidity!)).toContain("GET /walletsolidity/getburntrx");
    expect(ready(cfg.solidity!)).toContain("GET /walletsolidity/listexchanges");
    // Public nodes answer /wallet/totaltransaction with an empty object, so it
    // is listed and not offered as ready.
    const total = cfg.regular.filter((c) => c.params === "/wallet/totaltransaction");
    expect(total).toHaveLength(1);
    expect(total[0]?.ready).not.toBe(true);
    // The paginated reads answer an error without ?offset and ?limit.
    expect(cfg.regular.some((c) => c.ready && c.params === "/wallet/getpaginatedassetissuelist")).toBe(false);
  });

  it("ETH1 archive tier is synthesised from the archive extension when offered", () => {
    const cfg = getInterfaceConfig("ETH1", "jsonrpc", ["archive"]);
    expect(cfg?.archive?.length).toBeGreaterThan(0);
    expect(cfg?.archive?.[0]?.method).toBe("eth_getBalance");
  });

  it("serves real methods for chains whose family has no curated fallback", () => {
    // These have no FAMILY_METHODS entry, so the generated catalog is the only
    // source — if it ever stopped covering them the drawer would vanish.
    const monero = getInterfaceConfig("MONERO", "jsonrpc", []);
    expect(monero?.regular.some((c) => c.method === "get_block_count")).toBe(true);
    expect(monero?.regular.some((c) => c.method.startsWith("eth_"))).toBe(false);

    const enjin = getInterfaceConfig("ENJIN", "jsonrpc", []);
    expect(enjin?.regular.some((c) => c.method === "account_nextIndex")).toBe(true);
    expect(enjin?.regular.some((c) => c.method.startsWith("eth_"))).toBe(false);

    for (const [spec, iface] of [
      ["STACKS", "rest"],
      ["ALGORAND", "rest"],
      ["ARWEAVE", "rest"],
      ["MINA", "graphql"],
      ["ALEO", "rest"],
      ["MULTIVERSX", "rest"],
    ] as const) {
      const cfg = getInterfaceConfig(spec, iface, []);
      expect(cfg?.regular.length, `${spec} ${iface} catalog is empty`).toBeGreaterThan(0);
    }
  });

  it("resolves their testnets through the catalog's mainnet alias", () => {
    // Testnets are stored as a string alias to the mainnet entry, so they take
    // a different branch to the one above. Without it the drawer would be
    // empty on exactly the chains people try first.
    const polymeshT = getInterfaceConfig("POLYMESHT", "jsonrpc", []);
    expect(polymeshT?.regular.length).toBeGreaterThan(0);
    expect(polymeshT?.regular.some((c) => c.method === "chain_getBlock")).toBe(true);
    expect(polymeshT?.regular.some((c) => c.method.startsWith("eth_"))).toBe(false);
    // The alias must land on the same catalog as its mainnet.
    expect(polymeshT?.regular.length).toBe(getInterfaceConfig("POLYMESH", "jsonrpc", [])?.regular.length);

    for (const [spec, iface] of [
      ["MONEROT", "jsonrpc"],
      ["ENJINT", "jsonrpc"],
      ["STACKST", "rest"],
      ["ALEOT", "rest"],
    ] as const) {
      expect(getInterfaceConfig(spec, iface, [])?.regular.length, `${spec} is empty`).toBeGreaterThan(0);
    }
  });

  it("serves Story's EVM, consensus and REST interfaces", () => {
    for (const spec of ["STORY", "STORYT"]) {
      const evm = getInterfaceConfig(spec, "jsonrpc", []);
      expect(evm?.regular.some((c) => c.method === "eth_blockNumber"), spec).toBe(true);
      const tm = getInterfaceConfig(spec, "tendermintrpc", []);
      expect(tm?.regular.find((c) => c.method === "status")?.ready, spec).toBe(true);
      const rest = getInterfaceConfig(spec, "rest", []);
      expect(rest?.regular.some((c) => c.ready), spec).toBe(true);
    }
  });

  it("does not offer a bare GET that the node refuses as ready", () => {
    // A path with no parameter reads as runnable to the generator, so each of
    // these is ready unless a hint says what it wants.
    const find = (spec: string, path: string) =>
      getInterfaceConfig(spec, "rest", [])?.regular.find((c) => c.params === path);
    for (const [spec, path] of [
      ["STORY", "/bank/supply/by_denom"],
      ["INJECTIVE", "/injective/evm/v1/eth_call"],
      ["INJECTIVE", "/injective/exchange/v2/spot/swapInput"],
      ["COSMOSHUB", "/cosmos/bank/v1beta1/denom_owners_by_query"],
      ["CELESTIA", "/cosmos/bank/v1beta1/denoms_metadata_by_query_string"],
      ["FETCHAI", "/cosmos/epochs/v1beta1/current_epoch"],
      ["FETCHAI", "/cosmos/nft/v1beta1/nfts"],
      ["FETCHAI", "/cosmwasm/wasm/v1/build_address"],
      ["NEUTRON", "/cosmwasm/wasm/v1/build_address"],
      ["STACKS", "/extended/v3/search"],
      ["STACKST", "/extended/v3/transactions/batch"],
    ] as const) {
      const cmd = find(spec, path);
      expect(cmd?.needsInput, path).toBe(true);
      expect(cmd?.ready, path).toBeUndefined();
    }
    for (const [spec, path] of [
      ["STORY", "/evmengine/pending_upgrade"],
      ["INJECTIVE", "/injective/evm/v1/trace_tx"],
      ["INJECTIVE", "/injective/exchange/v2/module_state"],
      ["KAVA", "/cosmos/bank/v1beta1/denom_owners_by_query"],
      ["SEI", "/cosmos/bank/v1beta1/denom_owners_by_query"],
      ["KAVA", "/cosmos/bank/v1beta1/denoms_metadata_by_query_string"],
      ["SEI", "/cosmos/bank/v1beta1/denoms_metadata_by_query_string"],
      ["SEI", "/cosmos/nft/v1beta1/nfts"],
      ["CELESTIA", "/cosmos/staking/v1beta1/total_liquid_staked"],
      ["CELESTIA", "/cosmos/staking/v1beta1/last_tokenize_share_record_id"],
      ["CELESTIA", "/ibc/apps/fee/v1/fee_enabled"],
      ["CELESTIA", "/cosmos/staking/v1beta1/tokenize_share_records"],
      ["CELESTIA", "/cosmos/staking/v1beta1/total_tokenize_shared_assets"],
      ["CELESTIA", "/ibc/apps/fee/v1/incentivized_packets"],
      ["JUN1", "/ibc/core/channel/v1/params"],
      ["JUNT1", "/ibc/core/channel/v1/params"],
      ["FETCHAIT", "/fetchai/blacklist/v1/accounts"],
      ["FETCHAIT", "/fetchai/blacklist/v1/admins"],
      ["COSMOSHUB", "/cosmwasm/wasm/v1/contract/build_address"],
      ["STACKS", "/extended/v1/faucets/btc"],
      ["STACKS", "/extended/v1/faucets/stx"],
      ["STACKS", "/extended/v1/faucets/sbtc"],
      ["STACKST", "/extended/v3/faucets/btc"],
      ["STACKST", "/extended/v3/faucets/stx"],
      ["STACKST", "/extended/v3/faucets/sbtc"],
      // The relay node's trace RPC, which public relay nodes refuse.
      ["POLKADOTASSETHUB", "/experimental/rc/blocks/head/traces"],
      ["POLKADOTASSETHUBT", "/experimental/rc/blocks/head/traces"],
      ["POLKADOTASSETHUBP", "/experimental/rc/blocks/head/traces/operations"],
    ] as const) {
      const cmd = find(spec, path);
      expect(cmd, path).toBeDefined();
      expect(cmd?.needsInput, path).toBeUndefined();
      expect(cmd?.ready, path).toBeUndefined();
    }
    // The other trace routes of the family keep what the generator gives them.
    expect(find("KUSAMAASSETHUB", "/experimental/rc/blocks/head/traces")?.ready).toBe(true);
    expect(find("POLKADOT", "/experimental/blocks/head/traces")?.ready).toBe(true);
    expect(find("POLKADOTASSETHUB", "/experimental/rc/blocks/{blockId}/traces")?.needsInput).toBe(true);
  });

  it("keeps ready what a chain's own nodes answer", () => {
    // Juno's nodes refuse this path and Celestia's serve it: the hint that
    // says so is Juno's alone.
    for (const [spec, iface, name] of [
      ["CELESTIA", "rest", "/ibc/core/channel/v1/params"],
      ["FETCHAI", "rest", "/cosmos/epochs/v1beta1/epochs"],
      ["FETCHAI", "rest", "/cosmos/protocolpool/v1/params"],
      ["FETCHAI", "rest", "/fetchai/blacklist/v1/admins"],
      ["JUN1", "rest", "/juno/feemarket/v1/gas_prices"],
      ["MONERO", "jsonrpc", "getblockcount"],
      ["FVM", "jsonrpc", "trace_block"],
      ["FVM", "jsonrpc", "Filecoin.ChainGetFinalizedTipSet"],
      ["FVM", "jsonrpc", "Filecoin.EthBaseFee"],
      ["FVM", "jsonrpc", "Filecoin.F3GetLatestCertificate"],
      ["ALEO", "rest", "/programs/summary"],
      ["BITTENSORT", "jsonrpc", "betaBasket_getTotalNav"],
      ["BITTENSOR", "jsonrpc", "swap_currentAlphaPriceAll"],
      ["STACKS", "rest", "/extended/v3/blocks"],
      // A list of signers is a read, not something to sign.
      ["STACKS", "rest", "/extended/v3/staking/signers"],
    ] as const) {
      const cmd = getInterfaceConfig(spec, iface, [])?.regular.find((c) => (iface === "rest" ? c.params : c.method) === name);
      expect(cmd?.ready, `${spec} ${name}`).toBe(true);
    }
  });

  it("sends BSC's and XRP's own reads with the arguments their nodes take", () => {
    const find = (spec: string, method: string) =>
      getInterfaceConfig(spec, "jsonrpc", [])?.regular.find((c) => c.method === method);
    for (const [spec, method, params] of [
      ["BSC", "eth_getFinalizedHeader", "[-1]"],
      ["BSCT", "eth_getFinalizedBlock", "[-1, false]"],
      ["BSCT", "parlia_getSnapshot", '["latest"]'],
      ["BSC", "txpool_status", "[]"],
      ["XRP", "version", "[{}]"],
      ["XRPT", "book_changes", "[{}]"],
    ] as const) {
      expect(find(spec, method), `${spec} ${method}`).toMatchObject({ ready: true, params });
    }
    // The pool read was sent to BSC alone, so no other chain claims it.
    expect(find("POLYGON", "txpool_status")).toBeDefined();
    expect(find("POLYGON", "txpool_status")?.ready).toBeUndefined();
  });

  it("sends Neo X's envelope gas read as its nodes name it, and asks for an address where they do", () => {
    const find = (spec: string, method: string) =>
      getInterfaceConfig(spec, "jsonrpc", [])?.regular.find((c) => c.method === method);
    for (const spec of ["NEOX", "NEOXT"]) {
      expect(find(spec, "eth_maxEnvelopeGas"), spec).toMatchObject({ ready: true, params: "[]" });
      expect(find(spec, "eth_isAddressAllowed"), spec).toMatchObject({ needsInput: true });
      expect(find(spec, "eth_isAddressAllowed")?.ready, spec).toBeUndefined();
      // The name the nodes no longer answer.
      expect(find(spec, "eth_maxEnvelopeGasLimit"), spec).toBeUndefined();
    }
  });

  it("sends NEAR's ordered validator list with a null block, and asks for arguments where its nodes do", () => {
    const find = (spec: string, method: string) =>
      getInterfaceConfig(spec, "jsonrpc", [])?.regular.find((c) => c.method === method);
    for (const spec of ["NEAR", "NEART"]) {
      expect(find(spec, "EXPERIMENTAL_validators_ordered"), spec).toMatchObject({ ready: true, params: "[null]" });
      // Mainnet and testnet nodes refuse each of these with no arguments.
      for (const method of [
        "maintenance_windows",
        "EXPERIMENTAL_maintenance_windows",
        "tx_status",
        "light_client_proof",
        "EXPERIMENTAL_light_client_proof",
        "EXPERIMENTAL_light_client_block_proof",
        "EXPERIMENTAL_receipt_to_tx",
        // These three take their mark from the spec's own arity rule.
        "changes",
        "EXPERIMENTAL_view_account",
        "EXPERIMENTAL_congestion_level",
      ]) {
        expect(find(spec, method), `${spec} ${method}`).toMatchObject({ needsInput: true });
        expect(find(spec, method)?.ready, `${spec} ${method}`).toBeUndefined();
      }
      // The drawer opens on the first ready command.
      expect(getInterfaceConfig(spec, "jsonrpc", [])?.regular.find((c) => c.ready)?.method, spec).toBe("status");
    }
  });

  it("lists the Polkadot relay chain's migration route as ready, and its new JSON-RPC names as the spec gives them", () => {
    for (const spec of ["POLKADOT", "POLKADOTT"]) {
      const rest = getInterfaceConfig(spec, "rest", [])?.regular ?? [];
      const rpc = getInterfaceConfig(spec, "jsonrpc", [])?.regular ?? [];
      expect(rest.find((c) => c.params === "/ahm-info"), spec).toMatchObject({ ready: true });
      expect(rpc.find((c) => c.method === "state_callRecorded"), spec).toMatchObject({ needsInput: true });
      for (const method of ["bitswap_unstable_get", "bitswap_unstable_stream", "bitswap_unstable_unstream", "bitswap_v1_get"]) {
        const cmd = rpc.find((c) => c.method === method);
        expect(cmd, `${spec} ${method}`).toBeDefined();
        expect(cmd?.ready, `${spec} ${method}`).toBeUndefined();
      }
    }
  });

  it("lists MultiversX's new gateway reads and its auction list as ready, and not the count its public API refuses", () => {
    for (const spec of ["MULTIVERSX", "MULTIVERSXT"]) {
      const rest = getInterfaceConfig(spec, "rest", [])?.regular ?? [];
      for (const path of ["/network/enable-rounds", "/transaction/pool/count"]) {
        expect(rest.find((c) => c.params === path), `${spec} ${path}`).toMatchObject({ ready: true });
      }
      expect(rest.find((c) => c.params === "/auctions/count"), spec).toBeUndefined();
      expect(rest.find((c) => c.ready)?.params, spec).toBe("/about");
    }
    for (const spec of ["MULTIVERSXAPI", "MULTIVERSXAPIT"]) {
      const rest = getInterfaceConfig(spec, "rest", [])?.regular ?? [];
      expect(rest.find((c) => c.params === "/auctions"), spec).toMatchObject({ ready: true });
      const count = rest.find((c) => c.params === "/auctions/count");
      expect(count?.desc, spec).toContain("400");
      expect(count?.ready, spec).toBeUndefined();
      expect(count?.needsInput, spec).toBeUndefined();
      for (const path of [
        "/auctions/{id}",
        "/accounts/{address}/auctions",
        "/accounts/{address}/auctions/count",
        "/accounts/{address}/auction/stats",
        "/collections/{collection}/auctions",
        "/collections/{collection}/auctions/count",
        "/collections/{collection}/auction/stats",
      ]) {
        expect(rest.find((c) => c.params === path), `${spec} ${path}`).toMatchObject({ needsInput: true });
      }
      expect(rest.find((c) => c.ready)?.params, spec).toBe("/about");
    }
  });

  it("lists the Aptos node's settings as ready, and not the auxiliary-info route a bare GET cannot read", () => {
    const aux = (spec: string) =>
      getInterfaceConfig(spec, "rest", [])?.regular.find((c) => c.params === "/transactions/auxiliary_info");
    for (const spec of ["APT1", "MOVEMENT", "MOVEMENTT"]) {
      const rest = getInterfaceConfig(spec, "rest", [])?.regular ?? [];
      expect(rest.find((c) => c.params === "/info"), spec).toMatchObject({ ready: true });
      expect(rest.find((c) => c.params === "/info")?.desc, spec).toContain("syncing modes");
      for (const path of ["/accounts/{address}/balance/{asset_type}", "/accounts/{address}/transaction_summaries"]) {
        expect(rest.find((c) => c.params === path), `${spec} ${path}`).toMatchObject({ needsInput: true });
      }
      expect(aux(spec)?.ready, spec).toBeUndefined();
      expect(rest.find((c) => c.ready)?.params, spec).toBe("/");
    }
    // Aptos Labs' node answers a bare GET 400 naming start_version.
    expect(aux("APT1")).toMatchObject({ needsInput: true });
    expect(aux("APT1")?.desc).toContain("?start_version=");
    // Movement's nodes answer 404 on the route.
    for (const spec of ["MOVEMENT", "MOVEMENTT"]) {
      expect(aux(spec)?.desc, spec).toContain("404");
      expect(aux(spec)?.needsInput, spec).toBeUndefined();
    }
    // Arweave serves its own /info; the Aptos description stays off it.
    const arweaveInfo = getInterfaceConfig("ARWEAVE", "rest", [])?.regular.find((c) => c.params === "/info");
    expect(arweaveInfo).toMatchObject({ ready: true });
    expect(arweaveInfo?.desc).toBeUndefined();
  });

  it("lists Kusama Asset Hub's new JSON-RPC names as the spec gives them", () => {
    const rpc = getInterfaceConfig("KUSAMAASSETHUB", "jsonrpc", [])?.regular ?? [];
    expect(rpc.find((c) => c.method === "state_callRecorded")).toMatchObject({ needsInput: true });
    for (const method of ["bitswap_unstable_get", "bitswap_unstable_stream", "bitswap_unstable_unstream"]) {
      const cmd = rpc.find((c) => c.method === method);
      expect(cmd, method).toBeDefined();
      expect(cmd?.ready, method).toBeUndefined();
    }
    expect(rpc.find((c) => c.ready)?.method).toBe("chain_getBlock");
  });

  it("offers no write as ready to send", () => {
    for (const [spec, methods] of [
      ["BERA", ["eth_sendPrivateTransaction", "eth_sendPrivateRawTransaction", "eth_cancelPrivateTransaction", "eth_cancelBundle"]],
      ["FLARE", ["eth_resend"]],
      ["SONGBIRD", ["eth_resend"]],
      ["LINEA", ["linea_sendBundle", "linea_cancelBundle", "linea_sendForcedRawTransaction"]],
    ] as const) {
      const regular = getInterfaceConfig(spec, "jsonrpc", [])?.regular;
      for (const method of methods) {
        const cmd = regular?.find((c) => c.method === method);
        expect(cmd, `${spec} ${method}`).toBeDefined();
        expect(cmd?.ready, `${spec} ${method}`).toBeUndefined();
      }
    }
  });

  it("says which query argument a Stacks path with a slot also wants", () => {
    const cmd = getInterfaceConfig("STACKS", "rest", [])?.regular.find(
      (c) => c.params === "/extended/v3/principals/{principal}/balance-changes",
    );
    expect(cmd?.needsInput).toBe(true);
    expect(cmd?.desc).toContain("?tx_id=");
  });

  it("lists Filecoin's trace reads on its base surface, with no debug or trace tier", () => {
    const fvm = getInterfaceConfig("FVM", "jsonrpc", ["debug", "trace"]);
    expect(fvm?.regular.some((c) => c.method === "trace_transaction")).toBe(true);
    const all = JSON.stringify(fvm);
    expect(all).not.toContain("debug_traceTransaction");
    expect(all).not.toContain("trace_call");
  });

  it("COSMOSHUB inherits rest + tendermintrpc + grpc through transitive imports", () => {
    // COSMOSHUB → COSMOSSDK50 → COSMOSSDK → IBC/TENDERMINT: none of these
    // methods are declared on the COSMOSHUB spec itself.
    const rest = getInterfaceConfig("COSMOSHUB", "rest", []);
    expect(
      rest?.regular.some(
        (c) => c.params === "/cosmos/base/tendermint/v1beta1/blocks/latest",
      ),
    ).toBe(true);
    const tm = getInterfaceConfig("COSMOSHUB", "tendermintrpc", []);
    expect(tm?.regular.some((c) => c.method === "status")).toBe(true);
    const grpc = getInterfaceConfig("COSMOSHUB", "grpc", []);
    expect(
      grpc?.regular.some(
        (c) => c.method === "cosmos.base.tendermint.v1beta1.Service/GetLatestBlock",
      ),
    ).toBe(true);
  });

  it("SOLANA jsonrpc regular contains getSlot", () => {
    const cfg = getInterfaceConfig("SOLANA", "jsonrpc", []);
    expect(cfg?.regular.some((c) => c.method === "getSlot")).toBe(true);
  });

  it("covers the newly-onboarded chains on every interface they serve", () => {
    // None of these has a curated FAMILY_METHODS fallback, so the generated
    // catalog is the drawer's only source.
    const eos = getInterfaceConfig("EOS", "rest", []);
    expect(eos?.regular.some((c) => c.params === "/v1/chain/get_info")).toBe(true);
    const vechain = getInterfaceConfig("VECHAIN", "rest", []);
    expect(vechain?.regular.some((c) => c.params === "/blocks/best")).toBe(true);
    const ion = getInterfaceConfig("ION", "rest", []);
    expect(ion?.regular.some((c) => c.params === "/v3/masterchainInfo")).toBe(true);
    const ccdGrpc = getInterfaceConfig("CONCORDIUM", "grpc", []);
    expect(
      ccdGrpc?.regular.some(
        (c) => c.method === "concordium.v2.Queries/GetConsensusInfo",
      ),
    ).toBe(true);
    const hydration = getInterfaceConfig("HYDRATION", "jsonrpc", []);
    expect(hydration?.regular.some((c) => c.method === "chain_getBlock")).toBe(true);
    const zcash = getInterfaceConfig("ZCASH", "jsonrpc", []);
    expect(zcash?.regular.some((c) => c.method === "getblockchaininfo")).toBe(true);
  });

  it("keeps network-specific example params off sibling networks", () => {
    // BTC's genesis hash is a valid getblockheader arg on mainnet ONLY. The
    // signet / testnet4 specs share the "BTC" index prefix, so a prefix-scoped
    // hint used to hand them a hash their chain has never seen.
    const btc = getInterfaceConfig("BTC", "jsonrpc", []);
    expect(
      btc?.regular.find((c) => c.method === "getblockheader")?.params,
    ).toContain("000000000019d6689c085ae165831e934ff763ae46a2a6c172b3f1b60a8ce26f");
    for (const spec of ["BTCS", "BTCT4", "BTCT"]) {
      const cfg = getInterfaceConfig(spec, "jsonrpc", []);
      const header = cfg?.regular.find((c) => c.method === "getblockheader");
      expect(header, `${spec} serves getblockheader`).toBeDefined();
      expect(header?.params, `${spec} carries BTC's genesis hash`).toBe("[]");
    }
  });

  it("unknown indices fall back to the family heuristic", () => {
    const cfg = getInterfaceConfig("NOPE", "jsonrpc", []);
    expect(cfg).not.toBeNull();
    expect(cfg?.regular[0]?.method).toBe("eth_blockNumber");
    // Identical to the evm fallback config (identity via the stripped cache).
    expect(cfg).toBe(getInterfaceConfig("NOPE2", "jsonrpc", []));
  });

  it("REST commands expand with the HTTP verb as method and the path as params", () => {
    const cfg = getInterfaceConfig("COSMOSHUB", "rest", []);
    const first = cfg?.regular[0];
    expect(first?.method).toBe("GET");
    expect(first?.params.startsWith("/")).toBe(true);
    expect(first?.label.startsWith("/")).toBe(true);
  });

  it("expanded configs are identity-stable across calls (memoized)", () => {
    const a = getInterfaceConfig("COSMOSHUB", "rest", []);
    const b = getInterfaceConfig("COSMOSHUB", "rest", []);
    expect(a).toBe(b);
    // Alias entries (testnet → mainnet) share the canonical expansion.
    const hub = getInterfaceConfig("COSMOSHUB", "rest", ["archive"]);
    const hubT = getInterfaceConfig("COSMOSHUBT", "rest", ["archive"]);
    expect(hubT).toBe(hub);
  });
});

describe("groupByInternalPath", () => {
  const cmd = (label: string, internalPath?: string) => ({
    cmd: { method: "GET", label, params: label, ...(internalPath ? { internalPath } : {}) },
  });

  it("returns one flat, unlabelled group when nothing declares a path", () => {
    const rows = [cmd("/status"), cmd("/blocks")];
    expect(groupByInternalPath(rows)).toEqual([[null, rows]]);
  });

  it("stays flat when every command shares one path", () => {
    // A chain whose whole interface lives under one internal path has nothing
    // to disambiguate — a single `/v2` heading is noise.
    const rows = [cmd("/a", "/v2"), cmd("/b", "/v2")];
    expect(groupByInternalPath(rows)).toEqual([[null, rows]]);
  });

  it("groups by path in first-appearance order", () => {
    const v2a = cmd("/getMasterchainInfo", "/v2");
    const v3a = cmd("/accountStates", "/v3");
    const v2b = cmd("/getAddressBalance", "/v2");
    const groups = groupByInternalPath([v2a, v3a, v2b]);
    expect(groups).toEqual([
      ["/v2", [v2a, v2b]],
      ["/v3", [v3a]],
    ]);
  });

  it("labels the pathless remainder rather than leaving it bare", () => {
    const root = cmd("/health");
    const p = cmd("/getHeight", "/P");
    expect(groupByInternalPath([root, p])).toEqual([
      ["root", [root]],
      ["/P", [p]],
    ]);
  });
});

describe("GraphQL catalog", () => {
  /** The GraphQL slot is `<two words>`. A single bracketed word is a Move
   *  type argument (`Coin<0x2::sui::SUI>`), not something to fill in. */
  const SLOT = /<[a-z][a-z0-9-]* [a-z0-9 -]+>/;

  it("serves Sui's root fields, one command per field", () => {
    const cfg = getInterfaceConfig("SUI", "graphql", []);
    expect(cfg).not.toBeNull();
    const fields = cfg!.regular.map((c) => c.method);
    expect(fields).toContain("chainIdentifier");
    expect(fields).toContain("executeTransaction");
    expect(new Set(fields).size).toBe(fields.length);
  });

  it("opens on queries that run as they stand", () => {
    const head = headCommands(getInterfaceConfig("SUI", "graphql", [])!.regular);
    expect(head.length).toBe(HEAD_LIMIT);
    expect(head[0]?.method).toBe("chainIdentifier");
    for (const cmd of head) {
      expect(cmd.ready, cmd.method).toBe(true);
      expect(cmd.params, cmd.method).not.toMatch(SLOT);
      // Every default is a query selecting the field it is filed under.
      expect(cmd.params, cmd.method).toMatch(new RegExp(`^(mutation )?\\{ ${cmd.method}\\b`));
    }
  });

  it("does not take a Move type argument for a slot", () => {
    const type = getInterfaceConfig("SUI", "graphql", [])!.regular.find((c) => c.method === "type");
    expect(type?.params).toContain("Coin<0x2::sui::SUI>");
    expect(type?.ready).toBe(true);
  });

  it("marks the fields that need an argument, and shows where it goes", () => {
    const cfg = getInterfaceConfig("SUI", "graphql", [])!;
    for (const field of ["transaction", "verifySignature", "simulateTransaction", "executeTransaction"]) {
      const cmd = cfg.regular.find((c) => c.method === field);
      expect(cmd?.needsInput, field).toBe(true);
      expect(cmd?.ready, field).toBeUndefined();
      expect(cmd?.params, field).toMatch(SLOT);
    }
  });

  it("serves the same console on testnet and devnet", () => {
    const mainnet = getInterfaceConfig("SUI", "graphql", [])!;
    expect(getInterfaceConfig("SUIT", "graphql", [])).toBe(mainnet);
    expect(getInterfaceConfig("SUID", "graphql", [])?.regular).toEqual(mainnet.regular);
  });

  it("gives every Mina field a query, and opens on ones that run as they stand", () => {
    const regular = getInterfaceConfig("MINA", "graphql", [])!.regular;
    const head = headCommands(regular);
    expect(head.length).toBe(HEAD_LIMIT);
    expect(head[0]?.method).toBe("syncStatus");
    for (const cmd of head) expect(cmd.ready, cmd.method).toBe(true);
    for (const cmd of regular) {
      expect(cmd.params, cmd.method).toMatch(new RegExp(`^(mutation )?\\{ ${cmd.method}\\b`));
      // A slot is what makes a query need input: one without the other is
      // either a placeholder sent to the node or a runnable query hidden.
      expect(Boolean(cmd.needsInput), cmd.method).toBe(SLOT.test(cmd.params ?? ""));
    }
    expect(getInterfaceConfig("MINAT", "graphql", [])?.regular).toEqual(regular);
  });

  it("never opens a Mina write ready to send", () => {
    const regular = getInterfaceConfig("MINA", "graphql", [])!.regular;
    const writes = regular.filter((c) => c.params?.startsWith("mutation"));
    expect(writes.map((c) => c.method).sort()).toEqual([
      "mockZkapp",
      "sendDelegation",
      "sendPayment",
      "sendProofBundle",
      "sendRosettaTransaction",
      "sendZkapp",
    ]);
    for (const cmd of writes) expect(cmd.ready, cmd.method).toBeUndefined();
  });

  it("leaves Mina's fork_config unverified: the node does not answer it", () => {
    const cmd = getInterfaceConfig("MINA", "graphql", [])!.regular.find((c) => c.method === "fork_config");
    expect(cmd).toBeDefined();
    expect(cmd?.ready).toBeUndefined();
    expect(cmd?.needsInput).toBeUndefined();
  });

  it("borrows no other chain's schema", () => {
    // A known spec with no graphql collection, and an index nobody knows:
    // neither has a fallback family, because no other chain's root fields
    // would answer.
    expect(getInterfaceConfig("ETH1", "graphql", [])).toBeNull();
    expect(getInterfaceConfig("TOTALLY_UNKNOWN", "graphql", [])).toBeNull();
  });
});
