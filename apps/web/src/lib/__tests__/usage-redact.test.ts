import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { auditLocationSearch } from "@/components/audit/audit-location";
import { REQUEST_PARAM } from "../request-in-url";
import {
  redactPath,
  redactProfileUpdate,
  redactSearch,
  redactUrl,
  redactUsageEvent,
  redactUsageProps,
  USAGE_FIXED_PARAMS,
  USAGE_OPAQUE_PARAMS,
  USAGE_PATH_SEGMENTS,
} from "../usage-redact";
import { VIEW_KEYS } from "../view-in-url";

/* Usage data (MAG-5373): every URL and clicked element an event carries goes
   through these before Mixpanel's SDK queues or sends it. What was typed into
   a look-up, a request ID, a hash, a node name, an address, a cursor and a
   token never reach it: only routes and values from fixed sets do. */

const ORIGIN = "https://dash.example";
/** Things that must never leave the browser, each planted somewhere a URL or an element can carry it. */
const SECRETS = [
  "john-smith-order-42",
  "0x" + "ab".repeat(32),
  "7708800000000000042",
  "ops@client.example",
  "https://eth.node.example/v3/KEY123",
  "invite-token-9f8e7d",
  "eyJjdXJzb3IiOiIxMjMifQ",
  "node-a.provider.example",
];

describe("a path", () => {
  it("keeps the routes' fixed segments and names every other one :id", () => {
    expect(redactPath("/metrics")).toBe("/metrics");
    expect(redactPath("/account/two-factor")).toBe("/account/two-factor");
    expect(redactPath("/invite/invite-token-9f8e7d")).toBe("/invite/:id");
    expect(redactPath("/reset/abc/")).toBe("/reset/:id/");
    expect(redactPath("/")).toBe("/");
    expect(redactPath("/john-smith/metrics")).toBe("/:id/metrics");
  });

  it("knows every fixed segment of the app's routes", () => {
    const app = fileURLToPath(new URL("../../app", import.meta.url));
    const segments = new Set<string>();
    // Each page's folders, less route groups `(app)` and dynamic segments `[token]`.
    const walk = (dir: string, path: string[]) => {
      for (const name of readdirSync(dir)) {
        const full = join(dir, name);
        if (statSync(full).isDirectory()) walk(full, [...path, name]);
        else if (name === "page.tsx") for (const s of path) if (!/^[([]/.test(s)) segments.add(s);
      }
    };
    walk(app, []);
    expect(segments.size).toBeGreaterThan(5);
    expect([...segments].filter((s) => !(USAGE_PATH_SEGMENTS as readonly string[]).includes(s))).toEqual([]);
  });
});

describe("an Ask address", () => {
  it("keeps the /ask route and names the chat :id", () => {
    expect(redactSearch("?chat=6f1c2a7e-5b8d-4c3e-9a10-2b3c4d5e6f70")).toBe("?chat=:id");
  });
});

describe("a query", () => {
  it("keeps a value only when it is from a fixed set, names the rest :id, and drops unknown keys", () => {
    expect(redactSearch("?tab=errors&request=0xabc&window=1d&chain=ETH1&router=r-1&upstream=node-a&foo=bar"))
      .toBe("?tab=errors&request=:id&window=1d&chain=ETH1&router=:id&upstream=:id");
    expect(redactSearch("?tab=john-smith&window=7y&chain=NOT_A_CHAIN&upstreamChain=ETH1")).toBe("?tab=:id&window=:id&chain=:id&upstreamChain=ETH1");
    expect(redactSearch("?window=24h")).toBe("?window=24h");
    expect(redactSearch("group=accounts&actor=ops%40client.example&target=ep_8143&size=100&older=eyJjdXJzb3IiOiIxMjMifQ&page=3"))
      .toBe("?group=accounts&actor=:id&target=:id&size=100&older=:id&page=:id");
    expect(redactSearch("?group=nope&size=77")).toBe("?group=:id&size=:id");
    expect(redactSearch("?0xabc=1&john=smith")).toBe("");
    expect(redactSearch("")).toBe("");
  });

  it("lists every key the dashboard writes into its URLs", () => {
    const listed = new Set([...Object.keys(USAGE_FIXED_PARAMS), ...USAGE_OPAQUE_PARAMS]);
    const written = new Set<string>([...VIEW_KEYS, REQUEST_PARAM, "chain", "router", "tab"]);
    const audit = auditLocationSearch({
      filters: { group: "accounts", actor: "a@b.c", targetId: "ep_1", from: "2026-11-01", to: "2026-11-02" },
      size: 100,
      position: { kind: "older", cursor: "abc", page: 2 },
    });
    for (const k of new URLSearchParams(audit).keys()) written.add(k);
    expect([...written].filter((k) => !listed.has(k))).toEqual([]);
  });
});

describe("a URL", () => {
  it("of the dashboard keeps its route and fixed-set values, absolute or relative, without the fragment", () => {
    expect(redactUrl(`${ORIGIN}/metrics?chain=ETH1&router=r-1&tab=errors&request=john-smith-order-42`, ORIGIN))
      .toBe(`${ORIGIN}/metrics?chain=ETH1&router=:id&tab=errors&request=:id`);
    expect(redactUrl("/metrics?chain=ETH1&tab=upstreams&upstream=node-a.provider.example", ORIGIN)).toBe("/metrics?chain=ETH1&tab=upstreams&upstream=:id");
    expect(redactUrl(`${ORIGIN}/invite/invite-token-9f8e7d#0xabc`, ORIGIN)).toBe(`${ORIGIN}/invite/:id`);
  });

  it("of another site keeps its origin only; another scheme its scheme only", () => {
    expect(redactUrl(`https://etherscan.io/tx/0x${"ab".repeat(32)}`, ORIGIN)).toBe("https://etherscan.io");
    expect(redactUrl("https://grafana.example/?var-search=7708800000000000042", ORIGIN)).toBe("https://grafana.example");
    expect(redactUrl("mailto:ops@client.example", ORIGIN)).toBe("mailto:");
    expect(redactUrl("http://[bad", ORIGIN)).toBe(":id");
  });

  it("leaves Mixpanel's $direct, an empty value and a non-string as they are", () => {
    expect(redactUrl("$direct", ORIGIN)).toBe("$direct");
    expect(redactUrl("", ORIGIN)).toBe("");
    expect(redactUrl(undefined, ORIGIN)).toBeUndefined();
  });
});

/** The shape of a click autocapture records on a look-up's hash link, with every place a value can sit. */
function clickOnHashLink(secret: string): Record<string, unknown> {
  return {
    token: "project-token",
    distinct_id: "6f1e0c2a9b8d7e6f5a4b3c2d1e0f9a8b",
    $current_url: `${ORIGIN}/metrics?tab=errors&request=${encodeURIComponent(secret)}#${encodeURIComponent(secret)}`,
    $referrer: `${ORIGIN}/audit?actor=${encodeURIComponent(secret)}`,
    $initial_referrer: `https://mail.example/inbox/${encodeURIComponent(secret)}`,
    $pathname: `/invite/${encodeURIComponent(secret)}`,
    current_url_path: `/reset/${encodeURIComponent(secret)}`,
    current_url_search: `?request=${encodeURIComponent(secret)}&tab=errors`,
    $el_attr__href: `https://etherscan.io/tx/${encodeURIComponent(secret)}`,
    $el_attr__data_id: secret,
    $el_text: secret,
    replay_start_url: `${ORIGIN}/metrics?request=${encodeURIComponent(secret)}`,
    $elements: [
      {
        $tag_name: "a",
        $classes: ["gw-mono"],
        $nth_child: 1,
        $nth_of_type: 1,
        $id: secret,
        "$attr-href": `https://etherscan.io/tx/${encodeURIComponent(secret)}`,
        "$attr-title": `${secret} - on the chain's explorer`,
        "$attr-aria-label": `Copy ${secret}`,
      },
      { $tag_name: "div", $classes: ["gw-app"], $id: "gw-consent-title", $nth_child: 2, $nth_of_type: 1, "$attr-role": "row" },
    ],
    // mixpanel-browser 2.86.0 (src/autocapture/utils.js) repeats the clicked
    // element as `$target` and lifts its id to `$el_id`.
    $target: {
      $tag_name: "a",
      $classes: ["gw-mono"],
      $nth_child: 1,
      $nth_of_type: 1,
      $id: secret,
      "$attr-href": `/metrics?request=${encodeURIComponent(secret)}`,
      "$attr-title": `${secret} - on the chain's explorer`,
      "$attr-aria-label": `Copy ${secret}`,
    },
    $el_id: secret,
    $el_classes: ["gw-mono"],
    $el_tag_name: "a",
    tenant: "tenant-a",
    staff: false,
  };
}

describe("an event's properties", () => {
  it("never carry a planted value, wherever the URL or the element put it", () => {
    for (const secret of SECRETS) {
      const out = JSON.stringify(redactUsageProps(clickOnHashLink(secret), ORIGIN));
      expect(out, secret).not.toContain(secret);
      expect(out, secret).not.toContain(encodeURIComponent(secret));
    }
  });

  it("keep the route, fixed-set values, Mixpanel's own fields and what describes the element", () => {
    const out = redactUsageProps(clickOnHashLink("0xabc"), ORIGIN);
    expect(out).toMatchObject({
      token: "project-token",
      distinct_id: "6f1e0c2a9b8d7e6f5a4b3c2d1e0f9a8b",
      $current_url: `${ORIGIN}/metrics?tab=errors&request=:id`,
      $referrer: `${ORIGIN}/audit?actor=:id`,
      $initial_referrer: "https://mail.example",
      $pathname: "/invite/:id",
      current_url_path: "/reset/:id",
      current_url_search: "?request=:id&tab=errors",
      $el_attr__href: "https://etherscan.io",
      replay_start_url: `${ORIGIN}/metrics?request=:id`,
      tenant: "tenant-a",
      staff: false,
    });
    expect(out).not.toHaveProperty("$el_text");
    expect(out).not.toHaveProperty("$el_attr__data_id");
    expect(out.$elements).toEqual([
      { $tag_name: "a", $classes: ["gw-mono"], $nth_child: 1, $nth_of_type: 1, "$attr-href": "https://etherscan.io" },
      { $tag_name: "div", $classes: ["gw-app"], $id: "gw-consent-title", $nth_child: 2, $nth_of_type: 1, "$attr-role": "row" },
    ]);
    expect(out.$target).toEqual({ $tag_name: "a", $classes: ["gw-mono"], $nth_child: 1, $nth_of_type: 1, "$attr-href": "/metrics?request=:id" });
    expect(out).not.toHaveProperty("$el_id");
    expect(out).toMatchObject({ $el_classes: ["gw-mono"], $el_tag_name: "a" });
  });

  it("keep a clicked element's id only when it is one of our own static ids", () => {
    const own = redactUsageProps({ $el_id: "gw-consent-title", $target: { $tag_name: "button", $id: "gw-consent-title" } }, ORIGIN);
    expect(own).toEqual({ $el_id: "gw-consent-title", $target: { $tag_name: "button", $id: "gw-consent-title" } });
    expect(redactUsageProps({ $el_id: "row-7708800000000000042", $target: null }, ORIGIN)).toEqual({ $target: null });
  });

  it("are redacted the same way through the send hook's payload", () => {
    const sent = redactUsageEvent({ event: "$mp_click", properties: clickOnHashLink("0xabc") }, ORIGIN);
    expect(sent.event).toBe("$mp_click");
    expect(sent.properties.$current_url).toBe(`${ORIGIN}/metrics?tab=errors&request=:id`);
  });
});

describe("what the SDK reads from the address on its own", () => {
  it("is dropped: campaign tags, ad click ids and a search engine's query, on events and profiles", () => {
    const planted = "utm-secret-campaign-55";
    const props = {
      utm_source: planted, utm_campaign: planted, utm_id: planted, gclid: planted, fbclid: planted, msclkid: planted,
      mp_keyword: planted, $search_engine: "google", tenant: "tenant-a",
    };
    expect(redactUsageProps(props, ORIGIN)).toEqual({ $search_engine: "google", tenant: "tenant-a" });
    const update = redactProfileUpdate({ $set_once: { initial_utm_source: planted, initial_utm_medium: null }, $set: { tenant: "tenant-a" } }, ORIGIN);
    expect(JSON.stringify(update)).not.toContain(planted);
    expect(update.$set_once).toEqual({});
  });
});

describe("a profile update", () => {
  it("sets nothing a URL carried", () => {
    const update = redactProfileUpdate({
      $token: "project-token",
      $distinct_id: "6f1e",
      $set: { tenant: "tenant-a", staff: true, $initial_referrer: `${ORIGIN}/metrics?request=0xabc` },
      $set_once: { $initial_referrer: "https://mail.example/inbox/ops@client.example" },
    }, ORIGIN);
    expect(update).toEqual({
      $token: "project-token",
      $distinct_id: "6f1e",
      $set: { tenant: "tenant-a", staff: true, $initial_referrer: `${ORIGIN}/metrics?request=:id` },
      $set_once: { $initial_referrer: "https://mail.example" },
    });
  });
});

describe("a clicked element's stable name", () => {
  const origin = "https://dash.example";
  it("keeps data-track when it has a name's form, and sends the nearest one as data_track", () => {
    const out = redactUsageProps(
      {
        $event_type: "click",
        "$el_attr__data-track": "upstreams.endpoint_copy",
        "$el_attr__data-secret": "0xabc",
        $elements: [
          { $tag_name: "button", "$attr-data-track": "upstreams.endpoint_copy", "$attr-title": "ops@client.example" },
          { $tag_name: "div", "$attr-data-track": "Not A Name 0xabc" },
        ],
      },
      origin,
    );
    expect(out["$el_attr__data-track"]).toBe("upstreams.endpoint_copy");
    expect(out).not.toHaveProperty("$el_attr__data-secret");
    expect(out.data_track).toBe("upstreams.endpoint_copy");
    expect(out.$elements).toEqual([{ $tag_name: "button", "$attr-data-track": "upstreams.endpoint_copy" }, { $tag_name: "div" }]);
  });

  it("a click on unnamed text takes the name of the named element around it", () => {
    const out = redactUsageProps({ $elements: [{ $tag_name: "span" }, { $tag_name: "tr", "$attr-data-track": "errors.request_row" }] }, origin);
    expect(out.data_track).toBe("errors.request_row");
  });

  it("sends no name when nothing clicked has one, and never one an event set itself", () => {
    expect(redactUsageProps({ $elements: [{ $tag_name: "p" }], data_track: "x.y" }, origin)).not.toHaveProperty("data_track");
  });
});
