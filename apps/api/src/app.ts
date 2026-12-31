import Fastify, { type FastifyInstance } from "fastify";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import { config, readIncidentSettings, readUsageSettings } from "./config.js";
import { errorHandlerPlugin } from "./plugins/error-handler.js";
import { swaggerPlugin } from "./plugins/swagger.js";
import { prometheusPlugin } from "./plugins/prometheus.js";
import { lokiPlugin } from "./plugins/loki.js";
import { authPlugin } from "./plugins/auth.js";
import { dbPlugin } from "./plugins/db.js";
import { healthRoutes } from "./routes/health.js";
import { versionRoutes } from "./routes/version.js";
import { metricRoutes } from "./routes/metrics.js";
import { configRoutes } from "./routes/config.js";
import { upstreamRoutes } from "./routes/upstreams.js";
import { routerRelayRoutes } from "./routes/routers.js";
import { transactionRoutes } from "./routes/transactions.js";
import { errorRequestRoutes } from "./routes/error-requests.js";
import { incidentRoutes } from "./routes/incidents.js";
import { usageRoutes } from "./routes/usage.js";
import { authRoutes } from "./routes/auth.js";
import { teamRoutes, teamPasswordRoutes, teamMemberRoutes } from "./routes/team.js";
import { accountRoutes } from "./routes/account.js";
import { announceSetupToken } from "./services/setup.js";
import { seedAdminInvitesAtBoot } from "./services/seed-invites.js";
import { clientRateLimitKey } from "./services/forwarded-client.js";
import { auditRoutes } from "./routes/audit.js";
import { auditTokenRoutes } from "./routes/audit-tokens.js";
import { askRoutes } from "./routes/ask.js";
import { askInternalRoutes } from "./routes/ask-internal.js";
import { installAskRuntime } from "./services/ask/runtime.js";
import { crossValidationRecordRoutes } from "./routes/cross-validation-records.js";
import { requestLogSerializers } from "./request-log.js";

/**
 * `TRUST_PROXY` as a hop count, in the shape Fastify's types accept.
 *
 * A number is what the setting means — "believe this many proxies" — and what
 * `proxy-addr` takes underneath, but `FastifyServerOptions.trustProxy` is
 * `boolean | string | string[] | TrustProxyFunction`, so the count has to
 * arrive as the predicate `proxy-addr` would have built from it: trust a hop
 * while it is nearer than the count. Same behaviour, spelled in the type.
 */
export function trustProxyOption(
  setting: (typeof config)["server"]["trustProxy"],
): boolean | string | string[] | ((address: string, hop: number) => boolean) {
  return typeof setting === "number" ? (_address, hop) => hop < setting : setting;
}

/** Build the Fastify app with all plugins + routes registered. */
export async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({
    // Not `true`: this api is publicly reachable, and trusting every hop lets
    // any caller set X-Forwarded-For to whatever it likes — which both defeats
    // the per-IP rate limit and lets an attacker choose the address recorded
    // against their sign-in attempts. See config.server.trustProxy.
    trustProxy: trustProxyOption(config.server.trustProxy),
    // A look-up's path takes a caller's request id of up to 128 characters
    // (LOOKUP_ID), which its own check refuses past that; Fastify answers 414
    // past 100 by default.
    maxParamLength: 256,
    logger: {
      level: config.logLevel,
      transport: config.isDev ? { target: "pino-pretty" } : undefined,
      // `request completed` names the route and window (request-log.ts).
      serializers: requestLogSerializers,
    },
  });

  // Set by the stop sequence (`shutdown.ts`).
  app.decorate("stopping", null);

  await app.register(helmet, { contentSecurityPolicy: false });
  // The browser calls the api cross-origin (web :3000, api :8000), and
  // @fastify/cors allows only GET/HEAD/POST unless told otherwise — so without
  // the list, every PATCH and DELETE dies in the preflight before reaching us.
  await app.register(cors, {
    origin: config.server.corsOrigins,
    credentials: true,
    methods: ["GET", "HEAD", "POST", "PATCH", "DELETE"],
    // A 429 says when to ask again, but a cross-origin page cannot read a
    // header the api does not expose, so without this the browser's retry
    // guesses.
    exposedHeaders: ["Retry-After"],
  });
  // Keyed on the person the web vouches for rather than on the web pod: see
  // `clientRateLimitKey`. The auth plugin's limiter keys the same way.
  await app.register(rateLimit, {
    max: config.server.rateLimitMax,
    timeWindow: "1 minute",
    keyGenerator: clientRateLimitKey(process.env.INTERNAL_AUTH_SECRET ?? config.auth.internalSecret),
  });

  await app.register(errorHandlerPlugin);
  // Swagger must be registered before the routes so their schemas are collected.
  await app.register(swaggerPlugin);
  await app.register(prometheusPlugin);
  // After prometheusPlugin: it reuses that plugin's values-file service.
  await app.register(lokiPlugin);

  // AUTH_MODE=enabled flips on: Postgres users (lazy connect + migrate +
  // admin seed), HS256 JWT validation, a global /api/* auth gate, and the
  // /auth/* routes the web's Auth.js callbacks consume. AUTH_MODE=disabled
  // (default) registers none of this — zero-dependency boot, open routes.
  // Mode is re-read from the live env (not the config snapshot) so tests
  // can flip it per-app-instance.
  const authMode = process.env.AUTH_MODE ?? config.auth.mode;
  if (authMode === "enabled") {
    await app.register(dbPlugin);
    await app.register(authPlugin);
    await app.register(authRoutes);
    await app.register(teamRoutes);
    await app.register(teamPasswordRoutes);
    await app.register(teamMemberRoutes);
    await app.register(accountRoutes);
    // Inside the gate on purpose: the audit log is Postgres-backed and every
    // route on it needs a live session, so it must not exist at all when auth
    // is disabled.
    await app.register(auditRoutes);
    await app.register(auditTokenRoutes);
    const askRuntime = installAskRuntime(app);
    await app.register(askRoutes, askRuntime);
    await app.register(askInternalRoutes);
    // Read from the router's logs, not Postgres, but here for the same reason:
    // it is read with a session or an audit token, and both need accounts.
    await app.register(crossValidationRecordRoutes);

    // Once the database is up, mint + log the first-run token if this install
    // still needs one. Not awaited: `dbReady` retries forever by design, and
    // the api must come up and serve /health while postgres is still starting.
    //
    // `closing` is why this is not a bare `.then()`: the connect loop can win
    // its race long after a short-lived app has been closed — every api test
    // that builds an app against pglite hits exactly that — and querying a
    // closed handle logged an error for a shutdown nobody asked about.
    let closing = false;
    app.addHook("onClose", async () => {
      closing = true;
    });
    void app.dbReady
      .then(() => (app.db && !closing ? announceSetupToken(app.db, app.log) : undefined))
      .catch((err: unknown) => {
        if (closing) return;
        app.log.error({ err }, "could not resolve the first-run setup token");
      });
    void app.dbReady
      .then(() => (app.db && !closing ? seedAdminInvitesAtBoot(app.db, app.log) : undefined))
      .catch((err: unknown) => {
        if (closing) return;
        app.log.error({ err }, "the SEED_ADMIN_INVITES seed failed; the next start tries again");
      });
  }

  await app.register(healthRoutes);
  await app.register(versionRoutes);
  await app.register(metricRoutes);
  await app.register(configRoutes);
  await app.register(upstreamRoutes);
  // Both modes, behind ROUTER_RELAY_ENABLED: with accounts on, the global gate
  // above requires a session; with them off, anyone who reaches the api may
  // send through the routers, past any address list at their edge.
  await app.register(routerRelayRoutes, { authMode: authMode === "enabled" ? "enabled" : "disabled" });
  await app.register(transactionRoutes);
  await app.register(errorRequestRoutes);
  // Both modes, behind its own switch: with accounts on, the global gate above
  // already requires a session and the reporter is the signed-in user; with
  // them off, anyone who reaches the api may report. Settings are read from the
  // live env here, for the same reason as the auth mode.
  await app.register(incidentRoutes, {
    authMode: authMode === "enabled" ? "enabled" : "disabled",
    settings: readIncidentSettings(),
  });
  // Usage data (MAG-5373): registered in both modes, on only with accounts on.
  await app.register(usageRoutes, { settings: readUsageSettings() });

  return app;
}
