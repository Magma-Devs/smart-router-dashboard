"use client";

/* Endpoint detail sheet — ported from the design prototype
 * (page-endpoints.jsx EndpointDetailSheet). SELF-HOSTED REALITY:
 *  · URLs are the local listen port (http/ws://localhost:<port>) plus each
 *    upstream node's urls under "Served by", each with the add-ons the
 *    config declares on it;
 *  · it shows only what the config holds, read-only: nothing here can be edited,
 *    and a token is not a thing this deployment has. */

import { useId, useMemo } from "react";
import { buildChainMetaByIndex } from "@sr/shared";
import { labelStyle } from "@/lib/styles";
import { ChainBadge } from "@/components/gateway/ChainBadge";
import { DialogLayer } from "@/components/gateway/DialogLayer";
import { ExplorerHomeLink } from "@/components/gateway/ExplorerLink";
import { CapabilityTags, capabilitiesOf } from "@/components/gateway/CapabilityTags";
import {
  IfaceTag,
  UrlBlock,
  epHasWs,
  epHttpUrl,
  epLocalWs,
  epWsUrl,
  type EndpointRowModel,
} from "@/components/endpoints/bits";

interface NodeUrl { host: string; addons: string[] }
interface NodeGroup { name: string; isBackup: boolean; urls: NodeUrl[] }

export function EndpointDetailSheet({ open, ep, onClose }: {
  open: boolean;
  ep: EndpointRowModel | null;
  onClose: () => void;
}) {
  const titleId = useId();

  /* One entry per upstream node, each of its urls with the add-ons declared
     on THAT url. The config declares them per url, so one upstream can list
     archive on its https url and nothing on its wss one - merging them per
     upstream would claim archive for both. */
  const nodeGroups = useMemo<NodeGroup[]>(() => {
    const m = new Map<string, NodeGroup>();
    for (const n of ep?.nodes ?? []) {
      let g = m.get(n.name);
      if (!g) { g = { name: n.name, isBackup: n.isBackup, urls: [] }; m.set(n.name, g); }
      if (!n.urlHost) continue;
      const u = g.urls.find((x) => x.host === n.urlHost);
      if (u) u.addons = [...new Set([...u.addons, ...n.addons])];
      else g.urls.push({ host: n.urlHost, addons: [...n.addons] });
    }
    return [...m.values()];
  }, [ep]);

  if (!open || !ep) return null;

  const chain = buildChainMetaByIndex(ep.spec);
  const httpUrl = epHttpUrl(ep);
  // WS pairing: the SAME address as the HTTP one, path-scoped — the router
  // serves the upgrade on the interface's own listener, so there is no
  // separate ws host or port to look up.
  const wsUrl = epWsUrl(ep);

  return (
    <DialogLayer
      backdropClassName="gw-sheet-bg gw-sheet-bg--center"
      panelClassName="gw-sheet gw-sheet--wide gw-sheet--center"
      // Wider than the sheet's 560: each upstream's urls run with their
      // add-ons beside them.
      panelStyle={{ width: "min(640px, 100%)" }}
      onDismiss={onClose}
      labelledBy={titleId}
    >

      {/* Head */}
      <div className="gw-sheet__head">
        <div style={{ display: "flex", alignItems: "flex-start", gap: 10, flex: 1, minWidth: 0 }}>
          <ExplorerHomeLink spec={ep.spec}><ChainBadge spec={ep.spec} size={30} /></ExplorerHomeLink>
          <div style={{ minWidth: 0 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, minHeight: 30 }}>
              <p className="gw-sheet__title" style={{ margin: 0 }} id={titleId}>{chain.name}</p>
              <IfaceTag id={ep.iface} />
            </div>
          </div>
        </div>
        <button data-track="endpoint_sheet.close_button" className="gw-btn gw-btn--ghost" style={{ padding: 5, flexShrink: 0 }} onClick={onClose} aria-label="Close">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>
      </div>

      {/* Body */}
      <div className="gw-sheet__body" style={{ display: "grid", gap: 14, alignContent: "start" }}>

        {/* URLs + Upstreams */}
        <div>
          <div style={{ ...labelStyle, marginBottom: 7 }}>Endpoint URL</div>
          <div style={{ display: "grid", gap: 5 }}>
            {httpUrl === null ? (
              <div style={{ fontSize: 12, color: "var(--text-3)" }}>
                No routable address in the mounted config - no local listen port, and no
                Gateway to publish this router.
              </div>
            ) : ep.iface === "websocket" && ep.port !== null ? (
              <UrlBlock label="WebSocket" url={epLocalWs(ep.port, ep.iface)} />
            ) : (
              <UrlBlock label="HTTP POST" url={httpUrl} />
            )}
            {/* Every jsonrpc / tendermintrpc listener answers the ws
                upgrade, whatever the mounted values declare — so the pair
                is shown on all of them, not only where a ws upstream is
                configured. */}
            {ep.iface !== "websocket" && epHasWs(ep) && wsUrl !== null && (
              <UrlBlock label={wsUrl.startsWith("wss://") ? "WSS" : "WebSocket"} url={wsUrl} />
            )}
          </div>

          {/* Participating upstreams */}
          <div style={{ marginTop: 12 }}>
            <div style={{ ...labelStyle, marginBottom: 7 }}>Served by</div>
            {/* The config's upstream nodes, one line per url
                 with that url's add-ons. No health tag: the router's
                 per-provider state (smartrouter_csm_provider_blocked) says
                 only whether the router took the provider out, so a url
                 nobody routes to would read Operational however broken. No
                 interface chip either - it repeated the sheet's own.
                 minmax(0, 1fr): an auto column grows to the widest line
                 that can't wrap and pushes the rows past the sheet's edge. */}
              <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 6 }}>
                {nodeGroups.length === 0 ? (
                  <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 11px", borderRadius: 7,
                    background: "color-mix(in srgb, var(--err) 5%, transparent)", border: "1px solid color-mix(in srgb, var(--err) 18%, transparent)" }}>
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="var(--err)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                    <span style={{ fontSize: 12, color: "var(--err)" }}>No providers - endpoint will return errors.</span>
                  </div>
                ) : (
                  nodeGroups.map((n) => (
                    <div key={n.name} style={{ padding: "9px 12px 10px", borderRadius: 6, background: "var(--hover)", border: "1px solid var(--line)" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <span title={n.name} style={{ fontSize: 12.5, fontWeight: 600, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{n.name}</span>
                        {n.isBackup && <span style={{ fontSize: 12, color: "var(--text-3)" }}>backup</span>}
                      </div>
                      {n.urls.length > 0 && (
                        <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 5, marginTop: 8 }}>
                          {n.urls.map((u) => {
                            // Every add-on the url declares, not just the
                            // four the lists show.
                            const caps = capabilitiesOf({ addons: u.addons, includeUnknown: true });
                            return (
                              <div key={u.host} style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: "4px 12px" }}>
                                {/* A url too long for the row wraps rather than being cut. */}
                                <span className="gw-mono" style={{ flex: "1 1 220px", minWidth: 0, fontSize: 11, color: "var(--text-2)", wordBreak: "break-all" }}>{u.host}</span>
                                {caps.length > 0 && <CapabilityTags capabilities={caps} />}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
          </div>
        </div>

      </div>

      {/* Foot — endpoints come from the read-only mounted config, so there
          is no delete action; edit the values file to remove one. */}
      <div className="gw-sheet__foot">
        <span style={{ fontSize: 11, color: "var(--text-4)", flex: 1 }}>Defined in the mounted values file · read-only</span>
        <button data-track="endpoint_sheet.done_button" className="gw-btn" onClick={onClose}>Close</button>
      </div>

    </DialogLayer>
  );
}
