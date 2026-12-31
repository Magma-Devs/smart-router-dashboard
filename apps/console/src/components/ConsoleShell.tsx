"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { signOut } from "next-auth/react";
import { TwoFactorGate } from "@/components/auth/two-factor-gate";
import { IconChart, IconUsers, IconLedger, IconServer, IconSettings } from "@/components/gateway/icons";
import { ThemeToggle } from "@/components/gateway/ThemeToggle";
import { useMe } from "@/hooks/use-me";

const ACCOUNT = { href: "/account", label: "Account", Icon: IconSettings };
const CUSTOMER = [
  { href: "/usage", label: "Usage", Icon: IconChart },
  { href: "/apps", label: "Apps and keys", Icon: IconServer },
  ACCOUNT,
];
const STAFF = [
  { href: "/customers", label: "Customers", Icon: IconUsers },
  { href: "/plans", label: "Plans", Icon: IconLedger },
  ACCOUNT,
];
/** The pages of a role. The api decides what each may read; this only keeps
 *  people off pages that would answer them nothing. */
const pagesOf = (role: string | undefined) => (role === "read_only" ? CUSTOMER : role === "admin" ? STAFF : []);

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
  const router = useRouter();
  // The live role, not the session's: it decides which routes answer.
  const pages = pagesOf(me?.role);
  const here = pages.find((p) => pathname === p.href || pathname.startsWith(`${p.href}/`));
  const first = pages[0]?.href;
  const elsewhere = first !== undefined && !here;
  useEffect(() => {
    if (elsewhere) router.replace(first!);
  }, [elsewhere, first, router]);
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
          {pages.map(({ href, label, Icon }) => (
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
        {me && pages.length === 0 ? <NoPages /> : here ? <div key={pathname} className="fade-in">{children}</div> : null}
      </div>
    </div>
  );
}

function NoPages() {
  return (
    <div className="gw-page">
      <div className="gw-card cn-empty">
        <strong>Nothing here for this account</strong>
        The console is for customers and Magma&apos;s staff.
      </div>
    </div>
  );
}
