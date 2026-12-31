import { and, desc, eq, isNull, ne, sql } from "drizzle-orm";
import { invitations, users, type Database, type User } from "@sr/db";
import type { Role } from "@sr/shared";
import { findPendingByEmail } from "./invitations.js";
import { needsSetup } from "./setup.js";

/** What sign-in flows return to the web — never the password hash. */
export interface PublicUser {
  id: string;
  email: string;
  name: string | null;
  avatarUrl: string | null;
  role: Role;
}

export function toPublicUser(u: User): PublicUser {
  return { id: u.id, email: u.email, name: u.name, avatarUrl: u.avatarUrl, role: u.role };
}

/**
 * Look up a *living* account by email.
 *
 * Scoped to `status = 'active'` throughout: a removed person keeps their row
 * and their email — that is what makes the audit trail readable — so an
 * unscoped lookup would hand their account back to whoever signs in next. The
 * partial unique index guarantees at most one active row per address.
 */
export async function findUserByEmail(db: Database, email: string): Promise<User | null> {
  const rows = await db
    .select()
    .from(users)
    .where(and(sql`lower(${users.email}) = lower(${email})`, eq(users.status, "active")))
    .limit(1);
  return rows[0] ?? null;
}

/**
 * The most recently created account at this address that is no longer active,
 * for the audit row of a refused sign-in or reset request. Never for signing
 * anyone in: that is {@link findUserByEmail}'s job, and it is scoped to active.
 */
export async function findInactiveUserByEmail(db: Database, email: string): Promise<User | null> {
  const rows = await db
    .select()
    .from(users)
    .where(and(sql`lower(${users.email}) = lower(${email})`, ne(users.status, "active")))
    .orderBy(desc(users.createdAt))
    .limit(1);
  return rows[0] ?? null;
}

export async function findUserById(db: Database, id: string): Promise<User | null> {
  const rows = await db.select().from(users).where(eq(users.id, id)).limit(1);
  return rows[0] ?? null;
}

/**
 * Stamp a successful sign-in.
 *
 * `first_signin_at` is set once and never again — it is when the first admin's
 * 2FA grace period starts counting, so it must survive every later sign-in.
 * `coalesce` in SQL rather than a read-then-write: two concurrent sign-ins would
 * otherwise race, and the database's own clock is the right one for a security
 * window (same reasoning as the lockout's window boundary).
 *
 * `now()` rather than an interpolated `Date`: pglite accepts a JS Date in a
 * `sql` template and postgres-js throws `ERR_INVALID_ARG_TYPE`, so a test-only
 * suite would not catch it.
 */
export async function recordSignIn(db: Database, id: string): Promise<void> {
  await db
    .update(users)
    .set({
      lastSignInAt: new Date(),
      firstSignInAt: sql`coalesce(${users.firstSignInAt}, now())`,
    })
    .where(eq(users.id, id));
}

/** The social ways in, beside email and password. `discord_id` exists as a
 *  column and nothing writes it. */
export type OAuthProvider = "google" | "github";

const PROVIDER_ID_COLUMN = {
  google: users.googleId,
  github: users.githubId,
} as const;

export interface OAuthProfile {
  providerId: string;
  email: string | null;
  name: string | null;
  avatarUrl: string | null;
}

/**
 * Resolve an OAuth profile to an existing account: find by provider id → fall
 * back to email match, which links the provider to that account. **Never
 * creates** — see the throw at the end for why. Avatar is backfill-only,
 * written when null and never overwritten, so the first linked provider with a
 * picture wins.
 */
export async function upsertOAuthUser(
  db: Database,
  provider: OAuthProvider,
  profile: OAuthProfile,
): Promise<User> {
  const idColumn = PROVIDER_ID_COLUMN[provider];

  const byProvider = await db
    .select()
    .from(users)
    .where(eq(idColumn, profile.providerId))
    .limit(1);
  if (byProvider[0]) {
    const u = byProvider[0];
    // A provider id still points at a removed or suspended account. Refuse
    // rather than reviving it — otherwise removal is undone by signing in with
    // Google. (Slice 3 makes this path link-only, which removes the last way an
    // account can appear without an invitation.)
    if (u.status !== "active") {
      throw new OAuthAccountInactiveError(u);
    }
    if (!u.avatarUrl && profile.avatarUrl) {
      await db.update(users).set({ avatarUrl: profile.avatarUrl }).where(eq(users.id, u.id));
      return { ...u, avatarUrl: profile.avatarUrl };
    }
    return u;
  }

  if (profile.email) {
    const byEmail = await findUserByEmail(db, profile.email);
    if (byEmail) {
      const patch: Partial<typeof users.$inferInsert> = {
        [providerKey(provider)]: profile.providerId,
      };
      if (!byEmail.avatarUrl && profile.avatarUrl) patch.avatarUrl = profile.avatarUrl;
      if (!byEmail.name && profile.name) patch.name = profile.name;
      await db.update(users).set(patch).where(eq(users.id, byEmail.id));
      return { ...byEmail, ...patch } as User;
    }
  }

  // LINK ONLY — never create.
  //
  // This used to fall through to an insert, which was correct while accounts
  // came only from a seed: there was nothing to bypass. The moment invitations
  // exist it is a hole big enough to walk through — anyone with a Google
  // account reaches POST /auth/oauth/google and provisions themselves, which
  // defeats both "redeemable only by the address it was sent to" and the
  // done-when "an invite redeemed from a different email address is refused".
  //
  // The dashboard creates an account in exactly two places, and both are
  // deliberate: first-run setup, and invite redemption. Redeeming *with* Google
  // goes through `redeemInvitation`, which links the provider id as it inserts.
  // An app that lets strangers join says so to `authRoutes`, which then calls
  // `signUpOAuthUser` with what this throws.
  throw new OAuthAccountNotFoundError(
    profile.email
      ? `No account for ${profile.email}. Ask an administrator for an invitation.`
      : `That ${provider} account has no verified email address.`,
  );
}

/** Raised when an OAuth sign-in matches no existing account. Distinct from a
 *  bad token so the route can answer 403-with-a-reason rather than 401. */
export class OAuthAccountNotFoundError extends Error {}

/** What an app that lets strangers make an account says about it. */
export interface OpenSignUp {
  /** What every account made this way is. Never read from the request. */
  role: Role;
  /** Whether one can be made now. */
  open: (db: Database) => Promise<boolean>;
}

export type SignUpRefusal = "no_verified_email" | "account_closed" | "invitation_pending" | "sign_up_closed";

/** Raised when a stranger cannot have an account. The sign-in page has a
 *  sentence for each reason. */
export class SignUpRefusedError extends Error {
  constructor(readonly reason: SignUpRefusal) {
    super(`No account was made: ${reason}`);
  }
}

/**
 * Make the account of somebody a provider vouches for and nobody invited.
 *
 *  - The address has to be one the provider verified.
 *  - A removed account stays removed: its address gets no new one. Removal
 *    clears the provider ids, so the address is what is left to know it by.
 *  - Nobody joins before first-run setup, which is open while there is no
 *    account and would close behind them.
 *  - An invitation to the same role is used up by joining. One to another role
 *    is not given away here: its link is how that is accepted.
 *
 * Two first sign-ins at once make one account, and both get it.
 */
export async function signUpOAuthUser(
  db: Database,
  provider: OAuthProvider,
  profile: OAuthProfile,
  signUp: OpenSignUp,
): Promise<User> {
  const email = profile.email?.toLowerCase();
  if (!email) throw new SignUpRefusedError("no_verified_email");
  if (await findInactiveUserByEmail(db, email)) throw new SignUpRefusedError("account_closed");
  const invitation = await findPendingByEmail(db, email);
  if (invitation && invitation.role !== signUp.role) throw new SignUpRefusedError("invitation_pending");
  if ((await needsSetup(db)) || !(await signUp.open(db))) throw new SignUpRefusedError("sign_up_closed");

  const made = await db.transaction(async (tx) => {
    const [user] = await tx
      .insert(users)
      .values({
        email,
        name: profile.name,
        avatarUrl: profile.avatarUrl,
        role: signUp.role,
        [providerKey(provider)]: profile.providerId,
      })
      .onConflictDoNothing()
      .returning();
    if (user && invitation) {
      await tx
        .update(invitations)
        .set({ redeemedAt: new Date(), redeemedUserId: user.id })
        .where(and(eq(invitations.id, invitation.id), isNull(invitations.redeemedAt), isNull(invitations.revokedAt)));
    }
    return user;
  });
  return made ?? upsertOAuthUser(db, provider, profile);
}

/** Raised when a provider id still points at an account that is not active.
 *  Carries the account so the refusal's audit row can name it. */
export class OAuthAccountInactiveError extends Error {
  constructor(readonly user: User) {
    super("This account is no longer active");
  }
}

const PROVIDER_NAME: Record<OAuthProvider, string> = {
  google: "Google",
  github: "GitHub",
};

/**
 * How this account signs in when it has no password — "Google", "Google and
 * GitHub". For copy that tells someone why a password action doesn't apply;
 * saying "Google" to a GitHub-only member is the kind of thing that makes
 * people think their account is broken.
 */
export function linkedProviderNames(user: User): string {
  const linked = (Object.keys(PROVIDER_NAME) as OAuthProvider[])
    .filter((p) => user[providerKey(p)])
    .map((p) => PROVIDER_NAME[p]);
  if (linked.length === 0) return "a linked account";
  if (linked.length === 1) return linked[0]!;
  return `${linked.slice(0, -1).join(", ")} and ${linked[linked.length - 1]}`;
}

/** The `users` column holding a provider's subject id. Exported because invite
 *  redemption links the provider as it inserts the row. */
export function providerKey(provider: OAuthProvider): "googleId" | "githubId" {
  return provider === "google" ? "googleId" : "githubId";
}
