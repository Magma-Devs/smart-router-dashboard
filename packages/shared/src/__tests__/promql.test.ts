import { describe, expect, it } from "vitest";
import {
  qErrorRepliesBySpecProvider,
  qDisagreementsBySpecMethod, qFailedTriesBySpecProvider, qOutvotedBySpecProvider,
  qFailedTriesBySpecProviderRecorded,
  qRecordedSamplesPerStep,
  countPointsPerStep,
  countRangeSec,
  qClientRpsSeriesExpr,
  rateRange,
  selector,
  upstreamEndpointSelector,
  upstreamProviderSelector,
  rangeFor,
  qRequestsTotal,
  qAvailability,
  qErrorRate,
  qLatencyQuantile,
  qLatestBlock,
  qClassifiedErrorsBy,
  qErrorCount,
  qErrorsBy,
  qErrorsByUpstream,
  increaseFromBirth,
  qRetriesTotal,
  qClientRequestsFromBirth,
  qRetriesByMethod,
  qRetryAvgExtraAttempts,
  qRequestsBy,
  qAvailabilitySeriesExpr,
  qErrorRateSeriesExpr,
  qErrorCountSeriesExpr,
  qRpsSeriesExpr,
  qLatencySeriesExpr,
  qPerSpecLatencySeriesExpr,
  qPerSpecHealth,
  qGroupedClientRequests,
  qGroupedAvailability,
  qGroupedLatencyQuantile,
  qGroupedQos,
  qGroupedHealth,
  qGroupedLatestBlock,
  qGroupedUpstreams,
  qPerUpstreamRpsExpr,
  qPerSpecRpsExpr,
  qBackupShareExpr,
  qEndpointLatencyQuantile,
  qEndpointLatencySeriesExpr,
  qUpstreamVolumeSeriesExpr,
  qUpstreamReadVolumeSeriesExpr,
  qUpstreamErrorRate,
  qUpstreamAvailability,
  qUpstreamNodeErrors,
  qUpstreamResults,
  qBlockLagByEndpoint,
  qBestTipBySpec,
  qBlockRateBySpec,
  qRouterTipChanges,
  qRouterTips,
  qTipChanges,
  qUpstreamTips,
  qEndpointBlockLagSeriesExpr,
  qChainDown,
  qScoreExpr,
  qOptimizerScore,
  qOptimizerScoresByEndpoint,
  qEndpointPolls,
  qPerEndpointPollsSeriesExpr,
  qPerUpstreamFailedRpsExpr,
  qClientRequestsBy,
  qClientRequestsTotal,
  qConsistencyCaught,
  qMethodLatencyQuantile,
  qCsm,
  qPresence,
  qEndpointLatencyByEndpointSeriesExpr,
  qEndpointTipsSeriesExpr,
  qUpstreamFailedSeriesExpr,
  qUpstreamNodeErrorSeriesExpr,
  qUpstreamRpsByUpstreamSeriesExpr,
} from "../promql/builders.js";
import { buildChainMetaByIndex } from "../constants/chains.js";
import {
  WINDOWS,
  WINDOW_OPTIONS,
  isMetricWindow,
  toMetricWindow,
  DEFAULT_WINDOW,
  stepSeconds,
  alignedBounds,
  bucketGrid,
  chartSampling,
  durationSeconds,
  errorBuckets,
  MIN_RATE_RANGE_SEC,
} from "../constants/windows.js";
import { applyScope } from "../promql/scope.js";
import { RECORDED, setRecordedReads } from "../promql/recorded.js";

describe("selector", () => {
  it("drops undefined and empty labels", () => {
    expect(selector({ spec: "ETH1", method: undefined, foo: "" })).toBe('{spec="ETH1"}');
  });
  it("returns empty string when nothing is set", () => {
    expect(selector({ spec: undefined })).toBe("");
  });
  it("joins multiple labels", () => {
    expect(selector({ spec: "ETH1", score_type: "composite" })).toBe(
      '{spec="ETH1",score_type="composite"}',
    );
  });
});

describe("rangeFor", () => {
  it("maps a window to its second-range", () => {
    expect(rangeFor("1d")).toBe("86400s");
    expect(rangeFor("5m")).toBe("300s");
  });
});

describe("query builders use the real metric names", () => {
  it("qRequestsTotal targets smartrouter_requests_total, rounded to an integer", () => {
    expect(qRequestsTotal("ETH1", "1d")).toBe(
      'round(sum(increase(smartrouter_requests_total{spec="ETH1"}[86400s])))',
    );
  });
  it("qAvailability is success/total, clamped to ≤ 1", () => {
    expect(qAvailability("ETH1", "1h")).toContain("smartrouter_requests_success_total");
    expect(qAvailability("ETH1", "1h")).toContain("smartrouter_requests_total");
    // clamp_max(…, 1): increase() extrapolation can push the ratio > 1 on a
    // young counter, which would render as a >100% success rate.
    expect(qAvailability("ETH1", "1h")).toContain("clamp_max(");
  });
  it("qErrorRate is 1 - availability", () => {
    expect(qErrorRate("ETH1", "1h").startsWith("1 - (")).toBe(true);
  });
  it("qLatencyQuantile reads every chain in scope as one distribution", () => {
    // Grouped by (spec, le), no chain meant a series per chain, and scalar()
    // put whichever came first on the card.
    expect(qLatencyQuantile(0.95, undefined, "1d")).toBe(
      "histogram_quantile(0.95, sum by (le) (rate(smartrouter_end_to_end_latency_milliseconds_bucket[86400s])))",
    );
    // A chain narrows the selector; the grouping stays the same.
    expect(qLatencyQuantile(0.95, "ETH1", "1d")).toBe(
      'histogram_quantile(0.95, sum by (le) (rate(smartrouter_end_to_end_latency_milliseconds_bucket{spec="ETH1"}[86400s])))',
    );
  });
  it("qLatestBlock aggregates by spec", () => {
    expect(qLatestBlock()).toBe("max by (spec) (smartrouter_latest_block)");
  });
});

describe("buildChainMetaByIndex", () => {
  it("resolves a known spec: name, family, and a local icon path", () => {
    const m = buildChainMetaByIndex("ETH1");
    expect(m.name).toBe("Ethereum");
    expect(m.family).toBe("evm");
    expect(m.iconUrl).toBe("/chains/ethereum.svg");
  });
  it("resolves the display name from the chain map (not the raw index)", () => {
    // Regression: these specs used to fall through to `name: <index>` and the
    // UI showed "HYPERLIQUID" / "APT1" / "BTC" — now the real spec name shows.
    expect(buildChainMetaByIndex("HYPERLIQUID").name).toBe("Hyperliquid");
    expect(buildChainMetaByIndex("APT1").name).toBe("Aptos");
    expect(buildChainMetaByIndex("BTC").name).toBe("Bitcoin");
  });
  it("carries the vendored icon + family for a range of chains", () => {
    expect(buildChainMetaByIndex("HYPERLIQUID").iconUrl).toBe("/chains/hyperliquid.svg");
    expect(buildChainMetaByIndex("COSMOSHUB").family).toBe("cosmos");
    expect(buildChainMetaByIndex("BTC").family).toBe("bitcoin");
  });
  it("classifies non-EVM chains by what they actually serve", () => {
    // Regression: `deriveFamily` used to end in a blanket `return "evm"`, so
    // every chain outside its index-prefix list was labelled EVM regardless of
    // the RPC surface. None of these answer a single eth_* method.
    expect(buildChainMetaByIndex("MONERO").family).toBe("monero");
    expect(buildChainMetaByIndex("STACKS").family).toBe("stacks");
    expect(buildChainMetaByIndex("ALGORAND").family).toBe("algorand");
    expect(buildChainMetaByIndex("ARWEAVE").family).toBe("arweave");
    expect(buildChainMetaByIndex("MINA").family).toBe("mina");
    expect(buildChainMetaByIndex("ALEO").family).toBe("aleo");
    expect(buildChainMetaByIndex("MULTIVERSX").family).toBe("multiversx");
    // Substrate with no EVM layer at all.
    expect(buildChainMetaByIndex("ENJIN").family).toBe("substrate");
    expect(buildChainMetaByIndex("POLYMESH").family).toBe("substrate");
    // Kusama is substrate too, grouped with the Polkadot relay chains.
    expect(buildChainMetaByIndex("KUSAMA").family).toBe("polkadotassethub");
  });
  it("classifies a native L1 API surface over its eth_* compatibility layer", () => {
    // Each of these serves eth_* alongside a full native API (nodeos chain
    // API, VeChain Thor REST, Tron /wallet/*). The native identity is the
    // useful grouping — same call the cosmos branch makes for Sei/Kava.
    expect(buildChainMetaByIndex("EOS").family).toBe("eos");
    expect(buildChainMetaByIndex("VECHAIN").family).toBe("vechain");
    expect(buildChainMetaByIndex("TRXN").family).toBe("tron");
    // gRPC alone is not cosmos evidence — Concordium serves its own
    // `concordium.v2.Queries` service and used to be labelled cosmos.
    expect(buildChainMetaByIndex("CONCORDIUM").family).toBe("concordium");
    // Ice Open Network is a TON fork: no eth_* at all, same /v2 + /v3 TON
    // HTTP API. It used to hit the generator's blanket evm fallback.
    expect(buildChainMetaByIndex("ION").family).toBe("ton");
    // Internet Computer speaks Rosetta, whose paths name no ecosystem at all
    // (`/block`, `/mempool`, `/status`), so it reached the same blanket
    // fallback. The /construction/* endpoints the Rosetta spec mandates are
    // what identify it.
    expect(buildChainMetaByIndex("ICP").family).toBe("rosetta");
    // Kaspa serves only its REST API, whose paths carry no ecosystem prefix,
    // so it reached the same fallback. The BlockDAG info endpoints identify
    // it; the testnet inherits through its KASPA import.
    expect(buildChainMetaByIndex("KASPA").family).toBe("kaspa");
    expect(buildChainMetaByIndex("KASPAT").family).toBe("kaspa");
    // Siacoin serves only walletd's REST API under a bare `/api/` prefix and
    // reached the same fallback. Its consensus and v2 txpool routes identify
    // it; the Zen testnet inherits through its SC import.
    expect(buildChainMetaByIndex("SC").family).toBe("siacoin");
    expect(buildChainMetaByIndex("SCT").family).toBe("siacoin");
    // Decred serves dcrd JSON-RPC: bitcoind's method names without a BTC
    // import and without eth_*. Its ticket-pool methods identify it; the
    // testnet3 spec inherits through its DCR import.
    expect(buildChainMetaByIndex("DCR").family).toBe("decred");
    expect(buildChainMetaByIndex("DCRT").family).toBe("decred");
  });
  it("inherits a forked chain's family from its imports", () => {
    // Dash imports BTC and Koii imports SOLANA; neither index shares a prefix
    // with its parent, so only the import closure gets these right.
    expect(buildChainMetaByIndex("DASH").family).toBe("bitcoin");
    expect(buildChainMetaByIndex("KOII").family).toBe("solana");
  });
  it("keeps EVM-compatible chains on evm even when they also speak substrate", () => {
    // Astar/Moonbeam/Moonriver/Bittensor serve both eth_* and substrate RPC —
    // eth_* wins, since that is the surface the gateway offers.
    for (const spec of ["ASTAR", "MOONBEAM", "MOONRIVER", "BITTENSOR"]) {
      expect(buildChainMetaByIndex(spec).family).toBe("evm");
    }
  });
  it("flags mainnet vs testnet", () => {
    expect(buildChainMetaByIndex("ETH1").mainnet).toBe(true);
    expect(buildChainMetaByIndex("HYPERLIQUIDT").mainnet).toBe(false);
  });
  it("flags test networks the word 'testnet' doesn't name", () => {
    // Bitcoin's other public test networks: "Signet" says nothing, and
    // "Testnet4" has no word boundary before the 4.
    expect(buildChainMetaByIndex("BTCS").mainnet).toBe(false);
    expect(buildChainMetaByIndex("BTCT4").mainnet).toBe(false);
    // Enjin's test network is branded "Canary Matrixchain" — only the
    // <mainnet-index> + "T" pairing catches it.
    expect(buildChainMetaByIndex("ENJINT").mainnet).toBe(false);
    // Arbitrum Nova is a mainnet whose index merely ends in a letter the
    // testnet rules like. The spec says so; nothing here may re-demote it.
    expect(buildChainMetaByIndex("ARBITRUMN").mainnet).toBe(true);
    expect(buildChainMetaByIndex("ARBITRUMN").name).toBe("Arbitrum Nova");
  });
  it("gives each Arbitrum network its own logo", () => {
    // The v1 overlay had Arbitrum Sepolia on arbitrum-nova.svg, so the
    // dashboard rendered Nova's logo for a testnet of Arbitrum One.
    expect(buildChainMetaByIndex("ARBITRUMS").iconUrl).toBe("/chains/arbitrum-one.svg");
    expect(buildChainMetaByIndex("ARBITRUMN").iconUrl).toBe("/chains/arbitrum-nova.svg");
  });
  it("pairs a differently-branded testnet with its mainnet's icon", () => {
    // Berachain's testnet is "Bepolia" (BERAB ← BERA), so neither the name
    // slug nor a trailing-"T" rule can find the donor.
    expect(buildChainMetaByIndex("BERAB").iconUrl).toBe("/chains/bera.svg");
  });
  it("keeps the testnet qualifier on testnet specs", () => {
    expect(buildChainMetaByIndex("HYPERLIQUIDT").name).toBe("Hyperliquid Testnet");
  });
  it("falls back to the raw index + default icon for an unknown spec", () => {
    const m = buildChainMetaByIndex("WEIRD9");
    expect(m.name).toBe("WEIRD9");
    expect(m.spec).toBe("WEIRD9");
    expect(m.iconUrl).toBe("/chains/default.svg");
    expect(m.family).toBe("evm");
  });
});

describe("isMetricWindow", () => {
  it("accepts a valid window", () => {
    expect(isMetricWindow("30d")).toBe(true);
  });
  it("accepts the design's new windows", () => {
    for (const w of ["15m", "30m", "3h", "12h", "3d", "14d", "21d"]) {
      expect(isMetricWindow(w)).toBe(true);
    }
  });
  it("rejects an invalid window", () => {
    expect(isMetricWindow("99y")).toBe(false);
    expect(isMetricWindow("24h")).toBe(false); // alias, not a key
  });
});

describe("windows catalog", () => {
  it("has 13 windows and 12 design select options", () => {
    expect(Object.keys(WINDOWS)).toHaveLength(13);
    expect(WINDOW_OPTIONS).toHaveLength(12);
    expect(WINDOW_OPTIONS).not.toContain("1h"); // 1h exists but is not a select option
  });
  it("every step targets ≤220 points and ≥15s resolution", () => {
    for (const key of Object.keys(WINDOWS) as (keyof typeof WINDOWS)[]) {
      const s = stepSeconds(key);
      expect(s).toBeGreaterThanOrEqual(15);
      expect(WINDOWS[key].rangeSeconds / s).toBeLessThanOrEqual(220);
      expect(WINDOWS[key].rangeSeconds / s).toBeGreaterThanOrEqual(15);
    }
  });
  it("toMetricWindow resolves keys, aliases, and garbage", () => {
    expect(toMetricWindow("7d")).toBe("7d");
    expect(toMetricWindow("24h")).toBe("1d");
    // Garbage and absence land on the default — asserted against the constant,
    // so changing the default stays a one-line edit rather than a test hunt.
    expect(toMetricWindow("bogus")).toBe(DEFAULT_WINDOW);
    expect(toMetricWindow(undefined)).toBe(DEFAULT_WINDOW);
  });

  it("the default window is 30 minutes", () => {
    // Pinned on its own: what the dashboard opens on is a product decision, so
    // changing it should be a deliberate edit here, not a silent side effect.
    expect(DEFAULT_WINDOW).toBe("30m");
    expect(WINDOWS[DEFAULT_WINDOW].rangeSeconds).toBe(1800);
  });
});

describe("offset (prior-window) variants", () => {
  it("qRequestsTotal appends offset to the range selector", () => {
    expect(qRequestsTotal("ETH1", "1d", "86400s")).toBe(
      'round(sum(increase(smartrouter_requests_total{spec="ETH1"}[86400s] offset 86400s)))',
    );
  });
  it("qAvailability offsets both legs", () => {
    const q = qAvailability(undefined, "1h", "3600s");
    expect(q.match(/offset 3600s/g)).toHaveLength(2);
  });
  it("qLatencyQuantile offsets the bucket rate", () => {
    expect(qLatencyQuantile(0.95, undefined, "1h", "3600s")).toBe(
      "histogram_quantile(0.95, sum by (le) (rate(smartrouter_end_to_end_latency_milliseconds_bucket[3600s] offset 3600s)))",
    );
  });
  it("no offset ⇒ unchanged output", () => {
    expect(qRequestsTotal("ETH1", "1d")).not.toContain("offset");
  });
});

describe("derived error math", () => {
  it("qErrorCount is round(clamp_min(total − success, 0)) — whole errors", () => {
    expect(qErrorCount("ETH1", "1d")).toBe(
      'round(clamp_min(sum(increase(smartrouter_requests_total{spec="ETH1"}[86400s])) - sum(increase(smartrouter_requests_success_total{spec="ETH1"}[86400s])), 0))',
    );
  });
  it("qErrorsBy keeps all-error groups via `or … * 0`", () => {
    const q = qErrorsBy("provider_address", "1d");
    expect(q).toContain("sum by (provider_address)");
    expect(q).toContain("or sum by (provider_address) (increase(smartrouter_requests_total[86400s])) * 0");
    // round(): error counts are whole events, never increase() fractions.
    expect(q.startsWith("round(clamp_min(")).toBe(true);
  });
  it("qClassifiedErrorsBy reads the clients' attempts alone: source client, not request (MAG-6034)", () => {
    expect(qClassifiedErrorsBy("error_name", "1h", "ETH1")).toBe(
      'round(sum by (error_name) (increase(smartrouter_errors_total{chain_id="ETH1",source="client"}[3600s])))',
    );
    expect(qClassifiedErrorsBy("retryable", "1d")).toBe(
      'round(sum by (retryable) (increase(smartrouter_errors_total{source="client"}[86400s])))',
    );
  });
  it("qClassifiedErrorsBy takes the router scope beside its source matcher", () => {
    expect(applyScope(qClassifiedErrorsBy("error_category", "1h"), { label: "router", value: "eth-main" })).toBe(
      'round(sum by (error_category) (increase(smartrouter_errors_total{router="eth-main",source="client"}[3600s])))',
    );
  });
  it("qRequestsBy groups whole-number relays by the label", () => {
    expect(qRequestsBy("method", "1h", "ETH1")).toBe(
      'round(sum by (method) (increase(smartrouter_requests_total{spec="ETH1"}[3600s])))',
    );
  });
});

describe("series expressions", () => {
  it("availability series is a rate ratio over the step, clamped to ≤ 1", () => {
    // clamp_max(…, 1) guards against rate() extrapolation pushing the ratio
    // above 1 on a counter younger than the step window (the >100% artifact).
    expect(qAvailabilitySeriesExpr("10m", "ETH1")).toBe(
      'clamp_max(sum(rate(smartrouter_requests_success_total{spec="ETH1"}[10m])) / sum(rate(smartrouter_requests_total{spec="ETH1"}[10m])), 1)',
    );
  });
  it("error-rate series is 1 − availability series", () => {
    expect(qErrorRateSeriesExpr("10m").startsWith("1 - (")).toBe(true);
  });
  it("error-count series clamps at zero", () => {
    expect(qErrorCountSeriesExpr("10m")).toContain("clamp_min(");
  });
  it("rps series uses rate over the step, never less than a minute", () => {
    expect(qRpsSeriesExpr("10m")).toBe("sum(rate(smartrouter_requests_total[10m]))");
    expect(qRpsSeriesExpr("30s")).toBe("sum(rate(smartrouter_requests_total[1m]))");
  });
  it("latency series drops the spec grouping (single-chain scope)", () => {
    expect(qLatencySeriesExpr(0.5, "10m", "ETH1")).toBe(
      'histogram_quantile(0.5, sum by (le) (rate(smartrouter_end_to_end_latency_milliseconds_bucket{spec="ETH1"}[10m])))',
    );
  });
  it("per-spec latency series keeps a series per chain", () => {
    expect(qPerSpecLatencySeriesExpr(0.95, "10m")).toBe(
      "histogram_quantile(0.95, sum by (spec, le) (rate(smartrouter_end_to_end_latency_milliseconds_bucket[10m])))",
    );
  });
  it("per-upstream and per-spec stacks group correctly", () => {
    expect(qPerUpstreamRpsExpr("10m")).toContain("sum by (provider_address)");
    expect(qPerSpecRpsExpr("10m")).toContain("sum by (spec)");
  });
  it("backup share regex-escapes upstream names", () => {
    const q = qBackupShareExpr("ETH1", ["eth.backup"], "10m");
    expect(q).toContain('provider_address=~"(?i)(eth\\\\.backup)"');
    expect(q).toContain('{spec="ETH1"}');
  });
  it("backup share matches upstream names case-insensitively", () => {
    // The values file may say `Blockdaemon` while the router labels its series
    // `blockdaemon`; a case-sensitive match returns an empty numerator, which
    // is indistinguishable from a genuine 0% backup share (MAG-2537).
    const q = qBackupShareExpr("SOLANA", ["Blockdaemon", "Nodeworks"], "10m");
    expect(q).toContain('provider_address=~"(?i)(Blockdaemon|Nodeworks)"');
    // The `(?i)` group must wrap the WHOLE alternation, not just the first arm.
    expect(q).not.toContain('(?i)Blockdaemon|Nodeworks');
  });
});

describe("per-upstream builders", () => {
  const ref = { spec: "ETH1", endpointId: "eth-primary" };

  it("selectors pin the upstream to its chain under each family's label", () => {
    expect(upstreamEndpointSelector(ref)).toBe('{spec="ETH1",endpoint_id="eth-primary"}');
    expect(upstreamProviderSelector(ref)).toBe('{spec="ETH1",provider_address="eth-primary"}');
  });
  it("endpoint latency quantile targets rpc_endpoint buckets", () => {
    expect(qEndpointLatencyQuantile(0.99, ref, "1d")).toBe(
      'histogram_quantile(0.99, sum by (le) (rate(rpc_endpoint_end_to_end_latency_milliseconds_bucket{spec="ETH1",endpoint_id="eth-primary"}[86400s])))',
    );
  });
  it("endpoint latency series uses the step", () => {
    expect(qEndpointLatencySeriesExpr(0.5, ref, "10m")).toContain("[10m]");
  });
  it("provider volume + read volume target router counters by provider_address", () => {
    expect(qUpstreamVolumeSeriesExpr(ref, "10m")).toContain(
      'smartrouter_requests_total{spec="ETH1",provider_address="eth-primary"}',
    );
    expect(qUpstreamReadVolumeSeriesExpr(ref, "10m")).toContain(
      'smartrouter_requests_read_total{spec="ETH1",provider_address="eth-primary"}',
    );
  });
  it("provider error rate is 1 − success/total scoped by provider_address", () => {
    const q = qUpstreamErrorRate(ref, "1d");
    expect(q.startsWith("1 - (")).toBe(true);
    expect(q).toContain('{spec="ETH1",provider_address="eth-primary"}');
  });
  // MAG-5194: the router counts an answer that carried a node error as a success,
  // so an upstream answering every relay with one read 0% errors. Its node
  // errors come off the successes; a router with none has no series, and
  // `or vector(0)` keeps the rate rather than dropping it.
  it("an upstream's success rate takes its node errors off the router's successes", () => {
    const sel = '{spec="ETH1",provider_address="eth-primary"}';
    const avail = qUpstreamAvailability(ref, "1d");
    expect(avail).toBe(
      `clamp((sum(increase(smartrouter_requests_success_total${sel}[86400s])) - (sum(increase(smartrouter_node_errors_total${sel}[86400s])) or vector(0))) / sum(increase(smartrouter_requests_total${sel}[86400s])), 0, 1)`,
    );
    expect(qUpstreamErrorRate(ref, "1d")).toBe(`1 - (${avail})`);
  });
  it("the roster reads node errors and reads answered with a result per upstream and chain", () => {
    expect(qUpstreamNodeErrors("1d", "ETH1")).toBe(
      'sum by (provider_address, spec) (increase(smartrouter_node_errors_total{spec="ETH1"}[86400s]))',
    );
    expect(qUpstreamResults("1d", "ETH1")).toBe(
      'round(sum by (provider_address, spec) (increase(smartrouter_node_results_total{spec="ETH1"}[86400s])))',
    );
  });
  it("never selects an upstream by name alone — a name spans every chain it serves", () => {
    const queries = [
      qEndpointLatencyQuantile(0.5, ref),
      qEndpointLatencySeriesExpr(0.5, ref, "1m"),
      qUpstreamVolumeSeriesExpr(ref, "1m"),
      qUpstreamReadVolumeSeriesExpr(ref, "1m"),
      qUpstreamErrorRate(ref),
      qEndpointBlockLagSeriesExpr(ref),
    ];
    for (const q of queries) {
      expect(q).not.toMatch(/\{(endpoint_id|provider_address)="eth-primary"\}/);
    }
  });
});

describe("health / lag / score / gauge builders", () => {
  it("block lag joins spec-max against each endpoint", () => {
    const q = qBlockLagByEndpoint("ETH1");
    expect(q).toContain("max by (spec) (rpc_endpoint_latest_block");
    expect(q).toContain("on(spec) group_right()");
  });
  it("single-endpoint block-lag series subtracts max()s", () => {
    expect(qEndpointBlockLagSeriesExpr({ spec: "ETH1", endpointId: "eth-primary" })).toBe(
      'max(rpc_endpoint_latest_block{spec="ETH1"}) - max(rpc_endpoint_latest_block{spec="ETH1",endpoint_id="eth-primary"})',
    );
  });
  it("chain-down is a bool comparison on the spec min of the blocked gauge", () => {
    expect(qChainDown()).toBe("min by (spec) (smartrouter_csm_provider_blocked) == bool 1");
  });
  it("score expressions target both scopes", () => {
    expect(qScoreExpr("composite", "ETH1", "eth-primary")).toBe(
      'avg(rpc_endpoint_selection_score{spec="ETH1",endpoint_id="eth-primary",score_type="composite"})',
    );
    expect(qOptimizerScore("composite", "ETH1")).toBe(
      'avg(rpc_optimizer_selection_score{spec="ETH1",score_type="composite"})',
    );
  });
  it("keeps optimizer scores per endpoint, unaggregated and un-typed", () => {
    // The roster needs one row per (endpoint_id, score_type), so unlike
    // qOptimizerScore this must NOT average and must NOT pin a score_type.
    expect(qOptimizerScoresByEndpoint("ETH1")).toBe(
      'rpc_optimizer_selection_score{spec="ETH1"}',
    );
    expect(qOptimizerScoresByEndpoint()).toBe("rpc_optimizer_selection_score");
  });
  it("reads poll outcomes per endpoint from the tracker's own counters", () => {
    // These are what an upstream with zero relays still reports — the router
    // polls every configured endpoint whether or not it routes to it.
    expect(qEndpointPolls("ok", "ETH1", "1d")).toBe(
      'sum by (endpoint_id, spec) (increase(rpc_endpoint_fetch_latest_success{spec="ETH1"}[86400s]))',
    );
    expect(qEndpointPolls("failed", "ETH1", "1d")).toBe(
      'sum by (endpoint_id, spec) (increase(rpc_endpoint_fetch_latest_fails{spec="ETH1"}[86400s]))',
    );
    // Success and failure must read DIFFERENT families — one typo here and a
    // failing upstream reports as a passing one.
    expect(qEndpointPolls("ok", undefined, "1d")).not.toBe(
      qEndpointPolls("failed", undefined, "1d"),
    );
  });
  it("polls per step per endpoint, on the availability line's rate range", () => {
    expect(qPerEndpointPollsSeriesExpr("ok", "ETH1", "15s")).toBe(
      'sum by (endpoint_id) (increase(rpc_endpoint_fetch_latest_success{spec="ETH1"}[1m]))',
    );
    expect(qPerEndpointPollsSeriesExpr("failed", "ETH1", "4h")).toBe(
      'sum by (endpoint_id) (increase(rpc_endpoint_fetch_latest_fails{spec="ETH1"}[4h]))',
    );
  });
  it("failed tries per upstream: relays minus successes, every try failed where no success was ever counted", () => {
    const tot = 'sum by (provider_address) (rate(smartrouter_requests_total{spec="ETH1"}[1m]))';
    const ok = 'sum by (provider_address) (rate(smartrouter_requests_success_total{spec="ETH1"}[1m]))';
    expect(qPerUpstreamFailedRpsExpr("15s", "ETH1", "30m")).toBe(`clamp_min(${tot} - (${ok} or ${tot} * 0), 0)`);
  });
  it("consistency caught reads the FAILED counter — success = checks that passed", () => {
    expect(qConsistencyCaught("1d")).toBe(
      "round(sum(increase(smartrouter_consistency_failed_total[86400s])))",
    );
  });
  it("client request counts read the latency-histogram _count", () => {
    expect(qClientRequestsTotal("ETH1", "1d")).toBe(
      'round(sum(increase(smartrouter_end_to_end_latency_milliseconds_count{spec="ETH1"}[86400s])))',
    );
    expect(qClientRequestsBy("function", "1d")).toBe(
      "round(sum by (function) (increase(smartrouter_end_to_end_latency_milliseconds_count[86400s])))",
    );
  });
  it("per-method p95 groups the histogram by its `function` label", () => {
    expect(qMethodLatencyQuantile(0.95, "1d", "ETH1")).toBe(
      'histogram_quantile(0.95, sum by (function, le) (rate(smartrouter_end_to_end_latency_milliseconds_bucket{spec="ETH1"}[86400s])))',
    );
  });
  it("csm gauge probe matches the four csm series", () => {
    const q = qCsm();
    for (const m of [
      "smartrouter_csm_blocked_providers",
      "smartrouter_csm_blocked_backup_providers",
      "smartrouter_csm_reported_providers",
      "smartrouter_csm_sticky_sessions",
    ]) {
      expect(q).toContain(m);
    }
  });
  it("presence probes count the metric by name", () => {
    expect(qPresence("smartrouter_retries_total")).toBe(
      'count({__name__="smartrouter_retries_total"})',
    );
  });
});

describe("block tips", () => {
  it("block rate reads the per-endpoint gauge, not the coarse router one", () => {
    expect(qBlockRateBySpec()).toBe(
      "max by (spec) (deriv(rpc_endpoint_latest_block[15m]))",
    );
    expect(qBlockRateBySpec("ETH1")).toContain('rpc_endpoint_latest_block{spec="ETH1"}');
  });

  it("best tip is the chain's highest upstream block", () => {
    expect(qBestTipBySpec()).toBe("max by (spec) (rpc_endpoint_latest_block)");
  });

  it("router tips split by the scope label AND the interface", () => {
    expect(qRouterTips("service")).toBe(
      "max by (service, spec, apiInterface) (smartrouter_latest_block)",
    );
  });

  it("router tips degrade to the interface split when the label is unusable", () => {
    // An injected label must never produce a query Prometheus rejects.
    expect(qRouterTips("bad-label!")).toBe(
      "max by (spec, apiInterface) (smartrouter_latest_block)",
    );
    expect(qRouterTips()).toBe("max by (spec, apiInterface) (smartrouter_latest_block)");
  });

  it("upstream tips keep the interface split a per-endpoint roll-up loses", () => {
    expect(qUpstreamTips()).toBe(
      "max by (spec, endpoint_id, apiInterface) (rpc_endpoint_latest_block)",
    );
  });

  it("router refresh cadence comes from the router gauge's own changes", () => {
    expect(qRouterTipChanges("service")).toBe(
      "max by (service, spec, apiInterface) (changes(smartrouter_latest_block[15m]))",
    );
  });

  it("tip changes count over the staleness window", () => {
    expect(qTipChanges()).toBe("changes(rpc_endpoint_latest_block[15m])");
  });
});

describe("retry builders", () => {
  // Measured on a live router: a burst of 11 retries on a new method gave the
  // raw counter 11 and plain increase() 0, because the series was born at 11.
  // Then an 18-minute gap in scraping (the laptop slept): a 15m window that
  // started inside the gap read 31 - the whole total - without the day check.
  // Then a deployment with restarted pods: a zero side of `S * 0` dropped every
  // series that had stopped reporting and read under a third of the retries
  // plain increase() read; this form read them all, plus the born-in-range ones.
  it("increaseFromBirth adds a born-in-range series' first value back, but not after a gap", () => {
    const s = 'm{spec="ETH1"}';
    const held = "count(last_over_time(smartrouter_overall_health[1d] offset 60s)) > 0";
    const birth = `(((min_over_time(${s}[60s]) unless ${s} offset 60s) unless (min_over_time(${s}[60s]) >= last_over_time(${s}[1d] offset 60s))) and on () (${held}))`;
    expect(increaseFromBirth(s, "60s")).toBe(`((increase(${s}[60s]) + (${birth} or increase(${s}[60s]) * 0)) or ${birth})`);
  });

  it("increaseFromBirth counts a birth only where the store held the router the day before", () => {
    // Past the store's first sample every series looks newborn: a counter at
    // 5000 when the store began read 5241 over 90 minutes where increase() read 241.
    const q = increaseFromBirth("m", "5400s");
    expect(q).toContain("and on () (count(last_over_time(smartrouter_overall_health[1d] offset 5400s)) > 0)");
  });

  it("increaseFromBirth reads a prior window: every look-back moves by the offset", () => {
    const q = increaseFromBirth("m", "3600s", "3600s");
    expect(q).toContain("increase(m[3600s] offset 3600s)");
    expect(q).toContain("min_over_time(m[3600s] offset 3600s)");
    expect(q).toContain("unless m offset 7200s");
    expect(q).toContain("last_over_time(m[1d] offset 7200s)");
    expect(q).toContain("smartrouter_overall_health[1d] offset 7200s");
  });

  it("increaseFromBirth never needs a series to still be reporting at query time", () => {
    // `S * 0` is an instant selector: it matches only live series, and a `+`
    // with no match on one side drops the series.
    const q = increaseFromBirth("m", "3d");
    expect(q).not.toContain("or m * 0");
    expect(q).toContain("or increase(m[3d]) * 0");
  });

  it("per-method retries read the outcome's own counter, in whole requests", () => {
    expect(qRetriesByMethod("recovered", "1h", "SOLANA")).toBe(
      `round(sum by (spec, method) ${increaseFromBirth('smartrouter_retries_success_total{spec="SOLANA"}', "3600s")})`,
    );
    expect(qRetriesByMethod("failed", "1h")).toBe(
      `round(sum by (spec, method) ${increaseFromBirth("smartrouter_retries_failed_total", "3600s")})`,
    );
  });

  it("extra attempts average the histogram: sum over count", () => {
    expect(qRetryAvgExtraAttempts("1d", "ETH1")).toBe(
      `sum${increaseFromBirth('smartrouter_retry_attempts_sum{spec="ETH1"}', "86400s")} / sum${increaseFromBirth('smartrouter_retry_attempts_count{spec="ETH1"}', "86400s")}`,
    );
  });

  it("the hero's recovered retries count births the way the retry cards do, now and a window back", () => {
    // The sum of the rounded per-method rows the card adds up, so the two agree.
    expect(qRetriesTotal("recovered", "1h", "ETH1")).toBe(`sum(${qRetriesByMethod("recovered", "1h", "ETH1")})`);
    expect(qRetriesTotal("recovered", "1h", undefined, "3600s")).toBe(
      `sum(round(sum by (spec, method) ${increaseFromBirth("smartrouter_retries_success_total", "3600s", "3600s")}))`,
    );
  });

  it("the retry rate's denominator counts client requests the way the retries are counted, births included", () => {
    expect(qClientRequestsFromBirth("1h", "ETH1")).toBe(
      `round(sum${increaseFromBirth('smartrouter_end_to_end_latency_milliseconds_count{spec="ETH1"}', "3600s")})`,
    );
  });

  it("failed relays per upstream keep all-error pairs, like qErrorsBy", () => {
    const q = qErrorsByUpstream("1d", "ETH1");
    expect(q).toContain("sum by (spec, provider_address)");
    expect(q).toContain(
      'or sum by (spec, provider_address) (increase(smartrouter_requests_total{spec="ETH1"}[86400s])) * 0',
    );
    expect(q.startsWith("round(clamp_min(")).toBe(true);
  });
});

describe("an upstream against its peers", () => {
  it("latency for every endpoint of a chain keeps one series per endpoint_id, and only where it answered a request in the point's own stretch", () => {
    expect(qEndpointLatencyByEndpointSeriesExpr(0.95, "ETH1", "10m", "1m")).toBe(
      'histogram_quantile(0.95, sum by (le, endpoint_id) (rate(rpc_endpoint_end_to_end_latency_milliseconds_bucket{spec="ETH1"}[10m]))) and on (endpoint_id) (sum by (endpoint_id) (increase(rpc_endpoint_end_to_end_latency_milliseconds_bucket{spec="ETH1",le="+Inf"}[1m])) > 0)',
    );
  });

  it("on recorded series, latency is kept only where the recorded rate moved in the point's own stretch", () => {
    setRecordedReads({ from: "3h", available: true, historySeconds: 30 * 86400 });
    try {
      const q = qEndpointLatencyByEndpointSeriesExpr(0.95, "ETH1", "1h", "5m", "1d");
      expect(q).toContain('and on (endpoint_id) (sum by (endpoint_id) (max_over_time(spec_endpoint_le:rpc_endpoint_end_to_end_latency_milliseconds_bucket:rate2m15s{spec="ETH1",le="+Inf"}[5m])) > 0)');
      expect(q).not.toContain("count_over_time");
    } finally {
      setRecordedReads({ from: null, available: false });
    }
  });

  it("the tip each endpoint of a chain reports, one series per endpoint_id - the highest in each step", () => {
    expect(qEndpointTipsSeriesExpr("SOLANA", "5m")).toBe('max by (endpoint_id) (max_over_time(rpc_endpoint_latest_block{spec="SOLANA"}[5m]))');
  });

  it("requests per second for every upstream of a chain: short rates averaged over what is there, a gap left a gap", () => {
    expect(qUpstreamRpsByUpstreamSeriesExpr("ETH1", "1h", "5m", "5m")).toBe(
      'avg_over_time((sum by (provider_address) (rate(smartrouter_requests_total{spec="ETH1"}[5m])))[1h:5m]) and on (provider_address) (sum by (provider_address) (count_over_time(smartrouter_requests_total{spec="ETH1"}[5m])) > 0)',
    );
  });

  it("the router scope reaches every selector of the subquery and leaves its range alone", () => {
    const q = applyScope(qUpstreamRpsByUpstreamSeriesExpr("ETH1", "1h", "5m", "5m"), { label: "service", value: "eth-router" });
    expect(q.match(/service="eth-router"/g)).toHaveLength(2);
    expect(q).toContain(")[1h:5m])");
  });

  it("one upstream's failed tries per bucket are whole requests minus successes, never negative", () => {
    const q = qUpstreamFailedSeriesExpr({ spec: "ETH1", endpointId: "eth-tenderly" }, "10m");
    expect(q).toContain('spec="ETH1"');
    expect(q).toContain('provider_address="eth-tenderly"');
    expect(q).toMatch(/^round\(clamp_min\(sum\(\(rate\(smartrouter_requests_total\{.*\}\[615s\]\) \* 600\)\) - \(sum\(\(rate\(smartrouter_requests_success_total\{.*\}\[615s\]\) \* 600\)\) or .* \* 0\), 0\)\)$/);
  });

  it("an upstream that never succeeded still has failed tries: no success series is no successes", () => {
    const q = qUpstreamFailedSeriesExpr({ spec: "ETH1", endpointId: "eth-dead" }, "10m");
    const tot = 'sum((rate(smartrouter_requests_total{spec="ETH1",provider_address="eth-dead"}[615s]) * 600))';
    expect(q).toContain(`or ${tot} * 0)`);
  });

  it("one upstream's node-error replies per bucket read the optional family, on its own chain only", () => {
    expect(qUpstreamNodeErrorSeriesExpr({ spec: "SOLANA", endpointId: "sol-publicnode" }, "1m")).toBe(
      'round(sum((rate(smartrouter_node_errors_total{spec="SOLANA",provider_address="sol-publicnode"}[75s]) * 60)))',
    );
  });
});

describe("how a chart samples a window", () => {
  it("about 300 points whatever the window, on round steps, never finer than a scrape - and smooth", () => {
    // Each point averages a 24th of the window (four steps at least, five
    // minutes once the window holds six), a whole number of steps, built from
    // rates over a step - a minute at least.
    expect(chartSampling("1d")).toEqual({ step: "5m", stepSec: 300, lookback: "1h", lookbackSec: 3600, rateWindow: "5m", rateWindowSec: 300 });
    expect(chartSampling("1h")).toEqual({ step: "15s", stepSec: 15, lookback: "5m", lookbackSec: 300, rateWindow: "1m", rateWindowSec: 60 });
    expect(chartSampling("30m")).toMatchObject({ lookback: "5m", lookbackSec: 300 });
    expect(chartSampling("5m")).toMatchObject({ lookback: "1m", lookbackSec: 60 });
    expect(chartSampling("6h")).toEqual({ step: "2m", stepSec: 120, lookback: "16m", lookbackSec: 960, rateWindow: "2m", rateWindowSec: 120 });
    expect(chartSampling("7d")).toEqual({ step: "1h", stepSec: 3600, lookback: "7h", lookbackSec: 25200, rateWindow: "1h", rateWindowSec: 3600 });
    for (const w of ["5m", "30m", "3h", "12h", "3d", "14d", "30d"] as const) {
      const { stepSec } = chartSampling(w);
      expect(stepSec).toBeGreaterThanOrEqual(15);
      expect(WINDOWS[w].rangeSeconds / stepSec).toBeLessThanOrEqual(300);
    }
  });

  it("errors come in bars the clock names, ten minutes at least - a day is a bar per 30 minutes", () => {
    expect(errorBuckets("1d")).toEqual({ step: "30m", stepSec: 1800 });
    expect(errorBuckets("6h")).toEqual({ step: "10m", stepSec: 600 });
    expect(errorBuckets("30m")).toEqual({ step: "10m", stepSec: 600 });
    expect(errorBuckets("12h")).toEqual({ step: "30m", stepSec: 1800 });
    expect(errorBuckets("30d")).toEqual({ step: "24h", stepSec: 86400 });
    for (const w of ["5m", "6h", "3d", "7d"] as const) expect(WINDOWS[w].rangeSeconds / errorBuckets(w).stepSec).toBeLessThanOrEqual(48);
  });

  it("error bars sit on the clock: whole bars from the one the window starts in, then the one still filling", () => {
    const now = Date.UTC(2026, 8, 28, 15, 23, 32) / 1000; // 15:23:32, 30-minute bars on 1d
    const { grid, lastFull, partialSec } = bucketGrid("1d", now);
    expect(grid.stepSec).toBe(1800);
    expect(lastFull).toBe(Date.UTC(2026, 8, 28, 15, 0) / 1000);
    expect(partialSec).toBe(23 * 60 + 32);
    // The first bar starts at the boundary at or before now − 1d, and ends 30 minutes later.
    expect(grid.start).toBe(Date.UTC(2026, 8, 27, 15, 30) / 1000);
    expect(grid.end).toBe(Date.UTC(2026, 8, 28, 15, 30) / 1000);
    // 48 whole bars and the one filling.
    expect((grid.end - grid.start) / grid.stepSec + 1).toBe(49);
  });

  it("an error bar that has just closed leaves none filling", () => {
    const now = Date.UTC(2026, 8, 28, 15, 30) / 1000;
    const { grid, lastFull, partialSec } = bucketGrid("6h", now);
    expect(partialSec).toBe(0);
    expect(grid.end).toBe(lastFull);
    expect((grid.end - grid.start) / grid.stepSec + 1).toBe(36);
  });
});

// MAG-4571: range reads ended on the current second, so no two polls asked
// for the same window and no cache (ours or Mimir's) could answer one.
describe("range reads end on a step boundary", () => {
  const nows = [
    Date.UTC(2026, 8, 28, 15, 23, 32) / 1000,
    Date.UTC(2026, 8, 28, 15, 23, 32, 750) / 1000, // a fraction of a second
    Date.UTC(2026, 8, 28, 16, 0) / 1000, // exactly on a boundary
  ];

  it("every window, at its own step and at its chart step: both ends on the step, the end no later than now", () => {
    for (const w of Object.keys(WINDOWS) as (keyof typeof WINDOWS)[]) {
      for (const stepSec of [stepSeconds(w), chartSampling(w).stepSec]) {
        for (const now of nows) {
          const { start, end } = alignedBounds(WINDOWS[w].rangeSeconds, stepSec, now);
          const at = `${w} @ ${stepSec}s, now ${now}`;
          expect(start % stepSec, at).toBe(0);
          expect(end % stepSec, at).toBe(0);
          expect(end, at).toBeLessThanOrEqual(now);
          expect(now, at).toBeLessThan(end + stepSec);
          // Every window is a whole number of both its steps.
          expect(end - start, at).toBe(WINDOWS[w].rangeSeconds);
        }
      }
    }
  });

  it("stays the same for a whole step, then moves by one", () => {
    const at = Date.UTC(2026, 8, 28, 15, 0) / 1000;
    const first = alignedBounds(1800, 15, at);
    expect(alignedBounds(1800, 15, at + 14.999)).toEqual(first);
    expect(alignedBounds(1800, 15, at + 15)).toEqual({ start: first.start + 15, end: first.end + 15 });
    expect(first).toEqual({ start: at - 1800, end: at });
  });

  it("a range that is not a whole number of steps starts at the boundary before it", () => {
    // 100 s at a 30 s step ends at 13:30:00 and starts at 13:28:00, not 13:28:20.
    const now = Date.UTC(2026, 8, 28, 13, 30, 10) / 1000;
    const { start, end } = alignedBounds(100, 30, now);
    expect(end).toBe(Date.UTC(2026, 8, 28, 13, 30) / 1000);
    expect(start).toBe(Date.UTC(2026, 8, 28, 13, 28) / 1000);
  });
});

describe("grouped per-chain reads (MAG-4294)", () => {
  it("qPerSpecHealth reads the spec-labelled blocked gauge, one row per chain", () => {
    expect(qPerSpecHealth()).toBe("1 - min by (spec) (smartrouter_csm_provider_blocked)");
    expect(qPerSpecHealth("ETH1")).toBe('1 - min by (spec) (smartrouter_csm_provider_blocked{spec="ETH1"})');
  });
});

describe("grouped chain-level reads (MAG-4295)", () => {
  const perTarget = ["spec", "service"] as const;

  it("reads the seven chain-level figures per chain", () => {
    expect(qGroupedClientRequests(["spec"], "30m")).toBe(
      "sum by (spec) (increase(smartrouter_end_to_end_latency_milliseconds_count[1800s]))",
    );
    expect(qGroupedAvailability(["spec"], "30m")).toBe(
      "clamp_max(sum by (spec) (increase(smartrouter_requests_success_total[1800s])) / sum by (spec) (increase(smartrouter_requests_total[1800s])), 1)",
    );
    expect(qGroupedLatencyQuantile(0.95, ["spec"], "30m")).toBe(
      "histogram_quantile(0.95, sum by (spec, le) (rate(smartrouter_end_to_end_latency_milliseconds_bucket[1800s])))",
    );
    expect(qGroupedQos(["spec"])).toBe('avg by (spec) (rpc_endpoint_selection_score{score_type="composite"})');
    expect(qGroupedHealth(["spec"])).toBe("1 - min by (spec) (smartrouter_csm_provider_blocked)");
    expect(qGroupedLatestBlock(["spec"])).toBe("max by (spec) (smartrouter_latest_block)");
    expect(qGroupedUpstreams(["spec"])).toBe(
      'count by (spec, endpoint_id) (label_replace(smartrouter_csm_provider_blocked, "endpoint_id", "$1", "provider_address", "(.*)"))',
    );
  });

  it("keeps the scrape-target label beside the chain for per-router rows", () => {
    expect(qGroupedClientRequests(perTarget, "30m")).toBe(
      "sum by (spec, service) (increase(smartrouter_end_to_end_latency_milliseconds_count[1800s]))",
    );
    expect(qGroupedLatencyQuantile(0.95, perTarget, "30m")).toBe(
      "histogram_quantile(0.95, sum by (spec, service, le) (rate(smartrouter_end_to_end_latency_milliseconds_bucket[1800s])))",
    );
    expect(qGroupedUpstreams(perTarget)).toBe(
      'count by (spec, service, endpoint_id) (label_replace(smartrouter_csm_provider_blocked, "endpoint_id", "$1", "provider_address", "(.*)"))',
    );
  });

  it("the per-spec health reader is the grouped one by spec", () => {
    expect(qPerSpecHealth("ETH1")).toBe(qGroupedHealth(["spec"], "ETH1"));
  });
});

// A rate needs two samples in its range, and the store scrapes every 15 seconds:
// a range of one 15-second step holds one.
describe("short drawing steps", () => {
  const ref = { endpointId: "eth-primary", spec: "ETH1" };

  it("rateRange: the step itself, never less than a minute", () => {
    expect(MIN_RATE_RANGE_SEC).toBe(60);
    expect(rateRange("15s")).toBe("1m");
    expect(rateRange("30s")).toBe("1m");
    expect(rateRange("1m")).toBe("1m");
    expect(rateRange("5m")).toBe("5m");
    expect(rateRange("1h")).toBe("1h");
  });

  it("no series builder reads less than a minute at a short step", () => {
    for (const step of ["15s", "30s"]) {
      const exprs = [
        qClientRpsSeriesExpr(step, "ETH1"),
        qAvailabilitySeriesExpr(step, "ETH1"),
        qErrorRateSeriesExpr(step, "ETH1"),
        qErrorCountSeriesExpr(step, "ETH1"),
        qRpsSeriesExpr(step, "ETH1"),
        qLatencySeriesExpr(0.95, step, "ETH1"),
        qPerSpecLatencySeriesExpr(0.95, step),
        qPerUpstreamRpsExpr(step, "ETH1"),
        qPerSpecRpsExpr(step),
        qBackupShareExpr("ETH1", ["eth-primary"], step),
        qEndpointLatencySeriesExpr(0.95, ref, step),
        qUpstreamVolumeSeriesExpr(ref, step),
        qUpstreamReadVolumeSeriesExpr(ref, step),
        qUpstreamFailedSeriesExpr(ref, step),
        qUpstreamNodeErrorSeriesExpr(ref, step),
        qEndpointTipsSeriesExpr("ETH1", step),
      ];
      for (const e of exprs) expect(e, e).not.toMatch(/\[(15|30)s\]/);
    }
  });

  it("a count reads m steps and one scrape, so a counter step lands in exactly m points at every phase", () => {
    const windows = Object.keys(WINDOWS) as (keyof typeof WINDOWS)[];
    const steps = new Set(windows.flatMap((w) => [WINDOWS[w].step, chartSampling(w).step, errorBuckets(w).step]));
    for (const step of steps) {
      const range = countRangeSec(step);
      expect((range - 15) / durationSeconds(step), step).toBe(countPointsPerStep(step));
      expect(range, step).toBeGreaterThanOrEqual(MIN_RATE_RANGE_SEC);
    }
    expect(["15s", "30s", "1m", "2m", "10m"].map((st) => countRangeSec(st))).toEqual([60, 75, 75, 135, 615]);
    expect(["15s", "30s", "1m"].map((st) => countPointsPerStep(st))).toEqual([3, 2, 1]);
  });

  it("a point is the rate over its range times the step, so the points add up to the counter's delta", () => {
    expect(qErrorCountSeriesExpr("15s")).toContain("(rate(smartrouter_requests_total[60s]) * 15)");
    expect(qErrorCountSeriesExpr("30s")).toContain("(rate(smartrouter_requests_total[75s]) * 30)");
    expect(qErrorCountSeriesExpr("10m")).toBe(
      "round(clamp_min(sum((rate(smartrouter_requests_total[615s]) * 600)) - sum((rate(smartrouter_requests_success_total[615s]) * 600)), 0))",
    );
  });

  it("rounds only where a point holds whole counts: below a minute each counter step is shared by several points", () => {
    for (const step of ["15s", "30s"]) {
      expect(qErrorCountSeriesExpr(step), step).not.toMatch(/^round\(/);
      expect(qUpstreamFailedSeriesExpr(ref, step), step).not.toMatch(/^round\(/);
      expect(qUpstreamNodeErrorSeriesExpr(ref, step), step).not.toMatch(/^round\(/);
    }
    for (const step of ["1m", "10m"]) {
      expect(qErrorCountSeriesExpr(step), step).toMatch(/^round\(/);
      expect(qUpstreamFailedSeriesExpr(ref, step), step).toMatch(/^round\(/);
      expect(qUpstreamNodeErrorSeriesExpr(ref, step), step).toMatch(/^round\(/);
    }
  });

  it("a single read (the error bar still filling) covers its own seconds and one scrape, never the bar before it", () => {
    expect(countPointsPerStep("37s", true)).toBe(1);
    expect(countRangeSec("37s", true)).toBe(52);
    const failed = qUpstreamFailedSeriesExpr(ref, "37s", undefined, true);
    expect(failed).toMatch(/^round\(/);
    expect(failed).toContain('{spec="ETH1",provider_address="eth-primary"}[52s]) * 37)');
    expect(qUpstreamNodeErrorSeriesExpr(ref, "37s", true)).toContain("[52s]) * 37)");
  });
});

describe("incident reads", () => {
  it("count failed tries and error replies per chain and provider, one count per step", () => {
    expect(qFailedTriesBySpecProvider("300s")).toBe("sum by (spec, provider_address) (increase(smartrouter_requests_failed_total[300s]))");
    expect(qErrorRepliesBySpecProvider("60s")).toBe("sum by (spec, provider_address) (increase(smartrouter_node_errors_total[60s]))");
  });

  // The three reasons the router ends as PROTOCOL_HASH_CONSENSUS_ERROR; too few answers or providers are not disagreements.
  it("count cross-validation failures per chain and method, and outvoted providers over the window from the counter's birth", () => {
    expect(qDisagreementsBySpecMethod("300s")).toBe('sum by (spec, method) (increase(smartrouter_cross_validation_failures_total{reason=~"no-agreement|diversity-unmet|group-quorum-unmet"}[300s]))');
    expect(qDisagreementsBySpecMethod("60s", "ETH1")).toBe('sum by (spec, method) (increase(smartrouter_cross_validation_failures_total{reason=~"no-agreement|diversity-unmet|group-quorum-unmet",spec="ETH1"}[60s]))');
    const q = qOutvotedBySpecProvider("1800s", "ETH1");
    expect(q.startsWith("sum by (spec, provider_address) (")).toBe(true);
    expect(q).toContain('smartrouter_cross_validation_provider_disagreements_total{spec="ETH1"}[1800s]');
    expect(q).toContain("min_over_time(");
  });

  it("read one chain's series when given its spec, quoted so no value closes the matcher", () => {
    expect(qFailedTriesBySpecProvider("300s", "ETH1")).toBe('sum by (spec, provider_address) (increase(smartrouter_requests_failed_total{spec="ETH1"}[300s]))');
    expect(qErrorRepliesBySpecProvider("60s", "ETH1")).toBe('sum by (spec, provider_address) (increase(smartrouter_node_errors_total{spec="ETH1"}[60s]))');
    expect(qFailedTriesBySpecProvider("60s", 'X"} or vector(1) #')).toBe('sum by (spec, provider_address) (increase(smartrouter_requests_failed_total{spec="X\\"} or vector(1) #"}[60s]))');
    expect(qFailedTriesBySpecProvider("60s", "")).toBe("sum by (spec, provider_address) (increase(smartrouter_requests_failed_total[60s]))");
  });

  it("count failed tries from the recorded relays per provider: total minus success, a count per step", () => {
    const tot = `sum by (spec, provider_address) (sum_over_time(${RECORDED.requestsByProvider}[1800s]))`;
    const ok = `sum by (spec, provider_address) (sum_over_time(${RECORDED.successByProvider}[1800s]))`;
    expect(qFailedTriesBySpecProviderRecorded("1800s")).toBe(`round(clamp_min((${tot} - (${ok} or ${tot} * 0)) * 60, 0))`);
  });

  it("read a provider with no success series as failing every try - the `or` branch", () => {
    // `ok or tot * 0`: where the success sum has no series for a chain and
    // provider, the total's own labels answer 0, so the difference is the total.
    const expr = qFailedTriesBySpecProviderRecorded("1800s", "ETH1");
    const tot = `sum by (spec, provider_address) (sum_over_time(${RECORDED.requestsByProvider}{spec="ETH1"}[1800s]))`;
    expect(expr).toContain(`(sum by (spec, provider_address) (sum_over_time(${RECORDED.successByProvider}{spec="ETH1"}[1800s])) or ${tot} * 0)`);
    expect(expr.startsWith(`round(clamp_min((${tot} - (`)).toBe(true);
  });

  it("mirror the recorded failed-relays reader the Errors hotspots use, over a step instead of the window", () => {
    setRecordedReads({ from: "3h", available: true, historySeconds: 40 * 86_400 });
    try {
      expect(qErrorsByUpstream("30d", "ETH1").replaceAll("[2592000s]", "[1800s]")).toBe(qFailedTriesBySpecProviderRecorded("1800s", "ETH1"));
    } finally {
      setRecordedReads({ from: null, available: false });
    }
  });

  it("read one chain's recorded series when given its spec, quoted so no value closes the matcher", () => {
    expect(qFailedTriesBySpecProviderRecorded("1800s", 'X"} or vector(1) #')).toContain('{spec="X\\"} or vector(1) #"}[1800s]');
    expect(qFailedTriesBySpecProviderRecorded("1800s", "")).toBe(qFailedTriesBySpecProviderRecorded("1800s"));
  });

  it("count the recorded samples per step, the most any series of the chain has", () => {
    expect(qRecordedSamplesPerStep("1800s")).toBe(`max(count_over_time(${RECORDED.requestsByProvider}[1800s]))`);
    expect(qRecordedSamplesPerStep("1800s", "ETH1")).toBe(`max(count_over_time(${RECORDED.requestsByProvider}{spec="ETH1"}[1800s]))`);
  });
});
