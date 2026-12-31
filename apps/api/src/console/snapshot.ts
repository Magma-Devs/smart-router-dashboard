import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import type { Database } from "@sr/db";
import { pendingByCustomer } from "./credits.js";
import { rowsOf } from "./rows.js";

/**
 * The key list the key gate holds in memory: SHA-256 of each key to whose it
 * is, that customer's limits and whether it may be used. No key is in it.
 *
 * Limits and state come from the customer alone, never from the app beside
 * them: the key gate refuses a whole list in which two of a customer's keys
 * carry different limits, and every customer's change would wait on that one.
 * Only a block of one app is the app's own.
 */
export interface KeyListEntry {
  customer: string;
  app: string;
  rps: number;
  daily: number;
  state: "" | "blocked" | "out_of_credits";
}

export interface KeyList {
  body: string;
  etag: string;
  keys: number;
}

export async function buildKeyList(db: Database): Promise<KeyList> {
  const rows = rowsOf<KeyListEntry & { key_hash: string }>(
    await db.execute(sql`
      select a.key_hash, a.user_id::text as customer, a.id::text as app,
             coalesce(c.override_requests_per_second, p.requests_per_second) as rps,
             coalesce(c.override_requests_per_day, p.requests_per_day) as daily,
             case
               when c.suspended_at is not null or a.blocked_at is not null or u.status <> 'active' then 'blocked'
               when c.metered_since is not null and c.credit_balance - coalesce(d.pending, 0) <= 0 then 'out_of_credits'
               else ''
             end as state
        from apps a
        join customers c on c.user_id = a.user_id
        join users u on u.id = a.user_id
        join plans p on p.id = c.plan_id
        left join (${pendingByCustomer}) d on d.user_id = c.user_id
       where a.deleted_at is null
       order by a.key_hash`),
  );
  const keys: Record<string, KeyListEntry> = {};
  for (const r of rows) {
    keys[r.key_hash] = { customer: r.customer, app: r.app, rps: Number(r.rps), daily: Number(r.daily), state: r.state };
  }
  const body = JSON.stringify({ keys });
  return { body, etag: `"${createHash("sha256").update(body).digest("hex").slice(0, 32)}"`, keys: rows.length };
}

/** One read of the database serves every key gate that asks within `ttlMs`. */
export function keyListReader(db: () => Database | null, ttlMs = 1_000): () => Promise<KeyList | null> {
  let held: { at: number; list: Promise<KeyList> } | null = null;
  return async () => {
    const handle = db();
    if (!handle) return null;
    if (!held || Date.now() - held.at >= ttlMs) {
      const list = buildKeyList(handle);
      const mine = { at: Date.now(), list };
      held = mine;
      list.catch(() => {
        if (held === mine) held = null;
      });
    }
    return held.list;
  };
}
