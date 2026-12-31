"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { Field } from "@/components/auth/form-fields";
import { LocalTime } from "@/components/gateway/LocalTime";
import { Skel } from "@/components/gateway/Skel";
import { useApi } from "@/hooks/use-api";
import { apiPost, apiSend } from "@/lib/api-client";
import { fmtComma } from "@/lib/format";
import { eventWords, limitsChange, limitsForm, stoppedBecause, typedNumber, type App, type Customer, type Plan } from "~/lib/api";
import { ConfirmDialog, FormDialog } from "./Dialogs";
import { LoadError } from "./LoadError";
import { Card, POLL_MS, UsageReport } from "./UsageReport";

type Dialog = { kind: "limits" | "credits" | "hold" | "release" } | { kind: "block" | "unblock"; app: App } | null;

/** Staff: one customer. Their keys are on no staff route. */
export function CustomerPage() {
  const { id } = useParams<{ id: string }>();
  const path = `/api/admin/customers/${encodeURIComponent(id)}`;
  const { data: customer, error, mutate } = useApi<Customer>(path, POLL_MS);
  const { data: plans } = useApi<{ plans: Plan[] }>("/api/admin/plans", POLL_MS);
  const [dialog, setDialog] = useState<Dialog>(null);
  const close = () => setDialog(null);
  const done = () => { close(); void mutate(); };

  if (error && !customer) return <div className="gw-page"><Back /><LoadError error={error} /></div>;
  const stopped = customer && stoppedBecause({ ...customer, metered: customer.credits.metered, creditsAvailable: customer.credits.available });
  return (
    <div className="gw-page">
      <Back />
      <UsageReport
        base={`${path}/usage`}
        title={<h1 style={{ margin: 0, overflowWrap: "anywhere" }}>{customer?.email ?? <Skel w={240} />}</h1>}
        apps={customer?.apps}
        notice={
          <>
            {stopped && (
              <div className="cn-notice" role="alert">
                <span><strong>{stopped}.</strong> Their keys do not work.{customer.suspended && customer.suspendedReason ? ` Reason: ${customer.suspendedReason}` : ""}</span>
              </div>
            )}
            {customer && (
              <div className="cn-filters" style={{ marginBottom: "var(--gap-card)" }}>
                <button className="gw-btn" disabled={!plans} onClick={() => setDialog({ kind: "limits" })}>Change plan or limits</button>
                <button className="gw-btn" onClick={() => setDialog({ kind: "credits" })}>Add credits</button>
                {customer.suspended
                  ? <button className="gw-btn" onClick={() => setDialog({ kind: "release" })}>Take off hold</button>
                  : <button className="gw-btn gw-btn--danger" onClick={() => setDialog({ kind: "hold" })}>Put on hold</button>}
              </div>
            )}
          </>
        }
        cards={
          <>
            {customer?.credits.metered !== false && <Card label="Credits left" value={customer && fmtComma(customer.credits.available)} />}
            <Card
              label="Plan"
              value={customer?.plan.name}
              note={customer && <>
                {fmtComma(customer.limits.requestsPerSecond)} requests a second, {fmtComma(customer.limits.requestsPerDay)} a day
                {(customer.override.requestsPerSecond ?? customer.override.requestsPerDay) !== null && " (own limits)"}
              </>}
            />
          </>
        }
        never={<><strong>No calls yet</strong>This customer has not used a key.</>}
      />

      {customer && (
        <>
          <section className="gw-card cn-section">
            <h2>Apps and keys</h2>
            <div className="cn-scroll">
              <table className="gw-table">
                <thead><tr><th>App</th><th>Created</th><th>Key replaced</th><th aria-label="Actions" /></tr></thead>
                <tbody>
                  {customer.apps.length === 0 && <tr><td colSpan={4}><div className="cn-empty">No apps.</div></td></tr>}
                  {customer.apps.map((app) => (
                    <tr key={app.id}>
                      <td style={{ fontWeight: 500 }}>{app.name} {app.blocked && <span className="gw-tag gw-tag--err">Blocked</span>}</td>
                      <td style={{ color: "var(--text-3)" }}><LocalTime t={app.createdAt} format="date" /></td>
                      <td style={{ color: "var(--text-3)" }}>{app.keyReplacedAt ? <LocalTime t={app.keyReplacedAt} format="date" /> : "Never"}</td>
                      <td>
                        <div className="cn-actions">
                          {app.blocked
                            ? <button className="gw-btn gw-btn--ghost" onClick={() => setDialog({ kind: "unblock", app })}>Unblock</button>
                            : <button className="gw-btn gw-btn--ghost gw-btn--danger" onClick={() => setDialog({ kind: "block", app })}>Block</button>}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
          {customer.events.length > 0 && (
            <section className="gw-card cn-section">
              <h2>History</h2>
              <div className="cn-scroll">
                <table className="gw-table">
                  <thead><tr><th>When</th><th>What</th><th>Who</th></tr></thead>
                  <tbody>
                    {customer.events.map((e, i) => (
                      <tr key={`${e.at} ${i}`}>
                        <td style={{ color: "var(--text-3)", whiteSpace: "nowrap" }}><LocalTime t={e.at} format="relative" /></td>
                        <td style={{ whiteSpace: "normal", overflowWrap: "anywhere", minWidth: 240 }}>{eventWords(e, plans?.plans ?? [], customer.apps)}</td>
                        <td>{e.by === customer.email ? "Customer" : e.by}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </>
      )}

      {customer && dialog?.kind === "limits" && plans && <LimitsDialog customer={customer} plans={plans.plans} path={path} onClose={close} onDone={done} />}
      {customer && dialog?.kind === "credits" && <CreditsDialog customer={customer} path={path} onClose={close} onDone={done} />}
      {customer && dialog?.kind === "hold" && (
        <ReasonDialog title={`Put ${customer.email} on hold?`} text="All their keys stop working within seconds. They can still sign in and see their usage." action="Put on hold"
          send={(suspendedReason) => apiSend("PATCH", path, { suspended: true, suspendedReason })} onClose={close} onDone={done} />
      )}
      {customer && dialog?.kind === "release" && (
        <ConfirmDialog title={`Take ${customer.email} off hold?`} text="Their keys work again within seconds." action="Take off hold"
          run={() => apiSend("PATCH", path, { suspended: false })} onClose={close} onDone={done} />
      )}
      {dialog?.kind === "block" && (
        <ReasonDialog title={`Block ${dialog.app.name}?`} text="This app's key stops working within seconds. The customer's other apps keep working." action="Block"
          send={(reason) => apiSend("PATCH", `/api/admin/apps/${dialog.app.id}`, { blocked: true, ...(reason ? { reason } : {}) })} onClose={close} onDone={done} />
      )}
      {dialog?.kind === "unblock" && (
        <ConfirmDialog title={`Unblock ${dialog.app.name}?`} text="Its key works again within seconds." action="Unblock"
          run={() => apiSend("PATCH", `/api/admin/apps/${dialog.app.id}`, { blocked: false })} onClose={close} onDone={done} />
      )}
    </div>
  );
}

const Back = () => <Link href="/customers" style={{ display: "inline-block", fontSize: 12.5, color: "var(--text-3)", marginBottom: 10 }}>All customers</Link>;

interface DialogProps { onClose: () => void; onDone: () => void }

function LimitsDialog({ customer, plans, path, ...rest }: { customer: Customer; plans: Plan[]; path: string } & DialogProps) {
  const [form, setForm] = useState(() => limitsForm(customer));
  const set = (field: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [field]: e.target.value }));
  const plan = plans.find((p) => p.id === form.planId);
  const change = limitsChange(customer, form);
  return (
    <FormDialog title="Plan and limits" action="Save" ready={change !== null} send={() => apiSend("PATCH", path, change)} {...rest}>
      <label className="cn-field">
        Plan
        <select className="cn-select" value={form.planId} onChange={set("planId")}>
          {plans.filter((p) => !p.archivedAt || p.id === customer.plan.id).map((p) => (
            <option key={p.id} value={p.id}>{p.name}: {fmtComma(p.requestsPerSecond)} a second, {fmtComma(p.requestsPerDay)} a day</option>
          ))}
        </select>
      </label>
      <Field label="Requests a second" inputMode="numeric" value={form.requestsPerSecond} placeholder={plan && `${fmtComma(plan.requestsPerSecond)} (the plan's)`} onChange={set("requestsPerSecond")} />
      <Field label="Requests a day" inputMode="numeric" value={form.requestsPerDay} placeholder={plan && `${fmtComma(plan.requestsPerDay)} (the plan's)`} onChange={set("requestsPerDay")}
        hint="A limit set here wins over the plan's, on any plan. Leave it empty for the plan's." />
      <Field label="Note for staff" value={form.note} maxLength={500} onChange={set("note")} />
    </FormDialog>
  );
}

function CreditsDialog({ customer, path, ...rest }: { customer: Customer; path: string } & DialogProps) {
  const [text, setText] = useState("");
  const [note, setNote] = useState("");
  const amount = typedNumber(text);
  const ready = amount !== null && amount !== 0 && Math.abs(amount) <= 1e12 && note.trim() !== "";
  return (
    <FormDialog title="Add credits" action={amount !== null && amount < 0 ? "Take credits back" : "Add credits"} ready={ready}
      send={() => apiPost(`${path}/credits`, { credits: amount, note: note.trim() })} {...rest}>
      <Field label="Credits" inputMode="text" value={text} autoFocus onChange={(e) => setText(e.target.value)}
        hint={amount ? `Leaves ${fmtComma(customer.credits.available + amount)}.` : `${fmtComma(customer.credits.available)} left now. A number below zero takes some back.`} />
      <Field label="Why" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
      {!customer.credits.metered && <p style={{ margin: 0, fontSize: 12, color: "var(--text-3)" }}>This plan does not count credits, so they change nothing until the customer moves to one that does.</p>}
    </FormDialog>
  );
}

function ReasonDialog({ title, text, action, send, ...rest }: { title: string; text: string; action: string; send: (reason: string | null) => Promise<unknown> } & DialogProps) {
  const [reason, setReason] = useState("");
  return (
    <FormDialog title={title} action={action} ready send={() => send(reason.trim() || null)} {...rest}>
      <p style={{ margin: 0, fontSize: 13, color: "var(--text-2)", lineHeight: 1.6 }}>{text}</p>
      <Field label="Reason, for staff" value={reason} maxLength={500} autoFocus onChange={(e) => setReason(e.target.value)} />
    </FormDialog>
  );
}
