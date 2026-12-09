import { z } from "zod";
import { RECORDED_OUTCOMES } from "../error-requests.js";
import { FAILED_PIPELINE, PARSED_PIPELINE, RELAY_END } from "../relay-end.js";
import { TX_EVENT_FILTER } from "../transactions.js";
import { LOG_PIPELINE, RECORDED_TX } from "../transactions-over-time.js";
import { ENDPOINT_METRICS, RECORDED, RECORDED_INTERVAL_SECONDS, TIP_WINDOW } from "@sr/shared";

/** The longest window a count from the recorded series or the provider counters may cover. */
export const MAX_COUNT_SECONDS = 30 * 86_400;
/** The longest window a raw read may cover: log lines, and the per-customer counters. */
export const MAX_RAW_SECONDS = 86_400;
/** What a refused window tells the model, which then reads again. */
export const WINDOW_REFUSED = `The window must be ordered, end at most 5 minutes from now and span at most ${MAX_COUNT_SECONDS / 86_400} days for counts, ${MAX_RAW_SECONDS / 3600} hours for per-customer counts and request samples. Read again with a shorter window, or several consecutive ones.`;
/** How far back the fleet's stores answer (devops-magmadevs: smart-router-fleet-loki
 * `retention_period`, smart-router-fleet-mimir's query contract). */
export const LOG_RETENTION_DAYS = 45;
export const METRICS_RETENTION_DAYS = 90;

/**
 * The per-provider counter of node-error replies: an answered relay whose reply is an RPC error.
 * On a router that carries MAG-5250 a caller's own mistake (a revert, a bad parameter) is not
 * one, even inside an upstream 5xx: it is no provider's failure.
 */
export const PROVIDER_NODE_ERRORS = "smartrouter_node_errors_total";

/** An ISO 8601 time, which the server turns into Unix seconds; one without a zone is UTC. */
export const isoTime = z.iso.datetime({ offset: true, local: true });

/** An `isoTime` in Unix seconds. */
export function isoSeconds(iso: string): number {
  return Math.floor(Date.parse(/(?:[zZ]|[+-]\d\d:?\d\d)$/.test(iso) ? iso : `${iso}Z`) / 1000);
}

/** The router's log lines at warn or error, counted once a minute by the fleet's Loki ruler. */
export const RECORDED_WARN_ERROR = "smartrouter_warn_error_lines:count1m";

/** How many of the most frequent warn and error messages one summary returns. */
export const TOP_MESSAGES = 30;

/**
 * The fleet Loki ruler's counts of requests that met an error, from each
 * request's `relay_end` event (devops-magmadevs: smart-router-fleet-loki,
 * group `smartrouter-relay-errors`). `errors` counts each request that did not
 * end ok, by `outcome`, `error_code` and `stop_reason`; `firstFailedAttempt`
 * counts each request with a failed upstream attempt, once, by the first one
 * (`attempt_outcome`, `attempt_error_code`) and the request's `outcome`. A
 * request that did not end ok and had an attempt fail is in both, so the
 * summary reads the second only where `outcome="ok"`: the recovered requests.
 */
export const RECORDED_RELAY_ERRORS = {
  errors: "smartrouter_relay_errors:count1m",
  firstFailedAttempt: "smartrouter_relay_first_failed_attempt:count1m",
} as const;

/**
 * Whether the relay error group recorded anything in the 15 days before a
 * window, on any chain: read at the window's start when neither series has a
 * sample in it, it tells a window that counted nothing from one the store does
 * not record yet.
 */
export const RELAY_ERRORS_RECORDED = `count(last_over_time(${RECORDED_RELAY_ERRORS.errors}[15d]) or last_over_time(${RECORDED_RELAY_ERRORS.firstFailedAttempt}[15d]))`;

/**
 * The router's per-customer counters: each client request once, with its final
 * outcome, under the caller's `customer-id` header (labels spec, apiInterface,
 * customer, method). Prometheus counters, so they have no log-line fallback.
 */
export const CUSTOMER_COUNTERS = {
  requests: "smartrouter_customer_requests_total",
  failures: "smartrouter_customer_requests_failed_total",
} as const;

/**
 * The fleet ruler's per-customer request and failure rates, by spec and
 * customer: the probe's share of a chain's requests is read from these, a
 * window's total being the sum of its samples times the one-minute interval.
 */
export const RECORDED_CUSTOMER = {
  requests: "spec_router_customer:smartrouter_customer_requests_total:rate2m15s",
  failures: "spec_router_customer:smartrouter_customer_requests_failed_total:rate2m15s",
} as const;

/** The customer-id the hub's serving probes send: Magma's own traffic, never the reader's customer. */
export const SERVING_PROBE_CUSTOMER = "magma-serving-probe";

/** How many customers, and customer-method pairs, one customers summary returns. */
export const TOP_CUSTOMERS = 50;
export const TOP_CUSTOMER_METHODS = 30;

/** A customer-id value the summary may select by: plain id characters, the router's own 128-byte bound. */
const CUSTOMER_ID = /^[A-Za-z0-9._:@+=/-]{1,128}$/;
/** A method-name prefix: letters, digits, `_` and `/` only, so it is literal inside a regex matcher. */
const METHOD_PREFIX = /^[A-Za-z0-9_/]{1,64}$/;

export const requestSummaryInput = z
  .object({
    measure: z
      .enum(["requests", "transactions", "errors", "customers", "providers", "blocks"])
      .optional(),
    sourceId: z
      .string()
      .regex(/^[a-z0-9][a-z0-9_-]{0,63}$/)
      .optional(),
    chain: z
      .string()
      .regex(/^[A-Za-z0-9_-]{2,32}$/)
      .optional(),
    customer: z.string().regex(CUSTOMER_ID).optional(),
    methodPrefixes: z.array(z.string().regex(METHOD_PREFIX)).min(1).max(8).optional(),
    start: z.number().int().nonnegative().optional(),
    end: z.number().int().nonnegative().optional(),
    from: isoTime.optional(),
    to: isoTime.optional(),
  })
  .strict()
  .refine((input) => !(input.start !== undefined && input.from !== undefined), {
    message: "give start or from, not both",
  })
  .refine((input) => !(input.end !== undefined && input.to !== undefined), {
    message: "give end or to, not both",
  })
  .refine((input) => {
    const { start, end } = windowInput(input);
    return start === undefined || end === undefined || start < end;
  })
  .refine(
    (input) =>
      input.measure === "customers" ||
      (input.customer === undefined && input.methodPrefixes === undefined),
    { message: "customer and methodPrefixes narrow measure=customers only" },
  );

/** The window a tool input names, in Unix seconds: `start`/`end`, or `from`/`to` converted. */
export function windowInput(input: { start?: number; end?: number; from?: string; to?: string }): {
  start?: number;
  end?: number;
} {
  const seconds = (iso?: string) => (iso === undefined ? undefined : isoSeconds(iso));
  return { start: input.start ?? seconds(input.from), end: input.end ?? seconds(input.to) };
}

/** One recorded count, and the same count over the raw log lines for when the series has nothing. */
export interface SummaryCount {
  name: string;
  query: string;
  raw?: string;
  /** Read beside the counts asked for; it spends none of the run's reads. */
  uncounted?: true;
}

/**
 * Same recorded families as the dashboard. One bounded window and the same
 * labels for every count; no guessed metric names or zero fallback. Where
 * `customerId` is known, each count also carries `raw`: the same count over
 * this customer's router lines in Loki, with the recorded rule's own filters,
 * for a window the series has nothing for.
 */
export function requestSummaryQueries(
  input: z.infer<typeof requestSummaryInput>,
  defaults: { start: number; end: number },
  customerId?: string,
) {
  const named = windowInput(input);
  const end = named.end ?? defaults.end;
  const start =
    named.start ??
    (named.end === undefined ? defaults.start : end - (defaults.end - defaults.start));
  const seconds = end - start;
  if (
    !Number.isInteger(seconds) ||
    seconds < 1 ||
    seconds > (input.measure === "customers" ? MAX_RAW_SECONDS : MAX_COUNT_SECONDS) ||
    end > Math.floor(Date.now() / 1000) + 300
  )
    return null;
  const chain = input.chain?.toLowerCase();
  const selector = chain ? `{chain=${JSON.stringify(chain)}}` : "";
  // The customer's router streams, as router_recent_requests selects them.
  const lines =
    customerId && /^[a-z0-9][a-z0-9-]{0,63}$/.test(customerId)
      ? `{${[
          `service_name=~${JSON.stringify(`${customerId}-.*`)}`,
          'component="router"',
          ...(chain ? [`chain=${JSON.stringify(chain)}`] : []),
        ].join(",")}}`
      : null;
  // A raw fallback scans log lines, so a window past a day offers none.
  const raw = (query: (lines: string) => string) =>
    lines && seconds <= MAX_RAW_SECONDS ? { raw: query(lines) } : {};
  const range = `[${seconds}s]`;
  if (input.measure === "customers") return { start, end, counts: customerCounts(input, range) };
  if (input.measure === "providers") return { start, end, counts: providerCounts(input, range) };
  if (input.measure === "blocks") return { start, end, counts: blockReads(input) };
  const counts: SummaryCount[] =
    input.measure === "transactions"
      ? [
          {
            name: "transactions",
            query: `sum by (chain, outcome, tx_status, tx_refused, api_interface) (sum_over_time(${RECORDED_TX}${selector}${range}))`,
            ...raw(
              (s) =>
                `sum by (chain, outcome, tx_status, tx_refused, api_interface) (count_over_time(${s} ${TX_EVENT_FILTER} ${LOG_PIPELINE} ${range}))`,
            ),
          },
        ]
      : input.measure === "errors"
        ? [
            {
              name: "errors",
              query: `sum by (chain, level) (sum_over_time(${RECORDED_WARN_ERROR}${selector}${range}))`,
              ...raw(
                (s) =>
                  `sum by (chain, level) (count_over_time(${s} | level=~"warn|error" ${range}))`,
              ),
            },
            {
              name: "error_messages",
              query: `topk(${TOP_MESSAGES}, sum by (chain, level, message) (sum_over_time(${RECORDED_WARN_ERROR}${selector}${range})))`,
              ...raw(
                (s) =>
                  `topk(${TOP_MESSAGES}, sum by (chain, level, message) (count_over_time(${s} | level=~"warn|error" | json message="message" | __error__="" ${range})))`,
              ),
            },
            // Every label set, never topk: the table's totals add up every row.
            {
              name: "request_errors",
              query: `sum by (chain, outcome, error_code, stop_reason) (sum_over_time(${RECORDED_RELAY_ERRORS.errors}${selector}${range}))`,
              uncounted: true,
            },
            {
              name: "recovered_requests",
              query: `sum by (chain, attempt_outcome, attempt_error_code) (sum_over_time(${RECORDED_RELAY_ERRORS.firstFailedAttempt}{${['outcome="ok"', ...(chain ? [`chain=${JSON.stringify(chain)}`] : [])].join(",")}}${range}))`,
              uncounted: true,
            },
          ]
        : [
            {
              name: "requests",
              query: `sum by (chain) (sum_over_time(${RECORDED_OUTCOMES.requests}${selector}${range}))`,
              ...raw(
                (s) =>
                  `sum by (chain) (count_over_time(${s} |= \`${RELAY_END}\` ${PARSED_PIPELINE} | selection!="subscription" ${range}))`,
              ),
            },
            {
              name: "failures",
              query: `sum by (chain) (sum_over_time(${RECORDED_OUTCOMES.failures}${selector}${range}))`,
              ...raw((s) => `sum by (chain) (count_over_time(${s} ${FAILED_PIPELINE} ${range}))`),
            },
            // The requests and failures above count Magma's serving probe too.
            ...probeCounts(chain, range),
          ];
  return { start, end, counts };
}

/**
 * Magma's serving probe's requests and failures per chain, which the recorded
 * request and failure counts include: the customer's own are what is left.
 */
function probeCounts(chain: string | undefined, range: string): SummaryCount[] {
  // By chain, the label the recorded request and failure counts carry.
  const matchers = [
    `customer=${JSON.stringify(SERVING_PROBE_CUSTOMER)}`,
    ...(chain ? [`chain=${JSON.stringify(chain)}`] : []),
  ];
  const total = (series: string) =>
    `round(sum by (chain) (sum_over_time(${series}{${matchers.join(",")}}${range})) * ${RECORDED_INTERVAL_SECONDS})`;
  return [
    { name: "probe_requests", query: total(RECORDED_CUSTOMER.requests), uncounted: true },
    { name: "probe_failures", query: total(RECORDED_CUSTOMER.failures), uncounted: true },
  ];
}

/**
 * Relays, successful relays and node-error replies per chain and provider. The
 * relay pair is the store's recorded series, one sample a minute (a window's
 * total is its sum times the interval), so a 30-day read stays small; the
 * node-error counter has no recorded series and is read raw. `Cached` is the
 * router's cache, not a provider.
 */
function providerCounts(input: z.infer<typeof requestSummaryInput>, range: string): SummaryCount[] {
  const matchers = [
    'provider_address!="Cached"',
    ...(input.chain ? [`spec=${JSON.stringify(input.chain.toUpperCase())}`] : []),
  ];
  const selector = `{${matchers.join(",")}}`;
  const recorded = (series: string) =>
    `round(sum by (spec, provider_address) (sum_over_time(${series}${selector}${range})) * ${RECORDED_INTERVAL_SECONDS})`;
  return [
    { name: "provider_relays", query: recorded(RECORDED.requestsByProvider) },
    { name: "provider_successes", query: recorded(RECORDED.successByProvider) },
    {
      name: "provider_node_errors",
      query: `round(sum by (spec, provider_address) (increase(${PROVIDER_NODE_ERRORS}${selector}${range})))`,
    },
  ];
}

/**
 * Each provider's latest block at the window's end, by router, chain and
 * interface: an interface reports its own height (Sui's gRPC and GraphQL
 * differ). Beside it, each chain's pace over the tip window (blocks an hour,
 * whole at that scale), how often each provider's block moved in it, and the
 * node urls the router took out for a stalled head.
 */
function blockReads(input: z.infer<typeof requestSummaryInput>): SummaryCount[] {
  const spec = input.chain ? [`spec=${JSON.stringify(input.chain.toUpperCase())}`] : [];
  const tips = `${ENDPOINT_METRICS.latestBlock}${spec.length ? `{${spec.join(",")}}` : ""}`;
  const provider = "router, spec, apiInterface, endpoint_id";
  const stalled = `rpc_endpoint_url_out_of_rotation{${['reason="head-stalled"', ...spec].join(",")}}`;
  return [
    { name: "block_heights", query: `max by (${provider}) (${tips}) > 0` },
    {
      name: "block_pace",
      query: `round(max by (router, spec, apiInterface) (deriv(${tips}[${TIP_WINDOW}])) * 3600)`,
      uncounted: true,
    },
    {
      name: "block_moves",
      query: `max by (${provider}) (changes(${tips}[${TIP_WINDOW}]))`,
      uncounted: true,
    },
    {
      name: "head_stalled_urls",
      query: `count by (${provider}) (max by (${provider}, url) (${stalled}))`,
      uncounted: true,
    },
  ];
}

/**
 * Requests and failures per customer, and requests per customer and method,
 * from the router's per-customer counters. The chain is the spec's id, which
 * these counters carry upper-cased where the recorded series carry it lower-cased.
 */
function customerCounts(input: z.infer<typeof requestSummaryInput>, range: string): SummaryCount[] {
  const matchers = [
    `customer!=${JSON.stringify(SERVING_PROBE_CUSTOMER)}`,
    ...(input.chain ? [`spec=${JSON.stringify(input.chain.toUpperCase())}`] : []),
    ...(input.customer ? [`customer=${JSON.stringify(input.customer)}`] : []),
    ...(input.methodPrefixes
      ? [`method=~${JSON.stringify(`(?:${input.methodPrefixes.join("|")}).*`)}`]
      : []),
  ];
  const selector = `{${matchers.join(",")}}`;
  const total = (counter: string, by: string, top: number) =>
    `topk(${top}, round(sum by (${by}) (increase(${counter}${selector}${range}))))`;
  return [
    {
      name: "customer_requests",
      query: total(CUSTOMER_COUNTERS.requests, "customer", TOP_CUSTOMERS),
    },
    {
      name: "customer_failures",
      query: total(CUSTOMER_COUNTERS.failures, "customer", TOP_CUSTOMERS),
    },
    {
      name: "customer_methods",
      query: total(CUSTOMER_COUNTERS.requests, "customer, method", TOP_CUSTOMER_METHODS),
    },
  ];
}
