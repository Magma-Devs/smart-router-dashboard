import { ASK_STARTERS } from "@sr/shared";
import type { McpSource } from "./mcp.js";
import { LOG_RETENTION_DAYS, METRICS_RETENTION_DAYS } from "./request-summary.js";

/** What each read gives, in the reader's words, named when it is missing. */
const READS: Readonly<Record<string, string>> = {
  "metrics.query": "the router's metrics (counts of requests, errors, transactions and blocks)",
  "logs.query_range": "the router's request log lines",
  "status.chain_events": "the providers' status pages and upcoming network upgrades",
  "router.error_codes": "the router's error code reference",
};

/** Why the model calls the tool, and how it answers from it. */
export const CAPABILITIES_TOOL =
  "What you can answer on this deployment, from a live look at the data its connection opens. Call it for a question about you: what you can do, answer, see or read, or what to ask. It reads no customer data.";
export const CAPABILITIES_NOTE =
  "Answer with kind=conversation and no evidenceIds. Say in one sentence that you answer questions about their router from its live data, then one bullet per topic: the topic in bold, its abilities in a few words, and one of its examples in quotes, all in the question's language. Offer nothing canAnswer does not list. When notConnected is there, say once that those are not connected here. End with limits in one short sentence.";

/**
 * What this deployment's Ask answers: the topics a new chat offers, kept to the
 * ones whose reads its MCP credential was granted at discovery. Every word is
 * written here or in `ASK_STARTERS`; the MCP server's own names and descriptions
 * never reach the model this way.
 */
export function askCapabilities(sources: readonly Pick<McpSource, "operationIds">[]) {
  const granted = new Set(sources.flatMap((source) => source.operationIds));
  const canAnswer = ASK_STARTERS.flatMap(({ title, starters }) => {
    const served = starters.filter(({ needs }) => needs.every((id) => granted.has(id)));
    return served.length
      ? [
          {
            topic: title,
            abilities: served.map(({ ability }) => ability),
            examples: served.map(({ question }) => question),
          },
        ]
      : [];
  });
  const notConnected = Object.entries(READS)
    .filter(([id]) => !granted.has(id))
    .map(([, words]) => words);
  return {
    canAnswer,
    ...(notConnected.length ? { notConnected } : {}),
    limits: `Reads only: it changes no router, setting or alert and sends no transaction. Log lines reach ${LOG_RETENTION_DAYS} days back, metrics ${METRICS_RETENTION_DAYS} days.`,
    note: CAPABILITIES_NOTE,
  };
}
