import { sql } from "drizzle-orm";
import type { Database } from "@sr/db";
import { creditLedger, customers, type LedgerKind } from "@sr/db/console";
import { eq } from "drizzle-orm";
import { rowsOf } from "./rows.js";

/**
 * Credits. One call costs one credit, and each call of a batch is a call.
 *
 * The ledger is the record and `customers.credit_balance` is its sum. An hour
 * is charged once the usage rollup is done with it; the hours still moving are
 * not in the ledger and are taken off what a customer has left here, so
 * `available` follows the usage table within minutes while a finished hour
 * makes one row.
 */

/** The rollup reads the running hour and the three before it again on every
 *  run. An hour older than those is finished. */
export const OPEN_HOURS = 4;

/** How far back a finished hour is compared with what was charged for it. A
 *  count that grows later than this is not charged. */
export const CHARGE_WINDOW_DAYS = 7;

/** Any constant: one process of a deployment charges at a time. */
const CHARGE_LOCK = 4_716_933;

/** Per customer and hour in the window: calls made, less credits charged.
 *  Only hours since the customer became metered, and never below zero: a
 *  charged hour is not paid back by a smaller count. */
const due = sql`
  select a.user_id, u.hour_bucket,
         sum(u.call_count)::bigint - coalesce(max(l.charged), 0)::bigint as credits
    from usage_hourly u
    join apps a on a.id = u.app_id
    join customers c on c.user_id = a.user_id
    left join lateral (
      select -sum(credits) as charged from credit_ledger
       where kind = 'usage' and user_id = a.user_id and hour_bucket = u.hour_bucket
    ) l on true
   where u.hour_bucket >= now() - make_interval(days => ${CHARGE_WINDOW_DAYS})
     and c.metered_since is not null
     and u.hour_bucket >= date_trunc('hour', c.metered_since)
   group by a.user_id, u.hour_bucket`;

export interface CreditState {
  metered: boolean;
  /** The ledger's sum. */
  balance: number;
  /** Used in hours the ledger does not hold yet. */
  pending: number;
  available: number;
}

/** What is not charged yet, per customer: `select user_id, pending`. */
export const pendingByCustomer = sql`
  select user_id, sum(credits)::bigint as pending from (${due}) d where credits > 0 group by user_id`;

export async function creditState(db: Database, userId: string): Promise<CreditState> {
  const [row] = rowsOf<{ metered: boolean; balance: string | number; pending: string | number }>(
    await db.execute(sql`
      select c.metered_since is not null as metered, c.credit_balance as balance, coalesce(p.pending, 0) as pending
        from customers c
        left join (select user_id, sum(credits)::bigint as pending from (${due}) d
                    where credits > 0 and user_id = ${userId} group by user_id) p on p.user_id = c.user_id
       where c.user_id = ${userId}`),
  );
  const balance = Number(row?.balance ?? 0);
  const pending = Number(row?.pending ?? 0);
  return { metered: row?.metered ?? false, balance, pending, available: balance - pending };
}

/**
 * Charge every finished hour for what it is not charged for yet, and return
 * how many rows that took. One statement adds the rows and moves the balances,
 * so neither exists without the other; run twice, the second run finds nothing
 * due. Skips when another process is at it.
 */
export async function chargeFinishedHours(db: Database): Promise<number> {
  return db.transaction(async (tx) => {
    const [lock] = rowsOf<{ mine: boolean }>(
      await tx.execute(sql`select pg_try_advisory_xact_lock(${CHARGE_LOCK}) as mine`),
    );
    if (!lock?.mine) return 0;
    const [result] = rowsOf<{ rows: string | number }>(
      await tx.execute(sql`
        with due as (${due}),
        charged as (
          insert into credit_ledger (user_id, kind, credits, hour_bucket)
          select user_id, 'usage', -credits, hour_bucket from due
           where credits > 0
             and hour_bucket < date_trunc('hour', now()) - make_interval(hours => ${OPEN_HOURS - 1})
          returning user_id, credits
        ),
        moved as (
          update customers c set credit_balance = c.credit_balance + s.credits, updated_at = now()
            from (select user_id, sum(credits)::bigint as credits from charged group by user_id) s
           where s.user_id = c.user_id
          returning 1
        )
        select (select count(*) from charged) as rows, (select count(*) from moved) as customers`),
    );
    return Number(result?.rows ?? 0);
  });
}

export interface LedgerEntry {
  userId: string;
  kind: Exclude<LedgerKind, "usage">;
  credits: number;
  note?: string | null;
  /** Names what this came from. The same one twice adds nothing. */
  sourceRef?: string | null;
  actorUserId?: string | null;
}

/** Add a grant, a top-up or a correction. False when its `sourceRef` is
 *  already in the ledger. */
export async function addCredits(db: Database, entry: LedgerEntry): Promise<boolean> {
  return db.transaction(async (tx) => {
    const added = await tx
      .insert(creditLedger)
      .values({
        userId: entry.userId,
        kind: entry.kind,
        credits: entry.credits,
        note: entry.note ?? null,
        sourceRef: entry.sourceRef ?? null,
        actorUserId: entry.actorUserId ?? null,
      })
      .onConflictDoNothing({ target: creditLedger.sourceRef })
      .returning({ id: creditLedger.id });
    if (added.length === 0) return false;
    await tx
      .update(customers)
      .set({ creditBalance: sql`${customers.creditBalance} + ${entry.credits}`, updatedAt: new Date() })
      .where(eq(customers.userId, entry.userId));
    return true;
  });
}
