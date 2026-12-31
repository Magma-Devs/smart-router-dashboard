"use client";

import Link from "next/link";
import { useState } from "react";
import { buildChainMetaByIndex } from "@sr/shared";
import { ChainBadge } from "@/components/gateway/ChainBadge";
import { ChartLegend, ColumnChart } from "@/components/gateway/charts";
import { LocalTime } from "@/components/gateway/LocalTime";
import { Skel, SkelValue } from "@/components/gateway/Skel";
import { useApi } from "@/hooks/use-api";
import { barWords, timeTicks } from "@/lib/chart-time";
import { fmtComma, fmtMs } from "@/lib/format";
import { failedShare, fmtShare, usagePath, WINDOWS, type App, type Me, type Usage, type UsageWindow } from "~/lib/api";
import { LoadError } from "./LoadError";

const WINDOW_WORDS: Record<UsageWindow, string> = { "24h": "24 hours", "7d": "7 days", "30d": "30 days" };
/** Usage moves every few minutes, so it is read once a minute. */
const POLL_MS = 60_000;

/** The signed-in customer's own usage. */
export function UsagePage() {
  const [window, setWindow] = useState<UsageWindow>("24h");
  const [app, setApp] = useState("");
  const [chain, setChain] = useState("");
  const { data: me, error: meError } = useApi<Me>("/api/console/me", POLL_MS);
  const { data: apps } = useApi<{ apps: App[] }>("/api/console/apps", POLL_MS);
  // One scope's numbers under another's filters would mislead.
  const { data: usage, error } = useApi<Usage>(usagePath(window, app, chain), POLL_MS, { keepPreviousData: false });
  // What the filters offer: everything used in 30 days, whatever is picked now.
  const { data: all } = useApi<Usage>(usagePath("30d", "", ""), POLL_MS);

  const filtered = app !== "" || chain !== "";
  const deleted = all?.byApp.filter((a) => a.deleted) ?? [];
  const never = all !== undefined && all.totals.calls === 0 && !filtered;

  return (
    <div className="gw-page">
      <div className="cn-head">
        <h1 style={{ margin: 0 }}>Usage</h1>
        <div className="cn-filters">
          <select className="cn-select" aria-label="App" value={app} onChange={(e) => setApp(e.target.value)}>
            <option value="">All apps</option>
            {apps?.apps.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            {deleted.map((a) => <option key={a.id} value={a.id}>{a.name} (deleted)</option>)}
          </select>
          <select className="cn-select" aria-label="Chain" value={chain} onChange={(e) => setChain(e.target.value)}>
            <option value="">All chains</option>
            {all?.byChain.map((c) => <option key={c.chain} value={c.chain}>{buildChainMetaByIndex(c.chain).name}</option>)}
          </select>
          <div className="gw-segctl" role="group" aria-label="Period">
            {WINDOWS.map((w) => (
              <button key={w} className={w === window ? "on" : undefined} aria-pressed={w === window} onClick={() => setWindow(w)}>
                {WINDOW_WORDS[w]}
              </button>
            ))}
          </div>
        </div>
      </div>

      <AccountNotice me={me} />
      {(error ?? meError) && !usage ? <LoadError error={error ?? meError} /> : null}

      <div className="cn-cards">
        <Card label="Calls" value={usage && fmtComma(usage.totals.calls)} />
        <Card
          label="Failed calls"
          value={usage && fmtShare(failedShare(usage.totals))}
          note={usage && usage.totals.failedCalls > 0 ? `${fmtComma(usage.totals.failedCalls)} calls` : undefined}
        />
        <Card
          label="Response time"
          value={usage && fmtMs(usage.totals.latencyP95Ms)}
          note={usage && usage.totals.latencyP95Ms !== null ? "95% of requests are faster" : undefined}
        />
        {me?.credits.metered !== false && (
          <Card label="Credits left" value={me && fmtComma(Math.max(0, me.credits.available))} note="One call is one credit" />
        )}
        <Card
          label="Your plan"
          value={me?.plan.name}
          note={me && `${fmtComma(me.plan.requestsPerSecond)} requests a second, ${fmtComma(me.plan.requestsPerDay)} a day`}
        />
      </div>

      {never ? (
        <div className="gw-card cn-empty">
          <strong>No calls yet</strong>
          Copy a key from <Link href="/apps" style={{ color: "var(--info)" }}>Apps and keys</Link> and send your first request.
          It shows here within a few minutes.
        </div>
      ) : (
        <>
          <Calls usage={usage} />
          <div className="cn-split">
            <Breakdown
              title="Chains"
              loading={!usage}
              rows={usage?.byChain.map((c) => ({
                key: c.chain,
                name: <><ChainBadge spec={c.chain} size={18} /> {buildChainMetaByIndex(c.chain).name}</>,
                calls: c.calls,
                extra: fmtShare(failedShare(c)),
              }))}
              extra="Failed"
            />
            <Breakdown
              title="Methods"
              loading={!usage}
              rows={usage?.byMethod.map((m) => ({
                key: m.method,
                name: m.method === "other" ? "All other methods" : <span className="gw-mono" style={{ fontSize: 12 }}>{m.method}</span>,
                calls: m.calls,
              }))}
            />
            <Breakdown
              title="Apps"
              loading={!usage}
              rows={usage?.byApp.map((a) => ({
                key: a.id,
                name: <>{a.name}{a.deleted && <span className="gw-tag">deleted</span>}</>,
                calls: a.calls,
                extra: fmtShare(failedShare(a)),
              }))}
              extra="Failed"
            />
          </div>
        </>
      )}
      {usage?.countedAt && (
        <p style={{ fontSize: 12, color: "var(--text-3)", margin: "14px 0 0" }}>
          Last counted <LocalTime t={usage.countedAt} format="relative" />.
        </p>
      )}
    </div>
  );
}

/** Said only when calls are being refused. */
function AccountNotice({ me }: { me: Me | undefined }) {
  if (!me) return null;
  const text = me.suspended
    ? "Your account is on hold, so your keys do not work. Please contact support."
    : me.credits.metered && me.credits.available <= 0
      ? "You have no credits left, so your keys do not work."
      : null;
  return text ? <div className="cn-notice" role="alert">{text}</div> : null;
}

function Card({ label, value, note }: { label: string; value: string | undefined; note?: string | undefined }) {
  return (
    <div className="gw-card">
      <div className="cn-card__label">{label}</div>
      <div className="cn-card__value gw-tnum">{value ?? <SkelValue />}</div>
      {note && <div className="cn-card__note">{note}</div>}
    </div>
  );
}

function Calls({ usage }: { usage: Usage | undefined }) {
  const stepSec = usage?.step === "day" ? 86_400 : 3_600;
  const starts = usage?.series.map((p) => Date.parse(p.at) / 1000) ?? [];
  const ends = starts.map((t) => t + stepSec);
  const domain: [number, number] | undefined = starts.length ? [starts[0]!, ends.at(-1)!] : undefined;
  const failed = usage?.series.map((p) => p.failedCalls) ?? [];
  const answered = usage?.series.map((p) => p.calls - p.failedCalls) ?? [];
  const asOf = usage ? Date.parse(usage.to) / 1000 : 0;
  return (
    <section className="gw-card" style={{ marginBottom: "var(--gap-card)" }}>
      <div className="gw-row" style={{ justifyContent: "space-between", marginBottom: 12 }}>
        <h2 style={{ fontSize: 13, fontWeight: 600, margin: 0 }}>Calls {usage?.step === "day" ? "per day" : "per hour"}</h2>
        {failed.some((n) => n > 0) && (
          <ChartLegend items={[{ label: "Answered", color: "var(--info)", square: true }, { label: "Failed", color: "var(--err)", square: true }]} />
        )}
      </div>
      {!usage ? <Skel h={220} /> : usage.totals.calls === 0 ? (
        <div className="cn-empty" style={{ height: 220, display: "grid", placeContent: "center" }}>No calls in this period.</div>
      ) : (
        <ColumnChart
          id={`calls-${usage.window}`}
          height={220}
          integerY
          stacks={[
            { name: "Answered", values: answered, color: "var(--info)" },
            { name: "Failed", values: failed, color: "var(--err)" },
          ]}
          xs={ends}
          barSpan={stepSec}
          xDomain={domain}
          xTicks={timeTicks(domain)}
          padR={12}
          tooltip={(i) => (
            <>
              <div style={{ color: "var(--text-3)", marginBottom: 6 }}>{barWords(ends[i]!, stepSec, asOf)}</div>
              <div>{fmtComma(usage.series[i]!.calls)} calls</div>
              {failed[i]! > 0 && <div style={{ color: "var(--err)" }}>{fmtComma(failed[i]!)} failed</div>}
            </>
          )}
        />
      )}
    </section>
  );
}

interface Row {
  key: string;
  name: React.ReactNode;
  calls: number;
  extra?: string;
}

function Breakdown({ title, rows, extra, loading }: { title: string; rows: Row[] | undefined; extra?: string; loading: boolean }) {
  return (
    <section className="gw-card cn-section">
      <h2>{title}</h2>
      {rows?.length === 0 ? <div className="cn-empty">No calls in this period.</div> : (
        <div className="cn-scroll">
          <table className="gw-table">
            <thead>
              <tr>
                <th>Name</th>
                <th className="cn-num">Calls</th>
                {extra && <th className="cn-num">{extra}</th>}
              </tr>
            </thead>
            <tbody>
              {loading ? [0, 1, 2].map((i) => (
                <tr key={i}><td><Skel w={120} /></td><td><Skel w={50} /></td>{extra && <td><Skel w={40} /></td>}</tr>
              )) : rows?.map((r) => (
                <tr key={r.key}>
                  <td><span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>{r.name}</span></td>
                  <td className="cn-num">{fmtComma(r.calls)}</td>
                  {extra && <td className="cn-num">{r.extra}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
