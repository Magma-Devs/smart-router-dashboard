# Analytics: every event

What the dashboard sends to Mixpanel, when, and with what. How usage data is
switched on, the consent banner, replay and redaction are in
[`USAGE-DATA.md`](USAGE-DATA.md); this page is the event reference.

**Never sent:** an email address of a customer's user, a name, or anything a
person typed. The Ask question and answer stay in the dashboard's own
database (`ask_runs`, kept `ASK_DATA_RETENTION_DAYS`, at most 90 days);
Mixpanel gets the conversation id, the question's length and its topic.

The catalog is `USAGE_EVENTS` in `packages/shared/src/constants/usage-events.ts`.
A field it doesn't list, or a value not in its field's form, is dropped in the
browser before anything is sent (`cleanUsageProps`). Every event below has a
test in `packages/shared/src/__tests__/usage-events.test.ts`, and the code that
fills it one in `apps/web/src/lib/__tests__/`.

## On every event

Set as Mixpanel super properties right after the SDK starts, before the first
event can be sent (`superPropsOf` in `apps/web/src/lib/usage.ts`):

| Property | Value |
|---|---|
| `distinct_id` | the viewer's usage id: the first 32 hex characters of sha256(`<tenant>:<user id>`) |
| `tenant` | `USAGE_TENANT`, else `TENANT_ID`, else `unnamed` |
| `tenant_type` | `customer`, `internal_test` or `demo` - `USAGE_TENANT_TYPE`, set per deployment, default `customer` |
| `staff` | `true` when the signed-in user's address is at `USAGE_STAFF_DOMAINS` (`magmadevs.com`) |
| `role` | `read_only` / `requester` / `approver` / `admin` |
| `deployment_mode` | `managed` / `onprem` |
| `dashboard_version` | the build's `APP_VERSION` |

The profile carries `tenant`, `tenant_type`, `staff` and `role` too.

**Customers vs our own people.** A real customer user is
`tenant_type = customer` and `staff = false`. `staff` alone can't tell them
apart: it is decided only by the email domain, so a test account on a
non-Magma address in a test deployment reads `staff = false`. That is what
`tenant_type` is for: an internal test deployment sets
`USAGE_TENANT_TYPE=internal_test`, and every event from it says so, whoever
signs in. An invalid value turns usage data off for the deployment, with a
line in the api log, rather than labelling it wrongly.

## Named elements (`data-track`)

Every button, link and clickable element carries a stable name,
`data-track="<area>.<name>"` (e.g. `upstreams.endpoint_copy`,
`errors.request_row`, `nav.team_link`). Autocapture sends it
(`capture_extra_attrs`), so a click, dead click or rage click says which
element it was, with no replay needed.

- `$el_attr__data-track`: the clicked element's own name.
- `data_track`: the clicked element's name, else the nearest named element
  around it (a click on the text inside a row takes the row's name).
- A name is lower case, `area.name`, at most 64 characters (`isTrackName`).
  Anything else is dropped, so no typed value can travel in it.
- `apps/web/src/lib/__tests__/data-track.test.ts` fails when a `<button>`,
  `<a>`, `<Link>` or element with `onClick` has no name.

Replay stays masked: names are attributes, never text.

## The visit

One `visit_end` per visit. A visit is a person's time on the dashboard in one
browser, across its tabs and reloads, until the last tab closes or 30 minutes
pass with no activity. `apps/web/src/lib/usage-visit.ts` holds the rules.

| `ended_by` | When |
|---|---|
| `closed` | the last open tab closed or reloaded (a reload of the only tab starts a new visit), or the person signed out |
| `idle` | 30 minutes with no pointer, key, wheel or touch while a tab is open |
| `late` | neither was seen (the browser was killed, the laptop slept): sent when the next visit starts, at the time of the visit's last activity |

## Events

Autocapture adds its own: page views (`$mp_web_page_view`), clicks
(`$mp_click`), dead clicks, rage clicks, scroll and leaving a page. The
dashboard sends no page view or rage click of its own.

### `visit_end`
A visit ended (above).

| Field | |
|---|---|
| `visit_id` | random id of the visit |
| `seconds` | first to last activity |
| `exit_page` / `exit_tab` | the page and tab last opened: where the person left from |
| `views` | pages and tabs opened |
| `ended_by` | `closed` / `idle` / `late` |

```json
{ "event": "visit_end", "visit_id": "0b6a…", "seconds": 742, "exit_page": "metrics", "exit_tab": "errors", "views": 9, "ended_by": "closed" }
```

### `ask_question`
A question was accepted by the api.

| Field | |
|---|---|
| `conversation_id` | the chat's id; the question itself is in `ask_runs` under it |
| `question_length` | characters |
| `topic` | `chain` / `provider` / `error` / `usage` / `config` / `other`, decided in the browser from the question's words (`askTopicOf`) |
| `from_page` | the page the person was on before Ask; absent when Ask was the first page |
| `selected_chain` | the chain picked there, or the chat's own chain |
| `selected_window` | the time window picked there |
| `new_chat` | first question of a chat |
| `view`, `page`, `chain` | always `full`, always `ask`, a chain was picked yes/no |

```json
{ "event": "ask_question", "conversation_id": "3f0c2a9e-…", "question_length": 41, "topic": "error", "from_page": "metrics", "selected_chain": "ETH1", "selected_window": "1d", "new_chat": true, "view": "full", "page": "ask", "chain": false }
```

### `ask_answer`
A question this tab sent ended.

| Field | |
|---|---|
| `conversation_id` | the chat |
| `result` | `succeeded` / `failed` / `cancelled` / `interrupted` |
| `error` | the run's `ASK_…` code, or `other` |
| `seconds` | from sending to the end |
| `sections`, `evidence` | counts |

```json
{ "event": "ask_answer", "conversation_id": "3f0c2a9e-…", "result": "succeeded", "seconds": 18.4, "sections": 0, "evidence": 3 }
```

### `ask_feedback`
Thumbs up or down under an answer. The thumbs are shown only while usage data
is recorded (the deployment has it on and the person accepted it), since this
event is the only place a rating goes. A second click on the same thumb sends
nothing; switching sends the new rating.

```json
{ "event": "ask_feedback", "conversation_id": "3f0c2a9e-…", "rating": "up" }
```

### `ask_follow_up`
Another question after an answer, in the same chat, on the same visit to Ask.
`seconds`: from that answer to the new question.

```json
{ "event": "ask_follow_up", "conversation_id": "3f0c2a9e-…", "seconds": 34.2 }
```

### `ask_copy`
The answer's Copy button worked.

```json
{ "event": "ask_copy", "conversation_id": "3f0c2a9e-…" }
```

### `ask_leave`
The person left Ask after asking at least one question: for another page, or
by closing it. Nothing is sent for a visit to Ask with no question.

| Field | |
|---|---|
| `conversation_id` | the chat last asked in |
| `seconds` | time on Ask |
| `answers` | answers received while there |
| `rated` | an answer was rated |
| `to_page` | where they went, or `closed` |

```json
{ "event": "ask_leave", "conversation_id": "3f0c2a9e-…", "seconds": 210, "answers": 2, "rated": true, "to_page": "metrics" }
```

### The others

| Event | Fields | Sent when |
|---|---|---|
| `view_ready` | `page`, `tab`, `seconds`, `reads`, `failed` | a page or tab has all its data |
| `view_problem` | `view`, `problem` (did-not-load / slow), `seconds` | a read fails or takes over 10 s |
| `help_open` | `page`, `tab` | a "More about this" note held open past 0.8 s |
| `idle_paused` | `page`, `tab` | polling paused after an hour with nobody at the page |
| `tab_change` | `from`, `to` | the Metrics tab changes |
| `chain_pick` | `chain`, `from` (list / router-row / cleared) | a chain is picked |
| `router_pick` | `from` | a router is picked under its chain |
| `time_range_change` | `from`, `to` | the time range is changed |
| `row_open` | `list`, `result` | a request row is opened |
| `panel_open` | `panel` | a panel is opened |
| `filter_use` | `list`, `filter` | a list filter is changed |
| `load_older` | `list` | "Load older" is clicked |

Example: `{ "event": "tab_change", "from": "metrics", "to": "errors" }`.

## Events only older builds send

Builds older than 0.71.0 send custom `visit_start`, `visit_end` (with other
fields), `page_view`, `rage_click`, `link_out`, `search` and `ask_open`
events. The catalog refuses those names: autocapture covers page views, rage
clicks and links out. Filter them out by `dashboard_version`.

## Answering the usual questions

| Question | Where |
|---|---|
| Which customers used the dashboard this week, and how many real users each | `visit_end`, `tenant_type = customer`, `staff = false`, unique `distinct_id` by `tenant` |
| What a customer asked, and whether it helped | `ask_question` by `tenant`: `topic`, `from_page`; `ask_feedback.rating` and `ask_follow_up` by `conversation_id`; the words in `ask_runs` under the same id |
| Which element customers rage or dead click most | rage / dead clicks, `tenant_type = customer`, broken down by `data_track` |
| How long a visit is, and which page people leave from | `visit_end.seconds`, broken down by `exit_page` / `exit_tab` |

## On-prem

Usage data is off on-prem by default (`USAGE_ANALYTICS` defaults to `off`
there). It needs all of: accounts on (`AUTH_MODE=enabled`), the switch on, a
`MIXPANEL_TOKEN`, a signed-in person's Accept on the banner, and a browser
that can reach `api-eu.mixpanel.com`. An air-gapped install can't, and sends
nothing; the dashboard works the same.
