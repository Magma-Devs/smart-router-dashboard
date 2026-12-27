"use client";

/* Upstreams page — ported from the design prototype (page-providers.jsx
 * ProvidersPage). SELF-HOSTED REALITY: the roster is the mounted values
 * file (GET /api/config/routers), grouped one card per config node; live
 * stats join from GET /api/metrics/upstreams (endpointId = node name).
 * All mutating flows render the full design UI with their commit buttons
 * disabled (read-only mount). */

import { useMemo, useState } from "react";
import {
  buildChainMetaByIndex,
  type UpstreamMetrics,
  type RouterConfigResponse,
  type RouterTopology,
} from "@sr/shared";
import { useApi } from "@/hooks/use-api";
import { ConfigurationNotice } from "@/components/upstreams/ConfigurationNotice";
import { ChainBadge } from "@/components/gateway/ChainBadge";
import { ExplorerHomeLink } from "@/components/gateway/ExplorerLink";
import { ChainSelect } from "@/components/gateway/ChainSelect";
import { RefreshButton } from "@/components/gateway/RefreshButton";
import { WindowSelect } from "@/components/gateway/WindowSelect";
import { RouterFilterSelect } from "@/components/gateway/RouterFilterSelect";
import { useChainFilter, useChainOptions, withMutedRows } from "@/hooks/use-chain-options";
import { useRouterFilter } from "@/hooks/use-router-options";
import { CapabilityTags, capabilitiesOf } from "@/components/gateway/CapabilityTags";
import { UpstreamLogo } from "@/components/upstreams/UpstreamLogo";
import { HealthException } from "@/components/gateway/HealthTag";
import { Skel } from "@/components/gateway/Skel";
import {
  buildUpstreamRows,
  directTargetFor,
  groupByChain,
  type UpstreamChainRow,
  type UpstreamRow,
  namesTestnet,
} from "@/components/upstreams/catalog";
import { IfaceTag, epPublicWs, ifaceServesWs } from "@/components/endpoints/bits";
import { RouterGroups } from "@/components/upstreams/RouterGroups";
import { TryNowButton } from "@/components/try-me/try-now-button";
import { useFilters } from "@/components/gateway/FiltersProvider";

/* ─────────────────────────────────────────────
   Stat strip (design: intentionally empty)
───────────────────────────────────────────── */
function StatStrip() { return null; }

/** How the roster is carved up. All three groupings render the same mounted
 *  config — only what a card is about changes: the router that publishes an
 *  endpoint, the chain it serves, or the upstream behind it. ("provider" was
 *  this last one's name before the product settled on "upstream".) */
type GroupBy = "router" | "chain" | "upstream";

/** Initial-badge fallback for unmatched (BYO) nodes — chain-colored. */
function InitialBadge({ name, size = 28 }: { name: string; size?: number }) {
  return (
    <span style={{ width: size, height: size, borderRadius: Math.round(size * 0.28), background: "var(--hover-2)", color: "var(--text-2)", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "var(--font-mono)", fontWeight: 600, fontSize: Math.round(size * 0.43), flexShrink: 0 }}>
      {name.slice(0, 1).toUpperCase()}
    </span>
  );
}

/**
 * One upstream endpoint. Shared by the chain and upstream groupings, so a row
 * reads the same whichever card it sits in — only the identity it has to spell
 * out changes: a chain card's header names the chain, so its rows name the
 * upstream (`showUpstream`); an upstream card's names the upstream, so its
 * rows name the chain (`showChain`).
 *
 * Each grouping MUST pass one of them. The url can't stand in for either: it
 * is masked to scheme+host (the path is where API keys live), so a provider
 * that serves every chain off one hostname — a gateway host,
 * `*.blockdaemon.com` — renders row after identical row without it.
 */
function EndpointRow({
  upstream,
  row,
  routers,
  showUpstream = false,
  showChain = false,
  showRouter = false,
}: {
  upstream: UpstreamRow;
  row: UpstreamChainRow;
  routers: RouterTopology[];
  showUpstream?: boolean;
  showChain?: boolean;
  /** Name the config router that declares this row — only where the card
   *  holds more than one router's rows for the SAME chain, which the chain
   *  label alone can't tell apart. */
  showRouter?: boolean;
}) {
  // Resolve this (router, interface)'s dialable address: the gateway URL a
  // Kubernetes deployment publishes, else the local listen port an SR_CONFIG
  // mount declares. The router serves WebSocket on the SAME address as the
  // base interface (no separate ws port/host), path-scoped — so a ws row
  // dials it with the -ws catalog interface, which makes the Try-me drawer
  // use its WebSocket transport.
  const rtr = routers.find((r) => r.id === row.routerId);
  const isWsRow = row.urlHost.startsWith("ws://") || row.urlHost.startsWith("wss://") || row.iface.endsWith("-ws");
  const publicUrl = rtr?.publicUrls[row.iface] ?? null;
  const localPort = rtr?.localPorts[row.iface] ?? null;
  const tryUrl = publicUrl ?? (localPort !== null ? `http://localhost:${localPort}` : null);
  // Both transports go to the drawer; a ws-flagged upstream opens on
  // WebSocket, and either can be toggled to. The upgrade rides every
  // jsonrpc / tendermintrpc listener, so what the upstream declares doesn't
  // gate it.
  const tryWsUrl = tryUrl !== null && ifaceServesWs(row.iface) ? epPublicWs(tryUrl, row.iface) : null;
  return (
    <div className="gw-dir__row">
      {/* Upstream identity — only on a chain card, whose header names the
          chain instead. */}
      {showUpstream && (
        <div className="gw-row" style={{ gap: 7, flexShrink: 0, minWidth: 150 }}>
          {upstream.catalogId
            ? <UpstreamLogo id={upstream.catalogId} size={18} />
            : <InitialBadge name={upstream.name} size={18} />}
          <span style={{ fontSize: 12, fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {upstream.name}
          </span>
        </div>
      )}
      {/* Chain identity — only on an upstream card, whose header names the
          upstream (and can name only ONE of its chains). A HARD width, not a
          minimum: this card runs to one row per chain served, and a single
          long name ("Fuel Network GraphQL") widening its own slot would step
          every column on that row out of line down a long list. The name
          ellipsises instead, with the full name + spec index on hover. */}
      {showChain && (
        <div
          className="gw-row"
          style={{ gap: 7, flexShrink: 0, width: 168 }}
          title={`${buildChainMetaByIndex(row.spec).name} · ${row.spec}`}
        >
          <ChainBadge spec={row.spec} size={18} />
          <span style={{ fontSize: 12, fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {buildChainMetaByIndex(row.spec).name}
          </span>
        </div>
      )}
      {/* Role inline. Only reserve the slot when the config actually marks a
          role (helm is_backup). */}
      {(row.role === "primary" || row.role === "backup") && (
        <span style={{ flexShrink: 0, minWidth: 64, fontSize: 12, color: "var(--text-3)" }}>{row.role}</span>
      )}
      {/* interface tag + this UPSTREAM's capabilities — its addons, plus ws
          when its own node-url is a ws(s) one (the leg subscriptions ride).
          Real config values, nothing invented. Same IfaceTag component the
          Endpoints page uses so the words are the same. */}
      <span style={{ width: 170, flexShrink: 0, display: "inline-flex", alignItems: "center", gap: 8 }}>
        {row.iface && <IfaceTag id={row.iface} />}
        <CapabilityTags
          capabilities={capabilitiesOf({
            addons: row.addons,
            hasWs: row.urlHost.startsWith("ws://") || row.urlHost.startsWith("wss://") || row.iface.endsWith("-ws"),
          })}
        />
      </span>
      <span className="gw-mono" style={{ fontSize: 12, color: "var(--text-2)", flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0 }}>{row.urlHost || "—"}</span>
      {/* The config allows several routers on one chain (a staging +
          production pair on the same `network`), and a node they both declare
          gets a row from each — identical even once the chain is named. Sits
          with the internal-path badge below rather than on the left: same job
          (telling apart rows the url can't), and the fixed left columns stay
          aligned down a long card. */}
      {showRouter && (
        <span
          className="gw-mono"
          title={`Declared by router ${row.routerId} - more than one router on this chain declares this provider`}
          style={{ fontSize: 12, whiteSpace: "nowrap", color: "var(--text-3)", flexShrink: 0 }}
        >
          {row.routerId}
        </span>
      )}
      {/* The masked host drops path + query, so a provider that pins one
          node-url per internal path (TON's v2 at the root, v3 under /api/v3)
          would render identical rows. The badge is what tells them apart. */}
      {row.internalPath && (
        <span
          className="gw-mono"
          title={`Pinned to internal path ${row.internalPath}`}
          style={{ fontSize: 12, whiteSpace: "nowrap", color: "var(--text-3)", flexShrink: 0 }}
        >
          {row.internalPath}
        </span>
      )}
      {/* Try now — opens the Try-me drawer preselecting THIS interface. Only
          when the router exposes an address for it (nothing to dial
          otherwise). */}
      {tryUrl !== null && (
        <TryNowButton
          spec={row.spec}
          routerId={row.routerId}
          network={row.network}
          iface={row.iface}
          url={tryUrl}
          wsUrl={tryWsUrl}
          initialTransport={isWsRow ? "ws" : "http"}
          addons={[...new Set(upstream.chainRows.filter((r) => r.spec === row.spec).flatMap((r) => r.addons))]}
          selectUpstream={upstream.name}
          // Lets the drawer offer "Direct to upstream" — the same request sent
          // by the api straight to THIS node-url, with the router left out.
          directTarget={directTargetFor(upstream, row)}
          // Per row: a node can be primary on one chain and backup on another,
          // and the router's pin only works for the primary pool.
          upstreamTier={row.role}
          visible
        />
      )}
    </div>
  );
}

export function UpstreamsView() {
  const config = useApi<RouterConfigResponse>("/api/config/routers", 60000);
  /* The shared window (and router scope) the metrics screens use — this page
     used to pin 1d while honouring the scope, which made it the one screen
     where the window selector's absence was a silent override. */
  const { timeWindow, setTimeWindow, scopeQ } = useFilters();
  const { chain, select: selectChain } = useChainFilter();
  /* Effective router selection — the hook drops one the chain filter excluded,
     so the cards can't be narrowed by a router the picker no longer shows. */
  const { routerId } = useRouterFilter();
  const live = useApi<{ upstreams: UpstreamMetrics[] }>(`/api/metrics/upstreams?window=${timeWindow}${scopeQ}`);

  const [unhealthyOnly, setUnhealthyOnly] = useState(false);
  const [search, setSearch] = useState("");
  const [netFilter, setNetFilter] = useState<"all" | "mainnet" | "testnet">("all");
  /* Chain filter — the Metrics page's picker, on the same shared selection, so
     narrowing there and walking here keeps the chain. */
  const chainFilter = chain ?? "all";
  /* Chain-first by default: "what serves Ethereum, and is it healthy?" is the
     question people open this page with. The router grouping - the endpoints
     a router publishes, the address to dial - and the upstream grouping answer
     the follow-up questions off the same config. */
  const [groupBy, setGroupBy] = useState<GroupBy>("router");
  const [newChainCtas, setNewChainCtas] = useState<{ chainId: string; upstreamName: string }[]>([]);

  const routers = useMemo(() => config.data?.routers ?? [], [config.data]);
  const upstreams = useMemo(
    () => buildUpstreamRows(routers, live.data?.upstreams),
    [routers, live.data],
  );
  /* Config ∪ traffic (see useChainOptions). Here it's the chains NOT in the
     mounted config that get dimmed — they can carry metrics (a values file
     edited after the fact) but this page has no endpoints or upstreams to show
     for them. */
  const { chains: chainRows } = useChainOptions();
  const chainOptions = withMutedRows(chainRows, (c) => (c.inConfig ? false : "not in config"));
  /* The chain actually filtered on. A selection that leaves the list entirely
     reads as "All chains" instead of narrowing everything to nothing — the
     same rule the router scope follows, derived rather than reset so the box
     and the cards can't disagree. */
  const activeChain =
    chainFilter !== "all" && chainOptions.some((c) => c.spec === chainFilter) ? chainFilter : null;

  const displayed = useMemo(() => {
    return upstreams.filter((pv) => {
      const matchHealth = !unhealthyOnly || pv.health === "unhealthy";
      const matchSearch = !search.trim() ||
        pv.name.toLowerCase().includes(search.toLowerCase()) ||
        pv.url.toLowerCase().includes(search.toLowerCase());
      const matchNet = netFilter === "all" || pv.networks.includes(netFilter);
      const matchChain = !activeChain || pv.chains.includes(activeChain);
      // The shared router filter — an upstream belongs to the routers whose
      // config declares it (`routerId` on each of its endpoint rows).
      const matchRouter = !routerId || pv.chainRows.some((r) => r.routerId === routerId);
      return matchHealth && matchSearch && matchNet && matchChain && matchRouter;
    });
  }, [upstreams, unhealthyOnly, search, netFilter, activeChain, routerId]);

  /* Chain grouping filters per ROW, not per upstream: a chain card survives
     when the query matches the chain itself OR any upstream serving it, so
     both "Ethereum" and "publicnode" find something. */
  const chainGroups = useMemo(() => {
    const q = search.trim().toLowerCase();
    const groups = groupByChain(upstreams).map((group) => ({
      ...group,
      rows: group.rows.filter(({ upstream, row }) =>
        (!routerId || row.routerId === routerId) &&
        (!unhealthyOnly || upstream.health === "unhealthy") &&
        (!q ||
          buildChainMetaByIndex(group.spec).name.toLowerCase().includes(q) ||
          group.spec.toLowerCase().includes(q) ||
          upstream.name.toLowerCase().includes(q) ||
          upstream.url.toLowerCase().includes(q)),
      ),
    }));
    return groups.filter((group) => {
      if (group.rows.length === 0) return false;
      if (activeChain && group.spec !== activeChain) return false;
      if (netFilter === "all") return true;
      const mainnet = buildChainMetaByIndex(group.spec).mainnet;
      return netFilter === "mainnet" ? mainnet : !mainnet;
    });
  }, [upstreams, unhealthyOnly, search, netFilter, activeChain, routerId]);

  const loading = !config.data && !config.error;
  /* With no provider's health in, "Unknown" on every one says only that the
     metrics haven't answered. */
  const healthKnown = upstreams.some((pv) => pv.health !== "unknown");
  const configurationStatus = config.data?.configuration?.status;
  const configurationProblem = configurationStatus && configurationStatus !== "ready" && configurationStatus !== "empty" ? configurationStatus : null;
  /* A failed refresh keeps the last topology on screen; the notice is for a
     page with nothing to draw, or a file the api could not read. */
  const noticeStatus = !config.data && config.error ? "request-error" : configurationProblem;
  /* Nothing to show. The router grouping renders the routers themselves, so a
     values file with routers but no upstream nodes still has endpoints to
     list — only an empty topology is empty here. */
  const nothingMounted = groupBy === "router" ? routers.length === 0 : upstreams.length === 0;

  return (
    <div className="gw-page fade-in">
      <h1 style={{ marginBottom: 20 }}>Setup</h1>

      <StatStrip />

      {/* First-upstream CTAs — one per newly-covered chain (design flow;
          unreachable on self-hosted since adds never commit) */}
      {newChainCtas.map(({ chainId, upstreamName }) => {
        const chain = buildChainMetaByIndex(chainId);
        return (
          <div key={chainId} style={{
            display: "flex", alignItems: "center", gap: 12, marginBottom: 12,
            padding: "11px 16px", borderRadius: 6,
            background: "color-mix(in srgb, var(--ok) 6%, transparent)", border: "1px solid color-mix(in srgb, var(--ok) 20%, transparent)",
          }}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--ok)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}><polyline points="20 6 9 17 4 12"/></svg>
            <ChainBadge spec={chainId} size={20} />
            <span style={{ fontSize: 13, flex: 1 }}>
              <strong>{upstreamName}</strong> is your first provider for <strong>{chain.name}</strong>.
            </span>
            <button data-track="upstreams.view_endpoints" className="gw-btn gw-btn--primary" style={{ fontSize: 12, padding: "5px 12px", flexShrink: 0 }}
              onClick={() => { setGroupBy("router"); setNewChainCtas((fc) => fc.filter((c) => c.chainId !== chainId)); }}>
              View endpoints →
            </button>
            <button data-track="upstreams.dismiss_new_chain" className="gw-btn gw-btn--ghost" style={{ padding: "4px 6px", flexShrink: 0 }}
              onClick={() => setNewChainCtas((fc) => fc.filter((c) => c.chainId !== chainId))}>
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
            </button>
          </div>
        );
      })}

      {/* search + network filter */}
      <div className="gw-row" style={{ gap: 10, marginBottom: 16 }}>
        <div style={{ position: "relative", flex: 1, maxWidth: 380 }}>
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="var(--text-3)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
            style={{ position: "absolute", left: 11, top: "50%", transform: "translateY(-50%)", pointerEvents: "none" }}>
            <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
          </svg>
          <input className="gw-input" type="search"
            placeholder={groupBy === "router" ? "Search chains, interfaces…" : groupBy === "chain" ? "Search chains, providers…" : "Search providers…"} value={search}
            onChange={(e) => setSearch(e.target.value)} style={{ paddingLeft: 32 }} />
        </div>
        {/* Chain filter — the Metrics page's picker, same shared selection. */}
        {chainOptions.length > 1 && (
          <ChainSelect
            value={activeChain ?? "all"}
            onChange={(v) => selectChain(v === "all" ? null : v)}
            chains={chainOptions}
          />
        )}
        {/* Router filter — also shared. This page is built out of the config,
            so it needs no caveat: every grouping here can name the router an
            endpoint belongs to. */}
        <RouterFilterSelect />
        <div className="gw-segctl">
          {([["all", "All"], ["mainnet", "Mainnet"], ["testnet", "Testnet"]] as const).map(([val, lbl]) => (
            <button data-track="upstreams.network_filter" key={val} className={netFilter === val ? "on" : ""} onClick={() => setNetFilter(val)}>{lbl}</button>
          ))}
        </div>
        {/* An auto margin, not a flex spacer: it takes only what the search box
            leaves, so the box fills out first - a spacer split the room evenly
            with it and cut the placeholder to "Search c". */}
        <span style={{ marginLeft: "auto" }} />
        {/* Re-fetch every panel now, ahead of the poll interval */}
        <RefreshButton />
        {/* The shared time window — the roster's health is derived from the
            metrics in it, so this page can't be the one screen that ignores
            the selector every other screen honours. */}
        <WindowSelect value={timeWindow} onChange={setTimeWindow} />
        {/* One config, three ways to carve it: by the chain an endpoint serves,
            by the router that publishes it, or by the upstream behind it. The
            default leads. */}
        <div className="gw-segctl">
          {([["chain", "By chain"], ["router", "By router"], ["upstream", "By provider"]] as const).map(([val, lbl]) => (
            <button data-track="upstreams.group_by" key={val} className={groupBy === val ? "on" : ""} onClick={() => setGroupBy(val)}>{lbl}</button>
          ))}
        </div>
      </div>

      {unhealthyOnly && (
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12, padding: "8px 14px", borderRadius: 6, background: "color-mix(in srgb, var(--warn) 6%, transparent)", border: "1px solid color-mix(in srgb, var(--warn) 18%, transparent)", fontSize: 12, color: "var(--warn)" }}>
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
          Showing unhealthy providers only -{" "}
          <button data-track="upstreams.clear_unhealthy_filter" onClick={() => setUnhealthyOnly(false)} style={{ border: "none", background: "none", color: "var(--info)", cursor: "pointer", padding: 0, fontSize: 12, fontWeight: 600, fontFamily: "inherit" }}>clear filter</button>
        </div>
      )}

      {loading ? <DirectorySkeleton /> : noticeStatus ? (
        <ConfigurationNotice status={noticeStatus} busy={config.isValidating} onRetry={() => { void config.mutate().catch(() => undefined); }} />
      ) : nothingMounted ? (
        <div className="gw-empty">
          <div className="gw-empty__icon">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--text-3)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="2" width="20" height="8" rx="2"/><rect x="2" y="14" width="20" height="8" rx="2"/><line x1="6" y1="6" x2="6.01" y2="6"/><line x1="6" y1="18" x2="6.01" y2="18"/></svg>
          </div>
          {groupBy === "router" ? (
            <>
              <h2>No endpoints yet</h2>
              <p>The configuration contains no router endpoints. Add endpoints to your router configuration, then refresh this page.</p>
            </>
          ) : (
            <>
              <h2>No providers yet</h2>
              <p>The mounted values file has no provider nodes. Add your first provider - Alchemy, Infura, QuickNode, or your own node - by editing the values file.</p>
            </>
          )}
        </div>
      ) : groupBy === "router" ? (
        <RouterGroups routers={routers} search={search} netFilter={netFilter} chainFilter={activeChain} routerFilter={routerId} />
      ) : groupBy === "chain" ? (
        <div className="gw-card gw-dir">
          {chainGroups.map((group) => {
            const chain = buildChainMetaByIndex(group.spec);
            return (
              <div key={group.spec} className="gw-dir__group">
                {/* header — the chain this card is about; the rows below name
                    the upstream instead. */}
                <div className="gw-dir__head">
                  <ExplorerHomeLink spec={group.spec}>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
                      <ChainBadge spec={group.spec} size={20} />
                      <span>{chain.name}</span>
                    </span>
                  </ExplorerHomeLink>
                  {!chain.mainnet && !namesTestnet(chain.name) && (
                    <span style={{ fontSize: 12, fontWeight: 400, color: "var(--text-3)" }}>testnet</span>
                  )}
                </div>
                <div className="gw-dir__rows">
                  {group.rows.map(({ upstream, row }, i) => (
                    <EndpointRow key={i} upstream={upstream} row={row} routers={routers} showUpstream />
                  ))}
                </div>
              </div>
            );
          })}
          {chainGroups.length === 0 && (
            <p className="lede" style={{ padding: "12px 2px" }}>No chains match this filter.</p>
          )}
        </div>
      ) : (
        <div className="gw-card gw-dir">
          {displayed.map((pv) => {
            const visibleRows = pv.chainRows.filter(
              (row) => (!activeChain || row.spec === activeChain) &&
                       (!routerId || row.routerId === routerId),
            );
            /* Which of this card's chains are declared by more than one
               router — those rows need the router named to tell them apart
               (see `showRouter`). Built from the VISIBLE rows, so a router
               the filter already excluded doesn't make a lone row look
               ambiguous. */
            const routersPerSpec = new Map<string, Set<string>>();
            for (const row of visibleRows) {
              const seen = routersPerSpec.get(row.spec);
              if (seen) seen.add(row.routerId);
              else routersPerSpec.set(row.spec, new Set([row.routerId]));
            }
            return (
              <div key={pv.id} className="gw-dir__group">
                {/* header */}
                <div className="gw-dir__head">
                  {pv.catalogId
                    ? <UpstreamLogo id={pv.catalogId} size={20} />
                    : <InitialBadge name={pv.name} size={20} />}
                  {/* No chain here: the group is about the provider, and each
                      line beside it names its own chain. */}
                  <span style={{ minWidth: 0 }}>
                    <span style={{ display: "block", overflow: "hidden", textOverflow: "ellipsis" }}>{pv.name}</span>
                    {healthKnown && <span style={{ fontWeight: 400 }}><HealthException health={pv.health} /></span>}
                  </span>
                </div>
                {/* endpoint rows, one per (chain, upstream endpoint) served —
                    narrowed to the picked chain, so a card never lists chains
                    the filter excludes. Each names its chain: the header can
                    only name one, and the masked url names none. */}
                <div className="gw-dir__rows">
                  {visibleRows.map((row, i) => (
                    <EndpointRow
                      key={i}
                      upstream={pv}
                      row={row}
                      routers={routers}
                      showChain
                      showRouter={(routersPerSpec.get(row.spec)?.size ?? 0) > 1}
                    />
                  ))}
                </div>
              </div>
            );
          })}
          {displayed.length === 0 && (
            <p className="lede" style={{ padding: "12px 2px" }}>No providers match this filter.</p>
          )}
        </div>
      )}

    </div>
  );
}

/** The directory's shape while the config is read. */
function DirectorySkeleton() {
  return (
    <div className="gw-card gw-dir" aria-busy="true" aria-label="Loading the setup">
      {[2, 1, 2, 1, 1].map((rows, i) => (
        <div key={i} className="gw-dir__group">
          <div className="gw-dir__head"><Skel w={20} h={20} r={10} /><Skel w={104} h={10} /></div>
          <div className="gw-dir__rows">
            {Array.from({ length: rows }, (_, k) => (
              <div key={k} className="gw-dir__row"><Skel w={96} h={10} /><Skel w="40%" h={10} /></div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
