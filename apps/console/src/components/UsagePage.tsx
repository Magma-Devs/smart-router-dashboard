"use client";

import Link from "next/link";
import { useApi } from "@/hooks/use-api";
import { fmtComma } from "@/lib/format";
import type { App, Me } from "~/lib/api";
import { LoadError } from "./LoadError";
import { Card, POLL_MS, UsageReport } from "./UsageReport";

/** The signed-in customer's own usage. */
export function UsagePage() {
  const { data: me, error } = useApi<Me>("/api/console/me", POLL_MS);
  const { data: apps } = useApi<{ apps: App[] }>("/api/console/apps", POLL_MS);
  return (
    <div className="gw-page">
      <UsageReport
        base="/api/console/usage"
        title={<h1 style={{ margin: 0 }}>Usage</h1>}
        apps={apps?.apps}
        notice={<><AccountNotice me={me} />{error && !me ? <LoadError error={error} /> : null}</>}
        cards={
          <>
            {me?.credits.metered !== false && (
              <Card label="Credits left" value={me && fmtComma(Math.max(0, me.credits.available))} note="One call is one credit" />
            )}
            <Card
              label="Your plan"
              value={me?.plan.name}
              note={me && `${fmtComma(me.plan.requestsPerSecond)} requests a second, ${fmtComma(me.plan.requestsPerDay)} a day`}
            />
          </>
        }
        never={
          <>
            <strong>No calls yet</strong>
            Copy a key from <Link href="/apps" style={{ color: "var(--info)" }}>Apps and keys</Link> and send your first request.
            It shows here within a few minutes.
          </>
        }
      />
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
