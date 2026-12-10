---
title: Module 1 · Foundations
kicker: Concepts
time: 30 minutes reading, 3 labs
prev: setup
next: labs/L01
---

This module explains what a flow is, how the engine runs it one turn at a time, and how to build one in the designer. By the end you can build and test a complete form-like conversation.

## The idea in one picture

A flow is a small graph of **steps**. Each step does one thing: says something, asks one question, branches, calls your code or finishes. The engine walks the graph, stops at every question and waits for an answer.

```text
 [Message] welcome ──► [Ask] name ──► [Ask] item ──► [Summary] review ──► [End] done
                         │ checks            │ checks       │ Edit any answer
                         ▼                   ▼              ▼
                    "Please enter…"    "Pick one of…"   jumps back, then returns
```

Every answer goes into a **field** (the flow calls it a *slot*), for example `employee` or `quantity`. Fields are what a Summary shows, what a Condition tests, what `{{placeholders}}` print and what your Submit connector receives.

## Where FlowChat runs

| Part | What it does |
|---|---|
| **Designer** (`designer/`) | Draw, check and test flows. Runs on its own (file mode) or as an APEX region plug-in against the database. |
| **Engine** | Runs flows. The same rules exist twice: in JavaScript (`widget/flowchat-engine.js`, used by the designer's Test tab and demos) and in PL/SQL (`FC_ENGINE`, used by APEX, Teams and batch calls). |
| **Chat widget** (`<flow-chat>`) | The conversation UI: messages, buttons, date pickers, summary cards. In APEX it is the *FlowChat* region plug-in. |
| **Registries** (`FC_*` tables) | What flows may call: connectors (PL/SQL), lookup lists (SQL), data sources, REST endpoints, AI models and tools. Flows only store ids, never URLs or secrets. |

## One turn at a time

The widget and the engine talk in **turns**. The widget sends what the person did, and the engine answers with messages and what it is waiting for:

```json
{ "status": "in_progress",
  "messages": [ { "type": "text", "text": "How many?" } ],
  "await": { "type": "ask", "nodeId": "ask_qty", "slot": "quantity",
             "input": { "kind": "number", "min": 1, "max": 10 } } }
```

Besides plain answers, the person can send **commands**:

- **Back** returns to the previous question.
- **Edit** (on a Summary) jumps to one question. After the new answer, the engine *replays* the flow from the start, skips everything already answered and asks only what is new, for example a question that a Condition now reaches.
- **Restart** clears everything. **Resume** (after a page reload) repeats the current question.

Because the engine works out the path again on every edit, you never write "go back to the summary" logic yourself.

## The designer

| Area | Use it to |
|---|---|
| **Add a step** palette (left) | Click a step type to add it, or drag it onto the canvas. |
| **Canvas** (middle) | Drag steps around. Drag from the small **port** under a step onto another step to connect them. Drop a connection on empty canvas to add a connected step. Select a step or connection and press Delete to remove it. |
| **Properties** tab | Edit the selected step: its question, field, input type, checks and *Connections*. With nothing selected, it shows the flow's settings (id, name, bindings). |
| **Checklist** tab | Problems the designer found: unconnected steps, unknown fields in `{{placeholders}}`, missing options. The number on the tab is the count of errors. |
| **Test** tab | Run the current draft in a real chat, with test doubles (*Mocks*) for everything outside the flow. |
| **Data** tab | Data sources and lookup lists the flow uses, with their test rows. |
| **JSON** tab | The flow definition the engine runs. You can edit it and click Apply. |
| **Activity** tab | Statistics of real conversations (database mode, Module 4). |

Useful toolbar buttons are **Undo/Redo** (Ctrl+Z, Ctrl+Shift+Z), **Auto-layout**, **Open…**, **Export JSON** and **Samples**.

## The core steps

| Step | Does | Ports |
|---|---|---|
| **Message** | Says something. | next |
| **Ask** | Asks one question into one field and checks the answer. | next |
| **Condition** | Branches on fields: the first branch whose rule is true wins, otherwise *else*. | one per branch, else |
| **Menu** | Offers buttons, and each option leads to its own step. Can also save the choice into a field. | one per option |
| **Set values** | Fills fields without asking: defaults, page context, text built from answers. | next |
| **Summary** | Shows every answer with an Edit button, then waits for the confirm button. | confirm |
| **End** | Finishes the conversation as *completed*. | none |

Module 2 adds Lookup, Submit, Find record, Change fields, Save changes, Repeat, REST call, Email, Post to Teams and Workflow. Module 3 adds Understand and Agent.

## Ask: input types

| Kind | The person can type | Stored as | Options |
|---|---|---|---|
| `text` | anything | text | `minLength`, `maxLength`, `placeholder` |
| `email` | an email address | lower-case text | |
| `number` | `25000`, `25,000`, `$25k`, `1.5m` | number | `min`, `max`, `prefix` (shown as `$25,000`) |
| `date` | `2026-12-31`, `31/12/2026`, `today`, `tomorrow` | `YYYY-MM-DD` | `minDate`, `maxDate` (a date or `today`) |
| `choice` | the label, the value or the option number | the option **value** | `options` or `optionsFrom` (a lookup list), `display: "buttons"` or `"list"` |
| `yesno` | yes / no / y / n | `Y` or `N` | |
| `file` | an upload | `{name, size, mimeType}` + stored content | `accept`, `maxSizeKb` (Module 2) |

Every kind has `required` (default true; switch it off for optional questions, which then get a Skip) and messages you can override: `requiredMessage`, `parseMessage`, `minMessage`, `maxMessage`.

## Checks, in order

When an answer arrives the engine checks it in this order, and the first problem stops it:

1. **Parse** the answer for the kind (`"abc"` isn't a number).
2. **Required**: is an answer needed?
3. **Kind rules**: min/max, min/max length, min/max date, one of the options.
4. **Validators**, in the order listed:
   - `regex`: a pattern the whole answer must match, with your message.
   - `server`: a connector (PL/SQL) that answers `{"valid": false, "message": "…"}` to refuse (Module 2).

The person sees the message and stays on the question. When the conversation is submitted, the engine checks **every answer again**, so a value can't get past a check by being edited later.

## Placeholders

Any text, including messages, questions and the End text, can include `{{field}}`. Useful built-ins:

- `{{app_user}}`: the signed-in APEX user, filled in by the server.
- `{{context.x}}`: a value the page passed in when the chat started (for example the current record id).
- `{{lines}}` / `{{lines.count}}`: for a Repeat field, its item list or count.
- `{{rec.field}}`: a field of a loaded record (Module 2).

The Checklist warns about placeholders for fields the flow never fills.

## Conditions

A branch rule has a field, an operator and a value:

| Operator | Meaning |
|---|---|
| `=`, `!=` | equals, doesn't equal (choices compare the **value**, e.g. `MONITOR`; yes/no compares `Y`/`N`) |
| `>`, `>=`, `<`, `<=` | numbers and dates |
| `in` | one of several values |
| `empty`, `notEmpty` | no answer or skipped / answered |

Branches are tried top to bottom, and *else* catches everything else. Tip: give each branch's target step a clear id (`ask_reason`), because ids show up in logs and statistics.

## Binding answers to an APEX page

A flow's **bindings** copy fields into page items as they are answered, so the chat and a normal form can sit side by side:

```json
"bindings": { "employee": { "apex": "P10_EMPLOYEE" }, "quantity": { "apex": "P10_QUANTITY" } }
```

Set them in **Properties** with nothing selected. Module 4 covers this in APEX.

## Check your understanding

```quiz
[
 {"q": "A person answers \"25k\" to a Number question. What is stored?", "a": ["The text \"25k\"", "25000", "Nothing, it is refused"], "ok": 1, "why": "Number questions accept 25000, 25,000, $25k and 1.5m and store a number."},
 {"q": "A Choice question has the option value MONITOR with the label Monitor. The person taps Monitor. Which value should a Condition compare with?", "a": ["Monitor", "MONITOR", "1"], "ok": 1, "why": "Choices store the option value; the label is only what people see."},
 {"q": "On the Summary, the person edits Quantity from 2 to 8, and a Condition now leads to a Reason question. What happens?", "a": ["The Summary shows 8 and nothing else changes", "The engine replays the flow, asks only the new Reason question and returns to the Summary", "The whole conversation starts again"], "ok": 1, "why": "After an edit the engine replays from the start, skipping answered questions."},
 {"q": "In which order are an answer's checks run?", "a": ["Validators, then required, then min/max", "Parse, required, kind rules (min/max…), then validators", "Only the validators you add"], "ok": 1, "why": "The first problem stops the checks and is shown to the person."},
 {"q": "Where does the designer show unconnected steps and unknown placeholders?", "a": ["The Checklist tab", "The JSON tab", "Only when you publish"], "ok": 0, "why": "The number on the Checklist tab is the count of errors."},
 {"q": "What does a flow store about a connector?", "a": ["Its PL/SQL code", "Its URL and credentials", "Only its id; the registry holds the rest"], "ok": 2, "why": "Flows contain ids only, so they can move between environments safely."}
]
```

## Labs

- [L1 · Your first flow](../labs/L01.md): Message, Ask, Summary, End and placeholders.
- [L2 · Input types and checks](../labs/L02.md): email, choice, number, date, regex, optional questions.
- [L3 · Branches, menus and corrections](../labs/L03.md): Menu, Condition, Back and Edit.
