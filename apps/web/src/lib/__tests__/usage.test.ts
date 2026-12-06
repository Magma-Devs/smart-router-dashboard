import { describe, expect, it } from "vitest";
import {
  askAnswerProps,
  askQuestionProps,
  AUTOCAPTURE,
  followUpSeconds,
  pageOf,
  profileOf,
  superPropsOf,
  tabOf,
  type UsageViewer,
} from "../usage";

describe("usage data's page and tab", () => {
  it("names the page and the tab", () => {
    expect(pageOf("/metrics")).toBe("metrics");
    expect(pageOf("/upstreams")).toBe("upstreams");
    expect(pageOf("/standalone")).toBe("standalone");
    expect(pageOf("/ask")).toBe("ask");
    expect(pageOf("/login")).toBe("other");
    expect(tabOf("/metrics", "?tab=errors")).toBe("errors");
    expect(tabOf("/metrics", "")).toBe("metrics");
    expect(tabOf("/team", "?tab=errors")).toBe("none");
  });
});

describe("the viewer's profile", () => {
  const viewer: UsageViewer = { id: "6f1e0c2a9b8d7e6f5a4b3c2d1e0f9a8b", staff: false, role: "approver", created: "2026-03", twoFactor: false, signIn: "google" };

  it("names a customer by tenant, role and id prefix, never an address", () => {
    expect(profileOf({ tenant: "tenant-a", viewer })).toEqual({
      $name: "tenant-a · approver · 6f1e0c2a",
      $created: "2026-03-01T00:00:00",
      tenant: "tenant-a",
      tenant_type: "customer",
      staff: false,
      role: "approver",
      two_factor: false,
      sign_in: "google",
    });
    // An address on a customer's answer is not used, whatever the api sent.
    const leaked = profileOf({ tenant: "tenant-a", viewer: { ...viewer, email: "ops@client.example" } });
    expect(JSON.stringify(leaked)).not.toContain("client.example");
  });

  it("names a staff member by their address", () => {
    expect(profileOf({ tenant: "tenant-a", viewer: { ...viewer, staff: true, email: "someone@magmadevs.com" } }))
      .toMatchObject({ $name: "someone@magmadevs.com", $email: "someone@magmadevs.com", staff: true });
  });

  it("leaves out what the api did not know", () => {
    const out = profileOf({ tenant: "t", viewer: { id: viewer.id, staff: false, role: "admin" } as UsageViewer });
    expect(out).toEqual({ $name: "t · admin · 6f1e0c2a", tenant: "t", tenant_type: "customer", staff: false, role: "admin" });
    expect(profileOf({ tenant: "t", viewer: { ...viewer, created: "2026-03-14" } })).not.toHaveProperty("$created");
  });
});

describe("how an Ask run ended", () => {
  const run = { createdAt: "2026-11-18T10:00:00.000Z", completedAt: "2026-11-18T10:00:12.340Z", error: null, answer: null };

  it("is the status, the seconds and the answer's size", () => {
    const answer = { summary: "s", sections: [{ title: "t", body: "b" }, { title: "u", body: "c" }], contractVersion: 1, answeredAt: run.completedAt, evidence: [] };
    expect(askAnswerProps({ ...run, status: "succeeded", answer } as Parameters<typeof askAnswerProps>[0]))
      .toEqual({ result: "succeeded", seconds: 12.34, sections: 2, evidence: 0 });
  });

  it("names the error code the catalog lists, any other as other", () => {
    expect(askAnswerProps({ ...run, status: "failed", error: { code: "ASK_TIMEOUT", message: "m" } })).toMatchObject({ result: "failed", error: "ASK_TIMEOUT" });
    expect(askAnswerProps({ ...run, status: "failed", error: { code: "ASK_NOT_FOUND", message: "m" } })).toMatchObject({ error: "other" });
  });

  it("is nothing for a run that has not ended", () => {
    for (const status of ["queued", "running", "cancelling"] as const) expect(askAnswerProps({ ...run, status, completedAt: null })).toBeNull();
  });
});

describe("who every event is from", () => {
  const viewer = { id: "6f1e0c2a9b8d7e6f5a4b3c2d1e0f9a8b", staff: false, role: "admin" } as UsageViewer;
  const config = { enabled: true as const, token: "tok", apiHost: "https://x.test", tenant: "tenant-a", tenantType: "internal_test" as const, deploymentMode: "managed" as const, version: "1.2.3", viewer };

  it("sets the tenant, its kind, the role and staff before the first event", () => {
    expect(superPropsOf(config)).toEqual({
      tenant: "tenant-a",
      tenant_type: "internal_test",
      deployment_mode: "managed",
      dashboard_version: "1.2.3",
      staff: false,
      role: "admin",
    });
    expect(profileOf(config)).toMatchObject({ tenant_type: "internal_test" });
  });

  it("an api that sends no kind is a customer's", () => {
    const { tenantType: _drop, ...older } = config;
    expect(superPropsOf(older as typeof config)).toMatchObject({ tenant_type: "customer" });
  });

  it("autocapture sends each clicked element's stable name", () => {
    expect(AUTOCAPTURE.capture_extra_attrs).toEqual(["data-track"]);
  });
});

describe("ask_question's fields", () => {
  const chat = "3f0c2a9e-8b1d-4c6e-9f2a-1b2c3d4e5f60";
  it("carries the conversation, the question's length and topic and where it came from, never the question", () => {
    const props = askQuestionProps({
      conversationId: chat,
      question: "Why did ETH1 requests fail?",
      newChat: true,
      context: { page: "ask" },
      origin: { page: "upstreams", chain: "ETH1", window: "1d" },
    });
    expect(props).toEqual({
      view: "full",
      page: "ask",
      new_chat: true,
      chain: false,
      conversation_id: chat,
      question_length: 27,
      topic: "error",
      from_page: "upstreams",
      selected_chain: "ETH1",
      selected_window: "1d",
    });
    expect(JSON.stringify(props)).not.toContain("Why did");
  });

  it("opened on Ask first: no page it came from; the chat's own chain wins", () => {
    expect(askQuestionProps({ conversationId: chat, question: "hi", newChat: false, context: { page: "ask", chain: "BASE" }, origin: null }))
      .toEqual({ view: "full", page: "ask", new_chat: false, chain: true, conversation_id: chat, question_length: 2, topic: "other", selected_chain: "BASE" });
  });

  it("ask_answer names its conversation", () => {
    expect(askAnswerProps({ chatId: chat, status: "succeeded", createdAt: "2026-01-01T00:00:00Z", completedAt: "2026-01-01T00:00:10Z", error: null, answer: null }))
      .toMatchObject({ conversation_id: chat, result: "succeeded", seconds: 10 });
  });
});

describe("a follow-up", () => {
  it("is a question after an answer in the same conversation, timed from that answer", () => {
    expect(followUpSeconds({ conversation: "c1", lastAnswerAt: 1_000 }, "c1", 31_000)).toBe(30);
    expect(followUpSeconds({ conversation: "c1", lastAnswerAt: null }, "c1", 31_000)).toBeNull();
    expect(followUpSeconds({ conversation: "c1", lastAnswerAt: 1_000 }, "c2", 31_000)).toBeNull();
    expect(followUpSeconds(null, "c1", 31_000)).toBeNull();
  });
});
