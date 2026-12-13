---
title: Labs
kicker: All labs
prev: setup
next: labs/L01
---

Every lab has a starting flow, a solution and an automated check in `training/labs/Lnn/`. Open `start.json` in the designer with **Open…**, follow the lab sheet, then **Export JSON** and run the checker. Labs L1–L3 extend one flow; the others start fresh.

| Lab | Topic | You build | Time | Needs |
|---|---|---|---|---|
| [L1](L01.md) | Your first flow | Equipment request: Message, Ask, Summary, End | 30 min | Designer |
| [L2](L02.md) | Input types and checks | Email, Choice, Number, Date, regex, optional | 45 min | Designer |
| [L3](L03.md) | Branches, menus and corrections | Menu, Conditions, Back/Edit replay | 45 min | Designer |
| [L4](L04.md) | Lookup lists, connectors and submit | Branch appointment with lists and a Submit | 60 min | Designer (APEX optional) |
| [L5](L05.md) | Find, change and save a record | Update a loan application | 60 min | Designer |
| [L6](L06.md) | Call a REST API | Currency rates with 404/error handling | 45 min | Designer (APEX optional) |
| [L7](L07.md) | Line items and file answers | Expense claim with Repeat and upload | 45 min | Designer |
| [L8](L08.md) | Understand | Leave request filled from one sentence | 40 min | Designer (model optional) |
| [L9](L09.md) | Agent with a tool and a skill | Leave assistant | 60 min | Designer (model optional) |
| [L10](L10.md) | Ready for production | Bindings, PII, publish, versions, package | 60 min | Designer + simulated database |
| [L11](L11.md) | Read Activity, fix the drop-off | Improve the loan application from real statistics | 45 min | Simulated database |
| [L12](L12.md) | Capstone | Business trip pre-approval from a specification | 90 min | Designer |
| [L13](L13.md) | Chat with data and documents (Module 3) | Expenses assistant: totals, cited policy answers, uploads, hand-over to a form | 60 min | Designer (model optional) |

## Running the checker

```powershell
node training/check.js L05 $HOME\Downloads\update_loan.json
```

- ✓ lines passed; ✗ lines tell you what is missing, often with a **Hint**.
- `--verbose` prints the conversations the checker had with your flow.
- Without a file, it checks the lab's solution: `node training/check.js L05`.
- `node training/check.js --all` checks every solution (instructors run this after updating FlowChat).

The checker reads the same flow JSON the engine runs and talks to it through the real FlowChat engine with test doubles. It doesn't care about layout or wording, except where a lab asks for a particular message.

> [!TIP] Stuck?
> Compare your flow with `solution.json`: open both in the **JSON** tab, or use a diff tool. The solution is one good answer, not the only one. If the checker passes, your flow is right.
