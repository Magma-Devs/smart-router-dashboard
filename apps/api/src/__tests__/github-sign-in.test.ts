import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { createTestDb, enrolledTwoFactor, type TestDb } from "@sr/db/testing";
import { auditEvents, sessions, users } from "@sr/db";
import { buildApp } from "../app.js";
import { createInvitation } from "../services/invitations.js";

/**
 * GitHub sign-in, with the real `services/oauth.ts` and GitHub's own answers
 * stubbed at `fetch`.
 *
 * A GitHub access token names no audience, so the api takes one only from its
 * own web tier, on both routes that accept a provider token. Refused, it asks
 * GitHub nothing and changes no account.
 */

const INTERNAL = "internal-secret-for-github-tests";
const EMAIL = "dana@example.com";

let app: FastifyInstance | null = null;
let t: TestDb;
let github: ReturnType<typeof vi.fn>;

beforeEach(async () => {
  vi.stubEnv("AUTH_MODE", "enabled");
  vi.stubEnv("AUTH_SECRET", "test-secret-for-auth-tests-32-chars!");
  vi.stubEnv("DATABASE_URL", "postgres://sr:x@192.0.2.1:5432/na");
  vi.stubEnv("INTERNAL_AUTH_SECRET", INTERNAL);
  vi.stubEnv("TOTP_ENCRYPTION_KEY", Buffer.alloc(32, 7).toString("base64"));
  t = await createTestDb();
  app = await buildApp();
  app.db = t.db;
  github = vi.fn(async (url: string) =>
    Response.json(
      url.endsWith("/user/emails")
        ? [{ email: EMAIL, primary: true, verified: true }]
        : { id: 77, login: "dana" },
    ),
  );
  vi.stubGlobal("fetch", github);
});

afterEach(async () => {
  await app?.close();
  app = null;
  await t.close();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const post = (url: string, payload: Record<string, unknown>, headers: Record<string, string>) =>
  app!.inject({ method: "POST", url, payload, headers });

const FROM_WEB = { "x-internal-auth": INTERNAL };
const NOT_FROM_WEB: Array<[string, Record<string, string>]> = [
  ["no proof", {}],
  ["a wrong secret", { "x-internal-auth": "not-the-secret" }],
];

describe("POST /auth/oauth/github", () => {
  const signIn = (headers: Record<string, string>) =>
    post("/auth/oauth/github", { token: "gho_token" }, headers);

  beforeEach(async () => {
    await t.db.insert(users).values({ email: EMAIL, role: "read_only" });
  });

  it("opens a session for a token the web sent", async () => {
    const res = await signIn(FROM_WEB);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ user: { email: EMAIL }, sessionId: expect.any(String) });
    expect((await t.db.select().from(users))[0]!.githubId).toBe("77");
  });

  it.each(NOT_FROM_WEB)("refuses a token with %s", async (_name, headers) => {
    const res = await signIn(headers);
    expect(res.statusCode).toBe(401);
    expect(res.body).not.toContain(EMAIL);
    expect(github).not.toHaveBeenCalled();
    expect((await t.db.select().from(users))[0]!.githubId).toBeNull();
    expect(await t.db.select().from(sessions)).toHaveLength(0);
    expect(await t.db.select().from(auditEvents)).toMatchObject([
      { action: "signin.failed", note: "GitHub sign-in could not be verified" },
    ]);
  });
});

describe("POST /auth/invite/accept with GitHub", () => {
  async function accept(headers: Record<string, string>) {
    const [admin] = await t.db
      .insert(users)
      .values({ ...enrolledTwoFactor(), email: "admin@example.com", role: "admin" })
      .returning();
    const invite = await createInvitation(t.db, {
      email: EMAIL,
      role: "read_only",
      createdBy: admin!.id,
      mode: "onprem",
    });
    if (!invite.ok) throw new Error(`could not invite: ${invite.reason}`);
    return post(
      "/auth/invite/accept",
      { token: invite.created.rawToken, oauthProvider: "github", oauthToken: "gho_token" },
      headers,
    );
  }
  const emails = async () => (await t.db.select().from(users)).map((u) => u.email);

  it("creates the account for a token the web sent", async () => {
    expect((await accept(FROM_WEB)).statusCode).toBe(201);
    expect(await emails()).toContain(EMAIL);
  });

  it.each(NOT_FROM_WEB)("refuses a token with %s", async (_name, headers) => {
    expect((await accept(headers)).statusCode).toBe(401);
    expect(github).not.toHaveBeenCalled();
    expect(await emails()).toEqual(["admin@example.com"]);
  });
});
