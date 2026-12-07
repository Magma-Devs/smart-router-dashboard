/**
 * The rating a person gave an answer (thumbs up or down), kept in this
 * browser so the choice shows again on a reload. What it is sent as is
 * `ask_feedback` (docs/analytics.md); the answer's text never leaves the
 * dashboard's own store.
 */
export type AskRating = "up" | "down";

const KEY = "sr:ask-rating";
/** Ratings kept: the newest, so the store can't grow without end. */
export const RATINGS_KEPT = 200;

function readAll(): Record<string, AskRating> {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, unknown>;
    const out: Record<string, AskRating> = {};
    for (const [id, v] of Object.entries(parsed)) if (v === "up" || v === "down") out[id] = v;
    return out;
  } catch {
    return {};
  }
}

export function readRating(messageId: string): AskRating | null {
  return readAll()[messageId] ?? null;
}

export function saveRating(messageId: string, rating: AskRating): void {
  const all = readAll();
  delete all[messageId];
  all[messageId] = rating;
  const ids = Object.keys(all);
  for (const id of ids.slice(0, Math.max(0, ids.length - RATINGS_KEPT))) delete all[id];
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    /* storage blocked: the rating was still sent */
  }
}
