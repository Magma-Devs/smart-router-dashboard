import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The api takes a GitHub sign-in only from this web tier, so the callback
 * proves who it is on every call, with a request in scope or without one.
 */

vi.mock("next-auth", () => ({ CredentialsSignin: class extends Error {} }));
vi.mock("next-auth/providers/google", () => ({ default: vi.fn() }));
vi.mock("next-auth/providers/github", () => ({ default: vi.fn() }));
vi.mock("next-auth/providers/credentials", () => ({ default: vi.fn() }));

const ambient = vi.hoisted(() => ({ headers: null as Headers | null }));
vi.mock("next/headers", () => ({
  headers: async () => {
    if (!ambient.headers) throw new Error("called outside a request scope");
    return ambient.headers;
  },
  cookies: async () => ({ get: () => undefined, set: () => undefined, delete: () => undefined }),
}));

const api = vi.fn(async (_url: string, _init: RequestInit) =>
  Response.json({ user: { id: "u1", email: "dana@example.com", role: "read_only" }, sessionId: "s1" }),
);

beforeEach(() => {
  vi.stubEnv("AUTH_SECRET", "test-secret-for-auth-tests-32-chars!");
  vi.stubEnv("INTERNAL_AUTH_SECRET", "shared-with-the-api");
  vi.stubGlobal("fetch", api);
  api.mockClear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

async function signIn(): Promise<{ allowed: unknown; url: string; sent: Record<string, string> }> {
  const { authConfig } = await import("@/auth.config");
  const allowed = await authConfig.callbacks!.signIn!({
    user: {},
    account: { provider: "github", access_token: "gho_token", type: "oauth", providerAccountId: "77" },
  } as never);
  const [url, init] = api.mock.calls[0]!;
  return { allowed, url, sent: init.headers as Record<string, string> };
}

describe("a GitHub sign-in", () => {
  it("proves itself to the api and forwards the browser", async () => {
    ambient.headers = new Headers({ "user-agent": "Firefox", "x-forwarded-for": "203.0.113.9" });
    const { allowed, url, sent } = await signIn();
    expect(allowed).toBe(true);
    expect(url).toMatch(/\/auth\/oauth\/github$/);
    expect(sent).toMatchObject({
      "X-Internal-Auth": "shared-with-the-api",
      "X-Forwarded-Client-Ip": "203.0.113.9",
      "X-Forwarded-Client-Ua": "Firefox",
    });
  });

  it("proves itself with no request in scope, forwarding nothing", async () => {
    ambient.headers = null;
    const { allowed, sent } = await signIn();
    expect(allowed).toBe(true);
    expect(sent["X-Internal-Auth"]).toBe("shared-with-the-api");
    expect(Object.keys(sent).filter((k) => k.startsWith("X-Forwarded"))).toEqual([]);
  });
});
