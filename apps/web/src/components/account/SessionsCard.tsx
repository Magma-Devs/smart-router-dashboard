"use client";

import useSWR from "swr";
import { useState } from "react";
import { signOut } from "next-auth/react";
import { apiGet, apiSend } from "@/lib/api-client";
import { usageSignOut } from "@/lib/usage";
import { LocalTime } from "@/components/gateway/LocalTime";

interface SessionsResponse {
  sessions: Array<{
    id: string;
    client: string | null;
    ip: string | null;
    authMethod: string;
    createdAt: string;
    lastSeenAt: string;
    current: boolean;
  }>;
}

/** Where you are signed in, and the ability to cut any of it off. This is the
 *  screen that makes "I think someone else is in my account" actionable. */
export function SessionsCard() {
  const { data, error: loadError, mutate } = useSWR<SessionsResponse>("/api/account/sessions", apiGet, {
    refreshInterval: 30000,
  });
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function revoke(id: string) {
    setBusy(id);
    setError(null);
    try {
      await apiSend("DELETE", `/api/account/sessions/${id}`);
      await mutate();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not sign that device out.");
    } finally {
      setBusy(null);
    }
  }

  async function revokeAll() {
    setBusy("all");
    setError(null);
    try {
      await apiSend("DELETE", "/api/account/sessions");
      // This tab's api session is gone too, deliberately, so end the web
      // session with it. Its cookie is still valid, and the edge gate sends a
      // signed-in cookie from /login straight back to the dashboard.
      usageSignOut();
      await signOut({ redirectTo: "/login" });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not sign out everywhere.");
    } finally {
      setBusy(null);
    }
  }

  const sessions = data?.sessions ?? [];

  return (
    <div className="gw-card" style={{ marginBottom: 14 }}>
      <div className="gw-row" style={{ justifyContent: "space-between", marginBottom: 12 }}>
        <div style={{ fontSize: 13, fontWeight: 600 }}>Active sessions</div>
        {sessions.length > 1 && (
          <button data-track="account.sign_out_everywhere" className="gw-btn" style={{ fontSize: 11, padding: "4px 9px" }}
            disabled={busy === "all"} onClick={() => void revokeAll()}>
            Sign out everywhere
          </button>
        )}
      </div>
      <div style={{ display: "grid", gap: 7 }}>
        {sessions.map((s) => (
          <div key={s.id} className="gw-row" style={{
            padding: "10px 11px", borderRadius: 7, background: "var(--bg)",
            border: "1px solid " + (s.current ? "var(--info)" : "var(--line)"), gap: 10,
          }}>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 13, fontWeight: 500 }}>
                {s.client ?? "Unrecognized device"}
                {s.current && <span style={{ color: "var(--info)", fontWeight: 600 }}> · this device</span>}
              </div>
              <div className="gw-mono" style={{ fontSize: 11, color: "var(--text-3)", marginTop: 2 }}>
                {s.ip ? `${s.ip} · signed in` : "Signed in"} <LocalTime t={s.createdAt} format="relative" /> · seen{" "}
                <LocalTime t={s.lastSeenAt} format="relative" />
              </div>
            </div>
            {!s.current && (
              <button data-track="account.sign_out_device" className="gw-btn" style={{ fontSize: 11, padding: "4px 9px" }}
                disabled={busy === s.id} onClick={() => void revoke(s.id)}>
                Sign out
              </button>
            )}
          </div>
        ))}
      </div>
      {loadError && !data && (
        <div role="alert" style={{ fontSize: 12, color: "var(--err)" }}>
          Could not load your sessions: {loadError instanceof Error ? loadError.message : "request failed"}
        </div>
      )}
      {error && <div role="alert" style={{ fontSize: 12, color: "var(--err)", marginTop: 10 }}>{error}</div>}
    </div>
  );
}
