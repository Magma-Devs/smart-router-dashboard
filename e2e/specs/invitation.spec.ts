import type { Page } from "@playwright/test";
import { createInvitation } from "../support/api.js";
import { dashboardChromeSeen, expect, test, watchForDashboardChrome } from "../support/fixtures.js";

/**
 * Redeeming an invitation on screen, from the password to the first page.
 *
 * One click starts three things that each take a moment: the api creates the
 * account, Auth.js signs it in, and the browser loads the dashboard. What only
 * a browser can show is that the form says so the whole way through: the button
 * turns into a spinner and stays one, rather than returning to "Accept
 * invitation" between the answer and the next page and reading as a request
 * that was lost. And the page it lands on opens on the enrolment screen, with
 * no dashboard drawn first.
 *
 * Somebody who stops there and reopens the link holds a used one. It takes them
 * back to that screen while they are signed in, and says to sign in when not.
 */

const INVITEE = {
  email: "e2e.invite@example.com",
  password: "invite-chose-this-5521",
  name: "Ade Kowalczyk",
};

let token: string;

test.beforeAll(async ({ operator }) => {
  token = await createInvitation(operator.token, INVITEE.email);
});

/**
 * Hold one kind of POST until the test lets it go, so a state that normally
 * lasts a few milliseconds stays on screen long enough to be looked at.
 */
async function hold(page: Page, url: RegExp) {
  let release!: () => void;
  const released = new Promise<void>((resolve) => (release = resolve));
  let arrived!: () => void;
  const reached = new Promise<void>((resolve) => (arrived = resolve));
  await page.route(url, async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    arrived();
    await released;
    await route.continue();
  });
  return { reached, release };
}

test("a short password is refused under its field, before the api is asked", async ({ page }) => {
  let accepts = 0;
  page.on("request", (req) => {
    if (/\/auth\/invite\/accept$/.test(req.url())) accepts += 1;
  });

  await page.goto(`/invite/${token}`);
  await page.getByLabel("Password", { exact: true }).fill("short");
  await page.getByLabel("Repeat password").fill("short");
  await page.getByRole("button", { name: "Accept invitation" }).click();

  // The app's own text, not the browser's tooltip: the form is `noValidate`.
  await expect(page.locator(".gw-card").getByRole("alert")).toHaveText(
    "Password must be at least 8 characters.",
  );
  await expect(page.getByLabel("Password", { exact: true })).toHaveAttribute(
    "aria-invalid",
    "true",
  );
  // Nothing left the page, so the invitation is still there to accept below.
  expect(accepts).toBe(0);
});

test("the form shows it is working from the click until the next page", async ({ page }) => {
  await watchForDashboardChrome(page);
  const accept = await hold(page, /\/auth\/invite\/accept$/);
  const signIn = await hold(page, /\/api\/auth\/callback\/credentials/);

  await page.goto(`/invite/${token}`);
  await page.getByLabel("Your name").fill(INVITEE.name);
  await page.getByLabel("Password", { exact: true }).fill(INVITEE.password);
  await page.getByLabel("Repeat password").fill(INVITEE.password);
  await page.getByRole("button", { name: "Accept invitation" }).click();

  // The account is being created.
  await accept.reached;
  const creating = page.getByRole("button", { name: "Joining…" });
  await expect(creating).toBeDisabled();
  await expect(creating).toHaveAttribute("aria-busy", "true");
  await expect(creating.locator("svg.gw-spin")).toBeVisible();
  // What was typed is what is being sent.
  for (const field of ["Your name", "Repeat password"]) {
    await expect(page.getByLabel(field)).toHaveAttribute("readonly", "");
  }
  await expect(page.getByLabel("Password", { exact: true })).toHaveAttribute("readonly", "");

  // The account exists and the answer is back; the sign-in is still running.
  // An idle button in this gap would read as a request that was lost.
  accept.release();
  await signIn.reached;
  const signingIn = page.getByRole("button", { name: "Signing in…" });
  await expect(signingIn).toBeDisabled();
  await expect(signingIn).toHaveAttribute("aria-busy", "true");
  await expect(page.getByRole("button", { name: "Accept invitation" })).toHaveCount(0);

  signIn.release();
  await page.waitForURL(/\/metrics$/);
  // A new member has no authenticator and no grace period, so the dashboard
  // is shut until they set one up — from the first paint of the new page.
  await expect(page.getByRole("heading", { name: "2FA is required" })).toBeVisible();
  expect(await dashboardChromeSeen(page), "the dashboard was drawn before the enrolment screen").toBe(
    false,
  );

  // Back through the email, still signed in: the used link leads to the step
  // they stopped at, not to a page that sends them to an administrator.
  await page.goto(`/invite/${token}`);
  await page.waitForURL(/\/metrics$/);
  await expect(page.getByRole("heading", { name: "2FA is required" })).toBeVisible();
});

test("a used link points somebody signed out at signing in", async ({ page }) => {
  await page.goto(`/invite/${token}`);
  await expect(
    page.getByText("This invitation link no longer works", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Already accepted it?")).toBeVisible();
  await page.getByRole("link", { name: "Go to sign in" }).click();

  // Signing in the way they joined lands on the 2FA screen, with no new link.
  await page.getByLabel("Email").fill(INVITEE.email);
  await page.getByLabel("Password").fill(INVITEE.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "2FA is required" })).toBeVisible();
});
