-- Owner: Sukarna Chinchod
-- Chat step phase 3 check (after upgrade_phase_k.sql; the upload part also needs 28_kb_onnx_setup.sql).
-- Run as the FlowChat schema:  sql user/pass@db @tests/chat_phase3_test.sql
-- Totals: makes a table FC_T3_LOANS and a data source t3_loans with a row filter, checks FC_DATA.SUMMARISE_ROWS
-- (row filter applied, groups, masked and unmarked fields refused). Uploads: attaches a text file and an empty
-- "PDF" to a conversation through FC_KB.UPLOAD_JSON, checks the scanned-PDF message, retrieval for that
-- conversation only, and REMOVE_UPLOADS. Removes everything it made. Prints PASS / FAIL lines.
set serveroutput on
set define off
begin execute immediate 'drop table fc_t3_loans purge'; exception when others then null; end;
/
create table fc_t3_loans (id number primary key, owner varchar2(30), status varchar2(20), purpose varchar2(20),
                          amount number, account varchar2(30));
insert into fc_t3_loans values (1, user, 'NEW', 'CAR', 5000, 'GB1');
insert into fc_t3_loans values (2, user, 'APPROVED', 'HOME', 9000, 'GB2');
insert into fc_t3_loans values (3, user, 'NEW', 'HOME', 1000, 'GB3');
insert into fc_t3_loans values (4, 'OTHER', 'NEW', 'CAR', 99999, 'GB4');
delete from fc_data_sources where source_id = 't3_loans';
insert into fc_data_sources (source_id, source_type, object_name, key_column, row_filter)
values ('t3_loans', 'TABLE', 'FC_T3_LOANS', 'ID', 't.owner = :APP_USER');
insert into fc_data_source_fields (source_id, field, column_name, data_type, searchable, search_ops, groupable, aggregatable, mask) values
  ('t3_loans', 'status', 'STATUS', 'VARCHAR2', 'Y', 'eq', 'Y', 'N', null);
insert into fc_data_source_fields (source_id, field, column_name, data_type, searchable, search_ops, groupable, aggregatable, mask) values
  ('t3_loans', 'purpose', 'PURPOSE', 'VARCHAR2', 'Y', 'eq', 'Y', 'N', null);
insert into fc_data_source_fields (source_id, field, column_name, data_type, searchable, search_ops, groupable, aggregatable, mask) values
  ('t3_loans', 'amount', 'AMOUNT', 'NUMBER', 'N', 'eq', 'N', 'Y', null);
insert into fc_data_source_fields (source_id, field, column_name, data_type, searchable, search_ops, groupable, aggregatable, mask) values
  ('t3_loans', 'account', 'ACCOUNT', 'VARCHAR2', 'N', 'eq', 'Y', 'N', 'last4');
commit;

declare
  l_fail pls_integer := 0;
  l_r    json_object_t;
  l_g    json_array_t;
  l_crit json_array_t;
  l_sid  varchar2(32) := rawtohex(dbms_crypto.randombytes(16));
  l_sid2 varchar2(32) := rawtohex(dbms_crypto.randombytes(16));
  l_res  json_object_t;
  l_hits json_array_t;
  l_kb   boolean := true;
  l_n    pls_integer;
  procedure check_that (p_ok in boolean, p_what in varchar2) is
  begin
    dbms_output.put_line(case when p_ok then 'PASS ' else 'FAIL ' end || p_what);
    if not p_ok then l_fail := l_fail + 1; end if;
  end check_that;
  function refused (p_fn in varchar2, p_measure in varchar2, p_group in varchar2) return boolean is
  begin
    l_r := fc_data.summarise_rows('t3_loans', json_array_t(), p_fn, p_measure, p_group);
    return false;
  exception when others then
    return sqlcode = -20043;
  end refused;
  function grp (p_i in pls_integer, p_key in varchar2) return varchar2 is
  begin
    return treat(l_g.get(p_i) as json_object_t).get_string(p_key);
  end grp;
  function blob_of (p in varchar2) return blob is
  begin
    return utl_raw.cast_to_raw(convert(p, 'AL32UTF8'));
  end blob_of;
begin
  -- ---------------------------------------------------------------- totals
  -- outside APEX, :APP_USER is the database user: rows 1-3 belong to it, row 4 to OTHER
  fc_data.set_verified(null);
  l_r := fc_data.summarise_rows('t3_loans', json_array_t(), 'sum', 'amount', 'purpose');
  l_g := l_r.get_array('groups');
  check_that(l_g.get_size = 2 and grp(0, 'group') = 'HOME' and grp(0, 'value') = '10000' and grp(1, 'value') = '5000',
             'sum of amount per purpose, OTHER''s 99999 left out by the row filter: ' || l_g.to_string);
  l_crit := json_array_t('[{"field":"status","op":"eq","value":"new"}]');
  l_r := fc_data.summarise_rows('t3_loans', l_crit, 'count', null, null);
  check_that(treat(l_r.get_array('groups').get(0) as json_object_t).get_number('value') = 2, 'count with a filter: ' || l_r.to_string);
  l_r := fc_data.summarise_rows('t3_loans', json_array_t(), 'avg', 'amount', null);
  check_that(treat(l_r.get_array('groups').get(0) as json_object_t).get_number('value') = 5000, 'average: ' || l_r.to_string);
  check_that(refused('sum', 'account', null), 'a masked field cannot be totalled');
  check_that(refused('count', null, 'account'), 'a masked field cannot be grouped by');
  check_that(refused('sum', 'status', null), 'a field not marked aggregatable cannot be totalled');
  check_that(refused('count', null, 'amount'), 'a field not marked groupable cannot be grouped by');
  check_that(refused('median', 'amount', null), 'only count / sum / avg / min / max');

  -- ---------------------------------------------------------------- uploads
  begin
    execute immediate 'select count(*) from fc_kb_settings where embed_model is not null' into l_n;
    l_kb := l_n > 0;
  exception when others then l_kb := false;
  end;
  if not l_kb then
    dbms_output.put_line('SKIP uploads: FC_KB or the embedding model is not installed (28_kb_onnx_setup.sql).');
  else
    for v in (select flow_id, version from fc_flow_versions fetch first 1 rows only) loop
      insert into fc_sessions (session_id, flow_id, version, status, state, app_user, expires_at)
      values (l_sid, v.flow_id, v.version, 'in_progress', '{}', 'T3USER', systimestamp + interval '1' hour);
      insert into fc_sessions (session_id, flow_id, version, status, state, app_user, expires_at)
      values (l_sid2, v.flow_id, v.version, 'in_progress', '{}', 'T3USER', systimestamp + interval '1' hour);
    end loop;
    l_res := json_object_t.parse(fc_kb.upload_json(l_sid, 'contract.txt', 'text/plain',
               blob_of('Notice period' || chr(10) || 'Either side may end the contract with three months notice in writing.'), 'T3USER'));
    check_that(l_res.get_boolean('ok') and l_res.get_number('chunks') >= 1, 'a text file is read at once: ' || l_res.to_string);
    l_hits := json_array_t.parse(fc_kb.retrieve_json('how long is the notice period', '[]', 4, 0, 'T3USER', l_sid, 'hybrid'));
    check_that(l_hits.get_size >= 1, 'found in its own conversation');
    l_hits := json_array_t.parse(fc_kb.retrieve_json('how long is the notice period', '[]', 4, 0, 'T3USER', l_sid2, 'hybrid'));
    check_that(l_hits.get_size = 0, 'not found from another conversation');
    l_res := json_object_t.parse(fc_kb.upload_json(l_sid, 'scan.pdf', 'application/pdf', blob_of('%PDF-1.4'), 'T3USER'));
    check_that(not l_res.get_boolean('ok') and l_res.get_string('error') like '%scanned PDF needs OCR%', 'a PDF without text: ' || l_res.to_string);
    select count(*) into l_n from fc_kb_documents where session_id = l_sid;
    check_that(l_n = 1, 'the failed file is not kept');
    l_res := json_object_t.parse(fc_kb.upload_json(l_sid, 'long.txt', 'text/plain',
               blob_of(rpad('word ', 20000, 'word ')), 'T3USER', 2));
    check_that(not l_res.get_boolean('ok') and l_res.get_string('error') like '%too long%', 'a file over the passage limit: ' || l_res.to_string);
    fc_kb.remove_uploads(l_sid);
    select count(*) into l_n from fc_kb_documents where session_id = l_sid;
    check_that(l_n = 0, 'remove_uploads removes the conversation''s files');
    delete from fc_sessions where session_id in (l_sid, l_sid2);
  end if;
  commit;
  dbms_output.put_line(case when l_fail = 0 then 'ALL PASSED' else l_fail || ' FAILED' end);
end;
/
delete from fc_data_sources where source_id = 't3_loans';
commit;
drop table fc_t3_loans purge;
