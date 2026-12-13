-- Owner: Sukarna Chinchod
-- Chat step, phase 3: uploads in the chat, totals over data sources, chat figures in Activity.
--   * FC_DATA_SOURCE_FIELDS.GROUPABLE / AGGREGATABLE (02d_data_totals.sql) and FC_DATA.SUMMARISE_ROWS
--   * FC_KB.UPLOAD_JSON / REMOVE_UPLOADS (files attached in a chat, read at once, kept for that conversation only)
--   * FC_ENGINE (paperclip, summarise_ tool, state.chatStats) and FC_DESIGNER (field flags, chat figures), recompiled
-- Run from this folder as the parsing schema:   sql user/pass@db @upgrade_phase_k.sql
-- Needs the knowledge base first: run @upgrade_phase_j.sql before it if you haven't (uploads need FC_KB;
-- totals work without it). Tables and your data are kept. Re-running it is safe.
set define off
set serveroutput on

prompt == Data source field flags for totals
@@02d_data_totals.sql

prompt == FC_KB package (chat uploads)
begin
  execute immediate 'select count(*) from fc_kb_documents where 1 = 0';
exception when others then
  raise_application_error(-20000, 'FC_KB_DOCUMENTS is missing: run @upgrade_phase_j.sql first.');
end;
/
@@27_fc_kb.sql

@@reinstall_packages.sql

exit
