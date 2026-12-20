import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BotCheckTokens, takeBotCheckToken } from "../bot-check-tokens";

/**
 * The hand-out rule for the bot check's tokens: each one leaves once, and
 * handing one out asks the widget for the next. A sign-in for an account with
 * no authenticator spends two.
 */

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

function attached() {
  const tokens = new BotCheckTokens();
  const mintNext = vi.fn();
  tokens.attach(mintNext);
  return { tokens, mintNext };
}

describe("BotCheckTokens", () => {
  it("hands out the held token once, and asks the widget for the next", async () => {
    const { tokens, mintNext } = attached();
    tokens.offer("first");

    expect(await tokens.take(1000)).toBe("first");
    expect(mintNext).toHaveBeenCalledTimes(1);

    // The same token is never handed out twice: the second take waits.
    const second = tokens.take(1000);
    tokens.offer("second");
    expect(await second).toBe("second");
    expect(mintNext).toHaveBeenCalledTimes(2);
  });

  it("waits for a token the widget has not minted yet", async () => {
    const { tokens } = attached();
    const taken = tokens.take(1000);
    await vi.advanceTimersByTimeAsync(400);
    tokens.offer("late");
    expect(await taken).toBe("late");
  });

  it("answers null when none arrives in time, and the late one is kept for the next take", async () => {
    const { tokens, mintNext } = attached();
    const taken = tokens.take(1000);
    await vi.advanceTimersByTimeAsync(1000);
    expect(await taken).toBeNull();
    expect(mintNext).not.toHaveBeenCalled();

    tokens.offer("after");
    expect(await tokens.take(1000)).toBe("after");
  });

  it("serves two waiting takes in order, one token each", async () => {
    const { tokens } = attached();
    const a = tokens.take(1000);
    const b = tokens.take(1000);
    tokens.offer("one");
    tokens.offer("two");
    expect(await a).toBe("one");
    expect(await b).toBe("two");
  });

  it("does not hand out a token that expired", async () => {
    const { tokens } = attached();
    tokens.offer("stale");
    tokens.clear();
    const taken = tokens.take(1000);
    await vi.advanceTimersByTimeAsync(1000);
    expect(await taken).toBeNull();
  });

  it("releases a waiting take with null when the widget leaves the page, and drops its token", async () => {
    const { tokens, mintNext } = attached();
    const waiting = tokens.take(60_000);
    tokens.detach();
    expect(await waiting).toBeNull();

    tokens.offer("orphan");
    tokens.detach();
    const after = tokens.take(1000);
    await vi.advanceTimersByTimeAsync(1000);
    expect(await after).toBeNull();
    expect(mintNext).not.toHaveBeenCalled();
  });
});

describe("takeBotCheckToken", () => {
  it("answers undefined, and waits for nothing, where the deployment has no bot check", async () => {
    const { tokens } = attached();
    const onWaiting = vi.fn();
    expect(await takeBotCheckToken(tokens, null, onWaiting)).toBeUndefined();
    expect(await takeBotCheckToken(tokens, "", onWaiting)).toBeUndefined();
    expect(await takeBotCheckToken(tokens, undefined, onWaiting)).toBeUndefined();
    expect(onWaiting).not.toHaveBeenCalled();
  });

  it("hands out a held token without saying it is waiting", async () => {
    const { tokens } = attached();
    const onWaiting = vi.fn();
    tokens.offer("ready");
    expect(await takeBotCheckToken(tokens, "0xSITE", onWaiting)).toBe("ready");
    expect(onWaiting).not.toHaveBeenCalled();
  });

  it("says it is waiting when no token is held, then hands out the one that arrives", async () => {
    const { tokens } = attached();
    const onWaiting = vi.fn();
    const taken = takeBotCheckToken(tokens, "0xSITE", onWaiting, 1000);
    expect(onWaiting).toHaveBeenCalledTimes(1);
    tokens.offer("clicked");
    expect(await taken).toBe("clicked");
  });

  it("answers null when the check is not finished in time", async () => {
    const { tokens } = attached();
    const taken = takeBotCheckToken(tokens, "0xSITE", undefined, 1000);
    await vi.advanceTimersByTimeAsync(1000);
    expect(await taken).toBeNull();
  });
});
