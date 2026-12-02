"use client";

import { useState } from "react";
import { PROVIDER_LOGOS, UPSTREAM_COLORS } from "@/components/upstreams/catalog";

/* A provider's logo, vendored in public/providers/ (sources and licences in its
 * README) and served by the dashboard itself: no logo service is asked at
 * runtime. A provider with no vendored logo, or a file that fails to load, gets
 * the generic server icon. A plain <img>, as ChainBadge uses for the chain
 * icons: the SVGs are local and already drawn for small sizes. */

export function UpstreamLogo({ id, size = 28 }: { id?: string | null; size?: number }) {
  const [failed, setFailed] = useState(false);
  const vendored = !!id && PROVIDER_LOGOS.has(id);
  const color = id ? UPSTREAM_COLORS[id] : undefined;
  const r = Math.round(size * 0.28);

  if (!vendored || failed) {
    /* Generic server icon */
    return (
      <div style={{ width: size, height: size, borderRadius: r, background: color || "var(--surface-2)",
        border: color ? "none" : "1px solid var(--line)", display: "flex", alignItems: "center",
        justifyContent: "center", flexShrink: 0, overflow: "hidden" }}>
        <svg width={size * 0.52} height={size * 0.52} viewBox="0 0 24 24" fill="none"
          stroke="rgba(255,255,255,0.9)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <rect x="2" y="2" width="20" height="8" rx="2"/><rect x="2" y="14" width="20" height="8" rx="2"/>
          <line x1="6" y1="6" x2="6.01" y2="6"/><line x1="6" y1="18" x2="6.01" y2="18"/>
        </svg>
      </div>
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={`/providers/${id}.svg`}
      width={size} height={size}
      alt={id ?? "upstream"}
      onError={() => setFailed(true)}
      style={{ flexShrink: 0, display: "block" }}
    />
  );
}
