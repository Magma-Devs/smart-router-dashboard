import { describe, expect, it } from "vitest";
import { askReadOperations, askReadParameters, assertAskRead } from "../services/ask/mcp.js";
import { listErrorCodes, referenceEntries } from "../services/ask/router-reference.js";
import { registryAnswer } from "./ask-reference-fixture.js";

const window = { start: 1, end: 2 };

describe("the router reference's local read policy", () => {
  it.each([
    ["router.error_codes", {}],
    ["router.error_codes", { name: "CHAIN_EXECUTION_REVERTED", detail: "full" }],
    ["router.error_codes", { code: 0 }],
    ["router.error_codes", { category: "external", subCategory: "rate_limit", retryable: true }],
    ["router.events", {}],
    ["router.events", { event: "relay_end", detail: "full" }],
  ])("admits %s %j", (operation, parameters) => {
    expect(() => assertAskRead(operation, parameters)).not.toThrow();
  });

  it.each([
    ["router.error_codes", { name: "chain_execution_reverted" }],
    ["router.error_codes", { name: "NODE RATE LIMITED" }],
    ["router.error_codes", { name: `A${"B".repeat(100)}` }],
    ["router.error_codes", { code: -32000 }],
    ["router.error_codes", { code: 1.5 }],
    ["router.error_codes", { code: "3101" }],
    ["router.error_codes", { category: "External" }],
    ["router.error_codes", { subCategory: "rate-limit" }],
    ["router.error_codes", { retryable: "true" }],
    ["router.error_codes", { detail: "all" }],
    ["router.error_codes", { name: "NODE_RATE_LIMITED", tenantId: "other" }],
    ["router.events", { event: "Relay End" }],
    ["router.events", { event: `a${"b".repeat(64)}` }],
    ["router.events", { event: "relay_end", name: "X" }],
    ["router.staff", {}],
  ])("refuses %s %j", (operation, parameters) => {
    expect(() => assertAskRead(operation, parameters)).toThrow();
  });

  it("reads a named code or event whole and a listing by name alone, and offers the model no choice", () => {
    const detailOf = (operation: string, parameters: Record<string, unknown>) =>
      askReadParameters(operation, parameters, window).detail;
    expect(detailOf("router.error_codes", { name: "NODE_RATE_LIMITED" })).toBe("full");
    // UNKNOWN_ERROR is code 0.
    expect(detailOf("router.error_codes", { code: 0 })).toBe("full");
    expect(detailOf("router.events", { event: "relay_end" })).toBe("full");
    expect(detailOf("router.error_codes", {})).toBe("summary");
    expect(detailOf("router.error_codes", { category: "external", retryable: true })).toBe(
      "summary",
    );
    expect(detailOf("router.events", {})).toBe("summary");
    // Only the reference has it: no other read gains a parameter.
    expect(askReadParameters("metrics.metadata", { metric: "up" }, window)).toEqual({
      metric: "up",
    });
    const offered = (toolName: string) =>
      Object.keys(
        askReadOperations().find((entry) => entry.toolName === toolName)!.inputSchema.shape,
      ).sort();
    expect(offered("router_error_codes")).toEqual([
      "category",
      "code",
      "name",
      "retryable",
      "sourceId",
      "subCategory",
    ]);
    expect(offered("router_events")).toEqual(["event", "sourceId"]);
  });
});

describe("a listing of error codes as the model reads it", () => {
  it("keeps every code under what it shares with the others, at a fraction of the size", () => {
    const answer = registryAnswer();
    const listed = listErrorCodes(answer)!;
    const groups = listed.groups as Array<{
      category: string;
      subCategory?: string;
      retryable: boolean;
      codes: string[];
    }>;
    expect(groups.flatMap((group) => group.codes).sort()).toEqual(
      answer.errorCodes.map((entry) => `${entry.code} ${entry.name}`).sort(),
    );
    for (const entry of answer.errorCodes)
      expect(
        groups.find((group) => group.codes.includes(`${entry.code} ${entry.name}`)),
        entry.name,
      ).toMatchObject({ category: entry.category, retryable: entry.retryable });
    // Two groups never state the same thing, and a sub-category keeps its own.
    expect(
      new Set(groups.map((g) => JSON.stringify([g.category, g.subCategory, g.retryable]))).size,
    ).toBe(groups.length);
    expect(groups.some((group) => group.subCategory === "rate_limit")).toBe(true);
    expect(listed).toMatchObject({ releases: ["v1.8.0"], counts: answer.counts });
    expect(Buffer.byteLength(JSON.stringify(listed))).toBeLessThan(
      Buffer.byteLength(JSON.stringify(answer)) / 2,
    );
  });

  it("says which releases have a code another release these routers run lacks", () => {
    const answer = registryAnswer();
    answer.errorCodes[0]!.versions = ["v1.8.0"];
    const first = answer.errorCodes[0]!;
    const codes = (listErrorCodes(answer)!.groups as Array<{ codes: string[] }>).flatMap(
      (group) => group.codes,
    );
    expect(codes).toContain(`${first.code} ${first.name} (v1.8.0 only)`);
  });

  it("leaves a whole answer, an event's and any other shape as they came", () => {
    const { detail: _detail, ...whole } = registryAnswer();
    expect(listErrorCodes(whole)).toBeNull();
    expect(listErrorCodes({ releases: ["v1.8.0"], detail: "summary", events: [] })).toBeNull();
    expect(listErrorCodes({ ...registryAnswer(), errorCodes: [{ name: "X" }] })).toBeNull();
    expect(listErrorCodes(null)).toBeNull();
  });

  it("counts a reference answer's entries, and no other read's", () => {
    expect(referenceEntries("router.error_codes", registryAnswer())).toBe(
      registryAnswer().errorCodes.length,
    );
    expect(referenceEntries("router.events", { events: [] })).toBe(0);
    expect(referenceEntries("router.events", registryAnswer())).toBeNull();
    expect(referenceEntries("metrics.query", { events: [{}], errorCodes: [{}] })).toBeNull();
    expect(referenceEntries("constructor", { events: [] })).toBeNull();
    expect(referenceEntries("router.error_codes", undefined)).toBeNull();
  });
});
