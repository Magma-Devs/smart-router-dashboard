"use client";

/* What the two per-request log tables share - the Errors tab's request list
 * and the Transactions tab. Each row shows every try at every upstream as a
 * chip: ✓ succeeded, ✗ failed (with the reason), ↷ skipped, ⊘ cancelled, … no
 * response logged.
 * Attempts sent together sit side by side (a transaction's broadcast); one
 * batch after another is joined by arrows (a retry). The attempt whose
 * response was returned to the client is outlined in the result's colour. An error the router didn't
 * classify shows the node's own words - there is no "unknown error" here.
 * An opened row is drawn by request-breakdown.tsx. */

import { Fragment, useCallback, useState } from "react";
import { buildChainMetaByIndex, explorerTxUrl, guidMintedSecond, type LogUnavailable, type RelayAttempt } from "@sr/shared";
import { SkelRows, type SkelCol } from "@/components/gateway/Skel";
import { CopyButton } from "@/components/gateway/CopyButton";
import { LocalTime, ZoneLabel } from "@/components/gateway/LocalTime";
import { useGrafanaUrl } from "@/hooks/use-grafana-url";
import { fmtDay, fmtTime, toLocalInputValue } from "@/lib/datetime";
import { fmtComma } from "@/lib/format";
import { requestLogsHref } from "@/lib/grafana-logs";
import { track } from "@/lib/usage";

/** The router's name for a reply that came from its cache rather than a
 *  provider. Printed as it is, "served by Cached" reads like a provider
 *  called Cached. */
const CACHED = "Cached";
/** A try's source as a name on its own: a provider's name, or "Cache". */
export const providerName = (upstream: string) => (upstream === CACHED ? "Cache" : upstream);
/** The same inside a sentence: "the cache". */
export const providerInWords = (upstream: string) => (upstream === CACHED ? "the cache" : upstream);
export const isCache = (upstream: string) => upstream === CACHED;

/** Codes whose own words say nothing to a reader: named for what happened, in the words the Errors timeline uses. */
const CODE_NAMES: Record<string, string> = {
  PROTOCOL_HASH_CONSENSUS_ERROR: "providers disagreed",
  PROTOCOL_CONTEXT_DEADLINE: "timeout",
};

/** The router's error code in plain words: NODE_RATE_LIMITED → "rate limited". */
export function codeWords(code: string): string {
  if (CODE_NAMES[code]) return CODE_NAMES[code];
  return code.replace(/^(PROTOCOL|NODE|CHAIN|USER)_/, "").toLowerCase().replace(/_/g, " ");
}

/** A code the router gave that says something. UNKNOWN_ERROR says nothing. */
export function realCode(a: RelayAttempt): string | null {
  return a.code && a.code !== "UNKNOWN_ERROR" ? a.code : null;
}

/** The fields a JSON error body keeps its words in, the most telling first. */
const MESSAGE_FIELDS = ["message", "error_message", "msg", "detail", "description", "error"];

/** An error that came as a JSON body, as the message inside it:
 *  '{"error_message":"block not found"}' → 'block not found'. A body the logs
 *  cut short is read up to the cut. Anything else is returned as it is. */
export function messageWords(m: string): string {
  const body = m.trim();
  if (!body.startsWith("{")) return m;
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    for (const field of MESSAGE_FIELDS) {
      const words = new RegExp(`"${field}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)+)`).exec(body)?.[1];
      if (!words) continue;
      try { return JSON.parse(`"${words}"`) as string; } catch { return words; }
    }
    return m;
  }
  const inside = (v: unknown): string | null => {
    if (typeof v === "string") return v.trim() || null;
    if (typeof v !== "object" || v === null) return null;
    for (const field of MESSAGE_FIELDS) {
      const words = inside((v as Record<string, unknown>)[field]);
      if (words) return words;
    }
    return null;
  };
  return inside(parsed) ?? m;
}

/** The message without the request it wraps - the chip already names the
 *  upstream: 'http request failed: Post "https://host": context deadline
 *  exceeded' → 'context deadline exceeded', the router's words for a timeout
 *  (`errorCodeOf`). The full text stays in the details. */
function errorWords(a: RelayAttempt): string {
  return messageWords((a.message ?? "error").replace(/^http request failed: [A-Za-z]+ "[^"]*": /, ""));
}

const clip = (m: string) => (m.length > 64 ? m.slice(0, 61) + "…" : m);

/** The code of a failed try's error: the router's, or for the bare message
 *  "context deadline exceeded" the code that says the same, so a timeout is
 *  one error whether the router coded it or not. */
function errorCodeOf(a: RelayAttempt): string | null {
  return realCode(a) ?? (errorWords(a).trim() === "context deadline exceeded" ? "PROTOCOL_CONTEXT_DEADLINE" : null);
}

/** What to call a failed try's error: the code in plain words, or the node's own message. */
export function errorLabel(a: RelayAttempt): string {
  const code = errorCodeOf(a);
  return code ? codeWords(code) : clip(errorWords(a));
}

/** An error message with its hashes, addresses and ids blanked - 0x…, and
 *  long runs of letters and digits (hex, base58, bech32) - since they differ
 *  from one request to the next. Its numbers are kept. */
export function blankHashes(m: string): string {
  return m
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "…")
    .replace(/0x[0-9a-f]+/gi, "0x…")
    .replace(/[0-9A-Za-z]{16,}/g, (run) => (/\d/.test(run) ? "…" : run));
}

/** An error message with what changes from one request to the next blanked,
 *  so one error reads as one: hashes and ids (`blankHashes`), and numbers. An
 *  HTTP status keeps its number: a 429 and a 503 are different errors. */
export function blankIds(m: string): string {
  return blankHashes(m).replace(/(?<!HTTP )\d+/g, "#");
}

/** What to call one error that many requests got: `errorLabel`, with the
 *  message's hashes and ids blanked - one request's hash named the whole
 *  group, and pushed the error's own words out of sight. */
export function sharedErrorLabel(a: RelayAttempt): string {
  const code = errorCodeOf(a);
  return code ? codeWords(code) : clip(blankHashes(errorWords(a)));
}

/** The error-type filter's key and label. Without a code, the message with
 *  its ids and numbers blanked (`blankIds`), so one error on different
 *  blocks or transactions groups together. */
export function errorType(a: RelayAttempt): { key: string; label: string } {
  const code = errorCodeOf(a);
  if (code) return { key: code, label: codeWords(code) };
  const m = blankIds(errorWords(a));
  return { key: "msg:" + m, label: clip(m) };
}

/** A row the error type filter reads: its tries, and the request's own code where the router names one. */
interface ErrorTyped {
  attempts: RelayAttempt[];
  errorCode?: string | null;
}

/** A row's error types, key → label: each failed try's, and the request's own
 *  code - a write the router couldn't settle names one when no try failed. */
function errorTypesOf(r: ErrorTyped): Map<string, string> {
  const types = new Map<string, string>();
  for (const a of r.attempts) {
    if (a.outcome !== "failed") continue;
    const t = errorType(a);
    types.set(t.key, t.label);
  }
  if (r.errorCode && r.errorCode !== "UNKNOWN_ERROR") types.set(r.errorCode, codeWords(r.errorCode));
  return types;
}

/** The error types in these rows, most common first, each with how many rows have it. */
export function errorTypeOptions(rows: ErrorTyped[]): { key: string; label: string; count: number }[] {
  const seen = new Map<string, { label: string; count: number }>();
  for (const r of rows) {
    for (const [key, label] of errorTypesOf(r)) seen.set(key, { label, count: (seen.get(key)?.count ?? 0) + 1 });
  }
  return [...seen]
    .map(([key, v]) => ({ key, ...v }))
    .sort((x, y) => y.count - x.count || x.label.localeCompare(y.label));
}

export function hasErrorType(r: ErrorTyped, key: string): boolean {
  return errorTypesOf(r).has(key);
}

export function fmtTook(ms: number | null): string {
  if (ms == null) return "—";
  return ms < 10_000 ? `${fmtComma(ms)} ms` : `${(ms / 1000).toFixed(1)} s`;
}

const MARK: Record<RelayAttempt["outcome"], string> = { ok: "✓", failed: "✗", skipped: "↷", cancelled: "⊘", "no-result": "…" };

/**
 * One attempt, as a step of the trace. The mark says how it went (✗ red: it failed). The
 * attempt whose response was returned to the client is underlined in the colour
 * of what the app got, the row's result: green for a good answer, orange for a
 * provider's error. The Result column says what the client got, so the step
 * adds no label for it. The cache is named in blue.
 */
function Step({ a, replyColor, quiet = false }: { a: RelayAttempt; replyColor?: string; quiet?: boolean }) {
  const mark = MARK[a.outcome];
  const markColor = a.outcome === "ok" ? "var(--ok)" : a.outcome === "failed" ? "var(--err)" : "var(--text-4)";
  const appColor = replyColor ?? (a.outcome === "ok" ? "var(--ok)" : a.outcome === "failed" ? "var(--warn)" : "var(--text-3)");
  const note =
    quiet ? ""
    : a.outcome === "failed" ? errorLabel(a)
      : a.outcome === "skipped" ? "skipped"
        : a.outcome === "cancelled" ? "cancelled"
          : a.outcome === "no-result" ? (a.replied ? "responded" : "no response")
            : "";
  return (
    <span title={[a.replied ? "Its response was returned to the client." : null, a.note, a.message].filter(Boolean).join("\n\n") || undefined} style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 12, lineHeight: 1.5, maxWidth: "100%" }}>
      <span style={{ color: markColor, fontWeight: 600 }}>{mark}</span>
      <span className="gw-mono" style={{ textDecoration: a.replied ? `underline ${appColor}` : undefined, textUnderlineOffset: 4, color: isCache(a.upstream) ? "var(--info)" : a.outcome === "ok" || a.outcome === "failed" ? "var(--text)" : "var(--text-3)", whiteSpace: "nowrap" }}>{providerName(a.upstream)}</span>
      {note && <span style={{ color: a.outcome === "failed" ? "var(--text-2)" : "var(--text-4)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{note}</span>}
    </span>
  );
}

/** How a request's tries ended, when the router stopped short of an answer:
 *  said after the last step. Null when there's nothing to add. */
export function stopMarker(row: { exhausted: boolean; stopReason: string | null; result: string }): { text: string; title: string } | null {
  if (row.exhausted) return { text: "no provider left", title: "A retry was needed, but no other provider was available" };
  if (row.stopReason === "NonRetryableNodeError") return { text: "not retryable", title: "Not retried: another provider would return the same error" };
  if (row.stopReason === "ProcessingTimeout") return { text: "timed out", title: "The request exceeded the router's processing timeout" };
  return null;
}

/** Every try as a step: side by side within a batch, arrows between batches. */
export function Flow({ attempts, end = null, replyColor, quietReplied = false }: {
  attempts: RelayAttempt[];
  end?: { text: string; title: string } | null;
  /** The row's result colour - the attempt whose response was returned is underlined in it. */
  replyColor?: string;
  /** The row's Result column already names the returned error: its step doesn't say it again. */
  quietReplied?: boolean;
}) {
  const batches: RelayAttempt[][] = [];
  for (const a of attempts) {
    const last = batches[batches.length - 1];
    if (last && last[0]!.batch === a.batch) last.push(a);
    else batches.push([a]);
  }
  const arrow = <span style={{ color: "var(--text-4)", fontSize: 12 }}>→</span>;
  return (
    <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
      {batches.map((b, i) => (
        <Fragment key={i}>
          {i > 0 && arrow}
          {b.map((a, j) => <Step key={j} a={a} replyColor={replyColor} quiet={quietReplied && a.replied} />)}
        </Fragment>
      ))}
      {end && (
        <>
          {arrow}
          <span title={end.title} style={{ fontSize: 12, color: "var(--text-4)", fontStyle: "italic" }}>{end.text}</span>
        </>
      )}
    </div>
  );
}

/** The words the app got back, when a request ended in an error: the
 *  answering provider's own message, or the router's. Null otherwise. */
export function appGot(row: { result: string; attempts: RelayAttempt[]; error: string | null }): string | null {
  if (row.result === "failed" || row.result === "write-unknown") return row.error;
  if (row.result !== "error-reply" && row.result !== "rejected") return null;
  const replied = row.attempts.find((a) => a.replied);
  return replied ? replied.message ?? (replied.code ? codeWords(replied.code) : null) : null;
}

/**
 * A row's Result: what the client got, said once. The tag is the kind of
 * result in its colour; under it, the error the client got, in its sender's
 * own words, a JSON body as the message inside it (the full text on hover and
 * in the opened row). Who sent it is the
 * underlined step, so the cell doesn't name them again.
 */
export function ResultCell({ label, color, hint, error, next }: { label: string; color: string; hint?: string; error?: string | null; next?: string | null }) {
  return (
    <div style={{ minWidth: 0 }}>
      <span title={hint}
        style={{ fontSize: 12, fontWeight: 500, color, maxWidth: "100%", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", display: "inline-block" }}>
        {label}
      </span>
      {error && (
        <div className="gw-mono" title={error} style={{ marginTop: 2, fontSize: 11, color: "var(--text-2)", lineHeight: 1.4, overflow: "hidden", textOverflow: "ellipsis", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", wordBreak: "break-word" }}>
          {messageWords(error)}
        </div>
      )}
      {next && <div style={{ marginTop: error ? 3 : 6, fontSize: 11, color: "var(--text-3)", lineHeight: 1.4 }}>{next}</div>}
    </div>
  );
}

/** Which kinds of error a request hit, by the router's own verdict: one it
 *  can retry (or did retry), one it can't. A request can have both. */
export function retryKinds(row: { attempts: RelayAttempt[]; retried: boolean; exhausted: boolean; stopReason: string | null }): { retryable: boolean; notRetryable: boolean } {
  const failed = row.attempts.filter((a) => a.outcome === "failed");
  return {
    retryable: failed.some((a) => a.retryable === true) || row.retried || row.exhausted,
    notRetryable: failed.some((a) => a.retryable === false) || row.stopReason === "NonRetryableNodeError",
  };
}

/** An exact time range, unix ms. */
export interface ExactRange { from: number; to: number }

/** "Sep 29, 16:10 - 16:20", or "Sep 28, 16:10 - Sep 29, 16:20" across midnight. */
export function rangeWords(r: ExactRange): string {
  const same = fmtDay(r.from) === fmtDay(r.to);
  return `${fmtDay(r.from)}, ${fmtTime(r.from)} - ${same ? "" : `${fmtDay(r.to)}, `}${fmtTime(r.to)}`;
}

/**
 * The list's time range: the page's window by default, or an exact From / To
 * to zoom into an incident. The page's other panels keep the page's window -
 * an exact range needs the router's logs, which only the lists read. A picked
 * range reads as one short line; the From / To fields show only while editing.
 */
export function TimeRangeControl({ range, onChange, windowLabel, windowMs }: {
  range: ExactRange | null;
  onChange: (r: ExactRange | null) => void;
  windowLabel: string;
  windowMs: number;
}) {
  const [draft, setDraft] = useState<{ from: string; to: string } | null>(null);
  // The latest a time can be: read when editing starts, not on every render.
  const [latest, setLatest] = useState(() => toLocalInputValue(Date.now()));
  const input: React.CSSProperties = { ...filterSelectStyle, width: 190, colorScheme: "dark light" };
  const link: React.CSSProperties = { border: "none", background: "none", color: "var(--info)", cursor: "pointer", padding: 0, fontSize: 12, fontWeight: 600, fontFamily: "inherit" };

  if (!range && !draft) {
    return (
      <div style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 12, color: "var(--text-3)" }}>
        <button data-track="request_log.pick_times" style={link} onClick={() => { const now = Date.now(); setLatest(toLocalInputValue(now)); setDraft({ from: toLocalInputValue(now - windowMs), to: toLocalInputValue(now) }); }}>
          Pick times
        </button>
      </div>
    );
  }
  if (range && !draft) {
    return (
      <div style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 12, color: "var(--text-3)" }}>
        <span className="gw-mono" style={{ color: "var(--text)" }}>{rangeWords(range)}</span>
        <button data-track="request_log.change_times" style={link} onClick={() => { setLatest(toLocalInputValue(Date.now())); setDraft({ from: toLocalInputValue(range.from), to: toLocalInputValue(range.to) }); }}>Change</button>
        <button data-track="request_log.back_to_window" style={link} onClick={() => onChange(null)}>Back to the last {windowLabel}</button>
      </div>
    );
  }
  const shown = draft ?? { from: toLocalInputValue(range!.from), to: toLocalInputValue(range!.to) };
  const from = new Date(shown.from).getTime();
  const to = new Date(shown.to).getTime();
  // `latest` is a minute: a From inside it is still in the past.
  const bad = !(from < to) ? "From must be before To"
    : from >= new Date(latest).getTime() + 60_000 ? "From must be in the past"
    : to - from > 30 * 86_400_000 ? "At most 30 days" : null;
  const apply = (next: { from: string; to: string }) => {
    setDraft(next);
    const f = new Date(next.from).getTime();
    const t = new Date(next.to).getTime();
    if (f < t && f < Date.now() && t - f <= 30 * 86_400_000) onChange({ from: f, to: t });
  };
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", fontSize: 12, color: "var(--text-3)" }}>
      From <input type="datetime-local" aria-label="From" value={shown.from} max={latest} onChange={(e) => apply({ ...shown, from: e.target.value })} style={input} />
      to <input type="datetime-local" aria-label="To" value={shown.to} max={latest} onChange={(e) => apply({ ...shown, to: e.target.value })} style={input} />
      {bad && <span style={{ color: "var(--err)" }}>{bad}</span>}
      {/* The times already apply as they change; Done folds the fields back to one line. */}
      <button data-track="request_log.times_done" style={link} onClick={() => setDraft(null)}>Done</button>
      <button data-track="request_log.back_to_window" style={link} onClick={() => { setDraft(null); onChange(null); }}>Back to the last {windowLabel}</button>
    </div>
  );
}

/** Clicks inside an opened row's own controls stay there: a copy or a link doesn't fold the row. */
const keepClick = (e: React.MouseEvent) => e.stopPropagation();

/** The time column's header, with the reader's zone under it: the column is too narrow for both on one line. */
export function TimeColumnHead() {
  return <>Time <ZoneLabel style={{ color: "var(--text-4)" }} /></>;
}

/** A row's time: the hour, and under it the date (a list can span midnight)
 *  and the caller's customer when the request named one. The time's tooltip
 *  gives the instant in full, local and UTC. */
export function WhenCell({ time, customer }: { time: number; customer?: string }) {
  return (
    <>
      <LocalTime t={time} format="timeSec" className="gw-mono gw-tnum" style={{ fontSize: 12 }} />
      <span title={customer ? undefined : "No customer: the caller sent no customer-id header"}
        style={{ display: "block", marginTop: 4, fontSize: 12, color: "var(--text-3)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
        <LocalTime t={time} format="day" title={false} />
        {customer && <span className="gw-mono" title={`Customer - the customer-id header the caller sent: ${customer}`}> · {customer}</span>}
      </span>
    </>
  );
}

/** The customer filter's key for requests that carried none. */
export const NO_CUSTOMER = "\u0000none";

/** The customers in these rows, by name, each with its count; "no customer" last, when some carried none. */
export function customerOptions(rows: { customer?: string }[]): { key: string; label: string; count: number }[] {
  const n = new Map<string, number>();
  for (const r of rows) n.set(r.customer ?? NO_CUSTOMER, (n.get(r.customer ?? NO_CUSTOMER) ?? 0) + 1);
  const named = [...n].filter(([k]) => k !== NO_CUSTOMER).sort(([a], [b]) => a.localeCompare(b)).map(([key, count]) => ({ key, label: key, count }));
  const none = n.get(NO_CUSTOMER);
  return none ? [...named, { key: NO_CUSTOMER, label: "No customer", count: none }] : named;
}

export const hasCustomer = (r: { customer?: string }, key: string) => (r.customer ?? NO_CUSTOMER) === key;

/** A hash too long for a cell, as its two ends: 0x8f3a91…a91c2. */
export const shortHash = (h: string) => (h.length > 16 ? `${h.slice(0, h.startsWith("0x") ? 8 : 6)}…${h.slice(-6)}` : h);

/**
 * A transaction's hash, to copy, linked to the chain's explorer where a
 * transaction page is known (explorerTxUrl) - plain text where it isn't.
 * `full` writes it out whole, for the details.
 */
export function TxHash({ hash, spec, full = false }: { hash: string; spec: string | null; full?: boolean }) {
  const url = spec ? explorerTxUrl(spec, hash) : null;
  const text = full ? hash : shortHash(hash);
  const style: React.CSSProperties = { fontSize: full ? 11.5 : 10.5, wordBreak: full ? "break-all" : undefined, whiteSpace: full ? undefined : "nowrap" };
  return (
    <span data-track="request_log.tx_hash" onClick={keepClick} style={{ display: "inline-flex", alignItems: "center", gap: 6, minWidth: 0, maxWidth: "100%" }}>
      {url
        ? <a data-track="request_log.explorer_link" className="gw-mono" href={url} target="_blank" rel="noopener noreferrer" title={`${hash} - on the chain's explorer`} style={{ ...style, color: "var(--info)", textDecoration: "none" }}>{text}{full ? "" : " ↗"}</a>
        : <span className="gw-mono" title={hash} style={{ ...style, color: "var(--text-3)" }}>{text}</span>}
      <CopyButton text={hash} />
    </span>
  );
}

/** "Logs ↗": the request's own lines on the Grafana logs board, a minute either side of it. Nothing without a Grafana. */
export function RequestLogsLink({ id, startMs, tookMs }: { id: string; startMs: number; tookMs: number | null }) {
  const grafana = useGrafanaUrl();
  if (!grafana) return null;
  return (
    <a data-track="request_log.grafana_logs_link" href={requestLogsHref(grafana, id, startMs, tookMs)} target="_blank" rel="noopener noreferrer"
      title="Every line the router wrote for this request, on the Grafana logs board"
      style={{ color: "var(--info)", fontWeight: 600, textDecoration: "none", whiteSpace: "nowrap" }}>
      Logs ↗
    </a>
  );
}

/** The look-up box both log lists carry: by Smart Router's ID for it, or its transaction hash. */
export function IdSearch({ onFind }: { onFind: (id: string) => void }) {
  const [draft, setDraft] = useState("");
  const id = draft.trim();
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (id) onFind(id); }} style={{ display: "flex", gap: 6 }}>
      <input aria-label="Request ID" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Request ID or tx hash"
        title="Smart Router's request ID, or a transaction's hash"
        className="gw-mono" style={{ ...filterSelectStyle, width: 172, fontSize: 12 }} />
      <button data-track="request_log.find_button" type="submit" disabled={!id} style={{ ...filterSelectStyle, cursor: id ? "pointer" : "default", color: id ? "var(--text)" : "var(--text-4)" }}>Find</button>
    </form>
  );
}

/** Where a looked-up request sits, above the list: what was looked up, its result, a way out. The body is the tab's own.
 *  `found`: the request's own ID, once read - the body names it, so the header doesn't repeat it. */
export function LookupFrame({ id, found, tag, onClose, children }: { id: string; found?: string; tag?: React.ReactNode; onClose: () => void; children: React.ReactNode }) {
  return (
    <div style={{ borderBottom: "1px solid var(--line)", background: "var(--bg-2)" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 16px" }}>
        <span style={{ fontSize: 12, fontWeight: 600, color: "var(--text-2)" }}>
          {found === id ? "Request found" : <>Looked up <span className="gw-mono">{id}</span></>}
        </span>
        {tag}
        <span style={{ flex: 1 }} />
        <button data-track="request_log.close_lookup" onClick={onClose} aria-label="Close" style={{ border: "none", background: "none", color: "var(--text-3)", cursor: "pointer", fontSize: 14, padding: 0, fontFamily: "inherit" }}>✕</button>
      </div>
      <div style={{ padding: "0 16px 12px", fontSize: 12 }}>{children}</div>
    </div>
  );
}

/** What a look-up couldn't read the value as, in words: the shapes it takes. */
export const LOOKUP_REFUSED = "Couldn't look this up: it isn't a request ID, a transaction hash or a caller's request ID (letters, digits and _ - . : + = @), or the API didn't answer.";

/** Several requests carry the value - a transaction sent again keeps its hash: the newest is shown. */
export function MatchesNote({ matches }: { matches?: number }) {
  if (!matches || matches < 2) return null;
  return <div style={{ fontSize: 12, color: "var(--text-4)" }}>{fmtComma(matches)} requests carry this value in the range read; this is the newest.</div>;
}

/**
 * A look-up that found nothing in the range it read - the month is one click,
 * never the default: it reads every line in it. An ID from smart-router
 * v1.6.1 on carries the second it was minted, and the look-up has read the
 * logs around it already, so it gets no month.
 */
export function NotFound({ id, rangeWords, wide, onWiden }: { id: string; rangeWords: string; wide: boolean; onWiden: () => void }) {
  const [minted] = useState(() => guidMintedSecond(id, Date.now() / 1000));
  return (
    <div style={{ color: "var(--text-4)", display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
      No request with this ID or hash in the router&apos;s logs {wide ? "of the last 30 days" : rangeWords}.
      {minted !== null ? (
        <span>Its ID dates it to <LocalTime t={minted * 1000} format="dateTime" />, and the logs around then don&apos;t have it either.</span>
      ) : !wide && (
        <button data-track="request_log.search_30_days" onClick={onWiden} style={{ border: "none", background: "none", color: "var(--info)", cursor: "pointer", padding: 0, fontSize: 12, fontWeight: 600, fontFamily: "inherit" }}>
          Search the last 30 days
        </button>
      )}
    </div>
  );
}

export const LOGS_UNREADABLE = "The router's logs can't be read, so a request can't be looked up. Set LOKI_URL on the API.";

/** Why a read of the router's logs came back empty-handed, in words. */
export function unreadableWords(reason: LogUnavailable | undefined): string {
  return reason === "unreachable"
    ? "The router's logs didn't answer in time. Try again, or a shorter range."
    : LOGS_UNREADABLE;
}

/** The ghost rows of both log tables - one shape, so a row landing replaces its ghost in place. */
export const LOG_SKEL_COLS: SkelCol[] = [{ w: 90 }, { w: "70%" }, { w: "85%" }, { w: 90 }, { w: 50, align: "right" }];

/** Ghosts under the last rows while "Load older" reads the next stretch, on the page they will land on. */
export function OlderRowsLoading({ show }: { show: boolean }) {
  return show ? <SkelRows rows={3} cols={LOG_SKEL_COLS} /> : null;
}

/** A line across a log table, under its header - what the list holds, or why it holds less. */
/** While a row is open the list holds still: it keeps the rows it showed when the row was opened
 *  (each updated while a read still has it), adds older ones as they load, and counts the newer ones
 *  instead of showing them. A poll used to shift the open row down the page, and off it - on a busy
 *  chain the newest 300 are all new within a minute. Closing it lets the list catch up. */
export function useHeldRows<T extends { guid: string; time: number }>(rows: T[], open: string | null) {
  const [snap, setSnap] = useState<T[] | null>(null);
  if (!open && snap) setSnap(null);
  // Not on an empty list: opening a row writes the URL, and the list reads afresh, empty for a moment.
  if (open && !snap && rows.length) setSnap(rows);
  if (!snap) return { rows, newCount: 0, showNew: () => {} };
  const live = new Map(rows.map((r) => [r.guid, r]));
  const inSnap = new Set(snap.map((r) => r.guid));
  const newestHeld = snap.reduce((m, r) => Math.max(m, r.time), 0);
  const oldestHeld = snap.reduce((m, r) => Math.min(m, r.time), Infinity);
  const held = [
    ...snap.map((r) => live.get(r.guid) ?? r),
    ...rows.filter((r) => !inSnap.has(r.guid) && r.time < oldestHeld),
  ];
  const showNew = () => {
    const openRow = held.find((r) => r.guid === open);
    setSnap(openRow && !live.has(openRow.guid) ? [...rows, openRow].sort((a, b) => b.time - a.time) : rows);
  };
  return { rows: held, newCount: rows.filter((r) => !inSnap.has(r.guid) && r.time > newestHeld).length, showNew };
}

/** Above a held list: how many arrived since a row was opened, and a way to show them. */
export function NewRowsStrip({ count, noun, onShow }: { count: number; noun: string; onShow: () => void }) {
  if (!count) return null;
  return (
    <LogStrip>
      {fmtComma(count)} new {count === 1 ? noun : `${noun}s`} ·{" "}
      <button data-track="request_log.show_new_rows" type="button" onClick={onShow} style={{ border: "none", background: "none", padding: 0, color: "var(--info)", fontSize: 11, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>Show</button>
    </LogStrip>
  );
}

export function LogStrip({ tone = "quiet", children }: { tone?: "quiet" | "warn"; children: React.ReactNode }) {
  return (
    <div role={tone === "warn" ? "status" : undefined} style={{
      padding: "8px 16px", borderBottom: "1px solid var(--line)", fontSize: 11, lineHeight: 1.5,
      color: tone === "warn" ? "var(--text-3)" : "var(--text-4)",
      background: tone === "warn" ? "var(--bg-2)" : undefined,
    }}>
      {children}
    </div>
  );
}

/** While the first read runs: a day of the router's lines can take Loki a while, and a silent shimmer reads as stuck. */
export function ReadingStrip({ show, rangeWords }: { show: boolean; rangeWords: string }) {
  if (!show) return null;
  return <LogStrip>Reading the router&apos;s logs {rangeWords} - a long range can take up to a minute.</LogStrip>;
}

/**
 * Rows a read found but couldn't read in full before Loki's timeout: they're
 * left out, and the list says how many, rather than the whole list failing.
 * `bound`: a chain or router filter is set, and the count was taken before it,
 * so some of these may be on other chains.
 */
export function UnreadStrip({ count, noun, bound, covers }: { count: number; noun: string; bound: boolean; covers?: string }) {
  if (count <= 0) return null;
  return (
    <LogStrip tone="warn">
      <span aria-hidden style={{ display: "inline-block", width: 6, height: 6, borderRadius: 999, background: "var(--warn)", marginRight: 8, verticalAlign: "middle" }} />
      <span style={{ color: "var(--warn)" }}>{bound ? "Up to " : ""}{fmtComma(count)} {noun}{count === 1 ? "" : "s"}</span> in this range didn&apos;t come back from the logs in time and {count === 1 ? "is" : "are"} left out{covers ? ` of ${covers}` : ""}.
      {" "}Refresh to try again, or pick a shorter range.
    </LogStrip>
  );
}

/** The most candidate chains a row names; past this it says how many, and `chainsTitle` lists them. */
const CHAIN_WORDS_MAX = 3;

/** A row's chain - or the chains it could be on, when its upstreams serve several. */
export function chainWords(row: { spec: string | null; specs?: string[] }): string {
  if (row.spec) return buildChainMetaByIndex(row.spec).name;
  if (!row.specs?.length) return "—";
  if (row.specs.length > CHAIN_WORDS_MAX) return `One of ${row.specs.length} chains`;
  return row.specs.map((s) => buildChainMetaByIndex(s).name).join(" or ");
}

/** The hover text of a row whose chain the logs don't name: every chain its upstreams serve. */
export function chainsTitle(row: { spec: string | null; specs?: string[] }): string | undefined {
  if (row.spec || !row.specs?.length) return undefined;
  return `The logs don't name this request's chain. Its providers serve ${row.specs.length === 1 ? "one" : `these ${row.specs.length}`}: ${row.specs.map((s) => buildChainMetaByIndex(s).name).join(", ")}`;
}

/** Enter and Space open a row, as a click does. */
export const onRowKey = (toggle: () => void) => (e: React.KeyboardEvent) => {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    toggle();
  }
};

/** A picked range still growing (it ends within the last minute): worth polling. */
export const rangeIsLive = (r: ExactRange | null) => !r || r.to > Date.now() - 60_000;

/** The sticky list header's height, as the card's `--list-head`, for the column headers stuck under it. */
export function useListHeadHeight(): [React.RefCallback<HTMLDivElement>, React.CSSProperties] {
  const [h, setH] = useState(0);
  const ref = useCallback((el: HTMLDivElement | null) => {
    if (!el) return;
    const ro = new ResizeObserver(() => setH(Math.floor(el.getBoundingClientRect().height)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, { ["--list-head" as string]: `${h}px` }];
}

/** A log list's header - its title, counts and filters - held under the page's top bar (`.gw-top`, 48 px) while the rows scroll.
 *  Its card must clip with `overflow: clip`, not `hidden`: `hidden` makes the card the scroll container and the header never sticks. */
export const stickyListHeader: React.CSSProperties = {
  position: "sticky", top: 48, zIndex: 4, background: "var(--surface)",
  padding: "12px 16px", borderBottom: "1px solid var(--line)", display: "grid", gap: 10,
};

export const filterSelectStyle: React.CSSProperties = { height: 30, padding: "0 8px", borderRadius: 4, border: "1px solid var(--line-2)", background: "var(--surface)", color: "var(--text)", fontSize: 12, fontFamily: "inherit", maxWidth: 320 };

/** A filter dropdown with the page's own chevron, 10 px in from the right as
 *  the text is from the left. The browser's arrow sat against the border, a
 *  different distance in each browser. */
export function FilterSelect({ style, disabled, usage, onChange, ...props }: React.SelectHTMLAttributes<HTMLSelectElement> & {
  /** Which list and filter this is, for the usage data (never the value picked). */
  usage?: { list: "errors" | "transactions"; filter: string };
}) {
  return (
    <span style={{ position: "relative", display: "inline-flex", alignItems: "center", maxWidth: style?.maxWidth }}>
      <select {...props} className="gw-select-fit" onChange={(e) => { if (usage) track("filter_use", usage); onChange?.(e); }} disabled={disabled} style={{ ...style, appearance: "none", WebkitAppearance: "none", paddingRight: 28, minWidth: 0 }} />
      <svg aria-hidden width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="var(--text-3)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"
        style={{ position: "absolute", right: 10, pointerEvents: "none", opacity: disabled ? 0.5 : 1 }}><polyline points="6 9 12 15 18 9" /></svg>
    </span>
  );
}

export function Pager({ page, pageCount, total, perPage, noun, onPage, more }: {
  page: number; pageCount: number; total: number; perPage: number; noun: string; onPage: (p: number) => void;
  /** Older rows the list hasn't read yet: a button to read them. */
  more?: { loading: boolean; failed?: boolean; onLoad: () => void } | null;
}) {
  if (pageCount <= 1 && !more) return null;
  const btn = (disabled: boolean): React.CSSProperties => ({ padding: "4px 12px", fontSize: 12, fontFamily: "inherit", borderRadius: 7, border: "1px solid var(--line)", background: "var(--bg-2)", color: disabled ? "var(--text-4)" : "var(--text-2)", cursor: disabled ? "default" : "pointer", opacity: disabled ? 0.5 : 1 });
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, padding: "10px 16px", borderTop: "1px solid var(--line)" }}>
      <span style={{ fontSize: 12, color: "var(--text-4)" }}>
        {total > 0 ? `${page * perPage + 1}-${Math.min((page + 1) * perPage, total)} of ${total} ${noun}` : ""}
      </span>
      <div style={{ display: "flex", gap: 6 }}>
        {more && (
          <button data-track="request_log.load_older" onClick={more.onLoad} disabled={more.loading} style={{ ...btn(more.loading), marginRight: 6 }}>
            {more.loading ? "Loading…" : more.failed ? "Couldn't load - try again" : "Load older"}
          </button>
        )}
        <button data-track="request_log.prev_page" onClick={() => onPage(Math.max(0, page - 1))} disabled={page === 0} style={btn(page === 0)}>Prev</button>
        <span style={{ fontSize: 12, color: "var(--text-3)", alignSelf: "center", minWidth: 54, textAlign: "center" }}>Page {page + 1} / {pageCount}</span>
        <button data-track="request_log.next_page" onClick={() => onPage(Math.min(pageCount - 1, page + 1))} disabled={page === pageCount - 1} style={btn(page === pageCount - 1)}>Next</button>
      </div>
    </div>
  );
}
