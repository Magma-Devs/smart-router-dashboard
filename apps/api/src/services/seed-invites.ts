import { sql } from "drizzle-orm";
import { invitations, type Database } from "@sr/db";
import { INVITE_TTL_MS, ROLE_LABELS, EMAIL_DELIVERY_NOTES } from "@sr/shared";
import { deploymentMode, publicWebOrigin } from "../config.js";
import type { FastifyBaseLogger } from "fastify";
import { auditWriter, type AuditWriter } from "./audit.js";
import { emailTransportConfigured } from "./email.js";
import { sendInvitationEmail } from "./email-templates.js";
import { findPendingByEmail, hashToken, inviteUrl, newInviteToken } from "./invitations.js";
import { countActiveUsers, SETUP_LOCK_KEY } from "./setup.js";

/**
 * `SEED_ADMIN_INVITES`: admin invitations a deployment emails at boot, before
 * anybody has claimed it.
 *
 * The list is the addresses of the Magma staff who run the deployment. On each
 * boot while the deployment has **no active account**, every listed address
 * without a live invitation gets one, at the admin role, emailed through the
 * deployment's mail transport. An account made from one is a Magma account
 * (`invitations.magma_account` → `users.is_magma_account`). Once anybody is
 * active the seed does nothing, so it never adds an admin to a deployment in
 * use; an invitation that expires unused before then is sent again on the next
 * boot.
 *
 * The link lives only in the recipient's inbox. There is no admin to hand it
 * to, so the seed runs only where it can email: managed mode, a mail transport
 * and `PUBLIC_WEB_ORIGIN`. Elsewhere it logs why and does nothing; first-run
 * setup with the setup token stays open either way.
 *
 * Each address is one transaction under the first-run setup lock, so several
 * backends booting together send one invitation per address, and first-run
 * setup never interleaves with it. Inside it the email goes out **before** the
 * row is written: a refused send leaves no row (the next boot tries again),
 * and a row that fails to commit leaves only a dead link in an inbox, which
 * the next boot replaces.
 */

/** The actor `member.invited` names for an invitation the seed sent: plain
 *  words, since the audit log is read by people who never see the setting. */
export const SEED_ACTOR_LABEL = "Dashboard setup";

const EMAIL_SHAPE = /^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/;

/** The listed addresses, lowercased and de-duplicated, and the entries that
 *  are not an address. Commas and whitespace separate entries. */
export function parseSeedAdminInvites(raw: string | undefined): {
  emails: string[];
  invalid: string[];
} {
  const emails: string[] = [];
  const invalid: string[] = [];
  for (const entry of (raw ?? "").split(/[\s,]+/)) {
    if (entry === "") continue;
    const email = entry.toLowerCase();
    if (email.length > 254 || !EMAIL_SHAPE.test(email)) invalid.push(entry);
    else if (!emails.includes(email)) emails.push(email);
  }
  return { emails, invalid };
}

/** What happened to one listed address. */
export interface SeedInviteResult {
  email: string;
  /** `sent`: emailed and recorded. `pending`: a live invitation exists.
   *  `failed`: the send was refused, nothing was recorded. */
  outcome: "sent" | "pending" | "failed";
}

/** Why the seed sends nothing on this deployment. */
export type SeedSkipReason = "onprem" | "no_transport" | "no_origin";

export type SeedOutcome =
  | { status: "off" }
  | { status: "skipped"; reason: SeedSkipReason }
  | { status: "claimed" }
  | { status: "ran"; results: SeedInviteResult[] };

export async function seedAdminInvites(
  db: Database,
  opts: {
    emails: readonly string[];
    audit: AuditWriter;
    log: { warn: (obj: unknown, msg: string) => void };
  },
): Promise<SeedOutcome> {
  if (opts.emails.length === 0) return { status: "off" };

  const mode = deploymentMode();
  if (mode !== "managed") {
    return { status: "skipped", reason: "onprem" };
  }
  if (!emailTransportConfigured()) {
    return { status: "skipped", reason: "no_transport" };
  }
  const origin = publicWebOrigin();
  if (!origin) return { status: "skipped", reason: "no_origin" };

  const results: SeedInviteResult[] = [];
  for (const email of opts.emails) {
    const outcome = await db.transaction(async (tx) => {
      const t = tx as unknown as Database;
      await tx.execute(sql`select pg_advisory_xact_lock(${SETUP_LOCK_KEY})`);
      if ((await countActiveUsers(t)) > 0) return "claimed" as const;
      if (await findPendingByEmail(t, email)) return "pending" as const;

      const rawToken = newInviteToken();
      const expiresAt = new Date(Date.now() + INVITE_TTL_MS[mode]);
      const days = Math.max(1, Math.round(INVITE_TTL_MS[mode] / 86_400_000));
      const { delivery } = await sendInvitationEmail(
        {
          to: email,
          inviteUrl: inviteUrl(origin, rawToken),
          expiresInDays: days,
          invitedBy: null,
          role: "admin",
        },
        (msg, ctx) => opts.log.warn(ctx ?? {}, msg),
      );
      if (delivery !== "sent") return "failed" as const;

      const [invitation] = await t
        .insert(invitations)
        .values({
          email,
          role: "admin",
          tokenHash: hashToken(rawToken),
          createdBy: null,
          magmaAccount: true,
          expiresAt,
        })
        .returning();
      if (!invitation) throw new Error("seeded invitation insert returned no row");

      await opts.audit.write(
        {
          action: "member.invited",
          actor: { kind: "system", id: null, label: SEED_ACTOR_LABEL },
          target: { type: "invite", id: invitation.id, name: invitation.email },
          note: `as ${ROLE_LABELS.admin}, expires ${expiresAt.toISOString()}; ${EMAIL_DELIVERY_NOTES.sent}`,
        },
        t,
      );
      return "sent" as const;
    });

    if (outcome === "claimed") return { status: "claimed" };
    if (outcome === "failed") {
      opts.log.warn({ email }, "seeded admin invitation not sent; the next start tries again");
    }
    results.push({ email, outcome });
  }
  return { status: "ran", results };
}

/** The seed as the api runs it once the database is up: the list read live
 *  from `SEED_ADMIN_INVITES`, and what it did written to the log. */
export async function seedAdminInvitesAtBoot(
  db: Database,
  log: FastifyBaseLogger,
): Promise<SeedOutcome> {
  const { emails, invalid } = parseSeedAdminInvites(process.env.SEED_ADMIN_INVITES);
  if (invalid.length > 0) {
    log.error({ invalid }, "SEED_ADMIN_INVITES entries that are not an address are left out");
  }
  const outcome = await seedAdminInvites(db, { emails, audit: auditWriter(db, log), log });
  if (outcome.status === "skipped") {
    log.warn(
      { reason: outcome.reason },
      outcome.reason === "onprem"
        ? "SEED_ADMIN_INVITES sends nothing on-prem: nothing is emailed, and there is no admin to hand a link to"
        : outcome.reason === "no_transport"
          ? "SEED_ADMIN_INVITES sends nothing: no mail transport (AWS_REGION is unset)"
          : "SEED_ADMIN_INVITES sends nothing: PUBLIC_WEB_ORIGIN is unset, so no link can be built",
    );
  } else if (outcome.status === "ran") {
    log.info({ results: outcome.results }, "SEED_ADMIN_INVITES: admin invitations checked");
  }
  return outcome;
}
