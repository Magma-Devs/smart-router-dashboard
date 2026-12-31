import { WHO_HELPS } from "@/lib/product";

/**
 * Why the browser was sent to the sign-in page, carried as `/login?reason=`.
 *
 * Only the values listed here are read, and each maps to fixed text, so a
 * crafted link can choose among these sentences and nothing else. A failed
 * password never comes through here: its message stays generic. A Google or
 * GitHub sign-in that could not make an account does, for the holder of a
 * verified address is told about their own.
 */
export const SIGN_IN_NOTICES = {
  /** The api refused the session with `endedBy: "admin"`: a removal, or an
   *  admin's two-factor reset. */
  access_changed: "Your session ended. An admin changed your access.",
  /** The api's `code` on a refused sign-up (`SignUpRefusal` in the api). */
  sign_up_closed: "New accounts can't be made right now. Please try again later.",
  invitation_pending: "You have an invitation. Open the link in its email to join.",
  account_closed: `This account is closed. Contact ${WHO_HELPS} if that is wrong.`,
  no_verified_email: "That account has no verified email address. Verify it there, or use another one.",
} as const;

export type SignInReason = keyof typeof SIGN_IN_NOTICES;

/** The notice for a `?reason=` value, or null for anything not listed. */
export function signInNotice(reason: string | string[] | undefined): string | null {
  if (typeof reason !== "string" || !Object.hasOwn(SIGN_IN_NOTICES, reason)) return null;
  return SIGN_IN_NOTICES[reason as SignInReason];
}

/** Where a refused provider sign-in goes: the sentence for the api's `code`, or
 *  null, which leaves it to Auth.js's own page. */
export function signInPathForRefusal(code: unknown): string | null {
  return typeof code === "string" && signInNotice(code) ? `/login?reason=${code}` : null;
}

/** Where a session the api ended sends the browser: `endedBy` is the api's
 *  refusal field (`plugins/auth.ts`). */
export function signInPathAfter(endedBy: string | undefined): string {
  return endedBy === "admin" ? "/login?reason=access_changed" : "/login";
}
