---
title: Module 2 · Data and integration
kicker: Concepts
time: 40 minutes reading, 4 labs
prev: labs/L03
next: labs/L04
---

A flow that only asks questions is a form. This module connects it to your systems: PL/SQL connectors, lookup lists, data sources you search and update, REST APIs, line items and files.

## The security model in one sentence

**A flow only names things, and the server decides what those names mean.** Connectors, lookup lists, data sources, REST endpoints and AI models live in registry tables (`FC_*`) that only developers and admins edit. The browser can never name a procedure, a table, a URL or a secret. This means:

- you can move a flow between environments, and `lookup_customer` resolves to that environment's code;
- a person who edits the flow JSON in their browser gains nothing, because the server ignores ids that aren't registered;
- every answer is checked again on the server before submit, so lookup list choices, validators and updatable fields are always enforced.

| Registry | Table | A flow refers to it from |
|---|---|---|
| Connectors (PL/SQL functions, or REST) | `FC_CONNECTORS` | Lookup, Submit, server validators, Verify, Email, Teams |
| Lookup lists (SQL or PL/SQL) | `FC_LOVS` | Choice questions (`optionsFrom`) |
| Data sources (tables or PL/SQL) | `FC_DATA_SOURCES`, `FC_DATA_SOURCE_FIELDS` | Find record, Change fields, Save changes, Bulk update |
| REST endpoints | `FC_REST_ENDPOINTS` | REST call steps, REST agent tools |
| AI models, tools and skills | `FC_AI_PROVIDERS`, `FC_AI_TOOLS`, `FC_AI_SKILLS` | Understand, Agent (Module 3) |

## Connectors

A connector is a PL/SQL function `f(p_payload clob) return clob`, registered in `FC_CONNECTORS`. The engine sends a JSON payload:

```json
{ "sessionId": "…", "flowId": "branch_appointment", "nodeId": "book",
  "slots": { "email": "jane.doe@example.com", "branch": "121", "visit_date": "2030-03-14" },
  "context": { }, "appUser": "JDOE" }
```

What the connector returns depends on where it is used:

| Used by | Returns | Effect |
|---|---|---|
| **Server validator** on an Ask (gets `slot` and `value` too) | `{"valid": false, "message": "…"}` | Refuses the answer with the message |
| **Lookup** step | `{"found": true, "slots": {…}, "message": "…"}` | Fills fields. `found: false` goes to *not found* when it is connected |
| **Submit** step | `{"ok": true, "slots": {"reference": "…"}}` or `{"ok": false, "message": "…"}` | *success* or *error* port |

A minimal Submit connector:

```sql
create or replace function create_appointment (p_payload clob) return clob is
  l_in   json_object_t := json_object_t.parse(p_payload);
  l_s    json_object_t := l_in.get_object('slots');
  l_ref  varchar2(20);
begin
  insert into appointments (email, branch_id, visit_date, created_by)
  values (l_s.get_string('email'), to_number(l_s.get_string('branch')),
          to_date(l_s.get_string('visit_date'), 'YYYY-MM-DD'), l_in.get_string('appUser'))
  returning 'APT-' || appointment_id into l_ref;
  return json_object('ok' value true, 'slots' value json_object('reference' value l_ref));
end;
/
insert into fc_connectors (connector_id, connector_type, target, description)
values ('create_appointment', 'PLSQL', 'create_appointment', 'Books a branch appointment');
```

> [!WARN] Trust appUser, not context
> `appUser` is set by the server from the APEX session. `context` comes from the page and can be changed by the person, so you can show it and search with it, but never use it to decide what someone may see or change.

In file mode, the **Test** tab has a mock for every connector the flow uses, with presets (Accept/Reject, Found/Not found, Success/Failure) and editable JSON.

## Lookup lists

A Choice question can take its options from a list registered in `FC_LOVS` instead of typing them into the flow:

```sql
insert into fc_lovs (lov_id, lov_type, query, description)
values ('branches', 'SQL',
  'select branch_id, branch_name from branches where country_code = :COUNTRY order by 2',
  'Branches in one country');
```

- The first two columns are the value and the label (at most 500 rows).
- **Parameters** come from earlier answers. In the designer, map `country` → the answer `country`, and it is bound as `:COUNTRY`. Values are always bound, never concatenated. `:APP_USER` is also available.
- Lists are read again on every turn. If an earlier answer changes and the saved choice is no longer offered, the question is asked again with the **stale message**.
- `display: "list"` shows a searchable list, which suits long lists. The default is buttons for up to 8 options.

## Search and update: Find record → Change fields → Save changes

```text
ask_email ─► find_app ─┬─ found ───► change ─┬─ done ──► review (changes) ─► save ─┬─ saved ─► done
                       ├─ notFound ─► …      └─ noChanges ─► unchanged             ├─ conflict ─► review
                       └─ cancelled ─► …                                           └─ forbidden / error
```

- A **data source** says which table or PL/SQL to use, its key, which fields are **searchable** (and with which operators), which are **updatable**, and an optional **row filter** such as `t.owner = :APP_USER`, added to every query. The flow never contains SQL.
- **Find record** builds criteria from answers. One match loads the record. Several matches show cards to pick from, using the card title and subtitle templates. With none, the flow goes to *not found*. The record gets an alias (for example `app`), and its fields read as `{{app.phone}}`.
- **Change fields** shows the record and lets the person change the fields you list. Each field has its own input type and checks, and can be locked with *Editable when* (for example only while `app.status = NEW`).
- **Summary** in *changes* mode shows old → new values.
- **Save changes** writes only the changed, updatable fields. It checks the version column (or the original values) so it never overwrites someone else's change, and goes to *conflict* if it would.

In file mode, the designer has a built-in data source `loan_apps` with three sample rows. The **Data** tab shows them.

## REST call

A REST call step calls an endpoint registered in `FC_REST_ENDPOINTS` (base URL, allowed methods, credential, wallet, timeout). The step adds:

- **Path** and **query parameters** with `{{placeholders}}`, which are URL-encoded for you.
- A **JSON body** template for POST/PUT/PATCH.
- **Put into fields**: `rate` ← `$.rate`, `name` ← `$.source.name`, `first` ← `$.items[0].id`.
- Routing: **2xx** → next, **404** → *On 404* (if connected), anything else → *If the call fails* (if connected; otherwise the conversation ends as failed).

Secrets stay in the registry (APEX web credentials). In Test, each REST step answers with a mock, and the buttons 200 / 404 / 500 / Timeout set it.

## Repeat: line items

A **Repeat** collects a list of items, such as expenses, travellers or order lines. Each item has its own questions:

- `{{n}}` is the item number, and earlier fields of the same item can be used: `How much was {{description}}?`
- After each item the person can **Add another**, **Done**, edit or remove items.
- `min`/`max` limit the count. `{{lines.count}}` gives the count to Conditions and messages.
- Your Submit connector receives the list as a JSON array.

## File answers

An Ask with **Type: File** takes an upload:

- **Accepted types** (`.pdf`, `image/*`) and **Max size (KB)**. The browser's claim isn't trusted alone; a connector that stores files should still scan them.
- The file goes to `FC_FILES`. The answer holds `{id, name, size, mimeType}`, and your connector reads the content by id.

## Other integration steps

| Step | Does |
|---|---|
| **Email** | Builds to/cc/subject/body from templates and sends with APEX_MAIL (or a connector). Can attach file answers. |
| **Post to Teams** | Posts a card to a channel registered in `FC_TEAMS_CHANNELS`. It is one-way: nobody answers it. |
| **Workflow** | Starts an APEX workflow with parameters from the answers. It is never started again on replay. |
| **Verify** | Sends a one-time code to an email or phone and checks it before a search, for public pages. |
| **Bulk update** | Applies one change to every record a search finds, after a confirmation. |

## Check your understanding

```quiz
[
 {"q": "A Submit connector returns {\"ok\": false, \"message\": \"That day is fully booked.\"}. What happens?", "a": ["The conversation fails", "The message is shown and the flow follows the Submit's error port (often back to the summary)", "The answer is retried automatically"], "ok": 1, "why": "ok:false follows the error port; connect it back to the summary so the person can change something."},
 {"q": "Which value can a connector trust to know who is using the chat?", "a": ["context.user", "appUser", "slots.email"], "ok": 1, "why": "appUser comes from the APEX session on the server. Context and slots come from the browser and the person."},
 {"q": "A branch list depends on the country. The person changes the country on the summary. What happens to the branch?", "a": ["It keeps the old branch", "If the old branch isn't offered for the new country, the branch question is asked again with the stale message", "The flow restarts"], "ok": 1, "why": "Lookup lists are read again each turn, and stale choices are asked again."},
 {"q": "Where is a field marked as allowed to be changed by Save changes?", "a": ["In the Change fields step", "In the data source registry (FC_DATA_SOURCE_FIELDS.updatable)", "In the flow's bindings"], "ok": 1, "why": "The registry is the server-side whitelist; the flow can't widen it."},
 {"q": "A REST call answers 404 and On 404 isn't connected. Where does the flow go?", "a": ["To next", "To 'If the call fails', or the conversation ends as failed if that isn't connected either", "It retries"], "ok": 1, "why": "Without On 404, a 404 counts as an error."},
 {"q": "How does a message show the number of items a Repeat called 'lines' collected?", "a": ["{{lines.length}}", "{{lines.count}}", "{{count(lines)}}"], "ok": 1, "why": "list.count works in messages, conditions and Set values."}
]
```

## Labs

- [L4 · Lookup lists, connectors and submit](../labs/L04.md)
- [L5 · Find, change and save a record](../labs/L05.md)
- [L6 · Call a REST API](../labs/L06.md)
- [L7 · Line items and file answers](../labs/L07.md)
