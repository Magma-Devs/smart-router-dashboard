import { describe, expect, it } from "vitest";
import type { ResolvedRequest } from "../build-request";
import { grpcDiscoveryCli, snippetsFor, type SnippetBlock } from "../snippets";

/** Pull out the Script block (after Installation) for multi-block snippets,
 *  falling back to the only block for single-block snippets. */
function script(blocks: SnippetBlock[]): string {
  const named = blocks.find((b) => b.label === "Script");
  if (named) return named.code;
  return blocks[blocks.length - 1]?.code ?? "";
}

function installBlock(blocks: SnippetBlock[]): SnippetBlock | undefined {
  return blocks.find((b) => b.label === "Installation");
}

const POST: ResolvedRequest = {
  transport: "http",
  httpMethod: "POST",
  url: "http://localhost:3360",
  body: { jsonrpc: "2.0", id: 1, method: "eth_blockNumber", params: [] },
  contentType: "application/json",
};

const GET: ResolvedRequest = {
  transport: "http",
  httpMethod: "GET",
  url: "http://localhost:3362/cosmos/base/tendermint/v1beta1/blocks/latest",
  body: null,
  contentType: null,
};

const WS: ResolvedRequest = {
  transport: "ws",
  url: "ws://localhost:3360/websocket",
  body: { jsonrpc: "2.0", id: 1, method: "eth_blockNumber", params: [] },
};

const GRPC: ResolvedRequest = {
  transport: "grpc",
  url: "localhost:3363",
  service: "cosmos.base.tendermint.v1beta1.Service",
  methodName: "GetLatestBlock",
  fqMethod: "cosmos.base.tendermint.v1beta1.Service/GetLatestBlock",
  body: {},
};

const GRPC_WEB: ResolvedRequest = {
  transport: "grpc-web",
  url: "https://localhost:3363",
  service: "cosmos.base.tendermint.v1beta1.Service",
  methodName: "GetLatestBlock",
  fqMethod: "cosmos.base.tendermint.v1beta1.Service/GetLatestBlock",
  body: { height: "340801" },
};

describe("snippetsFor — HTTP POST (JSON-RPC)", () => {
  it("CLI: single curl block with -X POST + Content-Type + inline JSON body", () => {
    const out = snippetsFor(POST);
    expect(out.cli).toHaveLength(1);
    const cli = out.cli[0]?.code ?? "";
    expect(cli).toContain('-X POST "http://localhost:3360"');
    expect(cli).toContain('"Content-Type: application/json"');
    expect(cli).toContain(
      `'${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_blockNumber", params: [] })}'`,
    );
  });

  it("Python: install block + requests.post script", () => {
    const blocks = snippetsFor(POST).python;
    expect(installBlock(blocks)?.code).toBe("pip install requests");
    const py = script(blocks);
    expect(py).toContain("import requests");
    expect(py).toContain("r = requests.post(");
    expect(py).toContain(`"${POST.url}",`);
    expect(py).toContain("json=payload");
    expect(py).toContain(`"method": "eth_blockNumber"`);
  });

  it("Go: net/http POST with bytes.NewReader body", () => {
    const go = snippetsFor(POST).go[0]?.code ?? "";
    expect(go).toContain("package main");
    expect(go).toContain('"net/http"');
    expect(go).toContain("http.Post(");
    expect(go).toContain(`"${POST.url}"`);
    expect(go).toContain("bytes.NewReader(body)");
    expect(go).toContain(`"method":"eth_blockNumber"`);
  });

  it("JavaScript: fetch with method/headers/body", () => {
    const js = snippetsFor(POST).javascript[0]?.code ?? "";
    expect(js).toContain(`fetch("${POST.url}"`);
    expect(js).toContain(`method: "POST"`);
    expect(js).toContain(`"Content-Type": "application/json"`);
    expect(js).toContain(`"method": "eth_blockNumber"`);
    expect(js).toContain("await res.json()");
  });

  it("never injects an auth header — self-hosted endpoints have no API key", () => {
    const out = snippetsFor(POST);
    for (const blocks of [out.cli, out.python, out.go, out.javascript]) {
      for (const block of blocks) {
        expect(block.code).not.toMatch(/authorization|api[-_]?key|bearer/i);
      }
    }
  });
});

describe("snippetsFor — GraphQL", () => {
  const GRAPHQL: ResolvedRequest = {
    transport: "http",
    httpMethod: "POST",
    url: "http://localhost:3368",
    body: { query: "{\n  checkpoint {\n    digest\n  }\n}" },
    contentType: "application/json",
  };

  it("CLI: the envelope on one line, the query's newlines escaped inside it", () => {
    const cli = snippetsFor(GRAPHQL).cli[0]?.code ?? "";
    expect(cli).toContain('-X POST "http://localhost:3368"');
    expect(cli).toContain(`-d '{"query":"{\\n  checkpoint {\\n    digest\\n  }\\n}"}'`);
    // curl, the Content-Type header, the body: the query adds no lines.
    expect(cli.split("\n")).toHaveLength(3);
  });
});

describe("snippetsFor — HTTP GET (REST)", () => {
  it("CLI: bare curl with no -X / no body", () => {
    const cli = snippetsFor(GET).cli[0]?.code ?? "";
    expect(cli).toBe(`curl -s "${GET.url}"`);
    expect(cli).not.toContain("-X");
  });

  it("Python: install block + requests.get script", () => {
    const blocks = snippetsFor(GET).python;
    expect(installBlock(blocks)?.code).toBe("pip install requests");
    const py = script(blocks);
    expect(py).toContain(`requests.get("${GET.url}")`);
    expect(py).not.toContain("requests.post");
  });

  it("Go: net/http Get", () => {
    const go = snippetsFor(GET).go[0]?.code ?? "";
    expect(go).toContain(`http.Get("${GET.url}")`);
    expect(go).not.toContain("http.Post");
  });

  it("JavaScript: fetch with no options", () => {
    const js = snippetsFor(GET).javascript[0]?.code ?? "";
    expect(js).toContain(`fetch("${GET.url}")`);
    expect(js).not.toContain(`method: "POST"`);
  });
});

describe("snippetsFor — WebSocket", () => {
  it("CLI: two labeled blocks — connect, then send (Alchemy-style)", () => {
    const cli = snippetsFor(WS).cli;
    expect(cli).toHaveLength(2);
    expect(cli[0]?.label).toMatch(/open|connect/i);
    expect(cli[0]?.code).toContain(`wscat -c "${WS.url}"`);
    expect(cli[0]?.code).not.toContain("-x");
    expect(cli[1]?.label).toMatch(/send|prompt/i);
    expect(cli[1]?.code).toBe(JSON.stringify(WS.body));
  });

  it("Python: install block + websockets script", () => {
    const blocks = snippetsFor(WS).python;
    expect(installBlock(blocks)?.code).toBe("pip install websockets");
    const py = script(blocks);
    expect(py).toContain("from websockets.asyncio.client import connect");
    expect(py).toContain(`connect("${WS.url}")`);
    expect(py).toContain("await ws.send(json.dumps(");
    expect(py).toContain("await ws.recv()");
  });

  it("Go: install block + gorilla/websocket script", () => {
    const blocks = snippetsFor(WS).go;
    expect(installBlock(blocks)?.code).toBe(
      "go get github.com/gorilla/websocket",
    );
    const go = script(blocks);
    expect(go).toContain('"github.com/gorilla/websocket"');
    expect(go).toContain(`websocket.DefaultDialer.Dial("${WS.url}"`);
    expect(go).toContain("c.WriteMessage(websocket.TextMessage");
    expect(go).toContain("c.ReadMessage()");
  });

  it("JavaScript: native WebSocket with open/message handlers", () => {
    const js = snippetsFor(WS).javascript[0]?.code ?? "";
    expect(js).toContain(`new WebSocket("${WS.url}")`);
    expect(js).toContain(`ws.send(JSON.stringify(`);
    expect(js).toContain(`"method": "eth_blockNumber"`);
    expect(js).toContain(`ws.addEventListener("message"`);
    expect(js).toContain("ws.close()");
  });
});

describe("snippetsFor — gRPC", () => {
  it("CLI: grpcurl with -d, dial address, and fqMethod", () => {
    const cli = snippetsFor(GRPC).cli[0]?.code ?? "";
    expect(cli).toContain("grpcurl");
    expect(cli).toContain(`-d '${JSON.stringify({})}'`);
    expect(cli).toContain("localhost:3363");
    expect(cli).toContain(
      "cosmos.base.tendermint.v1beta1.Service/GetLatestBlock",
    );
  });

  it("Python: install + codegen + runnable script", () => {
    const blocks = snippetsFor(GRPC).python;
    expect(blocks).toHaveLength(3);
    expect(installBlock(blocks)?.code).toBe("pip install grpcio grpcio-tools");
    const codegen = blocks.find((b) => b.label === "Generate stubs");
    expect(codegen?.code).toContain("grpc_tools.protoc");
    expect(codegen?.code).toContain("--grpc_python_out=.");
    const py = script(blocks);
    expect(py).toContain("import grpc");
    expect(py).toContain("grpc.secure_channel(");
    expect(py).toContain("ServiceStub");
    expect(py).toContain("GetLatestBlockRequest");
    expect(py).toContain("stub.GetLatestBlock(request)");
    // Script should be runnable (no leading `# ` on the code body).
    expect(py.split("\n").every((l) => !l.startsWith("# "))).toBe(true);
  });

  it("Go: install + codegen + runnable script", () => {
    const blocks = snippetsFor(GRPC).go;
    expect(blocks).toHaveLength(3);
    const install = installBlock(blocks)?.code ?? "";
    expect(install).toContain("go get google.golang.org/grpc");
    expect(install).toContain("protoc-gen-go");
    expect(install).toContain("protoc-gen-go-grpc");
    const codegen = blocks.find((b) => b.label === "Generate stubs");
    expect(codegen?.code).toContain("protoc");
    expect(codegen?.code).toContain("--go-grpc_out=.");
    const go = script(blocks);
    expect(go).toContain("grpc.NewClient");
    expect(go).toContain("pb.NewServiceClient");
    expect(go).toContain("client.GetLatestBlock(");
    // Script should be runnable (no commented-out body).
    expect(go.split("\n").every((l) => !l.trim().startsWith("// "))).toBe(true);
  });

  it("JavaScript: install + codegen + runnable script", () => {
    const blocks = snippetsFor(GRPC).javascript;
    expect(blocks).toHaveLength(3);
    expect(installBlock(blocks)?.code).toBe(
      "npm install grpc-web google-protobuf",
    );
    const codegen = blocks.find((b) => b.label === "Generate stubs");
    expect(codegen?.code).toContain("--grpc-web_out=");
    const js = script(blocks);
    expect(js).toContain("ServiceClient");
    expect(js).toContain("GetLatestBlockRequest");
    expect(js).toContain("client.getLatestBlock(");
  });

  it("gRPC-Web: dial address strips the HTTPS scheme for grpcurl", () => {
    const cli = snippetsFor(GRPC_WEB).cli[0]?.code ?? "";
    expect(cli).toContain("localhost:3363");
    expect(cli).not.toContain("https://");
  });

  it("gRPC: strips the scheme the endpoint rows carry", () => {
    // What EndpointsView actually passes: an http:// listen port. grpcurl
    // reads a scheme as part of the host ("too many colons"), and defaults to
    // TLS against a port that has none.
    const local = { ...GRPC, url: "http://localhost:3366" } as ResolvedRequest;
    const cli = snippetsFor(local).cli[0]?.code ?? "";
    expect(cli).toContain("localhost:3366");
    expect(cli).not.toContain("http://");
    expect(cli).toContain("-plaintext");
    // A published gateway hostname is TLS — no flag.
    const gw = { ...GRPC, url: "https://cosmoshub.grpc.example.com" } as ResolvedRequest;
    expect(snippetsFor(gw).cli[0]?.code ?? "").not.toContain("-plaintext");
  });

  it("gRPC: a published gateway URL still dials a port", () => {
    // A gateway hostname on the scheme's default port carries no `:port`, and
    // grpcurl refuses a bare host ("missing port in address").
    const gw = { ...GRPC, url: "https://sui-testnet-grpc.example.com" } as ResolvedRequest;
    expect(snippetsFor(gw).cli[0]?.code ?? "").toContain(
      "sui-testnet-grpc.example.com:443",
    );
    const plain = { ...GRPC, url: "http://sui-testnet-grpc.example.com" } as ResolvedRequest;
    expect(snippetsFor(plain).cli[0]?.code ?? "").toContain(
      "sui-testnet-grpc.example.com:80",
    );
    // An explicit port is left alone, and a path has no place in a dial address.
    const explicit = { ...GRPC, url: "https://gw.example.com:8443/grpc" } as ResolvedRequest;
    expect(snippetsFor(explicit).cli[0]?.code ?? "").toContain("gw.example.com:8443");
    expect(snippetsFor(explicit).cli[0]?.code ?? "").not.toContain("/grpc");
    // Discovery dials the same address.
    expect(grpcDiscoveryCli("https://sui-testnet-grpc.example.com")).toContain(
      "sui-testnet-grpc.example.com:443 list",
    );
  });

  it("renders a bodyless REST POST without a -d payload", () => {
    const post = {
      transport: "http",
      httpMethod: "POST",
      url: "http://localhost:3368/wallet/getnowblock",
      body: null,
      contentType: null,
    } as ResolvedRequest;
    const cli = snippetsFor(post).cli[0]?.code ?? "";
    expect(cli).toContain(`curl -s -X POST "http://localhost:3368/wallet/getnowblock"`);
    // `-d 'null'` is what the endpoint rejects.
    expect(cli).not.toContain("-d");
    expect(cli).not.toContain("Content-Type");
    expect(snippetsFor(post).javascript[0]?.code ?? "").toContain(`{ method: "POST" }`);
    expect(snippetsFor(post).go[0]?.code ?? "").toContain(`http.Post("http://localhost:3368/wallet/getnowblock", "", nil)`);
  });

  it("discovery snippet asks the endpoint what it serves", () => {
    const cli = grpcDiscoveryCli("http://localhost:3366");
    expect(cli).toContain("grpcurl -plaintext localhost:3366 list");
    expect(cli).toContain("describe <service>");
    expect(grpcDiscoveryCli("https://cosmoshub.grpc.example.com")).not.toContain(
      "-plaintext",
    );
  });
});

describe("snippetsFor — upstream pin", () => {
  // The router reads router-select-provider off gRPC call metadata through the
  // same directive parser as an HTTP header, so a pinned gRPC snippet has to
  // carry it or the copied call is not the pinned call the banner describes.
  it("gRPC CLI: grpcurl sends the pin as a -H header before the address", () => {
    const cli = snippetsFor(GRPC, "chainstack").cli[0]?.code ?? "";
    const pin = cli.indexOf(`-H "router-select-provider: chainstack"`);
    expect(pin).toBeGreaterThan(-1);
    // grpcurl reads flags only before the positional address.
    expect(pin).toBeLessThan(cli.indexOf("localhost:3363"));
  });

  it("gRPC Python: the call passes the pin as metadata", () => {
    const py = script(snippetsFor(GRPC, "chainstack").python);
    expect(py).toContain(
      `stub.GetLatestBlock(request, metadata=[("router-select-provider", "chainstack")])`,
    );
  });

  it("gRPC Go: the call runs on an outgoing context carrying the pin", () => {
    const go = script(snippetsFor(GRPC, "chainstack").go);
    expect(go).toContain(`"google.golang.org/grpc/metadata"`);
    expect(go).toContain(
      `ctx := metadata.AppendToOutgoingContext(context.Background(), "router-select-provider", "chainstack")`,
    );
    expect(go).not.toContain("context.Background(),\n");
  });

  it("gRPC JavaScript: the pin is the call's metadata argument", () => {
    const js = script(snippetsFor(GRPC_WEB, "chainstack").javascript);
    expect(js).toContain(`client.getLatestBlock(request, { "router-select-provider": "chainstack" }, `);
  });

  it("discovery: the method call carries the pin, reflection does not need it", () => {
    const cli = grpcDiscoveryCli("https://sui-testnet-grpc.example.com", "chainstack");
    expect(cli).toContain(
      `grpcurl -d '{}' -H "router-select-provider: chainstack" sui-testnet-grpc.example.com:443 <service>/<Method>`,
    );
    expect(cli).toContain("grpcurl sui-testnet-grpc.example.com:443 list");
  });

  it("unpinned gRPC snippets carry no pin", () => {
    const all = Object.values(snippetsFor(GRPC))
      .flat()
      .map((b: SnippetBlock) => b.code)
      .join("\n");
    expect(all).not.toContain("router-select-provider");
    expect(all).not.toContain("grpc/metadata");
    expect(script(snippetsFor(GRPC).javascript)).toContain("client.getLatestBlock(request, {}, ");
    expect(grpcDiscoveryCli("http://localhost:3366")).not.toContain("router-select-provider");
  });

  it("HTTP: curl sends the pin as a header", () => {
    expect(snippetsFor(POST, "chainstack").cli[0]?.code ?? "").toContain(
      `-H "router-select-provider: chainstack"`,
    );
  });
});

describe("snippetsFor — headers of the caller's own", () => {
  const HEADERS = { "X-Example": "one two" };
  const all = (req: ResolvedRequest) => Object.values(snippetsFor(req, undefined, HEADERS)) as SnippetBlock[][];

  it("are in every language, for each HTTP request", () => {
    const bodyless: ResolvedRequest = { ...POST, body: null, contentType: null } as ResolvedRequest;
    for (const req of [POST, GET, bodyless]) {
      for (const blocks of all(req)) {
        expect(script(blocks)).toContain("X-Example");
        expect(script(blocks)).toContain("one two");
        expect(script(blocks)).toContain(req.url);
      }
    }
  });

  it("are gRPC call metadata, in lower case", () => {
    for (const blocks of all(GRPC)) {
      expect(script(blocks)).toContain("x-example");
      expect(script(blocks)).not.toContain("X-Example");
    }
  });

  it("go beside the pin", () => {
    const cli = script(snippetsFor(POST, "node-1", HEADERS).cli);
    expect(cli).toContain('-H "X-Example: one two"');
    expect(cli).toContain('-H "router-select-provider: node-1"');
  });

  it("are not written into a WebSocket snippet", () => {
    for (const blocks of all(WS)) expect(script(blocks)).not.toContain("X-Example");
  });
});
