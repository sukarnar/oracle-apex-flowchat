---
title: Module 4 · Operations
kicker: Concepts
time: 40 minutes reading, 3 labs
prev: labs/L09
next: labs/L10
---

This module covers what happens after the flow works on your machine: putting it on an APEX page, publishing versions, moving it to test and production, protecting personal data, watching how real conversations go, and supporting people when something fails.

## From designer to APEX page

1. **Install** FlowChat in the application's parsing schema (`db/install.sql`) and import the two plug-ins from `apex/`: **FlowChat Chat** (the conversation) and **FlowChat Designer** (the designer as a region).
2. **Design** in the designer region on a developer-only page. Open, Save draft and Publish work against `FC_FLOWS` / `FC_FLOW_VERSIONS`.
3. **Add a FlowChat Chat region** to the user's page and set **Flow** to the flow id. Next to it, a normal form whose items match the flow's **bindings** (`P20_EMAIL`, …) fills in as the person answers. Give date items the format mask `YYYY-MM-DD`.
4. Choose **When Finished**:
   - *Nothing*: a Submit step already saved everything.
   - *Submit Page*: the page's own processes save the items, with the request `FC_COMPLETE`.
   - *Reload Page*.

| Chat region attribute | Use |
|---|---|
| Flow / Version | Which flow; an empty version means the latest published one |
| Context | Page values passed at start: `customer_id:P20_CUSTOMER_ID` → `{{context.customer_id}}` |
| Keep Conversation | Survive a page reload: browser tab or browser |
| Display | Inline, or Floating (a button in the corner, with an optional teaser) |

The region has its own AJAX callback. It starts only the flow set on the region and continues only that flow's conversations, whatever the browser sends.

## Drafts, publishing and versions

```text
 Save draft ──► DRAFT v4 (nobody uses it) ──► Publish ──► PUBLISHED v4  (v3 becomes RETIRED)
                                                           new conversations use v4
                                                           running ones stay on v3 until they end
```

- **Publish** needs a Checklist with no errors, and the server checks the structure again.
- A conversation always finishes on the version it started with, so publishing mid-day is safe.
- **Pin** a version on a region (*Version* = 3) to make sure the page runs that version. Publishing a newer version retires it, and the chat region then runs the active version instead, so a page never breaks on a retired pin.
- **Concurrent edits:** saving sends the version you started from. If a colleague saved in the meantime, you're asked before anything is overwritten.

## Moving flows between environments: packages

**Package…** in the designer exports one or more flows plus everything they use into one `.fcpkg.json` file:

- lookup lists, agent tools and skills, data sources;
- connectors, REST APIs and AI models, if you are an Admin tab user. Otherwise the package only names them, and the target must already have them.

Packages carry **no secrets**. Header values stay behind, and web credentials are referred to by static id. The package lists what the target must set up by hand: credentials, wallets, network ACLs, PL/SQL functions and tables.

Importing shows each item as *new*, *changed* (with which settings), *same*, or *can't be imported here*. The import is **all or nothing**, and flows arrive as **drafts**, so production keeps running the old version until someone opens the draft, checks it and publishes.

For environments without the designer, **SQL** downloads a publish script for one flow, and `tools/build-seed.js` does the same from the command line.

## Personal data

| Setting | Effect |
|---|---|
| Ask › **In logs: Redact it** (`"pii": true`) or **last 4** (`"pii": "last4"`) | The value is replaced by `[redacted]` or `••••1234` in every `FC_EVENTS` row: the answer, the summary and messages that repeat it |
| Flow › **PII answers** (`piiSlots`) | The same, for values that a lookup, Set values or page context fills (no Ask step to mark) |
| Ask › **On screen: hidden** (`redact`) | Masked while typing and in the chat, for PINs and account numbers. Always masked in logs |
| Agent / Understand | PII reaches the model as placeholders, and Understand never fills hidden answers |
| **Retention** (Admin tab) | Deletes conversations (and their events and files) older than N days, now or nightly |

The session state (`FC_SESSIONS.STATE`) and connector payloads still hold real values, because the conversation needs them. Retention is what removes them.

## Watching real conversations: Activity

The designer's **Activity** tab shows how conversations of the open flow went over the last 7 to 365 days:

- **Tiles:** conversations, completion rate (of those that are over), median time to complete, how many stopped (idle for 30 minutes counts as stopped), failed.
- **Where people stop:** the steps that unfinished or failed conversations ended at. This is your drop-off list.
- **Slowest questions:** the median time to answer, and questions answered more than once (corrections and retries).
- **Agents:** model calls, time, tool calls and tokens per AI step.
- **Show on canvas** puts *reached* and *stopped* counts on each step.
- **Browse conversations…** (Admin tab users only) lists single conversations and shows the transcript, with PII already masked.

> [!TIP] Reading the numbers
> A question that is both slow and a common stop is usually unclear, or asks for something people don't have to hand. Explain why you ask, accept rough answers, or move it later. A step where conversations **fail** usually means a connector raised an error: read the transcript, then fix the connector or give the error port a friendly message.

## Debugging

- **Debug logging** (flow settings) writes every step, branch, skip, connector call (payload, response and time) and search to `FC_EVENTS` with `direction = 'DBG'`, with PII masked. In the Test tab the same events appear under the chat.
- Find a conversation's events:

```sql
select event_id, direction, node_id, json_value(payload, '$.event') event, created_at
  from fc_events where session_id = :sid order by event_id;
```

- A failed turn is rolled back, but its error is still logged.
- Turn debug off again in production. It is verbose.

## Running flows without a browser

- **Batch:** `fc_client.run(p_flow_id, p_answers, p_app_user)` runs a whole flow with every answer given up front, which is useful for imports and regression tests. It never commits.
- **Turn by turn:** `fc_engine.start_session` / `fc_engine.input` drive a conversation from PL/SQL (chat channels, Oracle Forms, tests).
- **Teams:** an outgoing webhook or Power Automate can carry the same flows into Microsoft Teams (see the README).

## Check your understanding

```quiz
[
 {"q": "You publish v4 while 30 people are in the middle of v3. What happens to them?", "a": ["They are moved to v4", "They finish on v3; new conversations start on v4", "Their conversations fail"], "ok": 1, "why": "A conversation always stays on the version it started with."},
 {"q": "What does importing a package do to a flow that is live in production?", "a": ["Replaces the live version at once", "Saves the imported flow as a draft; the live version keeps running until you publish", "Nothing; flows can't be imported"], "ok": 1, "why": "Imports are all or nothing and flows arrive as drafts."},
 {"q": "Which items does a package never contain?", "a": ["Lookup list SQL", "Secrets: header values and credentials", "Agent skills"], "ok": 1, "why": "Credentials are referred to by static id; the package lists what to set up on the target."},
 {"q": "A lookup fills customer_name. How do you keep it out of the logs?", "a": ["Mark the lookup step as PII", "Add customer_name to the flow's PII answers (piiSlots)", "You can't"], "ok": 1, "why": "piiSlots covers values no Ask step fills."},
 {"q": "Activity shows 'Annual income' is the slowest question and the most common place people stop. A good first fix?", "a": ["Delete the question", "Explain why it's asked (a Note), accept rough answers like 85k, and mask it in logs", "Make it optional for everyone"], "ok": 1, "why": "Slow and abandoned usually means unclear or sensitive."},
 {"q": "Who can read single conversation transcripts in the designer?", "a": ["Every designer user", "Only Admin tab users", "Nobody"], "ok": 1, "why": "Statistics show no names or answers; transcripts do, so they are admin-only."}
]
```

## Labs

- [L10 · Ready for production: bind, protect, publish, package](../labs/L10.md)
- [L11 · Read Activity and fix the drop-off](../labs/L11.md)
- [L12 · Capstone: business trip pre-approval](../labs/L12.md)
