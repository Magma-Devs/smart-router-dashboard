import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { HOME_PATH } from "@/lib/home-path";
import { PRODUCT_NAME } from "@/lib/product";
import { example, failedShare, fmtShare, usagePath } from "~/lib/api";

const APP = fileURLToPath(new URL("../app/", import.meta.url));
const WEB = fileURLToPath(new URL("../../../web/src/", import.meta.url));

/** Every page and route handler of a Next app, as its address. */
function routes(dir: string, root = dir): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return routes(path, root);
    if (name !== "page.tsx" && name !== "route.ts") return [];
    return `/${relative(root, dir)}`.replace(/\/\([^)]*\)/g, "").replace(/\/$/, "") || "/";
  });
}

describe("the console's pages", () => {
  // Written out: a page of the dashboard shows one company's whole router, and
  // none of them belongs here.
  it("are these and no other", () => {
    expect(routes(APP).sort()).toEqual([
      "/", "/account", "/account/two-factor", "/api/auth/[...nextauth]", "/api/config", "/api/invite/handoff",
      "/apps", "/forgot-password", "/invite/[token]", "/login", "/reset/[token]", "/setup", "/usage",
    ]);
  });

  it("open on usage, under the console's own name", () => {
    expect(HOME_PATH).toBe("/usage");
    expect(PRODUCT_NAME).toBe("Smart Router Console");
  });

  it("are all there where a shared screen sends somebody", () => {
    const screens = [
      ...["login", "forgot-password", "setup", "invite/[token]", "reset/[token]", "account/two-factor"].map((p) => join(WEB, "app", p, "page.tsx")),
      ...readdirSync(join(WEB, "components/auth")).filter((f) => f.endsWith(".tsx")).map((f) => join(WEB, "components/auth", f)),
      ...readdirSync(join(WEB, "components/account")).filter((f) => f.endsWith(".tsx")).map((f) => join(WEB, "components/account", f)),
      join(WEB, "auth.config.ts"),
    ];
    const targets = screens.flatMap((file) =>
      [...readFileSync(file, "utf8").matchAll(/(?:href=|redirect\(|location\.href = |redirectTo: |signIn: |push\()["'`](\/[a-z-]*(?:\/[a-z-]+)*)/g)].map((m) => m[1]!),
    );
    expect(targets).toEqual(expect.arrayContaining(["/login", "/forgot-password", "/setup"]));
    for (const path of new Set(targets)) {
      const own = existsSync(join(APP, path, "page.tsx")) || existsSync(join(APP, "(app)", path, "page.tsx")) || existsSync(join(APP, path, "[token]", "page.tsx"));
      expect(own, path).toBe(true);
    }
  });
});

describe("the numbers", () => {
  it("never round a failure away, nor invent one", () => {
    expect(failedShare({ calls: 0, failedCalls: 0 })).toBeNull();
    expect([null, 0, 0.000001, 0.0123, 0.5, 1].map(fmtShare)).toEqual(["—", "0%", "<0.01%", "1.23%", "50%", "100%"]);
    expect(fmtShare(0.99999)).toBe(">99.9%");
  });

  it("are asked for by the filters picked, and by none that is not", () => {
    expect(usagePath("7d", "", "")).toBe("/api/console/usage?window=7d");
    expect(usagePath("24h", "a b", "ETH1")).toBe("/api/console/usage?window=24h&app=a+b&chain=ETH1");
  });
});

describe("the first request", () => {
  it("carries a place for the key and never one", () => {
    const code = example({ chain: "ETH1", interface: "jsonrpc", url: "https://eth.example.com" })!;
    expect(code).toContain("curl https://eth.example.com ");
    expect(code).toContain("Authorization: Bearer YOUR_KEY");
    expect(example(undefined)).toBeNull();
  });
});
