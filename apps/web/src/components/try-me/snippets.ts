/**
 * Render a ResolvedRequest into copy-pasteable CLI / Python / Go / JavaScript
 * snippets.
 *
 * Snippets are an ordered list of `SnippetBlock`s so transports that need a
 * multi-step flow (WebSocket: connect, then send) can render each step as its
 * own labeled, individually-copyable code block — same shape as Alchemy /
 * QuickNode use in their dashboards.
 *
 *  - CLI        → `curl` (HTTP), `wscat` (WS interactive), `grpcurl` (gRPC).
 *  - Python     → `requests` (HTTP), `websockets` (WS), `grpc` (codegen skel).
 *  - Go         → `net/http` (HTTP), `gorilla/websocket` (WS), `grpc-go` (skel).
 *  - JavaScript → `fetch` (HTTP), native `WebSocket` (WS), codegen note (gRPC).
 *
 * A self-hosted listen port takes no API key, so no auth header is written
 * unless the caller of `snippetsFor` names one.
 */
import type { ResolvedGrpc, ResolvedHttp, ResolvedWs, ResolvedRequest } from "./build-request";

/** Language hint for the renderer. Restricted to the small set the
 *  drawer actually emits so callers can `switch` exhaustively. */
export type SnippetLanguage =
  | "bash"
  | "python"
  | "go"
  | "javascript"
  | "json";

export interface SnippetBlock {
  /** Optional heading shown above the code block. Single-step snippets omit. */
  label?: string;
  code: string;
  /** Language tag for IDE-style syntax highlighting. */
  language: SnippetLanguage;
}

export interface Snippets {
  cli: SnippetBlock[];
  python: SnippetBlock[];
  go: SnippetBlock[];
  javascript: SnippetBlock[];
}

const INDENT = "  ";

function jsonPretty(body: unknown | null): string {
  if (body === null || body === undefined) return "";
  return JSON.stringify(body, null, 2);
}

function jsonInline(body: unknown | null): string {
  if (body === null || body === undefined) return "";
  return JSON.stringify(body);
}

// ──────────────── HTTP ────────────────

/** A REST POST carries its arguments in the path — there is no payload to
 *  render, and a `-d 'null'` would be rejected by the endpoint. */
function isBodyless(req: ResolvedHttp): boolean {
  return req.httpMethod === "POST" && req.body === null;
}

function httpCli(req: ResolvedHttp, extra: Record<string, string> = {}): SnippetBlock[] {
  const extraCurl = Object.entries(extra).map(([k, v]) => `  -H "${k}: ${v}" \\`);
  if (isBodyless(req)) {
    if (extraCurl.length === 0) return [{ language: "bash", code: `curl -s -X POST "${req.url}"` }];
    return [{
      language: "bash",
      code: [
        `curl -s -X POST "${req.url}" \\`,
        ...extraCurl.map((l, i) => (i === extraCurl.length - 1 ? l.replace(/ \\$/, "") : l)),
      ].join("\n"),
    }];
  }
  if (req.httpMethod === "GET") {
    if (extraCurl.length === 0) return [{ language: "bash", code: `curl -s "${req.url}"` }];
    return [{ language: "bash", code: [`curl -s "${req.url}" \\`, ...extraCurl.map((l, i) => (i === extraCurl.length - 1 ? l.replace(/ \\$/, "") : l))].join("\n") }];
  }
  return [
    {
      language: "bash",
      code: [
        `curl -s -X POST "${req.url}" \\`,
        `  -H "Content-Type: ${req.contentType ?? "application/json"}" \\`,
        ...extraCurl,
        `  -d '${jsonInline(req.body)}'`,
      ].join("\n"),
    },
  ];
}

function httpPython(req: ResolvedHttp, extra: Record<string, string> = {}): SnippetBlock[] {
  const install: SnippetBlock = {
    label: "Installation",
    language: "bash",
    code: "pip install requests",
  };
  const hdrEntries = [
    `"Content-Type": "${req.contentType ?? "application/json"}"`,
    ...Object.entries(extra).map(([k, v]) => `"${k}": "${v}"`),
  ];
  const extraKw = Object.keys(extra).length
    ? `${INDENT}headers={${Object.entries(extra).map(([k, v]) => `"${k}": "${v}"`).join(", ")}},`
    : null;
  if (isBodyless(req)) {
    return [
      install,
      {
        label: "Script",
        language: "python",
        code: [
          `import requests`,
          ``,
          extraKw ? `r = requests.post(` : `r = requests.post("${req.url}")`,
          ...(extraKw ? [`${INDENT}"${req.url}",`, extraKw, `)`] : []),
          `print(r.json())`,
        ].join("\n"),
      },
    ];
  }
  if (req.httpMethod === "GET") {
    return [
      install,
      {
        label: "Script",
        language: "python",
        code: [
          `import requests`,
          ``,
          extraKw ? `r = requests.get(` : `r = requests.get("${req.url}")`,
          ...(extraKw ? [`${INDENT}"${req.url}",`, extraKw, `)`] : []),
          `print(r.json())`,
        ].join("\n"),
      },
    ];
  }
  return [
    install,
    {
      label: "Script",
      language: "python",
      code: [
        `import requests`,
        ``,
        `payload = ${jsonPretty(req.body)}`,
        `r = requests.post(`,
        `${INDENT}"${req.url}",`,
        `${INDENT}json=payload,`,
        `${INDENT}headers={${hdrEntries.join(", ")}},`,
        `)`,
        `print(r.json())`,
      ].join("\n"),
    },
  ];
}

function httpGo(req: ResolvedHttp, extra: Record<string, string> = {}): SnippetBlock[] {
  // Go HTTP is stdlib (net/http), no install required.
  const hasExtra = Object.keys(extra).length > 0;
  if (isBodyless(req) && !hasExtra) {
    return [
      {
        language: "go",
        code: [
          `package main`,
          ``,
          `import (`,
          `${INDENT}"fmt"`,
          `${INDENT}"io"`,
          `${INDENT}"net/http"`,
          `)`,
          ``,
          `func main() {`,
          `${INDENT}resp, err := http.Post("${req.url}", "", nil)`,
          `${INDENT}if err != nil { panic(err) }`,
          `${INDENT}defer resp.Body.Close()`,
          `${INDENT}out, _ := io.ReadAll(resp.Body)`,
          `${INDENT}fmt.Println(string(out))`,
          `}`,
        ].join("\n"),
      },
    ];
  }
  if (req.httpMethod === "POST" && hasExtra) {
    // http.Post can't set custom headers — use NewRequest + client.Do.
    const setHeaders = [
      `${INDENT}req.Header.Set("Content-Type", "${req.contentType ?? "application/json"}")`,
      ...Object.entries(extra).map(([k, v]) => `${INDENT}req.Header.Set("${k}", "${v}")`),
    ];
    return [
      {
        language: "go",
        code: [
          `package main`,
          ``,
          `import (`,
          `${INDENT}"bytes"`,
          `${INDENT}"fmt"`,
          `${INDENT}"io"`,
          `${INDENT}"net/http"`,
          `)`,
          ``,
          `func main() {`,
          `${INDENT}body := []byte(\`${jsonInline(req.body)}\`)`,
          `${INDENT}req, _ := http.NewRequest("POST", "${req.url}", bytes.NewReader(body))`,
          ...setHeaders,
          `${INDENT}resp, err := http.DefaultClient.Do(req)`,
          `${INDENT}if err != nil { panic(err) }`,
          `${INDENT}defer resp.Body.Close()`,
          `${INDENT}out, _ := io.ReadAll(resp.Body)`,
          `${INDENT}fmt.Println(string(out))`,
          `}`,
        ].join("\n"),
      },
    ];
  }
  if (req.httpMethod === "GET") {
    return [
      {
        language: "go",
        code: [
          `package main`,
          ``,
          `import (`,
          `${INDENT}"fmt"`,
          `${INDENT}"io"`,
          `${INDENT}"net/http"`,
          `)`,
          ``,
          `func main() {`,
          ...(hasExtra
            ? [
                `${INDENT}req, _ := http.NewRequest("GET", "${req.url}", nil)`,
                ...Object.entries(extra).map(([k, v]) => `${INDENT}req.Header.Set("${k}", "${v}")`),
                `${INDENT}resp, err := http.DefaultClient.Do(req)`,
              ]
            : [`${INDENT}resp, err := http.Get("${req.url}")`]),
          `${INDENT}if err != nil { panic(err) }`,
          `${INDENT}defer resp.Body.Close()`,
          `${INDENT}body, _ := io.ReadAll(resp.Body)`,
          `${INDENT}fmt.Println(string(body))`,
          `}`,
        ].join("\n"),
      },
    ];
  }
  return [
    {
      language: "go",
      code: [
        `package main`,
        ``,
        `import (`,
        `${INDENT}"bytes"`,
        `${INDENT}"fmt"`,
        `${INDENT}"io"`,
        `${INDENT}"net/http"`,
        `)`,
        ``,
        `func main() {`,
        `${INDENT}body := []byte(\`${jsonInline(req.body)}\`)`,
        `${INDENT}resp, err := http.Post(`,
        `${INDENT}${INDENT}"${req.url}",`,
        `${INDENT}${INDENT}"${req.contentType ?? "application/json"}",`,
        `${INDENT}${INDENT}bytes.NewReader(body),`,
        `${INDENT})`,
        `${INDENT}if err != nil { panic(err) }`,
        `${INDENT}defer resp.Body.Close()`,
        `${INDENT}out, _ := io.ReadAll(resp.Body)`,
        `${INDENT}fmt.Println(string(out))`,
        `}`,
      ].join("\n"),
    },
  ];
}

function httpJs(req: ResolvedHttp, extra: Record<string, string> = {}): SnippetBlock[] {
  const hdrs = [
    `"Content-Type": "${req.contentType ?? "application/json"}"`,
    ...Object.entries(extra).map(([k, v]) => `"${k}": "${v}"`),
  ].join(", ");
  if (isBodyless(req)) {
    const init = Object.keys(extra).length
      ? `{ method: "POST", headers: { ${Object.entries(extra).map(([k, v]) => `"${k}": "${v}"`).join(", ")} } }`
      : `{ method: "POST" }`;
    return [
      {
        language: "javascript",
        code: [
          `const res = await fetch("${req.url}", ${init});`,
          `const data = await res.json();`,
          `console.log(data);`,
        ].join("\n"),
      },
    ];
  }
  if (req.httpMethod === "GET") {
    const getInit = Object.keys(extra).length
      ? `, { headers: { ${Object.entries(extra).map(([k, v]) => `"${k}": "${v}"`).join(", ")} } }`
      : "";
    return [
      {
        language: "javascript",
        code: [
          `const res = await fetch("${req.url}"${getInit});`,
          `const data = await res.json();`,
          `console.log(data);`,
        ].join("\n"),
      },
    ];
  }
  return [
    {
      language: "javascript",
      code: [
        `const res = await fetch("${req.url}", {`,
        `${INDENT}method: "POST",`,
        `${INDENT}headers: { ${hdrs} },`,
        `${INDENT}body: JSON.stringify(${jsonPretty(req.body)
          .split("\n")
          .map((line, i) => (i === 0 ? line : INDENT + line))
          .join("\n")}),`,
        `});`,
        `const data = await res.json();`,
        `console.log(data);`,
      ].join("\n"),
    },
  ];
}

// ──────────────── WebSocket ────────────────

function wsCli(req: ResolvedWs): SnippetBlock[] {
  // Mirror Alchemy's docs: connect with `wscat -c …` first, then send the JSON
  // message at the interactive `>` prompt as a second step.
  return [
    { label: "Open connection", language: "bash", code: `wscat -c "${req.url}"` },
    { label: "Send message at the > prompt", language: "json", code: jsonInline(req.body) },
  ];
}

function wsPython(req: ResolvedWs): SnippetBlock[] {
  return [
    { label: "Installation", language: "bash", code: "pip install websockets" },
    {
      label: "Script",
      language: "python",
      code: [
        `import asyncio, json`,
        `from websockets.asyncio.client import connect`,
        ``,
        `async def main():`,
        `${INDENT}async with connect("${req.url}") as ws:`,
        `${INDENT}${INDENT}await ws.send(json.dumps(${jsonPretty(req.body)}))`,
        `${INDENT}${INDENT}print(json.loads(await ws.recv()))`,
        ``,
        `asyncio.run(main())`,
      ].join("\n"),
    },
  ];
}

function wsGo(req: ResolvedWs): SnippetBlock[] {
  return [
    {
      label: "Installation",
      language: "bash",
      code: "go get github.com/gorilla/websocket",
    },
    {
      label: "Script",
      language: "go",
      code: [
        `package main`,
        ``,
        `import (`,
        `${INDENT}"fmt"`,
        `${INDENT}"github.com/gorilla/websocket"`,
        `)`,
        ``,
        `func main() {`,
        `${INDENT}c, _, err := websocket.DefaultDialer.Dial("${req.url}", nil)`,
        `${INDENT}if err != nil { panic(err) }`,
        `${INDENT}defer c.Close()`,
        `${INDENT}if err := c.WriteMessage(websocket.TextMessage, []byte(\`${jsonInline(req.body)}\`)); err != nil {`,
        `${INDENT}${INDENT}panic(err)`,
        `${INDENT}}`,
        `${INDENT}_, msg, err := c.ReadMessage()`,
        `${INDENT}if err != nil { panic(err) }`,
        `${INDENT}fmt.Println(string(msg))`,
        `}`,
      ].join("\n"),
    },
  ];
}

function wsJs(req: ResolvedWs): SnippetBlock[] {
  return [
    {
      language: "javascript",
      code: [
        `const ws = new WebSocket("${req.url}");`,
        `ws.addEventListener("open", () => {`,
        `${INDENT}ws.send(JSON.stringify(${jsonPretty(req.body)
          .split("\n")
          .map((line, i) => (i === 0 ? line : INDENT + line))
          .join("\n")}));`,
        `});`,
        `ws.addEventListener("message", (e) => {`,
        `${INDENT}console.log(JSON.parse(e.data));`,
        `${INDENT}ws.close();`,
        `});`,
      ].join("\n"),
    },
  ];
}

// ──────────────── gRPC / gRPC-Web ────────────────

/** grpcurl, grpcio and grpc-go all dial `host:port`, NOT a URL — a scheme in
 *  there is a "dial tcp: address http://…: too many colons" error. Endpoint
 *  rows carry an http(s):// address for every interface, so the rewrite
 *  happens here rather than at the caller. (The gRPC-Web JS client is the one
 *  consumer that wants the URL intact — it reads `req.url` directly.) */
function grpcDialAddress(req: ResolvedGrpc): string {
  return dialAuthority(req.url);
}

/**
 * `scheme://host[:port][/path]` → `host:port`. The port is NOT optional:
 * grpcurl refuses a bare hostname ("missing port in address"), and a
 * published gateway URL carries no port at all when it sits on the scheme's
 * default — so the scheme's default is what gets appended. A path is dropped;
 * a gRPC dial address has no room for one.
 */
function dialAuthority(url: string): string {
  const authority = url.replace(/^[a-z]+:\/\//i, "").replace(/\/.*$/, "");
  if (/:\d+$/.test(authority)) return authority;
  return `${authority}:${isPlaintext(url) ? "80" : "443"}`;
}

/** A `http://` endpoint is not TLS, and grpcurl/grpc-go default to TLS. */
function isPlaintext(url: string): boolean {
  return url.startsWith("http://") || url.startsWith("ws://");
}

function grpcCli(req: ResolvedGrpc, metadata: Record<string, string> = {}): SnippetBlock[] {
  const flags = isPlaintext(req.url) ? "-plaintext " : "";
  return [
    {
      language: "bash",
      code: [
        `grpcurl \\`,
        `  ${flags}-d '${jsonInline(req.body)}' \\`,
        ...Object.entries(metadata).map(([k, v]) => `  -H "${k}: ${v}" \\`),
        `  ${grpcDialAddress(req)} \\`,
        `  ${req.fqMethod}`,
      ].join("\n"),
    },
  ];
}

/**
 * Server-reflection discovery for a gRPC endpoint with no method catalog —
 * the spec behind it declares no gRPC collection, so the only honest thing to
 * offer is the call that asks the endpoint itself what it serves.
 */
export function grpcDiscoveryCli(url: string, selectUpstream?: string): string {
  const addr = dialAuthority(url);
  const flags = isPlaintext(url) ? "-plaintext " : "";
  const pin = selectUpstream ? `-H "router-select-provider: ${selectUpstream}" ` : "";
  return [
    `# What does this endpoint serve?`,
    `grpcurl ${flags}${addr} list`,
    ``,
    `# What is in a service?`,
    `grpcurl ${flags}${addr} describe <service>`,
    ``,
    `# Call one of its methods`,
    `grpcurl ${flags}-d '{}' ${pin}${addr} <service>/<Method>`,
  ].join("\n");
}

function grpcPython(req: ResolvedGrpc, metadata: Record<string, string> = {}): SnippetBlock[] {
  const stubName = req.service.split(".").pop() ?? "Service";
  const stubMod = stubName.toLowerCase();
  const pairs = Object.entries(metadata).map(([k, v]) => `("${k}", "${v}")`);
  return [
    {
      label: "Installation",
      language: "bash",
      code: "pip install grpcio grpcio-tools",
    },
    {
      label: "Generate stubs",
      language: "bash",
      code: [
        `# Replace your-service.proto with the .proto file that defines`,
        `# ${req.service}.`,
        `python -m grpc_tools.protoc \\`,
        `  -I . \\`,
        `  --python_out=. \\`,
        `  --grpc_python_out=. \\`,
        `  your-service.proto`,
      ].join("\n"),
    },
    {
      label: "Script",
      language: "python",
      code: [
        `import grpc`,
        `from ${stubMod}_pb2 import ${req.methodName}Request`,
        `from ${stubMod}_pb2_grpc import ${stubName}Stub`,
        ``,
        // A local router listen port is not TLS; a gateway hostname is.
        ...(isPlaintext(req.url)
          ? [`channel = grpc.insecure_channel("${grpcDialAddress(req)}")`]
          : [
              `channel = grpc.secure_channel(`,
              `    "${grpcDialAddress(req)}", grpc.ssl_channel_credentials()`,
              `)`,
            ]),
        `stub = ${stubName}Stub(channel)`,
        `request = ${req.methodName}Request(**${jsonPretty(req.body)})`,
        pairs.length
          ? `response = stub.${req.methodName}(request, metadata=[${pairs.join(", ")}])`
          : `response = stub.${req.methodName}(request)`,
        `print(response)`,
      ].join("\n"),
    },
  ];
}

function grpcGo(req: ResolvedGrpc, metadata: Record<string, string> = {}): SnippetBlock[] {
  const stubName = req.service.split(".").pop() ?? "Service";
  const stubMod = stubName.toLowerCase();
  const kv = Object.entries(metadata).flatMap(([k, v]) => [`"${k}"`, `"${v}"`]);
  return [
    {
      label: "Installation",
      language: "bash",
      code: [
        `go get google.golang.org/grpc`,
        `go install google.golang.org/protobuf/cmd/protoc-gen-go@latest`,
        `go install google.golang.org/grpc/cmd/protoc-gen-go-grpc@latest`,
      ].join("\n"),
    },
    {
      label: "Generate stubs",
      language: "bash",
      code: [
        `# Replace your-service.proto with the .proto file that defines`,
        `# ${req.service}.`,
        `protoc \\`,
        `  --go_out=. \\`,
        `  --go-grpc_out=. \\`,
        `  your-service.proto`,
      ].join("\n"),
    },
    {
      label: "Script",
      language: "go",
      code: [
        `package main`,
        ``,
        `import (`,
        `${INDENT}"context"`,
        `${INDENT}"fmt"`,
        `${INDENT}"google.golang.org/grpc"`,
        // Same plaintext-vs-TLS split as the Python snippet.
        isPlaintext(req.url)
          ? `${INDENT}"google.golang.org/grpc/credentials/insecure"`
          : `${INDENT}"google.golang.org/grpc/credentials"`,
        ...(kv.length ? [`${INDENT}"google.golang.org/grpc/metadata"`] : []),
        `${INDENT}pb "./gen/${stubMod}"`,
        `)`,
        ``,
        `func main() {`,
        isPlaintext(req.url)
          ? `${INDENT}creds := insecure.NewCredentials()`
          : `${INDENT}creds := credentials.NewClientTLSFromCert(nil, "")`,
        `${INDENT}conn, err := grpc.NewClient(`,
        `${INDENT}${INDENT}"${grpcDialAddress(req)}",`,
        `${INDENT}${INDENT}grpc.WithTransportCredentials(creds),`,
        `${INDENT})`,
        `${INDENT}if err != nil { panic(err) }`,
        `${INDENT}defer conn.Close()`,
        ``,
        `${INDENT}client := pb.New${stubName}Client(conn)`,
        ...(kv.length
          ? [`${INDENT}ctx := metadata.AppendToOutgoingContext(context.Background(), ${kv.join(", ")})`]
          : []),
        `${INDENT}resp, err := client.${req.methodName}(`,
        `${INDENT}${INDENT}${kv.length ? "ctx" : "context.Background()"},`,
        `${INDENT}${INDENT}&pb.${req.methodName}Request{},`,
        `${INDENT})`,
        `${INDENT}if err != nil { panic(err) }`,
        `${INDENT}fmt.Println(resp)`,
        `}`,
      ].join("\n"),
    },
  ];
}

function grpcJs(req: ResolvedGrpc, metadata: Record<string, string> = {}): SnippetBlock[] {
  const stubName = req.service.split(".").pop() ?? "Service";
  const stubMod = stubName.toLowerCase();
  const methodCamel =
    req.methodName.charAt(0).toLowerCase() + req.methodName.slice(1);
  const entries = Object.entries(metadata).map(([k, v]) => `"${k}": "${v}"`);
  const md = entries.length ? `{ ${entries.join(", ")} }` : "{}";
  return [
    {
      label: "Installation",
      language: "bash",
      code: "npm install grpc-web google-protobuf",
    },
    {
      label: "Generate stubs",
      language: "bash",
      code: [
        `# Requires protoc with the grpc-web plugin.`,
        `# https://github.com/grpc/grpc-web#code-generator-plugin`,
        `protoc \\`,
        `  -I . \\`,
        `  --js_out=import_style=commonjs,binary:./gen \\`,
        `  --grpc-web_out=import_style=typescript,mode=grpcwebtext:./gen \\`,
        `  your-service.proto`,
      ].join("\n"),
    },
    {
      label: "Script",
      language: "javascript",
      code: [
        `import { ${stubName}Client } from "./gen/${stubMod}_grpc_web_pb";`,
        `import { ${req.methodName}Request } from "./gen/${stubMod}_pb";`,
        ``,
        `const client = new ${stubName}Client("${req.url}");`,
        `const request = new ${req.methodName}Request();`,
        `// populate request from: ${jsonInline(req.body)}`,
        ``,
        `client.${methodCamel}(request, ${md}, (err, resp) => {`,
        `${INDENT}if (err) { console.error(err); return; }`,
        `${INDENT}console.log(resp.toObject());`,
        `});`,
      ].join("\n"),
    },
  ];
}

// ──────────────── Dispatch ────────────────

/** `headers` go into every HTTP snippet, and into the gRPC ones as call
 *  metadata, whose names gRPC wants in lower case. A WebSocket snippet takes
 *  none: a browser cannot set one on the handshake. */
export function snippetsFor(
  req: ResolvedRequest,
  selectUpstream?: string,
  headers: Record<string, string> = {},
): Snippets {
  // The upstream pin, so a copied snippet reproduces the pinned call. HTTP
  // carries it as a header; gRPC as call metadata, which the router's gRPC
  // listener hands to the same directive parser as an HTTP header. WebSocket
  // carries none — the router reads no directives there (`pinCarrierFor`).
  const pin: Record<string, string> = {
    ...headers,
    ...(selectUpstream ? { "router-select-provider": selectUpstream } : {}),
  };
  if (req.transport === "http") {
    return {
      cli: httpCli(req, pin),
      python: httpPython(req, pin),
      go: httpGo(req, pin),
      javascript: httpJs(req, pin),
    };
  }
  if (req.transport === "ws") {
    return {
      cli: wsCli(req),
      python: wsPython(req),
      go: wsGo(req),
      javascript: wsJs(req),
    };
  }
  const metadata = Object.fromEntries(Object.entries(pin).map(([k, v]) => [k.toLowerCase(), v]));
  return {
    cli: grpcCli(req, metadata),
    python: grpcPython(req, metadata),
    go: grpcGo(req, metadata),
    javascript: grpcJs(req, metadata),
  };
}
