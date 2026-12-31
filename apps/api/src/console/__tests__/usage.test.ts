import { describe, expect, it } from "vitest";
import { deleteApp, createApp, listApps } from "../apps.js";
import { ensureCustomer } from "../customers.js";
import { percentile, usageReport } from "../usage.js";
import { addPlan, addUsage, consoleFixture, person, settings } from "./fixture.js";

const f = consoleFixture();

describe("usage", () => {
  it("adds up by hour, chain, method and app, with an hour of nothing as zero", async () => {
    await addPlan(f.db);
    const user = await person(f.db, "c@example.com");
    const keys = settings().sealingKeys;
    await ensureCustomer(f.db, keys, user);
    const [one] = await listApps(f.db, user.id);
    const two = await createApp(f.db, keys, { userId: user.id, name: "two", maxApps: 9 });
    await addUsage(f.db, one!.id, 0, 10);
    await addUsage(f.db, one!.id, 2, 4, { chain: "SOLANA", failedCallCount: 1, methodBreakdown: { getSlot: 3, other: 1 } });
    // A batch of 5 is one request and five calls.
    await addUsage(f.db, two.id, 2, 5, { requestCount: 1, latencyMsSum: 40, latencyHist: [0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0] });
    await addUsage(f.db, one!.id, 24, 999);
    await deleteApp(f.db, user.id, two.id);

    const r = await usageReport(f.db, user.id, { window: "24h" });
    expect(r.series).toHaveLength(24);
    expect(r.series.slice(-3).map((p) => [p.calls, p.failedCalls])).toEqual([[9, 1], [0, 0], [10, 0]]);
    expect(r.totals).toMatchObject({ calls: 19, failedCalls: 1, requests: 15, latencyAvgMs: 40 });
    expect(r.byChain.map((c) => [c.chain, c.calls])).toEqual([["ETH1", 15], ["SOLANA", 4]]);
    expect(r.byMethod).toEqual([{ method: "eth_call", calls: 15 }, { method: "getSlot", calls: 3 }, { method: "other", calls: 1 }]);
    expect(r.byApp.map((a) => [a.name, a.deleted, a.calls])).toEqual([["My first app", false, 14], ["two", true, 5]]);
    expect(r.countedAt).not.toBeNull();

    expect((await usageReport(f.db, user.id, { window: "24h", appId: two.id })).totals.calls).toBe(5);
    expect((await usageReport(f.db, user.id, { window: "24h", chain: "SOLANA" })).totals.calls).toBe(4);
    const month = await usageReport(f.db, user.id, { window: "30d" });
    expect([month.series.length, month.step, month.totals.calls]).toEqual([30, "day", 1018]);
    expect(month.series.reduce((n, p) => n + p.calls, 0)).toBe(1018);
  });

  it("draws twenty methods and folds the rest into other", async () => {
    await addPlan(f.db);
    const user = await person(f.db, "c@example.com");
    await ensureCustomer(f.db, settings().sealingKeys, user);
    const [app] = await listApps(f.db, user.id);
    await addUsage(f.db, app!.id, 0, 1276, {
      // The rollup folds too, and its row may be the largest.
      methodBreakdown: { ...Object.fromEntries(Array.from({ length: 23 }, (_, i) => [`m${i}`, i + 1])), other: 1000 },
    });
    const { byMethod } = await usageReport(f.db, user.id, { window: "24h" });
    expect([byMethod.length, byMethod.at(-1)]).toEqual([21, { method: "other", calls: 1006 }]);
  });

  it("reads a percentile inside its bucket and never past the slowest request", () => {
    expect(percentile(Array(12).fill(0), 0)).toBeNull();
    expect(percentile([100, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 8)).toBe(8);
    expect(percentile([50, 0, 0, 0, 50, 0, 0, 0, 0, 0, 0, 0], 240)).toBe(226);
    expect(percentile([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3], 41000)).toBeGreaterThan(30000);
  });
});
