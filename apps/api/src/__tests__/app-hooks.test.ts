import { afterEach, beforeEach, describe, expect, it } from "vitest";
import Fastify, { type FastifyInstance } from "fastify";
import { SignJWT } from "jose";
import { users } from "@sr/db";
import { createTestDb, enrolledTwoFactor, type TestDb } from "@sr/db/testing";
import type { Role } from "@sr/shared";
import { authPlugin, SESSION_JWT_AUDIENCE, SESSION_JWT_ISSUER } from "../plugins/auth.js";
import { accountRoutes } from "../routes/account.js";
import { healthRoutes } from "../routes/health.js";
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
