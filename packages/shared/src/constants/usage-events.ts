/**
 * The dashboard's own usage events (MAG-5373): what Mixpanel's autocapture
 * cannot see - a chain or a time range picked, a row opened, how long a view
 * took to have its data. The web
 * sends them through Mixpanel's browser SDK beside the clicks, page views and
 * session replays the SDK records itself, every one cleaned here first.
 *
 * Every field is a closed list, a yes/no, a bounded number, a chain's spec, a
 * window key or one of the api's listed reads. Nothing free-form is ever
 * kept: no user, no request ID or hash, no typed text, no filter value, no
 * node url. A field not listed here, or a value not in its form, is dropped
 * (`cleanUsageProps`), so a mistake in the web can't send one.
 */
import { WINDOWS } from "./windows.js";

export const USAGE_PAGES = ["metrics", "upstreams", "team", "audit", "account", "standalone", "ask", "other"] as const;
export const USAGE_TABS = ["metrics", "upstreams", "errors", "transactions", "none"] as const;
/** What kind of deployment an event comes from, set per deployment (`USAGE_TENANT_TYPE`): our own tests and demos are left out of customer reports. */
export const TENANT_TYPES = ["customer", "internal_test", "demo"] as const;
export type TenantType = (typeof TENANT_TYPES)[number];
/** What an Ask question is about, decided in the browser from its words (`askTopicOf`): the words themselves are never sent. */
export const ASK_TOPICS = ["chain", "provider", "error", "usage", "config", "other"] as const;
export type AskTopic = (typeof ASK_TOPICS)[number];
const LISTS = ["errors", "transactions"] as const;
/** The page an Ask question was asked about (`AskPageContext.page`). */
const ASK_PAGES = ["overview", "dashboard", "metrics", "upstreams", "ask"] as const;
/** Why an Ask run ended without an answer: the api's `AskErrorCode`s a run can end with. */
export const USAGE_ASK_ERRORS = [
  "ASK_TURNED_OFF",
  "ASK_UNAVAILABLE",
  "ASK_BUDGET_LIMIT",
  "ASK_BUDGET_BUSY",
  "ASK_MCP_UNAVAILABLE",
  "ASK_IDENTITY_MISMATCH",
  "ASK_TOOL_DENIED",
  "ASK_BEDROCK_UNAVAILABLE",
  "ASK_INVALID_ANSWER",
  "ASK_TRUNCATED",
  "ASK_CANCELLED",
  "ASK_INTERRUPTED",
  "ASK_TIMEOUT",
  "ASK_LIMIT_REACHED",
  "other",
] as const;

/**
 * A clickable element's stable name (`data-track`), sent with Mixpanel's
 * clicks, dead clicks and rage clicks: `<area>.<element>`, lower case and
 * underscores, the same for every row of a list. A name, never a value: no
 * id, chain, address or typed text in it.
 */
export const TRACK_NAME = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){1,3}$/;
export const isTrackName = (v: unknown): v is string => typeof v === "string" && v.length <= 64 && TRACK_NAME.test(v);

/** How one field is checked. */
export type UsageField =
  | readonly string[]
  | "bool"
  | "count"
  | "seconds"
  | "chain"
  | "window"
  | "view"
  | "id";

export const USAGE_EVENTS = {
  tab_change: { from: USAGE_TABS, to: USAGE_TABS },
  chain_pick: { chain: "chain", from: ["list", "router-row", "cleared"] },
  router_pick: { from: ["list"] },
  time_range_change: { from: "window", to: "window" },
  row_open: {
    list: LISTS,
    result: ["recovered", "error-reply", "failed", "write-unknown", "unknown", "ok", "accepted", "rejected", "failed-on-chain"],
  },
  panel_open: { panel: ["router-row", "chart-tile", "provider", "see-requests", "errors-bar", "timeline-line", "grouped-error"] },
  filter_use: { list: LISTS, filter: ["view", "result", "retryable", "error-type", "customer", "method", "provider", "time"] },
  load_older: { list: LISTS },
  /**
   * Time to information: a page or tab has all its data on screen. Seconds
   * from opening it until its reads settled the first time, how many reads it
   * took and how many failed. Zero reads: everything came from the cache.
   */
  view_ready: { page: USAGE_PAGES, tab: USAGE_TABS, seconds: "seconds", reads: "count", failed: "count" },
  /** A "More about this" note held open: where the words on screen weren't enough. */
  help_open: { page: USAGE_PAGES, tab: USAGE_TABS },
  /** Polling paused after an hour with nobody at the page: left open, likely on a screen. */
  idle_paused: { page: USAGE_PAGES, tab: USAGE_TABS },
  /** A read that failed (network or server error), or answered after 10 seconds. */
  view_problem: { view: "view", problem: ["did-not-load", "slow"], seconds: "seconds" },
  /**
   * A question sent to Ask: which conversation, how long it was, what it is
   * about (`topic`, decided in the browser), and where the person came from:
   * the page, chain and time window they had open before Ask. `page` is
   * always `ask` since Ask became one page, and `chain` only says whether the
   * question was sent with a chain. Never the question.
   */
  ask_question: {
    view: ["panel", "full"],
    page: ASK_PAGES,
    new_chat: "bool",
    chain: "bool",
    conversation_id: "id",
    question_length: "count",
    topic: ASK_TOPICS,
    from_page: USAGE_PAGES,
    selected_chain: "chain",
    selected_window: "window",
  },
  /** A question this tab sent came to an end: how, why not, and the seconds from sending it. Never the answer. */
  ask_answer: {
    result: ["succeeded", "failed", "cancelled", "interrupted"],
    error: USAGE_ASK_ERRORS,
    seconds: "seconds",
    sections: "count",
    evidence: "count",
    conversation_id: "id",
  },
  /** Thumbs up or down on an answer. */
  ask_feedback: { conversation_id: "id", rating: ["up", "down"] },
  /** Another question in a conversation that already has an answer: seconds since the last answer ended. */
  ask_follow_up: { conversation_id: "id", seconds: "seconds" },
  /** An answer copied with its Copy button. */
  ask_copy: { conversation_id: "id" },
  /** The person left the Ask page, or closed the tab on it, after asking: how long they stayed, how many answers they got, whether they rated one. */
  ask_leave: { conversation_id: "id", seconds: "seconds", answers: "count", rated: "bool", to_page: [...USAGE_PAGES, "closed"] },
  /**
   * One per visit: a visit ends when the last tab of the dashboard closes, or
   * after 30 minutes with no activity. `seconds` from its first activity to
   * its last; the page and tab it ended on; how many pages and tabs it
   * opened. `ended_by` says which: `closed`, `idle`, or `late` for a visit
   * whose end was only seen at the next one (sent then, at the time it ended).
   */
  visit_end: {
    visit_id: "id",
    seconds: "seconds",
    exit_page: USAGE_PAGES,
    exit_tab: USAGE_TABS,
    views: "count",
    ended_by: ["closed", "idle", "late"],
  },
} as const satisfies Record<string, Record<string, UsageField>>;

export type UsageEventName = keyof typeof USAGE_EVENTS;

/** Values of one event's fields, as the web passes them. */
export type UsageProps = Record<string, string | number | boolean | null | undefined>;

export const USAGE_EVENT_NAMES = Object.keys(USAGE_EVENTS) as UsageEventName[];

const CHAIN = /^[A-Z0-9]{2,24}$/;
/** An opaque id of ours: a chat's or a visit's UUID. */
const ID = /^[a-f0-9][a-f0-9-]{7,63}$/;
const MAX_SECONDS = 86_400;
const MAX_COUNT = 100_000;

export const isUsageEventName = (s: string): s is UsageEventName =>
  Object.prototype.hasOwnProperty.call(USAGE_EVENTS, s);

/**
 * The api's reads, as a view is named: every GET path under `/api/`, with
 * `:id` where the path carries an id, a hash or something typed. A look-up's
 * path ends in what was typed (`/api/requests/<typed>`), which may be any
 * text, so a view is one of these and never a segment of the path itself.
 * The api's tests hold the list to the routes it registers.
 */
export const USAGE_VIEWS = [
  "/api/account/me",
  "/api/account/sessions",
  "/api/audit/catalog",
  "/api/audit/events",
  "/api/audit/tokens",
  "/api/config/routers",
  "/api/error-requests",
  "/api/error-requests/count",
  "/api/metrics/block-heights",
  "/api/metrics/chain-series",
  "/api/metrics/chains",
  "/api/metrics/cross-validation",
  "/api/metrics/dashboard",
  "/api/metrics/dashboard-summary",
  "/api/metrics/downtime-avoided",
  "/api/metrics/error-incidents",
  "/api/metrics/errors",
  "/api/metrics/methods",
  "/api/metrics/pulse",
  "/api/metrics/query",
  "/api/metrics/reads",
  "/api/metrics/retries",
  "/api/metrics/routers",
  "/api/metrics/routers-rollup",
  "/api/metrics/rps",
  "/api/metrics/specs",
  "/api/metrics/traffic",
  "/api/metrics/unavailable",
  "/api/metrics/upstream-detail",
  "/api/metrics/upstream-mix",
  "/api/metrics/upstream-peers",
  "/api/metrics/upstream-timeline",
  "/api/metrics/upstreams",
  "/api/metrics/websocket",
  "/api/requests/:id",
  "/api/team/invites",
  "/api/team/members",
  "/api/transactions",
  "/api/transactions/:id",
  "/api/transactions/over-time",
  "/api/usage/config",
  "/api/usage/viewers/:id",
] as const;

const VIEW_SET: ReadonlySet<string> = new Set(USAGE_VIEWS);

/**
 * An api path as a view name: the query dropped, then the listed view it is,
 * or the listed view it becomes with its last segment as `:id`. Null for a
 * path that is neither, so nothing off the list is ever a view.
 */
export function usageViewOf(path: string): string | null {
  const bare = path.split(/[?#]/)[0] ?? "";
  if (VIEW_SET.has(bare)) return bare;
  const withId = `${bare.slice(0, bare.lastIndexOf("/") + 1)}:id`;
  return VIEW_SET.has(withId) ? withId : null;
}

function cleanValue(field: UsageField, v: unknown): string | number | boolean | undefined {
  if (Array.isArray(field)) return typeof v === "string" && field.includes(v) ? v : undefined;
  switch (field) {
    case "bool":
      return typeof v === "boolean" ? v : undefined;
    case "count":
      return typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.min(Math.round(v), MAX_COUNT) : undefined;
    case "seconds":
      return typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.round(Math.min(v, MAX_SECONDS) * 10) / 10 : undefined;
    case "chain":
      return typeof v === "string" && CHAIN.test(v) ? v : undefined;
    case "window":
      return typeof v === "string" && Object.prototype.hasOwnProperty.call(WINDOWS, v) ? v : undefined;
    case "view":
      return typeof v === "string" ? usageViewOf(v) ?? undefined : undefined;
    case "id":
      return typeof v === "string" && ID.test(v) ? v : undefined;
    default:
      return undefined;
  }
}

/**
 * An event's fields as the catalog allows them: unknown fields and values not
 * in their form are left out. Null for an event the catalog doesn't name.
 */
export function cleanUsageProps(name: string, props: unknown): Record<string, string | number | boolean> | null {
  if (!isUsageEventName(name)) return null;
  const spec = USAGE_EVENTS[name] as Record<string, UsageField>;
  const out: Record<string, string | number | boolean> = {};
  if (props && typeof props === "object") {
    for (const [k, field] of Object.entries(spec)) {
      const v = cleanValue(field, (props as Record<string, unknown>)[k]);
      if (v !== undefined) out[k] = v;
    }
  }
  return out;
}

/**
 * Words that file a question under a topic, checked in this order: a
 * question about a failing provider is an error question first. Whole words,
 * any case. A question that matches none is `other`.
 */
const TOPIC_WORDS: [AskTopic, RegExp][] = [
  ["error", /\b(errors?|fail(s|ed|ing|ures?)?|timeouts?|timed out|down|outages?|incidents?|reject(s|ed|ions?)?|refused|broken|5\d\d|429|unhealthy|wrong|problems?|issues?)\b/i],
  ["provider", /\b(providers?|upstreams?|nodes?|endpoints?|vendors?|backups?|failover)\b/i],
  ["config", /\b(config(uration)?|settings?|routing|routes?|retr(y|ies)|hedg(e|ing)|cach(e|ing)|cross.?validation|quorum|set ?up|enable|disable|add|remove)\b/i],
  ["usage", /\b(traffic|requests?|rps|volume|usage|how many|count|latency|slow(er|est)?|fast(er|est)?|p9[59]|p50|throughput|transactions?|calls?)\b/i],
  ["chain", /\b(chains?|blocks?|heights?|sync(ed|ing)?|lag(ging)?|mainnet|testnet|networks?|ethereum|eth|solana|bitcoin|polygon|arbitrum|base|cosmos|tron|sui)\b/i],
];

/** What an Ask question is about, from its words. Only the topic leaves the browser. */
export function askTopicOf(question: string): AskTopic {
  for (const [topic, words] of TOPIC_WORDS) if (words.test(question)) return topic;
  return "other";
}
