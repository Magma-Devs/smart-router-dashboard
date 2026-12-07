import { describe, expect, it, vi } from "vitest";

/**
 * Which paths the edge proxy runs on. A path the matcher leaves out reaches
 * Next with no sign-in check, so the list of exclusions is the list of what a
 * signed-out caller may fetch: static assets, Auth.js's own endpoints and the
 * share preview image a link bot asks for.
 */

// next-auth's runtime needs Next's server modules, which vitest cannot load.
vi.mock("next-auth", () => ({
  default: () => ({ auth: () => undefined }),
  CredentialsSignin: class extends Error {},
}));
vi.mock("next-auth/providers/google", () => ({ default: (o: object) => ({ id: "google", ...o }) }));
vi.mock("next-auth/providers/github", () => ({ default: (o: object) => ({ id: "github", ...o }) }));
vi.mock("next-auth/providers/credentials", () => ({ default: (o: object) => ({ id: "credentials", ...o }) }));

/** Next anchors a matcher to the whole pathname; the query string is not part of it. */
async function proxyRunsOn(path: string): Promise<boolean> {
  const { config } = await import("../proxy");
  return config.matcher.some((source) => new RegExp(`^${source}$`).test(path));
}

describe("the proxy matcher", () => {
  it("leaves the share preview image to a caller who is not signed in", async () => {
    expect(await proxyRunsOn("/opengraph-image.png")).toBe(false);
  });

  it.each([
    "/opengraph-image",
    "/opengraph-image.png/metrics",
    "/opengraph-image.pngx",
    "/opengraph-image-anything",
    "/opengraph-images/metrics",
    "/metrics/opengraph-image.png",
  ])("still runs on %s", async (path) => {
    expect(await proxyRunsOn(path)).toBe(true);
  });

  it("runs on the pages and skips the static assets and Auth.js", async () => {
    for (const path of ["/", "/metrics", "/team", "/login", "/api/config"]) {
      expect(await proxyRunsOn(path)).toBe(true);
    }
    for (const path of ["/_next/static/chunks/a.js", "/_next/image", "/favicon.ico", "/api/auth/session"]) {
      expect(await proxyRunsOn(path)).toBe(false);
    }
  });
});
