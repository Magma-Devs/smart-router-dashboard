"use client";

/* CurrentlyUnavailable — chains whose every backing endpoint is down.
 * Ported verbatim from the design prototype (page-metrics.jsx). Exception-
 * based: renders nothing when every route is reachable. Live data:
 * /api/metrics/unavailable. `sinceSeconds` is null when the outage start
 * isn't cheaply derivable — the "down Xm" text is omitted then. */

import type { UnavailableChain } from "@sr/shared";
import { useApi } from "@/hooks/use-api";
import { ChainBadge } from "@/components/gateway/ChainBadge";
import { fmtSince } from "./bits";
import { useFilters } from "@/components/gateway/FiltersProvider";

export function CurrentlyUnavailable() {
  const { withScope } = useFilters();
  const { data } = useApi<{ unavailable: UnavailableChain[] }>(withScope("/api/metrics/unavailable"));
  const rows = data?.unavailable ?? [];
  if (!rows.length) return null; // only appears when a route is genuinely down
  return (
    <div className="gw-card" style={{ marginBottom: 14, padding: 0, overflow: "hidden", border: "1px solid color-mix(in srgb, var(--err) 35%, transparent)" }}>
      <div style={{ padding: "11px 16px", borderBottom: "1px solid color-mix(in srgb, var(--err) 20%, transparent)", background: "color-mix(in srgb, var(--err) 7%, transparent)", display: "flex", alignItems: "center", gap: 9 }}>
        <span style={{ width: 8, height: 8, borderRadius: 999, background: "var(--err)", flexShrink: 0 }} />
        <span style={{ fontSize: 12.5, fontWeight: 600, color: "var(--err)" }}>Currently unavailable</span>
      </div>
      <div style={{ display: "flex", flexDirection: "column" }}>
        {rows.map((r, i) => (
          <div key={r.spec} style={{ display: "flex", alignItems: "center", gap: 14, padding: "13px 16px", borderBottom: i < rows.length - 1 ? "1px solid var(--line)" : "none" }}>
            <ChainBadge spec={r.spec} size={18} />
            <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 150 }}>
              <span style={{ fontSize: 13, fontWeight: 600 }}>{r.name}</span>
              <span style={{ fontSize: 11, fontWeight: 600, padding: "1px 6px", borderRadius: 4, color: "var(--err)", background: "color-mix(in srgb, var(--err) 12%, transparent)" }}>Unavailable</span>
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <span style={{ fontSize: 12.5, color: "var(--text)", fontWeight: 500 }}>No other node available for this chain</span>
            </div>
            {r.sinceSeconds != null && (
              <div className="gw-mono gw-tnum" style={{ fontSize: 12, color: "var(--err)", fontWeight: 600, flexShrink: 0 }}>down {fmtSince(r.sinceSeconds)}</div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
