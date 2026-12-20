<div align="center">

<a href="https://github.com/Magma-Devs/smart-router-dashboard" target="_blank" rel="noopener noreferrer">
  <img
    src="./docs/assets/banner.svg"
    alt="Smart Router Dashboard — Prometheus-driven observability for the Smart Router"
    width="100%"
    style="cursor: pointer;"
  >
</a>

# Smart Router Dashboard

[![Quality Gate](https://github.com/Magma-Devs/smart-router-dashboard/actions/workflows/quality-gate.yml/badge.svg?branch=main)](https://github.com/Magma-Devs/smart-router-dashboard/actions/workflows/quality-gate.yml)
[![Release](https://img.shields.io/badge/release-v0.4.1-brightgreen)](https://github.com/Magma-Devs/smart-router-dashboard/releases/latest)
[![Node](https://img.shields.io/badge/node-24%2B-339933?logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![License](https://img.shields.io/badge/license-source--available-orange.svg)](LICENSE.md)

</div>

The observability dashboard for the [Smart Router](https://github.com/Magma-Devs/smart-router) — every value on screen maps to a real Prometheus series or renders an honest empty state. No invented numbers, ever.

<div align="center">

[Quick Start](#quick-start) · [How it works](#how-it-works) · [Pages](#pages) · [Authentication](#authentication) · [Development](#development) · [Releases](#releases--images) · [License](#license) · [Contributing](./CONTRIBUTING.md) · [Security](./SECURITY.md)

</div>

---

## What is Smart Router Dashboard

- **Live metrics, honestly sourced** - KPIs, RPS, latency and error breakdowns straight from the router's `smartrouter_*` / `rpc_endpoint_*` Prometheus families, and the per-request error and transaction logs from its own log lines (Loki). Metric families the router hasn't emitted yet render the design's own empty states and light up automatically when they appear.
- **Topology-aware** — one values file drives both the router and the dashboard, so the Setup page always reflects the running configuration.
- **Live test console** — fire requests at any chain × interface the router serves, sent from the dashboard's server so a deployment that admits only listed addresses still works, with a full method catalog generated from the [lava-specs](https://github.com/Magma-Devs/lava-specs) repo (238 chains, jsonrpc/rest/tendermint/grpc, archive/debug/trace/blockbook/solidity tiers).
- **Self-contained** — `make up` gives you router + Prometheus + api + web from nothing. No accounts, no cloud, optional auth.
- **Optional authentication** — `AUTH_MODE=enabled` adds Auth.js sign-in (email+password + Google/GitHub) backed by Postgres. Default is open (`disabled`) for private deployments.
- **Usage data** — with accounts on, and only after the person at the browser accepts, Mixpanel records page views, clicks, masked session replays and heatmaps, with addresses and attributes cleaned in the browser first. Off on a self-hosted install.
- **Managed Ask your data** — optional personal chat with authorized customer metrics/logs, shared spend limits, source evidence and personal history, as a page in the left menu. Off by default; see [configuration and verification](docs/ASK-YOUR-DATA.md).

> **Repo layout:** a pnpm/TypeScript monorepo — `apps/api` (Fastify 5 Prometheus proxy) + `apps/web` (Next.js 16) + `packages/shared` + `packages/db`. Everything runs from the repo root.

## Quick Start

```bash
make up        # router + Prometheus + api (:8000) + web (:3000) + logs (Grafana :3001), detached
make up-cache  # ...plus a Valkey relay cache for the router
make ps        # show what's running
make down      # stop everything
```

UI → http://localhost:3000 · API → http://localhost:8000 · Prometheus → http://localhost:9090 ·
router → http://localhost:3360-3367 (ETH1 · SOLANA · BTC · HYPERLIQUID · COSMOSHUB rest/tendermint/grpc · APT1)

The router pulls the published image (`ghcr.io/magma-devs/smart-router:latest`) and loads chain specs straight from the [lava-specs](https://github.com/Magma-Devs/lava-specs) GitHub repo — no checkout, no volume mounts. The default config is multichain with cross-validation policies enabled; see [`dev-config/values.yml`](./dev-config/values.yml).

With a router already running on the host's `:7779`:

```bash
docker compose up --build     # dashboard + Prometheus only
```

For customer installations, use `make up-config-router` (full stack) or
`SR_CONFIG_HOST=/srv/smart-router/config/router.yml make up-config` (existing
router). These commands check configuration access as the dashboard user and
mount the live configuration directory. See [Compose configuration access](docs/COMPOSE-CONFIG.md)
for permissions, provider changes and prebuilt images.

### Relay cache (optional)

The router can keep its relay cache in a **Valkey** container
(`ghcr.io/valkey-io/valkey:9.1.3-alpine`). It's opt-in behind the `cache`
profile and off by default:

```bash
make up-cache
# or: SR_RESP_CACHE_ADDRESSES=valkey:6379 docker compose --profile router --profile cache up --build
```

`make up-cache` starts Valkey and points the router at it with
`--resp-cache-addresses valkey:6379` — no `values.yml` edit needed. Valkey has
no host port and writes nothing to disk; the router stores its entries under
its default key prefix `sr` and publishes the cache's series itself
(`smartrouter_cache_*`, `smartrouter_resp_cache_*` on `:7779`), which the
Chains page's "Answered from cache" card reads. To see a request answered from the
cache, send it twice with the `router-debug-relay` header:

```bash
curl -si localhost:3360 -H 'content-type: application/json' -H 'router-debug-relay: true' \
  -d '{"jsonrpc":"2.0","id":1,"method":"eth_getBlockByNumber","params":["0x1000000",false]}' \
  | grep -i '^router-cache'
# first call:  Router-Cache-Tier: none     Router-Cache-Outcome: primary=miss,secondary=off
# second call: Router-Cache-Tier: primary  Router-Cache-Outcome: primary=hit,secondary=off
docker compose exec valkey valkey-cli --scan --pattern 'sr:*'
```

With the profile off, `SR_RESP_CACHE_ADDRESSES` is empty and the router runs
with no cache: every request goes to its upstreams.

## How it works

```
┌─────────────────┐        ┌──────────────────────┐        ┌──────────────┐
│   apps/web      │  REST  │      apps/api        │ PromQL │  Prometheus  │
│   Next.js 16    │───────▶│  Fastify 5 (:8000)   │───────▶│   (:9090)    │
│   (:3000)       │        │  stateless proxy —   │        └──────┬───────┘
│                 │        │  every endpoint maps │               │ scrape
│  SWR-style      │        │  to real PromQL      │        ┌──────┴───────┐
│  hooks + charts │        └──────────┬───────────┘        │ Smart Router │
└─────────────────┘                   │ reads              │  (:7779)     │
                                      ▼                    └──────────────┘
                            mounted values.yml
                       (same file drives the router)
```

- The api is a **stateless Prometheus proxy** — no database on the metrics path, per-route caching, unbacked values returned as `null` (never invented).
- The web is **runtime-configurable** — one published image points at any api host via `DASHBOARD_API_URL`.
- `AUTH_MODE=enabled` adds a Postgres users store + HS256 JWT gate on `/api/*` — see [Authentication](#authentication).

### Recording rules (optional)

Long windows read the raw router metrics unless the store evaluates the
twelve recording rules in [docs/RECORDING-RULES.md](docs/RECORDING-RULES.md);
with them, windows of three hours and up read a few hundred recorded series
instead of every raw histogram bucket, within a fraction of a percent of the
same numbers, provided the routers are scraped every 15 seconds, which the
api checks. Without them everything works, only slower on long windows.
`GET /api/metrics/reads` reports which case a deployment is in.

## Pages

- **Setup** (`/upstreams`) - the mounted config joined with live per-endpoint stats, carved three ways: **by chain** (who serves it - the default), by router (the endpoints each router publishes), or by provider (what it serves)
- **Chains** (`/metrics`) - four tabs: Overview, Providers, Errors, Transactions. The Transactions tab and the Errors tab's request list, and the request look-up box each carries, read the router's logs from Loki (`LOKI_URL`; the `logs` profile runs one)
- **Live test** — POST to the router from the dashboard's server, or from the browser with `ROUTER_RELAY_ENABLED=false` ([`docs/ROUTER-RELAY.md`](docs/ROUTER-RELAY.md)); full per-chain method catalog with archive/debug/trace/blockbook/solidity tiers
- **/standalone** — the Chains page without the shell, for sharing or embedding

## Authentication

Two modes via `AUTH_MODE` (full guide: [`docs/AUTH.md`](./docs/AUTH.md)):

- **`disabled`** (default) — no login, no database. The dashboard opens straight on Metrics. For private/self-hosted deployments.
- **`enabled`** — Auth.js v5 sign-in backed by Postgres (Drizzle), bcrypt credentials + optional Google/GitHub (each button appears only when its client id/secret pair is set), HS256 JWT shared between web and api. The first admin is created at `/setup` with the installer's setup token; everyone after that is invited. Everyone sets up 2FA ([`docs/TWO-FACTOR.md`](./docs/TWO-FACTOR.md)), and every sign-in and account change is a row on the **Audit log** page ([`docs/AUDIT.md`](./docs/AUDIT.md)).

```bash
export AUTH_SECRET=$(openssl rand -base64 32) \
  TOTP_ENCRYPTION_KEY=$(openssl rand -base64 32) \
  INTERNAL_AUTH_SECRET=$(openssl rand -base64 32)
make up-auth
# open :3000 — a fresh install redirects to /setup
# setup token: the SETUP_TOKEN you set, or: docker compose logs api | grep -iE 'setup_?token'
# (make dev-auth seeds a development admin instead — see docs/AUTH.md)
```

## Incident reports

With `INCIDENTS_ENABLED=true` on both containers, the top bar carries a
**Report incident** button. A report (Critical / High / Medium / Low) goes to the
deployment's own inbound webhook in Magma's on-call system, which decides who
hears about it: Critical calls the on-call engineer. Off by default. Full guide:
[`docs/INCIDENTS.md`](./docs/INCIDENTS.md).

## Usage data

Off on a self-hosted install. On only with accounts on (`AUTH_MODE=enabled`),
`USAGE_ANALYTICS` (on by default only with `DEPLOYMENT_MODE=managed`),
`MIXPANEL_TOKEN`, and the signed-in person's acceptance in the consent banner,
asked of each account in each browser. After an acceptance the browser loads
Mixpanel's bundled SDK and sends autocapture, masked session replays and
heatmaps to `MIXPANEL_API_HOST` (default `https://api-eu.mixpanel.com`, the
one host to allow in a CSP), which derives a city and country from the
browser's IP address. Addresses and attributes are cleaned in the browser
first, the 2FA enrolment is never recorded, and signing out resets the SDK. A
browser that sends Do Not Track sends nothing. Full guide:
[`docs/USAGE-DATA.md`](./docs/USAGE-DATA.md).

## Development

```bash
make dev            # hot-reload docker stack (api tsx watch · web next dev · shared tsc --watch)

# or on the host (Node 26 + pnpm 12, needs a Prometheus at PROMETHEUS_URL).
# Install pnpm once (https://pnpm.io/installation, or `npm install -g pnpm`);
# it then runs the version `packageManager` pins.
cp .env.example .env   # optional — every var has a compose default
pnpm install
pnpm --filter @sr/shared build && pnpm --filter @sr/db build
pnpm dev            # api :8000, web :3000
pnpm -r typecheck && pnpm -r test
```

The repo pins Node via [`.nvmrc`](./.nvmrc) (`nvm use`) and ships an
[`.env.example`](./.env.example) documenting every runtime knob — copy it to
`.env` for host dev, or read it as the reference for self-hosting one published
image against your own router.

Project structure:

```
apps/
  api/            Fastify 5 REST api — Prometheus proxy + optional auth
  web/            Next.js 16 App Router frontend
packages/
  shared/         Domain types, PromQL builders, constants
  db/             Drizzle schema + Postgres client (AUTH_MODE=enabled only)
dev-config/       values.yml driving both router and dashboard
docs/             AUTH.md · METRICS-MAPPING.md
docker-compose.yml / docker-compose.dev.yml / Makefile
```

See [`CLAUDE.md`](./CLAUDE.md) for the endpoint reference, env vars, and gotchas.

## Testing & CI

```bash
pnpm lint            # eslint (flat config) across the whole monorepo
pnpm -r typecheck    # strict TS across every package
pnpm -r test         # vitest — api routes, PromQL builders, config parser, auth, chain catalog
pnpm format          # prettier --write (format:check to verify only)
```

Every push and PR to `main` runs the [Quality Gate](.github/workflows/quality-gate.yml):
lint + typecheck + the full vitest suite, plus a **spec drift check** that
regenerates the chain map, the Try-it method catalog and the runnable-defaults
roll-call from the live [lava-specs](https://github.com/Magma-Devs/lava-specs)
repo and fails if any committed copy is stale. When it changes, the gate says
what moved and why — a base spec such as ETH1 changing is reported as one cause,
not as forty importers — and the fix is a runbook keyed on that output:
[`.claude/skills/chain-resync/SKILL.md`](.claude/skills/chain-resync/SKILL.md)
(`/chain-resync` in Claude Code), with the reasoning in
[`.claude/rules/chain-resync.md`](.claude/rules/chain-resync.md).

Every version is pinned. npm dependencies and the `overrides` in
[`pnpm-workspace.yaml`](./pnpm-workspace.yaml) use exact versions, pnpm itself
by `packageManager` (the lockfile records its sha512) and by the pnpm image
digest in the Dockerfiles, GitHub Actions by commit SHA, and base and compose
images by version tag plus digest.
[Dependabot](.github/dependabot.yml) moves the pins weekly (npm, Actions,
Dockerfiles, compose) and proposes a release as soon as it is out. It
proposes no major of Node, the pnpm image or `@types/node` (those are
migrations), and moves each image in one PR across the Dockerfiles. Node and
pnpm are also pinned in `.nvmrc` and `packageManager`, which it does not edit:
the Quality Gate fails until those match the Dockerfiles.
pnpm has no minimum release age (`minimumReleaseAge: 0` in
[`pnpm-workspace.yaml`](./pnpm-workspace.yaml)). It refuses a release
published with weaker evidence than the package's earlier ones (`trustPolicy`),
and `pnpm add` writes exact versions. A trust exception goes in
`trustPolicyExclude` by exact version, with its reason.
Transitive pins in `overrides` move only by hand.

When `NODE_ENV` isn't `production`, the api also serves an interactive
**OpenAPI 3.1 explorer at [`/docs`](http://localhost:8000/docs)** (raw spec at
`/docs/json`) covering every api route — see [`CLAUDE.md`](./CLAUDE.md) for the
full endpoint reference.

## Releases & images

Changes are tracked in [CHANGELOG.md](./CHANGELOG.md). Versioning is driven by the root [`VERSION`](./VERSION) file: pushes to `main` run the
[Build and Push Images](.github/workflows/build-and-push.yml) workflow, which tags and publishes

- `ghcr.io/magma-devs/smart-router-dashboard/backend` — the Fastify api (`apps/api`)
- `ghcr.io/magma-devs/smart-router-dashboard/frontend` — the Next.js web (`apps/web`)

Both images are published for `linux/amd64` and `linux/arm64` from a single build stage (no emulation; see CLAUDE.md → Docker / images / isolation). A release's tags appear only once its arm64 images have booted in CI, and `latest` is always the highest released version.

The images carry no shell and no package manager: Node, the app and the libraries Node links against. Run a command in a container as `node <script>`, for example `docker exec <api container> node apps/api/dist/recover.js …`, and name `node` in a `docker run` command too (`docker run <image> node <script>`); a health check of your own calls `node` too, as the Dockerfiles' `HEALTHCHECK` does.

Set `DASHBOARD_API_URL` on the web container at runtime to point one published image at any api host.

`apps/auth-proxy`, the dashboards' sign-in redirect proxy, is a Cloudflare Worker rather than an image: each release attaches its bundle, `auth-proxy-<VERSION>.js` with its sha256, to the `v<VERSION>` GitHub release (the `publish-auth-proxy` job), and devops-magmadevs pins and deploys it. See [docs/AUTH.md](docs/AUTH.md#one-callback-for-every-dashboard-the-redirect-proxy).

```bash
docker pull ghcr.io/magma-devs/smart-router-dashboard/backend:latest
docker pull ghcr.io/magma-devs/smart-router-dashboard/frontend:latest
```

## Security

See [SECURITY.md](./SECURITY.md). Do not open public issues for vulnerabilities — email <security@magmadevs.com>.

## License

Dual-licensed: **noncommercial use** is free under the [PolyForm Noncommercial License 1.0.0](./LICENSE.md); **commercial use** requires a separate [Magma Devs Enterprise License](./LICENSING.md) — contact <sales@magmadevs.com>.

## Community

- [Issues](https://github.com/Magma-Devs/smart-router-dashboard/issues) — bugs and feature requests
- [Smart Router](https://github.com/Magma-Devs/smart-router) — the router this dashboard observes
