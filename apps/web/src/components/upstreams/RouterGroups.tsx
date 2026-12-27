"use client";

/* Router grouping for the Upstreams page — one directory, a group per router in
 * the mounted values file, a line per (router × interface) endpoint it publishes.
 *
 * This is the former standalone Endpoints page (page-endpoints.jsx
 * EndpointsPage), folded in as the roster's third grouping: the page already
 * carved the same config three ways in prose ("who serves this chain", "what
 * does this upstream serve"), and "what does this router publish" was the one
 * living on its own tab. Rows read exactly as they did there — same iface tag,
 * capability chips, address resolution, Try-now console and detail sheet — so
 * moving the surface changed nothing about it.
 *
 * SELF-HOSTED REALITY: an "endpoint" is one (router × interface) surface; its
 * address is the published gateway URL, else the local listen port. JWT suffix
 * / last-used are Magma-Cloud data, so they have no column here. */

import { useMemo, useState } from "react";
import {
  buildChainMetaByIndex,
  type ChainMetrics,
  type HealthState,
  type RouterTopology,
} from "@sr/shared";
import { namesTestnet } from "@/components/upstreams/catalog";
import { useApi } from "@/hooks/use-api";
import { ChainBadge } from "@/components/gateway/ChainBadge";
import { ExplorerHomeLink } from "@/components/gateway/ExplorerLink";
import { CopyButton } from "@/components/gateway/CopyButton";
import { CapabilityTags, capabilitiesOf } from "@/components/gateway/CapabilityTags";
import { useFilters } from "@/components/gateway/FiltersProvider";
import {
  IfaceTag,
  buildEndpointRows,
  epAddons,
  epDisplayHost,
  epHasWs,
  epHasWsUpstream,
  epHttpUrl,
  epWsUrl,
  upstreamCount,
  type EndpointRowModel,
} from "@/components/endpoints/bits";
import { EndpointDetailSheet } from "@/components/endpoints/EndpointDetailSheet";
import { TryNowButton } from "@/components/try-me/try-now-button";

interface RouterGroup {
  routerId: string;
  spec: string;
  network: string;
  rows: EndpointRowModel[];
}

export function RouterGroups({
  routers,
  search,
  netFilter,
  chainFilter,
  routerFilter,
}: {
  routers: RouterTopology[];
  /** Page-level filters, applied to the rows this grouping renders. */
  search: string;
  netFilter: "all" | "mainnet" | "testnet";
  /** Spec label from the page's chain picker; null = every chain. */
  chainFilter: string | null;
  /** Config router id from the page's router picker; null = every router. */
  routerFilter: string | null;
}) {
  const { timeWindow, scopeQ } = useFilters();
  // Health per spec — threaded into the Try-now drawer's status tag (omitted
  // when a chain has no live metrics; never a hardcoded status). Reads the
  // page's shared window, like every other health figure.
  const chainMetrics = useApi<{ chains: ChainMetrics[] }>(`/api/metrics/chains?window=${timeWindow}${scopeQ}`, 60000);

  const [detailId, setDetailId] = useState<string | null>(null);
  const [hoverId, setHoverId] = useState<string | null>(null);

  const endpoints = useMemo(() => buildEndpointRows(routers), [routers]);
  const healthBySpec = useMemo(() => {
    const map = new Map<string, HealthState>();
    for (const c of chainMetrics.data?.chains ?? []) map.set(c.spec, c.health);
    return map;
  }, [chainMetrics.data]);

  const groups = useMemo<RouterGroup[]>(() => {
    const filtered = endpoints.filter((ep) => {
      const c = buildChainMetaByIndex(ep.spec);
      const host = epHttpUrl(ep) ?? "";
      const q = search.trim().toLowerCase();
      const matchSearch = !q ||
        c.name.toLowerCase().includes(q) ||
        ep.spec.toLowerCase().includes(q) ||
        host.toLowerCase().includes(q) ||
        ep.iface.toLowerCase().includes(q);
      // Mainnet/testnet comes from the chain map (ep.network is the lowercased
      // spec index, never literally "mainnet"/"testnet").
      const matchNet =
        netFilter === "all" ||
        (netFilter === "mainnet" ? c.mainnet : !c.mainnet);
      const matchChain = chainFilter === null || ep.spec === chainFilter;
      const matchRouter = routerFilter === null || ep.routerId === routerFilter;
      return matchSearch && matchNet && matchChain && matchRouter;
    });
    const map = new Map<string, RouterGroup>();
    filtered.forEach((ep) => {
      let g = map.get(ep.routerId);
      if (!g) {
        g = { routerId: ep.routerId, spec: ep.spec, network: ep.network, rows: [] };
        map.set(ep.routerId, g);
      }
      g.rows.push(ep);
    });
    return [...map.values()];
  }, [endpoints, search, netFilter, chainFilter, routerFilter]);

  /* Specs served by more than one router — the config allows several routers
     on one chain (different ids/hostnames, same `network`), and those cards
     need the router id to tell them apart. */
  const duplicatedSpecs = useMemo(() => {
    const seen = new Set<string>();
    const dupes = new Set<string>();
    for (const r of routers) {
      if (seen.has(r.spec)) dupes.add(r.spec);
      seen.add(r.spec);
    }
    return dupes;
  }, [routers]);

  const liveDetail = detailId ? endpoints.find((e) => e.id === detailId) ?? null : null;

  return (
    <>
      {groups.length === 0 ? (
        <p className="lede" style={{ padding: "12px 2px" }}>No endpoints match this filter.</p>
      ) : (
        <div className="gw-card gw-dir">
          {groups.map((group) => {
            const chain = buildChainMetaByIndex(group.spec);
            return (
              <div key={group.routerId} className="gw-dir__group">
                {/* The chain, once per router. Its router id only when several
                    routers serve the SAME chain (a staging + production pair),
                    the one case where the chain's name is ambiguous. */}
                <div className="gw-dir__head">
                  <ExplorerHomeLink spec={group.spec}>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
                      <ChainBadge spec={group.spec} size={20} />
                      <span>{chain.name}</span>
                    </span>
                  </ExplorerHomeLink>
                  {duplicatedSpecs.has(group.spec) && (
                    <span className="gw-mono" style={{ fontSize: 12, fontWeight: 400, color: "var(--text-3)" }}>{group.routerId}</span>
                  )}
                  {!chain.mainnet && !namesTestnet(chain.name) && <span style={{ fontSize: 12, fontWeight: 400, color: "var(--text-3)" }}>testnet</span>}
                </div>

                {/* An endpoint per line; a click opens its sheet, hover shows
                    "Try now", which fires a live request at its address. */}
                <div className="gw-dir__rows">
                  {group.rows.map((ep) => {
                    const host = epDisplayHost(ep);
                    const url = epHttpUrl(ep);
                    const cnt = upstreamCount(ep);
                    const hovered = hoverId === ep.id;
                    return (
                      <div data-track="upstreams.endpoint_row" key={ep.id}
                        className="gw-dir__row gw-dir__row--link"
                        onClick={() => setDetailId(ep.id)}
                        onMouseEnter={() => setHoverId(ep.id)}
                        onMouseLeave={() => setHoverId((cur) => (cur === ep.id ? null : cur))}>
                        <span style={{ width: 250, flexShrink: 0, display: "inline-flex", alignItems: "center", gap: 8 }}>
                        <IfaceTag id={ep.iface} />
                        {/* Capabilities on this endpoint: the addons the
                            mounted config declares on its upstreams, plus the
                            ws chip every jsonrpc / tendermintrpc row carries
                            (its listener serves the upgrade). Nothing shown
                            when there is none. */}
                        <CapabilityTags
                          capabilities={capabilitiesOf({ addons: epAddons(ep), hasWs: epHasWs(ep) })}
                        />
                        </span>
                        <span className="gw-mono" style={{ fontSize: 12, color: "var(--text-2)", flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0 }}>
                          {host}
                        </span>
                        {/* Try now — inline request console; only when the row
                            has an address to dial (gateway URL on a helm
                            deployment, local listen port on an SR_CONFIG
                            mount). Hidden until row hover. */}
                        {url !== null && (
                          <TryNowButton
                            spec={ep.spec}
                            routerId={ep.routerId}
                            network={ep.network}
                            iface={ep.iface}
                            url={url}
                            // Same endpoint over its ws upgrade — served
                            // on every jsonrpc / tendermintrpc listener, so
                            // the drawer offers both transports there.
                            wsUrl={epHasWs(ep) ? epWsUrl(ep) : null}
                            // Subscriptions are the part that DOES need a
                            // ws upstream leg; the drawer says so when the
                            // config declares none.
                            wsUpstream={epHasWsUpstream(ep)}
                            addons={epAddons(ep)}
                            health={healthBySpec.get(ep.spec)}
                            visible={hovered}
                          />
                        )}
                        {url !== null && (
                          <span data-track="upstreams.endpoint_copy" onClick={(e) => e.stopPropagation()}>
                            <CopyButton text={url} />
                          </span>
                        )}
                        <span style={{ width: 84, textAlign: "right", fontSize: 12, flexShrink: 0, color: cnt === 0 ? "var(--err)" : "var(--text-2)" }}>
                          {cnt === 0 ? "No providers" : `${cnt} provider${cnt !== 1 ? "s" : ""}`}
                        </span>
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="var(--text-4)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}><polyline points="9 18 15 12 9 6"/></svg>
                      </div>
                    );
                  })}
                </div>

              </div>
            );
          })}
        </div>
      )}

      <EndpointDetailSheet
        open={!!liveDetail}
        ep={liveDetail}
        onClose={() => setDetailId(null)}
      />
    </>
  );
}
