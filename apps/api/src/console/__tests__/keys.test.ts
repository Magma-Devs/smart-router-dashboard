import { describe, expect, it } from "vitest";
import { readConsoleSettings } from "../config.js";
import { hashApiKey, newApiKey, openApiKey, sealApiKey, wellFormed } from "../keys.js";
import { ENV } from "./fixture.js";

const read = (over: Record<string, string | undefined>) => readConsoleSettings({ ...ENV, ...over } as unknown as NodeJS.ProcessEnv);

describe("a key", () => {
  it("is new each time, checks itself and is found by its digest", () => {
    const keys = new Set(Array.from({ length: 500 }, newApiKey));
    expect(keys.size).toBe(500);
    for (const key of keys) expect(wellFormed(key)).toBe(true);
    const [key] = keys;
    const wrong = key!.slice(0, 10) + (key![10] === "a" ? "b" : "a") + key!.slice(11);
    expect(wellFormed(wrong)).toBe(false);
    expect(hashApiKey(key!)).toMatch(/^[a-f0-9]{64}$/);
  });

  it("opens on its own app only, and with the key before while that is still given", () => {
    const old = read({}).sealingKeys;
    const app = crypto.randomUUID();
    const envelope = sealApiKey(old, app, "sr_x");
    expect(envelope).not.toContain("sr_x");
    expect(openApiKey(old, app, envelope)).toBe("sr_x");
    expect(openApiKey(old, crypto.randomUUID(), envelope)).toBeNull();
    expect(openApiKey(old, app, envelope.slice(0, -6) + "AAAAAA")).toBeNull();
    const next = Buffer.alloc(32, 9).toString("base64");
    expect(openApiKey(read({ KEY_ENCRYPTION_KEY: next }).sealingKeys, app, envelope)).toBeNull();
    const both = read({ KEY_ENCRYPTION_KEY: next, KEY_ENCRYPTION_KEY_PREVIOUS: ENV.KEY_ENCRYPTION_KEY }).sealingKeys;
    expect(openApiKey(both, app, envelope)).toBe("sr_x");
    expect(openApiKey(both.slice(0, 1), app, sealApiKey(both, app, "sr_y"))).toBe("sr_y");
  });
});

describe("the settings", () => {
  it("refuse a console that could not keep its customers apart or their keys safe", () => {
    expect(() => read({ AUTH_MODE: "disabled" })).toThrow("AUTH_MODE=enabled");
    expect(() => read({ KEY_ENCRYPTION_KEY: undefined })).toThrow("KEY_ENCRYPTION_KEY");
    expect(() => read({ KEY_ENCRYPTION_KEY: "short" })).toThrow("32 bytes");
    expect(() => read({ KEY_GATE_TOKEN: "short" })).toThrow("KEY_GATE_TOKEN");
    expect(() => read({ CONSOLE_INTERNAL_PORT: "0" })).toThrow("CONSOLE_INTERNAL_PORT");
    expect(read({}).internalPort).toBe(9100);
  });

  it("take the addresses customers call, and none that could carry a secret", () => {
    const endpoints = (list: unknown) => read({ CONSOLE_ENDPOINTS: typeof list === "string" ? list : JSON.stringify(list) }).endpoints;
    const eth = { chain: "ETH1", interface: "jsonrpc", url: "https://eth.example.com" };
    expect(read({}).endpoints).toEqual([]);
    expect(endpoints([{ ...eth, note: "dropped" }])).toEqual([eth]);
    for (const list of ["nope", {}, [null], [{ ...eth, url: "eth" }], [{ ...eth, url: "javascript:alert(1)" }],
      [{ ...eth, url: "https://user:pass@eth.example.com" }], [{ ...eth, url: "https://eth.example.com?key=1" }]]) {
      expect(() => endpoints(list), JSON.stringify(list)).toThrow("CONSOLE_ENDPOINTS");
    }
  });
});
