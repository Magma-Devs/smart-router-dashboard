import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { HOME_PATH } from "@/lib/home-path";
import { PRODUCT_NAME } from "@/lib/product";
import {
  eventWords, example, failedShare, fmtShare, limitsChange, limitsForm, planInput, stoppedBecause, typedNumber, usagePath,
  type Customer, type HistoryEvent, type Plan,
} from "~/lib/api";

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
      "/apps", "/customers", "/customers/[id]", "/forgot-password", "/invite/[token]", "/login", "/plans", "/reset/[token]", "/setup", "/usage",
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
    expect(usagePath("24h", "", "", "/api/admin/customers/7/usage")).toBe("/api/admin/customers/7/usage?window=24h");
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

const customer: Customer = {
  id: "c", email: "dana@example.com", status: "active",
  plan: { id: "p1", name: "Starter", requestsPerSecond: 25, requestsPerDay: 500_000 },
  limits: { requestsPerSecond: 100, requestsPerDay: 500_000 },
  override: { requestsPerSecond: 100, requestsPerDay: null, note: "trial" },
  suspended: false, suspendedReason: null, credits: { metered: true, available: 10 }, apps: [], events: [],
};

describe("what staff type", () => {
  it("is a whole number or nothing", () => {
    expect(["10", " 10,000 ", "-5", "\u22125", "1_000"].map(typedNumber)).toEqual([10, 10_000, -5, -5, 1000]);
    expect(["", "1.5", "1e3", "ten", "--1", "9".repeat(16)].map(typedNumber)).toEqual([null, null, null, null, null, null]);
  });

  it("sends only the limits that changed, and an empty field gives the plan's back", () => {
    const form = limitsForm(customer);
    expect(limitsChange(customer, form)).toBeNull();
    expect(limitsChange(customer, { ...form, planId: "p2" })).toEqual({ planId: "p2" });
    expect(limitsChange(customer, { ...form, requestsPerSecond: "" })).toEqual({ requestsPerSecond: null });
    expect(limitsChange(customer, { ...form, requestsPerDay: "1,000", note: " " })).toEqual({ requestsPerDay: 1000, note: null });
    for (const bad of ["0", "-1", "abc", "3000000000"]) expect(limitsChange(customer, { ...form, planId: "p2", requestsPerDay: bad })).toBeNull();
  });

  it("makes a plan whole, and changes only what changed", () => {
    const form = { name: "Pro 2", requestsPerSecond: "150", requestsPerDay: "1,000,000", maxApps: "10", signupCredits: "100000", metered: true, isDefault: false };
    const sent = { slug: "pro-2", name: "Pro 2", requestsPerSecond: 150, requestsPerDay: 1_000_000, maxApps: 10, signupCredits: 100_000, metered: true, isDefault: false };
    expect(planInput(form, null)).toEqual(sent);
    const plan: Plan = { ...sent, id: "p", archivedAt: null, customers: 1 };
    expect(planInput(form, plan)).toBeNull();
    expect(planInput({ ...form, name: "Pro" }, plan)).toEqual({ name: "Pro" });
    // Credits off hides the field, whatever was left in it.
    expect(planInput({ ...form, metered: false, signupCredits: "x" }, plan)).toEqual({ metered: false });
    for (const bad of [{ name: " " }, { name: "!!" }, { requestsPerSecond: "0" }, { maxApps: "" }, { signupCredits: "-1" }]) expect(planInput({ ...form, ...bad }, null)).toBeNull();
  });
});

describe("a customer's state and history", () => {
  it("says why the keys do not work, the strongest reason first", () => {
    const c = { status: "active", suspended: false, metered: true, creditsAvailable: 1 };
    expect(stoppedBecause(c)).toBeNull();
    expect(stoppedBecause({ ...c, creditsAvailable: 0 })).toBe("No credits");
    expect(stoppedBecause({ ...c, creditsAvailable: -5, metered: false })).toBeNull();
    expect(stoppedBecause({ ...c, creditsAvailable: 0, suspended: true })).toBe("On hold");
    expect(stoppedBecause({ ...c, status: "removed", suspended: true })).toBe("Account closed");
  });

  it("is written in words", () => {
    const say = (action: string, detail: Record<string, unknown>, appId: string | null = null) =>
      eventWords({ at: "", by: "", action, detail, appId } satisfies HistoryEvent, [{ id: "p2", name: "Pro" }], [{ id: "a", name: "Wallet" }]);
    expect(say("credits.added", { credits: 1000, note: "goodwill" })).toBe("Gave 1,000 credits: goodwill");
    expect(say("credits.added", { credits: -1000, note: "typo" })).toBe("Took back 1,000 credits: typo");
    expect(say("app.blocked", { reason: null }, "a")).toBe("Blocked Wallet");
    expect(say("app.key_replaced", {}, "gone")).toBe("Replaced the key of a deleted app");
    expect(say("customer.changed", { planId: "p2", requestsPerSecond: null, requestsPerDay: 5000 })).toBe("Moved to the plan Pro. Requests a second back to the plan's. 5,000 requests a day");
    expect(say("customer.changed", { suspended: true, suspendedReason: "unpaid" })).toBe("Put on hold: unpaid");
    expect(say("customer.changed", { suspended: false })).toBe("Taken off hold");
    expect(say("customer.changed", { note: null })).toBe("Changed the note");
  });
});
