/** Text an incident title or detail keeps in the summary. */
const TEXT_LIMIT = 160;

type Json = Record<string, unknown>;

function record(value: unknown): Json | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Json)
    : null;
}

/** A value with long strings shortened and nothing nested deeper than `depth`. */
function compact(value: unknown, depth = 2): unknown {
  if (typeof value === "string")
    return value.length > TEXT_LIMIT ? `${value.slice(0, TEXT_LIMIT - 1)}…` : value;
  if (Array.isArray(value)) return depth > 0 ? value.map((v) => compact(v, depth - 1)) : [];
  const object = record(value);
  if (!object) return value;
  if (depth <= 0) return {};
  return Object.fromEntries(Object.entries(object).map(([k, v]) => [k, compact(v, depth - 1)]));
}

/** Measured states that say nothing was measured, which is not a fault. */
const NOT_MEASURED = new Set<string | undefined>(["unknown", "paused"]);
/** Measured states that need no attention; a withheld one is null, and reads
 * here as undefined. */
const MEASURED_CLEAR = new Set([...NOT_MEASURED, "up", "unconfigured", undefined]);

const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const text = (value: unknown) => (typeof value === "string" ? value : undefined);

function chainName(entry: unknown): string {
  const chain = record(entry);
  return text(chain?.requested_as) ?? text(chain?.chain) ?? text(chain?.slug) ?? "?";
}

/** The customer's own requests and failures over several chains, each only when
 * one of them counts it. */
function traffic(entries: unknown[]): Json {
  const total = (key: string) => {
    const counts = entries.map((e) => record(e)?.[key]).filter((n) => typeof n === "number");
    return counts.length ? { [key]: counts.reduce((sum, n) => sum + n, 0) } : {};
  };
  return { ...total("requests"), ...total("failures") };
}

/** Each vendor that is not operational, once per status, with its chains. */
function troubledVendors(chains: unknown[]): Json[] {
  const groups = new Map<string, { chains: Set<string>; claims: Json[] }>();
  for (const chain of chains)
    for (const value of list(record(record(chain)?.current)?.providers)) {
      const claim = record(value);
      if (!claim || claim.status === "operational") continue;
      const key = JSON.stringify([claim.provider ?? claim.name, claim.status]);
      const group = groups.get(key) ?? { chains: new Set(), claims: [] };
      groups.set(key, group);
      group.chains.add(chainName(chain));
      group.claims.push(claim);
    }
  return [...groups.values()].map(({ chains: names, claims }) => {
    const since = claims.flatMap((c) => text(c.changed_at) ?? []).sort();
    const [first, last] = [since[0], since.at(-1)];
    return {
      provider: claims[0]!.provider ?? claims[0]!.name,
      status: claims[0]!.status,
      ...(first === undefined
        ? {}
        : first === last && since.length === claims.length
          ? { changed_at: first }
          : { changed_at_first: first, changed_at_last: last }),
      ...traffic(claims),
      chains: [...names],
    };
  });
}

/** Vendors or providers no status page speaks for, with the names of their
 * chains in place of an entry for each. */
function named(entries: unknown): unknown {
  if (!Array.isArray(entries)) return entries;
  return entries.map((value) => {
    const entry = record(value);
    if (!entry || !Array.isArray(entry.chains)) return value;
    const { chains, ...rest } = entry;
    return { ...rest, ...traffic(chains), chains: chains.map((c) => text(c) ?? chainName(c)) };
  });
}

/** A chain whose own measured state needs attention: its fields, and of its
 * providers only those not operational, with a count of the rest. */
function chainEntry(chain: Json): unknown {
  const current = record(chain.current)!;
  if (!Array.isArray(current.providers)) return compact(chain, 4);
  const attention = current.providers.filter((p) => record(p)?.status !== "operational");
  return compact(
    {
      ...chain,
      current: {
        ...current,
        providers: attention,
        operationalProviders: current.providers.length - attention.length,
      },
    },
    4,
  );
}

/**
 * What the chains of a read say, each chain named in every list it belongs to.
 * `chainsAllOperational` is the one that says a chain is well, so a chain no
 * page speaks for, or whose page the source could not read, is not in it.
 */
function chainLists(status: Json): Json {
  const chains = list(status.chains);
  const silent = new Set(list(status.chainsWithoutStatus));
  const unread = new Set(
    list(status.uncoveredVendors)
      .filter((v) => record(v)?.coverage === "unreadable")
      .flatMap((v) => list(record(v)!.chains).map((c) => record(c)?.chain)),
  );
  const lists = {
    chainsAllOperational: [] as string[],
    chainsWithoutStatus: [] as string[],
    chainsWithUnreadableVendor: [] as string[],
    chainsNotMeasured: [] as string[],
    chainsNotRead: [] as string[],
    chains: [] as unknown[],
  };
  for (const value of chains) {
    const chain = record(value) ?? {};
    const name = chainName(chain);
    const current = record(chain.current);
    const measured = text(current?.measured);
    const well = MEASURED_CLEAR.has(measured);
    if (!well) lists.chains.push(chainEntry(chain));
    if (NOT_MEASURED.has(measured)) lists.chainsNotMeasured.push(name);
    const providers = current?.providers;
    if (!Array.isArray(providers)) {
      lists.chainsNotRead.push(name);
      continue;
    }
    const without = !providers.length || silent.has(name);
    const unreadable =
      unread.has(chain.requested_as) ||
      unread.has(chain.chain) ||
      list(record(chain.coverage)?.unreadable).length > 0;
    if (without) lists.chainsWithoutStatus.push(name);
    if (unreadable) lists.chainsWithUnreadableVendor.push(name);
    if (
      well &&
      !without &&
      !unreadable &&
      providers.every((p) => record(p)?.status === "operational")
    )
      lists.chainsAllOperational.push(name);
  }
  const { chainsAllOperational, chains: full, ...others } = lists;
  return {
    chainsAllOperational,
    ...Object.fromEntries(Object.entries(others).filter(([, names]) => names.length)),
    vendorsNotOperational: troubledVendors(chains),
    chains: full,
  };
}

/** One event of the summary and how many events of the read it stands for. */
interface Folded {
  event: unknown;
  count: number;
}

/**
 * The events, with a vendor's event that the read repeats for each chain as one
 * event with `chains`. Two events are one only when every field but the chain
 * is equal, so a time, a status, a flag or a word that differs keeps them apart.
 */
function foldEvents(events: unknown[]): Folded[] {
  const groups = new Map<string, unknown[]>();
  for (const [i, event] of events.entries()) {
    const { chain, slug, ...same } = record(event) ?? {};
    const vendor = text(same.provider) !== undefined && (text(chain) ?? text(slug)) !== undefined;
    const key = vendor ? JSON.stringify(same) : String(i);
    const group = groups.get(key);
    if (group) group.push(event);
    else groups.set(key, [event]);
  }
  return [...groups.values()].map((group) => {
    if (group.length === 1) return { event: compact(group[0], 3), count: 1 };
    const { chain: _chain, slug: _slug, ...same } = record(group[0])!;
    const chains = new Set(group.map(chainName));
    return { event: { ...(compact(same, 3) as Json), chains: [...chains] }, count: group.length };
  });
}

/** The newest first, by the first time field an event carries. */
function eventTime(event: unknown): number {
  const e = record(event);
  for (const key of ["time", "at", "started_at", "starts_at", "timestamp", "created_at"]) {
    const v = e?.[key];
    if (typeof v === "number") return v;
    if (typeof v === "string" && Number.isFinite(Date.parse(v))) return Date.parse(v) / 1000;
  }
  return 0;
}

/** Bytes of the budget left for what travels beside the summary: the note
 * below, and the guidance the MCP server writes about the same answer. */
const NOTES_RESERVE = 1024;

/**
 * A provider-status read (`status.chain_events`) made small enough to reach the
 * model whole: the chains by name in the lists `chainLists` fills, each vendor
 * that is not operational once per status with its chains, a chain in full only
 * where its own measured state needs attention, and the events, one for a
 * vendor's event on many chains, with long text shortened. Every event is there
 * while they fit in `budgetBytes`; then the newest that fit. `eventCount` is
 * the events of the window, `eventsCovered` those the listed ones stand for and
 * `eventsOmitted` the rest, whether the source left them out or this did. Null
 * for a result that is not a status read's shape.
 */
export function summarizeChainEvents(
  data: unknown,
  budgetBytes: number,
): { summary: Json; omitted: number } | null {
  const outer = record(data);
  const status = outer && Array.isArray(outer.chains) ? outer : record(outer?.data);
  if (!status || !Array.isArray(status.chains) || !Array.isArray(status.events)) return null;
  const { chains: _chains, events, eventsOmitted, ...rest } = status;
  const left = typeof eventsOmitted === "number" ? eventsOmitted : 0;
  const total = events.length + left;
  const base: Json = {
    ...(compact(rest, 3) as Json),
    ...Object.fromEntries(
      ["uncoveredVendors", "unmatchedProviders"]
        .filter((key) => key in rest)
        .map((key) => [key, compact(named(rest[key]), 3)]),
    ),
    ...chainLists(status),
    eventCount: total,
  };
  const ordered = foldEvents(events).sort((a, b) => eventTime(b.event) - eventTime(a.event));
  const summaryOf = (kept: Folded[]) => {
    const covered = kept.reduce((sum, { count }) => sum + count, 0);
    const omitted = total - covered;
    return {
      summary: {
        ...base,
        eventsCovered: covered,
        ...(omitted ? { eventsOmitted: omitted } : {}),
        events: kept.map(({ event }) => event),
      },
      omitted,
    };
  };
  const fits = (kept: Folded[]) =>
    Buffer.byteLength(JSON.stringify(summaryOf(kept).summary)) <= budgetBytes - NOTES_RESERVE;
  let low = 0;
  let high = ordered.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (fits(ordered.slice(0, mid))) low = mid;
    else high = mid - 1;
  }
  return summaryOf(ordered.slice(0, low));
}

export const STATUS_SUMMARY_NOTE =
  "Provider status, summarized. chainsAllOperational: every vendor listed for the chain is operational. vendorsNotOperational: each vendor and status with its chains; status unknown means its page gives none. chains: only those whose own measured state needs attention. chainsWithoutStatus (no vendor's page speaks for them), chainsWithUnreadableVendor (a vendor in use cannot be read) and chainsNotRead have an unknown or partial vendor status: never call them healthy. chainsNotMeasured: their own measurement is unknown or paused. uncoveredVendors: vendors in use whose page does not cover those chains, with why. unreadableVendors: pages that cannot be read now, on any chain. An event with chains is one event on each of them; endUnknown: no known end, do not call it open. The events listed stand for eventsCovered of eventCount; when eventsOmitted is above 0, say the event history is partial.";
