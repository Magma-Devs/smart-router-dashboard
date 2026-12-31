import type { FastifyInstance } from "fastify";
import { createApp, deleteApp, listApps, readKey, renameApp, replaceKey, toPublicApp } from "../apps.js";
import type { ConsoleSettings } from "../config.js";
import { creditState } from "../credits.js";
import { countApps, effectiveLimits, ensureCustomer, recordEvent } from "../customers.js";
import { usageReport, USAGE_WINDOWS, type UsageWindow } from "../usage.js";
import { answerConsoleErrors, database, idParams, requireCustomer, text, UUID } from "./shared.js";

export const usageQuery = {
  type: "object" as const,
  additionalProperties: false,
  properties: {
    window: { type: "string" as const, enum: Object.keys(USAGE_WINDOWS), default: "24h" },
    app: { type: "string" as const, pattern: UUID },
    chain: { type: "string" as const, minLength: 1, maxLength: 64 },
  },
};
export interface UsageQuery {
  window: UsageWindow;
  app?: string;
  chain?: string;
}

/** What a customer reads and changes: their own account, apps, keys and
 *  usage. The customer is always the signed-in person, never a parameter. */
export async function customerRoutes(app: FastifyInstance, { settings }: { settings: ConsoleSettings }) {
  answerConsoleErrors(app);
  const keys = settings.sealingKeys;
  const tags = ["Console"];

  app.get("/api/console/me", { schema: { tags, summary: "The customer's plan, limits and credits" } }, async (request, reply) => {
    const me = requireCustomer(request, reply);
    if (!me) return reply;
    const db = database(app);
    const { customer, plan } = await ensureCustomer(db, keys, me.user);
    const [credits, appCount] = await Promise.all([creditState(db, me.id), countApps(db, me.id)]);
    return {
      email: me.email,
      plan: { name: plan.name, ...effectiveLimits(customer, plan) },
      credits: { metered: credits.metered, available: credits.available },
      suspended: customer.suspendedAt !== null,
      apps: { count: appCount, max: plan.maxApps },
    };
  });

  app.get("/api/console/endpoints", { schema: { tags, summary: "The addresses to call with a key" } }, async (request, reply) => {
    if (!requireCustomer(request, reply)) return reply;
    return { endpoints: settings.endpoints };
  });

  app.get("/api/console/apps", { schema: { tags, summary: "The customer's apps" } }, async (request, reply) => {
    const me = requireCustomer(request, reply);
    if (!me) return reply;
    const db = database(app);
    await ensureCustomer(db, keys, me.user);
    return { apps: (await listApps(db, me.id)).map(toPublicApp) };
  });

  app.post<{ Body: { name: string; description?: string } }>(
    "/api/console/apps",
    {
      schema: {
        tags,
        summary: "Make an app, with a key of its own",
        body: { type: "object", additionalProperties: false, required: ["name"], properties: { name: text(80), description: text(280) } },
      },
    },
    async (request, reply) => {
      const me = requireCustomer(request, reply);
      if (!me) return reply;
      const db = database(app);
      const { plan } = await ensureCustomer(db, keys, me.user);
      const made = await createApp(db, keys, {
        userId: me.id,
        name: request.body.name.trim(),
        description: request.body.description?.trim(),
        maxApps: plan.maxApps,
      });
      await recordEvent(db, me, "app.created", { userId: me.id, appId: made.id, detail: { name: made.name } });
      return reply.code(201).send({ app: toPublicApp(made) });
    },
  );

  app.patch<{ Params: { id: string }; Body: { name?: string; description?: string | null } }>(
    "/api/console/apps/:id",
    {
      schema: {
        tags,
        summary: "Rename an app or change its description",
        params: idParams,
        body: {
          type: "object",
          additionalProperties: false,
          minProperties: 1,
          properties: { name: text(80), description: { ...text(280), nullable: true } },
        },
      },
    },
    async (request, reply) => {
      const me = requireCustomer(request, reply);
      if (!me) return reply;
      const { name, description } = request.body;
      const changed = await renameApp(database(app), me.id, request.params.id, {
        ...(name === undefined ? {} : { name: name.trim() }),
        ...(description === undefined ? {} : { description: description?.trim() ?? null }),
      });
      return { app: toPublicApp(changed) };
    },
  );

  app.delete<{ Params: { id: string } }>(
    "/api/console/apps/:id",
    { schema: { tags, summary: "Delete an app: its key stops working", params: idParams } },
    async (request, reply) => {
      const me = requireCustomer(request, reply);
      if (!me) return reply;
      const db = database(app);
      await deleteApp(db, me.id, request.params.id);
      await recordEvent(db, me, "app.deleted", { userId: me.id, appId: request.params.id });
      return reply.code(204).send();
    },
  );

  app.get<{ Params: { id: string } }>(
    "/api/console/apps/:id/key",
    { schema: { tags, summary: "The app's key, in full", params: idParams } },
    async (request, reply) => {
      const me = requireCustomer(request, reply);
      if (!me) return reply;
      void reply.header("Cache-Control", "no-store");
      return { key: await readKey(database(app), keys, me.id, request.params.id) };
    },
  );

  app.post<{ Params: { id: string } }>(
    "/api/console/apps/:id/key/replace",
    { schema: { tags, summary: "A new key for the app: the old one stops working", params: idParams } },
    async (request, reply) => {
      const me = requireCustomer(request, reply);
      if (!me) return reply;
      const db = database(app);
      void reply.header("Cache-Control", "no-store");
      const key = await replaceKey(db, keys, me.id, request.params.id);
      await recordEvent(db, me, "app.key_replaced", { userId: me.id, appId: request.params.id });
      return { key };
    },
  );

  app.get<{ Querystring: UsageQuery }>(
    "/api/console/usage",
    { schema: { tags, summary: "Usage of the customer's own keys, by hour, chain, method and app", querystring: usageQuery } },
    async (request, reply) => {
      const me = requireCustomer(request, reply);
      if (!me) return reply;
      const db = database(app);
      await ensureCustomer(db, keys, me.user);
      const { window, app: appId, chain } = request.query;
      return usageReport(db, me.id, { window, appId, chain });
    },
  );
}
