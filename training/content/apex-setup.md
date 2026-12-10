---
title: APEX setup for the course
kicker: For instructors
prev: instructor-notes
next: index
---

Every lab works in the browser alone. This page is only for the **optional APEX parts**: real connectors, real lookup lists, a real model, a chat region on a page, and the real Activity tab. Do this once per training workspace, about an hour before the course.

## 1. Database objects

Connected as the workspace's parsing schema (for example `FC_TRAIN`):

```sql
-- once, as ADMIN or SYS
grant execute on sys.dbms_crypto to fc_train;
grant create job to fc_train;          -- only for the Retention nightly job
```

```powershell
cd db
sql fc_train/<password>@<db> "@install.sql"
```

`install.sql` creates the tables and packages and seeds the sample flows. It includes the demo scripts below, except `16_seed_agent_demo.sql`: run that one yourself after the install if you teach L9 with a real model.

| Script | Used in |
|---|---|
| `05_demo_connectors.sql` | L4: `check_email`, `lookup_customer`, `create_appointment` |
| `06_demo_data_source.sql` | L5: the `loan_apps` source over a demo table |
| `12_lov_demo.sql` | L4: lookup lists `countries`, `branches` |
| `16_seed_agent_demo.sql` | L9: tool `get_leave_balance`, `book_leave`, skill `leave_policy` |
| `17_rest_endpoints.sql` | L6: REST endpoint registry (add `fx_rates` yourself, below) |

Labs that use connectors not in the demo scripts (`check_trip_dates`, `create_trip_request`, `leave_submit`, `submit_claim`) work in file mode with mocks. To run them in APEX too, create simple functions that return `{"valid": true}` or `{"ok": true, "slots": {"reference": "TRV-1001"}}` and register them in `FC_CONNECTORS`.

## 2. Application and plug-ins

1. Create an application **FlowChat Training** on the parsing schema.
2. **Shared Components › Plug-ins › Import:** `apex/region_type_plugin_com_flowchat_designer.sql`, then `apex/region_type_plugin_com_flowchat_chat.sql`.
3. **Authorization schemes:**
   - `FlowChat Designer`: everyone who takes the course (for example, a member of an APEX group *FC_STUDENTS*);
   - `FlowChat Admin`: instructors only, or everyone if you teach the Admin tab and Retention.
4. **Page 10 · Designer:** a region of type **FlowChat Designer**, Mode *Database*, Admin Authorization Scheme `FlowChat Admin`. Protect the page with `FlowChat Designer`.
5. **Page 20 · Try it:** a form region with items `P20_EMAIL`, `P20_CUSTOMER_NAME`, `P20_BRANCH`, `P20_VISIT_DATE` (format mask `YYYY-MM-DD`) and `P20_REFERENCE`, and a **FlowChat Chat** region with Flow `branch_appointment` and Keep Conversation *Browser Tab* (used in L10).

## 3. Shared workspace etiquette

Everyone shares `FC_FLOWS`, so flow ids would collide. Ask each student to add their initials to the flow id when they save in APEX: `branch_appointment_ps`. The checker doesn't care about the flow id.

## 4. Optional: REST (L6)

```sql
insert into fc_rest_endpoints (endpoint_id, base_url, allowed_methods, timeout_secs, description)
values ('fx_rates', 'https://<your-test-fx-api>', 'GET', 10, 'Training: currency rates');
commit;
```

Add a network ACL for the host, and a wallet for HTTPS if your database needs one (on Autonomous Database it doesn't). Use an internal mock service if you have one: students will make many calls.

## 5. Optional: a model (L8, L9)

Register a provider on the designer's **Admin › AI models** tab, or with SQL:

```sql
insert into fc_ai_providers (provider_id, base_url, model, credential_id, tool_mode, description)
values ('corp_gemma', 'https://<your-openai-compatible-endpoint>/v1', '<model-name>', 'FC_AI_KEY', 'json', 'Training model');
commit;
```

- Create the APEX web credential `FC_AI_KEY` (HTTP header `Authorization: Bearer …`) in the workspace. The key never goes into the flow or the table.
- Use **Test** on the AI models tab before the course.
- For L9, register a second provider `corp_gpt_oss` with `tool_mode = 'native'`, or tell students to use `corp_gemma` for both.
- A small model is enough for Understand. Agents need a model that follows tool instructions well.

## 6. Check before the course

- [ ] Page 10 opens the designer, **Open…** lists the sample flows
- [ ] **Admin › Connectors › Test** on `check_email` returns a result
- [ ] Page 20 runs `branch_appointment` after you publish it from L10
- [ ] (If used) the AI model test answers
- [ ] **Activity** shows the conversations you just ran

## After the course

- Admin › **Retention**: delete the course's conversations. The minimum age is 1 day, so run it the day after the course. Or drop the workspace.
- Remove students from the authorization groups.
