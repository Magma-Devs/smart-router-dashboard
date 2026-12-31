"use client";

import Link from "next/link";
import { useState } from "react";
import { Field } from "@/components/auth/form-fields";
import { CopyButton } from "@/components/gateway/CopyButton";
import { LocalTime } from "@/components/gateway/LocalTime";
import { Modal } from "@/components/gateway/Modal";
import { Skel } from "@/components/gateway/Skel";
import { useApi } from "@/hooks/use-api";
import { apiPost, apiSend } from "@/lib/api-client";
import { fmtComma } from "@/lib/format";
import { stoppedBecause, type CustomerRow, type Invite, type Plan } from "~/lib/api";
import { ConfirmDialog, FormDialog } from "./Dialogs";
import { LoadError } from "./LoadError";
import { POLL_MS } from "./UsageReport";

/** The link of an invitation, when no email carried it. Shown once. */
interface Sent { email: string; url?: string | undefined; failed?: boolean | undefined }
type Dialog = { kind: "invite" } | { kind: "revoke"; invite: Invite } | { kind: "sent"; sent: Sent } | null;

interface InviteAnswer { invite: Invite; url?: string; deliveryFallback?: boolean }
const sentFrom = (a: InviteAnswer): Dialog => ({ kind: "sent", sent: { email: a.invite.email, url: a.url, failed: a.deliveryFallback } });

/** Staff: every customer, most calls first. */
export function CustomersPage() {
  const { data, error } = useApi<{ customers: CustomerRow[] }>("/api/admin/customers", POLL_MS);
  const { data: plans } = useApi<{ plans: Plan[] }>("/api/admin/plans", POLL_MS);
  const { data: invited, mutate: readInvites } = useApi<{ invites: Invite[] }>("/api/team/invites", POLL_MS);
  const [search, setSearch] = useState("");
  const [dialog, setDialog] = useState<Dialog>(null);
  const wanted = search.trim().toLowerCase();
  const rows = data?.customers.filter((c) => c.email.toLowerCase().includes(wanted) || c.plan.toLowerCase().includes(wanted));
  const waiting = invited?.invites.filter((i) => i.state !== "revoked") ?? [];
  const noDefault = plans !== undefined && !plans.plans.some((p) => p.isDefault);
  const close = () => setDialog(null);

  return (
    <div className="gw-page">
      <div className="cn-head">
        <h1 style={{ margin: 0 }}>Customers</h1>
        <div className="cn-filters">
          <input className="gw-input" type="search" style={{ width: 220 }} aria-label="Search customers" placeholder="Email or plan" value={search} onChange={(e) => setSearch(e.target.value)} />
          <button className="gw-btn gw-btn--primary" onClick={() => setDialog({ kind: "invite" })}>Invite</button>
        </div>
      </div>
      {noDefault && (
        <div className="cn-notice" role="alert">
          <span>New customers cannot open an account: no plan is the default. <Link href="/plans" style={{ color: "var(--info)" }}>Set one in Plans</Link>.</span>
        </div>
      )}
      {error && !data ? <LoadError error={error} /> : null}

      <section className="gw-card cn-section">
        <div className="cn-scroll">
          <table className="gw-table">
            <thead>
              <tr>
                <th>Customer</th><th>Plan</th><th className="cn-num">Requests a second</th><th className="cn-num">Requests a day</th>
                <th className="cn-num">Credits left</th><th className="cn-num">Calls, 30 days</th>
              </tr>
            </thead>
            <tbody>
              {!data && !error && [0, 1, 2].map((i) => <tr key={i}><td><Skel w={180} /></td><td><Skel w={60} /></td><td /><td /><td /><td><Skel w={60} /></td></tr>)}
              {rows?.length === 0 && (
                <tr><td colSpan={6}><div className="cn-empty">{wanted ? "No customer matches." : "No customers yet. Invite the first one."}</div></td></tr>
              )}
              {rows?.map((c) => {
                const stopped = stoppedBecause(c);
                return (
                  <tr key={c.id}>
                    <td>
                      <Link href={`/customers/${c.id}`} style={{ color: "var(--text)", fontWeight: 500 }}>{c.email}</Link>{" "}
                      {stopped && <span className="gw-tag gw-tag--err">{stopped}</span>}
                    </td>
                    <td>{c.plan}{c.overridden && <span className="gw-tag" style={{ marginLeft: 6 }}>own limits</span>}</td>
                    <td className="cn-num">{fmtComma(c.requestsPerSecond)}</td>
                    <td className="cn-num">{fmtComma(c.requestsPerDay)}</td>
                    <td className="cn-num">{c.metered ? fmtComma(c.creditsAvailable) : "Not counted"}</td>
                    <td className="cn-num">{fmtComma(c.calls30d)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {waiting.length > 0 && (
        <section className="gw-card cn-section">
          <h2>Invited, not joined yet</h2>
          <div className="cn-scroll">
            <table className="gw-table">
              <thead><tr><th>Email</th><th>As</th><th>Link expires</th><th aria-label="Actions" /></tr></thead>
              <tbody>
                {waiting.map((i) => (
                  <tr key={i.id}>
                    <td>{i.email}</td>
                    <td>{i.role === "read_only" ? "Customer" : "Magma staff"}</td>
                    <td style={{ color: "var(--text-3)" }}>{i.state === "expired" ? "Expired" : <LocalTime t={i.expiresAt} format="date" />}</td>
                    <td>
                      <div className="cn-actions">
                        <Resend invite={i} onSent={(a) => { setDialog(sentFrom(a)); void readInvites(); }} />
                        <button className="gw-btn gw-btn--ghost gw-btn--danger" onClick={() => setDialog({ kind: "revoke", invite: i })}>Cancel invitation</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {dialog?.kind === "invite" && <InviteDialog onClose={close} onSent={(a) => { setDialog(sentFrom(a)); void readInvites(); }} />}
      {dialog?.kind === "revoke" && (
        <ConfirmDialog
          title={`Cancel the invitation of ${dialog.invite.email}?`}
          text="The link they were given stops working. You can invite them again."
          action="Cancel invitation"
          run={() => apiSend("DELETE", `/api/team/invites/${dialog.invite.id}`)}
          onClose={close}
          onDone={() => { close(); void readInvites(); }}
        />
      )}
      {dialog?.kind === "sent" && <SentDialog sent={dialog.sent} onClose={close} />}
    </div>
  );
}

function Resend({ invite, onSent }: { invite: Invite; onSent: (a: InviteAnswer) => void }) {
  const [state, setState] = useState<"idle" | "busy" | "failed">("idle");
  const send = async () => {
    setState("busy");
    try {
      onSent(await apiPost<InviteAnswer>(`/api/team/invites/${invite.id}/resend`, {}));
      setState("idle");
    } catch {
      setState("failed");
    }
  };
  return (
    <button className="gw-btn gw-btn--ghost" disabled={state === "busy"} onClick={() => void send()}>
      {state === "failed" ? "Not sent, try again" : "Send a new link"}
    </button>
  );
}

function InviteDialog({ onClose, onSent }: { onClose: () => void; onSent: (a: InviteAnswer) => void }) {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("read_only");
  return (
    <FormDialog
      title="Invite"
      action="Send invitation"
      ready={email.trim() !== ""}
      send={async () => onSent(await apiPost<InviteAnswer>("/api/team/invites", { email: email.trim(), role }))}
      onClose={onClose}
      onDone={() => {}}
    >
      <Field label="Email" type="email" value={email} autoFocus onChange={(e) => setEmail(e.target.value)} />
      <label className="cn-field">
        As
        <select className="cn-select" value={role} onChange={(e) => setRole(e.target.value)}>
          <option value="read_only">A customer: sees their own apps and usage</option>
          <option value="admin">Magma staff: sees and changes every customer</option>
        </select>
      </label>
    </FormDialog>
  );
}

function SentDialog({ sent, onClose }: { sent: Sent; onClose: () => void }) {
  return (
    <Modal open title="Invitation created" dismissible={!sent.url} onClose={onClose} footer={<button className="gw-btn gw-btn--primary" onClick={onClose}>Done</button>}>
      {sent.url ? (
        <div style={{ display: "grid", gap: 10, fontSize: 13, lineHeight: 1.6 }}>
          <p style={{ margin: 0 }}>
            {sent.failed ? <strong>The email could not be sent. </strong> : null}
            Give this link to {sent.email} yourself. It works once and is not shown again.
          </p>
          <span className="cn-key"><code>{sent.url}</code><CopyButton text={sent.url} label="Copy" /></span>
        </div>
      ) : (
        <p style={{ margin: 0, fontSize: 13 }}>We emailed {sent.email} a link to join.</p>
      )}
    </Modal>
  );
}
