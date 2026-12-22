-- Owner: Sukarna Chinchod
-- Adds the design assistant (the designer's Assistant tab drafts and changes flows with an AI model):
--   * FC_AI_PROVIDERS.DESIGN_USE: which models the designer may use (Admin > AI models > "The designer may use it")
--   * FC_DESIGN_LOG: one row per model call of the Assistant tab
--   * FC_DESIGNER (action aiDesign, lists and saves the new flag), recompiled
-- Run from this folder as the parsing schema:   sql user/pass@db @upgrade_phase_l.sql
-- Needs the Agent tables (upgrade_phase_f.sql and later). Tables and your data are kept. Re-running it is safe.
-- Afterwards, re-import the designer plug-in (apex/region_type_plugin_com_flowchat_designer.sql), then tick
-- "The designer may use it" on the models you allow in Admin > AI models.
set define off
set serveroutput on

prompt == Agent registries (adds FC_AI_PROVIDERS.DESIGN_USE and FC_DESIGN_LOG)
@@15_ai_tables.sql

@@reinstall_packages.sql

exit
