import { randomBytes, timingSafeEqual } from "node:crypto";
import { writeFileSync } from "node:fs";
import { eq, sql } from "drizzle-orm";
import { users, type Database, type User } from "@sr/db";
import { hashPassword } from "./password.js";

/**
 * First-run: turning a fresh on-prem install into one with a named admin.
 *
 * Two properties matter more than anything else here.
 *
 * **The gate is "no active users", never a flag.** A one-time marker would be
 * the obvious implementation and it is wrong: a deployment restored from a
 * backup that predates its first account would carry the marker and refuse to
 * open, permanently. Deriving the state from the table means the answer is
 * always about the install in front of you.
 *
 * **A token is required.** Without one, whoever reaches the URL first between
 * `helm install` and the operator sitting down becomes the admin — and that gap
 * can be overnight. The same protection covers the restored-backup case above,
 * where the window opens again on a deployment that is already reachable.
 *
 * See `docs/ACCOUNTS-DESIGN.md` §6.1.
 */

/** Bytes of entropy in a generated token. 32 → 43 base64url characters. */
const TOKEN_BYTES = 32;

/**
 * Shortest `SETUP_TOKEN` worth honouring. `/auth/setup` is public and rate
 * limited to 10/min, which bounds guessing but does not stop it: `changeme`
 * falls to a wordlist in under an hour. A configured value below this is
 * refused and a generated one used instead — refusing outright would brick an
 * install over a typo, and silently accepting it would leave the door on a
 * latch.
 */
const MIN_CONFIGURED_TOKEN_LENGTH = 16;

/**
 * Postgres advisory-lock key for the setup transaction. Any constant works; it
 * only has to be the same one in every process racing to create the first admin.
 * The `SEED_ADMIN_INVITES` seed takes it too, so the two never interleave.
 */
export const SETUP_LOCK_KEY = 2729_0001;

let cachedToken: string | null = null;

/**
 * The setup token for this deployment, resolved once per process.
 *
 *  - `SETUP_TOKEN` set, and at least `MIN_CONFIGURED_TOKEN_LENGTH` long → use
 *    it. This is the path a helm chart takes: the value lives in a Secret and
 *    the installer prints it. A shorter one is refused and treated as unset.
 *  - otherwise → generate one, log it once at `warn` so it is visible in
 *    `kubectl logs` without a debug level, and write it to `SETUP_TOKEN_FILE`
 *    when that is set, so an init container or a mounted volume can surface it.
 *
 * Generating rather than disabling setup is deliberate: an operator who forgot
 * to configure a token should still be able to finish the install, from a value
 * only someone with log or filesystem access can see.
 */
export function resolveSetupToken(log?: {
  warn: (obj: unknown, msg: string) => void;
  error: (obj: unknown, msg: string) => void;
}): string {
  if (cachedToken) return cachedToken;

  const configured = process.env.SETUP_TOKEN?.trim();
  if (configured && configured.length >= MIN_CONFIGURED_TOKEN_LENGTH) {
    cachedToken = configured;
    return cachedToken;
  }
  if (configured) {
    log?.error(
      { configuredLength: configured.length, minimum: MIN_CONFIGURED_TOKEN_LENGTH },
      `SETUP_TOKEN is shorter than ${MIN_CONFIGURED_TOKEN_LENGTH} characters and would be guessable — ignoring it and generating one instead`,
    );
  }

  cachedToken = randomBytes(TOKEN_BYTES).toString("base64url");
  const file = process.env.SETUP_TOKEN_FILE?.trim();
  if (file) {
    try {
      writeFileSync(file, `${cachedToken}\n`, { mode: 0o600 });
    } catch (err) {
      log?.error({ err, file }, "could not write SETUP_TOKEN_FILE; the token is in the log only");
    }
  }
  log?.warn(
    { setupToken: cachedToken, setupTokenFile: file ?? null },
    "no SETUP_TOKEN configured — generated one for first-run setup. It is needed once, to create the first admin.",
  );
  return cachedToken;
}

/** Reset the memoised token. Tests only — a process never re-resolves. */
export function resetSetupTokenForTests(): void {
  cachedToken = null;
}

/**
 * Constant-time comparison of the supplied token against the expected one.
 *
 * The early return on a length mismatch does leak the expected length — it has
 * to, since `timingSafeEqual` throws on unequal buffers. That is not worth
 * defending: the length of a 43-character base64url token is not the secret,
 * and the 32 bytes behind it are what an attacker would still have to guess.
 * What the constant-time compare buys is the part that matters — no byte-by-byte
 * early exit to walk the value one character at a time.
 */
export function setupTokenMatches(supplied: string, expected: string): boolean {
  const a = Buffer.from(supplied);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/** How many accounts can currently sign in. Zero ⇒ the install needs setting up. */
export async function countActiveUsers(db: Database): Promise<number> {
  const rows = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(users)
    .where(eq(users.status, "active"));
  return rows[0]?.count ?? 0;
}

export async function needsSetup(db: Database): Promise<boolean> {
  return (await countActiveUsers(db)) === 0;
}

export type SetupOutcome =
  | { ok: true; user: User }
  | { ok: false; reason: "already_set_up" };

/**
 * Create the first admin.
 *
 * The zero-user check is repeated **inside** the transaction, behind an advisory
 * lock, because the check outside it is only advice: two people opening the
 * first-run page at the same moment would otherwise both pass it and both become
 * admin. The lock is transaction-scoped, so it is released on commit or rollback
 * without a cleanup path.
 *
 * The caller is responsible for having validated the password and the token —
 * this function is the state change, not the policy.
 *
 * `isMagmaAccount` is one of the two places that flag is written; the other is
 * redeeming an invitation the `SEED_ADMIN_INVITES` seed sent, which carries it
 * on the invitation row. On a managed deployment first-run is run by a Magma
 * operator and that account stays after handover, so the member list has to
 * show it as ours; on-prem the same page creates the customer's own admin and
 * there is no Magma account to mark. It defaults false, so a caller that has
 * no opinion cannot accidentally mint one.
 *
 * `createdBySetup` is likewise written only here, and unconditionally — it says
 * "this is the deployment's first admin", which is true of every account this
 * function creates in either mode. It is what MAG-2730's grace period keys on:
 * the one person who may reach the dashboard before setting up an authenticator,
 * because somebody who has just pulled the repo to look around should not be
 * handed an authenticator app before they have seen a single screen. Nothing
 * else may write it, and no other path creates an account that qualifies —
 * invitation redemption must not, which is why it is set here rather than
 * defaulted anywhere.
 */
export async function completeSetup(
  db: Database,
  input: {
    email: string;
    password: string;
    name?: string | null;
    isMagmaAccount?: boolean;
  },
): Promise<SetupOutcome> {
  const passwordHash = await hashPassword(input.password);

  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(${SETUP_LOCK_KEY})`);

    if ((await countActiveUsers(tx as unknown as Database)) > 0) {
      return { ok: false, reason: "already_set_up" };
    }

    const inserted = await tx
      .insert(users)
      .values({
        email: input.email.toLowerCase(),
        name: input.name ?? null,
        passwordHash,
        role: "admin",
        status: "active",
        isMagmaAccount: input.isMagmaAccount ?? false,
        createdBySetup: true,
        passwordUpdatedAt: new Date(),
      })
      .returning();

    const created = inserted[0];
    if (!created) throw new Error("setup insert returned no row");
    return { ok: true, user: created };
  });
}

/**
 * Resolve — and so, when it has to be generated, log and persist — the setup
 * token at boot, but only on an install that still needs setting up.
 *
 * This is what makes `SETUP_TOKEN_FILE` and the `warn` line reachable at all.
 * Resolving lazily inside `POST /auth/setup` is too late to be useful: an
 * operator with no `SETUP_TOKEN` configured has nothing to type, because
 * nothing has generated the value yet — they would have to guess wrong once,
 * purely to make the api mint a token, and then read it out of the log.
 *
 * Gated on `needsSetup` so a long-running deployment that is already claimed
 * never mints or logs a token it has no use for.
 */
export async function announceSetupToken(
  db: Database,
  log: {
    warn: (obj: unknown, msg: string) => void;
    error: (obj: unknown, msg: string) => void;
  },
): Promise<void> {
  if (!(await needsSetup(db))) return;
  resolveSetupToken(log);
}
