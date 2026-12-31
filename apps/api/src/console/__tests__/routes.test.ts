import { describe, expect, it } from "vitest";
import { addPlan, addUsage, as, consoleFixture, person } from "./fixture.js";

/**
 * What the console serves, and to whom. The list is written out, so a route
 * that reaches the console by way of a plugin the dashboard shares fails here
 * until somebody has said whose it is.
 */
const PUBLIC = [
  "GET /health", "GET /health/ready", "GET /version", "GET /auth/bootstrap",
  "POST /auth/invite/preview", "POST /auth/password/reset/preview",
  "POST /auth/2fa/verify", "POST /auth/invite/accept", "POST /auth/oauth/:provider", "POST /auth/password/forgot",
  "POST /auth/password/reset", "POST /auth/setup", "POST /auth/sign-in", "POST /auth/sign-out",
];
const OWN_ACCOUNT = [
  "GET /api/account/me", "GET /api/account/sessions", "DELETE /api/account/sessions", "DELETE /api/account/sessions/:id",
  "POST /api/account/2fa/begin", "POST /api/account/2fa/confirm", "POST /api/account/password",
];
const CUSTOMER = [
  "GET /api/console/me", "GET /api/console/apps", "POST /api/console/apps", "PATCH /api/console/apps/:id", "DELETE /api/console/apps/:id",
  "GET /api/console/apps/:id/key", "GET /api/console/endpoints", "POST /api/console/apps/:id/key/replace", "GET /api/console/usage",
];
const STAFF = [
  "GET /api/admin/plans", "POST /api/admin/plans", "PATCH /api/admin/plans/:id",
  "GET /api/admin/customers", "GET /api/admin/customers/:id", "PATCH /api/admin/customers/:id",
  "POST /api/admin/customers/:id/credits", "GET /api/admin/customers/:id/usage", "PATCH /api/admin/apps/:id",
  "GET /api/team/invites", "POST /api/team/invites", "POST /api/team/invites/:id/resend", "DELETE /api/team/invites/:id",
  "POST /api/team/members/:id/reset-link", "POST /api/team/members/:id/2fa/reset",
  "GET /api/team/members", "GET /api/team/members.csv", "PATCH /api/team/members/:id", "DELETE /api/team/members/:id",
];

/** `printRoutes` as `METHOD /path` lines. */
function served(app: { printRoutes: (o: object) => string }): string[] {
  const out: string[] = [];
  const path: string[] = [];
  for (const line of app.printRoutes({ commonPrefix: false }).split("\n")) {
    const m = /^([│ ]*)[├└]── (\S*)(?: \(([^)]+)\))?/.exec(line);
    if (!m) continue;
    const depth = m[1]!.length / 4;
    path.length = depth;
    path[depth] = m[2]!;
    for (const method of m[3]?.split(", ") ?? []) if (method !== "HEAD" && method !== "OPTIONS") out.push(`${method} ${path.join("")}`);
  }
  return out.sort();
}

const f = consoleFixture();

describe("the console's routes", () => {
  it("are these and no other", () => {
    expect(served(f.app)).toEqual([...PUBLIC, ...OWN_ACCOUNT, ...CUSTOMER, ...STAFF].sort());
  });

  it("are ready when the database answers, with no metrics store to ask", async () => {
    const ready = await f.app.inject({ url: "/health/ready" });
    expect([ready.statusCode, ready.json()]).toEqual([200, { status: "ready", components: { database: "ok" } }]);
    f.app.db = null;
    expect((await f.app.inject({ url: "/health/ready" })).statusCode).toBe(503);
  });

  it("answer 401 without a session", async () => {
    for (const route of [...OWN_ACCOUNT, ...CUSTOMER, ...STAFF]) {
      const [method, url] = route.split(" ") as ["GET", string];
      const res = await f.app.inject({ method, url: url.replace(/:\w+/g, crypto.randomUUID()) });
      expect(res.statusCode, route).toBe(401);
    }
  });

  it("refuse a customer everywhere staff go", async () => {
    await addPlan(f.db);
    const call = await as(f, await person(f.db, "a@example.com"));
    for (const route of STAFF) {
      const [method, url] = route.split(" ") as ["GET", string];
      const res = await call(method, url.replace(/:\w+/g, crypto.randomUUID()));
      // A body that is not there is refused before the gate reads who asks.
      expect([400, 403], route).toContain(res.statusCode);
      expect(res.body, route).not.toContain("@example.com");
    }
    for (const url of ["/api/team/members", "/api/team/members.csv", "/api/team/invites", "/api/admin/customers", "/api/admin/plans"]) {
      expect((await call("GET", url)).statusCode, url).toBe(403);
    }
  });

  it("refuse staff and the roles in between on a customer's pages", async () => {
    await addPlan(f.db);
    for (const role of ["admin", "approver", "requester"] as const) {
      const call = await as(f, await person(f.db, `${role}@example.com`, role));
      expect((await call("GET", "/api/console/me")).statusCode, role).toBe(403);
      if (role !== "admin") expect((await call("GET", "/api/admin/customers")).statusCode, role).toBe(403);
    }
  });
});

describe("a customer", () => {
  it("is made on the first visit, with the default plan, its credits and one app", async () => {
    await addPlan(f.db);
    const call = await as(f, await person(f.db, "new@example.com"));
    // Two pages of the console ask at once.
    const [me, list] = await Promise.all([call("GET", "/api/console/me"), call("GET", "/api/console/apps")]);
    expect(me.json()).toEqual({
      email: "new@example.com",
      plan: { name: "Free", requestsPerSecond: 10, requestsPerDay: 1000 },
      credits: { metered: true, available: 500 },
      suspended: false,
      apps: { count: 1, max: 3 },
    });
    expect(list.json().apps.map((a: { name: string }) => a.name)).toEqual(["My first app"]);
    expect((await call("GET", "/api/console/me")).json().credits.available).toBe(500);
  });

  it("needs no second factor, and staff without one are held", async () => {
    await addPlan(f.db);
    const customer = await as(f, await person(f.db, "c@example.com"));
    expect((await customer("GET", "/api/account/me")).json().twoFactor.enrolmentRequired).toBe(false);
    const staff = await person(f.db, "s@example.com", "admin");
    const { users } = await import("@sr/db");
    await f.db.update(users).set({ totpSecret: null, totpEnrolledAt: null });
    const held = await (await as(f, staff))("GET", "/api/admin/customers");
    expect([held.statusCode, held.json().code]).toEqual([403, "TWO_FACTOR_REQUIRED"]);
  });

  it("is told when no plan is the default", async () => {
    await addPlan(f.db, { isDefault: false });
    const res = await (await as(f, await person(f.db, "c@example.com")))("GET", "/api/console/me");
    expect([res.statusCode, res.json().code]).toEqual([503, "NO_DEFAULT_PLAN"]);
  });

  it("makes, renames, re-keys and deletes apps, up to the plan's number", async () => {
    await addPlan(f.db);
    const call = await as(f, await person(f.db, "c@example.com"));
    const made = await call("POST", "/api/console/apps", { name: "  Wallet  " });
    expect([made.statusCode, made.json().app.name]).toEqual([201, "Wallet"]);
    expect(made.body).not.toContain("sr_");
    const url = `/api/console/apps/${made.json().app.id}`;

    expect((await call("POST", "/api/console/apps", { name: "wallet" })).json().code).toBe("NAME_TAKEN");
    expect((await call("PATCH", url, { name: "my FIRST app" })).json().code).toBe("NAME_TAKEN");
    expect((await call("PATCH", url, { name: "WALLET" })).json().app.name).toBe("WALLET");
    expect((await call("POST", "/api/console/apps", { name: " " })).statusCode).toBe(400);
    expect((await call("POST", "/api/console/apps", { name: "x", userId: "y" })).json().app).not.toHaveProperty("userId");
    expect((await call("POST", "/api/console/apps", { name: "fourth" })).json().code).toBe("APP_LIMIT");

    const first = await call("GET", `${url}/key`);
    expect(first.headers["cache-control"]).toBe("no-store");
    expect(first.json().key).toMatch(/^sr_[0-9A-Za-z]{38}$/);
    expect((await call("GET", `${url}/key`)).json().key).toBe(first.json().key);
    const second = (await call("POST", `${url}/key/replace`)).json().key;
    expect(second).not.toBe(first.json().key);
    expect((await call("GET", `${url}/key`)).json().key).toBe(second);

    expect((await call("DELETE", url)).statusCode).toBe(204);
    expect((await call("GET", `${url}/key`)).statusCode).toBe(404);
    // The name and the place are free again.
    expect((await call("POST", "/api/console/apps", { name: "Wallet" })).statusCode).toBe(201);
  });

  it("never reaches another customer's app or usage", async () => {
    await addPlan(f.db);
    const mine = await as(f, await person(f.db, "a@example.com"));
    const theirs = await as(f, await person(f.db, "b@example.com"));
    await mine("GET", "/api/console/me");
    const id = (await theirs("GET", "/api/console/apps")).json().apps[0].id;
    await addUsage(f.db, id, 1, 77);
    const url = `/api/console/apps/${id}`;
    for (const res of [
      await mine("GET", `${url}/key`), await mine("POST", `${url}/key/replace`), await mine("PATCH", url, { name: "x" }),
      await mine("DELETE", url), await mine("GET", `/api/console/usage?app=${id}`),
    ]) {
      expect([res.statusCode, res.json().code]).toEqual([404, "NOT_FOUND"]);
    }
    const usage = (await mine("GET", "/api/console/usage?window=7d")).json();
    expect([usage.totals.calls, usage.byApp, usage.byChain, usage.byMethod]).toEqual([0, [], [], []]);
    expect((await theirs("GET", "/api/console/usage")).json().totals.calls).toBe(77);
  });
});

describe("staff", () => {
  it("move a customer to another plan, give it limits of its own and credits, and see its usage", async () => {
    const free = await addPlan(f.db);
    const user = await person(f.db, "c@example.com");
    const customer = await as(f, user);
    await customer("GET", "/api/console/me");
    const staff = await as(f, await person(f.db, "s@example.com", "admin"));

    const pro = (await staff("POST", "/api/admin/plans", { slug: "pro", name: "Pro", requestsPerSecond: 150, requestsPerDay: 5_000_000, metered: true, signupCredits: 0 })).json().plan;
    const url = `/api/admin/customers/${user.id}`;
    expect((await staff("PATCH", url, { planId: pro.id, requestsPerSecond: 200, note: "launch week" })).statusCode).toBe(204);
    expect((await customer("GET", "/api/console/me")).json().plan).toEqual({ name: "Pro", requestsPerSecond: 200, requestsPerDay: 5_000_000 });
    await staff("PATCH", url, { requestsPerSecond: null });
    expect((await customer("GET", "/api/console/me")).json().plan.requestsPerSecond).toBe(150);

    expect((await staff("POST", `${url}/credits`, { credits: 1000, note: "goodwill" })).json().credits.available).toBe(1500);
    expect((await staff("POST", `${url}/credits`, { credits: -200, note: "typo" })).json().credits.available).toBe(1300);
    expect((await staff("POST", `${url}/credits`, { credits: 0, note: "none" })).statusCode).toBe(400);

    const app = (await customer("GET", "/api/console/apps")).json().apps[0];
    await addUsage(f.db, app.id, 0, 12);
    expect((await staff("GET", `${url}/usage`)).json().totals.calls).toBe(12);
    const list = (await staff("GET", "/api/admin/customers")).json().customers;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ email: "c@example.com", plan: "Pro", creditsAvailable: 1288, calls30d: 12, apps: 1 });

    const one = await staff("GET", url);
    expect(one.json().events.map((e: { action: string }) => e.action)).toEqual(["credits.added", "credits.added", "customer.changed", "customer.changed"]);
    const key = (await customer("GET", `/api/console/apps/${app.id}/key`)).json().key;
    expect(one.body + JSON.stringify(list)).not.toContain(key.slice(3, 20));

    // One default at a time, and a plan's id is its own.
    await staff("PATCH", `/api/admin/plans/${pro.id}`, { isDefault: true });
    const plans = (await staff("GET", "/api/admin/plans")).json().plans;
    expect(plans.map((p: { slug: string; isDefault: boolean; customers: number }) => [p.slug, p.isDefault, p.customers])).toEqual([["free", false, 0], ["pro", true, 1]]);
    expect((await staff("PATCH", `/api/admin/plans/${pro.id}`, { slug: "free" })).json().code).toBe("PLAN_EXISTS");
    expect(free.slug).toBe("free");
    expect((await staff("PATCH", `/api/admin/customers/${crypto.randomUUID()}`, { suspended: true })).statusCode).toBe(404);
  });
});
