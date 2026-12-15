/** What a person asks to hear what Ask can do; the API answers it from the MCP
 * server's discovery (`services/ask/capabilities.ts`). */
export const ASK_CAPABILITIES_QUESTION = "What can you do?";

export interface AskStarter {
  /** Sent as it stands, so it names no customer, chain or request. */
  question: string;
  /** What Ask does here, in the reader's words, for its answer on what it can do. */
  ability: string;
  /** The read operations the answer rests on. */
  needs: readonly string[];
}
export interface AskStarterGroup {
  title: string;
  starters: readonly AskStarter[];
}

const METRICS = ["metrics.query"] as const;
const LOGS = ["logs.query_range"] as const;
const STATUS = ["status.chain_events"] as const;

/** The questions a new chat offers, by topic, and what Ask names when asked
 * what it can do. Each question has a case in the engineering evaluation. */
export const ASK_STARTERS: readonly AskStarterGroup[] = [
  {
    title: "Requests",
    starters: [
      {
        question: "How many requests did each chain handle today?",
        ability: "requests per chain",
        needs: METRICS,
      },
      {
        question: "How do the last 24 hours compare with the day before?",
        ability: "one period compared with another",
        needs: METRICS,
      },
      {
        question: "Which customers send the most requests?",
        ability: "which of your own customers send the most, and which methods they call",
        needs: METRICS,
      },
      {
        question: "How many requests recovered on another provider today?",
        ability: "requests that recovered on another provider after a first failure",
        needs: METRICS,
      },
    ],
  },
  {
    title: "Errors",
    starters: [
      {
        question: "Which chains had failed requests today?",
        ability: "failed requests by chain",
        needs: METRICS,
      },
      {
        question: "What are the most common errors in the last hour?",
        ability: "the most common errors and their codes",
        needs: METRICS,
      },
      {
        question: "Walk me through the latest failed request, try by try.",
        ability: "one request, through every provider it tried",
        needs: LOGS,
      },
      {
        question: "What does NODE_RATE_LIMITED mean, and does the router retry it?",
        ability: "what a router error code means",
        needs: ["router.error_codes"],
      },
    ],
  },
  {
    title: "Providers and networks",
    starters: [
      {
        question: "Which provider returned the most errors?",
        ability: "errors per provider",
        needs: METRICS,
      },
      {
        question: "Is any provider behind on blocks?",
        ability: "providers behind or stuck on blocks",
        needs: METRICS,
      },
      {
        question: "Did any provider report an incident this week?",
        ability: "incidents on the providers' status pages",
        needs: STATUS,
      },
      {
        question: "Are any network upgrades coming up?",
        ability: "upgrades and hard forks coming up on your chains",
        needs: STATUS,
      },
    ],
  },
  {
    title: "Transactions",
    starters: [
      {
        question: "How many transactions were sent in the last hour?",
        ability: "transactions, accepted or not",
        needs: METRICS,
      },
      {
        question: "Which chain sends the most transactions?",
        ability: "transactions per chain",
        needs: METRICS,
      },
      {
        question: "Were any transactions rejected today, and why?",
        ability: "rejected transactions and the node's reason",
        needs: [...METRICS, ...LOGS],
      },
      {
        question: "What happened to the last transaction we sent?",
        ability: "what happened to one transaction",
        needs: LOGS,
      },
    ],
  },
];
