/**
 * What the shared screens (sign-in, invitation, reset, set-up, two-factor) say
 * about the product they are part of. Another app that builds these screens
 * points `@/lib/product` at a file of its own with the same exports, so the
 * choice is made at build time.
 *
 * Types only are imported: the edge proxy pulls this in through `home-path.ts`.
 */
import type { Role } from "@sr/shared";

/** The name on the sign-in screens. */
export const PRODUCT_NAME: string = "Smart Router Dashboard";

/** What the screens call it in a sentence. */
export const PRODUCT_NOUN: string = "dashboard";

/** The first page after signing in. */
export const FIRST_PAGE: string = "/metrics";

/** The invitation page's title, and whether it names the role. */
export function invitation(_role: Role): { title: string; namesRole: boolean } {
  return { title: "Join this dashboard", namesRole: true };
}

/** Why somebody without an authenticator is asked to set one up. */
export const TWO_FACTOR_REASON: string = "Everyone who uses this dashboard signs in with an authenticator app.";
