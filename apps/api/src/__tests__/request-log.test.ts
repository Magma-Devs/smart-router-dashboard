import { Writable } from "node:stream";
import Fastify, { type FastifyInstance, type FastifyRequest } from "fastify";
import pino from "pino";
import { afterEach, describe, expect, it } from "vitest";
import { buildApp } from "../app.js";
import { completedReply, requestLogSerializers } from "../request-log.js";

/**
 * The `request completed` line names the route Fastify matched and the window
 * asked for, so a log store can say how long each page's reads take. Pinned:
 * the route is the template, never the url, and has no leading slash, so
 * the tenant collector's mask of an absolute path after a quote, space, `=`
 * or `(` leaves it whole; an unmatched request names no route; a window is
 * named only when it is a known one, its alias read as the window; a route
 * whose child logger replaces `req` keeps the field; the api's logger uses
 * these serializers.
 */

/** What the collector masks: an absolute path after a quote, space, `=` or `(`. */
const MASKED_PATH = /(?:^|[\s"=(])\//;

function capture(): { lines: Record<string, any>[]; raw: string[]; app: FastifyInstance } {
  const raw: string[] = [];
  const stream = new Writable({
    write(chunk, _encoding, done) {
      raw.push(String(chunk).trim());
      done();
    },
  });
  const app = Fastify({ logger: { level: "info", stream, serializers: requestLogSerializers } });
  app.get("/api/metrics/dashboard-summary", async () => ({ ok: true }));
  app.get("/api/lookups/:id", async () => ({ ok: true }));
  // A route whose child logger replaces `req`, as the Ask routes' does.
  app.register(async (scoped) => {
    scoped.setChildLoggerFactory((logger, bindings, options) =>
      logger.child(bindings, {
        ...options,
        serializers: {
          ...options.serializers,
          req: (request: FastifyRequest) => ({
            method: request.method,
            url: request.url.split("?")[0],
          }),
        },
      }),
    );
    scoped.get("/api/ask/history", async () => ({ ok: true }));
  });
  return {
    app,
    raw,
    get lines() {
      return raw.map((l) => JSON.parse(l) as Record<string, any>);
    },
  };
}

async function completed(path: string): Promise<{ res: Record<string, unknown>; line: string }> {
  const c = capture();
  await c.app.inject({ method: "GET", url: path });
  await c.app.close();
  const i = c.lines.findIndex((l) => l.msg === "request completed");
  expect(i).toBeGreaterThanOrEqual(0);
  return { res: c.lines[i]!.res, line: c.raw[i]! };
}

describe("the request-completed line", () => {
  let app: FastifyInstance | null = null;
  afterEach(async () => {
    await app?.close();
    app = null;
  });

  it("names the route template and the window", async () => {
    const { res, line } = await completed("/api/metrics/dashboard-summary?window=14d");
    expect(res).toEqual({ statusCode: 200, route: "api/metrics/dashboard-summary", window: "14d" });
    expect(line).not.toMatch(MASKED_PATH);
  });

  it("names the template of a route with a parameter, never the value", async () => {
    const { res, line } = await completed("/api/lookups/caller-request-7f3a?window=1h");
    expect(res).toEqual({ statusCode: 200, route: "api/lookups/:id", window: "1h" });
    expect(line).not.toContain("caller-request-7f3a");
    expect(line).not.toMatch(MASKED_PATH);
  });

  it("reads the 24h alias as 1d", async () => {
    expect((await completed("/api/metrics/dashboard-summary?window=24h")).res.window).toBe("1d");
  });

  it.each(["constructor", "toString", "2d", "../../x", ""])(
    "names no window for %j",
    async (asked) => {
      const { res, line } = await completed(
        `/api/metrics/dashboard-summary?window=${encodeURIComponent(asked)}`,
      );
      expect(res).not.toHaveProperty("window");
      if (asked) expect(line).not.toContain(asked);
    },
  );

  it("names no route for a request no route matched", async () => {
    const { res, line } = await completed("/no/such/caller-path?window=1d");
    expect(res).toEqual({ statusCode: 404, window: "1d" });
    expect(line).not.toContain("caller-path");
  });

  it("keeps the route where a child logger replaces req", async () => {
    const { res } = await completed("/api/ask/history");
    expect(res).toEqual({ statusCode: 200, route: "api/ask/history" });
  });

  it("is what the api's logger writes", async () => {
    app = await buildApp();
    const serializers = (app.log as unknown as Record<symbol, Record<string, unknown>>)[
      pino.symbols.serializersSym
    ];
    expect(serializers?.res).toBe(completedReply);
  });
});
