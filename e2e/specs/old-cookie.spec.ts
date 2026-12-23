import {
  apiCall,
  bearerFor,
  inviteMember,
  signInApi,
  type SeededMember,
} from "../support/api.js";
import { WEB_URL } from "../support/env.js";
import { enrolledMember, expect, test } from "../support/fixtures.js";

/**
 * A browser whose session cookie outlived the api's session.
 *
 * The web's edge gate reads only the cookie; the api reads the session row. A
 * cookie the api refuses must not keep anybody from signing in again.
 */

const SESSION_COOKIE = "authjs.session-token";

let member: Required<SeededMember>;

test.beforeAll(async ({ operator }) => {
  member = await enrolledMember(
    await inviteMember(operator.token, {
      email: "e2e.oldcookie@example.com",
      password: "oldcookie-chose-this-5512",
      name: "Noa Peretz",
    }),
  );
});

test("a cookie from 31 days ago opens the sign-in page and is cleared", async ({ page, context }) => {
  const live = await signInApi(member.email, member.password, member.authenticator);
  const old = bearerFor(live.userId, member.email, live.sessionId, "requester", {
    signedInDaysAgo: 31,
  });
  await context.addCookies([{ name: SESSION_COOKIE, value: old, url: WEB_URL }]);

  await page.goto("/metrics");

  await expect(page.getByLabel("Password")).toBeVisible();
  expect(new URL(page.url()).pathname).toBe("/login");
  const left = (await context.cookies()).filter((c) => c.name === SESSION_COOKIE);
  expect(left).toEqual([]);
});

test("a Google sign-in reaches its code step past a dead session's cookie", async ({ page, context }) => {
  const dead = await signInApi(member.email, member.password, member.authenticator);
  expect((await apiCall("POST", "/auth/sign-out", { token: dead.token })).status).toBe(200);

  // What the Google callback leaves behind for an account with 2FA: the api's
  // challenge, parked in the handoff cookie.
  const step = await apiCall<{ challenge: string }>("POST", "/auth/sign-in", {
    body: { email: member.email, password: member.password },
  });
  const handoff = Buffer.from(
    JSON.stringify({ challenge: step.body?.challenge, email: member.email, provider: "google" }),
  ).toString("base64url");
  await context.addCookies([
    { name: SESSION_COOKIE, value: dead.token, url: WEB_URL },
    { name: "sr_2fa", value: handoff, url: WEB_URL, httpOnly: true },
  ]);

  await page.goto("/login?step=code");
  await page.getByLabel("Authenticator code").fill(await member.authenticator.next());
  await page.getByRole("button", { name: "Verify" }).click();

  await page.waitForURL(/\/metrics$/);
  await expect(page.locator(".gw-app")).toBeVisible();
});
