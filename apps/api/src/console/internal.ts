import { createHash, timingSafeEqual } from "node:crypto";
import Fastify, { type FastifyBaseLogger, type FastifyInstance } from "fastify";
import type { Database } from "@sr/db";
import { keyListReader } from "./snapshot.js";

const digest = (value: string) => createHash("sha256").update(value).digest();

/**
 * The console's second listener, for the key gate alone: `GET
 * /key-gate/snapshot`. It is on a port no route of the gateway points at, and
 * asks for a token all the same.
 *
 * A failure is a 503 and never an empty list: the key gate keeps the last good
 * list through any answer that is not one.
 */
export function buildInternalApp(options: {
  token: string;
  db: () => Database | null;
  log: FastifyBaseLogger;
  ttlMs?: number;
}): FastifyInstance {
  const app = Fastify({ loggerInstance: options.log, disableRequestLogging: true });
  const want = digest(`Bearer ${options.token}`);
  const read = keyListReader(options.db, options.ttlMs);

  app.get("/health", async () => ({ status: "ok" }));
  app.get("/key-gate/snapshot", async (request, reply) => {
    void reply.header("Cache-Control", "no-store");
    if (!timingSafeEqual(digest(request.headers.authorization ?? ""), want)) {
      return reply.code(401).send({ error: "Unauthorized" });
    }
    let list;
    try {
      list = await read();
    } catch (err) {
      request.log.error({ err }, "the key list could not be read");
    }
    if (!list) return reply.code(503).send({ error: "Service Unavailable" });
    void reply.header("ETag", list.etag);
    if (request.headers["if-none-match"] === list.etag) return reply.code(304).send();
    return reply.type("application/json").send(list.body);
  });
  return app;
}
