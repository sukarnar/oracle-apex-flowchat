---
title: Set up your machine
kicker: Before the labs
time: 10 minutes
prev: index
next: modules/m1-foundations
---

You need three things: the FlowChat folder, a local web server so the designer can load its files, and Node.js for the lab checker.

## 1. Get the FlowChat folder

Your instructor gives you the `flowchat` folder (a zip or a Git repository). It contains:

| Folder | What it is |
|---|---|
| `designer/` | The FlowChat Designer (`index.html` runs it on its own, without APEX) |
| `widget/` | The chat widget and the JavaScript engine |
| `flows/` | Sample flows |
| `db/` | Oracle tables and packages (`FC_ENGINE`, `FC_DESIGNER`, …) |
| `apex/` | The APEX plug-ins (chat region and designer region) |
| `training/` | This course: pages, labs and the lab checker |

## 2. Start a local web server

Browsers don't let a page loaded straight from disk (`file://`) read other files, so run a small web server **in the `flowchat` folder**:

```powershell
python -m http.server 8765
```

No Python? Any static server works, for example `npx http-server -p 8765`.

Then open:

- the designer at **http://localhost:8765/designer/index.html**
- this course at **http://localhost:8765/training/index.html**

> [!TIP] Keep both open
> Put the designer and the lab sheet side by side, or on two screens.

## 3. Check Node.js

The lab checker is a Node.js script. In a new terminal, still in the `flowchat` folder:

```powershell
node --version
```

```powershell
node training/check.js L01
```

The second command checks the solution of Lab 1 and should end with **PASS**. If `node` isn't found, install Node.js 18 or later from nodejs.org.

## 4. Get to know the designer's file mode

When the designer runs from `designer/index.html` it is in **file mode**:

- Your flow is kept in this browser (local storage) until you click **New** or open another flow.
- **Open…** loads a `.json` flow file, and **Export JSON** downloads one. Use these to load each lab's `start.json` and to save your work for the checker.
- Connectors, lookup lists, data sources, REST APIs and AI models are **test doubles** that you edit in the **Test** tab under *Mocks*. Nothing is sent anywhere.
- The **Samples** menu loads the sample flows from `flows/`.

Inside APEX the same designer works against the database: **Open…** lists the flows in `FC_FLOWS`, **Save draft** and **Publish** write to the database, and the registries (connectors, lookup lists, data sources, AI models) come from the `FC_*` tables. Module 4 uses that mode.

> [!WARN] One flow at a time
> File mode keeps one working flow. Before you open the next lab's `start.json`, **Export JSON** if you want to keep what you built.

## Checkpoints

- [ ] The designer opens at http://localhost:8765/designer/index.html
- [ ] `node training/check.js L01` prints PASS
- [ ] I can find the `training/labs` folder with `L01` to `L12` in it
