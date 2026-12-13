/**
 * Reads the live smart-router config (the mounted values file) the dashboard
 * reflects. Ports v1's dual-format loader (`app/services/configuration.py`):
 *
 * 1. **Helm-chart values** — `routers:[{id, network, nodes:[{name, is_backup,
 *    endpoints:[{url, interface, addons}]}], custom_url_prefix?, pathBased?}]`
 *    plus the global `miscellaneous.gateway.pathBased.enabled` default. When
 *    the values' Gateway is enabled, each interface also gets its public
 *    URL (`publicUrls`) — see `readGatewayRouting` below.
 * 2. **Smart-router SR_CONFIG** — the YAML the router itself runs
 *    (`endpoints:` + `direct-rpc:`); providers are grouped by chain-id into
 *    one router per chain, and the `endpoints` block's listen ports become
 *    `localPorts` (keyed per api-interface — one chain can expose several
 *    interfaces on different ports).
 *
 * Detection is by key: `routers` ⇒ helm; `direct-rpc` ⇒ sr-config; anything
 * else yields an empty topology. Node URLs are sanitized to scheme+host —
 * upstream provider URLs routinely embed API keys in the path.
 */
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import type { RouterConfigurationState, RouterNode, RouterTopology, UpstreamEndpointRef } from "@sr/shared";
import { config } from "../config.js";

/** First defined value among several key dialects (snake/kebab/camel). */
function pick(obj: Record<string, unknown>, ...keys: string[]): unknown {
  for (const k of keys) {
    if (obj[k] !== undefined && obj[k] !== null) return obj[k];
  }
  return undefined;
}

function asArray(v: unknown): Record<string, unknown>[] {
  return Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => typeof x === "object" && x !== null) : [];
}

function asString(v: unknown): string {
  return typeof v === "string" ? v : "";
}

/** Keep scheme + host (incl. port) only — paths/queries often carry API keys. */
export function maskNodeUrl(url: string): string {
  try {
    const u = new URL(url);
    return `${u.protocol}//${u.host}`;
  } catch {
    return "";
  }
}

/**
 * Whether the relay can dial this url on the user's behalf. http(s) and
 * ws(s) only — a `grpcs://` upstream needs a gRPC client the api doesn't
 * carry, and anything else isn't a transport we speak.
 */
export function isDirectable(url: string): boolean {
  try {
    const proto = new URL(url).protocol;
    return proto === "http:" || proto === "https:" || proto === "ws:" || proto === "wss:";
  } catch {
    return false;
  }
}

/** Extract the port from a `host:port` listen-address (`0.0.0.0:3360`). */
export function portFromListenAddress(listen: string | undefined): number | null {
  if (!listen || !listen.includes(":")) return null;
  const port = Number(listen.slice(listen.lastIndexOf(":") + 1).trim());
  return Number.isInteger(port) && port > 0 ? port : null;
}

function detectFormat(raw: unknown): "helm" | "sr-config" | "unknown" {
  if (typeof raw !== "object" || raw === null) return "unknown";
  const o = raw as Record<string, unknown>;
  if ("routers" in o) return "helm";
  if ("direct-rpc" in o || "backup-direct-rpc" in o || "endpoints" in o) return "sr-config";
  return "unknown";
}

/**
 * How the Gateway publishes routers, or null when the mounted values
 * describe no routable address (gateway disabled, no `base_domain`, or a
 * listener list with nothing HTTP(S) on it). Mirrors the Gateway + HTTPRoute
 * shapes the values declare: an HTTPS listener wins over HTTP because
 * deployments ship both and TLS is the one users dial.
 */
interface GatewayRouting {
  scheme: "http" | "https";
  /** `":8443"` — empty string for the scheme's default port. */
  portSuffix: string;
  /** `chain.interface` (the default) or `chain-interface`. */
  hostStructure: "chain.interface" | "chain-interface";
  baseDomain: string;
}

function readGatewayRouting(raw: Record<string, unknown>): GatewayRouting | null {
  const baseDomain = asString(raw["base_domain"]).trim();
  if (!baseDomain) return null;

  const misc = (raw["miscellaneous"] ?? {}) as Record<string, unknown>;
  const gateway = (misc["gateway"] ?? {}) as Record<string, unknown>;
  if (gateway["enabled"] !== true) return null;

  const listeners = asArray(gateway["listeners"]);
  const https = listeners.find(
    (l) => asString(l["protocol"]).toUpperCase() === "HTTPS" || l["tls"] !== undefined,
  );
  const listener = https ?? listeners.find((l) => asString(l["protocol"]).toUpperCase() === "HTTP");
  if (!listener) return null;

  const scheme = https !== undefined ? "https" : "http";
  const defaultPort = scheme === "https" ? 443 : 80;
  const declared = Number(listener["port"]);
  const port = Number.isInteger(declared) && declared > 0 ? declared : defaultPort;

  return {
    scheme,
    portSuffix: port === defaultPort ? "" : `:${port}`,
    hostStructure:
      asString(gateway["hostStructure"]) === "chain-interface"
        ? "chain-interface"
        : "chain.interface",
    baseDomain,
  };
}

/**
 * api-interface → public URL, mirroring the deployment's hostname scheme:
 * `<custom_url_prefix | id-lowered>[-<iface> | .<iface>].<base_domain>`.
 * grpc interfaces are included — GRPCRoutes publish them on the same
 * hostname scheme as the HTTPRoutes.
 */
function publicUrlsFor(
  router: Record<string, unknown>,
  interfaces: string[],
  gw: GatewayRouting | null,
): Record<string, string> {
  if (!gw) return {};
  // The values resolve `custom_url_prefix | default (id | lower)` — the custom
  // prefix verbatim, only the id fallback lowercased.
  const prefix =
    asString(pick(router, "custom_url_prefix", "custom-url-prefix", "customUrlPrefix")) ||
    asString(router["id"]).toLowerCase();
  if (!prefix) return {};

  const urls: Record<string, string> = {};
  for (const iface of interfaces) {
    const i = iface.toLowerCase();
    const host =
      gw.hostStructure === "chain-interface"
        ? `${prefix}-${i}.${gw.baseDomain}`
        : `${prefix}.${i}.${gw.baseDomain}`;
    urls[iface] = `${gw.scheme}://${host}${gw.portSuffix}`;
  }
  return urls;
}

/**
 * Key under which a node endpoint's FULL (credentialed) url is recorded while
 * the topology is normalized. Recording it in the same pass that builds the
 * masked view is deliberate: a second, independent traversal could drift from
 * the one that assigned the indices, and then the relay would dial the wrong
 * upstream.
 */
export function endpointKey(routerId: string, node: string, index: number): string {
  return `${routerId} ${node} ${index}`;
}

/* Temporary: mirror the chart's `lower | replace " " "-"` so node names match
   what the router registers (and reports on `provider_address`). Drop once the
   router matches `router-select-provider` case-insensitively. */
export function normalizeHelmNodeName(name: string): string {
  return name.toLowerCase().replace(/ /g, "-");
}

/**
 * Everything the relay needs to dial ONE configured endpoint. Every field is
 * api-private: the url carries whatever key the operator put in it, and
 * `authHeaders` IS a credential — neither ever reaches the masked topology
 * the api serves.
 */
export interface EndpointDial {
  /** FULL url — path, query, and any key the operator put in it. */
  url: string;
  /** `auth-config.auth-headers`, sent exactly as the router sends them. */
  authHeaders: Record<string, string>;
  /** `auth-config.auth-query`, appended to the url the way the router's own
   *  `AddAuthPath` appends it (`?` when the url has no query yet, else `&`). */
  authQuery: string | null;
  /** Credentials the values file NAMES but does not carry: a `${VAR}` with no
   *  literal under `miscellaneous.routers.env`, or a header handed over as a
   *  `secretRef` that only exists inside a Kubernetes Secret. The relay
   *  refuses on these rather than dialing half a credential and reporting the
   *  upstream's 401 as if it were the upstream's opinion of the request. */
  unresolved: string[];
}

/**
 * The endpoint index the relay resolves against.
 *
 * Exact key first, then the same node-name folding the pin header goes
 * through (`normalizeHelmNodeName`) — the two halves of the Try-me drawer
 * ("via router, pinned" and "straight to the upstream") must address an
 * upstream by ONE vocabulary, whichever casing the caller happens to hold.
 * A folded name that two nodes answer to resolves to nothing: dialing a
 * coin-flip upstream is worse than a 404.
 */
class EndpointIndex {
  private readonly exact = new Map<string, EndpointDial>();
  /** null marks a folded key more than one node answers to. */
  private readonly folded = new Map<string, EndpointDial | null>();

  record(routerId: string, node: string, index: number, dial: EndpointDial): void {
    this.exact.set(endpointKey(routerId, node, index), dial);
    const key = this.foldedKey(routerId, node, index);
    this.folded.set(key, this.folded.has(key) ? null : dial);
  }

  get(ref: UpstreamEndpointRef): EndpointDial | null {
    const exact = this.exact.get(endpointKey(ref.routerId, ref.node, ref.endpointIndex));
    if (exact !== undefined) return exact;
    return this.folded.get(this.foldedKey(ref.routerId, ref.node, ref.endpointIndex)) ?? null;
  }

  private foldedKey(routerId: string, node: string, index: number): string {
    return endpointKey(normalizeHelmNodeName(routerId), normalizeHelmNodeName(node), index);
  }
}

/**
 * The `${VAR}` values the chart's config-processor initContainer would
 * substitute (it runs `envsubst` over the rendered router config before the
 * router reads it), as far as the mounted file itself declares them.
 *
 * Only literal `miscellaneous.routers.env[].value` entries are readable here.
 * A `secretRef` lives in a Kubernetes Secret this process does not mount, and
 * the api's OWN environment is deliberately not a source: a values file could
 * otherwise name `${AUTH_SECRET}` and have the relay carry the dashboard's own
 * signing key to an upstream host.
 */
function readRouterEnv(raw: Record<string, unknown>): Map<string, string> {
  const misc = (raw["miscellaneous"] ?? {}) as Record<string, unknown>;
  const routers = (misc["routers"] ?? {}) as Record<string, unknown>;
  const env = new Map<string, string>();
  for (const entry of asArray(routers["env"])) {
    const name = asString(entry["name"]);
    const value = entry["value"];
    if (!name || value === undefined || value === null || typeof value === "object") continue;
    env.set(name, String(value));
  }
  return env;
}

/** `${VAR}` → its literal, recording every name the values file leaves open. */
function substituteEnv(text: string, env: Map<string, string>, unresolved: string[]): string {
  if (!text.includes("${")) return text;
  return text.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (whole: string, name: string) => {
    const value = env.get(name);
    if (value !== undefined) return value;
    if (!unresolved.includes(whole)) unresolved.push(whole);
    return whole;
  });
}

/**
 * One endpoint's `auth-config` (helm spells it `auth_config`, an SR_CONFIG
 * file `auth-config`) → the headers and query string the router attaches to
 * every relay it sends there. The TLS/cert members are gRPC-only and the
 * relay dials no gRPC, so they are read past.
 */
function readEndpointAuth(
  ep: Record<string, unknown>,
  env: Map<string, string>,
  unresolved: string[],
): { authHeaders: Record<string, string>; authQuery: string | null } {
  const raw = pick(ep, "auth_config", "auth-config", "authConfig");
  if (typeof raw !== "object" || raw === null) return { authHeaders: {}, authQuery: null };
  const cfg = raw as Record<string, unknown>;

  const authHeaders: Record<string, string> = {};
  const rawHeaders = pick(cfg, "auth_headers", "auth-headers", "authHeaders");
  if (typeof rawHeaders === "object" && rawHeaders !== null) {
    for (const [name, value] of Object.entries(rawHeaders as Record<string, unknown>)) {
      if (!name) continue;
      if (typeof value === "string") {
        authHeaders[name] = substituteEnv(value, env, unresolved);
        continue;
      }
      // `Authorization: {secretRef: {name, key}}` — the chart turns that into
      // a container env var; the Secret never reaches the dashboard.
      unresolved.push(`${name} (Kubernetes secret)`);
    }
  }

  const rawQuery = pick(cfg, "auth_query", "auth-query", "authQuery");
  const query = typeof rawQuery === "string" ? rawQuery.trim() : "";
  return {
    authHeaders,
    authQuery: query === "" ? null : substituteEnv(query, env, unresolved),
  };
}

/**
 * Where the router relay dials one router: a host, and the port each of its
 * api-interfaces listens on. Api-private like `EndpointDial` — nothing here
 * reaches the topology the api serves.
 */
export interface RouterAddress {
  /** A helm mount's Service name (`eth1-router`), or the SR_CONFIG host. */
  host: string;
  /** api-interface → port. */
  ports: Record<string, number>;
}

/**
 * The ports a helm-deployed router's Service publishes, per api-interface.
 *
 * Mirrors smart-router-helm-chart `templates/routers_service.yaml` (and the
 * container ports in `routers_deployment.yaml`, which use the same rule): every
 * endpoint of every node, in order, adds its `interface` the first time it
 * appears, and the Nth interface listens on `300<N>`. The number is
 * concatenated, not added, so the eleventh interface is 30010, not 3010.
 *
 * It walks the raw values the way the chart does rather than reusing the
 * topology's interface list: the topology skips an endpoint with no url and
 * the chart does not, and a skipped interface would shift every port after it.
 */
export function helmServicePorts(router: Record<string, unknown>): Record<string, number> {
  const order: string[] = [];
  for (const node of asArray(router["nodes"])) {
    for (const ep of asArray(node["endpoints"])) {
      const iface = asString(ep["interface"]);
      if (!order.includes(iface)) order.push(iface);
    }
  }
  const ports: Record<string, number> = {};
  order.forEach((iface, index) => {
    if (iface) ports[iface] = Number(`300${index}`);
  });
  return ports;
}

/** Helm `routers:` shape → RouterTopology[] (pathBased resolved like the chart). */
function normalizeHelm(
  raw: Record<string, unknown>,
  dials: EndpointIndex,
  addresses: Map<string, RouterAddress>,
): RouterTopology[] {
  const env = readRouterEnv(raw);
  const misc = (raw["miscellaneous"] ?? {}) as Record<string, unknown>;
  const gateway = (misc["gateway"] ?? {}) as Record<string, unknown>;
  const pathBasedCfg = (gateway["pathBased"] ?? {}) as Record<string, unknown>;
  const globalPathBased = Boolean(pathBasedCfg["enabled"] ?? false);
  const gw = readGatewayRouting(raw);

  return asArray(raw["routers"]).map((router) => {
    const network = asString(router["network"]).toLowerCase();
    const override = pick(router, "pathBased", "path-based", "path_based");
    const routerId = asString(router["id"]) || network.toUpperCase();

    const nodes: RouterNode[] = asArray(router["nodes"]).map((node) => {
      const name = normalizeHelmNodeName(asString(node["name"])) || network;
      return {
        name,
        isBackup: Boolean(pick(node, "is_backup", "is-backup", "isBackup") ?? false),
        endpoints: asArray(node["endpoints"])
          .filter((ep) => asString(ep["url"]))
          .map((ep, index) => {
            const unresolved: string[] = [];
            const url = substituteEnv(asString(ep["url"]), env, unresolved);
            const { authHeaders, authQuery } = readEndpointAuth(ep, env, unresolved);
            dials.record(routerId, name, index, { url, authHeaders, authQuery, unresolved });
            return {
              urlHost: maskNodeUrl(url),
              interface: asString(ep["interface"]),
              addons: Array.isArray(ep["addons"]) ? ep["addons"].map(String) : [],
              internalPath: asString(pick(ep, "internal_path", "internal-path", "internalPath")) || null,
              index,
              directable: isDirectable(url),
            };
          }),
      };
    });

    const interfaces = dedupe(nodes.flatMap((n) => n.endpoints.map((e) => e.interface)));

    // The chart names the Service after the raw id, lowercased. A router with
    // no id gets no Service name the chart could render, so it gets no address.
    const rawId = asString(router["id"]);
    if (rawId) {
      addresses.set(routerId, { host: `${rawId.toLowerCase()}-router`, ports: helmServicePorts(router) });
    }

    return {
      id: routerId,
      spec: network.toUpperCase(),
      network,
      pathBased: override !== undefined ? Boolean(override) : globalPathBased,
      customUrlPrefix:
        asString(pick(router, "custom_url_prefix", "custom-url-prefix", "customUrlPrefix")) ||
        null,
      localPort: null,
      localPorts: {},
      publicUrls: publicUrlsFor(router, interfaces, gw),
      interfaces,
      nodes,
    };
  });
}

/** SR_CONFIG shape → RouterTopology[] (grouped by chain, per-interface ports). */
function normalizeSrConfig(
  raw: Record<string, unknown>,
  dials: EndpointIndex,
  addresses: Map<string, RouterAddress>,
  srConfigHost: string,
): RouterTopology[] {
  // An SR_CONFIG file carries no `miscellaneous.routers.env`: the router's own
  // process environment supplies its `${VAR}`s, and the dashboard is a
  // different process. Placeholders therefore stay unresolved, and the relay
  // says so instead of dialing them literally.
  const env = readRouterEnv(raw);
  // (chain-id → api-interface → port). Keyed per interface because one chain
  // can expose several interfaces on different ports (LAVA rest:3360 +
  // tendermintrpc:3361); "" buckets legacy entries that omit api-interface.
  const portsByChain = new Map<string, Record<string, number>>();
  for (const ep of asArray(raw["endpoints"])) {
    const chainId = asString(ep["chain-id"]);
    const port = portFromListenAddress(
      asString(pick(ep, "listen-address", "network-address")),
    );
    if (!chainId || port === null) continue;
    const bucket = portsByChain.get(chainId) ?? {};
    const iface = asString(ep["api-interface"]);
    if (bucket[iface] === undefined) bucket[iface] = port;
    portsByChain.set(chainId, bucket);
  }

  const byChain = new Map<string, RouterTopology>();

  // Process a provider list into the topology. `direct-rpc` is the primary
  // tier; `backup-direct-rpc` (the router's emergency-fallback section) marks
  // its nodes isBackup so the Upstreams/Endpoints UI can tag them "backup".
  const addProviders = (key: string, isBackup: boolean): void => {
    for (const provider of asArray(raw[key])) {
      const chainId = asString(provider["chain-id"]);
      if (!chainId) continue;
      const iface = asString(provider["api-interface"]);

      let router = byChain.get(chainId);
      if (!router) {
        const ports = portsByChain.get(chainId) ?? {};
        const firstPort = Object.values(ports)[0] ?? null;
        router = {
          id: chainId,
          spec: chainId,
          network: chainId.toLowerCase(),
          pathBased: false,
          customUrlPrefix: null,
          localPort: firstPort,
          localPorts: ports,
          // An SR_CONFIG mount describes listen ports, not ingress — the
          // dashboard has no way to know what fronts them.
          publicUrls: {},
          interfaces: [],
          nodes: [],
        };
        byChain.set(chainId, router);
        addresses.set(chainId, { host: srConfigHost, ports });
      }

      const name = asString(provider["name"]) || chainId;
      const endpoints = asArray(provider["node-urls"])
        .filter((nu) => asString(nu["url"]))
        .map((nu, index) => {
          const unresolved: string[] = [];
          const url = substituteEnv(asString(nu["url"]), env, unresolved);
          const { authHeaders, authQuery } = readEndpointAuth(nu, env, unresolved);
          dials.record(router.id, name, index, { url, authHeaders, authQuery, unresolved });
          return {
            urlHost: maskNodeUrl(url),
            interface: iface,
            addons: Array.isArray(nu["addons"]) ? nu["addons"].map(String) : [],
            internalPath: asString(pick(nu, "internal-path", "internal_path", "internalPath")) || null,
            index,
            directable: isDirectable(url),
          };
        });

      router.nodes.push({ name, isBackup, endpoints });
      router.interfaces = dedupe([...router.interfaces, iface]);
    }
  };

  addProviders("direct-rpc", false);
  addProviders("backup-direct-rpc", true);

  return [...byChain.values()];
}

function dedupe(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}

export class ConfigurationService {
  private readonly file: string;

  constructor(
    valuesDir?: string,
    /** Where an SR_CONFIG mount's routers listen — `ROUTER_RELAY_HOST`. */
    private readonly srConfigHost: string = config.routerRelay.srConfigHost,
    file?: string,
  ) {
    // `ROUTER_CONFIG_FILE` names the file itself. A caller that passes a
    // values directory reads `<dir>/core/values.yml` whatever the env says.
    this.file =
      file ??
      (valuesDir === undefined ? config.config.file : undefined) ??
      join(valuesDir ?? config.config.valuesDir, "core", "values.yml");
  }

  /**
   * Normalize the mounted values file into BOTH the masked topology the api
   * serves and the private url map the relay resolves against. The file is
   * re-read per call (it is a live mount — the operator can edit it under a
   * running api), so both views are always the same generation of the file.
   * `configuration` says whether the file could be read and understood, and
   * carries nothing of its contents.
   */
  private normalize(): {
    routers: RouterTopology[];
    endpoints: EndpointIndex;
    addresses: Map<string, RouterAddress>;
    configuration: RouterConfigurationState;
  } {
    const endpoints = new EndpointIndex();
    const addresses = new Map<string, RouterAddress>();
    const failure = (
      status: RouterConfigurationState["status"],
      format: RouterConfigurationState["format"] = null,
    ) => ({
      routers: [],
      endpoints: new EndpointIndex(),
      addresses: new Map<string, RouterAddress>(),
      configuration: { status, format },
    });
    let text: string;
    try {
      if (!statSync(this.file).isFile()) return failure("invalid");
      text = readFileSync(this.file, "utf8");
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === "ENOENT" || code === "ENOTDIR") return failure("missing");
      if (code === "EACCES" || code === "EPERM") return failure("unreadable");
      return failure("error");
    }
    let raw: unknown;
    try {
      raw = parse(text);
    } catch {
      // A YAML error can quote whole source lines, credentials included.
      return failure("invalid");
    }
    const format = detectFormat(raw);
    if (format === "unknown") return failure("unsupported");
    const object = raw as Record<string, unknown>;
    const keys = format === "helm" ? ["routers"] : ["endpoints", "direct-rpc", "backup-direct-rpc"];
    for (const key of keys) {
      const value = object[key];
      if (
        key in object &&
        (!Array.isArray(value) ||
          value.some((entry: unknown) => typeof entry !== "object" || entry === null || Array.isArray(entry)))
      ) {
        return failure("invalid", format);
      }
    }
    try {
      const routers =
        format === "helm"
          ? normalizeHelm(object, endpoints, addresses)
          : normalizeSrConfig(object, endpoints, addresses, this.srConfigHost);
      return { routers, endpoints, addresses, configuration: { status: routers.length ? "ready" : "empty", format } };
    } catch {
      return failure("invalid", format);
    }
  }

  /** The topology and the file's availability, from one read of the file. */
  getConfiguration(): { routers: RouterTopology[]; configuration: RouterConfigurationState } {
    const { routers, configuration } = this.normalize();
    return { routers, configuration };
  }

  /** The normalized topology from EITHER supported values-file format. */
  getRouters(): RouterTopology[] {
    return this.normalize().routers;
  }

  /**
   * The FULL url of one configured node endpoint — path, query and any API
   * key the operator put in it. Unmasked, like `resolveEndpoint` it wraps; the
   * only callers are the direct-relay route (which dials server-side and never
   * echoes it back) and tests. Null when the triple names nothing in the
   * current values file.
   */
  resolveEndpointUrl(ref: UpstreamEndpointRef): string | null {
    return this.resolveEndpoint(ref)?.url ?? null;
  }

  /**
   * The full dial info for one configured node endpoint — url plus the
   * `auth-config` credential the router attaches to it. Same single caller
   * and same secrecy contract as `resolveEndpointUrl`; the relay needs both
   * halves, because an upstream whose key rides in a header answers 401 to a
   * bare url and the comparison then blames the upstream.
   */
  resolveEndpoint(ref: UpstreamEndpointRef): EndpointDial | null {
    return this.normalize().endpoints.get(ref);
  }

  /**
   * The origin the router relay dials for one router's api-interface —
   * `http://eth1-router:3000` on a helm mount, `http://<ROUTER_RELAY_HOST>:3360`
   * on an SR_CONFIG one; `ws://` for the WebSocket transport, which rides the
   * same listener. Null when the values file names no such router, or no
   * listener for that interface.
   *
   * The interface matches exactly first, then ignoring case: the chart keys
   * the port by the interface as written, and a caller holding `JSONRPC` for a
   * `jsonrpc` listener means the same one. Own keys only: `iface` is the
   * caller's, and `ports.constructor` is a function, not a port. Last, the
   * listener an SR_CONFIG file gives no api-interface (keyed `""`), which is
   * where the dashboard sends an interface with no listener of its own.
   */
  resolveRouterOrigin(routerId: string, iface: string, transport: "http" | "ws"): string | null {
    const address = this.normalize().addresses.get(routerId);
    if (!address) return null;
    const { ports } = address;
    const port = Object.hasOwn(ports, iface)
      ? ports[iface]
      : (Object.entries(ports).find(([name]) => name.toLowerCase() === iface.toLowerCase())?.[1] ??
        (Object.hasOwn(ports, "") ? ports[""] : undefined));
    if (port === undefined) return null;
    // A bare IPv6 address needs brackets to carry a port.
    const host = address.host.includes(":") && !address.host.startsWith("[") ? `[${address.host}]` : address.host;
    return `${transport === "ws" ? "ws" : "http"}://${host}:${port}`;
  }
}
