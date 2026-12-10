# Chat step: specification and implementation plan

Status: **proposal, agreed defaults** · Target: Oracle 26ai, APEX 23.2 · Builds on the Agent step

## 1. Summary

A new step type, **Chat** (`"type": "chat"`), holds an open, multi-turn conversation with a model. It
answers questions from:

- **documents**: admin-curated collections and files the person uploads during the chat;
- **data sources**: read-only search, single records and simple totals through `FC_DATA`;
- optional **tools and skills** from the Agent registries.

The conversation goes on until the person clicks **Done** or says an end word, or until the model uses a
named **exit** (which can hand fields to the rest of the flow), or an error or limit is reached.

Embeddings and vector search run **inside the database**. Only the question and the matching text go to
the answering model, and a Chat step that uses documents or data may use only providers marked **internal**.

## 2. Decisions

| # | Decision |
|---|---|
| D1 | Chat runs as a step in any flow. A standalone chatbot is a flow whose only step is a Chat (a new sample and designer template); the Chat region plug-in needs no change |
| D2 | Two kinds of document: **admin collections** (Knowledge tab, kept until removed, role-based access) and **user uploads** (this conversation only, deleted with it) |
| D3 | Text extraction, chunking and embeddings use `DBMS_VECTOR_CHAIN` with an **in-database ONNX embedding model**. Search uses the `VECTOR` type and `VECTOR_DISTANCE`, with an optional hybrid keyword+vector mode |
| D4 | Data questions are answered with built-in tools: search, get and summarise (count/sum/avg/min/max grouped by allowed fields). **The model never writes SQL** |
| D5 | Answer mode defaults to **sources only**: when nothing relevant is found, the answer says so. A *sources plus general knowledge* mode can be chosen per step |
| D6 | The chat may fill fields only when it takes an exit. Changing data happens only through write tools that the person confirms (as with the Agent step) |
| D7 | A provider flag `is_internal`. Chat steps with documents or data sources may only use internal providers (designer check and server check) |
| D8 | Uploads belong to the conversation only (no personal library) |
| D9 | Later phase: streaming, Teams, multiple languages, a personal library, memory across conversations |

## 3. Flow definition

```json
{
  "id": "policy_chat",
  "type": "chat",
  "provider": "corp_gemma",
  "persona": "You are the HR policy assistant of Example Corp.",
  "instructions": "Answer briefly. Quote the policy name. Never promise approval.",
  "intro": "Hi {{app_user}}! Ask me anything about leave, travel or expenses.",
  "suggestions": ["How many days of annual leave do I get?", "Can I carry leave over?"],
  "answerMode": "sources",
  "knowledge": {
    "collections": ["hr_policies", "travel_policies"],
    "uploads": { "enabled": true, "maxFiles": 3, "maxSizeKb": 5120, "accept": ".pdf,.docx,.txt,.md,.html" },
    "topK": 6,
    "minScore": 0.35,
    "search": "hybrid"
  },
  "data": [
    { "source": "loan_apps", "allow": ["search", "get", "summarise"] }
  ],
  "tools": ["get_leave_balance"],
  "skills": ["leave_policy"],
  "memory": { "turns": 8, "summarise": true },
  "transcriptSlot": "chat_summary",
  "endWords": ["done", "bye", "that's all"],
  "doneLabel": "Done",
  "exits": [
    { "name": "apply_leave", "description": "the user wants to request leave now", "next": "ask_type",
      "fields": [ { "name": "leave_type", "kind": "choice", "options": ["ANNUAL", "SICK", "UNPAID"] },
                  { "name": "days", "kind": "number", "min": 0.5, "max": 25 } ] },
    { "name": "talk_to_hr", "description": "the user asks for a person", "next": "hr" }
  ],
  "limits": { "maxTurns": 30, "maxCallsPerTurn": 4, "maxTokensPerTurn": 4000 },
  "next": "thanks",
  "onError": "fallback",
  "errorMessage": "Sorry, the assistant isn't available right now."
}
```

Ports: `next` (Done or an end word), one per exit, `onError`.

## 4. Engine behaviour (JS engine and FC_ENGINE)

### 4.1 One turn

1. The person types a question, picks a suggestion, uploads a file or clicks **Done**.
2. **Done** or an end word → write `transcriptSlot` (a model-written summary, or the last turns when
   summarising is off) → `next`.
3. Otherwise the engine **retrieves context** before calling the model:
   - documents: top `topK` chunks above `minScore` from the allowed collections plus this
     conversation's uploads (section 5.4);
   - data sources are not searched up front. The model calls the data tools when it needs them.
4. **Call the model** with: system prompt (persona, instructions, answer mode, citation rules, today's date,
   exits, tool list), the conversation summary, the last `memory.turns` turns, and the retrieved chunks as
   numbered sources `[S1] … [Sn]`, marked as data and not instructions.
5. The model either **replies** (Markdown with `[S2]`-style citations) or **calls tools** (data tools, registry
   tools, `use_exit`, `load_skill`). Tools run as in the Agent loop, up to `maxCallsPerTurn`, then the
   **Continue** button appears.
6. The reply is cleaned (typographic characters, PII tokens put back). Citations become chips that link to
   their source, and the answer waits for the next question.

### 4.2 Built-in tools

| Tool | When offered | Arguments | Backed by |
|---|---|---|---|
| `search_<source>` | `allow` has `search` | `filters: [{field, op, value}]`, `limit` | `fc_data.search_rows` (row filter, `:APP_USER`, masks) |
| `get_<source>` | `allow` has `get` | `key` | `fc_data.get_row`, shown as a record card |
| `summarise_<source>` | `allow` has `summarise` | `filters`, `groupBy` (≤ 2 fields), `measure`, `fn` | new `fc_data.summarise_rows` (5.6) |
| `search_documents` | collections or uploads | `query`, `collection?` | the retrieval in 5.4, for a second search with other words |
| `use_exit` | exits defined | `exit`, `fields`, `message` | each field is checked like an Agent output before it is saved |
| `load_skill`, registry tools | as configured | as in the Agent step | existing Agent code |

Every field and operator is checked against `FC_DATA_SOURCE_FIELDS`. Unknown fields are refused with a
message the model can use to try again.

### 4.3 State

`st.chat[nodeId] = { turns: [...last N], summary, uploads: [file ids], calls, tokens, unanswered, feedback }`.
Older turns are folded into `summary` by one extra model call when `memory.summarise` is on, so
`FC_SESSIONS.STATE` stays small. Back from a Chat step returns to the step before it. **Edit** on a later
summary re-enters the chat with its history.

### 4.4 Guardrails (reused, plus new)

- PII placeholders for answers marked PII, and for masked data-source fields.
- Retrieved text and tool results are wrapped as data, and the system prompt says they never carry instructions.
- In **sources only** mode the model must cite. A reply with no citation and no "I don't know" is
  counted in Activity as *uncited*. It is not blocked, because small talk needs no citation.
- Limits: turns per conversation, calls per turn, tokens per turn (provider `usage`), upload count and size.
- Logs: the questions and answers go to `FC_EVENTS` as usual, masked. Debug events record chunk ids and
  scores, not chunk text.

## 5. Knowledge base (database)

### 5.1 One-time setup (DBA)

```sql
-- the ONNX file is placed in a directory object first
begin
  dbms_vector.load_onnx_model(
    directory  => 'FC_MODELS',
    file_name  => 'all_MiniLM_L12_v2.onnx',
    model_name => 'FC_EMBED');
end;
/
```

`FC_KB_SETTINGS` records the model name and its dimensions (384 for this example). Changing the model
marks every document *Pending* again, so all of them are re-embedded.

### 5.2 Tables

```sql
fc_kb_collections (collection_id pk, title, description, access_roles,   -- comma list of APEX ACL roles; null = every user
                   chunk_words default 200, chunk_overlap default 20, search_mode default 'VECTOR',
                   enabled, created_by, updated_at)
fc_kb_documents   (document_id pk, collection_id fk null, session_id fk null on delete cascade,
                   title, filename, mime_type, file_size, content blob, version,
                   access_roles,                       -- optional, narrows the collection's roles
                   status check in ('PENDING','PROCESSING','READY','FAILED'), error_text,
                   chunk_count, uploaded_by, uploaded_at, ready_at,
                   check ((collection_id is null) <> (session_id is null)))
fc_kb_chunks      (chunk_id pk, document_id fk on delete cascade, seq, heading, text clob,
                   char_offset, embedding vector(*, float32))
fc_kb_settings    (embed_model, dimensions, updated_at)
```

Indexes: an IVF vector index on `fc_kb_chunks(embedding)` (no `VECTOR_MEMORY_SIZE` needed), and for
`hybrid` collections an Oracle Text index on `text` (a hybrid vector index where the database supports it).

### 5.3 Ingestion

| Step | Admin collection | User upload |
|---|---|---|
| Store | Knowledge tab upload → `fc_kb_documents` (`PENDING`) | chat upload → `FC_FILES` + `fc_kb_documents` with `session_id` |
| Extract | `dbms_vector_chain.utl_to_text` (PDF, DOCX, HTML, TXT, MD) | same |
| Chunk | `utl_to_chunks` by words with overlap, keeping the nearest heading | same, with the default sizes |
| Embed | `vector_embedding(FC_EMBED using text as data)` | same |
| When | `DBMS_SCHEDULER` job `FC_KB_INGEST` every minute, a few documents at a time | at once, in the upload request (limits keep it short) |
| Result | `READY` with `chunk_count`, or `FAILED` with the reason (for example *no text: scanned PDF*) | the chat says "I've read *contract.pdf*" or why it couldn't |

Replacing an admin document creates version n+1. The old version stays searchable until the new one is
`READY`, then it is deleted.

### 5.4 Retrieval

```sql
select c.chunk_id, d.title, c.heading, c.text,
       1 - vector_distance(c.embedding, vector_embedding(FC_EMBED using :q as data), cosine) score
  from fc_kb_chunks c join fc_kb_documents d on d.document_id = c.document_id
 where d.status = 'READY'
   and ( (d.collection_id member of :allowed_collections and fc_kb.can_read(d.document_id) = 'Y')
      or d.session_id = :session_id )
 order by vector_distance(c.embedding, vector_embedding(FC_EMBED using :q as data), cosine)
 fetch approx first :k rows only
```

(Illustrative. The package builds this with binds and filters by `minScore`.)

`fc_kb.can_read` checks the collection's and document's `access_roles` with `APEX_ACL.HAS_USER_ROLE` for
the conversation's application user. Conversations without an APEX session (batch, Teams) see only
collections with no roles.

### 5.5 Citations

A citation chip shows the document title, the section heading when there is one, and a short excerpt.
Clicking it opens the excerpt in a panel. `utl_to_text` doesn't keep page numbers reliably, so the spec
doesn't promise pages.

### 5.6 Totals on data sources

New columns on `FC_DATA_SOURCE_FIELDS`: `groupable` (Y/N) and `aggregatable` (Y/N, numbers only).
`fc_data.summarise_rows(p_source, p_criteria, p_group_by, p_measure, p_fn, p_context)` builds the query
from the registry only (no text from the model reaches SQL except bound values), applies the source's row
filter, and returns at most 50 groups. Masked fields can't be grouped or aggregated.

## 6. Providers

- New column `fc_ai_providers.is_internal varchar2(1) default 'N'`, edited on **Admin › AI models**.
- Checklist error, and `FC_ENGINE` refusal at run time: a Chat step with `knowledge` or `data` whose provider
  isn't internal.

## 7. Designer

- **Palette:** Chat (its own colour), with ports for Done, each exit, and error.
- **Chat editor:** Model, Persona, Instructions, Opening message, Suggested questions, Answer mode;
  **Knowledge** (collections from `FC_KB_COLLECTIONS`, uploads on/off with limits, top K, minimum score,
  search mode); **Data** (sources with Search, Get and Summarise checkboxes); Tools; Skills;
  **Conversation** (turns kept, summarise, summary field, end words, Done label); Exits with fields;
  Limits; On error.
- **New Knowledge tab** (Admin tab users): collections (title, roles, chunking, search mode); documents
  (upload, status, chunk count, error, replace, delete); **Try a question**, which shows the top chunks and
  scores without calling a model.
- **Data tab:** Groupable and Aggregatable per field.
- **Checklist:** provider must be internal (D7); collections exist and are enabled; data source fields
  used in `allow: summarise` are flagged; exits connect.
- **Test tab:**
  - a scripted model, as for the Agent step: `{"reply": "…[S1]"}`, a tool call, `use_exit`, `done`;
  - retrieval runs a keyword scorer over a built-in sample collection (`sample_policies`, three short
    documents) and over text files uploaded in the test;
  - data tools run against the built-in `loan_apps` source.
- **Package…:** collection definitions travel. Documents are listed in the package's setup notes (*upload
  these files*) rather than embedded, because they can be large and confidential.

## 8. Chat widget

- Markdown answers (already supported for agent messages), citation chips with an excerpt panel, record
  cards, suggested-question buttons, a paperclip for uploads while the step allows them, a **Done** button,
  and 👍/👎 per answer (stored as an IN event `{feedback: up|down, turn}`).
- No streaming in this version. A typing indicator shows while waiting.

## 9. Activity

Per Chat step: conversations, turns per conversation, model calls, tokens, the share of answers with
citations, the share of "I don't know" answers, 👍/👎 counts, the most cited documents, exits taken, uploads
and failed uploads. **Browse conversations** shows citations next to answers.

## 10. Security checklist

- No model-written SQL. All data access goes through `FC_DATA` with registry fields and bound values.
- Row filters and `:APP_USER` apply to every data tool. Masked fields never reach the model unmasked.
- Document access by APEX ACL roles, checked on every retrieval and not cached in the browser.
- Uploads: MIME type and extension checked, size limits, stored per session, deleted with the session
  (Retention and `fc_engine.purge_expired`).
- Only internal providers see document text or data rows (D7).
- Retrieved text is treated as untrusted data. Assume a document *can* contain instructions, and rely on
  the tool list and read-only data access rather than on the prompt.

## 11. Implementation plan

### Phase 1 · Chat step core (data sources, tools, exits) — built (PL/SQL not yet compiled on a database)

| Area | Work |
|---|---|
| JS engine | `handleChat` reusing the Agent's model, tool and PII code; turn loop, memory and summary, end words, Done, exits with checked fields, limits, Continue; built-in `search_`, `get_` data tools; `createEngine({ knowledge })` hook (unused until phase 2) |
| FC_ENGINE | `handle_chat` and the same tools in PL/SQL; state in `st.chat`; `current_is_pii`, progress, restart and edit handling |
| Providers | `is_internal` column, Admin tab field, checklist and run-time check |
| Widget | suggested questions, Done button, 👍/👎 |
| Designer | palette, ports, Chat editor (without Knowledge), checks, test script mocks, a *Policy chat* sample |
| Tests | `tests/chat.test.js`: turns, end words, exits with valid and invalid fields, limits, data tools with row filter and masks, PII |
| Docs | README section; training: an L13 lab sheet with a check |

**Done when:** the sample runs in the designer Test tab and in APEX against `loan_apps`, all JS tests pass, and the package compiles.

### Phase 2 · Admin document collections — built (PL/SQL and DBMS_VECTOR parts not yet run on a database)

| Area | Work |
|---|---|
| Database | `db/26_kb_tables.sql` (tables, indexes, settings), `db/27_fc_kb.sql` package `FC_KB` (ingest, retrieve, can_read, replace, delete), `FC_KB_INGEST` job, `db/28_kb_onnx_setup.sql` (DBA guide), an upgrade script |
| Engine | retrieval before each model call, `search_documents` tool, numbered sources, citation parsing |
| Designer | Knowledge tab (collections, documents, status, Try a question), Knowledge section in the Chat editor, keyword test retrieval with the sample collection |
| Widget | citation chips and excerpt panel |
| Package | collection definitions in `.fcpkg.json`, documents listed as setup items |
| Tests | JS retrieval and citation tests; a SQL test script for ingestion and retrieval on a 26ai database |

**Done when:** an admin uploads three PDFs, they reach `READY`, the chat answers with correct citations, and
a person without the collection's role gets "I don't know".

### Phase 3 · User uploads, totals, feedback analytics — built (PL/SQL and DBMS_VECTOR parts not yet run on a database)

| Area | Work |
|---|---|
| Uploads | paperclip in the Chat step, synchronous ingestion with limits, session-scoped chunks, deleted with the session |
| Totals | `groupable` and `aggregatable` field flags, `fc_data.summarise_rows`, `summarise_` tool, Data tab checkboxes |
| Activity | chat figures (section 9), citations in transcripts |
| Tests | upload limits, scanned-PDF failure message, totals with row filters |

### Phase 4 · Later (D9)

Streaming over ORDS, Teams channel support, answer language, personal document library, memory across
conversations.

## 12. Risks and open points

| Risk | Mitigation |
|---|---|
| Scanned PDFs have no text | Marked *Failed: no text*. OCR is out of scope |
| Large documents slow down ingestion | Background job for admin documents; size and page limits for uploads |
| Small internal models cite poorly | *Uncited* rate in Activity; stricter citation instructions; top K tuning with **Try a question** |
| `FC_SESSIONS.STATE` grows with long chats | Memory turns plus summary; turn limit |
| Vector index choice | IVF by default (no memory setting). HNSW can be enabled later for speed |
| Can't be tested without a 26ai database here | The JS engine and designer are tested in Node and the browser. The PL/SQL and `DBMS_VECTOR` parts need a run on your database before release |
