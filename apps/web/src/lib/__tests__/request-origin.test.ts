import { describe, expect, it } from "vitest";
import { originFrom } from "../request-origin";

/**
 * The share preview's image address is built from the request's own host, and
 * the caller picks that header. These pin what may reach the page's tags.
 */

const from = (h: Record<string, string>) => originFrom(new Headers(h))?.href;

describe("originFrom()", () => {
  it("reads the forwarded host and scheme a proxy set", () => {
    expect(from({ "x-forwarded-host": "dash.example.com", "x-forwarded-proto": "https", host: "web:3000" }))
      .toBe("https://dash.example.com/");
  });

  it("falls back to the Host header, over http", () => {
    expect(from({ host: "localhost:3000" })).toBe("http://localhost:3000/");
  });

  it("takes the first entry of a forwarded chain", () => {
    expect(from({ "x-forwarded-host": "dash.example.com, inner.example.com", "x-forwarded-proto": "https, http" }))
      .toBe("https://dash.example.com/");
  });

  it("accepts an address with a port, IPv6 included", () => {
    expect(from({ host: "10.0.0.7:8080" })).toBe("http://10.0.0.7:8080/");
    expect(from({ host: "[::1]:3000" })).toBe("http://[::1]:3000/");
  });

  it.each(["javascript", "data", "file", "ftp", ""])("never builds a %s address", (proto) => {
    expect(from({ host: "dash.example.com", "x-forwarded-proto": proto })).toBe("http://dash.example.com/");
  });

  it.each([
    "user:pw@evil.example",
    "evil.example/path",
    "evil.example?x=1",
    "evil.example#frag",
    "evil.example\\@dash.example.com",
    'a"><script>alert(1)</script>',
    "evil.example:port",
    ".",
    "",
  ])("gives no origin for the host %j", (host) => {
    expect(from({ "x-forwarded-host": host })).toBeUndefined();
  });

  it("gives no origin without a host", () => {
    expect(from({})).toBeUndefined();
  });
});
