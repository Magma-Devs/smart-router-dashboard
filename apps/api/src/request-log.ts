import { WINDOWS } from "@sr/shared";

/** What the `request completed` line says about a reply. */
export type CompletedReply = {
  statusCode: number;
  /** The route template Fastify matched, without its leading slash. */
  route?: string;
  /** The metrics window the request asked for, as the api reads it. */
  window?: string;
};

/** The slice of a reply the logger hands the serializer. */
export interface LoggedReply {
  statusCode: number;
  request?: { routeOptions?: { url?: string }; query?: unknown };
}

/** The window query aliases the routes accept beside the `WINDOWS` keys. */
const WINDOW_ALIASES: Readonly<Record<string, string>> = { "24h": "1d" };

/**
 * The `res` of the `request completed` line, which carries the response time:
 * the status, the matched route template and the window. The template has no
 * leading slash because the tenant collector masks every absolute path in a
 * log line, and it holds no caller's value. A request no route matched names
 * no route; a window is named only when it is one of `WINDOWS`.
 */
export function completedReply(reply: LoggedReply): CompletedReply {
  const out: CompletedReply = { statusCode: reply.statusCode };
  const request = reply.request;
  const route = request?.routeOptions?.url;
  if (typeof route === "string" && route !== "") out.route = route.replace(/^\/+/, "");
  const asked = (request?.query as { window?: unknown } | undefined)?.window;
  if (typeof asked === "string") {
    const window = Object.hasOwn(WINDOW_ALIASES, asked) ? WINDOW_ALIASES[asked]! : asked;
    if (Object.hasOwn(WINDOWS, window)) out.window = window;
  }
  return out;
}

/** The api logger's serializers. */
export const requestLogSerializers = { res: completedReply };
