/**
 * One `visit_end` event per visit (docs/analytics.md). A visit is a person's
 * time on the dashboard in this browser, across its tabs and reloads, until
 * the last tab closes or 30 minutes pass with no activity. Its state lives in
 * `localStorage` per viewer, so every tab adds to the same visit; these are
 * the pure rules, `usage.ts` wires them to the page.
 *
 * Three ways a visit ends, each sending it once:
 *  - `closed`: the last open tab of the dashboard is closed (or reloaded:
 *    the reload then starts a new visit);
 *  - `idle`: 30 minutes with no activity while a tab is still open;
 *  - `late`: neither was seen (the browser was killed, the laptop slept) and
 *    the next visit finds the old one over: it is sent then, at the time of
 *    its last activity.
 */

export const VISIT_IDLE_MS = 30 * 60_000;
/** A tab that hasn't said it is open for this long is gone. */
export const TAB_GONE_MS = 75_000;

export interface Visit {
  id: string;
  /** Unix ms of its first and last activity. */
  start: number;
  last: number;
  /** The page and tab last opened. */
  page: string;
  tab: string;
  /** Pages and tabs opened during it. */
  views: number;
}

export type VisitEnd = "closed" | "idle" | "late";

export function newVisit(id: string, now: number, page = "other", tab = "none"): Visit {
  return { id, start: now, last: now, page, tab, views: 0 };
}

/** Whether a visit is over by idleness at `now`. */
export const visitIdle = (v: Visit, now: number): boolean => now - v.last > VISIT_IDLE_MS;

/**
 * A page starting usage data: the stored visit goes on unless it is over, in
 * which case it is returned as `ended` (to be sent `late`) and a new one
 * starts.
 */
export function visitOnStart(stored: Visit | null, now: number, newId: string): { visit: Visit; ended: Visit | null } {
  if (stored && !visitIdle(stored, now)) return { visit: stored, ended: null };
  return { visit: newVisit(newId, now), ended: stored };
}

/** Activity on the page; a page or tab opened also moves the exit page and counts a view. */
export function visitTouch(v: Visit, now: number, view?: { page: string; tab: string }): Visit {
  const next = { ...v, last: Math.max(v.last, now) };
  if (view) {
    next.page = view.page;
    next.tab = view.tab;
    next.views = v.views + 1;
  }
  return next;
}

/** `visit_end`'s fields for a visit that ended. */
export function visitEndProps(v: Visit, endedBy: VisitEnd): Record<string, string | number> {
  return {
    visit_id: v.id,
    seconds: Math.max(0, (v.last - v.start) / 1000),
    exit_page: v.page,
    exit_tab: v.tab,
    views: v.views,
    ended_by: endedBy,
  };
}

/** Whether this tab is the last one open: no other tab said it was open within `TAB_GONE_MS`. */
export function isLastTab(tabs: Record<string, number>, self: string, now: number): boolean {
  return !Object.entries(tabs).some(([id, seen]) => id !== self && now - seen < TAB_GONE_MS);
}

/** A stored visit, or null for anything that isn't one. */
export function visitFrom(raw: string | null): Visit | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<Visit>;
    return typeof v.id === "string" &&
      typeof v.start === "number" &&
      typeof v.last === "number" &&
      typeof v.page === "string" &&
      typeof v.tab === "string" &&
      typeof v.views === "number"
      ? (v as Visit)
      : null;
  } catch {
    return null;
  }
}

/** Stored open tabs, the ones gone for long dropped. */
export function tabsFrom(raw: string | null, now: number): Record<string, number> {
  const out: Record<string, number> = {};
  if (!raw) return out;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    for (const [id, seen] of Object.entries(parsed)) {
      if (typeof seen === "number" && now - seen < TAB_GONE_MS * 4) out[id] = seen;
    }
  } catch {
    /* nothing kept */
  }
  return out;
}
