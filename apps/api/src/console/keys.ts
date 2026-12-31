import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import type { SealingKey } from "./config.js";

/**
 * A customer's API key: `sr_`, 32 random characters, and 6 that check them. The
 * prefix lets a secret scanner name a leaked one, and the check lets anything
 * tell a mistyped key from an unknown one without asking.
 */
export const KEY_PREFIX = "sr_";
const ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const RANDOM_LENGTH = 32;
const CHECK_LENGTH = 6;

/** Characters drawn evenly: a byte past the last whole multiple of 62 is
 *  thrown away rather than folded onto the first letters. */
function randomText(length: number): string {
  let out = "";
  while (out.length < length) {
    for (const byte of randomBytes(length)) {
      if (byte < 248 && out.length < length) out += ALPHABET[byte % 62];
    }
  }
  return out;
}

function check(body: string): string {
  let n = createHash("sha256").update(KEY_PREFIX + body).digest().readBigUInt64BE(0);
  let out = "";
  for (let i = 0; i < CHECK_LENGTH; i++) {
    out += ALPHABET[Number(n % 62n)];
    n /= 62n;
  }
  return out;
}

export function newApiKey(): string {
  const body = randomText(RANDOM_LENGTH);
  return KEY_PREFIX + body + check(body);
}

export function wellFormed(key: string): boolean {
  if (key.length !== KEY_PREFIX.length + RANDOM_LENGTH + CHECK_LENGTH || !key.startsWith(KEY_PREFIX)) return false;
  const body = key.slice(KEY_PREFIX.length, KEY_PREFIX.length + RANDOM_LENGTH);
  return key.endsWith(check(body));
}

/** What the key gate looks a key up by. A key is 190 random bits, so a plain
 *  digest of it cannot be searched back. */
export function hashApiKey(key: string): string {
  return createHash("sha256").update(key).digest("hex");
}

const IV = 12;
const TAG = 16;

/**
 * AES-256-GCM, bound to the app: an envelope copied onto another app's row
 * does not open there. The key's id is in front, so a second encryption key
 * can be brought in while the first one's envelopes are still read.
 */
export function sealApiKey(keys: SealingKey[], appId: string, apiKey: string): string {
  const using = keys[0]!;
  const iv = randomBytes(IV);
  const cipher = createCipheriv("aes-256-gcm", using.key, iv);
  cipher.setAAD(Buffer.from(appId));
  const body = Buffer.concat([cipher.update(apiKey, "utf8"), cipher.final()]);
  return `v1.${using.id}.${Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64")}`;
}

/** Null when no configured key opens it. */
export function openApiKey(keys: SealingKey[], appId: string, envelope: string): string | null {
  const [version, id, data] = envelope.split(".");
  const using = keys.find((k) => k.id === id);
  if (version !== "v1" || !using || !data) return null;
  try {
    const buf = Buffer.from(data, "base64");
    const decipher = createDecipheriv("aes-256-gcm", using.key, buf.subarray(0, IV));
    decipher.setAAD(Buffer.from(appId));
    decipher.setAuthTag(buf.subarray(IV, IV + TAG));
    return Buffer.concat([decipher.update(buf.subarray(IV + TAG)), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}
