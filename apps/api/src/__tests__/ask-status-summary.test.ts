import { describe, expect, it } from "vitest";
import { STATUS_SUMMARY_NOTE, summarizeChainEvents } from "../services/ask/status-summary.js";

/** A provider-status result the size of a 40-chain tenant's. */
function statusResult(chains = 40, events = 30) {
  return {
    tenantChains: chains,
    unmapped: ["XYZ"],
    truncated: false,
    chains: Array.from({ length: chains }, (_, i) => ({
      requested_as: `CHAIN${i}`,
      chain: `CHAIN${i}`,
      slug: `chain-${i}`,
      current: {
        measured: i === 3 ? "degraded" : "up",
        providers: Array.from({ length: 6 }, (_, p) => ({
          name: `provider-${p}`,
          status: i === 3 && p === 2 ? "major" : "operational",
          url: `https://status.provider-${p}.example/very/long/path/for/chain-${i}`,
        })),
      },
    })),
    events: Array.from({ length: events }, (_, e) => ({
      kind: "provider_status_change",
      slug: `chain-${e % chains}`,
      time: 1_795_400_000 + e * 60,
      title: "Degraded performance on the RPC endpoint ".repeat(20),
    })),
  };
}

describe("a provider-status read summarized for the model", () => {
  it("keeps every chain and every provider that is not operational, counting the rest", () => {
    const raw = statusResult();
    expect(Buffer.byteLength(JSON.stringify(raw))).toBeGreaterThan(20_000);
    const { summary, omitted } = summarizeChainEvents(raw, 10_000)!;
    expect(Buffer.byteLength(JSON.stringify(summary))).toBeLessThanOrEqual(10_000);
    expect(summary.chains).toEqual([
      expect.objectContaining({
        requested_as: "CHAIN3",
        current: expect.objectContaining({
          measured: "degraded",
          providers: [expect.objectContaining({ name: "provider-2", status: "major" })],
          operationalProviders: 5,
        }),
      }),
    ]);
    expect(summary.vendorsNotOperational).toEqual([
      { provider: "provider-2", status: "major", chains: ["CHAIN3"] },
    ]);
    expect(summary.chainsAllOperational).toHaveLength(39);
    expect(summary.chainsAllOperational).not.toContain("CHAIN3");
    expect(summary).toMatchObject({ unmapped: ["XYZ"], eventCount: 30 });
    expect(omitted).toBe(0);
    const event = (summary.events as Array<{ title: string }>)[0]!;
    expect(event.title.length).toBeLessThanOrEqual(160);
  });

  it("drops the oldest events past the budget and counts them", () => {
    const { summary, omitted } = summarizeChainEvents(statusResult(40, 400), 10_000)!;
    expect(omitted).toBeGreaterThan(0);
    expect(summary.eventsOmitted).toBe(omitted);
    const kept = summary.events as Array<{ time: number }>;
    expect(kept.length + omitted).toBe(400);
    expect(kept[0]!.time).toBe(1_795_400_000 + 399 * 60);
    expect(Buffer.byteLength(JSON.stringify(summary))).toBeLessThanOrEqual(10_000);
  });

  it("reads a result nested under data, and leaves any other shape alone", () => {
    expect(summarizeChainEvents({ data: statusResult(2, 1) }, 10_000)?.summary.eventCount).toBe(1);
    // A chain whose measured state is not clear stays in full, its providers all operational.
    const down = statusResult(1, 0);
    down.chains[0]!.current.measured = "down";
    expect(summarizeChainEvents(down, 10_000)?.summary.chains).toHaveLength(1);
    expect(summarizeChainEvents({ status: "success", data: { result: [] } }, 10_000)).toBeNull();
    expect(summarizeChainEvents(null, 10_000)).toBeNull();
  });
});

type Fields = Record<string, unknown>;

/** A chain as the MCP server answers it, its measured state withheld. */
const chain = (name: string, providers: unknown, more: Fields = {}, current: Fields = {}) => ({
  requested_as: name,
  chain: name,
  slug: name.toLowerCase(),
  current: { measured: null, measured_checked_at: null, providers, ...current },
  ...more,
});
const claim = (provider: string, status = "operational", more: Fields = {}) => ({
  provider,
  name: provider.toUpperCase(),
  status,
  components_matched: 1,
  changed_at: null,
  ...more,
});
/** One maintenance on one chain, every field the server sends. */
const maintenance = (name: string, more: Fields = {}) => ({
  kind: "provider_maintenance",
  at: "2026-12-10T08:00:00Z",
  chain: name,
  slug: name.toLowerCase(),
  provider: "vendor-a",
  provider_name: "Vendor A",
  id: "m1",
  status: "completed",
  ends_at: "2026-12-10T10:00:00Z",
  ends_at_planned: false,
  title: "Network maintenance",
  url: "https://status.vendor-a.example/m1",
  updated_at: "2026-12-10T10:00:00Z",
  latest_update: `${"The work on the network goes on. ".repeat(8)}Done.`,
  delisted_at: null,
  ...more,
});
const summarize = (chains: unknown[], events: unknown[] = [], more: Fields = {}, budget = 10_000) =>
  summarizeChainEvents({ ...more, chains, events }, budget)!.summary;

describe("the vendors that are not operational", () => {
  it("are listed once per status with their chains, and the chains are not repeated in full", () => {
    const at = "2026-12-16T09:06:00Z";
    const summary = summarize([
      chain("ONE", [
        claim("vendor-a", "maintenance", { changed_at: at, requests: 10, failures: 2 }),
        claim("vendor-b"),
      ]),
      chain("TWO", [
        claim("vendor-a", "maintenance", { changed_at: at, requests: 5, failures: null }),
      ]),
      chain("THREE", [claim("vendor-a", "major", { changed_at: at })]),
      chain("FOUR", [
        claim("vendor-b", "unknown", { requests: 3, failures: null }),
        claim("vendor-c", "unknown"),
      ]),
      chain("FIVE", [claim("vendor-a"), claim("vendor-b")]),
    ]);
    expect(summary.vendorsNotOperational).toEqual([
      {
        provider: "vendor-a",
        status: "maintenance",
        changed_at: at,
        requests: 15,
        failures: 2,
        chains: ["ONE", "TWO"],
      },
      { provider: "vendor-a", status: "major", changed_at: at, chains: ["THREE"] },
      { provider: "vendor-b", status: "unknown", requests: 3, chains: ["FOUR"] },
      { provider: "vendor-c", status: "unknown", chains: ["FOUR"] },
    ]);
    expect(summary.chains).toEqual([]);
    expect(summary.chainsAllOperational).toEqual(["FIVE"]);
  });

  it("carry the first and the last change when their chains changed at different times", () => {
    const [first, last] = ["2026-12-16T09:06:00Z", "2026-12-16T11:00:00Z"];
    const at = (changed_at: string | null) => claim("vendor-a", "major", { changed_at });
    const [vendor] = summarize([chain("ONE", [at(last)]), chain("TWO", [at(first)])])
      .vendorsNotOperational as Fields[];
    expect(vendor).toMatchObject({ changed_at_first: first, changed_at_last: last });
    expect(vendor).not.toHaveProperty("changed_at");
    // One chain without a time keeps the group from claiming one time for all.
    const [partly] = summarize([chain("ONE", [at(first)]), chain("TWO", [at(null)])])
      .vendorsNotOperational as Fields[];
    expect(partly).not.toHaveProperty("changed_at");
  });

  it.each([null, undefined, "up", "unconfigured", "unknown", "paused"])(
    "leave a chain measured %s out of the chains in full",
    (measured) => {
      const summary = summarize([
        chain("ONE", [claim("vendor-a", "major")], {}, { measured }),
        chain("TWO", [claim("vendor-a")], {}, { measured }),
      ]);
      expect(summary.chains).toEqual([]);
      expect(summary.chainsAllOperational).toEqual(["TWO"]);
      expect(summary.chainsNotMeasured).toEqual(
        measured === "unknown" || measured === "paused" ? ["ONE", "TWO"] : undefined,
      );
    },
  );

  it.each(["degraded", "down"])("keep a chain measured %s in full", (measured) => {
    const summary = summarize([
      chain("ONE", [claim("vendor-a", "major"), claim("vendor-b")], {}, { measured }),
      chain("TWO", [claim("vendor-b")], {}, { measured }),
    ]);
    expect(summary.chains).toEqual([
      expect.objectContaining({
        requested_as: "ONE",
        current: expect.objectContaining({
          measured,
          providers: [expect.objectContaining({ provider: "vendor-a", status: "major" })],
          operationalProviders: 1,
        }),
      }),
      expect.objectContaining({ requested_as: "TWO" }),
    ]);
    expect(summary.chainsAllOperational).toEqual([]);
  });
});

describe("a chain that no status speaks for", () => {
  const well = [claim("vendor-a")];

  it("is not among the operational ones: no vendor listed, or named by the source", () => {
    const summary = summarize([chain("ONE", well), chain("TWO", []), chain("THREE", well)], [], {
      chainsWithoutStatus: ["THREE"],
    });
    expect(summary.chainsAllOperational).toEqual(["ONE"]);
    expect(summary.chainsWithoutStatus).toEqual(["TWO", "THREE"]);
  });

  it("is named apart when a vendor in use there has a page the source cannot read", () => {
    const uncovered = (coverage: string, name: string) => ({
      provider: "vendor-b",
      coverage,
      chainCount: 1,
      chains: [{ chain: name, providerAddresses: ["b"], requests: 5, failures: 1 }],
    });
    const summary = summarize(
      [
        chain("ONE", well),
        chain("TWO", well),
        // A chain of two names, the vendor listed under either.
        chain("THREE-ALIAS", well, { chain: "THREE" }),
        chain("SIX-ALIAS", well, { chain: "SIX" }),
        // A chain outside the customer's scope says it itself.
        chain("FOUR", well, { coverage: { published: ["vendor-a"], unreadable: ["vendor-b"] } }),
        chain("FIVE", well, { coverage: { published: ["vendor-a"], unreadable: [] } }),
      ],
      [],
      {
        uncoveredVendors: [
          uncovered("not_published", "ONE"),
          uncovered("unreadable", "TWO"),
          uncovered("unreadable", "THREE"),
          uncovered("unreadable", "SIX-ALIAS"),
        ],
      },
    );
    expect(summary.chainsAllOperational).toEqual(["ONE", "FIVE"]);
    expect(summary.chainsWithUnreadableVendor).toEqual(["TWO", "THREE-ALIAS", "SIX-ALIAS", "FOUR"]);
  });

  it("is named as not read when the answer holds no current state", () => {
    const summary = summarize([
      { requested_as: "ONE", chain: "ONE", slug: "one" },
      chain("TWO", null, {}, { measured: "down" }),
    ]);
    expect(summary.chainsNotRead).toEqual(["ONE", "TWO"]);
    expect(summary.chainsAllOperational).toEqual([]);
    expect(summary.chains).toEqual([expect.objectContaining({ requested_as: "TWO" })]);
  });
});

it("names the chains of a vendor no page covers, with the customer's counts on them", () => {
  const chains = [
    { chain: "ONE", providerAddresses: ["b"], requests: 5, failures: 1, failureRatio: 0.2 },
    { chain: "TWO", providerAddresses: ["b"], requests: 7, failures: null, failureRatio: null },
  ];
  const summary = summarize([chain("ONE", []), chain("TWO", [])], [], {
    uncoveredVendors: [{ provider: "vendor-b", coverage: "no_page", chainCount: 2, chains }],
    unmatchedProviders: [{ providerAddress: "c", reason: "no_match", chainCount: 2, chains }],
  });
  const counted = { chainCount: 2, requests: 12, failures: 1, chains: ["ONE", "TWO"] };
  expect(summary.uncoveredVendors).toEqual([
    { provider: "vendor-b", coverage: "no_page", ...counted },
  ]);
  expect(summary.unmatchedProviders).toEqual([
    { providerAddress: "c", reason: "no_match", ...counted },
  ]);
});

describe("the events of a vendor", () => {
  it("are one event with its chains where only the chain differs", () => {
    const summary = summarize(
      [],
      [maintenance("ONE"), maintenance("TWO"), maintenance("THREE", { id: "m2" })],
    );
    const { chain: _chain, slug: _slug, latest_update: _text, ...same } = maintenance("ONE");
    expect(summary.events).toEqual([
      expect.objectContaining({ ...same, chains: ["ONE", "TWO"] }),
      expect.objectContaining({ id: "m2", chain: "THREE", slug: "three" }),
    ]);
    const [folded] = summary.events as Fields[];
    expect(folded).not.toHaveProperty("chain");
    expect(folded).not.toHaveProperty("slug");
    expect((folded!.latest_update as string).length).toBe(160);
    expect(summary).toMatchObject({ eventCount: 3, eventsCovered: 3 });
    expect(summary).not.toHaveProperty("eventsOmitted");
  });

  it("are one event in the older shape of the answer too", () => {
    const change = (name: string, from = "operational") => ({
      kind: "provider_status_change",
      at: "2026-12-16T09:06:00Z",
      chain: name,
      slug: name.toLowerCase(),
      provider: "vendor-a",
      provider_name: "Vendor A",
      from,
      to: "maintenance",
    });
    const { events } = summarize([], [change("ONE"), change("TWO"), change("THREE", "major")]);
    expect(events).toEqual([
      expect.objectContaining({ from: "operational", chains: ["ONE", "TWO"] }),
      expect.objectContaining({ from: "major", chain: "THREE" }),
    ]);
  });

  it.each([
    ["kind", "provider_incident"],
    ["at", "2026-12-10T08:01:00Z"],
    ["provider", "vendor-b"],
    ["status", "in_progress"],
    ["from", "major"],
    ["to", "major"],
    ["ended_at", "2026-12-10T08:30:00Z"],
    ["ends_at", "2026-12-10T10:01:00Z"],
    ["ends_at_planned", true],
    ["endUnknown", "removed_by_vendor"],
    ["delisted_at", "2026-12-11T00:00:00Z"],
    ["flips", 2],
    ["title", "Other maintenance"],
    // The difference is past the length the summary keeps.
    ["latest_update", `${"The work on the network goes on. ".repeat(8)}Not done.`],
  ])("stay apart when %s differs", (field, value) => {
    const { events } = summarize([], [maintenance("ONE"), maintenance("TWO", { [field]: value })]);
    expect(events).toHaveLength(2);
  });

  it("are the only ones made one: a chain's own events stay apart", () => {
    const change = (name: string) => ({
      kind: "protocol_change",
      at: "2026-12-14T15:00:58Z",
      chain: name,
      slug: name.toLowerCase(),
      title: "Upgrade",
    });
    expect(summarize([], [change("ONE"), change("TWO")]).events).toHaveLength(2);
    // Nor is a vendor's event that names no chain, or one whose vendor is not known.
    const nowhere = { kind: "provider_incident", provider: "vendor-a", chain: null, slug: null };
    const unnamed = (slug: string) => ({ kind: "measured_incident", provider: null, slug });
    expect(
      summarize([], [nowhere, { ...nowhere }, unnamed("one"), unnamed("two")]).events,
    ).toHaveLength(4);
  });
});

describe("the counts of events", () => {
  it("are of the read's events, not of the entries, when the oldest do not fit", () => {
    const events = Array.from({ length: 60 }, (_, e) =>
      ["ONE", "TWO", "THREE"].map((name) =>
        maintenance(name, { id: `m${e}`, at: new Date(1_796_000_000_000 - e * 6e4).toISOString() }),
      ),
    ).flat();
    const { summary, omitted } = summarizeChainEvents({ chains: [], events }, 10_000)!;
    const kept = summary.events as Fields[];
    expect(kept.length).toBeGreaterThan(5);
    expect(kept.length).toBeLessThan(60);
    expect(kept[0]).toMatchObject({ id: "m0", chains: ["ONE", "TWO", "THREE"] });
    expect(summary).toMatchObject({
      eventCount: 180,
      eventsCovered: kept.length * 3,
      eventsOmitted: 180 - kept.length * 3,
    });
    expect(omitted).toBe(summary.eventsOmitted);
  });

  it("hold the events the source left out", () => {
    const { summary, omitted } = summarizeChainEvents(
      { chains: [], events: [maintenance("ONE"), maintenance("TWO")], eventsOmitted: 11 },
      10_000,
    )!;
    expect(summary).toMatchObject({ eventCount: 13, eventsCovered: 2, eventsOmitted: 11 });
    expect(omitted).toBe(11);
  });
});

it("the note names every list and flag the model has to read", () => {
  for (const field of [
    "chainsAllOperational",
    "vendorsNotOperational",
    "chainsWithoutStatus",
    "chainsWithUnreadableVendor",
    "chainsNotMeasured",
    "chainsNotRead",
    "uncoveredVendors",
    "unreadableVendors",
    "endUnknown",
    "eventsCovered",
    "eventCount",
    "eventsOmitted",
  ])
    expect(STATUS_SUMMARY_NOTE).toContain(field);
});
