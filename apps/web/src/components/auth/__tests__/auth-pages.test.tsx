import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PASSWORD_RULE } from "@sr/shared";
import { ChangePasswordCard } from "@/components/account/ChangePasswordCard";
import { HOME_PATH } from "@/lib/home-path";
import { emailProblem, newPasswordErrors, passwordProblem } from "../field-checks";
import { NewPasswordFields } from "../form-fields";
import { ForgotForm } from "../forgot-form";
import { InviteDead, InviteForm } from "../invite-form";
import { LOCKED, LoginForm } from "../login-form";
import { ResetDead, ResetDone, ResetForm } from "../reset-form";
import { SetupForm } from "../setup-form";

/**
 * The screens outside the app shell, and the Change password card (MAG-5351).
 * Rendered to markup: what a page shows before anybody types is what these pin.
 */

const html = (el: ReactElement) => renderToStaticMarkup(el);
const noProviders = { google: false, github: false };

const invite = (handoffError?: string, providers = noProviders) =>
  html(
    createElement(InviteForm, {
      token: "tok",
      email: "dana@example.com",
      role: "approver",
      providers,
      handoffError,
    }),
  );

/** Every screen that sets a password, as it first renders. */
const passwordScreens: Array<[string, () => string]> = [
  ["join", () => invite()],
  ["setup", () => html(createElement(SetupForm, { mode: "onprem" }))],
  [
    "reset",
    () =>
      html(createElement(ResetForm, { token: "tok", email: "dana@example.com", managed: true })),
  ],
  ["account", () => html(createElement(ChangePasswordCard))],
];

/** Every form outside the shell, as it first renders. */
const forms: Array<[string, () => string]> = [
  ...passwordScreens.filter(([name]) => name !== "account"),
  ["sign-in", () => html(createElement(LoginForm, { providers: noProviders }))],
  ["forgot password", () => html(createElement(ForgotForm))],
];

describe("the password rule (Text 17)", () => {
  it.each(passwordScreens)("%s states it in the shared words", (_name, render) => {
    expect(render()).toContain(PASSWORD_RULE);
  });
});

describe("no field looks filled when it is empty (Visual 6)", () => {
  it.each([...forms, ["account", () => html(createElement(ChangePasswordCard))] as const])(
    "%s has no dotted placeholder",
    (_name, render) => {
      expect(render()).not.toContain("••");
    },
  );
});

describe("one error style (Visual 14, Text 18)", () => {
  it.each(forms)("%s leaves validation to the app, not the browser", (_name, render) => {
    const markup = render();
    // HTML attribute names are case-insensitive; React writes `noValidate`.
    expect(markup).toMatch(/<form novalidate=""/i);
    // The attributes that make the browser draw its own tooltip.
    expect(markup).not.toMatch(/\srequired=""|\sminlength="|\spattern="/i);
  });

  it("puts an error no field owns as plain text directly above the submit button", () => {
    const markup = invite("invite_failed");
    const alert = markup.indexOf('role="alert"');
    expect(alert).toBeGreaterThan(-1);
    // The next thing after the error is the submit button.
    expect(markup.slice(alert).match(/<\/div>\s*<button/)).not.toBeNull();
    const tag = markup.slice(markup.lastIndexOf("<div", alert), alert + 200);
    expect(tag).toContain("color:var(--err)");
    expect(tag).not.toMatch(/border|background/);
  });

  it("puts a field's error directly under that field", () => {
    const markup = html(
      createElement(NewPasswordFields, {
        password: "short",
        repeat: "shrt",
        onPassword: () => undefined,
        onRepeat: () => undefined,
        errors: { password: "Too short.", repeat: "Those passwords don't match." },
      }),
    );
    expect(markup).toMatch(
      />Password<input[^>]*aria-invalid="true"[^>]*><\/label><div[^>]*role="alert"[^>]*>Too short\.</,
    );
    expect(markup).toMatch(
      />Repeat password<input[^>]*aria-invalid="true"[^>]*><\/label><div[^>]*role="alert"[^>]*>Those passwords don&#x27;t match\.</,
    );
    expect(markup).not.toMatch(/border|background/);
  });

  it("checks the join password's length itself, in the api's words", () => {
    expect(passwordProblem("short")).toBe("Password must be at least 8 characters.");
    expect(passwordProblem("x".repeat(8))).toBeNull();
    expect(passwordProblem("x".repeat(65))).toBe("Password must be at most 64 characters.");
    // Code points, as the api counts: eight emoji are eight characters.
    expect(passwordProblem("🔥".repeat(8))).toBeNull();
  });

  it("says a mismatch as they type, and the length only once they submit", () => {
    expect(newPasswordErrors("short", "", false)).toEqual({});
    expect(newPasswordErrors("short", "sh", false)).toEqual({
      repeat: "Those passwords don't match.",
    });
    expect(newPasswordErrors("short", "short", true)).toEqual({
      password: "Password must be at least 8 characters.",
    });
  });

  it("refuses the addresses the browser's own email check refused", () => {
    expect(emailProblem("")).toBe("Enter your email address.");
    expect(emailProblem("dana")).toBe("Enter a valid email address.");
    expect(emailProblem("dana@example.com")).toBeNull();
  });
});

describe("the Change password card (Visual 12)", () => {
  it("labels every field visibly instead of with a placeholder", () => {
    const markup = html(createElement(ChangePasswordCard));
    for (const label of ["Current password", "New password", "Repeat new password"]) {
      expect(markup).toMatch(new RegExp(`<label[^>]*>${label}<input`));
    }
    expect(markup).not.toContain("placeholder=");
  });
});

describe("the reset page", () => {
  it("says a dead link no longer works, without claiming it expired (Fix 10, Text 9)", () => {
    for (const managed of [true, false]) {
      const markup = html(createElement(ResetDead, { managed }));
      expect(markup).toContain("This link no longer works");
      expect(markup).toContain("It may have been used, replaced or expired.");
      expect(markup).not.toContain("has expired");
      expect(markup).not.toMatch(/[–—]/);
    }
  });

  it("heads the success state 'Password changed' and says no more (Text 10, Text 11)", () => {
    const markup = html(createElement(ResetDone, { email: "dana@example.com" }));
    expect(markup).toContain(">Password changed<");
    expect(markup).not.toContain("Choose a new password");
    expect(markup).not.toContain("recognise");
    expect(markup).not.toContain("That includes");
  });
});

describe("the sign-in page", () => {
  it("says the lockout lasts 15 minutes and points at a reset (Text 24)", () => {
    expect(LOCKED).toBe(
      "Too many failed attempts. Try again in 15 minutes, or reset your password.",
    );
  });

  it("explains a session an admin ended (Fix 5)", () => {
    const notice = "Your session ended. An admin changed your access.";
    expect(html(createElement(LoginForm, { providers: noProviders, notice }))).toContain(notice);
    expect(html(createElement(LoginForm, { providers: noProviders }))).not.toContain(
      "Your session ended",
    );
  });

  it("offers a provider below the form, and no new account", () => {
    const markup = html(createElement(LoginForm, { providers: { google: true, github: false } }));
    expect(markup.indexOf("Continue with Google")).toBeGreaterThan(markup.indexOf("Forgot your password?"));
    expect(markup).not.toMatch(/create|sign up|new here/i);
  });

  it("calls the feature 2FA on the code step", () => {
    const markup = html(
      createElement(LoginForm, {
        providers: noProviders,
        pendingCode: { email: "dana@example.com", provider: "google" },
      }),
    );
    expect(markup).toContain("Ask an administrator to reset your 2FA.");
  });
});

describe("the join page", () => {
  it("has no long dash in what it says", () => {
    for (const reason of ["email_mismatch", "invite_failed"]) {
      expect(invite(reason)).not.toMatch(/[–—]/);
    }
    expect(html(createElement(InviteDead))).not.toMatch(/[–—]/);
    expect(html(createElement(InviteDead, { signedInAs: "dana@example.com" }))).not.toMatch(/[–—]/);
  });

  it("points somebody who already accepted a dead link at signing in, before an administrator", () => {
    const markup = html(createElement(InviteDead));
    expect(markup).toContain("This invitation link no longer works");
    expect(markup).toContain('href="/login"');
    expect(markup.indexOf("Already accepted it?")).toBeGreaterThan(-1);
    expect(markup.indexOf("Already accepted it?")).toBeLessThan(
      markup.indexOf("ask an administrator"),
    );
  });

  it("offers the dashboard to somebody signed in, and names who they are", () => {
    const markup = html(createElement(InviteDead, { signedInAs: "dana@example.com" }));
    expect(markup).toContain("This invitation link no longer works");
    expect(markup).toContain("dana@example.com");
    expect(markup).toContain(`href="${HOME_PATH}"`);
    expect(markup).not.toContain('href="/login"');
  });
});

describe("the bot check", () => {
  const withKey = { turnstileSiteKey: "0xSITE" };
  /** Each form that sends a password check or asks for a reset, and the form
   *  its token is minted for. */
  const checked: Array<[string, string, (props: { turnstileSiteKey?: string | null }) => string]> = [
    ["sign-in", "sign_in", (p) => html(createElement(LoginForm, { providers: noProviders, ...p }))],
    ["forgot password", "password_forgot", (p) => html(createElement(ForgotForm, p))],
    ["setup", "sign_in", (p) => html(createElement(SetupForm, { mode: "onprem", ...p }))],
    [
      "join",
      "sign_in",
      (p) =>
        html(
          createElement(InviteForm, {
            token: "tok",
            email: "dana@example.com",
            role: "approver",
            providers: noProviders,
            ...p,
          }),
        ),
    ],
  ];

  it.each(checked)("%s holds a place for the widget when the deployment has a site key", (_name, action, render) => {
    expect(render(withKey)).toContain(`data-bot-check="${action}"`);
  });

  it.each(checked)("%s shows no widget without one", (_name, _action, render) => {
    expect(render({})).not.toContain("data-bot-check");
    expect(render({ turnstileSiteKey: null })).not.toContain("data-bot-check");
  });

  it("is not on the code step, whose challenge a passed password step returned", () => {
    const markup = html(
      createElement(LoginForm, {
        providers: noProviders,
        pendingCode: { email: "dana@example.com", provider: "google" },
        ...withKey,
      }),
    );
    expect(markup).not.toContain("data-bot-check");
  });

  it("is not on the form behind a reset link", () => {
    const markup = html(
      createElement(ResetForm, { token: "tok", email: "dana@example.com", managed: true }),
    );
    expect(markup).not.toContain("data-bot-check");
  });
});
