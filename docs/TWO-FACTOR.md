# Two-factor login (TOTP)

Everyone who uses the dashboard sets up an authenticator app and enters a
six-digit code when they sign in. The one softening is a grace period for the
very first admin on a fresh install, and it ends the moment they invite somebody
or after 30 days, whichever comes first.

Ticket: [MAG-2730](https://magmadevs.atlassian.net/browse/MAG-2730). Built on
the accounts system in [`ACCOUNTS-DESIGN.md`](./ACCOUNTS-DESIGN.md); the audit
vocabulary is MAG-2770's.

We build against **Google Authenticator** — the standard TOTP scheme, so
1Password, Authy and the rest work too, but Google Authenticator is what is
documented and tested.

---

## The shape of a sign-in

```
POST /auth/sign-in     { email, password, probe: true }   ← the login form asks
  ├─ not enrolled  →  { twoFactorRequired: false }         ← NO session
  └─ enrolled      →  { twoFactorRequired: true, challenge, expiresAt }
                                                           ← NO session

POST /auth/sign-in     { email, password }                ← Auth.js signs in
                     →  { user, sessionId }                ← signed in

POST /auth/2fa/verify  { challenge, code }                ← Auth.js signs in
                     →  { user, sessionId }                ← signed in

POST /auth/oauth/:provider  { token }                     ← Auth.js, after Google/GitHub
  ├─ not enrolled  →  { user, sessionId }                  ← signed in
  └─ enrolled      →  { twoFactorRequired: true, challenge, expiresAt, email }
                                                           ← NO session
```

**Google and GitHub ask for the code too.** The provider proves who holds the
Google or GitHub account — one factor — and the rule is two for everybody. So
an enrolled account is answered with a challenge, exactly as after a password.
Nobody in the browser made that call, though: Auth.js's `signIn` callback made
it server-side. It parks the challenge in the `sr_2fa` cookie (httpOnly, five
minutes — the challenge's own life) and sends the browser to `/login?step=code`;
the code goes through Auth.js credentials with `handoff: "1"`, and `authorize`
reads the challenge back from the cookie and burns it. The challenge never
reaches a page script or a URL. The session the code opens records what came
first — `google+totp`, not `password+totp` — which the account's own sessions
list shows. The edge gate opens `/login?step=code` while the `sr_2fa` cookie is
there, even to a browser that still has a session cookie: the api may have ended
that session, and sending the browser to the dashboard would drop the sign-in.

**`probe` is why the form's question costs nothing.** The browser has to know
which screen comes next before Auth.js can sign anybody in, and Auth.js reaches
this same route again a moment later. Without the flag an account with no
authenticator gets a session from each call, and the one nobody is holding sits
on their sessions list for thirty days.

**A verified password opens no session.** That is the load-bearing decision, not
an implementation detail. `plugins/auth.ts` refuses any token whose `sid`
resolves to nothing, so a half-authenticated caller has no shape it can take.
The alternative — opening the session at the password step and hanging a
`pending` flag off it — would make every route's correctness depend on
remembering to read that flag, and the one route that forgot would be the bug.

Two consequences worth keeping straight:

- **The challenge is spent before the code is checked.** A challenge that
  survived a wrong code would let somebody try code after code against a single
  password verification, which is the exact thing the second factor exists to
  stop. A wrong code costs a fresh sign-in, and the login form goes back to the
  first screen because there is genuinely nothing left to retry against.
- **Auth.js never sees the first step.** It has no notion of a partial sign-in,
  so `authorize()` is handed the finished thing: the web calls `/auth/sign-in`
  itself, and `signIn("credentials", …)` runs once, on the second step, against
  a response that already carries a session id.

### Failed codes count into the password's lockout

`login_attempts` is one row per address, at five failures per fifteen minutes —
the same row and the same numbers whether the failure was a password or a code.
A second counter would quietly hand an attacker five password attempts *and*
five code attempts.

The corollary is that **`clearFailures` runs when a sign-in completes, not when
a password is accepted**. While the password was the only factor those were the
same moment; with two factors they are not, and clearing on a correct password
means an attacker holding one resets the counter on every attempt — so five
wrong codes never accumulate, against exactly the person the wall is for.

A correct password **refunds its own attempt** instead (`refundAttempt`): the
lockout counts each attempt before it is checked, so without the refund every
sign-in with a code would cost two, and somebody who mistyped their password
four times would be locked out at the code screen with the right code in hand.
Each wrong factor costs one attempt; a right one costs nothing; the window
clears only when both have passed. The `probe` step refunds the same way.

**A second sign-in does not retire the first one's challenge.** Challenges stay
live until spent or expired. Retiring them would hand anybody holding the
password a quiet way to lock its owner out — sign in every few seconds, and each
real challenge dies between the owner's password and their code. A spare live
challenge is worth nothing without a code, and every code attempt is counted.

### Replay

`users.totp_last_step` holds the TOTP counter (`unix seconds / 30`) of the last
code the account spent, and `verifyTotp` takes it as an argument so a call site
cannot forget it. Without it the ±1-step tolerance — which is what lets a phone
with a 20-second-wrong clock sign in — **is** a 90-second window in which an
observed code can be spent twice.

`consumeCode` advances it in the `WHERE` clause of the update that accepts the
code, so two tabs submitting the same code both read the old step and only one
of them wins.

---

## Who has to set it up, and when

| Who | When | Can they defer? |
|---|---|---|
| The first admin on a fresh install | Offered on first sign-in | **Yes**, on a countdown |
| Anyone joining by invite | Before the dashboard opens | No |

The grace period ends at whichever comes first:

1. **They invite someone.** `POST /api/team/invites` (and resend) refuses while
   the caller is unenrolled, so inviting means enrolling first.
2. **30 days from their first sign-in.** `users.first_signin_at`, stamped once
   by `recordSignIn` with `coalesce` in SQL so it survives every later sign-in.

**It is a one-time right.** Confirming an enrolment clears `created_by_setup`
in the same write, so the grace is spent by enrolling: if that account's 2FA is
reset later, it re-enrols at its next sign-in like everyone else, rather than
getting the rest of thirty days on a password alone.

**Why both, not just the invite.** A one-person deployment never invites anyone,
so an invite-only trigger leaves the highest-privilege account in the system
running forever with no second factor. That is the account AWS chose to enforce
first — MFA mandatory for root users, 35 days from first console sign-in.

**Why a grace period at all.** The product is open source. Somebody who pulled
the repo to look around should not be handed an authenticator app before they
have seen a single screen. It also lets a security questionnaire be answered
with *"enforced, with a 30-day grace period"* rather than *"optional"*.

### The two columns it keys on, and the three that do not work

`users.created_by_setup` (written only by `completeSetup`, unconditionally) and
`users.first_signin_at`. Each near-miss is worth naming because all three look
plausible:

| | Why not |
|---|---|
| `last_sign_in_at` | Overwritten every sign-in. Answers "when did they last sign in", never "when did the clock start" |
| `is_magma_account` | Only ever written under `DEPLOYMENT_MODE=managed`, so on-prem — the mode the grace period is for — it is false for the very account it would identify |
| the `setup.completed` audit row | Would work, and must not be used. A permission-adjacent check reading the audit log makes the log load-bearing for access decisions, which is not what it is for |

---

## The gate

`plugins/auth.ts`'s `onRequest` hook, not per route — a gate that has to be
added route by route is a gate somebody forgets on the route that matters. An
unenrolled session reaches exactly three paths:

```
POST /api/account/2fa/begin
POST /api/account/2fa/confirm
GET  /api/account/me
```

Everything else answers **403 `TWO_FACTOR_REQUIRED`**. That is its own code
rather than `FORBIDDEN` because the web has somewhere to send this person;
bouncing them to the login page would be a dead end, since their password is
fine and signing in again changes nothing.

Web side, `TwoFactorGate` wraps the app rather than redirecting: the gate's
answer changes the moment enrolment lands, and a route-based version would have
to poll for that or bounce somebody who has just finished.

It decides before the dashboard draws anything. The `(app)` and `standalone`
layouts ask `GET /api/account/me` from the web server with the session's Bearer
while they render (`lib/enrolment-verdict.ts`), so the first HTML is already the
enrolment screen for somebody who must enrol. The browser's own read of the
same route takes over once it lands, and that is what lifts the block after
enrolment. If the server's read fails, the gate shows a loading state until the
browser's read answers, and the app only if that fails too (`lib/enrolment-gate.ts`).
A 429 on the browser's read is not a failure: it asks again when the api's
`Retry-After` says, and the loading state counts down to it.

The server's read is vouched for with `INTERNAL_AUTH_SECRET`, so the api counts
it against the reader's own session rather than the web pod's address
(`clientRateLimitKey`). Unvouched, every page load by everybody spent one
allowance, and a busy minute left each new page waiting on the browser.
The browser's read alone comes too late to decide: it starts only once Auth.js
has handed the page a token, and anything drawn before it answers is the
dashboard.

---

## Storage

`users.totp_secret` holds an **AES-256-GCM envelope** — `base64(iv | tag |
ciphertext)`. The tag means a tampered row fails to open rather than decrypting
to garbage that then gets HMAC'd.

```bash
openssl rand -base64 32        # → TOTP_ENCRYPTION_KEY
```

**Not derived from `AUTH_SECRET`.** That key signs sessions and rotating it is a
routine operation; if it also unlocked the authenticator secrets, one rotation
would invalidate every enrolled phone in the deployment at once. Two very
different blast radii, so two keys.

**`AUTH_MODE=enabled` refuses to boot without it.** The gate shuts the dashboard
to anyone without an authenticator, enrolment is the only way through, and
enrolment needs this key — so a missing key locks out every account at once with
no route back in. Failing at boot turns "the dashboard stopped working for
everybody overnight" into a startup error naming the variable.

The boot check can only see the length. A key that decodes to 32 bytes but is
not the one the secrets were sealed with (rotated, or pasted with a character
lost) opens nothing: those sign-ins are refused, the api logs it as a key
mismatch at `error`, the audit row says `two-factor secret could not be
decrypted (TOTP_ENCRYPTION_KEY)`, and the attempt is refunded — rather than
every enrolled person reading as a run of wrong guesses.

The secret leaves the server exactly once, in the body of the response that
created it. Never in a URL, never in a log line, never returned by any read
surface afterwards — not `/api/account/me`, not the member list, not the CSV
export.

---

## Lost phone

An admin resets it: `POST /api/team/members/:id/2fa/reset`, or **Reset 2FA** in
the member's row menu on `/team`. Three writes, each load-bearing:

1. the secret is **destroyed**, not disabled — nothing left to restore, and
   nothing an admin could read back;
2. any challenge in flight is retired, so a second step against the old secret
   cannot still be completed;
3. they are signed out everywhere — every session row and the sign-out cutoff,
   with a `session.revoked` row per session — because this is done precisely
   when nobody is sure who is holding the account.

All three commit in one transaction with their audit rows.

The admin never sees or sets the replacement. The member enrols again at their
next sign-in, from a secret only they will ever hold — the same rule as
passwords, and for the same reason: an admin who could set someone's second
factor could sign in as them.

Logged as `2fa.reset`, naming both people.

**On a managed deployment the member is emailed** (MAG-2869), once the reset
has committed. The email says their second factor was reset, by whom (the
admin's name and address), when (in UTC), that they are signed out everywhere
and are asked to set it up again at their next sign-in, and to report it to
their security team or another administrator if they did not ask for it. It carries no link:
nobody asked for it, and nothing in it can change anything. A send that fails
never undoes the reset.

What became of the email is a row of its own, `2fa.reset_notice` — `emailed`,
`not sent, no mail transport` or `email failed, not delivered` — because
`2fa.reset` commits in the reset's transaction, before anything is sent, and a
row cannot be amended. The route answers `notified: "email"` when it was sent
and `notified: "on_next_signin"` otherwise.

**On-prem nothing is emailed**; the `2fa.reset` row naming both people is the
record there. On-prem, and wherever the email did not go, the member finds out
at their next sign-in: their sessions just ended, and the enrolment screen says
an administrator reset it. The Account page's 2FA card says the same to an
enrolled member: "Lost your phone? Ask an admin to reset your 2FA."

**Not your own.** An admin cannot reset their own second factor, or mint their
own password-reset link (409 for both). Together those were a takeover from one
stolen admin session: clear the owner's 2FA, take the password with a link,
enrol a phone — every row naming the owner acting on themselves. Your own
password changes on the Account page, which asks for the current one.

**Self re-enrolment is refused** (409). The ticket gives exactly one route back
from a lost phone, and a self-service one would be a second that names nobody:
whoever held a stolen session could move the second factor onto their own phone,
and the log would show a `2fa.enrolled` the owner would assume was theirs.

---

## When nobody can get in

Three commands on the machine the dashboard runs on:

```bash
make recover CMD="reset-2fa       --email x@y.com"   # clear their authenticator
make recover CMD="reset-password  --email x@y.com"   # print a one-time link
make recover CMD="promote-admin   --email x@y.com"   # no admin is left at all

# or directly, inside the api container
node apps/api/dist/recover.js reset-2fa --email x@y.com --by victoria   # published image
pnpm --filter @sr/api exec tsx src/recover.ts reset-2fa --email x@y.com  # dev stack
```

> The published image's working directory is `/app`, hence `apps/api/dist/`;
> on Kubernetes that is `kubectl exec deploy/<api> -- node apps/api/dist/recover.js …`.
> The dev stack runs `tsx watch src/main.ts`, so it has no `dist/`; `make
> recover` uses the `tsx` form, reaches the dev compose project only, and passes
> your host user as `--by` unless the command names one — inside the container
> the shell user is the container's, not yours.

Before acting it prints which database (host and name, never the credentials)
and which deployment shape it will record — `DATABASE_URL` and
`DEPLOYMENT_MODE` come from the shell it runs in, which is not always the api's.
The change and its `host.recovery` row commit in one transaction: a recovery
with no row is exactly what this tool exists to rule out, so if the row cannot
be written the recovery does not happen.

**Shell access on the host is the authorisation.** Somebody with root there
already controls the deployment — they can read the database, change the image,
or replace `recover.ts` — so these hand out nothing new. What they do is make
the ordinary recovery paths reachable without a back door in the api, which
would be reachable by everyone.

**Each writes a `host.recovery` row**, and that is why they exist rather than
being a `psql` one-liner in a runbook. Somebody with a database prompt can
already do all of this; what they cannot do, once these are the documented path,
is do it quietly. On managed the row is marked as performed by Magma Devs —
there the host is ours, so shell access is Magma's by definition.

`reset-2fa` **emails the member on managed**, as an admin's reset does, once
the reset has committed, and prints whether it went. The email names "Magma
Devs, from the server the dashboard runs on" — a fact about a managed host —
and not the operator, whose name is only what the shell reported; that stays on
the `host.recovery` row. On-prem it sends nothing.

`reset-password` **prints a link and never sets a password**: the account holder
still chooses the value. `promote-admin` reactivates as well as promotes,
because the commonest way to reach "no admin is left" is the last one being
suspended.

> The operator's name is `--by`, then `SUDO_USER`, then the shell user, and
> **none of them authenticates anybody**. The row says so: it reads *reported
> by*, not *performed by*. Recording an unproven name still beats an anonymous
> row — "somebody with root did this at 03:12" is materially less useful than a
> name, even one nothing checked.

---

## Environment

| Variable | Default | Notes |
|---|---|---|
| `TOTP_ENCRYPTION_KEY` | — | 32 bytes, base64 or hex. **Required** when `AUTH_MODE=enabled`; the api refuses to boot without it |
| `TOTP_ISSUER` | `Magma - <CUSTOMER_NAME>` | The issuer in both the QR label and its issuer parameter. A nonblank explicit value overrides it; surrounding whitespace is trimmed |
| `CUSTOMER_NAME` | `Smart Router` | The customer display name, preserving its spelling and case. `Ledger` produces `Magma - Ledger` |

---

New enrolments use the configured customer name, so two customer dashboards
produce distinct authenticator entries. With no customer name the label is
`Magma - Smart Router`. Existing entries keep the name saved in the authenticator
app; changing the dashboard configuration does not rename them remotely or
invalidate their codes. A member can rename an existing entry in their app
without resetting two-factor authentication.

## Checking it by hand

```bash
make accounts-reset && make accounts     # a genuinely fresh install
node scripts/sanity-two-factor.mjs       # MAG-2730's eleven done-whens
node scripts/sanity-accounts.mjs         # MAG-2729's, which now enrol too
```

Two items in that list cannot be checked in wall-clock time and say so rather
than being quietly skipped: the thirtieth day (asserted by moving
`first_signin_at`, then putting it back) and the lockout window expiring.

---

## Related

- [`ACCOUNTS-DESIGN.md`](./ACCOUNTS-DESIGN.md) — the accounts system this sits on
- [`AUTH.md`](./AUTH.md) — the operator guide for `AUTH_MODE=enabled`
- [`MAG-2730-REQUIREMENTS.md`](./MAG-2730-REQUIREMENTS.md) — the ticket, line by line
- `packages/shared/src/constants/audit-events.ts` — `2fa.enrolled`, `2fa.reset`, `2fa.reset_notice`, `host.recovery`
