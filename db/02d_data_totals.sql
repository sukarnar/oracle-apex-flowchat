-- Owner: Sukarna Chinchod
--------------------------------------------------------------------------------
-- Totals on data sources (Chat step: summarise_<source>). Adds two flags to FC_DATA_SOURCE_FIELDS:
--   GROUPABLE     Y = totals may be split by this field's values
--   AGGREGATABLE  Y = a NUMBER field that may be summed, averaged, ... (count needs no field)
-- Masked fields are never grouped or totalled, whatever the flags say. Safe to re-run.
--------------------------------------------------------------------------------
set serveroutput on
declare
  procedure add_col (p_col in varchar2, p_sql in varchar2) is
    l_n pls_integer;
  begin
    select count(*) into l_n from user_tab_columns where table_name = 'FC_DATA_SOURCE_FIELDS' and column_name = p_col;
    if l_n = 0 then
      execute immediate p_sql;
      dbms_output.put_line('FC_DATA_SOURCE_FIELDS.' || p_col || ' added');
    end if;
  end add_col;
begin
  add_col('GROUPABLE', q'[alter table fc_data_source_fields add (groupable varchar2(1) default 'N' not null
                          constraint fc_ds_fields_grp_ck check (groupable in ('Y', 'N')))]');
  add_col('AGGREGATABLE', q'[alter table fc_data_source_fields add (aggregatable varchar2(1) default 'N' not null
                             constraint fc_ds_fields_agg_ck check (aggregatable in ('Y', 'N')))]');
end;
/
comment on column fc_data_source_fields.groupable is 'Y = Chat totals (summarise_) may group by this field. Ignored for masked fields';
comment on column fc_data_source_fields.aggregatable is 'Y = a NUMBER field Chat totals may sum / average / min / max. Ignored for masked fields';
