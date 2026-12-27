"use client";

/* Shared leaf helpers for the Metrics page — ported verbatim from the design
 * prototype (SR_Dashboard/magma/page-metrics.jsx). Mock-catalog lookups
 * (ERROR_BY_CODE) are replaced by the design's OWN `||` fallback shape for
 * unknown codes; callers can override when a real catalog entry exists. */

import type { TimePoint } from "@sr/shared";

/* ── live-series helpers (TimePoint[] → chart arrays) ─────────────────── */

/** Chart values + timestamps with null buckets dropped — we never chart an
 *  invented 0 for a bucket Prometheus had no sample in. */
export function seriesXY(pts: TimePoint[] | null | undefined): { values: number[]; times: Date[] } {
  const kept = (pts ?? []).filter((p): p is TimePoint & { v: number } => p.v !== null);
  return { values: kept.map((p) => p.v), times: kept.map((p) => new Date(p.t * 1000)) };
}

/** "42s" / "12m" / "2h 05m" — CurrentlyUnavailable "down Xm" text. */
export function fmtSince(sec: number): string {
  if (sec < 60) return `${Math.round(sec)}s`;
  const m = Math.floor(sec / 60);
  if (m < 60) return `${m}m`;
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;
}

/* ── presentational leaves (verbatim design styles) ───────────────────── */

export function RatioText({ ratio }: { ratio: number | null | undefined }) {
  if (ratio == null) return <span style={{ color: "var(--text-3)" }}>—</span>;
  const c = ratio < 1 ? "var(--ok)" : ratio < 1.5 ? "var(--warn)" : "var(--err)";
  return <span className="gw-mono gw-tnum" style={{ fontSize: 12, color: c }}>{ratio.toFixed(2)}×</span>;
}

export function CloseBtn({ onClick }: { onClick: () => void }) {
  return (
    <button data-track="metrics.close_button" className="gw-btn gw-btn--ghost" style={{ padding: 6 }} onClick={onClick}>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
    </button>
  );
}
