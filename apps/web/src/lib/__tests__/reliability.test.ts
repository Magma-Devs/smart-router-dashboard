import { describe, expect, it } from "vitest";
import { answeredWords } from "../reliability";

describe("answeredWords", () => {
  it("shows two decimals, rounded down", () => {
    // 99.992% answered reads 99.99%.
    expect(answeredWords(99_992, 8)?.value).toBe("99.99%");
    // 99.0099% reads 99.00%, not 99.01%.
    expect(answeredWords(1_000, 10)).toEqual({ value: "99.00%", sub: "of 1.0K requests" });
    expect(answeredWords(99_985, 15)?.value).toBe("99.98%");
  });

  it("never reads 100% while a request failed", () => {
    expect(answeredWords(215_462_876, 2_397)).toEqual({ value: "99.99%", sub: "of 215.47M requests" });
    expect(answeredWords(900_000_000, 3)?.value).toBe("99.99%");
    expect(answeredWords(900_000_000, 3)?.sub).toBe("of 900.00M requests");
  });

  it("says 100% only when none failed, and nothing with no requests", () => {
    expect(answeredWords(5_000, 0)).toEqual({ value: "100%", sub: "of 5.0K requests" });
    expect(answeredWords(0, 0)).toBeNull();
  });
});
