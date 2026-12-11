---
title: Build conversational forms with FlowChat
kicker: Developer course
next: setup
---

FlowChat turns a form into a short conversation. You draw the conversation as a **flow** in the FlowChat Designer. The FlowChat engine then runs it in a chat widget, either in the browser or in Oracle (`FC_ENGINE`), checking every answer the same way a form would.

This course takes an APEX or PL/SQL developer from their first flow to running flows in production. Every lab runs in your browser against test data, so you don't need a database until the optional APEX parts.

## What you will be able to do

- Design a flow with questions, checks, branches and menus, and test it without leaving the designer.
- Connect it to your data: lookup lists from SQL, records you search and update, PL/SQL connectors, REST APIs.
- Add AI where it helps: an **Understand** step that fills several questions from one sentence, or an **Agent** that works toward a goal with tools.
- Publish versions, move flows between environments as packages, read the Activity statistics and support conversations in production.

## How the course works

| Module | You learn | Labs | Time |
|---|---|---|---|
| [1. Foundations](modules/m1-foundations.md) | How a flow runs, the designer, steps, input types, checks, branches | [L1](labs/L01.md) · [L2](labs/L02.md) · [L3](labs/L03.md) | ½ day |
| [2. Data and integration](modules/m2-data.md) | Connectors, lookup lists, search and update, REST, line items and files | [L4](labs/L04.md) · [L5](labs/L05.md) · [L6](labs/L06.md) · [L7](labs/L07.md) | ½ day |
| [3. AI steps](modules/m3-ai.md) | Model providers, Understand, Agent, Chat with data and documents, tools, skills, guardrails | [L8](labs/L08.md) · [L9](labs/L09.md) · [L13](labs/L13.md) | ½ day |
| [4. Operations](modules/m4-operations.md) | Publishing, versions, packages, Activity, history, retention, debugging | [L10](labs/L10.md) · [L11](labs/L11.md) · [L12 capstone](labs/L12.md) | ½ day |

The course takes about two days with an instructor, or four to five days if you work through it on your own.

Each module has a **concepts page** (read it first, about 30 minutes), then **labs** (30 to 60 minutes each). Every lab comes with:

- a **starting flow** (`start.json`) to open in the designer and a **solution** (`solution.json`) to compare with when you are done;
- **checkpoints** you tick as you go (they are saved in this browser);
- an **automated check** that runs your exported flow through the real engine:

```powershell
node training/check.js L02 C:\Users\me\Downloads\equipment_request.json
```

Each module ends with a short quiz. The whole course quiz is on the [Quiz](quiz.md) page.

## Before you start

1. Follow [Setup](setup.md) (10 minutes): start a local web server and open the designer.
2. Keep the [Quick reference](quick-reference.md) open in another tab.
3. Start with [Module 1](modules/m1-foundations.md).

> [!NOTE] For instructors
> [Instructor notes](instructor-notes.md) has timings, demo scripts, answers to the stretch tasks and common problems. [APEX setup](apex-setup.md) prepares a shared database for the optional labs.

## Prerequisites

- Comfortable with Oracle APEX page items and PL/SQL. For the integration labs, you should know what a REST API is.
- A Windows, macOS or Linux PC with a modern browser, plus **Node.js 18+** (for the lab checker) and **Python 3** or any static web server.
- For the optional APEX parts: an APEX 23.2+ workspace where FlowChat is installed (see [APEX setup](apex-setup.md)).
