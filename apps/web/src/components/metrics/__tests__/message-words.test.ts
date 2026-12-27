import { describe, expect, it } from "vitest";
import { messageWords } from "../request-log";

describe("messageWords - the message inside a JSON error body", () => {
  it("reads the message, nested or not", () => {
    expect(messageWords('{"error_message":"block not found"}')).toBe("block not found");
    expect(messageWords('{"jsonrpc":"2.0","id":1,"error":{"code":-32000,"message":"nonce too low"}}')).toBe("nonce too low");
    expect(messageWords('{"error":"bad request"}')).toBe("bad request");
  });

  it("prefers the message to a bare error name", () => {
    expect(messageWords('{"status_code":404,"error":"Not Found","message":"The requested component has not been found."}'))
      .toBe("The requested component has not been found.");
  });

  it("reads a body the logs cut short, up to the cut", () => {
    expect(messageWords('{"error_message":"requested block height is \\"too hi')).toBe('requested block height is "too hi');
    expect(messageWords('{"code":5,"message":"not fou')).toBe("not fou");
  });

  it("leaves everything else as it is", () => {
    for (const m of ["nonce too low", "HTTP 404", '{"code":5}', "{}", '{"code":5,"mess', '{"message":""}']) expect(messageWords(m)).toBe(m);
  });
});
