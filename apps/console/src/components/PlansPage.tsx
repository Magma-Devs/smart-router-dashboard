"use client";

import { useState } from "react";
import { Field } from "@/components/auth/form-fields";
import { Skel } from "@/components/gateway/Skel";
import { useApi } from "@/hooks/use-api";
import { apiPost, apiSend } from "@/lib/api-client";
import { fmtComma } from "@/lib/format";
import { planInput, type Plan } from "~/lib/api";
import { FormDialog } from "./Dialogs";
import { LoadError } from "./LoadError";
import { POLL_MS } from "./UsageReport";

/** Staff: the plans, and which one a new customer gets. */
export function PlansPage() {
  const { data, error, mutate } = useApi<{ plans: Plan[] }>("/api/admin/plans", POLL_MS);
  const [open, setOpen] = useState<Plan | "new" | null>(null);
  const noDefault = data !== undefined && !data.plans.some((p) => p.isDefault);
  return (
    <div className="gw-page">
      <div className="cn-head">
        <h1 style={{ margin: 0 }}>Plans</h1>
        <button className="gw-btn gw-btn--primary" disabled={!data} onClick={() => setOpen("new")}>New plan</button>
      </div>
      {noDefault && <div className="cn-notice" role="alert">New customers cannot open an account until one plan is the default.</div>}
      {error && !data ? <LoadError error={error} /> : null}
      <section className="gw-card cn-section">
        <div className="cn-scroll">
          <table className="gw-table">
            <thead>
              <tr>
                <th>Plan</th><th className="cn-num">Requests a second</th><th className="cn-num">Requests a day</th>
                <th className="cn-num">Credits to start</th><th className="cn-num">Apps</th><th className="cn-num">Customers</th><th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {!data && !error && <tr><td><Skel w={90} /></td><td /><td /><td /><td /><td /><td /></tr>}
              {data?.plans.length === 0 && <tr><td colSpan={7}><div className="cn-empty">No plans yet.</div></td></tr>}
              {data?.plans.map((p) => (
                <tr key={p.id}>
                  <td style={{ fontWeight: 500 }}>{p.name} {p.isDefault && <span className="gw-tag" title="A new customer gets this plan">default</span>}</td>
                  <td className="cn-num">{fmtComma(p.requestsPerSecond)}</td>
                  <td className="cn-num">{fmtComma(p.requestsPerDay)}</td>
                  <td className="cn-num">{p.metered ? fmtComma(p.signupCredits) : "Not counted"}</td>
                  <td className="cn-num">{fmtComma(p.maxApps)}</td>
                  <td className="cn-num">{fmtComma(p.customers)}</td>
                  <td><div className="cn-actions"><button className="gw-btn gw-btn--ghost" onClick={() => setOpen(p)}>Edit</button></div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      {open && <PlanDialog plan={open === "new" ? null : open} first={data?.plans.length === 0} onClose={() => setOpen(null)} onDone={() => { setOpen(null); void mutate(); }} />}
    </div>
  );
}

function PlanDialog({ plan, first, onClose, onDone }: { plan: Plan | null; first: boolean; onClose: () => void; onDone: () => void }) {
  const [form, setForm] = useState({
    name: plan?.name ?? "",
    requestsPerSecond: plan?.requestsPerSecond.toString() ?? "",
    requestsPerDay: plan?.requestsPerDay.toString() ?? "",
    maxApps: plan?.maxApps.toString() ?? "5",
    signupCredits: plan?.signupCredits.toString() ?? "0",
    metered: plan?.metered ?? true,
    isDefault: plan?.isDefault ?? first,
  });
  const set = (field: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [field]: e.target.value }));
  const tick = (field: "metered" | "isDefault") => (e: { target: { checked: boolean } }) => setForm((f) => ({ ...f, [field]: e.target.checked }));
  const input = planInput(form, plan);
  return (
    <FormDialog title={plan ? `Edit ${plan.name}` : "New plan"} action="Save" ready={input !== null}
      send={() => (plan ? apiSend("PATCH", `/api/admin/plans/${plan.id}`, input) : apiPost("/api/admin/plans", input))} onClose={onClose} onDone={onDone}>
      {plan && plan.customers > 0 && (
        <p style={{ margin: 0, fontSize: 12.5, color: "var(--text-2)" }}>
          {plan.customers === 1 ? "One customer is" : `${fmtComma(plan.customers)} customers are`} on this plan and {plan.customers === 1 ? "gets" : "get"} the new limits within seconds.
        </p>
      )}
      <Field label="Name" value={form.name} maxLength={64} autoFocus onChange={set("name")} />
      <Field label="Requests a second" inputMode="numeric" value={form.requestsPerSecond} onChange={set("requestsPerSecond")} />
      <Field label="Requests a day" inputMode="numeric" value={form.requestsPerDay} onChange={set("requestsPerDay")} />
      <Field label="Apps a customer can make" inputMode="numeric" value={form.maxApps} onChange={set("maxApps")} />
      <label className="cn-check"><input type="checkbox" checked={form.metered} onChange={tick("metered")} /> Count credits. Keys stop when none are left.</label>
      {form.metered && <Field label="Credits a new customer starts with" inputMode="numeric" value={form.signupCredits} onChange={set("signupCredits")} />}
      <label className="cn-check">
        <input type="checkbox" checked={form.isDefault} disabled={plan?.isDefault} onChange={tick("isDefault")} />
        {plan?.isDefault ? "New customers get this plan. Make another plan the default to change it." : "New customers get this plan"}
      </label>
    </FormDialog>
  );
}
