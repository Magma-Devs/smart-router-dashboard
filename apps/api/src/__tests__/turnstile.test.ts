import { describe, expect, it, vi } from "vitest";
import { readTurnstileSettings } from "../config.js";
import {
  hostnameOf,
  TURNSTILE_TOKEN_MAX_LENGTH,
  TURNSTILE_VERIFY_URL,
  verifyTurnstileToken,
} from "../services/turnstile.js";

/**
 * The bot check's verdicts. The answers below are the shapes Cloudflare's
 * `siteverify` gives: a real pass, each documented error code, and what its
 * published testing secrets return.
 */

const SECRET = "0x4AAAAAAA-secret";
const HOST = "dash.example.com";

function answering(body: unknown, status = 200) {
  return vi.fn<typeof fetch>(async () => new Response(JSON.stringify(body), { status }));
}

const check = (fetchImpl: typeof fetch, over: Record<string, unknown> = {}) =>
  verifyTurnstileToken({
    secretKey: SECRET,
    token: "a-token",
    action: "sign_in",
    remoteIp: "203.0.113.9",
    expectedHostname: HOST,
    fetchImpl,
    ...over,
  });

const pass = { success: true, hostname: HOST, action: "sign_in", "error-codes": [] };

describe("a token Cloudflare vouches for", () => {
  it("passes, and Cloudflare is sent the secret, the token and the browser's address", async () => {
    const fetchImpl = answering(pass);
    expect(await check(fetchImpl)).toEqual({ outcome: "passed" });

    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe(TURNSTILE_VERIFY_URL);
    expect(init?.method).toBe("POST");
    const sent = init?.body as URLSearchParams;
    expect(Object.fromEntries(sent)).toEqual({
      secret: SECRET,
      response: "a-token",
      remoteip: "203.0.113.9",
    });
  });

  it("leaves the address out when it is not known", async () => {
    const fetchImpl = answering(pass);
    await check(fetchImpl, { remoteIp: null });
    expect((fetchImpl.mock.calls[0]![1]?.body as URLSearchParams).has("remoteip")).toBe(false);
  });

  it("is refused when it was minted on another host", async () => {
    const verdict = await check(answering({ ...pass, hostname: "dash.other.example.com" }));
    expect(verdict).toEqual({ outcome: "refused", reason: "minted on another host" });
  });

  it("is refused when it was minted for another form", async () => {
    const verdict = await check(answering({ ...pass, action: "password_forgot" }));
    expect(verdict).toEqual({ outcome: "refused", reason: "minted for another form" });
  });

  it("is refused when no action comes back at all", async () => {
    const { action: _action, ...noAction } = pass;
    expect((await check(answering(noAction))).outcome).toBe("refused");
  });

  it("is not compared with a host when the deployment has not said where it is served", async () => {
    const verdict = await check(answering({ ...pass, hostname: "anything.example" }), {
      expectedHostname: null,
    });
    expect(verdict).toEqual({ outcome: "passed" });
  });

  it("passes on a testing key, whose answer names no real page and no action", async () => {
    // Verbatim from siteverify with the secret 1x0000000000000000000000000000000AA.
    const verdict = await check(
      answering({
        challenge_ts: "2026-12-20T09:18:04.110Z",
        "error-codes": [],
        hostname: "example.com",
        metadata: { result_with_testing_key: true },
        success: true,
      }),
    );
    expect(verdict).toEqual({ outcome: "passed" });
  });
});

describe("a token that does not pass is refused", () => {
  it.each([undefined, null, "", 7, { token: "x" }])("with no token (%j), without asking Cloudflare", async (token) => {
    const fetchImpl = answering(pass);
    expect(await check(fetchImpl, { token })).toEqual({ outcome: "refused", reason: "no token" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("when it is longer than any token Cloudflare mints, without asking", async () => {
    const fetchImpl = answering(pass);
    const verdict = await check(fetchImpl, { token: "x".repeat(TURNSTILE_TOKEN_MAX_LENGTH + 1) });
    expect(verdict.outcome).toBe("refused");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it.each([
    ["invalid-input-response"],
    ["timeout-or-duplicate"],
    ["missing-input-response"],
    ["bad-request"],
    ["a-code-nobody-documented"],
  ])("on %s", async (code) => {
    const verdict = await check(answering({ success: false, "error-codes": [code] }));
    expect(verdict).toEqual({ outcome: "refused", reason: code });
  });

  it("on a refusal with no code", async () => {
    const verdict = await check(answering({ success: false, "error-codes": [] }));
    expect(verdict).toEqual({ outcome: "refused", reason: "not verified" });
  });

  it("when a token fault comes beside one of ours", async () => {
    const verdict = await check(
      answering({ success: false, "error-codes": ["internal-error", "invalid-input-response"] }),
    );
    expect(verdict.outcome).toBe("refused");
  });

  it.each([400, 403, 413, 429])("when siteverify answers %i", async (status) => {
    expect((await check(answering({}, status))).outcome).toBe("refused");
  });
});

describe("a fault that is ours or Cloudflare's is unavailable, never a refusal", () => {
  it.each([["invalid-input-secret"], ["missing-input-secret"], ["internal-error"]])(
    "on %s",
    async (code) => {
      const verdict = await check(answering({ success: false, "error-codes": [code] }));
      expect(verdict).toEqual({ outcome: "unavailable", reason: `siteverify: ${code}` });
    },
  );

  it.each([500, 502, 503])("when siteverify answers %i", async (status) => {
    expect((await check(answering({}, status))).outcome).toBe("unavailable");
  });

  it("when siteverify does not answer", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => {
      throw new TypeError("fetch failed");
    });
    expect(await check(fetchImpl)).toEqual({
      outcome: "unavailable",
      reason: "siteverify did not answer (TypeError)",
    });
  });

  it("when the answer is not JSON", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response("<html>", { status: 200 }));
    expect((await check(fetchImpl)).outcome).toBe("unavailable");
  });

  it.each([null, "ok", { success: "true" }, {}])("when the answer is %j", async (body) => {
    expect((await check(answering(body))).outcome).toBe("unavailable");
  });
});

describe("hostnameOf", () => {
  it("is the host of the deployment's web origin", () => {
    expect(hostnameOf("https://dash.example.com")).toBe("dash.example.com");
    expect(hostnameOf("http://localhost:3000")).toBe("localhost");
  });

  it("is null when the origin is unset or not a URL", () => {
    expect(hostnameOf(undefined)).toBeNull();
    expect(hostnameOf("dash.example.com")).toBeNull();
  });
});

describe("readTurnstileSettings", () => {
  it("is off with neither key, and says nothing is wrong", () => {
    expect(readTurnstileSettings({})).toEqual({
      enabled: false,
      siteKey: null,
      secretKey: null,
      problem: null,
    });
  });

  it("is on with both keys", () => {
    expect(
      readTurnstileSettings({ TURNSTILE_SITE_KEY: " 0xSITE ", TURNSTILE_SECRET_KEY: "0xSECRET" }),
    ).toEqual({ enabled: true, siteKey: "0xSITE", secretKey: "0xSECRET", problem: null });
  });

  it.each([
    [{ TURNSTILE_SITE_KEY: "0xSITE" }, "TURNSTILE_SITE_KEY is set without TURNSTILE_SECRET_KEY"],
    [{ TURNSTILE_SECRET_KEY: "0xSECRET" }, "TURNSTILE_SECRET_KEY is set without TURNSTILE_SITE_KEY"],
    [
      { TURNSTILE_SITE_KEY: "0xSITE", TURNSTILE_SECRET_KEY: "   " },
      "TURNSTILE_SITE_KEY is set without TURNSTILE_SECRET_KEY",
    ],
  ])("stays off with one key, hands out neither, and says which is missing", (env, problem) => {
    expect(readTurnstileSettings(env)).toEqual({
      enabled: false,
      siteKey: null,
      secretKey: null,
      problem,
    });
  });
});
