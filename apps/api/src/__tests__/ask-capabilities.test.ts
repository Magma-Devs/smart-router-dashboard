import { describe, expect, it } from "vitest";
import { ASK_CAPABILITIES_QUESTION, ASK_LIMITS, ASK_STARTERS } from "@sr/shared";
import { askCapabilities } from "../services/ask/capabilities.js";
import { askReadOperations } from "../services/ask/mcp.js";

const starters = ASK_STARTERS.flatMap((group) => group.starters);
const METRICS = { operationIds: ["metrics.query", "router.error_codes"] };
const LOGS = { operationIds: ["logs.query_range"] };
const STATUS = { operationIds: ["status.chain_events"] };
const examples = (sources: Parameters<typeof askCapabilities>[0]) =>
  askCapabilities(sources).canAnswer.flatMap((topic) => topic.examples);

describe("the questions a new chat offers", () => {
  it("rest only on reads Ask's own policy admits", () => {
    const admitted = askReadOperations().map((entry) => entry.operationId);
    for (const { question, needs } of starters) {
      expect(needs.length, question).toBeGreaterThan(0);
      for (const id of needs) expect(admitted, question).toContain(id);
    }
  });
  it("are distinct, sendable as they stand, and name no chain to fill in", () => {
    const questions = starters.map(({ question }) => question);
    expect(new Set([...questions, ASK_CAPABILITIES_QUESTION]).size).toBe(questions.length + 1);
    for (const question of questions) {
      expect(question.length).toBeLessThanOrEqual(ASK_LIMITS.title);
      expect(question).not.toMatch(/[<>{}[\]]|\bETH1\b/);
    }
  });
});

describe("what Ask can do on a deployment", () => {
  it("offers every question where every read is granted, and names nothing missing", () => {
    const answer = askCapabilities([METRICS, LOGS, STATUS]);
    expect(examples([METRICS, LOGS, STATUS])).toEqual(starters.map(({ question }) => question));
    expect(answer).not.toHaveProperty("notConnected");
    expect(answer.limits).toContain("45 days");
  });
  it("leaves out what a missing source would answer, and says it is not connected", () => {
    const answer = askCapabilities([METRICS, LOGS]);
    const text = JSON.stringify(answer.canAnswer);
    expect(text).not.toContain("incident");
    expect(text).not.toContain("upgrade");
    // The topic keeps what the metrics answer.
    expect(text).toContain("Is any provider behind on blocks?");
    expect(answer.notConnected).toEqual([expect.stringContaining("status pages")]);
  });
  it("needs every read of a question, and drops a topic with none left", () => {
    expect(examples([METRICS])).not.toContain("Were any transactions rejected today, and why?");
    expect(askCapabilities([STATUS]).canAnswer).toEqual([
      expect.objectContaining({
        topic: "Providers and networks",
        examples: [
          "Did any provider report an incident this week?",
          "Are any network upgrades coming up?",
        ],
      }),
    ]);
    expect(askCapabilities([])).toMatchObject({ canAnswer: [], notConnected: { length: 4 } });
  });
});
