"use client";

/* PMRoster — every upstream matching the filters, key health at a glance.
 * Ported verbatim from the design prototype (page-provider-metrics.jsx
 * PMRoster); rows are live /api/metrics/upstreams. Sorting uses the ported
 * useSort/ThCol with a hidden `natural` key so the initial order matches the
 * API's (requests desc), like the design's unsorted default. */

import { useEffect, useState } from "react";
import { buildChainMetaByIndex, type MetricWindow, type UpstreamMetrics, type UpstreamRef } from "@sr/shared";
import { useApi } from "@/hooks/use-api";
import { CAUSE_SHORT, HEALTH_RANK, sinceWords } from "@/lib/health";
import { blockBehind, upstreamMetricColor } from "@/lib/upstream-presentation";
import { ChainBadge } from "@/components/gateway/ChainBadge";
import { ExplorerBlockLink, ExplorerHomeLink } from "@/components/gateway/ExplorerLink";
import { HealthDot, HealthTag } from "@/components/gateway/HealthTag";
import { Tip } from "@/components/gateway/Tip";
import { ThCol, useSort } from "@/components/gateway/SortTable";
import { Refreshing, Skel, SkelRows } from "@/components/gateway/Skel";
import { useFilters } from "@/components/gateway/FiltersProvider";
import { useRouterFilter } from "@/hooks/use-router-options";

const ERROR_TIP = "**Requests routed to this upstream that failed**, as a share of all of them: no answer (a transport failure or a timeout), or an answer that carried a node error - a JSON-RPC error, a REST error status. The router counts the second kind as delivered; this column does not.\n\nA write's refusal by an upstream that lost the broadcast to another is not an error here.";
const BLOCK_TIP = "**The head this upstream reports** - `rpc_endpoint_latest_block`, its own tip rather than the router's.\n\n**Under it**, how far that is from the chain\u2019s latest block, the highest any of its providers reports: \"latest\", or how many blocks behind and how long that is.\n\n**Click a height** to open it on the chain\u2019s block explorer and check it against the public chain. Chains with no verified block page show the number plain - the chain name still opens their explorer.";

/**
 * A roster row's identity — one per (endpoint × chain). A vendor reuses its
 * node name on every chain it serves, so the name alone can't key a row, pick
 * one, or address its deep-dive: selecting `blockdaemon` on Solana used to
 * light up (and fetch) whichever `blockdaemon` came first.
 */
export function upstreamKey(ref: UpstreamRef): string {
  return `${ref.endpointId}\u0000${ref.spec}`;
}

interface RosterRow {
  pm: UpstreamMetrics;
  name: string;
  chainName: string;
  chainColor: string;
  /** Config routers declaring this upstream — several ⇒ one shared series. */
  routerIds: string[];
  /* flat sort accessors (design SV semantics) */
  natural: number;
  upstream: string;
  router: string;
  chain: string;
  block: number;
  requests: number;
  status: number;
  latency: number;
  err: number;
}


/**
 * Under a row's status word, for a provider that isn't operational: why, and
 * on its own line since when. An operational one adds nothing here: its block
 * is said beside the block itself.
 */
function statusLines(v: UpstreamMetrics): { why: string | null; since: string | null; title?: string } | null {
  if (v.health === "operational") return null;
  const why = v.healthCause ? CAUSE_SHORT[v.healthCause] : null;
  const since = v.health === "unhealthy" ? sinceWords(v.healthSince, v.healthSinceOrEarlier) : null;
  return why || since ? { why, since, title: v.healthReason } : null;
}

export function PMRoster({ rows, activeKey, onSelect, timeWindow, showChain = true, loading = false, refreshing = false }: {
  rows: UpstreamMetrics[];
  /** False on a page already narrowed to one chain: a column saying that chain on every row adds nothing. */
  showChain?: boolean;
  /** `upstreamKey` of the selected row. */
  activeKey: string | null;
  onSelect: (key: string) => void;
  timeWindow: MetricWindow;
  /** Revalidating with rows already on screen — a cue, never a ghost. */
  refreshing?: boolean;
  /** First load only — see `Skel.tsx`. Without it an in-flight roster reads
   *  as "No upstreams configured yet.", which is a claim about the mounted
   *  values file rather than about the fetch. */
  loading?: boolean;
}) {
  /* Which router the Router column leads with: the filtered-on one when there
     is one, else the first the config names. A shared row under an
     `eth-staging` filter that led with `eth-prod` read as the wrong router's. */
  const { routerId: filteredRouter } = useRouterFilter();
  const leadRouter = (ids: string[]) =>
    (filteredRouter && ids.includes(filteredRouter) ? filteredRouter : ids[0]) ?? null;
  const fmtReq = (n: number) => (n >= 1e6 ? (n / 1e6).toFixed(1) + "M" : n >= 1e3 ? (n / 1e3).toFixed(1) + "K" : Math.round(n).toString());
  const fmtBlock = (n: number) => n.toLocaleString("en-US");
  const PAGE = 8;
  const [page, setPage] = useState(0);

  const built: RosterRow[] = rows.map((v, i) => {
    const meta = buildChainMetaByIndex(v.spec);
    return {
      pm: v,
      name: v.endpointId,
      chainName: meta.name,
      chainColor: meta.color,
      routerIds: v.routerIds,
      natural: i,
      upstream: v.endpointId.toLowerCase(),
      router: (leadRouter(v.routerIds) ?? "").toLowerCase(),
      chain: meta.name.toLowerCase(),
      block: v.latestBlock ?? -1,
      requests: v.requests || 0,
      status: -HEALTH_RANK[v.health],
      latency: v.p95Ms ?? Infinity,
      err: v.errorRate ?? -1,
    };
  });

  const { sorted, sort, onSort } = useSort<RosterRow>(built, { key: "natural", dir: "asc" });
  const pageCount = Math.max(1, Math.ceil(sorted.length / PAGE));
  const curPage = Math.min(page, pageCount - 1);
  useEffect(() => { setPage(0); }, [rows.length, sort.key, sort.dir]);
  const pageRows = sorted.slice(curPage * PAGE, curPage * PAGE + PAGE);

  return (
    <div className="gw-card" style={{ padding: 0, overflow: "hidden", marginBottom: 18 }}>
      <div style={{ padding: "11px 14px", borderBottom: "1px solid var(--line)", display: "flex", alignItems: "center", gap: 6 }}>
        <span style={{ fontSize: 12, fontWeight: 600, color: "var(--text-2)" }}>All upstreams</span>
        <Tip text="Every upstream × chain you've configured. Status reports current upstream health. Request metrics reflect the selected time window. Click a row to drill into its full metrics below." />
        <div style={{ flex: 1 }} />
        <span style={{ fontSize: 11, color: "var(--text-3)", display: "inline-flex", alignItems: "center", gap: 7 }}>
          {loading ? <Skel w={168} h={9} /> : <>{rows.length} upstream{rows.length === 1 ? "" : "s"} · request metrics over {timeWindow}</>}
          <Refreshing show={!loading && refreshing} label="Refreshing upstreams" />
        </span>
      </div>
      {/* Scrolls sideways when the page is narrower than its columns, so the
          card's overflow never cuts the last ones off. */}
      <div style={{ overflowX: "auto" }}>
      <table className="gw-table">
        <thead>
          <tr>
            <ThCol sortKey="upstream" sort={sort} onSort={onSort}>Upstream</ThCol>
            <ThCol sortKey="router" sort={sort} onSort={onSort}>Router</ThCol>
            {showChain && <ThCol sortKey="chain" sort={sort} onSort={onSort}>Chain</ThCol>}
            <ThCol align="right" tip={BLOCK_TIP} sortKey="block" sort={sort} onSort={onSort}>Last reported block</ThCol>
            <ThCol align="right" sortKey="requests" sort={sort} onSort={onSort}>Total requests</ThCol>
            <ThCol align="right" sortKey="status" sort={sort} onSort={onSort}>Status</ThCol>
            <ThCol align="right" tip={`p95 latency over ${timeWindow}. Historical request data, independent of current health.`} sortKey="latency" sort={sort} onSort={onSort}>Latency</ThCol>
            <ThCol align="right" tip={ERROR_TIP} sortKey="err" sort={sort} onSort={onSort}>Error rate</ThCol>
          </tr>
        </thead>
        <tbody>
          {pageRows.map((r) => {
            const v = r.pm;
            const key = upstreamKey(v);
            const on = key === activeKey;
            return (
              <tr data-track="upstreams.provider_row" key={key} onClick={() => onSelect(key)} style={{ cursor: "pointer", background: on ? "rgba(255,57,0,0.06)" : undefined, boxShadow: on ? "inset 2px 0 0 var(--brand)" : undefined }}>
                <td>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <HealthDot health={v.health} />
                    <span style={{ fontSize: 13, fontWeight: on ? 700 : 500 }}>{r.name}</span>
                    {v.role && <span style={{ fontSize: 9, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.05em", padding: "1px 6px", borderRadius: 4, color: v.role === "primary" ? "#60a5fa" : "#fb923c", background: v.role === "primary" ? "rgba(96,165,250,0.1)" : "rgba(251,146,60,0.1)" }}>{v.role === "primary" ? "Primary" : "Backup"}</span>}
                  </div>
                </td>
                {/* Which config router declares this upstream. The series
                    itself carries no router, so this is the values file
                    talking. Several routers can declare one upstream name,
                    and then there is still only one series — the cell leads
                    with the filtered-on router and names the rest on hover
                    rather than badging every row that shares. */}
                <td>
                  {r.routerIds.length === 0 ? (
                    <span style={{ fontSize: 12, color: "var(--text-4)" }} title="Traffic under a name the mounted config doesn't declare">—</span>
                  ) : (
                    <span
                      className="gw-mono"
                      style={{ fontSize: 11, color: "var(--text-2)" }}
                      title={r.routerIds.length > 1 ? `Declared by ${r.routerIds.join(", ")} - one upstream name, so one series: these numbers are those routers' traffic together` : undefined}
                    >
                      {leadRouter(r.routerIds)}
                    </span>
                  )}
                </td>
                {showChain && (
                  <td>
                    <ExplorerHomeLink spec={r.pm.spec}>
                      <span style={{ display: "flex", alignItems: "center", gap: 7 }}>
                        <ChainBadge spec={r.pm.spec} size={16} />
                        <span style={{ fontSize: 12, color: "var(--text-2)" }}>{r.chainName}</span>
                      </span>
                    </ExplorerHomeLink>
                  </td>
                )}
                <td style={{ textAlign: "right" }}>
                  {v.latestBlock != null ? (
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 6, justifyContent: "flex-end" }}>
                      <ExplorerBlockLink spec={v.spec} block={v.latestBlock}>
                        <span className="gw-mono gw-tnum" style={{ fontSize: 12, color: "var(--text)" }}>{fmtBlock(v.latestBlock)}</span>
                      </ExplorerBlockLink>
                    </span>
                  ) : <span style={{ fontSize: 12, color: "var(--text-4)" }}>—</span>}
                  {/* Against the chain's latest block: the highest any of its providers reports.
                      Green only on an operational provider: a block it reported before it went
                      down must not read as "fine". */}
                  {(() => {
                    const behind = blockBehind(v, fmtBlock);
                    return behind ? (
                      <div title="Against the highest block any provider of this chain reports" style={{ fontSize: 10.5, marginTop: 3, lineHeight: 1.35, whiteSpace: "nowrap", color: behind.tone === "ok" ? upstreamMetricColor(v.health, "var(--ok)") : behind.tone === "warn" ? "var(--warn)" : "var(--text-3)" }}>{behind.text}</div>
                    ) : null;
                  })()}
                </td>
                {/* No special case for a row with no traffic: `0` requests and
                    three em dashes say it in the table's own language, and keep
                    the columns aligned so the roster stays scannable. The
                    sentence that used to span these four cells repeated the
                    BACKUP badge two columns to the left. */}
                <td style={{ textAlign: "right" }}><span className="gw-mono gw-tnum" style={{ fontSize: 12, color: v.requests > 0 ? "var(--text)" : "var(--text-4)" }}>{fmtReq(v.requests)}</span></td>
                <td style={{ textAlign: "right" }}>
                  <HealthTag health={v.health} reason={v.healthReason} />
                  {/* Why, on the row, and since when on a line of its own; the full sentence is the hover text. */}
                  {(() => {
                    const line = statusLines(v);
                    return line ? (
                      <div title={line.title} style={{ fontSize: 10.5, marginTop: 3, lineHeight: 1.35, color: "var(--text-3)", whiteSpace: "nowrap" }}>
                        {line.why && <div>{line.why}</div>}
                        {line.since && <div>{line.since}</div>}
                      </div>
                    ) : null;
                  })()}
                </td>
                <td style={{ textAlign: "right" }}><span className="gw-mono gw-tnum" style={{ fontSize: 12 }}>{v.p95Ms != null ? Math.round(v.p95Ms) + " ms" : "—"}</span></td>
                <td style={{ textAlign: "right" }}>{(() => { const e = v.errorRate != null ? v.errorRate * 100 : null; return e != null ? <span className="gw-mono gw-tnum" style={{ fontSize: 12, color: upstreamMetricColor(v.health, e < 0.5 ? "var(--text-3)" : e < 1.5 ? "var(--warn)" : "var(--err)") }}>{e.toFixed(2)}%</span> : <span style={{ fontSize: 12, color: "var(--text-4)" }}>—</span>; })()}</td>
              </tr>
            );
          })}
          {loading && <SkelRows rows={6} cols={[
            { w: 156 }, { w: 96 }, ...(showChain ? [{ w: 110 }] : []), { w: 84, align: "right" as const }, { w: 62, align: "right" as const },
            { w: 64, align: "right" as const }, { w: 56, align: "right" as const }, { w: 58, align: "right" as const },
          ]} />}
          {!loading && rows.length === 0 && (
            <tr><td colSpan={showChain ? 8 : 7} style={{ padding: "24px 16px", textAlign: "center", color: "var(--text-4)", fontSize: 13 }}>No upstreams configured yet.</td></tr>
          )}
        </tbody>
      </table>
      </div>
      {pageCount > 1 && (
        <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 10, padding: "9px 14px", borderTop: "1px solid var(--line)" }}>
          <span style={{ fontSize: 11, color: "var(--text-4)" }}>{curPage * PAGE + 1}-{Math.min(rows.length, curPage * PAGE + PAGE)} of {rows.length}</span>
          <button data-track="upstreams.roster_prev" onClick={() => setPage((p) => Math.max(0, p - 1))} disabled={curPage === 0} className="gw-btn gw-btn--ghost" style={{ padding: "3px 9px", fontSize: 12, opacity: curPage === 0 ? 0.4 : 1, cursor: curPage === 0 ? "default" : "pointer" }}>Prev</button>
          <span style={{ fontSize: 11, color: "var(--text-3)", fontVariantNumeric: "tabular-nums" }}>{curPage + 1} / {pageCount}</span>
          <button data-track="upstreams.roster_next" onClick={() => setPage((p) => Math.min(pageCount - 1, p + 1))} disabled={curPage >= pageCount - 1} className="gw-btn gw-btn--ghost" style={{ padding: "3px 9px", fontSize: 12, opacity: curPage >= pageCount - 1 ? 0.4 : 1, cursor: curPage >= pageCount - 1 ? "default" : "pointer" }}>Next</button>
        </div>
      )}
    </div>
  );
}

/** Keep the roster reusable without its own fetch; the tab supplies rows. */
export function usePMRosterData(timeWindow: MetricWindow, chainFilter: string | null) {
  const specQ = chainFilter ? `&spec=${encodeURIComponent(chainFilter)}` : "";
  // Both router axes: `scopeQ` narrows the PromQL when the collector can split
  // targets, `routerIdQ` filters rows by what the config router declares.
  const { scopeQ } = useFilters();
  const { routerIdQ } = useRouterFilter();
  return useApi<{ upstreams: UpstreamMetrics[] }>(
    `/api/metrics/upstreams?window=${timeWindow}${specQ}${routerIdQ}${scopeQ}`,
  );
}
