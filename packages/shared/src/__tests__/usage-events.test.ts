import { describe, expect, it } from "vitest";
import {
  askTopicOf,
  cleanUsageProps,
  isTrackName,
  isUsageEventName,
  TENANT_TYPES,
  USAGE_EVENT_NAMES,
  USAGE_VIEWS,
  usageViewOf,
} from "../constants/usage-events.js";

const CHAT = "3f0c2a9e-8b1d-4c6e-9f2a-1b2c3d4e5f60";

describe("cleanUsageProps", () => {
  it("keeps the fields the catalog allows, in their form", () => {
    expect(cleanUsageProps("view_ready", { page: "metrics", tab: "errors", seconds: 4.26, reads: 3, failed: 0 }))
      .toEqual({ page: "metrics", tab: "errors", seconds: 4.3, reads: 3, failed: 0 });
    expect(cleanUsageProps("ask_question", { view: "panel", page: "metrics", new_chat: false, chain: true }))
      .toEqual({ view: "panel", page: "metrics", new_chat: false, chain: true });
    expect(cleanUsageProps("chain_pick", { chain: "ETH1", from: "list" })).toEqual({ chain: "ETH1", from: "list" });
    expect(cleanUsageProps("time_range_change", { from: "30m", to: "1d" })).toEqual({ from: "30m", to: "1d" });
  });

  it("drops a field the catalog doesn't list - an ID, typed text, a user", () => {
    expect(cleanUsageProps("row_open", { list: "errors", value: "0xabc", email: "a@b.c", request: "7708800000000000042" }))
      .toEqual({ list: "errors" });
  });

  it("drops a value not in its field's form", () => {
    expect(cleanUsageProps("view_ready", { page: "0xabc", seconds: -1, reads: "3" })).toEqual({});
    expect(cleanUsageProps("ask_question", { new_chat: "yes" })).toEqual({});
    expect(cleanUsageProps("tab_change", { from: "metrics", to: "request" })).toEqual({ from: "metrics" });
    expect(cleanUsageProps("chain_pick", { chain: "eth1; drop", from: "somewhere" })).toEqual({});
    expect(cleanUsageProps("time_range_change", { from: "2h", to: "1d" })).toEqual({ to: "1d" });
    expect(cleanUsageProps("view_ready", { seconds: 1e9, reads: 3.6 })).toEqual({ seconds: 86_400, reads: 4 });
  });

  it("keeps the time-to-information and effort events in their form", () => {
    expect(cleanUsageProps("view_ready", { page: "metrics", tab: "errors", seconds: 3.24, reads: 7, failed: 1 }))
      .toEqual({ page: "metrics", tab: "errors", seconds: 3.2, reads: 7, failed: 1 });
    expect(cleanUsageProps("help_open", { page: "metrics", tab: "metrics", text: "Requests answered" })).toEqual({ page: "metrics", tab: "metrics" });
  });

  it("refuses an event the catalog doesn't name", () => {
    expect(cleanUsageProps("password_typed", { kind: "hash" })).toBeNull();
    expect(isUsageEventName("toString")).toBe(false);
    expect(USAGE_EVENT_NAMES).toContain("view_ready");
  });

  it("names only what Mixpanel's own capture cannot see: no page views, links out or repeated clicks", () => {
    for (const name of ["page_view", "link_out", "rage_click", "visit_start"]) {
      expect(isUsageEventName(name), name).toBe(false);
      expect(cleanUsageProps(name, {})).toBeNull();
    }
    expect([...USAGE_EVENT_NAMES].sort()).toEqual([
      "ask_answer", "ask_copy", "ask_feedback", "ask_follow_up", "ask_leave", "ask_question",
      "chain_pick", "filter_use", "help_open", "idle_paused", "load_older", "panel_open", "router_pick",
      "row_open", "tab_change", "time_range_change", "view_problem", "view_ready", "visit_end",
    ]);
  });

  it("ask_question carries the conversation, the question's length and topic and where it came from - never the question", () => {
    expect(
      cleanUsageProps("ask_question", {
        view: "full", page: "ask", new_chat: true, chain: false, conversation_id: CHAT, question_length: 24,
        topic: "provider", from_page: "upstreams", selected_chain: "ETH1", selected_window: "1d", question: "why is node-a slow?",
      }),
    ).toEqual({
      view: "full", page: "ask", new_chat: true, chain: false, conversation_id: CHAT, question_length: 24,
      topic: "provider", from_page: "upstreams", selected_chain: "ETH1", selected_window: "1d",
    });
    expect(cleanUsageProps("ask_question", { conversation_id: "ETH1 is slow", topic: "secrets", from_page: "elsewhere", selected_window: "2h" })).toEqual({});
  });

  it("the Ask follow-through events carry the conversation and how it went", () => {
    expect(cleanUsageProps("ask_feedback", { conversation_id: CHAT, rating: "up", comment: "great" })).toEqual({ conversation_id: CHAT, rating: "up" });
    expect(cleanUsageProps("ask_feedback", { conversation_id: CHAT, rating: "meh" })).toEqual({ conversation_id: CHAT });
    expect(cleanUsageProps("ask_follow_up", { conversation_id: CHAT, seconds: 12.34 })).toEqual({ conversation_id: CHAT, seconds: 12.3 });
    expect(cleanUsageProps("ask_copy", { conversation_id: CHAT, text: "the answer" })).toEqual({ conversation_id: CHAT });
    expect(cleanUsageProps("ask_leave", { conversation_id: CHAT, seconds: 95, answers: 2, rated: true, to_page: "closed" }))
      .toEqual({ conversation_id: CHAT, seconds: 95, answers: 2, rated: true, to_page: "closed" });
    expect(cleanUsageProps("ask_answer", { conversation_id: CHAT, result: "succeeded" })).toEqual({ conversation_id: CHAT, result: "succeeded" });
  });

  it("visit_end is one event per visit: its id, length, exit page and how it ended", () => {
    expect(cleanUsageProps("visit_end", { visit_id: CHAT, seconds: 600.04, exit_page: "metrics", exit_tab: "errors", views: 7, ended_by: "idle", email: "a@b.c" }))
      .toEqual({ visit_id: CHAT, seconds: 600, exit_page: "metrics", exit_tab: "errors", views: 7, ended_by: "idle" });
    expect(cleanUsageProps("visit_end", { visit_id: "not an id", ended_by: "crashed" })).toEqual({});
  });

  it("keeps Ask's events to how it was used: never the question, the answer or the chat", () => {
    expect(cleanUsageProps("ask_open", { from: "shortcut", view: "full" })).toBeNull();
    expect(cleanUsageProps("ask_question", { view: "panel", page: "metrics", new_chat: true, chain: false, question: "why is ETH1 slow?", chatId: "c-1" }))
      .toEqual({ view: "panel", page: "metrics", new_chat: true, chain: false });
    expect(cleanUsageProps("ask_question", { page: "team", chain: "ETH1" })).toEqual({});
    expect(cleanUsageProps("ask_answer", { result: "failed", error: "ASK_TIMEOUT", seconds: 41.26, sections: 3, evidence: 7, summary: "ETH1 is slow because" }))
      .toEqual({ result: "failed", error: "ASK_TIMEOUT", seconds: 41.3, sections: 3, evidence: 7 });
    expect(cleanUsageProps("ask_answer", { result: "running", error: "something the model said" })).toEqual({});
  });

  it("takes ids out of an api path, so a view never carries one", () => {
    expect(usageViewOf("/api/metrics/upstreams?window=1d&spec=ETH1")).toBe("/api/metrics/upstreams");
    expect(usageViewOf("/api/requests/0xabcdef0123")).toBe("/api/requests/:id");
    expect(usageViewOf("/api/transactions/7708800000000000042?window=30d")).toBe("/api/transactions/:id");
    expect(usageViewOf("/api/transactions/over-time?window=1d")).toBe("/api/transactions/over-time");
    expect(usageViewOf("https://example.com/api/x")).toBeNull();
    expect(cleanUsageProps("view_problem", { view: "/api/requests/abc123", problem: "slow", seconds: 12 }))
      .toEqual({ view: "/api/requests/:id", problem: "slow", seconds: 12 });
  });

  it("never keeps what was typed into a look-up, whatever it is made of", () => {
    // A client's own request ID is any text: words and hyphens read like a path.
    for (const typed of ["john-smith", "acmebank-withdrawal", "order", "errors", "My Order", "a/b", "%2Fapi%2Fmetrics%2Fchains"]) {
      expect(usageViewOf(`/api/requests/${encodeURIComponent(typed)}?window=30d`)).toBe("/api/requests/:id");
      expect(usageViewOf(`/api/transactions/${encodeURIComponent(typed)}`)).toBe("/api/transactions/:id");
    }
    expect(usageViewOf("/api/requests/a/b")).toBeNull();
  });

  it("a view is one of the listed reads, or nothing", () => {
    for (const view of USAGE_VIEWS) expect(usageViewOf(`${view}?window=1d`)).toBe(view);
    expect(usageViewOf("/api/metrics/not-a-read")).toBeNull();
    expect(usageViewOf("/api/metrics")).toBeNull();
    expect(usageViewOf("/api/")).toBeNull();
    expect(cleanUsageProps("view_problem", { view: "/api/metrics/not-a-read", problem: "slow", seconds: 12 }))
      .toEqual({ problem: "slow", seconds: 12 });
  });
});

describe("askTopicOf", () => {
  it("files a question under one topic from its words, error first", () => {
    expect(askTopicOf("Why did requests fail on ETH1 last night?")).toBe("error");
    expect(askTopicOf("Which provider is slowest?")).toBe("provider");
    expect(askTopicOf("How many requests did we serve this week?")).toBe("usage");
    expect(askTopicOf("Is Base behind on blocks?")).toBe("chain");
    expect(askTopicOf("hello there")).toBe("other");
    expect(askTopicOf("")).toBe("other");
  });
});

describe("isTrackName", () => {
  it("takes an area and a name in lower case, nothing typed or dynamic", () => {
    expect(isTrackName("upstreams.endpoint_url")).toBe(true);
    expect(isTrackName("errors.request_row")).toBe(true);
    expect(isTrackName("endpoint_url")).toBe(false);
    expect(isTrackName("Upstreams.Row")).toBe(false);
    expect(isTrackName("upstreams.0xabc def")).toBe(false);
    expect(isTrackName("a@b.c")).toBe(false);
    expect(isTrackName(`a.${"b".repeat(80)}`)).toBe(false);
    expect(isTrackName(42)).toBe(false);
  });
});

describe("TENANT_TYPES", () => {
  it("names the three kinds of deployment", () => {
    expect([...TENANT_TYPES]).toEqual(["customer", "internal_test", "demo"]);
  });
});
