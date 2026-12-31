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

export function usagePath(window: UsageWindow, app: string, chain: string, base = "/api/console/usage"): string {
  const query = new URLSearchParams({ window });
  if (app) query.set("app", app);
  if (chain) query.set("chain", chain);
  return `${base}?${query}`;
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

/** What staff read (`apps/api/src/console/routes/admin.ts`). */
export interface Plan {
  id: string;
  slug: string;
  name: string;
  requestsPerSecond: number;
  requestsPerDay: number;
  metered: boolean;
  signupCredits: number;
  maxApps: number;
  isDefault: boolean;
  archivedAt: string | null;
  customers: number;
}

export interface CustomerRow {
  id: string;
  email: string;
  status: string;
  plan: string;
  requestsPerSecond: number;
  requestsPerDay: number;
  overridden: boolean;
  suspended: boolean;
  metered: boolean;
  creditsAvailable: number;
  apps: number;
  calls30d: number;
}

export interface HistoryEvent {
  at: string;
  action: string;
  by: string | null;
  appId: string | null;
  detail: Record<string, unknown>;
}

export interface Customer {
  id: string;
  email: string;
  status: string;
  plan: { id: string; name: string; requestsPerSecond: number; requestsPerDay: number };
  limits: { requestsPerSecond: number; requestsPerDay: number };
  override: { requestsPerSecond: number | null; requestsPerDay: number | null; note: string | null };
  suspended: boolean;
  suspendedReason: string | null;
  credits: { metered: boolean; available: number };
  apps: App[];
  events: HistoryEvent[];
}

export interface Invite {
  id: string;
  email: string;
  role: string;
  expiresAt: string;
  state: "pending" | "expired" | "revoked";
}

/** Why a customer's keys do not work, or null when they do. */
export function stoppedBecause(c: { status: string; suspended: boolean; metered: boolean; creditsAvailable: number }): string | null {
  if (c.status !== "active") return "Account closed";
  if (c.suspended) return "On hold";
  return c.metered && c.creditsAvailable <= 0 ? "No credits" : null;
}

/** A whole number as people type it, `10,000` included; null for anything else. */
export function typedNumber(text: string): number | null {
  const plain = text.trim().replace(/^\u2212/, "-").replace(/[,_\s]/g, "");
  if (!/^[+-]?\d{1,15}$/.test(plain)) return null;
  return Number(plain);
}

export interface LimitsForm {
  planId: string;
  /** Empty: the plan's. */
  requestsPerSecond: string;
  requestsPerDay: string;
  note: string;
}

export function limitsForm(c: Customer): LimitsForm {
  return {
    planId: c.plan.id,
    requestsPerSecond: c.override.requestsPerSecond?.toString() ?? "",
    requestsPerDay: c.override.requestsPerDay?.toString() ?? "",
    note: c.override.note ?? "",
  };
}

/** Only what the form changed, so the history says no more than was done.
 *  Null when a field cannot be read or nothing changed. */
export function limitsChange(c: Customer, form: LimitsForm): Record<string, unknown> | null {
  const before = limitsForm(c);
  const change: Record<string, unknown> = {};
  if (form.planId !== before.planId) change.planId = form.planId;
  for (const field of ["requestsPerSecond", "requestsPerDay"] as const) {
    const text = form[field].trim();
    const value = text === "" ? null : typedNumber(text);
    if (text !== "" && (value === null || value < 1 || value > 2_147_483_647)) return null;
    if (value !== c.override[field]) change[field] = value;
  }
  const note = form.note.trim() || null;
  if (note !== c.override.note) change.note = note;
  return Object.keys(change).length > 0 ? change : null;
}

/** One line of a customer's history, in words. */
export function eventWords(event: HistoryEvent, plans: Pick<Plan, "id" | "name">[], apps: Pick<App, "id" | "name">[]): string {
  const { action, detail } = event;
  const n = (v: unknown) => Number(v).toLocaleString("en-US");
  const app = String(detail.name ?? apps.find((a) => a.id === event.appId)?.name ?? "a deleted app");
  const because = (v: unknown) => (v ? `: ${String(v)}` : "");
  switch (action) {
    case "credits.added": {
      const credits = Number(detail.credits);
      return `${credits > 0 ? "Gave" : "Took back"} ${n(Math.abs(credits))} credits${because(detail.note)}`;
    }
    case "app.created": return `Made the app ${app}`;
    case "app.deleted": return `Deleted ${app}`;
    case "app.key_replaced": return `Replaced the key of ${app}`;
    case "app.blocked": return `Blocked ${app}${because(detail.reason)}`;
    case "app.unblocked": return `Unblocked ${app}`;
    case "customer.changed": {
      const said: string[] = [];
      if (detail.planId !== undefined) said.push(`Moved to the plan ${plans.find((p) => p.id === detail.planId)?.name ?? "of another id"}`);
      const limit = (v: unknown, unit: string) => said.push(v === null ? `Requests ${unit} back to the plan's` : `${n(v)} requests ${unit}`);
      if (detail.requestsPerSecond !== undefined) limit(detail.requestsPerSecond, "a second");
      if (detail.requestsPerDay !== undefined) limit(detail.requestsPerDay, "a day");
      if (detail.suspended === true) said.push(`Put on hold${because(detail.suspendedReason)}`);
      if (detail.suspended === false) said.push("Taken off hold");
      if (detail.note) said.push(`Note: ${String(detail.note)}`);
      return said.join(". ") || "Changed the note";
    }
    default: return action;
  }
}

interface PlanForm {
  name: string;
  requestsPerSecond: string;
  requestsPerDay: string;
  maxApps: string;
  signupCredits: string;
  metered: boolean;
  isDefault: boolean;
}

/** What a plan form sends: all of a new plan, only what changed of an old one.
 *  Null when it cannot be sent. */
export function planInput(form: PlanForm, plan: Plan | null): Record<string, unknown> | null {
  const name = form.name.trim();
  // The id in the history. Made once from the name, and kept when it changes.
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32);
  if (!name || (!plan && !slug)) return null;
  const all: Record<string, unknown> = { name, metered: form.metered, isDefault: form.isDefault };
  for (const field of ["requestsPerSecond", "requestsPerDay", "maxApps"] as const) {
    const value = typedNumber(form[field]);
    if (value === null || value < 1 || value > 2_147_483_647) return null;
    all[field] = value;
  }
  const credits = form.metered ? typedNumber(form.signupCredits) : (plan?.signupCredits ?? 0);
  if (credits === null || credits < 0) return null;
  all.signupCredits = credits;
  if (!plan) return { slug, ...all };
  const changed = Object.entries(all).filter(([key, value]) => plan[key as keyof Plan] !== value);
  return changed.length > 0 ? Object.fromEntries(changed) : null;
}
