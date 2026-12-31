import Fastify, { type FastifyInstance } from "fastify";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import { migrateConsole, type PostgresDatabase } from "@sr/db";
import { trustProxyOption } from "../app.js";
import { config } from "../config.js";
import { authPlugin } from "../plugins/auth.js";
import { dbPlugin } from "../plugins/db.js";
import { errorHandlerPlugin } from "../plugins/error-handler.js";
import { accountRoutes } from "../routes/account.js";
import { authRoutes } from "../routes/auth.js";
import { healthRoutes } from "../routes/health.js";
import { teamMemberRoutes, teamPasswordRoutes, teamRoutes } from "../routes/team.js";
import { versionRoutes } from "../routes/version.js";
import { requestLogSerializers } from "../request-log.js";
import { clientRateLimitKey } from "../services/forwarded-client.js";
import { sendEmailsAs } from "../services/email-templates.js";
import { announceSetupToken } from "../services/setup.js";
import { seedAdminInvitesAtBoot } from "../services/seed-invites.js";
import { readConsoleSettings } from "./config.js";
import { chargeFinishedHours } from "./credits.js";
import { buildInternalApp } from "./internal.js";
import { adminRoutes } from "./routes/admin.js";
import { customerRoutes } from "./routes/customer.js";
import { requireStaff } from "./routes/shared.js";

export interface ConsoleApps {
  /** What browsers reach. */
  app: FastifyInstance;
  /** What the key gate reaches. Closed with `app`. */
  internal: FastifyInstance;
}

/**
 * The console: the api of the self-serve service, for customers.
 *
 * An entry point of its own rather than a setting of the dashboard's: a
 * dashboard serves one company and shows every signed-in person everything,
 * so a route added there would be open to every customer here. This app has
 * the routes registered below and no other, and `routes.test.ts` holds the
 * list. It has no metrics store, no logs, no router configuration and no
 * upstream to read.
 *
 * What it shares with the dashboard is the account system: sign-in, sessions,
 * two-factor, invitations and password resets. The team routes are staff's:
 * an invitation to `read_only` makes a customer, one to `admin` a colleague.
 */
export async function buildConsoleApps(): Promise<ConsoleApps> {
  const settings = readConsoleSettings();
  sendEmailsAs("console");
  const app = Fastify({
    trustProxy: trustProxyOption(config.server.trustProxy),
    logger: {
      level: config.logLevel,
      transport: config.isDev ? { target: "pino-pretty" } : undefined,
      serializers: requestLogSerializers,
    },
  });
  app.decorate("stopping", null);

  await app.register(helmet, { contentSecurityPolicy: false });
  await app.register(cors, {
    origin: config.server.corsOrigins,
    credentials: true,
    methods: ["GET", "HEAD", "POST", "PATCH", "DELETE"],
    exposedHeaders: ["Retry-After"],
  });
  await app.register(rateLimit, {
    max: config.server.rateLimitMax,
    timeWindow: "1 minute",
    keyGenerator: clientRateLimitKey(process.env.INTERNAL_AUTH_SECRET ?? config.auth.internalSecret),
  });
  await app.register(errorHandlerPlugin);
  await app.register(dbPlugin, { afterMigrate: (db: PostgresDatabase) => migrateConsole(db) });
  // Staff set up a second factor before anything opens; a customer may.
  await app.register(authPlugin, { twoFactorOptionalFor: (user) => user.role === "read_only" });

  await app.register(healthRoutes);
  await app.register(versionRoutes);
  await app.register(authRoutes);
  await app.register(accountRoutes);
  await app.register(customerRoutes, { settings });
  // One gate around everything that is not a customer's own. A dashboard lets
  // every member read the member list, which here is the customer list.
  await app.register(async (staff) => {
    staff.addHook("preHandler", async (request, reply) => {
      if (!requireStaff(request, reply)) return reply;
    });
    await staff.register(teamRoutes);
    await staff.register(teamPasswordRoutes);
    await staff.register(teamMemberRoutes);
    await staff.register(adminRoutes);
  });

  const internal = buildInternalApp({ token: settings.keyGateToken, db: () => app.db, log: app.log });

  let closing = false;
  let timer: NodeJS.Timeout | undefined;
  const charge = async () => {
    if (closing || !app.db) return;
    try {
      const rows = await chargeFinishedHours(app.db);
      if (rows > 0) app.log.info({ rows }, "finished hours charged");
    } catch (err) {
      app.log.error({ err }, "finished hours could not be charged; the next run tries again");
    }
    if (!closing) timer = setTimeout(() => void charge(), settings.creditIntervalMs).unref();
  };
  app.addHook("onClose", async () => {
    closing = true;
    clearTimeout(timer);
    await internal.close();
  });
  void app.dbReady
    .then(async () => {
      if (closing || !app.db) return;
      await announceSetupToken(app.db, app.log);
      await seedAdminInvitesAtBoot(app.db, app.log);
    })
    .catch((err: unknown) => {
      if (!closing) app.log.error({ err }, "the first-run setup could not be prepared");
    })
    .then(() => charge());

  return { app, internal };
}
