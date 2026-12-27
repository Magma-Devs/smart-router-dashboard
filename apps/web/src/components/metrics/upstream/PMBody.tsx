"use client";

/* PMBody - the selected upstream's charts in the Upstreams deep-dive, each
 * full width, one below the other, every upstream of the chain on the same
 * chart with the selected one bold, in the order an incident is read -
 * did it fail, how much traffic, how slow, was it in sync:
 *  - Errors over time: this upstream's, a bar per 10 or 30 minutes (longer on
 *    a window of days), on the clock. Hover a bar for its counts; click it to
 *    open those requests in the Errors tab, filtered to this upstream and
 *    that stretch of time;
 *  - Request volume (req/s), Latency (p95), Latest block - sampled at ~300
 *    points and laid out by TIME on the grid the api sampled them on, so a
 *    stretch with no data is a gap, never a straight ramp across it. Hover any
 *    of them for every upstream's value at that moment;
 *  - all four on ONE time axis, labelled at round times of day, so an error
 *    bar sits over the latency spike it belongs with - and one pointer: the
 *    moment under it, on any chart, draws every chart's crosshair;
 *  - the values at that moment beside the dots under the pointer, and a
 *    legend on one line under each chart naming the lines, so every chart
 *    keeps the full width. Pointing at a name brings its line forward.
 * The prototype's selection-score and disagreement-rate panels are gone:
 * neither was something an operator could act on here. */

import { useMemo, useState, type ReactNode } from "react";
import { chartSampling, stuckAfterSec, stuckStretches, WINDOWS, type ChartGrid, type MetricWindow, type TimePoint, type UpstreamDetail, type UpstreamMetrics, type UpstreamPeers } from "@sr/shared";
import { Skel } from "@/components/gateway/Skel";
import { ColumnChart, LineChart, niceScale, type ChartHover, type ChartMarker, type Layer, type Series } from "@/components/gateway/charts";
import { useApi } from "@/hooks/use-api";
import { useFilters } from "@/components/gateway/FiltersProvider";
import { fmtComma } from "@/lib/format";
import { barSpanWords, gridTimes, timeTicks } from "@/lib/chart-time";
import { fmtDay, fmtDayTime, fmtTime } from "@/lib/datetime";
import type { ErrorsJump } from "../ErrorsBreakdown";
import { PMPanel } from "./PMPanel";
import { track } from "@/lib/usage";

/** Every chart's margins: on the left the widest axis labels' (a block
 *  height), on the right just room for the last tick - the legend sits under
 *  the chart. The four stack on one time axis, so they must share both, or
 *  the same moment lands at a different x in each. */
const PAD_X = 80;
const PAD_R = 16;

/** The relay cache's row in the volume chart: the router's own name for a
 *  reply that came from its cache, not an upstream. */
const CACHED_ROW = "Cached";

/** The peers' colours; the selected provider is always the text colour, bold. */
const PEER_COLORS = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => `var(--series-${n})`);

/** Series laid on a grid by time - NaN where one has no point there, which
 *  the chart draws as a gap. A point lands on its nearest slot. */
function onGrid(times: number[], grid: ChartGrid | undefined, series: TimePoint[][]): number[][] {
  return series.map((s) => {
    const out: number[] = new Array(times.length).fill(NaN);
    if (!grid || !times.length) return out;
    for (const p of s) {
      if (p.v == null) continue;
      const k = Math.round((p.t - grid.start) / grid.stepSec);
      if (k >= 0 && k < out.length) out[k] = p.v;
    }
    return out;
  });
}

const whenOf = (t: number | undefined) => (t ? fmtDayTime(t * 1000) : "");

/** "10 minutes", "3 hours 5 minutes" - a length of time in words. */
const durWords = (sec: number) => {
  const h = Math.floor(sec / 3600), m = Math.round((sec % 3600) / 60);
  const hw = h ? `${h} hour${h === 1 ? "" : "s"}` : "", mw = m ? `${m} minute${m === 1 ? "" : "s"}` : "";
  return [hw, mw].filter(Boolean).join(" ") || `${sec} seconds`;
};

const fmtMs = (v: number) => `${fmtComma(Math.round(v))} ms`;
/** "the hour", "the 16 minutes", "the 150 seconds" - how long each point averages. */
const spanWords = (sec: number) =>
  sec % 3600 === 0 ? (sec === 3600 ? "the hour" : `the ${sec / 3600} hours`) : sec % 60 === 0 ? (sec === 60 ? "the minute" : `the ${sec / 60} minutes`) : `the ${sec} seconds`;
const fmtRps = (v: number) => (v === 0 ? "0" : v < 0.1 ? v.toFixed(3) : v < 10 ? v.toFixed(2) : fmtComma(Math.round(v)));

interface LegendRow {
  key: string;
  name: string;
  color: string;
  /** A count beside the name (the errors legend); the line legends name their lines only. */
  value?: string;
  selected?: boolean;
  /** A line for a line chart's series, a square for a bar chart's. */
  mark?: "line" | "box";
  /** Its line is hidden (the name was clicked): drawn struck through. */
  hidden?: boolean;
}

/**
 * The legend under a chart, one line left to right: which line is which. The
 * values themselves are read on the chart, beside the dots under the pointer
 * (LineChart pointLabels), where the eye already is. It starts where the plot
 * starts, and pointing at a name brings its line forward.
 */
function LegendLine({ heading, rows, foot, onFocus, onToggle }: {
  heading?: string;
  rows: LegendRow[];
  foot?: ReactNode;
  onFocus?: (key: string | null) => void;
  /** Clicking a name hides or shows its line, and the axis fits what is left. */
  onToggle?: (key: string) => void;
}) {
  return (
    <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", columnGap: 18, rowGap: 6, marginTop: 6, paddingLeft: PAD_X, paddingRight: PAD_R }}>
      {heading && <span className="gw-mono" style={{ fontSize: 11, color: "var(--text-4)",  }}>{heading}</span>}
      {rows.map((r) => (
        <span key={r.key} data-track={onToggle ? "upstreams.legend_toggle" : undefined} onMouseEnter={onFocus ? () => onFocus(r.key) : undefined} onMouseLeave={onFocus ? () => onFocus(null) : undefined}
          {...(onToggle ? {
            role: "button", tabIndex: 0, "aria-pressed": !r.hidden, title: r.hidden ? `Show ${r.name}` : `Hide ${r.name}`,
            onClick: () => onToggle(r.key),
            onKeyDown: (e: React.KeyboardEvent) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onToggle(r.key); } },
          } : {})}
          style={{ display: "inline-flex", alignItems: "center", gap: 7, minWidth: 0, cursor: onToggle ? "pointer" : undefined, opacity: r.hidden ? 0.45 : 1, textDecoration: r.hidden ? "line-through" : undefined }}>
          <span style={{ width: r.mark === "box" ? 9 : 12, height: r.mark === "box" ? 9 : r.selected ? 3 : 2, borderRadius: r.mark === "box" ? 2 : 1, background: r.color, flexShrink: 0 }} />
          <span className={r.mark === "box" ? undefined : "gw-mono"} style={{ fontSize: 11, color: r.selected ? "var(--text)" : "var(--text-2)", fontWeight: r.selected ? 600 : 400, whiteSpace: "nowrap" }}>{r.name}</span>
          {r.value != null && <span className="gw-mono gw-tnum" style={{ fontSize: 12, fontWeight: 600, color: "var(--text)" }}>{r.value}</span>}
        </span>
      ))}
      {foot && <span style={{ marginLeft: "auto", fontSize: 12, color: "var(--text-4)" }}>{foot}</span>}
    </div>
  );
}

/** The key for the latency chart's dotted grey line (Series.idle). */
function NoRequestsKey() {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
      <svg width="16" height="4" aria-hidden><line x1="1" x2="15" y1="2" y2="2" stroke="var(--text-3)" strokeWidth="2" strokeDasharray="1 4" strokeLinecap="round" /></svg>
      No requests answered
    </span>
  );
}

/** A chart, and its legend on one line under it. */
function ChartRow({ height, chart, legend }: { height: number; chart: ReactNode; legend: ReactNode }) {
  return (
    <div>
      <div style={{ height }}>{chart}</div>
      {legend}
    </div>
  );
}

/** A chart and its legend line, while they load. */
const CHART_GHOST = <Skel w="100%" h={224} r={8} />;

const empty = (text: string) => (
  <div style={{ height: 120, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12, color: "var(--text-4)" }}>{text}</div>
);

export function PMBody({ pm, detail, name, timeWindow, onOpenErrors }: {
  pm: UpstreamMetrics;
  detail: UpstreamDetail | undefined;
  name: string;
  timeWindow: MetricWindow;
  /** Opens the Errors tab on one bar's requests; without it the bars only hover. */
  onOpenErrors?: (jump: ErrorsJump) => void;
}) {
  const pid = name.replace(/[^a-zA-Z0-9_-]/g, "");
  // The selected row's chain: `detail` can still be the previous upstream's while the new one loads.
  const spec = pm.spec || detail?.spec || "";
  const chainLabel = spec || "this chain";
  const { scopeQ } = useFilters();
  const peers = useApi<UpstreamPeers>(spec ? `/api/metrics/upstream-peers?spec=${encodeURIComponent(spec)}&window=${timeWindow}${scopeQ}` : null);
  /* One pointer for all four charts - the moment under it (unix seconds),
     whichever chart it is on - and the upstream a legend row points at. */
  const [hovT, setHovT] = useState<number | null>(null);
  const [focusUp, setFocusUp] = useState<string | null>(null);
  /* Lines hidden from the legend (a name clicked), on all three line charts:
     each axis fits the lines still shown, so hiding a peer with one huge
     spike brings the rest back into view - as a click on a Grafana legend. */
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const toggleHidden = (key: string) => setHidden((h) => {
    const next = new Set(h);
    if (!next.delete(key)) next.add(key);
    return next;
  });

  /* The selected upstream last, so its bold line is drawn on top of the rest. */
  const ordered = useMemo(() => {
    const ups = peers.data?.upstreams ?? [];
    return [...ups.filter((u) => u.upstream !== name), ...ups.filter((u) => u.upstream === name)];
  }, [peers.data, name]);
  const grid = peers.data?.grid;
  // A gap of up to 10 minutes is bridged; a longer one is drawn as a gap.
  const maxGap = grid ? Math.floor(600 / grid.stepSec) : 0;
  // An empty chart after a read that failed says so, rather than "no requests".
  const peersEmpty = (series: UpstreamPeers["failed"][number], none: string) =>
    peers.isLoading ? CHART_GHOST : empty(peers.data?.failed.includes(series) ? "Couldn't read this series in time - try a shorter window." : none);
  const times = useMemo(() => gridTimes(grid), [grid]);
  const colorOf = (u: string, i: number) => (u === name ? "var(--text)" : PEER_COLORS[i % PEER_COLORS.length]!);
  /* A line pointed at in a legend comes forward; the others fade. */
  const lineOf = (u: string, i: number, all: number[], curve: Series["curve"] = "smooth", idleAll?: boolean[]): Series => {
    const faded = focusUp != null && focusUp !== u;
    // A hidden line keeps its place in the list (the hover's rows follow it) with nothing to draw.
    const values = hidden.has(u) ? all.map(() => NaN) : all;
    const idle = hidden.has(u) ? undefined : idleAll;
    return u === name
      ? { values, color: colorOf(u, i), width: 2.25, opacity: faded ? 0.25 : 1, fill: false, curve, idle }
      : { values, color: colorOf(u, i), width: focusUp === u ? 2.2 : 1.4, opacity: faded ? 0.2 : focusUp === u ? 1 : 0.8, fill: false, curve, idle };
  };
  /* The pointer snaps to the grid the lines are sampled on, so moving within
     one point doesn't redraw every chart. */
  const setHover = (t: number | null) =>
    setHovT(t == null || !grid ? t : grid.start + Math.round((t - grid.start) / grid.stepSec) * grid.stepSec);
  /* The legend's rows: this upstream first, then its peers - names only. */
  const ix = ordered.map((u, i) => ({ u, i }));
  const nameRows: LegendRow[] = [...ix.filter((x) => x.u.upstream === name), ...ix.filter((x) => x.u.upstream !== name)]
    .map(({ u, i }) => ({ key: u.upstream, name: u.upstream, color: colorOf(u.upstream, i), selected: u.upstream === name, hidden: hidden.has(u.upstream) }));
  /** The values of the lines still shown - what an axis fits. */
  const shownOf = (rows: number[][]) => rows.flatMap((vals, i) => (hidden.has(ordered[i]!.upstream) ? [] : vals.filter(Number.isFinite)));
  const hoverOf = (fmt: (v: number) => string, sub?: ChartHover["sub"]): ChartHover => ({
    title: (i) => whenOf(times[i]),
    rows: ordered.map((u) => ({ name: u.upstream, bold: u.upstream === name })),
    fmt,
    sub,
  });
  const averages = spanWords(chartSampling(timeWindow).lookbackSec);

  /* latency - p95 per upstream. The axis fits every line shown, so none is
     cut at the top. A peer with one huge spike then sets the scale and
     flattens the rest: the note under the chart names it, and a click on its
     name in the legend hides it and refits the axis. */
  const lat = useMemo(() => onGrid(times, grid, ordered.map((u) => u.latencyP95)), [times, grid, ordered]);
  const latAll = lat.flat().filter(Number.isFinite);
  const latShown = shownOf(lat);
  const latTop = niceScale(0, Math.max(latShown.length ? Math.max(...latShown) : 0, 1) * 1.05).hi;
  const selIdx = ordered.findIndex((u) => u.upstream === name);
  const selMax = selIdx >= 0 && !hidden.has(name) ? Math.max(0, ...lat[selIdx]!.filter(Number.isFinite)) : 0;
  /* Peers whose peak is over five times this upstream's: they set the scale. */
  const latTall = selMax > 0
    ? ordered
      .map((u, i) => ({ name: u.upstream, max: Math.max(0, ...lat[i]!.filter(Number.isFinite)) }))
      .filter((x) => x.name !== name && !hidden.has(x.name) && x.max > selMax * 5)
    : [];

  /* request volume - req/s per upstream, from zero */
  const rps = useMemo(() => onGrid(times, grid, ordered.map((u) => u.rps)), [times, grid, ordered]);
  /* Where an upstream was read but answered no requests (the router times
     an answer, not a failed try), it has no latency to show: the latency
     line turns into a dotted grey bridge there, at the height of the points
     either side - not a gap (which means nothing was read), and not a value
     drawn as if it had been measured. */
  const latIdle = useMemo(() => lat.map((vals, i) =>
    // The relay cache ("Cached" in the volume chart) answers without an
    // upstream, so it never has a latency of its own to miss.
    ordered[i]!.upstream === CACHED_ROW ? [] : vals.map((v, k) => !Number.isFinite(v) && Number.isFinite(rps[i]![k]!))), [lat, rps, ordered]);
  const anyIdle = latIdle.some((row) => row.some(Boolean));
  const rpsAll = rps.flat().filter(Number.isFinite);
  const rpsShown = shownOf(rps);
  const rpsHi = rpsShown.length ? Math.max(...rpsShown) : 0;

  /* latest block - the tip per upstream, straight segments (a height jumps;
     a smoothed curve would dip before the jump), on a tight axis: heights are
     huge numbers a few blocks apart, and an axis from zero stacks every line
     on the others. */
  const tips = useMemo(() => onGrid(times, grid, ordered.map((u) => u.latestBlock)), [times, grid, ordered]);
  const tipAll = tips.flat().filter(Number.isFinite);
  const tipShown = shownOf(tips);
  const tipHi = tipShown.length ? Math.max(...tipShown) : 0;
  const tipLo = tipShown.length ? Math.min(...tipShown) : 0;
  const tipPad = Math.max(1, (tipHi - tipLo) * 0.08);
  /* A tip's label adds how far behind the highest tip at that point it is. */
  const behindAt = (si: number, i: number) => {
    const best = Math.max(-Infinity, ...tips.map((t) => (Number.isFinite(t[i]!) ? t[i]! : -Infinity)));
    const v = tips[si]?.[i];
    const b = v != null && Number.isFinite(v) && Number.isFinite(best) ? best - v : 0;
    return b > 0 ? `${fmtComma(b)} behind` : null;
  };

  /* Where a provider sat on one block long enough for the fleet's "stuck on
     the same block" alert (stuckAfterSec: the chain's quiet window, then five
     minutes) while the chain moved on: an arrow at the point it stopped. The
     chain's own tip is the highest any provider reported at each point. */
  const stuckMarks: ChartMarker[] = useMemo(() => {
    if (!grid || !spec) return [];
    const best = times.map((_, k) => Math.max(-Infinity, ...tips.map((t) => (Number.isFinite(t[k]!) ? t[k]! : -Infinity))));
    return ordered.flatMap((u, si) =>
      stuckStretches(tips[si]!, best, grid.stepSec, stuckAfterSec(spec)).map((st) => ({
        si, i: st.from, label: `${u.upstream} stuck from ${fmtTime(times[st.from]! * 1000)}`,
      })));
  }, [grid, spec, times, tips, ordered]);
  const shownStuck = stuckMarks.filter((m) => !hidden.has(ordered[m.si]!.upstream));

  /* errors over time - failed attempts and provider errors per bar, on the clock.
     A bar at t covers the stepSec before it; the last one, still filling,
     only up to asOf. The legend adds up the bars, so the two always agree. */
  const eot = detail?.errorsOverTime;
  const errTimes = useMemo(() => gridTimes(eot?.grid), [eot]);
  const errVals = useMemo(() => onGrid(errTimes, eot?.grid, [eot?.failed ?? [], ...(eot?.node ? [eot.node] : [])]), [errTimes, eot]);
  const zeroGaps = (vals: number[] | undefined) => (vals ?? []).map((v) => (Number.isFinite(v) ? v : 0));
  const errStacks: Layer[] = [
    { name: "Failed attempts", values: zeroGaps(errVals[0]), color: "var(--err)" },
    ...(eot?.node ? [{ name: "Provider errors", values: zeroGaps(errVals[1]), color: "var(--warn)" }] : []),
  ];
  const sumOf = (vals: number[]) => vals.reduce((a, b) => a + b, 0);
  const errTotals = errStacks.map((l) => ({ name: l.name, color: l.color, total: sumOf(l.values) }));
  const errTotal = errTotals.reduce((s, l) => s + l.total, 0);
  const barSec = eot?.grid.stepSec ?? 0;
  const barFrom = (i: number) => (errTimes[i]! - barSec) * 1000;
  const barTo = (i: number) => Math.min(errTimes[i]!, eot?.asOf ?? Infinity) * 1000;
  const barFilling = (i: number) => eot != null && errTimes[i]! > eot.asOf;
  /* One time axis for all four: the window, ending at its newest point. The
     errors' first bar starts before it and the last is still filling, so
     both are cut at the edges - their tooltips give the whole bar. */
  const domEnd = grid?.end ?? eot?.asOf;
  const dom: [number, number] | undefined = domEnd != null ? [domEnd - WINDOWS[timeWindow].rangeSeconds, domEnd] : undefined;
  const ticks = timeTicks(dom);
  const barWords = (i: number) => {
    const from = barFrom(i), to = barTo(i);
    const end = barFilling(i) ? "now" : fmtDay(to) === fmtDay(from) || barSec < 86400 ? fmtTime(to) : fmtDayTime(to);
    return `${fmtDayTime(from)} - ${end}`;
  };

  /* The errors legend: the window's totals. */
  const errRows: LegendRow[] = errStacks.map((l, k) => ({
    key: l.name, name: l.name, color: l.color, mark: "box", value: fmtComma(errTotals[k]!.total),
  }));
  const errFoot = onOpenErrors ? "Click a bar to see its requests in the Errors tab." : undefined;
  const shared = { xDomain: dom, xTicks: ticks, hoverAt: hovT, onHoverAt: setHover, padX: PAD_X, padR: PAD_R } as const;

  return (
    <div className="gw-panels">
      <PMPanel full title="Errors over time"
        tip={`**Failed attempts**: attempts at ${name} with no usable response - a timeout, a connection error, a rate limit, an HTTP 5xx.\n\n**Provider errors**: error answers from the provider itself. Shown once the router reports them.\n\nOne bar per ${barSpanWords(barSec || 600)}, aligned to the clock; the last bar is still in progress.`}>
        {errTotal > 0 ? (
          <ChartRow height={160}
            chart={<ColumnChart stacks={errStacks} id={"pme" + pid} integerY xs={errTimes} barSpan={barSec} {...shared}
              onBarClick={onOpenErrors ? (i) => { track("panel_open", { panel: "errors-bar" }); onOpenErrors({ spec, upstream: name, from: barFrom(i), to: barTo(i) }); } : undefined}
              tooltip={(i) => (
                <>
                  <div className="gw-mono" style={{ color: "var(--text-3)", marginBottom: 6 }}>{barWords(i)}</div>
                  {errStacks.map((l) => (
                    <div key={l.name} style={{ display: "flex", alignItems: "center", gap: 7, padding: "2px 0" }}>
                      <span style={{ width: 9, height: 9, borderRadius: 2, background: l.color, flexShrink: 0 }} />
                      <span style={{ flex: 1, color: "var(--text-2)" }}>{l.name}</span>
                      <span className="gw-mono gw-tnum" style={{ color: "var(--text)", fontWeight: 600 }}>{fmtComma(l.values[i] ?? 0)}</span>
                    </div>
                  ))}
                </>
              )} />}
            legend={<LegendLine rows={errRows} foot={errFoot} />} />
        ) : eot ? empty(`No errors at ${name} in this window.`) : CHART_GHOST}
      </PMPanel>

      <PMPanel full title="Request volume"
        tip={`Requests per second each provider served, each point averaging ${averages} before it.\n\n- A gap is a stretch with no data, not zero traffic\n- Cache hits aren't counted: they never reach a provider`}>
        {rpsAll.length ? (
          <ChartRow height={200}
            chart={<LineChart series={ordered.map((u, i) => lineOf(u.upstream, i, rps[i]!))} id={"pmv" + pid} padY={16}
              yDomain={[0, rpsHi > 0 ? rpsHi * 1.1 : 0.01]} niceY yFmt={fmtRps} xs={times} maxGap={maxGap}
              hover={hoverOf((v) => `${fmtRps(v)} rps`)} hoverBox={false} pointLabels {...shared} />}
            legend={<LegendLine rows={nameRows} onFocus={setFocusUp} onToggle={toggleHidden} />} />
        ) : peersEmpty("rps", `No provider on ${chainLabel} served a request in this window.`)}
      </PMPanel>

      <PMPanel full title="Latency · p95"
        tip={`The time 95% of requests finished within, each point over ${averages} before it.\n\n- **Dotted grey line**: that provider answered no requests then, so there is no latency to show. A short pause joins the points either side; a long one runs along the bottom\n- **A gap**: no data was collected then`}>
        {latAll.length ? (
          <>
            <ChartRow height={220}
              chart={<LineChart series={ordered.map((u, i) => lineOf(u.upstream, i, lat[i]!, "smooth", latIdle[i]))} id={"pml" + pid} padY={16}
                yDomain={[0, latTop]} niceY yFmt={fmtMs} xs={times} maxGap={maxGap} hover={hoverOf(fmtMs)} hoverBox={false} pointLabels {...shared} />}
              legend={<LegendLine rows={nameRows} onFocus={setFocusUp} onToggle={toggleHidden} foot={anyIdle ? <NoRequestsKey /> : undefined} />} />
            {latTall.length > 0 && (
              <div style={{ marginTop: 6, paddingLeft: PAD_X, fontSize: 11, color: "var(--text-4)" }}>
                {latTall.map((x) => `${x.name} peaks at ${fmtMs(x.max)}`).join(", ")} and sets the scale. Click a name to hide it.
              </div>
            )}
          </>
        ) : peersEmpty("latencyP95", `No provider on ${chainLabel} served a request with a measured latency in this window.`)}
      </PMPanel>

      <PMPanel full title="Latest block"
        tip={`The block each provider reports.\n\n- **Climbing together**: in sync\n- **Flat**: stopped syncing\n- **Below the others**: behind - point at the chart to see how many blocks, against the highest tip at that moment\n- **▼ stuck**: it stayed on one block for ${durWords(stuckAfterSec(spec))} or more while the chain moved on - the point where our "stuck on the same block" alert starts counting`}>
        {tipAll.length ? (
          <ChartRow height={220}
            chart={<LineChart series={ordered.map((u, i) => lineOf(u.upstream, i, tips[i]!, "linear"))} id={"pmb" + pid} padY={16}
              yDomain={[tipLo - tipPad, tipHi + tipPad]} niceY yFmt={(v) => fmtComma(Math.round(v))} xs={times} maxGap={maxGap}
              hover={hoverOf((v) => fmtComma(Math.round(v)), behindAt)} hoverBox={false} pointLabels markers={shownStuck} {...shared} />}
            legend={<LegendLine rows={nameRows} onFocus={setFocusUp} onToggle={toggleHidden}
              foot={stuckMarks.length ? <span style={{ color: "var(--warn)" }}>▼ Stuck on one block for {durWords(stuckAfterSec(spec))} or more</span> : undefined} />} />
        ) : peersEmpty("latestBlock", `No provider on ${chainLabel} reported a block in this window.`)}
      </PMPanel>
    </div>
  );
}
