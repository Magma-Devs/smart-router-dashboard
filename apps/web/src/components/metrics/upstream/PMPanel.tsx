"use client";

/* PMPanel / PMStat / PMNoVal — small presentational bits of the Upstreams
 * tab. Ported verbatim from the design prototype (page-provider-metrics.jsx);
 * PMTip is merged into the shared gateway <Tip>. */

import { Tip } from "@/components/gateway/Tip";

export function PMPanel({ title, tip, children, height, right, full }: {
  title: string;
  tip?: string;
  children?: React.ReactNode;
  height?: number | string;
  right?: React.ReactNode;
  full?: boolean;
}) {
  return (
    <div className="gw-card" style={{ padding: 0, display: "flex", flexDirection: "column", gridColumn: full ? "1 / -1" : undefined }}>
      <div style={{ padding: "12px 16px 0", display: "flex", alignItems: "center", gap: 6 }}>
        <span className="gw-title"><Tip text={tip}>{title}</Tip></span>
        <div style={{ flex: 1 }} />
        {right}
      </div>
      <div style={{ padding: "8px 16px 12px", height }}>{children}</div>
    </div>
  );
}

export function PMStat({ label, tip, children }: {
  label: string;
  tip?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="gw-stats__cell">
      <div className="gw-stats__label"><Tip text={tip}>{label}</Tip></div>
      <div style={{ marginTop: 4 }}>{children}</div>
    </div>
  );
}

export function PMNoVal() {
  return <div style={{ fontSize: 15, fontWeight: 600, color: "var(--text-4)", paddingTop: 4 }}>No data</div>;
}
