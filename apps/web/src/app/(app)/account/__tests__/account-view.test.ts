import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const me = vi.hoisted(() => ({ current: null as { hasPassword?: boolean } | null }));
vi.mock("@/hooks/use-me", () => ({ useMe: () => ({ me: me.current, twoFactor: null, refresh: () => {} }) }));
vi.mock("@/components/gateway/auth-mode", () => ({ useAuthMode: () => true }));

import { AccountView } from "../account-view";

const shown = () => renderToStaticMarkup(createElement(AccountView, { providers: { google: true, github: false } })).includes("Change password");

describe("Change password on the Account page", () => {
  beforeEach(() => { me.current = null; });

  it("is for an account that has a password", () => {
    me.current = { hasPassword: true };
    expect(shown()).toBe(true);
  });
  it("is not for one that signs in with a provider alone", () => {
    me.current = { hasPassword: false };
    expect(shown()).toBe(false);
  });
  it("stays while the account is being read", () => {
    expect(shown()).toBe(true);
  });
});
