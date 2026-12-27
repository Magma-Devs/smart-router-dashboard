"use client";

/* UpstreamMetricsTab — the Upstreams tab: roster of every upstream + the
 * selected upstream's at-a-glance cards and deep-dive body. Ported verbatim
 * from the design prototype (page-provider-metrics.jsx ProviderMetricsTab).
 * Live data: /api/metrics/upstreams (roster) + /api/metrics/upstream-detail
 * (fetched when an upstream is selected). Honest-state notes:
 *  - the design derived p50/p99 from p95×0.55/×1.85 — live uses the REAL
 *    histogram quantiles from upstream-detail ("—" while loading);
 *  - the 1h/24h/7d availability mini-boxes only have a live value for the
 *    currently-selected window; the other boxes render "—" (no refetch fan-out);
 *  - the mock's "last probe 12s ago" has no backing metric and is dropped. */

import type { CSSProperties } from "react";
import { buildChainMetaByIndex, WINDOWS, type MetricWindow, type UpstreamDetail } from "@sr/shared";
import { useApi } from "@/hooks/use-api";
import { useFilters } from "@/components/gateway/FiltersProvider";
import { fmtNum } from "@/lib/format";
import { providerErrColor } from "@/lib/colors";
import { upstreamMetricColor } from "@/lib/upstream-presentation";
import { UpstreamHealthNotice } from "@/components/metrics/upstream/UpstreamHealthNotice";
import { healthColor, healthHint, healthLabel } from "@/lib/health";
import { ChainBadge } from "@/components/gateway/ChainBadge";
import { PMRoster, upstreamKey, usePMRosterData } from "./PMRoster";
import { PMStat, PMNoVal } from "./PMPanel";
import { PMEmpty } from "./PMEmpty";
import { upstreamCaveat } from "@/lib/upstream-presentation";
import { PMBody } from "./PMBody";
import type { ErrorsJump } from "../ErrorsBreakdown";
import { LinkNotice } from "../LinkNotice";
import type { UpstreamPick } from "@/lib/view-in-url";

export function UpstreamMetricsTab({ timeWindow, chainFilter, selected = null, linked = false, onSelect, onOpenErrors }: {
  timeWindow: MetricWindow;
  chainFilter: string | null;
  /** The upstream in the deep-dive, held in the page's URL (`?upstream=`); null = the first. */
  selected?: UpstreamPick | null;
  /** The pick came from a link: one the roster no longer has is said. */
  linked?: boolean;
  onSelect?: (pick: UpstreamPick) => void;
  /** Where a click on an errors bar goes - the Errors tab, on its requests. */
  onOpenErrors?: (jump: ErrorsJump) => void;
}) {
  const { scopeQ } = useFilters();
  const rosterRes = usePMRosterData(timeWindow, chainFilter);
  const entries = rosterRes.data?.upstreams ?? [];

  const visible = entries;
  // A pick on another chain than the page's is not this view's - for the one
  // render before the page drops it when the chain changes by hand, and while
  // a link's chain is still being applied.
  const applies = !!selected && (!selected.spec || !chainFilter || selected.spec === chainFilter);
  const match = applies
    ? visible.find((e) => e.endpointId === selected.name && (!selected.spec || e.spec === selected.spec))
    : undefined;
  const pm = match ?? visible[0] ?? null;
  const activeName = pm?.endpointId ?? null;
  // Judged on this scope's own roster, never the last one still on screen.
  const settled = !!rosterRes.data && !rosterRes.isLoading && !rosterRes.error;
  const gone = linked && applies && settled && !match ? selected.name : null;
  const pick = (key: string) => {
    const row = visible.find((e) => upstreamKey(e) === key);
    if (row) onSelect?.({ name: row.endpointId, spec: row.spec });
  };

  // The chain is part of the address: the same name on another chain is
  // another upstream, and the api refuses a name alone.
  const detailRes = useApi<UpstreamDetail>(
    pm ? `/api/metrics/upstream-detail?endpointId=${encodeURIComponent(pm.endpointId)}&spec=${encodeURIComponent(pm.spec)}&window=${timeWindow}${scopeQ}` : null,
    15000, { keepPreviousData: false },
  );
  const detail = detailRes.data?.endpointId === pm?.endpointId && detailRes.data?.spec === pm?.spec
    ? detailRes.data : undefined;

  const fmtRps = (n: number) => (n >= 1000 ? (n / 1000).toFixed(1) + "k" : Math.round(n).toString());
  const chainName = pm ? buildChainMetaByIndex(pm.spec).name : "";
  const hasData = !!pm && (pm.requests > 0 || pm.uptime !== null);
  const hasDiagnostics = hasData || (detail?.requests ?? 0) > 0
    || (!!detail?.errorSplit && Object.values(detail.errorSplit).some((n) => n > 0));
  const availPct = pm?.uptime != null ? pm.uptime * 100 : null;
  const errPct = pm?.errorRate != null ? pm.errorRate * 100 : null;
  const p95 = detail?.p95Ms ?? pm?.p95Ms ?? null;
  const availCol = (pct: number | null) => upstreamMetricColor(pm?.health ?? "unknown", providerErrColor(pct === null ? null : 100 - pct, "var(--text)"));
  /** The design's fixed 1h/24h/7d context boxes; "24h" is the wire alias of "1d". */
  const winMatches = (k: string) => timeWindow === k || (k === "24h" && timeWindow === "1d");

  return (
    <div>
      {gone && (
        <LinkNotice>
          The provider in this link, <strong className="gw-mono">{gone}</strong>, is no longer in the config.
          {activeName ? <> Showing <strong className="gw-mono">{activeName}</strong> instead.</> : null}
        </LinkNotice>
      )}
      {/* ── roster of every upstream — click a row to drill in below ── */}
      <PMRoster rows={visible} activeKey={pm ? upstreamKey(pm) : null} onSelect={pick} timeWindow={timeWindow} showChain={!chainFilter} loading={rosterRes.isLoading} refreshing={rosterRes.isValidating} />

      {pm && activeName && (
        <>
          {/* ── selected-upstream deep dive ── */}
          <div style={{ display: "flex", alignItems: "center", gap: 8, margin: "24px 0 12px" }}>
            <ChainBadge spec={pm.spec} size={16} />
            <span style={{ fontSize: 16, fontWeight: 600 }}>{activeName}</span>
            <span style={{ fontSize: 13, color: "var(--text-3)" }}>on {chainName}</span>
          </div>

          <UpstreamHealthNotice health={pm.health} reason={pm.healthReason}
            since={pm.healthSince} sinceOrEarlier={pm.healthSinceOrEarlier} spec={pm.spec} name={activeName}
            onOpenErrors={onOpenErrors ? (r) => onOpenErrors({ spec: pm.spec, upstream: activeName, from: r.from, to: r.to }) : undefined} />

          {/* ════ ROW 1 — AT A GLANCE ════ */}
          <div className="gw-stats" style={{ "--stats-cols": "minmax(0, 1fr) minmax(0, 1.8fr) minmax(0, 1fr) minmax(0, 1.2fr)" } as CSSProperties}><div className="gw-stats__row">
            <PMStat label="Status">
              {(() => {
                /* Same three words every other health surface uses
                   (`lib/health.ts`) — this card used to say "Live · up". */
                const c = healthColor(pm.health);
                return (
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}
                    title={healthHint(pm.health)}>
                    <span style={{ width: 8, height: 8, borderRadius: 999, background: c, flexShrink: 0 }} />
                    <span className="gw-stats__value" style={{ marginTop: 0, color: pm.health === "operational" ? undefined : c }}>{healthLabel(pm.health)}</span>
                  </div>
                );
              })()}
              {/* What "Operational" leaves out: a block that stopped moving, or one well behind the chain. */}
              {(() => {
                const caveat = upstreamCaveat(pm);
                return caveat ? <div style={{ fontSize: 11, color: "var(--warn)", marginTop: 6, lineHeight: 1.4 }}>{caveat}</div> : null;
              })()}
            </PMStat>

            <PMStat label="Request success rate" tip={"**Requests this provider answered without an error** as a share of all requests routed to it - i.e. **success rate**, not wall-clock uptime or an SLA figure. A request that got no answer counts against it, and so does an answer that carried a node error (a JSON-RPC error, a REST error status), which the router counts as delivered.\n\nIt is measured from real traffic, so it is empty until the router routes something here. The router's own block polls are reported separately below.\n\nThe large figure follows the window above; 1h / 24h / 7d are shown for context."}>
              {hasData && availPct != null ? (
                <>
                  <div className="gw-mono gw-tnum" style={{ fontSize: 22, fontWeight: 600, lineHeight: 1.2, color: availCol(availPct) }}>{availPct.toFixed(2)}%</div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: "2px 14px", fontSize: 12, marginTop: 4 }}>
                    {errPct != null && <span style={{ whiteSpace: "nowrap", color: "var(--text-3)" }}>error rate <span className="gw-tnum" style={{ fontWeight: 600, color: "var(--text-2)" }}>{errPct.toFixed(2)}%</span></span>}
                    {/* Fixed sub-windows from the API (availabilityWindows) —
                        real values regardless of the page window. */}
                    {(
                      [
                        ["1h", "Last 1h", detail?.availabilityWindows?.last1h],
                        ["24h", "Last 24h", detail?.availabilityWindows?.last24h],
                        ["7d", "Last 7d", detail?.availabilityWindows?.last7d],
                      ] as const
                    ).map(([k, lbl, v]) => {
                      const on = winMatches(k);
                      const pct = v != null ? v * 100 : null;
                      return (
                        <span key={k} title={lbl} style={{ whiteSpace: "nowrap", color: "var(--text-3)" }}>
                          {k} <span className="gw-tnum" style={{ fontWeight: on ? 600 : 500, color: pct != null ? "var(--text-2)" : "var(--text-4)" }}>{pct != null ? pct.toFixed(2) + "%" : "—"}</span>
                        </span>
                      );
                    })}
                  </div>
                </>
              ) : <PMNoVal />}
            </PMStat>

            <PMStat label="Throughput" tip={"**Requests this provider answered**, an answer that carried a node error included: how much the router sends it, not how much of it was useful.\n\n**Answered with a result** counts clients' reads it answered without a node error - no write, no health check of the router's own. A backup that only gets the retries of calls another provider failed, and fails them too, shows its whole volume here and 0 results. It is shown once the router reports it."}>
              {hasData ? (
                <>
                  <div className="gw-mono gw-tnum" style={{ fontSize: 22, fontWeight: 600, lineHeight: 1.2 }}>{fmtRps(pm.requests / WINDOWS[timeWindow].rangeSeconds)}<span style={{ fontSize: 13, color: "var(--text-3)", fontWeight: 500 }}> req/s</span></div>
                  <div style={{ fontSize: 12, color: "var(--text-3)", marginTop: 4 }}>{fmtNum(pm.requests)} requests</div>
                  {pm.results != null && (
                    <div style={{ fontSize: 12, color: "var(--text-3)", marginTop: 4 }}>
                      <span className="gw-mono gw-tnum" style={{ color: pm.results > 0 ? "var(--text-2)" : "var(--text-4)", fontWeight: 600 }}>{fmtNum(pm.results)}</span> reads answered with a result
                    </div>
                  )}
                </>
              ) : <PMNoVal />}
            </PMStat>

            <PMStat label="Latency" tip={"Typical response time for this provider.\n\nThe large figure is the **median** (≈ the average request); **p95 / p99** are the tail percentiles."}>
              {hasData ? (
                <>
                  <div className="gw-mono gw-tnum" style={{ fontSize: 22, fontWeight: 600, lineHeight: 1.2 }}>{detail?.p50Ms != null ? Math.round(detail.p50Ms) : "—"}<span style={{ fontSize: 13, color: "var(--text-3)", fontWeight: 500 }}> ms</span></div>
                  <div style={{ fontSize: 12, color: "var(--text-3)", marginTop: 4, display: "flex", flexWrap: "wrap", gap: "0 12px" }}>
                    <span>median</span>
                    <span>p95 <span className="gw-mono gw-tnum" style={{ color: "var(--text-2)", fontWeight: 600 }}>{p95 != null ? Math.round(p95) + "ms" : "—"}</span></span>
                    <span>p99 <span className="gw-mono gw-tnum" style={{ color: "var(--text-2)", fontWeight: 600 }}>{detail?.p99Ms != null ? Math.round(detail.p99Ms) + "ms" : "—"}</span></span>
                  </div>
                </>
              ) : <PMNoVal />}
            </PMStat>
          </div></div>

          {hasDiagnostics ? <PMBody pm={pm} detail={detail} name={activeName} timeWindow={timeWindow} onOpenErrors={onOpenErrors} /> : <PMEmpty pm={pm} name={activeName} chainName={chainName} timeWindow={timeWindow} />}
        </>
      )}
    </div>
  );
}
