import { describe, expect, it, vi } from "vitest";

/**
 * The edge gate in `authorized()`: which paths a signed-out browser may open.
 *
 * Everything not listed ends in `return signedIn`, which Auth.js turns into a
 * redirect to /login. A public auth page missing from the list is therefore
 * unreachable by exactly the people it exists for — which is how the "Forgot
 * your password?" link came to lead back to the sign-in page.
 */

// next-auth's runtime needs Next's server modules, which vitest cannot load.
vi.mock("next-auth", () => ({ CredentialsSignin: class extends Error {} }));
vi.mock("next-auth/providers/google", () => ({ default: (o: object) => ({ id: "google", ...o }) }));
vi.mock("next-auth/providers/github", () => ({ default: (o: object) => ({ id: "github", ...o }) }));
vi.mock("next-auth/providers/credentials", () => ({ default: (o: object) => ({ id: "credentials", ...o }) }));

type Authorized = (params: {
  auth: { user?: object } | null;
  request: { nextUrl: URL; cookies: Map<string, string> };
}) => boolean | Response;

async function gate(path: string, signedIn: boolean, cookies: string[] = []): Promise<boolean | Response> {
  const { authConfig } = await import("../auth.config");
  const authorized = authConfig.callbacks.authorized as unknown as Authorized;
  return authorized({
    auth: signedIn ? { user: { id: "user-1" } } : null,
    request: {
      nextUrl: new URL(`http://dash.example.com${path}`),
      cookies: new Map(cookies.map((name) => [name, "value"])),
    },
  });
}

describe("authorized()", () => {
  it.each(["/forgot-password", "/reset/some-token", "/invite/some-token", "/setup", "/login"])(
    "lets a signed-out browser open %s",
    async (path) => {
      expect(await gate(path, false)).toBe(true);
    },
  );

  it("lets a signed-in browser ask for a reset link too", async () => {
    expect(await gate("/forgot-password", true)).toBe(true);
  });

  it("lets a link bot fetch the share preview image, and only that", async () => {
    expect(await gate("/opengraph-image.png", false)).toBe(true);
    expect(await gate("/opengraph-image", false)).toBe(false);
  });

  // A Google or GitHub sign-in waiting for its code, in a browser whose old
  // cookie outlived the api's session.
  it("opens the code step to a browser that still has a session cookie", async () => {
    expect(await gate("/login?step=code", true, ["sr_2fa"])).toBe(true);
  });

  it.each([
    ["/login", ["sr_2fa"]],
    ["/login?step=code", []],
  ])("sends a signed-in browser from %s to the dashboard with cookies %j", async (path, cookies) => {
    const answer = await gate(path, true, cookies);
    expect(answer).toBeInstanceOf(Response);
    expect((answer as Response).headers.get("location")).toBe("http://dash.example.com/metrics");
  });

  it("still gates the dashboard", async () => {
    expect(await gate("/metrics", false)).toBe(false);
    expect(await gate("/team", false)).toBe(false);
  });
});
