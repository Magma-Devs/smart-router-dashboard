"use client";

import { useState, type FormEvent } from "react";
import { buildChainMetaByIndex } from "@sr/shared";
import { Field, FormError } from "@/components/auth/form-fields";
import { BusyButton } from "@/components/gateway/BusyButton";
import { ChainBadge } from "@/components/gateway/ChainBadge";
import { CopyButton } from "@/components/gateway/CopyButton";
import { LocalTime } from "@/components/gateway/LocalTime";
import { Modal } from "@/components/gateway/Modal";
import { Skel } from "@/components/gateway/Skel";
import { useApi } from "@/hooks/use-api";
import { apiGet, apiPost, apiSend } from "@/lib/api-client";
import { example, type App, type Endpoint, type Me } from "~/lib/api";
import { LoadError } from "./LoadError";

type Dialog = { kind: "new" } | { kind: "rename" | "replace" | "delete"; app: App } | null;

const sentence = (err: unknown) => (err instanceof Error && err.message ? err.message : "That didn't work. Please try again.");

/** The customer's apps, one key each, and where to send a request. */
export function AppsPage() {
  const { data, error, mutate } = useApi<{ apps: App[] }>("/api/console/apps", 60_000);
  const { data: me, mutate: readMe } = useApi<Me>("/api/console/me", 60_000);
  const { data: where } = useApi<{ endpoints: Endpoint[] }>("/api/console/endpoints", 0);
  const [dialog, setDialog] = useState<Dialog>(null);
  // Kept by app and only while the page is open.
  const [shown, setShown] = useState<Record<string, string>>({});
  const full = me !== undefined && me.apps.count >= me.apps.max;

  const done = () => {
    setDialog(null);
    void mutate();
    void readMe();
  };
  const show = (app: App, key: string | null) =>
    setShown((s) => {
      const { [app.id]: _, ...rest } = s;
      return key === null ? rest : { ...rest, [app.id]: key };
    });

  return (
    <div className="gw-page">
      <div className="cn-head">
        <div>
          <h1 style={{ margin: 0 }}>Apps and keys</h1>
        </div>
        <button className="gw-btn gw-btn--primary" disabled={!me || full} onClick={() => setDialog({ kind: "new" })}>New app</button>
      </div>
      {full && (
        <p style={{ fontSize: 12.5, color: "var(--text-3)", margin: "-8px 0 16px" }}>
          Your plan allows {me.apps.max} apps. Delete one to make another.
        </p>
      )}
      {error && !data ? <LoadError error={error} /> : null}

      <section className="gw-card cn-section">
        <div className="cn-scroll">
          <table className="gw-table">
            <thead><tr><th>App</th><th>Key</th><th>Created</th><th aria-label="Actions" /></tr></thead>
            <tbody>
              {!data && !error && <tr><td><Skel w={120} /></td><td><Skel w={260} /></td><td><Skel w={80} /></td><td /></tr>}
              {data?.apps.length === 0 && <tr><td colSpan={4}><div className="cn-empty">You have no apps. Make one to get a key.</div></td></tr>}
              {data?.apps.map((app) => (
                <tr key={app.id}>
                  <td style={{ fontWeight: 500 }}>
                    {app.name} {app.blocked && <span className="gw-tag gw-tag--err" title="Please contact support.">Blocked</span>}
                  </td>
                  <td><KeyCell app={app} value={shown[app.id]} onShow={(key) => show(app, key)} /></td>
                  <td style={{ color: "var(--text-3)", whiteSpace: "nowrap" }}><LocalTime t={app.createdAt} format="date" /></td>
                  <td>
                    <div className="cn-actions">
                      <button className="gw-btn gw-btn--ghost" onClick={() => setDialog({ kind: "rename", app })}>Rename</button>
                      <button className="gw-btn gw-btn--ghost" onClick={() => setDialog({ kind: "replace", app })}>Replace key</button>
                      <button className="gw-btn gw-btn--ghost gw-btn--danger" onClick={() => setDialog({ kind: "delete", app })}>Delete</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <Endpoints list={where?.endpoints} />

      {dialog?.kind === "new" && <NameDialog title="New app" action="Create" onClose={() => setDialog(null)} onDone={done} send={(name) => apiPost("/api/console/apps", { name })} />}
      {dialog?.kind === "rename" && (
        <NameDialog title="Rename app" action="Save" initial={dialog.app.name} onClose={() => setDialog(null)} onDone={done}
          send={(name) => apiSend("PATCH", `/api/console/apps/${dialog.app.id}`, { name })} />
      )}
      {dialog?.kind === "replace" && (
        <ConfirmDialog
          title={`Replace the key of ${dialog.app.name}?`}
          text="The current key stops working within seconds. Anything that uses it fails until you give it the new one."
          action="Replace key"
          onClose={() => setDialog(null)}
          run={async () => {
            const { key } = await apiPost<{ key: string }>(`/api/console/apps/${dialog.app.id}/key/replace`, {});
            show(dialog.app, key);
          }}
          onDone={done}
        />
      )}
      {dialog?.kind === "delete" && (
        <ConfirmDialog
          title={`Delete ${dialog.app.name}?`}
          text="Its key stops working within seconds and cannot be brought back. Its past usage stays on the Usage page."
          action="Delete app"
          onClose={() => setDialog(null)}
          run={() => apiSend("DELETE", `/api/console/apps/${dialog.app.id}`)}
          onDone={done}
        />
      )}
    </div>
  );
}

function KeyCell({ app, value, onShow }: { app: App; value: string | undefined; onShow: (key: string | null) => void }) {
  const [failed, setFailed] = useState<string | null>(null);
  const show = async () => {
    setFailed(null);
    try {
      onShow((await apiGet<{ key: string }>(`/api/console/apps/${app.id}/key`)).key);
    } catch (err) {
      setFailed(sentence(err));
    }
  };
  if (failed) return <span role="alert" style={{ color: "var(--err)", fontSize: 12 }}>{failed}</span>;
  return (
    <span className="cn-key">
      <code>{value ?? "sr_••••••••••••••••"}</code>
      {value ? (
        <>
          <CopyButton text={value} label="Copy" />
          <button className="gw-btn gw-btn--ghost" style={{ padding: "3px 7px", fontSize: 11 }} onClick={() => onShow(null)}>Hide</button>
        </>
      ) : (
        <button className="gw-btn gw-btn--ghost" style={{ padding: "3px 7px", fontSize: 11 }} onClick={() => void show()} aria-label={`Show the key of ${app.name}`}>Show</button>
      )}
    </span>
  );
}

function Endpoints({ list }: { list: Endpoint[] | undefined }) {
  if (!list || list.length === 0) return null;
  const code = example(list.find((e) => e.interface === "jsonrpc" && buildChainMetaByIndex(e.chain).family === "evm"));
  return (
    <>
      <section className="gw-card cn-section">
        <h2>Addresses</h2>
        <div className="cn-scroll">
          <table className="gw-table">
            <thead><tr><th>Chain</th><th>Interface</th><th>Address</th></tr></thead>
            <tbody>
              {list.map((e) => (
                <tr key={`${e.chain} ${e.interface} ${e.url}`}>
                  <td><span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><ChainBadge spec={e.chain} size={18} /> {buildChainMetaByIndex(e.chain).name}</span></td>
                  <td>{e.interface}</td>
                  <td><span className="cn-key"><code>{e.url}</code><CopyButton text={e.url} label="Copy" /></span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      {code && (
        <section className="gw-card cn-section">
          <h2 className="gw-row" style={{ justifyContent: "space-between" }}>Your first request <CopyButton text={code} label="Copy" /></h2>
          <pre className="cn-code">{code}</pre>
        </section>
      )}
    </>
  );
}

function NameDialog({ title, action, initial = "", send, onClose, onDone }: {
  title: string; action: string; initial?: string; send: (name: string) => Promise<unknown>; onClose: () => void; onDone: () => void;
}) {
  const [name, setName] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await send(name.trim());
      onDone();
    } catch (err) {
      setError(sentence(err));
      setBusy(false);
    }
  };
  return (
    <Modal open title={title} onClose={onClose}>
      <form onSubmit={(e) => void submit(e)} style={{ display: "grid", gap: 14 }}>
        <Field label="Name" value={name} maxLength={80} autoFocus readOnly={busy} onChange={(e) => setName(e.target.value)} />
        <FormError message={error} />
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <button type="button" className="gw-btn" onClick={onClose}>Cancel</button>
          <BusyButton type="submit" className="gw-btn gw-btn--primary" busy={busy} busyLabel="Saving…" disabled={!name.trim()}>{action}</BusyButton>
        </div>
      </form>
    </Modal>
  );
}

function ConfirmDialog({ title, text, action, run, onClose, onDone }: {
  title: string; text: string; action: string; run: () => Promise<unknown>; onClose: () => void; onDone: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      await run();
      onDone();
    } catch (err) {
      setError(sentence(err));
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      title={title}
      onClose={onClose}
      footer={
        <>
          <button className="gw-btn" onClick={onClose}>Cancel</button>
          <BusyButton className="gw-btn gw-btn--danger" busy={busy} busyLabel="Working…" onClick={() => void go()}>{action}</BusyButton>
        </>
      }
    >
      <p style={{ margin: 0, fontSize: 13, color: "var(--text-2)", lineHeight: 1.6 }}>{text}</p>
      <div style={{ marginTop: 10 }}><FormError message={error} /></div>
    </Modal>
  );
}
