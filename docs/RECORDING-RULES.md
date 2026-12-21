# Recording rules

The dashboard reads every window from the raw router metrics unless the
Prometheus-compatible store behind it evaluates the recording rules below.
With them, windows of three hours and up read a few hundred recorded series
instead of every raw histogram bucket; without them everything still works,
only slower on long windows. This page is what to put in place, what it
changes, and how the dashboard behaves either way.

## What the rules do

Each rule but the two `:increase1m` ones is a 2m15s rate of one counter family,
evaluated once a minute and summed to `cluster, chain, spec, router` plus the labels the
dashboard groups and filters by: one more for most rules, two for the node
rules, three for the classified errors. On a deployment with
40 chains the router latency histogram is some 7,500 raw series and a
per-chain p95 over seven days costs seconds per read; the recorded buckets
are about 650 series and the same read is a fraction of that.

| Series | Summed by `cluster, chain, spec, router` and | Reads it |
|---|---|---|
| `spec_router:smartrouter_end_to_end_latency_milliseconds_count:rate2m15s` | — | requests served, RPS, the topbar pulse |
| `spec_router:smartrouter_requests_total:rate2m15s`, `…_success_total:rate2m15s` | — | availability, errors |
| `spec_router_le:smartrouter_end_to_end_latency_milliseconds_bucket:rate2m15s` | `le` | every latency quantile |
| `spec_router_provider:smartrouter_requests_total:rate2m15s`, `…_success_total:rate2m15s` | `provider_address` | the upstream roster, the Errors tab's timeline past a week |
| `spec_router_method:smartrouter_requests_total:rate2m15s`, `…_success_total:rate2m15s`, `…_read_total:rate2m15s` | `method` | the methods tab, errors by method |
| `spec_endpoint_le:rpc_endpoint_end_to_end_latency_milliseconds_bucket:rate2m15s` | `endpoint_id, le` | upstream latency panels |
| `spec_endpoint:rpc_endpoint_total_relays_serviced:rate2m15s`, `…_errored:rate2m15s` | `endpoint_id` | roster volume |
| `spec_router_tier:smartrouter_cache_requests_total:rate2m15s`, `…_success_total:rate2m15s` | `cache_tier` | the cache ratio on the Metrics page's hero |
| `spec_router:smartrouter_consistency_failed_total:rate2m15s` | — | Consistency caught, on the cross-validation card |
| `spec_endpoint:rpc_endpoint_fetch_latest_success:rate2m15s`, `…_fails:rate2m15s` | `endpoint_id` | the block polls of the upstream roster and the Availability blocks |
| `spec_endpoint_method:smartrouter_node_errors_total:rate2m15s` | `endpoint_id, method` | node errors: the roster's availability and error rate, the Errors tab's node error count and the methods behind each hotspot, the provider page's node error count, its methods and its availability |
| `spec_endpoint_method:smartrouter_node_results_total:rate2m15s` | `endpoint_id, method` | the roster's results column |
| `spec_router_error:smartrouter_errors_total:rate2m15s` | `error_name, error_category, source` | the Errors tab's code and category pivots |
| `spec_router_method:smartrouter_retries_success_total:increase1m`, `…_failed_total:increase1m` | `method` | Recovered by retries on the Overview, the Errors tab's recovered and failed retries |

The api asks after each series of the last seven rows on its own (below): a
store that evaluates the first rules and not these reads these counts raw and
everything else recorded.

The two `:increase1m` rules are counts, not rates: what each retry counter rose
by since the minute before. The router creates a retry counter at its first
retry, so it starts at 1 or more, never at 0, and a rate never holds that first
value; where retries are rare the first values are a quarter to a half of them.
A counter that comes back after a gap in scraping carries everything it ever
counted, so the rule counts a whole value as new only when the counter has no
sample in the ten minutes before, and the same scrape target reported the
router's health gauge in the minute before or started its process in the last
two. What a counter rises by in a gap over ten minutes is not recorded. A
counter that alone goes missing for over ten minutes, while its target reports,
counts whole when it returns; only a partial delivery loss does that.

The node rules name the upstream `endpoint_id`, where the routers' counters
say `provider_address`, and the classified rule names the chain `spec`, where
the counter says `chain_id`; the values are the same. A read that returns one
row per upstream copies `endpoint_id` back to `provider_address` with
`label_replace`, so its rows are keyed the same from either source.

Three reads of these families stay on the routers' counters at every window:
the Errors tab's retryability pivot (the classified rule sums `retryable`
away), the provider page's node error bars and the incidents' error replies
(both read the short stretches of a chart, not a window total). The Errors tab's
average number of extra attempts and the retry rate's request count read the
routers' counters at every window too, first values included.

The dashboard then reads a window total as `sum_over_time(rule[W]) * 60` (the
retries without the `* 60`), a ratio as the ratio of two such sums, a quantile as `histogram_quantile` over
the summed bucket rates, and the window before as the same read with
`offset W`. Measured over six hours against the exact counter delta (last
sample minus first, no extrapolation): within 0.1 % on quiet and busy routers
alike. Availability and error rate are ratios
of the same sums; quantiles follow the buckets. Chart lines switch only from
12 hours up, where a point is a 2m15s average over the step; below that they
read raw.

## Why the window is 2m15s and not 2m

The routers are scraped every 15 seconds. A counter step — one request on a
series — sits inside a window of W seconds for W − 15 s, and the one-minute
evaluation grid hits that span (W − 15) / 60 times, each hit worth
60 / (W − 15) of the step. At W = 120 that is 1.75 hits: a busy series has
steps at every scrape phase and averages out to the true count; a quiet one
— a method called every few minutes, a provider relayed to once a minute —
always meets the grid at the same phase, so every one of its steps counts
once (0.571) or twice (1.143), at every window, forever. That puts a quiet
router at 57 % or 114 % of raw, and low-volume methods, providers and chains
off by up to 43 % while headline totals stay within 0.1 %. At W = 135 the
span is exactly two evaluations for every phase, each worth half a step: over
six hours on five routers, from a quiet one to a busy one, `rate[2m]` read the
quietest 14 % high and `rate[2m15s]` stayed within 0.1 % of the exact counter
delta on every one.

The one assumption is the 15-second scrape: a store on another interval
needs W = 2 × 60 s + that interval, and the api reads raw there (below). The
first generation of the rules (`…:rate2m`, 2026-10-15) had the phase bias;
nothing reads its series.

## How the dashboard behaves without them

Every builder has its raw form and emits it whenever the policy says so. The
api asks the store, on the first metrics request and once a minute after,
how old the newest recorded sample is and how far apart the raw router
samples are, and once an hour (`METRICS_RECORDED_HISTORY_MS`) how far back
the oldest recorded sample reaches. The oldest sample is looked for on an
hourly grid in two stretches of 30 days 12 hours, one back from now and one
ending 30 days back: 60 days in all, a 30-day window and the one before it,
each stretch inside the 31 days the fleet store lets one read span. The
older stretch counts only when the newer one is full. A history reading
that found samples stands until the store answers a newer one, so a read
the store refuses does not send every window to the raw counters; one that
found no sample is read again a minute later.

A metrics request that can read a recorded series waits for the first answer,
so a page that sends its reads together reads the way the answer says. Those
are the windows of `METRICS_RECORDED_FROM` and up, the provider page at any
window (its 1-day and 7-day availability are fixed) and
`GET /api/metrics/reads`. Every other request reads raw whatever the answer
is: it starts the probe and does not wait, the default 30-minute page and the
topbar included. The history is the slow part, seconds on a store that holds
60 days of it, so the api also reads it once as it starts to listen; listening
and readiness do not wait for that read. A history reading older than the hour
stands while a newer one is read, and no request waits for the newer one. The
probe a page's first request starts leaves that newer read to the next probe,
a minute later: the store queues the tenant's other reads behind the history,
and the page's own reads would wait there.

What the answer decides:

- no recorded series at all (no rules): every window reads raw;
- the series exist but the newest sample is older than five minutes (the
  ruler stopped, or is behind): every window reads raw until it catches up;
- the series are fresh but the store does not scrape the routers every 15 s
  (the densest raw series over ten minutes is not 39 to 41 samples): every
  window reads raw, because the 2m15s window is exact only for that interval;
- the series are fresh but their history is shorter than a window (rules
  added an hour ago, a 3-day view): that window reads raw until the history
  covers it, twice over for a read that also wants the previous window;
- fresh and deep enough: windows of `METRICS_RECORDED_FROM` (default `3h`)
  and up read the recorded series.

`GET /api/metrics/reads` reports which case the deployment is in and which
windows read recorded series right now.

The cache, consistency, block-poll, node error, node result, classified
error and retry series (the last seven rows of the table)
are probed apart: the newest sample of each one once a minute, its oldest once
an hour, on the same grid. A read of one of them goes recorded only when the
case above is the last one and that series is itself fresh and holds the
window, twice over for the window before; otherwise that read stays raw and
the rest of the page does not change. The reads route lists each one under
`series` with its age and its history.

The probe sees the newest and the oldest sample, not the minutes between:
a minute the ruler did not evaluate (the store restarting, say) has no
recorded sample, and nothing reads it back later, while the raw counters
for that minute still arrive, late, from the collector. The Errors tab's
timeline, which is about when errors came, counts the recorded samples in
each of its stretches (`qRecordedSamplesPerStep`) and reads the stretches
short of one a minute from the raw counters. `METRICS_RECORDED_FROM=never` holds
every window on raw reads regardless.

## The log store's counts

One more pair of recorded series lives in the same store, from another
ruler: the fleet Loki's, which counts the router's final log lines once a
minute into each tenant's org (devops-magmadevs,
`components/smart-router-fleet-loki/configs/recording-rules.yaml`):
`smartrouter_final_requests:count1m` and `smartrouter_final_failures:count1m`,
by `cluster`, `chain` (the router's network, lower case) and `service_name`
(`<tenant>-<router id lower-cased>`). The Metrics page's Failed requests card reads
`sum_over_time` of the failures (`GET /api/error-requests/count`): about a
second for a month, where counting the raw lines over the same month on a
busy deployment scans terabytes. The api looks once a minute at how old the
newest sample is and how far back they reach: fresh, every window reads them,
and a window older than their history says where they start (`since`);
missing or older than five minutes, the card counts the raw lines, for a
window light enough to read in one go (`too-large` otherwise). They are not
part of the policy above: no `METRICS_RECORDED_FROM` floor, and no switch.

Ask's errors summary reads two more from the same ruler,
`smartrouter_relay_errors:count1m` and
`smartrouter_relay_first_failed_attempt:count1m`: the requests that met an
error, by outcome, error code and stop reason, and the requests recovered
after a failed attempt. A store without them answers "not recorded yet"
there ([ASK-YOUR-DATA.md](ASK-YOUR-DATA.md)).

## The rules file

Copy this into the store's rule configuration for each tenant org. It is
plain Prometheus rule syntax, so it loads into a Prometheus `rule_files`
entry, a Mimir ruler namespace, or a Thanos / Cortex ruler unchanged. The
rules carry `cluster`, `chain`, `spec` and `router` because the router's
series carry them; a collector that names the router differently needs the
`by (…)` clauses adjusted to match.

```yaml
# Recording rules, evaluated once a minute in EVERY tenant's org — render-config.sh
# lays this file out once per tenant in tenants.yaml. Each rule is a 2m15s rate
# of one counter family, summed down to the labels the readers group by:
# `cluster` (the tenant), `chain` and `spec` (the same value — the router sets
# both), `router` (the dashboard's per-router filter) and ONE more dimension
# (the node rules keep two, endpoint_id and method; the classified errors
# three). The two `:increase1m` rules, the retries by outcome, are a count per
# minute instead of a rate.
# The dashboard reads these for windows of three hours and up:
#
#   a count over a window   sum_over_time(rule[W]) * 60, or with no * 60 for `:increase1m`
#   a ratio (availability)  sum_over_time(success[W]) / sum_over_time(total[W])
#   a quantile              histogram_quantile(q, sum by (…, le) (sum_over_time(bucket[W])))
#   the window before       the same with `offset W`
#
# so a p95 over seven days reads about a tenth of the raw bucket series, and
# the upstream latency buckets shrink about as much. The war rooms group by (cluster, chain, method) over
# `$__range`; the method rules carry those too.
#
# WHY 2m15s AND NOT 2m. The routers are scraped every 15 s (every tenant's
# Alloy config and the chart's ServiceMonitor default). A counter step sits
# inside a window of W seconds for W − 15 s; the one-minute evaluation grid
# hits that span (W − 15) / 60 times. With W = 120 that is 1.75: a busy series
# averages out, but a quiet one — a method called every few minutes, a
# provider relayed to once a minute — always meets the grid at the same phase,
# so every one of its steps counts once (0.571 of a step) or twice (1.143).
# A quiet router reads 57% or 114% of raw, low-volume methods and providers
# off by up to 43% at every window, totals right. With W = 135 the
# span is exactly two evaluations for every phase, each worth half a step:
# over six hours on five routers the sums were within 0.1% of the exact
# counter delta, quiet and busy alike. The sum over a window therefore counts
# the same steps as a raw `increase()`, shifted one minute earlier; the one
# assumption is the 15-second scrape. A tenant scraping at another interval
# needs W = 2 × 60 s + that interval, and the dashboard reads raw there.
#
# What stays raw on purpose: gauges (health, scores, tips, in-flight), the
# cross-validation counters (a few hundred series at most), the retry attempts
# histogram, and the per-method latency quantile (near raw cardinality, always
# read for one chain).
#
# The `:rate2m15s` suffix is the second generation. The first (`:rate2m`,
# 2026-10-15) carried the phase bias above; its samples stay in the stores as
# dead data until retention, because a block already merged by the compactor
# cannot be rewritten. Nothing reads them.
groups:
  - name: smartrouter-rates
    interval: 1m
    rules:
      # Client requests served (one increment per client request): the hero
      # "requests served", RPS and throughput series, the topbar pulse.
      - record: spec_router:smartrouter_end_to_end_latency_milliseconds_count:rate2m15s
        expr: sum by (cluster, chain, spec, router) (rate(smartrouter_end_to_end_latency_milliseconds_count[2m15s]))
      # Relays (per participant, probes included) and the successful ones:
      # availability = success / total, errors = total - success.
      - record: spec_router:smartrouter_requests_total:rate2m15s
        expr: sum by (cluster, chain, spec, router) (rate(smartrouter_requests_total[2m15s]))
      - record: spec_router:smartrouter_requests_success_total:rate2m15s
        expr: sum by (cluster, chain, spec, router) (rate(smartrouter_requests_success_total[2m15s]))
      # Latency histogram buckets: every p50/p95/p99 the dashboard shows —
      # account-wide (summed over spec), per chain, per router.
      - record: spec_router_le:smartrouter_end_to_end_latency_milliseconds_bucket:rate2m15s
        expr: sum by (cluster, chain, spec, router, le) (rate(smartrouter_end_to_end_latency_milliseconds_bucket[2m15s]))
      # Per provider: the upstream roster's volume and availability, the
      # Provider share chart's per-upstream RPS.
      - record: spec_router_provider:smartrouter_requests_total:rate2m15s
        expr: sum by (cluster, chain, spec, router, provider_address) (rate(smartrouter_requests_total[2m15s]))
      - record: spec_router_provider:smartrouter_requests_success_total:rate2m15s
        expr: sum by (cluster, chain, spec, router, provider_address) (rate(smartrouter_requests_success_total[2m15s]))
      # Per method: the methods tab, errors by method, the war rooms.
      - record: spec_router_method:smartrouter_requests_total:rate2m15s
        expr: sum by (cluster, chain, spec, router, method) (rate(smartrouter_requests_total[2m15s]))
      - record: spec_router_method:smartrouter_requests_success_total:rate2m15s
        expr: sum by (cluster, chain, spec, router, method) (rate(smartrouter_requests_success_total[2m15s]))
      - record: spec_router_method:smartrouter_requests_read_total:rate2m15s
        expr: sum by (cluster, chain, spec, router, method) (rate(smartrouter_requests_read_total[2m15s]))

  - name: rpc-endpoint-rates
    interval: 1m
    rules:
      # Per upstream endpoint, interfaces summed: the roster, the upstream
      # detail and peers panels read latency per endpoint; the roster and the
      # war rooms read relays served and errored.
      - record: spec_endpoint_le:rpc_endpoint_end_to_end_latency_milliseconds_bucket:rate2m15s
        expr: sum by (cluster, chain, spec, router, endpoint_id, le) (rate(rpc_endpoint_end_to_end_latency_milliseconds_bucket[2m15s]))
      - record: spec_endpoint:rpc_endpoint_total_relays_serviced:rate2m15s
        expr: sum by (cluster, chain, spec, router, endpoint_id) (rate(rpc_endpoint_total_relays_serviced[2m15s]))
      - record: spec_endpoint:rpc_endpoint_total_errored:rate2m15s
        expr: sum by (cluster, chain, spec, router, endpoint_id) (rate(rpc_endpoint_total_errored[2m15s]))
      # The router's latest-block polls of each upstream, answered and failed:
      # the roster's and the Availability blocks' polls. Zero on both is "not
      # polled", not healthy.
      - record: spec_endpoint:rpc_endpoint_fetch_latest_success:rate2m15s
        expr: sum by (cluster, chain, spec, router, endpoint_id) (rate(rpc_endpoint_fetch_latest_success[2m15s]))
      - record: spec_endpoint:rpc_endpoint_fetch_latest_fails:rate2m15s
        expr: sum by (cluster, chain, spec, router, endpoint_id) (rate(rpc_endpoint_fetch_latest_fails[2m15s]))

  - name: smartrouter-small-counters
    interval: 1m
    rules:
      # The cache ratio: the successes over the primary tier's lookups.
      - record: spec_router_tier:smartrouter_cache_requests_total:rate2m15s
        expr: sum by (cluster, chain, spec, router, cache_tier) (rate(smartrouter_cache_requests_total[2m15s]))
      - record: spec_router_tier:smartrouter_cache_success_total:rate2m15s
        expr: sum by (cluster, chain, spec, router, cache_tier) (rate(smartrouter_cache_success_total[2m15s]))
      # Consistency-enforced requests that failed, methods and interfaces summed.
      - record: spec_router:smartrouter_consistency_failed_total:rate2m15s
        expr: sum by (cluster, chain, spec, router) (rate(smartrouter_consistency_failed_total[2m15s]))
      # A node's error replies and its answers with a result, per upstream and
      # method, interfaces summed. The upstream is written as `endpoint_id`,
      # the name the endpoint rules use; these counters call it
      # `provider_address`.
      - record: spec_endpoint_method:smartrouter_node_errors_total:rate2m15s
        expr: >-
          sum by (cluster, chain, spec, router, endpoint_id, method) (
            label_replace(rate(smartrouter_node_errors_total[2m15s]), "endpoint_id", "$1", "provider_address", "(.+)"))
      - record: spec_endpoint_method:smartrouter_node_results_total:rate2m15s
        expr: >-
          sum by (cluster, chain, spec, router, endpoint_id, method) (
            label_replace(rate(smartrouter_node_results_total[2m15s]), "endpoint_id", "$1", "provider_address", "(.+)"))
      # The router's classified errors, by class, category and `source`, who
      # sent the attempt. The chain is written as `spec`; this counter calls
      # it `chain_id`. `retryable` and the interface are summed away.
      - record: spec_router_error:smartrouter_errors_total:rate2m15s
        expr: >-
          sum by (cluster, chain, spec, router, error_name, error_category, source) (
            label_replace(rate(smartrouter_errors_total[2m15s]), "spec", "$1", "chain_id", "(.+)"))
      # Retried requests by how they ended, per method, as counts: the rise since
      # the counter's last sample before this minute; the whole value where it is
      # lower than that sample (a restart); and the whole value of a new counter,
      # which the router creates at its first retry. A counter back from a scrape
      # gap carries everything it ever counted, so a counter is new only when it
      # has no sample in the ten minutes before and its own scrape target reported
      # the health gauge in the minute before, or started its process in the last
      # two minutes. A gap takes the gauge with the counter.
      - record: spec_router_method:smartrouter_retries_success_total:increase1m
        expr: >-
          sum by (cluster, chain, spec, router, method) (
            (last_over_time(smartrouter_retries_success_total[1m])
              - (last_over_time(smartrouter_retries_success_total[10m] offset 1m) <= last_over_time(smartrouter_retries_success_total[1m])
                or last_over_time(smartrouter_retries_success_total[10m] offset 1m) * 0))
            or
            ((last_over_time(smartrouter_retries_success_total[1m]) unless last_over_time(smartrouter_retries_success_total[10m] offset 1m))
              and on (cluster, chain, router, pod, instance, job)
              (last_over_time(smartrouter_overall_health[1m] offset 1m) or process_start_time_seconds > time() - 120)))
      - record: spec_router_method:smartrouter_retries_failed_total:increase1m
        expr: >-
          sum by (cluster, chain, spec, router, method) (
            (last_over_time(smartrouter_retries_failed_total[1m])
              - (last_over_time(smartrouter_retries_failed_total[10m] offset 1m) <= last_over_time(smartrouter_retries_failed_total[1m])
                or last_over_time(smartrouter_retries_failed_total[10m] offset 1m) * 0))
            or
            ((last_over_time(smartrouter_retries_failed_total[1m]) unless last_over_time(smartrouter_retries_failed_total[10m] offset 1m))
              and on (cluster, chain, router, pod, instance, job)
              (last_over_time(smartrouter_overall_health[1m] offset 1m) or process_start_time_seconds > time() - 120)))
```

## Backfilling

Recorded series exist from the first evaluation after the rules are loaded.
To have them for history as well, evaluate the same file over the past with
`promtool tsdb create-blocks-from rules --url <store> --start … --end …
recording-rules.yaml` and load the resulting blocks into the store (Mimir:
`mimirtool backfill` with block upload enabled for the tenant). Until then
the dashboard reads the longer windows raw, as above. A backfill is tied to
the rule names it was made under: a later generation of the rules is
backfilled again under its own names, and the earlier series stay as dead
data until retention.
