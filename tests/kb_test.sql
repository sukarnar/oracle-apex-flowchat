-- Owner: Sukarna Chinchod
-- Knowledge base check on a 23ai / 26ai database (after upgrade_phase_j.sql and 28_kb_onnx_setup.sql).
-- Run as the FlowChat schema:  sql user/pass@db @tests/kb_test.sql
-- Creates a collection KB_TEST with two small text documents, ingests them, retrieves, checks roles and
-- the replacement of a document, then removes everything it made. Prints PASS / FAIL lines.
set serveroutput on
set define off
declare
  l_d1   number;
  l_d2   number;
  l_d3   number;
  l_hits json_array_t;
  l_st   varchar2(20);
  l_fail pls_integer := 0;
  l_n    pls_integer;
  procedure check_that (p_ok in boolean, p_what in varchar2) is
  begin
    dbms_output.put_line(case when p_ok then 'PASS ' else 'FAIL ' end || p_what);
    if not p_ok then l_fail := l_fail + 1; end if;
  end check_that;
  function txt (p in varchar2) return blob is
  begin
    return utl_raw.cast_to_raw(convert(p, 'AL32UTF8'));
  end txt;
  function top_title (p_hits in json_array_t) return varchar2 is
  begin
    if p_hits.get_size = 0 then return null; end if;
    return treat(p_hits.get(0) as json_object_t).get_string('title');
  end top_title;
begin
  delete from fc_kb_collections where collection_id in ('kb_test', 'kb_test_roles');
  insert into fc_kb_collections (collection_id, title, chunk_words) values ('kb_test', 'KB test', 80);
  insert into fc_kb_collections (collection_id, title, access_roles) values ('kb_test_roles', 'KB test (roles)', 'NO_ONE_HAS_THIS_ROLE');
  l_d1 := fc_kb.add_document('kb_test', 'Leave policy', 'leave.txt', 'text/plain',
            txt('Annual leave' || chr(10) || 'Employees get 25 days of annual leave per year.' || chr(10) || chr(10) ||
                'Carrying over' || chr(10) || 'Up to 5 unused days can be carried over until 31 March.'));
  l_d2 := fc_kb.add_document('kb_test', 'Travel policy', 'travel.md', 'text/markdown',
            txt('# Hotels' || chr(10) || 'Hotels up to 150 EUR per night are approved automatically.'));
  l_d3 := fc_kb.add_document('kb_test_roles', 'Salary bands', 'bands.txt', 'text/plain', txt('Band C salaries range from 50,000 to 65,000 EUR.'));
  commit;
  fc_kb.ingest_document(l_d1);
  fc_kb.ingest_document(l_d2);
  fc_kb.ingest_document(l_d3);
  select status into l_st from fc_kb_documents where document_id = l_d1;
  check_that(l_st = 'READY', 'leave.txt is READY (' || l_st || ')');
  select status into l_st from fc_kb_documents where document_id = l_d2;
  check_that(l_st = 'READY', 'travel.md is READY (' || l_st || ')');

  l_hits := fc_kb.retrieve('How many vacation days can I carry over?', json_array_t('["kb_test"]'), 3, 0.2, 'TESTER');
  check_that(top_title(l_hits) = 'Leave policy', 'the leave question finds the leave policy first');
  l_hits := fc_kb.retrieve('What does a hotel night cost?', json_array_t('["kb_test"]'), 3, 0.2, 'TESTER');
  check_that(top_title(l_hits) = 'Travel policy', 'the hotel question finds the travel policy first');
  l_hits := fc_kb.retrieve('What is the band C salary?', json_array_t('["kb_test_roles"]'), 3, 0, 'TESTER');
  check_that(l_hits.get_size = 0, 'a collection with roles returns nothing to a user without them');
  l_hits := fc_kb.retrieve('What is the band C salary?', json_array_t('["kb_test","kb_test_roles"]'), 3, 0, 'TESTER', null, 'hybrid');
  check_that(nvl(top_title(l_hits), '-') <> 'Salary bands', 'hybrid search also respects roles');

  -- a new version replaces the old one once it is READY
  l_d3 := fc_kb.add_document('kb_test', 'Leave policy', 'leave2.txt', 'text/plain',
            txt('Annual leave' || chr(10) || 'Employees get 28 days of annual leave per year.'), null, l_d1);
  commit;
  fc_kb.ingest_document(l_d3);
  select count(*) into l_n from fc_kb_documents where document_id = l_d1;
  check_that(l_n = 0, 'the old version is deleted when the new one is READY');
  l_hits := fc_kb.retrieve('How many days of annual leave?', json_array_t('["kb_test"]'), 1, 0.2, 'TESTER');
  check_that(l_hits.get_size = 1 and instr(treat(l_hits.get(0) as json_object_t).get_clob('text'), '28 days') > 0,
             'retrieval returns the new version');

  delete from fc_kb_collections where collection_id in ('kb_test', 'kb_test_roles');
  commit;
  dbms_output.put_line(case when l_fail = 0 then 'All passed.' else l_fail || ' failed.' end);
end;
/
