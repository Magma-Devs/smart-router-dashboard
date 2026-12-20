"use client";

import { useEffect, useRef, useState } from "react";
import type { BotCheckTokens } from "@/lib/bot-check-tokens";
import { savedTheme, THEME_STORAGE_KEY } from "./auth-screen";

/**
 * The bot check on a sign-in form: Cloudflare's Turnstile widget.
 *
 * Rendered only where the deployment has the check on — the page passes the
 * site key the api's `/auth/bootstrap` answered with. The widget runs its
 * check when it appears, usually with nothing for the person to do, and hands
 * each token it mints to `tokens`, which the form takes from when it submits.
 *
 * Cloudflare's script is loaded from Cloudflare, once, and only on a page that
 * renders this: a deployment without the check never asks for it.
 */

const SCRIPT_URL = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

interface TurnstileApi {
  render(container: HTMLElement, options: Record<string, unknown>): string;
  reset(widgetId: string): void;
  remove(widgetId: string): void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

let loading: Promise<TurnstileApi> | null = null;

function loadTurnstile(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  loading ??= new Promise<TurnstileApi>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SCRIPT_URL;
    script.async = true;
    const fail = () => {
      // Forget the attempt, so the next page that needs the check asks again.
      loading = null;
      script.remove();
      reject(new Error("the bot check's script did not load"));
    };
    script.onload = () => (window.turnstile ? resolve(window.turnstile) : fail());
    script.onerror = fail;
    document.head.appendChild(script);
  });
  return loading;
}

export function BotCheck({
  siteKey,
  action,
  tokens,
}: {
  siteKey: string;
  /** Which form this is. The api refuses a token minted for another one. */
  action: "sign_in" | "password_forgot";
  tokens: BotCheckTokens;
}) {
  const container = useRef<HTMLDivElement>(null);
  const [blocked, setBlocked] = useState(false);

  useEffect(() => {
    let widgetId: string | null = null;
    let api: TurnstileApi | null = null;
    let gone = false;

    loadTurnstile().then(
      (turnstile) => {
        if (gone || !container.current) return;
        api = turnstile;
        widgetId = turnstile.render(container.current, {
          sitekey: siteKey,
          action,
          // The dashboard's own theme, which is dark until somebody picks.
          theme: savedTheme(() => window.localStorage.getItem(THEME_STORAGE_KEY)) ?? "dark",
          size: "flexible",
          // The form sends the token itself; no hidden input is wanted.
          "response-field": false,
          callback: (token: string) => tokens.offer(token),
          "expired-callback": () => tokens.clear(),
          "error-callback": () => {
            tokens.clear();
            // Handled: the widget shows its own state and retries by itself.
            return true;
          },
        });
        tokens.attach(() => {
          if (widgetId) turnstile.reset(widgetId);
        });
      },
      () => {
        if (!gone) setBlocked(true);
      },
    );

    return () => {
      gone = true;
      tokens.detach();
      if (api && widgetId) api.remove(widgetId);
    };
  }, [siteKey, action, tokens]);

  return (
    <div data-bot-check={action}>
      {/* The widget's own height, held so the form does not jump when it
          appears; given back when it cannot load. */}
      <div ref={container} style={{ minHeight: blocked ? 0 : 65 }} />
      {blocked && (
        <div role="alert" style={{ fontSize: 12, color: "var(--err)", lineHeight: 1.5 }}>
          The check that you are not a robot could not load. Allow challenges.cloudflare.com in
          this browser, then reload the page.
        </div>
      )}
    </div>
  );
}
