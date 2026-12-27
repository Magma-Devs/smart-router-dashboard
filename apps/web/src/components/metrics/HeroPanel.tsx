"use client";

/* HeroPanel - the Metrics·Overview figures, in one strip (StatStrip): what the router did for
 * reliability over the window. Five figures, each one a client can check:
 *
 *   Requests answered   answered ÷ (answered + failed), two decimals rounded
 *                       down, so it never reads 100% while a request failed
 *   Failed requests     the client got the router's error
 *   Saved by retry      failed at one provider, answered on a retry
 *   Out-of-date answers blocked   a provider behind the chain, asked again
 *   Answered from cache share of reads with no provider call
 *
 * Under a number, one short fact at most (what it is a share of, how many
 * incidents): what a figure means is in its tooltip, not under it.
 *
 * Live from /api/metrics/dashboard-summary; null values render "—" in the
 * design's muted colour with an honest sub-line, never an invented number.
 * "Failed requests" is counted from the router's logs
 * (/api/error-requests/count) - the log store's recorded counts of them, or
 * the lines themselves: no metric counts it, so without them it says so, and
 * "Requests answered" with it. */

import type { FailedRequests, HeroSummary, MetricWindow } from "@sr/shared";
import { useApi } from "@/hooks/use-api";
import { useFilters } from "@/components/gateway/FiltersProvider";
import { useRouterFilter } from "@/hooks/use-router-options";
import { StatStrip, type Stat } from "@/components/gateway/StatStrip";
import { TT } from "@/lib/tooltips";
import { fmtNum } from "@/lib/format";
import { fmtDay } from "@/lib/datetime";
import { answeredWords } from "@/lib/reliability";
import { UPTIME_OK_PCT, uptimeColor } from "@/lib/colors";

export function HeroPanel({ tw, spec }: { tw: MetricWindow; spec?: string | null }) {
  const { scopeQ } = useFilters();
  const { routerIdQ } = useRouterFilter();
  const specQ = spec ? `&spec=${encodeURIComponent(spec)}` : "";
  const { data, isLoading } = useApi<HeroSummary>(`/api/metrics/dashboard-summary?window=${tw}${specQ}${scopeQ}`);
  // Skeletons only with nothing to show. On a window change the previous
  // window's values stay up, dimmed, until the next ones land.
  const showSkeleton = isLoading && !data;
  const refreshing = isLoading && !!data;

  const retries = data?.retriesRecovered.value ?? null;   // count (null until family fires)
  const cachePct = data?.cacheOffloadPct.value ?? null;   // ratio 0..1 (null with no lookup to count)
  const reqServed = data?.requestsServed.value ?? null;
  const stale = data?.staleCaught.value ?? null;
  // Once a minute: the count moves slowly, and without recorded counts it
  // scans the window's logs. With the served count scoped to a router, the
  // failed count is scoped to it too.
  const failed = useApi<FailedRequests>(`/api/error-requests/count?window=${tw}${specQ}${scopeQ ? routerIdQ : ""}`, 60_000);
  const failedSkeleton = failed.isLoading && !failed.data;
  const failedRefreshing = failed.isLoading && !!failed.data;
  const failedN = failed.data?.available ? failed.data.value : null;
  // Recorded counts that start inside the window count from there.
  const failedSince = failed.data?.available && failed.data.since ? fmtDay(failed.data.since) : null;
  // Why the failed count can't be read, in the card's words; null when it can.
  const failedWhy = failed.error && !failed.data ? "couldn't load the count"
    : failed.data && !failed.data.available
      ? failed.data.reason === "shared-chain" ? "not split per router on a chain several routers serve"
      : failed.data.reason === "unreachable" ? "the router's logs didn't answer in time"
      : failed.data.reason === "too-large" ? "too many log lines to count in this window - pick a shorter one"
      : "requires the router's logs (LOKI_URL)"
    : null;
  // "Requests served" counts the requests the router answered; the ones it
  // gave up on aren't in it, so together they are every request - over the
  // same stretch only, so not when the failed count starts later.
  const answered = failedSince == null && failedN != null && reqServed != null ? answeredWords(reqServed, failedN) : null;


  // Both figures take a colour only once the share answered is under the
  // availability target (`uptimeColor`): a few failures in millions are normal.
  const answeredPct = answered && reqServed != null && failedN != null ? (reqServed / (reqServed + failedN)) * 100 : null;
  const breach = answeredPct != null && answeredPct < UPTIME_OK_PCT ? uptimeColor(answeredPct) : undefined;
  const none = "var(--text-4)";

  // What clients got first, then what the router did about the rest.
  const stats: Stat[] = [
    { key: "answered", label: "Requests answered", tip: TT.requestsAnswered,
      value: answered ? answered.value : "—", color: answered ? breach : none,
      sub: answered ? answered.sub
        : failedWhy ?? (failedSince ? `failed requests are counted since ${failedSince} only` : reqServed === 0 ? "no requests in this window" : null),
      loading: showSkeleton || failedSkeleton, dim: failedRefreshing },
    { key: "failed", label: "Failed requests", tip: TT.failedRequests,
      value: failedN != null ? fmtNum(failedN) : "—", color: failedN == null ? none : breach,
      sub: failedWhy ?? (failedSince ? `since ${failedSince}, when the counts start` : null),
      loading: showSkeleton || failedSkeleton, dim: failedRefreshing },
    { key: "retries", label: "Saved by retry", tip: TT.successfulRetries,
      value: retries != null ? fmtNum(retries) : "—", color: retries != null ? undefined : none,
      sub: retries != null ? null : "no retries recorded yet", loading: showSkeleton },
    { key: "stale", label: "Out-of-date answers blocked", tip: TT.staleDetected,
      value: stale != null ? fmtNum(stale) : "—", color: stale != null ? undefined : none, loading: showSkeleton },
    { key: "cache", label: "Answered from cache", tip: TT.cacheOffload,
      value: cachePct != null ? `${Math.round(cachePct * 100)}%` : "—", color: cachePct != null ? undefined : none,
      // The router has no cache series until its first lookup, so their absence
      // does not tell a cache that is off from one nothing has asked yet.
      sub: cachePct != null ? "of reads"
        : data?.emitted.cache ? "no cache lookups in this window"
        : "cache off, or not used yet", loading: showSkeleton },
  ];

  return <StatStrip stats={stats} dim={refreshing} columns="minmax(0, 1.4fr) repeat(4, minmax(0, 1fr))" />;
}
