/**
 * Whose pages a bundle holds. `apps/console` builds the sign-in and account
 * screens of this folder into the console and sets `NEXT_PUBLIC_PRODUCT` in its
 * `next.config.mjs`; the dashboard sets nothing. Fixed at build time: the two
 * are different apps, not one app with a setting.
 *
 * No imports: the edge proxy pulls this in through `home-path.ts`.
 */
export const IS_CONSOLE = process.env.NEXT_PUBLIC_PRODUCT === "console";

/** The name on the sign-in screens. */
export const PRODUCT_NAME = IS_CONSOLE ? "Smart Router Console" : "Smart Router Dashboard";

/** What the screens call it in a sentence. */
export const PRODUCT_NOUN = IS_CONSOLE ? "console" : "dashboard";
