-- Owner: Sukarna Chinchod
-- Upgrades an existing FlowChat install with agent cards:
--   * FC_AI_TOOLS.CARD: how a tool's result is laid out as a card
--   * FC_ENGINE (the agent's show_card) and FC_DESIGNER (lists each tool's card)
-- Run from this folder as the parsing schema:   sql user/pass@db @upgrade_phase_h.sql
-- Needs the Agent and REST tables first: run @upgrade_phase_f.sql and @upgrade_phase_g.sql before it if you haven't.
-- Tables and your data are kept. Re-running it is safe.
-- Afterwards, re-run 16_seed_agent_demo.sql to add cards to the leave assistant (optional).
set define off
set serveroutput on

prompt == Agent registries (adds FC_AI_TOOLS.CARD)
@@15_ai_tables.sql

@@reinstall_packages.sql

exit
