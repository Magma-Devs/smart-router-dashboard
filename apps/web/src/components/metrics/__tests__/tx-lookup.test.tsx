import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { TransactionLookup } from "@sr/shared";

/**
 * The Transactions tab's look-up of one request. A request whose `relay_end`
 * the logs read don't hold - still in flight - is found, but whether it is a
 * transaction is on that event: the panel says it has no end yet, never that
 * it isn't a transaction.
 */

const answer = vi.hoisted(() => ({ data: null as TransactionLookup | null }));
vi.mock("@/hooks/use-api", () => ({
  useApi: () => ({ data: answer.data, error: null, isLoading: false }),
}));

const { TxLookupPanel } = await import("../TransactionLog");

const render = (data: TransactionLookup) => {
  answer.data = data;
  return renderToStaticMarkup(createElement(TxLookupPanel, { id: "7715000000000012345", rangeQ: "window=1h", rangeWords: "the last hour", onClose: () => {} }));
};

describe("a transaction look-up", () => {
  it("of a request with no end yet says so, not that it isn't a transaction", () => {
    const html = render({ available: true, found: true, row: null, noEnd: true });
    expect(html).toContain("has no end in the router&#x27;s logs yet");
    expect(html).not.toContain("isn&#x27;t a transaction");
  });

  it("of a request that ended as a read says it isn't a transaction", () => {
    const html = render({ available: true, found: true, row: null });
    expect(html).toContain("isn&#x27;t a transaction");
    expect(html).not.toContain("has no end");
  });
});
