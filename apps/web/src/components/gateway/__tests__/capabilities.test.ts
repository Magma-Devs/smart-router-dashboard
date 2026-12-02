import { describe, expect, it } from "vitest";
import { capabilitiesOf } from "@/components/gateway/CapabilityTags";

describe("capabilitiesOf", () => {
  it("keeps only known addons, in canonical order", () => {
    // Input order is trace,archive,debug — output is always archive,debug,trace.
    expect(capabilitiesOf({ addons: ["trace", "archive", "debug"] })).toEqual([
      "archive",
      "debug",
      "trace",
    ]);
  });

  it("keeps the blockbook and solidity add-ons, after trace and before ws", () => {
    expect(capabilitiesOf({ addons: ["solidity", "archive"], hasWs: true })).toEqual(["archive", "solidity", "ws"]);
    expect(capabilitiesOf({ addons: ["Blockbook", "pruning"] })).toEqual(["blockbook"]);
    expect(capabilitiesOf({ addons: ["solidity", "blockbook", "trace"] })).toEqual(["trace", "blockbook", "solidity"]);
  });

  it("drops unknown addons (e.g. skip-verification tokens)", () => {
    expect(capabilitiesOf({ addons: ["archive", "pruning", "tokens-owner-indexed"] })).toEqual([
      "archive",
    ]);
  });

  it("keeps every other add-on when asked, after the known ones", () => {
    expect(capabilitiesOf({ addons: ["tokens-owner-indexed", "Archive", "bundler", " "], includeUnknown: true })).toEqual([
      "archive",
      "bundler",
      "tokens-owner-indexed",
    ]);
    expect(capabilitiesOf({ addons: ["pruning"], hasWs: true, includeUnknown: true })).toEqual(["ws", "pruning"]);
  });

  it("appends a derived ws capability", () => {
    expect(capabilitiesOf({ addons: ["archive"], hasWs: true })).toEqual(["archive", "ws"]);
    expect(capabilitiesOf({ hasWs: true })).toEqual(["ws"]);
  });

  it("is case-insensitive on addon names", () => {
    expect(capabilitiesOf({ addons: ["ARCHIVE", "Debug"] })).toEqual(["archive", "debug"]);
  });

  it("returns nothing when there are no capabilities", () => {
    expect(capabilitiesOf({})).toEqual([]);
    expect(capabilitiesOf({ addons: [] })).toEqual([]);
    expect(capabilitiesOf({ addons: ["pruning"] })).toEqual([]);
  });
});
