import type { ComponentType } from "react";
import { IconAsk, IconChart, IconLedger, IconReport, IconServer, IconSettings, IconUsers } from "./icons";
import { normalizeGrafanaDashboardUrl } from "@/lib/grafana-dashboard-url";

export interface NavItem {
  href: string;
  label: string;
  icon: ComponentType<{ size?: number; className?: string }>;
  /** Drawn only where the deployment has accounts (`AUTH_MODE=enabled`).
   *  Without it the entry leads to a screen whose api routes are not even
   *  registered, which presents as a broken page rather than an absent
   *  feature. Set it on anything the account system owns. */
  requiresAuth?: boolean;
  /** Opens the configured URL in a new tab, outside the dashboard's router. */
  external?: boolean;
  /** Its `data-track` name, so Mixpanel's clicks say which entry it was. */
  track: string;
}

/** The chat page. In the menu only where this person can use Ask (a managed
 *  deployment with it on), so it is not in `NAV_SECTIONS`. */
export const ASK_NAV_ITEM: NavItem = { href: "/ask", label: "Ask your data", icon: IconAsk, track: "nav.ask_link" };

export interface NavSection {
  label: string | null;
  items: NavItem[];
}

/** Mirrors the SR Dashboard prototype's sidebar structure. */
export const NAV_SECTIONS: NavSection[] = [
  {
    label: "Smart Router",
    items: [
      // Metrics is where the dashboard opens (HOME_PATH). Endpoints is gone:
      // the Upstreams page's "By router" grouping is that surface, on the
      // same config the other two groupings read.
      { href: "/metrics", label: "Metrics", icon: IconChart, track: "nav.metrics_link" },
      { href: "/upstreams", label: "Upstreams", icon: IconServer, track: "nav.upstreams_link" },
    ],
  },
  {
    label: "Account",
    items: [
      { href: "/team", label: "Team", icon: IconUsers, requiresAuth: true, track: "nav.team_link" },
      // Everyone's, not just an admin's — the audit log is readable by every
      // role, which is why it sits beside Team rather than inside it. Gone
      // without accounts: its routes only exist under AUTH_MODE=enabled.
      { href: "/audit", label: "Audit log", icon: IconLedger, requiresAuth: true, track: "nav.audit_link" },
      // Account stays without accounts: most of it is the build provenance an
      // operator reads off a self-hosted deployment. The page hides its own
      // credential cards — see `(app)/account/page.tsx`.
      { href: "/account", label: "Account", icon: IconSettings, track: "nav.account_link" },
    ],
  },
];

/**
 * The sections to draw, with account-only entries removed when the deployment
 * has none, and any section left empty dropped along with its label.
 *
 * Exported and pure so the rule is testable without rendering the shell.
 */
export function visibleNavSections(
  authEnabled: boolean,
  grafanaDashboardUrl?: string | null,
  grafanaCustomerUsageDashboardUrl?: string | null,
  askVisible = false,
): NavSection[] {
  const sections = NAV_SECTIONS.map((section, index) => ({
    ...section,
    items: [
      ...section.items.filter((item) => authEnabled || !item.requiresAuth),
      // Ask sits with the router's own pages, after them.
      ...(askVisible && index === 0 ? [ASK_NAV_ITEM] : []),
    ],
  })).filter((section) => section.items.length > 0);
  const url = normalizeGrafanaDashboardUrl(grafanaDashboardUrl);
  const usageUrl = normalizeGrafanaDashboardUrl(grafanaCustomerUsageDashboardUrl);
  const items: NavItem[] = [];
  if (url) items.push({ href: url, label: "Logs & Metrics", icon: IconReport, external: true, track: "nav.grafana_reports_link" });
  if (usageUrl) items.push({ href: usageUrl, label: "Customer Usage", icon: IconReport, external: true, track: "nav.grafana_usage_link" });
  if (items.length) sections.push({ label: "Advanced", items });
  return sections;
}
