# Metrics Mapping — UI value → real Prometheus series

Source of truth is a **live `/metrics` scrape**, not the `../SR_Dashboard/*.md`
design docs. The router emits `smartrouter_*` / `rpc_endpoint_*` / `rpc_optimizer_*`. The catalog lives
in `packages/shared/src/constants/metrics.ts`; the typed query builders in
`packages/shared/src/promql/builders.ts`.

> **Scrape the router exactly once.** Every query aggregates with `sum()`, so if
> Prometheus scrapes the same router through two targets (e.g. `router:7779`
> *and* `host.docker.internal:7779`), all counts double. `deploy/prometheus.yml`
> uses a single `host.docker.internal:7779` target for that reason.

## Current upstream health and request history (MAG-4226)

Both Metrics layouts show **Status** instead of calling request success
"Uptime". The API seeds every configured upstream × chain row even before
its first scrape. Status combines `smartrouter_csm_provider_blocked` (the router's own state: 1 while it sends the provider no traffic, 0 while a url is in rotation) with recent
`rpc_endpoint_fetch_latest_{success,fails}` increases in a **chain-sized window**, independent of request history.
The chain rate is `max by (spec) (deriv(rpc_endpoint_latest_block[1h]))`.
The window covers three expected blocks, rounded up to 5 / 15 / 30 / 60
minutes, with a one-hour cap and a 30-minute fallback for missing, non-finite
or non-positive rates. Bitcoin at one block per 600 seconds uses 30 minutes:

- A failing live check, or failed block polls with no successful polls in
  the health window, means **Unhealthy** (even with health gauge = 1).
- Successful recent block events provide operational evidence unless a live
  check reports unhealthy. A healthy gauge alone is insufficient: the router
  can reset it to 1 while an endpoint is still dead. Empty or expired poll
  windows show an explicit Unknown warning, never assumed recovery.
- Missing/non-finite health without successful poll evidence means **Unknown**,
  shown as a warning with the missing-data reason. A configured interface
  without evidence cannot be hidden behind a healthy interface.

A provider reads **No block height** (`untracked`, neutral, not a warning) when
`max by (endpoint_id, spec, apiInterface, instance) (rpc_endpoint_url_block_tracking)`
is 0: the router tracks none of its urls, by design, because they serve only
add-on methods with no way to read a block height (a service that only accepts
transactions). It has no block polls and never will, so "no poll outcome" is
its expected reading, not missing data. A blocked provider and failed polls
still read Unhealthy first. It is not counted in the topbar's "no health data".
A router that predates the series reports nothing there, and the row reads
Unknown.
The reading is per interface: a provider with several interfaces reads No
block height only when every one of them is untracked, and an interface with
poll outcomes decides the row.

The worst interface/replica wins per upstream × chain. Poll evaluation keeps
`apiInterface` and scrape `instance` until after classification; one working
replica cannot mask failed polls on another. Prometheus needs at least two
scrapes for `increase()`, and its usual instant-selector lookback applies to
health gauges. The one-hour rate estimate smooths sparse arrivals; it remains
a measured estimate, so a long gap can select the fallback. Poll success counters report latest-block tracker events,
not every HTTP request; a non-advancing chain alone is not failure.

The **Request success rate** card retains the historical ratio, (success −
node errors) / total, and its fixed windows. When health is unhealthy or unknown, these percentages,
error rates and QoS figures use neutral colours and a notice says the status,
whatever window the page is on: for an unhealthy provider since when and why,
then the error most of its failed attempts had in the last hour, from the
router's logs (`GET /api/error-requests?upstream=`, read once when the
provider's page opens), with a link to those requests; for a provider with no
data, why. Block heights are **last reported**, latency
is window-scoped, and failure-only traffic keeps its diagnostics available.
A QoS availability score is an optimizer score, not a percentage of time up.
There is no explicit disabled-state signal, so the UI does not invent one.

Each row carries the reason as a sentence (`healthReason`) and as a word
(`healthCause`: `ok` / `blocked` / `checks-failing` / `no-checks` /
`no-data`); the roster says the cause in a few words under the status. An unhealthy row
also carries since when (`healthSince`, unix seconds; `readHealthSince`):
range reads over the last day at a one-minute step, for the unhealthy
providers' names only, one per cause present and none while every provider is
fine. A blocked provider: the start of the run of minutes its
`smartrouter_csm_provider_blocked` has been 1; a hole of over five minutes in
the series ends the run. One whose every block check fails: the last minute
`rpc_endpoint_fetch_latest_success` rose on the interface and scrape target
that fail, the earliest of them when several do, each point reading 75
seconds (`countRangeSec`). A start at the edge of the day read is a lower
bound (`healthSinceOrEarlier`, shown as "for over 24 h"). A refused read
leaves `healthSince` null, and the row says why without it.

`/api/metrics/pulse` includes `upstreamHealthCounts: { unhealthy, unknown }`
and `attention`, the providers behind those counts (which, on which chain,
why, since when for an unhealthy one; unhealthy first, then the oldest
trouble, at most 30), using the same four health reads as the roster (gauge,
chain rate, success and failure events) and the same since reads. Chains sharing a window are grouped into PromQL union
branches; query count is independent of the number of endpoints or chains. The optional
`spec` and `routerId` filter these counts; `router` scopes all Prometheus
queries. Under `spec` the health and RPS are the chain's too, and
`allChains` carries the whole router's beside them (two reads more); the
topbar reads the router's status from `allChains`, so on a chain's page that
status describes every chain and only the provider counts follow the chain
(MAG-5295). The RPS is in the pulse and the topbar does not draw it.
Headers read the pulse every 30 seconds and make no roster,
histogram or QoS request. They draw a pill only when the router or a provider
needs a look ("2 providers unhealthy · 3 to check"): nothing until the
selected scope answers and nothing while all is well, a warning on fetch
errors, and warning counts for missing upstream health. The pill opens the
`attention` list, each provider a link to its page on its chain's Upstreams
tab. Background refresh retains the same
scope's last measurement; changing scope does not reuse another scope's data.

## Upstream history in blocks (`/api/metrics/upstream-timeline`)

The Availability view draws a row per upstream, and one for all of them
together, a block per stretch of the clock (`bucketGrid`, the errors-over-time
bars' grid) coloured by the share of its tries that succeeded. Stretches, not
points: on a quiet chain one failed try in a 15-second point is a 50%
availability. A block an upstream took no tries in is "No traffic". No series records an
upstream's health over time, so each cell is read from the two signals that
do exist per upstream over time:

- **Tries** - `smartrouter_requests_{total,success}_total` by
  `provider_address` (`qPerUpstreamRpsExpr`, `qPerUpstreamFailedRpsExpr`), on
  the bars' step; the ruler's
  `spec_router_provider:*` recorded series from the chart floor (12h) up.
- **Latest-block polls** - `rpc_endpoint_fetch_latest_{success,fails}` by
  `endpoint_id` (`qPerEndpointPollsSeriesExpr`), the chain tracker's polls of
  every configured upstream, backups included, with or without traffic. No
  recorded series exists for them; they are one counter per upstream ×
  interface × router pod, so a 30-day read covers a few series, not a
  histogram's thousands.

A cell reads (`upstreamCellState` in `@sr/shared`): **Unhealthy** when half
or more of its tries failed, or every poll failed (the current-health rule);
**Operational** when tries or polls succeeded otherwise; **Unknown** when the
upstream was scraped but neither tried nor polled (the poll gate makes zero
polls "not polled", never healthy); **no data** (a blank cell) when no series
had a sample there. `smartrouter_csm_provider_blocked` is not read: it says
only whether the router took the provider out, not whether an idle url
answers, so as history it would draw an idle backup green. A backup that took tries in a cell gets an orange bar;
"standby" is a backup with no tries and no unhealthy cell. Series names are
matched to config nodes case-insensitively, as `qBackupShareExpr` matches
them; `Cached` (the relay cache) counts in the chain's tries and gets no row.

## Label conventions

| UI concept | Prometheus label |
|---|---|
| Chain | `spec` (e.g. `ETH1`) |
| Provider (backing endpoint) | `provider_address` (router scope) / `endpoint_id` (endpoint scope) — both carry the resolved provider name |
| API interface | `apiInterface` (`jsonrpc`, `rest`, `tendermintrpc`, `grpc`) |
| Method | `method` on `requests_*`; latency histogram uses `function` instead |
| Selection score axis | `score_type ∈ {availability, latency, sync, stake, composite}` |
| Time window | PromQL range from the 13-window catalog (`constants/windows.ts`) — scalars use `increase(m[$range])`; via `query_range`, rate lines use `rate(m[rateRange($step)])` and counts per point `rate(m[countRangeSec($step)]) * $step`; prior-window KPIs add `offset $range` |

## Confirmed real series (this build)

**Router scope (`smartrouter_*`)** — labels `spec, apiInterface, method, provider_address`
unless noted:
`requests_total`, `requests_success_total`, `requests_read_total`,
`end_to_end_latency_milliseconds_{bucket,count,sum}` (`spec, apiInterface, function`),
`latest_block` (`spec, apiInterface`), `overall_health` (no labels),
`consistency_total`, `consistency_success_total`, `total_relays_serviced`,
`csm_{blocked_providers,blocked_backup_providers,reported_providers,sticky_sessions}`,
`protocol_version`.

**Endpoint scope (`rpc_endpoint_*`)** — labels include `endpoint_id`:
`overall_health`, `latest_block`, `selection_score` (+ `score_type`),
`requests_in_flight`, `total_relays_serviced`, `fetch_latest_success`,
`end_to_end_latency_milliseconds_*`.

**Optimizer scope:** `rpc_optimizer_selection_score` (`spec, endpoint_id, score_type`).

## Absent-until-fired families & the presence probe

The router registers several families **only once the feature fires** — they
are simply missing from `/metrics` until then. They're catalogued in
`OPTIONAL_METRICS`, and the API probes each one at read time with

```promql
qPresence(name) = count({__name__="<name>"})
```

A non-empty result ⇒ the family is registered on this build. Until then the
API returns `null` / empty **plus an explicit flag** — `emitted: false`
(`HeroSummary`, `CrossValidationReport`, `WebSocketReport`, `ProviderDetail`),
`families.*: false` (`ErrorsReport`), `classTotals.emitted.*`
(`/api/metrics/methods`) — and the UI renders the design's own empty states.
**Panels light up automatically the first time a family appears**; no code
change or redeploy needed.

## Counter semantics — ground truth (verified by controlled experiment)

Established 2026-07-08 with an exact known load (90s idle fingerprint + 40
client requests) against the live router:

- **`smartrouter_requests_total` counts RELAYS, not client requests.** A
  2-participant cross-validated request increments it twice (one per
  `provider_address`; ≡ `total_relays_serviced`), cache-served requests appear
  as `provider_address="Cached"`, and the router's own chain-tracker/probe
  traffic lands in it while fully idle. Use it ONLY for per-provider/relay
  lenses.
- **`smartrouter_end_to_end_latency_milliseconds_count` is the client-request
  counter** — exactly one increment per client request (matched 40/40; flat at
  idle), labels `{spec, apiInterface, function}` where `function` = the method.
  Every "requests served"/per-chain/per-method/RPS figure reads THIS.
- **`requests_success_total` is TRANSPORT success** — an upstream answering
  with a JSON-RPC error object (e.g. `-32601`) still counts as success (it
  increments `node_errors_total` instead). The "Requests answered" tooltip
  says a provider's own error answer counts as answered.
  Derived errors (`total − success`) therefore = failed attempts, whatever
  the cause: a refused, reset or dropped connection, a cut-off body, a
  timeout, a 5xx or a 429. Wherever the classes sit side by side, the two are
  node errors and transport/routing = `total − success`. The router has no
  protocol error counter: it counts those failures by name in
  `smartrouter_errors_total`, which has no provider label.
- **`consistency_total`** = reads that enforced a minimum seen block;
  **`consistency_success_total`** = checks that PASSED; stale responses caught
  = **`consistency_failed_total`** (lazily registered — absent family means
  zero failures, not "unknown").
- **`smartrouter_errors_total` counts each failed attempt once** (smart-router
  MAG-6003), under the name the router's `relay_end` gives that attempt
  (`attempts[].error_code`). `source` says whose attempt it was: `client` is a
  customer's; `probe`, `boot`, `reverify`, `poll` and `subscription` are the
  router's own. `source="request"` counts a client request whose attempts all
  failed with a classified error once more, under the request's own
  `error_code`, so a reader of the clients' attempts selects `source="client"`
  and never `source=~"client|request"`, which counts that request twice. A
  request that timed out with no attempt back, one answered with a node's error
  reply, and a cross-validated request that missed its quorum have no
  `request` count; `relay_end` carries every request's `error_code`.
- Unknown methods are forwarded and minted as `Default-<method>` label values
  (unbounded caller-controlled cardinality — flagged to the router team).

## UI value → query

| UI value | Builder (`@sr/shared/promql`) |
|---|---|
| Requests served (client-scoped) | `qClientRequestsTotal(spec, window)` = `round(sum(increase(…latency_milliseconds_count[$w])))` |
| Requests by chain / method (client-scoped) | `qClientRequestsBy("spec" \| "function")` |
| Relays (per-provider lens only) | `qRequestsTotal(spec, window)` — see semantics above |
| Success rate / Availability | `qAvailability(spec, window)` = `clamp_max(success / total, 1)` — the clamp guards against `increase()` extrapolation pushing the ratio above 1 on a counter younger than the window (would render as a >100% success rate) |
| Error rate | `qErrorRate(spec, window)` = `1 − qAvailability` — non-negative because availability is clamped ≤ 1 |
| Error count (derived, whole) | `qErrorCount` = `round(clamp_min(total − success, 0))` |
| Errors by chain/method/provider | `qErrorsBy(label)` — rounded; the `or … * 0` keeps all-error groups whose success series is absent |
| Node error counts | `qNodeErrorsTotal` / `qNodeErrorsByUpstreamMethod` (the Errors tab), `qUpstreamNodeErrors` (the roster), `qUpstreamNodeErrorCount` / `qUpstreamNodeErrorsByMethod` (the provider page) over `smartrouter_node_errors_total` `{spec, apiInterface, provider_address, method}`; from 3h up they read the recorded `spec_endpoint_method:smartrouter_node_errors_total:rate2m15s` where its history covers the window ([RECORDING-RULES.md](RECORDING-RULES.md)). The provider page's bars (`qUpstreamNodeErrorSeriesExpr`) read the counter at every window |
| Classified error pivots (code / category / retryability) | `qClassifiedErrorsBy(label)` over `smartrouter_errors_total` `{chain_id, error_category ∈ internal\|external, error_name, retryable, apiInterface, source}` — ⚠ `chain_id`, not `spec`; NO provider label. Reads `source="client"`: the clients' own attempts, one count each, not a failed request's `source="request"` count nor the router's probes, boot checks, reverifies, polls or WebSocket subscription errors (smart-router MAG-5598, MAG-6003). From 3h up the code and category pivots read the recorded `spec_router_error:smartrouter_errors_total:rate2m15s`, which names the chain `spec`, where its history covers the window; the retryability pivot reads the counter at every window, since the rule sums `retryable` away |
| P50/P95/P99 latency | `qLatencyQuantile(q, spec, window)` = `histogram_quantile(q, sum by (le) (rate(…_bucket[$w])))` - grouped by `le` only, so with no chain it is every chain as one distribution, one series for `scalar()`. Per-chain lines: `qPerSpecLatencySeriesExpr(q, step)`; the overall line: `qLatencySeriesExpr(q, step, spec)` |
| **Per-method P95** | `qMethodLatencyQuantile(q, window, spec)` — the histogram's method label is named **`function`** (the "no method label" note in the design doc was wrong) |
| RPS (client-scoped) | `qClientRps` / `qClientRpsSeriesExpr(step, spec)` = `sum(rate(…latency_milliseconds_count[step]))` |
| Per-chain / per-provider RPS stacks | `qPerSpecRpsExpr` / `qPerProviderRpsExpr` |
| Availability / error-rate series | `qAvailabilitySeriesExpr` (also `clamp_max(…, 1)`) / `qErrorRateSeriesExpr` / `qErrorCountSeriesExpr` |
| Latest block | `qLatestBlock(spec)` |
| QoS / per-endpoint scores | `qOptimizerScoresByEndpoint` (`rpc_optimizer_selection_score`, every upstream on a timer — **the roster's source**) then `qScoreExpr` (`rpc_endpoint_selection_score`, written only at relay selection) as fallback; `qOptimizerScore` averages the same optimizer family per chain. One optimizer computation fills BOTH gauges, so they carry identical numbers — they differ in write cadence and coverage, not in what they measure |
| Per-endpoint block polls | `qEndpointPolls("ok"\|"failed", spec, window)` = `sum by (endpoint_id) (increase(rpc_endpoint_fetch_latest_{success,fails}[$w]))` — the chain tracker polls every configured upstream regardless of traffic. ⚠ Both counters at zero means the poll gate suppressed the polls (served traffic or a peer's poll refreshed the tip), **not** that the upstream is healthy |
| Per-provider p95 | `qEndpointLatencyQuantile` — the **endpoint** histogram carries `endpoint_id` (the router histogram doesn't) |
| Provider volume (total/read) | `qProviderVolumeSeriesExpr` / `qProviderReadVolumeSeriesExpr` |
| Provider error rate | `qProviderErrorRate` (router counters by `provider_address`) |
| Block lag | `qBlockLagByEndpoint` / `qEndpointBlockLagSeriesExpr` = spec-max `latest_block` − endpoint's |
| Chain block rate | `qBlockRateBySpec` = `max by (spec) (deriv(rpc_endpoint_latest_block[15m]))` — blocks/sec, the unit converter every seconds-behind figure divides by |
| Best tip per chain | `qBestTipBySpec` = `max by (spec) (rpc_endpoint_latest_block)` — the reference every lag measures against |
| Router tips (per deployment × interface) | `qRouterTips(scopeLabel, spec)` = `max by ($label, spec, apiInterface) (smartrouter_latest_block)`; degrades to `by (spec, apiInterface)` when the label is absent/invalid |
| Router refresh cadence | `qRouterTipChanges` = `max by (…) (changes(smartrouter_latest_block[15m]))` ⇒ `refreshSec = 900 ÷ changes` |
| Upstream tips (per interface) | `qUpstreamTips` = `max by (spec, endpoint_id, apiInterface) (rpc_endpoint_latest_block)` |
| Tip staleness | `qTipChanges` = `changes(rpc_endpoint_latest_block[15m])`; stale ⇔ `changes == 0` **and** `blocksPerSec × 900 ≥ 2` (the second clause stops Bitcoin's ~9-minute blocks reading as frozen) |
| Backup traffic share | `qBackupShareExpr(spec, backupNames, step)` — names from the helm config's `is_backup` |
| Chains fully down | `qChainDown()` = `min by (spec) (smartrouter_csm_provider_blocked) == bool 1` |
| Stale caught | `qConsistencyCaught` = `round(sum(increase(consistency_failed_total[$w])))` — failed checks; `qConsistencyChecked` = checks run. `consistency_success_total` counts checks that PASSED and must never surface as "caught" |
| Family present? | `qPresence(metricName)` |

## Endpoint → PromQL (what each route runs)

| Endpoint | Queries |
|---|---|
| `/api/metrics/specs` | `count by (spec) (smartrouter_requests_total)` |
| `/api/metrics/dashboard-summary` | `qRequestsTotal` + `qAvailability` + `qLatencyQuantile(0.95)` + stale-caught, each **twice** (current + `offset $range` prior); `count by (endpoint_id) (label_replace(smartrouter_csm_provider_blocked, …))`; `smartrouter_overall_health`; retries/cache KPIs only when `qPresence` says the family exists; the retries KPI is `qRetriesTotal("recovered")`, the rows of the Errors tab's card added up, from the recorded retry counts where their history covers the window (docs/RECORDING-RULES.md). No cache on this build ⇒ the documented derived "effective read p95" reduces to the node read p95 (the overall router histogram). |
| `/api/metrics/pulse` | `smartrouter_overall_health` (under a chain filter: `1 - min by (spec) (smartrouter_csm_provider_blocked{spec})`), `qClientRps`, and the five reads of `readUpstreamHealth` — seven reads, no window. Under a chain filter `allChains` adds `smartrouter_overall_health` and the unfiltered `qClientRps()`: nine |
| `/api/metrics/dashboard` | `qRpsSeriesExpr`, `qErrorCountSeriesExpr`, `qErrorRateSeriesExpr`, `qAvailabilitySeriesExpr`, `qLatencySeriesExpr(q)`; per-chain `qPerSpecRpsExpr`, per-spec success ratio, per-spec `qPerSpecLatencySeriesExpr(q)` (`sum by (spec, le)` - the one latency query that keeps a series per chain); `qPerProviderRpsExpr`; per-provider p95 `histogram_quantile(0.95, sum by (endpoint_id, le) (rate(rpc_endpoint_…_bucket[step])))`; chain list from `count by (spec)` + `1 - min by (spec) (smartrouter_csm_provider_blocked)` |
| `/api/metrics/chains` | seven grouped reads, one row per chain, joined on `spec`: `qGroupedClientRequests`, `qGroupedAvailability` (the error rate is `1 −` that ratio, not a second read), `qGroupedLatencyQuantile(0.95)`, `qGroupedQos`, `qGroupedHealth`, `qGroupedLatestBlock`, `qGroupedUpstreams` (`count by (spec, endpoint_id)` — the row count per chain) |
| `/api/metrics/routers-rollup` | `count by (<scope label>) (smartrouter_requests_total)` to learn which routers the collector tells apart, then the same seven reads as `/chains` `by (spec)` for the routers it cannot split (one shared row per chain) and `by (spec, <scope label>)` for the ones it can (one row per router) — at most 15 reads whatever the router count |
| `/api/metrics/providers` | `sum by (endpoint_id, spec) (increase(rpc_endpoint_total_relays_serviced[$w]))`; **both** `selection_score` gauges (optimizer-first per row, `scoreSource` names the winner) + `qEndpointPolls` for the traffic-free liveness; the `overall_health` / `latest_block` / `requests_in_flight` gauges; per-endpoint p95 from the endpoint histogram; uptime = (success − node errors) / total by `provider_address` and `spec` on the router counters, clamped to 0..1, with errorRate = 1 − uptime: the router counts an answer that carried a node error (`qUpstreamNodeErrors` over `smartrouter_node_errors_total`, absent = 0) as a success, so it comes off; `results` = `qUpstreamResults`, `round(increase(smartrouter_node_results_total[$w]))` per upstream and chain (both from the recorded `spec_endpoint_method:*` series from 3h up, where their history covers the window), the clients' reads answered with a result, read in the same round and kept only where `qPresence` finds the family (0 for an upstream with no series there, `null` on a router without it); blockLag computed as spec-max − endpoint block; `role`/`apiInterface` joined from the mounted config (not Prometheus) |
| `/api/metrics/block-heights` | `qBestTipBySpec`, `qBlockRateBySpec`, `qRouterTips`, `qRouterTipChanges`, `qUpstreamTips`, `qTipChanges`, `smartrouter_csm_provider_blocked` by `endpoint_id` — instant only (gauges; no window param). Takes both router axes: `?router=` scopes the PromQL by target label, `?routerId=` filters the upstream tips by what the config router declares — the `routers` rows can only ever be split by the first, since `smartrouter_latest_block` is labelled with the chain. Lags are reported in SECONDS as well as blocks. ⚠ `smartrouter_latest_block` advances on accepted tip observations, NOT every poll, so it trails the endpoint gauge by ~one refresh interval by construction — on a fast chain that is thousands of blocks and still healthy. The UI judges a router against its own measured `refreshSec`, never a fixed seconds threshold; the endpoint gauge is the one to read for a live tip. |
| `/api/metrics/rps` | `sum(rate(smartrouter_requests_total{spec?}[step]))` via `query_range` |
| `/api/metrics/traffic` | aggregate + per-spec `rate` series; per-chain totals + shares from `qRequestsTotal` |
| `/api/metrics/methods` | `qRequestsBy("method")`; read-set from `sum by (method) (increase(requests_read_total[$w]))`; `qErrorsBy("method")`; class totals + `qPresence` probes for write/batch |
| `/api/metrics/chain-series` | `qAvailabilitySeriesExpr`, `qLatencySeriesExpr(0.95)`, `qErrorRateSeriesExpr`, `qRpsSeriesExpr`; QoS = `qOptimizerScore("composite")`, falling back to `qScoreExpr` (endpoint scope), null when both empty; `qBackupShareExpr` only when the config marks backups |
| `/api/metrics/upstream-timeline` | four range reads on the errors-over-time bars' grid (`bucketGrid`), grouped by upstream: `qPerUpstreamRpsExpr`, `qPerUpstreamFailedRpsExpr`, `qPerEndpointPollsSeriesExpr("ok"/"failed")`; rows from the config (one router's with `routerId`), joined case-insensitively; see "Upstream history in blocks" |
| `/api/metrics/upstream-detail` | every selector is `{spec, provider_address}` / `{spec, endpoint_id}` — an upstream is a name ON A CHAIN. Router counters (requests, 5m RPS, `qUpstreamAvailability` = (success − node errors) / total clamped to 0..1, `qUpstreamErrorRate` = 1 − that); `qEndpointLatencyQuantile` + per-quantile series; `qUpstreamVolumeSeriesExpr` + read variant; `selection_score` gauge + a series per **emitted** score type; `qEndpointBlockLagSeriesExpr`; `qPresence` on the node error counter (gates the errors-by-code panel) |
| `/api/metrics/errors` | `qErrorCount` + `qErrorCountSeriesExpr`; pivots via `qErrorsBy("spec"/"method")`; hotspots = `clamp_min(total − success, 0)` grouped by `(spec, provider_address)` (with the `or … * 0` guard); per-hotspot trend series for the top 5 only (bounded fan-out); `qPresence` on the two error families (`requests_failed_total`, `node_errors_total`) |
| `/api/metrics/retries` | `qPresence` for the retry family; `qRetriesByMethod("recovered"/"failed")` by `(spec, method)`, summed into the three count cards; `qRetryAvgExtraAttempts`; the retry rate divides by `qClientRequestsFromBirth` plus the still-failed retries (the latency histogram counts only requests that got a reply). From 3h up the recovered and failed counts read the recorded `spec_router_method:smartrouter_retries_{success,failed}_total:increase1m` where its history covers the window; the other two, and every narrower window, read the raw counters. Raw window counts use `increaseFromBirth`: a counter born inside the window starts at its first value, which plain `increase()` drops (a first burst of 11 retries read as 0); a day-long look-back tells a birth from a gap in scraping, and a birth counts only where the store holds `smartrouter_overall_health` from the day before the window - past the store's first sample every counter would look newborn. The Errors tab's request list below the cards is not Prometheus at all - `GET /api/error-requests` rebuilds it from the router's logs |
| `/api/metrics/unavailable` | `qChainDown()` |
| `/api/metrics/cross-validation` | `qPresence(smartrouter_cross_validation_requests_total)` — the REAL family names are `…cross_validation_{requests,success,failed,failures}_total` (+`provider_{agreements,disagreements}_total`; there is NO bare `…cross_validation_total`). When present: rounds/consensus per spec, `failures_total{reason}` breakdown, disagreements = `reason="no-agreement"`. **Always**: consistency `total` (checks run) + `caught` (`consistency_failed_total`, 0 when never fired) |
| `/api/metrics/websocket` | `qPresence(smartrouter_ws_subscriptions_total)`; when present: **lifetime totals** (instant `sum(…)`, labelled "since router start") — windowed `increase()` misses a young counter's first increment (counter birth), which read as "0 subscriptions" right after a real one |

## Gaps — absent on this build (nulls + `emitted:false`, never invented)

These families aren't registered until the feature fires. The middle column is
what the API serves **meanwhile**; each family is a candidate **PR against
`smart-router`** to emit the series (a separate PR per family, in a worktree so
as not to disturb the other agent's checkout):

| Family (`OPTIONAL_METRICS`) | API meanwhile | Panels it would light up |
|---|---|---|
| `smartrouter_cache_{requests,success}_total` `{spec, apiInterface, method, cache_tier}` | `dashboard-summary.cacheOffloadPct = {null,null}` + `emitted.cache:false`; `dashboard.cacheHitRate: null`. **Published by the router on either cache backend** (the cache pod or a RESP store), from router v1.5.0; absent while the router's cache is off or before its first lookup. The card is hits on both tiers over lookups on the `primary` tier; lookups with no hits series read 0%, and a window with no lookup reads null with `emitted.cache:true` | Answered from cache / hit rate |
| `smartrouter_retries_{total,success,failed}_total` + `smartrouter_retry_attempts` `{spec, apiInterface, method}` | `dashboard-summary.retriesRecovered = {null,null}` + `emitted.retries:false`; `/retries` → `emitted:false`, null totals. **Emitted by the current router** - created on the first retry, so absence means "no retry yet", not an old build | "Recovered by retries" hero card; the Errors tab's retry cards |
| `smartrouter_hedge_total` | `dashboard.kpis.errorsHandled: {null,null}`; `errorsHandledBreakdown`/`failoverRatio`/`internalAvailability`/`contribution: null` | Errors-handled / hedge win / failover panels |
| `smartrouter_cross_validation_{requests,success,failed,failures}_total` + `provider_{agreements,disagreements}_total` | `/cross-validation` → `emitted:false`, null rounds/consensus/disagreements, empty `byChain` (`consistency` stays real). `/error-incidents` → no `disagreed` lines (they read `failures_total` at `reason=~"no-agreement|diversity-unmet|group-quorum-unmet"`) and `outvoted: []` (`provider_disagreements_total`); its `failed` and `reply` lines are other families'. Fires on the first policy-matched request | Cross-validation panel + per-upstream disagreement rate; the Errors tab timeline's "Providers disagreed" lines and its Outvoted row |
| `smartrouter_node_errors_total` `{spec, apiInterface, provider_address, method}` | when absent: zero node errors in `errors.pivots.category` + `upstream-detail.errorSplit`; when present: class fallback pivot, per-hotspot `nodeMethods`, upstream node-vs-transport split all light up. `pivots.{code,category,retryability}` come from the separate classified `smartrouter_errors_total{chain_id, error_category, error_name, retryable}` family once IT fires (no provider label → per-upstream by-code stays empty) | Error classes, node-errors-by-method |
| `smartrouter_consistency_failed_total` | absent ⇒ `staleCaught`/`consistency.caught` = 0 (a true zero — the check never failed) | "Out-of-date answers blocked" card |
| `smartrouter_requests_{write,batch}_total` | `methods.classTotals.{write,batch}: null` + `emitted` flags; `upstream-detail.volume.{write,batch}: null` | Read/write/batch class split |
| `smartrouter_ws_{connections_active,subscriptions_total,subscription_errors_total}` | `/websocket` → `emitted:false` + nulls; once present, totals are lifetime | WebSocket panel |

> **Per-method P95 is no longer a gap**: the router histogram's method label
> is named `function` — `qMethodLatencyQuantile` reads it directly.

> **Per-provider P95 is no longer a gap**: it's sourced from
> `rpc_endpoint_end_to_end_latency_milliseconds_bucket` (which carries
> `endpoint_id`) instead of the router histogram (which has no
> `provider_address`).

**Not metrics at all** (Magma Cloud concepts — the API pins them null, the UI
shows honest "not tracked" states): compute-unit quota (`computeUnits`, `scu`),
RPS cap, `regions` (no region label on any series), team members / invites /
audit events, endpoint JWTs / last-used.
