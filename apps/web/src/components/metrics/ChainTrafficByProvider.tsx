"use client";

/* ChainTrafficByProvider — "Provider share": which upstream took one chain's
 * tries over the window, as each one's share of every moment. Shown on the
 * Metrics tab once a chain (or a router) is picked, under the chain's Traffic
 * line. Shares only, never requests per second: the router can send one
 * client request to several providers (to compare their answers, as a backup
 * try, or as a retry), so the tries add up to more than the clients sent, and
 * a stacked rate here read as a second, bigger "traffic" figure.
 * Live data: /api/metrics/upstream-mix, one range read - not the expanded
 * row's chain-series bundle, whose other reads only an open row needs.
 * Honest-state notes:
 *  - the counts are the requests the router SENT: a retried request counts at
 *    every upstream it reached, so the shares are of those, not of clients';
 *  - "Cache" is the relay cache answering with no upstream at all;
 *  - past the five biggest, upstreams are summed into "Other" rather than
 *    drawn as slivers nobody can read. */

import { useMemo } from "react";
import { buildChainMetaByIndex, type MetricWindow, type UpstreamMix } from "@sr/shared";
import { useApi } from "@/hooks/use-api";
import { useFilters } from "@/components/gateway/FiltersProvider";
import { ChartLegend, StackedAreaChart, type Layer } from "@/components/gateway/charts";
import { Tip } from "@/components/gateway/Tip";
import { Skel } from "@/components/gateway/Skel";
import { roFmtTime } from "@/components/metrics/InteractiveChart";
import { fmtDayTime } from "@/lib/datetime";

/** One colour per upstream, biggest first. */
const PALETTE = ["var(--series-1)", "var(--series-2)", "var(--series-3)", "var(--series-4)", "var(--series-6)", "var(--series-7)"];
const OTHER_COLOR = "var(--series-8)";
const CACHE_COLOR = "var(--series-other)";
const MAX_UPSTREAMS = 5;
const HEIGHT = 200;

const isCache = (name: string) => name.toLowerCase() === "cached";

export function ChainTrafficByProvider({ spec, timeWindow }: { spec: string; timeWindow: MetricWindow }) {
  const { scopeQ } = useFilters();
  const { data } = useApi<UpstreamMix>(`/api/metrics/upstream-mix?spec=${encodeURIComponent(spec)}&window=${timeWindow}${scopeQ}`);
  const chain = buildChainMetaByIndex(spec).name;

  const view = useMemo(() => {
    const mix = data?.upstreams ?? [];
    // One time axis for every upstream; an upstream with no point at a time took nothing then.
    const times = [...new Set(mix.flatMap((u) => u.points.map((p) => p.t)))].sort((a, b) => a - b);
    const aligned = mix.map((u) => {
      const byT = new Map(u.points.map((p) => [p.t, p.v ?? 0]));
      return { name: u.upstream, values: times.map((t) => byT.get(t) ?? 0) };
    });
    const upstreams = aligned.filter((u) => !isCache(u.name));
    const cache = aligned.filter((u) => isCache(u.name));
    const shown = upstreams.slice(0, upstreams.length > MAX_UPSTREAMS + 1 ? MAX_UPSTREAMS : upstreams.length);
    const rest = upstreams.slice(shown.length);
    const sumOf = (rows: typeof aligned) => times.map((_, i) => rows.reduce((a, u) => a + (u.values[i] ?? 0), 0));
    const layers: Layer[] = [
      ...shown.map((u, i) => ({ name: u.name, values: u.values, color: PALETTE[i % PALETTE.length]! })),
      ...(rest.length ? [{ name: `Other (${rest.length})`, values: sumOf(rest), color: OTHER_COLOR }] : []),
      ...(cache.length ? [{ name: "Cache", values: sumOf(cache), color: CACHE_COLOR }] : []),
    ];
    const total = layers.reduce((a, l) => a + l.values.reduce((s, v) => s + v, 0), 0);
    // Shares per point for the "Share" view: every point adds up to 100%.
    const perPoint = times.map((_, i) => layers.reduce((a, l) => a + (l.values[i] ?? 0), 0));
    const shareLayers = layers.map((l) => ({ ...l, values: l.values.map((v, i) => (perPoint[i] ? (v / perPoint[i]!) * 100 : 0)) }));
    const labels = times.length > 1
      ? [0, 0.25, 0.5, 0.75, 1].map((f) => roFmtTime(new Date(times[Math.round(f * (times.length - 1))]! * 1000), timeWindow))
      : null;
    return { layers, shareLayers, total, labels, times };
  }, [data, timeWindow]);

  const pct = (v: number) => (v > 0 && v < 0.1 ? "<0.1" : v.toFixed(1));

  return (
    <div className="gw-card" style={{ marginBottom: 14 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10, flexWrap: "wrap" }}>
        <div style={{ fontSize: 12, fontWeight: 600, color: "var(--text-2)", flex: 1, display: "inline-flex", alignItems: "center" }}>
          <Tip text={`**Which providers took ${chain}'s tries**, as each one's part of every moment. The router can send one request to several providers (to compare their answers, as a backup try, or as a retry), so this splits the tries, not the clients' requests. The Traffic chart above counts the requests.\n\n**Cache** is requests the relay cache answered without any provider.`}>Provider share</Tip>
        </div>
      </div>
      {!data ? (
        <Skel w="100%" h={HEIGHT} r={8} />
      ) : view.total > 0 ? (
        <>
          <StackedAreaChart layers={view.shareLayers} normalized
            height={HEIGHT} xLabels={view.labels} id={`mix-${spec}`}
            hover={{
              title: (i) => fmtDayTime((view.times[i] ?? 0) * 1000),
              fmt: (v) => `${pct(v)}%`,
            }} />
          <ChartLegend style={{ marginTop: 8 }}
            items={view.layers.map((l) => ({ label: l.name, color: l.color, square: true }))} />
        </>
      ) : (
        <div style={{ height: HEIGHT, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12, color: "var(--text-4)" }}>
          {/* Nothing listed at all is no measurement, or a read the store refused: not a zero. */}
          {data.upstreams.length ? `No requests to ${chain}'s providers in this window.` : "No data for this window."}
        </div>
      )}
    </div>
  );
}
