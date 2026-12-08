import { ROUTER_ERROR_CODES } from "@sr/shared";

export interface RegistryCode {
  code: number;
  name: string;
  category: string;
  subCategory?: string;
  retryable: boolean;
  versions?: string[];
}

/** router.error_codes' listing (detail=summary) as the MCP server answers it:
 * the codes the dashboard knows by the router's own names and numbers, and
 * enough more to make the 145 of v1.8.0. */
export function registryAnswer(total = 145) {
  const known: RegistryCode[] = Object.values(ROUTER_ERROR_CODES).map((entry) => ({
    code: entry.code,
    name: entry.name,
    category: entry.name.startsWith("PROTOCOL_") ? "internal" : "external",
    ...(entry.name.endsWith("RATE_LIMITED") ? { subCategory: "rate_limit" } : {}),
    retryable: entry.routerRetries,
  }));
  const errorCodes = [
    ...known,
    ...Array.from({ length: Math.max(0, total - known.length) }, (_, i) => ({
      code: 9000 + i,
      name: `CHAIN_REJECTED_FOR_REASON_${i}`,
      category: "external",
      retryable: false,
    })),
  ];
  return {
    releases: ["v1.8.0"],
    detail: "summary",
    errorCodes,
    counts: { matched: errorCodes.length, total: errorCodes.length },
  };
}
