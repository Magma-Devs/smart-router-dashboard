import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { createTestDb, type TestDb } from "@sr/db/testing";
import { loginAttempts, passwordResets, sessions, users } from "@sr/db";
import { buildApp } from "../app.js";
import { hashPassword } from "../services/password.js";
import { resetEmailClientForTests } from "../services/email.js";
import { TURNSTILE_VERIFY_URL } from "../services/turnstile.js";
import { fakeSesEnv, startFakeSes, type FakeSes } from "./fake-ses.js";

/**
 * The bot check over HTTP: which routes take a token, what a request without
 * a good one costs (nothing), and what happens when Cloudflare cannot be asked.
 *
 * `siteverify` is answered here; every other outbound call goes where it
 * always did. The verdicts themselves are pinned in `turnstile.test.ts`.
 */

const SECRET = "test-secret-for-bot-check-tests-32c!";
const TOTP_KEY = "Ozw3vJk9pQ0sT6xN2mB8fH4dR1yL5aC7eU3gI9oK0jM=";
const INTERNAL = "test-internal-secret-32-characters!";
const DEAD_DB = "postgres://sr:x@192.0.2.1:5432/na";
const PASSWORD = "dana-passphrase-1";
const HOST = "dash.example.com";

let app: FastifyInstance | null = null;
let t: TestDb;
const savedEnv: Record<string, string | undefined> = {};

function setEnv(vars: Record<string, string | undefined>): void {
  for (const [k, v] of Object.entries(vars)) {
    if (!(k in savedEnv)) savedEnv[k] = process.env[k];
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
}

/** What `siteverify` was asked, and what it answers next. */
let asked: Array<Record<string, string>>;
let siteverify: (sent: Record<string, string>) => Response | Promise<Response>;

const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
/** Cloudflare vouching for a token minted on this deployment's page. */
const vouch = (action: string) => () =>
  answer({ success: true, hostname: HOST, action, "error-codes": [] });

async function boot(env: Record<string, string | undefined> = {}): Promise<void> {
  setEnv({
    AUTH_MODE: "enabled",
    AUTH_SECRET: SECRET,
    TOTP_ENCRYPTION_KEY: TOTP_KEY,
    DATABASE_URL: DEAD_DB,
    INTERNAL_AUTH_SECRET: INTERNAL,
    PUBLIC_WEB_ORIGIN: `https://${HOST}`,
    DEPLOYMENT_MODE: "onprem",
    PASSWORD_BREACH_CHECK: "off",
    AWS_REGION: undefined,
    TURNSTILE_SITE_KEY: "0xSITE",
    TURNSTILE_SECRET_KEY: "0xSECRET",
    ...env,
  });
  resetEmailClientForTests();
  app = await buildApp();
  app.db = t.db;
  await t.db.insert(users).values({ email: "dana@example.com", passwordHash: await hashPassword(PASSWORD) });
}

beforeEach(async () => {
  t = await createTestDb();
  asked = [];
  siteverify = () => answer({ success: false, "error-codes": ["invalid-input-response"] });
  const real = globalThis.fetch;
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input) !== TURNSTILE_VERIFY_URL) return real(input, init);
    const sent = Object.fromEntries(init?.body as URLSearchParams);
    asked.push(sent);
    return siteverify(sent);
  });
});

afterEach(async () => {
  vi.unstubAllGlobals();
  await app?.close();
  app = null;
  await t.close();
  resetEmailClientForTests();
  for (const [k, v] of Object.entries(savedEnv)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

const signIn = (payload: Record<string, unknown>, headers: Record<string, string> = {}) =>
  app!.inject({
    method: "POST",
    url: "/auth/sign-in",
    payload: { email: "dana@example.com", password: PASSWORD, ...payload },
    headers,
  });

const bootstrap = async () => (await app!.inject({ method: "GET", url: "/auth/bootstrap" })).json();

describe("with no keys, the check is off", () => {
  it("signs in without a token, asks Cloudflare nothing and hands out no site key", async () => {
    await boot({ TURNSTILE_SITE_KEY: undefined, TURNSTILE_SECRET_KEY: undefined });
    const res = await signIn({});
    expect(res.statusCode).toBe(200);
    expect(res.json().sessionId).toEqual(expect.any(String));
    expect(asked).toHaveLength(0);
    expect((await bootstrap()).turnstileSiteKey).toBeNull();
  });

  it.each([
    [{ TURNSTILE_SECRET_KEY: undefined }],
    [{ TURNSTILE_SITE_KEY: undefined }],
  ])("stays off with one key of the two (%j)", async (env) => {
    await boot(env);
    expect((await signIn({})).statusCode).toBe(200);
    expect(asked).toHaveLength(0);
    expect((await bootstrap()).turnstileSiteKey).toBeNull();
  });
});

describe("with both keys", () => {
  it("hands the site key to the forms, and never the secret", async () => {
    await boot();
    const body = await bootstrap();
    expect(body.turnstileSiteKey).toBe("0xSITE");
    expect(JSON.stringify(body)).not.toContain("0xSECRET");
  });

  describe("POST /auth/sign-in", () => {
    it("refuses a request with no token before anything is spent", async () => {
      await boot();
      const res = await signIn({});
      expect(res.statusCode).toBe(403);
      expect(res.json()).toMatchObject({ statusCode: 403, code: "bot_check_failed" });
      // Nothing was asked of Cloudflare, and no attempt was counted against
      // the address: a program without a token cannot lock an account.
      expect(asked).toHaveLength(0);
      expect(await t.db.select().from(loginAttempts)).toHaveLength(0);
      expect(await t.db.select().from(sessions)).toHaveLength(0);
    });

    it("refuses a token Cloudflare does not vouch for, with the right password too", async () => {
      await boot();
      const res = await signIn({ turnstileToken: "forged" });
      expect(res.statusCode).toBe(403);
      expect(asked).toEqual([expect.objectContaining({ secret: "0xSECRET", response: "forged" })]);
      expect(await t.db.select().from(loginAttempts)).toHaveLength(0);
      expect(await t.db.select().from(sessions)).toHaveLength(0);
    });

    it("signs in with a token Cloudflare vouches for", async () => {
      await boot();
      siteverify = vouch("sign_in");
      const res = await signIn({ turnstileToken: "good" });
      expect(res.statusCode).toBe(200);
      expect(res.json().sessionId).toEqual(expect.any(String));
    });

    it("still answers a wrong password with 401 once the token passed", async () => {
      await boot();
      siteverify = vouch("sign_in");
      const res = await signIn({ password: "not-the-password", turnstileToken: "good" });
      expect(res.statusCode).toBe(401);
      expect(await t.db.select().from(loginAttempts)).toHaveLength(1);
    });

    it("takes a token on a probe as on a sign-in", async () => {
      await boot();
      expect((await signIn({ probe: true })).statusCode).toBe(403);
      siteverify = vouch("sign_in");
      const res = await signIn({ probe: true, turnstileToken: "good" });
      expect(res.json()).toEqual({ twoFactorRequired: false });
    });

    it("does not exempt a call the web tier vouches for", async () => {
      await boot();
      const vouched = { "x-internal-auth": INTERNAL, "x-forwarded-client-ip": "203.0.113.9" };
      expect((await signIn({}, vouched)).statusCode).toBe(403);

      // With a token it passes, and Cloudflare is told the browser's address,
      // not the web pod's.
      siteverify = vouch("sign_in");
      expect((await signIn({ turnstileToken: "good" }, vouched)).statusCode).toBe(200);
      expect(asked.at(-1)).toMatchObject({ response: "good", remoteip: "203.0.113.9" });
    });

    it("refuses a token minted on another deployment's page", async () => {
      await boot();
      siteverify = () =>
        answer({ success: true, hostname: "dash.other.example.com", action: "sign_in" });
      expect((await signIn({ turnstileToken: "theirs" })).statusCode).toBe(403);
    });

    it("refuses a token minted for the forgot-password form", async () => {
      await boot();
      siteverify = vouch("password_forgot");
      expect((await signIn({ turnstileToken: "other-form" })).statusCode).toBe(403);
    });

    it.each([
      ["Cloudflare does not answer", () => Promise.reject(new TypeError("fetch failed"))],
      ["Cloudflare answers 503", () => answer({}, 503)],
      ["Cloudflare rejects the secret", () => answer({ success: false, "error-codes": ["invalid-input-secret"] })],
    ])("lets the request through when %s", async (_name, reply) => {
      await boot();
      siteverify = reply;
      const res = await signIn({ turnstileToken: "any" });
      expect(res.statusCode).toBe(200);
      expect(res.json().sessionId).toEqual(expect.any(String));
    });

    it("still refuses a request with no token while Cloudflare is down", async () => {
      await boot();
      siteverify = () => Promise.reject(new TypeError("fetch failed"));
      expect((await signIn({})).statusCode).toBe(403);
    });

    it("answers 400 to a token longer than any Cloudflare mints", async () => {
      await boot();
      expect((await signIn({ turnstileToken: "x".repeat(2049) })).statusCode).toBe(400);
      expect(asked).toHaveLength(0);
    });
  });

  describe("POST /auth/password/forgot", () => {
    let ses: FakeSes;
    beforeEach(async () => {
      ses = await startFakeSes();
    });
    afterEach(async () => {
      await ses.close();
    });

    const forgot = (payload: Record<string, unknown>) =>
      app!.inject({
        method: "POST",
        url: "/auth/password/forgot",
        payload: { email: "dana@example.com", ...payload },
      });

    /** The reset is issued after the 202, so a read straight after is early. */
    async function resetsIssued(want: number): Promise<number> {
      for (let i = 0; i < 100; i++) {
        const n = (await t.db.select().from(passwordResets)).length;
        if (n >= want) return n;
        await new Promise((r) => setTimeout(r, 20));
      }
      return (await t.db.select().from(passwordResets)).length;
    }

    it("sends nothing for a request with no token", async () => {
      await boot({ DEPLOYMENT_MODE: "managed", ...fakeSesEnv(ses) });
      const res = await forgot({});
      expect(res.statusCode).toBe(403);
      expect(res.json()).toMatchObject({ code: "bot_check_failed" });
      // Long enough for the work that follows a 202 to have shown itself.
      await new Promise((r) => setTimeout(r, 200));
      expect(await t.db.select().from(passwordResets)).toHaveLength(0);
      expect(ses.sent).toHaveLength(0);
    });

    it("refuses a token minted for the sign-in form", async () => {
      await boot({ DEPLOYMENT_MODE: "managed", ...fakeSesEnv(ses) });
      siteverify = vouch("sign_in");
      expect((await forgot({ turnstileToken: "other-form" })).statusCode).toBe(403);
    });

    it("issues the link with a token Cloudflare vouches for", async () => {
      await boot({ DEPLOYMENT_MODE: "managed", ...fakeSesEnv(ses) });
      siteverify = vouch("password_forgot");
      expect((await forgot({ turnstileToken: "good" })).statusCode).toBe(202);
      expect(await resetsIssued(1)).toBe(1);
      // The mail goes out after the row; wait for it, so nothing is mid-send
      // when the fake server closes.
      for (let i = 0; i < 100 && ses.sent.length === 0; i++) {
        await new Promise((r) => setTimeout(r, 20));
      }
      expect(ses.sent).toHaveLength(1);
    });

    it("answers 404 where no mail can be sent, token or not, without asking Cloudflare", async () => {
      await boot();
      expect((await forgot({})).statusCode).toBe(404);
      expect(asked).toHaveLength(0);
    });
  });

  describe("the routes that take no token", () => {
    it.each([
      ["/auth/invite/preview", { token: "no-such-invitation" }],
      ["/auth/invite/accept", { token: "no-such-invitation", password: "a-long-new-passphrase" }],
      ["/auth/password/reset/preview", { token: "no-such-reset" }],
      ["/auth/password/reset", { token: "no-such-reset", password: "a-long-new-passphrase" }],
      ["/auth/2fa/verify", { challenge: "no-such-challenge", code: "000000" }],
    ])("%s is not answered by the bot check", async (url, payload) => {
      await boot();
      const res = await app!.inject({ method: "POST", url, payload });
      expect(res.statusCode).not.toBe(403);
      expect(res.json().code).not.toBe("bot_check_failed");
      expect(asked).toHaveLength(0);
    });
  });
});
