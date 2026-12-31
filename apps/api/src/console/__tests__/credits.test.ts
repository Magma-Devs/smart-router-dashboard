import { describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { creditLedger, customers } from "@sr/db/console";
import { addCredits, chargeFinishedHours, creditState } from "../credits.js";
import { changeCustomer, ensureCustomer } from "../customers.js";
import { listApps } from "../apps.js";
import { buildKeyList } from "../snapshot.js";
import { hashApiKey } from "../keys.js";
import { readKey } from "../apps.js";
import { addPlan, addUsage, as, consoleFixture, GATE_TOKEN, person, settings } from "./fixture.js";

const f = consoleFixture();
const actor = { id: crypto.randomUUID(), email: "staff@example.com" };

/** A customer whose account is `days` old, with its first app's id. */
async function customer(email: string, days = 30) {
  const user = await person(f.db, email);
  await ensureCustomer(f.db, settings().sealingKeys, user);
  await f.db.update(customers).set({ meteredSince: sql`metered_since - make_interval(days => ${days})` }).where(sql`user_id = ${user.id}`);
  const [app] = await listApps(f.db, user.id);
  return { user, id: user.id, app: app! };
}
const usageRows = async () => (await f.db.select().from(creditLedger)).filter((r) => r.kind === "usage").map((r) => r.credits);
const stateOf = async (id: string) =>
  Object.values((JSON.parse((await buildKeyList(f.db)).body) as { keys: Record<string, { customer: string; state: string }> }).keys)
    .filter((e) => e.customer === id)
    .map((e) => e.state);

describe("credits", () => {
  it("follow the usage table at once, and the ledger takes a finished hour once", async () => {
    await addPlan(f.db);
    const c = await customer("c@example.com");
    await addUsage(f.db, c.app.id, 0, 10);
    await addUsage(f.db, c.app.id, 3, 20);
    await addUsage(f.db, c.app.id, 4, 30);
    await addUsage(f.db, c.app.id, 4, 5, { chain: "SOLANA" });
    expect(await creditState(f.db, c.id)).toEqual({ metered: true, balance: 500, pending: 65, available: 435 });

    // The running hour and the three before it are still being counted.
    expect(await chargeFinishedHours(f.db)).toBe(1);
    expect(await usageRows()).toEqual([-35]);
    expect(await creditState(f.db, c.id)).toEqual({ metered: true, balance: 465, pending: 30, available: 435 });

    // The same hour read again, by us and by the rollup, costs nothing more.
    await addUsage(f.db, c.app.id, 4, 30);
    expect(await chargeFinishedHours(f.db)).toBe(0);
    expect((await creditState(f.db, c.id)).available).toBe(435);
  });

  it("charge the difference when a finished hour grows, and give nothing back when it shrinks", async () => {
    await addPlan(f.db);
    const c = await customer("c@example.com");
    await addUsage(f.db, c.app.id, 6, 30);
    await chargeFinishedHours(f.db);
    await addUsage(f.db, c.app.id, 6, 42);
    expect((await creditState(f.db, c.id)).available).toBe(458);
    await chargeFinishedHours(f.db);
    expect(await usageRows()).toEqual([-30, -12]);
    await addUsage(f.db, c.app.id, 6, 1);
    expect(await chargeFinishedHours(f.db)).toBe(0);
    expect(await creditState(f.db, c.id)).toMatchObject({ balance: 458, pending: 0 });
  });

  it("keep the balance equal to the ledger, for every customer", async () => {
    await addPlan(f.db);
    const a = await customer("a@example.com");
    const b = await customer("b@example.com");
    for (let h = 0; h < 9; h++) {
      await addUsage(f.db, a.app.id, h, 7);
      await addUsage(f.db, b.app.id, h, 11);
      await chargeFinishedHours(f.db);
    }
    await addCredits(f.db, { userId: a.id, kind: "top_up", credits: 100, sourceRef: "payment-1" });
    expect(await addCredits(f.db, { userId: a.id, kind: "top_up", credits: 100, sourceRef: "payment-1" })).toBe(false);
    const drift = await f.db.execute(sql`
      select c.user_id from customers c join credit_ledger l on l.user_id = c.user_id
       group by c.user_id having c.credit_balance <> sum(l.credits)`);
    expect((drift as unknown as { rows: unknown[] }).rows).toEqual([]);
    expect((await creditState(f.db, a.id)).available).toBe(600 - 63);
    expect((await creditState(f.db, b.id)).available).toBe(500 - 99);
  });

  it("never change a ledger row", async () => {
    await addPlan(f.db);
    await customer("c@example.com");
    await expect(f.db.execute(sql`update credit_ledger set credits = 1`)).rejects.toThrow();
    await expect(f.db.execute(sql`delete from credit_ledger`)).rejects.toThrow();
  });

  it("are not charged for the time before a customer became metered", async () => {
    const free = await addPlan(f.db, { metered: false });
    const paid = await addPlan(f.db, { slug: "paid", name: "Paid", isDefault: false, signupCredits: 0 });
    const c = await customer("c@example.com");
    expect((await creditState(f.db, c.id)).metered).toBe(false);
    await addUsage(f.db, c.app.id, 5, 1000);
    expect(await chargeFinishedHours(f.db)).toBe(0);
    await changeCustomer(f.db, actor, c.id, { planId: paid.id });
    expect(await creditState(f.db, c.id)).toEqual({ metered: true, balance: 500, pending: 0, available: 500 });
    await changeCustomer(f.db, actor, c.id, { planId: free.id });
    expect((await creditState(f.db, c.id)).metered).toBe(false);
  });
});

describe("the key list", () => {
  const read = (headers: Record<string, string> = { authorization: `Bearer ${GATE_TOKEN}` }) =>
    f.internal.inject({ url: "/key-gate/snapshot", headers });

  it("turns off all of a customer's keys when the credits are used, and on again with more", async () => {
    await addPlan(f.db);
    const c = await customer("c@example.com");
    const other = await customer("d@example.com");
    const call = await as(f, c.user);
    await call("POST", "/api/console/apps", { name: "second" });
    await addUsage(f.db, c.app.id, 0, 499);
    expect(await stateOf(c.id)).toEqual(["", ""]);
    await addUsage(f.db, c.app.id, 0, 500);
    expect(await stateOf(c.id)).toEqual(["out_of_credits", "out_of_credits"]);
    expect(await stateOf(other.id)).toEqual([""]);
    await addCredits(f.db, { userId: c.id, kind: "grant", credits: 1 });
    expect(await stateOf(c.id)).toEqual(["", ""]);
  });

  it("is what the key gate reads: a digest, whose it is, one set of limits a customer, and no key", async () => {
    const plan = await addPlan(f.db);
    const c = await customer("c@example.com");
    const call = await as(f, c.user);
    await call("POST", "/api/console/apps", { name: "second" });
    await changeCustomer(f.db, actor, c.id, { requestsPerDay: 7 });
    const res = await read();
    expect(res.headers["content-type"]).toContain("application/json");
    const { keys } = res.json() as { keys: Record<string, unknown> };
    const apps = await listApps(f.db, c.id);
    expect(Object.keys(keys).sort()).toEqual(apps.map((a) => a.keyHash).sort());
    for (const a of apps) {
      const key = await readKey(f.db, settings().sealingKeys, c.id, a.id);
      expect(keys[hashApiKey(key)]).toEqual({ customer: c.id, app: a.id, rps: plan.requestsPerSecond, daily: 7, state: "" });
      expect(res.body).not.toContain(key.slice(3));
    }
  });

  it("blocks a suspended or removed customer whole and a blocked app alone, and drops a deleted one", async () => {
    await addPlan(f.db);
    const c = await customer("c@example.com");
    const staff = await as(f, await person(f.db, "s@example.com", "admin"));
    const call = await as(f, c.user);
    const second = (await call("POST", "/api/console/apps", { name: "second" })).json().app.id;
    await staff("PATCH", `/api/admin/apps/${second}`, { blocked: true, reason: "abuse" });
    expect((await stateOf(c.id)).sort()).toEqual(["", "blocked"]);
    await staff("PATCH", `/api/admin/customers/${c.id}`, { suspended: true });
    expect(await stateOf(c.id)).toEqual(["blocked", "blocked"]);
    await staff("PATCH", `/api/admin/customers/${c.id}`, { suspended: false });
    await call("DELETE", `/api/console/apps/${second}`);
    expect(await stateOf(c.id)).toEqual([""]);
    expect((await staff("DELETE", `/api/team/members/${c.id}`)).statusCode).toBeLessThan(300);
    expect(await stateOf(c.id)).toEqual(["blocked"]);
  });

  it("asks for the token, answers 304 to a list it already gave, and 503 rather than an empty one", async () => {
    await addPlan(f.db);
    await customer("c@example.com");
    for (const headers of [{}, { authorization: GATE_TOKEN }, { authorization: "Bearer nope" }]) {
      const res = await read(headers as Record<string, string>);
      expect([res.statusCode, res.body.includes("keys")]).toEqual([401, false]);
    }
    const first = await read();
    const again = await read({ authorization: `Bearer ${GATE_TOKEN}`, "if-none-match": first.headers.etag as string });
    expect([again.statusCode, again.body]).toEqual([304, ""]);
    expect((await f.app.inject({ url: "/key-gate/snapshot", headers: { authorization: `Bearer ${GATE_TOKEN}` } })).statusCode).not.toBe(200);
    f.app.db = null;
    expect((await read()).statusCode).toBe(503);
  });
});
