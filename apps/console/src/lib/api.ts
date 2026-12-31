/** What the console's api answers (`apps/api/src/console/routes/customer.ts`). */
export interface Me {
  email: string;
  plan: { name: string; requestsPerSecond: number; requestsPerDay: number };
  credits: { metered: boolean; available: number };
  suspended: boolean;
  apps: { count: number; max: number };
}

export interface App {
  id: string;
  name: string;
  description: string | null;
  createdAt: string;
  keyReplacedAt: string | null;
  blocked: boolean;
}

export interface Endpoint {
  chain: string;
  interface: string;
  url: string;
}

export const WINDOWS = ["24h", "7d", "30d"] as const;
export type UsageWindow = (typeof WINDOWS)[number];

export interface Totals {
  calls: number;
  failedCalls: number;
  requests: number;
  cacheHits: number;
  latencyAvgMs: number | null;
  latencyP95Ms: number | null;
}

export interface Usage {
  window: UsageWindow;
  from: string;
  to: string;
  step: "hour" | "day";
  totals: Totals;
  series: { at: string; calls: number; failedCalls: number }[];
  byChain: ({ chain: string } & Totals)[];
  byMethod: { method: string; calls: number }[];
  byApp: { id: string; name: string; deleted: boolean; calls: number; failedCalls: number }[];
  countedAt: string | null;
}

export function usagePath(window: UsageWindow, app: string, chain: string): string {
  const query = new URLSearchParams({ window });
  if (app) query.set("app", app);
  if (chain) query.set("chain", chain);
  return `/api/console/usage?${query}`;
}

/** Failed calls as a share of all, or null with no calls to share. */
export const failedShare = (t: { calls: number; failedCalls: number }): number | null =>
  t.calls > 0 ? t.failedCalls / t.calls : null;

/** A share, never rounded to a number it is not: some failures are not 0%. */
export function fmtShare(share: number | null): string {
  if (share === null) return "—";
  if (share > 0 && share < 0.0001) return "<0.01%";
  if (share < 1 && share > 0.999) return ">99.9%";
  return `${(share * 100).toFixed(share < 0.1 && share > 0 ? 2 : 0)}%`;
}

/** One request a person can paste into a terminal. The key is theirs to fill
 *  in, so a screenshot of the page shows none. */
export function example(endpoint: Endpoint | undefined): string | null {
  if (!endpoint) return null;
  return [
    `curl ${endpoint.url} \\`,
    "  -H 'Authorization: Bearer YOUR_KEY' \\",
    "  -H 'Content-Type: application/json' \\",
    `  -d '{"jsonrpc":"2.0","id":1,"method":"eth_blockNumber","params":[]}'`,
  ].join("\n");
}
