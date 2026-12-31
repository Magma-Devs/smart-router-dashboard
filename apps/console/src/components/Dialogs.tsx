"use client";

import { useState, type FormEvent } from "react";
import { FormError } from "@/components/auth/form-fields";
import { BusyButton } from "@/components/gateway/BusyButton";
import { Modal } from "@/components/gateway/Modal";

export const sentence = (err: unknown) => (err instanceof Error && err.message ? err.message : "That didn't work. Please try again.");

/** Runs one change at a time and keeps what went wrong next to the button. */
function useSend(send: () => Promise<unknown>, onDone: () => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      await send();
      onDone();
    } catch (err) {
      setError(sentence(err));
      setBusy(false);
    }
  };
  return { busy, error, go };
}

export function FormDialog({ title, action, ready, send, onClose, onDone, children }: {
  title: string; action: string; ready: boolean; send: () => Promise<unknown>; onClose: () => void; onDone: () => void; children: React.ReactNode;
}) {
  const { busy, error, go } = useSend(send, onDone);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (ready && !busy) void go();
  };
  return (
    <Modal open title={title} onClose={onClose}>
      <form onSubmit={submit}>
        <fieldset disabled={busy} className="cn-form">{children}</fieldset>
        <div style={{ marginTop: 10 }}><FormError message={error} /></div>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 14 }}>
          <button type="button" className="gw-btn" onClick={onClose}>Cancel</button>
          <BusyButton type="submit" className="gw-btn gw-btn--primary" busy={busy} busyLabel="Saving…" disabled={!ready}>{action}</BusyButton>
        </div>
      </form>
    </Modal>
  );
}

export function ConfirmDialog({ title, text, action, run, onClose, onDone }: {
  title: string; text: string; action: string; run: () => Promise<unknown>; onClose: () => void; onDone: () => void;
}) {
  const { busy, error, go } = useSend(run, onDone);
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
