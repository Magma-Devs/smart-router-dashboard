/**
 * Capability chips for an upstream / endpoint: the addons + extensions the
 * mounted config declares (archive, debug, trace, blockbook, solidity) plus a
 * derived WS tag when a websocket transport is available. Honest-data: renders
 * nothing when there is no capability to show — never invents them.
 *
 * The lists keep to the six chips below; an add-on outside them (the
 * config's addons list also carries tokens like `pruning`) is dropped there.
 * A detail view that owes the reader everything passes `includeUnknown`, and
 * those render neutral under the config's own name.
 *
 * `hasWs` means different things by row, both true as stated: on an ENDPOINT
 * it is the router's own ws upgrade (served on every jsonrpc / tendermintrpc
 * listener); on an UPSTREAM it is that node-url being a ws(s) one.
 *
 * Addons come from the config parser's per-node `addons: [...]` (helm-values)
 * / node-url `addons` (SR_CONFIG); the router's own capability vocabulary.
 */

const CAP_META: Record<string, { label: string; title: string }> = {
  archive: { label: "archive", title: "Serves historical/archive state" },
  debug: { label: "debug", title: "debug_* namespace enabled" },
  trace: { label: "trace", title: "trace_* namespace enabled" },
  blockbook: { label: "blockbook", title: "Serves the Blockbook bb_* methods" },
  solidity: { label: "solidity", title: "Serves TRON's /walletsolidity/* api (confirmed state)" },
  ws: { label: "ws", title: "WebSocket transport available (subscriptions)" },
};

/** Order chips consistently regardless of config order. */
const CAP_ORDER = ["archive", "debug", "trace", "blockbook", "solidity", "ws"];

/** Derive the capability set from a row's addons + whether a ws transport is
 *  available on it. `includeUnknown` keeps every other add-on too, after the
 *  known ones, alphabetically. */
export function capabilitiesOf(opts: {
  addons?: string[];
  hasWs?: boolean;
  includeUnknown?: boolean;
}): string[] {
  const set = new Set<string>();
  const other = new Set<string>();
  for (const a of opts.addons ?? []) {
    const k = a.trim().toLowerCase();
    if (k in CAP_META) set.add(k);
    else if (k && opts.includeUnknown) other.add(k);
  }
  if (opts.hasWs) set.add("ws");
  return [...CAP_ORDER.filter((c) => set.has(c)), ...[...other].sort()];
}

/** An add-on the chips don't know: neutral, under the config's own name. */
const unknownMeta = (c: string) => ({
  label: c,
  title: `"${c}" - in this url's addons list in the values file`,
});

/** Plain words after the interface they modify: which add-ons a url has is a
 *  fact to read, not a state to notice. */
export function CapabilityTags({ capabilities }: { capabilities: string[] }) {
  if (capabilities.length === 0) return null;
  return (
    <span style={{ display: "inline-flex", gap: 6, flexShrink: 0, fontSize: 12, color: "var(--text-3)", whiteSpace: "nowrap" }}>
      {capabilities.map((c, i) => {
        const m = CAP_META[c] ?? unknownMeta(c);
        return <span key={c} title={m.title}>{i > 0 && <span aria-hidden>· </span>}{m.label}</span>;
      })}
    </span>
  );
}
