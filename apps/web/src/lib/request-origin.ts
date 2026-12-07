/**
 * The origin a request was made to, read from the headers it arrived with.
 *
 * The share preview's image address is built from it, so the value lands in
 * the page's `og:image` and `twitter:image` tags. A caller chooses these
 * headers, so only a bare host (a name or an address, with an optional port)
 * under `http` or `https` is taken; anything else gives no origin.
 */

/** A hostname or an IPv4 address, or a bracketed IPv6 address; then a port. */
const HOST = /^(?:[a-z0-9_](?:[a-z0-9_.-]*[a-z0-9_])?|\[[0-9a-f:.]+\])(?::\d{1,5})?$/i;

function first(headers: Pick<Headers, "get">, name: string): string | undefined {
  return headers.get(name)?.split(",")[0]?.trim() || undefined;
}

export function originFrom(headers: Pick<Headers, "get">): URL | undefined {
  const host = first(headers, "x-forwarded-host") ?? first(headers, "host");
  if (!host || !HOST.test(host)) return undefined;
  const proto = first(headers, "x-forwarded-proto")?.toLowerCase();
  const scheme = proto === "https" ? "https" : "http";
  try {
    return new URL(new URL(`${scheme}://${host}`).origin);
  } catch {
    return undefined;
  }
}
