---
title: Module 3 · AI steps
kicker: Concepts
time: 40 minutes reading, 3 labs
prev: labs/L07
next: labs/L08
---

FlowChat has three AI steps. **Understand** reads one free-text answer and fills questions that already exist. **Agent** works toward a goal: it asks its own questions, uses tools and skills, and fills fields or hands off. **Chat** is an open conversation: it answers questions from data sources and documents until the person is done or wants to do something, then hands off. In all three, FlowChat stays in charge. Every value a model produces is parsed and checked like a typed answer, and the model can only do what you registered.

## Which one to use

| Need | Use |
|---|---|
| A fixed form, but people should be able to say it all at once ("3 days annual leave from Monday") | **Understand** before the Ask steps |
| The questions depend on looking things up and explaining rules (balances, policies, eligibility) | **Agent** with tools and skills |
| People have questions about their own data or your documents ("how much have I claimed?", "is wine paid?"), and sometimes want to act on the answer | **Chat** with data sources, document collections and exits into ordinary steps |
| Questions and rules are fixed and known | Neither: plain Ask, Condition and connectors are cheaper, faster and fully predictable |
| The agent must change data | Agent with a **write** tool. The person confirms each write, but prefer an agent that gathers and a Submit that commits |

## Model providers

Models are registered in `FC_AI_PROVIDERS` (on the designer's **Admin › AI models** tab). Each one has:

- a base URL for an OpenAI-style chat completions API (vLLM, Ollama, Azure OpenAI and OpenAI all work), the model name, an APEX web credential holding the key, a wallet path, the temperature, max tokens and a timeout;
- a **tool mode**: `native` (the model supports function calling) or `json` (FlowChat asks for a JSON reply, for models without tool calling).

The flow stores only the provider id (for example `corp_gemma`), so test and production can point at different models. APEX 23.2 doesn't need `APEX_AI`, because FC_ENGINE calls the API directly with `APEX_WEB_SERVICE`.

## Understand

```text
describe (Understand) ──► ask_type ──► ask_from ──► ask_days ──► ask_reason ──► review
   "3 days annual from 3 June"   ✓ filled     ✓ filled    ✓ filled    asked
```

- **One open question**, ideally with an example in the question itself.
- **Questions it may fill:** tick Ask steps, or tick none to allow all. Files and hidden answers are never filled from free text, and the model never sees them.
- The model gets the field list (labels, types, choice values, today's date and weekday) plus your **notes** ("holiday means ANNUAL"), and must reply with one JSON object.
- Every value then goes through **the normal parsing and checks**. Anything that fails is dropped and that question is simply asked.
- Filled questions are skipped. The summary shows them with Edit, and Back returns to the open question.
- If the model fails or replies with something that isn't JSON, nothing is filled and the form carries on as usual. An empty answer skips the step.
- It makes one model call per conversation, so a small, fast model is enough. The call is counted in the Activity tab's agent usage.

## Agent

An Agent step has:

| Setting | Purpose |
|---|---|
| **Task (goal)** | What to achieve, in plain words, with `{{placeholders}}`. Name the tools and skills it should use and in what order. |
| **Instructions** | Rules: tone, what to check first, what never to do. |
| **Fields the agent fills** (outputs) | Name, label, type, options, min/max. The agent ends with `finish`, and each value is checked like an answer before it is saved as a field. |
| **Tools it may use** | Registered in `FC_AI_TOOLS`: a connector, a lookup list, a data source search or a REST endpoint. *Write* tools need the person's confirmation. A tool can have a **card** that shows its result neatly. |
| **Skills it may load** | Text in `FC_AI_SKILLS` (policies, how-tos) that the agent reads only when needed. |
| **Exits** | Named handoffs to other steps ("talk_to_hr" → an End or a human queue). |
| **Limits** | Model calls in total, questions to the user, model calls per turn (after that the person sees a **Continue** button). |
| **On error** | Where to go when the agent gives up or hits a limit. |

The agent's built-in actions are: `ask_user` (a question FlowChat renders and checks), `pick_record`, `show_card`, `set_field`, `finish`, `handoff`, `give_up` and `load_skill`.

> [!TIP] The agent gathers, the flow commits
> The safest design lets the agent collect and explain, then hands its fields to a normal **Summary** and **Submit**. The person sees exactly what will be saved, and your PL/SQL does the saving.

## Chat

A Chat step answers questions until the person taps **Done** or types an end word, or until the model takes an **exit**. It can read:

- **Data sources** from the **Data** tab, read-only. For each source you tick what the model may do: **Search** (`search_<source>`), **Get one record** (`get_<source>`, shown as a card) and **Totals** (`summarise_<source>`: count, sum, average, minimum or maximum, grouped by one field). FlowChat runs these through `FC_DATA`, so the source's row filter (for example `:APP_USER`), its searchable fields and its masks still apply. The model never writes SQL.
- **Document collections** from the **Knowledge** tab. The passages that match each question are given to the model as `[S1]`, `[S2]`, …, and each marker it uses becomes a source chip under the answer. With *Answers: Only from data, tools and skills*, it says it doesn't know when nothing matches.
- **Files the person attaches** with the paperclip, for this conversation only. Like everything else in the chat, they stay in the database.
- **Tools and skills**, the same as an agent's.

An **exit** leaves the chat for another step. It can pass **fields** on: the model fills what it already knows, and each value is checked like a typed answer. Ask steps with **Skip if already filled** then skip what the chat filled, so a chat can hand over to an ordinary form. **Save a summary in field** keeps a short summary of the conversation with what happens next.

> [!IMPORTANT] Internal models only
> A chat that reads data or documents sends records and passages to the model. It runs only on a provider marked **Internal**, meaning your own model, and fails on any other.

## Guardrails you get for free

- **Least privilege:** the agent can only call the tools you tick. It never writes SQL or creates steps that persist.
- **Checked values:** outputs and `ask_user` answers are validated like Ask answers (type, options, min/max).
- **PII placeholders:** personal values reach the model as `[PII_1]`, `[PII_2]`, …, and FlowChat puts the real value back when the agent uses a token in a tool call, field or message. Turn this off per agent only if you must (*Send PII values to the model*).
- **Clean text:** typographic characters that non-AL32UTF8 databases can't store (curly quotes, narrow spaces, dashes) are replaced in every model reply.
- **Replays:** a finished agent isn't run again when the person edits an earlier answer.
- **Prompt injection:** the system prompt tells the model that user and tool text is data, but the real protection is the tool list. Assume a person *can* talk the model into calling any tool you allowed.

## Testing AI steps without a model

The Test tab never calls a real model:

- An **Understand** step answers with a fixed JSON reply you edit (`{"leave_type": "ANNUAL", "days": 3}`), or *Understands nothing*.
- A **Chat** step replays a script too: one step per model call across the whole chat. Its data tools run on the designer's test rows, and documents come from the sample collection, searched by keyword.
- An **Agent** replays a **script**: `{"tool": "ask_user", "args": {"question": "…", "field": "days"}}`, a tool id with args, `finish`, `handoff`, `give_up` or `{"reply": "text"}`. Its tools answer with JSON mocks.

This lets you test the flow around the model (routing, checks, summary and submit) the same way every time. Then test the real model in APEX with a few realistic sentences, including bad ones.

## Check your understanding

```quiz
[
 {"q": "Understand returns {\"days\": 40} but the Days question allows at most 25. What happens?", "a": ["40 is saved", "The value is dropped and the Days question is asked normally", "The conversation fails"], "ok": 1, "why": "Every value goes through the same checks as a typed answer."},
 {"q": "Which questions can an Understand step never fill?", "a": ["Choice questions", "File answers and hidden (redact) answers", "Optional questions"], "ok": 1, "why": "Free text can't produce a file, and hidden answers are kept away from the model."},
 {"q": "What decides what an agent is able to do?", "a": ["The goal text", "The tools you tick (and the data those tools can reach)", "The model's temperature"], "ok": 1, "why": "Prompts can be talked around; the tool list can't."},
 {"q": "A person's email is marked PII. What does the model see?", "a": ["The email", "A placeholder like [PII_1], swapped back when the agent uses it in a tool call or field", "Nothing at all"], "ok": 1, "why": "Unless 'Send PII values' is ticked."},
 {"q": "How does the Test tab run an Agent step?", "a": ["It calls the configured provider", "It replays a script of steps you edit, with JSON mocks for tools", "It skips the agent"], "ok": 1, "why": "So the flow around the agent can be tested the same way every time."},
 {"q": "A chat's exit passes amount 9000, but the exit field allows at most 5000. What happens?", "a": ["9000 is saved", "The chat doesn't leave: the model is told the value isn't allowed and asks again or leaves it out", "The conversation fails"], "ok": 1, "why": "Exit fields are checked like typed answers."},
 {"q": "The agent reaches its limit of model calls per turn. What does the person see?", "a": ["An error", "A Continue button", "Nothing, it waits"], "ok": 1, "why": "This keeps each request within APEX's time limits."}
]
```

## Labs

- [L8 · Understand: one sentence fills the form](../labs/L08.md)
- [L9 · An agent with a tool and a skill](../labs/L09.md)
- [L13 · Chat with your data and documents](../labs/L13.md)
