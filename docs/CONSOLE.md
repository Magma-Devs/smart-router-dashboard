# The console

The console is the api and the pages of the self-serve service: customers sign in, make apps,
read their keys and see their own usage. Magma's staff set plans, limits and
credits. It runs from the dashboard's two images under other commands:

```bash
node apps/api/dist/console/main.js   # the api image
node apps/console/server.js          # the web image
```

It is an entry point of its own and not a setting of the dashboard. A dashboard
serves one company and shows every signed-in person everything, so a route added
there would be open to every customer here. The console has the routes listed
below and no other; `apps/api/src/console/__tests__/routes.test.ts` holds the
list and fails on a route it does not name. It reads no metrics store, no logs
and no router configuration.

## Who is who

| Role | On the console |
|---|---|
| `read_only` | a customer: their own apps, keys and usage |
| `requester`, `approver` | nothing |
| `admin` | Magma's staff: every customer, never a customer's key |

Accounts, sessions, invitations and password resets are the dashboard's
([AUTH.md](AUTH.md)). Staff invite: to `read_only` makes a customer, to `admin`
a colleague. The emails say "the Smart Router console", and a customer's
invitation names no role. The team routes are staff's alone. A second factor is required of
staff and open to customers.

The first visit of a customer makes their account: the default plan, that plan's
credits and one app with a key. With no default plan, the customer routes answer
`503 NO_DEFAULT_PLAN`; staff add one on `/plans`. A new deployment has none, so
that is its first step.

## Settings

It takes the account settings of the dashboard with `AUTH_MODE=enabled`
(`DATABASE_URL`, `AUTH_SECRET`, `TOTP_ENCRYPTION_KEY`, `INTERNAL_AUTH_SECRET`,
`PUBLIC_WEB_ORIGIN`), and these. It stops at boot with the reason when a required
one is missing or wrong.

| Variable | Default | |
|---|---|---|
| `KEY_ENCRYPTION_KEY` | required | 32 bytes, base64 or hex. Encrypts customers' keys |
| `KEY_ENCRYPTION_KEY_PREVIOUS` | none | the one before, while keys encrypted with it are in the table |
| `KEY_GATE_TOKEN` | required | at least 32 characters. What the key gate presents to read the key list |
| `CONSOLE_INTERNAL_PORT` | `9100` | the key list's port |
| `CONSOLE_CREDIT_INTERVAL_SECONDS` | `60` | how often finished hours are charged |
| `CONSOLE_ENDPOINTS` | none | the addresses customers call: a JSON list of `{"chain":"ETH1","interface":"jsonrpc","url":"https://…"}`. A url with a password or a query is refused |

Losing `KEY_ENCRYPTION_KEY` does not stop a customer's key from working: the key
gate compares digests. It stops the console from showing the key again.

## Routes

| Route | |
|---|---|
| `GET /api/console/me` | plan, limits, credits left, number of apps |
| `GET`, `POST /api/console/apps` · `PATCH`, `DELETE /api/console/apps/:id` | the customer's apps |
| `GET /api/console/apps/:id/key` | the key in full |
| `POST /api/console/apps/:id/key/replace` | a new key; the old one stops |
| `GET /api/console/endpoints` | the addresses to call with a key |
| `GET /api/console/usage?window=24h\|7d\|30d&app=&chain=` | the customer's usage |
| `GET`, `POST /api/admin/plans` · `PATCH /api/admin/plans/:id` | plans |
| `GET /api/admin/customers` · `GET`, `PATCH /api/admin/customers/:id` | customers: another plan, limits of their own, a suspension |
| `POST /api/admin/customers/:id/credits` | give credits, or take some back |
| `GET /api/admin/customers/:id/usage` | one customer's usage page |
| `PATCH /api/admin/apps/:id` | block one app's key |

An app of another customer answers 404, as one that does not exist does. Limits
staff give a customer win over the plan's, and stay when the plan changes.

## Pages

`apps/console` is a Next app of its own, so a page added to the dashboard never
appears here. A test holds the list of its pages:

| Page | |
|---|---|
| `/usage` | calls, failed calls, response time, credits left and the plan; calls by hour or day; chains, methods and apps |
| `/apps` | apps and their keys, the addresses to call and a first request |
| `/customers` | staff: every customer with plan, limits, credits left and calls over 30 days; invitations |
| `/customers/<id>` | staff: the customer's usage as they see it, plan and limits, credits, a hold, one app blocked, and the history |
| `/plans` | staff: the plans, and which one a new customer gets |
| `/account` | password, two-factor and sessions |

Sign-in, invitations, password resets and the look come from `apps/web/src`
(`@/…`); the console's own files are `~/…`. `NEXT_PUBLIC_PRODUCT=console`, set by
its `next.config.mjs`, makes the shared screens say "Smart Router Console" and
open on `/usage`. It takes the web app's settings (`AUTH_SECRET`, `AUTH_URL`,
`INTERNAL_AUTH_SECRET`, `DASHBOARD_API_URL`, `INTERNAL_API_BASE_URL`), with both
addresses set to the console's api.

A customer gets the first two and staff the next three. The menu follows the live
role, and an address of the other side leads to one's own first page. The api
decides what each may read, whatever the page shows. A customer's key is on no
staff page.

To run both on a laptop, against a Postgres of your own:

```bash
pnpm --filter @sr/api build && node apps/api/dist/console/main.js
pnpm --filter @sr/console-web dev    # http://localhost:3010
```

## Keys

`sr_`, 32 random characters and 6 that check them. The table holds the key
encrypted with AES-256-GCM, bound to its app, and its SHA-256. Nothing logs a
key, and no staff route returns one.

## The key list

The key gate checks each request's key against a list it holds in memory. It
reads the list from the console's second port:

```
GET :9100/key-gate/snapshot
Authorization: Bearer <KEY_GATE_TOKEN>

200 {"keys":{"<sha256 of the key>":{"customer":"…","app":"…","rps":10,"daily":1000,"state":""}}}
```

`state` is empty, `blocked` or `out_of_credits`. An `ETag` comes with the list
and `If-None-Match` answers 304. 401 is a wrong token. 503 is a list that could
not be read: never an empty list, so the key gate keeps the one it has. All of a
customer's keys carry the same limits. Do not route the port to the outside.

## Usage

`usage_hourly` has one row per app, chain and hour. The usage rollup writes it
and the console only reads it. The rollup reads the running hour and the three
before it again on each run and replaces their rows. `call_count` counts each
call of a batch; `request_count` counts a batch as one. A percentile comes from
twelve latency buckets, so it is exact to its bucket.

## Credits

One call costs one credit, and each call of a batch is a call. `credit_ledger` is
the record: a row is added and never changed, which the database enforces.
`customers.credit_balance` is the ledger's sum.

An hour is charged once the rollup is done with it. Its row is the difference
between the calls counted and the credits already charged for that hour, so a
second run adds nothing and an hour that grows gets a second row. Hours still
moving are not in the ledger; they are taken off what the customer has left when
it is read, so the key list follows the usage table within seconds.

- A finished hour that shrinks is not paid back.
- An hour that grows more than seven days later is not charged.
- A customer who becomes metered pays from that hour on.
- A customer on a plan that is not metered is never out of credits.

## Database

The tables are in `packages/db/migrations-console`, applied by the console after
the dashboard's own and recorded apart from them
(`drizzle.__drizzle_migrations_console`). A dashboard never applies them.
