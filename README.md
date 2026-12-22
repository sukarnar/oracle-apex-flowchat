# FlowChat: conversational forms driven by a flow definition (Phase 1)

**Owner:** Sukarna Chinchod

**Author:** Sukarna Chinchod

A chat widget you can drop into any page. It asks the questions defined in a flow, validates every
answer on the server, branches on the answers, and fills the page's existing form as it goes.

```
flows/      loan_application.json    sample "create" flow (collect answers, submit)
            update_application.json  sample "search and update" flow (find, change, review, save)
            update_application_public.json  same, for public pages: verifies a one-time code first
            expense_claim.json       Phase E sample: line items (Repeat), a file answer, a PII answer, debug logging
            loan_chat.json           sample: Chat step that answers questions about loan applications (data source, suggestions, exits)
            policy_chat.json         sample: Chat step that answers from a document collection, with citations
            expense_chat.json        sample (chat demo): own claims with totals, policy citations, attached receipts, hand-over to a claim form
            trip_booking.json        sample: new trip, change a saved one, or cancel one; contacts and destinations (Repeat), export/clearance questions, save, approval workflow
            flow.schema.json         JSON Schema for flow definitions
designer/   index.html               visual flow designer (no dependencies)
training/   index.html               developer course: 4 modules, 13 labs (start/solution/check flows), quiz, quick reference
            check.js                 lab checker: node training/check.js L05 my_flow.json  (--all checks every solution)
            build.js                 rebuilds the pages from training/content/**/*.md
apex/       region_type_plugin_com_flowchat_designer.sql  APEX region plugin "FlowChat Designer" (import in App Builder)
            region_type_plugin_com_flowchat_chat.sql      APEX region plugin "FlowChat Chat": the chat widget on a page
widget/     flowchat.js              <flow-chat> Web Component + transports + adapters (no dependencies)
            flowchat-engine.js       reference engine in JS (demo, simulator, Node backends)
db/         install.sql              first-time install: runs 01..07, 09..12 in order (08 ORDS is optional)
            upgrade_phase_d.sql      upgrades an existing install with Phase D: Verify step, lookup lists (keeps your data)
            upgrade_phase_e.sql      upgrades with Phase E: versions, resume, debug, PII masking, Repeat, Bulk update, files
            upgrade_phase_f.sql      upgrades with Phase F: Agent node (FC_AI_PROVIDERS, FC_AI_TOOLS, FC_AI_SKILLS)
            upgrade_phase_g.sql      upgrades with the REST call node (FC_REST_ENDPOINTS)
            upgrade_phase_h.sql      upgrades with agent cards (FC_AI_TOOLS.CARD, show_card)
            upgrade_phase_i.sql      upgrades with the Chat step (FC_AI_PROVIDERS.IS_INTERNAL)
            upgrade_phase_j.sql      adds the knowledge base for Chat documents (23ai / 26ai: FC_KB tables, FC_KB, FC_KB_INGEST job)
            upgrade_phase_k.sql      Chat uploads (FC_KB.UPLOAD_JSON), totals (GROUPABLE / AGGREGATABLE, FC_DATA.SUMMARISE_ROWS), chat figures
            upgrade_phase_l.sql      design assistant (FC_AI_PROVIDERS.DESIGN_USE, FC_DESIGN_LOG, FC_DESIGNER action aiDesign)
            26_kb_tables.sql         FC_KB_SETTINGS, FC_KB_COLLECTIONS, FC_KB_DOCUMENTS, FC_KB_CHUNKS (VECTOR)
            27_fc_kb.sql             package FC_KB: ingest (UTL_TO_TEXT, UTL_TO_CHUNKS, VECTOR_EMBEDDING), retrieve, Knowledge tab API
            28_kb_onnx_setup.sql     DBA guide: load an ONNX embedding model, set it, create the vector index
            reinstall_packages.sql   re-creates FC_DATA, FC_ENGINE, FC_DESIGNER only (upgrades, compile fixes)
            01_tables.sql            FC_FLOWS, FC_FLOW_VERSIONS, FC_CONNECTORS, FC_SESSIONS, FC_EVENTS, FC_FILES
            02_data_sources.sql      FC_DATA_SOURCES (+ fields) registry tables
            02c_lovs.sql             FC_LOVS: lookup lists for choice answers (SQL or PL/SQL)
            02d_data_totals.sql      FC_DATA_SOURCE_FIELDS.GROUPABLE / AGGREGATABLE (Chat totals); re-runnable
            02b_fc_data.sql          FC_DATA package (search / get / update); re-runnable
            03/04_fc_engine.*        PL/SQL engine (server-authoritative)
            05_demo_connectors.sql   sample lookup / validator / submit connectors + demo tables
            06_demo_data_source.sql  exposes the demo table as the "loan_apps" data source
            07_seed_flows.sql        generated: publishes both sample flows
            08_ords_module.sql       REST API for non-APEX hosts
            09_fc_designer.sql       FC_DESIGNER: back end for the designer hosted in APEX
            10_verify_demo.sql       send_code connector, FC_DEMO_OUTBOX, "loan_apps_public" data source
            11_seed_public_flow.sql  generated: publishes update_application_public
            12_lov_demo.sql          FC_DEMO_BRANCHES and the lookup lists "countries" and "branches"
            13_seed_loan_flow.sql    generated: publishes loan_application with the country and branch lists
            14_seed_expense_flow.sql FC_DEMO_EXPENSES.submit_claim connector + publishes expense_claim
            29_seed_expense_chat.sql chat demo: FC_DEMO_EXPENSE_CLAIMS, my_expenses source, save_expense_claim, sample_policies, expense_chat
            15_ai_tables.sql         FC_AI_PROVIDERS, FC_AI_TOOLS, FC_AI_SKILLS (Agent node registries)
            16_seed_agent_demo.sql   Agent demo: FC_DEMO_LEAVE tables and connectors, 3 tools, a skill, flow leave_agent_demo
            17_rest_endpoints.sql    FC_REST_ENDPOINTS (the APIs a REST call node may call)
            18_seed_trip_flow.sql    Trip booking sample: TRIPS tables, FYyy-n itinerary numbers, 5 connectors, approval/cancel emails, flow trip_booking
            19_fc_client.sql         FC_CLIENT: run a flow from PL/SQL, in batch mode or turn by turn (chat channels)
            20_fc_teams.sql          FC_TEAMS (optional): Microsoft Teams outgoing webhooks, their users and conversations
            21_fc_teams_ords.sql     REST endpoint Teams posts to: {schema}/flowchat/teams/:webhook (optional)
            22_seed_helpdesk_flow.sql  IT help desk sample for Teams: IT_TICKETS, 3 connectors, a lookup list, flow it_helpdesk
            23_fc_automate.sql       FC_AUTOMATE (optional): Power Automate + Adaptive Cards in Teams, API keys, users
            24_fc_automate_ords.sql  REST endpoint Power Automate calls: {schema}/flowchat/automate/turn (optional)
            25_fc_channel.sql        FC_CHANNEL (optional): post cards to Teams channels (Workflows webhook), the Post to Teams step
demo/       index.html               create demo (runs in the browser using the JS engine)
            update.html              search and update demo, with a live table and a conflict button
            verify.html              public-page demo: one-time code first, with an in-page outbox
            expenses.html            Phase E demo: line items, receipt upload, masked debug log
            demo-lovs.js             in-browser stand-ins for the "countries" and "branches" lookup lists
tests/      engine.test.js           node tests/engine.test.js
            update.test.js           node tests/update.test.js
            verify.test.js           node tests/verify.test.js
            lov.test.js              node tests/lov.test.js
            mine.test.js             node tests/mine.test.js (Find record by row filter only)
            appuser.test.js          node tests/appuser.test.js (built-in {{app_user}})
            phase-e.test.js          node tests/phase-e.test.js (versions, debug, PII, resume, Repeat, Bulk update, files)
            set.test.js              node tests/set.test.js (Set values node, context variables, application items)
            redact.test.js           node tests/redact.test.js (hidden answers: masked input, chat and logs)
            note.test.js             node tests/note.test.js (information notes on questions)
            repeat-edit.test.js      node tests/repeat-edit.test.js (Repeat: Edit an item already in the list)
            batch.test.js            node tests/batch.test.js (batch mode: runBatch, the reference for FC_CLIENT.RUN)
            turns.test.js            node tests/turns.test.js (turn by turn: the reference for FC_CLIENT.REPLY / RENDER)
            teams.test.js            node tests/teams.test.js (Teams outgoing webhook: the reference for FC_TEAMS)
            helpdesk.test.js         node tests/helpdesk.test.js (it_helpdesk sample flow, through the Teams handler)
            cards.test.js            node tests/cards.test.js (Power Automate + Adaptive Cards: the reference for FC_AUTOMATE)
            channel.test.js          node tests/channel.test.js (Post to Teams node and channel cards: the reference for FC_CHANNEL)
            windows_client_test.py   py tests/windows_client_test.py (Windows client against automate-dev-server.js; needs Node)
            menu.test.js             node tests/menu.test.js (Menu node: pills, routing, loops, back/edit)
            email.test.js            node tests/email.test.js (Email node: templates, connector, attachments, failures)
            rest.test.js             node tests/rest.test.js (REST call node: URL building, body template, mapping, routing, refusals, replay)
            workflow.test.js         node tests/workflow.test.js (Workflow node: parameters, date masks, id, errors, replay)
            trip.test.js             node tests/trip.test.js (trip_booking sample flow, end to end)
            chat.test.js             node tests/chat.test.js (Chat step, scripted model: data search/get with masks, memory, exits, Done, limits, feedback, PII)
            knowledge.test.js        node tests/knowledge.test.js (Chat documents: retrieval, numbered sources, search_documents, citations, roles)
            kb_test.sql              FC_KB on a 23ai / 26ai database: ingest, retrieve, roles, replace (prints PASS/FAIL)
            chat-uploads.test.js     node tests/chat-uploads.test.js (Chat files: limits, scanned PDF, citations, restart; totals with row filters; chat figures)
            expense-chat.test.js     node tests/expense-chat.test.js (the chat demo sample, run with its own Test script)
            assist.test.js           node tests/assist.test.js (design assistant, scripted model: tools, Checklist refusals, Needs setup and its drafts, images, explain and review, plan, table columns, house style, removals, changes, JSON mode, copy/paste)
            chat_phase3_test.sql     FC_DATA.SUMMARISE_ROWS (row filter, masked fields) and FC_KB.UPLOAD_JSON on a database (prints PASS/FAIL)
            agent.test.js            node tests/agent.test.js (Agent node, scripted model: questions, tools, confirm, finish, handoff, limits, JSON mode, pick_record, show_card, files, PII placeholders, set_field, REST tools)
            apex-embed-test.html     designer inside a page-wide form, like APEX
            apex-designer-db-test.html  designer in database mode against a fake FC_DESIGNER back end
            apex-plugin-test.html    the designer as the region plugin renders it (plugin AJAX callback, fake back end)
            apex-chat-plugin-test.html  the chat as the FlowChat Chat plugin renders it (plugin AJAX callback, fake page items)
            fake-apex-backend.js     emulates the FC_DESIGNER Ajax protocol in the browser (testing only)
tools/      build-seed.js            flow JSON -> SQL publish script
            build-apex-plugin.js     rebuilds both apex/ plugin exports from the source files
            flowchat-teams.js        Teams outgoing-webhook handler for Node (the reference for FC_TEAMS)
            teams-send.js            sends signed Teams messages to your endpoint, to test it without Teams
            flowchat-cards.js        Adaptive Cards, the Power Automate endpoint and channel posts for Node (the reference for FC_AUTOMATE and FC_CHANNEL)
            automate-dev-server.js   local stand-in for the FC_AUTOMATE endpoints (turn, flows), for trying clients without a database
            windows-client/flowchat_client.py  Windows desktop client: your flows (window or console), run them in a console
```

## 1. Try the demos (no database needed)

```bash
python -m http.server 8765
```
Then open <http://localhost:8765/demo/> (create), <http://localhost:8765/demo/update.html> (search and update)
or <http://localhost:8765/demo/verify.html> (search and update on a public page, with a one-time code),
or <http://localhost:8765/demo/expenses.html> (line items, a file upload and the masked debug log),
or <http://localhost:8765/demo/floating.html> (the assistant as a floating chat button),
or <http://localhost:8765/demo/agent-cards.html> (agent cards and formatted text, with a scripted model).
The flows are fetched over HTTP, so opening the files directly won't work.

## 1b. Design flows visually

With the same server running, open <http://localhost:8765/designer/>.

- **Build:** click or drag steps from the palette. Drag a node's bottom dot onto another node to
  connect them; drop it on empty canvas to add a connected step there. Select a node to edit it
  in **Properties**: question, answer type, limits, choice options, extra checks, form binding
  (APEX item / DOM selector), branch conditions and connections.
- **Checklist:** lists errors and warnings (unconnected steps, missing connectors, unknown
  `{{fields}}`, invalid patterns, unreachable nodes). Its field table shows whether each field is
  asked on **every path, some paths, or none** before submit. Tick "Required on the form" on a
  binding to get a warning whenever some path skips that field.
- **Test:** runs the current draft in the built-in chat. Each connector returns an editable mock
  response, with presets such as Accept/Reject or Found/Not found.
- **Search and update steps:** the palette's *Find & update data* group adds **Find record**,
  **Change fields** and **Save changes**. Their editors use the Data tab's catalog:
  - Search criteria can only use searchable fields, with each field's allowed operators.
  - Result-card templates get field chips (masked fields are marked •).
  - Field cards offer only updatable fields, with answer type, checks and an "only editable when…" lock.
  - The Summary node gets a *Changes to a record* mode.
- **Data tab:** the designer's copy of the server registry (`FC_DATA_SOURCES`). For each source it
  holds the table, key, version column, row filter, fields (searchable, operators, updatable, mask)
  and sample rows for testing.
  - **Registration SQL** downloads the inserts that create the source on the server.
  - **Import** and **Export** share a catalog as JSON.
  - Catalog edits are saved with your draft, but aren't covered by Undo.
- **Checklist for data steps:** flags, among other things:
  - non-searchable criteria and disallowed operators,
  - read-only fields offered for editing,
  - unknown records or aliases and duplicate aliases,
  - a search with no criteria,
  - a Change fields step with no Save changes after it,
  - a Save changes step whose conflict and error exits are both unconnected.
- **Testing data steps:** the Test tab runs Find, Change and Save against the catalog's sample
  rows, which reset on each restart. "Simulate another user editing the loaded record" bumps the
  loaded record's version, so the next save takes the conflict path.
- **Samples ▾** loads either sample flow (create or update).
- **Save:** your draft autosaves in this browser. **Export JSON** downloads the definition.
  **Publish SQL** downloads a script that publishes it as a new version
  (`fc_engine.publish_flow`). **Open…** loads a `.json` file, and **JSON** lets you edit the raw definition.
- Renaming a field (slot) updates every condition, `{{placeholder}}`, summary list and binding in
  the flow. It does **not** update your PL/SQL connectors, which read slots by name.

Node positions are stored as `ui: {x, y}` on each node. Both engines ignore them.

### Hosting the designer on an APEX page

**With the region plugin (recommended).** `apex/region_type_plugin_com_flowchat_designer.sql` is a
region plugin export for APEX 23.2 and later. The designer, the engine, the chat widget and the sample
flows are all inside it as plugin files, so nothing else needs uploading.

1. Install the database objects first (`FC_DESIGNER` from `db/09_fc_designer.sql` must be in the
   application's parsing schema).
2. **App Builder > your application > Shared Components > Plug-ins > Import**, choose the file and
   install it. Importing it again replaces the plugin (same internal name `COM.FLOWCHAT.DESIGNER`).
3. On a page, add a region of type **FlowChat Designer** (template *Blank with Attributes* works best).
   Its attributes:
   - **Mode:** *Database* (default) opens, saves and publishes flows in the database. It uses the
     region's own AJAX callback, so the page needs no `FC_DESIGNER` process. *Files* works on JSON
     files only, like the standalone designer.
   - **Height:** a CSS length (default `calc(100vh - 140px)`).
   - **Theme:** Automatic, Light or Dark.
   - **Admin Authorization Scheme:** who may use the Admin tab (see below). Empty: nobody.
4. **Protect the page or the region with an authorization scheme.** Anyone who can open it can
   publish flows and change data source definitions.

Use one designer region per page. After changing `designer.js`, the engine, the widget or a sample
flow, run `node tools/build-apex-plugin.js` (it rebuilds both plugins) and import the new file. Installing from a script instead
of the UI also works; set the target first:
```sql
begin
  apex_application_install.set_workspace('MY_WORKSPACE');
  apex_application_install.set_application_id(100);
  apex_application_install.set_schema('MY_SCHEMA');
end;
/
@apex/region_type_plugin_com_flowchat_designer.sql
```

**Without the plugin** (a Static Content region and a page process):

1. **Static Application Files:** upload `widget/flowchat-engine.js`, `widget/flowchat.js`,
   `designer/flowchat-package.js`, `designer/flowchat-stats.js`, `designer/flowchat-assist.js`, `designer/designer.js` and `designer/designer.css`. Optionally upload `flows/loan_application.json`
   and `flows/update_application.json` too, so the Samples menu works.
2. **Page > CSS > File URLs:** `#APP_FILES#designer.css`
3. **Page > JavaScript > File URLs**, in this order:
   ```
   #APP_FILES#flowchat-engine.js
   #APP_FILES#flowchat.js
   #APP_FILES#flowchat-package.js
   #APP_FILES#flowchat-stats.js
   #APP_FILES#flowchat-assist.js
   #APP_FILES#designer.js
   ```
4. **A page-level Ajax Callback process** named `FC_DESIGNER` with the PL/SQL `fc_designer.ajax;`
   (from `db/09_fc_designer.sql`). Make it a page process, not an application process, so only this page can call it.
5. **Protect the page with an authorization scheme.** Anyone who can open the designer page can
   publish flows and change data source definitions.
6. **A Static Content region** (template *Blank with Attributes* works best) whose source is just:
   ```html
   <div id="fcd-root" data-backend="apex" data-flows-base="#APP_FILES#"
        style="--fcd-height: calc(100vh - 140px)"></div>
   ```
   The script draws the whole designer into that div. Don't paste the markup from
   `designer/index.html`. Add `data-theme="light"` or `"dark"` to fix the colour scheme.
   Without `data-backend="apex"`, the designer works on files only, like the standalone page.

With `data-backend="apex"` the designer works directly against the database:

- **Open…** lists the flows in `FC_FLOW_VERSIONS`, with their live and draft versions. Any version
  can be opened, and **Open a file instead…** is still available. If nothing is restored on start,
  the dialog opens automatically.
- **Save draft** (Ctrl+S) stores a `DRAFT` version that conversations don't use. Saving again
  updates that draft in place.
- **Publish** checks the flow: the Checklist must have no errors, and the server re-checks the
  structure. It then stores the flow as `PUBLISHED`, and new conversations use it straight away.
  Earlier published versions become `RETIRED`. Conversations already running keep the version they
  started on.
- **Status pill:** shows whether the open flow is not in the database, has unsaved changes, is a
  draft, or is published.
- **Concurrent edits:** every save sends the version you started from. If someone else saved in
  the meantime, or you're saving a new flow whose id already exists, you're asked before anything
  is overwritten.
- **Data tab:**
  - It loads `FC_DATA_SOURCES` on start. **Save to database** writes a source, and the server
    warns about tables or columns it can't find.
  - **Revert to database** discards local changes.
  - **Load 20 rows from the database** fetches real test data for the Test tab.
  - **Delete** is refused while a published flow still uses the source.
  - **Create from table…** reads `USER_TAB_COLUMNS` and the primary key, guesses the version
    column, and skips unsupported types such as CLOB.
  - Unsaved local edits survive a reload, flagged as "changed here".
- **Definitions:** the Data tab also edits **Lookup lists** (`FC_LOVS`), **Agent tools** (`FC_AI_TOOLS`) and
  **Agent skills** (`FC_AI_SKILLS`). The same editors open from the step that uses them (**Edit list**,
  **+ New list**, **+ New tool**, **+ New skill**).
  - Saving changes a definition for every flow at once; there are no draft versions.
  - A lookup list must be one SELECT with two columns. The server checks it before saving, and **Preview
    options** runs it without saving. It runs with the FlowChat schema's rights.
  - Deleting or disabling is refused while a published flow uses the definition.
  - PL/SQL lists keep their function; only the description and Enabled can be changed here.
- **Admin tab:** edits **Connectors** (`FC_CONNECTORS`), **REST APIs** (`FC_REST_ENDPOINTS`) and **AI models**
  (`FC_AI_PROVIDERS`), each with a test that uses the form's values without saving them.
  - Only users of the authorization scheme named in the region's **Admin Authorization Scheme** can use it; the
    server checks this on every request. Without the plugin: `fc_designer.ajax(p_admin_scheme => 'FlowChat Admin');`.
  - Keys stay in APEX Web Credentials. Values of extra headers are stored but never sent back to the browser.
  - Testing a connector runs it for real and then rolls back. Anything it commits or sends stays.
  - FlowChat's own tables can't be saved as data sources, so a flow can't change connections. Lookup queries can
    still read every table in the schema, so give the designer page only to people you trust with that data.
- **Checklist:** also warns when a flow uses a data source that isn't saved in the database
  (an error, which blocks publishing) or has unsaved changes, or a connector that isn't registered
  in `FC_CONNECTORS`.
- **Activity tab:** how conversations of the open flow went (all versions, last 7 to 365 days):
  - Conversations, completion rate (of the conversations that are over), median time to complete, and how many
    stopped. An unfinished conversation idle for 30 minutes counts as stopped.
  - **Where people stop:** the steps unfinished or failed conversations ended at. **Slowest questions:** the
    median time people took to answer, and questions answered more than once per conversation (corrections, retries).
    Click a row to find the step on the canvas; **Show on canvas** puts "reached" and "stopped" counts on each step.
  - **Agents:** model calls, time per call, tool calls and tokens per agent step. FC_ENGINE keeps these in each
    conversation's state from this version on; tokens appear when the model provider reports `usage`.
  - Statistics show no names or answers, so every designer user sees them. **Browse conversations…** lists single
    conversations (user, outcome, last step) and shows a transcript; that is for Admin tab users only, because
    transcripts hold personal data. Answers hidden or marked PII were already masked when they were logged.
  - Sources: `FC_SESSIONS` and `FC_EVENTS` (no new tables). Large periods count only the newest 5,000 conversations.
    `designer/flowchat-stats.js` computes the figures (tested by `tests/stats.test.js`); the server actions are
    `flowStats`, `listConversations` and `loadConversation` in `FC_DESIGNER`.
  - **Retention** (Admin tab): deletes conversations last active more than N days ago, for all flows or one, with
    their logged events and uploaded files. **Check what would be deleted** counts them first; deleting asks once more.
    For a nightly job, the tab shows a `DBMS_SCHEDULER` block to run once (it needs the CREATE JOB privilege):
    ```sql
    declare n number; begin n := fc_designer.purge_conversations(90); commit; end;
    ```
    `fc_designer.purge_conversations(p_older_than_days, p_flow_id)` returns how many it deleted; the caller commits.
    The minimum is 1 day, so live conversations are never deleted. A Teams chat whose conversation was deleted
    simply starts over.
- **Package…** moves flows between environments (development, test, production):
  - **Export a package:** tick one or more flows. The open flow is exported as it is in the editor, the
    others as their published version (or latest draft). The `.fcpkg.json` file also holds everything they use:
    lookup lists, agent tools (with their cards) and skills, data sources and, for Admin tab users,
    connectors, REST APIs and AI models. Other users' packages only name those three, and the target must have them.
  - **No secrets:** header values stay behind (only their names travel). Web Credentials are referred to by
    static id. The package lists what the target must set up: credentials, header values, wallets, network ACLs,
    PL/SQL functions and tables.
  - **Import a package:** choose the file and see, item by item, whether it is new, changed (with which
    settings), the same, or can't be imported here. Untick what you don't want, then click **Import**.
  - The import is all or nothing: if any item fails, nothing changes. Flows are saved as **drafts**, so what
    runs now keeps running until you open the imported draft, check it and publish.
  - PL/SQL lookup lists and PL/SQL data sources can't be created from the designer: create them with SQL on the
    target. Connectors, REST APIs and AI models can be imported only by Admin tab users.
  - The logic is in `designer/flowchat-package.js` (tested by `tests/package.test.js`); the server side is
    `import_package` in `FC_DESIGNER` (`importPackage` action).
- **SQL** still downloads a publish script for one flow (for environments without the designer).

How the designer stays out of APEX's way:
- **No page submits:** APEX wraps the page in one `<form>`, so every designer button is
  `type="button"`, and Enter inside designer fields commits the field instead of submitting the page.
- **No style leaks:** all styles are scoped under `.fcd`, and all element ids start with `fcd-`.
- **Shortcuts stay local:** keyboard shortcuts (Delete, Ctrl+Z) only act while focus is inside the designer.
- **Test pages:** `tests/apex-embed-test.html` reproduces these conditions with a page-wide form and aggressive host styles.
  `tests/apex-designer-db-test.html` runs database mode against `tests/fake-apex-backend.js`, which
  emulates the `FC_DESIGNER` protocol in the browser, so the designer can be tried without APEX.

## 2. Install in Oracle

Requirements: Oracle DB 19c+ (including Autonomous), APEX 20.2+, and execute on `DBMS_CRYPTO` for the session ids:

```sql
grant execute on sys.dbms_crypto to <your_schema>;   -- as ADMIN / SYS
```

Then, connected as the application's parsing schema, from the `db` folder:

```bash
sql <user>/<pass>@<db> @install.sql
```
Or upload each script in SQL Workshop > SQL Scripts and run them in order.

To publish a new or changed flow:

```bash
node tools/build-seed.js flows/my_flow.json > my_flow.sql
```
(or use **Publish SQL** in the designer)
Run `my_flow.sql`. Each run creates a new version. Sessions that have already started keep the version they started on.

## 3. Add it to an APEX page

### With the region plugin (recommended)

`apex/region_type_plugin_com_flowchat_chat.sql` is a region plugin for APEX 23.2 and later, with
`flowchat.js` inside it.

1. **Import it:** App Builder > your application > Shared Components > Plug-ins > Import. Importing it
   again replaces it (internal name `COM.FLOWCHAT.CHAT`).
2. **The form:** a normal APEX form region with items whose names match `bindings.*.apex` in the flow
   (`P10_EMAIL`, `P10_AMOUNT`, ...). Give date items the format mask `YYYY-MM-DD`.
3. **The chat:** add a region of type **FlowChat Chat** (e.g. in the right column) and set:

   | Attribute | |
   |---|---|
   | **Flow** | the flow id, e.g. `loan_application` (required) |
   | **Version** | pins a published version; empty = the active published version. Once the pinned version is retired by a newer publish (or if it is not published), the active version runs instead. A resumed conversation on another version starts again on the one a new conversation gets |
   | **Heading**, **Subheading** | header text (translatable) |
   | **Context** | page values read at start: `customer_id:P10_CUSTOMER_ID,dept:P10_DEPT` |
   | **When Finished** | Nothing (the flow's Submit node saved it), Submit Page (with **Submit Request**, default `FC_COMPLETE`), or Reload Page |
   | **Keep Conversation** | across reloads: No, Browser Tab (sessionStorage) or Browser (localStorage) |
   | **Theme** | Automatic, Light or Dark |
   | **Start Automatically** | off: start it from JavaScript with `document.getElementById('<static id>_chat').start()` |
   | **Height** | a CSS length, default `560px` (Floating: the open panel, never taller than the window) |
   | **Display** | Inline (fills the region) or Floating (see below) |
   | **Position** | Floating: Bottom Right or Bottom Left |
   | **Start As** | Floating: Button, Minimized or Open |
   | **Teaser** | Floating: a short line beside the button, e.g. "Need a hand with this form?" (translatable) |
   | **Application Items** | application items read on the server at start, as `context.<name>` and in connectors' `appItems`: `*` (default) = all, or `G_DEPT_ID,G_ROLE`, `*,-G_INTERNAL`, `NONE` |

No `FC_START` / `FC_INPUT` processes are needed: the region has its own AJAX callback, and it is
stricter than the processes. It starts only the flow (and version) set on the region, whatever the
browser sends, and continues only conversations of that flow. The chat element's id is the region's
static id plus `_chat` (`R<region id>_chat` without a static id). Several chat regions can be on one page.

### Floating chat (minimized mode)

With **Display** = Floating (`display="floating"` on the element) the chat sits in a corner of the page
instead of in the region. Give the region the **Blank with Attributes** template so it adds no frame or space.

| State | What the user sees |
|---|---|
| Button (`closed`) | A round chat button, an optional teaser beside it, and a count of new messages |
| Minimized (`peek`) | A slim bar with the heading, the current question and the progress bar; the form stays visible |
| Open (`open`) | The chat panel, 380 px wide, with Minimize and Close in its header; full screen below 600 px |

- **The conversation starts when the chat is first opened**, so pages where nobody uses it make no calls.
  Start As = Minimized or Open, or a conversation kept by Keep Conversation, starts it straight away.
- **Minimize** (or Esc) goes to the bar while a conversation is going, otherwise to the button. On
  phones it always goes to the button. **Close** goes to the button; the conversation is kept.
- While minimized, new bot messages update the bar, add to the button's count, and are read out by
  screen readers. A question waiting for an answer makes the bar or button pulse once (not with
  reduced motion). When the conversation finishes, the bar shows the closing message, then turns
  back into the button.
- With Keep Conversation on, the state (open, minimized or closed) is remembered across reloads too.
- The teaser shows once per browser tab, after 3 seconds (`teaser-delay` in milliseconds on the element).

```js
const chat = document.getElementById('R_CHAT_chat');   // the region's static id + _chat
chat.open();        // also: minimize(), close(), toggle(); chat.state is 'closed', 'peek' or 'open'
chat.addEventListener('fc-open', () => apex.item('P10_HELP_USED').setValue('Y'));   // fc-minimize, fc-close too
```

A Dynamic Action on a "Help me fill this in" button can open it with *Execute JavaScript Code*:
`document.getElementById('R_CHAT_chat').open();`. Change the size with CSS on the element:
`#R_CHAT_chat { --fc-width: 420px; --fc-z: 900; }`.

### Without the plugin (a Static Content region and two processes)

1. **Static file:** upload `widget/flowchat.js` under Shared Components > Static Application Files.
2. **Page > JavaScript > File URLs:** `#APP_FILES#flowchat.js` (the PL/SQL engine runs the flow, so `flowchat-engine.js` isn't needed in APEX).
3. **Two Ajax Callback processes** (page or application level):
   | Name | PL/SQL |
   |---|---|
   | `FC_START` | `fc_engine.apex_start;` |
   | `FC_INPUT` | `fc_engine.apex_input;` |
4. **The form:** a normal APEX form region with items whose names match `bindings.*.apex` in the flow
   (`P10_EMAIL`, `P10_AMOUNT`, ...). Give date items the format mask `YYYY-MM-DD`.
5. **The chat:** a Static Content region (e.g. in the right column) with:
   ```html
   <flow-chat flow="loan_application" transport="apex" adapter="apex"
              heading="Loan assistant" context="customer_id:P10_CUSTOMER_ID"></flow-chat>
   ```

The widget picks up Universal Theme colors automatically, because `--fc-accent` falls back to
`--ut-palette-primary`. When the conversation finishes, the Submit connector has already saved
the record. If you'd rather have the page's own processes do the saving, use a flow with no
submit node and add `on-complete="submit-page"`. The page is then submitted with request
`FC_COMPLETE`, with every item already filled.

**Security in APEX:** each conversation is pinned to the APEX session that started it, so a
session id is useless outside that browser session. Connectors are looked up by id in
`FC_CONNECTORS`, which means the browser can never name a procedure or URL to run. Every
answer is validated again on the server immediately before submit.

## 4. Use it on any other page

Run `08_ords_module.sql`, then:

```html
<script src="flowchat.js"></script>
<form id="signup">...<input id="email">...</form>
<flow-chat flow="loan_application" transport="rest" endpoint="https://host/ords/myschema/flowchat"
           adapter="dom" form="#signup"></flow-chat>
```

For React, Angular or Vue, use `adapter="none"` and listen for events, or pass your own adapter:

```js
const chat = document.querySelector('flow-chat');
chat.addEventListener('fc-field', (e) => setFieldValue(e.detail.slot, e.detail.value)); // e.g. react-hook-form setValue
chat.addEventListener('fc-complete', (e) => router.push('/thanks'));
// or: chat.configure({ adapter: { apply(u) {...}, readContext() { return {...}; } } }).start();
```

Secure the ORDS module (OAuth2 / gateway token, CORS allow-list) before exposing it publicly.

## 5. Writing flows

Node types: `message`, `ask`, `condition`, `lookup`, `summary`, `submit`, `end`. The full
reference is in `flows/flow.schema.json`, and `flows/loan_application.json` uses every type.

- **ask** `input.kind`: `text | email | number | date | choice | yesno`. Built-in parsing understands
  `25k`, `$1,250`, `today`, `31/12/2026`, option labels, and option numbers.
  Constraints: `required` (on by default), `min`, `max`, `minLength`, `maxLength`, `minDate`, `maxDate`.
  `validators`: `{type:"regex", pattern, message}` or `{type:"server", connector}`. Write regex
  patterns that work in both JavaScript and Oracle (avoid lookaheads).
- **choice** options are either fixed (`options: [{value, label}]`) or come from a **lookup list**
  in the database (`optionsFrom`). See *Lookup lists* below. `display` is `auto` (buttons for up to
  8 options, a searchable list above that), `buttons` or `list`.
- **condition** `when`: `{slot, op, value}` where op is `= != > >= < <= in empty notEmpty`, combined
  with `all`, `any` or `not`. Conditions are structured JSON rather than expressions, so there is
  no expression evaluator to secure.
- **Connectors** are registered in `FC_CONNECTORS` and have the signature
  `function f(p_payload clob) return clob`. A validator returns `{valid,message}`, a lookup returns
  `{found,slots,message}`, and a submit returns `{ok,slots,message}`. Type `REST` POSTs the same
  payload to a URL. The payload is `{sessionId, flowId, nodeId, slots, context, appUser}` (plus
  `slot` and `value` for validators and lookups), and `appItems` when the conversation captured APEX application items. `appUser` is the signed-in user, set by the server
  from the APEX session, so a connector can trust it; `context` comes from the page and can't be trusted.
- **Context variables:** values the page passes at start (the `context` attribute,
  `context="dept:P10_DEPT,emp_id:P10_EMP_ID"`). Every one is readable as `{{context.dept}}` in messages,
  prompts, conditions (`{"slot": "context.dept", ...}`), search criteria and Set values. Declare them in
  the designer's flow settings under **Context variables** (`"context": ["dept", "emp_id"]`): a declared
  name also fills the field of the same name, so `{{dept}}` works and connectors get it in `slots`.
  (A context value also fills an asked or bound field of the same name, as before.) Context comes from
  the browser: show it and search with it, but never use it to decide what a user may see.
- **Application items:** the chat region reads the APEX application items (Shared Components >
  Application Items) on the server when a conversation starts, in the user's APEX session. Nothing
  comes from the browser.
  - Each one is a context value named after the item in lower case: `{{context.g_dept_id}}` in
    messages and prompts, `{"slot": "context.g_role", ...}` in conditions, and in searches and Set
    values. Declare the name under **Context variables** to fill the field of the same name too.
  - `app_id`, `app_page_id`, `app_session` and `browser_language` are always added.
  - They win over a page value of the same name, and connectors get them again in `appItems`, next
    to `appUser`. Your PL/SQL can trust `appItems` (unlike `context`), for example to filter by
    `appItems.g_dept_id`.
  - The region's **Application Items** attribute says which: `*` (the default, also when empty) is
    every application item, leaving out names with SECRET, TOKEN, PASSWORD, KEY or CREDENTIAL; a list
    such as `G_DEPT_ID,G_ROLE`; `*,-G_INTERNAL` leaves one out; `NONE` turns it off.
  - The values are read once, at the start; a later change to an item does not reach the running
    conversation. They are kept in the conversation state and the event log, and go to the model in
    AI steps, so mark sensitive ones as personal data (`piiSlots`).
  - Your own `FC_START` process: `fc_engine.apex_start('*')` (or a list) does the same;
    `fc_engine.app_items('*')` returns the JSON for other code, and `fc_engine.start_session` takes it
    as `p_app_items`.
- **Set values node:** initialises or copies values without asking anything, in order:
  ```json
  { "id": "init", "type": "set", "assign": [
      { "slot": "status", "value": "NEW" },
      { "slot": "priority", "value": "LOW", "onlyIfEmpty": true },
      { "slot": "dept", "from": "context.dept" },
      { "slot": "title", "template": "Request from {{app_user}} for {{dept}}" },
      { "slot": "note", "clear": true } ], "next": "ask_amount" }
  ```
  `from` copies a slot, `alias.field`, `context.<name>`, `<list>.count` or `app_user`. A Set node runs
  again when the flow is replayed after an Edit, so use `onlyIfEmpty` for defaults the user may change
  later. `app_user` can't be set.
- **Menu node:** fixed options shown as buttons (pills), each leading to its own step, like a menu:
  ```json
  { "id": "main", "type": "menu", "prompt": "What can I help with?", "slot": "topic",
    "options": [
      { "value": "leave",   "label": "Apply for leave",  "next": "ask_days" },
      { "value": "payslip", "label": "Payslip question", "next": "payslip_info" },
      { "value": "admin",   "label": "Admin tools",      "next": "admin",
        "when": { "slot": "context.role", "op": "=", "value": "ADMIN" } },
      { "value": "bye",     "label": "Nothing, thanks",  "next": "end" } ] }
  ```
  The user taps a pill, or types an option's label or number. A menu is shown every time the flow
  reaches it, so a later step can loop back (e.g. an "Anything else?" menu whose "Yes" goes to `main`).
  `slot` is optional: it keeps the chosen value for `{{topic}}`, conditions and the summary. An option
  with `when` is only offered while the condition holds. Back returns to the menu; an Edit replays
  through the option chosen before.
- **Email node:** sends an email built from the answers:
  ```json
  { "id": "notify", "type": "email", "from": "no-reply@yourcompany.com",
    "to": "{{email}}", "cc": "hr@yourcompany.com", "bcc": "", "replyTo": "",
    "subject": "Your leave request for {{days}} days",
    "body": "Hi {{name}},

We received your request.

HR team",
    "attachments": ["receipt"],
    "message": "I've emailed a copy to {{email}}.", "errorMessage": "Sorry, I couldn't send the email.",
    "next": "done", "onError": "done" }
  ```
  - **APEX:** without a `connector`, FC_ENGINE queues the email with `APEX_MAIL` (`from` is then
    required). APEX sends its mail queue after the commit, through the instance's SMTP settings;
    the queue job runs every few minutes, or call `apex_mail.push_queue` to send at once. The FlowChat
    request must run in an APEX session (the APEX transport does); over ORDS, use a connector.
  - **Connector:** with `"connector": "my_mailer"`, the connector gets the usual payload plus
    `to`, `cc`, `bcc` (arrays), `replyTo`, `from`, `subject`, `body` and `attachments`
    (`[{slot, id, name, size, mimeType}]`; read the content from `FC_FILES` by `id` and `sessionId`).
    It returns `{"ok": true}` or `{"ok": false, "message": "..."}`.
  - **JavaScript engine:** pass `createEngine({ sendEmail: (msg) => ({ ok: true }) })`, or use a connector.
    The designer's Test tab sends nothing; it shows the email instead.
  - Templates take `{{placeholders}}`. Recipients are separated by commas or semicolons. Every
    address is checked, there are at most 50 recipients, and line breaks are removed from the subject
    and addresses. The body is plain text; it's also sent as HTML with the values escaped.
  - **Attachments:** list file-answer slots in `attachments`.
  - **On failure:** the user sees `errorMessage` and the flow goes to `onError`, or carries on to
    `next` when there is none. The error is in the debug log (event `email`).
  - **Edits:** an Edit that replays the flow doesn't send the email again.
  - **Spam:** a `to` filled from an answer lets anyone using the flow send that email to any address,
    so send to addresses typed by users only where that's fine (for example after a Verify step).
- **Post to Teams node:** posts a card to a Teams channel. See
  [Post to a Teams channel](#post-to-a-teams-channel-workflows-webhook) for the setup.
  ```json
  { "id": "alert_it", "type": "teams", "channel": "it_alerts", "style": "attention",
    "title": "P1 ticket {{ticket_no}}: {{title}}", "text": "Logged by {{app_user}}.",
    "facts": [ { "title": "Ticket", "value": "{{ticket_no}}" }, { "title": "Asset tag", "value": "{{asset_tag}}" } ],
    "link": "https://<host>/ords/r/<app>/tickets?no={{ticket_no}}", "linkLabel": "Open the ticket",
    "message": "I've alerted the IT channel.", "errorMessage": "I couldn't alert the IT channel.",
    "next": "created", "onError": "created" }
  ```
  - `channel` is a name in `FC_TEAMS_CHANNELS`; the workflow URL stays in the database. `style`
    colours the title: `default`, `attention` (red), `warning`, `good`, `accent` or `emphasis`.
  - Facts whose value is empty are left out (at most 20). `link` must be `https://`. A Markdown link
    typed in an answer (`[text](url)`) isn't made clickable.
  - **Connector:** with `"connector"`, the connector gets the usual payload plus `channel`, `title`,
    `text`, `facts`, `link`, `linkLabel` and `style`, and returns `{"ok": true}` or
    `{"ok": false, "message": "..."}`. Without one, FC_ENGINE calls `fc_channel.post_message`.
  - **JavaScript engine:** pass `createEngine({ postToTeams: (msg) => ({ ok: true }) })`;
    `createTeamsPoster({ channels: { it_alerts: url } })` in `tools/flowchat-cards.js` posts for real.
    The designer's Test tab posts nothing; it shows the card instead.
  - **On failure:** the user sees `errorMessage` and the flow goes to `onError`, or carries on to
    `next`. The error is in the debug log (event `teams`) and in `FC_TEAMS_CHANNELS.LAST_ERROR`.
  - **Edits:** an Edit that replays the flow doesn't post again.
  - **Time:** the post happens during the turn, so the chat waits for Teams (usually under a
    second, at most 10 seconds). In a Teams outgoing-webhook conversation (5-second limit) that counts.
- **REST call node:** calls a REST API and puts parts of its JSON answer into fields:
  ```json
  { "id": "get_rate", "type": "rest", "endpoint": "fx_rates", "method": "GET",
    "path": "/rates/{{currency}}", "query": { "amount": "{{amount}}" },
    "map": { "rate": "$.rate", "rate_date": "$.date", "first_bank": "$.sources[0].name" },
    "statusSlot": "rate_status",
    "message": "Today's rate is {{rate}}.", "notFoundMessage": "I don't know {{currency}}.",
    "errorMessage": "The rate service isn't answering. Please try later.",
    "next": "ask_amount", "onNotFound": "ask_currency", "onError": "manual_rate" }
  ```
  - **Endpoints are registered, not written in the flow.** `endpoint` is an id in
    `FC_REST_ENDPOINTS`, which holds the base URL, the allowed methods (default `GET` only), an APEX
    Web Credential for the key, headers sent on every call, the timeout and the largest response.
    So a flow (or whoever can publish one) can't send data to a host you haven't registered, and no
    key is ever in a flow:
    ```sql
    insert into fc_rest_endpoints (endpoint_id, base_url, allowed_methods, credential_static_id, description)
    values ('fx_rates', 'https://api.example.com/v1', 'GET', 'FX_API_KEY', 'Exchange rates');
    ```
  - **The call:** `path` is added to the base URL and must start with `/` or `?`. Values in
    `{{placeholders}}` in the path and `query` are URL-encoded, including `/` and `.`, so an answer
    can't change the path. `headers` adds headers from templates; `Authorization`, `Cookie`, `Host`
    and the like are refused (put them on the endpoint). `body` (not for GET) is a JSON template:
    `"{{amount}}"` on its own keeps the answer's type (a number stays a number, a Repeat list stays a
    list), and other strings are filled in as text.
  - **The answer:** `map` puts values into fields by JSON path (`$.a.b`, `$.items[0].id`, or `$` for
    all of it); a missing path clears the field. Mapped fields update bound page items like any
    answer. `statusSlot` gets the HTTP status.
  - **Routing:** 2xx goes to `next`. 404 goes to `onNotFound` when it's set. Any other status, a
    timeout, a response that's too big, or a refused call shows `errorMessage` and goes to
    `onError`; without `onError` the conversation ends as failed.
  - **Edits:** when an Edit replays the flow, a GET runs again quietly with the new answers, and
    other methods are not repeated.
  - **Debug:** the debug log gets an event `rest` with the method, path, status, time and the mapped
    field names, never the response body.
  - **APEX:** FC_ENGINE calls `APEX_WEB_SERVICE.MAKE_REST_REQUEST` with the endpoint's Web Credential
    and wallet. The database needs a network ACL for the host, and an https host needs a wallet (the
    endpoint's `WALLET_PATH`, or the instance wallet in APEX), as for the Agent's model provider:
    ```sql
    begin
      dbms_network_acl_admin.append_host_ace(
        host => 'api.example.com',
        ace  => xs$ace_type(privilege_list => xs$name_list('http'),
                            principal_name => 'APEX_230200', principal_type => xs_acl.ptype_db));
    end;
    /
    ```
  - **JavaScript engine:** pass `createEngine({ restEndpoints: { fx_rates: { baseUrl, methods: ['GET'],
    headers: { Authorization: 'Bearer ...' }, timeoutMs: 20000 } } })` (it uses `fetch`, or
    `options.fetch`), or `rest: (req) => ({ status, body })` to make the call yourself. Keep keys on
    the server: in the browser demo anyone can read them.
  - **Designer:** the endpoint field lists `FC_REST_ENDPOINTS` (database mode) and checks the
    method against it. The Test tab never calls the API: each REST call node answers with a mock
    (`{"status": 200, "body": {...}}`, with buttons for 404, 500 and a timeout).
- **Workflow node:** starts an APEX workflow (APEX 23.2+), typically an approval, once the chat
  has collected what it needs:
  ```json
  { "id": "approve", "type": "workflow", "workflow": "LEAVE_APPROVAL",
    "parameters": { "P_EMP_ID": "{{context.emp_id}}", "P_START": "{{start_date}}", "P_DAYS": "{{days}}" },
    "detailKey": "{{request_id}}", "resultSlot": "workflow_id",
    "message": "Your request is on its way for approval (reference {{workflow_id}}).",
    "errorMessage": "Sorry, I couldn't start the approval.", "next": "done", "onError": "manual_form" }
  ```
  - **How it starts:** FC_ENGINE calls `APEX_WORKFLOW.START_WORKFLOW` in the application the chat runs
    in (or `applicationId`), as the signed-in APEX user, inside the chat turn's transaction (a
    failure is rolled back to savepoint `fc_wf`). The flow names the workflow by its **Static ID**,
    so the browser can't start any other one.
  - **Parameters:** `{STATIC_ID: "template"}`, filled in from the answers. An ISO date
    (`2026-12-01`, which is how date answers are stored) is passed with format mask `YYYY-MM-DD`; set
    another per parameter with `"formatMasks": {"P_START": "DD-MON-YYYY"}`. Every required workflow
    parameter must be listed, or the start fails.
  - **Detail primary key** (`detailKey`): the row the workflow's Additional Data reads, for example
    the id a Submit just created.
  - **Result:** the new workflow id goes into `resultSlot`. Then `next`.
  - **Failure** (an unknown static id, a missing parameter, an error raised while starting): the
    chat shows `errorMessage`, or for `raise_application_error` codes -20000 to -20999 the raised
    text without `ORA-` codes, and goes to `onError`. Without `onError` the conversation ends as
    failed. Other errors go to the APEX debug log.
  - **Replays:** editing an earlier answer never starts the workflow again.
  - **Order:** put it after the Submit that saves the request, so the workflow's detail row exists,
    and use the submit's result (`{{request_id}}`) as the detail key.
  - **JavaScript engine:** pass `startWorkflow: (req) => ({ workflowId })`, where
    `req = {workflow, applicationId, parameters: [{name, value, formatMask}], detailKey, appUser, ...}`.
  - **Designer:** the **Workflow** palette item edits the static ID, parameters, detail key and the
    workflow id field. The Test tab never starts a workflow: each Workflow node answers with a mock
    (`{"workflowId": 1001}`, with buttons for a failure and a raised message).
- **Signed-in user:** `{{app_user}}` is built in and works in any message, prompt or condition
  (`{"slot": "app_user", "op": "=", "value": "ADMIN"}`) with no field or binding. In APEX, FC_ENGINE
  fills it from the APEX session (`APP_USER`), so the browser can't change it. A slot or context value
  named `app_user` never overrides it, and the designer reserves the name. With the JavaScript engine,
  pass `createEngine({ appUser: 'JSMITH' })` (or a function) from your server's authentication. The
  designer's Test tab uses your own APEX user, or `TEST_USER` outside APEX.

### Lookup lists (choice options from the database)

Instead of typing the options into the flow, point a choice at a list registered in `FC_LOVS`:

```json
{ "id": "ask_country", "type": "ask", "slot": "country", "prompt": "Which country do you live in?",
  "input": { "kind": "choice", "optionsFrom": "countries", "display": "list" }, "next": "ask_branch" },
{ "id": "ask_branch", "type": "ask", "slot": "branch", "prompt": "Which branch should handle your application?",
  "input": { "kind": "choice", "optionsFrom": "branches", "optionsParams": { "country": "country" } }, "next": "..." }
```

Register each list once, on the server:

```sql
insert into fc_lovs (lov_id, lov_type, query, description)
values ('branches', 'SQL',
        'select branch_id, branch_name from fc_demo_branches where country_code = :COUNTRY order by branch_name',
        'Branches in one country');
```

- **SQL lists:** the first two columns are the value and the label; at most 500 rows are used.
  Binds: `:APP_USER`, `:FC_VERIFIED`, and one `:NAME` per entry in `optionsParams`
  (`{"country": "country"}` binds the answer `country` as `:COUNTRY`). The value of a parameter can be
  any answer or a loaded record field (`app.country`).
  **PLSQL lists:** `lov_type = 'PLSQL'`, `target` = `function f(p_payload clob) return clob`, which receives
  `{"lov", "params", "appUser", "verified", "context"}` and returns `[{"value", "label"}]`.
- The flow only names the list. The SQL never reaches the browser, and parameters are always bound,
  never concatenated.
- Lists are read again on every turn, so they are always current. A list whose parameters aren't all
  answered yet has no options.
- The server checks every answer against the list, and checks again before submit.
- **Depends on an earlier answer:** if that answer changes (Back, or Edit from the summary) and the
  saved choice is no longer offered, the question is asked again with `staleMessage`.
  `emptyMessage` is shown when a list has no options.
- Works the same for **Change fields** fields (`fields[].input.optionsFrom`). Record fields show their label.
- **In the designer:** set the answer type to *Choice*, then *Options come from: A lookup list*. Pick
  the list and map each parameter to an earlier answer. In database mode the designer reads `FC_LOVS`,
  so it lists the parameters each SQL list needs and flags unknown lists or missing parameters. The
  Test tab then uses the real options. In the standalone designer, the Test tab uses test options that
  you can edit (a row field named like a parameter, for example `"country"`, filters by it).
- **JavaScript engine / Node:** pass `lovs: { id: (req) => [{value, label}] }` to `createEngine`
  (`req` = `{lov, params, context, verified}`; it may return a Promise). See `demo/demo-lovs.js`.

The `loan_application` sample now asks for a country, using a searchable list of 13 countries, and then
a branch in that country, filtered by `:COUNTRY`.

Built-in conversation behaviour:
- **Back:** returns to the previous question.
- **Start over:** clears everything and starts again.
- **Edit from the summary:** after the change, the flow is replayed. Branches are re-evaluated,
  any newly required question is asked, and questions you've already answered are skipped. So are
  optional questions you skipped: they aren't asked again.

## 6. Search and update flows

`flows/update_application.json` is a complete example: ask for an email (and optionally a
reference), find the application, change some fields, review the changes, and save.

### Data sources (server-side registry)

A flow never contains table names or SQL. It names a **data source**, which an administrator
defines in `FC_DATA_SOURCES` and `FC_DATA_SOURCE_FIELDS` (see `db/06_demo_data_source.sql`):

| Column | Meaning |
|---|---|
| `source_type` | `TABLE` (no code: FC_DATA builds bound SQL from the registered columns) or `PLSQL` (your own search/get/update functions) |
| `object_name`, `key_column` | table or view, and its unique key |
| `version_column` | optional NUMBER column, incremented on every update and used to detect conflicts. Without it, the original values of the changed columns are compared instead |
| `row_filter` | trusted SQL predicate added to every search, get and update, e.g. `t.email = lower(:APP_USER)`. `:APP_USER` is bound to the signed-in APEX user |
| field `searchable` / `search_ops` | which fields can be searched, and with which of `eq, starts, contains, gte, lte` |
| field `updatable` | the server-side whitelist. A field that isn't updatable here can't be changed, whatever the flow says |
| field `mask` | `last4` shows only the last 4 characters on search result cards |

### New node types

- **findRecord**: builds criteria from captured slots and searches the source.
  - No match goes to `notFound`.
  - One match is loaded straight away (`autoPick`).
  - Several matches show result cards to pick from (`card.title` and `card.subtitle` use the row's masked values).
  - More than `maxResults` matches goes to `tooMany`.
  - The loaded record's fields are then available as `{{as.field}}`, in conditions, and in bindings such as `"app.phone": {...}`.
  - **The signed-in user's records** (`"byRowFilter": true`, no `criteria`): nothing is asked; the data
    source's `row_filter` alone picks the rows, for example `upper(t.username) = upper(:APP_USER)`.
    `:APP_USER` is bound by the database from the APEX session, so the browser can't change whose
    records are found. One row loads straight away; several show the pick cards; none goes to
    `notFound`. The server refuses a search with no criteria on a source without a row filter, so it
    can never return the whole table. A PL/SQL source's search function is called with empty
    `criteria` and must limit the rows itself (`appUser` is in the payload). In the designer: Find record
    → **Find: The signed-in user's records**.
- **changeFields**: shows the record's current values and a chip for each field. The user edits any
  number of fields, and each one is validated exactly like an Ask (`input`, `validators`). Use
  `editableWhen` to lock a field conditionally, for example the amount once the status isn't `NEW`.
  **Done** goes to `done`, or to `noChanges` if nothing changed.
- **summary** with `"mode": "changes"` shows only the changed fields as old → new, each with Edit.
- **Leaving a step out of the summary:** `"inSummary": false` on an Ask or Repeat (designer: Ask →
  Advanced → **Show in the summary**) keeps it off the summary, for example a "which trip?" picker. It
  still counts as answered. The trip_booking sample uses it.
- **Information notes:** `"note"` on an Ask, a Menu, or a Repeat or Change fields field shows a box
  above the answer while that question is open, for example
  `"note": "Use the name exactly as it appears on your passport."`. `"noteStyle"` is `info` (the
  default), `tip` or `warning`. `{{field}}` placeholders are filled in, and hidden answers stay masked.
  A note that comes out empty isn't shown. The note isn't a chat message, so it doesn't stay in the
  history once the question is answered. Designer: **Note** and **Note style** under the question;
  nodes with a note show a "Note" chip. The trip_booking sample has three.
- **saveChanges**: re-validates every changed field and checks it's editable and updatable, then
  updates only those columns, guarded by the version. Its exits:
  - `saved`: the update succeeded.
  - `conflict`: someone else changed the record. The latest version is reloaded with the user's
    edits applied on top, so routing back to the review shows the new diff.
  - `forbidden`: the field or row isn't allowed.
  - `error`: anything else, including a database error during the update (a trigger, a constraint,
    a PLSQL source that raises). Only that save is undone (savepoint `fc_save`) and the conversation
    carries on. For `raise_application_error` codes -20000 to -20999 the user sees the first line of
    the message without its `ORA-` prefix (no `ORA-06512` lines); other errors show
    "Sorry, the changes could not be saved." and go to the APEX debug log.

  Every save writes the before and after values to `FC_EVENTS`, plus the message when it failed.

### Verify step (one-time code) for public pages

On a page without login there is no `:APP_USER`, so a row filter can't limit people to their own
records: anyone who typed someone else's email could open their application. Put a **Verify** step
between the question that captures the email (or phone) and **Find record**.
`flows/update_application_public.json` shows the pattern.

```json
{ "id": "verify_email", "type": "verify", "slot": "email", "channel": "email", "connector": "send_code",
  "codeLength": 6, "ttlMinutes": 10, "maxAttempts": 3, "maxResends": 2,
  "verified": "ask_ref", "failed": "locked" }
```

- The engine generates the code with `DBMS_CRYPTO` and keeps only a salted SHA-256 hash in the session.
  The code itself is never in a turn, never in the session state, and never written to `FC_EVENTS`.
  The user's answer is logged there as `(one-time code, not logged)`.
- The node's **connector** delivers it. It receives the usual payload plus
  `{"channel", "to", "code", "ttlMinutes"}` and returns `{"ok": true}` or `{"ok": false, "message": "…"}`.
  The demo connector `fc_demo_verify.send_code` writes to `FC_DEMO_OUTBOX` instead of sending
  (`select * from fc_demo_outbox order by msg_id desc`); its comments show the `APEX_MAIL` call to use instead.
- Wrong codes count down (`maxAttempts`). Expired codes are replaced automatically. **Send a new code**
  is offered under the input (`maxResends`), and the previous code stops working. Running out of
  attempts or resends, or a failed send, goes to `failed` (or ends the conversation as failed).
- Verification is tied to the value: changing the email afterwards (Back, or Edit) needs a new code.
  Back skips over a Verify step that has already passed.
- **Two locks on the data:**
  1. On Find record, set `"requireVerified": "email"`. The engine refuses to search unless that answer
     passed verification with its current value. The designer also checks there's a required
     *equals* criterion on it.
  2. On the data source, bind the verified value in the row filter:
     `upper(t.email) = upper(:FC_VERIFIED)` (see `loan_apps_public` in `db/10_verify_demo.sql`).
     `:FC_VERIFIED` is null until the conversation passes a Verify step, so nothing is visible before then,
     even if a flow is misdesigned. PLSQL sources get the same value as `"verified"` in their payload.
- In the designer, the **Test** tab shows each code in a pop-up message, because nothing is sent.
  Data sources whose row filter uses `:FC_VERIFIED` return no sample rows in the Data tab, because
  nothing is verified there.

**Upgrading an existing install:** from the `db` folder run `@upgrade_phase_d.sql`. It creates
`FC_LOVS` (and the demo table `FC_DEMO_BRANCHES`), re-creates the packages, adds the demo connector,
data source and lookup lists, and publishes `update_application_public` and a new version of
`loan_application`, which now asks for a country and a branch. Tables and data are kept, and the
script is safe to re-run. Then upload the new `flowchat.js` and `designer.js` (APEX static files), and add
`update_application_public` to a page without authentication the same way as the other flows.

**Security:** record keys never reach the browser. Search results are sent as opaque tokens
(`r1`, `r2`) that the engine maps back to keys on the server, so users can't reach other rows
by tampering with ids.

Turn-protocol additions:
- `await.type` can now be `pick` (`items: [{token, title, subtitle}]`) or `fieldMenu`
  (`fields: [{field, label, display, changed, editable, reason}]`). When editing a single field it's an
  `ask` with `sub: true`.
- New input payloads: `{"pick": "r1"}`, `{"pick": null}`, `{"field": "phone"}` and `{"command": "done"}`.
- Choice inputs arrive with their `options` already resolved (lookup lists included); `optionsFrom` and
  `optionsParams` are not sent. `display: "list"` (or more than 8 options) makes the widget show a
  searchable list instead of buttons.
- Verify step: an `ask` with `secret: true` (the widget echoes dots instead of the code), input hints
  (`inputMode`, `autocomplete: "one-time-code"`, `maxLength`) and `actions: [{command: "resend", label}]`,
  which the widget shows as links. Input `{"command": "resend"}` sends a new code.
- New message types: `record`, a read-only card, and `changes`, the old → new card.

## 7. Phase E: versions, resume, debugging, PII, line items, bulk updates, files

**Upgrading an existing install:** from the `db` folder run `@upgrade_phase_e.sql`. It lets
FC_EVENTS hold debug rows, creates `FC_FILES`, re-creates the packages and publishes the
`expense_claim` sample. Tables and data are kept and it is safe to re-run. Then upload the new
`flowchat.js`, `flowchat-engine.js` and `designer.js`.

### Pin a flow version

```html
<flow-chat flow="loan_application" version="3" transport="apex"></flow-chat>
```
Without `version` the latest published version is used. The APEX transport sends it as `x03`, REST as
`"version"` in the body, and `fc_engine.start_session` takes it as `p_version`. A conversation always
stays on the version it started with.

Publishing a new version retires the older ones, so only one version is published at a time.
- **Chat region plug-in:** the region's **Version** runs while it is published. Once it is retired
  (or if it is still a draft, or does not exist), the active published version runs instead and the
  page keeps working; with APEX debug on, the region logs which version it used.
- **Your own `FC_START` process, REST or `fc_engine.start_session`:** a pinned version must be
  published, otherwise the start fails with "Version 3 of flow … is not published".

### Resume after a page reload

```html
<flow-chat flow="loan_application" transport="apex" resume="session"></flow-chat>
```
- `resume="session"` keeps the session id and transcript in `sessionStorage` (cleared when the
  tab closes); `resume="local"` uses `localStorage` (kept until the conversation ends, at most a day).
- On load the widget redraws the transcript and sends `{"command": "resume"}`. The engine answers with
  "Welcome back…" (the flow's `resumeText`), asks the current question again and re-sends every value,
  so the page's fields are filled in again. Nothing in the conversation changes.
- If the conversation has expired, finished, or belongs to another APEX session, the widget silently
  starts a new one.
- **Chat region plug-in:** a resumed conversation must be on the version a new one would get: the
  region's **Version** while it is published, otherwise the active version. After you publish a new
  version (or change the pinned one), a saved conversation on the old version is dropped on the next
  reload and a new one starts on the current version. Conversations already open in a page carry on
  on their version until they end or the page is reloaded. The browser storage holds the transcript as the user saw it, so leave `resume`
  off on shared computers if answers are sensitive.

### Debug logging

- Tick **Debug logging** in the designer's flow settings (`"debug": true`), or run
  `fc_engine.set_debug(true)` in a database session (for a test script).
- Every step, branch, skip, connector call (payload, response, milliseconds), search and bulk update
  is written to `FC_EVENTS` with `direction = 'DBG'`. A failed turn is rolled back, but its error is still
  logged as a DBG row. When APEX debug is on, the same events go to the APEX debug log.
- One-time codes and file contents are never logged; PII values are masked (below).
```sql
select event_id, node_id, json_value(payload, '$.event') event, payload
  from fc_events where session_id = :sid and direction = 'DBG' order by event_id;
```
- The JavaScript engine calls `createEngine({ onDebug: (event) => ... })`. The designer's Test tab
  shows the events under the session state when the flow has debug on.

### PII masking in FC_EVENTS

- Mark a question **In logs: Redact it** (`"pii": true`) or **Show only the last 4 characters**
  (`"pii": "last4"`). The same setting exists on Change fields fields and Repeat item fields. Values set
  by a lookup or page context go in the flow's **PII answers** (`"piiSlots": ["ssn"]`); a page context
  value is named `context.<name>` (`"piiSlots": ["context.emp_id"]`).
- Every FC_EVENTS row (IN, OUT, DBG and the update audit) has those values replaced by `[redacted]`
  or `••••1234`, wherever they appear: the answer itself, the summary, messages that repeat it, record
  values. The input that sets a PII answer is logged as `[redacted]`.
- The chat, the session state (`FC_SESSIONS.STATE`, needed to run the conversation) and connector
  payloads still hold the real values. Purge sessions with `fc_engine.purge_expired`. To hide a
  value in the chat too, use **On screen** (below).

### Hidden answers (masked while typing)

For values nobody should see over the user's shoulder: SSN, card or account numbers, IBANs, PINs.

- In the designer, set **On screen** on an Ask node, a Change fields field or a Repeat item field
  (text, email and number answers): **Hide it** (`"redact": true`) or **Hide it, show the last 4 in
  the chat** (`"redact": "last4"`). For an agent output, tick **Hide on screen**. The node shows a
  **Hidden** chip.
- **While typing** the box shows dots. It isn't spell-checked, autocorrected or offered to password
  managers, and the text can't be copied out of it. An eye button lets the user check what they
  typed; it hides again when the answer is sent. Untick **Let the user reveal what they typed**
  (`"allowReveal": false`) for values that must never be shown, such as PINs.
- **In the chat** the answer bubble shows `••••••••` or `•••• 6789`, and so does every later message,
  summary, record card and field menu that would contain the value (`{{ssn}}` included). The saved
  transcript (Keep Conversation) holds only the masked text. Going back to the question doesn't
  prefill the old value: the user types it again.
- **In logs** a hidden answer is always PII, so FC_EVENTS masks it with no extra setting.
- **Not masked:** connectors, validators, the save to the data source and page items bound with
  `bindings` get the real value, which is the point. In the browser-only setup (JS engine, no
  database) the engine's state, including the value, lives in the page; for sensitive fields use the
  database engine, where the browser only keeps a session id.
- Values shorter than 3 characters are masked in the answer bubble but not inside other messages.

### Repeat: line items and child rows

```json
{ "id": "lines", "type": "repeat", "slot": "lines", "label": "Expenses", "itemLabel": "expense",
  "min": 1, "max": 10, "itemTitle": "{{description}} ({{amount}})",
  "fields": [
    { "field": "description", "prompt": "What was expense {{n}} for?", "input": { "kind": "text" } },
    { "field": "amount", "prompt": "How much was {{description}}?", "input": { "kind": "number", "prefix": "$" } }
  ], "next": "review" }
```
- The questions are asked in order for each item, validated like Ask nodes (validators included).
  Then the widget shows the items with **Edit**, **Remove**, **Add another** and **Done**.
- **Changing an item (Edit):** shows the item's fields with their values. The user taps a field, its
  current value is pre-filled (**Keep current** leaves it), the new value is validated like a new one,
  and changed fields are marked. **Save** puts the item back in place; Back from the field list drops
  the changes. `"allowEdit": false` turns Edit off. Labels: `editLabel`, `saveLabel`; per field
  `editPrompt`; messages `prompts.editing`, `prompts.updated`, `prompts.unchanged`, `prompts.editAgain`.
- The slot holds `[{"description": "Taxi", "amount": 42.5}, …]`, which is what the Submit connector
  receives. `{{lines}}` shows the number of items and `{{lines.count}}` works in conditions.
- Back inside an item returns to its previous question, or drops the unfinished item. The summary lists
  the items with Edit, which reopens the list. `min` items are re-checked before submit.
- **Updating existing child rows:** let a lookup connector return the current rows into the slot, each
  with its key, e.g. `{"stops": [{"stop_id": 11, "city": "Berlin", "nights": 2}, …]}`. Keys that
  aren't fields of the Repeat (`stop_id`) stay on the row through Edit, so the Submit connector can
  update rows that have a key, insert rows without one (added in the chat), and delete keys that are
  gone (removed in the chat):
  ```sql
  for i in 0 .. l_rows.get_size - 1 loop
    l_r := treat(l_rows.get(i) as json_object_t);
    if l_r.has('stop_id') then
      update trip_stops set city = l_r.get_string('city'), nights = l_r.get_number('nights')
       where stop_id = l_r.get_number('stop_id') and trip_id = l_trip_id;
    else
      insert into trip_stops (trip_id, city, nights) values (l_trip_id, l_r.get_string('city'), l_r.get_number('nights'));
    end if;
  end loop;
  -- then delete this trip's stops whose stop_id is not in l_rows
  ```
  Always check in the connector that each key belongs to the record being saved (`trip_id` above), since
  the rows come back from the browser.

### Bulk update

```json
{ "id": "close_old", "type": "bulkUpdate", "source": "loan_apps",
  "criteria": [{ "field": "status", "op": "eq", "slot": "old_status" }],
  "set": { "status": { "value": "CLOSED", "label": "Status" } },
  "maxRows": 50, "card": { "title": "{{reference}}" },
  "done": "finished", "none": "nothing", "cancelled": "nothing" }
```
- Searches like Find record (criteria or `byRowFilter`), then shows "This will set Status = CLOSED on
  12 records" with the first 10 and a red **Update 12** button. Nothing changes until the user confirms.
- Each record is then read again and updated with its own version through FC_DATA, so the updatable
  whitelist, the row filter and conflict detection apply to every row. The keys never reach the browser.
- More than `maxRows` matches (at most 500) goes to `tooMany`. Rows that fail (changed meanwhile,
  not allowed) are counted, and `partial` (or `done`) follows. The result goes to FC_EVENTS, with the
  key, result and message of up to 20 failed rows.
- Each row is updated under its own savepoint (`fc_bulk_row`): a row whose update raises (a trigger,
  a constraint) is undone and counted as failed, and the other rows are still saved. The first
  failure message (an application error's text, or a PLSQL source's `message`) is added to the
  default partial text, and a custom `prompts.partial` can show it as `{{failReason}}`.
- New values come from `{"value": …}` or an earlier answer `{"slot": "new_status"}`.

### File answers

```json
{ "id": "ask_receipt", "type": "ask", "slot": "receipt", "prompt": "Please attach your receipt.",
  "input": { "kind": "file", "accept": [".pdf", "image/*"], "maxSizeKb": 5120 }, "next": "review" }
```
- The widget shows **Choose file** with drag and drop, checks type and size, and sends the file
  base64-encoded (in `p_clob_01` with the APEX transport). The server checks the decoded size, the
  extension and the declared type again.
- The content goes to `FC_FILES`; the answer is `{"id", "name", "size", "mimeType"}`. A Submit connector
  reads the content with `where file_id = :id and session_id = :sessionId` (see `fc_demo_expenses`).
  Files are deleted with their session, and a replaced answer deletes the old file.
- The type check trusts the browser's file name and declared type. Scan files before using them.
- JavaScript engine: pass `files: { save(file) -> id, remove({sessionId, fileId}) }`, or use the
  default memory store and `engine.getFile(sessionId, fileId)`.

Turn-protocol additions: `await.type` can be `listMenu` (`items: [{index, title}], canAdd, canDone,
addLabel, doneLabel`) or `confirm` (`confirmLabel, cancelLabel, danger`); an `ask` inside a Repeat has
`item: n`; message type `list` is a read-only list card. New inputs: `{"command": "resume"}`,
`{"command": "add"}`, `{"command": "remove", "index": 0}`, `{"command": "confirm"}`, `{"command": "cancel"}`
and `{"file": {"name", "mimeType", "data"}}`.

## 8. Agent node (AI)

An **Agent** step works toward a goal with a language model. It asks the user questions, calls the
tools and skills you allow, and then fills fields, hands off to another step, or gives up. The loop
runs inside FC_ENGINE, so APEX session security, row filters, `app_user` and logging all apply.

```json
{ "id": "leave_agent", "type": "agent", "provider": "corp_gpt_oss",
  "goal": "Help {{app_user}} apply for leave: check their balance and the policy, then collect the leave type and days.",
  "intro": "Let me help you with your leave request.",
  "inputs": ["context.emp_id"], "tools": ["get_leave_balance", "book_leave"], "skills": ["leave_policy"],
  "outputs": [ { "name": "leave_type", "label": "Leave type", "kind": "choice", "options": ["annual", "sick"] },
               { "name": "start_date", "label": "First day", "kind": "date" },
               { "name": "days", "label": "Days", "kind": "number", "min": 0.5, "max": 30 } ],
  "exits": [ { "name": "payslip", "description": "the user asks about payslips", "next": "payslip_menu" } ],
  "limits": { "maxSteps": 20, "maxQuestions": 10, "maxCallsPerTurn": 4 },
  "next": "review", "onError": "manual_form" }
```

**How it talks and finishes.**
- **Questions:** the model asks with `ask_user`. FlowChat renders the question (text, number, date,
  email, yes/no, or choice pills) and checks the answer with the same parsing and limits as an Ask
  node. A plain reply from the model is shown, and the user's free-text answer goes back to it.
- **Files:** `ask_user` with kind `file` (or a question for a `file` output) shows the upload
  button. The file is stored like an Ask node's (FC_FILES), and the model gets only its id, name,
  size and type. A `file` output is filled only by the user's upload, never by the model.
- **Picking a record:** `pick_record` runs one of the node's SEARCH tools and shows the rows as
  pick cards, with **None of these** at the end. The row values stay on the server; the model gets
  the row the user picked (or `null`). Card text comes from the tool's `TITLE_TEMPLATE` and
  `SUBTITLE_TEMPLATE` (e.g. `{{last_name}}, {{first_name}}`), else its first three values.
- **Showing data:** `show_card` runs a read-only tool that has a card layout (see **Cards** below) and
  shows the result as a card. FlowChat fills the card from the tool's data, so the model never retypes it.
- **Formatting:** bold, italics, lists, headings and tables in the model's text are displayed. HTML in a
  reply stays text, and links are shown as text, not made clickable.
- **`set_field`:** fills one output straight away (checked like an answer), so the APEX page item
  updates while the conversation goes on. `finish` still ends the task.
- **`finish`:** each output is checked like an answer (type, options, min/max). A bad value goes back
  to the model to fix. Valid outputs become ordinary fields: they're shown in the Summary, can be
  edited there (Edit asks for that one field directly; the agent isn't run again), and are sent
  to Submit.
- **Other endings:** `handoff` follows an exit. `give_up`, a model error or a limit goes to
  `onError`; without it the conversation ends as failed.

**The two ways of writing data:**
- **Agent gathers, flow commits** (recommended): connect `next` to a Summary and a Submit node.
- **Agent writes:** give it a tool with `IS_WRITE = 'Y'`. FlowChat shows a confirmation card
  (Confirm / Cancel) before the tool runs, and the model can't skip it. Set `NEEDS_CONFIRM = 'N'`
  only for harmless writes.

### Set up a model provider (APEX 23.2: direct REST, no APEX_AI)

1. **Serve the model** on an OpenAI-style endpoint (`/v1/chat/completions`), for example vLLM or
   Ollama. Turn on tool calling (in vLLM, `--enable-auto-tool-choice` with the tool-call parser
   for that model family).
2. **Allow the host** (as ADMIN):
   ```sql
   begin
     dbms_network_acl_admin.append_host_ace(host => 'llm.corp.local', lower_port => 443, upper_port => 443,
       ace => xs$ace_type(privilege_list => xs$name_list('http'), principal_name => 'APEX_230200',
                          principal_type => xs_acl.ptype_db));
   end;
   /
   ```
3. **Certificates:** put the corporate root CA (and, for mutual TLS, the client certificate) in an
   auto-login Oracle wallet. Set the provider's `WALLET_PATH` (e.g. `file:/u01/wallets/llm`), or
   leave it null to use the APEX instance wallet.
4. **API key:** create an APEX **Web Credential** (Workspace Utilities > Web Credentials):
   - type *HTTP Header*, name `Authorization`, secret `Bearer <key>`;
   - *Valid for URLs* set to the base URL.

   Put its static id in `CREDENTIAL_ID`. The key never appears in a flow or in FlowChat tables.
5. **Register the provider:**
   ```sql
   insert into fc_ai_providers (provider_id, base_url, model, credential_id, wallet_path, tool_mode, description)
   values ('corp_gpt_oss', 'https://llm.corp.local/v1', 'openai/gpt-oss-120b', 'LLM_API_KEY', null, 'native',
           'GPT OSS 120B');
   ```
   - Other columns: `TEMPERATURE` (0.2), `MAX_TOKENS` (1024), `TIMEOUT_SECS` (120), and
     `EXTRA_HEADERS` (JSON, e.g. a gateway's tenant header).
   - **`TOOL_MODE = 'json'`** is for a model whose tool calling is unreliable on your server. The
     engine then asks for one JSON object per reply and parses it itself.

**Which model:** start with GPT OSS 120B or Llama 3.3 70B in `native` mode. Gemma 4 26B/31B work
well for small toolsets (5–8 tools); if their tool calls misbehave on your server, register them with
`TOOL_MODE = 'json'`.

### Cards

Give a read-only tool a card, and agents that list the tool can show its result as a card.

**In the designer:** select the Agent node, tick the tool under *Tools it may use* and click **+ Add card**.
Paste an example of the tool's result to see a preview. **Save card** writes to the tool in the database, so
every agent that uses the tool gets the card at once; the flow itself doesn't change.

**In SQL:** set the layout in `FC_AI_TOOLS.CARD` (JSON):

```sql
update fc_ai_tools
   set card = '{"title":"Days left in {{year}}","layout":"stats","from":"remainingDays"}'
 where tool_id = 'get_leave_balance';
update fc_ai_tools
   set card = '{"title":"Your leave requests","layout":"list","from":"requests",
                "itemTitle":"{{leaveType}}, {{days}} days","itemSubtitle":"From {{firstDay}}, {{reference}}",
                "badge":"status","badgeStyles":{"BOOKED":"good","SUBMITTED":"warning","REJECTED":"bad"}}'
 where tool_id = 'list_my_leave';
commit;
```

| Property | Meaning |
|---|---|
| `layout` | `stats` (big numbers), `facts` (label and value), `list` or `table`. Default: `list` for rows, else `facts` |
| `title` | Text over the result's own values. Default: the tool id |
| `from` | Where the data is in the result, e.g. `requests` or `data.items`. Default: `rows` (SEARCH), `options` (LOV), else the whole result |
| `fields` | `stats`, `facts` and `table`: what to show, `"name"` or `{"label": "Days", "value": "{{days}} days"}`. Default: every plain value |
| `itemTitle`, `itemSubtitle` | `list`: text over each row's values. Default: `TITLE_TEMPLATE` and `SUBTITLE_TEMPLATE` |
| `badge`, `badgeStyles` | `list`: the field shown as a label on the right, and its color by value (`good`, `warning`, `bad`) |

- `{}` is enough for an automatic layout. Dates show as 21 Dec 2026, and `firstDay` or `first_day` as "First day".
- At most 20 rows and 6 columns are shown ("and 3 more").
- Tools that change data never run through `show_card`.
- In Teams, the Windows client and `FC_CLIENT`, a card appears as a title with labels and values.
- The model chooses when to show a card. If it keeps writing the data itself, say so in the node's goal:
  "Show the balance with show_card."

### Tools and skills

```sql
insert into fc_ai_tools (tool_id, tool_type, target, description, parameters)
values ('get_leave_balance', 'CONNECTOR', 'leave_balance', 'Leave balance (days) of an employee by type',
        '{"type":"object","properties":{"emp_id":{"type":"string"}},"required":["emp_id"]}');
insert into fc_ai_tools (tool_id, tool_type, target, description, parameters, is_write, confirm_text)
values ('book_leave', 'CONNECTOR', 'book_leave', 'Book leave for the signed-in user',
        '{"type":"object","properties":{"leave_type":{"type":"string"},"start_date":{"type":"string"},"days":{"type":"number"}}}',
        'Y', 'Book {{days}} days of {{leave_type}} leave from {{start_date}}?');
insert into fc_ai_skills (skill_id, name, description, content)
values ('leave_policy', 'Leave policy', 'Rules for annual and sick leave', 'Annual leave needs two weeks notice ...');
```

**Tool types:**
- **CONNECTOR** gets the usual connector payload (`slots`, `context`, `appUser` from the APEX
  session) plus `tool` and `args`.
- **LOV** returns the options of an FC_LOVS list; `args` are its parameters.
- **SEARCH** searches an FC_DATA source. Its row filter applies; `args` are `{field: value}` or
  `{"criteria": [...]}`, and at most `MAX_ROWS` rows (up to 50) come back. The model can also hand
  a SEARCH tool to `pick_record` so the user picks the row:
  ```sql
  insert into fc_ai_tools (tool_id, tool_type, target, description, parameters, title_template, subtitle_template)
  values ('find_employee', 'SEARCH', 'employees', 'Find employees by name',
          '{"type":"object","properties":{"last_name":{"type":"string"}}}',
          '{{last_name}}, {{first_name}}', '{{department}}');
  ```
- **REST** calls an endpoint from `FC_REST_ENDPOINTS` (`TARGET`), with the same rules as the REST
  call node: registered host, Web Credential, allowed methods, URL-encoded values, no
  `Authorization` header from the request. `REQUEST` is the request template, and its
  `{{placeholders}}` are the model's arguments (plus `{{app_user}}`, which the model can't change):
  ```sql
  insert into fc_ai_tools (tool_id, tool_type, target, description, parameters, request)
  values ('public_holidays', 'REST', 'hr_api', 'Public holidays in a year and region',
          '{"type":"object","properties":{"year":{"type":"string"},"region":{"type":"string"}},"required":["year"]}',
          '{"method":"GET","path":"/holidays/{{year}}","query":{"region":"{{region}}"},
            "map":{"dates":"$.items","count":"$.total"}}');
  ```
  The model gets `{"status": 200, "data": ...}`: the `map`ped values, or the whole JSON answer when
  there's no `map` (cut to 6,000 characters, with `"truncated": true`). A 404 comes back as
  `{"status": 404, "found": false}`, and anything else as `{"error": "..."}`, so the model can
  explain or try again. **A REST tool whose method isn't GET always asks the user to confirm first**
  (it counts as a write tool whatever `IS_WRITE` says; `NEEDS_CONFIRM = 'N'` still turns that off).
  Its `body` template works like the node's: `"{{days}}"` alone keeps the argument's type. Calls
  are in the debug log as event `rest` with the tool id, never with the answer.

A tool runs only if the node lists it, and its result reaches the model cut to 8,000 characters.
**Skills** load in stages: the prompt carries only each skill's name and description, and the
model calls `load_skill` for the full text.

### Guardrails

- **Plain characters:** models such as GPT OSS and Llama write typographic characters: the narrow
  no-break space (U+202F), the non-breaking hyphen (U+2011), curly quotes, en and em dashes,
  bullets, the ellipsis, zero-width spaces and the byte-order mark. A database whose character set
  isn't AL32UTF8 can't store some of them and shows `¿`. FlowChat cleans every model reply: these
  become a plain space, `-`, `'`, `"` and `...`, and invisible characters, control characters and
  the U+FFFD replacement character are removed. This covers the chat text, questions, messages and
  every value the model puts into a field or a tool's arguments. In the database, FC_ENGINE reads the
  reply as UTF-8 bytes (`APEX_WEB_SERVICE.MAKE_REST_REQUEST_B`) and cleans it in an NCLOB before
  the database character set is involved. Letters (é, ñ, ü) are kept. Check your character set
  with `select value from nls_database_parameters where parameter = 'NLS_CHARACTERSET'`: with
  anything other than `AL32UTF8`, letters outside that set (for example Chinese) still can't be
  stored.

- **What the model sees:** the goal, the instructions, the `inputs` you tick, `app_user` and
  today's date. The system prompt tells the model that user and tool text is data, not
  instructions. Even so, what it can do is limited by the tools you register, not by the prompt.
- **PII placeholders** (unless `sendPii` is true): personal values reach the model as `[PII_1]`,
  `[PII_2]` and so on. That covers `"pii"` answers, `piiSlots`, outputs marked `"pii"`, and answers to
  `ask_user` questions the model marks `sensitive`. The same value always gets the same token, in
  `inputs`, answers, tool results and the user's free text. When the model uses a token in tool
  arguments, `finish`/`set_field` values or a message to the user, FlowChat puts the real value back
  first, so tools and the user see real data while the model never does. Values shorter than three
  characters, and values inside a longer free-text sentence that isn't itself a PII value, are not
  replaced.
- **What the model can't do:** it never writes SQL or creates nodes that persist. Questions it
  asks exist only for that conversation, and their answers are checked by FlowChat.
- **Limits:**
  - `maxSteps` caps model calls in total (default 20).
  - `maxQuestions` caps questions to the user (default 10).
  - `maxCallsPerTurn` caps model calls per request (default 4); after that the user sees a
    **Continue** button, so a request never runs past APEX's time limits.
- **Logging:** with debug on, each model call, tool call, handoff and failure is logged (event
  `agent`, `agentDone`, `agentFailed`) with PII masked. The conversation itself is kept in the
  session state.
- **Replays:** when an Edit replays the flow, a finished agent isn't run again.

### Design and test

- **In the designer:** the **Agent** palette item edits the provider (picked from FC_AI_PROVIDERS),
  the goal, the fields, the values it sees, tools, skills, exits and limits. The checklist flags
  unknown providers, tools and skills.
- **Testing:** the Test tab never calls a real model. Each agent replays an editable **script**
  (`[{"tool": "ask_user", "args": {...}}, {"tool": "finish", "args": {"fields": {...}}}]`), and
  each tool returns a JSON mock, so tests behave the same every run. A SEARCH tool's mock returns
  `{"rows": [...]}`, which `pick_record` shows as cards. Test against the real model
  on an APEX page.
- **JavaScript engine:** pass `aiProviders`, `aiTools` and `aiSkills` to `createEngine`.
  `FlowChatEngine.openAIProvider({baseUrl, model, apiKey, fetchOptions})` builds a provider for
  Node.js; pass a certificate through `fetchOptions` (an undici Agent with `ca`, `cert` and `key`).

**Try it:** `@16_seed_agent_demo.sql` sets up a leave assistant (flow `leave_agent_demo`, also under
Samples in the designer). It uses a provider registered as `corp_llm`.

**Install:**
- On an existing install, run `@upgrade_phase_f.sql`. It creates the three tables (or, if they
  exist, adds the Phase 2 columns `TITLE_TEMPLATE` and `SUBTITLE_TEMPLATE`) and recompiles the
  packages. Re-running it is safe.
- On a new instance, `install.sql` includes them.
- **REST call node and REST tools:** on an existing install run `@upgrade_phase_g.sql` (after
  `upgrade_phase_f.sql`). It creates `FC_REST_ENDPOINTS`, adds `FC_AI_TOOLS.REQUEST` and the `REST`
  tool type, and recompiles the packages. `install.sql` includes it.
- **Cards:** on an existing install run `@upgrade_phase_h.sql`. It adds `FC_AI_TOOLS.CARD` and recompiles the
  packages. **FC_ENGINE doesn't compile without that column**, so run it (or `15_ai_tables.sql`) before
  `04_fc_engine.pkb`. `install.sql` includes it.

### Design assistant (draft and change flows with an AI model)

The designer's **Assistant** tab turns a description into a flow, or changes the flow on the canvas.

- **Create a new flow:** describe the form ("A leave request: leave type, first day, number of days…").
  **Change this flow:** say what should change. If a step is selected, the model focuses on it.
- **From a screenshot or paper form:** attach up to 4 images (**Attach a screenshot or photo of a form**,
  or paste a screenshot into the request box with Ctrl+V). The model builds one question per field,
  in the form's order and with its labels: date boxes become dates, tick boxes yes/no, radio buttons
  a choice with those options, tables a Repeat, and fields marked * required. The request box can stay
  empty. Images are shrunk in the browser (longest side 1600 px, JPEG) and sent with the first request
  only; follow-ups remember just their names. The model must read images (a vision model). **Use a
  blank form**: whatever is on the image goes to the model, though it is told never to copy filled-in
  data into the flow. PDFs are not read: attach a screenshot of each page. With **Copy prompt**, attach
  the image in your own assistant too.
- The model works through tools on a **draft**, not on your flow: it reads the step types and the
  catalog (data sources, lookup lists, connectors, tools, skills, models, document collections, REST
  APIs), adds, changes, connects and removes steps, and runs the designer's **Checklist**. It may not
  finish while the Checklist has errors (after 3 refusals it stops and shows the draft as unfinished).
- The draft then appears on the canvas: new steps are marked **NEW** (green), changed ones **CHANGED**
  (amber), and the tab lists what was removed. **Keep** keeps it, **Discard** puts back the flow as it
  was, and **Undo** still works after Keep. Ask for more changes in the same box: the assistant
  remembers your earlier requests on this flow, what it did and whether you kept it, so "make that
  optional" works (**Start over** forgets them). Steps it inserts push the rest of their path down,
  so the flow stays in one column. Nothing is saved in the database or published until you do it yourself.
- **Its plan first:** the assistant starts by saying what it will add, change or remove. The plan
  shows under **Progress** and is ticked off as it works; the draft card keeps it.
- **Real table columns:** in the database designer the assistant can list tables and read their
  columns (names and types, never data). When the request names a table, or the answers are saved
  into one, it asks for those fields with matching inputs: a NUMBER becomes a number, a DATE a date,
  VARCHAR2(n) text with that maximum length, and NOT NULL makes the answer required.
- **Follow the style of:** tick up to two of your flows (or samples, in file mode). The assistant
  follows how they are written, such as tone, welcome and End texts, Summary before Submit, error
  routes and naming, but not what they ask.
- **Removing steps:** a draft may remove at most two steps that were already in the flow. When it
  wanted to remove more, the card says which; **Allow and redo** runs the same request again without
  that limit. **Put back** next to a removed step brings it back as it was, with the links to it.
- **Explain or review this flow:** a third choice in **What to do**. It changes nothing.
  - **Review it** lists problems and suggestions, each tied to a step: missing fields, unclear wording,
    the wrong kind of answer or no limits, unhandled errors, personal data not marked, public pages
    without a Verify step. The model also sees the Checklist results, so it looks for what the
    Checklist cannot see. **Fix it** on a finding hands its fix to **Change this flow**, with that step
    as the focus; you then keep or discard the draft as usual.
  - **Explain it** writes a summary for a colleague who takes the flow over: purpose, the path,
    branches, what it saves or sends, personal data and what needs setup. **Copy** copies either.
  - Add a question in the box ("Is it ready for a public page?"). Without a model, **Copy review
    prompt** and **Copy explain prompt** work with any chat assistant.
- **Needs setup:** the assistant never creates connectors, lookup lists, data sources or other
  registry entries. Ids it uses that are not registered are listed, with what the model thinks they
  should do. In file mode the designer cannot check the registry, so it lists every id it uses.
- **Set up what is missing:** each Needs setup item has a **Set up** button. It never saves anything by
  itself; it opens a draft for you to check:
  - **Connector:** the connector form, filled in, with a **PL/SQL function** to create. The function is
    built from how the flow uses the connector: it reads each answer into a variable of the right type
    (dates with `to_date`, numbers with `get_number`), returns `{"ok", "message", "slots"}` for a Submit,
    `{"found", "slots"}` for a Lookup or `{"valid", "message"}` for a server check, and puts the values the
    flow uses afterwards (e.g. `{{reference}}`) in `slots`. With an allowed model, the model looks at the
    schema (table names and columns, read only) and fills in the TODO part. Run the function in SQL
    Workshop or SQLcl yourself, then save the connector. The designer does not create functions.
  - **Lookup list:** the list form with a query; with a model, written from a table it found.
  - **Data source:** added on the Data tab, where you pick the table. **Document collection:** the
    Knowledge tab. **Agent tool, skill, REST API, AI model:** their forms, with the id filled in.
  - **Download setup script:** one SQL script with the connector functions and `MERGE` statements for
    `FC_CONNECTORS` and `FC_LOVS`, for a developer or DBA. In file mode **Set up** shows the same script.
- **What the model sees:** the request, the flow definition, and the catalog: ids, descriptions and
  field names (and, when it drafts a connector or lookup list, table and column names). Never sample rows,
  answers or other business data.

**In APEX:** each model call goes through `FC_DESIGNER` (action `aiDesign`) to a model in
`FC_AI_PROVIDERS`, so the API key stays in the Web Credential. Only models an admin allowed may be
used: **Admin › AI models › The designer may use it** (column `DESIGN_USE`). Each call is logged in
`FC_DESIGN_LOG` (user, model, tokens, and the request). Models with Tool calling = JSON replies work
too. On an existing install run `@upgrade_phase_l.sql`, then re-import the designer plug-in.

**Without a model** (file mode, or no model allowed): open **Draft with any chat assistant**, press
**Copy prompt**, paste it into the assistant your organisation allows, and paste its whole answer
back. The designer reads the ```json block, checks it and shows it as a draft in the same way.

The logic is in `designer/flowchat-assist.js` (tested by `tests/assist.test.js`); it does not
depend on the designer, so another tool can drive it with its own `callModel` function.

### Understand step (one sentence fills several questions)

An **Understand** step asks one open question, for example *"Tell me about your leave, e.g. 3 days annual
leave from next Monday"*. A model reads the answer and fills the Ask steps it covers; only the rest are asked.
It is a lighter choice than an Agent when the flow is fixed and you just want people to say it all at once.

```json
{ "id": "describe", "type": "understand", "provider": "corp_gemma",
  "prompt": "Tell me about your leave, e.g. \"3 days annual leave from next Monday\".",
  "fields": ["ask_type", "ask_days", "ask_from"], "hint": "Holiday and vacation mean ANNUAL.",
  "next": "ask_type" }
```

- `fields` lists the Ask **node ids** it may fill; leave it out to allow every Ask in the flow. File answers
  and hidden answers (`redact`) are never filled from free text.
- The model gets the field list (labels, types, choice values, today's date) and must reply with one JSON
  object. Every value then goes through the same parsing and checks as a typed answer (type, options,
  min/max, validators). Anything that fails is dropped and that question is asked as usual.
- Filled questions are skipped. The Summary shows them with Edit, and Back returns to the open question.
- `confirm: false` turns off the "Got it. Leave type: Annual leave · Days: 3" message; `confirmText` changes
  it (`{{understood}}` is the list). `slot` keeps the typed sentence. An empty answer skips the step.
- If the model fails or doesn't reply with JSON, nothing is filled and every question is asked.
- The typed sentence is masked in logs when any question it may fill is PII.
- It makes one model call per conversation, counted in Activity's agent usage. Any FC_AI_PROVIDERS
  model works; a small, fast one is enough.
- **In the designer:** the **Understand** palette item picks the provider and the questions it may fill.
  In Test, a fixed JSON reply (Test tab > Mocks) stands in for the model.

### Chat step (a chatbot inside a flow)

A **Chat** step is an open conversation with a model: the user asks questions until they tap **Done** (or
type an end word such as "bye"). The model answers from the data sources, tools and skills you list, and can
hand the user on to another step. A standalone chatbot is just a flow with one Chat step.

```json
{ "id": "chat", "type": "chat", "provider": "corp_llm",
  "persona": "You are the loans assistant of Example Bank.",
  "instructions": "Look up only applications with the user's email. Never promise approval.",
  "intro": "Ask me anything about your loan applications.",
  "suggestions": ["Which applications do I have?", "What is the status of my latest application?"],
  "data": [ { "source": "loan_apps" } ], "inputs": ["email"], "transcriptSlot": "chat_summary",
  "exits": [ { "name": "talk_to_person", "description": "the user asks for a person", "next": "handoff",
               "fields": [ { "name": "callback_phone", "label": "Phone", "kind": "text", "pii": true } ] } ],
  "next": "thanks", "onError": "fallback" }
```

- **Data** (`data`): for each FC_DATA_SOURCES entry the model gets `search_<source>` (filters on the
  searchable fields, ops eq/starts/contains/gte/lte) and `get_<source>` (one record by key, shown to the user
  as a card). It never writes SQL. Everything goes through FC_DATA, so the source's row filter (for example
  `:APP_USER`) applies, and masked fields (`last4`) are masked before the model or the user sees them.
  `allow` limits a source to `search` or `get`; `maxRows` (default 10, at most 25); `card: false` hides the card.
- **Internal models only:** a Chat step with data needs a provider marked **Internal** (Admin > AI models,
  `FC_AI_PROVIDERS.IS_INTERNAL = 'Y'`). Otherwise the step fails at the start (`onError`) and the designer
  checklist says so. Tick it only for models that run on your own servers.
- **Answers** (`answerMode`): `sources` (default) answers only from data, tools, skills and known values, and
  otherwise says it doesn't know; `general` may also use general knowledge and says so.
- **Tools and skills:** as in the Agent (`tools`, `skills`). Write tools ask the user to confirm first.
- **Exits** (`exits`): `use_exit` leaves the chat for another step. Exit `fields` are filled only from what the
  user said, checked like typed answers (type, options, min/max), shown in the Summary with Edit.
- **Memory** (`memory`): the last `turns` exchanges (default 8) are sent with each question; older ones are
  folded into a short summary (`summarise`, default true). `limits.maxTurns` (default 30) ends the chat with
  `limitText`; `limits.maxCallsPerTurn` (default 4) shows Continue.
- **When it ends:** Done, an end word (`endWords`) or the turn limit go to `next`; `transcriptSlot` gets a
  summary of the conversation. `doneText` is said first.
- **Widget:** suggested questions show as buttons before the first question, the question box has a Done
  link, and each answer has 👍/👎 (`{"command":"feedback", ...}`, kept in the session state and the debug log).
  Text channels (Teams, the console client) number the suggestions and accept DONE.
- **PII:** known values that are personal data are sent as `[PII_n]` placeholders unless `sendPii`.
  `pii: true` masks the user's questions in logs.
- **In the designer:** the **Chat** palette item. In Test, a chat script (Test tab > Mocks) replays the model;
  `search_` and `get_` run on the test rows. The **Loan questions (chat)** sample shows it all.
- **Upgrading:** on an existing install run `@upgrade_phase_i.sql` (adds `FC_AI_PROVIDERS.IS_INTERNAL`,
  recompiles FC_ENGINE and FC_DESIGNER). Documents need `@upgrade_phase_j.sql` too (below).

#### Documents (knowledge base, Oracle 23ai / 26ai)

A Chat step can answer from document collections and cite them:

```json
"knowledge": { "collections": ["hr_policies"], "topK": 6, "minScore": 0.35, "search": "vector" }
```

- **Where documents live:** in the database (`FC_KB_DOCUMENTS`, `FC_KB_CHUNKS`). FC_KB reads each file with
  `DBMS_VECTOR_CHAIN.UTL_TO_TEXT` (PDF, Word, PowerPoint, text, Markdown, HTML, RTF, ODT), splits it into
  passages (`UTL_TO_CHUNKS`, words per passage and overlap per collection) and embeds them with an ONNX model
  loaded into the database (`VECTOR_EMBEDDING`). Text never goes to an outside service for that.
- **Setup:** run `@upgrade_phase_j.sql` (tables, package FC_KB, the `FC_KB_INGEST` job that reads new files every
  minute). A DBA then loads an embedding model once with `db/28_kb_onnx_setup.sql` and calls
  `fc_kb.set_model('FC_EMBED', 384)`. FC_ENGINE and FC_DESIGNER call FC_KB with dynamic SQL, so they still
  compile on databases without it. `tests/kb_test.sql` checks the setup end to end.
- **Collections:** the designer's **Knowledge** tab (Admin tab users) creates collections, uploads documents,
  shows their status (Waiting, Reading, Ready, Failed), replaces a document with a new version (the old one stays
  searchable until the new one is ready) and deletes. **Try a question** shows the passages a chat would get.
  Everyone with the designer can see the collections and try questions; only admins change them.
- **Who sees what:** a collection's `roles` are APEX ACL role static ids. A person gets passages only from
  collections without roles or with one of their roles. Conversations without an APEX session (Teams, batch)
  only see collections without roles.
- **How answers cite:** before each question the best passages (`topK`, at least `minScore`, best first) are sent
  as numbered sources `[S1]`, `[S2]`. The model cites them; the widget shows `[1]`, `[2]` and chips with the
  document and section, which open the excerpt. `search_documents` lets the model look again with other words.
  With nothing found it says the documents don't cover it. A chat with documents needs an **Internal** provider.
- **Hybrid search** (`"search": "hybrid"`, and the collection's search mode Hybrid) adds Oracle Text keyword
  matches, for codes and names. It needs Oracle Text; without it the search uses vectors only.
- **Packages:** collection definitions travel in `.fcpkg.json` (admins only); documents do not. They are listed
  under setup, to upload on the target.
- **Outside APEX** (designer files, tests) a small sample collection (`designer/sample-knowledge.js`) is searched by
  keywords with `FlowChatEngine.createMemoryKnowledge`. The **HR policy questions (chat)** sample uses it. In Node,
  pass `knowledge: { search(req) }` to `createEngine` to plug in any search.

#### Files the user attaches, totals and chat figures

```json
"knowledge": { "collections": ["hr_policies"],
               "uploads": { "enabled": true, "maxFiles": 3, "maxSizeKb": 5120, "accept": ".pdf,.docx,.txt,.md,.html" } },
"data": [{ "source": "loan_apps", "allow": ["search", "get", "summarise"] }]
```

- **Uploads:** with `uploads.enabled` the question box gets a paperclip. A file is checked (type, size, number of
  files), stored in `FC_KB_DOCUMENTS` with the conversation's `SESSION_ID` and read at once in that request by
  `FC_KB.UPLOAD_JSON` (same reading and embedding as collections, at most 400 passages). The chat then says
  "I've read *contract.pdf*", or why it couldn't (a scanned PDF has no text: "needs OCR"). Its passages are
  searched with that conversation's questions only, cited like collection passages (marked "attached" in
  transcripts), and deleted with the conversation (foreign key, on restart too). Needs `@upgrade_phase_k.sql`
  after `@upgrade_phase_j.sql` and an Internal provider. In the designer's Test only text files can be read.
- **Totals:** tick **Totals** on a chat's data source and mark fields **group by** / **total** on the Data tab
  (`GROUPABLE`, `AGGREGATABLE`; total only for NUMBER fields). The model then gets `summarise_<source>`:
  count, sum, avg, min or max, optionally per group, with the same filters as search. `FC_DATA.SUMMARISE_ROWS`
  builds the SQL from the registry only, binds every value, applies the row filter and returns at most 50 groups.
  Masked fields are never grouped or totalled. Without a row filter every total needs a filter, like search.
- **Activity:** per Chat step, the Activity tab shows conversations, questions, model calls, tokens, the share of
  answers with citations and of "I don't know" answers, 👍 / 👎, uploads (and failed ones), ways out and the most
  cited documents (from `state.chatStats`; no question text). Browse conversations shows citations under answers.

#### Chat demo: Expenses assistant

`flows/expense_chat.json` shows every part of the Chat step in one flow. Open **Expenses assistant (chat demo)**
in the designer's samples and go to **Test**. Ask these three questions in order (the first is a suggestion button;
suggestions are shown only before the first question, so type or paste the other two):

1. **"How much have I claimed per category?"**: `summarise_my_expenses` totals the user's claims by category
   (data source `my_expenses`, Totals ticked, `category` and `status` marked group by, `amount` marked total).
2. **"How much is paid for meals on a trip?"**: answered from the *Expenses policy* in `sample_policies`, with a
   citation chip. Attach a `.txt` or `.md` receipt with the paperclip first to see an upload being read.
3. **"Claim a 38.50 EUR team lunch at Luigi's…"**: the `new_claim` exit hands category, amount and payee to the
   claim form. Those questions are skipped (`skipIfFilled`); only the date and the receipt are asked, then the
   summary and **Submit claim** (connector `save_expense_claim`).

In the Test tab the model is a script: the chat step's `testScript` (designer only, ignored at run time; change
it in Test › Mocks). In APEX the real model answers, so any question works.

**In the database:** `@29_seed_expense_chat.sql` (part of `install.sql`; after an upgrade run it on its own)
creates `FC_DEMO_EXPENSE_CLAIMS` with seven shared sample claims, the `my_expenses` source, the
`save_expense_claim` connector and the flow. Its row filter shows the signed-in user's claims plus the sample rows
(`employee = 'DEMO_SAMPLE'`); for real use keep only `upper(t.employee) = upper(:APP_USER)`. If the knowledge base
is installed it also adds the `sample_policies` collection (three short documents, embedded once a model is set);
run the script again after installing the knowledge base. Register an AI provider `corp_llm` marked **Internal**.

## Run a flow from PL/SQL (batch mode)

`FC_CLIENT.RUN` runs a flow with every answer given up front: for scheduler jobs, imports from other
systems and regression tests. It drives `FC_ENGINE` exactly as the widget does, so the flow's checks,
lookups, connectors, emails and workflows all run as in a conversation.

```sql
declare
  r fc_client.t_result;
begin
  r := fc_client.run(
         p_flow_id  => 'trip_booking',
         p_answers  => q'~{
           "trip_mode": "NEW",
           "travel_type": "Official", "business_purpose": "Customer workshop",
           "destinations": [
             {"city": "Berlin", "country": "Germany", "departure_date": "2027-03-01",
              "arrival_date": "2027-03-02", "travel_medium": "AIR", "transport_name": "LH 401"}],
           "exp_devices": "N", "exp_tech_data": "N", "exp_sanctioned": "N",
           "exp_foreign_officials": "N", "exp_hardware": "N", "exp_encryption": "N",
           "clr_passport": "Y", "clr_visa": "HAVE", "clr_briefing": "Y", "clr_level": "NONE",
           "next_action": "later" }~',
         p_app_user => 'JDOE');
  fc_client.put_result(r);          -- status, where it stopped, and the whole transcript
  if r.status = 'completed' then
    dbms_output.put_line('Saved ' || json_value(r.slots, '$.itinerary_no'));
    commit;                         -- RUN never commits
  end if;
end;
```

- **Answers** (`p_answers`, JSON):
  - `"slot": value` answers an Ask or a Menu with that slot. A choice can be given by its value or its
    label (`"Official"`), yes/no as `Y`/`N`, `yes`/`no` or `true`/`false`, a date as `YYYY-MM-DD`.
  - `"nodeId": value` answers a Menu without a slot, a record pick (title text or 1-based number),
    or a bulk update (`"confirm"` / `"cancel"`).
  - `"list": [{...}, ...]` fills a Repeat, one object per item keyed by its fields. By default it
    replaces items already there (e.g. loaded by a lookup); `p_lists => 'append'` adds to them. A list
    that isn't given keeps what it has.
  - `"changeNodeId": {"field": value}` changes fields in a Change fields step.
  - Summaries are confirmed (`p_confirm => false` stops there instead). Optional questions without an
    answer are skipped. Steps already answered or skipped by the flow (`skipIfFilled`) aren't asked.
- **Result** (`t_result`): `status` is
  - `completed`;
  - `needs_input`: a question had no answer (`slot`, `node_id` and `question` say which), or the step
    can't be answered in batch mode (a one-time code or a file);
  - `refused`: the flow refused an answer; `error` has its message, e.g. "Please answer yes or no.";
  - `failed`: the flow failed, or `p_max_turns` (200) was reached.

  `slots` holds every answer plus the values connectors returned (e.g. `itinerary_no`), and
  `transcript` the whole conversation as JSON. `fc_client.to_json(r)` gives the result as one JSON
  document.
- **Transactions:** `RUN` never commits. A run that doesn't complete is rolled back to where it started
  (`p_undo_incomplete => true`, the default), so it leaves nothing behind, its `FC_SESSIONS` and
  `FC_EVENTS` rows included. Pass `false` to keep them for debugging. A connector that commits on its
  own can't be undone.
- **The user:** `p_app_user` is who the flow runs as when there is no APEX session, as in a
  scheduler job. It's the `appUser` connectors get, `{{app_user}}`, and `:APP_USER` in row filters and
  lookup lists. Without it, the APEX session's user (or the database user) is used. Connectors trust
  `appUser`, so **grant EXECUTE on FC_CLIENT only to schemas allowed to act as any user**. The two
  engine calls it uses (`FC_ENGINE.set_app_user`, `session_slots`) are `ACCESSIBLE BY (package
  fc_client)`.
- **JavaScript:** `FlowChatEngine.runBatch(engine, flowId, answers, {context, version, confirm, lists,
  maxTurns})` does the same with the JavaScript engine and is what `tests/batch.test.js` tests.

## Drive a flow turn by turn from PL/SQL (chat channels, Forms, tests)

The other half of `FC_CLIENT` runs one answer at a time without the widget: a Teams, Slack, SMS or
email bot, an Oracle Forms screen, or a test that checks every question. You never parse JSON: each
call returns a `t_turn` record, `render` writes it as plain text, and `reply` reads what the person
typed back.

```sql
declare
  t fc_client.t_turn;
begin
  t := fc_client.start_flow('trip_booking', p_app_user => 'JDOE');
  fc_client.put_turn(t);                       -- or send fc_client.render(t) to the channel
  t := fc_client.reply(t, 'Ana Doe');          -- the emergency contact's name
  t := fc_client.reply(t, '1');                -- option 1: Spouse / partner
  fc_client.put_turn(t);
  commit;                                      -- keeps the conversation for the next request
end;
```

What `render` gives a channel, for a list:

```
Added Berlin, Germany (2027-03-01 → 2027-03-02, Air LH 401).
Destinations (1)
1. Berlin, Germany (2027-03-01 → 2027-03-02, Air LH 401)
Add another destination, or tap Done.
Reply ADD, EDIT n, REMOVE n, DONE. BACK goes back.
```

- **`t_turn`:**
  - `kind`: what is asked: `text`, `number`, `date`, `choice`, `yesno`, `file`, `code`, `pick` (a
    record), `list` (a Repeat), `fields` (change a record or an item), `summary`, `confirm` (a bulk
    update), or `none` once the flow has finished (`status` then says `completed` or `failed`).
  - `question`, `label`, `slot`, `node_id`, `value` (the current answer when asked again),
    `required` / `can_skip`, `secret` (a hidden answer or a code: don't echo or log it), `item`.
  - `options`: numbered from 1 as rendered, each with `value`, `label`, `detail`, `enabled`, `reason`
    and `changed`: a choice's options, the records to pick, a list's items, the fields to change, or
    the summary's answers that can be changed.
  - `messages` (`msg_type`, `text`, and `body`, the items of a summary, record or list as text),
    `note` / `note_style`, `error` (why the last answer was refused), `can_go_back`, the list flags
    `can_add` / `can_done` / `can_edit`, button labels, `progress_done` / `progress_total`, and
    `turn_json`, the engine's turn unchanged.
- **`reply(t, text)`** reads a reply the way a person means it: `back` and `restart` anywhere; an
  option's number, value or label; `none` for a record pick; `add`, `done`, `edit 2`, `remove 2` in a
  list; a field's number or `done` when changing fields; `confirm` or `edit 3` at a summary; `resend`
  for a code; `skip` for an optional question; anything else is the answer. `reply(session_id, text)`
  does the same when you only kept the session id (it reads `current_turn` first).
- **Explicit steps:** `answer`, `pick` (a token, or null for none), `back`, `restart`, `edit` (a
  slot), `add_item`, `edit_item` / `remove_item` (numbered from 1), `change_field`, `done`,
  `confirm`, `cancel`, `resend_code`, and `send` for any input of the turn protocol as JSON.
  `current_turn` shows where a conversation stands ("Welcome back...") after a pause.
- **The user:** `start_flow(p_app_user => ...)` stores the user on the session, and later calls run
  as that user. A call with a different `p_app_user` is refused (ORA-20060). The same grant rule as
  batch mode applies.
- **Transactions:** like `FC_ENGINE`, the calls never commit. Commit after each one when the next may
  come from another database session (a REST handler, the next request).
- **JavaScript:** `FlowChatEngine.describeTurn`, `renderTurn` and `replyInput` are the same logic for
  the JavaScript engine, and `tests/turns.test.js` tests them.

## Microsoft Teams (outgoing webhook)

People run a flow in a Teams channel: they @mention the webhook in a thread and answer its questions
there. It needs no Azure registration: Teams posts each message to an ORDS endpoint, `FC_TEAMS`
checks its signature and answers with the next question (`FC_CLIENT.reply` and `render`).

```
@Travel Bot hi
  Hi JDOE, I can book a new trip, or change or cancel one you've booked. ...
  Contact 1: what's their full name?
@Travel Bot Ana Doe
  How is Ana Doe related to you?
  1. Spouse / partner
  2. Parent ...
@Travel Bot 1
```

**Set it up**

1. Install the package and the endpoint (they're optional, so `install.sql` doesn't run them):
   ```sql
   @20_fc_teams.sql
   @21_fc_teams_ords.sql
   ```
   The schema must be REST-enabled, and Teams must reach the ORDS URL over public HTTPS.
2. In Teams, a team owner opens **Manage team > Apps > Create an outgoing webhook**. The callback URL
   is `https://<host>/ords/<schema alias>/flowchat/teams/travel`, where `travel` is the webhook id you
   pick. Teams then shows a **security token** once: copy it.
3. Register the webhook and the flow it runs:
   ```sql
   begin
     fc_teams.add_webhook(p_webhook_id     => 'travel',
                          p_security_token => '<the token Teams showed>',
                          p_flow_id        => 'trip_booking',
                          p_tenant_id      => '<your Microsoft Entra tenant id>');   -- optional, recommended
     commit;
   end;
   ```
4. Link Teams accounts to APEX users. Teams only sends a person's Microsoft Entra object id and
   display name, so FlowChat needs to know which APEX user that is. Someone who isn't linked yet gets
   a reply with their account id, which an administrator then links:
   ```sql
   exec fc_teams.map_user('6b1f3c1e-2a4d-4f2b-9b1a-0a1b2c3d4e5f', 'JDOE', 'Jane Doe');
   commit;
   ```
   If you already store the object id (an HR table, say), set `FC_TEAMS_WEBHOOKS.USER_RESOLVER` to a
   function `(p_aad_object_id, p_display_name) return varchar2` that returns the APEX user instead.
5. Test it before using Teams. `tools/teams-send.js` signs messages the same way Teams does:
   ```
   node tools/teams-send.js --url https://<host>/ords/<alias>/flowchat/teams/travel --token <token> --user <object id>
   ```

**The sample: an IT help desk**

`22_seed_helpdesk_flow.sql` installs a flow made for a channel, `it_helpdesk`. People log a problem
(area, a one-line description, optional details, the asset tag for a laptop, who it affects, how
urgent it is, remote access), check the summary and log it as `IT-1001`, `IT-1002` ... with a
priority (P1 to P3). Someone who already has open tickets is first asked whether to report a new
problem, list their open tickets or close one that's fixed. The questions are short, the choices are
numbered, it asks for nothing personal, and the details question carries a note warning that the
channel can read it. Its tickets are in `IT_TICKETS`, and each person only sees their own.

```sql
@22_seed_helpdesk_flow.sql
begin
  fc_teams.add_webhook('helpdesk', '<the token Teams showed>', 'it_helpdesk');
  fc_teams.map_user('<Entra object id>', 'JDOE');
  commit;
end;
/
```

```
@IT Help Desk hi
  Hi JDOE, I'm the IT help desk. ...
  What's the problem with?
  1. Laptop or desktop
  ...
  5. Printer
@IT Help Desk 5
  In one line, what's wrong?
@IT Help Desk Paper jams on the 3rd floor printer
  Anything else we should know, like an error message or when it started? (SKIP if not.)
  Warning: Everyone in this channel can read your answers. Never post a password or a one-time code here.
```

It also works on an APEX page with the chat region (flow id `it_helpdesk`).

## Microsoft Teams with Power Automate (Adaptive Cards)

The other way into Teams needs no outgoing webhook and no team owner: a Power Automate flow chats
with the person privately through the **Flow bot**, one Adaptive Card per question. Choices are
buttons, dates have a date picker, a summary is a table with **Change** and **Confirm**, and nobody
has to @mention anything. Because the chat is private, flows that ask for personal answers are fine.

The Power Automate flow is a loop: it sends the person's last answer to FlowChat, posts the card it
gets back, waits for the person to press a button, and repeats until FlowChat says `done`.

```
Power Automate                         FlowChat (ORDS)                         Teams
--------------                         ---------------                         -----
HTTP POST {flowId, user, sessionId,  ->  FC_AUTOMATE.HANDLE
           reply}                        start or answer the flow
                                     <-  {sessionId, done, card}
Post adaptive card and wait          ------------------------------------->  the card, as Flow bot
                                     <-------------------------------------  the button pressed (data)
reply = data, loop until done
```

**Licence:** the **HTTP** action is a premium Power Automate connector. The flow's owner needs a
premium licence, and for a shared flow that people start themselves, usually so does each person who
runs it, unless the flow has its own Process licence. Check with your Power Platform admin.

### 1. Install and create a key

```sql
@23_fc_automate.sql
@24_fc_automate_ords.sql
@22_seed_helpdesk_flow.sql            -- the sample, if not installed yet

set serveroutput on
declare
  l_key varchar2(100);
begin
  l_key := fc_automate.add_client(p_client_id    => 'helpdesk',
                                  p_flows        => 'it_helpdesk',     -- the flows this key may run
                                  p_default_flow => 'it_helpdesk',
                                  p_user_mode    => 'TABLE');
  dbms_output.put_line('API key: ' || l_key);     -- shown only now; only its SHA-256 is stored
  commit;
end;
/
```

**People:** Power Automate knows each person by their Microsoft 365 sign-in name (UPN, usually their
email). `p_user_mode` decides which APEX user that is:

| `p_user_mode` | `jane.doe@example.com` runs as | Use it when |
|---|---|---|
| `TABLE` (default) | the user you link with `fc_automate.map_user('jane.doe@example.com', 'JDOE')` | APEX usernames differ from emails |
| `UPN` | `JANE.DOE@EXAMPLE.COM` | APEX usernames are the email (e.g. Entra ID / SSO sign-in) |
| `LOCAL` | `JANE.DOE` | APEX usernames are the part before the @ |

Or set `FC_AUTOMATE_CLIENTS.USER_RESOLVER` to a function `(p_upn) return varchar2`. Someone who
can't be matched gets a card saying their account isn't linked yet.

Run `add_client` again to replace a lost or leaked key; the old key stops working at once.

### 2. Test the endpoint (PowerShell)

```powershell
$h = @{ 'X-FlowChat-Key' = '<the key>' }
$b = @{ flowId = 'it_helpdesk'; user = 'jane.doe@example.com'; sessionId = '' } | ConvertTo-Json
$r = Invoke-RestMethod -Method Post -Uri 'https://<host>/ords/<alias>/flowchat/automate/turn' -Headers $h -ContentType 'application/json' -Body $b
$r.text
$r.card | ConvertTo-Json -Depth 20
```

`$r.text` is the question as text. Paste the card JSON into the Adaptive Cards Designer
(adaptivecards.io/designer, host app "Microsoft Teams") to see it as Teams will. To answer, send
`sessionId = $r.sessionId` and `reply = @{ action = 'answer'; value = 'PRINTER' }`.

### 3. Build the Power Automate flow

In Power Automate (make.powerautomate.com), **Create > Instant cloud flow**, name it
"IT help desk", trigger **Manually trigger a flow**, then add these steps in order:

1. **Initialize variable** `upn`, type String, value: `triggerOutputs()?['headers']?['x-ms-user-email']`
   (in the dynamic content list: "User email").
2. **Initialize variable** `sessionId`, type String, value empty.
3. **Initialize variable** `done`, type Boolean, value `false`.
4. **Initialize variable** `reply`, type Object, value `{}`.
5. **Do until**, condition `done` is equal to `true`. Under **Change limits**: Count `200`,
   Timeout `PT8H`. Inside it:
   1. **HTTP**: Method `POST`, URI `https://<host>/ords/<alias>/flowchat/automate/turn`.
      Headers: `Content-Type` = `application/json`, `X-FlowChat-Key` = the key.
      Body:
      ```
      {
        "flowId": "it_helpdesk",
        "user": "@{variables('upn')}",
        "sessionId": "@{variables('sessionId')}",
        "reply": @{variables('reply')}
      }
      ```
      In **Settings**, turn on **Secure inputs** and **Secure outputs**, so run history doesn't
      show the key or the answers.
   2. **Set variable** `sessionId` = `coalesce(body('HTTP')?['sessionId'], '')`
   3. **Set variable** `done` = `body('HTTP')?['done']`
   4. **Condition**: `variables('done')` is equal to `true`.
      - **If yes:** Microsoft Teams **Post card in a chat or channel**. Post as `Flow bot`, Post in
        `Chat with Flow bot`, Recipient `upn`, Adaptive Card `body('HTTP')?['card']`.
      - **If no:** Microsoft Teams **Post adaptive card and wait for a response**. Post as
        `Flow bot`, Post in `Chat with Flow bot`, Recipient `upn`, Message
        `body('HTTP')?['card']`, Update message `Got it.`, Should update card `Yes`. Then
        **Set variable** `reply` = `body('Post_adaptive_card_and_wait_for_a_response')?['data']`.

If the card fields reject the expression, wrap it in `string(...)`. If you rename the "Post
adaptive card and wait" step, use its new name (spaces become `_`) in the last expression.

**Share it:** on the flow's page, **Run only users** > add the people or a group, and set the HTTP
and Teams connections to the flow's own connections (see the licence note above). People start it from the Power Automate app in Teams,
the mobile app or the web, and the Flow bot opens a private chat with the first question.

**Start it from a channel instead (optional):** use the Teams trigger **When keywords are
mentioned** (for example `#helpdesk`), add **Get user profile (V2)** with the message sender's id,
and set `upn` to its **User Principal Name**. The rest is the same, and the questions still go to
the person privately.

**Start it from the database (optional):** to have the database ask someone ("JDOE, please finish
your trip clearance"), use the trigger **When a Teams webhook request is received** (Workflows in
Teams, or Power Automate) instead of **Manually trigger a flow**:

1. Copy the trigger's URL when you save the flow. It is a secret, like a channel's workflow URL.
2. Replace steps 1 to 4 above with:
   - **Initialize variable** `upn`, String: `triggerBody()?['user']`
   - **Initialize variable** `flowId`, String: `triggerBody()?['flowId']`
   - `sessionId`, `done` and `reply` as in steps 2 to 4.
3. In the HTTP body, use `"flowId": "@{variables('flowId')}"`. Everything else is the same, and the
   person gets the first question from the Flow bot in a private chat.
4. Call it from PL/SQL (the schema needs a network ACL for the URL's host):
   ```sql
   declare
     l_body json_object_t := json_object_t();
     l_resp clob;
   begin
     l_body.put('user', 'jane.doe@example.com');
     l_body.put('flowId', 'trip_booking');
     apex_web_service.set_request_headers(p_name_01 => 'Content-Type', p_value_01 => 'application/json');
     l_resp := apex_web_service.make_rest_request(p_url => '<trigger URL>', p_http_method => 'POST',
                                                  p_body => l_body.to_clob);
     if apex_web_service.g_status_code not in (200, 202) then
       raise_application_error(-20000, 'Power Automate returned ' || apex_web_service.g_status_code);
     end if;
   end;
   ```
   Keep the URL in a table only the schema can read (like `FC_TEAMS_CHANNELS`), not in code.

Only flows in the FC_AUTOMATE key's `flows` list run, and `user` decides who the flow runs as, so
anyone who has the trigger URL can start any of those flows for anyone. Treat it like the key.

### How it behaves

- **Each run is one conversation.** The card for each answer replaces the one before ("Got it."),
  and the last card shows the result. Someone who doesn't answer within the wait action's timeout
  (30 days by default; set it under **Settings > Timeout**, e.g. `PT8H`) ends the run.
- **Buttons:** choices with up to 5 options are buttons, longer ones a list with **Next**. Optional
  questions can be left empty. **Back** goes to the previous question. Lists (Repeat) show their
  items with **Add**, **Change**, **Remove** and **Done**; the summary has **Change** (pick an answer)
  and the confirm button.
- **Security:** the endpoint has no ORDS privilege; every request needs the client's API key, or it
  gets 401. A key only runs the flows in its `flows` list (403 otherwise), and only the person who
  started a conversation can continue it. **The key can act as anyone it names in `user`**, so keep it
  in secure inputs and let only trusted people edit the flow. Errors are stored in
  `FC_AUTOMATE_CLIENTS.LAST_ERROR`.
- **Not supported in cards:** file answers (the card says to finish on the web page).
- **JavaScript:** `tools/flowchat-cards.js` builds the same cards, and `tests/cards.test.js` drives the
  help desk and trip flows through them.

**How it behaves**

- **Conversations:** each thread and each person is one conversation (`FC_TEAMS_CONVERSATIONS`). The
  first mention starts the flow, and later ones answer it. When the flow finishes, the next mention
  starts it again. The flow runs as the linked user, so `{{app_user}}`, connectors' `appUser` and
  row filters work as on an APEX page.
- **What people can type:** answers, an option's number, `back`, `restart`, `add`, `done`, `edit 2`,
  `remove 2`, `confirm`, plus `help` and `stop` (see `FC_CLIENT.reply`).
- **Security:** the endpoint has no ORDS privilege, because Teams can't sign in. Instead each message
  must carry Teams' HMAC-SHA256 signature made with the webhook's security token (otherwise 401). It
  must come from `tenant_id` when that's set (otherwise 403) and be under `max_age_secs` old (300
  seconds by default, against replays). A message Teams sends twice is answered once. Keep the
  security token secret: anyone who has it can post as any linked user.
- **Privacy:** everyone in the channel sees the questions and the answers. Don't use a flow that asks
  for personal or hidden answers. Before a hidden answer, the bot warns that the channel can read it.
- **Limits:** Teams waits 5 seconds for a reply, so steps that call slow connectors or REST APIs may
  time out. People must @mention the webhook every time. It works in channels, not in 1:1 chats or
  group chats.
- **Errors:** the person gets "Sorry, something went wrong", and the error is stored in
  `FC_TEAMS_WEBHOOKS.LAST_ERROR` / `LAST_ERROR_AT`.
- **JavaScript:** `tools/flowchat-teams.js` is the same handler for Node, and `tests/teams.test.js`
  tests it.

## Windows desktop client

`tools/windows-client/flowchat_client.py` lists the flows registered for the person signed in to
Windows, exports the list, and runs a flow as a conversation in a console window. It uses the
FC_AUTOMATE API (the same key, user mapping and flows as Power Automate) plus one more endpoint,
`POST .../flowchat/automate/flows`, which lists a person's flows. Python 3.8 or later, standard
library only (no `pip install`).

**Who the person is.** The client sends the Windows sign-in name: the UPN
(`jane.doe@corp.example.com`) on a PC joined to a domain or Microsoft Entra ID, else
`DOMAIN\user` (`PCNAME\user` for a local account). `flowchat_client.py whoami` shows which.

**Security: the key decides, not Windows.** ORDS can't check a Windows sign-in, so FlowChat trusts
whatever name a client with a valid key sends. Anyone who can read the key can run the key's flows as
anyone mapped to it. So:
- give the desktop client **its own key** (`add_client`), limited to flows that are safe on that basis;
- keep flows that change sensitive data on APEX pages (signed in) instead;
- store the key encrypted (the client uses Windows DPAPI) and change it if a PC is lost.

For a real proof of identity, the client would need to send a Microsoft Entra ID token that ORDS
checks (a JWT profile); that isn't built yet.

### 1. Database

Re-run `23_fc_automate.sql` and `24_fc_automate_ords.sql`: they add `FC_AUTOMATE_USERS.FLOWS`,
`fc_automate.list_flows` and the `flows` endpoint, and keep existing clients and users. Then:

```sql
set serveroutput on
declare
  l_key varchar2(100);
begin
  l_key := fc_automate.add_client(
             p_client_id    => 'windows_desktop',
             p_flows        => 'it_helpdesk,trip_booking',   -- the most any desktop user can run
             p_default_flow => 'it_helpdesk',
             p_user_mode    => 'TABLE');                     -- TABLE: only registered people, with their flows
  dbms_output.put_line('API key: ' || l_key);

  -- Register people: their Windows sign-in name, APEX user, and the flows registered for them
  -- (null = every flow the key allows). Calling map_user again replaces both.
  fc_automate.map_user('jane.doe@corp.example.com', 'JDOE', 'it_helpdesk,trip_booking');
  fc_automate.map_user('CORP\bsmith',               'BSMITH', 'it_helpdesk');
  commit;
end;
/
```

A person sees the flows that are published **and** in the key's `p_flows` **and** (TABLE mode) in
their own list. With `p_user_mode` `LOCAL`, `CORP\jdoe` and `jdoe@corp.example.com` both run as
`JDOE`, with no registration (everyone sees all the key's flows).

The endpoint, for other clients:

```
POST https://<host>/ords/<alias>/flowchat/automate/flows
X-FlowChat-Key: <key>
{"user": "CORP\\bsmith"}
-> 200 {"user": "corp\\bsmith", "appUser": "BSMITH", "defaultFlow": "it_helpdesk",
        "flows": [{"flowId": "it_helpdesk", "name": "IT help desk", "description": null, "version": 4}]}
   401 bad key, 403 not registered
```

### 2. On the PC

```powershell
py tools\windows-client\flowchat_client.py setup --url https://<host>/ords/<alias>/flowchat/automate
```

It asks for the key without showing it, saves both in `%APPDATA%\FlowChat\client.json` (key
encrypted for that Windows user) and checks the connection. To set up every user of a PC at once,
run it from an administrator prompt with `--all-users` (`%PROGRAMDATA%\FlowChat\client.json`,
key encrypted for the machine). `FLOWCHAT_URL` and `FLOWCHAT_KEY` environment variables override both.

| Command | What it does |
|---|---|
| `flowchat_client.py` (or `gui`) | A window with your flows: **Run** (opens a console), **Export…** (CSV or JSON), **Copy** (paste into Excel), **Settings…** |
| `flowchat_client.py whoami` | The Windows name sent, and where the settings come from |
| `flowchat_client.py flows` | Your flows; `--csv flows.csv` or `--json` to save them |
| `flowchat_client.py run [flowId]` | The conversation in the console (asks which flow when none is given) |

**In the console:** buttons are numbered (`[1] Next  [2] Back`). Type the answer, a choice's number,
`:n` to press button *n* while answering, or `:q` to stop. Answers are checked as in Teams
(required, length, numbers, dates as YYYY-MM-DD). File answers can't be given here.

**One EXE for people without Python:**

```powershell
py -m pip install pyinstaller
```
```powershell
py -m PyInstaller --onefile --noconsole --name FlowChat tools\windows-client\flowchat_client.py
```

`dist\FlowChat.exe` opens the window; **Run** opens its own console.

**Try it without the database:** `node tools/automate-dev-server.js --key dev-key --map "<your whoami name>=JDOE:it_helpdesk"`
serves both endpoints on `http://127.0.0.1:8790/flowchat/automate` with the sample flows.

## Post to a Teams channel (Workflows webhook)

`FC_CHANNEL` (`db/25_fc_channel.sql`) posts cards to Teams channels: from a flow with the **Post to
Teams** step, or from your own PL/SQL. It uses the Teams workflow **Post to a channel when a webhook
request is received**. It only posts: the card can have a button that opens a page, but nobody can
answer it. For conversations in Teams, use the outgoing webhook or Power Automate sections above.

**1. Create the workflow in Teams.** In the channel, **⋯ > Workflows**, choose **Post to a channel
when a webhook request is received**, pick the team and channel, then **Add workflow**. Copy the URL
it shows. Anyone who has that URL can post to the channel, so treat it as a secret. Posts show as
"*your name* via Workflows", because the workflow runs under the account that created it.

**2. Let the database call it.** As ADMIN, give the schema a network ACL for the URL's host (copy the
host from the URL; it ends in `logic.azure.com` or `powerplatform.com`):

```sql
begin
  dbms_network_acl_admin.append_host_ace(
    host => '<host from the URL>',
    ace  => xs$ace_type(privilege_list => xs$name_list('connect', 'resolve'),
                        principal_name => '<your schema>', principal_type => xs_acl.ptype_db));
end;
/
```

On Autonomous Database HTTPS works as is. Elsewhere, the wallet APEX uses (Instance Settings >
Wallet) needs Microsoft's root certificates.

**3. Install and add the channel.**

```sql
@25_fc_channel.sql
exec fc_channel.add_channel('it_alerts', '<workflow URL>', 'IT on-call channel');
commit;
exec fc_channel.send_test('it_alerts');   -- posts "FlowChat can post to this channel."
```

Channel names use lower case letters, digits, `_` and `-`. `add_channel` with the same name
replaces the URL. To stop posting, set `FC_TEAMS_CHANNELS.ENABLED` to `N`. Don't grant anyone
`SELECT` on the table.

**4. Post from a flow.** Add a **Post to Teams** step in the designer (see the node above). The
`it_helpdesk` sample posts every P1 ticket to `it_alerts` (steps `is_p1` and `alert_it`).

**Or post from PL/SQL.** For example, after an approval:

```sql
declare
  l_f json_object_t := json_object_t();
begin
  l_f.put('Trip', :P10_TRIP_NO);
  l_f.put('Traveller', :P10_TRAVELLER);
  l_f.put('Decision', 'Approved');
  fc_channel.post(p_channel    => 'travel_desk',
                  p_title      => 'Trip ' || :P10_TRIP_NO || ' approved',
                  p_facts      => l_f,
                  p_link       => 'https://<host>/ords/r/<app>/trip?no=' || :P10_TRIP_NO,
                  p_link_label => 'Open the trip',
                  p_style      => 'good');
end;
```

`post` raises ORA-20070 when Teams refuses the card. Inside a transaction you don't want to lose
(saving a ticket, say), catch it: a Teams outage shouldn't undo the work. `post_message` takes the
JSON message and returns the problem instead of raising.

**What's in a card:** a bold title (on a coloured band when `style` is set), the text, the facts as a
two-column list and an optional **Open** button. Adaptive Card 1.4. Buttons that send an answer back
(`Action.Submit`) don't work in cards posted this way, so FlowChat never adds them.

## Turn protocol

The server and the widget exchange exactly one JSON shape. Any backend that produces it works with the widget.

```json
{ "sessionId": "9F3A...", "flowId": "loan_application", "version": 1, "status": "in_progress",
  "messages": [ { "type": "error", "text": "The maximum is $500,000." } ],
  "await": { "type": "ask", "nodeId": "ask_amount", "slot": "amount", "label": "Loan amount",
             "input": { "kind": "number", "min": 1000, "max": 500000, "prefix": "$" }, "value": null,
             "note": { "text": "Most loans are between $10,000 and $50,000.", "style": "info" } },
  "fieldUpdates": [ { "slot": "email", "value": "a@b.co", "display": "a@b.co",
                      "binding": { "apex": "P10_EMAIL", "dom": "#email" } } ],
  "progress": { "done": 1, "total": 6 }, "canGoBack": true }
```

## Status and known limits

- The JavaScript engine and widget are tested: 228 unit tests (`tests/engine.test.js`, `tests/understand.test.js`, `tests/redact.test.js`, `tests/note.test.js`, `tests/repeat-edit.test.js`, `tests/batch.test.js`, `tests/turns.test.js`, `tests/teams.test.js`, `tests/helpdesk.test.js`, `tests/cards.test.js`, `tests/channel.test.js`, `tests/workflow.test.js`, `tests/trip.test.js`,
  `tests/update.test.js`, `tests/verify.test.js`, `tests/lov.test.js`, `tests/mine.test.js`,
  `tests/appuser.test.js`, `tests/phase-e.test.js`, `tests/set.test.js`, `tests/menu.test.js`,
  `tests/email.test.js`, `tests/agent.test.js`, `tests/rest.test.js`, `tests/package.test.js`, `tests/stats.test.js`), plus manual end-to-end runs of the demos.
- **Confirmed in APEX 23.x** (reported from a real install, December 2026):
  - Both region plugins (FlowChat Designer and FlowChat Chat) import and work.
  - The Agent node runs against real AI models.
  - The REST call node calls real APIs.
  - The designer's Admin tab (connectors, REST APIs, AI models, with their tests) works.
  - The Activity tab (statistics, agent usage and conversation transcripts) works, so the FC_DESIGNER and
    FC_ENGINE changes for it compile.
  - The Windows client runs flows through `FC_AUTOMATE`'s ORDS endpoints, including the list of flows.
  - Every FlowChat package compiles, including the parts listed below that haven't been run yet.
- **Not compiled yet:** the Understand step (`und_targets`, `understood`, `und_call`, `und_field_line` and
  `handle_understand` in `FC_ENGINE`). Recompile `db/04_fc_engine.pkb`; it is tested in the JS engine and the designer's Test tab.
- **Not compiled yet:** retention (`purge_conversations`, `purge_check` and `purge_now` in `FC_DESIGNER`). Recompile
  `db/09_fc_designer.sql`; the Retention section is tested against `tests/fake-apex-backend.js`.
- **Compiled, but not yet confirmed in use:** importing a package (`import_package` in `FC_DESIGNER`); agent cards (`show_card`, `FC_AI_TOOLS.CARD`) and formatted
  agent text; REST tools (agent tools of type REST); the designer's editors for lookup lists, agent tools,
  skills and cards; hidden answers; database-error handling in Save changes and Bulk update (not yet
  tried against a real trigger); the Workflow node (needs APEX 23.2 or later, `APEX_WORKFLOW`); the
  Email node; the Post to Teams node (`run_teams`); and the Phase D and E features. Each mirrors the
  JavaScript engine, which the tests above cover.
- **Compiled, but not yet run against the real service** (Teams and Power Automate: not yet possible on the test tenant, which lacks the permissions):
  - `FC_CHANNEL` (`25_fc_channel.sql`): posting to a Teams channel. Mirrors `tools/flowchat-cards.js` (`tests/channel.test.js`).
  - Power Automate calling `FC_AUTOMATE` (Adaptive Cards in Teams). The same endpoints work for the Windows
    client. Mirrors `tools/flowchat-cards.js` (`tests/cards.test.js`).
  - `FC_TEAMS` (Teams outgoing webhook) and its ORDS endpoint (not yet called by Teams). Mirrors `tools/flowchat-teams.js` (`tests/teams.test.js`).
  - The `it_helpdesk` sample (`22_seed_helpdesk_flow.sql`), tested through the JavaScript Teams handler (`tests/helpdesk.test.js`).
- `FC_CLIENT` (batch and turn by turn): running a REST call step from it outside APEX
  (SQL*Plus, a scheduler job) hasn't been tried; Web Credentials probably need an APEX session there.
- Phases 1 to C (`FC_ENGINE`, `FC_DATA`, `FC_DESIGNER`) have been installed and run on Oracle with APEX,
  including the designer's database mode.
- **Standalone designer:** without `data-backend="apex"`, the data source catalog is local. Keep it
  in step with `FC_DATA_SOURCES` through Registration SQL and Import/Export.
- **"Create from table"** lists only the parsing schema's own tables and views (`USER_OBJECTS`).
  Sources on other schemas can still be typed in by hand.
- **Re-upload changed files:** after updating `designer.js` or `designer.css` in APEX, re-upload
  them. APEX versions static file URLs, so browsers pick up the change. On a plain web server,
  force-reload to avoid a cached copy.
- Not done yet: LLM extraction from free text. Repeat items can't contain file answers yet;
  use a separate Ask step for the file.
- When an edit replays the flow, lookups are not re-run. For example, if you change the email,
  the customer lookup keeps its earlier result.
