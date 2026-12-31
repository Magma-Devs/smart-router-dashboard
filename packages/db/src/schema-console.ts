import { sql } from "drizzle-orm";
import {
  bigint,
  bigserial,
  boolean,
  char,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { users } from "./schema.js";

/**
 * The console's tables. `migrations-console/` makes them and only the
 * console's api applies that folder, so a dashboard's database has none of
 * them. The reasons behind each column are in the migration.
 */

const at = (name: string) => timestamp(name, { withTimezone: true });

/** What a customer may use. Both limits are always a number: the gateway gives
 *  a customer without one its own fallback, which no plan names. */
export const plans = pgTable(
  "plans",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    slug: varchar("slug", { length: 32 }).notNull().unique(),
    name: varchar("name", { length: 64 }).notNull(),
    requestsPerSecond: integer("requests_per_second").notNull(),
    requestsPerDay: integer("requests_per_day").notNull(),
    /** False: calls are counted and cost nothing. */
    metered: boolean("metered").notNull().default(true),
    /** Given once, when the customer's account is made on this plan. */
    signupCredits: bigint("signup_credits", { mode: "number" }).notNull().default(0),
    maxApps: integer("max_apps").notNull().default(10),
    /** The plan of a new customer. At most one. */
    isDefault: boolean("is_default").notNull().default(false),
    createdAt: at("created_at").notNull().defaultNow(),
    updatedAt: at("updated_at").notNull().defaultNow(),
    archivedAt: at("archived_at"),
  },
  (t) => [uniqueIndex("plans_one_default").on(t.isDefault).where(sql`${t.isDefault}`)],
);

export const customers = pgTable("customers", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "restrict" }),
  planId: uuid("plan_id")
    .notNull()
    .references(() => plans.id, { onDelete: "restrict" }),
  /** Limits staff gave this one customer. Each wins over the plan's. */
  overrideRequestsPerSecond: integer("override_requests_per_second"),
  overrideRequestsPerDay: integer("override_requests_per_day"),
  overrideNote: text("override_note"),
  suspendedAt: at("suspended_at"),
  suspendedReason: text("suspended_reason"),
  /** Calls from this hour on are charged. Null on a plan that is not metered,
   *  so a move to a metered one does not charge the time before it. */
  meteredSince: at("metered_since"),
  /** The sum of the customer's ledger rows, kept beside them: written only by
   *  the statement that adds the rows. */
  creditBalance: bigint("credit_balance", { mode: "number" }).notNull().default(0),
  createdAt: at("created_at").notNull().defaultNow(),
  updatedAt: at("updated_at").notNull().defaultNow(),
});

export const apps = pgTable(
  "apps",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => customers.userId, { onDelete: "restrict" }),
    name: varchar("name", { length: 80 }).notNull(),
    description: varchar("description", { length: 280 }),
    /** The key, encrypted. Its owner can read it at any time. */
    keySealed: text("key_sealed").notNull(),
    /** SHA-256 of the key, which is all the key gate is given. */
    keyHash: char("key_hash", { length: 64 }).notNull().unique(),
    createdAt: at("created_at").notNull().defaultNow(),
    keyReplacedAt: at("key_replaced_at"),
    blockedAt: at("blocked_at"),
    blockedReason: text("blocked_reason"),
    /** A deleted app keeps its row: its usage was served and charged. */
    deletedAt: at("deleted_at"),
  },
  (t) => [
    uniqueIndex("apps_user_name_unique")
      .on(t.userId, sql`lower(${t.name})`)
      .where(sql`${t.deletedAt} is null`),
    index("apps_user_idx").on(t.userId),
  ],
);

/** Upper edges of `latency_hist`'s first eleven buckets, in milliseconds; the
 *  twelfth holds everything slower. The rollup writes by the same edges. */
export const LATENCY_EDGES_MS = [10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000, 30000] as const;

export const usageHourly = pgTable(
  "usage_hourly",
  {
    appId: uuid("app_id")
      .notNull()
      .references(() => apps.id, { onDelete: "restrict" }),
    chain: varchar("chain", { length: 64 }).notNull(),
    hourBucket: at("hour_bucket").notNull(),
    requestCount: bigint("request_count", { mode: "number" }).notNull().default(0),
    callCount: bigint("call_count", { mode: "number" }).notNull().default(0),
    successCount: bigint("success_count", { mode: "number" }).notNull().default(0),
    failedCallCount: bigint("failed_call_count", { mode: "number" }).notNull().default(0),
    cacheHitCount: bigint("cache_hit_count", { mode: "number" }).notNull().default(0),
    batchCount: bigint("batch_count", { mode: "number" }).notNull().default(0),
    latencyMsSum: bigint("latency_ms_sum", { mode: "number" }).notNull().default(0),
    latencyMsMax: bigint("latency_ms_max", { mode: "number" }).notNull().default(0),
    latencyHist: bigint("latency_hist", { mode: "number" }).array().notNull().default([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
    methodBreakdown: jsonb("method_breakdown").$type<Record<string, number>>().notNull().default({}),
    updatedAt: at("updated_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: "usage_hourly_pk", columns: [t.appId, t.chain, t.hourBucket] }),
    index("usage_hourly_hour_idx").on(t.hourBucket),
  ],
);

export type LedgerKind = "grant" | "top_up" | "usage" | "correction";

export const creditLedger = pgTable("credit_ledger", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .references(() => customers.userId, { onDelete: "restrict" }),
  kind: varchar("kind", { length: 16 }).$type<LedgerKind>().notNull(),
  /** Signed: a charge is below zero. */
  credits: bigint("credits", { mode: "number" }).notNull(),
  /** The hour a charge is for. */
  hourBucket: at("hour_bucket"),
  /** Names what a row came from, once: a second row with the same one is refused. */
  sourceRef: varchar("source_ref", { length: 128 }).unique(),
  note: text("note"),
  actorUserId: uuid("actor_user_id"),
  createdAt: at("created_at").notNull().defaultNow(),
});

export const customerEvents = pgTable("customer_events", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  userId: uuid("user_id"),
  appId: uuid("app_id"),
  action: varchar("action", { length: 64 }).notNull(),
  actorUserId: uuid("actor_user_id").notNull(),
  actorEmail: varchar("actor_email", { length: 255 }).notNull(),
  detail: jsonb("detail").$type<Record<string, unknown>>().notNull().default({}),
  createdAt: at("created_at").notNull().defaultNow(),
});

export type Plan = typeof plans.$inferSelect;
export type Customer = typeof customers.$inferSelect;
export type App = typeof apps.$inferSelect;
