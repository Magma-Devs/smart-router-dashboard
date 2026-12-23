// @vitest-environment node
import { SignJWT, decodeJwt } from "jose";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// next-auth's runtime needs Next's server modules, which vitest cannot load.
vi.mock("next-auth", () => ({ CredentialsSignin: class extends Error {} }));
vi.mock("next-auth/providers/google", () => ({ default: (o: object) => ({ id: "google", ...o }) }));
vi.mock("next-auth/providers/github", () => ({ default: (o: object) => ({ id: "github", ...o }) }));
vi.mock("next-auth/providers/credentials", () => ({ default: (o: object) => ({ id: "credentials", ...o }) }));

const { authConfig } = await import("@/auth.config");

/**
 * The cookie and the api's session end together, 30 days after the sign-in.
 *
 * Auth.js re-encodes the cookie on every session read. An expiry counted from
 * that moment outlives the api's session, and the edge gate then treats a
 * browser the api refuses as signed in.
 */

const SECRET = "test-secret-long-enough-for-hs256-signing";
const DAY = 24 * 60 * 60;
const now = () => Math.floor(Date.now() / 1000);
const claims = { id: "user-1", email: "a@example.com", role: "admin", sid: "session-1" };

const encode = (token: object) => authConfig.jwt.encode({ token } as never);
const decode = (token: string) => authConfig.jwt.decode({ token } as never);

/** A cookie signed in `daysAgo` and re-signed just now for 30 more days. */
function renewedCookie(daysAgo: number): Promise<string> {
  return new SignJWT({ sub: "user-1", email: "a@example.com", role: "admin", sid: "session-1" })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setIssuer("smart-router-dashboard-web")
    .setAudience("smart-router-dashboard-api")
    .setIssuedAt(now() - daysAgo * DAY)
    .setExpirationTime("30d")
    .sign(new TextEncoder().encode(SECRET));
}

beforeAll(() => vi.stubEnv("AUTH_SECRET", SECRET));
afterAll(() => vi.unstubAllEnvs());

describe("session lifetime", () => {
  it("does not move the cookie's end when the cookie is refreshed", async () => {
    const signedInAt = now() - 10 * DAY;
    const first = await encode({ ...claims, iat: signedInAt });
    const again = await encode((await decode(first)) as object);
    expect(decodeJwt(first).exp).toBe(signedInAt + 30 * DAY);
    expect(decodeJwt(again).exp).toBe(signedInAt + 30 * DAY);
  });

  it("ends the api's Bearer at the same moment", async () => {
    const signedInAt = now() - 10 * DAY;
    const session = (await authConfig.callbacks.session({
      session: { user: {} },
      token: { ...claims, iat: signedInAt },
    } as never)) as unknown as { accessToken: string };
    expect(decodeJwt(session.accessToken).exp).toBe(signedInAt + 30 * DAY);
  });

  it("refuses a cookie older than 30 days whatever its own expiry says", async () => {
    expect(await decode(await renewedCookie(30))).toBeNull();
    expect(await decode(await renewedCookie(29))).toMatchObject({ sid: "session-1" });
  });
});
