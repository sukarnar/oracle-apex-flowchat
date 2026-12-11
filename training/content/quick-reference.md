---
title: Quick reference
kicker: Keep this open
prev: labs/L12
next: quiz
---

The essentials on one page. Print it (Ctrl+P): navigation and buttons are left out of the print.

## Steps and their ports

| Step | Type | Key properties | Ports |
|---|---|---|---|
| Message | `message` | `text` | next |
| Ask | `ask` | `slot`, `label`, `prompt`, `input`, `validators`, `skipIfFilled`, `pii`, `redact`, `note` | next |
| Condition | `condition` | `branches: [{when, next}]` | each branch, else |
| Menu | `menu` | `prompt`, `options: [{value, label, next, when}]`, `slot` | each option |
| Set values | `set` | `assign: [{slot, value \| from \| template \| clear, onlyIfEmpty}]` | next |
| Summary | `summary` | `text`, `confirmLabel`, `fields`, `mode: "changes"`, `record` | next (confirm) |
| End | `end` | `text` | none |
| Lookup | `lookup` | `connector` | next, onNotFound |
| Submit | `submit` | `connector` | onSuccess, onError |
| Find record | `findRecord` | `source`, `as`, `criteria`, `card`, `prompts`, `maxResults` | found, notFound, tooMany, cancelled |
| Change fields | `changeFields` | `record`, `fields: [{field, label, input, editableWhen}]` | done, noChanges |
| Save changes | `saveChanges` | `record` | saved, conflict, forbidden, error |
| Repeat | `repeat` | `slot`, `fields`, `min`, `max`, `itemTitle` | next |
| REST call | `rest` | `endpoint`, `method`, `path`, `query`, `body`, `map` | next, onNotFound, onError |
| Email | `email` | `to`, `cc`, `subject`, `body`, `attachments` | next, onError |
| Post to Teams | `teams` | `channel`, `title`, `text`, `facts` | next, onError |
| Workflow | `workflow` | `workflow`, `parameters`, `resultSlot` | next, onError |
| Verify | `verify` | `slot`, `channel`, `connector`, `codeLength` | verified, failed |
| Bulk update | `bulkUpdate` | `source`, `criteria`, `set`, `maxRows` | done, none, tooMany, cancelled |
| Understand | `understand` | `provider`, `prompt`, `fields`, `hint`, `slot`, `confirm` | next |
| Agent | `agent` | `provider`, `goal`, `instructions`, `outputs`, `tools`, `skills`, `exits`, `limits` | next, each exit, onError |
| Chat | `chat` | `provider`, `persona`, `instructions`, `intro`, `suggestions`, `data`, `knowledge`, `exits`, `endWords`, `transcriptSlot`, `limits` | next (Done), each exit, onError |

## Input kinds

| `kind` | Accepts | Stored | Options |
|---|---|---|---|
| `text` | anything | text | `minLength`, `maxLength`, `placeholder` |
| `email` | an address | lower case | |
| `number` | `25000`, `25k`, `$1,250`, `1.5m` | number | `min`, `max`, `prefix` |
| `date` | `2026-12-31`, `31/12/2026`, `today`, `tomorrow` | `YYYY-MM-DD` | `minDate`, `maxDate` |
| `choice` | label, value or option number | value | `options`, `optionsFrom`, `optionsParams`, `display`, `staleMessage`, `emptyMessage` |
| `yesno` | yes/no/y/n | `Y` / `N` | |
| `file` | an upload | `{id, name, size, mimeType}` | `accept`, `maxSizeKb` |

All kinds have `required` (default true), `requiredMessage`, `parseMessage`, `minMessage` and `maxMessage`.

**Validators:** `{"type": "regex", "pattern": "^CC-[0-9]{4}$", "message": "…"}` · `{"type": "server", "connector": "check_email"}`

## Conditions

```json
{ "when": { "slot": "quantity", "op": ">", "value": 5 }, "next": "ask_reason" }
{ "when": { "any": [ { "slot": "item", "op": "=", "value": "LAPTOP" }, { "slot": "quantity", "op": ">", "value": 5 } ] }, "next": "…" }
```

Operators: `=` `!=` `>` `>=` `<` `<=` `in` `empty` `notEmpty`. Combine with `all`, `any` and `not`.

## Placeholders

| Placeholder | Value |
|---|---|
| `{{field}}` | An answer as stored (a choice prints its value, e.g. `MONITOR`; the summary shows labels) |
| `{{app_user}}` | The signed-in APEX user (set by the server) |
| `{{context.name}}` | A value the page passed at start |
| `{{rec.field}}` | A field of a loaded record |
| `{{list.count}}` | The number of items in a Repeat |
| `{{n}}` | Inside a Repeat question: the item number |
| `{{understood}}` | In an Understand message: what it filled |

## Connector contract

`function f(p_payload clob) return clob`, registered in `FC_CONNECTORS (connector_id, connector_type, target)`.

| Use | Payload adds | Return |
|---|---|---|
| Server validator | `slot`, `value` | `{"valid": false, "message": "…"}` |
| Lookup | | `{"found": true, "slots": {…}, "message": "…"}` |
| Submit | | `{"ok": true, "slots": {…}}` / `{"ok": false, "message": "…"}` |

Every payload has `sessionId`, `flowId`, `nodeId`, `slots`, `context` and `appUser`. **Trust `appUser`, not `context`.**

## Registries

| Table | Holds |
|---|---|
| `FC_FLOWS`, `FC_FLOW_VERSIONS` | Flows and their DRAFT / PUBLISHED / RETIRED versions |
| `FC_CONNECTORS` | PL/SQL and REST connectors |
| `FC_LOVS` | Lookup lists (`SQL`: value, label; binds `:NAME`, `:APP_USER`) |
| `FC_DATA_SOURCES`, `FC_DATA_SOURCE_FIELDS` | Searchable/updatable tables, row filters |
| `FC_REST_ENDPOINTS` | Base URL, methods, credential, wallet, timeout |
| `FC_AI_PROVIDERS`, `FC_AI_TOOLS`, `FC_AI_SKILLS` | Models, agent tools, skills |
| `FC_SESSIONS`, `FC_EVENTS`, `FC_FILES` | Conversations, their log (PII masked), uploads |

## Useful PL/SQL

```sql
-- run a flow with all answers (tests, imports); never commits
r := fc_client.run(p_flow_id => 'equipment_request', p_answers => '{"employee":"Priya"}', p_app_user => 'JDOE');
-- a conversation's log
select direction, node_id, payload from fc_events where session_id = :sid order by event_id;
-- delete conversations older than 90 days (returns the count; commit yourself)
n := fc_designer.purge_conversations(90);
```

## Designer shortcuts

| Action | How |
|---|---|
| Add a step | Click it in the palette, or drag it onto the canvas |
| Connect | Drag from a step's port onto another step. Drop on empty canvas to add a connected step |
| Delete | Select and press Delete |
| Undo / redo | Ctrl+Z / Ctrl+Shift+Z |
| Save draft (database mode) | Ctrl+S |
| Tidy up | Auto-layout |
| Set the first step | Select it › **Set as start** |

## Conversation commands

**Back** (previous question) · **Edit** on the summary (replays the flow) · **Restart** · **Resume** after a reload · **Skip** on optional questions.
