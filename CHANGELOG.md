# Changelog

All notable changes to this project are documented in this file. Versioning is
driven by the root [`VERSION`](./VERSION) file (see README → Releases & images).

## [Unreleased]

## [0.112.0]

### Changed

- **An unhealthy provider is red in the top bar too**, as in the tables. Amber
  there means only that a health isn't known.
- Transactions: "Pick times" is beside the list's filters, as on Errors. A sent
  row no longer repeats "Not confirmed on chain yet.", which the Sent figure
  says for all of them.
- Setup leaves out "testnet" beside a chain whose name already says it.
- Audit log: the "Object id" filter is "Target ID", after the table's Target
  column.
- Errors and Transactions show the message inside an error that came as JSON,
  not the JSON. The full text is on hover and in the opened row.
- A provider's Throughput no longer counts the reads answered with a result
  under nearly the same number of requests. It says so only when there are none.
- Errors: the note under "Still failed" is "of the retried requests".
- The providers list puts the unhealthy ones first, then the busiest. With ten
  rows a page, one could sit pages away from the heading that counts it.

### Fixed

- **Traffic and Provider share no longer say "No requests"** when nothing was
  measured or the metrics store didn't answer: they say "No data for this
  window."
- Availability says "Each block is 1 minute" on short windows, not "1 minutes".
- Setup: a line's add-ons no longer run into its address.
- A transaction's explorer link is in the link colour, not the brand's, which
  read as an error.

## [0.111.0]

### Changed

- **A status is shown only when something is wrong.** An operational router or
  provider has an empty status cell, and the table's heading says "All
  operational" or "7 of 9 operational"; with all of them
  operational the Status column isn't drawn. Setup shows a provider's status only
  when it isn't operational.
- **A selected or opened row is marked by its background alone**, with no bar on
  its left; the same for the page in the menu.
- Errors: "context deadline" reads "timeout", coded by the router or not, so
  both are one error in the filter and in "By error". "Providers exhausted"
  reads "No provider left", and "Insufficient results" reads "No usable answer".

### Fixed

- **The Availability blocks show whole provider names** on a narrow screen, up to
  a third of the card.
- **Pages move less while they load.** The figures, the Routers table, the Error
  timeline and the provider charts hold their place, and Setup and the Audit log
  show their shape instead of a blank page or "Loading…". A filter is as wide as
  its picked option, so the filters and the search stay on one line.

## [0.110.0]

### Changed

- **Every screen shows a fact once and keeps colour for problems.** The rules
  are in CLAUDE.md, "The look".
  - Chains: the title, the tabs and the time picker share one line; the figures
    sit in one strip, then the Routers table (or one chain's availability), then
    traffic. A chain and a router take one line each.
  - A count is never coloured, however large. A chain's error rate is amber from
    0.5% and red from 1.5%, as before; one provider's is red from 5%, since the
    router retries its failed tries elsewhere. A provider's success rate takes
    the same colour as its error rate.
  - The chart colours of providers hold no green, amber or red, and stay apart
    for colour-blind readers.
  - Errors: the filters and the search share a row, and an opened request lists
    its tries as plain lines.
  - Setup is one directory.
  - Audit log: an event's changes are in its own row. The group and the actor's
    address are in the detail sheet; the Group filter is unchanged.

### Removed

- **The Routers table's Error rate column**, and that chart in an opened row: it
  was 100% minus the availability beside it. A link to that chart opens the
  row's first chart, with a notice.
- **The endpoint window's Edit, Reissue, Revoke and "Last used"**, none of which
  could work on any deployment.
- The breadcrumbs beside the client's name, and the provider roster's Router
  column where every row names the same router.

### Fixed

- The labels of "Sign in" and "Update password" are centred.

## [0.109.9]

### Changed

- **The chain catalogs match lava-specs `e86df66`.** In the Try it drawer,
  Hydration lists `ice_solver_isRunning`, `ice_solver_lastSolvedBlock`,
  `ice_solver_lastSolveTimings`, `liquidation_lastScannedBlock` and
  `archive_v1_storageDiff_stopStorageDiff`. Kusama lists
  `bitswap_unstable_get`, `bitswap_unstable_stream`,
  `bitswap_unstable_unstream` and `state_callRecorded`. All nine are listed and
  not marked ready. Acala and Hydration no longer list
  `archive_v1_stopStorageDiff`, a name no Polkadot SDK release serves. 295
  chains, 253 with an explorer, 206 primaries linking a height.
- **Both images are built on Alpine 3.25.1** (#563), from 3.25.0.
- **The compose files' Postgres is the current `19.0-alpine` build** (#561).
- **Dependency updates**, for development only: `@electric-sql/pglite` 0.6.4
  (#559), `@next/eslint-plugin-next` 16.5.3 (#560), `@types/react` 19.3.4
  (#558), `@cloudflare/workers-types` 5.20261217.1 (#557) and `wrangler`
  4.176.2 (#562). The auth-proxy bundle `wrangler` builds is byte-identical to
  the one 4.165.0 builds.

## [0.109.8]

### Changed

- **The chain catalogs match lava-specs `84b5557`.** The Try it drawer lists 13
  more routes on Tron and its Nile and Shasta testnets: `/wallet/getmemofee`,
  `/wallet/totaltransaction` and `/wallet/createCommonTransaction`, and ten
  `/walletsolidity/*` routes (the exchange list and one exchange by id, five
  market-order reads and three shielded TRC-20 reads).

  `/wallet/getmemofee` and `/walletsolidity/listexchanges` are ready to send.
  The other eleven are listed and not marked ready. 295 chains, 253 with an
  explorer, 206 primaries linking a height.

## [0.109.7]

### Fixed

- **Signing in again works 30 days after the last sign-in** (MAG-6660). The
  api ends a session 30 days after the sign-in, but the web renewed its cookie
  for 30 more days on every page load. The browser then still looked signed in,
  and a Google or GitHub sign-in on an account with 2FA was sent to the
  dashboard instead of the code screen. The cookie now ends with the api's
  session, cookies already in browsers included, and `/login?step=code` opens
  whenever a code is waited for.

## [0.109.6]

### Fixed

- **"Answered from cache" says why it has no percentage** (MAG-6586). The card
  said "cache not enabled on this build" for a router whose cache is on and had
  no lookups in the window; it now says so. With no cache data at all it says
  the cache is off or not used yet, which the router's metrics do not tell
  apart. A cache that has answered nothing yet shows 0%, where it showed no
  value. A percentage above zero is computed as before.

## [0.109.5]

### Fixed

- **A used invitation link leads back to the account it made** (MAG-6584).
  Somebody who accepted an invitation, stopped at the 2FA screen and reopened
  the link was told to ask an administrator for a new one, though they had an
  account. Still signed in, the link now opens the 2FA screen, or offers the
  dashboard once 2FA is set up. Signed out, the page says to sign in the same
  way they joined. It still does not say why a link is dead.

## [0.109.4]

### Changed

- **`/chain-resync` opens no ticket** (MAG-6573). A resync works on a
  `chore/resync-chain-catalogs-<what>` branch, and its pull request carries no
  `#Closes` or `Jira ticket:` line; every other pull request still opens a MAG
  ticket first. The icon contact sheet goes into the pull request body with
  `gh --attach`, not on an assets branch.

## [0.109.3]

### Added

- **Two more router error codes on the Errors page** (MAG-5674):
  `CHAIN_BITCOIN_DESERIALIZATION_ERROR` (3347), raw data a request sent that the node
  could not decode, and `CHAIN_BITCOIN_TYPE_ERROR` (3348), a parameter of a JSON type the
  node does not take. Smart Router v1.7.2 added both; before this, an opened row showed
  their names with no source and no meaning.

## [0.109.2]

### Changed

- **The chain catalogs match lava-specs `05132af`.** The Try it drawer's method
  lists grow on Aptos, Movement and Kusama Asset Hub:
  - *Added:* Aptos 5 (`/info`, `/transactions/auxiliary_info`,
    `/transactions/wait_by_hash/{txn_hash}`, an account's balance of one asset
    type and its transaction summaries), Movement and its testnet 4 (the same
    but `wait_by_hash`, which they list already) and Kusama Asset Hub 4 (the
    `bitswap_unstable_*` names and `state_callRecorded`).

  `/info` is ready to send on Aptos and Movement. On Aptos,
  `/transactions/auxiliary_info` reads "needs params" and names the query it
  takes: Aptos Labs' mainnet node answers a bare GET 400 naming
  `start_version`. On Movement it reads "not verified" and says why: Movement's
  public nodes answer 404 on the route. The other new Aptos and Movement
  routes and `state_callRecorded` read "needs params" from the spec, and the
  `bitswap_unstable_*` names read "not verified", as Polkadot's do. 295 chains,
  253 with an explorer, 206 primaries linking a height.

## [0.109.1]

### Fixed

- **The linux/arm64 images ship busybox 1.38.0-r13 too (MAG-6496).** Alpine's
  v3.25 repository now has 1.38.0-r13 of busybox, busybox-binsh and
  ssl_client for aarch64 as well as x86_64, so the runtime stage of both
  Dockerfiles pins the one release on both architectures again. The scan's
  exception for CVE-2026-124747 at 1.38.0-r9 is gone; `.trivyignore.yaml`
  lists no exception.

## [0.109.0]

### Added

- **A bot check on sign-in and the reset request: Cloudflare Turnstile**
  (MAG-6499). Off by default. With `TURNSTILE_SITE_KEY` and
  `TURNSTILE_SECRET_KEY` on the api (the two keys of one Turnstile widget, both
  or neither), the sign-in, forgot-password, setup and invitation forms show
  the widget, and the api refuses a password check (`POST /auth/sign-in`) or a
  reset request (`POST /auth/password/forgot`) without a token Cloudflare
  vouches for: `403` with `code: "bot_check_failed"`.
  - The check runs before the request costs anything: before the address's
    attempt is counted, before bcrypt and before a reset is issued.
  - A token is good once, for one form, on one host. The form takes a second
    token for the Auth.js call of a sign-in with no authenticator; a call the
    web tier vouches for is checked like any other. A token minted for the
    other form, or on a host other than `PUBLIC_WEB_ORIGIN`'s, is refused.
  - The code step and the routes behind an invitation, reset or setup token
    take no token.
  - The forms read the site key from `GET /auth/bootstrap`
    (`turnstileSiteKey`), so a form shows the widget exactly when the api asks
    for a token. Cloudflare's script loads only on a page that renders it.
  - When Cloudflare cannot be asked (no answer in 5 seconds, a 5xx, its own
    `internal-error`, or a rejected secret) the request goes through and the
    api logs `bot_check_unavailable` at `error`. Every other answer that is
    not a pass is a refusal.
  - A deployment that sets neither key signs in as before, with no widget and
    no call to Cloudflare.

  See [`docs/AUTH.md`](docs/AUTH.md#bot-check-cloudflare-turnstile).

## [0.108.1]

### Fixed

- **The first page opened more than an hour after the api starts no longer
  queues behind the history read** (MAG-6532). The probe that page's first
  request starts leaves the newer 60-day history reading to the next probe,
  a minute later; the older reading stands for the page, as before. The store
  queues a tenant's reads behind those four reads, so the page's own reads
  waited behind them.

## [0.108.0]

### Changed

- **The Overview drops the "Downtime avoided" card.** Five cards remain, in
  one row on a wide screen. `GET /api/metrics/downtime-avoided` stays as a
  read surface with no web consumer.
- **"Requests answered" shows two decimals, rounded down**: 99.992% reads
  99.99%. While any request failed it reads 99.99% at most, never 100%;
  it used to add decimals (up to five) or say "under 100%".
- **Setup opens on "By router"** instead of "By chain".

## [0.107.9]

### Changed

- **pnpm 12.29.0 → 12.30.1** (#537): the Dockerfiles' pnpm image and
  `packageManager`. The lockfile's first document records 12.30.1's binaries;
  no other package in the lockfile changes.

## [0.107.8]

### Changed

- **The chain catalogs match lava-specs `5d55440`** (MAG-6515). The Try it
  drawer's method lists grow on four chains and their testnets:
  - *Added:* NEAR 16 (the `EXPERIMENTAL_view_*` reads and
    `EXPERIMENTAL_call_function`, the light-client proofs, the maintenance
    windows, `tx_status`, `changes`, the congestion level, the ordered
    validator list and the receipt lookup), Polkadot 5 (the
    `bitswap_unstable_*` names, `state_callRecorded`, and `/ahm-info` on its
    REST API), MultiversX 2 (`/network/enable-rounds` and
    `/transaction/pool/count`) and MultiversX API 9 (`/auctions`, its count and
    single-auction routes, and the auction routes of an account and of a
    collection).

  NEAR's `EXPERIMENTAL_validators_ordered` is listed with an example and is
  ready to send. Seven of its new methods say which arguments they take, and
  the other eight read "needs params" from the spec. Polkadot's `/ahm-info` is
  ready to send. Its `bitswap_v1_get` no longer reads "needs params": the spec
  parses no block from it. MultiversX's two gateway routes and the API's
  `/auctions` are ready to send. The API's `/auctions/count` reads "not
  verified" and says why: the public API answers it 400. 295 chains, 253 with
  an explorer, 206 primaries linking a height.

## [0.107.7]

### Changed

- **The image scan covers both architectures and reads dated exceptions from
  `.trivyignore.yaml` (MAG-6495).** The Smoke arm64 jobs scan the linux/amd64
  half of each image as well as the arm64 half they start. The file's one
  entry passes CVE-2026-124747 in the three aarch64 busybox packages at
  1.38.0-r9 until 2027-01-11; from that day the scan fails on it again.

### Fixed

- **Both images run Node 26.15.1 (MAG-6495).** Every Node 26 release up to
  26.15.0 carries CVE-2026-143945 (critical): malformed, deeply nested input
  to `JSON.parse()` corrupts memory even when the `SyntaxError` is caught,
  which can crash the process and, under some conditions, run code. 26.15.1
  is the first 26.x release with the fix. The api and web images and
  `Dockerfile.dev` move from 26.13.1 to `node:26.15.1-alpine`, pinned by
  its multi-arch digest; `.nvmrc`, which CI reads, moves to 26.15.1. The
  runtime images keep their own `alpine:3.25.0` root.
- **The linux/amd64 images ship busybox 1.38.0-r13 (MAG-6495).** busybox,
  busybox-binsh and ssl_client 1.38.0-r9 carry CVE-2026-124747 (High, fixed
  in 1.38.0-r12). Alpine's v3.25 repository has 1.38.0-r13 for x86_64 and
  1.38.0-r9 for aarch64, so the runtime stage of both Dockerfiles pins the
  release per architecture. The linux/arm64 images stay on 1.38.0-r9.

0.107.6 published no images, so this release is the first with its catalog
changes.

## [0.107.6]

### Changed

- **The chain catalogs match lava-specs `181f421`** (MAG-6500). The Try it
  drawer's method lists move on three chains and their testnets:
  - *Added:* Ink 20 (raw-transaction and account reads, `eth_callMany`, eight
    debug and three trace methods), Polkadot Asset Hub 7 (the
    `bitswap_unstable_*` names, and the relay chain's block traces on its REST
    API) and Neo X 5.
  - *Removed:* Neo X's `eth_maxEnvelopeGasLimit`. Its nodes answer
    `eth_maxEnvelopeGas`, which is listed with an example.

  Neo X's `eth_isAddressAllowed` says that it takes an address. Polkadot Asset
  Hub's two relay-chain trace routes that take no block read as not verified:
  they run on an RPC that public relay nodes refuse. 295 chains, 253 with an
  explorer, 206 primaries linking a height.

## [0.107.5]

### Changed

- **The chain catalogs match lava-specs `3e01bfa`** (MAG-6474). The Try it
  drawer's method lists move on 13 chains and their testnets:
  - *Added:* Stacks 61, BSC 29, Bittensor 21, Berachain 14, XRP Ledger 9, Linea
    6, Flare 5, Aleo 2 and Songbird 2. Berachain and BSC each have a list of
    their own.
  - *Removed:* Celestia 21 (the Blobstream queries among them), WEMIX 18 (the
    trace tier among them), Flare and Songbird 7 each, Stacks, Berachain and Flow
    6 each, THORChain 5, and BSC 2.

  Eight more reads have an example: four on BSC, two on Bittensor and two on XRP
  Ledger. Three Stacks queries say which argument to append after the `?`, the
  six Stacks faucets say that they are writes for a testnet, and the list of
  Stacks signers is ready to send.
- **Celestia's Mocha testnet links to Celenium.** Mocha relaunched as `mocha-5`,
  and the explorers it linked to were registered for `mocha-4`. 295 chains, 253
  with an explorer, 206 primaries linking a height.

## [0.107.4]

### Fixed

- **Ask tells most of a many-chain deployment's provider events, and no longer
  calls a chain healthy that no status page speaks for** (MAG-6473). The summary
  of a provider-status read repeated a vendor-wide maintenance for every chain,
  as a chain entry and as an event, until the rest of the history did not fit.
  A vendor that is not operational is now listed once per status with its
  chains, and an event the source repeats for each chain is one event with its
  chains, only when every other field is equal. `eventsCovered` and
  `eventsOmitted` count the source's events, the ones it left out itself among
  them. A chain with no vendor status, or with a vendor in use whose page the
  source cannot read, is named as such and is not in `chainsAllOperational`.
  The summary leaves about 900 bytes for the source's guidance beside it, and
  reads the answers of MCP servers from before and after they name the
  customer's own vendors. The fields are in [docs/ASK-YOUR-DATA.md](docs/ASK-YOUR-DATA.md).

## [0.107.3]

### Changed

- **The first page after the api starts no longer waits for the recorded
  history check** (MAG-6452). The api asks the store how far back its recorded
  series reach, which takes seconds on a store that holds 60 days of them, and
  every metrics request waited for the first answer. A request that reads the
  raw counters whatever the answer is now starts the check and goes on: windows
  under three hours, the default 30 minutes among them, and the topbar. The api
  also reads the history once as it starts to listen, so a window of three
  hours or more, the provider page and `GET /api/metrics/reads`, which still
  wait, usually find it read. A reading older than an hour is read again
  without holding a request.

## [0.107.2]

### Changed

- **The retry counts read the recorded series on windows of three hours and
  up** (MAG-6435), where the store's ruler writes them: Recovered by retries on
  the Overview, and the recovered and failed retries of the Errors tab, from
  `spec_router_method:smartrouter_retries_{success,failed}_total:increase1m`.
  Each is a count per minute that holds a new counter's first value, which a
  rate does not: the router creates a retry counter at its first retry. The two
  are probed apart, as the cache and node error series are: a read goes recorded
  only where its series is fresh and holds the window, and reads the routers'
  counters otherwise. The Overview's number and the Errors tab's card stay
  equal. `GET /api/metrics/reads` lists the two under `series`. The rules are in
  [docs/RECORDING-RULES.md](docs/RECORDING-RULES.md); a store without them reads
  as before. The Errors tab's average extra attempts and the retry rate's
  request count read the routers' counters at every window.

## [0.107.1]

### Added

- **Filecoin, Fetch.ai, Celestia and Juno list the methods their nodes serve**
  (MAG-6438). The chain catalogs are in step with lava-specs `main` at
  `cd60640`. Filecoin gains 21 Lotus methods, the F3 finality ones among them,
  and its four `trace_*` reads sit with its regular methods. Fetch.ai gains the
  epochs, protocol pool, NFT and circuit queries. Celestia and Juno list the
  queries of the Cosmos SDK their nodes run, and Juno's mint queries carry the
  name its nodes answer to.

### Changed

- **Filecoin has no Debug or Trace add-on in Try it now** (MAG-6438): Lotus
  serves neither. Celestia no longer lists CosmWasm queries, which its nodes do
  not run.

### Fixed

- **Try it now no longer calls a Cosmos query ready when it needs a parameter**
  (MAG-6438). A denom's holders, a denom's metadata, an epoch's current number
  and the list of NFTs take their argument after a `?`, so the path alone looked
  complete and a node refused it. Each now says what to append. A query that the
  nodes of Celestia, Juno, Kava or Sei do not serve reads as not verified.

295 chains, 253 with an explorer, 205 primaries linking a height.

## [0.107.0]

### Added

- **Ask says what it can do** (MAG-6402). **What can you do?** is the
  first suggested question of a new chat, and a running one has it in the note
  under the composer. The answer comes from a live look at what the
  deployment's MCP connection opens: the topics, an example question for each,
  and what is not connected. It reads no customer data and needs no source.
- **Sixteen more suggested questions, in four groups** (MAG-6402):
  Requests, Errors, Providers and networks, and Transactions. They cover one
  period against another, which customers send the most, requests that recovered
  on another provider, one failed request try by try, what an error code means,
  providers behind on blocks, provider incidents, network upgrades coming up,
  and why a transaction was rejected. They stand in two columns, or one on a
  narrow screen. Each has its own case in the engineering evaluation.
- **Ask finds one rare request among many** (MAG-6402).
  `router_recent_requests` takes `only`: the newest failed requests, the newest
  transactions, or the newest transactions a node refused, by the filters the
  dashboard's own pages read with.

### Changed

- **Ask reads log lines in the shape smart-router-mcp 0.2.0 sends, and in the
  one before it** (MAG-6402). 0.2.0 keeps a line's pod and level apart from its
  stream's labels (`structuredMetadata`), so one stream can come back as several
  entries. Coverage counts lines across the entries, and the model reads a
  request's facts from its line. The dashboard and the MCP server can be upgraded
  in either order.

## [0.106.3]

### Added

- **Mina's Try it drawer speaks GraphQL** (MAG-6413), the interface its node
  serves. Each of the 50 fields has a query: 27 run as they stand, the 22
  that take an argument show where it goes, and `fork_config`, which the
  public node does not answer, reads as not verified. The six writes always
  need their input first.
- **Story's consensus API and REST, and Injective's EVM JSON-RPC and v2
  REST** are in Try it. A REST read that the node refuses without a
  parameter names the parameter instead of reading as ready.

### Changed

- **The chain catalogs match lava-specs `main`** (MAG-6413). The EVM chains
  gain the standard methods their specs list (`eth_config`,
  `eth_capabilities`, `eth_simulateV1`, `eth_blobBaseFee` and five others, on
  up to 129 chains). Polygon's `erigon_*` methods are `bor_*`. Avalanche
  C-Chain, Mantle, Monad and Unichain drop methods their specs no longer list;
  Asset Hub, Avalanche, Base, Casper, Starknet, Tezos, VeChain and
  Zcash gain some. Hyperliquid lists its REST interface, which is an add-on,
  so Try it offers no command for it.
- **Story testnet's explorer is curated**: Datanetscan Aeneid, whose block
  page is checked in a browser.

### Removed

- **Blast and Blast Sepolia**, whose specs lava-specs disables (#264), with
  Blast's icon.

295 chains, 253 with an explorer, 205 primaries linking a height.

## [0.106.2]

### Changed

- **Node errors, node results and the classified errors read the recorded
  series on windows of three hours and up** (MAG-6385), where the store's
  ruler writes them:
  `spec_endpoint_method:smartrouter_node_{errors,results}_total:rate2m15s`
  and `spec_router_error:smartrouter_errors_total:rate2m15s`. That is the
  upstream roster's availability, error rate and results, the Errors tab's
  node error count, the methods behind each hotspot and its code and
  category pivots, and the provider page's node error count, its methods
  and its availability. Each of the three series is probed apart, as the
  cache, consistency and block-poll series are, and a read of one goes
  recorded only where that series is fresh and holds the window. The node
  rules name the upstream `endpoint_id`; a read that returns a row per
  upstream copies it to `provider_address`, so the rows are keyed as the
  raw ones are. The retryability pivot, the retry counts, the provider
  page's node error bars and the incidents' error replies read the routers'
  counters at every window. `GET /api/metrics/reads` lists the three under
  `series`.

## [0.106.1]

### Changed

- **The cache ratio, Consistency caught and the upstream block polls read the
  recorded series on windows of three hours and up** (MAG-6379), where the
  store's ruler writes them: `spec_router_tier:smartrouter_cache_{requests,success}_total:rate2m15s`,
  `spec_router:smartrouter_consistency_failed_total:rate2m15s` and
  `spec_endpoint:rpc_endpoint_fetch_latest_{success,fails}:rate2m15s`. These
  five are probed apart from the other recorded series, each for its own
  freshness once a minute and its own history once an hour, and a read of
  one goes recorded only where that series holds the window (twice over
  with the window before). Every other read keeps its policy. `GET
  /api/metrics/reads` lists the five under `series`.

## [0.106.0]

### Added

- **The api's `request completed` log line names the route and the window**
  (MAG-6378). Its `res` reads `{"statusCode":200,"route":"api/metrics/dashboard-summary","window":"14d"}`
  beside `responseTime`, so a log store can say how long each page's reads
  take. The route is the template Fastify matched, without its leading slash,
  so a collector that masks absolute paths in log lines leaves it whole; a
  request no route matched names none. The window is named only when it is
  one the api reads, with `24h` read as `1d`.

## [0.105.4]

### Changed

- **A 30-day view takes its previous window from the recorded series where
  the store holds 60 days of them** (MAG-6368). The api looks for the oldest
  recorded sample in two stretches of 30 days 12 hours, one back from now
  and one ending 30 days back, each inside the 31 days the fleet store lets
  one read span. The older stretch counts only when the newer one is full.
  The delta of requests, availability, errors and p95 latency on a 30-day
  view then reads the recorded series, as the window itself does.
- **The history of the recorded series is read once an hour**
  (`METRICS_RECORDED_HISTORY_MS`, default one hour); freshness and the
  scrape interval are still read every minute. A reading that found samples
  stands until the store answers a newer one, so a refused read no longer
  sends every window to the raw counters for a minute. One that found no
  sample is read again with the next probe.

## [0.105.3]

### Fixed

- **The first page after the api starts reads the recorded series**
  (MAG-6367). Every metrics request that arrives before the first answer of
  the freshness probe waits for it. A page sends its reads together, and
  only the first of them waited: the rest ran while the policy still said
  "unavailable" and read the raw counters at any window, a 30-day read
  included.

## [0.105.2]

### Fixed

- **The chain catalogs match lava-specs `main` again (MAG-6374).** lava-specs
  #294 declares `scantxoutset` on Bitcoin testnet3 (BTCT) and #293 declares
  `getaddressutxos` on Zcash testnet (ZCASHT). Try it lists each on its
  chain. Both take an argument, so neither has a ready command. Bitcoin
  testnet4 (BTCT4) keeps the list it had, as its own entry.

  297 chains, 255 with an explorer, 207 primaries linking a height.

## [0.105.1]

### Fixed

- **The Setup page says why it has no topology on a Docker Compose install**
  (MAG-4227). A router configuration the api cannot find, cannot read, cannot
  parse or does not recognise produces a notice that names the problem, with
  a **Try again** button, where the page was empty before. A file the router
  can read and the api's `node` user cannot (root-owned, `0600`) is the
  "not readable" case. `GET /api/config/routers` keeps `routers` and adds
  `configuration`: `{ status, format }`, with `status` one of `ready`,
  `empty`, `missing`, `unreadable`, `invalid`, `unsupported` or `error`. It
  carries nothing of the file: no source line and no parser message.
- **A native router file with no `direct-rpc` key is read as router
  configuration** when it has `endpoints` or `backup-direct-rpc`.

### Added

- **`ROUTER_CONFIG_FILE`**: the api reads this file when set, in place of
  `HELM_VALUES_DIR/core/values.yml`.
- **An opt-in Compose installer** (`make check-config`, `prepare-config`,
  `up-config`, `up-config-router`, `apply-config`; `scripts/config-stack.sh`
  with `docker-compose.config.yml`). It checks the file as the api's own
  user, mounts the configuration directory read-only into the router and the
  api, so a file replaced atomically is seen by both, and on a file the api
  cannot read sets the directory's and the file's group to `SR_CONFIG_GID`
  (2000) and the file's mode to `0640`. `docker compose up` and the
  `SR_CONFIG_HOST` file mount work as before. See
  [Compose configuration access](docs/COMPOSE-CONFIG.md).

## [0.105.0]

### Changed

- **The menu says what each page is for** (MAG-5375). The Metrics page is
  **Chains**: pick a chain and see everything about it. Its Upstreams tab is
  **Providers**, and the Upstreams page, where the routers and their
  providers are set up, is **Setup**. Every other "upstream" on screen says
  "provider", the word the rest of the dashboard and its clients use. URLs
  stay as they were (`/metrics`, `/upstreams`, `tab=upstreams`), so shared
  links keep working.

## [0.104.1]

### Fixed

- **The provider node-error counter's comment says what it leaves out**
  (MAG-5250): on a router that carries MAG-5250,
  `smartrouter_node_errors_total` no longer counts a caller's own mistake
  (a revert, a bad parameter), even inside an upstream 5xx. The comment on
  `PROVIDER_NODE_ERRORS` in `apps/api/src/services/ask/request-summary.ts`
  says so. Comment only; no query changes.

## [0.104.0]

### Added

- **Ask answers what a router error code means and which fields a router log
  event carries** (MAG-6195). "What does `CHAIN_EXECUTION_REVERTED` mean, and
  does the router try another provider after it?" and "which fields does a
  `relay_end` line carry?" are read from the router's own catalog of the release
  the customer's routers run, through the MCP server's `router.error_codes` and
  `router.events`, and never answered from the model's memory. The answer's
  source reads "Router reference" and names the code or event. A code the router
  does not have is answered as not the router's, and a general error, such as an
  HTTP 429, is still explained without a read.

  One named code or event is read whole. A listing comes by name, grouped by
  category and by whether the router tries again, so all 145 codes of v1.8.0 fit
  one tool result. Both reads need an MCP server that serves them (0.1.23 and
  later); with an older one Ask says the information is not available.

## [0.103.3]

### Fixed

- **An api test holds when a second passes between its two requests**
  (MAG-6302). Each case of "a name the values file lists reaches the store as
  one escaped literal" (`apps/api/src/__tests__/store-params.test.ts`)
  compares the queries of two requests, and a live rate's range is the seconds
  since its step began, so a second boundary between them made the queries
  differ (`[224s]` against `[225s]`). Those cases freeze `Date` at the real
  current time. Tests only; nothing served changes.

## [0.103.2]

### Changed

- **pnpm 12.26.0 → 12.29.0** (#514): the Dockerfiles' pnpm image and
  `packageManager`. The lockfile's first document records 12.29.0's binaries;
  no other package in the lockfile changes.

## [0.103.1]

### Changed

- **The api and web images run on Alpine 3.25.0** (#516). Their runtime
  packages move with it: `libgcc`, `libstdc++` and `libatomic` 15.2.0-r9,
  `busybox`, `busybox-binsh` and `ssl_client` 1.38.0-r9; `zlib` and OpenSSL
  are unchanged.
- **The compose files' Valkey is 9.2.2** (#513).
- **Dependency updates:** `postgres` 4.2.0 (#512), `mixpanel-browser` 2.87.0
  (#511), `@fastify/helmet` 13.2.1 (#510) and `globals` 17.15.0 (#509).

## [0.103.0]

### Added

- **The Algorand indexer and the MultiversX API service arrived upstream**
  (MAG-6300). lava-specs #277 adds `ALGORANDIDX` and `ALGORANDIDXT`, the
  indexer's 21 REST routes beside algod's; #278 adds `MULTIVERSXAPI` and
  `MULTIVERSXAPIT`, the API service's 212 REST routes beside the gateway's
  (both MAG-5903). Each pair wears its family's icon. The indexers link a
  height on ALGORAND's and ALGORANDT's explorers (Allo, Lora), each watched
  rendering block 1000. The API services link MultiversX's explorer home
  page, since its block page is addressed by hash. Try it opens on 6 runnable
  indexer routes and 74 runnable API routes.
- **Try it: ARWEAVE's gateway GraphQL** (MAG-6300). lava-specs #276 serves
  `block`, `blocks`, `transaction` and `transactions` on a `graphql`
  interface. `blocks` and `transactions` open on the five most recent; `block`
  and `transaction` take an id. Each query answered on arweave.net/graphql.

### Changed

- **Method lists follow lava-specs (MAG-5903):** ZKSYNC lists the `zks_*`
  namespace (+24, #275); OPTM lists op-node's `optimism_*` namespace (+5) and
  drops `eth_getBlockRange`, `rollup_gasPrices` and `rollup_getInfo` (#267);
  OSMOSIS lists every Osmosis v32 query (+193) and drops the incentives
  module's `ModuleDistributedCoins` over REST and gRPC (#270). No removed
  method had a Try-it default, and no hint names one.

297 chains, 255 with an explorer, 207 primaries linking a height.

## [0.102.5]

### Fixed

- **The docs name the cache card by its title, "Answered from cache"**
  (MAG-6196): the README's "Relay cache (optional)" section and
  `docs/METRICS-MAPPING.md`.

## [0.102.4]

### Changed

- **The local stack caches in Valkey** (MAG-5100). The `cache` profile of
  both compose files runs `ghcr.io/valkey-io/valkey:9.1.3-alpine` (256 MB,
  `volatile-lru`, nothing written to disk, no host port) in place of the
  router's cache sidecar, and `make up-cache` points the router at it with
  `--resp-cache-addresses valkey:6379` (`SR_RESP_CACHE_ADDRESSES`). No
  `--cache-be` flag and no `cache` subcommand remain in the compose files.
  The router publishes the cache's series itself, so Prometheus has no
  `smart-router-cache` job. `make up` still runs with no cache, and
  `make dev-down` stops the `cache` profile too.

  The address is a flag rather than a `resp-cache:` block in
  `dev-config/values.yml`: the router refuses a block without addresses and
  has no flag that switches one off, so a block in that file would make
  every stack mounting it need a Valkey.

## [0.102.3]

### Fixed

- **Request log: the customer tooltips name the `customer-id` header**
  (MAG-4774). The router reads the customer a request is counted under from
  the `customer-id` header (smart-router v1.6.6 and later), and the "No
  customer" and customer tooltips under a row's time say so.

## [0.102.2]

### Fixed

- **The chain catalogs match lava-specs `main` again (MAG-6187).** lava-specs
  #214 (MAG-5593) declares `eth_sendBundle` and
  `eth_sendRawTransactionConditional` in ETH1, as writes. Try it lists them on
  the 56 chains whose spec is or imports ETH1; GENSYN, INK, LINEA, PLUME and
  UNICHAIN already declared one of the two in their own spec. Both take a
  signed payload, so neither has a ready command.

  293 chains, 251 with an explorer, 205 primaries linking a height.

## [0.102.1]

### Fixed

- **A chart legend's name carries a `data-track` name** (MAG-6160). Clicking
  a name under a provider's volume, latency or latest block chart hides or
  shows its line; the click reaches the usage data as
  `upstreams.legend_toggle`. `data-track.test.ts` reads a click handler passed
  in a spread object (`{...{ onClick }}`) as well as the `onClick=` attribute.
- **The Prometheus client's "forgets answers no refresh could use any more"
  test moves the clock itself** (MAG-6160). It waited on real time against a
  40 ms limit, and failed on a runner where three reads took longer.

## [0.102.0]

### Added

- **Usage data answers who used the dashboard and how, without a replay.**
  Every event and profile carries `tenant_type` (`customer`, `internal_test`
  or `demo`, from the new `USAGE_TENANT_TYPE`, set per deployment), set with
  the tenant, role and staff flag before the first event, so our own test
  deployments drop out of customer reports. Every button, link and clickable
  element carries a stable `data-track` name, sent with each click, dead
  click and rage click; a test fails on a clickable element without one.
  One `visit_end` per visit, across tabs and reloads, with its length and the
  page left from. `docs/analytics.md` lists every event, when it fires and
  an example.
- **Ask: whether an answer helped.** Thumbs up or down under each answer
  (`ask_feedback`), shown while usage data is recorded, and `ask_follow_up`,
  `ask_copy` and `ask_leave`.
  `ask_question` now carries the conversation id, the question's length and
  topic, and the page, chain and window the person came from; the question
  itself stays in the dashboard's own database.

## [0.101.0]

### Removed

- **`GET /api/metrics/query`** (MAG-5284). The route took a PromQL
  expression from the caller and sent it to the store as written; nothing in
  the web, the e2e suite or the scripts called it. It answers 404 now, and
  its tests and docs rows are gone. Breaking for a caller of the route: read
  the documented `/api/metrics/*` routes instead.

### Security

- **The api builds every store query itself, from validated parameters; no
  route takes query text** (MAG-5284). `PromQL` and `LogQL` are branded
  strings (`packages/shared/src/promql/query-text.ts`): the Prometheus
  client's query methods take only `PromQL` and the Loki client's reads only
  `LogQL`, so a request's string handed to a client fails `pnpm typecheck`.
  Query text comes from the `promql` / `logql` tagged templates, whose parts
  must already be query text or numbers, and from one escape helper per
  place a value sits: `promString`, `promRegex`, `logStreamValue`,
  `logLineFilter`, `logLineRegex`, `logLabelValue`, `logLabelRegex`; names
  and durations are validated (`labelName`, `metricName`, `duration`). Every
  builder, the scope rewriter and every LogQL query the services build go
  through them, in place of the hand-written quoting before. Lint refuses a
  cast to either brand outside that file and the scope rewriter, and two
  tests compile snippets with the TypeScript compiler to pin that a plain
  string is refused.
- **Every value a request can put into a query is checked before the read**
  (MAG-5284). `spec` is a plain token, `router` and `routerId` strict
  patterns, `endpointId` and `upstream` a node the values file lists or a
  plain token, the look-up IDs their own pattern: anything else is a 400 and
  the store is not read. A malformed `router` used to read deployment-wide;
  it is a 400 now, and `GET /api/metrics/routers` lists only values a
  request can send back. The HeroPanel summary's `spec` is declared in its
  schema, and the routes that read the store or the logs drop query
  parameters they don't declare. The cross-validation records' filters reach
  the logs as one line-filter literal each, and the read's `from`, `to` and
  `after` carry length caps (64, 64 and 32,768 characters). The audit
  filters, bound parameters of a Drizzle read, carry length caps.
- **A `LOKI_ROUTER_SELECTOR` that doesn't open with a `{…}` stream selector
  stops the api at start** (MAG-5284), in place of log reads that fail one by
  one. The default, `{component="router"}`, is unchanged.
- **Guard tests** (MAG-5284): one walks every registered route and fails on
  a property named like query text, an unbounded querystring or params
  string, or a store-reading route that keeps undeclared parameters, and
  pins the route files that reach a store service; one sends quotes, braces,
  line filters, backslashes, line breaks, regex syntax and over-long values
  through every route and parameter, each a 400 with no read or one escaped
  literal in the query the store receives, its list held to the routes the
  app registers; one lists every public method of the two store clients and
  compiles a plain string against each.

## [0.100.1]

### Added

- **A provider stuck on a block is marked on the Latest block chart.** An
  arrow and "<provider> stuck from 15:01" sit at the point its line went
  flat. "Stuck" is the rule of our own "a provider is stuck on the same
  block" alert: the same block for the chain's quiet time (5 minutes for
  most chains, up to 3 hours for Bitcoin-type chains, 6 for the slowest
  testnet) plus 5 minutes, while the chain moved on.
- **Click a name in a chart's legend to hide or show its line.** It applies
  to the volume, latency and latest block charts together, and each axis
  refits to the lines still shown.

### Changed

- **The latency chart no longer cuts a line at the top.** The axis fits every
  line shown. When one provider's peak is over five times the selected
  provider's, a note under the chart names it; hiding it from the legend
  brings the others back into view.

### Fixed

- **A provider with no requests no longer shows a latency.** On the Metrics
  page's Upstreams view, the latency chart drew a point wherever the
  provider's numbers were collected, and each point covers a long stretch
  before it (half an hour on a 12-hour window). So a provider with a few
  requests drew a flat latency line for half an hour while the volume chart
  read 0 requests a second. Now a latency point shows only where the
  provider answered requests in that point's own few minutes. Where it
  answered none, that part of its line is dotted grey, and pointing at it
  reads "No requests answered": a provider whose every try failed took
  requests and has no latency either. A short pause joins the points either
  side, so the rest of the line is drawn as before; a long one, or one
  before the first request or after the last, runs along the bottom, so one
  answer doesn't read as that latency all day. A gap still means no data
  was collected.

## [0.100.0]

### Added

- **A preview when a dashboard link is shared.** A link pasted into a chat app
  or an email now shows the Magma mark with "Smart Router" and a one-line
  description (`apps/web/src/app/opengraph-image.png`, 1200×630). The image
  address is built from each request's own host, so one image serves every
  deployment: a bare host name or address under `http` or `https`, and a
  request that names anything else gets no address built from it
  (`apps/web/src/lib/request-origin.ts`). The image is left outside the
  sign-in gate, so a link bot can fetch it while the dashboard itself still
  asks for a sign-in.

## [0.99.6]

### Fixed

- **An upstream's error rate counts an answer that carried a node error.**
  The router counts a JSON-RPC error object, or a REST error status it reads
  as the node's own reply, as a delivered relay, so an upstream that answered
  every request with one read 0% errors and 100% success. The roster's error
  rate, the upstream's request success rate and its 1h / 24h / 7d figures now
  take `smartrouter_node_errors_total` off the router's successes. A write's
  refusal by an upstream that lost the broadcast to another is still not an
  error: the router keeps those off the node-error counter.

### Added

- **Reads answered with a result, per upstream.** The upstream's Throughput
  tile shows how many clients' reads it answered with a result over the
  window, from `smartrouter_node_results_total`, on routers that report it
  (smart-router v1.6.9 and later). A backup that only gets the retries of calls another
  upstream failed, and fails them too, shows its volume and 0 results.

## [0.99.5]

### Changed

- **Next.js 16.4.5 → 16.5.0** (#493). It compresses route-handler responses.
  Ask's answers stream from the api, so they are not affected, and the web
  image still carries no image optimizer.
- **Dependency updates** (MAG-6151), for development only: `eslint` 10.16.0
  (#495), `eslint-config-prettier` 10.1.9 (#492) and `@types/react` 19.3.3
  (#496).

Three updates reached `main` without an entry of their own and are in the
images from 0.99.2, or in the compose files:

- **`@fastify/swagger-ui` 6.1.3 → 6.1.5** (#497), which fixes
  GHSA-j7qm-jhpc-mj26 (low): the api docs' `/static` route skipped the
  `uiHooks`. The api sets no `uiHooks`.
- **The compose files' Loki is 3.7.11 (#494) and Grafana 13.3.2 (#498).**

## [0.99.4]

### Changed

- **The error code, category and retryability pivots read
  `source="client"`** (MAG-6034). smart-router #894 (MAG-6003) makes
  `smartrouter_errors_total` count each failed attempt once, and counts a
  client request whose attempts all failed once more under
  `source="request"`. The pivots read the clients' attempts alone, one count
  each. A router that writes no `source` label has no rows in the code and
  retryability pivots, and the category pivot falls back to the node and
  transport classes. `docs/METRICS-MAPPING.md` says what one count is.

## [0.99.3]

### Removed

- **The protocol error class** (MAG-6031). smart-router #886 (MAG-5989)
  removes `smartrouter_protocol_errors_total`, which no router release
  writes. The api no longer probes or reads it:
  - `upstream-detail.errorSplit` is `{ node, transport }`, and transport is
    every failed attempt;
  - the Errors tab's class fallback holds node errors and transport/routing
    failures only;
  - `errors.families` has no `protocolErrorsTotal`.

  Both fields always read 0 and `false`, and the class never had a row. The
  router counts a refused, reset or dropped connection, a cut-off body and a
  timeout by name in `smartrouter_errors_total`, which the code and
  retryability pivots already read.

## [0.99.2]

### Fixed

- **The chain catalogs match lava-specs `main` again (MAG-6154).** lava-specs
  #210 (MAG-5178) switches off the gRPC methods that answer with a stream of
  replies, which the router refuses with UNIMPLEMENTED. They leave Try it:
  - CONCORDIUM: `concordium.v2.Queries/DryRun`, `GetAccountList`,
    `GetAncestors`, `GetBakerList` and `GetBlockItems`. None had a ready
    command.
  - SUI and SUID: `sui.rpc.v2.LedgerService/ListCheckpoints`, `ListEvents`
    and `ListTransactions`. The first two were ready commands; their hints
    are removed.

  293 chains, 251 with an explorer, 205 primaries linking a height.

## [0.99.1]

### Fixed

- **The chain catalogs match lava-specs `main` again (MAG-6148).** Two
  lava-specs changes:
  - #240 (MAG-4255) names BERA "Berachain Mainnet", the network it pins. The
    chain map reads "Berachain" and lists it with the mainnets; it read
    "Berachain Artio", a testnet. Its icon and its explorer (berascan.com)
    are the mainnet's already.
  - #245 (MAG-5930) gives TEMPO reth's RPC surface: 32 methods arrive in
    Try it (`eth_*` on the regular tier, `debug_*` and `trace_*` on their
    add-ons) and six ETH1 methods reth does not serve leave (`eth_coinbase`,
    `eth_compileLLL`, `eth_getCompilers`, `eth_getWork`, `eth_mining`,
    `debug_storageRangeAt`). None of the six had a Try-it default.

  293 chains, 251 with an explorer, 205 primaries linking a height.

## [0.99.0]

### Added

- **Ask counts the requests that met an error, by outcome, error code and stop
  reason** (MAG-6073). An errors summary reads the fleet Loki ruler's
  `smartrouter_relay_errors:count1m` and
  `smartrouter_relay_first_failed_attempt:count1m{outcome="ok"}` beside the
  router's warn and error lines. Per chain it gives each final outcome, the
  router failures among them, the requests that ended ok after an upstream
  attempt failed, and all of them counted once; it lists them by
  error code and stop reason, and the recovered ones by their first failed
  attempt. A node error reply or a circuit-breaker stop is counted from the
  request's `relay_end` event, whatever level the router logs its own line
  at. A series with no sample in the window is a zero once the group has
  recorded, and reads "not recorded yet", never zero, before it has. These
  reads spend none of the run's eight.

## [0.98.0]

### Changed

- **The request views read each request from its `relay_end` alone
  (MAG-6007).** The Transactions list, the Errors list and the request look-up
  find every request by its `relay_end` and build every row from it: the time
  is the event's less its `latency_ms`, the method its `method`, the tries its
  `attempts`, a write its `stateful`. They no longer read the router's arrival
  line (`Consumer received a new …`), `Choosing providers`, the per-try lines,
  `[StateMachine] policy.Decide` or the give-up lines, so the router can log
  those below `info`. The one other line read is the cross-validation quorum
  line, for the rule a request failed, which the event does not carry.
- **A request still in flight is listed once it ends.** Before its `relay_end`
  it is in no list. A look-up of one shows it with no end, no method and no
  tries, at its first line's time, or, with no line at all, at the second its
  ID was minted while that is under five minutes ago. The Transactions tab's
  look-up says so rather than calling it a request that isn't a transaction.
- **A caller's request id or a transaction hash names a request on its
  `relay_end` only.** A request ID still names it on any of its lines.
- **A check that the views stay off those lines.** `router-messages.test.ts`
  fails when a source of the api or the shared package spells any of them.
- A router before v1.6.1, which writes no `relay_end`, has its requests in
  neither list.

## [0.97.2]

### Fixed

- **The request views match only router messages the fleet's releases write
  (MAG-5984).** The Errors list, the Transactions list and the Failed requests
  card's log count matched four lines no running router writes:
  `relay finished`, `write outcome unknown` and `failed getting responses from
  RPC endpoints` are in no router release from v1.6.1 on, and `failed processing
  responses from RPC endpoints` is only the text of an error the router no
  longer logs. Their matches and the branches built on them are gone: a
  request is read from its `relay_end`, and one without its event yet (in
  flight, or its event outside the read) shows its tries so far and the result
  `unknown`. The Failed requests card's log count is the failed `relay_end`
  alone, the alert's leg. A router before v1.6.1, which writes no `relay_end`,
  shows its requests as `unknown`.
- **A check that every router message the views match is written by a release
  the fleet runs, from its router floor, v1.7.6, up (MAG-5984).** Every such
  message is a `ROUTER_MSG` entry. `apps/api/router-messages/v1.7.6.tsv` lists
  the messages v1.7.6 writes, one `<level>\t<message>` a line, with the rules
  and format of smart-router-infrastructure's list. `router-messages.test.ts`
  fails when an entry is in none of the lists at a level a router at `info`
  ships. `apps/api/scripts/router-messages.mjs <tag>...` regenerates the lists
  from the public smart-router repo; the test needs no network.

## [0.97.1]

### Fixed

- **The chain catalogs match lava-specs `main` again (MAG-6030).** Four
  lava-specs changes:
  - #232 (MAG-5071) disables five duplicate testnet specs. ARWEAVET, BERAT,
    KUSAMAASSETHUBT, KUSAMAT and MOONRIVERT leave the chain map and the
    Try-it catalog, and their explorer-overlay entries are removed. Their
    mainnets keep the icons the testnets inherited.
  - #234 (MAG-4266) declares Substrate's node-local RPCs (`author_*` keys,
    `offchain_localStorage*`, `system_*ReservedPeer`, `system_*LogFilter`)
    disabled in every Substrate spec, so 21 Substrate specs offer up to 12
    fewer methods. None of them had a Try-it default.
  - #239 (MAG-5971) adds `starknet_getBlockWithReceipts`,
    `starknet_getCompiledCasm`, `starknet_getMessagesStatus` and
    `starknet_getStorageProof` to STRK.
  - #238 (MAG-5972) declares each of Tron's GET reads as POST too.
- **Try it keeps Tron's no-argument reads ready to send.** With both verbs
  declared, the catalog emitted each read as a POST with no body and no
  runnable default: TRX's regular tier would have dropped from 17 ready
  commands to 2, and its Solidity tier from 9 to 2. Curated hints send them
  as GET, as before. `getpaginatedassetissuelist` and
  `getpaginatednowwitnesslist` carry `?offset=0&limit=10`: without them the
  node answers a `NumberFormatException`, so the bare paths, ready until now,
  never ran.

  293 chains, 251 with an explorer, 205 primaries linking a height.

## [0.97.0]

### Added

- **Try it: a Solidity request type** (MAG-5970). TRON's spec puts its
  confirmed-state api, `/walletsolidity/*` (34 methods), in a `solidity`
  add-on collection, inherited by TRXT and TRXN. The drawer offers them as a
  **Solidity** request type on a TRX REST endpoint whose upstreams declare
  `addons: ["solidity"]`, and nowhere else: a router without one answers
  every `/walletsolidity/*` call "No Providers For Addon". The tier opens on
  `POST /walletsolidity/getnowblock`, the latest confirmed block.
- **Blockbook and solidity chips** (MAG-5970). The Upstreams lists tag a url
  that declares the `blockbook` or `solidity` add-on, as they tag archive,
  debug and trace. Those lists dropped both add-ons; only the endpoint's
  detail sheet named them.

## [0.96.2]

### Changed

- **pnpm 12.23.0 → 12.26.0** (#480): the Dockerfiles' pnpm image and
  `packageManager`. The lockfile's first document records 12.26.0's binaries;
  no other package in the lockfile changes.
- **postgres.js 3.4.9 → 4.1.1** (#466): the driver under `packages/db`. Every
  timestamp column is `timestamptz`, so v4's server-typed parameters read and
  write the same values.
- **The compose files' Postgres is 19.0** (#470). The image keeps its data
  under `/var/lib/postgresql/19/docker`, so a local stack that ran 18 starts
  on an empty database; 18's data stays in the volume under `18/docker`.
- **Dependency updates:** `vitest` 5.1.2 (#471), `@fastify/cors` 11.4.3
  (#467), `@modelcontextprotocol/client` 2.4.0 (#465) and `typescript-eslint`
  8.74.0 (#468).

## [0.96.1]

### Fixed

- **The lockfile takes ws 8.23.1 and glob 14.0.7 (MAG-5968).** ws 8.21.0,
  through wrangler's miniflare under the auth proxy's dev dependencies, has a
  high advisory (GHSA-37g9-w4hg-h9qr, fixed in 8.23.0). glob 14.0.3, through
  `@fastify/static` under `@fastify/swagger-ui` in the api, has a medium one
  (GHSA-qxr8-q827-836c, fixed in 14.0.6). `pnpm-workspace.yaml`'s overrides
  force both to the newest release of their line; nothing else in the
  lockfile moves.

## [0.96.0]

### Added

- **The top bar shows the client's logo.** A deployment's logo replaces
  "Smart Router" at the start of the top bar, one file per theme, with a square
  icon on a narrow bar. A theme without a logo shows the client's name, and
  with neither the bar reads "Smart Router" as before. The web reads the name
  from `CUSTOMER_NAME` and the files from the folder `BRANDING_DIR` names
  (`/app/branding`), on each page load; nothing client-specific is in the
  image. A deployment that sets neither looks the same as before. See
  [`docs/BRANDING.md`](docs/BRANDING.md).

## [0.95.4]

### Changed

- **A chain's traffic now adds up to the whole deployment's.** With a chain
  picked, the Metrics Overview shows the same Traffic line as with every chain
  in view: client requests per second, filtered to that chain. Before, the
  chain view showed requests per second per provider, which counts every try:
  a router that sends one request to three providers showed three times the
  traffic. That card is now **Provider share**, each provider's part of the
  tries, as percentages only.
- **Downtime avoided says what it saved you from.** Its tooltip says the time
  the router kept you up by moving requests to your other providers, the time
  you would have been down with that one provider alone. The line under it,
  when a provider failed and clients got errors, reads "… not covered: clients
  got errors" instead of "… with failed requests".
- The six Overview cards sit in one row where they fit (three, then two, on
  narrower screens), and the Availability rows name providers in the page's
  font rather than the code font.

## [0.95.3]

### Fixed

- **Providers show their own logos again (MAG-4269).** The Upstreams page asked
  Clearbit's free logo service for each provider's logo. That service shut down
  on 1 Dec 2025, so every provider has worn the generic server icon since. Ten
  providers now have a logo vendored in `apps/web/public/providers/` and served
  by the dashboard itself: Alchemy, Ankr, Blockdaemon, Chainstack, dRPC,
  GetBlock, Infura, NodeReal, QuickNode and Tatum. Each is drawn in the chain
  icons' house style from the provider's own brand asset, and that folder's
  README records the source, colour and trademark status of each.
  QuickNode's brand rules forbid its mark inside a rounded container, so its
  icon is its own app icon's square tile rather than a circle. No logo service
  is asked at runtime. BlockPI, and any provider without a file, keep the server
  icon.

## [0.95.2]

### Fixed

- Authenticator enrolments show `Magma - <CUSTOMER_NAME>`, for example
  `Magma - Ledger`. An explicit `TOTP_ISSUER` overrides the label. Existing
  authenticator entries keep their saved names and continue working (MAG-5946).

## [0.95.1]

### Fixed

- **The chain catalogs match lava-specs `main` again (MAG-5962).** Two
  lava-specs changes, each in its own spec file:
  - #231 (MAG-5900) adds `tempo_simulateV1`, `consensus_getFinalization`,
    `consensus_getLatest` and `eth_config` to Tempo's (TEMPO) method list.
  - #235 adds `eth_hashrate`, `eth_mining` and the REST
    `/wallet/gettransactionreceiptbyid` to Tron's (TRX).

  None of the new methods has a Try-it default, and every list they join
  already has one. No chain arrives or leaves, and no explorer or icon
  changes.

  298 chains, 254 with an explorer, 207 primaries linking a height.

## [0.95.0]

### Added

- **The router's cross-validation records, readable over the api**
  (MAG-2788). A router with smart-router #712 writes one record for every
  cross-validated request, agreed or failed. `GET
  /api/audit/cross-validation/records` reads them back from the router's logs,
  exactly as written. You can filter by time range, provider, how a provider
  took part (`provider_outcome=disagreed` is every check it dissented on),
  chain, method, status, failure reason and request ID. Pages run oldest
  first and resume exactly from a cursor. A failed read is a 503, never an
  empty page. An audit token reads it, and so does every signed-in role. A
  REST `method` matches with or without its leading slash: a router with
  smart-router #736 writes it without one, so the fleet's log agent no longer
  masks it. See
  [`docs/CROSS-VALIDATION-RECORDS.md`](./docs/CROSS-VALIDATION-RECORDS.md).
- **An audit token can expire.** `POST /api/audit/tokens` takes an optional
  `expiresAt`. From that moment the token answers 401, the same as a revoked
  one. The listing shows the expiry. Tokens minted before this have none and
  keep working until they are revoked. Migration `0017_audit_token_expiry`
  adds the column.

### Changed

- **An audit token now reads the cross-validation records as well as the
  audit log.** The token can still reach only `GET` under `/api/audit/`, and
  the records route sits under that prefix. A token already handed to a
  security team can read the records from this release on.

## [0.94.0]

### Added

- **`SEED_ADMIN_INVITES` emails admin invitations to Magma staff while a
  managed deployment is unclaimed (MAG-5950).** The variable lists addresses,
  comma- or space-separated. Once the database is up, and on each boot while
  the deployment has no active account, every listed address without a live
  invitation is emailed an invitation at the admin role. The account it creates
  is a Magma account (`invitations.magma_account`, migration `0016`, which also
  lets `invitations.created_by` be null: the seed has no admin behind it). It
  runs only with `DEPLOYMENT_MODE=managed`, a mail transport and
  `PUBLIC_WEB_ORIGIN`, and does nothing once anybody is active. The email goes
  out before the row is written, under the first-run setup lock, so a refused
  send records nothing and the next boot retries, and several backends send
  one invitation per address. Each is recorded as `member.invited` with the
  system actor "Dashboard setup". The invitation email without an inviter
  reads "You're invited to the Smart Router dashboard for {customer}".
  docs/AUTH.md → Admin invitations at boot.

## [0.93.8]

### Fixed

- **The api ships cross-spawn 7.1.2 and minimatch 11.0.10 (MAG-5957).**
  cross-spawn 7.0.6, through `@modelcontextprotocol/client`, has a critical
  advisory (GHSA-ghv9-86vm-4v8m, fixed in 7.1.0). minimatch 11.0.4, through
  glob under `@fastify/swagger-ui`, has a high one (GHSA-cf2h-pxjq-68xw) and
  two medium ones on every release up to 11.0.7. `pnpm-workspace.yaml`'s
  overrides force both to the newest release of their line; nothing else in
  the lockfile moves. The node half of the backend image scan is clean.

## [0.93.7]

### Fixed

- **Both images ship busybox 1.37.0-r32 and OpenSSL 3.5.10 (MAG-5955).**
  The runtime root is `alpine:3.24.4`, still the newest 3.24 image, which
  carries busybox 1.37.0-r31 (CVE-2026-140044, in `busybox`,
  `busybox-binsh` and `ssl_client`) and OpenSSL 3.5.9-r0 (CVE-2026-107494
  and CVE-2026-124709, in `libcrypto3` and `libssl3`). The runtime stage now
  installs the fixed releases from the v3.24 repository beside the packages
  it already pins, in both Dockerfiles. The OS half of the image scan is
  clean on both images.

## [0.93.6]

### Fixed

- **The chain catalogs match lava-specs `main` again (MAG-5954).** Three
  lava-specs changes, each in its own spec file:
  - #225 (MAG-3808) disables geth's node-operator methods in Ethereum
    Classic's base collection: ETC's method list loses 36 `admin_*`,
    `miner_*` and `personal_*` methods.
  - #226 (MAG-3808) disables Zcash's block-generation methods: ZCASH's method
    list loses `generate` and `setgenerate`.
  - #230 (MAG-5081) identifies Concordium's REST endpoints: the chain map
    lists `rest` beside `grpc` for Concordium Testnet (CONCORDIUMT).

  None of the removed methods had a Try-it default, and no hint names one. No
  chain arrives or leaves, and no explorer or icon changes.

  298 chains, 254 with an explorer, 207 primaries linking a height.

## [0.93.5]

### Fixed

- **The chain catalogs match lava-specs `main` again (MAG-5889).** lava-specs
  #203 (MAG-5070) gave Koii (KOII) its own `jsonrpc` collection, with a
  chain-id check that accepts any genesis hash. The chain map lists `jsonrpc`
  as KOII's interface. No other chain, method list, explorer or Try-it
  default changes.

  298 chains, 254 with an explorer, 207 primaries linking a height.

## [0.93.4]

### Fixed

- **The error code, category and retryability pivots count only the
  clients' own attempts (MAG-5598).** smart-router is adding a `source` label
  to `smartrouter_errors_total`. Besides `client`, its values are `probe`,
  `boot`, `reverify` and `poll` (the router's own checks) and
  `subscription` (errors on WebSocket subscriptions). The Errors tab's three
  pivots now read `source=~"client|"`, which also matches a router that
  doesn't emit the label yet.

## [0.93.3]

### Changed

- **Ten error codes say what they mean for the router's session with a
  provider (MAG-5784).** The opened row of a request on the Errors and
  Transactions tabs gives each provider-session code its own meaning, taken
  from the router's registry: a used-up compute-unit allowance, a session that
  didn't exist, an expired epoch, a blocklisted or unregistered router, a
  request count or session state the two sides disagree on, a failed session
  check, or a session result the router could not record. The
  api's OpenAPI description of an upstream's `spec` reads "spec index". Code
  comments, notes and test fixtures use neutral provider names and
  `example.com` hosts.

## [0.93.2]

### Fixed

- **Ask reads which provider served a block from the request's own log line
  (MAG-5770).** Since 0.93.1, asked which provider answered a request for one
  block, Ask read providers' block heights at the window's end instead. The
  prompt keeps `measure=blocks` to where providers stand against the head and
  sends a served request to its `relay_end` line.

## [0.93.1]

### Fixed

- **Ask answers "is a provider behind on blocks" from the router's own block
  heights (MAG-5767).** Asked whether any provider was behind, Ask read only
  the vendors' status pages and said none was, while on a PROD tenant one
  COSMOSHUB provider stood 24 blocks (about 2.4 minutes) behind on
  tendermintrpc. `router_request_summary` takes `measure=blocks`: each
  provider's latest block against the best of its router's providers on the
  same chain and interface, in blocks and seconds, whether its block stopped
  moving, and the node urls the router took out for a stalled head. The prompt
  sends lag, stuck and out-of-sync questions there, and provider status is
  cited beside it as the vendor's own claim. The 30-second mark Ask counts is
  the Upstreams page's warning, one shared constant.

## [0.93.0]

### Added

- **Ask tells the customer's own traffic from Magma's serving probe
  (MAG-5748).** The recorded request and failure counts per chain include the
  hub's serving probe, about one request a minute per chain and interface, so
  a quiet customer was told of requests they never sent. On one PROD tenant a
  testnet chain's 576 requests in a day were all the probe's. Ask's request
  summaries and the counts it reads before the first turn now give each
  chain's probe requests and failures beside the customer's own, and Ask
  reports the customer's own as their traffic. The probe's share is read from
  the recorded per-customer series and spends none of a run's reads.

## [0.92.0]

### Changed

- **The dashboard speaks the router's `Router-*` header names (MAG-2972).**
  The Try-me drawer and `POST /api/routers/relay` pin a relay with
  `router-select-provider` and skip the router's cache with
  `router-force-cache-refresh`, and read who served it, the retries and the
  cross-validation outcome from `Router-Provider-Address`, `Router-Retries`
  and `router-cross-validation-status` / `-agreeing-providers` /
  `-disagreeing-providers`. The copied curl, grpcurl, Python, Go and
  JavaScript snippets send `router-select-provider`, and the Docker Compose
  router exposes `Router-Provider-Address`, `Router-Retries` and the two
  cross-validation lists to the browser. The api's request and response
  shapes are unchanged. **Upgrading:** this release needs router v1.7.0 or
  later and, where the chart's gateway fronts the router, the chart release
  that carries Magma-Devs/smart-router-helm-chart#182, whose CORS list allows
  the `router-*` names. Move the router image, the chart and the dashboard in
  one change. A router before v1.7.0 ignores the pin and the cache skip and
  answers without Served by, retries or cross-validation, and a gateway that
  does not allow the `router-*` names fails the preflight of a pinned or
  cache-skipping send from the browser (`ROUTER_RELAY_ENABLED=false`).

## [0.91.5]

### Fixed

- **Ask publishes an answer the model calls conversation after reading
  (MAG-5743).** When the model read customer data, wrote its answer and
  closed it as a conversation reply, the answer failed
  (`conversation_with_sources`). Such an answer is now a data answer, with
  the reads it rests on as its sources. A conversation reply in a run with no
  successful read of its own is checked as before.

## [0.91.4]

### Fixed

- **Ask keeps an answer closed twice (MAG-5741).** The model sometimes closes
  its answer with two `present_answer` calls in one step, one citing its
  evidence and one not, and the whole answer failed. Closing calls that agree
  on the kind of answer are now one close, citing every evidence id any of
  them names; calls that name different kinds still fail
  (`closing_calls_disagree`).

## [0.91.3]

### Fixed

- **Ask's metrics, log and status reads take ISO times (MAG-5740).** These
  reads took times only in Unix seconds, so for a named past window the model
  converted the dates by hand, sometimes into the wrong year, and said so in
  its answer. Each read now takes `from`/`to` (and `at` for one instant) in
  ISO 8601, which the server converts, as Ask's request summary and request
  sample already did. Unix seconds still work; a time given both ways is
  refused, and a window read that names no time reads the chat's window.

## [0.91.2]

### Fixed

- **Ask no longer publishes its working as the answer (MAG-5734).** After a
  read, the model could end a step on text such as "the window was 24 hours,
  not one. Let me get the last hour" without reading or closing the answer,
  and that text became the answer. Such a step now asks once more, and the
  next step must read or close: a lone closing call publishes the text as
  written, a read carries on. The draft the reader saw is withdrawn while it
  asks. A reply before any read of the run's own, and text on the run's last
  step, are taken as before.

## [0.91.1]

### Fixed

- **Ask reads more than once on a deployment with many chains (MAG-5735).** On
  a deployment with 43 chains, the instructions, the tool definitions and the
  counts read before the first turn filled the 64,000-byte request limit nearly
  to the room kept for two more results, so after one read of its own Ask had
  to answer. The request limit is 128,000 bytes, and the same run now makes four
  reads before it answers. Earlier turns of the chat sent with a question stay
  at 16,000 bytes. A test holds the instructions and tool definitions to a
  40,000-byte budget and names it when they grow past it.

## [0.91.0]

### Changed

- **Ask tells the model why a read came back short or unanswered (MAG-5719).**
  A read the MCP server narrowed (the newest part of a window too large for
  one read) reaches the model with the window it covers, what ran in its
  place and the server's own guidance on reading the rest; its source reads
  Partial, with the times of the window read. A read the server did not
  answer reaches the model with the server's code and guidance, not as
  "Source unavailable", so the model can change the read and try again.
  Parameters the server refuses as a tool error no longer end the run. Works
  with an MCP server that sends none of this: its reads are handled as before,
  with the code of a failed one.

## [0.90.0]

### Added

- **Traffic over time on the Metrics Overview tab (MAG-5644).** A Traffic card
  above the Routers table: requests per second for all chains together, as one
  line, with the window's average and peak. One line on purpose: a deployment
  can serve 50 chains, and the Routers table already splits it by router. It
  counts the requests the Requests served card counts (a retried request counts
  once), from the existing `GET /api/metrics/rps`, one read. Shown with all
  chains in view; a picked chain keeps its Traffic by provider card.

## [0.89.0]

### Fixed

- Ask's provider-status read no longer reaches the model as a cut-off preview
  on a tenant with many chains. It is summarized first: chains with every
  provider operational by name, every other chain with only its
  non-operational providers and a count of the rest, and the events newest
  first with long text shortened. The source reads Partial only when old
  events had to be left out, not on every status answer.

## [0.88.0]

### Added

- Ask answers which provider returned errors: `router_request_summary` with
  `measure=providers` reads, per chain and provider, relays, failed relays and
  node-error replies. Which provider answered one request reads from its
  `relay_end` line's `served_by` and `attempts`, and one block's requests from
  its `requested_block`.
- Ask reads a window the question names by date and time, at any time the
  stores hold (logs 45 days, metrics 90 days): the tools take `from`/`to` in
  ISO 8601 and the server converts them, a time without a zone as UTC.
- A window too long for what it reads gets an error the model reads again
  from, instead of ending the answer.
- Counts cover up to 30 days in one read. Log reads and per-customer counts
  stay at 24 hours.

### Changed

- The model gets every summary as rows and totals the server added up, never
  the samples. Transactions arrive as accepted, rejected, failed (never sent),
  failed on chain and unknown per chain, and the answer copies the figures. A
  table holds its 40 largest rows and totals every row.
- The answer text holds the answer only, with no working shown.

## [0.87.1]

### Changed

- **pnpm 12.21.0 → 12.23.0** (#451): the Dockerfiles' pnpm image and
  `packageManager`. The lockfile's first document records 12.23.0's binaries,
  which add linux-loong64; no other package in the lockfile changes.
- **Dependency updates:** `@fastify/jwt` 10.2.8 (#421), `@fastify/swagger`
  9.9.5 (#427), `@aws-sdk/client-sesv2` 3.1173.0 (#422), `vite` 8.3.8 (#423),
  `wrangler` 4.165.0 (#425), the compose files' `grafana/loki` 3.7.10 (#426)
  and the `pnpm/setup` action 3.2.0 (#420).

## [0.87.0]

### Added

- Ask answers questions about the reader's own customers: the `customer-id`
  header their callers send. `router_request_summary` with `measure=customers`
  reads requests and failures per customer and requests per customer and
  method from `smartrouter_customer_requests_total` and
  `smartrouter_customer_requests_failed_total`, narrowed by chain, one customer
  or method prefixes (`debug_`, `trace_` for debug requests). The hub's
  serving probe is left out; `DefaultDappID` reads as requests that named no
  customer and `other` as requests past a router's 512-customer cap.
- Ask's scope names the customers that sent the router's requests, so a
  question about them is answered, not declined.

## [0.86.0]

### Changed

- The Ask page reads as a log of findings, in the dashboard's own tokens: each
  question is its turn's heading in a left-aligned column, and a hairline opens
  every turn after the first. An answer's sources, copy and time share one row
  under it, and an answered question shows its time once.
- A new chat opens at the top of the column with what Ask answers and four
  suggested questions; a click on one sends it.
- While a question runs, one line under it shows the brand's ember mark, the
  step and Stop, with the reads so far under it. The composer says the answer
  will be there after leaving the page.
- A failed answer states what happened, with Ask again (sends the same question
  at once) and Edit question (puts it in the composer).

## [0.85.0]

### Fixed

- An Ask reply that streamed in stays on screen until the saved answer
  replaces it in the same render, so the reply never blanks when a run ends.
  The page keeps the run it last showed as active and the last draft text it
  read, since the server clears the draft at the end, and polls the transcript
  until it holds that run as done.

## [0.84.0]

### Removed

- The top bar's "Find a request" search box and the Metrics page's "Find a
  request" tab. The Metrics page has four tabs: Overview, Upstreams, Errors and
  Transactions. The Errors and Transactions tabs keep their own request look-up
  box and their `?request=<id>` links; a link with `tab=request` opens the
  Overview.
- The `search` usage event and the `request` value of a usage event's `tab`.

## [0.83.0]

### Fixed

- Ask declines a question outside its scope in one sentence, in the question's
  language, with one example of a question it answers, and does not answer it.
  Its scope is the customer's router (chains, providers, requests, errors,
  transactions, status), the RPC, blockchain, monitoring and dashboard concepts
  behind it, greetings, thanks and the current date and time.
- No Ask answer mentions tools, reads or tool calls. The counts the server reads
  before every question say they are the server's read, which a reply that does
  not need them ignores.
- The engineering evaluation has six off-topic scenarios (106 in all), checks
  what each answer says as well as whether the run read, and repeats scenarios
  with `ASK_EVALUATION_REPEAT`.

## [0.82.0]

### Added

- Every failed Ask run logs one line, `Ask run failed`, with its run id and
  code; an answer the server refused names the check that refused it
  (`reason`, a fixed list in docs/ASK-YOUR-DATA.md), and any other failure
  names the class and code of what was thrown. No answer text, tool input or
  evidence id is logged. A failed run was not logged before.

## [0.81.0]

### Changed

- Ask streams its answer as the model writes it, word by word, and renders it
  as Markdown in a chat layout. The model writes the answer as reply text and
  closes it with `present_answer`, which now carries only `kind` and
  `evidenceIds`; tool choice is `auto`. Each text delta updates the draft, which
  the page reads from `GET /api/ask/runs/:id/draft` every 500 ms from the moment
  the run is queued and reveals a few characters a frame, with a caret;
  half-written Markdown is held back or closed. When the run ends the transcript
  reloads at once and the saved answer replaces the draft.
- Answers render as chat prose: paragraphs, lists, tables and bold figures, with
  no HTML, links or images; sources sit in one pill under the answer, and copy
  and the time stay quiet until the answer is hovered. Copy gives the Markdown.
- The answer's Markdown is kept in `answer_markdown` on `ask_runs` and
  `ask_messages` (migration `0015_ask_markdown`). The stored answer keeps its
  summary-and-sections shape, derived from the Markdown as plain text, so every
  earlier API and web version still reads and shows it.

## [0.80.0]

### Added

- Ask shows the answer's summary while the model writes the rest. Each model
  step calls Bedrock's ConverseStream; as soon as the `present_answer` summary
  has arrived (Claude sends a tool-input field whole, so it is expected in one
  piece) it shows under the run's reads as a draft, plain text, whole words
  only, credential-redacted. The validated answer replaces it; a run that fails
  or stops drops it. The draft lives in `ask_runs.draft` (migration
  `0014_ask_draft`), written at most every 500 ms under the run's lease and
  cleared by every terminal write, and reaches the page through
  `GET /api/ask/runs/active`. The Bedrock key's policy needs
  `bedrock:InvokeModelWithResponseStream`. Usage accounting is unchanged: a
  stream cut before its usage event leaves the step uncertain until
  reconciliation, as a failed buffered call does.

## [0.79.0]

### Added

- Ask reads the recorded counts before its first model turn: per chain, the
  requests and router failures of the last hour and the last 24 hours, and
  whether the recording ran, in one range read. A count question for those
  windows is answered in one model turn instead of reading turn by turn. A
  tenant with no requests while the recording ran reads as "no requests reached
  the routers, so nothing failed", not as a coverage gap. The read follows the
  same policy, redaction, evidence and audit as every read, does not count
  against the model's read limit, and a failed read leaves the run to its own
  reads. The MCP connection opens before the first turn, a conversation
  reply included; its answer carries no source.
- Each source under an answer says what it read, in the progress list's words
  ("Metrics · Failure counts", "Logs · Request log lines"), so two reads of one
  source tell apart. The API names each source from the operation and query its
  audited tool event recorded when it serves a run or a chat: no stored answer
  carries a label, so an earlier version still reads every answer, and earlier
  answers get labels too while their tool events are kept.

## [0.78.0]

### Changed

- Every database query is a named prepared statement. Drizzle sends queries
  through postgres-js's `sql.unsafe`, which leaves them unprepared, and an
  unprepared query with parameters costs two round trips and holds back the
  queries sent after it on its connection. A prepared one costs two on its first
  use on a connection and one after that. This applies to every API route, not
  only Ask. Named statements need a direct database connection; the fleet APIs
  reach RDS through a cloudflared tunnel with no transaction pooler.
- Ask starts a question at once: the replica that saves it wakes its worker,
  which claims before its maintenance sweep, in one statement. A run past its
  deadline is not claimed; recovery fails it with `ASK_TIMEOUT`, as before.
- Ask's database work on a run's path takes about a quarter of the round trips.
  Statements in one transaction that do not wait on each other's results go out
  together, each still its own statement after the lock before it; a tool event
  is one statement; the lease check renews and reads the status in one
  transaction; the worker's first lease check and its history read run side by
  side; the success write's own fencing replaces the lease check before it; the
  dispatch check right after a reservation reuses the reservation's check for up
  to a second, and `dispatched` verifies the lease, status and session again
  before a paid request. Measured through a proxy adding 50 ms a round trip,
  warm: a model turn's lease check, reservation, dispatch and settlement take
  14 round trips instead of 55, a read's lease check and audit row 2 instead of
  9, submission 8 instead of 29.
- Each API replica keeps its Ask MCP client and discovery for five minutes,
  keyed by MCP URL, credential and customer. A failed call or a refused identity
  retires it, and it closes at shutdown. A source added to or removed from the
  credential's grant reaches Ask within five minutes; the MCP server refuses a
  removed source's reads at once. Every read still verifies the credential's
  identity, sent alongside the read; the read's result is used only once that
  check passes.

## [0.77.0]

### Changed

- Ask caches its prompt across model steps. Each Converse request to a Claude
  model carries three cache points: after the tool definitions, after the
  instructions every run shares, and after the newest message. The run's own
  context moves to a system block after the shared instructions, so their prefix
  stays the same across steps and runs. A step reads the earlier steps from the
  cache instead of reprocessing them, and the cached part of its input costs the
  `cacheRead` rate. A cache write reported without a TTL breakdown is priced at
  the five-minute TTL the request asked for, so it settles instead of holding
  its reservation as uncertain.

## [0.76.0]

### Changed

- Ask reserves each model step's cost without a network call. The input bound is
  the UTF-8 byte length of the serialized request plus 2,048 tokens for the
  provider's tool-use prompt and message framing, priced at the highest
  input-side rate; a token covers at least one byte, so the bound holds. The
  remote token count it replaces was part of the about 2.5 s admission before
  every step. Settlement still charges the usage Bedrock reports.
  `ASK_DATA_TOKEN_COUNTER` and `ASK_DATA_TOKEN_COUNTER_MODEL` stay required: the
  readiness preflight uses them.

## [0.75.0]

### Added

- A pending Ask answer shows its step instead of `Processing…`: `Starting…`,
  `Choosing what to read…`, `Reading data…`, `Reviewing what it read…` or
  `Working…`, and under it the reads it has finished (newest five), each named
  by the server from the operation and the series or streams it selected
  (`Failure counts`, `Request log lines`, `Metric <name>`), with a cross for a
  source that was unavailable. `GET /api/ask/runs/active` returns the step and
  reads as `progress` while the run is running. They come from the model turns
  and reads the run already records: the run writes nothing extra, and each
  poll reads two indexed lookups. A web without this ignores the field; this
  web shows `Processing…` for an API that sends none.

## [0.74.9]

### Fixed

- `ASK_MAINTENANCE_FAILED`, `ASK_START_FAILED` and `ASK_LEASE_CHECK_FAILED` log
  lines name their cause: `errorClass`, `causeClass` and `errorCode` (for example
  `ECONNREFUSED` or a Postgres SQLSTATE). They never carry the error's message,
  which can hold the query and the connection string. A retention failure keeps
  the database error it wraps, so its maintenance line names that code too.

## [0.74.8]

### Fixed

- The API stops on SIGTERM and SIGINT. It ran as PID 1 with no handler, so the
  signal did nothing and the pod was killed at the end of its grace period,
  logging database refusals once its tunnel sidecar had gone. Now the listener
  closes at once, so readiness fails, the Ask worker claims no more runs,
  in-flight requests finish, running answers get the drain window
  (`SHUTDOWN_TIMEOUT_MS`, 20 s, less 8 s) and are then interrupted, the
  database pool ends, and the process exits 0. A second signal or the full
  timeout exits 1.
- A stopping replica leaves the Ask questions it has not claimed queued for
  another replica; only a confirmed disable interrupts them.

## [0.74.7]

### Changed

- The Transactions and Errors lists, the Failed requests card's line count and
  the Transactions chart's log counts read a router's `relay_end` lines from
  their own `relay_end="1"` stream where the log agent labels them through the
  whole read. On a busy fleet tenant that is about a third of the router's log
  bytes. A deployment without the label, and a read that reaches back past it,
  read as before.

## [0.74.6]

### Changed

- Ask counts with the recorded series first. It reads the router's warn and
  error log lines by chain, level and message from
  `smartrouter_warn_error_lines:count1m` (`measure=errors`), so "what errors
  did a chain have today" no longer scans a day of raw logs. A recorded count
  with nothing for the window comes back with the same count over the raw log
  lines, which Ask runs once when the question needs it and says it did.

## [0.74.5]

### Fixed

- An Ask answer whose only gap is the router's ~2-minute recording lag no
  longer shows "Partial" or the "missing or cut short" line. Its sources carry
  a muted "Last 2 min pending" tag, and the answer still states the gap. Cut
  short, partial and unavailable sources keep the warning.
- A source window that crosses midnight shows its day on both ends, so a
  24-hour window no longer reads "Nov 21, 16:00 to 16:00".

## [0.74.4]

### Fixed

- A completed Ask run logs no lease error. The worker stops renewing the lease,
  and lets the check in flight finish, before it saves the answer or the
  failure, so a run never reads its own completion as a lost lease.
- A lease lost while the answer is saved logs `ASK_LEASE_LOST`; the answer is
  not published and recovery interrupts the run.

## [0.74.3]

### Fixed

- Sending a chat question shows it and clears the composer immediately. The
  question stays visible through chat creation, acceptance and transcript
  loading; Sending changes to Processing when the server accepts it.
- Failed delivery restores the question for editing or retry. A lost acceptance
  response keeps the same idempotency key, and a failed transcript refresh
  never restores an already accepted question as a new submission.

## [0.74.2]

### Fixed

- Long personal histories no longer consume the room reserved for current data
  reads. Before counting and generation, only verified older history may be
  reclaimed; the current question, this run's tools and authorization stay
  protected. The existing request limit and full stored history remain intact.

## [0.74.1]

### Fixed

- Managed chat handles ordinary conversation, explanations and follow-ups with
  one accounted model call and no customer-data discovery. A bounded AI SDK
  tool agent opens the verified read-only connection only when needed.
- Request/transaction summaries use the dashboard's recorded metric families;
  recent request samples, effective query windows and missing capabilities stay
  explicit. Structured replies are validated before display, while long prose
  is formatted without discarding words or making another paid request.
- Replica startup pauses claims instead of interrupting admitted questions.
  Queue and execution share a deadline; Stop also cancels free token counting.
  Phase timing omits prompts, answers and credentials. Existing v1 history stays
  readable on rollback.
- Chat reconnects to saved state without resubmission, restores composer focus
  after an answer, and labels sources for the reader instead of showing IDs.

## [0.74.0]

### Changed

- **Ask your data is one page in the left menu (MAG-5423).** The top-bar
  button, the ⌘/Ctrl K shortcut, the side panel and the minimized pill are
  gone. The menu entry leads back to the chat with a question still running, or
  to the chat last open, and shows a spinner while a question runs. History and
  New chat sit above the conversation; the page keeps the dashboard's menu and
  top bar. New icon: a speech bubble holding a bar chart.
- **A cleaner chat.** The summary leads each answer and the body is quieter. The
  empty chat says where answers come from and offers three concrete questions.
  The composer has an orange send button and one line under it: private to you,
  answers can be incomplete. The scope line (chain, page, time window) is gone.
  A source reads as Logs or Metrics, with a tag only when its data was missing
  or cut short. Times use the dashboard's own format.
- **Turning Ask off is on the Team page**, for admins: on or off for everyone,
  behind the same confirmation.
- **A new chat's questions default to the last 24 hours**, and a follow-up's
  time ends now instead of when its chat started.
- **Answers are written for the operator:** plain sentences, the covered time
  said once, no source IDs, label names or queries in the prose.
- **Ask knows where transactions and failed requests are:** the router's
  `relay_end` events and the recorded per-minute counts, read as the
  Transactions tab reads them. It no longer searches logs for the word
  "transaction".

### Removed

- The `ask_open` usage event: opening Ask is a view of its page.

## [0.73.1]

### Fixed

- **Simple clock questions avoid remote work (MAG-5419).** Standalone date/time
  questions in English or Hebrew use the server's UTC clock without MCP reads
  or paid model calls. Normal admission, active-session ownership, run leases
  and persisted personal history still apply. The chat shows the answer once
  and hides an empty sources disclosure. Operational questions still require
  actual source evidence.

## [0.73.0]

### Added

- **Usage profiles say who and what (MAG-5413).** Each person's Mixpanel
  profile carries a readable `$name` (`<tenant> · <role> · <id prefix>`), the
  account's month (`$created`), whether 2FA is set up (`two_factor`) and how
  the session signed in (`sign_in`). A staff member's profile (an address at
  `USAGE_STAFF_DOMAINS`) is named by their address and carries `$email`; a
  customer's address is never sent.
- **Ask sends usage events:** `ask_open` (button, pill or shortcut; panel or
  full), `ask_question` (view, page, new chat, chain picked) and
  `ask_answer` (result, error code, seconds, sections, evidence). Never the
  question or the answer. `/ask` is its own `page` in usage events.
- **An admin turns a usage id back into a member** at `/team?usage=<id>`,
  backed by the admin-only `GET /api/usage/viewers/:id`.

## [0.72.0]

### Added

- **Managed Ask your data** (MAG-4750): personal chat about a customer's own
  metrics and logs, with a dashboard panel, minimized chat, full view and mobile
  dialog. Chats support history, search, follow-ups, copying answers and stopping
  a running question.
  The conversation uses user message bubbles, readable text answers, compact
  supporting figures and an expanding composer, with one history rail in full view.
- Answers include authorized sources and time windows, with explicit caveats for
  missing capabilities, empty results and partial coverage. Customer source access
  and personal chat ownership are enforced by the API.
- A shared customer monthly budget, durable question processing, restricted
  internal records/export and configurable content retention up to 90 days support
  the managed pilot. Ask remains off until its scoped credentials, managed accounts
  and controlled pilot rollout checks are complete.
- An admin turns Ask off for everyone, and back on, from the chat. Turning it off
  stops queued and running questions on every replica within seconds, with no
  rollout, and the audit log records who did it.

## [0.71.0]

### Changed

- **Usage data runs on Mixpanel's browser SDK: page views, clicks, session
  replays, heatmaps and a profile per signed-in person (MAG-5402).** After
  the signed-in person accepts, the dashboard loads the SDK as its own
  chunk and sends to Mixpanel's EU host itself, which derives a city and
  country from the browser's IP address: autocapture (page views,
  client-side navigation included, clicks, dead and rage clicks, inputs
  changed but never their content, scrolls, submits), a replay of every
  session with all text and inputs masked and images, video, audio and the
  console left out, heatmaps, and the dashboard's own events autocapture
  can't see (look-ups, chain and time range picks, rows and panels opened,
  filters, how long a view takes to have its data). Every URL and clicked
  element is redacted in the browser first: the dashboard's own addresses
  keep their route and only values from fixed sets (`request=:id`,
  `/invite/:id`), another site's keeps its origin, an element keeps no
  text, title, label or id of its own (in `$elements`, `$target` and
  `$el_id`), and no campaign tag or ad click id is sent. Replay uploads are
  scrubbed the same way, attributes included (any attribute holding an
  http(s) address), and one that can't be is not sent. The 2FA enrolment is
  never recorded: the recording stops while it is on screen, and its QR is
  blocked. The viewer is an opaque id (a hash of the tenant and the
  account), with `tenant`, `staff` and `role`, never the address. The
  banner and the Account page say what Mixpanel records; nothing of
  Mixpanel's is loaded, stored or sent before **Accept**, and **Decline**,
  the X or **Turn off** stops it and removes what it kept in the browser.
  The answer belongs to the account in that browser: another account on
  the same browser is asked for its own, an answer given to 0.70.0's banner
  is not read, and signing out resets the SDK, so two accounts never share
  a device id. A browser that sends Do Not Track sends nothing, and the
  Account page says so. The api no longer forwards
  events: `POST /api/usage` is gone, and `GET /api/usage/config` hands a
  signed-in browser the project token and its viewer id while usage data
  is on. The environment variables and the chart's settings are unchanged,
  and Docker Compose passes the five usage variables to the api.
  `docs/USAGE-DATA.md` says what is recorded, redacted and never sent.

## [0.70.0]

### Added

- **Usage data, to learn how clients use the dashboard (MAG-5373).** The
  dashboard records what a visit opens, searches and clicks - pages, tabs,
  chain and time range picks, look-ups and what they found, rows and panels
  opened, filters, links out, reads that failed or were slow, how long each
  page takes to have all its data, help notes held open and repeated clicks -
  and the api
  forwards it to Mixpanel's EU project, every event tagged with the tenant so
  each client's use reads apart. Never a name, email, IP, request ID, hash,
  filter value or anything typed: the api keeps only the fields a closed
  catalog lists. Only with accounts on, and only after the person at the
  browser accepts it: a consent banner says that essential cookies keep the
  sign-in and asks before any usage data goes to Mixpanel, a third party,
  with **Decline** beside **Accept** and links to Magma's Privacy Policy and
  Terms & Conditions; its X is a "no". The Account
  page shows the answer and changes it. Every event says whether the user is our own staff (an address
  at `magmadevs.com`), never who. On by default where we host the dashboard,
  off on a self-hosted install (`USAGE_ANALYTICS`), and nothing is sent
  without `MIXPANEL_TOKEN`. The events and how to read them:
  `docs/USAGE-DATA.md`.

## [0.69.7]

### Changed

- **The api refuses to boot on an `AUTH_SECRET` under 32 characters or still
  a placeholder** (MAG-5368). With `AUTH_MODE=enabled` it already refused an
  unset one; a value shaped like `__NAME__` (a deployment's unfilled
  placeholder) or shorter than 32 characters now stops it the same way, with a
  message naming the variable and how to generate one, never the value. A
  secret from `openssl rand -base64 32` is 44 characters. **Upgrading:** a
  deployment whose `AUTH_SECRET` is shorter than 32 characters stops at boot;
  set a new one on the api and the web together, which signs everyone out
  once.

## [0.69.6]

### Added

- **A provider with no block height by design reads "No block height", not
  "Unknown"** (MAG-5349). A provider whose every url serves only add-on methods
  with no way to read a block height (a service that only accepts
  transactions) is not polled by the router, by design, so its row had no
  block-poll outcome and read a yellow **Unknown** for good. The router now
  says so on `rpc_endpoint_url_block_tracking` (0 = not tracked by design), and
  the provider health roll-up reads it: such a row is the new `untracked`
  health state, shown as a neutral **No block height** chip with the reason on
  hover, and a note (not an alert) on its detail page. Its request metrics keep
  their colors: they are the only health evidence for it. A blocked provider
  and failed polls still read Unhealthy first. It is not counted in the
  topbar's "providers with no health data". One more Prometheus read per
  roll-up (five, was four). A router that predates the series changes nothing:
  the row reads Unknown as before.

## [0.69.5]

### Changed

- **The Overview's six cards say what the router did for reliability.**
  - **Requests answered** replaces "Success rate", which counted attempts at
    providers and rounded to 100.00%. It is answered ÷ (answered + failed)
    over client requests, written with enough decimals that it never reads
    100% while a request failed ("99.9989%"), with what it is a share of under
    it ("of 215.47M requests").
  - **Downtime avoided** is new: how long a provider was failing while its
    chain kept answering - the time a client on that provider alone would
    have been down (`GET /api/metrics/downtime-avoided`). A stretch counts
    only when a provider was in a burst of failed attempts on the chain (the
    Errors tab's bursts) and at least 99.9% of the chain's requests in it got
    an answer; stretches where requests did fail are never counted. Under the
    number, how many incidents on how many chains; with none avoided, how long
    a provider was failing with failed requests ("5 min with failed
    requests"). Exact to a minute up to 3 hours and 5 minutes beyond. Where a deployment records no request outcomes the
    card is titled "Provider trouble time" and says only that.
  - **Saved by retry**, **Failed requests**, **Out-of-date answers blocked**
    (was "Stale responses caught": the router threw the answer away and asked
    another provider, so no client saw it) and **Answered from cache** keep
    their numbers, in plain words.
  - "Requests served" is no longer a card: it is the small print under
    Requests answered.
  - Under each number there is one short fact at most. What a card means is
    in its tooltip.

## [0.69.4]

### Changed

- **A provider's status says why, on the page.** The reason sat in a hover
  tooltip, in words written for us ("no block-poll outcome reported… check the
  router and Prometheus scrape"). Now the Upstreams tab writes it under the
  status word on each row and in a notice on the provider's page, in plain
  words: "No data yet for its jsonrpc endpoint: the router reports nothing
  about it.", "Every block check failed in the last 5 minutes.", "The router
  stopped sending it requests: none of its URLs is answering." An unhealthy
  provider also says since when and for how long ("since 12:24 (2 h 10
  min)"), read from the last day of the router's metrics, and what its failed
  requests said in the last hour, in one line ("Bad gateway on 42 of 48 failed
  attempts in the last hour"), with a link to those requests. On the roster
  the reason and "since" sit on two lines. The notice is the status now,
  whatever window the page is on.
- **An operational provider says when its block is late.** On its status
  card, beside the status: "47 s behind the chain", or that its block stopped
  moving. Failed block checks are not said for a provider that still serves.
- **The top bar speaks only when something needs a look.** The RPS figure and
  "Router operational" are gone. A pill appears when the router or a provider
  is off ("2 providers unhealthy · 3 to check") and opens a list of those
  providers - which, on which chain, why, since when - each a link to its
  page.
- **Each provider's block says how far it is from the chain's latest.** Under
  the block on the Upstreams roster: "latest", or "3 behind · 36 s" - blocks
  behind the highest block any provider of the chain reports, and how long
  that is. Amber from 30 seconds, or when the block stopped moving.
- **No Chain column on a chain's own page.** With a chain picked, the roster
  no longer repeats it on every row.
- "Block polls" is "Block checks" everywhere it is shown.

## [0.69.3]

### Added

- **Providers disagreed, on the Errors tab's timeline.** A third kind of
  line, beside failed attempts and error replies: requests the router
  returned no answer for because the providers' answers didn't match and not
  enough of them agreed (cross-validation). One line per chain and method;
  two methods at once on one chain make it chain-wide, the shape a fork or a
  provider behind on everything takes. Opening a line lists its requests,
  filtered to the cross-validation error. Under the timeline, **Outvoted**
  names the providers whose answer to a cross-validated request was not the
  one the router returned, with how many times in the window: the answer
  differed from the agreed one, it was an error, or the request found no
  agreement. The router's counter does not tell the three apart. An opened
  request that failed this way shows the rule as chips - "2 of 3 must
  agree", "2 answered", "No two agreed" - read from the line the router
  writes with the request's ID (`quorum` on the row, in the list and on a
  look-up by ID), the providers whose answers were
  compared, and the block asked for beside the router's latest, with how far
  apart they were ("41 blocks behind" in orange, "3 blocks ahead" in red). The answers themselves aren't in the router's logs, so which provider
  said what is not shown. The error carries no next step. Such a request is
  titled "Providers disagreed", opened and in the list, not "Router error ·
  Hash consensus error".

### Changed

- The cross-validation error's words: "The providers' answers didn't match,
  so the router returned no answer rather than guess. A provider behind the
  head, or a fork." with a next step: ask each provider for the same block
  directly and compare.

## [0.69.2]

### Added

- **Find a request, from any page.** A search box in the top bar takes a
  request ID (the one in the router's error message or response headers), a
  transaction hash or the request ID your own app sent, and opens the
  Metrics page's new **Find a request** tab on it: what was asked, every
  provider it went to, what each one answered, and what the client got - for
  any request, answered or not, not only the ones the Errors and
  Transactions tabs list. A transaction shows its send row too (Sent /
  Refused / Outcome unknown, the hash with its explorer link), read from the
  same lines as the request (`transaction` on `GET /api/requests/:guid`), so
  the logs are read once. The request is in the URL (`?tab=request&request=`),
  so a link opens it; on the Metrics page the search keeps your place in
  history, so Back returns to the view before it. A request ID from a router
  on smart-router v1.6.1 or later is found in about a second whatever the
  window; a hash or a caller's ID is read over the page's window, with
  "Search the last 30 days" offered when it isn't there.

### Changed

- **An opened request says less, and says what it means.** Request and reply
  sizes are gone, and so is the "→ client" mark on a provider (in the lists'
  chips too): the last step says whose answer went back, and the Result
  column says what the client got. The column that read "What it answered:
  Answered" is "Result". A router's own error is named in the last step
  ("The router's own error: No providers available") in place of "No provider
  gave a usable answer, so the router sent its own error, named above".
  "Source: Undetermined" is no longer drawn: it told the reader nothing.
- **An answer from the cache is said in blue**: a "From cache" tag beside the
  status and in the last step, the cache's name in blue on its line and in
  the lists' chips, and its step reads "Looked in the cache", not "Sent to
  the cache".

## [0.69.1]

### Changed

- **The Errors timeline draws nothing it has nothing to say with**
  (MAG-5353). With no bursts in the window the card said so three times: "0
  bursts" in its header, a row "No bursts of errors in the last 1 day. The
  errors below come in all the time, at their usual level.", and the "Always
  present" line under it - beside a filter with nothing to filter. Now the
  header says "No bursts in the last 1 day", once; the filter is drawn only
  when the window has bursts; and "Always present"
  is one short line, drawn only when there are such errors. A kind picked
  from the filter that has no bursts says so in the header ("No bursts of
  failed attempts in the last 1 day"). When Prometheus did not answer and no
  burst is drawn, the header gives no count: the warning under it says the
  timeline may be missing bursts.
- **The request list's counts say when they are partial.** "Requests with an
  error 300" beside "All 300" said the same number twice, and 300 was only
  the rows loaded, not the total. The number beside the title is gone, and
  while older requests are not loaded the filter's counts read "300+";
  a count of 0 stays "0", and hovering it says the same.
  The (i) beside the title is gone too.

## [0.69.0]

The MAG-5351 fixes whose commits on main are titled 0.73.0 (#402) and
0.74.0 (#403).

### Fixed

- **The audit log names a session by a reference, never by its id**
  (MAG-5351). Every read of the log (the Audit log page and its detail sheet,
  the CSV export and the token pull API) shows a session as the first 12 hex
  characters of the SHA-256 of its id: the rows of one sign-in share it, and
  the id cannot be worked back from it. That covers each row's access context
  and the target of `session.revoked`. The `target_id` filter takes the
  reference. Stored rows are unchanged.
- **Account-access rows commit with the change they record** (MAG-5351). An
  admin's reset link, a reset link being used and an invitation being redeemed
  write their audit rows in the change's own transaction: a row that cannot be
  written undoes the change and the request answers 500. A refused sign-in's
  row is written in its own transaction once the attempt is counted, and a
  failed write answers 500 rather than 401. A lockout's `signin.blocked`
  shares the transaction that counted the attempt.
- **Removing an admin, or making them anything else, revokes what they handed
  out** (MAG-5351): their unredeemed invitations, unused reset links and audit
  tokens, one row each (`invite.revoked`, `password.reset_link_revoked`,
  `apikey.deleted`), in the same transaction as the removal or the role change.
- **Rows for what went unrecorded** (MAG-5351):
  - a refused Google or GitHub sign-in writes `signin.failed` with its reason,
    and `signin.blocked` for a removed account;
  - a password sign-in at a removed account's address writes `signin.blocked`
    against that account, "account removed", not "unknown address";
  - **Sign out everywhere** writes a `session.revoked` per other device;
  - every forgot-password request a managed deployment accepts writes
    `password.reset_requested`, including those that send nothing, with why;
  - `invite.expired` carries the invitation's expiry as its time.
- **Notes name people and roles** (MAG-5351): "as Read-only", "used a reset
  link from {name}". The password-changed email after a reset link has its own
  row, `password.reset_notice`, because the reset's row commits before the
  email is sent.
- **Team page** (MAG-5351):
  - Change role, Reset 2FA and Remove update the member's row as soon as the
    api answers and say what they did, in a confirmation above the table.
  - Each member and invitation row has one "..." menu holding its actions, so
    every action stays on screen at 1024 px and nothing shifts with the
    member's 2FA state. Reset 2FA is disabled, with the reason, for someone
    who has not set up 2FA.
  - Invites: the tab counts pending invitations only; states read Pending,
    Expired and Revoked; "New link" is **Resend**; Revoke asks first; revoked
    and expired invitations sit behind **Show revoked and expired**.
  - A member without 2FA reads **Not set up**, with "Can't use the dashboard
    until they set it up".
  - One colour per role (`ROLE_COLORS`), the same on the Team page, in the
    invite and change-role dialogs, on the join page and in the sidebar.
    Admin is purple: red is kept for errors and destructive actions.
- **Role descriptions** promise only what exists: Requester and Approver read
  "Same access as Read-only for now."; Admin reads "Can invite and remove
  members, change roles, and reset passwords and 2FA."
- **Audit log page** (MAG-5351): events by name ("Sign-in failed", "Session
  ended"), with the code kept in the detail sheet and the CSV; the detail
  sheet gives the UTC time under the local one, to match an email; the Target
  column shows names, with ids in the sheet; a failed sign-in shows its
  address once. The approval group and the "Approval request" field are
  hidden until something writes approval events.
- **Sign-in, join, setup and reset pages** (MAG-5351):
  - Someone whose session an admin ended (a removal, a 2FA reset) lands on
    the sign-in page with "Your session ended. An admin changed your access."
    Sign-in errors stay generic.
  - A dead reset link reads "This link no longer works. It may have been used,
    replaced or expired.", whether it was used, replaced or expired. A
    successful reset reads "Password changed".
  - One password rule everywhere a password is chosen: "8 to 64 characters,
    spaces allowed. Passwords found in known data breaches are refused."
    (`PASSWORD_RULE`, with the lengths the api checks, in `@sr/shared`).
  - One error style, red text under the field it is about; an error no field
    owns sits above the button. No browser tooltips, no boxed alerts, no
    "••••••••" placeholders; Change password has visible labels.
  - The lockout reads "Too many failed attempts. Try again in 15 minutes, or
    reset your password."
  - These pages follow the dashboard's light or dark theme.
- **Account page and 2FA** (MAG-5351):
  - The page is **Account**. Version, commit and uptime sit in **About this
    deployment**, a commit only when one was recorded and the runtime mode
    only when it is not `production`.
  - **Connected accounts** shows each offered provider as Linked or Not
    linked (`linkedProviders` on `GET /api/account/me`).
  - 2FA setup shows a spinner where the QR code loads; the manual key wraps
    between groups of four only; **Copy key** says Copied, and says so when a
    copy fails.
  - "Lost your phone? Ask an admin to reset your 2FA."
- **Sidebar and top bar** (MAG-5351): the role badge says "Read-only", not
  "READ_ONLY". The top bar never wraps: below about 1100 px it drops the root
  crumb and Report incident shows its icon. Keyboard focus and the "this
  device" card are blue, not red.
- **Emails** (MAG-5351): the invitation's subject is "{Inviter} invited you to
  the Smart Router dashboard for {customer}", its body says "Invited by {name}
  ({email}) as {role}." and "It sets up the account for {email}, so do not
  forward it."; the password-changed email ends "We never put a link in this
  notice. If a copy has one, don't click it."
- **No setting names reach a user** (MAG-5351): errors say what is missing in
  plain words ("2FA isn't set up on this deployment. Ask whoever runs it.");
  `TOTP_ENCRYPTION_KEY`, `PUBLIC_WEB_ORIGIN`, `AUTH_MODE` and "Postgres" stay
  in logs, startup errors and docs.
- **Wording** (MAG-5351): US spelling, "2FA" as the one name for it, and no
  long dashes in what the account screens and emails say.
- **Published images record their commit** (MAG-5351): `build-and-push.yml`
  passes `GIT_COMMIT` (the workflow's `github.sha`) to the image build, so
  `/version` and the Account page's **About this deployment** name the commit
  instead of "unknown".

### Changed

- **The audit CSV has `ip`, `client` and `session` columns** (MAG-5351), the
  values the detail sheet shows, after `note`. The per-field columns move from
  13-15 to 16-18: a reader that goes by the header is unaffected, one that
  counts columns needs updating.
- **Docs** (MAG-5351): `docs/AUTH.md`, `docs/MAG-2729-REQUIREMENTS.md`,
  `docs/MAG-2729-MANUAL-CHECKS.md` and `docs/ACCOUNTS-DESIGN.md` describe the
  audit page, required 2FA and the deployments that run with accounts on.

## [0.68.0]

### Added

- **One sign-in callback for every dashboard: `apps/auth-proxy`** (MAG-5335).
  Google lists each redirect URI in full and takes no wildcard, so a dashboard
  that is its own callback is a console edit at Google per hostname. Auth.js
  has a built-in answer, the redirect proxy, and this is one: a Cloudflare
  Worker running `@auth/core` at the version `next-auth` pins here, at
  `https://auth.magmadevs.com/api/auth`. A dashboard with
  `AUTH_REDIRECT_PROXY_URL` set names the proxy's callback to the provider and
  carries its own inside the signed `state`; the proxy validates the `state`
  with the shared `AUTH_SECRET` and sends the browser on, and the dashboard
  finishes the sign-in as before. The proxy forwards only to
  `https://dashboard.<tenant>.magmadevs.com/api/auth/callback/<the same provider>`,
  never exchanges a code and holds no client secret. Nothing changes in the
  web: `next-auth` reads the variable itself. Built here, deployed by the
  fleet: each release attaches the bundle, `auth-proxy-<VERSION>.js` with its
  sha256, to the `v<VERSION>` GitHub release (`build-and-push.yml`, the
  `publish-auth-proxy` job), and devops-magmadevs pins the pair and deploys
  the Worker, its route and its three secrets (`AUTH_SECRET`,
  `GOOGLE_CLIENT_ID`, `GITHUB_CLIENT_ID`). This repo holds no Cloudflare
  credential. Documented in
  `docs/AUTH.md` with what it costs: one `AUTH_SECRET` across the dashboards
  behind it (the api still opens only a session id it holds) and the one
  client's id and secret in each. `workerd`, wrangler's local runtime, joins
  `esbuild` in `allowBuilds` as off: its postinstall is a binary check the
  deploy does not need.

## [0.67.1]

### Changed

- **No minimum release age.** `minimumReleaseAge` is 0 (it was 7 days) and
  Dependabot's npm, Actions, Docker and Compose updaters have no cooldown
  (they waited 7 days): a release can be proposed and installed as soon as it
  is published. pnpm's own default would be a 1-day minimum; the repo opts
  out. `trustPolicy: no-downgrade`, `blockExoticSubdeps` and the exact pins
  stay.
- **pnpm 12.18.0 → 12.21.0** (#378): the Dockerfiles' pnpm image and
  `packageManager`. 12.19.0 stops an offline-mode error from printing a
  registry token; 12.20.0 drops the undici 6 that security scanners flag in
  the `node-gyp` pnpm bundles; 12.21.0 fixes installs, peer dependencies and
  running scripts. The lockfile's first document records 12.21.0's binaries;
  the project's 500 resolved packages are unchanged.

## [0.67.0]

### Changed

- **Node 26 LTS and pnpm 12, without corepack** (MAG-5298).
  - Node: the api and web images, `Dockerfile.dev`, `.nvmrc` and CI move
    from 24.22.3 to 26.13.1 (the 2026-11-10 security release);
    `engines.node` is `>=26`.
  - pnpm 10.34.9 → 12.18.0, set up the way pnpm documents it. Node 25 and
    later do not ship corepack, which every build used to get pnpm, so
    Dependabot's Node bumps failed at `corepack enable`. CI installs pnpm and
    Node with `pnpm/setup` (v3.1.2, by commit SHA), which replaces
    `actions/setup-node`, verifies pnpm against npm's registry signature,
    installs with `--frozen-lockfile` and caches the pnpm store. The
    Dockerfiles copy pnpm from `ghcr.io/pnpm/pnpm:12.18.0-alpine` by digest,
    and fail when it is not the pnpm `packageManager` pins.
  - `packageManager` is `pnpm@12.18.0`. The lockfile gains a first document
    with the sha512 of pnpm's binary for each platform, which replaces the
    hash that `packageManager` carried. The project's 500 resolved packages
    are unchanged.
  - pnpm reads its settings only from `pnpm-workspace.yaml`, so the 13
    `overrides` move there from `package.json`. A package with an install
    script must now be listed in `allowBuilds`: esbuild's stays off, as
    pnpm 10 already left it.
  - The api image's production tree comes from `pnpm deploy --prod` without
    `--legacy`: under pnpm 12 the legacy path re-resolves and drops the
    tslib the lockfile pins for the AWS SDK. The tree is the same 160
    packages as before.
  - Host dev: install pnpm once (README); it then runs the pinned version.
  - Dependabot: the docker updater opens one PR per image across the three
    Dockerfiles (before, Node 25 arrived as #360, #361 and #362), and no
    longer proposes a major of Node, the pnpm image or `@types/node`: a
    major is a migration, as this one was. That rule now lives in
    `.github/dependabot.yml` instead of in Dependabot's own ignore list.
    Because it moves only the Dockerfiles, a new Quality Gate step,
    `apps/web/scripts/check-pins.mjs`, fails while `.nvmrc` or
    `packageManager` names a different Node or pnpm than any Dockerfile;
    the Dependabot PR passes once it moves them too.
  - Dependabot's Node 25 bumps (#360, #361, #362) are closed and 25.x
    ignored.
- **Five Dependabot updates**, each merged after CI passed on a branch
  rebased onto main: eslint 10.13.0 → 10.14.0 (#358), next 16.4.1 → 16.4.5
  (#359), `@fastify/jwt` 10.2.0 → 10.2.7 (#363), `@fastify/swagger-ui`
  6.1.2 → 6.1.3 (#364), `@next/eslint-plugin-next` 16.4.0 → 16.4.5 (#365).

## [0.66.2]

### Fixed

- **The error timeline reads 14 to 30 days from recorded series** (MAG-5303).
  Past 7 days the Errors tab's timeline reads failed tries from the store's
  recorded relays per provider, a provider's tries minus its successes,
  rather than every raw failed counter of the window: on a large deployment a
  month of those is a read of seconds that can pass the store's timeout. It
  is the same count per stretch, since the router counts each try on the
  total and on exactly one of success or failed, so the thresholds keep
  their meaning; a provider with no successes failed every try. The
  stretches the ruler skipped minutes of are read from the raw counters: a
  store restart leaves minutes with no recorded sample, and a burst in them
  would otherwise make no line (`qRecordedSamplesPerStep`). Error replies,
  windows up to 7 days, and a store whose recorded series don't reach back
  over the whole read read raw as before.
- **30-day windows read recorded series where the store has a month of
  them** (MAG-5303). The api looked for the oldest recorded sample exactly
  30 days back, on an hourly grid, so it never saw a whole month and every
  30-day read stayed on the raw families. It looks 30 days 12 hours back
  now: past a 30-day read and the stretch before its first point, and inside
  the 31 days the fleet store lets one read span (a probe past that is
  refused every time, and every window would read raw).

## [0.66.1]

### Removed

- **Three Upstreams roster screenshots that showed a production deployment's
  upstreams** (MAG-5299): `docs/assets/upstreams-by-upstream-before.png`,
  `upstreams-by-upstream-after.jpg` and
  `upstreams-router-disambiguation.jpg`, with the 0.24.1 entry's links to
  them. That entry, and the comments in `UpstreamsView.tsx`, no longer count
  that deployment's chains or name its providers.
- **Figures read off production deployments** (MAG-5299): log volumes, series
  counts, request and failure counts and an incident's date and load, in this
  changelog, `CLAUDE.md`, `docs/RECORDING-RULES.md`, the comments of
  `read-range.ts`, `error-requests.ts` and `loki-client.ts`, and two test
  comments, and the 0.66.0 entry and `error-incidents.ts` comment on the
  error timeline. Each now says what the figure showed without the number or
  the deployment: a 4 GB read is still about half an hour of a busy
  deployment's router lines.
- **Real-world identifiers in test fixtures** (MAG-5299): a public client IP
  address (now `203.0.113.64`, from the documentation range), an internal
  Grafana host and dashboard ids (now `example.grafana.net/d/customer/…`) and
  a real Stellar transaction hash (now a synthetic one).

## [0.66.0]

### Added

- **Error timeline on the Errors tab** (MAG-5263): errors grouped by when
  they arrived, not by type. One line per burst - errors well above a
  provider's usual level until they stop for 15 minutes - drawn on one time
  axis with its waves, its count and whether it is still going. A day of a
  busy deployment reads as a short list of lines instead of every error row.
  - **Burst**: one provider, then back to normal.
  - **Chain-wide**: several providers of one chain at the same time.
  - **Recurring**: the same provider and chain 3 times or more, each within
    3 hours of the last.
  - **Long-running**: 6 hours or more without a break.
  - A burst needs 3x the provider's usual level and at least 10 failed
    attempts or 50 error replies in 5 minutes, and 20 or 100 in all, however
    long the window. **Always present** lists the errors that come in most
    of the time at their usual level.
  - Read from the router's counters (`GET /api/metrics/error-incidents`),
    so a 7-day window costs two range reads, under a second on the largest
    tenant.
- Clicking a line narrows the request list to its times and provider (its
  chain, for a line of several providers) and groups those requests by
  error. The logs are read for that provider only, and up to now for a line
  still going. "Back to the timeline", or picking other times, clears it.

### Changed

- The request list opens on "Every request". Grouping by error is the
  second view, "By error" (it was "Grouped", the default), and what a
  timeline line opens on: grouped over a whole window, the groups said how
  much of each error, not when it came.

## [0.65.9]

### Fixed

- **Page loads no longer share one allowance at the api** (MAG-5297). The
  `(app)` and standalone layouts ask `GET /api/account/me` from the web
  server on every page load, to decide the two-factor gate before the page
  is drawn. The api counted those reads against the web pod's address, so
  everybody signed in shared one per-minute bucket — 100 with accounts on,
  where a second limiter sits under `RATE_LIMIT_MAX` (300) — and once a busy
  minute spent it, each new page waited on the browser's own read. The read
  is now vouched for with `INTERNAL_AUTH_SECRET`, and both limiters count a
  vouched call against the session it carries, then the forwarded browser
  address, then the connection (`clientRateLimitKey`). A caller without the
  secret keys on its connection whatever it forwards, as before.
- **The two-factor gate shows that it is waiting** (MAG-5297). While neither
  the server's read nor the browser's has answered, it shows a spinner and
  "Checking your account…" instead of an empty page. A 429 on the browser's
  read is no longer taken as a failure that draws the dashboard unasked: the
  gate keeps waiting, says the api is limiting requests and counts down to
  its `Retry-After`, then asks again. A "required" from either read still
  shuts the dashboard. The api now exposes `Retry-After` to the browser, and
  every read waits it out after a 429 rather than retrying on SWR's backoff.

## [0.65.8]

### Fixed

- **A router whose id has capitals gets its own Failed requests count and
  Requests served row** (MAG-5296). The fleet names a router on its log
  streams and the recorded counts `service_name` = `<tenant>-<router id
  lower-cased>`: the chart labels the router's pods with the id lower-cased,
  and the values file the dashboard reads keeps the id as written (the
  chart's own default ids are `Ethereum` and `CosmosHub`). The Failed
  requests card and the Availability view's Requests served row matched
  `service_name=~".+-<id>"` with the id as written, so such a router counted
  0 failed requests and showed no served row. Every reader that picks a
  router by `service_name` now names it through one set of helpers
  (`services/stream-scope.ts`): the id lower-cased, and regex-escaped where
  it is matched by its end. A router whose id ends in another router's in
  another case (`Archive-ETH-A` beside `eth-a`) isn't split from it,
  and an id with a dot matches only a dot.

## [0.65.7]

### Fixed

- **On a chain's page the top bar's RPS and router status describe the
  whole router** (MAG-5295). The top bar reads its pulse for the chain on
  screen so that its provider count follows the chain (0.62.0), and the RPS
  pill and "Router operational" followed the chain with it, with nothing on
  screen saying so. Both describe the router across every chain again; only
  the provider counts follow the chain.

### Added

- **`allChains` on `GET /api/metrics/pulse`**: the whole router's `health`
  and `throughputRps`, every chain, beside the chain's own under `spec`
  (two reads more, eight in all). Without `spec` it repeats the pulse's own
  values at no extra read. The topbar still makes one call per poll.

## [0.65.6]

### Fixed

- **The Errors list keeps the filter it opened on** (MAG-5294). The list
  opens on "Reached the client" when such a request exists and on All
  otherwise, and it made that choice again on every refresh, so it switched
  between the two by itself as requests arrived or aged out of the window.
  The choice is now made once, from the list's first read, and again only
  when the window (or the exact times picked in the list), the chain or the
  router changes; after that only the reader changes it. A list that opened
  on "Reached the client" stays on it when those requests age out, empty,
  as it would on that filter picked by hand. Opened from a bar on the
  Upstreams tab, the list still opens on All (`hooks/use-opening.ts`).

## [0.65.5]

### Fixed

- **The account emails state a time the dashboard's way** (MAG-5293). The
  password-changed notice and the two-factor reset notice wrote their own
  "13 November 2026 at 09:14 UTC". Both now read `Nov 13, 2026, 09:14 UTC`:
  the dashboard's date and 24-hour clock, with the zone written out. An email
  has no browser to report the reader's zone and an account stores none, so it
  stays in UTC, the zone of the audit log. One helper writes every time an
  email prints (`emailTime`, `apps/api/src/services/email-time.ts`). The
  invitation and the reset link state how long they last ("expires in 7
  days", "in 1 hour"), not a time, and are unchanged.

## [0.65.4]

### Fixed

- **A chart's time axis keeps round local times across a DST change**
  (MAG-5292). `timeTicks` (`apps/web/src/lib/chart-time.ts`, the axis of the
  Upstreams tab's charts, the Transactions chart and the availability blocks)
  aligned every tick using the reader's UTC offset at the window's end. On a
  window that crossed a change, the ticks before it sat an hour off: a 7-day
  axis across the spring change put its ticks at 23:00 instead of midnight,
  each labelled with the day that was ending, and skipped the day of the
  change ("Mar 26", then "Mar 28"); a 3-day axis read 23:00 · 11:00 where it
  meant the date · 12:00. Each tick now uses the offset in force at its own
  time, so the ticks on both sides of a change sit on 00:00, 12:00 and so on,
  and an hour the clock skips gets no tick.

## [0.65.3]

### Fixed

- **Audit log: typing an address no longer flashes an error** (MAG-5291).
  Each keystroke in the **Person** filter was a read, and the api refuses an
  `actor` that is neither a user id nor holds an "@", so "d", "da" … "dana"
  each drew the error state until the "@". Person and **Object id** now apply
  once typing pauses (350 ms), and Person only once it is a value the api
  takes (`actorAccepted`, its rule exactly). Enter or leaving the box applies
  whatever it holds, so a finished value the api refuses still shows the
  error. A run of typing in one box is still one history entry, and a filter
  change still opens the newest page (`components/audit/filter-typing.ts`).
- **Audit log: the Person filter's placeholder is `name@example.com`**
  (MAG-5291), on the reserved example domain. The Object id placeholder,
  `ep_8143`, stays: it names no one.

## [0.65.2]

### Removed

- **Four upstream dialogs nothing opened** (MAG-5290): `AddUpstreamSheet`,
  `EditUpstreamSheet`, `DeleteConfirm` and `TestModal`. The buttons that
  opened them left the Upstreams page with its "Add upstream" button and the
  upstream kebab menu, and no page has imported them since. Gone with them:
  the add wizard's steps (`components/upstreams/steps/`),
  `components/upstreams/bits.tsx` (the dialogs' form pieces, and `KebabMenu`
  and `SheetStepBar`, which had no callers either), the catalogue helpers only
  the wizard read (the chain guessed from a url, the design's chain palette,
  its interface and probe tables, the JWT expiry parser, and the catalogue
  entries' `flow` and `supportsJWT`), `Modal`'s `wide` variant, and the
  `gw-secret`, `gw-url-preview` and `gw-modal--wide` styles. No screen
  changes.

## [0.65.1]

### Fixed

- **The forms that set a password show that they are working** (MAG-5269):
  first-run setup, accepting an invitation, a reset link and **Change
  password** on the Account page. From the click, the button shows a spinner
  and is disabled, and the fields are read-only. Setup and invitations name
  each step ("Creating…" or "Joining…", then "Signing in…") and stay that way
  until the next page loads; before, the button only changed its words and
  faded like a disabled one. The spinner is the Try-me drawer's, now shared
  (`components/gateway/BusyButton.tsx`).
- **No dashboard before the two-factor enrolment screen** (MAG-5269). After
  signing in or accepting an invitation, somebody who had to set up an
  authenticator saw the whole dashboard for a moment before the enrolment
  screen replaced it: the gate decided from the browser's own read of
  `/api/account/me`, which only starts once Auth.js has handed over a token,
  and drew the dashboard until it came back. The `(app)` and standalone
  layouts now read the account on the server while they render, so the first
  HTML is the enrolment screen. If that read fails, the gate draws an empty
  page until the browser's read answers. The block is as strict as before:
  a "required" from either read shuts the dashboard, and the api still
  refuses every other route to an unenrolled session.
- **Signing in lands on Metrics** (MAG-5269). Setup, sign-in (password,
  code, Google, GitHub), accepting an invitation, the two-factor page and the
  no-accounts guard on every account page sent people to `/overview`, a page
  the sidebar has not linked to since Metrics became where the dashboard
  opens. They all go to `HOME_PATH` (`/metrics`, `lib/home-path.ts`) now,
  as the root page and a signed-in visit to `/login` already did.

### Removed

- **The `/overview` page**, with `OverviewView` and the two pieces only it
  used (`SparkLine`, `CHAIN_CLR`). A test fails if a route of that name comes
  back, if the web's source names it, or if any redirect, link or sign-in
  target names a page the app does not have.
- **`GET /api/metrics/overview`** (MAG-5269). The `/overview` page was its
  last caller; the topbar reads its health counts from
  `GET /api/metrics/pulse`, and the Metrics tab's cards from
  `GET /api/metrics/dashboard-summary`. Gone with it: `MetricsService.overview`
  and its active-routes read, the `OverviewData`, `ChainLatency` and
  `ActiveRoute` types, and the three query builders only it used
  (`qLatencyDistribution`, `qPerSpecLatencyQuantile`,
  `qPerSpecClientRpsSeriesExpr`). The path now answers 404.

## [0.65.0]

### Added

- **The Audit log page reads a page at a time** (MAG-5272), instead of one
  list that only grew with "Load more". 25, 50 (the default) or 100 rows, with
  **Newest**, **Newer** and **Older** above and below the table and a label
  saying where the reader is ("Newest 50", "Older entries · page 3"). A page
  is the rows next to a row, never an offset, so entries recorded at the head
  while someone reads further down never shift or repeat what they see.
  Stepping back up to the page that was the newest shows it unchanged and
  says how many entries have arrived above it, with a button to show them;
  nothing slides in on its own. The filters, the page size and the position
  are in the URL, so a reload, Back / Forward and a shared link open the same
  page. A filter or page-size change starts again at the newest page. See
  `docs/AUDIT.md` → "The page".
- **`before` on `GET /api/audit/events`**: the page just ahead of a cursor, in
  the requested order (newer rows under `order=desc`). Responses carry
  `start_cursor` and `has_previous` beside `cursor` and `has_more`. `before`
  is validated like `after`, the two together are a 400, and the oldest-first
  read keeps its settled-transaction horizon in both directions.

### Fixed

- **An audit cursor past the largest transaction id is a 400**, not a 500.
  The cursor's `xact` was checked for 1 to 20 digits only; one above
  18446744073709551615 reached the `xid8` cast inside the query and failed
  there.
- **The example puller in `docs/AUDIT.md` keeps its position on a quiet
  run.** It wrote the response's `cursor` to its cursor file unconditionally,
  and a page with nothing new has `cursor: null`, so the next run started
  from the first event and appended the whole history again. It now keeps the
  stored cursor in that case, and stops on a failed request.

## [0.64.0]

### Changed

- **Every date and time follows the reader's time zone, in one format**
  (MAG-5271). The browser's zone, on a 24-hour clock: `Nov 12, 2026` for a
  date, `14:22:07` for a time, `Nov 12, 2026, 14:22:07 GMT+2` for one
  instant in full. Each time on screen is a `<time>` carrying the instant in
  ISO 8601 UTC, and its tooltip gives it in full, local and UTC.
  - **The audit log** was in UTC. Its rows, detail sheet and notes (an
    invitation's expiry) are now on the reader's clock, the Time column
    names the zone (`Time (GMT+2)`), and the From and To filters are days on
    that clock.
  - **Team and Account** followed the browser's locale: a date read
    `11/12/2026` in one browser and `12.11.2026` in another, and the
    Account page's Started time was on a 12-hour clock in en-US. They use
    the shared formats; "Last active" and the sessions stay relative, with
    the timestamp on hover.
  - **The Transactions and Errors lists** name the zone under their Time
    column; an opened row gives the instant in full. The router charts label
    a 3- and 7-day axis `Nov 12, 14:22` (was `Thu 14:22`), and their
    tooltip gives the date and time on every window.
  - The CSV exports and every API response stay ISO 8601 UTC: they are data
    for other tools, not display.

## [0.63.2]

### Removed

- **Account:** the "Leaving?" card (MAG-5273). It said that accounts are never
  deleted, that nobody can remove their own, and that another administrator
  removes you from Team. Removal is unchanged: an administrator removes a
  member on the Team page, and the api still refuses a removal of yourself.
  The Account page screenshot in `docs/AUTH.md` is retaken without the card.

## [0.63.1]

### Fixed

- **A dialog's backdrop covers the whole window** (MAG-5270). The Team page's
  dialogs (Invite, Change role, Reset link, Reset 2FA, Remove), Report
  incident and the Audit log's event sheet dimmed only the page's own box:
  the top bar and the sidebar stayed undimmed and clickable, the area below
  short content stayed plain, and a side sheet started below the top bar.
  The page wrapper's entry animation leaves an identity `transform` on it,
  which makes it the containing block of any `position: fixed` element
  inside. Every dialog now renders through
  `DialogLayer`, portaled to `<body>`, so the backdrop is the viewport and the
  dialog is centred in it at any scroll position. While a dialog is open the
  page behind it does not scroll, Tab stays inside the dialog, Escape closes
  it, and focus returns to the control that opened it. Escape follows the
  backdrop: a dialog that a click outside does not close (a report being sent,
  a one-time link on screen) stays open on Escape too. With layers open over
  each other, Escape closes the top one. The Try-it drawer takes the same
  keyboard, focus and scroll behaviour. `dialog-portal.test.ts` fails on any
  dialog drawn in place.

## [0.63.0]

### Added

- **The Errors list groups similar errors** (MAG-5263). It opens "Grouped":
  one line per way requests failed, with the error, who caused it, how many
  requests, a small bar chart of when, and whether the client got it. A
  click opens the group's requests; "Every request" brings back the old
  list. Who caused it:
  - **The request**, when the router's code says so (invalid params, nonce
    too low, already known): one group whichever provider answered.
  - **All providers (n)**, when two or more gave the same error.
  - **Every provider failed**, each with its own error: pinned to the top
    whatever its size.
  - Else the provider that gave it. The cache is never counted as one.
- The line above the groups says which minutes they cover: the list reads
  the newest 300 requests, which on a busy deployment is under a minute of
  a 12-hour window. Recovered requests hidden by the opening filter get one
  line with "Show them".
- An error with no router code keeps its HTTP status apart (429 and 503
  are two errors), in the error-type filter too.
- **Hashes and ids don't split one error.** Without a router code, a
  message's transaction hashes, addresses (0x…, long hex, base58, bech32)
  and ids are blanked like its numbers, so "already known" on fifty
  transactions is one group and one error type, not fifty. The group's name
  leaves the hash out too: "tx … already exists in cache".
- A group without a router code is named in the list's words: "dial tcp …:
  connection refused", not the first 64 characters of
  `http request failed: Post "…"`, which cut off the error itself.
- A request with no end in the logs is grouped apart and reads "No end
  logged", not "Recovered".
- **The span the groups cover is the one the list read.** It runs from
  where the loaded reads begin (the window's start once nothing older is
  left) to the end of the read, with its date, and the bars share it. It
  was the first to the last request shown, so under a filter, or with one
  request ("the newest 1 second"), it understated what had been read.
- **"Load older" is in the grouped view too.** The line above the groups
  pointed to it, but only the list of every request showed it.
- Keyboard focus follows a group: opened, it moves to "← All groups";
  closed, back to the group's line.
- **"The request" follows the error catalogue.** A code is the request's
  when any healthy provider would give the same answer: the request's own
  and the chain's rules. A provider-side `CHAIN_` code (state pruned, block
  not found, data not available) stays with the provider that gave it.

## [0.62.0]

### Changed

- **The Errors list opens on what reached the client.** A new "Reached the
  client" filter (Provider error, Router error and Outcome unknown together)
  is picked when the list opens and any such request exists. When none
  does, the list says "No error reached the client" above the recovered
  requests. It used to open on everything, mostly recovered requests.
- **The Errors cards start with what failed, in one number format.** Order:
  Still failed, Recovered, Retried requests, Failed attempts. All four use
  full numbers (3,516, not 3.5K next to 1,305). A zero on Still failed is no
  longer green: the card counts retried requests only.
- **The cache is named as the cache.** A reply from the router's cache read
  "served by Cached", like a provider's name. Rows now say "Cache", and an
  opened request says "The answer came from the cache".
- **The top bar speaks for the chain you are on, in one word for providers.**
  On a chain's page the health badge counts that chain's providers, not the
  whole deployment's. It says "3 providers unhealthy · 10 providers with no
  health data" where it said "upstreams" and "unknown".
- **The empty Transactions list says only that.** "No transactions in the
  last hour.", with the note about older routers as a smaller second line.
- **A bar on the Upstreams tab still opens on every request it counts.** The
  bar counts each failed try at its provider, recovered or not, so the list
  it opens shows them all, not only the ones that reached the client.
- **"No error reached the client" says what it covers.** Under a filter it
  reads "None of these requests reached the client", and it calls requests
  recovered only when they were: one with no end in the logs is counted
  apart.
- An opened request no longer counts the cache among its providers: "1
  provider and the cache", where it said "2 providers".

## [0.61.0]

### Changed

- **Transactions tab: the result says what happened to the send, never that
  the transaction is on chain.** The router sees whether a provider took the
  transaction, not whether it reached a block, and "Accepted" read like
  "done". The results are now **Sent** ("Not confirmed on chain yet";
  **Executed** where the send reply says the chain ran it, on Sui),
  **Refused** (amber: usually the transaction itself; on nonce too low and
  already known, "May already be on chain." and the error's own next step,
  the words the opened row shows), **Outcome
  unknown** ("May have been sent. Look up the hash before signing a new
  one.") and **Not sent** ("Nothing reached a provider, so it didn't go
  through." It no longer says sending again is safe: a transaction the
  router refused, on a rate limit say, is refused again). The chart, the filter and the opened row use the same words.
- **A transaction the router gave up on after sending it is Outcome
  unknown, on both tabs.** It was "Router error"; a provider may still have
  passed it on. Only a transaction sent to no provider is Not sent (a router
  error on the Errors tab).
- **Transactions tab: the cards are Transactions, Sent, Refused and Outcome
  unknown**, each with its share of all. The success rate is gone, from the
  screen and from `GET /api/transactions`: it counted the client's own
  refused transactions as failures. At zero, Outcome unknown says "none in
  these transactions" rather than "may have been sent".
- **Errors and Transactions tabs: an opened request reads as steps.** Under
  the status, **What happened**: the request from the client (its method and
  size); each send, "Sent to tatum and alchemy at the same time" or "Then
  sent to alchemy", with one line per provider saying what it answered, its
  own words and how long it took; then the answer to the client, whose it
  was, after how long and its size. It replaces the one-sentence summary and
  the tries table. The status uses the list's own word ("Provider error",
  not "Error").
- **Each error said once per row.** A row's Result is the kind of result and,
  under it, the error the client got. The "Returned to client:" line and
  "returned by …" are gone.
- **Errors and Transactions tabs: a row says it opens, and what opens
  belongs to it.** Each row has a chevron that turns when it is open; the
  open row and its details share one background and an orange edge on the
  left, with no line between them. The Errors list's "Took" column is
  **Response time**, as on the Transactions list and in each provider line.
- **The next step has its own box** in an opened request, apart from the
  facts under it (retries, notes, the hash).
- **One word for the provider.** "Node error" is now **Provider error**, the
  upstream filters read "All providers", and the Upstreams tab's errors chart
  says "Provider errors".

## [0.60.4]

### Fixed

- **The cache card reads again on a deployment with a metrics scope.** With
  `METRICS_SCOPE_LABEL` / `METRICS_SCOPE_VALUE` set, the scope was also
  spliced into the label `cache_tier`, because its name starts like a cache
  metric. The store refused the query (400), so the hero's cache offload
  figure came back empty. Label names inside a selector, and in `by`,
  `without`, `on`, `ignoring`, `group_left` and `group_right` lists, are now
  left as written.
- **The scope reads PromQL the way Prometheus does** (MAG-5260). Queries
  through the raw `/api/metrics/query` passthrough can carry shapes the
  builders never emit. The walker that adds the scope now treats tabs, line
  breaks and `#` comments as blanks, matches keywords in any case, and
  scopes a nameless selector after `and`, `or`, `unless`, `atan2`, `bool`,
  `group_left` or `group_right`. Before, a label list after a line break or
  an upper-case `BY` turned a label into a metric and the store refused the
  query, and a quote or a brace inside a comment, or a `{…}` after one of
  those keywords, could leave a selector without the scope.

## [0.60.3]

### Changed

- **Ten Dependabot updates** (MAG-5228). Each one passed CI on a branch
  rebased onto main before it merged.
  - Images in the local and demo compose stacks: Grafana 11.5.2 → 13.3.0
    (#332), Loki 3.4.2 → 3.7.9 (#339), Promtail 3.4.2 → 3.6.8 (#335). CI
    never starts these, so they were booted locally with the repo's configs.
    On a fresh Grafana volume and on one upgraded from 11.5.2, the Loki
    datasource and the logs dashboard provision, and a line pushed to Loki
    reads back through Grafana. Both Promtail configs pass `-check-syntax`.
  - Actions: `docker/login-action` 4.7.0 → 4.8.0 (#338),
    `actions/upload-artifact` 5.0.0 → 7.0.2 (#333).
  - npm: jose 6.2.12 → 6.2.15 (#341), `@types/react-dom` 19.2.3 → 19.3.0
    (#343), vite 8.3.5 → 8.3.6 (#340), vitest 5.0.5 → 5.1.0 (#342),
    typescript-eslint 8.72.0 → 8.72.1 (#344).
  - Node stays on 24 LTS. Dependabot's Node 26 bumps (#334, #336, #337) are
    closed, and Dependabot ignores 26.x: Node 26 does not bundle corepack, so
    `RUN corepack enable` fails in the image builds. Node 24 gets security
    releases until April 2028.

## [0.60.2]

### Security

- **Every version is pinned, and a new one must be a week old** (MAG-5218).
  Builds already installed from the lockfile. What a dependency update could
  bring in was not gated: a Dependabot PR or a `pnpm install` took the newest
  release on the day it shipped, and Actions and base images followed
  movable tags.
  - npm: the 54 direct dependencies and every `pnpm.overrides` target are
    exact versions. pnpm 10.8.0 → 10.34.9, pinned by its sha512 in
    `packageManager`. `pnpm-workspace.yaml` adds `minimumReleaseAge` (7
    days), `trustPolicy: no-downgrade`, `blockExoticSubdeps` and
    `saveExact`. Three locked packages under 7 days old went back to their
    previous releases (cookie 2.0.1, fast-json-stringify 7.3.0,
    `@isaacs/nonrecursive-glob-match` 1.0.3). next-auth 5.0.0-beta.32 is
    exempt from the trust check by exact version: the only next-auth build
    ever published with provenance is an experimental one, so every release
    since trips it.
  - CI: all 17 actions are pinned to commit SHAs, runners to `ubuntu-24.04`,
    and Node to 24.22.3 through `.nvmrc`, which CI now reads. 24.22.3 is the
    2026-11-10 security release that the images already ran. buildx v0.38.1
    and BuildKit v0.34.2 are pinned by digest.
  - Images: `node:24.22.3-alpine`, Postgres, Prometheus (`latest` →
    v3.16.0), Grafana, Loki, Promtail and the SES mock are pinned by version
    tag plus digest. The digests are the ones today's builds pulled.
  - Dependabot waits 7 days after a release (security updates excepted) and
    now also updates the Dockerfiles and compose files.

## [0.60.1]

### Fixed

- **Three Dependabot alerts** (MAG-5214). All three packages are transitive,
  and `pnpm.overrides` in the root `package.json` now holds each one past its
  advisory. glob and minimatch are pinned to the newest releases at least a
  week old, for every dependent; zod has a floor capped at its major:
  - `glob` 13.0.6 → 14.0.3. It fixes GHSA-3g3m-2fjr-6pw4, where a glob walk
    keeps reading the filesystem after its `AbortSignal` fires. It reaches the
    api through `@fastify/swagger-ui` → `@fastify/static`, which now resolves
    to 10.1.10, the release that asks for glob 14 itself. `@fastify/static`
    calls glob only with `wildcard: false` and passes no signal, and
    swagger-ui keeps the default wildcard and is registered only outside
    production, so the api never ran the affected code.
  - `minimatch` 10.2.6 → 11.0.4. It fixes GHSA-g3hv-75wg-m249, where a
    pattern whose parts multiply takes exponential time. Its users are glob
    and the lint tooling (`eslint`, `@eslint/config-array`,
    `@typescript-eslint/typescript-estree`). No 10.x release carries the fix.
    11 removes `makeRe()`, `Minimatch#regexp` and `AST`, and none of these
    call them: they use `new Minimatch(…).match()` and `minimatch()`.
    `pnpm lint` reports the same findings as before.
  - `zod` 4.4.3 → 4.6.7, lint only, through `eslint-plugin-react-hooks`. It
    fixes GHSA-mrhx-c7xc-m3w5, where validating an oversized constrained
    collection exhausts memory. Dependabot had dismissed this one by itself as
    a development dependency.

## [0.60.0]

### Added

- **A managed deployment emails the owner when their password changes**
  (MAG-2868), whichever way it changed: **Change password** on the Account
  page, or a reset link being used — self-serve, an admin's, or one the
  recovery command printed. A change the owner did not make is the earliest
  sign that someone else is in the account. The notice says when, in UTC, and
  what to do if it wasn't them, and carries no link or button at all. It goes
  after the change has committed, so a failed send never fails or undoes it;
  whether the owner was told is added to the change's audit note
  (`password.changed`, `password.reset_completed`): `owner notified by email`,
  `owner not notified, email failed`, or `owner not notified, no mail
  transport`. On-prem sends nothing, and those rows are unchanged.

## [0.59.0]

### Added

- **The member is emailed when an admin resets their two-factor
  authentication** (managed deployments). The email names who reset it, by
  name and address, and when, in UTC; says they are signed out everywhere and
  set it up again at their next sign-in; and says to report it to their
  security team or another administrator if they did not ask for it. It
  carries no link. It is sent once the reset has committed, so a failed send
  never undoes the reset, and its outcome is a new audit event,
  `2fa.reset_notice` (`emailed`, `not sent, no mail transport` or `email
  failed, not delivered`). `POST /api/team/members/:id/2fa/reset` answers
  `notified: "email"` when it went and `"on_next_signin"` otherwise. On-prem
  sends nothing; the `2fa.reset` row naming both people is the record there.
- **`recover reset-2fa` emails the member too**, on managed, naming Magma Devs
  rather than the operator, and prints whether the email went.

## [0.58.2]

### Added

- **Browser tests for the flows that gate access** (`e2e/`, Playwright against
  a live api + web, in their own workflow on PRs that touch that code). Four specs cover the two-step login, the
  enrolment screen that shuts the dashboard, the grace-period countdown and the
  admin's 2FA reset — the places where what is under test is what a person sees,
  and an HTTP check can only prove that markup was sent. `pnpm e2e` runs them.

## [0.58.1]

### Fixed

- **The upstream relay keeps a request's path under the endpoint's own.** A
  path's dot segments are refused in their percent-encoded spelling too.
- **Relay WebSockets are bounded before they are read, and never left open.**
  A message past the relay's size cap is refused from its frame header and
  comes back `truncated: true` with no body, where it was read whole first. A
  socket the peer does not close within 2 s of the relay's close is dropped.
  Both relays and the `ws` probe use the `ws` client for this.

## [0.58.0]

### Added

- **Try-me's "via router" leg goes through the api.** A deployment can admit
  only a list of source addresses at its public hostnames, and a browser
  anywhere else is refused before the router sees the request, so Send, the
  WebSocket `online` check and **Compare both** failed for anyone off the
  list. The drawer now calls `POST /api/routers/relay`, and the api sends the
  request to the router's listener inside the deployment: on a helm mount the
  router's Service (`<id>-router`, on the chart's `300<N>` port), on an
  SR_CONFIG mount `ROUTER_RELAY_HOST` and the listen port. The caller names a
  router and an interface, never a url; only `lava-select-provider` and
  `lava-force-cache-refresh` are forwarded; the router's `Lava-*` telemetry
  comes back in the JSON. `POST /api/routers/ws-probe` answers the WebSocket
  check from the same place. The address bar keeps the public url and gains a
  `sent from server` tag, so a working Try-me is no proof that the viewer's
  own address gets through. Settings: `ROUTER_RELAY_ENABLED`,
  `ROUTER_RELAY_HOST`, `ROUTER_RELAY_TIMEOUT_MS`,
  `ROUTER_RELAY_MAX_BODY_BYTES`, `ROUTER_RELAY_RATE_LIMIT_MAX`,
  `ROUTER_RELAY_MAX_IN_FLIGHT`. See `docs/ROUTER-RELAY.md`.
- **It is on in both auth modes.** With accounts on, any signed-in role may
  use it. With accounts off the api answers anyone who can reach it, so anyone
  who can reach the api can send requests through the routers, past an address
  list at their edge. `ROUTER_RELAY_ENABLED=false` turns both routes off and
  the drawer sends from the browser, as it did before this release.
- **Upgrading an SR_CONFIG deployment:** the api has to reach the router at
  `ROUTER_RELAY_HOST` (default `localhost`; the compose stacks set `router`).
  Where it cannot, every Send answers 502: set the host, or set
  `ROUTER_RELAY_ENABLED=false`. A helm deployment needs nothing: the api dials
  each router's Service in its own namespace.

## [0.57.0]

### Added

- **The Postgres pool is configurable: `DB_POOL_MAX` and `DB_IDLE_TIMEOUT_S`.**
  Both default to what the api always ran with (20 connections, each closed
  after 30 s idle), so a deployment that sets neither is unchanged. Every
  authenticated request takes a connection for the session join, so the pool
  bounds a backend's concurrency and, summed over a deployment's backends,
  what its Postgres has to admit: the fleet runs one backend per node against
  a shared instance and sets the pool per backend from that instance's
  connection budget. `DB_IDLE_TIMEOUT_S=0` keeps idle connections for the life
  of the process; the first request after an idle close pays for a new
  connection (TCP, TLS and three SCRAM legs). A value that is not a whole
  number in range refuses the boot, naming the variable, rather than quietly
  becoming the default (`readDbPoolOptions` in `config.ts`; `createDb` in
  `@sr/db` takes the same options and refuses a pool of nothing).
  `db-pool.test.ts` and `packages/db`'s `client.test.ts` pin both.
- **`DB_TLS_SERVERNAME` verifies the server certificate against a name of
  its own.** The fleet keeps its Postgres private and reaches it through a
  Cloudflare Tunnel: a cloudflared sidecar listens on `127.0.0.1:5432` in the
  pod, so `DATABASE_URL` names the loopback address while the TLS session
  still ends on RDS, whose certificate names the endpoint. For an IP address
  the driver sends no server name and Node checks the certificate against
  `localhost`, so `sslmode=verify-full` alone refuses every connection through
  the sidecar (and would accept a certificate that names `localhost`). Set, the
  driver gets `ssl: { servername }`: TLS is always on, the chain is checked
  against the trusted CAs (`NODE_EXTRA_CA_CERTS` for the RDS bundle) and the
  certificate must name exactly that host — `sslmode=verify-full` with the
  name supplied — whatever the URL's own `sslmode` says. Unset, nothing
  changes. A value that is not a DNS name (a scheme, a port, an IP address)
  refuses the boot, naming the variable, because the driver would accept it
  and every connection would then fail its name check, which reads like an
  outage. `createDb` takes it as `tlsServername`; the same two test files
  pin it.
- **`GET /health/ready` checks the database under `AUTH_MODE=enabled`.** The
  probe pinged Prometheus only, so a backend whose database was unreachable
  was Ready while every authenticated request answered 503 — the gate fails
  closed by design (`plugins/auth.ts`). It now also runs `select 1`, within
  3 s, and reports `components.database` as `ok`, `not_connected` (the lazy
  connect loop has not succeeded: Postgres unreachable, the credential
  refused, or migrations still running), `query_failed` or `timeout`;
  anything but `ok` is a 503. On the fleet's surge-first rollout that makes
  the order of a credential change mechanical: a new pod that cannot reach
  its database never replaces the one serving. With auth off the body carries
  no `database` key, as before. Give the probe a timeout of 5 s or more.
  `health-ready.test.ts` pins every state.

### Fixed

- **A connect attempt that fails closes its pool.** With auth on, the api
  retries the database every 2 s at first. An attempt can fail after it
  connected (a migration that lost a race, or one the role may not run), and
  its pool then kept that connection for the idle timeout while the next
  attempt opened another. Against a role with a connection limit of 7 a
  backend that could not migrate held all 7 within 25 s, which leaves none
  for the backends serving on the same role. Each failed attempt now closes
  its pool before the next opens one; the same backend holds none between
  attempts. `db-connect-loop.test.ts` pins it.
- **The api's log says why the database refused.** The retry line and the
  readiness warning carried the ORM's message alone, `Failed query: <sql>`,
  which reads the same for a wrong password, a database that does not exist,
  nothing listening on the address and a certificate that names another
  host. Both now carry `reason`: the driver's code and message, for example
  `28P01: password authentication failed for user "acme"` or
  `ECONNREFUSED: connect ECONNREFUSED 127.0.0.1:5432`. The readiness body is
  unchanged.

## [0.56.0]

### Changed

- **"Cache offload" reads the router's own cache series** (MAG-5087). The
  card was computed from `cache_total_hits` and `cache_total_misses`, which
  only the router's cache pod publishes, so a deployment whose routers keep
  their cache in a RESP store (Valkey, Redis) showed "cache not enabled on
  this build". It now divides `smartrouter_cache_success_total` on both
  tiers by `smartrouter_cache_requests_total` on the primary tier. Every
  router publishes those on either cache backend, from v1.5.0.

  The card keeps its meaning: answers served from a cache over cache
  lookups. It now follows the router filter as well as the chain filter,
  because each router reports its own lookups. The cache pod's counters are
  shared by every router.

## [0.55.0]

### Added

- **Decred arrived upstream** (MAG-5052). lava-specs added `dcr.json`: `DCR`
  is the mainnet and `DCRT` testnet3, which imports it. Both serve dcrd's
  JSON-RPC only. dcrd descends from btcd and shares bitcoind's method names,
  so Try-it opens on the same seven bitcoind-style defaults
  (`getblockchaininfo`, `getblockcount`, `getbestblockhash`,
  `getblockhash [800000]`, `getnetworkinfo`, `getmempoolinfo`,
  `getdifficulty`). All seven answered on a live mainnet node in the
  maintainer run on lava-specs #186. Height 800000 exists on both networks:
  mainnet is past 1,130,000, and dcrd's testnet3 assume-valid block is
  1,780,540. No keyless dcrd RPC exists, so no Decred-only defaults were
  added. The ticket-pool and treasury methods are listed without one.

  Decred has its own `decred` family. Its spec does not import BTC and serves
  no `eth_*`, so the map generator labelled it EVM through its last-resort
  fallback, as it did Kaspa and Siacoin. The ticket-pool methods only
  Decred's proof-of-stake serves now identify it.

  `decred.svg` is web3icons' `tokens/mono/DCR` glyph on the source's
  `#2970FF`. White reaches 4.32:1, so the glyph stays white. The testnet
  resolves to the same file.
  - **mainnet:** dcrdata (`dcrdata.decred.org/block/<height>`), the explorer
    decred.org links to. Its block page was watched rendering "Block #1000",
    mined 2016-02-11.
  - **testnet:** none. `testnet.dcrdata.org`, the deployment dcrdata links
    to, answers 503, as it did when the spec was written. The gap is recorded
    in the overlay.

  298 chains, 254 with an explorer, 207 primaries linking a height.

## [0.54.0]

### Added

- **Try it: a Blockbook request type** (MAG-5032). lava-specs #202 put the
  15 Blockbook `bb_*` methods in a `blockbook` add-on collection on BTC's
  JSON-RPC interface, inherited by every spec that imports BTC: 18 specs,
  including BCH, LTC, DOGE, DASH, ZCASH, Qtum, Pepecoin and their testnets.
  The drawer now offers them as a **Blockbook** request type, on routers whose
  upstream declares `addons: ["blockbook"]` and nowhere else. A router without
  one answers every `bb_*` call "No Providers For Addon".

  The tier opens on `bb_getBlockHash ["0"]`, the exact call the spec's
  `enabled` verification sends, so every node admitted to the add-on has
  answered it. The other 14 take an address, xpub, txid, block or timestamp,
  so they are marked as needing params. Each description gives the argument
  shape from QuickNode's method pages, since QuickNode is the one vendor that
  serves Blockbook over JSON-RPC.

### Fixed

- **Method names keep a plural acronym whole.** AVAX's `getUTXOs` read as
  "Get UTX Os", and NFTs, CIDs, CSRs and chain IDs split the same way, in 10
  catalog ids (Cosmos `NFTs`, Filecoin's `StateActorCodeCIDs`, …). They now
  read "Get UTXOs", "NFTs" and "State Actor Code CIDs".

## [0.53.0]

### Added

- **Siacoin arrived upstream** (MAG-5031). lava-specs added `sc.json`: `SC`
  is the mainnet and `SCT` the Zen testnet, which imports it. Both serve
  walletd's REST API only. Try-it opens on `/api/consensus/network`, one of
  eight GETs that run as-is. The 14 routes that take an address, id or height
  are marked as needing input, and the 8 POST routes are left unmarked, like
  every REST POST.

  Siacoin has its own `siacoin` family. Its paths sit under a bare `/api/`
  prefix that names no ecosystem, so the map generator labelled it EVM through
  its last-resort fallback, as it once did Kaspa. walletd's consensus and v2
  txpool routes now identify it.

  `siacoin.svg` is web3icons' `tokens/mono/SC` glyph on the source's
  `#15D47B`. White reaches only 1.96:1 on that green, so the glyph is `#111`.
  The testnet resolves to the same file. Both explorers come from the Sia
  Foundation's own explorer app, and both block pages were watched rendering
  height 1000:
  - **mainnet:** SiaScan (`siascan.com/block/<height>`)
  - **testnet:** SiaScan Zen (`zen.siascan.com/block/<height>`), which shows
    a different block 1000 from mainnet, under its "zen" badge

  The registry snapshot was refreshed, and it moved two chains. Arc Testnet's
  explorer is now Arc Explorer (`explorer.testnet.arc.io`) instead of Arcscan.
  Robinhood Chain lost robinscan, so Blockscout is its primary and hoodscan
  its second.

  The BTC Blockbook `bb_*` methods that lava-specs added in the same window
  sit in a `blockbook` add-on collection. Try-it has no tier for that add-on
  (nor for `blockdaemon`), so the drawer does not offer them and the catalog
  did not move.

  296 chains, 253 with an explorer, 206 primaries linking a height.

### Changed

- **Upstream state reads the router's own blocked gauge.** Status, the chain
  health colour, "chains fully down", the hero health and the upstream count
  read `smartrouter_csm_provider_blocked` (1 while the router sends a provider
  no traffic because none of its urls is in rotation, 0 while at least one is)
  instead of `rpc_endpoint_overall_health`, which dropped to 0 on a single
  failed request and stayed there until that same url answered again, so a
  provider with one failing url and one serving url read Unhealthy while it
  served. The block polls still decide for a provider nobody routes to. A
  backup provider appears in the gauge from smart-router MAG-4735 on; before
  that its Status comes from the polls alone.

## [0.51.1]

### Fixed

- **Errors and Transactions tabs: a picked chain's list shows its own
  requests.** With a chain or a router picked, the list narrowed its log read
  by the chain's provider names. A provider serves many chains, so another
  chain's errors or transactions at the same provider filled each read in
  seconds, and the chain asked for showed none: a 12-hour Errors list read
  2 seconds, a Transactions list 13 minutes. Where the router's log streams are
  labelled by chain and router, the list now reads only that chain's or that
  router's streams, which is exact and lets one read cover far more of the
  window; elsewhere it reads as before.
- **Transactions tab: no more "0+".** When the list hasn't read the whole
  window yet, the count says how much it covers ("in the newest 13 minutes of
  the window - load older ones below") instead of adding a "+".

## [0.51.0]

### Added

- **Availability in blocks.** Expanding a router on the Metrics page with
  Availability selected shows a block per 30 minutes on 12 hours. The top
  row, **Requests served**, is what clients got: the share of their requests
  the router answered, from the Failed requests card's counts, so a try that
  failed and was then served by another provider doesn't count against it.
  Under it, a row per provider: the share of its tries that succeeded. A
  block is 99.9% or more, 99% to 99.9%, under 99%, or no traffic (a standby
  backup wasn't asked, which isn't the same as available). Each row ends in
  its figure over the window; hovering a column lists every row for that
  half hour. Where the store has no recorded counts, the top row adds up the
  providers' tries and says so.
- **Metrics tab: a picked chain shows no Routers table.** The table compares
  routers; with one chain picked, its cards say it, and the chains list on the
  left picks between a chain's routers.
- **Metrics tab: an Availability card for a picked chain.** The same blocks
  under Traffic by provider. It follows the router picked in the chains
  list; with none picked, a chain two routers serve shows all its providers.
- `GET /api/metrics/upstream-timeline` - every upstream of one chain, a cell
  per stretch of the clock (the errors-over-time bars' grid): tries, failed
  tries, share of the chain's tries, latest-block polls, and the state they
  read as; and `served`, per cell, the clients' requests and the ones the
  router couldn't serve (`smartrouter_final_{requests,failures}:count1m`, by
  `chain` and a router's `service_name`). Six range reads whatever the count.
- **A Metrics page link opens exactly what you were looking at.** Copy the
  browser's URL and send it: the person who opens it sees the same chain,
  router, tab, time window and focus. New URL keys, beside `chain`, `router`,
  `tab` and `request`, which work as before:
  - `window` - the time window, always in the URL. A link opens with the
    sender's window and does not change the window the viewer has saved.
  - `upstream` on the Upstreams tab - the upstream in the deep-dive. Clicking
    a roster row writes it. `upstreamChain` names its chain when no chain is
    picked.
  - `upstream`, `from`, `to` on the Errors tab - the request list's upstream
    filter and exact times (unix ms). Clicking an errors-over-time bar writes
    all three, so a link shows the same failed requests, not the last 30
    minutes of whoever opens it.
  - `expand`, `tile` on Overview - the router row open in the Routers table
    and the chart picked in it.

  A change of chain or router is still a new history entry; a change of tab,
  window or focus rewrites the current one, and picking another tab drops the
  old tab's focus. A link to something that is gone opens the nearest view
  with one plain line saying why: an upstream or router no longer in the
  config, times older than the 30 days the logs keep, a window the page
  doesn't offer. Only names go in the URL, never node URLs.

### Changed

- **Errors and Transactions tabs: an opened request, redrawn.** It opens on
  what happened, in one plain sentence ("Sent to all at the same time:
  tatum and quicknode both failed (Nonce too low). quicknode's answer went
  to the client."), then the status, the error's **meaning** from the
  error-code table (it was only a tooltip on the error's name) and its
  **next step**. The tries follow as a table with how long each took; the
  one that reached the client is marked "→ client". The request's details
  sit beside them as a list - Smart Router's request ID, method, chain, time,
  customer, sizes and blocks, the blocks linked to the chain's explorer - and
  every ID there has a copy button.
  The status is a dot and a word on a plain card, without a coloured stroke
  down the left.
- **Transactions tab: a rejected transaction's hash links to its explorer
  again.** 0.50.2 left it unlinked where every node refused the transaction;
  it now links like any other hash.
- **Errors and Transactions tabs: the filters stay in view.** The list's
  header - its title, counts, filters and the ID search - sticks under the
  top bar while the rows scroll under it, and the column headers stick under
  it. Where the card is narrower than the table, the table still scrolls
  sideways and its column headers scroll with it.
- **Errors and Transactions tabs: each row shows its date.** Under the time,
  where a request with no customer showed "-", the row now shows the date,
  then the customer when the request named one.
- **Every error code explained in plain words.** All 134 entries of the
  error-code table were rewritten: the meaning is one short sentence, without
  hedging or lists of possibilities. A next step shows only when the client
  can act on it: 53 entries have none, for example a provider's server error or
  rate limit, which the router already retries elsewhere. The "it may have gone
  through" tails are gone, since the "May already be on chain" tag says it. A
  setup problem (a provider's URL or credentials, a chain with no provider) has
  no next step either: one message has to hold for every deployment.
- **Metrics page: "Requests served" no longer says "across N upstreams";
  "Retried requests" no longer says how many extra attempts each took, and
  "Failed attempts" no longer counts its chain · upstream pairs.**
- **Bar charts: a short bar is as easy to hover as a tall one.** Transactions
  over time and an upstream's errors over time open a bar's counts anywhere
  in its column, not only on the bar itself. A part of a bar that isn't zero
  is drawn at least 3 px tall, so one rejected transaction on top of hundreds
  accepted shows as a sliver instead of nothing.
- **Router row charts: P95 latency, error rate and requests start at 0.**
  Their axis padded below the data, so it drew negative ticks ("-7.00%",
  "-28 ms"); it now starts at 0 and steps on round numbers. Percentages drop
  the zeros that say nothing ("0%", "57%"), and a rate above 0 too small to
  show reads "<0.01%", never "0%".
- **Traffic by provider: hover shows the values.** Hovering the chart shows
  the time and each upstream's share (or requests per second, with the total)
  at that moment, as the other charts do. The legend lists the upstreams only:
  its window-average percentages are gone.

### Removed

- The chain drill-down's "Primary vs backup" tile: the Availability view
  has a row per provider, backups marked.

### Fixed

- **Errors and Transactions tabs: an opened request stays open.** Every 30 s
  read put newer requests on top, so the one being read slid down the page and
  off it. While a row is open the list now holds still, and a strip above it
  counts what arrived since ("12 new requests · Show"). The list keeps
  reading meanwhile, in place of 0.50.2's pause while a row is open. Picking
  another chain or router closes it, since it belongs to the list it was
  opened in.
- **Errors and Transactions tabs: the filter dropdowns' arrows.** Each filter
  drew the browser's own arrow, pressed against its right border while the
  text sat 10 px in from the left. They now draw the page's line chevron, the
  one the window picker uses, 10 px in from the right and centred, and dimmed
  while a filter has nothing to pick.

## [0.50.2]

### Fixed

- **The Metrics page keeps the previous window up while the next one
  loads.** On a window change the Routers table drew four skeleton rows above
  the previous window's rows, with a ninth skeleton column the header doesn't
  have, and the KPI cards went blank. Skeletons now appear only when there is
  nothing to show; otherwise the previous rows and values stay up, dimmed with
  the refresh dot, until the next ones land. The Failed requests card, which
  reads the logs and can land well after the others, dims on its own. A poll
  of the same window shows only the dot, so the Routers table no longer dims
  every 15 seconds.
- **The Transactions and Errors lists hold still while a row is open.** A
  poll every 30 s moved an open row down or paged it out of view; the list
  now stops reading newer rows while an open row is on screen, says so in its
  header, and reads again once the row closes or a filter, page or window
  takes it out of view.
- **Log rows carry their date.** Today's rows showed a time alone, so a list
  that spans midnight couldn't say which day a row was on.
- **A log row's chain icon sits on the chain's line**, not halfway down a cell
  that also holds the method and the transaction hash.
- **A row whose chain the logs don't name lists up to three candidates** and
  otherwise reads "One of N chains", the full list on hover, instead of every
  chain its upstreams serve - about thirty behind a shared upstream.
- **A transaction every node refused isn't linked to an explorer.** The chain
  never saw it, so the explorer's page was always "not found"; the hash stays
  to copy, and the opened row says why. A rejection still links when another
  node took the transaction or left no answer, or when the refusal says the
  chain may have it (already known, nonce too low, already in the chain).
- **An opened row shows one request ID: Smart Router's.** It was "ID" beside
  "Caller request ID", "Task ID" and "Tx ID" - the `X-Request-Id`,
  `X-Task-Id` and `X-Tx-Id` headers the router got. Behind the gateway the
  `X-Request-Id` is the gateway's own ID for every request, not the caller's,
  and "Tx ID" read like the chain's transaction id. The row now names the
  router's GUID "Smart Router request ID" and leaves the headers out, and
  Find a request no longer suggests them.
- **An opened row's block numbers link to the chain's explorer** where one has
  a proven block page, as the Routers table's do.
- **Stellar's transactions link to stellar.expert**, mainnet and testnet,
  each watched rendering a real transaction. The router writes no `tx_hash`
  for Stellar's `sendTransaction` yet; its rows link once it does.
- **A row with no customer says why**: the caller sent no `project-id`
  header.
- **The KPI cards' labels are capitalised alike:** "Successful
  retries" and "Stale responses caught" read lowercase beside the others.
- **A request still in flight names its chain.** No line of a request names
  its chain until its last one lands, and a list read meanwhile guessed it
  from the request's upstreams - every chain a shared upstream serves. The
  log agent labels each router's stream with its chain (its pod's
  `app.smart-router-chain`, the spec lower-cased); the api now keeps a
  stream's labels and takes the chain from them before guessing.

## [0.50.1]

### Fixed

- **Errors and Transactions tabs: a picked chain's list shows its own
  requests.** With a chain or a router picked, the list narrowed its log read
  by the chain's provider names. A provider serves many chains, so another
  chain's errors or transactions at the same provider filled each read in
  seconds, and the chain asked for showed none: a 12-hour Errors list read
  2 seconds, a Transactions list 13 minutes. Where the router's log streams are
  labelled by chain and router, the list now reads only that chain's or that
  router's streams, which is exact and lets one read cover far more of the
  window; elsewhere it reads as before.
- **Transactions tab: no more "0+".** When the list hasn't read the whole
  window yet, the count says how much it covers ("in the newest 13 minutes of
  the window - load older ones below") instead of adding a "+".

- **Starknet commands in Try now that failed on every node.**
  `starknet_getBlockWithTxs` and `starknet_getStateUpdate` sent
  `[{"block_id":"latest"}]`, which Juno and Pathfinder reject with "Invalid
  block id". They now send `["latest"]`. The Trace tier gets a ready command,
  `starknet_traceBlockTransactions ["latest"]`. The archive
  `starknet_getStorageAt` example reads the ETH token's name slot, which
  answers "Ether"; the old address was not a contract (MAG-4724).
- **Try now opens every tier on a command that runs as-is** (MAG-4725).
  Picking a Request Type (Regular, Archive, Debug, Trace) used to select the
  tier's first catalog entry, so every EVM Debug tier opened on
  `debug_traceTransaction`, which wants a transaction hash. The drawer now
  opens each tier on its first command marked ready to send, and a tier whose
  first command already ran keeps it. Changed: 59 Debug tiers, 48 Trace tiers
  and 8 REST Regular tiers (Arweave, Canton, Cardano, Kaspa, MultiversX,
  Stacks, Tezos, Stellar Horizon).
- **Add-on tiers open on one call, not a whole block** (MAG-4725). The EVM
  Debug and Trace tiers lead with `debug_traceCall` and `trace_call`, a few
  hundred bytes each. A block's trace is 2.3 MB on Ethereum, past the direct
  leg's body cap. The beacon Debug tier opens on `/eth/v2/debug/beacon/heads`
  (5 KB) rather than `/eth/v1/debug/fork_choice`, which dumps the whole
  fork-choice store (45 MB on mainnet) and now says so.
- **Moralis claims no ready commands** (MAG-4725). It takes its arguments in
  the query string, like toncenter (`/dateToBlock` wants `?chain=&date=`), so
  its bare GETs no longer count as complete requests. It joins the roll-call
  as a gap: its API key keeps any hint from being checked here.
- **The no-runnable roll-call covers add-on tiers** (MAG-4725).
  `no-runnable-defaults.generated.json` now lists add-on tiers with nothing
  runnable as `SPEC/iface/tier`, so the spec-drift check fails on a new one.
  Three are accepted, each with its testnet: EOS trace and VeChain REST debug
  (POST with a body, which the REST drawer cannot send), and Quai debug
  (every method takes a block argument).

## [0.50.0]

### Changed

- **One UI: the screens `DASHBOARD_NEW_UI=true` drew are the only ones**
  (MAG-4689). The flag is gone and the web no longer reads the variable. A
  deployment that left it unset gets these screens on upgrade:
  - the Errors and Transactions tabs from the router's logs (they need
    `LOKI_URL` on the api), and the Failed requests card
  - the upstream deep-dive on one time axis
  - the chains drawer, with chain and router in the URL
  - Upstreams grouped by chain, and the tooltips with an arrow
  - no subtitles under the Team, Audit log and Account titles

  The 0.27 screens are removed, and with them the Metrics page's Traffic tab,
  the Effective read p95 card, the Errors tab's Upstreams and Error types
  views, the deep-dive's QoS and selection scores, and the chain and router
  dropdowns on Metrics. `apps/web/src/legacy/` is deleted, and compose no
  longer passes `DASHBOARD_NEW_UI`. The api is unchanged:
  `/api/metrics/methods`, `/api/metrics/websocket` and
  `/api/metrics/cross-validation` have no web caller now and stay as
  documented read surfaces.

## [0.49.2]

### Fixed

- **Polymesh REST commands in Try now send working requests** (MAG-4623).
  Polymesh's REST surface had no examples. `/blocks` and `/accounts/compare` were
  marked ready but answer 400 without their query string, and the 22 commands
  that take an argument opened on a bare `{placeholder}` path. Now 35 of the 39
  GET commands open on a path that answers 200 through the router: a block
  number, a pallet item with `?metadata=true`, `v15` for a metadata version, an
  account to look up. Each also says what it returns. The other four, the
  `/experimental/.../traces` routes, are marked as not served, because the node
  refuses the unsafe RPC that block traces need. The examples were checked
  through a production router. The account examples are a mainnet validator
  stash, so the testnet keeps its placeholders for those three.

## [0.49.1]

### Security

- **Next.js 16.3.8 → 16.4.1** (the frontend image). 16.4.1 fixes two critical
  unauthenticated remote-code-execution advisories
  ([GHSA-673q-mjm6-r5xr](https://github.com/vercel/next.js/security/advisories/GHSA-673q-mjm6-r5xr):
  `use cache` functions returning typed arrays;
  [GHSA-2464-fhr4-w9xw](https://github.com/vercel/next.js/security/advisories/GHSA-2464-fhr4-w9xw):
  the Image Optimization API with SVG files) and a high-severity denial of
  service in App Router Server Actions.

## [0.49.0]

### Added

- **Every router error code in plain words, ready for the Errors page.** `@sr/shared` now
  holds a table of all the error codes Smart Router v1.6.0 knows (133, plus `UNKNOWN_ERROR`).
  Each one says where the error comes from (the request, the chain, a provider, the router,
  or unclear), what it means, and what the customer can do, and carries two tags: whether the
  router tries another provider, and whether a transaction may have gone through anyway.
  `explainRouterError(name)` looks one up. The rules, and what R&D still has to confirm, are in
  [`docs/ERROR-CODES.md`](./docs/ERROR-CODES.md).
- **An opened request reads as a breakdown, on the Errors and Transactions tabs.** Three
  parts:
  - **Request:** method, chain, time, duration, ID, sizes, the requested block and the
    router's latest block.
  - **Tries:** one line per try at a provider: result, time, the error by name and its
    source (Request, Chain, Provider, Router or Undetermined). The router's code and the
    provider's message are on hover, shown inline only when the source is undetermined.
  - **Response:** returned by, status, retries and the next step.

  Each error is stated once, on the try it happened on. Orange marks what was returned to
  the client. A failed transaction that may still have gone through says "May already be on
  chain". A requested block ahead of the router's latest gets a note. The Errors tab no
  longer names the returned error twice, and a look-up no longer repeats the request's ID.

### Changed

- **On Metrics, the menu folds to its icons beside the chains drawer.** The
  menu and the chains list used to sit side by side and take 492 px
  together, which pushed the Routers table's Error rate and Status columns
  off a 1440 px screen. Now the menu is a 64 px strip of icons there (308 px
  with the drawer), and each icon shows its name on hover. "Expand menu" at
  the top of the strip opens the full menu for that visit, and "Collapse
  menu" folds it again. Clicking Metrics or the logo also folds it, and every
  visit to Metrics starts folded. Other pages keep the full menu. Only the
  0.28 screens (`DASHBOARD_NEW_UI`) have the drawer; the 0.27 screens look as
  before.
- **The chains drawer's footer says only the window** ("Last 30 minutes").
  "· problems first" is gone; the rows are still sorted that way.

## [0.48.0]

### Added

- **Metrics (0.28 page): which provider took a chain's traffic.** With a
  chain or a router picked, a "Traffic by provider" chart shows each
  upstream's part of that chain's traffic over the window - its share at
  every moment, or its requests per second - drawn like the Overview's
  "Requests per chain". A failover shows as one upstream's band handing over
  to another's. The relay cache's part is its own layer, and past the five
  biggest upstreams the rest are summed into "Other". The counts are the
  requests the router sent, so a retried request counts at every upstream it
  reached. New route `GET /api/metrics/upstream-mix`: one range read, the
  per-upstream read the Overview already makes, scoped to the chain.

### Fixed

- **A branch whose name has a `/` gets its images tagged.** The branch
  suffix on the image tags was the raw branch name, so `feat/x` made
  `<version>-feat/x`, which is not a valid reference: the `publish` job failed
  after both arm64 smokes had passed, and the branch's images were left
  untagged. Any character a tag can't hold now becomes `-` (`<version>-feat-x`),
  the way the branch's layer-cache tag already did; the suffix is cut at 100
  characters. Branch names that were already valid tags keep the same tags.

## [0.47.1]

### Changed

- **The Transactions and Errors lists read only what is new when they poll,
  and the viewers of one list on an api process share its read** (MAG-4574).
  A read of the router's logs costs Loki the whole stretch it covers, whatever
  its filters match: on a busy deployment a 30-minute Transactions poll
  scanned gigabytes, several times that with the reads of each request's
  other lines, for every viewer every 15 s. A list on the page window now keeps its last read on the api, and
  the next poll runs the line filters only from a minute before where that
  read ended, merges what they find by request, and reads the rest of a
  request's lines only when it is new or its lines can still come: rows,
  `more` and `nextBefore` are what a read of the whole window gives. The
  window is still read whole on first use, every 10 minutes, and when the
  values file changes. One read per list runs at a time on a process, and its
  answer is kept 15 s, a range that ended over a minute ago 5 minutes, a read
  Loki didn't answer 30 s. The lists poll every 30 s instead of 15 s; after a
  read the logs couldn't answer they wait 60 s, then twice as long each time
  up to 5 minutes. The Errors tab's "Still failed" note counts the list's own
  rows rather than reading the logs a second time, so it stops when the list
  does, and on exact times, which the cards don't cover, it is left out. The
  read of a few requests' other lines may return as many lines as a read of a
  hundred, so a request with many tries isn't cut short.

## [0.47.0]

### Changed

- **A panel polls as often as its window can show a change** (MAG-4573).
  Every panel re-read every 15 s whatever the window, so a week-long view
  re-read its whole week four times a minute for a chart that draws a point
  an hour, and one Metrics Overview tab cost 149-177 store reads a minute at
  any window. A metrics read now polls every 15 s up to 1h, every minute at
  3h, 6h and 12h, every 5 minutes at 1d and 3d, and every 15 minutes from 7d
  (`pollMsFor` in `lib/poll.ts`), never further apart than its chart's step;
  a caller's longer interval still wins. The same tab now costs about half
  as many reads at 3h and a third from 1d up; the rest are reads without a
  window, which keep their own pace, as do the log lists.
- **A page nobody uses polls slower after 10 minutes and stops after an
  hour** (MAG-4573). A tab left open on a screen nobody touched re-read
  every panel for as long as it stayed open. Now ten minutes with no
  pointer, key, wheel, touch or focus on the page make every poll four
  times slower, and an hour stops them: the Refresh icon turns amber, with a
  "Paused" pill beside it wherever the header has room for the whole word,
  its tooltip saying why and how to resume. The first activity after either
  re-reads every polling panel once, keeping the numbers on screen while
  they reload, and resumes the normal pace. The standalone page, made for
  shared and wall screens, never slows or pauses. A hidden tab still polls
  nothing.

## [0.46.1]

### Changed

- **The metrics routes answer every viewer from one snapshot per route and
  query** (MAG-4572). Each request ran its route's whole read set: one
  Metrics Overview tab of the 0.27 screens costs 149-177 store reads a
  minute, and N viewers N times that. Mimir caches no instant query, and the
  client's 10 s answer cache sits under the 15 s poll, so a lone viewer never
  reused it and two viewers shared a read only when their polls landed
  within 10 s of each other on the same pod. Now every `/api/metrics/*`
  route but `/query` and `/reads` keeps its answer for a TTL set by its
  window: 15 s up to 1h, 60 s for 3h-12h, 5 minutes for 1d-3d and 15 minutes
  from 7d, never more than a chart point of the window. An answer carrying
  health, a latest block or another figure about now, and the Errors tab,
  is kept a minute at most; routes without a window 15 s, and the topbar's
  pulse 30 s. Past its TTL an answer is still served, up to twice that age,
  while one background refresh runs, and every caller of a query shares one
  read. A refresh during which the store refused a read comes back with
  empty fields, so it never replaces a good answer still within twice its
  TTL; the key waits 5 s before the next read, and with no good answer left
  the degraded one is kept only that long. `Age` says how old an answer is;
  the payloads are unchanged. The snapshot is per process and holds at most
  256 answers.
  `METRICS_SNAPSHOT_TTL_MS` (default `15000`) sets the shortest TTL, and `0`
  turns the snapshot off.

## [0.46.0]

### Changed

- **A request looked up by an ID from smart-router v1.6.1 or later is read
  in its own minutes, not across the page's window** (MAG-4575). Such an ID
  carries the unix second it was minted in its top 32 bits, so `GET
  /api/requests/:guid` and `GET /api/transactions/:guid` read from a minute
  before that second to 5 minutes after, whatever range they are asked for,
  and answer from that read once it holds the request's `relay_end`. Before,
  every look-up read the whole range, because a request's 5 to 40 lines
  never fill the read's limit, and "Search the last 30 days" read a month:
  720 hour-long splits in Loki, terabytes of logs on a busy deployment,
  from one click and again on every load of a `?request=` link. The 5
  minutes hold the router's longest default processing budget, 3 minutes.
  A link to a request now finds it whatever the page's window. When its
  minutes don't hold the request, the range is read as before, except a
  30-day one: about 0.06% of an older router's random GUIDs decode to a
  plausible second, and the range still finds those. For a v1.6.1 ID the
  look-up no longer offers "Search the last 30 days"; it says which second
  the ID dates the request to and that the logs around then don't have it
  either. Other IDs keep the button, and a transaction hash or a caller's request id
  reads the range as before.

## [0.45.0]

### Changed

- **Chart range reads end on a step boundary, so a cache can answer a
  poll** (MAG-4571). Every Prometheus range read behind a chart (overview,
  dashboard, chain detail, the Upstreams deep-dive, the errors trend) ended
  on the current second, so no two polls asked for the same window: the
  api's read cache never matched one, and Mimir's results cache, which keeps
  a range read only when both ends are multiples of its step, stored none.
  Each read now ends on the last step boundary at or before now
  (`alignedBounds`). Once its newest point has settled (its end three
  minutes old: raw samples land late, and the ruler writes recorded series a
  minute or two behind), its answer is reused for its step, five minutes at
  most, rather than for the 10-second `PROMETHEUS_CACHE_TTL_MS`; before that
  it keeps the 10 seconds, so a chart's newest point and a just-closed error
  bar are read again until their samples are in. A refused refresh is
  answered from the last good read for 60 s past its reuse. Mimir
  recomputes only an aligned read's newest 10 minutes: about 67% of a
  30-minute read comes from its cache, 94% at 3 hours, 97% at 6 hours. The
  cost is that a chart's newest point is up to one step old: 15 s on the
  30-minute default, 10 minutes at a day, 4 hours at 30 days. Instant reads
  are unchanged, and `PROMETHEUS_CACHE_TTL_MS=0` still keeps every read
  live.

## [0.44.1]

### Fixed

- **Long windows no longer stall the shared log store** (MAG-4465). The
  Failed requests card and the Errors and Transactions lists read the raw
  router lines over the whole window, and a line filter doesn't make that
  cheaper: Loki opens every chunk of the router's streams. On a busy
  deployment 14 days is hundreds of gigabytes, and such a read can pin a
  shared Loki and time out every tenant's alert rules.
  - The **Failed requests** card reads the counts the fleet Loki's ruler
    records once a minute (`smartrouter_final_failures:count1m`, the
    server-errors alert's count): about a second for a month. A router on a
    chain other routers serve now gets its own count. Where the recorded
    counts start inside the window the card says since when. Without them
    it counts the raw lines as before, for a window light enough to read in
    one go, and says so for a heavier one.
  - The **Errors** and **Transactions** lists read at most 4 GB of logs per
    read, weighed first from Loki's index: a range within that is read
    whole (a small deployment's month), a heavier one from its newest part
    (about half an hour on a busy deployment), and **Load older** reads on.
    An empty part says it is a part.

## [0.44.0]

### Added

- **Transactions and Errors tabs: the router's newer `relay_end` fields**
  (MAG-4459). smart-router adds optional fields to its `relay_end` event, each
  absent when unknown, so an older router's events read as before. The tabs
  now use them:
  - **Customer:** a column and a filter on both tabs, from the caller's
    project id; "—" when a request carried none.
  - **Failed on chain:** on the Transactions tab, a transaction whose send
    reply says the chain ran it and it failed (`tx_status: "failure"`, so far
    Sui's) is its own red result, with the chain's error in its details. It
    counts as failed in the cards and the success rate; a `success` stays
    Accepted.
  - **Transaction hash:** shown shortened on the Transactions tab, to copy,
    and linked to the chain's explorer where its transaction page was watched
    rendering a real transaction: 15 chains, listed in `docs/CHAINS.md`
    (`explorerTxUrl`). Other chains show the hash without a link.
  - **Find a request** also takes a transaction hash or the caller's own
    request id (`X-Request-Id`), up to 128 plain characters. A value several
    requests carry, such as a transaction sent again, shows the newest and
    says how many there are.
  - **Details** add, where the router wrote them: the caller's ids, the
    request's and the reply's size, the block a request named and the
    router's latest block, and each try's own JSON-RPC error code from the
    node.

## [0.43.3]

### Changed

- **A release is tagged only after its arm64 images boot, and `latest`
  never moves backwards** (MAG-4511). The build pushes each image by digest,
  with no tag; the `smoke-arm64` job pulls that digest on an arm64 runner,
  and only once both smokes pass does a `publish` job create the version tag
  (`<version>-<branch>` and `<major.minor>-<branch>` on a branch). Before,
  every tag existed before the smoke started, so an arm64 image that failed
  to boot was already pullable under its release tags, and its version was
  burned. Now a failed smoke publishes nothing and the version stays free.
  On main, `tag-release` cuts the `v<VERSION>` git tag and then points
  `latest` and `<major.minor>` at the highest `v*` release tag rather than at
  its own build, re-reading the tags until they hold still. Main commits
  build in parallel, so before, of two merges minutes apart, the slower build
  took `latest` back to the older release. The version tag is also checked
  again, for both images before either is tagged, seconds before it is
  created, so two overlapping runs with the same `VERSION` cannot both
  publish it; a re-run that finds its own digest there passes.

## [0.43.2]

### Changed

- **Images build and publish in a fraction of the time** (MAG-4483). The
  `build-and-push` workflow built each image for `linux/amd64` and
  `linux/arm64` by running the whole install-and-compile stage twice, and
  the arm64 copy ran under QEMU: `next build` took 313 s there against 37 s
  native, the api's tsc builds 139 s against 14 s, so a push waited 5 to 9
  minutes on an image whose native build work is under a minute. Both
  Dockerfiles now build on `$BUILDPLATFORM` (the output is plain JS; the api
  has no native module and the web never loads sharp, pinned by
  `images.unoptimized`) and keep their runtime stages free of `RUN`, so one
  build stage serves both architectures and the workflow sets up no QEMU.
  The install layer is keyed on the lockfile and the package manifests
  alone, so a code-only commit reuses it. The layer cache moved from the
  Actions cache, which sat at its 10 GB cap and evicted these blobs between
  runs, to GHCR: main writes `…/<image>:buildcache`, a branch writes its own
  `buildcache-<branch>` tag and reads both, and a failed cache export no
  longer fails the build. A newer push to a branch cancels the run it
  supersedes; on main every push builds in its own group, so quick merges
  never cancel each other. A `smoke-arm64` job starts each arm64 image on
  an arm64 runner after the push and waits for its health endpoint, and the
  web's for its first page; the release tag waits for both. The images are
  published before the smoke runs, so a failure turns the run red and
  leaves the release untagged, not unpublished. The api runtime image is a
  `pnpm deploy` production tree, 237 MB instead of 415 MB, with `files` in
  the package manifests deciding what ships; it has no devDependencies, so
  `NODE_ENV=development` (the dev-only `pino-pretty` log transport) is for
  the dev stack, not the published image. The web image drops the sharp
  binaries Next traces for the build host, about 39 MB on each
  architecture. The image layout (`apps/api/dist/main.js`) is unchanged.
  Measured on the runner with a cold cache: backend step 43 s, frontend
  step 70 s, the whole run 1m36 against 8m34.

## [0.43.1]

### Fixed

- **Charts on 5-minute to 1-hour windows were empty.** Those windows draw a
  point every 15 or 30 seconds, and every rate-based chart took its rate over
  that one step. A rate needs two samples, and a 15-second range holds one
  scrape at most, so the store answered nothing: on the default 30-minute
  window the Metrics page's expanded router rows, the Upstreams tab's latency
  and volume, and the Overview's charts read "No samples". At 30 seconds
  (the hour) some series dropped out the same way. A rate is now never taken
  over less than a minute (`rateRange` in `promql/builders.ts`); a chart still
  draws a point every step, each covering the minute before it. Both UIs.
- **Error and volume points add up to the counter.** A count per point (the
  Overview's and the Errors tab's errors, a hotspot's trend, an upstream's
  volume and error bars) reads m steps and one scrape (`countRangeSec`): 60 s
  at a 15-second step, 75 s at 30 s, the step and 15 s from a minute up. Each
  counter step then lands in exactly m points at 1/m each, whatever the phase
  of the scrape clock, so the points sum to the counter's delta; they are
  rounded only where m is 1. Before, a quiet chain's or upstream's errors
  read wrong per series: at a 15-second step rounding hid them, at 30 seconds
  they doubled, and on the 3- and 6-hour windows `increase()` over the step
  dropped or overcounted them. The errors-over-time bar still filling reads
  only its own seconds, not the minute before it.
- **Upstreams tab, without `DASHBOARD_NEW_UI`: the Request volume tooltip**
  says what the chart draws, the requests served per point (per 15 seconds
  on half an hour, per 10 minutes on a day), not per second. The `rps`
  beside the title is per second.

## [0.43.0]

### Added

- **Transactions tab: transactions over time** (MAG-4461). A chart between the
  cards and the list counts the page window's transactions, a bar per stretch
  of the clock (10 minutes on an hour, longer on days), each bar split by
  result in the list's colours: Accepted, Rejected, Router error, Unknown, and
  Failed on chain where the send reply says the chain ran the transaction and
  it failed. Router error is striped and Failed on chain lighter, as both share
  the list's red. Hover a bar for its counts; the legend adds up the window.
  The counts come from the store's per-minute series
  `smartrouter_transactions:count1m`, which the fleet's Loki ruler records in
  each tenant's org. They run about two minutes behind, so the newest minutes
  are counted from the router's logs, and a bar says so when the logs don't
  answer. A store with the fleet's ruler (it records
  `smartrouter_final_requests:count1m` too) and no transactions recorded
  shows none: the whole window is never counted from Loki there, as sparing
  that read is what the rules are for. Only a store without the ruler, such
  as a standalone install, has the whole window counted from the logs, and a
  store that doesn't answer the check says the chart can't be read. A result
  is mapped by one function the list's rows use too, so the chart and the list
  can't disagree. A chain or a router narrows it: on a chain several routers
  serve, the recorded counts tell a router's own apart by its `service_name`,
  and the logs, which can't, say so. `GET /api/transactions/over-time`.

## [0.42.0]

### Added

- **Transactions and Errors tabs: links to a request** (MAG-4458). Opening a
  row puts its request in the page's URL (`?request=<id>`), and so does
  finding one by ID; closing it takes it out, and picking another tab drops
  it. A link with it opens that tab's look-up on the request, so a reload
  keeps it and a link can be shared. Each opened row also has **Logs ↗**: the
  request's own lines on the Grafana logs board, searched by its ID, from a
  minute before it started to a minute after it ended. It shows only where
  the board's Grafana is set (`DASHBOARD_GRAFANA_URL`), as "View full logs"
  does.
- **Transactions tab: two filters.** The result (Accepted, Rejected, Router
  error, Unknown) and an upstream the transaction went to, each with its
  count, next to the method and the error type.
- **Errors tab:** the error type filter also matches the request's own error
  code from `relay_end`, not only its tries'. A write the router couldn't
  settle carries its code on the request (`NODE_GATEWAY_TIMEOUT`, say) even
  when no try failed, and was in no error type. The code is shown beside the error the client got, and
  `GET /api/error-requests` returns it as `errorCode`.

### Fixed

- **Errors tab: a write the router couldn't settle** is no longer a red
  "Router error". The Transactions tab calls the same request "Unknown": no
  upstream gave a definite answer, so the router can't tell whether the
  transaction reached a node. The Errors tab now says the same, in grey and in
  the same words, and shows the "transaction status unclear" reply the client
  got. Its result is `write-unknown` in `GET /api/error-requests`. The Failed
  requests card still counts it: by the server-errors alert's definition it
  is a failed request. The tab's other grey result, a request whose end isn't
  in the logs, is now called "No end logged".
- **Transactions and Errors tabs:** the empty list and the "No end logged"
  details no longer say the router must log at `info`. smart-router v1.6.1
  and later write `relay_end` at every log level; only an older router needs
  `info`.

## [0.41.0]

### Added

- **Incidents:** a **Report incident** button in the top bar sends a report (Critical, High, Medium or Low) to the deployment's own inbound webhook in Magma's on-call system, which routes it by severity; Critical calls the on-call engineer. Off unless `INCIDENTS_ENABLED=true`. With accounts off anyone who reaches the dashboard may report; with them on the reporter is the signed-in user, audited as `incident.reported`. A retry never files twice, Critical calls at most once an hour, and two limits keep a flood off the on-call system's shared budget. See `docs/INCIDENTS.md` (MAG-4403).

## [0.40.0]

### Added

- **Transactions and Errors tabs: smart-router's `relay_end` event**
  (MAG-4422). From smart-router #543, a router ends each request in one
  `relay_end` line, written at every log level, and stops writing `relay
  finished`, `failed getting responses from RPC endpoints`, `write outcome
  unknown` and `failed processing responses from RPC endpoints`. The tabs,
  the request look-up and the Failed requests card read those lines, so on
  such a router they lost the end of every request, and showed nothing at
  `warn`. A request that has a `relay_end` is now read from it alone: its
  chain, method, outcome and every try, with the router's code, verdict,
  words and timings, and the upstreams the consistency check passed over.
  Each tab also finds requests by the event, next to the old lines, so a
  window across an upgrade reads both shapes. The failed count adds the
  event's failed requests to the old lines, with the server-errors alert's
  definition: parsed, not a subscription request, and an outcome of
  `no_answer`, `write_unknown`, `rejected_before_dispatch` or
  `router_error`. Two things the old lines could not show: a Cosmos node's
  refusal inside a normal reply is read from the event's `tx_code`, and a
  transaction submitted over a WebSocket subscription (Substrate's
  submit-and-watch) is a row.

## [0.39.1]

### Fixed

- **Metrics:** the recorded reads follow the fleet store's second generation
  of recording rules, `…:rate2m15s`. The first (`…:rate2m`) was phase-biased
  on sparse counters: the routers report every 15 s, a counter step sat
  inside a two-minute window for 105 s, and the one-minute evaluation grid
  hit that span once or twice depending on how the scrape clock met the
  ruler's — a busy series averaged out, a quiet method, provider or chain
  counted every step at 57 % or 114 % of raw at every window. A 2m15s window
  lands every step in exactly two evaluations at half each: measured within
  0.1 % of the exact counter delta on quiet and busy routers alike. The read
  math is unchanged. Because the exactness assumes the 15-second scrape, the
  api's probe now also measures the raw sample spacing and reads raw on a
  store that scrapes at another interval (`GET /api/metrics/reads` reports
  `scrapeSec` and the reason `scrape`). The renamed series start with no
  history, so every window reads raw until the ruler or a backfill covers it
  (MAG-4393).

## [0.39.0]

### Added

- **Pepecoin arrived upstream** (MAG-4391). lava-specs added `pep.json`:
  `PEP` is the mainnet and `PEPT` the testnet. Pepecoin is a Dogecoin fork
  whose spec imports `DOGE`, so it inherits Dogecoin's JSON-RPC surface and
  its runnable defaults. It adds `estimatefee` and `getcoincount`, and
  disables five Dogecoin methods: `getblockfilter`, `getchaintxstats`,
  `getindexinfo`, `submitpackage` and `testmempoolaccept`.

  `pepecoin.svg` is reduced from the badge in Pepecoin Core's own
  `share/pixmaps`, because web3icons' `PEPE` is the unrelated ERC-20. The
  testnet inherits it. Both explorers are curated, and both block pages were
  watched rendering height 1000. Each one's genesis page shows the hash the
  spec verifies as its chain-id:
  - **mainnet:** Peppool (`peppool.space/block/<height>`). PepeBlocks, which
    pepecoin.com lists first, puts a Cloudflare challenge in front of headless
    browsers, so its block page could not be watched.
  - **testnet:** Pepeblocks Testnet (`testnet.pepeblocks.com/block/<height>`)

  The registry snapshot was not refreshed, so no other chain moved.

  294 chains, 251 with an explorer, 204 primaries linking a height.

## [0.38.1]

### Removed

- **Metrics:** the recording-rules notice above the Metrics tabs, in both UIs.
  It told the viewer whether the store has the rules, whether they are behind,
  and how far their history reaches — detail for whoever runs the store, not
  for someone reading the page. Reads are unchanged: each window still picks
  recorded or raw series by the same policy, and `GET /api/metrics/reads`
  still reports which case a deployment is in (MAG-4353).

## [0.38.0]

### Added

- **Metrics:** a store without the recording rules gets the raw reads it had
  before 0.36.0, window by window, and is told so. The api's probe measures
  how far back the recorded series reach as well as how old the newest sample
  is, and a window reads recorded only while that history covers it (twice
  the window for a read with a prior-window delta): rules added an hour ago no
  longer undercount a three-day window — it reads the raw query, byte for
  byte, until the history catches up. `GET /api/metrics/reads` reports the
  state (`off`, `unprobed`, `absent`, `stale` or `fresh`, the sample age, the
  history, and which windows read recorded). The Metrics page shows a notice
  when the store has no rules, when they are behind, or while their history
  is shorter than a window the page offers, linking to
  `docs/RECORDING-RULES.md` — the rules file to copy into any Prometheus or
  Mimir, the math behind each read, and the measured deviation (MAG-4348).

## [0.37.1]

### Fixed

- **Upstreams:** the endpoint sheet no longer cuts off its right side. When an
  upstream's addresses were long, the status tags, the Edit button, the copy
  buttons and the Authentication box ran past the sheet's edge and were cut.
  The cause: the sheet body is a grid, and a grid's automatic column grows to
  the widest line that can't wrap - here, one upstream's addresses joined on
  one line. The column is now exactly the sheet's width (`minmax(0, 1fr)` on
  the shared `.gw-sheet__body` and on the sheet's inner lists). Each address
  has its own line and wraps when it is too long, and on a narrow window the
  status tags move under the upstream's name. Fixed in both UIs.

## [0.37.0]

### Added

- **Try it:** GraphQL endpoints get a console. A router serving a chain over
  the `graphql` interface (Sui, smart-router#480) shows **Try now** on its
  Upstreams rows, where it showed nothing before. The method catalog carries
  each root field the spec declares, with an example query: 26 of Sui's 37 run
  as they stand, and the other 11 show where their argument goes
  (`<transaction digest>`). Every example was sent to Sui's public GraphQL
  endpoints on mainnet, testnet and devnet. The query box shows the query laid
  out one field per line and sends it as `{"query": …}` on one line, so the
  curl, Python, Go and JavaScript snippets stay readable. A JSON body pasted
  into the box goes as written, which is how to send `variables`. A response
  carrying GraphQL `errors` reads as a failure, although the server answers
  it with HTTP 200. Through the router, pinned to an upstream, and direct to
  the upstream all work.

## [0.36.0]

### Added

- **Metrics:** windows of 3 hours and up read the fleet store's recorded series
  (`promql/recorded.ts`: the Mimir ruler's two-minute rates of the request
  counters, the two latency histograms and the upstream relay counters, summed
  per chain and router) instead of scanning the raw families — a per-chain p95
  over seven days reads about a tenth of the raw bucket series, and the
  upstream roster's reads over the endpoint histogram shrink about as much.
  Narrower windows stay raw and exact, and chart lines switch only from 12
  hours up, where a chart point is a two-minute average over the step rather
  than an instantaneous rate. The api probes the series' freshness on
  the first metrics request and once a minute after it, and reads raw while
  they are missing or older than five minutes, so a store without the rules
  (or a ruler that stopped) is slow again, never wrong. `METRICS_RECORDED_FROM`
  moves the floor or holds a tenant on raw (`never`); the `?router=` scope
  reaches the recorded names. The per-method latency quantile, the small
  counter families (consistency, retries, node and classified errors, cache,
  cross-validation) and every gauge keep reading raw (MAG-4339).

### Fixed

- **Metrics (0.27 page):** on a window change the Routers table drew four
  skeleton rows above the previous window's rows, with a ninth skeleton
  column the table does not have, and the hero cards blanked. Skeletons now
  appear only with no rows to show; otherwise the previous window's rows and
  cards stay up, dimmed, with the refreshing dot, until the next ones land
  (MAG-4339).
## [0.35.5]

### Changed

- **Tests:** every database-backed test loads its pglite from a snapshot of
  the migrated data dir, built once and cached under `node_modules/.cache`,
  instead of running `initdb` and every migration itself. A fresh instance
  costs about 0.3s rather than 1.4s, which takes the api suite from about
  5.5 minutes to under 3 on the CI runner (MAG-4318).
- **CI:** the Quality Gate runs vitest with one worker per CPU
  (`VITEST_MAX_WORKERS=$(nproc)`) instead of vitest's default of one fewer,
  which left a quarter of the 4-vCPU runner idle through the test step
  (MAG-4318).
- **Tests:** the api suite hashes fixture passwords at bcrypt cost 4 through
  a test-only `setPasswordCostForTests()`; production stays at cost 12, and
  the setup test that asserts the stored cost keeps asserting 12
  (MAG-4318).
- **Tests:** database-backed tests in one file share a pglite instance that
  is truncated between tests (sequences restart), instead of opening one
  per test; a test that watches its SQL still gets a private instance. With
  the three changes above, the api suite runs in about a minute on the CI
  runner, down from about 5.5 (MAG-4318).

## [0.35.4]

### Fixed

- **Metrics:** the HeroPanel summary (`/api/metrics/dashboard-summary`) issues
  its eighteen Prometheus reads in one round instead of four — the optional
  families' presence probes no longer gate their reads, and the retries and
  cache pairs no longer wait their turn — so a call costs its slowest read
  rather than the sum of four. The output contract is unchanged: an absent
  family still reads null and `emitted:false` (MAG-4322).

## [0.35.3]

### Fixed

- **Try it:** the method catalog follows lava-specs again — it was one method
  behind within minutes of #250: NEAR's `next_light_client_block` no longer
  carries the "needs an argument" mark, because lava-specs (64dcd8b0,
  2026-10-14) moved its block parsing from a canonical block argument to the
  default parser with block-hash paths. Nothing was added or removed, and the
  explorer and runnable roll-calls are unchanged. 292 chains, 249 with an
  explorer, 202 primaries linking a height (MAG-4329).
## [0.35.2]

### Fixed

- **Try it:** the method catalog is back in sync with lava-specs, which the
  drift check had been failing on. SEI's REST and gRPC surfaces gain their
  archive collection — a historical block on each, marked as needing an
  archive node — after the archive rules were extended to them upstream
  (MAG-4282). TON's v3 REST gains `/account`, `/wallet` and
  `/balanceChanges`, and `/decode` is offered as a POST, as the spec now
  declares it (MAG-4180). Nothing was removed and no runnable default was
  lost; the chain map and explorer catalog did not move. 292 chains, 202 of
  249 primaries linking a height (MAG-4324).

## [0.35.1]

### Fixed

- **CI:** the main build tags each release it publishes (`v<VERSION>`, once
  both images are pushed), so "Validate version was bumped" has a tag to
  compare against — with none in the repository it passed every merge. The
  registry check behind it now lowercases the image path (the org name's
  capitals made `docker manifest inspect` fail on the reference, which the
  step read as "proceed") and fails on anything but "no such manifest"
  (MAG-4314).

## [0.35.0]

### Fixed

- **Metrics:** the overview reads its per-chain latency, health and throughput
  as one grouped series each, joined on the chain label, instead of three reads
  per chain plus a second copy of the trend, and issues every read in one round.
  A 40-chain deployment goes from about 200 Prometheus reads per call to about
  30, so the per-chain panels stop timing out into empty rows (MAG-4294).
- **Metrics:** the Routers table and `/api/metrics/chains` read their
  chain-level figures as seven grouped series — one row per chain, plus one
  row per (chain, scrape target) for the routers the collector tells apart —
  instead of eight reads per router. A 44-router deployment goes from about
  350 Prometheus reads per call to at most 15, so rows stop timing out into
  "unknown" and zeros (MAG-4295).

### Changed

- **Topbar:** the health badge and live RPS poll a dedicated
  `GET /api/metrics/pulse` — router health, upstream health counts and the
  current client RPS in six Prometheus reads — instead of the full overview
  payload every 30 s on every page (MAG-4296).
- **API:** identical Prometheus reads in flight at the same moment share one
  request, and a successful answer is reused for `PROMETHEUS_CACHE_TTL_MS`
  (default 10 s, under the 15 s panel poll; `0` keeps every read live).
  Failures and the readiness probe are never kept (MAG-4297).
- **Per-router scoping finds its label.** `ROUTER_SCOPE_LABEL` is unset by
  default; the api resolves it on first use to the first of `router`, `service`
  the store reports router values for, and remembers it. The fleet's collector
  stamps `router`, so the Routers table attributes a chain served by several
  routers per router instead of marking every such row `shared`, the router
  filter appears, and `?router=` scoping works — without per-deployment config.
  A bare Prometheus Operator install keeps working on `service`. An explicit
  `ROUTER_SCOPE_LABEL` still wins; the boot refusal for a `METRICS_SCOPE_LABEL`
  that collides now covers both candidates (MAG-4303).

## [0.34.2]

### Added

- Optional **Advanced → Grafana** sidebar link, configured per deployment by
  `DASHBOARD_GRAFANA_DASHBOARD_URL` at runtime (MAG-4241). Empty, whitespace-only and invalid
  URLs hide the section. Valid HTTP(S) URLs open unchanged in a new tab, including
  their time range and Grafana variables. The existing logs URL is independent.

## [0.34.1]

### Fixed

- **Metrics:** Uptime column replaced by Status (Operational / Unhealthy /
  Unknown) from the router's live health check and recent block polls;
  request success rate kept as history. Configured upstreams remain visible
  when health data is missing, with a warning and reason. The header reports
  unhealthy and unknown upstream counts without a separate roster request.
  Health windows follow the chain block rate, including slow chains; a reset
  health gauge without recent success evidence cannot falsely show recovery.

## [0.34.0]

### Removed

- **The unused `/dashboard` page.** It was not in the sidebar and nothing
  linked to it, so it was reachable only by typing the URL. The page and the
  components only it used are gone, and `/dashboard` now answers 404. The api
  endpoint behind it stays (`/api/metrics/dashboard`), with no web consumer.

## [0.33.1]

### Fixed

- **Seven Dependabot alerts** (MAG-4271). Both packages are transitive.
  `pnpm.overrides` in the root `package.json` now sets a floor for each one,
  capped at its current major:
  - `fast-jwt` 6.2.4 → 6.3.4, used by `@fastify/jwt` to verify the api's
    Bearer tokens. It fixes six advisories: GHSA-ww5h-9m49-7xx4 (critical: an
    incomplete patch of CVE-2026-34950 re-enables RSA→HS256 algorithm
    confusion), GHSA-g3jj-5cmm-3hxx (a raw public JWK is treated as an HMAC
    secret), GHSA-8wpc-h4q6-8fxv (an empty or null key accepts unsigned
    tokens), GHSA-5hjw-83fp-phq9 (claim validators are skipped when the
    payload is a JSON array), GHSA-687g-22h4-j4w4 (`clockTolerance: Infinity`
    skips `exp` and `nbf`) and GHSA-x937-hj6v-793p (the verifier cache accepts
    expired tokens that have no `iat`).
  - `fast-copy` 4.0.3 → 4.1.2, used by `pino-pretty` for the api's dev-mode
    logs. It fixes GHSA-jggr-w7fw-pc2j, where copying deeply nested values
    exhausts the stack.

## [0.33.0]

### Added

- Chain catalog: Katana and Bokuto, Qtum mainnet and testnet, with chain icons
  and verified block explorer links. Updated Sui interface metadata and the
  TON method catalog to match lava-specs. 292 chains, 249 with an explorer,
  and 202 primary explorers linking a block height.

## [0.32.2]

### Fixed

- **A protocol error is counted once in the error splits** (MAG-3847). The
  router books a protocol error on an attempt it also counts as failed, and
  the dashboard derives transport failures as `total − success`. So once a
  router emits `smartrouter_protocol_errors_total` (MAG-3536, smart-router
  PR #426), the upstream panel's error split and the errors page's class
  split would each show a protocol error twice: once as a protocol error and
  again inside transport. Transport is now `total − success − protocol`, so
  the three classes are disjoint, and N dropped connections show as N
  protocol errors rather than 2N split half and half. On a router that does
  not emit the family yet, nothing changes.

  The upstream panel's tooltip now says what each class holds:
  - **protocol errors:** refused, reset or dropped connections, cut-off or
    invalid bodies, and timeouts;
  - **transport:** 5xx and 429 answers, and gRPC failures that carry no
    status;
  - **node errors:** error replies, and on gRPC any non-OK status,
    including UNAVAILABLE.

  Protocol errors are counted from the first one on each series. The router
  creates a series on its first error, and a plain `increase()` would drop
  that error and leave it under transport. This happens on the first
  incident per upstream and method after every router restart.

## [0.32.1]

### Fixed

- **Four Dependabot alerts** (MAG-4174). All four are transitive packages.
  `pnpm.overrides` in the root `package.json` now sets a floor for each one,
  capped at its current major:
  - `ip-address` 10.7.0 → 10.7.3, used by `@fastify/rate-limit` in the api.
    It fixes GHSA-h3mg-xc3c-68pw: `Address6` builds a parse diagnostic with
    no length bound, so one long string can stall the process. It also fixes
    GHSA-j6r3-76f7-8jcv: `isInSubnet()` compares IPv4 and IPv6 addresses as if
    they shared one address space.
  - `fast-uri` 3.1.7 → 3.1.8, used by `json-schema-resolver` under
    `@fastify/swagger`. It fixes GHSA-hrr3-gc8f-f4qj, where host case
    normalization is inconsistent for percent-encoded octets. The existing
    `fast-uri` override moves its floor from 3.1.6 to 3.1.8.
  - `browserslist` 4.28.5 → 4.29.3. It fixes GHSA-73wf-gq98-2v4g, where an
    untrusted stats file can crash the process or write to the prototype. It
    is reached only through `eslint-plugin-react-hooks` → `@babel/core`, so
    lint is its only consumer.

## [0.32.0]

### Added

- **Conflux eSpace arrived upstream** (MAG-4179). **Conflux eSpace**
  (`CONFLUX`) is an EVM chain, so it inherits the Ethereum JSON-RPC surface
  from its `ETH1` import, plus two methods of its own: `parity_getBlockReceipts`
  and `rpc_modules`. Its testnet (`CONFLUXT`) aliases it. It needed no method
  curation, and the runnable-defaults roll-call did not change.

  The icon is web3icons' `networks/mono/conflux` glyph in white on its
  `#37A1DB` backdrop, and the testnet inherits it. The chains README records
  the source and colour.

  Both networks link a block height on ConfluxScan (`evm.confluxscan.org`,
  `evmtestnet.confluxscan.org`). Chainlist names the `.net` hosts with no
  url standard, which would have made them home-only. Both block pages were
  watched in a browser rendering "Block Height 1,000", so an overlay entry
  upgrades each one to a `/block/<n>` link. The registry refresh moved no
  other chain.

  288 chains, 245 with an explorer, 198 primaries linking a height.

## [0.31.0]

### Added

- **MegaETH arrived upstream** (MAG-4176). `MEGAETH` is the mainnet (chain
  id 4326) and `MEGAETHT` the testnet (chain id 6343). MegaETH is an EVM chain
  that imports `ETH1`, so it inherits the Ethereum JSON-RPC surface and its
  runnable defaults. It adds eleven methods of its own and one `debug` method:
  - `eth_callMany`, `eth_getCodeByHash`, `eth_getHeaderByHash` /
    `ByNumber`, `eth_getWithdrawalProof` and `eth_sendRawTransactionSync`
  - `mega_getBlockWitness`, `mega_getWithdrawalProof`, `mega_outputAtBlock`
    and `optimism_outputAtBlock`
  - `realtime_sendRawTransaction`
  - `debug_getHistoryTransactionCount`

  The `mega_*`, `optimism_*` and `realtime_*` methods take arguments, so
  Try-me lists them as needing input. Because of these methods, `MEGAETH`
  keeps its own surface rather than aliasing `BASE`. The testnet aliases it.

  Both networks share `megaeth.svg`, web3icons' `networks/mono/mega-eth`
  glyph in `#111` on the white of its `background` variant. The explorers
  came from the refreshed chainlist snapshot:
  - **mainnet:** MegaETH Etherscan, with Blockscout as a second explorer
  - **testnet:** `testnet-mega.etherscan.io`

  Both Etherscan block pages render the requested height server-side
  ("MegaETH Blocks #1000"). The refresh moved no other chain.

  286 chains, 243 with an explorer, 196 primaries linking a height.

## [0.30.0]

### Changed

- **The 0.28 screens are behind a flag, `DASHBOARD_NEW_UI`** (MAG-4173). It
  is unset by default, and the web then draws the screens 0.27.2 shipped:
  - the Metrics page with its Traffic tab and the Effective read p95 card
  - the Errors tab's Upstreams and Error types views
  - the upstream deep-dive with its QoS and selection scores and its errors
    panel
  - the chain and router dropdowns, with "All routers" whenever two or more
    routers are configured
  - Upstreams grouped by router, and the tooltips and charts as they were
  - the subtitles under the Upstreams, Team, Audit log and Account titles

  `DASHBOARD_NEW_UI=true` draws today's screens unchanged:
  - the Errors and Transactions tabs from the router's logs, and the Failed
    requests card
  - the deep-dive on one time axis
  - the chains drawer, with chain and router in the URL
  - Upstreams grouped by chain, and the tooltips with an arrow

  **Upgrading from 0.28.x or 0.29.0 without setting it brings the 0.27
  screens back.**

  The web reads the variable per request in its root layout, so one image
  serves both and the first paint is already the right one. Compose passes it
  through (`${DASHBOARD_NEW_UI:-}`).

  The 0.27 components live under `apps/web/src/legacy/`, as 0.27.2 shipped
  them, with only their imports repointed. The api serves both, and none of
  its routes reads the flag. Its 0.28 fixes therefore count the same numbers
  under either UI: the overview's error rate, per-chain latency, the retry
  births and the roster's duplicate rows. The "View full logs" button stays
  hidden without a Grafana in both.

## [0.29.0]

### Added

- **Nine chains arrived upstream** (MAG-4162). **AB Core** (`ABCORE`),
  **Etherlink** (`ETHERLINK`), **Gensyn** (`GENSYN`), **Gnosis** (`GNOSIS`),
  **Pharos** (`PHAROS`), **Shape** (`SHAPE`) and **Songbird** (`SONGBIRD`,
  importing `FLARE`) are EVM chains, so they inherit the Ethereum JSON-RPC
  surface and needed no method curation. **Quai** (`QUAI`) serves its own
  `quai_*` namespace alongside `eth_*`. `rpc.quai.network` answers both
  `eth_blockNumber` and `quai_blockNumber`, so the inherited defaults run as
  they are. **Kaspa** (`KASPA`) is the catalog's first BlockDAG: 35 REST paths
  from the Kaspa REST server. Each chain also brings a testnet spec.

  The nine mainnets each get an icon, and every testnet inherits its
  mainnet's. Gnosis, Etherlink and Songbird use web3icons network glyphs, and
  Kaspa uses the K from web3icons' KAS token. Gensyn and Pharos are reduced
  from the projects' own logo SVGs, Quai uses its chainlist SVG badge, AB Core
  is traced from ab.org's app icon, and Shape is its bare ring. The chains
  README records the source and colour of each.

  Eight of the nine took their explorers from the refreshed chainlist
  snapshot. Three were curated, and each was watched in a browser:
  - **Pharos Atlantic** (`PHAROST`) has no chainlist row in the snapshot. Its
    explorer is `atlantic.pharosscan.xyz`, whose block page renders
    "Block #1000".
  - **Kaspa** (`KASPA`) links to `kaspa.stream`, and its testnet (`KASPAT`) to
    `tn10.kaspa.stream`. Both are home-only, because Kaspa addresses blocks
    by hash and a height renders "Invalid hash". The Kaspa-org explorer
    answers a Cloudflare bot challenge, and its testnet-10 host answers
    HTTP 402.

  The chainlist refresh also moved chains that were already in the catalog:
  - Moonbeam, Moonriver and the Moonbase testnet now link to Subscan instead
    of Moonscan.
  - Shiden lost its Blockscout entry and keeps only Subscan.

  Other upstream changes:
  - **Polymesh** gained a REST interface (the Substrate sidecar), and its
    testnet with it.
  - **Cronos** dropped seven `debug_*` methods.
  - **Aptos** and **Movement** dropped `/events/{event_key}`. Their `raw_item`
    path now carries its `{table_handle}` placeholder, and `encode_submission`
    is now a POST.
  - **ARC** gained `eth_sendRawTransactionSync`. ARC therefore no longer
    matches the shared `ETH1` surface, and `BASE` becomes that surface's
    canonical entry again. 26 specs move from `alias ARC` to `alias BASE`,
    and none of their method sets changed.

  284 chains, 241 with an explorer, 194 primaries linking a height.

### Fixed

- **Kaspa was labelled an EVM chain.** It serves only REST, with nothing that
  names an ecosystem, so it reached `deriveFamily`'s `evm` fallback. It now has
  its own `kaspa` family, identified by the BlockDAG info endpoints
  (`/info/blockdag`, `/info/virtual-chain-blue-score`). Its testnet inherits
  the family through its import.
- **Three Kaspa REST paths were offered as "press Send".** `/blocks`,
  `/blocks-from-bluescore` and `/virtual-chain` take their arguments in the
  query string, and `api.kaspa.org` answers 422 or 400 without them. They are
  now marked as needing input, and each description names the parameter. The
  other 16 parameterless GETs answered 200 and stay runnable.

## [0.28.4]

### Fixed

- **The sidebar keeps its labels on Metrics.** Beside the chains drawer it
  used to shrink to a 64px icon rail, the only page where it did; it now looks
  the same everywhere. The routers table and the upstream roster scroll
  sideways when the page is narrower than their columns, rather than their
  cards cutting off Error rate and Status.
- **"View full logs" shows only when a Grafana is configured.** With no
  `DASHBOARD_GRAFANA_URL` (or `NEXT_PUBLIC_GRAFANA_URL`) it linked to
  `http://localhost:3001` whether or not anything ran there, so on every
  deployment without the `logs` profile it opened a dead page. `/api/config`
  now returns `grafanaUrl: null` then, and the button is hidden. Running the
  `logs` compose profile? Set `DASHBOARD_GRAFANA_URL=http://localhost:3001`.

## [0.28.3]

### Fixed

- **`GET /api/metrics/overview`'s `errorRate` is failed requests over every
  request** (`1 − success/total`, the ratio each chain's error rate is), not
  over the requests the router answered. With 3 failures in 100 it read 0.24%
  beside 1,234 answered requests instead of 3%, and a deployment failing
  every request read no rate at all. No page of the web app reads it.

## [0.28.2]

### Fixed

- **One slow log read no longer blanks the Transactions tab or the Errors
  tab's request list.** Each list reads its requests' lines in batches of
  100; a batch Loki doesn't answer in time now leaves only its own requests
  out, and a strip above the list says how many (`unread` on
  `/api/transactions` and `/api/error-requests`). The tab says the logs
  didn't answer only when no batch did.
- **The log lists show that they're working.** While the first read runs, a
  strip says the router's logs are being read; "Load older" shows ghost rows
  where the older rows will land; a poll of a list already on screen shows
  the refreshing dot. The Errors list's result filter shows no counts until
  its first read lands.
- **`LOKI_TIMEOUT_MS` defaults to 60000** (was 10000). A day of router lines
  on a shared Loki takes seconds per read; chart 6.16.2 sets the same.

## [0.28.1]

### Added

- **A chains drawer on the Metrics page**, beside the sidebar, which shrinks
  to its icons. One row per chain with its health, requests and error rate for
  the page's window (the Routers table's numbers and colours), chains with
  problems first, and a search by name. Picking a row scopes the whole page,
  every tab, to that chain: the title and breadcrumbs name it, and the URL
  carries it with the tab (`/metrics?chain=SOLANA&tab=upstreams`), so a link
  opens it and Back returns to the chain before, on the tab it was on.
  Clicking Metrics, or the logo, while on it goes back to every chain. The
  chain and router dropdowns leave the page's header.
  [Screenshot](./docs/assets/chains-drawer.jpg).

### Changed

- **A router choice exists only where a chain has two or more routers.** The
  "All routers" dropdown showed whenever the deployment had two routers in
  total, so with one router per chain it offered a choice that was only the
  chain again. Now such a chain says "2 routers" in the drawer and lists them,
  with their upstream counts, once picked; the pick goes into the URL
  (`?chain=ETH1&router=eth-prod`). Elsewhere (the Upstreams page, the
  standalone page) the dropdown appears only for such a chain.
  [Screenshot](./docs/assets/chains-drawer-routers.jpg).

## [0.28.0]

### Added

- **A Transactions tab on the Metrics page** (`GET /api/transactions`). One
  row per transaction the router sent: when, which chain and method, every
  upstream it was broadcast to and each response, the one returned to the
  client (marked "→ client"), the response time, and the outcome: accepted,
  rejected by the node, a router error (nothing, or nothing usable, came back
  from the upstreams), or unknown - including a write the router itself
  couldn't settle ("write outcome unknown"). Above it: the success rate. Two filters narrow the
  rows by method and by error type, and a row opens to every response in
  full. The tab follows the page's window, or exact times you pick, and so do
  its numbers; it reads 500 transactions at a time, and "Load older" reads
  on. **Find a request by ID** looks one transaction up
  (`GET /api/transactions/:guid`), and says so when the ID is a request that
  isn't a transaction. It reads the router's logs from Loki, because
  Prometheus holds totals and counts a rejected transaction as a success. Set
  `LOKI_URL` (compose sets it for the `logs` profile), and `LOKI_USERNAME` /
  `LOKI_PASSWORD` / `LOKI_ORG_ID` for a Loki that needs them. The router's
  lines are read as `{component="router"}`, the label the fleet's log agent
  and the compose `logs` profile both give them (`LOKI_ROUTER_SELECTOR`
  overrides it). A compose stack already running the `logs` profile keeps its
  promtail, and its old labels, through a plain `up -d`: recreate it with
  `docker compose --profile logs up -d --force-recreate promtail`. Lines
  shipped before that carry no `component` label and aren't read. Without `LOKI_URL` the
  tab says it can't read the logs, and when Loki doesn't answer in time it
  says that instead. A row's chain is the one its lines name, else the only
  chain serving every upstream it used: one node name can serve many chains,
  and a row that could be on several shows under each. On Cosmos chains a refused transaction still gets a
  normal response the router doesn't log, so those show as unknown.
  Transaction value and finality come later.
  [Screenshot](./docs/assets/transactions-tab.jpg).
- **The Errors tab lists every request that encountered an error.** It folds
  the old Errors breakdown and a retry breakdown into one place: four cards
  (failed attempts, retried requests, recovered, still failed), then one row
  per request (`GET /api/error-requests`), retried or not. Each row shows
  every attempt in order, with the router's or the node's own reason for each
  failure; the attempt whose response was returned to the client is marked
  "→ client", and the response itself follows word for word. The result names
  the error and its source: a node error, the upstream's own error response
  (*Invalid params · returned by sol-solana-labs*), or a router error, when
  nothing, or nothing usable, came back (*Insufficient results · returned by
  router*) - a request no upstream answered at all is a router error too. Filters: the result, whether the error was retryable by the
  router's own verdict, the error type, the method, and the upstream an
  attempt failed at. The list follows the page's window, or exact times you
  pick; it reads 300 requests at a time, and "Load older" reads on without
  skipping the requests on the seam between two reads. An attempt
  the router cancelled because another had already succeeded is not an error.
  **Find a request by ID** looks any request up by the GUID the router logs
  (`GET /api/requests/:guid`). The Upstreams and Error types views are gone:
  the list's filters answer the same questions, with the requests behind every
  count; without Loki the tab shows the cards only.
  [The tab](./docs/assets/errors-tab.jpg) and
  [a request opened](./docs/assets/errors-request-open.jpg).

  The list reads the router's logs from Loki (`LOKI_URL`). The retry counters
  carry only chain, interface and method, and the router counts a retry only
  once two attempts have returned. A request it couldn't retry, because no
  other upstream was available or an attempt never returned, isn't counted,
  so the "Still failed" card says when the logs show more failures than the
  counter. The counts include the first value of a counter born inside the
  window. Plain `increase()` dropped it, so a first burst of 11 retries on a
  method read as 0. A birth counts only where the store holds the router from
  the day before the window: past the store's first sample, every counter's
  whole total would read as new. The retry rate divides by every client
  request, the ones that failed after their retries included.

### Changed

- **Tooltips point at what they explain.** An arrow to their (i), a brighter
  first line, spaced paragraphs, lists, and bold and italic terms that render
  instead of showing their asterisks; they open above when there's no room
  below and never run off the screen. An (i) with nothing to say isn't drawn,
  and the deep-dive charts' tips say only what the chart doesn't.
  [Screenshot](./docs/assets/tooltip.jpg).
- **"Failed requests" replaces "Effective read p95"** on the Metrics page:
  client requests the router could not serve, because no upstream returned a
  usable response and the router returned its own error, with their share of
  all client requests. No metric counts this (the router counts requests per
  attempt, and records a request's latency only when it succeeds), so it
  comes from the router's logs (`GET /api/error-requests/count`), from the
  line the router ends each such request with - when nothing came back, and
  when nothing usable did; without Loki the card says so. With a router
  picked, the count is that router's; on a chain several routers serve, the
  logs can't tell them apart and the card says so. The p95 stays on the
  Upstreams tab. [Screenshot](./docs/assets/metrics-failed-requests.jpg).
- **"Served by" in an endpoint's panel** (Upstreams, By router, an endpoint)
  lists each upstream's urls, each with the add-ons the values file declares
  on it: archive, debug, trace, or any other under its own name. The health
  tag is gone from those rows until it can be trusted: it reads
  `rpc_endpoint_overall_health`, which starts healthy and moves only when a
  relay fails, so an upstream that gets no traffic read "Operational" however
  broken it was. The interface chip, which repeated the panel's own on every
  row, is gone too, and the panel is wider.
  [Screenshot](./docs/assets/endpoint-served-by.jpg).
- **The Metrics page's actions sit beside its title**: refresh, the time
  window and View full logs. The page's subtitle and the Errors and
  Transactions tabs' headings, which repeated the tab's name with a line of
  description, are gone, and so are the subtitles on the Upstreams, Team,
  Audit log and Account pages. The Errors list's controls are two rows: the
  results with their counts beside the title and the times it covers, then the
  other filters with Find a request by ID. A picked time range reads as one
  line ("Sep 29, 16:10 - 16:20"), with the From and To fields only while you
  change it.
- **A chain's name no longer underlines on hover** where it opens the chain's
  block explorer; the ↗ beside it brightens instead.
- **The Upstreams page opens grouped by chain**, and "By chain" now leads the
  switch. By router and by upstream are one click away, as before.
  [Screenshot](./docs/assets/upstreams-by-chain.jpg).
- **An upstream's detail on the Upstreams tab is four full-width charts on
  one time axis**: Errors over time, Request volume, Latency p95 and Latest
  block, each drawing every upstream on the chain with the selected one bold
  (`GET /api/metrics/upstream-peers` is new). Point at any moment and one
  crosshair runs through all four, with each line's value beside its dot; a
  legend on one line under each chart names the lines, and pointing at a name
  brings its line forward.
  *Errors over time* comes in bars the clock names (10 minutes up to six
  hours, 30 on a day, hours on a window of days), the last one still in
  progress; click a bar to open its requests in the Errors tab: the ones that
  failed at that upstream in those times. *Latency* fits the selected
  upstream's line, and a peer far slower than the rest runs off the top and is
  named under the chart. *Latest block* labels show how far behind the highest
  tip each upstream is. The charts sample about 300 points whatever the
  window, each averaging a 24th of it: volume averages short rates over what
  is there, and both volume and latency are cut where the upstream wasn't
  scraped, so a router restart or a gap in scraping shows as a gap, not a
  slide to zero; a read that fails or times out says so rather than drawing
  an empty chain. An upstream that has never succeeded shows every try as a
  failure. The disagreement-rate panel and the node-vs-transport
  breakdown are gone.
  [The four charts](./docs/assets/upstream-deep-dive.jpg),
  [an error bar](./docs/assets/upstream-errors-bar.jpg) and
  [the Errors tab it opens](./docs/assets/errors-from-bar.jpg).

### Removed

- **QoS and selection scores are no longer shown.** The Upstreams roster's QoS
  column, the QoS on an upstream's status card and on its no-traffic card,
  the selection-score chart in an upstream's deep-dive, and the QoS option in a
  chain's detail chart are gone: nothing on them was something to act on. The
  api still returns the scores.
- **The Metrics page's Traffic tab.** Its cross-validation, WebSocket and
  per-method panels are gone. The api endpoints behind them stay
  (`/api/metrics/cross-validation`, `/api/metrics/websocket`,
  `/api/metrics/methods`), and the Dashboard page still reads the per-method
  one.

### Fixed

- **Line charts drew values that never happened.** The smoothing overshot
  every step: a square wave rang at its corners, and a quiet line dipped below
  zero beside each burst of requests. Lines now bend without leaving the
  points (monotone curves), on every chart that smooths.
- **The Upstreams roster listed every upstream twice** (the second time with
  no chain and no numbers), and choosing a chain didn't remove the copies.
  The block-poll counts were added up per upstream without their chain, and
  joining them onto the roster made a new, chain-less row for each.
- **The Overview's "successful retries" missed a counter's first retries.**
  It counts them now, the way the Errors tab's cards do.
- **The Overview's "successful retries" card said the build can't count
  retries.** The router creates its retry counters on the first retry, so no
  retry yet and no retry counters look the same in Prometheus. The card now
  says "no retries recorded yet".
- **With no chain selected, the latency cards showed one chain's number, or
  "—".** The Overview page's p50/p95/p99, the Dashboard page's p95 and
  `effectiveReadP95Ms` in `GET /api/metrics/dashboard-summary` got one value
  per chain and showed the first one Prometheus returned. When that chain had
  no requests in the window, the card showed "—", even when other chains had
  traffic. They now combine all chains into one number, and so does the
  Overview page's latency chart, which had the same problem. With a chain
  selected, nothing changes.

## [0.27.2]

### Fixed

- **An upstream's deep-dive shows its own chain** — Metrics → Upstreams looked
  every series up by the upstream's name alone, so a vendor serving many
  chains under one name (one node name on ~25 specs in production) had every
  panel summed across all of them, and the chain label was whichever series
  Prometheus returned first. An upstream is now a name on a chain end to end:
  `/api/metrics/upstream-detail` requires `spec` (400 without it), the PromQL
  builders take an `UpstreamRef`, and the roster selects and highlights by
  name × chain. The api and web must ship together.

## [0.27.1]

### Fixed

- **Chain catalogs resynced with lava-specs** (MAG-3939) — Hedera mainnet and
  testnet gained a REST interface (the mirror node, 47 methods) in
  [lava-specs #162](https://github.com/Magma-Devs/lava-specs/pull/162);
  HEDERAT now resolves to HEDERA instead of aliasing ARC. No new chains,
  icons, explorers or runnable-default gaps.
  266 chains, unchanged.

### Added

- **`make e2e`** — one target for an end-to-end test from a fresh install:
  router, Prometheus, logs, postgres, api and web in hot reload, no seeded
  admin, invites and resets emailed to the local SES mock. `MODE=onprem` runs
  the on-prem shape; `make e2e-down` stops it. Wipes the dev volumes each run.

## [0.27.0]

### Added

- **The audit log** (`AUTH_MODE=enabled`, MAG-2770) — an append-only record of
  sign-ins, account changes and configuration changes, enforced by a database
  trigger nobody bypasses through the product, admins included. Readable three
  ways off one query, so no surface can disagree with another:
  - **An Audit log page** for every role including read-only — newest first,
    filterable by group, person, object and date, with a detail sheet per
    event.
  - **A pull API** (`GET /api/audit/events`) — oldest first and resumable: the
    cursor survives restarts, refuses a resume whose filters moved, and a row
    whose transaction commits late is delivered late rather than never, and
    never twice. A misspelled action, a malformed actor or a foreign cursor is
    a 400, never an empty page that reads like "this never happened".
  - **A CSV export** (`GET /api/audit/export.csv`) — the whole matching
    history, streamed, flat (one line per changed field), BOM + CRLF for
    Excel, every cell formula-neutralised.
- **A published event list** (`GET /api/audit/catalog`) — every event name,
  its group and its meaning, straight from the catalog the writer and the
  filters validate against, readable with a session or an audit token. The
  feed's unknown-action 400 points here.
- **Read-only audit tokens** (`POST /api/audit/tokens`, admin) for a security
  team's tooling: `srdash_audit_…`-prefixed so secret scanners catch a leak,
  stored only as a hash, shown once, revocable, listed with last-used — and
  able to reach exactly `GET` under `/api/audit/` and nothing else, checked in
  the auth gate rather than per handler. Minting and revocation are themselves
  audited (`apikey.created` / `apikey.deleted`), in the same transaction as
  the change.

See [`docs/AUDIT.md`](./docs/AUDIT.md) for the full reference.

## [0.26.1]

### Changed

- **Chain catalogs resynced with lava-specs.** Bitcoin Cash no longer lists
  `finalizeblock`, `parkblock` or `unparkblock`: lava-specs #152 stopped
  serving these BCHN node-admin RPCs as priced relays. No chain was added or
  removed, and no explorer, icon or runnable default changed.

## [0.26.0]

### Changed

- **Discord is no longer a way to sign in** (`AUTH_MODE=enabled`). Google and
  GitHub stay, each shown only when its client id and secret are set.
  `/auth/oauth/discord` and a Discord invitation redemption answer 400. The
  `discord_id` column stays, so nothing is dropped, but nothing links it any
  more. An account that used only Discord signs in with Google or GitHub under
  the same verified address, which links on first use.
- **The `ADMIN_EMAIL` / `ADMIN_PASSWORD` seed is development-only.** Under
  `NODE_ENV=production`, which the published images set, the api ignores it
  and logs a warning. The first admin is created at `/setup` with the
  installer's setup token. `make dev-auth` still seeds. `make up-auth` and the
  README's quick start go through `/setup`.
- **The web build no longer downloads its fonts.** `next/font/google` fetches
  them at build time, and in August gstatic 404'd the Inter file this Next
  version asks for, failing `next build` outright. Inter and JetBrains Mono are
  vendored as latin-subset variable files, with their OFL license beside them.
  Characters outside latin (ł, ř, ș, …) fall back to the system font.
- **`AUTH_MODE=enabled` now requires `TOTP_ENCRYPTION_KEY`** and refuses to boot
  without it. Two-factor secrets are encrypted at rest with it, and it is
  deliberately not derived from `AUTH_SECRET`: rotating the session signing key
  would otherwise invalidate every enrolled phone in the deployment at once.
  Generate one with `openssl rand -base64 32`. Failing at boot turns "the
  dashboard stopped working for everybody overnight" into a startup error naming
  the variable — without the key, nobody can enrol, and the gate lets nobody
  through who has not.

### Fixed

- **Signing out left the session live on the api.** The browser's Sign out
  cleared only the Auth.js cookie. The api session went on working until it
  expired, stayed in the sessions list, and wrote no `signout` row. Signing
  out now closes it too.
- **The api refused every cross-origin PATCH and DELETE.** `@fastify/cors`
  allows only GET, HEAD and POST unless it is given a method list, and the web
  calls the api cross-origin (`:3000` → `:8000`). Nothing in the web sent
  either until this release's Team and Account pages, which need both; the api
  now allows them.
- **A pinned gRPC Try-now copied an unpinned call.** The banner said the
  request was pinned with `lava-select-provider`, but only the HTTP snippets
  carried it. The router reads the pin from gRPC call metadata through the same
  directive parser as an HTTP header, so every gRPC snippet now sends it:
  grpcurl `-H`, Python `metadata=`, Go `metadata.AppendToOutgoingContext`, and
  the gRPC-Web metadata argument, plus the discovery snippet's method call. The
  banner now says the snippets carry the pin, because the drawer can't send
  gRPC itself.
- **A pinned Try-now on a WebSocket claimed a pin that can't exist.** The
  router reads no directives on a WebSocket connection, from any client: every
  frame is parsed with no request headers. So a WS test was routed however the
  router liked, while the banner said it was pinned. The banner now says a pin
  doesn't apply there, and points to HTTP or Direct to upstream.

### Added

- **Two-factor login (TOTP).** Everyone who uses the dashboard sets up an
  authenticator app and enters a six-digit code when they sign in. The one
  softening is a grace period for the very first admin on a fresh install, which
  ends the moment they invite somebody or after 30 days, whichever comes first.
  A countdown sits in the header the whole time. Only under
  `AUTH_MODE=enabled` — the default deployment is unchanged.

  **A verified password now opens no session.** `POST /auth/sign-in` returns a
  short-lived single-use challenge for an enrolled account, and only
  `POST /auth/2fa/verify` opens a session row. The api already refuses any token
  whose session id resolves to nothing, so a half-authenticated caller has no
  shape it can take — as opposed to opening the session early and hanging a
  "pending" flag off it, where every route's correctness would rest on
  remembering to read that flag.

  **Google and GitHub sign-in ask for the code too.** For an enrolled account
  `POST /auth/oauth/:provider` answers with a challenge and no session, and the
  web carries it to the code screen in an httpOnly five-minute cookie
  (`sr_2fa`) — never through a URL or a page script. The session the code
  opens records what came first, `google+totp` rather than `password+totp`
  (migration `0007_challenge_first_factor`).

  The grace period is a **one-time right**: enrolling spends it, so if the
  first admin's 2FA is reset later they re-enrol at their next sign-in like
  everyone else.

  Failed codes count into the **same** per-account lockout as failed passwords —
  five failures in fifteen minutes, one counter keyed on the address. A separate
  counter would quietly hand out five password attempts and then five more.

- **`POST /api/account/2fa/begin` · `POST /api/account/2fa/confirm`** —
  enrolment. The QR is rendered server-side and the secret comes back as text
  beside it, once; a desktop password manager cannot scan a screen.

- **`POST /api/team/members/:id/2fa/reset`** — the lost-phone path, and the only
  one. The secret is destroyed rather than disabled, the member is signed out
  everywhere, and they enrol again at their next sign-in from a secret only they
  will hold — all in one transaction with its `2fa.reset` row (naming both
  people) and a `session.revoked` per ended session. Nothing is emailed; the
  member finds out at their next sign-in. Self re-enrolment is refused, and so
  is an admin resetting their own 2FA or minting their own password-reset link:
  together those were a takeover from one stolen admin session.

- **Host recovery** — `reset-2fa`, `reset-password` and `promote-admin`, run on
  the machine the dashboard runs on (`make recover CMD="…"`). Shell access is
  the authorisation and these hand out nothing new; what they add is that each
  writes a `host.recovery` row naming the command and the operator, so a
  recovery shows up in the customer's own audit log and cannot be done quietly
  — the change and its row commit in one transaction, and the command says
  which database and deployment shape it is about to act on first.
  `reset-password` prints a link and never sets a password.

- **The member list's 2FA column is real** — it was pinned to `—` while 2FA did
  not exist. A "No" is someone the dashboard is shut to until they set one up —
  they joined and have not enrolled, or an admin reset theirs — or the first
  admin inside their grace period, and it is marked to be noticed.

- **The Team page manages people** (`AUTH_MODE=enabled`). The member list is
  readable by every role and exports as CSV, with spreadsheet formula leads
  neutralised because members choose their own display names. From a member's
  row an admin can:
  - **change their role**, which applies to the session they have open without
    signing them out;
  - **remove them**, which in one transaction revokes their sessions, stamps the
    sign-out cutoff, clears their linked Google and GitHub ids and revokes any
    pending invitation to their address. The row stays, so the audit log
    keeps their name, and the same person can be invited back later;
  - **generate a password-reset link** to hand over.

  Each change re-checks under a row lock that the caller is still an admin, so
  two admins acting on each other at once can't leave the team with none, and
  writes its audit row in the same transaction. The page's admin controls and
  the sidebar's role badge follow the caller's live role
  (`GET /api/account/me`), so a role change shows up within 15 seconds rather
  than at the next sign-in. Invitations are created, re-sent and
  revoked from the same page. On the Account page, changing your password and
  the list of active sessions (sign out one device, or all of them) now work.

  A device whose session is revoked, or whose person is removed, signs itself
  out and lands on `/login` at its next request rather than going on looking
  signed in; a removed person is told the account is no longer active, not to
  sign in again. Changing your password needs the repeat field to match.

  The export is UTF-8 with a byte-order mark, so Excel reads non-latin names
  correctly. With `AUTH_MODE=disabled` — the default — none of this appears:
  Team leaves the sidebar and `/team` redirects, and Account shows only the
  build details.

- **The audit log records the account system** (migration `0004_audit`,
  MAG-2770's tables and writer). Every event the accounts work emits lands in
  `audit_events`: first-run setup, sign-ins (including failed and blocked
  ones), sign-outs, revoked sessions, invitations, role changes, removals,
  password changes and reset links. Triggers refuse UPDATE and DELETE; the
  only way past them is a retention sweep's own transaction. Each row keeps the actor's name and email as they were, so a removed
  person's name survives. Sign-in and session rows carry the browser's
  address and a device string ("Chrome 141 / macOS"). Both come from request
  headers, so they are cut to fit their columns; a crafted header can't make
  the insert fail and lose the row. A change of role is stored with its
  before and after. There is no viewer yet (MAG-2770); `docs/AUTH.md` has
  the query.
- **On a managed deployment, the Magma account says it is ours** (migration
  `0005_magma_account`). The account `/setup` creates there stays after
  handover, and is labelled as Magma's in the member list and in the CSV
  export's `magma_account` column. On-prem never has one.
- **An invitation opened in a signed-in browser says so**, instead of
  bouncing to the dashboard, and offers to sign out and come straight back
  to accept. If the browser still holds the sign-in of the invited address's
  removed account, that is the only offer.
- **Managed deployments email invitations and password resets** (MAG-2870;
  `AWS_REGION` switches the SES transport on). Two messages, each with the
  link as text beside the button, the expiry stated, and no footer, tracking
  or images. An invitation whose email was not sent comes back to the admin
  with `deliveryFallback: true`, and the dialog says so rather than reporting
  it delivered. The sign-in page gains **Forgot your password?** (on-prem it
  points at an administrator), and the reset page names the address it
  changes. Self-serve reset sends at most one link per account every five
  minutes, and still answers 404 wherever no transport is configured.
  On-prem sends nothing; admins hand the links over, as before.

- **Five chains arrived upstream.** **Arc** (`ARC` / `ARCT`) and **Robinhood
  Chain** (`ROBINHOOD` / `ROBINHOODT`) are EVM chains importing `ETH1`, so they
  inherit the whole Ethereum JSON-RPC surface and needed no method curation.
  **Internet Computer** (`ICP`) is the catalog's first **Rosetta** chain: 19
  REST paths, mainnet only. Icons are vendored for the three mainnets
  (`arc`, `robinhood`, `internet-computer`) and both testnets inherit theirs.
  Arc and Robinhood took their explorers from the refreshed chainlist snapshot
  (Arc Explorer, Arcscan, robinscan + Blockscout); ICP's is curated — the ICP
  Dashboard addresses a block by its ledger index at `/transaction/{block}`,
  watched resolving one in a browser. The registry refresh moved no other
  chain's explorer.

  **ICP's REST console is an accepted gap.** Every Rosetta call but `/status`
  is a POST carrying a JSON body — a `network_identifier`, often a block or
  account on top — and the REST drawer has no body field: it reads the params
  box as a path and sends no body. So `ICP/rest` joins `MINA`, `FUELNETWORK`
  and the others in the runnable-defaults roll-call rather than advertising
  commands it cannot send. The calls themselves are live — `/network/list`,
  `/network/status`, `/network/options`, `/mempool`, `/block` and
  `/search/transactions` all answered against
  `rosetta-api.internetcomputer.org` while this was checked.

  The method catalog also reports `ARC` as the new canonical entry for the
  shared `ETH1` surface, which moves 31 specs from `alias BASE` to `alias ARC`.
  No chain's method set changed — `ARC` simply sorts ahead of `BASE`.

  266 chains, 223 with an explorer, 178 primaries linking a height.

### Fixed

- **Internet Computer was labelled an EVM chain.** `deriveFamily` still ended
  in a blanket `return "evm"`, and a Rosetta node serves nothing that names an
  ecosystem — `/block`, `/mempool` and `/status` are as generic as paths get —
  so ICP fell through every marker to that tail. It is now its own `rosetta`
  family, keyed on the `/construction/*` endpoints the Rosetta spec mandates.
  This is the case `familyForSpec` exists to prevent: an uncurated family
  resolves to `null` and the drawer offers nothing, where `evm` would have
  offered `eth_*` methods to a chain that answers none of them. Nine other
  REST-only chains still reach the same fallback (the `ETHBEACON*` set,
  `CANTON`, `FUELNETWORK`, `MORALIS`, `SQDSUBGRAPH`); each needs a family of
  its own and is left for a separate pass.
- **ICP offered one runnable command, and it was dead.** `/status` is the
  chain's only GET, so it was the single path in ICP's drawer headed "press
  Send" — and the public Rosetta node answers 404 on it, on every verb. It now
  carries the reason instead of the claim.


### Fixed

- **Opening a session is one transaction.** The session row, the sign-in stamp
  and the `signin.succeeded` event were four separate writes, so a failure
  partway left a device with no record of arriving — the row an investigation
  goes looking for — or handed the web a session id a later failure had rolled
  back.

- **The database pool is sized for what the gate does.** It was five, on the
  rationale that the api only touches the database on auth flows; since the
  session became a row, every authenticated request resolves it.

- **Session rows are not pruned, and the schema no longer says they are.** Three
  comments and the operator guide described an ageing job that does not exist.
  How long to keep one is the same question as access-event retention, which
  MAG-2770 owns and has left open.

- **A refreshed token outran the sign-out-everywhere cutoff.** `users.
  signed_out_all_at` is compared to the token's `iat`, and the web re-signed the
  token with `iat` set to "now" on every session read — so a tab that reloaded
  after somebody signed out everywhere carried itself back over the line. It
  matters most where nothing else would catch it: that cutoff is the lever for
  tokens no session row is held for. `iat` is now fixed at sign-in and carried
  through every re-encode.

- **`AUTH_MODE=enabled` now requires `INTERNAL_AUTH_SECRET`** on both tiers, and
  the api refuses to boot without it. Unset, it failed in the direction nobody
  notices: the api ignored the address the web forwards and recorded its own, so
  every session row and every access event carried the web pod on a log whose
  job is answering where a sign-in came from, and the per-IP limiter keyed on
  the same one address for the whole deployment. The web logs an error rather
  than failing, because the two tiers can be configured apart.

- **The browser's address was taken from the wrong end of `X-Forwarded-For`.**
  It read the left-most entry, which most ingresses leave as whatever the caller
  sent — so a client could choose the address written to its own session row and
  every access event for that sign-in, which is the forgery the internal secret
  exists to prevent. The web now counts back from the right by `TRUST_PROXY_HOPS`
  (default `1`) and reports nothing when the chain is shorter than that. `0`
  means nothing sits in front of the web — the compose files publish it
  directly and set it — and forwards no address at all, since Next leaves a
  browser's own `X-Forwarded-For` intact there. The server-rendered invite and
  reset previews forward the same headers, so their limit counts visitors too.

- **The code check shared one rate-limit bucket for the whole deployment.** The
  per-IP limit on `/auth/*` keyed on the connection, and Auth.js calls those
  routes from the web tier — so ten sign-in steps a minute across every person,
  which two-factor roughly doubles the cost of. It now keys on the forwarded
  browser address when the internal secret vouches for it, falling back to the
  connection for direct callers. The forwarded context moved from the request
  body to `X-Forwarded-Client-Ip` / `-Ua` headers, because the limiter runs
  before a body exists.

- **A sign-in without a second factor opened two sessions.** The login form asks
  the api which step comes next, then Auth.js signs in through the same route —
  so an account with no authenticator was completed twice, leaving a device on
  its sessions list that nobody had signed in from and two `signin.succeeded`
  rows carrying different addresses. The form's first call now sends
  `probe: true`, which checks the password and opens nothing. Only accounts
  inside the first admin's grace period could reach it; an enrolled account
  finishes at `/auth/2fa/verify` and never had the problem.

## [0.25.0]

### Added

- **Bitcoin and Bitcoin Cash serve REST.** lava-specs gave BTC, BCH and the
  Bitcoin testnets a Rosetta-style REST collection, so those chains now offer a
  REST console alongside JSON-RPC — 17 paths each, six of which run as-is
  (`/`, `/txs`, `/block_identifiers`, `/sync/block_id`, `/sync/block_number`,
  `/tx/estimate_fee`); the account and transaction lookups ask for the address
  or id they need. The rest of the bitcoin family (LTC, DOGE, DASH, ZCASH) is
  unchanged and still JSON-RPC only — the surface is per-spec, not per-family,
  so none of them are offered paths they cannot answer.
- **TON gained 37 REST methods**, upstream's fill-in of the methods its spec was
  missing: the v3 indexer surface (`/blocks`, `/transactions`, `/traces`,
  `/messages`, `/nft/sales`, the `/staking/nominatorPools/*` and `/validators/*`
  families) plus `/masterchainInfo` and the `*Std` variants. Nothing was removed.

  261 chains, 218 with an explorer, 173 primaries linking a height.

### Fixed

- **The drift gate crashed instead of reporting this resync.**
  `check-spec-sync.mjs` died on `Object.entries("BTCS").map is not a function`
  before printing a single line of method drift. 140 of the 261 catalog entries
  are stored as an *alias* — a bare string naming the index whose surface they
  share — and `diffMethodEntry` assumed every entry was an object, so it walked
  the alias string character by character. Bitcoin's new REST collection is
  exactly the shape that triggers it: `BTCT` stopped being an alias to `BTCS`
  and became its own entry, and `BTCT4` was retargeted from `BTCS` to `BTCT`.
  The diff now resolves aliases first (cycle-safe, dangling and circular ones
  count as an empty surface), can no longer throw on an unexpected shape, and
  labels an alias move on the count line so a `+0 -0 ~0` row reads as what it
  is.

## [0.24.2]

### Fixed

- **Try-it: "Ready to send" now means it.** The group is headed *"These carry a
  checked example. Pick one and press Send — nothing else to fill in."* Nothing
  in the pipeline ever sent one, and the claim had drifted. Every ready command
  on the affected surfaces was fired at a live public endpoint; what follows is
  what came back.
- **Stellar's JSON-RPC could not answer a single call.** Soroban unmarshals
  params straight into a typed request struct, so `[]` — the catalog's JSON-RPC
  default — answers `-32602 cannot unmarshal array into Go value of type
  protocol.GetHealthRequest` on *every* method, including the ones that take no
  arguments. All twelve XLM/XLMT methods failed, the four in "Ready to send"
  among them. They carry an object now, curated or not. Two causes: the Stellar
  hints shipped `[]`, and Solana's unscoped `getHealth` hint reached Stellar —
  where it was also the method the drawer opened on.
- **A GET whose arguments live in the query string is not a complete request.**
  The generator read "a path with nothing to substitute is already a whole
  request", which holds for path-templated REST and is false for toncenter:
  `/getAddressBalance` has no slot to fill and means nothing without
  `?address=`. 25 of TON's 41 ready commands answered 422. TON is now
  classified from what the endpoint returned — 14 ready, 27 asking for the
  query parameter they want by name — and the Ice Open Network fork, whose
  endpoints are not publicly reachable from here, claims nothing rather than
  claiming wrongly.
- **123 commands across 28 specs fired a URL with a literal `{…}` in it.** The
  placeholder guard matched `{a-z_ }`, so it saw `{height}` and missed every
  slot carrying a hyphen (`{asset-id}`), a dot (`{packet_id.channel_id}`), a
  digit (`{token0_address}`) or a grpc-gateway wildcard (`{denom=**}`) — every
  cosmos chain's IBC fee and transfer paths among them. The slot class is now
  "anything but a quote", which still lets a JSON object through as the
  complete value it is.
- **Commands that were checked and still cannot be sent leave the head.** Five
  VeChain `/subscriptions/*` are WebSocket upgrades (400 on GET); four Tezos
  `/monitor/*` are chunked streams that stay open for the life of the chain;
  ten Arweave paths are peer-to-peer routes public gateways 404; thirteen Stacks
  paths are query-string routes or routes Hiro has removed; four MultiversX
  paths are authenticated or operator-disabled. Each keeps a one-line
  description saying which.
- **Send no longer spins forever.** The router leg was a bare `fetch` with no
  `AbortController` — the WebSocket leg has capped at 15s all along. A response
  that never finishes is the same dead end as one that never arrives, so the
  30s ceiling covers the body read too: a Tezos stream resolves the fetch and
  then never settles `res.json()`.

## [0.24.1]

### Fixed

- **Upstreams → By upstream: the rows did not say which chain they were.** The
  row component was written for the chain grouping, where the card header names
  the chain, and the upstream grouping reused it — so a card's rows carried
  role, url, interface and capabilities, and nothing chain-shaped. Node urls are
  masked to scheme+host (the path is where API keys live), so a provider serving
  every chain off one hostname rendered row after identical row. Rows now lead
  with the chain, in a fixed-width slot so one long name can't step the row's
  other columns out of line down a long card.
- **A chain served by two routers now names them.** The config allows a staging
  and a production router on one `network`, and a node both declare got a row
  from each — still identical once the chain was named. Those rows carry the
  router id, beside the internal-path badge that does the same job for a node
  pinned per path. Only where the ambiguity is real, and computed from the rows
  the filters leave visible.
- **The upstream card header no longer names a chain.** It showed the first
  chain in config order plus a bare "+N" — which read as a primary the config
  never declares (that head chain is only whichever router declares the node
  first in the values file), and which is duplication now that every row names
  its own chain. The card is about the upstream; the chains are the rows.

### Known issues

- **`<Tip>` drifts off-screen on a scrolled page.** `.gw-page` carries
  `.fade-in`, whose `both` fill leaves a `transform` animation permanently in
  effect — and an element with a transform in effect is the containing block for
  its `position: fixed` descendants. So a panel positioned against the viewport
  resolves against the page instead: correct at the top of the page, off the top
  of the screen by exactly the scroll offset below it. Found while building a
  header tooltip that has since been dropped (above); `<Tip>` itself positions
  the same way and is untouched. A portal to `document.body` is the fix.

## [0.24.0]

### Added

- **A refresh button on every page header.** One shared control
  (`gateway/RefreshButton`) broadcasts an SWR revalidation to every mounted
  key, so a page re-fetches on demand instead of waiting out the 15s poll. It
  sits next to the window selector on Overview and Metrics (`RouterHeader`),
  on Upstreams, and in the Dashboard header.
- **"Skip cache" on Try-it router sends.** A checkbox next to Send adds the
  router's `lava-force-cache-refresh` directive header, so the relay bypasses
  the cache read and asks a live upstream even when a cached answer exists —
  "Served by" then names the upstream rather than "Cached". Router HTTP legs
  only: a browser WebSocket handshake cannot carry the header, and the
  direct-to-upstream leg has no router cache to skip, so "Compare both"
  honours it on its router half.

### Fixed

- **The upstream roster attributes rows per (endpoint × chain).** Rows and
  router attribution keyed on node name alone, so a vendor name reused across
  chains — the helm-values shape, where every chain's router declares
  `lava`/`publicnode`-style nodes — collapsed into one row wearing whichever
  spec Prometheus returned first, and every chain's row named the first router
  in the values file (the Router column read ETH for every chain). Rows, the
  role/interface lookup, router attribution, the uptime and error joins and
  tip-change staleness now key on `(endpoint_id × spec)`; the in-flight and
  p95 rollups keep `spec` in their by-clause, so one chain's latency is never
  quoted for another.

### Changed

- **The Routers table drops its QoS column.** The column, its sort key and its
  tooltip go. The expanded ChainDetail keeps its QoS graph — a different
  surface, where the composite score stays readable per chain without being
  ranked in the rollup.

## [0.23.0]

### Added

- **The drift gate says why the method catalog moved.** `check-spec-sync`
  compares each spec's resolved surface — imports merged transitively — so a
  change to a base spec moves every importer at once, and the old output
  listed the importers: `methods changed (43): 0G, ALFAJORES, ARBITRUM, …`,
  leaving the reader to work out that `ethereum.json` changed. Each changed
  spec now prints what it gained, lost and altered (`ARBITRUM +1 -0 ~0`), and
  the summary names the base every changed spec is or imports — "one
  base-spec change, not 43 unrelated ones" — or says the specs changed on
  their own. Attribution reads `imports` from the fetched specs and degrades
  to counts alone if that read fails, so it can never turn a drift into a
  crash. Verified the two shapes that motivated it: a method added to `ETH1`
  flags 43 importers under one cause, and a spec that swaps an import for the
  equivalent explicit method list stays green, because nothing it resolves to
  changed.
- **`/chain-resync` — the runbook for a red gate.** A repo skill keyed on the
  lines the gate prints: new chains (icons, explorers watched in a browser,
  runnable defaults), a base-spec change (regenerate and commit), a removed
  chain, a renamed one, explorer and roll-call moves, then release, PR and the
  docs-site follow-up. The gate's footer points at it; the existing rule stays
  as the reasoning behind each step.

## [0.22.0]

### Added

- **Chain resync — fourteen Substrate chains arrived upstream.** lava-specs
  added Acala (`ACA`), Aventus (`AVT`, `AVTT`), Bifrost Polkadot (`BNC`),
  Basilisk (`BSX`), the Enjin Relaychain and its Canary (`ENJ`, `ENJT`), Heima
  and its Paseo testnet (`LIT`, `LITT`), peaq and Agung (`PEAQ`, `PEAQT`),
  Shiden (`SDN`), NeuroWeb (`TRAC`) and Robonomics (`XRT`), which is what the
  drift gate caught on the 0.21.0 push. All fourteen open the Try-it drawer on
  runnable Substrate defaults with no new hint — the family already had them.

  Nine icons are vendored (`acala`, `aventus`, `basilisk`, `bifrost`, `heima`,
  `neuroweb`, `peaq`, `robonomics`, `shiden`); the five testnets inherit, and
  every chain in the map still resolves to a real SVG. Twelve of the fourteen
  gained an explorer whose block page was watched rendering height 1000:
  Subscan for Bifrost, the Enjin Relay and Canary Relay, peaq, Agung, NeuroWeb
  and Robonomics; Acala's own Blockscout, since `acala.subscan.io` is gone;
  Statescan for Heima; Aventus's own explorer for mainnet and testnet, whose
  router namespaces every block page under `/aventus/`. Basilisk and Heima
  Paseo are recorded as accepted gaps with the reason.

  261 chains, 218 with an explorer, 173 primaries linking a height.

### Fixed

- **Enjin Matrixchain linked to the Relay chain's explorer.** `ENJIN` pointed
  at `enjin.subscan.io`, which Subscan titles "Enjin Relay Block Details" — a
  different network, the same failure as Celo Alfajores in 0.18.1. The
  Matrixchain lives at `matrix.subscan.io`, watched rendering a height; the
  Relay host now belongs to `ENJ`, the chain it was serving all along.
- **A testnet named without a testnet word stayed on the fallback icon.**
  `generate-chain-map.mjs` demoted "Canary Relaychain" (`ENJT` ← `ENJ`) to a
  testnet AFTER the pass that lets testnets inherit their mainnet's icon, and
  that pass skips mainnets — so ENJT wore `default.svg` next to an ENJ that
  had one. The demotion runs first now.
- **The explorer registry snapshot was re-fetched**, which is what resolved
  peaq, Agung and Shiden from chainlist. Along the way Berachain's row moved
  to Berascan alone (Beratrail is no longer listed), Bepolia gained a block
  link on `testnet.berascan.com`, and Celestia picked up two chain-registry
  home pages.

## [0.21.0]

### Added

- **A deployment can pin every metrics query to one label value** —
  `METRICS_SCOPE_LABEL` + `METRICS_SCOPE_VALUE`. One dashboard per zone
  against a shared Prometheus showed every zone's routers: the config route
  reads the mounted values file and is per deployment by construction, but
  the metrics routes queried the store with no matcher of their own, so a
  zone with 2 routers rendered another zone's 15. The pair is a base scope on
  the one client every service derives from, so it reaches every query —
  `cache_*` (the deployment owns its cache, unlike a router), the router
  discovery behind the "All routers" filter (which now lists only this
  deployment's routers), and the raw `/api/metrics/query` passthrough — and
  the per-request `?router=` scope stacks on top of it. Half a pair, or a
  value that cannot sit in a label matcher, refuses to boot rather than
  reading the whole store under a scoped name. Unset is byte-identical to
  before. The api refuses to boot when the pair collides with
  `ROUTER_SCOPE_LABEL` (two matchers on one label is never what anyone
  configured), and warns at boot when the scope selects no router series
  (a value one typo off is otherwise every panel empty with no error
  anywhere).
- **A query string on `PROMETHEUS_URL` now reaches every call.** The client
  resolves each api path against the base URL, which drops the base's query
  string — so a proxy that takes its tenant or filter from the URL silently
  lost it. The base's parameters are carried over on every request. (This
  is not a way to scope by label: Prometheus ignores unknown parameters —
  use `METRICS_SCOPE_*` for that.)
- **Failed Prometheus calls are logged.** The client folds a non-2xx, an
  unreachable store and a `status: "error"` envelope into an empty result,
  which the panels degrade on — correct for "no data", but a bad URL or a 401
  read exactly like a quiet router. Each distinct failure now warns once a
  minute in the api log, with the status, the response body and the query.

### Fixed

- **The scope walker treated any metric-with-labels it did not scope as a
  nameless selector.** `cache_total_hits{zone="a"}` under a router scope
  became `cache_total_hits{service="…",zone="a"}` — the `{` after a skipped
  metric fell through to the `{__name__="…"}` branch. Unreachable from the
  builders before (none emits a labelled `cache_*` selector), reachable
  through the passthrough, and hit on every query once a deployment scope
  runs first.

## [0.20.3]

### Fixed

- **WebSocket is served on every jsonrpc / tendermintrpc endpoint, and the
  console now says so.** The ws capability chip, the WSS url on the endpoint
  sheet and the Try-me HTTP/WS toggle all keyed off a `ws://` / `wss://`
  node-url in the mounted values file — so an endpoint whose upstreams are all
  HTTPS showed no WebSocket at all, while the router was answering handshakes
  on it. Both listeners register `/ws` and `/websocket` unconditionally, so ws
  availability is a property of the interface: `ifaceServesWs` is what those
  three surfaces read now. The endpoint sheet also stops looking for a separate
  `websocket` listen port that the router has no concept of — the upgrade rides
  the interface's own address, path-scoped.

  The upstream `wss://` url keeps its own meaning: it is the leg
  **subscriptions** ride. With none configured the router refuses every
  `*_subscribe` while plain calls over the same socket relay normally, so the
  Try-me drawer flags subscription methods with `no ws upstream` instead of
  hiding the transport that works.

## [0.20.2]

### Fixed

- **An upstream with no traffic is no longer an upstream we know nothing
  about.** The Upstreams roster read the QoS gauge the router's *routing* path
  writes (`rpc_endpoint_selection_score`), which only exists once a relay has
  been routed — and a backup sits in a pool the router consults only on
  failover, so it never appeared there. The roster then folded the QoS column
  into the "No recent traffic" cell anyway, discarding the score even where one
  existed. So a configured backup showed as a blank row, while the router was
  in fact scoring it every few seconds.

  `/api/metrics/upstreams` now reads `rpc_optimizer_selection_score` first, per
  row, falling back to the old gauge. Both gauges are filled by ONE optimizer
  computation, so this is the same number on a schedule that does not wait for
  traffic: the router's probe loop scores every configured upstream, backups
  included. New `scoreSource` field names which gauge a row used, and a
  fallback score that may be out of date is dimmed, with the reason on hover.

  A row with no traffic also stops being a special case in the roster: `0`
  requests and three em dashes say it in the table's own language, where the
  sentence that used to span those four cells broke the column alignment and
  repeated the BACKUP badge two columns to its left.

### Added

- **Block polls are reported per upstream** — `polls: {ok, failed}` on
  `/api/metrics/upstreams`, from `rpc_endpoint_fetch_latest_{success,fails}`,
  surfaced on the upstream deep-dive (not in the roster, where it was a
  sentence in a numeric table).
  The router's chain tracker polls every configured upstream on the chain's own
  cadence whatever the traffic, so this is a liveness signal an idle row still
  has. Both counters at zero is reported as "not polled in this window", never
  as healthy: a poll gate suppresses polls that served traffic or a peer pod's
  poll already made redundant.

### Changed

- **The upstream empty state reports what the router did, instead of asserting
  what it did not.** It claimed "probes are passing" and "Probes healthy ·
  standing by as backup" as static text on every upstream, whatever its real
  health and whatever its role — a probe result nothing had read, on the one
  panel that exists because we have no measured numbers to show. It now shows
  the upstream's health, its live QoS, its block polls and its latest block,
  each omitted when the router does not report it.
- The Availability tooltip on the upstream deep-dive said "successful synthetic
  probes"; the figure is the success rate of real requests routed to that
  upstream. Reworded, and it now points at the poll counts for the probe-side
  answer.

## [0.20.1]

### Fixed

- **The Metrics page no longer answers before it has heard back.** Its seven
  reads take a few seconds, and every panel treated "no data yet" and "this
  build does not emit that" as the same state — so a loading page asserted
  `cache not enabled on this build`, `retry counters not emitted by this build
  yet`, `across 0 upstreams`, `No upstreams configured yet.`, `consistency
  check failed — response behind seen head`, and, worst, a green tick reading
  **No errors on this chain in the selected window**. Those are claims about
  the deployment, made while the question was still in flight; an operator
  opening the page mid-incident was told everything was fine. Panels now show
  a ghost of their own content until the answer arrives, and the honest-empty
  wording appears only once there is an answer to be honest about.

### Added

- **One loading vocabulary, in `components/gateway/Skel.tsx`.** Content-shaped
  ghosts sized to the value they replace, sharing a single keyframe and
  duration: mounted in the same frame they sweep in phase, so the page reads as
  one surface settling rather than seven spinners. Nothing moves when the data
  lands — the hero cards measure the same in both states. Ghosts render on the
  first load only, never on the 15s poll; a refetch that already has numbers
  keeps them and shows a breathing dot instead, which is also the first cue
  that a window change is re-reading under the old figures.

## [0.20.0]

### Added

- **The Try-it method picker searches.** A customer opened a ticket for
  `eth_getBlockByHash`, which the catalog has carried for ETH1 and 42 other EVM
  chains all along — behind "Show all", under a native `<select>` whose popup
  covers the very button that would have said so. Typing a method name now
  finds it whatever list it is in, across every tier: `getblockbyhash`,
  `get block by hash` and `eth_getblockby` all reach the same command, and
  `bank balances` reaches `/cosmos/bank/v1beta1/balances` past the version
  segment that stops a contiguous match. A query that matches nothing says so
  instead of showing a blank list.

### Changed

- **The picker says how much of the list it is showing, and what the rest is.**
  Twelve entries read as a complete list. The short list is now headed
  `Ready to send · showing 12 of 52`, "Show all N methods" is the last row
  INSIDE the list rather than a button underneath it, and expanding splits the
  tier into `Ready to send` / `Needs params` / `Not verified` with counts. The
  short list itself is unchanged — it is a promise that everything in it runs
  as-is, and a Cosmos LCD's hundred paths are why it exists.
- **A command the catalog cannot classify now says so.** `ready` and
  `needsInput` are claims the generator can prove; a command with neither is
  one nobody has checked. That third state rendered as silence, which reads as
  "safe to send" — it is how `eth_getBlockByHash` came to fire `[]` at a node
  and fail with an unexplained RPC error. It carries a neutral `not verified`
  tag, deliberately distinct from the amber `needs params`: we know one takes
  input, and we do not know about the other.

### Removed

- **`TENANT_ID` is no longer read into config.** The api never named its own
  org: the multi-tenant store pins `X-Scope-OrgID` from the credential that
  authenticated, so a config field holding a tenant name was an invitation to
  move the tenancy boundary into a values file. The chart still sets the env;
  nothing reads it.

## [0.19.0]

### Added

- **The api authenticates its Prometheus calls.** `PROMETHEUS_USERNAME` +
  `PROMETHEUS_PASSWORD` go out as `Authorization: Basic` on every query, and
  `PROMETHEUS_ORG_ID` as `X-Scope-OrgID` — what a per-tenant read path in front
  of a multi-tenant Mimir asks for. Both halves of the pair or no header: half a
  credential would turn every query into a 401 that reads, from the dashboard,
  exactly like "no data". Unset env is byte-identical to before.
- **Readiness is an instant query, not `-/ready`.** That route is
  bare-Prometheus only — Mimir's `/prometheus` API and a query-only proxy don't
  serve it, so against the real read path the pod would never have gone Ready.
  `vector(1)` also carries the credential, so a rejected one fails readiness
  instead of rendering as empty panels.

### Changed

- **Chain resync — lava-specs dropped 47 REST names shadowed by a
  placeholder-shape twin.** Across 26 Cosmos-family chains the Try-it
  catalog loses `/cosmos/auth/v1beta1/bech32/{address_bytes}` (×26),
  `/ibc/apps/transfer/v1/denom_hashes/{trace}` (×15) and one chain-specific
  path each on Canto, Stride, Elys (×3) and Lava. Every one of them was a
  "needs params" row whose concrete twin already sat in the list, so nothing
  runnable goes away. No chains arrived or left; map, explorers and roll-call
  files are unchanged.

## [0.18.5]

### Fixed

- **The REST names declared under two internal paths now say so.** TON declares
  `/estimateFee` and `/runGetMethod` under both v2 and v3. The catalog already
  marked them; the drawer shows it on the router leg, where the name resolves to
  one collection and the other is reachable only direct.

## [0.18.4]

### Fixed

- **Prefixed REST identifiers did not route.** 0.18.3 recomposed REST commands
  as internal path + api name (`/v2/getMasterchainInfo`) on the reasoning that
  the router owns internal-path routing. It does — but not by reading the path
  off the request. The router matches REST by api name alone
  (`matchSpecApiByName`) and then dials the node-url pinned to that name's
  collection, so a prefixed path matches nothing. Against a TON router:

  ```console
  $ curl -s localhost:3460/getMasterchainInfo     | head -c 48
  {"ok":true,"result":{"@type":"blocks.masterchainInfo"…
  $ curl -s localhost:3460/v2/getMasterchainInfo
  {"code":12,"message":"Not Implemented","details":[]}
  ```

  The path is metadata now (`ip`), never part of `m`. TON keeps all 51 methods
  and every one of them is sendable again. It also un-breaks the curated hints,
  which are keyed by spec api name and had stopped matching TON entirely.

### Added

- **The direct-to-upstream leg composes internal paths.** It addresses one
  upstream url by hand, so it reproduces what the router builds: prefix the
  path when the upstream serves the shared root (the router's
  `autoGenerateMissingInternalPaths` appends the same segment), leave it off
  when the url is already that version's root. Tatum's TON entries — v2 at the
  host root, v3 under `/api/v3`, each pinned with `internal_path` — were being
  sent `…/v2/v2/getMasterchainInfo` and `…/api/v3/v3/accountStates`.

  Picking a method from another internal path than the upstream is aimed at is
  refused before Send, the way a backup-tier pin is: no prefix reaches it, and
  relaying the vendor's 404 would read as a verdict on the request.

- **The command dropdown groups by internal path.** A chain that splits an
  interface across versions reads as versions instead of one alphabetical run,
  and the selected command carries its path as a tag — TON declares
  `/estimateFee` and `/runGetMethod` under **both** v2 and v3, and they are
  different calls. Those two are marked ambiguous in the catalog: the router's
  REST lookup is keyed by (name, verb) with no path, so one collection wins and
  the other is only reachable direct.

## [0.18.3]

### Fixed

- **The Try-it catalog kept one internal path per interface and dropped the
  rest, without saying so.** `pickPath()` preferred `""` and otherwise took the
  path with the most methods, so every other path vanished with no roll-call
  entry. AVAX had been missing its `/P` and `/X` methods on those grounds since
  it was added; TON made it visible, losing all 22 `/v3` methods the moment its
  `""` path went away.

  Every internal path is emitted now. REST identifiers are recomposed as
  internal path + api name (`/v2/getMasterchainInfo`) — the path a client sends
  through the router, which owns internal-path routing — so the two names TON
  repeats across v2 and v3 (`/estimateFee`, `/runGetMethod`) stop colliding.
  JSON-RPC names are left alone: the router resolves those by method name, so
  AVAX's `platform.*` and `avax.*` need no prefix.

  TON goes back to 51 methods, AVAX from 70 to 103.

## [0.18.2]

### Fixed

- **Two upstreams on the same host rendered as the same row.** lava-specs split
  TON's v2/v3 onto `internal_path` collections, so a provider can now pin one
  node-url per version — TON on Tatum serves v2 at the root and v3 under
  `/api/v3`. Both normalizers dropped the field, and `maskNodeUrl` reduces a url
  to scheme+host because upstream paths carry api keys, so the two node-urls
  arrived on screen identical with nothing to tell them apart.

  `RouterNodeEndpoint` now carries `internalPath`, both normalizers read it
  (`internal_path` in helm values, `internal-path` in an SR_CONFIG file), and the
  upstream row renders it as a badge. The direct relay has the same blind spot —
  it appends a caller-supplied path to the endpoint base, and the correct path
  now differs per node-url — but prefilling that path changes relay behaviour
  and is left for its own change.

### Changed

- **TON's try-it catalog went from 51 methods to 29.** The v2/v3 split removed
  the `""` internal path, and `pickPath()` keeps exactly one path per
  (interface, tier) — preferring `""`, else the path with the most methods — so
  it now keeps `/v2` and drops the 22 `/v3` methods. Same shape AVAX has always
  had, where `/P` and `/X` are absent for the same reason. Only 2 of the 51
  names collide once the version prefix is stripped, so a path-aware catalog
  could carry 49; making the generator and the try-it dialer internal-path aware
  is its own change.

## [0.18.1]

### Changed

- **Chain resync — two chains arrived upstream, and one of them took another's
  chain id.** lava-specs added `CELOS` (Celo Sepolia) and `SONICB` (Sonic
  Blaze), which is what the drift gate caught. Sonic renumbered its testnets in
  the process: `0xdede` (57054) is now Blaze and has its own spec, while
  `SONICT` became `0x3909` (14601).

  That matters because the curated Sonic testnet explorer had been verified
  against `0xdede`, so it belonged to Blaze — leaving it on `SONICT` would have
  pointed that chain at a different network, the same failure as Celo
  Alfajores below. The entry moved to `SONICB`, and `SONICT` gained
  `explorer.testnet.soniclabs.com`, watched rendering a height. `CELOS`
  resolves from chainlist to `celo-sepolia.blockscout.com`, also watched.

  247 chains, 205 with an explorer, 161 primaries linking a height.

### Fixed

- **A sweep of all 213 explorers found 23 dead, moved or wrong-network links.**
  The catalog had never been checked as a whole. Every primary explorer was
  loaded in a real browser: 141 worked, and the rest had rotted in the way
  registry data does — nobody updates a row when a host dies.

  **Celo Alfajores was pointing at a different chain.** `alfajores.celoscan.io`
  now redirects to `sepolia.celoscan.io`, so anyone checking an Alfajores height
  was reading Celo Sepolia. It moves to `celo-alfajores.blockscout.com`.

  **Hosts that no longer resolve**: `ftmscan.com` (Fantom's Sonic rebrand),
  `holesky.beaconcha.in`, `holesky.etherscan.io`, `sepolia.kakarotscan.org`,
  `explore-testnet.vechain.org`. Fantom mainnet moves to
  `explorer.fantom.network`, which serves `/blocks/<n>` — plural, so it takes
  the `blocks` kind.

  **Retired or moved deployments**: `agoric.explorers.guru` emptied out exactly
  as Lava's did (→ `atomscan.com/agoric`), Canto's neobase explorer answers
  "Deployment Paused" (→ `explorer.tcnetwork.io/canto`), Cronos `.org` → `.com`,
  Flow `flowscan.io` → `flow.com`, Mantle Sepolia → `sepolia.mantlescan.xyz`,
  Story → `www.datanetscan.io`, beaconcha.in Sepolia → `light-sepolia`,
  Avalanche P-Chain → `build.avax.network`.

  **Nine chains become recorded gaps** rather than dead links: Fantom testnet,
  Holesky beacon, Kakarot Sepolia, VeChain testnet, Secret and Stride testnets,
  Sei testnet and both Berachain bArtio entries.

  Coverage is 204 chains with an explorer and 41 recorded gaps; 159 primaries
  can still link a height.

  Left alone deliberately: five Mintscan entries whose only fault is a `www.`
  redirect, and 18 Cloudflare-challenged hosts where nothing is proven either
  way from a build network.

## [0.17.1]

### Fixed

- **Fourteen chains were home-only because nobody had tested them.** Hyperliquid
  rendered as plain text on the dashboard while `hyperevmscan.io/block/…` works
  perfectly in a browser. An audit of why each curated entry was home-only found
  24 of 36 labelled "home probed" — the home page answered and **the block page
  was never opened**. The rule said a shape must be watched; nothing enforced
  that watching was ever attempted.

  The tooling compounded it: Cloudflare-fronted explorers answer 403 to `fetch`,
  and those were recorded as unverifiable. A scripted Chromium with a real
  user-agent gets through most of them, so several "cannot be verified from this
  network" verdicts were an artifact of the check, not a fact about the site.

  Re-tested, each watched rendering the requested height: `HYPERLIQUID`,
  `SONICT`, `SPARK`, `ETHEREUMPOW`, `FUELNETWORK`, `MOVEMENT`, `MINA`, `MINAT`,
  `TON`, `TONT`, `STACKS` and `STACKST` gain a block link, and `SUI`, `SUIT` and
  `IOTA` gain one on `/checkpoint/<n>` — a new kind, since those chains count
  checkpoints and a checkpoint number is what the router reports as their latest
  block. `TRX` and the beacon chains upgrade from unverified to watched.

  **159 of 213 primaries can link a height, up from 145**, and the unverified
  count drops from 19 to 10.

- **Starknet Sepolia was shipping a link that renders nothing.** It pointed at
  `sepolia.voyager.online/block/<n>`, which answers 200 and shows no block —
  exactly the failure the catalog exists to prevent, carried in on an
  `unverified` label. It is home-only now.

- **The chains that really are home-only now say why**, from a test rather than
  an assumption: Avalanche P-Chain and Concordium render without the block,
  Casper answers "Nothing Found" because its block page takes a hash, Bittensor
  404s, VeChain rate-limited, XRPL testnet has the right route but pruned
  ledgers, and Sui devnet resets.

## [0.17.0]

### Added

- **Every block height on the Metrics pages links to that block on the chain's
  own explorer.** The catalog landed in 0.16.5 and nothing read it: a router's
  tip and each upstream's tip printed as bare numbers, and checking one against
  the public chain meant hand-typing a URL. Both `Latest block` columns — the
  Routers table and the Upstreams roster — are now links, and the chain icon or
  name opens the explorer's home page.

  The rule is **a value links to the block page, an identity links to the
  explorer home**, and it is forced by what the catalog can honestly offer: 145
  chains have a proven block-page shape, 68 have an explorer but no shape, and
  32 have neither. So Ethereum's height opens `etherscan.io/block/…` while
  Hyperliquid's stays plain text with its icon opening `hyperevmscan.io` —
  `ExplorerBlockLink` never falls back to a home page, because a click on a
  specific height that lands on a front page has misled the reader.

  It stays a table: same tabular figures, underline and pointer on hover only,
  opens in a new tab, and the title names the explorer before you click. Both
  `Latest block` column tips say a height is clickable and that chains without a
  verified block page show it plain — otherwise nobody finds it.

## [0.16.6]

### Changed

- **The Via router leg is struck through and turned off on a backup upstream.**
  Explaining why a pinned request can't reach a backup still left the control
  that fires it enabled, so the drawer went on offering a send whose only
  possible answer is `-32000 Selected provider not available`. It now reads as
  what it is — crossed out, dimmed, unclickable — and hovering it gives the
  one-line reason ("Backup upstream — the router reaches it only after every
  primary is exhausted, and picks the backup itself. Send it direct instead.").
  The full version stays in the banner.

  The hover lives on a wrapper rather than the button: a disabled control takes
  no pointer events, so a `title` on it would never be shown — and the point of
  turning this one off is that the reader can ask why.

  Everything that would fire the same doomed request goes with it: **Compare
  both** (a refusal beside a real answer measures nothing) and, on a row with
  no url the api can dial for the selected transport, **Send** itself, both
  carrying the same hint. A backup row also never renders the router leg as the
  selected one, even when the drawer has nowhere else to sit.

## [0.16.5]

### Fixed

- **31 explorer rows claimed a block link nobody had seen work** — 23 of them
  the primary, the one a UI would use. The generator matched a link-shape
  `kind` on a registry row's *transaction* and *address* templates and then let
  that kind contribute its own `block` shape on top, which is exactly the
  invention the catalog documents itself as refusing. On Lava's STAVR explorer
  the invented `/block/<height>` renders an empty shell; on AstroStake it falls
  through to the dashboard. A shape is now either supplied by the registry,
  **inherited from a proven shape on the same host**, or absent: `cosmos/chain-registry`
  spells out Mintscan's `/blocks/<height>` on COSMOSHUB and leaves it null on
  the twelve other Mintscan deployments, and those twelve now say `inherited`
  rather than passing as registry-asserted. Hosts that proved nothing anywhere
  are home-only.

- **Lava pointed at two dead explorers, and now links blocks like any other
  chain.** `explorer.finteh.org/lava` is unreachable, and `lava.explorers.guru`
  redirects to `explorers.guru`, whose catalog lists 10 mainnets and 5 testnets
  with Lava among none of them. Both shipped only for being first in
  `cosmos/chain-registry`'s list of eleven validator-run rows.

  `LAVA` and `LAV1` are now curated from
  [docs.lavanet.xyz/block-explorer](https://docs.lavanet.xyz/block-explorer/) —
  `lavacenter.xyz/lava` and `lavatest.mellifera.network/lava`, both watched
  rendering a requested height. Note for whoever owns those docs: the explorer
  the page calls **official** is the dead `lava.explorers.guru`.

  The resync rule now says to check a chain's own documentation before taking
  a registry's first row, since that is what a registry cannot tell you — and
  to treat the page as a lead rather than as truth, since Lava's still names a
  retired explorer.

- **Doubled slashes are normalised.** chain-registry hands LAV1
  `https://lava.explorers.guru//transaction/…`, which shipped verbatim.

### Changed

- **The catalog links a block height, and nothing else.** It stored three
  shapes per chain — block, transaction, address — while the dashboard holds
  exactly one value a public chain can confirm: a height. It has no
  transaction hash and no chain address anywhere (`provider_address` is an
  upstream's name, not an on-chain address). 321 templates addressed values
  that did not exist, and 18 chains — NEAR, MultiversX, LAV1, Celestia and
  others — carried nothing else, reading as covered while the UI could not
  build a single link from them. Those are honest home-only entries now.

  The API is `explorerBlockUrl(spec, height)` and `explorerHome(spec)`; the
  kind table drops from eleven three-ref shapes to seven block shapes.
  `explorerBlockUrl` also refuses anything that is not digits, so a hash passed
  by mistake cannot become a link. 143 of 213 primaries can link a height; the
  other 70 offer a home page and say so.

## [0.16.4]

### Changed

- **Chain resync — the explorer registries re-fetched from live.** The catalog
  shipped in 0.16.0 was built from a registry snapshot captured mid-development;
  this is the first full resync on top of it. Both registries were re-read
  (chainid.network, plus all 433 `chain.json` files in cosmos/chain-registry)
  and every generated catalog reproduced **byte-for-byte**. Nothing upstream had
  moved: the snapshot was already current, and coverage is not limited by it.

- **Three chains that had no explorer now have one**, each watched rendering in
  a browser rather than assumed:
  - **EOS** → EOS Authority, with a verified block link. It had been recorded as
    having none since bloks.io started redirecting to `explorer.xprnetwork.org`,
    a different chain.
  - **Tezos Shadownet** → the TzKT deployment for that network, block link
    verified.
  - **Ice Open Network** → its ION explorer, home page only; no deep-link shape
    was watched, so none is offered.

  Coverage is 213 of 245 chains, 61 of them hand-checked.

- **The remaining gaps carry evidence instead of a shrug.** Three that were
  re-tested this resync now say what was actually observed and when:
  Litecoin testnet (its explorer's routes exist but the deprecated testnet3
  backend answers 502 for block data), Monero testnet (the host resolves but
  errors on the block route), and Koii (its explorer serves a certificate for a
  different name, so no browser reaches it).

## [0.16.3]

### Fixed

- **Try now offered a pin the router can never honour.** `lava-select-provider`
  is matched against the router's primary pool only. A backup-tier upstream
  lives in a separate pool the router reaches solely when every primary is
  exhausted, and it picks among those by QoS itself — the header is never read
  on that path, so pinning a backup answers `-32000 Selected provider not
  available` however healthy the upstream is. The drawer pinned anyway and
  presented the refusal as if the upstream were at fault.

  A backup row now opens on **Direct to upstream** when the api can dial it —
  the one path that reaches a backup — wears a `backup` tag, and reads the
  reason instead of a failed request. Via router stays selectable, and the
  Comparison row labels its leg `pin refused` rather than `pinned to X`. The
  tier is read per endpoint row: one node can be primary on one chain and
  backup on another.
- **"Test connection" stopped offering a probe it knows can't land.** The modal
  pins to the upstream it names, so on a backup row it could only ever go red.
  It now explains the pool split and points at the drawer's direct mode. When a
  node is primary on one chain and backup on another, the probe picks the chain
  where the router will actually route to it.

## [0.16.2]

### Fixed

- **A gated upstream answered 401 on the direct leg while the router's leg
  answered 200.** A vendor key does not always live in the url: `auth-config`
  on a node url puts it in a header (`Authorization: Bearer …`) or a query
  string, and the router attaches it to every relay it sends there. The
  direct-to-upstream relay dialed the bare url, so for those endpoints the
  comparison read as an upstream fault — the one reading it cannot make, since
  the only difference was a header the dashboard never sent. The relay now
  sends the endpoint's `auth-config` headers (on the ws handshake too) and
  appends its `auth-query` the way the router's own `AddAuthPath` appends it,
  and `redactSecrets` scrubs that credential out of whatever the upstream
  echoes back.
- **A credential the values file names but doesn't carry now says so.** The
  chart runs `envsubst` over the rendered router config, so a token is often
  written `${VENDOR_TOKEN}` and handed to the router's container from
  `miscellaneous.routers.env`. Placeholders resolve against that block's
  literal `value:` entries — and only those; a `secretRef` lives in a
  Kubernetes Secret the dashboard doesn't mount, and the api's own environment
  is deliberately not a source (a values file could otherwise name
  `${AUTH_SECRET}` and have the relay carry the dashboard's signing key to an
  upstream host). What can't be resolved answers `422` naming the missing
  variable instead of dialing a literal `${VAR}`.
- **"Test connection" tested whichever upstream the router felt like.** The
  per-upstream modal POSTed through the router with no pin, so a green
  "Connection successful" said nothing about the upstream whose row opened it.
  It now sends `lava-select-provider`, like the Try-now drawer.
- **The relay resolves a node name the way the pin header is folded.** Exact
  match first, then lowercased with spaces to dashes — the chart's own folding.
  The two halves of the drawer address an upstream by one vocabulary whichever
  casing the caller holds, and a folded name two nodes answer to resolves to
  nothing rather than to a coin flip.

## [0.16.1]

### Fixed

- **The Routers table is a table of routers again.** It was keyed by chain, so
  two routers serving one chain collapsed into a single row — which then wore
  the first router's name (`.find(r => r.spec === …)`) beside the whole chain's
  upstream count, and the second router had no row at all. Rows are now keyed on
  the config router id, and the upstream count comes from the values file, so it
  is the router's own.

  What a row can honestly claim differs, and the row says which. No series
  carries a router: `smartrouter_*` is labelled with the chain. Where the
  collector reports a per-target label for a router, its chain-level numbers are
  re-read through that label and are genuinely its own. Where it does not and
  the chain has siblings, the rows show the shared chain-level figures marked
  **shared**, naming who else is counted in — two such rows carry the same
  numbers on purpose, and adding them up would double the deployment's traffic.

- **`GET /api/metrics/routers-rollup`** backs it. One chain-level read per spec
  is shared by every router that cannot be scoped, so the extra rows cost no
  extra queries.

### Changed

- **The Latest block column is the number alone.** The `39s behind · refresh
  17s · 2 ifaces` sub-line was a per-interface diagnostic in a rollup table. The
  per-upstream lag stays on the Metrics · Upstreams roster, and the full
  per-interface detail stays on `GET /api/metrics/block-heights`.

## [0.16.0]

### Added

- **Every chain now knows where its block explorer is.** `explorersFor(spec)` /
  `explorerUrl(spec, ref, value)` in `@sr/shared` resolve a Lava spec index to
  the chain's official explorer and to a deep link for a block height,
  transaction or address — the receipt for every number the dashboard prints
  about a chain. 210 of 245 chains are covered; the other 35 are recorded as
  deliberate gaps with a reason. No UI consumes this yet.

  The join key is the spec's own `chain-id` **verification** (`ETH1` → `0x1`,
  `COSMOSHUB` → `cosmoshub-4`), which makes 130 of the entries derivable from
  `ethereum-lists/chains` and `cosmos/chain-registry` instead of hand-written.
  Both registries are read from a **committed snapshot**, so the CI drift gate
  stays a lava-specs check and a third party editing an explorer url can never
  fail an unrelated PR.

  Link shapes are an eleven-row `kind` table rather than three URL templates
  per chain, and a kind is assigned only when the registry's own template
  proves it or a person watched the page render. Every row carries a
  `verified` field saying which of those happened — or, for 22 rows behind
  Cloudflare bot management, that it could not be checked and why.
  `explorerUrl()` returns **null** rather than a guessed URL, and a kind's
  `block` template always takes a height, so the hash-addressed explorers
  (NearBlocks, MultiversX, cspr.live) ship no block link at all.

  Two chains were wearing the wrong explorer before this landed and would have
  linked to the wrong chain entirely: chainlist has id collisions, and Astar
  Shibuya resolved to Japan Open Chain (both claim 81) while Hyperliquid
  resolved to Wanchain Testnet (both claim 999). The generator now prints every
  spec-vs-chainlist name mismatch on each run, and the overlay carries both
  corrections.

- **`apps/web/scripts/probe-explorers.mjs`** — checks that every explorer the
  dashboard would link is still up and has not started redirecting to another
  site. It classifies bot-management refusals (401/403/429) as *challenged*
  rather than failed, because a 403 is the script being turned away rather than
  evidence about the URL. Not wired into CI: it talks to several dozen third
  parties, whose flakiness must never fail a PR. It caught bloks.io redirecting
  to XPR Network, a different chain — EOS is now recorded as having no verified
  explorer instead of linking to one.

- **`docs/CHAINS.md`** — one reference for what the dashboard knows about a
  chain: the catalogs, the explorer join key and its traps, the kind table, the
  verification statuses, and how to add or correct an entry.

### Changed

- **The spec-drift gate covers five artifacts, not three.** The explorer
  catalog and its roll-call join the chain map, the method catalog and the
  no-runnable-defaults roll-call, so a chain arriving without an explorer fails
  the build rather than passing unnoticed. `chain-resync.md` carries the
  procedure.

## [0.15.0]

The dashboard opened on a day. The question people open it to answer is "what
is happening now".

### Changed

- **The default time window is 30 minutes.** Over a day, a chain that has been
  failing for ten minutes is 0.7% of the window judging it — the average absorbs
  the incident that made you open the page. The cost is honest and worth naming:
  uptime, availability and error rate ride far fewer samples over half an hour,
  so they swing more, and on a quiet deployment a 30-minute window can sit below
  the traffic floor and read `0` / `—` where the day view showed numbers. The
  window picker is unchanged and one click away.
- **One source of truth for it.** The default lived in three disconnected
  places, only one of which the UI read: `DEFAULT_WINDOW` (the api's parse path
  for an absent `window=`), a `useState("1d")` literal in `FiltersProvider`
  (what every page actually opened on), and ~18 `window = "1d"` parameter
  defaults across the PromQL builders. All three now read `DEFAULT_WINDOW`, so
  the next change to it is one line. A test pins the value on its own, so
  changing what the product opens on stays a deliberate edit.

Fixed short windows are left alone on purpose: the topbar status strip's own
`window=1h` call, the upstream deep-dive's 1h / 24h / 7d context boxes, and the
custom-range parser's fallback. None of them is "the default window".

## [0.14.0]

Which block is each router on, and how far behind is each upstream? Both gauges
were already on the wire and half-read: the upstream tip rendered with no
context, and the router tip was fetched by `/api/metrics/chains` and dropped.

### Added

- **A `Latest block` column on the Metrics · Routers table**, from
  `smartrouter_latest_block` — the tip the router itself has accepted, per api
  interface, leading with the furthest-ahead one. A Cosmos router serving
  jsonrpc, rest and tendermintrpc has three tips that can disagree, and the row
  says how many interfaces are behind the number.
- **A `Behind` column on the Metrics · Upstreams roster**, and `behindSec` +
  `stale` on `UpstreamMetrics` to back it. **The lag is stated in seconds**, not
  blocks: a block count means nothing across chains, where the same 1,038-block
  delta is 37 seconds on Aptos and would be four months on Bitcoin. Seen on one
  screen: 1 block behind on Ethereum is 12s, 2 blocks on Hyperliquid is 2s.
- **`GET /api/metrics/block-heights`** — every tip for every chain: per router
  deployment × interface, per upstream × interface, each against the chain's
  best upstream tip, in blocks and in seconds. Instant only; these are gauges,
  so there is no window. Takes both router axes.
- **A stale marker.** An upstream whose tip gauge hasn't moved in 15 minutes
  *while the chain kept producing blocks* is stuck, not slow — and the second
  half of that test is what keeps Bitcoin's ~9-minute blocks from reading as
  frozen on every poll.

### Changed

- **The router tip is judged against its own refresh rate, not the clock.**
  `smartrouter_latest_block` advances on accepted tip observations rather than
  on every poll, so it trails the upstream gauge by about one refresh interval
  however healthy the router is — on a fast chain that is thousands of blocks.
  A wall-clock threshold painted all six routers amber on first render. The
  cadence is now measured (`changes(smartrouter_latest_block[15m])`, surfaced as
  `refreshSec`) and the colour grades multiples of it, so a router reads normal
  at one refresh behind and red only when it falls further behind than its own
  update rate explains.
- **A tip that two routers share says so.** That gauge is labelled with the
  chain and never with the router, so two config routers on one chain share a
  single series unless the collector labels targets per router. The cell marks
  it `shared` rather than letting a router filter imply the number is that
  router's own — the same honesty as the roster's `+N shared`.

## [0.13.0]

Which router served this? The roster could only be sliced by chain — and a
chain can have several routers.

### Added

- **A router filter next to the chain one**, defaulting to all routers. Its
  options are the mounted config's routers, because that is the only place two
  routers on one chain are distinguishable: no series carries a router. Picking
  a chain narrows the list to the routers serving it, and picking a chain that
  excludes the selected router clears the selection rather than leaving a filter
  that has quietly stopped applying.
- **A Router column on the Metrics · Upstreams roster**, from `routerIds` on
  every upstream row (new on `UpstreamMetrics`, joined from the values file in
  the api). Two routers declaring one node name share a single series, so such a
  row is marked `+1 shared` — the numbers are both routers' traffic together,
  and splitting them would be an invention. Sortable, and it leads with the
  router you filtered on.
- **`GET /api/metrics/upstreams?routerId=`** — keeps one config router's rows.
  A different axis from the existing `?router=`, which narrows the PromQL by the
  collector's target label; the doc now has a table telling them apart.

- **The router filter reaches the error hotspots too** —
  `GET /api/metrics/errors?routerId=` filters the (chain × upstream) pairs
  through the same config join, since a hotspot names an upstream. The pivots
  behind "Error types" aggregate by chain / method / code and can't be
  attributed, so they are left alone rather than filtered to look narrowed.
- **A title on the Metrics page.** It had none, so the filters were the first
  thing on it and nothing said where you were.

### Changed

- **The chain and router filters belong to the page you set them on.** They
  narrow WHICH data a screen shows, and a narrowing that outlives its screen is
  a trap — you arrive somewhere showing a slice of reality with no memory of
  having asked for one. Navigating clears them (returning to a page too, not
  just leaving it), nothing is persisted, and tab switches within a page keep
  them because the tabs are one screen. The time window still persists: how far
  back you like to look isn't a claim about what you're looking at.
- **Picking a router picks its chain.** A config router serves exactly one, so
  this narrows the panels that aggregate by chain — the only way they can be
  narrowed at all — and the chain box says so instead of the page quietly
  filtering more than it shows.
- **A pair that failed nothing is no longer listed as a failing one.** The
  errors breakdown includes (chain × upstream) pairs whose upstream answered with
  JSON-RPC errors — served relays, not failures — and showed them as
  `0.00% · 0 errors`, which read as padding and made a chain filter look like it
  hadn't applied. Such a row now states the number it does have ("no failed
  relays · 3 answered with a node error"), stays out of the severity palette,
  sorts below the real failures, and is counted apart in the header.
- **"Error types" says what it counts.** Those are all classified error events,
  including the upstream replies the router recovered from, so they can exceed
  the failed-relay total above them — which looked like a contradiction with no
  line of text to explain it.
- **One router control instead of two.** The topbar's scope-only dropdown is
  gone; the header filter sets both axes — the config id always, and the label
  scope when the collector actually reports a matching target. Where it can't
  (no per-router target label, the common case), the page says so: the roster is
  filtered, the chain-level panels stay deployment-wide, because no metric
  records which router served a request.
- **The router list names routers, not chains.** The chain is shown only when
  the router's own name isn't already it — an SR_CONFIG mount names each router
  after the chain it serves, and repeating that turned the list into a list of
  chains.
- **The Upstreams page honours the router filter too**, in all three groupings,
  since the same selection is shared across the app.

## [0.12.0]

One page for the mounted config. The Endpoints tab is gone — the surface it
carried is the Upstreams page's third grouping, and its default.

### Added

- **A "By router" grouping on the Upstreams page, now the default.** One card
  per router in the values file, rows for the (router × interface) endpoints it
  publishes: the interface tag, the configured capabilities, the address to
  dial, the upstream count behind it, and the same click-through detail sheet.
  The page already carved this config three ways in prose — "what does this
  router publish", "who serves this chain", "what does this upstream serve" —
  and the first of them was the one living on its own tab.
- **The Metrics page's chain picker, on the Upstreams page too**, narrowing
  all three groupings: the routers publishing that chain, its own chain card,
  or just the upstreams behind it (a provider card drops the rows for chains
  the filter excludes rather than showing them under a narrowed page). It reads
  the chains the *config* declares, not the ones `/api/metrics/specs` reports —
  a configured chain nobody has called yet still has endpoints to show — and it
  hides itself on a single-chain deployment, where it could only ever restate
  the page. A selection that leaves the config reads as "All chains" instead of
  narrowing everything to nothing.
- **The Try-it console reads identically in the new grouping**, because it is
  the same call: the endpoint's own address, its ws upgrade when the config
  declares one, its upstreams' add-ons, and the chain's live health. Nothing is
  pinned to a single upstream there — the request goes to the router, exactly as
  it did on the Endpoints tab. The per-upstream Try-now in the chain and
  provider groupings still pins its relay, which is what those rows are about.

### Changed

- **One health vocabulary across every panel.** `HealthState` has three states
  and, until now, four wordings: the Upstreams roster said "healthy /
  degraded", the Routers table "Operational / Unhealthy", the upstream
  deep-dive "Live · up / Down", and the Try-it drawer printed the raw wire
  word — so one upstream read three different ways depending on which panel
  you looked at. `lib/health.ts` owns the words and colours now, `<HealthTag>`
  / `<HealthDot>` render them, and `UpstreamRow` carries a `HealthState`
  instead of its own parallel union. The Routers table's wording won, because
  it was the most prominent. `unknown` still means "no metrics in this window",
  never "down".
- **The chain filter is shared, and so is its list.** It lives on
  `FiltersProvider` next to the time window and the router scope, so both pages
  read one selection instead of each holding its own copy. (It is scoped to the
  page you set it on — see 0.13.0, which settled that.) Its options come from
  `useChainOptions()`: the union of the chains the config declares and the
  chains the metrics report traffic for, with each page dimming what it can't
  populate ("no traffic yet" on Metrics, "not in config" on Upstreams) instead
  of dropping it from the list.
- **The Upstreams page honours the shared time window**, with the same
  selector every metrics screen has. It pinned `1d` while already honouring the
  shared router scope, which made it the one screen where the absent selector
  was a silent override — its health figures come from the metrics in a window
  like everything else's.
- **"By provider" is "By upstream".** The product renamed providers to
  upstreams everywhere except that segment label and `ChainGroup.providers`.
- **The chain picker lists chains alphabetically**, on the Metrics page as well
  as the Upstreams page. Its callers' orders were accidents of their sources —
  whatever order Prometheus returns label values in, whatever order the values
  file happens to declare routers in — and neither helps someone hunting for a
  chain by name. Sorted in the component, so a third caller can't reintroduce
  an arbitrary order.
- **The sidebar brand goes home.** Clicking "Smart Router" navigates to `/`,
  which redirects to the default surface — so home stays defined in one place
  instead of being restated in the header.
- **Metrics moved under the "Smart Router" section label** in the sidebar,
  next to Upstreams, instead of floating above it unlabelled.

### Removed

- **The Endpoints tab** (`/endpoints`) and its view. The route is gone, not
  redirected — the same cards are one segmented-control click away, and the
  page's search and mainnet/testnet filters carry over to them.
- **The endpoint create sheet**, whose only entry point was that page's hidden
  "New endpoint" button. Endpoint creation is a Magma Cloud action; on a
  read-only config mount it never had anything to commit.
## [0.11.4]

### Fixed

- **The upstream roster called every provider by a name the router does not
  answer to.** The values file names upstreams for people — `Lava`,
  `Blockdaemon`, `Tatum` — and the chart folds that to
  `lower | replace " " "-"` on the way into the router's own config. The
  router registers the folded string, publishes it on the `provider_address`
  and `endpoint_id` Prometheus labels, and matches the `lava-select-provider`
  header against it exactly. The dashboard reflected the unfolded name, so it
  addressed `Lava` where everything downstream says `lava`, and two things
  broke quietly on the back of one mismatch: every upstream card read "no
  data" (the metrics join never matched, while the traffic sat right there
  under the lowercased label), and every "send this straight to the upstream"
  relay came back `-32000 Selected provider not available`.

  Helm node names are now folded the way the chart folds them. This is a
  stopgap — the router is being taught to match the header case-insensitively
  ([smart-router#285](https://github.com/Magma-Devs/smart-router/pull/285)),
  and the shim comes out once that ships. SR_CONFIG deployments are left
  verbatim: that file *is* the router's config, so its `name:` is already the
  registered provider name.

## [0.11.3]

### Fixed

- **Ethereum Classic wore Ethereum's logo.** `resolveIcon` falls back to the
  first segment of a chain's name slug, and `ethereum` exists — so ETC and
  ETCT rendered under the wrong chain's mark, the same silent borrowing that
  once gave CANTONT Canto's logo. Vendored `ethereum-classic.svg` from
  web3icons (`networks/mono` glyph on the `#01C853` of its `background`
  variant, with the `#111` glyph the house style calls for on a circle that
  light).
- **Arbitrum Nova's icon was the v1 one, unvouched for.** Nova keeps a
  separate mark — it is a separate chain, 42170, a production AnyTrust network
  next to Arbitrum One's 42161 — but the SVG carried over from v1 with no
  provenance entry. Re-vendored from web3icons `networks/mono/arbitrum-nova`
  on the `#EF8220` of its `background` variant: Nova's own orange, not
  Arbitrum One's navy. Arbitrum Sepolia, the real testnet, keeps inheriting
  `arbitrum-one` as it should.
  The map still classifies Nova as a testnet, because lava-specs names it
  "Arbitrum Nova Testnet" — fixed upstream in
  [lava-specs#112](https://github.com/Magma-Devs/lava-specs/pull/112); the
  next resync after that merges flips it to mainnet (115 mainnets / 130
  testnets) and CI's drift gate will require it.

## [0.11.2]

### Added

- **A RACE icon — every chain in the map now has one.** RACE and its testnet
  were the last two on `default.svg`, written off as "wordmark only, illegible
  at icon size". Its wordmark turns out to draw R-A-C-E as thin outlines of
  ascending height on a shared baseline: the outlines can't survive 24px, but
  the staircase can. The glyph is those four columns at the mark's measured
  proportions, and the circle takes a stop from the wordmark's own
  copper-to-peach gradient. `icons 245 matched a local SVG, 0 → default.svg`.

## [0.11.1]

### Changed

- **`generate-chain-map.mjs` names the chains that fell back to `default.svg`**,
  instead of only counting them. A chain with no vendored icon renders fine —
  which is exactly why nobody notices it arrived without its brand — so the
  resync procedure now has something to act on, and the chain-resync rule
  carries the sourcing steps (web3icons `mono` + its `background` colour →
  `tokens/mono` → cosmos/chain-registry → the project's own asset) alongside
  the house style. Leaving a chain on the fallback stays a legitimate choice;
  it just has to be a recorded one.

## [0.11.0]

Try-it defaults that work. Every command the drawer opens on can be sent
as-is, on every chain — and the ones that can't say so.

### Added

- **A runnability state on every catalog command.** `ready` (what ships with
  it is already a complete request), `needs params` (a placeholder, a hint
  that documents the argument instead of curating one, or the spec's own
  `block_parsing` naming a positional argument), or neither — unmarked,
  because the catalog doesn't know and won't guess. 1263 JSON-RPC, 2960 REST,
  405 Tendermint and 149 gRPC commands are runnable, covering 163 of the 170
  (spec × interface) pairs.
- **The dropdown opens on the runnable ones**, a dozen at most, curated names
  leading. A curated name no longer earns its place on its own:
  `eth_getTransactionByHash` leads on ETH1, where the hint carries a real tx
  hash, and sits behind "Show all" on every other EVM chain, where it
  doesn't. Everything behind "Show all" that needs input is labelled, in the
  list and on the selected command.
- **Runnable defaults for four surfaces that had none** — XRP Ledger (whose
  JSON-RPC takes `[{}]`, not `[]`), Monero, Avalanche P-chain and Celestia's
  node API. Verified against public endpoints except Celestia's, which is
  auth-gated.

### Fixed

- **CometBFT calls shipped an envelope that could only fail.** `params: []`
  is rejected by every Tendermint method with optional arguments ("expected 1
  parameters ([height]), got 0"), so `block`, `block_results`, `blockchain`,
  `validators`, `commit` and `header` errored on Send. An empty object is
  CometBFT's no-arguments call; all Tendermint params and the interface
  default are `{}` now.
- **Add-on tiers were offered on deployments that can't serve them.** The
  ETH1 spec declares `debug_*` and `trace_*`, so both tiers appeared against
  a router with no such upstream, where every send returns "No Providers For
  Addon". Tiers now follow the add-ons the mounted values file declares, the
  way archive already did.
- **REST commands were sent as GET whatever their verb said** — Tron's wallet
  API and EOS's chain API are POST, and the drawer's request line had been
  printing a verb it wasn't using. A REST POST goes out bodyless, since its
  arguments are in the path.
- **A subscription listed over plain HTTP selected to nothing**: the dropdown
  was built from the unfiltered tier while the selection was looked up in the
  transport-filtered list.

## [0.10.0]

Upstreams roster, grouped the way it gets read.

### Added

- **Group by chain (default) or by provider**, as a toggle beside the search
  and network filters. The roster only ever grouped one way — a card per
  config node, with the chains it serves compressed into its header as
  "Ethereum +4" — which answers "what does this upstream do" and hides "who
  serves this chain, and which of them is the backup". Both groupings read
  off the same rows, so they cannot disagree: a chain card names the chain,
  counts distinct upstreams (one serving http + ws is two rows but one
  upstream), and its rows carry the upstream identity that a provider card
  puts in its header. Chain grouping filters per row, so the search box
  matches either the chain or an upstream serving it.

### Removed

- **The latency / uptime / req-today strip on the upstream card header.**
  Latency was the worst p95 across every chain the upstream serves and
  uptime the most conservative minimum — aggregates that can't overstate,
  and therefore describe no single chain; req-today summed the same way over
  a fixed 1d window the card never named. The per-chain figures stay on the
  Metrics page, where they carry a window and a chain.

## [0.9.1]

### Fixed

- **The gRPC dial address the Try-it snippets print had no port on a
  Kubernetes deployment.** A published gateway hostname sits on the scheme's
  default port, so `publicUrls` carries no `:port` suffix — and grpcurl
  refuses a bare host (`missing port in address`), so every copied command
  from a deployed gRPC endpoint failed. The scheme's default is appended when
  the address carries none (`sui-testnet-grpc.<domain>:443`), an explicit port
  is left alone, and a path is dropped — a gRPC dial address has no room for
  one. Shipped in 0.9.0 the address was already scheme-stripped; this is the
  half of the same fix that only shows up against a Gateway, not a local
  listen port.

## [0.9.0]

Try-it console. Its Command dropdown named ~20 curated methods per interface
and printed raw ids for everything else, REST resolved no names at all, and a
gRPC-only endpoint had no console to open. This release makes the console read
the same on every interface, tier and transport.

### Added

- **A derived display name for every method.** Curated names still win; the
  rest are read out of the method id itself — namespace dropped, camelCase and
  snake_case split, acronyms kept whole, and a vocabulary segmenter for the
  run-together ids bitcoin-family and Tron use (`getblockcount` → "Get Block
  Count"). Covers 89% of the catalog's 1174 JSON-RPC ids, 97% of its gRPC ids
  and 91% of its 2817 REST paths. It fails closed: an id it can't read
  renders exactly as it did before, because a wrong name is worse than none.
- **Curated names for the debug and trace tiers** (11 + 16 entries), which
  were the only tiers with none — so those tiers now open on the methods
  worth trying instead of listing geth's full 75-method debug surface.
- **A HTTP / WebSocket toggle in the drawer.** A ws-capable endpoint is one
  endpoint with two transports (the router serves the upgrade on the base
  interface's address, path-scoped), and the console now drives both:
  the dial address, the request envelope and the subscription methods follow
  the toggle. The Endpoints page previously reached only HTTP and the
  Upstreams page only ws.
- **A real WebSocket reachability check.** On the ws transport the drawer's
  status tag is this browser's own handshake against the exact URL Send will
  use — not the chain's Prometheus health, which says nothing about whether
  the upgrade is served. Click it to re-check.
- **A console for gRPC endpoints with no method catalog.** Only 28 spec
  indices declare a gRPC collection; a deployment can publish a GRPCRoute for
  any chain (Tron's native API is gRPC). Those endpoints now open on server-
  reflection discovery — no borrowed methods from another chain's catalog.

### Fixed

- **REST commands were keyed by their HTTP verb.** A REST command's `method`
  is `GET`/`POST` and its path lives in the label, so every curated lookup
  asked for "GET" and missed: no REST name ever resolved, the curated subset
  was always empty (so the dropdown listed all 213 Cosmos paths at once
  behind a "Show all" button that did nothing), and the line under the
  dropdown showed a bare verb. Keys are now the path, and the request line
  reads `POST /wallet/getnowblock`.
- **gRPC snippets dialed a URL.** grpcurl, grpcio and grpc-go take
  `host:port`; they were handed the endpoint row's `http://host:port`, which
  grpcurl reads as part of the hostname. They also defaulted to TLS against
  plain-HTTP listen ports — all three now switch on the endpoint's scheme.

## [0.8.0]

Kubernetes endpoint addresses. With a helm-values mount the Endpoints,
Upstreams and Try-me surfaces printed `—` and offered no request console: they
resolved an endpoint's address from `localPorts`, which only a raw SR_CONFIG
mount fills in. A Kubernetes deployment has no listen ports — it has Gateway
hostnames — so the dashboard now derives them from the same values file.

### Added

- **`RouterTopology.publicUrls`** (api-interface → URL) on the helm-values
  path, mirroring the HTTPRoute / GRPCRoute hostname scheme those values
  describe: `<custom_url_prefix | id-lowered>` joined to the interface by `.`
  (the default) or `-` (`hostStructure: chain-interface`), on `base_domain`,
  over the Gateway's TLS listener — its HTTP listener when there is no TLS
  one, keeping non-default ports. Verified against a real 27-router values
  file.
- **Router id on the Endpoints card header** when several routers serve one
  chain (a staging + production pair on the same `network`), which is the only
  case where the chain name alone doesn't identify the card.

### Changed

- **Endpoint addresses resolve public URL → local port → nothing.** Endpoints
  rows/detail, the Upstreams try-URLs and the connection test all follow that
  order, so a Kubernetes deployment shows the hostname a user can actually dial and
  an SR_CONFIG mount is unchanged. Websocket URLs ride the same address,
  path-scoped (`/ws`, `/websocket`). Where neither format publishes an address
  the UI still renders `—` and the console stays hidden — nothing fabricated.

- **Router scope — `?router=` on every `/api/metrics/*` route**, so the
  numbers split per router deployment instead of only per chain. The router
  labels its series with the chain, so two routers serving one chain summed
  together; what separates them is the collector's per-target label
  (`service` under the Prometheus Operator = the router's Service name),
  named by the new `ROUTER_SCOPE_LABEL` env (default `service`).
  - **`GET /api/metrics/routers`** lists the values actually present, so the
    UI can offer exactly the routers this Prometheus can tell apart — `[]`
    meaning "can't split", never "no routers".
  - A **`<RouterSelect>`** in the topbar applies the scope to every panel
    (persisted as `sr:router`). It hides itself below two routers, and a
    selection that disappears resets to "All routers" rather than silently
    filtering every panel to nothing.
  - The matcher is injected into the finished PromQL by `applyScope`
    (`packages/shared/src/promql/scope.ts`) rather than threaded through ~40
    builders. It's a PromQL walker, not a regex: the naive version corrupts
    metric names quoted inside the `{__name__="…"}` presence probes. An
    absent or malformed `router` value reads cluster-wide rather than
    becoming a different query. `cache_*` stays cluster-wide by design — the
    relay cache is a shared sidecar carrying no router's label.

## [0.7.0]

Chain-coverage sync. The **Chain map ↔ lava-specs drift** gate went red again
when lava-specs added 23 chains; regenerating surfaced four more classification
bugs, all fixed in the generators rather than patched into the output.

### Added

- **23 chains** from lava-specs — Concordium, EOS, Hydration, Ice Open Network,
  Oasis, VeChain, X Layer, Zcash, Bitcoin Signet/Testnet4, Berachain Bepolia,
  Solana Devnet, Aptos Testnet, Ethereum Hoodi and Tron Nile (+ testnets). The
  chain map goes 215 → 238 entries and the try-me catalog with it, so each
  arrives with its real per-spec methods.
- **Eight chain icons** — `concordium`, `eos`, `hydration`, `ion`, `oasis`,
  `vechain`, `x-layer`, `zcash` — taking the map from 19 `default.svg` entries
  down to 2 (RACE and its testnet, unchanged). Same provenance rule as before:
  glyph from [@web3icons](https://github.com/0xa3k5/web3icons) (MIT), circle
  colour read from that icon's own backdrop.
- **Three chain-type families** — `concordium`, `eos`, `vechain`.
- **Curated try-me methods** for the surfaces that had none: EOS's nodeos chain
  API, VeChain Thor's REST, Concordium's `concordium.v2.Queries` gRPC and node
  REST, and the TON HTTP API — which also gives **TON itself** its first hints
  (its curated paths predated the toncenter `/v2` + tonindex `/v3` split, so
  they matched nothing). Four more substrate hints reach every polkadot-SDK
  chain, Hydration included.

### Fixed

- **Concordium classified as cosmos.** Serving gRPC counted as cosmos evidence;
  Concordium serves its own `concordium.v2.Queries` service over it. The cosmos
  test is now the cosmos-SDK surface itself (`/cosmos/…` paths, `cosmos.*`
  services) or a cosmos import.
- **Ice Open Network classified as EVM.** REST-only, no `eth_*` anywhere: it hit
  the generator's blanket `evm` fallback. It is a TON fork serving the identical
  `/v2` + `/v3` paths, and is now grouped with TON.
- **Native L1s labelled by their EVM compatibility layer.** EOS, VeChain and
  Tron Nile serve `eth_*` alongside a full native API (nodeos chain API, Thor
  REST, `/wallet/*`); the native identity is now the family — the same call the
  cosmos branch already made for Sei/Kava/Canto. Chains whose base surface is
  EVM (Oasis, X Layer, Berachain, Hydration) stay `evm`.
- **Bitcoin's Signet and Testnet4 flagged as mainnet.** "Signet" names no
  network the testnet regex knew, and `\btestnet\b` cannot match "Testnet4".
  Enjin's test network — branded "Canary Matrixchain" — is caught too, by
  pairing a `<mainnet-index>T` index with its parent.
- **BTC's genesis hash offered on its test networks.** `getblockheader`'s
  example param was scoped by index *prefix*, so BTCT/BTCS/BTCT4 all inherited a
  block hash their chain has never seen. Hints carrying single-network data are
  now scoped to an exact index.
- **Aptos descriptions on other chains' paths.** `/accounts/{address}` also
  belongs to VeChain, and `/` to Arweave and Stellar; the Aptos hints are now
  scoped, and VeChain has its own.
- **Differently-branded testnets missing their mainnet's icon.** Icon
  inheritance paired testnets by a trailing `T` only, so Berachain's Bepolia
  (`BERAB` ← `BERA`) fell to `default.svg`. It now walks index prefixes.
- **Arbitrum Sepolia rendered Arbitrum Nova's logo** — the v1 overlay had it on
  `arbitrum-nova.svg`. It is a testnet of Arbitrum One and now shows that icon.

## [0.6.0]

Chain-coverage refresh. The **Chain map ↔ lava-specs drift** gate had been red
on `main` since lava-specs added 89 chains; regenerating it surfaced three
correctness bugs in the generator that this release also fixes.

### Added

- **89 chains** from lava-specs — 0G, Akash, Aleo, Algorand, Arweave, Babylon,
  Bittensor, Cronos, dYdX, Ethereum Classic, Flare, Flow, Kava, Kusama, Linea,
  Mina, Monero, Moonbeam, Neutron, Plasma, Plume, Polkadot, Sei, Stacks, Story,
  THORChain, Unichain, XDC and more (+ testnets). The chain map goes 134 → 215
  entries and the try-me method catalog 126 → 215, so every new chain arrives
  with its real per-spec methods rather than a family fallback.
- **41 chain icons**. The 89 new chains would otherwise have arrived with 93
  entries on the `default.svg` fallback; 2 remain (RACE and its testnet, which
  publish only a wordmark — illegible at icon size). Glyphs
  come from [@web3icons](https://github.com/0xa3k5/web3icons) (MIT),
  [cosmos/chain-registry](https://github.com/cosmos/chain-registry) (Apache-2.0)
  and each project's own published asset; circle colours are read from the
  icon's own backdrop rather than chosen by hand. `public/chains/README.md` now
  documents the house style, provenance and how to add one.
- **Eight chain-type families** — `substrate`, `monero`, `aleo`, `algorand`,
  `arweave`, `mina`, `multiversx`, `stacks` — so chains that had no correct
  value in `ChainFamily` stop borrowing one.

### Fixed

- **Chains labelled EVM that answer no `eth_*` method.** `deriveFamily` ended in
  a blanket `return "evm"` with a hardcoded index-prefix list as its only
  non-EVM detection, so 26 map entries were wrong — Monero, Stacks, Algorand,
  Aleo, Arweave, Mina, MultiversX, Enjin, Polymesh, Dash, Kusama and Koii among
  them. Classification now follows `imports` transitively (Dash inherits from
  BTC, Koii from SOLANA) and reads the RPC surface actually served. Chains that
  serve `eth_*` *and* substrate RPC — Astar, Moonbeam, Moonriver, Bittensor —
  stay `evm`, since that is the surface the gateway offers. This also stopped
  the Try-it drawer offering `eth_blockNumber` for Monero in the window before
  the generated catalog chunk lands.
- **Lowercase display names.** lava-specs is inconsistent about casing —
  `"Ethereum Mainnet"` next to `"akash mainnet"` — and the raw name was passed
  through, so 50 chains rendered lowercase. Normalised per word, leaving
  deliberate casing intact (`zkSync Era`, `MultiversX`, `BSC`, `Cosmos SDK v50`).
- **Abstract base specs listed as chains.** `IBC`, `TENDERMINT`, `ETHERMINT`,
  `COSMOSWASM` and the four `COSMOSSDK*` specs are `enabled: false` upstream and
  exist only to be imported, but were emitted into `KNOWN_CHAINS`, which backs
  lists and pickers.
- **Testnets that are branded differently from their mainnet** — Astar's
  Shibuya, Polkadot's and Kusama's Westend — no longer fall back to the default
  icon; icon inheritance now pairs them by spec index.

## [0.5.0]

Metrics-correctness overhaul, verified against the live router with a
controlled ground-truth experiment (exact known load + idle fingerprint).

### Fixed

- **Client-scoped request counts.** "Requests served", per-chain/per-method
  requests and every RPS figure now read the end-to-end latency histogram
  `_count` — the only counter that increments once per client request.
  `smartrouter_requests_total` counts *relays* (cross-validation fan-out,
  cache hits as `provider_address="Cached"`, router tracker probes) and stays
  only behind per-upstream/relay lenses.
- **"Stale responses caught" semantics.** Now reads
  `consistency_failed_total` (checks that FAILED). It previously displayed
  `consistency_success_total` — checks that *passed* — so every healthy read
  counted as a caught stale response.
- **Cross-validation panel never lit up.** The catalog probed a
  `smartrouter_cross_validation_total` family that does not exist; the real
  families are `…cross_validation_{requests,success,failed,failures}_total`
  (+ per-provider agreements/disagreements).
- **Whole-number counts.** `round()` on every count query — request/error/
  retry counts no longer render as `increase()` extrapolation fractions
  ("12.2 retries", "111.7 requests").
- **WebSocket URLs.** The router serves ws only under `/ws` (jsonrpc) /
  `/websocket` (tendermint); Try-now and the endpoint sheets no longer emit
  bare `ws://host:port` URLs that 405.
- **Try-now examples that could never succeed** — placeholder tx hashes,
  a pruned Solana slot, pruned Cosmos heights, an estimateGas call that
  always reverted, `<blockhash>` literals. Subscribe methods are hidden on
  non-ws interfaces. 28/28 curated examples pass against the live stack.
- **Charts.** Availability y-axis can no longer exceed 100%; sub-1 RPS axis
  ticks keep decimals instead of rendering "0"; hotspot error trends use the
  real window timestamps (previously hardcoded −24h labels) and rounded
  buckets; method-table columns no longer collapse under long REST paths.
- **Config.** `dev-config/values.yml`: archive reads corroborate across
  tenderly + mevblocker (publicnode's archive claim removed — token-gated at
  relay despite passing the startup probe); broken cross-validation policies
  removed/corrected (REST method names are path patterns); comments slimmed.

### Added

- **Error-class breakdown** — real code / category / retryability pivots from
  the classified `smartrouter_errors_total{chain_id, error_category,
  error_name, retryable}` family (node/protocol/transport class split as the
  fallback), per-hotspot node-errors-by-method, and a node-vs-transport split
  (+ per-method list and cross-validation agree/disagree rate) in the
  upstream deep-dive.
- **Per-method P95** — the router histogram's method label is named
  `function`; the "no method label" design-doc gap was wrong.
- **Try-now relay badges** — `Lava-Retries` retry indicator and a
  cross-validated badge (agreeing/disagreeing providers from the CORS-exposed
  headers).
- **Upstream availability sub-windows** (fixed 1h/24h/7d) in the deep-dive.
- **WebSocket panel**: lifetime totals (windowed `increase()` misses a young
  counter's first increment), per-chain live connection counts, ws
  subscription examples in the Try-now catalog.
- **Sortable method-level breakdown table.**
- **Verified backup tier** in `dev-config/values.yml` for ETH1 (flashbots),
  HYPERLIQUID (purroofgroup) and COSMOSHUB rest (ecostake), alongside the
  existing tendermint backup — every entry passes router startup
  verification. No keyless distinct-vendor backup exists today for
  SOLANA / BTC / APT1 / COSMOSHUB grpc.
- **Docs**: `docs/METRICS-MAPPING.md` "Counter semantics — ground truth"
  section (relay- vs client-scoped counters, transport-success semantics,
  consistency counter meanings) + refreshed mapping tables.

### Changed

- Success-rate tiles/tooltips now state the transport semantics explicitly:
  an upstream answering with a JSON-RPC error object counts as a successful
  relay (it increments `node_errors_total`, not the failure rate).

## [0.4.1]

### Added

- **Optional relay cache.** An opt-in `cache` profile in both compose files runs
  the smart-router RAM relay cache sidecar (`:20100`, metrics `:5555`), mirroring
  `smart-router/docker/docker-compose.cache.yml`. The router connects via
  `cache-be: "cache:20100"` (commented out by default). Adds a `make up-cache`
  target and a Prometheus `smart-router-cache` scrape job.
- **Linting & formatting.** A root ESLint flat config (`typescript-eslint` +
  `eslint-plugin-react-hooks` + `@next/eslint-plugin-next`) and Prettier, wired
  as `pnpm lint` / `pnpm format`. The Quality Gate now runs `pnpm lint` before
  typecheck + tests. React-Compiler-strictness rules are surfaced as warnings so
  existing patterns are visible without blocking CI.
- **Contributor scaffolding.** `.env.example` (every runtime knob, from
  `config.ts`), `.nvmrc` (Node 24), `.editorconfig`, and an issue-template
  `config.yml` routing security reports and questions off the public tracker.
- README: a **Testing & CI** section, a pointer to the api's `/docs` OpenAPI
  explorer, and `.env.example` / `.nvmrc` references.

### Fixed

- **Router crash-loop.** `dev-config/values.yml` over-declared ETH1 addons
  (`debug`/`trace` on publicnode, which doesn't serve those namespaces); the
  router excluded the provider on startup, dropped ETH1 below the
  cross-validation `min-groups: 2` bar, and crash-looped — leaving the dashboard
  blank. Now advertises only what the upstream serves (`archive` + websocket).
- **Impossible metric values.** The UI showed a 103% success rate and a −2.40%
  error rate. `increase()`/`rate()` extrapolation pushed the success/total ratio
  above 1 on young counters — every availability ratio is now `clamp_max(…, 1)`.
  Also, `deploy/prometheus.yml` scraped the same router twice (`router:7779`
  **and** `host.docker.internal:7779`), so `sum()` double-counted every series;
  collapsed to a single target.
- **Web healthcheck.** Next standalone binds `HOSTNAME=localhost` (IPv6) while
  the Docker healthcheck probes IPv4 `127.0.0.1` → the container reported
  `unhealthy` while serving fine. Set `ENV HOSTNAME=0.0.0.0`.
- **Dependabot alerts.** Pinned transitive `esbuild` (≥0.25.0) and `postcss`
  (≥8.5.10) forward via `pnpm.overrides` to clear two medium build-time
  advisories.
- Root `package.json` `engines.node` was `>=22` while the Dockerfiles, CI, and
  README all target Node 24 — aligned to `>=24`.
- Removed a dead `next lint` script (no ESLint was installed for it), dead
  imports in `metrics-detail.ts` / `OverviewView.tsx`, and a mis-placed
  `eslint-disable` directive in `icons.tsx`; tidied two flagged issues in
  `json-display.tsx`.

## [0.4.0]

### Changed

- **The TypeScript monorepo is now the whole repo.** The `v2/` directory was
  promoted to the repo root — `apps/`, `packages/`, `dev-config/`, the compose
  files, and `Makefile` all live at the top level. The build publishes the api
  as `…/backend` and the web as `…/frontend`, the image names the smart-router
  helm chart already consumes, so no deployment change is needed.

### Removed

- **The legacy v1 stack** (`backend/` Python/FastAPI + `frontend/` Next.js) and
  its root `docker-compose*.yml` / `dev-config/`. The Quality Gate's v1
  `frontend`/`backend` jobs and the separate v2 build job are gone — a single
  build-and-push job remains. `REFACTOR-PLAN.md` (the completed rebuild plan)
  was removed.

### Added

- **Optional authentication** (`AUTH_MODE=enabled`): Auth.js v5 sign-in
  (email+password + conditional Google/GitHub/Discord), Postgres-backed users
  (new `@sr/db` package), HS256 JWT shared between web and api, idempotent
  `ADMIN_EMAIL`/`ADMIN_PASSWORD` bootstrap seed, `postgres:18` compose service
  under the `auth` profile. Default stays `disabled` (open dashboard).
  See `docs/AUTH.md`.
- **Live test: full lava-specs method catalog** — generator reads the
  [lava-specs](https://github.com/Magma-Devs/lava-specs) repo and emits
  126 chain indices across jsonrpc/rest/tendermint/grpc with real
  archive/debug/trace tiers (10,600+ methods).
- Repo standard: dual license (PolyForm Noncommercial + Enterprise),
  CONTRIBUTING, SECURITY, CODE_OF_CONDUCT, CODEOWNERS, PR/issue templates,
  dependabot, banner, CI quality-gate job.

### Changed (rebuild)

- Router service pulls `ghcr.io/magma-devs/smart-router:latest` and loads
  specs straight from the lava-specs GitHub repo (no local checkout, no
  spec volume mounts).
- Default dev config is multichain (8 endpoints across 6 chains) with
  cross-validation policies enabled.
- All packages bumped to latest stable; runtime images on `node:24-alpine`.
- Branding: Magma Devs only (Lava marks removed); new banner in the
  smart-router visual family.

## [0.3.1]

Last v1-era tag — Python/FastAPI backend + Next.js frontend with HTTP basic
auth, plus the initial v2 rebuild (Fastify + Next.js 16 monorepo).
