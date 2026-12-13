-- Owner: Sukarna Chinchod
-- Upgrades an existing FlowChat install with the Chat step:
--   * FC_AI_PROVIDERS.IS_INTERNAL: only providers marked internal may be sent data-source records
--   * FC_ENGINE (the chat node: handle_chat) and FC_DESIGNER (lists and saves the Internal flag)
-- Run from this folder as the parsing schema:   sql user/pass@db @upgrade_phase_i.sql
-- Needs the Agent tables first: run @upgrade_phase_f.sql (and g, h) before it if you haven't.
-- Tables and your data are kept. Re-running it is safe.
-- Afterwards, in Admin > AI models, tick "Internal" on the providers that run on your own servers.
set define off
set serveroutput on

prompt == Agent registries (adds FC_AI_PROVIDERS.IS_INTERNAL)
@@15_ai_tables.sql

@@reinstall_packages.sql

exit
