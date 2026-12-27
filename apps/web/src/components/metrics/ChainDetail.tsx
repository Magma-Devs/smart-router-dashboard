"use client";

/* ChainDetail — per-chain health drill-down inside the RouterOverview table.
 * Ported verbatim from the design prototype (page-metrics.jsx ChainDetail);
 * the mock's synthetic series are replaced by /api/metrics/chain-series,
 * fetched only while the row is expanded (this component only mounts then).
 * The design's QoS option is gone: a selection score isn't something to act
 * on here. The "Primary vs backup" tile is gone too: the Availability view
 * (AvailabilityBreakdown) has a row per provider, backups marked. */

import { WINDOWS, type ChainSeries, type MetricWindow, type TimePoint } from "@sr/shared";
import { useApi } from "@/hooks/use-api";
import { InteractiveChart } from "@/components/metrics/InteractiveChart";
import { AvailabilityBreakdown } from "./AvailabilityBreakdown";
import { fmtNum } from "@/lib/format";
import { seriesXY } from "./bits";
import { useFilters } from "@/components/gateway/FiltersProvider";
import { Skel } from "@/components/gateway/Skel";
import { track } from "@/lib/usage";

/** The already-loaded roster row backing the expanded chain. */
export interface ChainDetailRow {
  spec: string;
  /** The config router the row is; null when no values file names it. */
  routerId: string | null;
  /** Availability over the window, percent 0–100 (null = no traffic). */
  availPct: number | null;
  p95Ms: number | null;
  /** Error rate over the window, percent 0–100. */
  errPct: number | null;
  /** Requests over the selected window. */
  requests: number;
}

interface Metric {
  key: string;
  label: string;
  cur: string;
  note?: string;
  caption?: string;
  color: string;
  values: number[];
  times: Date[];
  yFmt: (v: number) => string;
  target?: { value: number; label: string };
  yDomain?: [number, number];
  yMaxCap?: number;
}

const pct = (pts: TimePoint[] | null | undefined) => {
  const { values, times } = seriesXY(pts);
  return { values: values.map((v) => v * 100), times };
};

/** `tile` is the picked tile's key (null = the first), held in the page's URL (`?tile=`). */
export function ChainDetail({ r, onChainClick, win, tile: selKey, onTile: setSelKey }: {
  r: ChainDetailRow;
  onChainClick: (spec: string) => void;
  win: MetricWindow;
  tile: string | null;
  onTile: (key: string) => void;
}) {
  const { scopeQ } = useFilters();
  const { data } = useApi<ChainSeries>(`/api/metrics/chain-series?spec=${encodeURIComponent(r.spec)}&window=${win}${scopeQ}`);

  // Ghosted rather than "Loading chain health…": the row expands inline, and a
  // line of text collapses to a different height than the chart that replaces
  // it, so the whole table jumped when the series landed.
  if (!data) {
    return (
      <td colSpan={7} style={{ padding: 0, background: "var(--bg-2)", borderBottom: "1px solid var(--line)" }}>
        <div style={{ padding: "16px", display: "grid", gap: 12 }}>
          <div style={{ display: "flex", gap: 8 }}>
            {[0, 1, 2].map((i) => <Skel key={i} w={78} h={22} r={4} />)}
          </div>
          <Skel w="100%" h={132} r={8} />
        </div>
      </td>
    );
  }

  const avail = pct(data.availability);
  const p95 = seriesXY(data.p95Ms);
  const rps = seriesXY(data.rps);
  const avgRps = r.requests / WINDOWS[win].rangeSeconds;

  // Percentage charts cap the auto y-domain at 100 — padding above the data
  // must never fabricate a ">100%" axis. Sub-1 RPS keeps decimals.
  const rpsFmt = (v: number) => (v > 0 && v < 1 ? v.toFixed(2) : fmtNum(Math.round(v)));
  // Two decimals, without the zeros that say nothing: 0%, 57%, 99.94%. A rate above 0 never reads as 0.
  const pctFmt = (v: number) => (v > 0 && v < 0.005 ? "<0.01%" : v.toFixed(2).replace(/\.?0+$/, "") + "%");
  const metrics: Metric[] = [
    ...(r.availPct != null ? [{ key: "avail", label: "Availability", cur: pctFmt(r.availPct), color: "var(--series-1)", values: avail.values, times: avail.times, yFmt: pctFmt, target: { value: 99.9, label: "99.9%" }, yMaxCap: 100 }] : []),
    ...(r.p95Ms != null ? [{ key: "p95", label: "P95 latency", cur: Math.round(r.p95Ms) + " ms", color: "var(--series-2)", values: p95.values, times: p95.times, yFmt: (v: number) => Math.round(v) + " ms" }] : []),
    { key: "rps", label: "Requests / sec", cur: avgRps > 0 && avgRps < 1 ? avgRps.toFixed(2) : fmtNum(Math.round(avgRps)), color: "var(--series-1)", values: rps.values, times: rps.times, yFmt: rpsFmt },
  ];

  const m = metrics.find((x) => x.key === selKey) || metrics[0]!;
  // A link's tile this row doesn't draw in this window.
  const tileGone = selKey !== null && m.key !== selKey;

  return (
    <td colSpan={7} style={{ padding: 0, background: "var(--bg-2)", borderBottom: "1px solid var(--line)" }}>
      <div style={{ padding: "14px 16px" }}>
        {tileGone && (
          <div style={{ fontSize: 12, color: "var(--text-3)", marginBottom: 10 }}>The chart in this link isn&apos;t available for this router in this window. Showing {m.label}.</div>
        )}
        {/* metric switcher */}
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 12 }}>
          {metrics.map((x) => {
            const on = x.key === m.key;
            return (
              <button data-track="chain_detail.metric_tile" key={x.key} onClick={() => { track("panel_open", { panel: "chart-tile" }); setSelKey(x.key); }} style={{
                display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 3, minWidth: 104,
                padding: "6px 12px 6px 0", borderRadius: 0, cursor: "pointer", fontFamily: "inherit", textAlign: "left",
                border: "none", borderBottom: "2px solid " + (on ? "var(--text)" : "transparent"), background: "none",
              }}>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 12, fontWeight: 500, color: on ? "var(--text-2)" : "var(--text-3)" }}>
                  {x.label}
                </span>
                <span className="gw-mono gw-tnum" style={{ fontSize: 15, fontWeight: 600, color: on ? "var(--text)" : "var(--text-2)" }}>
                  {x.cur}{x.note && <span style={{ fontSize: 11, fontWeight: 500, color: "var(--text-4)", marginLeft: 4 }}>{x.note}</span>}
                </span>
              </button>
            );
          })}
        </div>
        {/* focused interactive chart */}
        <div>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 6 }}>
            <span style={{ fontSize: 12, fontWeight: 600, color: "var(--text-2)" }}>{m.caption && <span style={{ fontWeight: 400, color: "var(--text-4)", marginLeft: 7 }}>{m.caption}</span>}</span>
            
          </div>
          {m.key === "avail" ? (
            // The router's availability in blocks, all its providers and each one.
            <AvailabilityBreakdown spec={r.spec} routerId={r.routerId} win={win} />
          ) : m.values.length ? (
            <InteractiveChart key={m.key} values={m.values} color={m.color} yFmt={m.yFmt} target={m.target} yDomain={m.yDomain} yMaxCap={m.yMaxCap} times={m.times} win={win} />
          ) : (
            <div style={{ height: 180, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12, color: "var(--text-4)" }}>No samples in this window.</div>
          )}
        </div>
        <div style={{ marginTop: 10, display: "flex", justifyContent: "flex-end" }}>
          <button data-track="chain_detail.view_upstreams" onClick={(e) => { e.stopPropagation(); onChainClick(r.spec); }} style={{ border: "none", background: "none", color: "var(--info)", cursor: "pointer", fontSize: 12, fontWeight: 600, fontFamily: "inherit", padding: 0 }}>View providers →</button>
        </div>
      </div>
    </td>
  );
}
