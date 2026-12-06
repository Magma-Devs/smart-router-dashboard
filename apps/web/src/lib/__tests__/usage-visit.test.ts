import { describe, expect, it } from "vitest";
import {
  isLastTab,
  newVisit,
  TAB_GONE_MS,
  tabsFrom,
  VISIT_IDLE_MS,
  visitEndProps,
  visitFrom,
  visitIdle,
  visitOnStart,
  visitTouch,
} from "../usage-visit";

const T0 = 1_700_000_000_000;

describe("a visit", () => {
  it("goes on across pages and tabs, counting what was opened and where it ended", () => {
    let v = newVisit("v1", T0);
    v = visitTouch(v, T0 + 1_000, { page: "metrics", tab: "metrics" });
    v = visitTouch(v, T0 + 60_000, { page: "metrics", tab: "errors" });
    v = visitTouch(v, T0 + 90_000);
    expect(visitEndProps(v, "closed")).toEqual({ visit_id: "v1", seconds: 90, exit_page: "metrics", exit_tab: "errors", views: 2, ended_by: "closed" });
  });

  it("ends after 30 minutes with no activity", () => {
    const v = visitTouch(newVisit("v1", T0), T0 + 5_000);
    expect(visitIdle(v, T0 + 5_000 + VISIT_IDLE_MS)).toBe(false);
    expect(visitIdle(v, T0 + 5_001 + VISIT_IDLE_MS)).toBe(true);
  });

  it("a page starting goes on with the stored visit, or ends it and starts anew", () => {
    const stored = newVisit("old", T0);
    expect(visitOnStart(stored, T0 + 60_000, "new")).toEqual({ visit: stored, ended: null });
    const late = visitOnStart(stored, T0 + VISIT_IDLE_MS + 1, "new");
    expect(late.ended).toBe(stored);
    expect(late.visit.id).toBe("new");
    expect(visitOnStart(null, T0, "new")).toEqual({ visit: newVisit("new", T0), ended: null });
  });

  it("activity never moves the last time backwards", () => {
    expect(visitTouch(newVisit("v", T0 + 10), T0).last).toBe(T0 + 10);
  });

  it("only the last open tab ends a visit when it closes", () => {
    expect(isLastTab({ me: T0 }, "me", T0)).toBe(true);
    expect(isLastTab({ me: T0, other: T0 - 10_000 }, "me", T0)).toBe(false);
    expect(isLastTab({ me: T0, other: T0 - TAB_GONE_MS }, "me", T0)).toBe(true);
  });

  it("reads only what it stored", () => {
    const v = newVisit("v1", T0, "ask", "none");
    expect(visitFrom(JSON.stringify(v))).toEqual(v);
    expect(visitFrom("{\"id\":1}")).toBeNull();
    expect(visitFrom("not json")).toBeNull();
    expect(visitFrom(null)).toBeNull();
    expect(tabsFrom(JSON.stringify({ a: T0, b: "x", c: T0 - TAB_GONE_MS * 5 }), T0)).toEqual({ a: T0 });
    expect(tabsFrom("[", T0)).toEqual({});
  });
});
