"use client";

import { IS_CONSOLE, PRODUCT_NAME, PRODUCT_NOUN } from "@/lib/product";
import { useState, type FormEvent } from "react";
import { signIn, signOut } from "next-auth/react";
import { apiUrl } from "@/lib/api-client";
import { BOT_CHECK_WAITING, BotCheckTokens, takeBotCheckToken } from "@/lib/bot-check-tokens";
import { HOME_PATH } from "@/lib/home-path";
import { BusyButton } from "@/components/gateway/BusyButton";
import { ROLE_DESCRIPTIONS, type Role } from "@sr/shared";
import { RoleBadge } from "@/components/team/bits";
import { AuthHeader, AuthScreen } from "./auth-screen";
import { BotCheck } from "./bot-check";
import { hasErrors, newPasswordErrors } from "./field-checks";
import { Field, FormError, NewPasswordFields } from "./form-fields";
import { enabledProviders, type ProviderFlags } from "./oauth-providers";

/**
 * Accepting an invitation.
 *
 * The address is shown but **not editable**, and that is not a UI nicety: the
 * account is created with the invitation's address server-side, so there is no
 * field here that could disagree with it.
 */
/** What the Google round-trip can come back saying, in words the person can
 *  act on. `auth.config.ts` puts the code in the query string; Auth.js's own
 *  error screen would only have said "something went wrong". */
const HANDOFF_ERRORS: Record<string, string> = {
  email_mismatch:
    "That Google account is not the address this invitation was sent to. Sign in with the invited account, or set a password instead.",
  invite_failed:
    "That invitation could not be accepted. It may have expired or already been used. Ask an administrator for a new link.",
};

export function InviteForm({
  token,
  email,
  role,
  providers,
  handoffError,
  turnstileSiteKey,
}: {
  token: string;
  email: string;
  role: Role;
  providers: ProviderFlags;
  handoffError?: string;
  /** The bot check's site key, where the deployment has one: the sign-in that
   *  follows a password redemption is a password check, and carries a token.
   *  The redemption itself takes none — the link is what admits it. */
  turnstileSiteKey?: string | null;
}) {
  const providerBadges = enabledProviders(providers);
  // A customer of the console has an account of their own, not a role in one.
  const forCustomer = IS_CONSOLE && role === "read_only";
  const [botTokens] = useState(() => new BotCheckTokens());
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [error, setError] = useState<string | null>(
    handoffError ? (HANDOFF_ERRORS[handoffError] ?? HANDOFF_ERRORS.invite_failed!) : null,
  );
  const [busy, setBusy] = useState(false);
  // Accepting, signing in and the page load behind one click: the label says
  // which is running, so a slow one never looks like nothing.
  const [busyLabel, setBusyLabel] = useState("Joining…");
  const [submitted, setSubmitted] = useState(false);

  /**
   * Redeem with a social account — any provider the deployment offers, not
   * just Google. OAuth sign-in is link-only, so redemption is the only way a
   * social account comes to exist; a provider missing from here is a provider
   * nobody can ever sign in with.
   *
   * Two steps because the two halves arrive at different moments: park the
   * invitation token, then hand off to Auth.js, whose `signIn` callback reads
   * it back and calls `/auth/invite/accept` with the verified identity. A bare
   * `signIn(provider)` cannot work — it links to an existing account and never
   * creates one, so on an invitee it can only answer 403.
   */
  async function onOAuth(provider: string) {
    setBusy(true);
    setError(null);
    try {
      const parked = await fetch("/api/invite/handoff", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      if (!parked.ok) throw new Error("handoff refused");
      await signIn(provider, { callbackUrl: HOME_PATH });
    } catch {
      setError("Could not start that sign-in. Please try again, or set a password instead.");
      setBusy(false);
    }
  }

  const fieldErrors = newPasswordErrors(password, repeat, submitted);
  const mismatch = repeat.length > 0 && password !== repeat;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    // The form is `noValidate`: a short password gets this text under its
    // field, in the app's style, not the browser's tooltip.
    setSubmitted(true);
    if (hasErrors(newPasswordErrors(password, repeat, true))) return;
    setBusyLabel("Joining…");
    setBusy(true);
    setError(null);

    try {
      const base = await apiUrl();
      const res = await fetch(`${base}/auth/invite/accept`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, password, name: name || undefined }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { message?: string } | null;
        setError(body?.message ?? "That didn't work. Please try again.");
        setBusy(false);
        return;
      }

      // `busy` stays set from here on, through the page load the redirect
      // starts — an idle button in that gap reads as a request that was lost.
      setBusyLabel("Signing in…");
      // No token in time: the login page is where the check is finished.
      const botToken = await takeBotCheckToken(botTokens, turnstileSiteKey, () =>
        setError(BOT_CHECK_WAITING),
      );
      if (botToken === null) {
        window.location.href = "/login";
        return;
      }
      const signedIn = await signIn("credentials", {
        email,
        password,
        ...(botToken ? { turnstileToken: botToken } : {}),
        redirect: false,
      });
      window.location.href = signedIn?.error ? "/login" : HOME_PATH;
    } catch {
      setError(`Could not reach the ${PRODUCT_NOUN} API.`);
      setBusy(false);
    }
  }

  return (
    <AuthScreen>
      <div className="gw-card" style={{ width: "100%", maxWidth: 420, padding: 32 }}>
        <AuthHeader title={forCustomer ? "Create your account" : `Join this ${PRODUCT_NOUN}`} subtitle={PRODUCT_NAME} />

        {/* The invitation, restated. Not editable — the account is created with
            this address server-side, so an editable field could only lie. */}
        <div
          style={{
            background: "var(--bg)",
            border: "1px solid var(--line)",
            borderRadius: 8,
            padding: "12px 14px",
            marginBottom: 18,
            display: "grid",
            gap: 8,
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "baseline" }}>
            <span style={{ fontSize: 11, color: "var(--text-3)" }}>Invitation for</span>
            <span className="gw-mono" style={{ fontSize: 12.5, fontWeight: 600 }}>{email}</span>
          </div>
          {!forCustomer && (
            <>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "baseline" }}>
                <span style={{ fontSize: 11, color: "var(--text-3)" }}>Role</span>
                <RoleBadge role={role} />
              </div>
              <div style={{ fontSize: 11.5, color: "var(--text-3)", lineHeight: 1.5 }}>
                {ROLE_DESCRIPTIONS[role]}
              </div>
            </>
          )}
        </div>

        {providerBadges.length > 0 && (
          <>
            {providerBadges.map((p) => (
              <button data-track="auth.invite_provider_button"
                key={p.id}
                className="gw-btn"
                style={{
                  width: "100%",
                  justifyContent: "center",
                  marginBottom: 8,
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                }}
                onClick={() => void onOAuth(p.id)}
                disabled={busy}
                type="button"
              >
                {p.icon}
                Accept with {p.label}
              </button>
            ))}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 10,
                fontSize: 11,
                color: "var(--text-3)",
                marginBottom: 14,
              }}
            >
              <span style={{ flex: 1, height: 1, background: "var(--line)" }} />
              or set a password
              <span style={{ flex: 1, height: 1, background: "var(--line)" }} />
            </div>
          </>
        )}

        <form noValidate onSubmit={onSubmit} style={{ display: "grid", gap: 12 }}>
          <Field
            label={
              <span>
                Your name <span style={{ color: "var(--text-3)" }}>(optional)</span>
              </span>
            }
            readOnly={busy}
            type="text"
            autoComplete="name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Dana Levi"
          />
          <NewPasswordFields
            password={password}
            repeat={repeat}
            onPassword={setPassword}
            onRepeat={setRepeat}
            errors={fieldErrors}
            readOnly={busy}
          />

          {turnstileSiteKey && (
            <BotCheck siteKey={turnstileSiteKey} action="sign_in" tokens={botTokens} />
          )}

          <FormError message={error} />

          <BusyButton
            className="gw-btn gw-btn--primary"
            type="submit"
            busy={busy}
            busyLabel={busyLabel}
            disabled={mismatch}
            style={{ justifyContent: "center", marginTop: 4 }}
          >
            Accept invitation
          </BusyButton>
        </form>
      </div>
    </AuthScreen>
  );
}

/**
 * Shown for a link that has been used, revoked, or has run out of time. All
 * three say the same thing on purpose: spelling the difference out would tell a
 * stranger which of them a guessed token hit.
 *
 * The usual holder of a dead link is somebody who accepted it, stopped at the
 * 2FA screen and came back through the email. They have an account, so the page
 * names signing in before it names an administrator. With `signedInAs`, the
 * address this browser's live session belongs to, it offers the dashboard.
 */
export function InviteDead({ signedInAs }: { signedInAs?: string }) {
  return (
    <AuthScreen>
      <div
        className="gw-card"
        style={{ width: "100%", maxWidth: 400, padding: 32, textAlign: "center" }}
      >
        <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 8 }}>
          This invitation link no longer works
        </div>
        <p style={{ fontSize: 13, color: "var(--text-2)", lineHeight: 1.6, margin: "0 0 10px" }}>
          It may already have been used, or it may have expired.
        </p>
        {signedInAs ? (
          <>
            <p style={{ fontSize: 13, color: "var(--text-2)", lineHeight: 1.6, margin: "0 0 20px" }}>
              You are signed in as <strong style={{ color: "var(--text)" }}>{signedInAs}</strong>. If
              the invitation was for another address, ask an administrator to send you a new one.
            </p>
            <a data-track="auth.invite_go_to_dashboard" className="gw-btn" href={HOME_PATH} style={{ justifyContent: "center" }}>
              Go to the {PRODUCT_NOUN}
            </a>
          </>
        ) : (
          <>
            <p style={{ fontSize: 13, color: "var(--text-2)", lineHeight: 1.6, margin: "0 0 20px" }}>
              <strong style={{ color: "var(--text)" }}>Already accepted it?</strong> Sign in the same
              way you joined to finish setting up. Otherwise, ask an administrator to send you a new
              one.
            </p>
            <a data-track="auth.invite_go_to_sign_in" className="gw-btn" href="/login" style={{ justifyContent: "center" }}>
              Go to sign in
            </a>
          </>
        )}
      </div>
    </AuthScreen>
  );
}

/**
 * Someone already signed in, following an invitation link.
 *
 * Said rather than redirected. An invitation exists to create an account for
 * somebody who hasn't got one, so the form is not offered to a signed-in
 * visitor — but a silent bounce to the dashboard reads as a broken link, and
 * the invitation sits pending with nobody able to explain why.
 *
 * Two people land here. Somebody with an account, clicking an invitation meant
 * for a second address. And somebody whose browser still holds a sign-in for
 * the invited address itself — which can only be an account since removed or
 * suspended, because invitations only go to addresses with no active account.
 * Sending that person to the login page would be a dead end. Either way,
 * signing out returns here, so accepting is one click from this screen.
 */
export function InviteSignedIn({
  token,
  invitedEmail,
  signedInAs,
}: {
  token: string;
  invitedEmail: string;
  signedInAs: string;
}) {
  const sameAddress = signedInAs.toLowerCase() === invitedEmail.toLowerCase();
  return (
    <AuthScreen>
      <div className="gw-card" style={{ width: "100%", maxWidth: 430, padding: 32 }}>
        <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 10 }}>
          You are already signed in
        </div>
        <p style={{ fontSize: 13, color: "var(--text-2)", lineHeight: 1.65, margin: "0 0 8px" }}>
          This browser is signed in as{" "}
          <strong style={{ color: "var(--text)" }}>{signedInAs}</strong>, and this invitation is for{" "}
          <strong style={{ color: "var(--text)" }}>{invitedEmail}</strong>.
        </p>
        <p style={{ fontSize: 12.5, color: "var(--text-3)", lineHeight: 1.65, margin: "0 0 20px" }}>
          {/* An invitation only goes to an address with no active account, so
              a sign-in for that same address belongs to an account that has
              since been removed or suspended. Signing in again cannot work;
              accepting is the way back. */}
          {sameAddress
            ? "That sign-in belongs to an account that is no longer active. Sign out, and you will come straight back here to accept."
            : "Accepting it creates a separate account, so you need to sign out of this one first. You will come straight back here."}
        </p>
        <div style={{ display: "grid", gap: 8 }}>
          <SignOutAndReturn token={token} />
          {!sameAddress && (
            <a data-track="auth.invite_stay_signed_in"
              className="gw-btn"
              href={HOME_PATH}
              style={{ justifyContent: "center", fontSize: 12.5 }}
            >
              Stay signed in as {signedInAs}
            </a>
          )}
        </div>
      </div>
    </AuthScreen>
  );
}

function SignOutAndReturn({ token }: { token: string }) {
  return (
    <button data-track="auth.invite_sign_out_and_accept"
      className="gw-btn gw-btn--primary"
      style={{ justifyContent: "center" }}
      onClick={() => void signOut({ redirectTo: `/invite/${token}` })}
    >
      Sign out and accept
    </button>
  );
}
