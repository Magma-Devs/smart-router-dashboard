/**
 * The bot check's tokens, between the widget that mints them and the form
 * that sends them.
 *
 * A Turnstile token is good for one check, and a sign-in for an account with
 * no authenticator makes two calls that each need one: the form's own, then
 * Auth.js's. So a token is handed out once, and handing one out asks the
 * widget for the next.
 *
 * No DOM in here, so the hand-out rule is tested without a browser; the widget
 * itself is `components/auth/bot-check.tsx`.
 */
export class BotCheckTokens {
  private token: string | null = null;
  private waiting: Array<(token: string | null) => void> = [];
  private mintNext: (() => void) | null = null;

  /** The widget is on the page; `mintNext` asks it for a fresh token. */
  attach(mintNext: () => void): void {
    this.mintNext = mintNext;
  }

  /** The widget left the page: its token goes with it, and nobody is kept
   *  waiting for one it will never mint. */
  detach(): void {
    this.mintNext = null;
    this.token = null;
    this.release(null);
  }

  /** The widget minted a token. */
  offer(token: string): void {
    const next = this.waiting.shift();
    if (!next) {
      this.token = token;
      return;
    }
    next(token);
    this.mintNext?.();
  }

  /** Whether a token is held now, so a take would not wait. */
  get held(): boolean {
    return this.token !== null;
  }

  /** The held token expired, or the widget reported an error. */
  clear(): void {
    this.token = null;
  }

  /**
   * One unspent token: the held one, else the next the widget mints. Null when
   * none arrives within `timeoutMs` — the person has not finished the check.
   */
  take(timeoutMs: number): Promise<string | null> {
    if (this.token) {
      const token = this.token;
      this.token = null;
      this.mintNext?.();
      return Promise.resolve(token);
    }
    return new Promise((resolve) => {
      const settle = (token: string | null) => {
        clearTimeout(timer);
        resolve(token);
      };
      const timer = setTimeout(() => {
        this.waiting = this.waiting.filter((w) => w !== settle);
        resolve(null);
      }, timeoutMs);
      this.waiting.push(settle);
    });
  }

  private release(token: string | null): void {
    const waiting = this.waiting;
    this.waiting = [];
    for (const settle of waiting) settle(token);
  }
}

/** How long a submit waits for the person to finish the check. */
export const BOT_CHECK_WAIT_MS = 30_000;

/**
 * The token a form sends with its request.
 *
 *  - `undefined` — the deployment has no bot check (`siteKey` is empty), so
 *    the request carries none.
 *  - a string — one unspent token.
 *  - `null` — the check is on the page and was not finished in time.
 *
 * `onWaiting` runs when no token is held yet, before the wait: the widget may
 * be asking for a click, and a button that only says it is busy would not say
 * so.
 */
export async function takeBotCheckToken(
  tokens: BotCheckTokens,
  siteKey: string | null | undefined,
  onWaiting?: () => void,
  timeoutMs: number = BOT_CHECK_WAIT_MS,
): Promise<string | null | undefined> {
  if (!siteKey) return undefined;
  if (!tokens.held) onWaiting?.();
  return tokens.take(timeoutMs);
}

/** Shown while a submit waits for the widget. */
export const BOT_CHECK_WAITING =
  "Waiting for the check above that you are not a robot. If it asks, complete it.";

/** The check is on the page and no token came: the person has not finished it. */
export const BOT_CHECK_PENDING =
  "Finish the check above that you are not a robot, then try again.";

/** The api refused the token (`bot_check_failed`). */
export const BOT_CHECK_REFUSED =
  "The check that you are not a robot did not pass. Try again.";

/** The api asks for a token and this page has no widget to mint one: it was
 *  rendered before the check was switched on, or while the api did not answer. */
export const BOT_CHECK_MISSING = "This page is out of date. Reload it and try again.";
