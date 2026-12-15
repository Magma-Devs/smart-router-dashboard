/**
 * The words for the Overview's "Requests answered" card. Pure, so the number
 * a customer reads is pinned by tests.
 */
import { fmtNum } from "./format";

/**
 * The share of client requests that got an answer, to two decimals and
 * rounded DOWN: 99.992% reads 99.99%, and a share that would round up to
 * 100 while any request failed reads 99.99%, never 100%. Under it, what it
 * is a share of; the failures have a card of their own. Null with no
 * requests at all.
 */
export function answeredWords(served: number, failed: number): { value: string; sub: string } | null {
  const total = served + failed;
  if (!(total > 0)) return null;
  const sub = `of ${fmtNum(total)} requests`;
  if (failed <= 0) return { value: "100%", sub };
  // Hundredths of a percent, counted in whole numbers so a float like
  // 9998.9999 can't floor one step too low.
  const bp = Math.min(9_999, Math.floor((Math.max(0, served) * 10_000) / total));
  return { value: `${(bp / 100).toFixed(2)}%`, sub };
}
