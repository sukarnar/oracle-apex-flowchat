---
title: Course quiz
kicker: Check yourself
prev: quick-reference
next: index
---

Twenty questions across the whole course. Choose an answer for each, then click **Check answers** at the end of each section. Explanations appear after checking. Aim for 16 or more.

## Foundations

```quiz
[
 {"q": "What does an Ask step store when the person picks the option labelled \"Annual leave\" (value ANNUAL)?", "a": ["Annual leave", "ANNUAL", "The option number"], "ok": 1, "why": "Choices store the value; the summary shows the label."},
 {"q": "Which input is accepted by a Number question?", "a": ["twenty", "$25k", "25 thousand dollars"], "ok": 1, "why": "Numbers accept digits, separators, currency symbols and k/m suffixes."},
 {"q": "A regex validator ^CC-[0-9]{4}$ refuses \"cc-1234\". Why?", "a": ["Patterns are case-sensitive", "Regex validators only run on the server", "The field is too short"], "ok": 0, "why": "Use [Cc][Cc] or tell people the exact format."},
 {"q": "Two branches of a Condition are both true. Which one is followed?", "a": ["The last one", "The first one, top to bottom", "Both"], "ok": 1, "why": "Branches are tried in order; else catches the rest."},
 {"q": "After an Edit makes a branch unreachable, what happens to the answer of the question on that branch?", "a": ["It is deleted", "It is kept (clear it with Set values or ignore it in your connector)", "The flow refuses the edit"], "ok": 1, "why": "The engine never deletes answers just because their step is off the path."}
]
```

## Data and integration

```quiz
[
 {"q": "Where does the SQL of a lookup list live?", "a": ["In the flow JSON", "In FC_LOVS on the server", "In the APEX page"], "ok": 1, "why": "Flows only name lists; the SQL never reaches the browser."},
 {"q": "How is an earlier answer passed to a lookup list's SQL?", "a": ["Concatenated into the query", "Bound as :NAME through optionsParams", "As a page item"], "ok": 1, "why": "Parameters are always bound, never concatenated."},
 {"q": "Save changes finds that someone else changed the row. Where does it go?", "a": ["saved, overwriting their change", "conflict, usually back to the summary with the latest values", "error"], "ok": 1, "why": "The version column (or original values) detects concurrent changes."},
 {"q": "A REST call needs an API key. Where does the key go?", "a": ["In a header in the flow", "In an APEX web credential named by the endpoint in FC_REST_ENDPOINTS", "In the query string"], "ok": 1, "why": "Secrets stay in the registry and APEX credentials; flows only name the endpoint."},
 {"q": "What does a Submit connector receive for a Repeat field called lines?", "a": ["A count", "A JSON array of item objects in slots.lines", "One call per item"], "ok": 1, "why": "Loop over the array in PL/SQL."}
]
```

## AI steps

```quiz
[
 {"q": "When is plain Ask + Condition better than an Agent?", "a": ["Never", "When questions and rules are fixed and known", "Only for numbers"], "ok": 1, "why": "Cheaper, faster and fully predictable."},
 {"q": "Understand's model call fails. What does the person experience?", "a": ["An error and the conversation ends", "The normal questions, as if the step weren't there", "A retry loop"], "ok": 1, "why": "Nothing is filled and the flow carries on."},
 {"q": "Why are an agent's outputs safe to save?", "a": ["The model is told to be careful", "Each one is parsed and checked like an Ask answer before it becomes a field", "They aren't saved"], "ok": 1, "why": "Type, options and min/max all apply."},
 {"q": "What is the safest pattern when an agent's work must end in a database change?", "a": ["Give it a write tool and no summary", "Let the agent gather fields, then a Summary and Submit commit them", "Let it write SQL"], "ok": 1, "why": "The person sees exactly what is saved, and your PL/SQL saves it."},
 {"q": "In the Test tab, what drives an Agent step?", "a": ["The real provider", "A script of steps plus JSON mocks for tools", "Random replies"], "ok": 1, "why": "So tests behave the same way every time."}
]
```

## Operations

```quiz
[
 {"q": "What does Save draft change for people using the flow?", "a": ["They get the draft at once", "Nothing; only Publish affects new conversations", "Their conversations restart"], "ok": 1, "why": "Drafts are invisible to conversations."},
 {"q": "Which statement about packages is true?", "a": ["They include web credential secrets", "Imports are all or nothing and flows arrive as drafts", "They can only hold one flow"], "ok": 1, "why": "Secrets never travel; a package lists what to set up on the target."},
 {"q": "Where are PII-marked answers masked?", "a": ["In the chat and the session state", "In every FC_EVENTS row (and debug rows)", "Nowhere unless you write code"], "ok": 1, "why": "The chat and state keep real values; Retention removes old ones."},
 {"q": "Activity shows many conversations failed at a Submit step. First thing to look at?", "a": ["The flow layout", "A failed conversation's transcript or debug events, for the connector's error", "The colour theme"], "ok": 1, "why": "Then make the connector return ok:false with a friendly message, or handle the error port."},
 {"q": "How do you remove old conversations every night?", "a": ["Delete rows from FC_FLOWS", "Schedule fc_designer.purge_conversations(N) with DBMS_SCHEDULER (the Retention tab shows the block)", "Turn off debug logging"], "ok": 1, "why": "It deletes sessions with their events and files; the minimum is 1 day."}
]
```
