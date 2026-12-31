"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut } from "next-auth/react";
import { TwoFactorGate } from "@/components/auth/two-factor-gate";
import { IconChart, IconServer, IconSettings } from "@/components/gateway/icons";
import { ThemeToggle } from "@/components/gateway/ThemeToggle";
import { useMe } from "@/hooks/use-me";

const PAGES = [
  { href: "/usage", label: "Usage", Icon: IconChart },
  { href: "/apps", label: "Apps and keys", Icon: IconServer },
  { href: "/account", label: "Account", Icon: IconSettings },
];

export function ConsoleShell({ children }: { children: React.ReactNode }) {
  return (
    <TwoFactorGate>
      <Chrome>{children}</Chrome>
    </TwoFactorGate>
  );
}

function Chrome({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { me } = useMe();
  const here = PAGES.find((p) => pathname === p.href || pathname.startsWith(`${p.href}/`));
  const who = me?.name ?? me?.email ?? "";
  return (
    <div className="gw-app">
      <aside className="gw-side">
        <Link href="/" className="gw-side__brand" style={{ textDecoration: "none", color: "inherit" }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/magma-logo.png" width={26} height={26} alt="Magma" style={{ flexShrink: 0, objectFit: "contain" }} />
          <div>
            <div className="name">Smart Router</div>
            <div className="sub">Console</div>
          </div>
        </Link>
        <nav className="gw-side__nav" aria-label="Pages">
          {PAGES.map(({ href, label, Icon }) => (
            <Link
              key={href}
              href={href}
              title={label}
              aria-current={href === here?.href ? "page" : undefined}
              className={`gw-nav-item${href === here?.href ? " active" : ""}`}
              style={{ textDecoration: "none" }}
            >
              <Icon size={15} />
              <span>{label}</span>
            </Link>
          ))}
        </nav>
        <div className="gw-side__foot">
          <div className="gw-side__user">
            <div className="avatar" aria-hidden>{(who || "?").charAt(0).toUpperCase()}</div>
            <div className="meta">
              <div className="email" title={me?.email}>{who}</div>
            </div>
            <button
              className="gw-btn gw-btn--ghost"
              style={{ padding: 6 }}
              title="Sign out"
              aria-label="Sign out"
              onClick={() => void signOut({ redirectTo: "/login" })}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                <polyline points="16 17 21 12 16 7" />
                <line x1="21" y1="12" x2="9" y2="12" />
              </svg>
            </button>
          </div>
        </div>
      </aside>
      <div className="gw-main">
        <header className="gw-top">
          {/* The page names itself in its heading. */}
          <div className="gw-top__crumbs" />
          <div className="gw-top__right"><ThemeToggle /></div>
        </header>
        {/* The live role, not the session's: it decides which routes answer. */}
        {me && me.role !== "read_only" ? <NotACustomer /> : <div key={pathname} className="fade-in">{children}</div>}
      </div>
    </div>
  );
}

function NotACustomer() {
  return (
    <div className="gw-page">
      <div className="gw-card cn-empty">
        <strong>This account is not a customer&apos;s</strong>
        Staff accounts have no apps and no usage of their own.
      </div>
    </div>
  );
}
