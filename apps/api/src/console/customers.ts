import { and, desc, eq, isNull, sql } from "drizzle-orm";
import type { Database, User } from "@sr/db";
import { apps, customerEvents, customers, plans, type Customer, type Plan } from "@sr/db/console";
import { createApp } from "./apps.js";
import type { SealingKey } from "./config.js";
import { addCredits } from "./credits.js";
import { ConsoleError, notFound } from "./errors.js";

export interface Actor {
  id: string;
  email: string;
}

/** The limits a customer has: what staff gave them, else the plan's. */
export function effectiveLimits(customer: Customer, plan: Plan) {
  return {
    requestsPerSecond: customer.overrideRequestsPerSecond ?? plan.requestsPerSecond,
    requestsPerDay: customer.overrideRequestsPerDay ?? plan.requestsPerDay,
  };
}

export async function recordEvent(
  db: Database,
  actor: Actor,
  action: string,
  about: { userId?: string | null; appId?: string | null; detail?: Record<string, unknown> } = {},
): Promise<void> {
  await db.insert(customerEvents).values({
    userId: about.userId ?? null,
    appId: about.appId ?? null,
    action,
    actorUserId: actor.id,
    actorEmail: actor.email,
    detail: about.detail ?? {},
  });
}

export async function findCustomer(db: Database, userId: string): Promise<{ customer: Customer; plan: Plan } | null> {
  const [row] = await db
    .select({ customer: customers, plan: plans })
    .from(customers)
    .innerJoin(plans, eq(plans.id, customers.planId))
    .where(eq(customers.userId, userId))
    .limit(1);
  return row ?? null;
}

/**
 * The customer a signed-in person is, made on their first visit: the default
 * plan, its credits, and a first app with a key. Two first requests at once
 * make one of each.
 */
export async function ensureCustomer(
  db: Database,
  keys: SealingKey[],
  user: Pick<User, "id" | "email">,
): Promise<{ customer: Customer; plan: Plan }> {
  const existing = await findCustomer(db, user.id);
  if (existing) return existing;
  await db.transaction(async (tx) => {
    const [plan] = await tx
      .select()
      .from(plans)
      .where(and(eq(plans.isDefault, true), isNull(plans.archivedAt)))
      .limit(1);
    if (!plan) {
      throw new ConsoleError(503, "NO_DEFAULT_PLAN", "Your account can't be opened yet. Please contact support.");
    }
    const made = await tx
      .insert(customers)
      .values({ userId: user.id, planId: plan.id, meteredSince: plan.metered ? new Date() : null })
      .onConflictDoNothing({ target: customers.userId })
      .returning({ userId: customers.userId });
    if (made.length === 0) return;
    if (plan.signupCredits > 0) {
      await addCredits(tx, {
        userId: user.id,
        kind: "grant",
        credits: plan.signupCredits,
        note: `Credits of the ${plan.name} plan`,
        sourceRef: `signup:${user.id}`,
      });
    }
    await createApp(tx, keys, { userId: user.id, name: "My first app", maxApps: plan.maxApps });
  });
  const customer = await findCustomer(db, user.id);
  if (!customer) throw new Error("a customer row was not made");
  return customer;
}

export interface CustomerChange {
  planId?: string;
  requestsPerSecond?: number | null;
  requestsPerDay?: number | null;
  note?: string | null;
  suspended?: boolean;
  suspendedReason?: string | null;
}

/** Staff move one customer: another plan, limits of its own, a suspension. */
export async function changeCustomer(db: Database, actor: Actor, userId: string, change: CustomerChange): Promise<void> {
  await db.transaction(async (tx) => {
    const [before] = await tx.select().from(customers).where(eq(customers.userId, userId)).for("update");
    if (!before) throw notFound("customer");
    const set: Partial<typeof customers.$inferInsert> = { updatedAt: new Date() };
    if (change.planId !== undefined && change.planId !== before.planId) {
      const [plan] = await tx.select().from(plans).where(eq(plans.id, change.planId));
      if (!plan || plan.archivedAt) throw notFound("plan");
      set.planId = plan.id;
      // A customer who becomes metered pays from now on, not for the time before.
      if (!plan.metered) set.meteredSince = null;
      else if (!before.meteredSince) set.meteredSince = new Date();
    }
    if (change.requestsPerSecond !== undefined) set.overrideRequestsPerSecond = change.requestsPerSecond;
    if (change.requestsPerDay !== undefined) set.overrideRequestsPerDay = change.requestsPerDay;
    if (change.note !== undefined) set.overrideNote = change.note;
    if (change.suspended !== undefined) {
      set.suspendedAt = change.suspended ? (before.suspendedAt ?? new Date()) : null;
      set.suspendedReason = change.suspended ? (change.suspendedReason ?? before.suspendedReason) : null;
    }
    await tx.update(customers).set(set).where(eq(customers.userId, userId));
    await recordEvent(tx, actor, "customer.changed", { userId, detail: { ...change } });
  });
}

export interface PlanInput {
  slug: string;
  name: string;
  requestsPerSecond: number;
  requestsPerDay: number;
  metered: boolean;
  signupCredits: number;
  maxApps: number;
  isDefault: boolean;
}

export async function listPlans(db: Database): Promise<(Plan & { customers: number })[]> {
  const rows = await db
    .select({ plan: plans, customers: sql<number>`(select count(*)::int from customers c where c.plan_id = ${plans.id})` })
    .from(plans)
    .orderBy(plans.requestsPerSecond, plans.slug);
  return rows.map((r) => ({ ...r.plan, customers: Number(r.customers) }));
}

/** Add a plan, or change the one with this id. Making one the default takes
 *  that from the plan that had it. */
export async function savePlan(db: Database, actor: Actor, input: Partial<PlanInput>, id?: string): Promise<Plan> {
  return db.transaction(async (tx) => {
    if (input.isDefault) await tx.update(plans).set({ isDefault: false }).where(eq(plans.isDefault, true));
    const [taken] = input.slug ? await tx.select().from(plans).where(eq(plans.slug, input.slug)) : [];
    if (taken && taken.id !== id) throw new ConsoleError(409, "PLAN_EXISTS", "A plan with this id already exists.");
    const [plan] = id
      ? await tx.update(plans).set({ ...input, updatedAt: new Date() }).where(eq(plans.id, id)).returning()
      : await tx.insert(plans).values(input as PlanInput).returning();
    if (!plan) throw notFound("plan");
    // Every customer of the plan follows it: metered from now, or not at all.
    if (id && input.metered !== undefined) {
      await tx
        .update(customers)
        .set({ meteredSince: input.metered ? sql`coalesce(${customers.meteredSince}, now())` : null })
        .where(eq(customers.planId, id));
    }
    await recordEvent(tx, actor, id ? "plan.changed" : "plan.created", { detail: { plan: plan.slug, ...input } });
    return plan;
  });
}

export async function listEvents(db: Database, userId: string, limit = 50) {
  return db
    .select()
    .from(customerEvents)
    .where(eq(customerEvents.userId, userId))
    .orderBy(desc(customerEvents.id))
    .limit(limit);
}

export async function countApps(db: Database, userId: string): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(apps)
    .where(and(eq(apps.userId, userId), isNull(apps.deletedAt)));
  return Number(row?.n ?? 0);
}
