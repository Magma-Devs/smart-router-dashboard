import type { FastifyInstance } from "fastify";
import { eq, sql } from "drizzle-orm";
import { users } from "@sr/db";
import { customers } from "@sr/db/console";
import { blockApp, listApps, toPublicApp } from "../apps.js";
import { addCredits, creditState, pendingByCustomer } from "../credits.js";
import { changeCustomer, effectiveLimits, findCustomer, listEvents, listPlans, recordEvent, savePlan, type CustomerChange, type PlanInput } from "../customers.js";
import { notFound } from "../errors.js";
import { rowsOf } from "../rows.js";
import { usageReport } from "../usage.js";
import { usageQuery, type UsageQuery } from "./customer.js";
import { answerConsoleErrors, database, idParams, requireStaff, text, UUID } from "./shared.js";

const count = (minimum: number) => ({ type: "integer" as const, minimum, maximum: 2_147_483_647 });
const credits = { type: "integer" as const, minimum: 0, maximum: Number.MAX_SAFE_INTEGER };
const planFields = {
  slug: { type: "string" as const, pattern: "^[a-z0-9][a-z0-9-]{0,31}$" },
  name: text(64),
  requestsPerSecond: count(1),
  requestsPerDay: count(1),
  metered: { type: "boolean" as const },
  signupCredits: credits,
  maxApps: count(1),
  isDefault: { type: "boolean" as const },
};

/**
 * Magma's staff: every customer, their limits and their credits. A customer's
 * key is on none of these routes.
 */
export async function adminRoutes(app: FastifyInstance) {
  answerConsoleErrors(app);
  const tags = ["Console staff"];

  app.get("/api/admin/plans", { schema: { tags, summary: "Every plan, with how many customers are on it" } }, async (request, reply) => {
    if (!requireStaff(request, reply)) return reply;
    return { plans: await listPlans(database(app)) };
  });

  app.post<{ Body: PlanInput }>(
    "/api/admin/plans",
    {
      schema: {
        tags,
        summary: "Add a plan",
        body: { type: "object", additionalProperties: false, required: ["slug", "name", "requestsPerSecond", "requestsPerDay", "metered", "signupCredits"], properties: planFields },
      },
    },
    async (request, reply) => {
      const me = requireStaff(request, reply);
      if (!me) return reply;
      return reply.code(201).send({ plan: await savePlan(database(app), me, request.body) });
    },
  );

  app.patch<{ Params: { id: string }; Body: Partial<PlanInput> }>(
    "/api/admin/plans/:id",
    { schema: { tags, summary: "Change a plan, for every customer on it", params: idParams, body: { type: "object", additionalProperties: false, minProperties: 1, properties: planFields } } },
    async (request, reply) => {
      const me = requireStaff(request, reply);
      if (!me) return reply;
      return { plan: await savePlan(database(app), me, request.body, request.params.id) };
    },
  );

  app.get("/api/admin/customers", { schema: { tags, summary: "Every customer: plan, limits, credits left and calls over 30 days" } }, async (request, reply) => {
    if (!requireStaff(request, reply)) return reply;
    const rows = rowsOf<Record<string, string | number | boolean | null>>(
      await database(app).execute(sql`
        select c.user_id as id, u.email, u.status, p.id as plan_id, p.name as plan,
               coalesce(c.override_requests_per_second, p.requests_per_second) as rps,
               coalesce(c.override_requests_per_day, p.requests_per_day) as daily,
               (c.override_requests_per_second is not null or c.override_requests_per_day is not null) as overridden,
               c.suspended_at is not null as suspended, c.metered_since is not null as metered,
               (c.credit_balance - coalesce(d.pending, 0))::bigint as available,
               (select count(*)::int from apps a where a.user_id = c.user_id and a.deleted_at is null) as apps,
               (select coalesce(sum(h.call_count), 0)::bigint from usage_hourly h join apps a on a.id = h.app_id
                 where a.user_id = c.user_id and h.hour_bucket >= now() - interval '30 days') as calls
          from customers c join users u on u.id = c.user_id join plans p on p.id = c.plan_id
          left join (${pendingByCustomer}) d on d.user_id = c.user_id
         order by calls desc, u.email`),
    );
    return {
      customers: rows.map((r) => ({
        id: r.id, email: r.email, status: r.status, planId: r.plan_id, plan: r.plan,
        requestsPerSecond: Number(r.rps), requestsPerDay: Number(r.daily), overridden: r.overridden,
        suspended: r.suspended, metered: r.metered, creditsAvailable: Number(r.available),
        apps: Number(r.apps), calls30d: Number(r.calls),
      })),
    };
  });

  app.get<{ Params: { id: string } }>(
    "/api/admin/customers/:id",
    { schema: { tags, summary: "One customer: limits, credits, apps and what was done to the account", params: idParams } },
    async (request, reply) => {
      if (!requireStaff(request, reply)) return reply;
      const db = database(app);
      const found = await findCustomer(db, request.params.id);
      if (!found) throw notFound("customer");
      const { customer, plan } = found;
      const [[user], credit, list, events] = await Promise.all([
        db.select({ email: users.email, status: users.status }).from(users).where(eq(users.id, customer.userId)),
        creditState(db, customer.userId),
        listApps(db, customer.userId),
        listEvents(db, customer.userId),
      ]);
      return {
        id: customer.userId,
        email: user?.email,
        status: user?.status,
        plan: { id: plan.id, name: plan.name, requestsPerSecond: plan.requestsPerSecond, requestsPerDay: plan.requestsPerDay },
        limits: effectiveLimits(customer, plan),
        override: { requestsPerSecond: customer.overrideRequestsPerSecond, requestsPerDay: customer.overrideRequestsPerDay, note: customer.overrideNote },
        suspended: customer.suspendedAt !== null,
        suspendedReason: customer.suspendedReason,
        credits: credit,
        apps: list.map(toPublicApp),
        events: events.map((e) => ({ at: e.createdAt.toISOString(), action: e.action, by: e.actorEmail, appId: e.appId, detail: e.detail })),
      };
    },
  );

  app.patch<{ Params: { id: string }; Body: CustomerChange }>(
    "/api/admin/customers/:id",
    {
      schema: {
        tags,
        summary: "Put a customer on another plan, give it limits of its own, or suspend it",
        params: idParams,
        body: {
          type: "object",
          additionalProperties: false,
          minProperties: 1,
          properties: {
            planId: { type: "string", pattern: UUID },
            requestsPerSecond: { ...count(1), nullable: true },
            requestsPerDay: { ...count(1), nullable: true },
            note: { ...text(500), nullable: true },
            suspended: { type: "boolean" },
            suspendedReason: { ...text(500), nullable: true },
          },
        },
      },
    },
    async (request, reply) => {
      const me = requireStaff(request, reply);
      if (!me) return reply;
      await changeCustomer(database(app), me, request.params.id, request.body);
      return reply.code(204).send();
    },
  );

  app.post<{ Params: { id: string }; Body: { credits: number; note: string } }>(
    "/api/admin/customers/:id/credits",
    {
      schema: {
        tags,
        summary: "Give a customer credits, or take some back with a number below zero",
        params: idParams,
        body: {
          type: "object",
          additionalProperties: false,
          required: ["credits", "note"],
          properties: { credits: { type: "integer", minimum: -1_000_000_000_000, maximum: 1_000_000_000_000, not: { const: 0 } }, note: text(500) },
        },
      },
    },
    async (request, reply) => {
      const me = requireStaff(request, reply);
      if (!me) return reply;
      const db = database(app);
      const { id } = request.params;
      if (!(await findCustomer(db, id))) throw notFound("customer");
      await db.transaction(async (tx) => {
        const { credits: amount, note } = request.body;
        await addCredits(tx, { userId: id, kind: amount > 0 ? "grant" : "correction", credits: amount, note, actorUserId: me.id });
        await recordEvent(tx, me, "credits.added", { userId: id, detail: { credits: amount, note } });
      });
      return { credits: await creditState(db, id) };
    },
  );

  app.get<{ Params: { id: string }; Querystring: UsageQuery }>(
    "/api/admin/customers/:id/usage",
    { schema: { tags, summary: "The usage page of one customer, as they see it", params: idParams, querystring: usageQuery } },
    async (request, reply) => {
      const me = requireStaff(request, reply);
      if (!me) return reply;
      const db = database(app);
      const { window, app: appId, chain } = request.query;
      const [known] = await db.select({ id: customers.userId }).from(customers).where(eq(customers.userId, request.params.id));
      if (!known) throw notFound("customer");
      return usageReport(db, known.id, { window, appId, chain });
    },
  );

  app.patch<{ Params: { id: string }; Body: { blocked: boolean; reason?: string } }>(
    "/api/admin/apps/:id",
    {
      schema: {
        tags,
        summary: "Block one app's key, or let it work again",
        params: idParams,
        body: { type: "object", additionalProperties: false, required: ["blocked"], properties: { blocked: { type: "boolean" }, reason: text(500) } },
      },
    },
    async (request, reply) => {
      const me = requireStaff(request, reply);
      if (!me) return reply;
      const db = database(app);
      const { blocked, reason } = request.body;
      const changed = await db.transaction(async (tx) => {
        const row = await blockApp(tx, request.params.id, blocked, reason ?? null);
        await recordEvent(tx, me, blocked ? "app.blocked" : "app.unblocked", { userId: row.userId, appId: row.id, detail: { reason: reason ?? null } });
        return row;
      });
      return { app: toPublicApp(changed) };
    },
  );
}
