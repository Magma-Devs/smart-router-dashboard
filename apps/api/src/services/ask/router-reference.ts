import { z } from "zod";

const SOURCE_RULE =
  "It takes no time. Omit sourceId for the unique authorized source; if ambiguous the server returns allowed choices.";

/** What the model is told of each reference read. Written here, as every tool's
 * description is: the MCP server's own words never reach the prompt. */
export const REFERENCE_TOOLS: Readonly<Record<string, string>> = {
  "router.error_codes": `router.error_codes: what the router's error codes mean, from the catalog of the release these routers run. Give name (an errorCode another read returned, such as CHAIN_EXECUTION_REVERTED) or code (its number) for one code: its description, its category (internal is the router's own, external the node's or the client's) and whether the router tries another provider after it. To list codes by name, give category, subCategory (data_scope, node_capability, rate_limit) or retryable instead. ${SOURCE_RULE}`,
  "router.events": `router.events: the log events the router writes, from the catalog of the release these routers run. Give event (such as relay_end, the line that ends every request) for its fields, each with its type and whether every line carries it; omit it to list every event with its field names. ${SOURCE_RULE}`,
};

/** How the model reads a reference answer, in place of the note on samples. */
export const REFERENCE_NOTE =
  "The router's own reference for the release in releases, not a measurement: what a code means or which fields a line carries, never whether or how often it happened here. retryable means the router tries another provider after the error, except for a transaction, which it sends to every provider at once and never again. A field with always false is written only when it applies. A code or event it does not return is not the router's in that release: say so, and never guess its meaning. When guidance says the release is not the one these routers run, say that too.";

const ENTRIES: Readonly<Record<string, string>> = {
  "router.error_codes": "errorCodes",
  "router.events": "events",
};

/** How many codes or events a reference read returned; null for any other read. */
export function referenceEntries(operationId: string, data: unknown): number | null {
  const field = Object.hasOwn(ENTRIES, operationId) ? ENTRIES[operationId]! : null;
  if (!field || typeof data !== "object" || data === null) return null;
  const entries = (data as Record<string, unknown>)[field];
  return Array.isArray(entries) ? entries.length : null;
}

const codeListing = z.object({
  detail: z.literal("summary"),
  releases: z.array(z.string()),
  errorCodes: z.array(
    z.object({
      code: z.number(),
      name: z.string(),
      category: z.string(),
      subCategory: z.string().optional(),
      retryable: z.boolean(),
      // Only on a code one of the releases these routers run does not have.
      versions: z.array(z.string()).optional(),
    }),
  ),
  counts: z.object({ matched: z.number(), total: z.number() }),
});

/**
 * A listing of error codes as the model reads it: each code as its number and
 * name, under what it shares with the others (category, sub-category, whether
 * the router tries again). All 145 codes of v1.8.0 are about 5,500 bytes this
 * way and 14,000 as the server lists them, past one tool result. Null for an
 * answer that is no such listing, which reaches the model as it came.
 */
export function listErrorCodes(data: unknown): Record<string, unknown> | null {
  const parsed = codeListing.safeParse(data);
  if (!parsed.success) return null;
  const groups = new Map<
    string,
    { category: string; subCategory?: string; retryable: boolean; codes: string[] }
  >();
  for (const { code, name, category, subCategory, retryable, versions } of parsed.data.errorCodes) {
    const key = JSON.stringify([category, subCategory, retryable]);
    const group = groups.get(key) ?? {
      category,
      ...(subCategory ? { subCategory } : {}),
      retryable,
      codes: [],
    };
    group.codes.push(`${code} ${name}${versions ? ` (${versions.join(", ")} only)` : ""}`);
    groups.set(key, group);
  }
  const { releases, counts } = parsed.data;
  return { releases, counts, groups: [...groups.values()] };
}
