/**
 * The bot check behind the sign-in forms: one Cloudflare Turnstile token,
 * checked with Cloudflare.
 *
 * The form's widget mints a token in the browser; this sends it to
 * `siteverify` with the widget's secret and reads the answer. A token is good
 * for one check and for five minutes, so every call that tests a credential
 * carries a token of its own.
 *
 * **Three answers, because two kinds of thing go wrong.**
 *
 *  - `passed` — Cloudflare vouches for the token, and it was minted on this
 *    deployment's own page for the form that sent it.
 *  - `refused` — the token did not pass: there is none, it is spent or
 *    expired, Cloudflare does not know it, or it was minted on another host or
 *    for another form. The request stops here. Every answer this file does not
 *    recognise is a refusal too.
 *  - `unavailable` — the fault is ours or Cloudflare's, and nothing a caller
 *    sends can cause it: `siteverify` did not answer, answered 5xx, reported
 *    an error of its own, or rejected the secret. The request is let through
 *    and the fault is logged as an error. The limits behind this check (the
 *    per-address limit, the per-account lockout, the authenticator code) still
 *    hold; refusing instead would lock every person out of the dashboard for
 *    as long as the fault lasts. The breach check in `password.ts` makes the
 *    same trade.
 */

export const TURNSTILE_VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

/** Cloudflare's own ceiling on a token's length. */
export const TURNSTILE_TOKEN_MAX_LENGTH = 2048;

const VERIFY_TIMEOUT_MS = 5_000;

/** Which form a token was minted for. The widget is rendered with it, and
 *  `siteverify` hands it back, so a token from one form fails on the other. */
export type TurnstileAction = "sign_in" | "password_forgot";

/** The `siteverify` error codes that name our secret or Cloudflare's own
 *  fault. A refusal carrying only these is `unavailable`; any other code, a
 *  code this list does not know included, is the token's. */
const OUR_FAULTS = new Set(["missing-input-secret", "invalid-input-secret", "internal-error"]);

export type TurnstileVerdict =
  | { outcome: "passed" }
  | { outcome: "refused"; reason: string }
  | { outcome: "unavailable"; reason: string };

export interface TurnstileCheck {
  secretKey: string;
  token: unknown;
  action: TurnstileAction;
  /** The browser's address, sent to Cloudflare as `remoteip` when known. */
  remoteIp?: string | null;
  /** The host the token must have been minted on: the deployment's own page.
   *  Null skips the comparison, for a deployment that has not said where it
   *  is served. */
  expectedHostname?: string | null;
  fetchImpl?: typeof fetch;
}

interface SiteverifyAnswer {
  success?: unknown;
  "error-codes"?: unknown;
  hostname?: unknown;
  action?: unknown;
  metadata?: { result_with_testing_key?: unknown } | null;
}

export async function verifyTurnstileToken(check: TurnstileCheck): Promise<TurnstileVerdict> {
  const { token } = check;
  if (typeof token !== "string" || token === "") return { outcome: "refused", reason: "no token" };
  if (token.length > TURNSTILE_TOKEN_MAX_LENGTH) return { outcome: "refused", reason: "token too long" };

  const form = new URLSearchParams({ secret: check.secretKey, response: token });
  if (check.remoteIp) form.set("remoteip", check.remoteIp);

  let answer: SiteverifyAnswer;
  try {
    const res = await (check.fetchImpl ?? fetch)(TURNSTILE_VERIFY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form,
      signal: AbortSignal.timeout(VERIFY_TIMEOUT_MS),
    });
    if (res.status >= 500) {
      return { outcome: "unavailable", reason: `siteverify answered ${res.status}` };
    }
    // A 4xx is an answer about this request, and the request is the caller's.
    if (!res.ok) return { outcome: "refused", reason: `siteverify answered ${res.status}` };
    answer = (await res.json()) as SiteverifyAnswer;
  } catch (err) {
    const name = err instanceof Error ? err.name : "error";
    return { outcome: "unavailable", reason: `siteverify did not answer (${name})` };
  }
  if (typeof answer !== "object" || answer === null || typeof answer.success !== "boolean") {
    return { outcome: "unavailable", reason: "siteverify answered in an unknown shape" };
  }

  if (!answer.success) {
    const codes = Array.isArray(answer["error-codes"])
      ? answer["error-codes"].filter((c): c is string => typeof c === "string")
      : [];
    if (codes.length > 0 && codes.every((c) => OUR_FAULTS.has(c))) {
      return { outcome: "unavailable", reason: `siteverify: ${codes.join(", ")}` };
    }
    return { outcome: "refused", reason: codes.join(", ") || "not verified" };
  }

  // Cloudflare's published testing keys answer for no real page: the host is
  // always `example.com` and no action comes back. The answer says so itself,
  // and only a testing secret gets it, so there is nothing to compare.
  if (answer.metadata?.result_with_testing_key === true) return { outcome: "passed" };

  // One widget can serve many deployments, so a token Cloudflare vouches for
  // may have been minted on somebody else's page. It counts here only when it
  // was minted on this one, for this form.
  if (check.expectedHostname && answer.hostname !== check.expectedHostname) {
    return { outcome: "refused", reason: "minted on another host" };
  }
  if (answer.action !== check.action) return { outcome: "refused", reason: "minted for another form" };
  return { outcome: "passed" };
}

/** The host of `PUBLIC_WEB_ORIGIN`, as `siteverify` reports a token's own. */
export function hostnameOf(origin: string | undefined): string | null {
  if (!origin) return null;
  try {
    return new URL(origin).hostname;
  } catch {
    return null;
  }
}
