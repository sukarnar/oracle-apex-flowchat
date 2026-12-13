-- Owner: Sukarna Chinchod
-- Adds the knowledge base for the Chat step's documents (Oracle 23ai / 26ai):
--   * FC_KB_SETTINGS, FC_KB_COLLECTIONS, FC_KB_DOCUMENTS, FC_KB_CHUNKS (26_kb_tables.sql)
--   * package FC_KB and the FC_KB_INGEST job (27_fc_kb.sql)
--   * FC_ENGINE (retrieval, search_documents, citations) and FC_DESIGNER (Knowledge tab), recompiled
-- Run from this folder as the parsing schema:   sql user/pass@db @upgrade_phase_j.sql
-- Needs the Chat step first: run @upgrade_phase_i.sql before it if you haven't.
-- Then load the embedding model once: see 28_kb_onnx_setup.sql. Re-running this script is safe.
set define off
set serveroutput on

prompt == Knowledge base tables
@@26_kb_tables.sql

prompt == FC_KB package and job
@@27_fc_kb.sql

@@reinstall_packages.sql

exit
