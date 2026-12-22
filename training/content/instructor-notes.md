---
title: Instructor notes
kicker: For instructors
prev: quiz
next: apex-setup
---

How to run the course in two days, what to demo, where people get stuck, and answers to the stretch tasks.

## Before the course

- [ ] Send [Setup](setup.md) a week ahead. Ask everyone to run `node training/check.js L01` and reply with the result.
- [ ] Run `node training/check.js --all` against the FlowChat version you'll teach. All 13 solutions must pass. If a FlowChat upgrade changes behaviour, fix the lab in `training/labs/Lnn/` and rebuild the pages with `node training/build.js`.
- [ ] Optional APEX parts: prepare one shared workspace with [APEX setup](apex-setup.md). Create one APEX user per student, and give the Admin authorization to instructors only (or to everyone, if you teach the Admin tab).
- [ ] Prepare a projector browser with the designer, this course and a terminal.

## Two-day timetable

### Day 1

| Time | Session |
|---|---|
| 09:00 | Welcome, what FlowChat is, live demo (20 min) |
| 09:30 | Module 1 concepts (30 min) |
| 10:00 | **L1** (30 min) |
| 10:30 | Break |
| 10:45 | **L2** (45 min) |
| 11:30 | **L3** (45 min) |
| 12:15 | Lunch |
| 13:00 | Module 2 concepts (40 min) |
| 13:45 | **L4** (60 min) |
| 14:45 | Break |
| 15:00 | **L5** (60 min) |
| 16:00 | **L6** (45 min); L7 as homework or for fast finishers |
| 16:45 | Wrap-up: questions, module quizzes |

### Day 2

Day 2 is full. Keep the breaks and lunch short and start each lab on time.

| Time | Session |
|---|---|
| 09:00 | Recap quiz on Modules 1–2 (15 min) |
| 09:15 | Module 3 concepts + Understand and Chat demos (40 min) |
| 09:55 | **L8** (40 min) |
| 10:35 | Break (10 min) |
| 10:45 | **L9** (60 min) |
| 11:45 | **L13** Chat with data and documents (60 min) |
| 12:45 | Lunch (40 min) |
| 13:25 | Module 4 concepts (40 min) |
| 14:05 | **L10** (60 min) |
| 15:05 | Break (10 min) |
| 15:15 | **L12 capstone** (90 min, including peer review) |
| 16:45 | Course quiz, feedback, next steps (15 min) |

**L11** (Activity, 45 min) is now homework, or for fast finishers during L10 and L12. It needs only the simulated database, so it works well on its own. If the group cares more about operations than about AI, swap them: do L11 at 11:45 and give L13 as homework.

Self-paced learners take 4 to 5 days. Suggest one module per day plus a day for L12.

## Demo scripts

**Opening demo (Day 1, 10 minutes).** Open **Samples › Loan application** in the designer and run it in Test:
- type `25k` for the amount and `tomorrow` for the date (parsing);
- choose Canada, then edit the country to India on the summary (stale choice and replay);
- turn on Debug and show the events.

Message: *one definition gives you a chat with real form behaviour*.

**Module 2 demo (5 minutes).** Open **Samples › Update application**. Show the Data tab's `loan_apps` source (searchable, updatable, mask), then find Jane's two applications in Test.

**Module 3 demo (15 minutes).** Open the L8 solution. Show the Understand reply mock filling three questions, then a reply with `"days": 40` being refused. Then open **Samples › Expenses assistant (chat demo)** and run its three suggested questions in Test: totals from a data source, a policy answer with a source chip, and a claim handed over to the form with three questions skipped. If you have a provider, repeat both in APEX with real sentences.

**Module 4 demo (10 minutes).** In `tests/apex-designer-db-test.html`, open `loan_application` and the Activity tab: tiles, *Where people stop*, *Show on canvas*, then a failed transcript.

## Where people get stuck

| Symptom | Cause and fix |
|---|---|
| Designer page is blank or can't load samples | Opened from `file://`. Start `python -m http.server 8765` in the `flowchat` folder. |
| "Unknown node type" in Test after an upgrade | The browser cached an old engine. Hard-reload (Ctrl+F5). |
| Checker: "expected it to wait at ask_qty, but it waits at review" | The check didn't refuse the answer: Max not set, or set on the wrong step. Run with `--verbose`. |
| Checker can't find a step | The **Node id** differs from the lab's (`ask_item`). Ids matter to the checker and to logs. |
| A Condition never matches a choice | Comparing with the label (`Monitor`) instead of the value (`MONITOR`), or `Yes` instead of `Y`. |
| Lookup list has no options in Test | A parameter isn't mapped, or the earlier answer is empty. |
| Find record finds nothing | The criterion uses the wrong field or slot, or the source's field isn't searchable. |
| REST step always goes to error | The mock's status isn't 2xx, or *On 404* isn't connected for a 404. |
| Agent "the test script ended" | The script has no `finish` step, so the agent gave up. |
| Publish refuses in database mode | Checklist errors: an unsaved data source, or a step that doesn't connect. |
| Lost work | File mode keeps one flow. Teach **Export JSON** early. |

## Stretch task answers

**L1:** `{{app_user}}` shows *TEST_USER* in file mode and the APEX user in APEX.

**L2:**
- **Show as › List** sets `input.display = "list"`.
- The Note goes on *ask_cc* (Advanced › Note, style Tip).
- The server check on *ask_email* is `validators: [{type: "server", connector: "check_email"}]`.

**L3:**
- Debug lists the `skip` events with `reason: answered`.
- For "laptop or more than 5", add a second branch `item = LAPTOP` → `ask_reason`, or one branch with `any`.
- The *Talk to a person* option uses `when: {slot: "context.department", op: "=", value: "IT"}` on the menu option, with the context variable declared in the flow settings.

**L4:**
- Greeting returning customers: Condition `customer_name notEmpty` → Message, placed after the lookup.
- A weekday check needs a connector, for example:

```sql
create or replace function check_weekday (p_payload clob) return clob is
  l_v varchar2(10) := json_value(p_payload, '$.value');
begin
  if to_char(to_date(l_v, 'YYYY-MM-DD'), 'DY', 'nls_date_language=english') in ('SAT', 'SUN') then
    return '{"valid": false, "message": "We are closed at weekends. Please choose a weekday."}';
  end if;
  return '{"valid": true}';
end;
```

**L5:**
- The reference is an optional Ask, with a criterion `{field: "reference", op: "eq", slot: "reference", optional: true}`.
- `contact_ok` is a Change fields field with `input: {kind: "yesno"}`.

**L6:**
- *HTTP status into field* sets `statusSlot`.
- Extra headers go in `headers: {"Accept-Language": "{{context.lang}}"}`.
- POST sets `method: "POST"` and a `body` object, and the endpoint must allow POST.

**L7:**
- Item editing: `allowEdit: true` on the Repeat.
- A total needs computing (a connector or a REST call returning `total`), then a Condition on `total`.

**L8:**
- *Say what was understood* off sets `confirm: false`.
- `confirmText: "Thanks! I noted: {{understood}}"`.
- The unpaid-only reason: Condition `leave_type = UNPAID` → ask_reason, else → review, and untick Reason in the Understand fields.

**L9:**
- A card on the tool (layout *stats*, `from: "$"`, fields `annual`, `sick`), plus `{"tool": "show_card", "args": {"tool": "get_leave_balance", "args": {}}}` in the script.
- PII on `start_date` shows `[PII_1]` in the debug event's messages.

**L10:**
- Pinning: the region's **Version** = 1. After v2 is published, v1 is retired and the region runs v2: a pin holds a version only while it is the published one.
- A context variable is declared in the flow settings, and the region's **Context** is `branch_hint:P20_BRANCH_HINT`.

**L12:** The solution is in `training/labs/L12/solution.json`. Accept any design that passes the checker and the self-review checklist. Good discussion points:
- Is the email after the Submit (so it carries the reference) or before?
- Should traveller emails be PII?
- What happens on Back from the travellers list?

## Assessment

- **Completion:** all 13 labs pass the checker. Students can show the output of `node training/check.js L12 their-file.json`.
- **Knowledge:** a course quiz score of 16 out of 20 or better.
- **Practice:** L12 peer review completed, with at least one improvement made from the feedback.

## Keeping the course current

- Lab content: `training/content/**/*.md`. Rebuild with `node training/build.js` (it writes the `.html` pages next to the sources' structure).
- Lab flows: `training/labs/Lnn/{start,solution,check}.json`. The checker format is described at the top of `training/check.js`.
- After any FlowChat upgrade, run `node training/check.js --all`, then walk L1 and L10 in the browser.
