import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { createTestDb, type TestDb } from "@sr/db/testing";
import { auditEvents, invitations, users } from "@sr/db";
import type { AuditWriter } from "../services/audit.js";
import { auditWriter } from "../services/audit.js";
import { resetEmailClientForTests } from "../services/email.js";
import { redeemInvitation } from "../services/invitations.js";
import { setPasswordCostForTests } from "../services/password.js";
import {
  parseSeedAdminInvites,
  seedAdminInvites,
  seedAdminInvitesAtBoot,
  SEED_ACTOR_LABEL,
} from "../services/seed-invites.js";
import { fakeSesEnv, startFakeSes, type FakeSes } from "./fake-ses.js";

/**
 * `SEED_ADMIN_INVITES`: admin invitations emailed at boot while nobody has
 * claimed the deployment. Against a real Postgres (pglite) and the fake SES,
 * so the send, the row and the audit entry are the ones the api ships.
 */

const LIST = ["ops-a@example.com", "ops-b@example.com"];
const ORIGIN = "https://dash.example.com";

let t: TestDb;
let ses: FakeSes;
const savedEnv: Record<string, string | undefined> = {};

function setEnv(vars: Record<string, string | undefined>): void {
  for (const [k, v] of Object.entries(vars)) {
    if (!(k in savedEnv)) savedEnv[k] = process.env[k];
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
}

const warnings: string[] = [];
const log = {
  warn: (_obj: unknown, msg: string) => void warnings.push(msg),
  info: () => {},
  error: (_obj: unknown, msg: string) => void warnings.push(msg),
  debug: () => {},
};

function writer(): AuditWriter {
  return auditWriter(t.db, log as never);
}

const seed = (emails: readonly string[] = LIST) =>
  seedAdminInvites(t.db, { emails, audit: writer(), log });

/** The raw token in a sent invitation's link. */
function tokenIn(text: string): string {
  const m = text.match(/\/invite\/([A-Za-z0-9_-]+)/);
  if (!m) throw new Error(`no invite link in: ${text}`);
  return m[1]!;
}

beforeEach(async () => {
  t = await createTestDb();
  ses = await startFakeSes();
  setPasswordCostForTests(4);
  warnings.length = 0;
  setEnv({
    ...fakeSesEnv(ses),
    DEPLOYMENT_MODE: "managed",
    PUBLIC_WEB_ORIGIN: ORIGIN,
    CUSTOMER_NAME: "Acme",
    SEED_ADMIN_INVITES: undefined,
  });
  resetEmailClientForTests();
});

afterEach(async () => {
  await ses.close();
  await t.close();
  resetEmailClientForTests();
  for (const [k, v] of Object.entries(savedEnv)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

describe("parseSeedAdminInvites", () => {
  it("splits on commas and whitespace, lowercases and drops repeats", () => {
    expect(
      parseSeedAdminInvites(" A@Example.com, b@example.com\nb@example.com  a@example.com,"),
    ).toEqual({
      emails: ["a@example.com", "b@example.com"],
      invalid: [],
    });
  });

  it("returns what is not an address separately", () => {
    expect(parseSeedAdminInvites("a@example.com,not-an-address,x@y")).toEqual({
      emails: ["a@example.com"],
      invalid: ["not-an-address", "x@y"],
    });
  });

  it("reads unset and empty as an empty list", () => {
    expect(parseSeedAdminInvites(undefined)).toEqual({ emails: [], invalid: [] });
    expect(parseSeedAdminInvites(" , ")).toEqual({ emails: [], invalid: [] });
  });
});

describe("seedAdminInvites — where it sends nothing", () => {
  it("is off with an empty list", async () => {
    expect(await seed([])).toEqual({ status: "off" });
  });

  it("skips on-prem, where the link would have nobody to carry it", async () => {
    setEnv({ DEPLOYMENT_MODE: "onprem" });
    expect(await seed()).toEqual({ status: "skipped", reason: "onprem" });
    expect(ses.sent).toHaveLength(0);
    expect(await t.db.select().from(invitations)).toHaveLength(0);
  });

  it("skips without a mail transport", async () => {
    setEnv({ AWS_REGION: undefined });
    resetEmailClientForTests();
    expect(await seed()).toMatchObject({
      status: "skipped",
      reason: "no_transport",
    });
    expect(await t.db.select().from(invitations)).toHaveLength(0);
  });

  it("skips without PUBLIC_WEB_ORIGIN", async () => {
    setEnv({ PUBLIC_WEB_ORIGIN: undefined });
    expect(await seed()).toMatchObject({
      status: "skipped",
      reason: "no_origin",
    });
    expect(ses.sent).toHaveLength(0);
  });

  it("does nothing once anybody is active", async () => {
    await t.db.insert(users).values({ email: "owner@example.com", role: "admin" });
    expect(await seed()).toEqual({ status: "claimed" });
    expect(ses.sent).toHaveLength(0);
    expect(await t.db.select().from(invitations)).toHaveLength(0);
  });

  it("still runs when the only accounts are removed ones", async () => {
    await t.db
      .insert(users)
      .values({ email: "gone@example.com", role: "admin", status: "removed" });
    expect((await seed()).status).toBe("ran");
    expect(ses.sent).toHaveLength(2);
  });
});

describe("seedAdminInvites — on an unclaimed managed deployment", () => {
  it("emails each address an admin invitation and records it", async () => {
    const outcome = await seed();
    expect(outcome).toEqual({
      status: "ran",
      results: LIST.map((email) => ({ email, outcome: "sent" })),
    });

    expect(ses.sent.map((m) => m.to)).toEqual(LIST.map((e) => [e]));
    const mail = ses.sent[0]!;
    expect(mail.subject).toBe("You're invited to the Smart Router dashboard for Acme");
    expect(mail.text).toContain("Invited as Admin when this dashboard was set up.");
    expect(mail.text).toContain(`${ORIGIN}/invite/`);
    expect(mail.text).toContain("expires in 7 days");

    const rows = await t.db.select().from(invitations).orderBy(invitations.email);
    expect(rows.map((r) => [r.email, r.role, r.createdBy, r.magmaAccount])).toEqual(
      LIST.map((e) => [e, "admin", null, true]),
    );
  });

  it("writes member.invited with a system actor, never the link", async () => {
    await seed(["ops-a@example.com"]);
    const rows = await t.db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.action, "member.invited"));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      actorKind: "system",
      actorUserId: null,
      actorName: SEED_ACTOR_LABEL,
      targetType: "invite",
      targetName: "ops-a@example.com",
    });
    expect(rows[0]!.note).toMatch(/^as Admin, expires .*; emailed$/);
    expect(JSON.stringify(rows[0])).not.toContain(tokenIn(ses.sent[0]!.text));
  });

  it("sends nothing again while the invitations are live", async () => {
    await seed();
    const again = await seed();
    expect(again).toEqual({
      status: "ran",
      results: LIST.map((email) => ({ email, outcome: "pending" })),
    });
    expect(ses.sent).toHaveLength(2);
    expect(await t.db.select().from(invitations)).toHaveLength(2);
  });

  it("sends a new one once an invitation has expired unused", async () => {
    await seed(["ops-a@example.com"]);
    await t.db.update(invitations).set({ expiresAt: new Date(Date.now() - 1000) });
    const again = await seed(["ops-a@example.com"]);
    expect(again).toEqual({
      status: "ran",
      results: [{ email: "ops-a@example.com", outcome: "sent" }],
    });
    expect(ses.sent).toHaveLength(2);
  });

  it("records nothing for a refused send, and the next run sends it", async () => {
    ses.mode = "refuse";
    const first = await seed(["ops-a@example.com"]);
    expect(first).toEqual({
      status: "ran",
      results: [{ email: "ops-a@example.com", outcome: "failed" }],
    });
    expect(await t.db.select().from(invitations)).toHaveLength(0);
    expect(await t.db.select().from(auditEvents)).toHaveLength(0);

    ses.mode = "accept";
    const second = await seed(["ops-a@example.com"]);
    expect(second).toEqual({
      status: "ran",
      results: [{ email: "ops-a@example.com", outcome: "sent" }],
    });
    expect(await t.db.select().from(invitations)).toHaveLength(1);
  });

  it("sends one invitation per address when two backends seed together", async () => {
    await Promise.all([seed(), seed()]);
    expect(ses.sent).toHaveLength(2);
    expect(await t.db.select().from(invitations)).toHaveLength(2);
  });

  it("stops at the first address once somebody has become active", async () => {
    await seed(["ops-a@example.com"]);
    const token = tokenIn(ses.sent[0]!.text);
    expect(
      (await redeemInvitation(t.db, { rawToken: token, password: "correct horse battery" })).ok,
    ).toBe(true);
    await t.db.update(invitations).set({ expiresAt: new Date(Date.now() - 1000) });

    expect(await seed()).toEqual({ status: "claimed" });
    expect(ses.sent).toHaveLength(1);
  });
});

describe("redeeming a seeded invitation", () => {
  it("creates an active Magma admin with the invited address", async () => {
    await seed(["ops-a@example.com"]);
    const result = await redeemInvitation(t.db, {
      rawToken: tokenIn(ses.sent[0]!.text),
      password: "correct horse battery",
    });
    expect(result.ok).toBe(true);
    const [user] = await t.db
      .select()
      .from(users)
      .where(sql`lower(${users.email}) = 'ops-a@example.com'`);
    expect(user).toMatchObject({
      role: "admin",
      status: "active",
      isMagmaAccount: true,
      createdBySetup: false,
    });
  });
});

describe("seedAdminInvitesAtBoot", () => {
  it("reads SEED_ADMIN_INVITES and leaves out the entries that are not an address", async () => {
    setEnv({ SEED_ADMIN_INVITES: "ops-a@example.com, nonsense" });
    const outcome = await seedAdminInvitesAtBoot(t.db, log as never);
    expect(outcome).toEqual({
      status: "ran",
      results: [{ email: "ops-a@example.com", outcome: "sent" }],
    });
    expect(warnings).toContain("SEED_ADMIN_INVITES entries that are not an address are left out");
  });

  it("is off when the variable is unset", async () => {
    expect(await seedAdminInvitesAtBoot(t.db, log as never)).toEqual({ status: "off" });
    expect(ses.sent).toHaveLength(0);
  });
});
