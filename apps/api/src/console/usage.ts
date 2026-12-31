import { and, eq, sql } from "drizzle-orm";
import type { Database } from "@sr/db";
import { apps, LATENCY_EDGES_MS } from "@sr/db/console";
import { notFound } from "./errors.js";
import { rowsOf } from "./rows.js";

/**
 * A customer's own usage, from `usage_hourly` alone. Every statement here
 * joins the usage to an app and the app to the customer it was asked for, so
 * there is no read of the table that is not somebody's.
 */
export const USAGE_WINDOWS = {
  "24h": { hours: 24, step: "hour" },
  "7d": { hours: 24 * 7, step: "hour" },
  "30d": { hours: 24 * 30, step: "day" },
} as const;
export type UsageWindow = keyof typeof USAGE_WINDOWS;

/** Methods and chains a page draws; the rest are one row, `other`. */
const TOP = 20;

export interface UsageTotals {
  /** Calls, each call of a batch counted. What credits are charged by. */
  calls: number;
  failedCalls: number;
  /** Requests as sent: a batch is one. */
  requests: number;
  cacheHits: number;
  latencyAvgMs: number | null;
  latencyP95Ms: number | null;
}

export interface UsageReport {
  window: UsageWindow;
  from: string;
  to: string;
  step: "hour" | "day";
  totals: UsageTotals;
  series: { at: string; calls: number; failedCalls: number }[];
  byChain: ({ chain: string } & UsageTotals)[];
  byMethod: { method: string; calls: number }[];
  byApp: { id: string; name: string; deleted: boolean; calls: number; failedCalls: number }[];
  /** When usage was last counted, for any customer; null before the first. */
  countedAt: string | null;
}

/** The 95th percentile a histogram allows: the point inside its bucket, drawn
 *  evenly across it, and never past the slowest request seen. */
export function percentile(hist: number[], max: number, q = 0.95): number | null {
  const total = hist.reduce((a, b) => a + b, 0);
  if (total === 0) return null;
  let left = total * q;
  for (const [i, n] of hist.entries()) {
    if (n > 0 && left <= n) {
      const lower = i === 0 ? 0 : LATENCY_EDGES_MS[i - 1]!;
      const upper = Math.max(lower, Math.min(LATENCY_EDGES_MS[i] ?? max, max));
      return Math.round(lower + ((upper - lower) * left) / n);
    }
    left -= n;
  }
  return max;
}

interface TotalsRow {
  calls: string;
  failed: string;
  requests: string;
  hits: string;
  latency_sum: string;
  latency_max: string;
  hist: (string | number)[] | null;
}

function totalsOf(row: TotalsRow | undefined): UsageTotals {
  const requests = Number(row?.requests ?? 0);
  const hist = (row?.hist ?? []).map(Number);
  return {
    calls: Number(row?.calls ?? 0),
    failedCalls: Number(row?.failed ?? 0),
    requests,
    cacheHits: Number(row?.hits ?? 0),
    latencyAvgMs: requests ? Math.round(Number(row!.latency_sum) / requests) : null,
    latencyP95Ms: percentile(hist, Number(row?.latency_max ?? 0)),
  };
}

const sums = sql`
  coalesce(sum(u.call_count), 0)::bigint as calls,
  coalesce(sum(u.failed_call_count), 0)::bigint as failed,
  coalesce(sum(u.request_count), 0)::bigint as requests,
  coalesce(sum(u.cache_hit_count), 0)::bigint as hits,
  coalesce(sum(u.latency_ms_sum), 0)::bigint as latency_sum,
  coalesce(max(u.latency_ms_max), 0)::bigint as latency_max,
  array[${sql.join(
    Array.from({ length: LATENCY_EDGES_MS.length + 1 }, (_, i) => sql`coalesce(sum(u.latency_hist[${sql.raw(String(i + 1))}]), 0)::bigint`),
    sql`, `,
  )}] as hist`;

const HOUR = 3_600_000;

export async function usageReport(
  db: Database,
  userId: string,
  options: { window: UsageWindow; appId?: string; chain?: string; now?: Date },
): Promise<UsageReport> {
  if (options.appId) {
    // A deleted app's usage is still its owner's to read.
    const [mine] = await db
      .select({ id: apps.id })
      .from(apps)
      .where(and(eq(apps.id, options.appId), eq(apps.userId, userId)));
    if (!mine) throw notFound("app");
  }
  const { hours, step } = USAGE_WINDOWS[options.window];
  const now = options.now ?? new Date();
  const stepMs = step === "hour" ? HOUR : 24 * HOUR;
  // Whole buckets, the running one last: hours, or days in UTC.
  const last = Math.floor(now.getTime() / stepMs) * stepMs;
  const count = (hours * HOUR) / stepMs;
  const from = new Date(last - (count - 1) * stepMs);
  const scope = sql`
    from usage_hourly u join apps a on a.id = u.app_id
   where a.user_id = ${userId} and u.hour_bucket >= ${from.toISOString()}::timestamptz
     ${options.appId ? sql`and u.app_id = ${options.appId}` : sql``}
     ${options.chain ? sql`and u.chain = ${options.chain}` : sql``}`;

  const [totals, series, chains, methods, byApp, counted] = await Promise.all([
    db.execute(sql`select ${sums} ${scope}`),
    db.execute(sql`
      select extract(epoch from date_trunc(${step}, u.hour_bucket, 'UTC'))::bigint as at,
             sum(u.call_count)::bigint as calls, sum(u.failed_call_count)::bigint as failed
        ${scope} group by 1`),
    db.execute(sql`select u.chain, ${sums} ${scope} group by u.chain order by calls desc, u.chain`),
    db.execute(sql`
      select m.key as method, sum(m.value::bigint)::bigint as calls
        from (select u.method_breakdown ${scope}) b, jsonb_each_text(b.method_breakdown) m
       group by m.key order by calls desc, m.key`),
    db.execute(sql`
      select a.id, a.name, a.deleted_at is not null as deleted,
             sum(u.call_count)::bigint as calls, sum(u.failed_call_count)::bigint as failed
        ${scope} group by a.id order by calls desc, a.name`),
    db.execute(sql`select max(updated_at) as at from usage_hourly where hour_bucket >= now() - interval '2 days'`),
  ]);

  const points = new Map(
    rowsOf<{ at: string; calls: string; failed: string }>(series).map((r) => [Number(r.at) * 1000, r]),
  );
  const countedAt = rowsOf<{ at: string | Date | null }>(counted)[0]?.at;
  const methodRows = rowsOf<{ method: string; calls: string }>(methods).map((r) => ({ method: r.method, calls: Number(r.calls) }));
  // The rollup's own `other` joins the rows folded here, so there is one.
  const shown = methodRows.filter((m) => m.method !== "other").slice(0, TOP);
  const rest = methodRows.reduce((n, m) => n + m.calls, 0) - shown.reduce((n, m) => n + m.calls, 0);

  return {
    window: options.window,
    from: from.toISOString(),
    to: now.toISOString(),
    step,
    totals: totalsOf(rowsOf<TotalsRow>(totals)[0]),
    series: Array.from({ length: count }, (_, i) => {
      const at = from.getTime() + i * stepMs;
      const row = points.get(at);
      return { at: new Date(at).toISOString(), calls: Number(row?.calls ?? 0), failedCalls: Number(row?.failed ?? 0) };
    }),
    byChain: rowsOf<TotalsRow & { chain: string }>(chains).map((r) => ({ chain: r.chain, ...totalsOf(r) })),
    byMethod: rest > 0 ? [...shown, { method: "other", calls: rest }] : shown,
    byApp: rowsOf<{ id: string; name: string; deleted: boolean; calls: string; failed: string }>(byApp).map((r) => ({
      id: r.id,
      name: r.name,
      deleted: r.deleted,
      calls: Number(r.calls),
      failedCalls: Number(r.failed),
    })),
    countedAt: countedAt ? new Date(countedAt).toISOString() : null,
  };
}
