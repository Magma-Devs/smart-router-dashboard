import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Database } from "@sr/db";
import { AUTH_ERROR_CODES, requireAuth, requireRole, type AuthUser } from "../../plugins/auth.js";
import { ConsoleError } from "../errors.js";

export const UUID = "^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$";
export const idParams = {
  type: "object" as const,
  required: ["id"],
  properties: { id: { type: "string" as const, pattern: UUID } },
};

/** Text a person types: something visible in it, and no control character. */
export const text = (max: number) => ({ type: "string" as const, minLength: 1, maxLength: max, pattern: "^(?=.*\\S)[^\\u0000-\\u001f\\u007f]*$" });

export function database(app: FastifyInstance): Database {
  if (!app.db) throw new ConsoleError(503, "UNAVAILABLE", "The database is not ready yet. Try again in a moment.");
  return app.db;
}

/** `ConsoleError` in its own words, everything else as the api answers it. */
export function answerConsoleErrors(app: FastifyInstance): void {
  app.setErrorHandler((err, request, reply) => {
    if (!(err instanceof ConsoleError)) throw err;
    if (err.statusCode >= 500) request.log.error({ code: err.code }, err.message);
    void reply.code(err.statusCode).send({ statusCode: err.statusCode, code: err.code, message: err.message });
  });
}

/**
 * Whose account a request is about. On the console `read_only`, the role an
 * account has unless somebody gives it another, is a customer, and `admin` is
 * Magma's staff. The two in between open nothing here.
 */
export function requireCustomer(request: FastifyRequest, reply: FastifyReply): AuthUser | null {
  const me = requireAuth(request, reply);
  if (!me) return null;
  if (me.role !== "read_only") {
    void reply.code(403).send({ statusCode: 403, code: AUTH_ERROR_CODES.forbidden, message: "This page is a customer's. Staff read it from the customer's own page." });
    return null;
  }
  return me;
}

export const requireStaff = (request: FastifyRequest, reply: FastifyReply) => requireRole(request, reply, "admin");
