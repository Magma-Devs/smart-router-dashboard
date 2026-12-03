import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { messagesOf, readList, SHIPPED } from "../../scripts/router-messages.mjs";
import { CV_NO_QUORUM } from "../services/error-requests.js";
import { ROUTER_MSG } from "../services/router-messages.js";

/* Every router log message the request views match must be one a release the
   fleet runs writes, at a level a router at `info` ships. The releases are the
   files in apps/api/router-messages/, from the fleet's router floor (v1.7.6)
   up: one `<level>\t<message>` a line, written by
   apps/api/scripts/router-messages.mjs from the smart-router repo at each tag. */
const DIR = new URL("../../router-messages/", import.meta.url);
const lists = readdirSync(DIR)
  .filter((f) => f.endsWith(".tsv"))
  .sort()
  .map((f) => ({ tag: f.slice(0, -4), written: readList(fileURLToPath(new URL(f, DIR))) }));
const releases = lists.map(({ tag, written }) => ({
  tag,
  messages: written.filter(([level]) => SHIPPED.has(level)).map(([, message]) => message),
}));

/** The releases that write `text` as a whole message, shipped. */
const writtenBy = (text: string) => releases.filter(({ messages }) => messages.includes(text)).map(({ tag }) => tag);

describe("the router messages the request views match", () => {
  it("are checked against at least one release", () => {
    expect(releases.length).toBeGreaterThan(0);
    for (const { tag, messages } of releases) {
      expect(tag).toMatch(/^v\d+\.\d+\.\d+/);
      expect(messages.length, tag).toBeGreaterThan(100);
    }
  });

  it("are each written by a release the fleet runs", () => {
    const unwritten = Object.entries(ROUTER_MSG).filter(([, text]) => writtenBy(text).length === 0);
    expect(unwritten, `no release in apps/api/router-messages/ writes these: ${JSON.stringify(unwritten)}`).toEqual([]);
  });

  it("are all in ROUTER_MSG: the views match by no message of their own", () => {
    expect(new Set<string>(Object.values(ROUTER_MSG)).has(CV_NO_QUORUM)).toBe(true);
  });
});

/**
 * Router lines the request views do not match by their text, wherever a
 * source file of the api or the shared package spells them, a regex spliced
 * into LogQL included. The test above sees only what ROUTER_MSG holds.
 *
 * UNWRITTEN: no release the fleet runs writes them - "relay finished",
 * "write outcome unknown", and "failed getting / processing responses from
 * RPC endpoints" (the second only the text of an error the router does not
 * log). A request's end is its relay_end.
 *
 * NOT_READ: lines the fleet's releases write that the views read each request
 * from its relay_end instead of: the arrival, the choice of upstreams, the
 * per-try lines and the relay policy's decisions. The router may move them
 * below its log level (the two first are most of its log bytes), so a view
 * that reads one again would go blank on it.
 */
const UNWRITTEN = ["relay finished", "write outcome unknown", "responses from RPC endpoints"];
const NOT_READ = [
  "Consumer received a new",
  "Choosing providers",
  "chosenProviders",
  "validAddresses",
  "[StateMachine] policy.Decide",
  "Relay received a node error",
  "received node error reply from provider",
  "direct RPC relay failed in goroutine",
  "could not send relay to provider",
  "skipping endpoint due to consistency check",
  "serving from stale fallback",
  "consistency fallback accepted stale endpoint batch",
  "failed relay, insufficient results",
  "Circuit breaker: all providers exhausted",
  "failed sending init relay",
];

/** Every non-test TypeScript source of the api and the shared package. */
function sources(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry);
    if (statSync(p).isDirectory()) {
      if (entry !== "node_modules" && entry !== "__tests__") sources(p, out);
    } else if (entry.endsWith(".ts") && !entry.endsWith(".d.ts")) out.push(p);
  }
  return out;
}

describe("router lines the request views do not match", () => {
  const root = fileURLToPath(new URL("../../../../", import.meta.url));
  const files = [...sources(fileURLToPath(new URL("../", import.meta.url))), ...sources(join(root, "packages/shared/src"))];
  const spelled = (lines: string[]) => files.flatMap((f) => {
    const text = readFileSync(f, "utf8");
    return lines.filter((m) => text.includes(m)).map((m) => `${relative(root, f)}: ${m}`);
  });

  it("that no release the fleet runs writes: spelled nowhere in the api or the shared package", () => {
    expect(files.length).toBeGreaterThan(50);
    expect(spelled(UNWRITTEN)).toEqual([]);
  });

  it("that the views read from relay_end instead: spelled nowhere either", () => {
    expect(spelled(NOT_READ)).toEqual([]);
  });

  // At any level: a release that logs one of them at debug still writes it,
  // and a view that read it would go blank on that release.
  it("each a line a release the fleet runs writes, at any level, or a field of one", () => {
    const fields = new Set(["chosenProviders", "validAddresses"]);
    const unknown = NOT_READ.filter((m) => !fields.has(m) && !lists.some(({ written }) => written.some(([, x]) => x.includes(m))));
    expect(unknown).toEqual([]);
  });
});

describe("the messages a release writes", () => {
  const go = (text: string) => [{ path: "protocol/x/x.go", text }];

  it("are the first argument of the router's line writers, at the writer's level", () => {
    expect(messagesOf(go(`
package x
func f() {
	utils.FormatInfo("Choosing providers", utils.LogAttr("a", 1))
	utils.FormatDebug(` + "`a raw message`" + `)
	logger.Info().Msg("cross-validation record")
	LogSomething("a helper's line")
}
`))).toEqual([
      ["info", "Choosing providers"], ["any", "a helper's line"], ["debug", "a raw message"], ["info", "cross-validation record"],
    ]);
  });

  it("built from parts: literal parts and string constants kept, a Sprintf verb or a computed part as {*}", () => {
    expect(messagesOf(go(`
package x
const (
	preValidation = "all endpoints failed consistency pre-validation"
	other         = "x"
)
func f() {
	utils.FormatWarning(preValidation, nil)
	utils.FormatInfo("Created " + name)
	utils.FormatError(fmt.Sprintf("built %d of %s", n, s), nil)
	utils.FormatError(err.Error(), nil)
}
`))).toEqual([
      ["info", "Created {*}"], ["warn", "all endpoints failed consistency pre-validation"], ["error", "built {*} of {*}"],
    ]);
  });

  it("leave out FormatErrorSilent, which writes no line, and any call in a comment or a test file", () => {
    expect(messagesOf([
      ...go(`
package x
func f() error {
	// utils.FormatInfo("only in a comment")
	/* utils.FormatInfo("in a block comment") */
	return utils.FormatErrorSilent("failed processing responses from RPC endpoints", err)
}
`),
      { path: "protocol/x/x_test.go", text: `utils.FormatInfo("only in a test")` },
    ])).toEqual([]);
  });

  it("follow a writer through a variable, a function that passes its message on, and a closure", () => {
    expect(messagesOf(go(`
package x
func LogCodedError(description string, err error) error {
	return utils.FormatError(description, err)
}
func logReceived(message string) func() {
	return func() {
		utils.FormatInfo(message, utils.LogAttr("path", "/"))
	}
}
func g() {
	logDecision := utils.FormatDebug
	if verbose {
		logDecision = utils.FormatInfo
	}
	logDecision("[StateMachine] policy.Decide", utils.LogAttr("action", "retry"))
	logReceived("Consumer received a new REST POST request")
	common.LogCodedError("could not send relay to provider", err)
	report := utils.FormatDebug
	report("a progress line")
	endpointID := report.ProviderAddress
	endpointID("not a message")
}
`))).toEqual([
      ["info", "Consumer received a new REST POST request"],
      ["debug", "[StateMachine] policy.Decide"], ["info", "[StateMachine] policy.Decide"],
      ["debug", "a progress line"],
      ["error", "could not send relay to provider"],
    ]);
  });
});
