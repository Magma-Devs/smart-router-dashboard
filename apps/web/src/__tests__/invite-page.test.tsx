import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HOME_PATH } from "@/lib/home-path";
import type { EnrolmentVerdict } from "@/lib/enrolment-gate";

/**
 * What `/invite/<token>` answers when the api calls the link dead: the page
 * decides from the api's read of the session, so these stub that read.
 */

const previewInvitation = vi.fn();
const readEnrolmentVerdict = vi.fn<() => Promise<EnrolmentVerdict>>();
const auth = vi.fn();
/** Next's `redirect` throws; a stub that returned would render past it. */
class Redirected extends Error {
  constructor(readonly to: string) {
    super(to);
  }
}

vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Redirected(to);
  },
}));
vi.mock("@/auth", () => ({ auth }));
vi.mock("@/auth.config", () => ({ oauthProviderFlags: { google: false, github: false } }));
vi.mock("@/lib/bootstrap", () => ({ previewInvitation, fetchBootstrap: async () => null }));
vi.mock("@/lib/enrolment-verdict", () => ({ readEnrolmentVerdict }));

const { default: InvitePage } = await import("@/app/invite/[token]/page");

async function open(): Promise<string> {
  return renderToStaticMarkup(
    await InvitePage({
      params: Promise.resolve({ token: "tok" }),
      searchParams: Promise.resolve({}),
    }),
  );
}

const known = (enrolmentRequired: boolean): EnrolmentVerdict => ({
  state: "known",
  twoFactor: { enrolled: !enrolmentRequired, enrolmentRequired, graceEndsAt: null, daysLeft: null },
});

beforeEach(() => {
  vi.stubEnv("AUTH_MODE", "enabled");
  previewInvitation.mockReset().mockResolvedValue(null);
  readEnrolmentVerdict.mockReset();
  auth.mockReset().mockResolvedValue({ user: { email: "dana@example.com" } });
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe("a dead invitation link", () => {
  it("sends somebody who stopped at the 2FA screen back to it", async () => {
    readEnrolmentVerdict.mockResolvedValue(known(true));
    await expect(open()).rejects.toMatchObject({ to: HOME_PATH });
  });

  it("offers the dashboard to somebody signed in and set up", async () => {
    readEnrolmentVerdict.mockResolvedValue(known(false));
    const markup = await open();
    expect(markup).toContain("no longer works");
    expect(markup).toContain("dana@example.com");
    expect(markup).toContain("Go to the dashboard");
  });

  it("offers signing in when the api does not vouch for the session, cookie or not", async () => {
    readEnrolmentVerdict.mockResolvedValue({ state: "unknown" });
    const markup = await open();
    expect(markup).toContain("Already accepted it?");
    expect(markup).toContain("Go to sign in");
    expect(markup).not.toContain("dana@example.com");
  });
});

describe("a live invitation link", () => {
  it("is not redirected away from, whoever is signed in", async () => {
    previewInvitation.mockResolvedValue({
      email: "ade@example.com",
      role: "approver",
      expiresAt: "",
    });
    const markup = await open();
    expect(markup).toContain("You are already signed in");
    expect(readEnrolmentVerdict).not.toHaveBeenCalled();
  });
});
