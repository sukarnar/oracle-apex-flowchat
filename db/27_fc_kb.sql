-- Owner: Sukarna Chinchod
--------------------------------------------------------------------------------
-- FC_KB: the knowledge base behind the Chat step's documents (Oracle 23ai / 26ai). Optional.
--
--   Ingest    DBMS_VECTOR_CHAIN.UTL_TO_TEXT (PDF, DOCX, HTML, TXT, MD) -> UTL_TO_CHUNKS (words, overlap)
--             -> VECTOR_EMBEDDING(<model> USING ... AS DATA) with the in-database ONNX model in FC_KB_SETTINGS.
--             The FC_KB_INGEST scheduler job runs ingest_pending every minute.
--   Retrieve  cosine VECTOR_DISTANCE over the READY chunks of the collections the user may read
--             (APEX ACL roles), optionally re-ranked with Oracle Text keywords (HYBRID).
--   Designer  fc_kb.designer(action, payload, is_admin, user): the Knowledge tab's actions, called by
--             FC_DESIGNER (dynamic SQL, so FC_DESIGNER and FC_ENGINE compile without this package).
--
-- Run after 26_kb_tables.sql. Safe to re-run.
--------------------------------------------------------------------------------
set define off
create or replace package fc_kb authid definer as
  -- Stores a file in a collection as PENDING (the job, or ingest_document, reads it). p_replaces: the
  -- document this one is a new version of (kept and searchable until the new one is READY). Returns its id.
  function add_document (p_collection in varchar2, p_title in varchar2, p_filename in varchar2,
                         p_mime_type in varchar2, p_content in blob, p_user in varchar2 default null,
                         p_replaces in number default null) return number;
  procedure delete_document (p_document_id in number);
  -- Extracts, chunks and embeds one document (own transaction). READY with chunk_count, or FAILED with the reason.
  procedure ingest_document (p_document_id in number);
  -- The job's work: up to p_max PENDING documents, oldest first. Does nothing until a model is set.
  procedure ingest_pending (p_max in pls_integer default 5);
  -- A file attached in a chat (knowledge.uploads): stored for this conversation only (deleted with it), read at
  -- once in the caller's transaction (FC_ENGINE has checked its type and size). Returns {ok, document, chunks} or {ok: false, error}.
  function upload_json (p_session_id in varchar2, p_filename in varchar2, p_mime_type in varchar2, p_content in blob,
                        p_user in varchar2, p_max_chunks in number default 400) return clob;
  -- Removes a conversation's uploads (all, or one document): restart.
  procedure remove_uploads (p_session_id in varchar2, p_document_id in number default null);
  -- Sets the embedding model (a mining model loaded with DBMS_VECTOR.LOAD_ONNX_MODEL) and marks every
  -- document PENDING again, so all are re-embedded with it.
  procedure set_model (p_model in varchar2, p_dimensions in number);
  -- Creates (or re-creates) the FC_KB_INGEST job: every minute, a few documents at a time.
  procedure create_job;
  -- 'Y' when p_user may read a collection / document with these roles (comma-separated APEX ACL role static
  -- ids; null = everyone). Without an APEX session (batch, Teams) only role-free items are readable.
  function can_read (p_roles in varchar2, p_user in varchar2) return varchar2;
  -- Top passages for a question: [{id, collection, document, title, heading, text, score}], best first,
  -- score = 1 - cosine distance (0..1), at least p_min_score. p_session_id adds that conversation's uploads.
  function retrieve (p_query in varchar2, p_collections in json_array_t, p_top_k in pls_integer default 6,
                     p_min_score in number default 0.35, p_user in varchar2 default null,
                     p_session_id in varchar2 default null, p_mode in varchar2 default 'vector') return json_array_t;
  -- Same, JSON in and out (called by FC_ENGINE with dynamic SQL).
  -- p_session_id: also search the files attached in that conversation (null: collections only).
  function retrieve_json (p_query in varchar2, p_collections in clob, p_top_k in number, p_min_score in number,
                          p_user in varchar2, p_session_id in varchar2, p_mode in varchar2) return clob;
  -- The Knowledge tab: kbList, kbDocuments, kbSaveCollection, kbDeleteCollection, kbUpload, kbDeleteDocument,
  -- kbProcess, kbTry, kbSetModel. Returns the response's data as JSON; raises -20050 (invalid) / -20056 (forbidden).
  function designer (p_action in varchar2, p_payload in clob, p_is_admin in varchar2, p_user in varchar2) return clob;
end fc_kb;
/
create or replace package body fc_kb as
  c_max_bytes constant number := 20 * 1024 * 1024;
  c_types     constant varchar2(200) := ',pdf,docx,doc,txt,md,html,htm,rtf,odt,pptx,';

  function jstr (p_obj in json_object_t, p_key in varchar2) return varchar2 is
    l_el json_element_t;
  begin
    if p_obj is null or not p_obj.has(p_key) then return null; end if;
    l_el := p_obj.get(p_key);
    if l_el.is_null then return null;
    elsif l_el.is_string then return p_obj.get_string(p_key);
    elsif l_el.is_true then return 'true';
    elsif l_el.is_false then return 'false';
    end if;
    return l_el.to_string;
  end jstr;

  procedure invalid (p_msg in varchar2) is
  begin
    raise_application_error(-20050, 'INVALID: ' || p_msg);
  end invalid;

  function model_name return varchar2 is
    l_m varchar2(128);
  begin
    select embed_model into l_m from fc_kb_settings where id = 1;
    if l_m is null then return null; end if;
    return dbms_assert.simple_sql_name(l_m);
  exception when no_data_found then
    return null;
  end model_name;

  function can_read (p_roles in varchar2, p_user in varchar2) return varchar2 is
    l_app number := nv('APP_ID');
  begin
    if trim(p_roles) is null then return 'Y'; end if;
    if l_app is null or p_user is null then return 'N'; end if;
    for r in (select trim(column_value) role_id from table(apex_string.split(p_roles, ','))) loop
      if r.role_id is not null
         and apex_acl.has_user_role(p_application_id => l_app, p_user_name => p_user, p_role_static_id => r.role_id) then
        return 'Y';
      end if;
    end loop;
    return 'N';
  exception when others then
    return 'N';
  end can_read;

  ------------------------------------------------------------------------------
  -- documents
  ------------------------------------------------------------------------------
  function extension (p_filename in varchar2) return varchar2 is
  begin
    return lower(regexp_substr(p_filename, '\.([[:alnum:]]+)$', 1, 1, null, 1));
  end extension;

  function add_document (p_collection in varchar2, p_title in varchar2, p_filename in varchar2,
                         p_mime_type in varchar2, p_content in blob, p_user in varchar2 default null,
                         p_replaces in number default null) return number is
    l_id  number;
    l_ver number := 1;
    l_n   pls_integer;
  begin
    select count(*) into l_n from fc_kb_collections where collection_id = p_collection;
    if l_n = 0 then invalid('there is no collection "' || p_collection || '".'); end if;
    if p_content is null or dbms_lob.getlength(p_content) = 0 then invalid('the file is empty.'); end if;
    if dbms_lob.getlength(p_content) > c_max_bytes then invalid('the file is larger than 20 MB.'); end if;
    if instr(c_types, ',' || extension(p_filename) || ',') = 0 then
      invalid('"' || p_filename || '" is not a supported type (PDF, Word, text, Markdown, HTML, RTF, ODT, PowerPoint).');
    end if;
    if p_replaces is not null then
      select max(version) + 1 into l_ver from fc_kb_documents where document_id = p_replaces and collection_id = p_collection;
      if l_ver is null then invalid('the document to replace is not in this collection.'); end if;
    end if;
    insert into fc_kb_documents (collection_id, title, filename, mime_type, file_size, content, version, replaces_id,
                                 status, uploaded_by)
    values (p_collection, substr(nvl(trim(p_title), regexp_replace(p_filename, '\.[^.]*$')), 1, 400), substr(p_filename, 1, 400),
            substr(p_mime_type, 1, 200), dbms_lob.getlength(p_content), p_content, l_ver, p_replaces, 'PENDING',
            substr(nvl(p_user, coalesce(sys_context('APEX$SESSION', 'APP_USER'), user)), 1, 255))
    returning document_id into l_id;
    return l_id;
  end add_document;

  procedure delete_document (p_document_id in number) is
  begin
    delete from fc_kb_documents where document_id = p_document_id;
  end delete_document;

  -- The section heading for a chunk: its own first line when that is a heading, else the nearest heading
  -- line before it (Markdown "#", or a short line without closing punctuation that starts with a capital).
  function is_heading (p_line in varchar2) return varchar2 is
    l varchar2(4000) := trim(p_line);
  begin
    if regexp_like(l, '^#{1,6}[[:space:]]+[^[:space:]]') then return trim(regexp_replace(l, '^#{1,6}[[:space:]]+')); end if;
    if length(l) between 3 and 80 and not regexp_like(l, '[.,;:!?)"]$') and regexp_like(l, '^[[:upper:][:digit:]]')
       and regexp_count(l, '[[:space:]]+') < 10 then
      return l;
    end if;
    return null;
  end is_heading;

  function heading_for (p_text in clob, p_offset in number, p_chunk in clob) return varchar2 is
    l_before varchar2(32767);
    l_first  varchar2(4000) := trim(regexp_substr(dbms_lob.substr(p_chunk, 400, 1), '^[^' || chr(10) || ']+'));
    l_lines  apex_t_varchar2;
    l_h      varchar2(4000);
    l_from   number;
  begin
    l_h := is_heading(l_first);
    if l_h is not null then return substr(l_h, 1, 400); end if;
    if nvl(p_offset, 0) <= 0 then return null; end if;
    l_from   := greatest(1, p_offset - 3000);
    l_before := dbms_lob.substr(p_text, least(3000, p_offset - l_from + 1), l_from);
    l_lines  := apex_string.split(l_before, chr(10));
    for i in reverse 1 .. l_lines.count loop
      l_h := is_heading(l_lines(i));
      if l_h is not null then return substr(l_h, 1, 400); end if;
    end loop;
    return null;
  end heading_for;

  procedure finish_doc (p_id in number, p_status in varchar2, p_error in varchar2, p_chunks in number) is
    l_rep number;
  begin
    update fc_kb_documents
       set status = p_status, error_text = substr(p_error, 1, 4000), chunk_count = p_chunks,
           ready_at = case when p_status = 'READY' then systimestamp end
     where document_id = p_id
    returning replaces_id into l_rep;
    -- the new version is searchable: the old one goes
    if p_status = 'READY' and l_rep is not null then
      delete from fc_kb_documents where document_id = l_rep;
      update fc_kb_documents set replaces_id = null where document_id = p_id;
    end if;
  end finish_doc;

  -- The work of ingest_document. p_commit: commit each stage (the job, the Knowledge tab) or leave it all
  -- in the caller's transaction (a chat upload, read during the conversation's request). p_max_chunks: fail
  -- a document longer than that.
  procedure ingest_core (p_document_id in number, p_commit in boolean, p_max_chunks in pls_integer default null) is
    l_doc    fc_kb_documents%rowtype;
    l_col    fc_kb_collections%rowtype;
    l_model  varchar2(128) := model_name;
    l_text   clob;
    l_c      json_object_t;
    l_data   clob;
    l_head   varchar2(400);
    l_vec    vector;
    l_n      pls_integer := 0;
    l_words  number := 200;
    l_over   number := 20;
    l_params varchar2(1000);
    l_off    number;
    e_too_long exception;
    procedure done is begin if p_commit then commit; end if; end done;
  begin
    begin
      select * into l_doc from fc_kb_documents where document_id = p_document_id for update;
    exception when no_data_found then
      return;
    end;
    if l_model is null then
      update fc_kb_documents set error_text = 'No embedding model is set yet (see 28_kb_onnx_setup.sql).' where document_id = p_document_id;
      done;
      return;
    end if;
    if l_doc.collection_id is not null then
      select * into l_col from fc_kb_collections where collection_id = l_doc.collection_id;
      l_words := l_col.chunk_words;
      l_over  := least(l_col.chunk_overlap, trunc(l_col.chunk_words / 5));
    end if;
    update fc_kb_documents set status = 'PROCESSING', error_text = null where document_id = p_document_id;
    delete from fc_kb_chunks where document_id = p_document_id;
    done;

    begin
      l_text := dbms_vector_chain.utl_to_text(l_doc.content, json('{"plaintext":"true","charset":"UTF8"}'));
    exception when others then
      finish_doc(p_document_id, 'FAILED', 'Could not read the text: ' || regexp_replace(sqlerrm, '^ORA-[0-9]+: '), null);
      done;
      return;
    end;
    if l_text is null or dbms_lob.getlength(l_text) = 0 or trim(dbms_lob.substr(l_text, 4000, 1)) is null then
      finish_doc(p_document_id, 'FAILED', 'No text found in this file. A scanned PDF needs OCR before it can be used.', 0);
      done;
      return;
    end if;

    savepoint fc_kb_chunks_sp;
    begin
      l_params := '{"by":"words","max":"' || l_words || '","overlap":"' || l_over
               || '","split":"recursively","language":"american","normalize":"all"}';
      for ch in (select column_value cv from table(dbms_vector_chain.utl_to_chunks(l_text, json(l_params)))) loop
        l_c    := json_object_t.parse(ch.cv);
        l_data := l_c.get_clob('chunk_data');
        if l_data is not null and dbms_lob.getlength(l_data) > 0 then
          if p_max_chunks is not null and l_n >= p_max_chunks then raise e_too_long; end if;
          l_off  := l_c.get_number('chunk_offset');
          l_head := heading_for(l_text, l_off, l_data);
          -- the title and heading are embedded with the text: they carry much of a passage's meaning
          execute immediate 'select vector_embedding(' || l_model || ' using :t as data) from dual'
            into l_vec using to_clob(l_doc.title || case when l_head is not null then ' > ' || l_head end || chr(10)) || l_data;
          l_n := l_n + 1;
          insert into fc_kb_chunks (document_id, seq, heading, text, char_offset, embedding)
          values (p_document_id, l_n, l_head, l_data, l_off, l_vec);
        end if;
      end loop;
      finish_doc(p_document_id, case when l_n > 0 then 'READY' else 'FAILED' end,
                 case when l_n = 0 then 'No text found in this file. A scanned PDF needs OCR before it can be used.' end, l_n);
      done;
    exception
      when e_too_long then
        rollback to fc_kb_chunks_sp;
        finish_doc(p_document_id, 'FAILED', 'The file is too long for a chat (more than ' || p_max_chunks || ' passages).', null);
        done;
      when others then
        rollback to fc_kb_chunks_sp;
        finish_doc(p_document_id, 'FAILED', 'Could not index the text: ' || regexp_replace(sqlerrm, '^ORA-[0-9]+: '), null);
        done;
    end;
  end ingest_core;

  procedure ingest_document (p_document_id in number) is
    pragma autonomous_transaction;
  begin
    ingest_core(p_document_id, true);
    commit;
  exception when others then
    rollback;
    raise;
  end ingest_document;

  function upload_json (p_session_id in varchar2, p_filename in varchar2, p_mime_type in varchar2, p_content in blob,
                        p_user in varchar2, p_max_chunks in number default 400) return clob is
    l_id   number;
    l_r    json_object_t := json_object_t();
    l_doc  fc_kb_documents%rowtype;
  begin
    if p_session_id is null then invalid('no conversation.'); end if;
    insert into fc_kb_documents (session_id, title, filename, mime_type, file_size, content, status, uploaded_by)
    values (p_session_id, substr(p_filename, 1, 400), substr(p_filename, 1, 400), substr(p_mime_type, 1, 200),
            dbms_lob.getlength(p_content), p_content, 'PENDING', substr(p_user, 1, 255))
    returning document_id into l_id;
    ingest_core(l_id, false, nvl(p_max_chunks, 400));
    select * into l_doc from fc_kb_documents where document_id = l_id;
    if l_doc.status = 'READY' then
      l_r.put('ok', true);
      l_r.put('document', to_char(l_id));
      l_r.put('chunks', l_doc.chunk_count);
    else
      delete from fc_kb_documents where document_id = l_id;
      l_r.put('ok', false);
      l_r.put('error', nvl(l_doc.error_text, 'The file could not be read.'));
    end if;
    return l_r.to_clob;
  end upload_json;

  procedure remove_uploads (p_session_id in varchar2, p_document_id in number default null) is
  begin
    delete from fc_kb_documents
     where session_id = p_session_id and (p_document_id is null or document_id = p_document_id);
  end remove_uploads;

  procedure ingest_pending (p_max in pls_integer default 5) is
    l_ids sys.odcinumberlist;
  begin
    if model_name is null then return; end if;
    -- documents stuck in PROCESSING for over an hour (a killed job) are tried again
    update fc_kb_documents set status = 'PENDING'
     where status = 'PROCESSING' and uploaded_at < systimestamp - interval '1' hour
       and (ready_at is null);
    commit;
    select document_id bulk collect into l_ids
      from (select document_id from fc_kb_documents where status = 'PENDING' order by uploaded_at)
     where rownum <= greatest(1, nvl(p_max, 5));
    for i in 1 .. l_ids.count loop
      ingest_document(l_ids(i));
    end loop;
  end ingest_pending;

  procedure set_model (p_model in varchar2, p_dimensions in number) is
    l_n pls_integer;
  begin
    select count(*) into l_n from user_mining_models where model_name = upper(dbms_assert.simple_sql_name(p_model));
    if l_n = 0 then invalid('there is no model "' || p_model || '" in this schema (load it with DBMS_VECTOR.LOAD_ONNX_MODEL).'); end if;
    update fc_kb_settings set embed_model = upper(p_model), dimensions = p_dimensions, updated_at = systimestamp where id = 1;
    if sql%rowcount = 0 then insert into fc_kb_settings (id, embed_model, dimensions) values (1, upper(p_model), p_dimensions); end if;
    delete from fc_kb_chunks;
    update fc_kb_documents set status = 'PENDING', chunk_count = null, error_text = null where status in ('READY', 'FAILED', 'PROCESSING');
  end set_model;

  procedure create_job is
  begin
    begin
      dbms_scheduler.drop_job('FC_KB_INGEST', force => true);
    exception when others then
      if sqlcode <> -27475 then raise; end if;   -- the job does not exist
    end;
    dbms_scheduler.create_job(
      job_name        => 'FC_KB_INGEST',
      job_type        => 'PLSQL_BLOCK',
      job_action      => 'begin fc_kb.ingest_pending(5); end;',
      start_date      => systimestamp,
      repeat_interval => 'FREQ=MINUTELY;INTERVAL=1',
      enabled         => true,
      comments        => 'FlowChat: extracts, chunks and embeds uploaded knowledge documents');
  end create_job;

  ------------------------------------------------------------------------------
  -- retrieval
  ------------------------------------------------------------------------------
  -- Oracle Text query from free text: up to 12 words of 3+ characters, {escaped}, ACCUM.
  function text_query (p_q in varchar2) return varchar2 is
    l_out varchar2(4000);
    l_w   varchar2(200);
  begin
    for i in 1 .. 12 loop
      l_w := lower(regexp_substr(p_q, '[[:alnum:]]{3,}', 1, i));
      exit when l_w is null;
      l_out := l_out || case when l_out is not null then ' ACCUM ' end || '{' || l_w || '}';
    end loop;
    return l_out;
  end text_query;

  function retrieve (p_query in varchar2, p_collections in json_array_t, p_top_k in pls_integer default 6,
                     p_min_score in number default 0.35, p_user in varchar2 default null,
                     p_session_id in varchar2 default null, p_mode in varchar2 default 'vector') return json_array_t is
    type t_num_map is table of number index by varchar2(40);
    l_model  varchar2(128) := model_name;
    l_cols   apex_t_varchar2 := apex_t_varchar2();
    l_hybrid apex_t_varchar2 := apex_t_varchar2();
    l_qv     vector;
    l_out    json_array_t := json_array_t();
    l_o      json_object_t;
    l_k      pls_integer := least(greatest(nvl(p_top_k, 6), 1), 20);
    l_fetch  pls_integer;
    l_min    number := nvl(p_min_score, 0.35);
    l_kw     t_num_map;
    l_ids    sys.odcinumberlist;
    l_scores sys.odcinumberlist;
    l_tq     varchar2(4000);
    l_score  number;
    type t_hit is record (chunk_id number, collection_id varchar2(100), document_id number, title varchar2(400),
                          heading varchar2(400), text clob, score number);
    type t_hits is table of t_hit;
    l_hits   t_hits := t_hits();
    l_tmp    t_hit;
    l_el     json_object_t := json_object_t();
    l_cid    varchar2(100);
  begin
    if trim(p_query) is null or l_model is null then return l_out; end if;
    if p_collections is not null then
      for i in 0 .. p_collections.get_size - 1 loop
        l_el.put('v', p_collections.get(i));
        l_cid := substr(jstr(l_el, 'v'), 1, 100);
        for c in (select collection_id, access_roles, search_mode from fc_kb_collections
                   where collection_id = l_cid and enabled = 'Y') loop
          if can_read(c.access_roles, p_user) = 'Y' then
            l_cols.extend; l_cols(l_cols.count) := c.collection_id;
            if c.search_mode = 'HYBRID' then l_hybrid.extend; l_hybrid(l_hybrid.count) := c.collection_id; end if;
          end if;
        end loop;
      end loop;
    end if;
    if l_cols.count = 0 and p_session_id is null then return l_out; end if;

    execute immediate 'select vector_embedding(' || l_model || ' using :q as data) from dual' into l_qv using substr(p_query, 1, 4000);
    l_fetch := l_k * 4;

    -- keyword scores (0..1) for HYBRID collections, when Oracle Text is there
    if lower(p_mode) = 'hybrid' and l_hybrid.count > 0 then
      l_tq := text_query(p_query);
      if l_tq is not null then
        begin
          execute immediate q'[
            select c.chunk_id, score(1) from fc_kb_chunks c join fc_kb_documents d on d.document_id = c.document_id
             where d.status = 'READY' and d.collection_id in (select column_value from table(:cols))
               and contains(c.text, :tq, 1) > 0
             order by score(1) desc fetch first 50 rows only]'
            bulk collect into l_ids, l_scores using l_hybrid, l_tq;
          for i in 1 .. l_ids.count loop l_kw(to_char(l_ids(i))) := least(l_scores(i), 100) / 100; end loop;
        exception when others then
          null;   -- no Oracle Text index: vector only
        end;
      end if;
    end if;

    for r in (select c.chunk_id, d.collection_id, d.document_id, d.title, d.access_roles, c.heading, c.text,
                     vector_distance(c.embedding, l_qv, cosine) dist
                from fc_kb_chunks c join fc_kb_documents d on d.document_id = c.document_id
               where d.status = 'READY'
                 and (d.collection_id in (select column_value from table(l_cols))
                      or (p_session_id is not null and d.session_id = p_session_id))
               order by vector_distance(c.embedding, l_qv, cosine)
               fetch approx first l_fetch rows only) loop
      if can_read(r.access_roles, p_user) = 'Y' then
        l_score := 1 - r.dist;
        if l_kw.exists(to_char(r.chunk_id)) then l_score := 0.7 * l_score + 0.3 * l_kw(to_char(r.chunk_id)) + 0.05; end if;
        if l_score >= l_min then
          l_tmp.chunk_id := r.chunk_id; l_tmp.collection_id := r.collection_id; l_tmp.document_id := r.document_id;
          l_tmp.title := r.title; l_tmp.heading := r.heading; l_tmp.text := r.text; l_tmp.score := round(least(l_score, 1), 4);
          l_hits.extend; l_hits(l_hits.count) := l_tmp;
        end if;
      end if;
    end loop;

    -- best first (keyword boosts can reorder), top k
    for i in 1 .. l_hits.count loop
      for j in i + 1 .. l_hits.count loop
        if l_hits(j).score > l_hits(i).score then l_tmp := l_hits(i); l_hits(i) := l_hits(j); l_hits(j) := l_tmp; end if;
      end loop;
    end loop;
    for i in 1 .. least(l_hits.count, l_k) loop
      l_o := json_object_t();
      l_o.put('id', to_char(l_hits(i).chunk_id));
      l_o.put('collection', l_hits(i).collection_id);
      l_o.put('document', to_char(l_hits(i).document_id));
      l_o.put('title', l_hits(i).title);
      l_o.put('heading', l_hits(i).heading);
      l_o.put('text', l_hits(i).text);
      l_o.put('score', l_hits(i).score);
      l_out.append(l_o);
    end loop;
    return l_out;
  end retrieve;

  function retrieve_json (p_query in varchar2, p_collections in clob, p_top_k in number, p_min_score in number,
                          p_user in varchar2, p_session_id in varchar2, p_mode in varchar2) return clob is
  begin
    return retrieve(p_query, case when p_collections is not null then json_array_t.parse(p_collections) end,
                    p_top_k, p_min_score, p_user, p_session_id, nvl(p_mode, 'vector')).to_clob;
  end retrieve_json;

  ------------------------------------------------------------------------------
  -- the designer's Knowledge tab
  ------------------------------------------------------------------------------
  function iso (p_ts in timestamp with time zone) return varchar2 is
  begin
    return to_char(sys_extract_utc(p_ts), 'YYYY-MM-DD"T"HH24:MI:SS"Z"');
  end iso;

  function list_all (p_is_admin in varchar2) return clob is
    l_o    json_object_t := json_object_t();
    l_arr  json_array_t  := json_array_t();
    l_c    json_object_t;
    l_n    pls_integer;
  begin
    l_o.put('installed', true);
    for s in (select embed_model, dimensions from fc_kb_settings where id = 1) loop
      l_o.put('model', s.embed_model);
      l_o.put('dimensions', s.dimensions);
      select count(*) into l_n from user_mining_models where model_name = s.embed_model;
      l_o.put('modelReady', l_n > 0);
    end loop;
    select count(*) into l_n from user_scheduler_jobs where job_name = 'FC_KB_INGEST' and enabled = 'TRUE';
    l_o.put('job', l_n > 0);
    for c in (select k.*,
                     (select count(*) from fc_kb_documents d where d.collection_id = k.collection_id) docs,
                     (select count(*) from fc_kb_documents d where d.collection_id = k.collection_id and d.status = 'READY') ready,
                     (select count(*) from fc_kb_documents d where d.collection_id = k.collection_id and d.status in ('PENDING', 'PROCESSING')) pending,
                     (select count(*) from fc_kb_documents d where d.collection_id = k.collection_id and d.status = 'FAILED') failed
                from fc_kb_collections k order by k.collection_id) loop
      l_c := json_object_t();
      l_c.put('id', c.collection_id);
      l_c.put('title', c.title);
      l_c.put('description', c.description);
      l_c.put('roles', c.access_roles);
      l_c.put('chunkWords', c.chunk_words);
      l_c.put('chunkOverlap', c.chunk_overlap);
      l_c.put('searchMode', lower(c.search_mode));
      l_c.put('enabled', c.enabled = 'Y');
      l_c.put('documents', c.docs);
      l_c.put('ready', c.ready);
      l_c.put('pending', c.pending);
      l_c.put('failed', c.failed);
      l_arr.append(l_c);
    end loop;
    l_o.put('collections', l_arr);
    l_o.put('admin', p_is_admin = 'Y');
    return l_o.to_clob;
  end list_all;

  function list_documents (p_collection in varchar2) return clob is
    l_arr json_array_t := json_array_t();
    l_d   json_object_t;
  begin
    for d in (select document_id, title, filename, mime_type, file_size, version, replaces_id, status, error_text,
                     chunk_count, uploaded_by, uploaded_at, ready_at
                from fc_kb_documents where collection_id = p_collection order by title, version) loop
      l_d := json_object_t();
      l_d.put('id', d.document_id);
      l_d.put('title', d.title);
      l_d.put('filename', d.filename);
      l_d.put('mimeType', d.mime_type);
      l_d.put('size', d.file_size);
      l_d.put('version', d.version);
      l_d.put('replaces', d.replaces_id);
      l_d.put('status', d.status);
      l_d.put('error', d.error_text);
      l_d.put('chunks', d.chunk_count);
      l_d.put('uploadedBy', d.uploaded_by);
      l_d.put('uploadedAt', iso(d.uploaded_at));
      if d.ready_at is not null then l_d.put('readyAt', iso(d.ready_at)); end if;
      l_arr.append(l_d);
    end loop;
    return l_arr.to_clob;
  end list_documents;

  procedure save_collection (p_in in json_object_t, p_user in varchar2) is
    l_id   varchar2(100)  := lower(trim(jstr(p_in, 'id')));
    l_def  json_object_t  := p_in.get_object('def');
    l_mode varchar2(10)   := case when lower(jstr(l_def, 'searchMode')) = 'hybrid' then 'HYBRID' else 'VECTOR' end;
    l_w    number         := nvl(to_number(jstr(l_def, 'chunkWords') default null on conversion error), 200);
    l_ov   number         := nvl(to_number(jstr(l_def, 'chunkOverlap') default null on conversion error), 20);
    l_n    pls_integer;
    -- values for the SQL below: private functions (jstr) can't be called inside SQL statements
    l_title fc_kb_collections.title%type;
    l_desc  fc_kb_collections.description%type;
    l_roles fc_kb_collections.access_roles%type;
    l_on    fc_kb_collections.enabled%type;
  begin
    if l_def is null then invalid('the collection definition is missing.'); end if;
    l_title := substr(trim(jstr(l_def, 'title')), 1, 200);
    l_desc  := substr(jstr(l_def, 'description'), 1, 4000);
    l_roles := substr(regexp_replace(trim(jstr(l_def, 'roles')), '[[:space:]]*,[[:space:]]*', ','), 1, 1000);
    l_on    := case when jstr(l_def, 'enabled') = 'false' then 'N' else 'Y' end;
    if not regexp_like(l_id, '^[a-z][a-z0-9_]{0,99}$') then invalid('the id must start with a letter and use a-z, 0-9 and _.'); end if;
    if trim(jstr(l_def, 'title')) is null then invalid('the title is required.'); end if;
    if l_w not between 50 and 1000 then invalid('words per chunk must be 50 to 1000.'); end if;
    if l_ov not between 0 and 200 then invalid('the overlap must be 0 to 200 words.'); end if;
    select count(*) into l_n from fc_kb_collections where collection_id = l_id;
    if l_n > 0 and jstr(p_in, 'isNew') = 'true' then raise_application_error(-20052, 'EXISTS: a collection "' || l_id || '" already exists.'); end if;
    if l_n = 0 then
      insert into fc_kb_collections (collection_id, title, description, access_roles, chunk_words, chunk_overlap, search_mode, enabled, created_by)
      values (l_id, l_title, l_desc, l_roles, l_w, l_ov, l_mode, l_on, p_user);
    else
      update fc_kb_collections
         set title = l_title, description = l_desc, access_roles = l_roles,
             chunk_words = l_w, chunk_overlap = l_ov, search_mode = l_mode,
             enabled = l_on, updated_at = systimestamp
       where collection_id = l_id;
    end if;
  end save_collection;

  function try_question (p_in in json_object_t, p_user in varchar2) return clob is
    l_cols json_array_t;
    l_r    json_object_t := json_object_t();
  begin
    if p_in.has('collections') and p_in.get('collections').is_array then l_cols := p_in.get_array('collections');
    else l_cols := json_array_t(); end if;
    l_r.put('model', model_name);
    l_r.put('hits', retrieve(jstr(p_in, 'query'), l_cols,
                             nvl(to_number(jstr(p_in, 'topK') default null on conversion error), 6),
                             nvl(to_number(jstr(p_in, 'minScore') default null on conversion error), 0),
                             p_user, null, nvl(jstr(p_in, 'mode'), 'vector')));
    return l_r.to_clob;
  end try_question;

  function designer (p_action in varchar2, p_payload in clob, p_is_admin in varchar2, p_user in varchar2) return clob is
    l_in  json_object_t;
    l_id  number;
    l_r   json_object_t := json_object_t();
    l_b64 clob;
    l_cid fc_kb_collections.collection_id%type;
    procedure admin_only is
    begin
      if nvl(p_is_admin, 'N') <> 'Y' then
        raise_application_error(-20056, 'Only Admin tab users can change the knowledge base.');
      end if;
    end admin_only;
  begin
    if p_payload is null or dbms_lob.getlength(p_payload) = 0 then l_in := json_object_t(); else l_in := json_object_t.parse(p_payload); end if;
    case p_action
      when 'kbList' then
        return list_all(p_is_admin);
      when 'kbDocuments' then
        admin_only;
        return list_documents(jstr(l_in, 'collection'));
      when 'kbSaveCollection' then
        admin_only;
        save_collection(l_in, p_user);
        return list_all(p_is_admin);
      when 'kbDeleteCollection' then
        admin_only;
        l_cid := jstr(l_in, 'id');
        delete from fc_kb_collections where collection_id = l_cid;
        return list_all(p_is_admin);
      when 'kbUpload' then
        admin_only;
        l_b64 := l_in.get_clob('data');
        if l_b64 is null then invalid('the file content is missing.'); end if;
        l_id := add_document(jstr(l_in, 'collection'), jstr(l_in, 'title'), jstr(l_in, 'filename'), jstr(l_in, 'mimeType'),
                             apex_web_service.clobbase642blob(l_b64), p_user,
                             to_number(jstr(l_in, 'replaces') default null on conversion error));
        l_r.put('id', l_id);
        return l_r.to_clob;
      when 'kbDeleteDocument' then
        admin_only;
        delete_document(to_number(jstr(l_in, 'id')));
        return '{}';
      when 'kbProcess' then
        -- reads the documents now instead of waiting for the job (commits on its own)
        admin_only;
        if jstr(l_in, 'id') is not null then ingest_document(to_number(jstr(l_in, 'id')));
        else ingest_pending(3); end if;
        return list_documents(jstr(l_in, 'collection'));
      when 'kbTry' then
        return try_question(l_in, p_user);
      when 'kbSetModel' then
        admin_only;
        set_model(jstr(l_in, 'model'), to_number(jstr(l_in, 'dimensions') default null on conversion error));
        return list_all(p_is_admin);
      else
        raise_application_error(-20055, 'Unknown knowledge action "' || p_action || '".');
    end case;
  end designer;

end fc_kb;
/
show errors package body fc_kb

prompt == FC_KB_INGEST job (every minute)
begin
  fc_kb.create_job;
end;
/
