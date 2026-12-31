"use client";

import { PRODUCT_NOUN } from "@/lib/product";
import { useRouter } from "next/navigation";
import { EnrolPanel } from "@/components/auth/enrol-panel";
import { SignOutInstead } from "@/components/auth/two-factor-gate";
import { useMe } from "@/hooks/use-me";
import { HOME_PATH } from "@/lib/home-path";

/**
 * Setting up an authenticator on purpose, rather than because the gate insisted.
 *
 * This is where the header countdown points: the first admin, still inside their
 * grace period, choosing to get it done. It sits outside the `(app)` group so it
 * renders without the sidebar — the same shape as `/setup` and `/invite`, which
 * are the other "finish this before carrying on" screens.
 */
export default function TwoFactorSetupPage() {
  const router = useRouter();
  const { twoFactor, refresh } = useMe();

  // Not until the account has been read. Offering a secret before knowing
  // whether one is already enrolled sends `begin` to an enrolled account, which
  // the api refuses — a flash of "could not start setup" on every visit.
  if (!twoFactor) return <main style={wrap} />;

  if (twoFactor.enrolled) {
    return (
      <main style={wrap}>
        <div className="gw-card" style={{ padding: 28, maxWidth: 520 }}>
          <h2 style={{ margin: "0 0 6px", fontSize: 18 }}>2FA is on</h2>
          <p style={{ margin: "0 0 20px", fontSize: 13, color: "var(--text-3)", lineHeight: 1.55 }}>
            You&rsquo;re asked for a code from your authenticator app each time you sign in. Lost
            your phone? Ask an admin to reset your 2FA.
          </p>
          <button data-track="account.two_factor_back_to_dashboard" className="gw-btn gw-btn--primary" onClick={() => router.push(HOME_PATH)}>
            Back to the {PRODUCT_NOUN}
          </button>
        </div>
      </main>
    );
  }

  return (
    <main style={wrap}>
      <div style={{ width: "100%", maxWidth: 520 }}>
        <EnrolPanel
          onEnrolled={() => {
            refresh();
            router.push(HOME_PATH);
          }}
        />
        <SignOutInstead />
      </div>
    </main>
  );
}

const wrap: React.CSSProperties = {
  minHeight: "100vh",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  background: "var(--bg)",
  padding: 24,
};
