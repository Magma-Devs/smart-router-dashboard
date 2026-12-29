import { describe, expect, it } from "vitest";
import { pinCarrierFor } from "../pin-support";

describe("pinCarrierFor", () => {
  it("sends the pin as a header on HTTP", () => {
    expect(pinCarrierFor("http")).toBe("header");
  });

  it("carries the pin as call metadata on gRPC", () => {
    expect(pinCarrierFor("grpc")).toBe("metadata");
  });

  it("has no way to pin a WebSocket — the router reads no directives there", () => {
    expect(pinCarrierFor("ws")).toBeNull();
  });
});
