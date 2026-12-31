"use client";

import { PRODUCT_NOUN } from "@/lib/product";
import { useState, type FormEvent } from "react";
import { RESET_TTL_MS } from "@sr/shared";
import { apiUrl } from "@/lib/api-client";
import {
  BOT_CHECK_MISSING,
  BOT_CHECK_PENDING,
  BOT_CHECK_REFUSED,
  BOT_CHECK_WAITING,
  BotCheckTokens,
  takeBotCheckToken,
} from "@/lib/bot-check-tokens";
import { AuthScreen } from "./auth-screen";
import { BotCheck } from "./bot-check";
import { emailProblem } from "./field-checks";
import { Field, FormError } from "./form-fields";

/**
 * Asking for a password-reset link — the managed half of MAG-2870's reset flow.
 *
 * **It always says the same thing.** Whether the address has an account, has no
 * account, or has one that signs in some other way, the answer is identical:
 * we have sent a link if there is anything to send it to. Telling somebody
 * their address is unknown turns this form into a way to ask who is a member,
 * which is the one question a public page must not answer.
 *
 * That is also why there is no "check your spam folder" flourish and no count
 * of attempts. The api answers before it looks the address up, so how long it
 * takes says nothing either.
 *
 * Where the deployment has the bot check on (`turnstileSiteKey`), the request
 * carries a token from the widget and the api sends nothing without one.
 */
/** Self-serve reset only exists on managed, so its lifetime is managed's. */
const RESET_HOURS = Math.round(RESET_TTL_MS.managed / 3_600_000);
const RESET_EXPIRY = RESET_HOURS === 1 ? "an hour" : `${RESET_HOURS} hours`;

export function ForgotForm({ turnstileSiteKey }: { turnstileSiteKey?: string | null }) {
  const [email, setEmail] = useState("");
  const [botTokens] = useState(() => new BotCheckTokens());
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const emailError = submitted ? emailProblem(email) : null;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitted(true);
    if (emailProblem(email)) return;
    setBusy(true);
    setError(null);
    try {
      // Null: the bot check is on the page and the person has not finished it.
      const botToken = await takeBotCheckToken(botTokens, turnstileSiteKey, () =>
        setError(BOT_CHECK_WAITING),
      );
      if (botToken === null) {
        setError(BOT_CHECK_PENDING);
        setBusy(false);
        return;
      }
      setError(null);
      const base = await apiUrl();
      const res = await fetch(`${base}/auth/password/forgot`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, ...(botToken ? { turnstileToken: botToken } : {}) }),
      });
      if (res.status === 403) {
        setError(turnstileSiteKey ? BOT_CHECK_REFUSED : BOT_CHECK_MISSING);
        setBusy(false);
        return;
      }
      if (res.status === 404) {
        // On-prem the route does not exist, because there is nowhere to send
        // anything. Say so rather than claiming an email is on its way.
        setError(
          "This deployment has no mail server. Ask an administrator to generate a reset link for you.",
        );
        setBusy(false);
        return;
      }
      if (!res.ok) {
        setError("Could not send that. Please try again.");
        setBusy(false);
        return;
      }
      setSent(true);
    } catch {
      setError(`Could not reach the ${PRODUCT_NOUN} API.`);
      setBusy(false);
    }
  }

  return (
    <AuthScreen>
      <div className="gw-card" style={{ width: "100%", maxWidth: 400, padding: 32 }}>
        <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 8 }}>
          {sent ? "Check your inbox" : "Reset your password"}
        </div>

        {sent ? (
          <>
            <p style={{ fontSize: 13, color: "var(--text-2)", lineHeight: 1.6, margin: "0 0 8px" }}>
              If <strong style={{ color: "var(--text)" }}>{email}</strong> has an account, a link is
              on its way. It expires in {RESET_EXPIRY} and works once.
            </p>
            <p
              style={{
                fontSize: 12.5,
                color: "var(--text-3)",
                lineHeight: 1.6,
                margin: "0 0 20px",
              }}
            >
              Nothing has changed yet. Your current password still works until you use the link.
            </p>
            <a data-track="auth.back_to_sign_in" className="gw-btn" href="/login" style={{ justifyContent: "center", width: "100%" }}>
              Back to sign in
            </a>
          </>
        ) : (
          <form noValidate onSubmit={onSubmit} style={{ display: "grid", gap: 12 }}>
            <p style={{ fontSize: 13, color: "var(--text-2)", lineHeight: 1.6, margin: "0 0 4px" }}>
              Enter your address and we&apos;ll send you a link to choose a new password.
            </p>
            <Field
              label="Email"
              type="email"
              autoComplete="email"
              autoFocus
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@yourcompany.com"
              error={emailError}
            />

            {turnstileSiteKey && (
              <BotCheck siteKey={turnstileSiteKey} action="password_forgot" tokens={botTokens} />
            )}

            <FormError message={error} />

            <button data-track="auth.send_reset_link"
              className="gw-btn gw-btn--primary"
              type="submit"
              disabled={busy || !email}
              style={{ justifyContent: "center", marginTop: 4 }}
            >
              {busy ? "Sending…" : "Send reset link"}
            </button>
            <a data-track="auth.back_to_sign_in"
              href="/login"
              style={{
                fontSize: 12,
                color: "var(--text-3)",
                textAlign: "center",
                textDecoration: "none",
              }}
            >
              Back to sign in
            </a>
          </form>
        )}
      </div>
    </AuthScreen>
  );
}
