import { createHash } from "node:crypto";

/**
 * The console's own settings, beside the account settings it shares with the
 * dashboard (`DATABASE_URL`, `AUTH_SECRET`, `TOTP_ENCRYPTION_KEY`,
 * `INTERNAL_AUTH_SECRET`, `PUBLIC_WEB_ORIGIN`). Read from the live env, so a
 * test sets them per app.
 *
 *  - `KEY_ENCRYPTION_KEY` — 32 bytes, base64 or hex. Customers' keys are
 *    encrypted with it. Its own secret, so replacing the two-factor key or the
 *    session key leaves every customer's key readable.
 *  - `KEY_ENCRYPTION_KEY_PREVIOUS` — optional: the one before, while keys
 *    encrypted with it are still in the table.
 *  - `KEY_GATE_TOKEN` — what the key gate presents to read the key list. At
 *    least 32 characters.
 *  - `CONSOLE_INTERNAL_PORT` — where the key list is served, 9100 by default.
 *    A port of its own: the gateway routes to the api's port alone, so the
 *    list has no address outside the cluster.
 *  - `CONSOLE_CREDIT_INTERVAL_SECONDS` — how often finished hours are charged,
 *    60 by default.
 *  - `CONSOLE_ENDPOINTS` — the addresses a customer calls, as a JSON list of
 *    `{"chain":"ETH1","interface":"jsonrpc","url":"https://…"}`. None by default.
 */
export interface ConsoleSettings {
  sealingKeys: SealingKey[];
  keyGateToken: string;
  internalPort: number;
  creditIntervalMs: number;
  endpoints: Endpoint[];
}

/** One address of the service. `chain` is a spec index, as usage names it. */
export interface Endpoint {
  chain: string;
  interface: string;
  url: string;
}

export interface SealingKey {
  /** Names the key inside an envelope, without telling anything about it. */
  id: string;
  key: Buffer;
}

const MIN_TOKEN = 32;

function sealingKey(name: string, raw: string): SealingKey {
  const key = /^[0-9a-fA-F]{64}$/.test(raw) ? Buffer.from(raw, "hex") : Buffer.from(raw, "base64");
  if (key.length !== 32) {
    throw new Error(`${name} must decode to 32 bytes (got ${key.length}). Generate one with \`openssl rand -base64 32\`.`);
  }
  return { id: createHash("sha256").update("console-key-id").update(key).digest("hex").slice(0, 8), key };
}

function wholeNumber(name: string, raw: string | undefined, fallback: number, max: number): number {
  if (!raw?.trim()) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1 || value > max) {
    throw new Error(`${name} must be a whole number from 1 to ${max}, got ${JSON.stringify(raw)}`);
  }
  return value;
}

/** Read at boot and refused whole when one entry is wrong: a customer copies
 *  these. An address with a user, password or query in it could carry a
 *  secret, so it is refused too. */
export function parseEndpoints(raw: string | undefined): Endpoint[] {
  if (!raw?.trim()) return [];
  const wrong = (why: string) => new Error(`CONSOLE_ENDPOINTS ${why}`);
  let list: unknown;
  try {
    list = JSON.parse(raw);
  } catch {
    throw wrong("is not JSON");
  }
  if (!Array.isArray(list)) throw wrong("must be a list");
  return list.map((entry: unknown, i) => {
    const { chain, interface: iface, url } = (entry ?? {}) as Record<string, unknown>;
    if (typeof chain !== "string" || !chain || typeof iface !== "string" || !iface || typeof url !== "string") {
      throw wrong(`entry ${i} needs a chain, an interface and a url`);
    }
    const at = URL.canParse(url) ? new URL(url) : null;
    if (!at || !["http:", "https:", "ws:", "wss:", "grpc:", "grpcs:"].includes(at.protocol)) throw wrong(`entry ${i} has no usable url`);
    if (at.username || at.password || at.search || at.hash) throw wrong(`entry ${i} has more than an address in its url`);
    return { chain, interface: iface, url };
  });
}

export function readConsoleSettings(source: NodeJS.ProcessEnv = process.env): ConsoleSettings {
  if (source.AUTH_MODE?.trim() !== "enabled") {
    throw new Error("the console needs AUTH_MODE=enabled: every page of it belongs to one signed-in customer");
  }
  const current = source.KEY_ENCRYPTION_KEY?.trim();
  if (!current) {
    throw new Error("the console needs KEY_ENCRYPTION_KEY: customers' keys are encrypted with it. Generate one with `openssl rand -base64 32`.");
  }
  const sealingKeys = [sealingKey("KEY_ENCRYPTION_KEY", current)];
  const previous = source.KEY_ENCRYPTION_KEY_PREVIOUS?.trim();
  if (previous) sealingKeys.push(sealingKey("KEY_ENCRYPTION_KEY_PREVIOUS", previous));
  const keyGateToken = source.KEY_GATE_TOKEN?.trim() ?? "";
  if (keyGateToken.length < MIN_TOKEN) {
    throw new Error(`the console needs KEY_GATE_TOKEN of at least ${MIN_TOKEN} characters: it guards the key list. Generate one with \`openssl rand -base64 32\`.`);
  }
  return {
    sealingKeys,
    keyGateToken,
    internalPort: wholeNumber("CONSOLE_INTERNAL_PORT", source.CONSOLE_INTERNAL_PORT, 9100, 65535),
    creditIntervalMs: wholeNumber("CONSOLE_CREDIT_INTERVAL_SECONDS", source.CONSOLE_CREDIT_INTERVAL_SECONDS, 60, 3600) * 1000,
    endpoints: parseEndpoints(source.CONSOLE_ENDPOINTS),
  };
}
