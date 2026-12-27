import type { HealthState } from "@sr/shared";
import { healthColor, healthHint, healthLabel } from "@/lib/health";

/** Status dot alone, for a table cell that has its own label column. */
export function HealthDot({ health, size = 7 }: { health: HealthState; size?: number }) {
  return (
    <span
      title={healthHint(health) ?? healthLabel(health)}
      style={{
        width: size, height: size, borderRadius: 999, flexShrink: 0,
        background: healthColor(health),
      }}
    />
  );
}

/**
 * Dot + word, no box. A healthy one is quiet text beside a small dot; the word
 * takes the state's colour only when it needs a look. The one place a health state turns into UI, so the
 * Upstreams roster, the Try-it drawer header and the deep-dive can't drift
 * apart again (see `lib/health.ts` for what they used to say).
 */
export function HealthTag({ health, fontSize = 12, reason }: { health: HealthState; fontSize?: number; reason?: string }) {
  return (
    <span
      title={reason ?? healthHint(health)}
      style={{ fontSize, display: "inline-flex", gap: 6, alignItems: "center", whiteSpace: "nowrap", color: health === "unhealthy" || health === "unknown" ? healthColor(health) : "var(--text-2)" }}
    >
      <HealthDot health={health} size={6} />
      {healthLabel(health)}
    </span>
  );
}

/**
 * A list's status cell: nothing to see on an operational row, so the row that
 * isn't stands out. The word stays for a screen reader, and the list's heading
 * carries `operationalWords`, so an empty cell never reads as missing data.
 */
export function HealthException({ health, reason }: { health: HealthState; reason?: string }) {
  if (health === "operational") return <span className="gw-sr-only">{healthLabel(health)}</span>;
  return <HealthTag health={health} reason={reason} />;
}
