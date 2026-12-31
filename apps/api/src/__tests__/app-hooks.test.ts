import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Fastify, { type FastifyInstance } from "fastify";
import { SignJWT } from "jose";
import { auditEvents, invitations, users } from "@sr/db";
import { createTestDb, enrolledTwoFactor, type TestDb } from "@sr/db/testing";
import type { Role } from "@sr/shared";
import { authPlugin, SESSION_JWT_AUDIENCE, SESSION_JWT_ISSUER } from "../plugins/auth.js";
import { accountRoutes } from "../routes/account.js";
import { authRoutes, type AuthRoutesOptions } from "../routes/auth.js";
import { healthRoutes } from "../routes/health.js";
import { createInvitation, findPendingByEmail } from "../services/invitations.js";
import { signUpOAuthUser } from "../services/users.js";
import { createSession } from "../services/sessions.js";
import {
  renderInvitationEmail,
  renderPasswordChangedEmail,
  renderTwoFactorResetEmail,
  sendEmailsAs,
} from "../services/email-templates.js";

/**
 * What another app sets when it is built on this api's plugins, routes and
 * emails. The dashboard sets none of it; its own suites hold what it does then.
 */

const person = vi.hoisted(() => ({ id: "subject-1", email: "Dana@example.com" as string | null }));
vi.mock("../services/oauth.js", () => ({
  verifyOAuthToken: async () => ({ providerId: person.id, email: person.email, name: "Dana Levi", avatarUrl: null }),
}));

const SECRET = "test-secret-for-auth-tests-32-chars!";
const ENV = {
  AUTH_MODE: "enabled",
  AUTH_SECRET: SECRET,
  TOTP_ENCRYPTION_KEY: "Ozw3vJk9pQ0sT6xN2mB8fH4dR1yL5aC7eU3gI9oK0jM=",
  INTERNAL_AUTH_SECRET: "internal-secret-for-tests",
};

let app: FastifyInstance;
let t: TestDb;
const saved: Record<string, string | undefined> = {};

beforeEach(async () => {
  t = await createTestDb();
  app = Fastify();
});

afterEach(async () => {
  await app.close();
  await t.close();
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

describe("twoFactorOptionalFor", () => {
  async function get(role: Role, enrolled = false) {
    const [user] = await t.db
      .insert(users)
      .values({ email: `${role}@example.com`, role, ...(enrolled ? enrolledTwoFactor() : {}) })
      .returning();
    const session = await createSession(t.db, { userId: user!.id, authMethod: "password", client: { ip: null, userAgent: null } });
    const token = await new SignJWT({ sub: user!.id, email: user!.email, role, sid: session.id })
      .setProtectedHeader({ alg: "HS256", typ: "JWT" })
      .setIssuer(SESSION_JWT_ISSUER)
      .setAudience(SESSION_JWT_AUDIENCE)
      .setIssuedAt()
      .setExpirationTime("1h")
      .sign(new TextEncoder().encode(SECRET));
    const headers = { authorization: `Bearer ${token}` };
    return {
      page: (await app.inject({ url: "/api/page", headers })).statusCode,
      enrolmentRequired: (await app.inject({ url: "/api/account/me", headers })).json().twoFactor.enrolmentRequired as boolean,
    };
  }

  beforeEach(async () => {
    for (const [k, v] of Object.entries(ENV)) {
      saved[k] = process.env[k];
      process.env[k] = v;
    }
    app.decorate("db", t.db);
    await app.register(authPlugin, { twoFactorOptionalFor: (user) => user.role === "read_only" });
    await app.register(accountRoutes);
    app.get("/api/page", () => "ok");
  });

  it("lets those people in without an authenticator, and their account says so", async () => {
    expect(await get("read_only")).toEqual({ page: 200, enrolmentRequired: false });
  });

  it("holds everybody else to one", async () => {
    expect(await get("admin")).toEqual({ page: 403, enrolmentRequired: true });
    await t.db.delete(users);
    expect(await get("admin", true)).toEqual({ page: 200, enrolmentRequired: false });
  });
});

describe("signUp", () => {
  const OPEN: AuthRoutesOptions = { signUp: { role: "read_only", open: async () => true } };
  let staff: string;

  beforeEach(async () => {
    Object.assign(person, { id: "subject-1", email: "Dana@example.com" });
    for (const [k, v] of Object.entries(ENV)) {
      saved[k] = process.env[k];
      process.env[k] = v;
    }
    app.decorate("db", t.db);
    const [admin] = await t.db.insert(users).values({ email: "staff@example.com", role: "admin" }).returning();
    staff = admin!.id;
  });

  async function signIn(options: AuthRoutesOptions = OPEN, provider = "google") {
    if (!app.hasRoute({ method: "POST", url: "/auth/oauth/:provider" })) await app.register(authRoutes, options);
    return app.inject({ method: "POST", url: `/auth/oauth/${provider}`, payload: { token: "a-token" } });
  }
  const code = async (options?: AuthRoutesOptions) => {
    const res = await signIn(options);
    return [res.statusCode, res.json().code];
  };
  const people = async () => (await t.db.select().from(users)).filter((u) => u.id !== staff);
  const invite = (role: Role) => createInvitation(t.db, { email: "dana@example.com", role, createdBy: staff, mode: "managed" });

  it("is off unless the app turns it on", async () => {
    const res = await signIn({});
    expect([res.statusCode, res.json().code, (await people()).length]).toEqual([403, undefined, 0]);
  });

  it("makes one account of the app's role, and signs in to it from then on", async () => {
    const first = await signIn();
    expect([first.statusCode, first.json().user]).toEqual([200, expect.objectContaining({ email: "dana@example.com", role: "read_only", name: "Dana Levi" })]);
    const second = await signIn();
    expect(second.json().user.id).toBe(first.json().user.id);
    expect(await people()).toHaveLength(1);
    const notes = (await t.db.select().from(auditEvents)).map((e) => [e.action, e.note]);
    expect(notes).toEqual([["signin.succeeded", "Google sign-up, account created"], ["signin.succeeded", null]]);
  });

  it("gives two first sign-ins at once the same account", async () => {
    await app.register(authRoutes, OPEN);
    const both = await Promise.all([signIn(), signIn()]);
    expect(both.map((r) => r.statusCode)).toEqual([200, 200]);
    // The one that comes second finds the account made since it looked.
    const profile = { providerId: person.id, email: person.email, name: null, avatarUrl: null };
    const late = await signUpOAuthUser(t.db, "google", profile, OPEN.signUp!);
    expect(late.id).toBe(both[0]!.json().user.id);
    expect(await people()).toHaveLength(1);
  });

  it("needs an address the provider verified", async () => {
    person.email = null;
    expect(await code()).toEqual([403, "no_verified_email"]);
    expect(await people()).toHaveLength(0);
  });

  it("keeps a removed person out, whichever provider they come with", async () => {
    await t.db.insert(users).values({ email: "dana@example.com", role: "read_only", status: "removed" });
    expect(await code()).toEqual([403, "account_closed"]);
    person.id = "another-subject";
    expect((await signIn(OPEN, "github")).json().code).toBe("account_closed");
    expect(await people()).toHaveLength(1);
  });

  it("is closed before first-run setup, and while the app says so", async () => {
    expect(await code({ signUp: { role: "read_only", open: async () => false } })).toEqual([403, "sign_up_closed"]);
  });

  it("leaves first-run setup open to whoever holds its token", async () => {
    await t.db.delete(users);
    expect(await code()).toEqual([403, "sign_up_closed"]);
    expect(await t.db.select().from(users)).toHaveLength(0);
  });

  it("uses up an invitation to the same role, and gives no other role away", async () => {
    await invite("admin");
    expect(await code()).toEqual([403, "invitation_pending"]);
    await t.db.delete(invitations);
    await invite("read_only");
    expect((await signIn()).json().user.role).toBe("read_only");
    expect(await findPendingByEmail(t.db, "dana@example.com")).toBeNull();
  });
});

describe("providers", () => {
  it("refuses a sign-in, and an invitation accepted, with one the app does not take", async () => {
    app.decorate("db", t.db);
    for (const [k, v] of Object.entries(ENV)) {
      saved[k] = process.env[k];
      process.env[k] = v;
    }
    await t.db.insert(users).values({ email: "dana@example.com", role: "read_only" });
    await app.register(authRoutes, { providers: ["google"] });
    const post = async (url: string, payload: object) => (await app.inject({ method: "POST", url, payload })).statusCode;
    expect(await post("/auth/oauth/github", { token: "a-token" })).toBe(404);
    expect(await post("/auth/invite/accept", { token: "an-invitation", oauthProvider: "github", oauthToken: "a-token" })).toBe(404);
    expect(await post("/auth/oauth/google", { token: "a-token" })).toBe(200);
  });
});

describe("/health/ready", () => {
  it("is ready with no metrics client, and names no store", async () => {
    await app.register(healthRoutes);
    const res = await app.inject({ url: "/health/ready" });
    expect([res.statusCode, res.json()]).toEqual([200, { status: "ready", components: {} }]);
  });
});

describe("sendEmailsAs", () => {
  const at = new Date("2026-12-31T10:00:00Z");
  const invitation = (role: Role) =>
    renderInvitationEmail({
      to: "dana@example.com",
      inviteUrl: "https://portal.example.com/invite/abc",
      expiresInDays: 7,
      invitedBy: { name: "Sam Lee", email: "sam@example.com" },
      role,
    });
  afterEach(() => sendEmailsAs(null));

  it("names the other product in every email, and the dashboard in none", () => {
    sendEmailsAs({ noun: "portal", place: "the Example <portal>", contact: "Example support", reportTo: "Example support", unnamedRoles: ["read_only"] });
    const mails = [
      invitation("read_only"),
      renderPasswordChangedEmail({ changedAt: at }),
      renderTwoFactorResetEmail({ to: "dana@example.com", resetBy: "Sam Lee", at }),
    ];
    for (const { subject, text, html } of mails) {
      for (const part of [subject, text, html]) expect(part).not.toMatch(/dashboard|administrator|security team/i);
      expect(text).toContain("the Example <portal>");
      expect(html).toContain("the Example &lt;portal&gt;");
    }
    expect(mails[0]!.subject).toBe("Sam Lee invited you to the Example <portal>");
    expect(mails[0]!.text).toContain("Invited by Sam Lee (sam@example.com).");
    expect(invitation("admin").text).toContain("Invited by Sam Lee (sam@example.com) as Admin.");
  });

  it("puts the dashboard's words back", () => {
    sendEmailsAs(null);
    expect(invitation("read_only").text).toMatch(/the Smart Router dashboard for .+\.\n\nInvited by Sam Lee \(sam@example\.com\) as /);
  });
});
