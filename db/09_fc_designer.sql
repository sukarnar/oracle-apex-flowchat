-- Owner: Sukarna Chinchod
--------------------------------------------------------------------------------
-- FC_DESIGNER: back end for the FlowChat Designer when it is hosted on an APEX page.
--
-- Setup on the designer page:
--   1. One page-level Ajax Callback process named FC_DESIGNER:   fc_designer.ajax;
--   2. Protect the PAGE with an authorization scheme. Anyone who can open the page can
--      create, publish and retire flows, and change data sources, lookup lists (SQL), agent tools and skills.
--      For the Admin tab (connectors, REST APIs, AI models), name an authorization scheme in step 1:
--        fc_designer.ajax(p_admin_scheme => 'FlowChat Admin');
--   3. Region source: <div id="fcd-root" data-backend="apex" data-flows-base="#APP_FILES#"></div>
--
-- Protocol: x01 = action, p_clob_01 = JSON payload.
--           Response: {"ok":true,"data":...}  or  {"error":"...","code":"conflict|exists|invalid|in_use"}
--------------------------------------------------------------------------------
create or replace package fc_designer authid definer as
  -- p_admin_scheme: the APEX authorization scheme whose users may use the Admin tab (connectors, REST APIs,
  -- AI models). Null = nobody can.
  procedure ajax (p_admin_scheme in varchar2 default null);
  -- Same as ajax, callable from SQL*Plus / tests.
  function dispatch (p_action in varchar2, p_payload in clob) return clob;
  -- Retention: deletes conversations last active more than p_older_than_days days ago (at least 1), with their
  -- events and files. Returns how many. The caller commits. For a nightly job:
  --   declare n number; begin n := fc_designer.purge_conversations(90); commit; end;
  function purge_conversations (p_older_than_days in number, p_flow_id in varchar2 default null) return number;
end fc_designer;
/

create or replace package body fc_designer as

  c_nls constant varchar2(40) := 'NLS_NUMERIC_CHARACTERS=''.,''';
  -- Admin tab for this request: yes | no | setup (no scheme set) | error (no such scheme). Set by ajax.
  g_admin varchar2(10) := 'setup';

  ------------------------------------------------------------------------------
  function jstr (p_obj in json_object_t, p_key in varchar2) return varchar2 is
    l_el json_element_t;
  begin
    if p_obj is null or not p_obj.has(p_key) then return null; end if;
    l_el := p_obj.get(p_key);
    if l_el.is_null then return null;
    elsif l_el.is_string then return p_obj.get_string(p_key);
    elsif l_el.is_number then
      return rtrim(rtrim(to_char(p_obj.get_number(p_key), 'FM99999999999999999999990D9999999999', c_nls), '0'), '.');
    elsif l_el.is_true then return 'true';
    elsif l_el.is_false then return 'false';
    end if;
    return l_el.to_string;
  end jstr;

  function jbool (p_obj in json_object_t, p_key in varchar2) return boolean is
  begin
    return p_obj is not null and p_obj.has(p_key) and p_obj.get(p_key).is_true;
  end jbool;

  function current_user_name return varchar2 is
  begin
    return coalesce(sys_context('APEX$SESSION', 'APP_USER'), user);
  end current_user_name;

  function ok (p_data in json_element_t) return clob is
    l json_object_t := json_object_t();
  begin
    l.put('ok', true);
    if p_data is null then l.put_null('data'); else l.put('data', p_data); end if;
    return l.to_clob;
  end ok;

  ------------------------------------------------------------------------------
  -- flows
  ------------------------------------------------------------------------------
  function list_flows return clob is
    l_arr  json_array_t := json_array_t();
    l_f    json_object_t;
    l_vs   json_array_t;
    l_v    json_object_t;
  begin
    for f in (select flow_id, name from fc_flows order by lower(nvl(name, flow_id))) loop
      l_f := json_object_t();
      l_f.put('flowId', f.flow_id);
      l_f.put('name', f.name);
      l_vs := json_array_t();
      for v in (select version, status, created_by, to_char(created_at, 'YYYY-MM-DD HH24:MI') created
                  from fc_flow_versions
                 where flow_id = f.flow_id
                 order by version desc
                 fetch first 25 rows only) loop
        l_v := json_object_t();
        l_v.put('version', v.version);
        l_v.put('status', v.status);
        l_v.put('createdBy', v.created_by);
        l_v.put('createdAt', v.created);
        l_vs.append(l_v);
      end loop;
      l_f.put('versions', l_vs);
      l_arr.append(l_f);
    end loop;
    return ok(l_arr);
  end list_flows;

  function load_flow (p_in in json_object_t) return clob is
    l_flow_id fc_flow_versions.flow_id%type := jstr(p_in, 'flowId');
    l_version number := to_number(jstr(p_in, 'version'));
    l_def     clob;
    l_status  fc_flow_versions.status%type;
    l_out     json_object_t := json_object_t();
  begin
    if l_version is null then
      select max(version) into l_version from fc_flow_versions where flow_id = l_flow_id;
    end if;
    begin
      select definition, status into l_def, l_status
        from fc_flow_versions
       where flow_id = l_flow_id and version = l_version;
    exception when no_data_found then
      raise_application_error(-20054, 'Flow "' || l_flow_id || '" version ' || l_version || ' was not found.');
    end;
    l_out.put('definition', json_object_t.parse(l_def));
    l_out.put('version', l_version);
    l_out.put('status', l_status);
    return ok(l_out);
  end load_flow;

  -- Structural checks before publishing (the designer's checklist does the detailed ones).
  function validation_errors (p_def in json_object_t) return varchar2 is
    l_nodes  json_array_t;
    l_n      json_object_t;
    l_ids    json_object_t := json_object_t();
    l_errs   varchar2(4000);
    l_br     json_array_t;
    l_ports  constant sys.odcivarchar2list := sys.odcivarchar2list(
               'next', 'else', 'onNotFound', 'onSuccess', 'onError', 'found', 'notFound', 'tooMany', 'cancelled',
               'done', 'noChanges', 'saved', 'conflict', 'forbidden', 'error', 'verified', 'failed', 'none', 'partial');
    l_types  constant varchar2(300) := ',message,ask,condition,lookup,summary,submit,end,verify,findRecord,changeFields,saveChanges,repeat,bulkUpdate,set,menu,email,teams,agent,rest,workflow,understand,chat,';
    procedure err (p in varchar2) is
    begin
      if length(l_errs) > 3500 then return; end if;
      l_errs := l_errs || case when l_errs is not null then '; ' end || p;
    end err;
    procedure check_target (p_from in varchar2, p_to in varchar2) is
    begin
      if p_to is not null and not l_ids.has(p_to) then err(p_from || ' points to missing node "' || p_to || '"'); end if;
    end check_target;
  begin
    if not regexp_like(nvl(jstr(p_def, 'flowId'), '-'), '^[a-z0-9_]{1,100}$') then err('flowId must be lowercase letters, digits and _'); end if;
    if not p_def.has('nodes') or not p_def.get('nodes').is_array then return 'nodes array missing'; end if;
    l_nodes := p_def.get_array('nodes');
    for i in 0 .. l_nodes.get_size - 1 loop
      l_n := treat(l_nodes.get(i) as json_object_t);
      if jstr(l_n, 'id') is null then err('node #' || (i + 1) || ' has no id');
      elsif l_ids.has(jstr(l_n, 'id')) then err('duplicate node id "' || jstr(l_n, 'id') || '"');
      else l_ids.put(jstr(l_n, 'id'), true);
      end if;
      if instr(l_types, ',' || jstr(l_n, 'type') || ',') = 0 then err('node "' || jstr(l_n, 'id') || '" has unknown type "' || jstr(l_n, 'type') || '"'); end if;
    end loop;
    if not l_ids.has(nvl(jstr(p_def, 'start'), '-')) then err('start node is missing'); end if;
    for i in 0 .. l_nodes.get_size - 1 loop
      l_n := treat(l_nodes.get(i) as json_object_t);
      for p in 1 .. l_ports.count loop
        check_target(jstr(l_n, 'id') || '.' || l_ports(p), jstr(l_n, l_ports(p)));
      end loop;
      if l_n.has('branches') and l_n.get('branches').is_array then
        l_br := l_n.get_array('branches');
        for b in 0 .. l_br.get_size - 1 loop
          check_target(jstr(l_n, 'id') || '.branch' || (b + 1), jstr(treat(l_br.get(b) as json_object_t), 'next'));
        end loop;
      end if;
      if jstr(l_n, 'type') in ('agent', 'chat') and l_n.has('exits') and l_n.get('exits').is_array then
        l_br := l_n.get_array('exits');
        for b in 0 .. l_br.get_size - 1 loop
          check_target(jstr(l_n, 'id') || '.exit' || (b + 1), jstr(treat(l_br.get(b) as json_object_t), 'next'));
        end loop;
      end if;
      if jstr(l_n, 'type') = 'menu' and l_n.has('options') and l_n.get('options').is_array then
        l_br := l_n.get_array('options');
        for b in 0 .. l_br.get_size - 1 loop
          check_target(jstr(l_n, 'id') || '.option' || (b + 1), jstr(treat(l_br.get(b) as json_object_t), 'next'));
        end loop;
      end if;
    end loop;
    return l_errs;
  end validation_errors;

  -- Saves the definition as a draft (or published) version.
  --   * latest version is a DRAFT and equals baseVersion -> updated in place
  --   * otherwise a new version (latest + 1) is inserted
  --   * baseVersion must equal the latest version (someone else may have saved) unless force=true
  function save_version (p_in in json_object_t, p_publish in boolean) return clob is
    l_def      json_object_t;
    l_flow_id  fc_flows.flow_id%type;
    l_name     fc_flows.name%type;
    l_base     number := to_number(jstr(p_in, 'baseVersion'));
    l_force    boolean := jbool(p_in, 'force');
    l_latest   number;
    l_lstatus  fc_flow_versions.status%type;
    l_version  number;
    l_status   fc_flow_versions.status%type := case when p_publish then 'PUBLISHED' else 'DRAFT' end;
    l_errs     varchar2(4000);
    l_clob     clob;
    l_user     varchar2(255) := current_user_name;
    l_out      json_object_t := json_object_t();
  begin
    if not p_in.has('definition') or not p_in.get('definition').is_object then
      raise_application_error(-20050, 'INVALID: definition missing.');
    end if;
    l_def     := p_in.get_object('definition');
    l_flow_id := jstr(l_def, 'flowId');
    l_name    := jstr(l_def, 'name');
    if not regexp_like(nvl(l_flow_id, '-'), '^[a-z0-9_]{1,100}$') then
      raise_application_error(-20050, 'INVALID: flowId must be lowercase letters, digits and _.');
    end if;
    if p_publish then
      l_errs := validation_errors(l_def);
      if l_errs is not null then raise_application_error(-20050, 'INVALID: ' || l_errs); end if;
    end if;

    select max(version) into l_latest from fc_flow_versions where flow_id = l_flow_id;
    if l_latest is not null then
      select status into l_lstatus from fc_flow_versions where flow_id = l_flow_id and version = l_latest;
      if not l_force then
        if l_base is null then
          raise_application_error(-20052, 'EXISTS: A flow with id "' || l_flow_id || '" already exists (latest version ' || l_latest || ').');
        elsif l_base <> l_latest then
          raise_application_error(-20051, 'CONFLICT: Someone else saved "' || l_flow_id || '" meanwhile (now version ' || l_latest || ').');
        end if;
      end if;
    end if;

    merge into fc_flows f
    using (select l_flow_id flow_id, l_name name from dual) s
       on (f.flow_id = s.flow_id)
     when matched then update set f.name = nvl(s.name, f.name)
     when not matched then insert (flow_id, name) values (s.flow_id, s.name);

    if l_latest is not null and l_lstatus = 'DRAFT' then
      l_version := l_latest;
      l_def.put('version', l_version);
      l_clob := l_def.to_clob;
      update fc_flow_versions
         set definition = l_clob, status = l_status, created_by = l_user, created_at = systimestamp
       where flow_id = l_flow_id and version = l_version;
    else
      l_version := nvl(l_latest, 0) + 1;
      l_def.put('version', l_version);
      l_clob := l_def.to_clob;
      insert into fc_flow_versions (flow_id, version, status, definition, created_by)
      values (l_flow_id, l_version, l_status, l_clob, l_user);
    end if;

    if p_publish then
      -- Running conversations keep their pinned version whatever its status.
      update fc_flow_versions set status = 'RETIRED'
       where flow_id = l_flow_id and status = 'PUBLISHED' and version <> l_version;
    end if;

    l_out.put('flowId', l_flow_id);
    l_out.put('version', l_version);
    l_out.put('status', l_status);
    return ok(l_out);
  end save_version;

  ------------------------------------------------------------------------------
  -- data sources
  ------------------------------------------------------------------------------
  function list_sources return clob is
    l_cat  json_object_t := json_object_t();
    l_src  json_object_t;
    l_flds json_array_t;
    l_f    json_object_t;
  begin
    for s in (select * from fc_data_sources order by source_id) loop
      l_src := json_object_t();
      l_src.put('sourceType', s.source_type);
      l_src.put('objectName', s.object_name);
      l_src.put('keyColumn', s.key_column);
      l_src.put('versionColumn', s.version_column);
      l_src.put('rowFilter', s.row_filter);
      l_src.put('enabled', s.enabled = 'Y');
      if s.source_type = 'PLSQL' then
        l_src.put('searchTarget', s.search_target);
        l_src.put('getTarget', s.get_target);
        l_src.put('updateTarget', s.update_target);
      end if;
      l_flds := json_array_t();
      for f in (select * from fc_data_source_fields where source_id = s.source_id order by field) loop
        l_f := json_object_t();
        l_f.put('field', f.field);
        l_f.put('column', f.column_name);
        l_f.put('type', f.data_type);
        l_f.put('searchable', f.searchable = 'Y');
        l_f.put('ops', f.search_ops);
        l_f.put('updatable', f.updatable = 'Y');
        if f.mask is not null then l_f.put('mask', f.mask); end if;
        if f.groupable = 'Y' then l_f.put('groupable', true); end if;
        if f.aggregatable = 'Y' then l_f.put('aggregatable', true); end if;
        l_flds.append(l_f);
      end loop;
      l_src.put('fields', l_flds);
      l_cat.put(s.source_id, l_src);
    end loop;
    return ok(l_cat);
  end list_sources;

  -- Splits "schema.object" (or "object") into owner and name, upper-cased.
  procedure split_name (p_name in varchar2, p_owner out varchar2, p_obj out varchar2) is
    l_dot pls_integer := instr(p_name, '.');
  begin
    if l_dot > 0 then
      p_owner := upper(substr(p_name, 1, l_dot - 1));
      p_obj   := upper(substr(p_name, l_dot + 1));
    else
      p_owner := sys_context('USERENV', 'CURRENT_SCHEMA');
      p_obj   := upper(p_name);
    end if;
  end split_name;

  function column_exists (p_owner in varchar2, p_obj in varchar2, p_col in varchar2) return boolean is
    l_n pls_integer;
  begin
    select count(*) into l_n from all_tab_columns
     where owner = p_owner and table_name = p_obj and column_name = upper(p_col);
    return l_n > 0;
  end column_exists;

  function save_source (p_in in json_object_t) return clob is
    l_id     fc_data_sources.source_id%type := jstr(p_in, 'id');
    l_def    json_object_t;
    l_flds   json_array_t;
    l_f      json_object_t;
    l_owner  varchar2(128);
    l_obj    varchar2(128);
    l_type   fc_data_sources.source_type%type;
    l_warn   json_array_t := json_array_t();
    l_n      pls_integer;
    l_out    json_object_t := json_object_t();
    -- locals for SQL (no package functions inside SQL statements)
    v_obj    varchar2(261);
    v_key    varchar2(128);
    v_ver    varchar2(128);
    v_filter varchar2(4000);
    v_field  varchar2(100);
    v_col    varchar2(128);
    v_dtype  varchar2(20);
    v_srch   varchar2(1);
    v_ops    varchar2(100);
    v_upd    varchar2(1);
    v_mask   varchar2(20);
    v_grp    varchar2(1);
    v_agg    varchar2(1);
  begin
    if not regexp_like(nvl(l_id, '-'), '^[a-z][a-z0-9_]{0,99}$') then
      raise_application_error(-20050, 'INVALID: data source id must be lowercase letters, digits and _.');
    end if;
    if not p_in.has('def') or not p_in.get('def').is_object then
      raise_application_error(-20050, 'INVALID: definition missing.');
    end if;
    l_def := p_in.get_object('def');
    begin
      select source_type into l_type from fc_data_sources where source_id = l_id;
    exception when no_data_found then l_type := null;
    end;
    if l_type = 'PLSQL' then
      raise_application_error(-20050, 'INVALID: "' || l_id || '" is a PL/SQL data source; change it in the database.');
    end if;

    v_obj    := jstr(l_def, 'objectName');
    v_key    := upper(jstr(l_def, 'keyColumn'));
    v_ver    := upper(jstr(l_def, 'versionColumn'));
    v_filter := jstr(l_def, 'rowFilter');
    if v_obj is null or v_key is null then
      raise_application_error(-20050, 'INVALID: table and key column are required.');
    end if;
    v_obj := dbms_assert.qualified_sql_name(v_obj);
    v_key := dbms_assert.simple_sql_name(v_key);
    if v_ver is not null then v_ver := dbms_assert.simple_sql_name(v_ver); end if;

    -- Integrity warnings (not fatal: the object may live in another schema the designer can't see)
    split_name(v_obj, l_owner, l_obj);
    -- A flow must not be able to update FlowChat's own tables (connections, flows, tools) through a data source.
    if regexp_like(replace(l_obj, '"'), '^FC_') and not regexp_like(replace(l_obj, '"'), '^FC_(DEMO_|FILES$)') then
      raise_application_error(-20050, 'INVALID: ' || l_obj || ' belongs to FlowChat and cannot be a data source.');
    end if;
    select count(*) into l_n from all_tab_columns where owner = l_owner and table_name = l_obj;
    if l_n = 0 then
      l_warn.append('Table or view ' || l_owner || '.' || l_obj || ' was not found or is not visible.');
    else
      if not column_exists(l_owner, l_obj, v_key) then l_warn.append('Key column ' || v_key || ' does not exist.'); end if;
      if v_ver is not null and not column_exists(l_owner, l_obj, v_ver) then l_warn.append('Version column ' || v_ver || ' does not exist.'); end if;
    end if;

    delete from fc_data_sources where source_id = l_id;   -- fields cascade
    insert into fc_data_sources (source_id, source_type, object_name, key_column, version_column, row_filter)
    values (l_id, 'TABLE', v_obj, v_key, v_ver, v_filter);

    if l_def.has('fields') and l_def.get('fields').is_array then
      l_flds := l_def.get_array('fields');
      for i in 0 .. l_flds.get_size - 1 loop
        l_f     := treat(l_flds.get(i) as json_object_t);
        v_field := jstr(l_f, 'field');
        v_col   := dbms_assert.simple_sql_name(upper(nvl(jstr(l_f, 'column'), v_field)));
        v_dtype := nvl(jstr(l_f, 'type'), 'VARCHAR2');
        v_srch  := case when jbool(l_f, 'searchable') then 'Y' else 'N' end;
        v_ops   := nvl(jstr(l_f, 'ops'), 'eq');
        v_upd   := case when jbool(l_f, 'updatable') then 'Y' else 'N' end;
        v_mask  := jstr(l_f, 'mask');
        v_grp   := case when jbool(l_f, 'groupable') then 'Y' else 'N' end;
        v_agg   := case when jbool(l_f, 'aggregatable') and v_dtype = 'NUMBER' then 'Y' else 'N' end;
        if l_n > 0 and not column_exists(l_owner, l_obj, v_col) then
          l_warn.append('Column ' || v_col || ' (field ' || v_field || ') does not exist.');
        end if;
        insert into fc_data_source_fields (source_id, field, column_name, data_type, searchable, search_ops, updatable, mask,
                                           groupable, aggregatable)
        values (l_id, v_field, v_col, v_dtype, v_srch, v_ops, v_upd, v_mask, v_grp, v_agg);
      end loop;
    end if;

    l_out.put('id', l_id);
    l_out.put('warnings', l_warn);
    return ok(l_out);
  end save_source;

  function delete_source (p_in in json_object_t) return clob is
    l_id    varchar2(100) := jstr(p_in, 'id');
    l_flows varchar2(4000);
  begin
    -- refuse while a published flow still searches this source
    select listagg(distinct flow_id || ' v' || version, ', ') within group (order by flow_id)
      into l_flows
      from fc_flow_versions
     where status = 'PUBLISHED'
       and json_exists(definition, '$.nodes[*]?(@.source == $s)' passing l_id as "s");
    if l_flows is not null then
      raise_application_error(-20053, 'IN_USE: "' || l_id || '" is used by published flow(s): ' || l_flows || '.');
    end if;
    delete from fc_data_sources where source_id = l_id;
    return ok(null);
  end delete_source;

  function list_tables (p_in in json_object_t) return clob is
    l_q   varchar2(128) := upper(trim(jstr(p_in, 'q')));
    l_arr json_array_t := json_array_t();
    l_o   json_object_t;
  begin
    for t in (select object_name, object_type
                from user_objects
               where object_type in ('TABLE', 'VIEW')
                 and object_name not like 'BIN$%'
                 and (l_q is null or instr(object_name, l_q) > 0)
               order by object_name
               fetch first 200 rows only) loop
      l_o := json_object_t();
      l_o.put('name', t.object_name);
      l_o.put('type', t.object_type);
      l_arr.append(l_o);
    end loop;
    return ok(l_arr);
  end list_tables;

  function describe_table (p_in in json_object_t) return clob is
    l_name varchar2(128) := upper(trim(jstr(p_in, 'name')));
    l_n    pls_integer;
    l_cols json_array_t := json_array_t();
    l_pk   json_array_t := json_array_t();
    l_c    json_object_t;
    l_out  json_object_t := json_object_t();
  begin
    select count(*) into l_n from user_objects where object_name = l_name and object_type in ('TABLE', 'VIEW');
    if l_n = 0 then raise_application_error(-20054, 'Table or view ' || l_name || ' was not found.'); end if;
    for c in (select column_name, data_type, nullable, data_length from user_tab_columns
               where table_name = l_name order by column_id) loop
      l_c := json_object_t();
      l_c.put('column', c.column_name);
      l_c.put('dataType', c.data_type);
      l_c.put('nullable', c.nullable = 'Y');
      l_c.put('length', c.data_length);
      l_cols.append(l_c);
    end loop;
    for p in (select cc.column_name
                from user_constraints k
                join user_cons_columns cc on cc.constraint_name = k.constraint_name
               where k.table_name = l_name and k.constraint_type = 'P'
               order by cc.position) loop
      l_pk.append(p.column_name);
    end loop;
    l_out.put('name', l_name);
    l_out.put('columns', l_cols);
    l_out.put('pk', l_pk);
    return ok(l_out);
  end describe_table;

  function sample_rows (p_in in json_object_t) return clob is
  begin
    return ok(fc_data.sample_rows(jstr(p_in, 'id'), nvl(to_number(jstr(p_in, 'limit')), 20)));
  end sample_rows;

  function list_connectors return clob is
    l_arr json_array_t := json_array_t();
    l_o   json_object_t;
  begin
    for c in (select connector_id, connector_type, description from fc_connectors where enabled = 'Y' order by connector_id) loop
      l_o := json_object_t();
      l_o.put('id', c.connector_id);
      l_o.put('type', c.connector_type);
      l_o.put('description', c.description);
      l_arr.append(l_o);
    end loop;
    return ok(l_arr);
  end list_connectors;

  -- Agent registries: providers (no URLs or credentials), tools and skills (no content).
  function list_ai return clob is
    l_res json_object_t := json_object_t();
    l_arr json_array_t;
    l_o   json_object_t;
  begin
    l_arr := json_array_t();
    for p in (select provider_id, model, tool_mode, is_internal, design_use, description from fc_ai_providers where enabled = 'Y' order by provider_id) loop
      l_o := json_object_t();
      l_o.put('id', p.provider_id);
      l_o.put('model', p.model);
      l_o.put('toolMode', p.tool_mode);
      l_o.put('internal', p.is_internal = 'Y');
      l_o.put('designUse', p.design_use = 'Y');
      l_o.put('description', p.description);
      l_arr.append(l_o);
    end loop;
    l_res.put('providers', l_arr);
    l_arr := json_array_t();
    for t in (select tool_id, tool_type, target, description, is_write, title_template, subtitle_template, card,
                     case when tool_type = 'REST' then upper(nvl(json_value(request, '$.method'), 'GET')) end rest_method
                from fc_ai_tools where enabled = 'Y' order by tool_id) loop
      l_o := json_object_t();
      l_o.put('id', t.tool_id);
      l_o.put('type', lower(t.tool_type));
      l_o.put('target', t.target);
      l_o.put('description', t.description);
      l_o.put('write', t.is_write = 'Y' or nvl(t.rest_method, 'GET') <> 'GET');
      if t.rest_method is not null then l_o.put('method', t.rest_method); end if;
      if t.title_template is not null then l_o.put('titleTemplate', t.title_template); end if;
      if t.subtitle_template is not null then l_o.put('subtitleTemplate', t.subtitle_template); end if;
      if t.card is not null then l_o.put('card', json_element_t.parse(t.card)); end if;
      l_arr.append(l_o);
    end loop;
    l_res.put('tools', l_arr);
    l_arr := json_array_t();
    for k in (select skill_id, name, description from fc_ai_skills where enabled = 'Y' order by skill_id) loop
      l_o := json_object_t();
      l_o.put('id', k.skill_id);
      l_o.put('name', k.name);
      l_o.put('description', k.description);
      l_arr.append(l_o);
    end loop;
    l_res.put('skills', l_arr);
    return ok(l_res);
  end list_ai;

  -- Card layout of a read-only tool (show_card): {"id", "card": {...} or null}.
  function save_tool_card (p_in in json_object_t) return clob is
    l_id     varchar2(100) := jstr(p_in, 'id');
    l_write  fc_ai_tools.is_write%type;
    l_method varchar2(20);
    l_card   json_object_t;
    l_clob   clob;
  begin
    begin
      select is_write, case when tool_type = 'REST' then upper(nvl(json_value(request, '$.method'), 'GET')) else 'GET' end
        into l_write, l_method
        from fc_ai_tools where tool_id = l_id;
    exception when no_data_found then
      raise_application_error(-20054, 'Tool "' || l_id || '" is not in FC_AI_TOOLS.');
    end;
    if p_in.has('card') and not p_in.get('card').is_null then
      if not p_in.get('card').is_object then
        raise_application_error(-20050, 'INVALID: the card must be a JSON object.');
      end if;
      if l_write = 'Y' or l_method <> 'GET' then
        raise_application_error(-20050, 'INVALID: "' || l_id || '" changes data, so it cannot show a card.');
      end if;
      l_card := p_in.get_object('card');
      if nvl(jstr(l_card, 'layout'), 'list') not in ('stats', 'facts', 'list', 'table') then
        raise_application_error(-20050, 'INVALID: layout must be stats, facts, list or table.');
      end if;
      l_clob := l_card.to_clob;
    end if;
    update fc_ai_tools set card = l_clob where tool_id = l_id;
    return ok(null);
  end save_tool_card;

  -- REST endpoints a REST call node may name (no credentials or header values).
  function list_rest return clob is
    l_arr json_array_t := json_array_t();
    l_o   json_object_t;
  begin
    for r in (select endpoint_id, base_url, allowed_methods, credential_static_id, description
                from fc_rest_endpoints where enabled = 'Y' order by endpoint_id) loop
      l_o := json_object_t();
      l_o.put('id', r.endpoint_id);
      l_o.put('baseUrl', r.base_url);
      l_o.put('methods', upper(replace(r.allowed_methods, ' ')));
      l_o.put('credential', r.credential_static_id is not null);
      l_o.put('description', r.description);
      l_arr.append(l_o);
    end loop;
    return ok(l_arr);
  end list_rest;

  -- Lookup lists, with the parameters each SQL list binds (:NAME other than :APP_USER / :FC_VERIFIED).
  function list_lovs return clob is
    l_arr   json_array_t := json_array_t();
    l_o     json_object_t;
    l_ps    json_array_t;
    l_name  varchar2(128);
    l_seen  varchar2(4000);
    l_i     pls_integer;
    l_q     varchar2(4000);
  begin
    for c in (select lov_id, lov_type, query, target, description from fc_lovs where enabled = 'Y' order by lov_id) loop
      l_o  := json_object_t();
      l_ps := json_array_t();
      l_o.put('id', c.lov_id);
      l_o.put('type', c.lov_type);
      l_o.put('description', c.description);
      if c.lov_type = 'SQL' then
        l_o.put('query', c.query);
        l_q := regexp_replace(c.query, '''[^'']*''');   -- 'HH24:MI' is text, not a parameter
        l_seen := ',';
        l_i := 1;
        loop
          l_name := lower(regexp_substr(l_q, ':([A-Za-z][A-Za-z0-9_]*)', 1, l_i, null, 1));
          exit when l_name is null;
          if l_name not in ('app_user', 'fc_verified') and instr(l_seen, ',' || l_name || ',') = 0 then
            l_ps.append(l_name);
            l_seen := l_seen || l_name || ',';
          end if;
          l_i := l_i + 1;
        end loop;
      else
        l_o.put('target', c.target);
      end if;
      l_o.put('params', l_ps);
      l_arr.append(l_o);
    end loop;
    return ok(l_arr);
  end list_lovs;

  -- Options of a lookup list for the designer's Test tab: {"id", "params": {...}}.
  function lov_options (p_in in json_object_t) return clob is
    l_params json_object_t;
  begin
    if p_in.has('params') and p_in.get('params').is_object then l_params := p_in.get_object('params');
    else l_params := json_object_t();
    end if;
    return ok(fc_data.lov_options(jstr(p_in, 'id'), l_params));
  end lov_options;

  ------------------------------------------------------------------------------
  -- definitions: lookup lists (FC_LOVS), agent tools (FC_AI_TOOLS) and skills (FC_AI_SKILLS)
  ------------------------------------------------------------------------------
  procedure invalid (p_msg in varchar2) is
  begin
    raise_application_error(-20050, 'INVALID: ' || p_msg);
  end invalid;

  ------------------------------------------------------------------------------
  -- Admin tab: connectors, REST APIs and AI models. They decide where data goes and with which credential,
  -- so they need the admin authorization scheme. Credentials stay in APEX; header values are never sent back.
  ------------------------------------------------------------------------------
  procedure check_admin (p_msg in varchar2 default 'You are not allowed to change connections.') is
  begin
    if g_admin <> 'yes' then raise_application_error(-20056, p_msg); end if;
  end check_admin;

  function is_admin_kind (p_kind in varchar2) return boolean is
  begin
    return p_kind in ('connectors', 'endpoints', 'providers');
  end is_admin_kind;

  -- Access, and the static ids of the workspace's Web Credentials (names only).
  function admin_info return clob is
    l_o   json_object_t := json_object_t();
    l_arr json_array_t  := json_array_t();
    l_ids sys.odcivarchar2list;
  begin
    l_o.put('access', g_admin);
    if g_admin = 'yes' then
      begin
        execute immediate 'select static_id from apex_workspace_credentials order by static_id' bulk collect into l_ids;
        for i in 1 .. l_ids.count loop l_arr.append(l_ids(i)); end loop;
      exception when others then null;   -- only a suggestion list: the id can be typed
      end;
    end if;
    l_o.put('credentials', l_arr);
    return ok(l_o);
  end admin_info;

  function num (p_def in json_object_t, p_key in varchar2, p_default in number default null) return number is
  begin
    return nvl(to_number(jstr(p_def, p_key), '99999999999990D9999999999', c_nls), p_default);
  exception when value_error or invalid_number then
    invalid(p_key || ' must be a number.');
  end num;

  -- Header names with empty values: the stored values may be keys.
  function header_names (p_headers in clob) return json_object_t is
    l_o    json_object_t := json_object_t();
    l_keys json_key_list;
  begin
    if p_headers is not null then
      l_keys := json_object_t.parse(p_headers).get_keys;
      if l_keys is not null then
        for i in 1 .. l_keys.count loop l_o.put_null(l_keys(i)); end loop;
      end if;
    end if;
    return l_o;
  end header_names;

  -- "headers": {"X-Key": "new value", "X-Other": null}. null keeps the stored value; a missing header is removed.
  function merged_headers (p_old in clob, p_def in json_object_t) return clob is
    l_old  json_object_t := json_object_t();
    l_new  json_object_t;
    l_out  json_object_t := json_object_t();
    l_keys json_key_list;
    l_v    varchar2(32767);
  begin
    if not p_def.has('headers') or not p_def.get('headers').is_object then return p_old; end if;
    if p_old is not null then l_old := json_object_t.parse(p_old); end if;
    l_new  := p_def.get_object('headers');
    l_keys := l_new.get_keys;
    if l_keys is null then return null; end if;
    for i in 1 .. l_keys.count loop
      if not regexp_like(l_keys(i), '^[A-Za-z0-9-]+$') then invalid('"' || l_keys(i) || '" is not a header name.'); end if;
      l_v := nvl(jstr(l_new, l_keys(i)), jstr(l_old, l_keys(i)));
      if l_v is not null then l_out.put(l_keys(i), translate(l_v, 'x' || chr(13) || chr(10), 'x')); end if;
    end loop;
    if l_out.get_size = 0 then return null; end if;
    return l_out.to_clob;
  end merged_headers;

  -- Compiles a call to the function without running it.
  procedure check_function (p_target in varchar2) is
    l_name varchar2(1000);
    l_cur  integer;
  begin
    begin
      l_name := dbms_assert.qualified_sql_name(p_target);
    exception when others then
      invalid('"' || p_target || '" is not a function name.');
    end;
    l_cur := dbms_sql.open_cursor;
    begin
      dbms_sql.parse(l_cur, 'declare l_r clob; l_p clob; begin l_r := ' || l_name || '(l_p); end;', dbms_sql.native);
      dbms_sql.close_cursor(l_cur);
    exception when others then
      if dbms_sql.is_open(l_cur) then dbms_sql.close_cursor(l_cur); end if;
      invalid(p_target || ' cannot be called as a function with one CLOB parameter: ' || sqlerrm);
    end;
  end check_function;

  function connector_row (p_id in varchar2, p_def in json_object_t, p_exists in boolean) return fc_connectors%rowtype is
    l_r fc_connectors%rowtype;
  begin
    if p_exists then select * into l_r from fc_connectors where connector_id = p_id;
    else
      l_r.connector_id   := p_id;
      l_r.connector_type := 'PLSQL';
    end if;
    l_r.target      := trim(jstr(p_def, 'target'));
    l_r.description := jstr(p_def, 'description');
    l_r.enabled     := case when jbool(p_def, 'enabled') then 'Y' else 'N' end;
    if l_r.target is null then invalid('choose what the connector runs.'); end if;
    if l_r.connector_type = 'PLSQL' then check_function(l_r.target); end if;
    return l_r;
  end connector_row;

  procedure check_url (p_url in varchar2) is
  begin
    if p_url is null or not regexp_like(p_url, '^https?://[^/?#[:space:]]+[^[:space:]]*$') then
      invalid('the address must start with https:// or http://.');
    end if;
  end check_url;

  function endpoint_row (p_id in varchar2, p_def in json_object_t, p_exists in boolean) return fc_rest_endpoints%rowtype is
    l_r fc_rest_endpoints%rowtype;
  begin
    if p_exists then select * into l_r from fc_rest_endpoints where endpoint_id = p_id;
    else l_r.endpoint_id := p_id;
    end if;
    l_r.base_url             := trim(jstr(p_def, 'baseUrl'));
    l_r.allowed_methods      := upper(replace(jstr(p_def, 'methods'), ' '));
    l_r.credential_static_id := trim(jstr(p_def, 'credential'));
    l_r.wallet_path          := trim(jstr(p_def, 'wallet'));
    l_r.extra_headers        := merged_headers(l_r.extra_headers, p_def);
    l_r.timeout_secs         := num(p_def, 'timeout', 20);
    l_r.max_response_kb      := num(p_def, 'maxKb', 1024);
    l_r.description          := jstr(p_def, 'description');
    l_r.enabled              := case when jbool(p_def, 'enabled') then 'Y' else 'N' end;
    check_url(l_r.base_url);
    if l_r.allowed_methods is null
       or not regexp_like(l_r.allowed_methods, '^(GET|POST|PUT|PATCH|DELETE)(,(GET|POST|PUT|PATCH|DELETE))*$') then
      invalid('choose at least one method.');
    end if;
    if l_r.timeout_secs not between 1 and 300 then invalid('the timeout must be 1 to 300 seconds.'); end if;
    if l_r.max_response_kb not between 1 and 10240 then invalid('the largest answer must be 1 to 10240 KB.'); end if;
    return l_r;
  end endpoint_row;

  function provider_row (p_id in varchar2, p_def in json_object_t, p_exists in boolean) return fc_ai_providers%rowtype is
    l_r fc_ai_providers%rowtype;
  begin
    if p_exists then select * into l_r from fc_ai_providers where provider_id = p_id;
    else
      l_r.provider_id := p_id;
      l_r.api_style   := 'openai';
    end if;
    l_r.base_url      := rtrim(regexp_replace(rtrim(trim(jstr(p_def, 'baseUrl')), '/'), '/chat/completions$'), '/');
    l_r.model         := trim(jstr(p_def, 'model'));
    l_r.credential_id := trim(jstr(p_def, 'credential'));
    l_r.wallet_path   := trim(jstr(p_def, 'wallet'));
    l_r.tool_mode     := case when jstr(p_def, 'toolMode') = 'json' then 'json' else 'native' end;
    l_r.is_internal   := case when jbool(p_def, 'internal') then 'Y' else 'N' end;
    l_r.design_use    := case when jbool(p_def, 'designUse') then 'Y' else 'N' end;
    l_r.temperature   := num(p_def, 'temperature', 0.2);
    l_r.max_tokens    := num(p_def, 'maxTokens');
    l_r.timeout_secs  := num(p_def, 'timeout', 120);
    l_r.extra_headers := merged_headers(l_r.extra_headers, p_def);
    l_r.description   := jstr(p_def, 'description');
    l_r.enabled       := case when jbool(p_def, 'enabled') then 'Y' else 'N' end;
    check_url(l_r.base_url);
    if l_r.model is null then invalid('the model name is required.'); end if;
    return l_r;
  end provider_row;

  procedure save_admin (p_kind in varchar2, p_id in varchar2, p_def in json_object_t, p_exists in boolean) is
    l_c fc_connectors%rowtype;
    l_e fc_rest_endpoints%rowtype;
    l_p fc_ai_providers%rowtype;
  begin
    if p_kind = 'connectors' then
      l_c := connector_row(p_id, p_def, p_exists);
      if p_exists then update fc_connectors set row = l_c where connector_id = p_id;
      else insert into fc_connectors values l_c; end if;
    elsif p_kind = 'endpoints' then
      l_e := endpoint_row(p_id, p_def, p_exists);
      if p_exists then update fc_rest_endpoints set row = l_e where endpoint_id = p_id;
      else insert into fc_rest_endpoints values l_e; end if;
    else
      l_p := provider_row(p_id, p_def, p_exists);
      if p_exists then update fc_ai_providers set row = l_p where provider_id = p_id;
      else insert into fc_ai_providers values l_p; end if;
    end if;
  end save_admin;

  procedure list_admin (p_res in out nocopy json_object_t) is
    l_arr json_array_t := json_array_t();
    l_o   json_object_t;
  begin
    for c in (select * from fc_connectors order by connector_id) loop
      l_o := json_object_t();
      l_o.put('id', c.connector_id);
      l_o.put('type', c.connector_type);
      l_o.put('target', c.target);
      l_o.put('description', c.description);
      l_o.put('enabled', c.enabled = 'Y');
      l_arr.append(l_o);
    end loop;
    p_res.put('connectors', l_arr);
    l_arr := json_array_t();
    for e in (select * from fc_rest_endpoints order by endpoint_id) loop
      l_o := json_object_t();
      l_o.put('id', e.endpoint_id);
      l_o.put('baseUrl', e.base_url);
      l_o.put('methods', upper(replace(e.allowed_methods, ' ')));
      l_o.put('credential', e.credential_static_id);
      l_o.put('wallet', e.wallet_path);
      l_o.put('headers', header_names(e.extra_headers));
      l_o.put('timeout', e.timeout_secs);
      l_o.put('maxKb', e.max_response_kb);
      l_o.put('description', e.description);
      l_o.put('enabled', e.enabled = 'Y');
      l_arr.append(l_o);
    end loop;
    p_res.put('endpoints', l_arr);
    l_arr := json_array_t();
    for p in (select * from fc_ai_providers order by provider_id) loop
      l_o := json_object_t();
      l_o.put('id', p.provider_id);
      l_o.put('baseUrl', p.base_url);
      l_o.put('model', p.model);
      l_o.put('credential', p.credential_id);
      l_o.put('wallet', p.wallet_path);
      l_o.put('toolMode', p.tool_mode);
      l_o.put('internal', p.is_internal = 'Y');
      l_o.put('designUse', p.design_use = 'Y');
      l_o.put('temperature', p.temperature);
      l_o.put('maxTokens', p.max_tokens);
      l_o.put('timeout', p.timeout_secs);
      l_o.put('headers', header_names(p.extra_headers));
      l_o.put('description', p.description);
      l_o.put('enabled', p.enabled = 'Y');
      l_arr.append(l_o);
    end loop;
    p_res.put('providers', l_arr);
  end list_admin;

  procedure set_headers (p_extra in clob, p_json_body in boolean) is
    l_h    json_object_t;
    l_keys json_key_list;
    l_n    pls_integer;
  begin
    apex_web_service.g_request_headers.delete;
    apex_web_service.g_request_headers(1).name  := case when p_json_body then 'Content-Type' else 'Accept' end;
    apex_web_service.g_request_headers(1).value := 'application/json';
    if p_extra is null then return; end if;
    l_h    := json_object_t.parse(p_extra);
    l_keys := l_h.get_keys;
    if l_keys is null then return; end if;
    for i in 1 .. l_keys.count loop
      l_n := apex_web_service.g_request_headers.count + 1;
      apex_web_service.g_request_headers(l_n).name  := l_keys(i);
      apex_web_service.g_request_headers(l_n).value := jstr(l_h, l_keys(i));
    end loop;
  end set_headers;

  -- Runs a connector for real and undoes its database changes.
  procedure test_connector (p_c in fc_connectors%rowtype, p_payload in clob, p_out in out nocopy json_object_t) is
    l_res clob;
    l_err varchar2(4000);
  begin
    if p_c.connector_type = 'REST' then
      set_headers(null, true);
      l_res := apex_web_service.make_rest_request(p_url => p_c.target, p_http_method => 'POST', p_body => p_payload);
      p_out.put('status', apex_web_service.g_status_code);
      p_out.put('ok', apex_web_service.g_status_code between 200 and 299);
    else
      savepoint fc_test;
      begin
        execute immediate 'begin :r := ' || dbms_assert.qualified_sql_name(p_c.target) || '(:p); end;' using out l_res, in p_payload;
        p_out.put('ok', true);
      exception when others then
        l_err := substr(dbms_utility.format_error_stack, 1, 1500);
      end;
      begin
        rollback to fc_test;
      exception when others then
        if sqlcode <> -1086 then raise; end if;   -- the function committed, so there is nothing left to undo
        p_out.put('committed', true);
      end;
      if l_err is not null then
        p_out.put('ok', false);
        p_out.put('error', l_err);
      end if;
    end if;
    if l_res is not null then p_out.put('text', dbms_lob.substr(l_res, 4000, 1)); end if;
  end test_connector;

  procedure test_endpoint (p_e in fc_rest_endpoints%rowtype, p_path in varchar2, p_out in out nocopy json_object_t) is
    l_res clob;
  begin
    if p_path is not null and (not regexp_like(p_path, '^[/?]') or regexp_like(p_path, '^//|://|\\|[[:space:]]')) then
      invalid('the path must start with / or ?.');
    end if;
    set_headers(p_e.extra_headers, false);
    l_res := apex_web_service.make_rest_request(
               p_url => rtrim(p_e.base_url, '/') || p_path, p_http_method => 'GET',
               p_credential_static_id => p_e.credential_static_id, p_wallet_path => p_e.wallet_path,
               p_transfer_timeout => least(p_e.timeout_secs, 60));
    p_out.put('status', apex_web_service.g_status_code);
    p_out.put('ok', apex_web_service.g_status_code between 200 and 299);
    if l_res is not null then p_out.put('text', dbms_lob.substr(l_res, 4000, 1)); end if;
  end test_endpoint;

  -- One short message. With native tool calling, the model is also asked to call a tool.
  procedure test_provider (p_p in fc_ai_providers%rowtype, p_out in out nocopy json_object_t) is
    l_body json_object_t := json_object_t();
    l_msg  json_object_t := json_object_t();
    l_msgs json_array_t  := json_array_t();
    l_res  clob;
    l_m    json_object_t;
  begin
    l_msg.put('role', 'user');
    l_msg.put('content', case when p_p.tool_mode = 'native' then 'Call the ping tool now.' else 'Reply with the word OK.' end);
    l_msgs.append(l_msg);
    l_body.put('model', p_p.model);
    l_body.put('messages', l_msgs);
    l_body.put('temperature', nvl(p_p.temperature, 0.2));
    if p_p.max_tokens is not null then l_body.put('max_tokens', p_p.max_tokens); end if;
    if p_p.tool_mode = 'native' then
      l_body.put('tools', json_array_t.parse(
        '[{"type":"function","function":{"name":"ping","description":"Connection test","parameters":{"type":"object","properties":{}}}}]'));
      l_body.put('tool_choice', 'auto');
    end if;
    set_headers(p_p.extra_headers, true);
    l_res := apex_web_service.make_rest_request(
               p_url => p_p.base_url || '/chat/completions', p_http_method => 'POST', p_body => l_body.to_clob,
               p_credential_static_id => p_p.credential_id, p_wallet_path => p_p.wallet_path,
               p_transfer_timeout => least(nvl(p_p.timeout_secs, 120), 120));
    p_out.put('status', apex_web_service.g_status_code);
    if apex_web_service.g_status_code not between 200 and 299 then
      p_out.put('ok', false);
      p_out.put('text', dbms_lob.substr(l_res, 1500, 1));
      return;
    end if;
    begin
      l_m := treat(json_object_t.parse(l_res).get_array('choices').get(0) as json_object_t).get_object('message');
    exception when others then l_m := null;
    end;
    p_out.put('ok', l_m is not null);
    if l_m is null then
      p_out.put('text', dbms_lob.substr(l_res, 1500, 1));
      return;
    end if;
    p_out.put('text', substr(jstr(l_m, 'content'), 1, 1500));
    if p_p.tool_mode = 'native' then
      p_out.put('toolCall', l_m.has('tool_calls') and l_m.get('tool_calls').is_array and l_m.get_array('tool_calls').get_size > 0);
    end if;
  end test_provider;

  ------------------------------------------------------------------------------
  -- Design assistant (designer/flowchat-assist.js): ONE model call. The designer runs the loop and the tools on its
  -- draft; this only forwards the conversation to a provider that Admin > AI models allows for the designer, so the
  -- API key stays in the Web Credential. Request: {"provider", "messages": [...], "tools": [{name, description,
  -- parameters}] (ignored for JSON tool mode), "session": "<id>", "request": "<the person's request, first call>"}.
  -- Response: {"content", "tool_calls", "usage", "toolMode"}. Every call is logged in FC_DESIGN_LOG.
  function ai_design (p_in in json_object_t) return clob is
    l_id     fc_ai_providers.provider_id%type := substr(jstr(p_in, 'provider'), 1, 100);
    l_p      fc_ai_providers%rowtype;
    l_msgs   json_array_t;
    l_defs   json_array_t;
    l_tools  json_array_t := json_array_t();
    l_t      json_object_t;
    l_body   json_object_t := json_object_t();
    l_res    clob;
    l_status pls_integer;
    l_root   json_object_t;
    l_choice json_array_t;
    l_m      json_object_t;
    l_usage  json_object_t;
    l_out    json_object_t := json_object_t();
    l_pt     number;
    l_ct     number;
    l_user   varchar2(255);
    l_sess   varchar2(100);
    l_req    varchar2(4000);
    l_url    varchar2(1100);
    l_max    number;
  begin
    begin
      select * into l_p from fc_ai_providers where provider_id = l_id and enabled = 'Y' and design_use = 'Y';
    exception when no_data_found then
      raise_application_error(-20056, 'The AI model "' || l_id || '" may not be used by the designer. An admin can allow it in Admin > AI models.');
    end;
    if not p_in.has('messages') or not p_in.get('messages').is_array then invalid('the messages are missing.'); end if;
    l_msgs := p_in.get_array('messages');
    if l_msgs.get_size > 400 then invalid('the conversation is too long. Start a new request.'); end if;

    -- drafting needs room for whole steps in one reply: at least 4096 tokens
    l_max := greatest(nvl(l_p.max_tokens, 0), 4096);
    l_body.put('model', l_p.model);
    l_body.put('messages', l_msgs);
    l_body.put('temperature', nvl(l_p.temperature, 0.2));
    l_body.put('max_tokens', l_max);
    if l_p.tool_mode = 'native' and p_in.has('tools') and p_in.get('tools').is_array then
      l_defs := p_in.get_array('tools');
      for i in 0 .. l_defs.get_size - 1 loop
        l_t := json_object_t();
        l_t.put('type', 'function');
        l_t.put('function', treat(l_defs.get(i) as json_object_t));
        l_tools.append(l_t);
      end loop;
      if l_tools.get_size > 0 then
        l_body.put('tools', l_tools);
        l_body.put('tool_choice', 'auto');
      end if;
    end if;

    set_headers(l_p.extra_headers, true);
    l_url := l_p.base_url || '/chat/completions';
    l_res := apex_web_service.make_rest_request(
               p_url => l_url, p_http_method => 'POST', p_body => l_body.to_clob,
               p_credential_static_id => l_p.credential_id, p_wallet_path => l_p.wallet_path,
               p_transfer_timeout => nvl(l_p.timeout_secs, 120));
    l_status := apex_web_service.g_status_code;
    if l_status not between 200 and 299 then
      invalid('the AI model "' || l_id || '" answered HTTP ' || l_status || ': ' || dbms_lob.substr(l_res, 300, 1));
    end if;
    begin
      l_root   := json_object_t.parse(l_res);
      l_choice := l_root.get_array('choices');
      l_m      := treat(l_choice.get(0) as json_object_t).get_object('message');
    exception when others then
      invalid('the AI model "' || l_id || '" did not answer in the chat completions format: ' || dbms_lob.substr(l_res, 300, 1));
    end;
    if l_m.has('content') and l_m.get('content').is_string then l_out.put('content', l_m.get_clob('content')); end if;
    if l_m.has('tool_calls') and l_m.get('tool_calls').is_array then l_out.put('tool_calls', l_m.get_array('tool_calls')); end if;
    if l_root.has('usage') and l_root.get('usage').is_object then
      l_usage := l_root.get_object('usage');
      l_out.put('usage', l_usage);
      if l_usage.has('prompt_tokens') and l_usage.get('prompt_tokens').is_number then l_pt := l_usage.get_number('prompt_tokens'); end if;
      if l_usage.has('completion_tokens') and l_usage.get('completion_tokens').is_number then l_ct := l_usage.get_number('completion_tokens'); end if;
    end if;
    l_out.put('toolMode', l_p.tool_mode);

    l_user := current_user_name;
    l_sess := substr(jstr(p_in, 'session'), 1, 100);
    l_req  := substr(jstr(p_in, 'request'), 1, 4000);
    insert into fc_design_log (session_key, app_user, provider_id, prompt_tokens, completion_tokens, request_text)
    values (l_sess, l_user, l_id, l_pt, l_ct, l_req);
    return ok(l_out);
  end ai_design;

  -- {"kind", "id", "isNew", "def", "payload" | "path"}: tries the values in the form, without saving them.
  function test_admin (p_in in json_object_t) return clob is
    l_kind   varchar2(20)  := jstr(p_in, 'kind');
    l_id     varchar2(200) := jstr(p_in, 'id');
    l_exists boolean       := not jbool(p_in, 'isNew');
    l_def    json_object_t := p_in.get_object('def');
    l_out    json_object_t := json_object_t();
    l_c      fc_connectors%rowtype;
    l_e      fc_rest_endpoints%rowtype;
    l_p      fc_ai_providers%rowtype;
    l_t0     number := dbms_utility.get_time;
  begin
    check_admin;
    case l_kind
      when 'connectors' then l_c := connector_row(l_id, l_def, l_exists);
      when 'endpoints'  then l_e := endpoint_row(l_id, l_def, l_exists);
      when 'providers'  then l_p := provider_row(l_id, l_def, l_exists);
      else invalid('unknown kind "' || l_kind || '".');
    end case;
    begin
      case l_kind
        when 'connectors' then test_connector(l_c, p_in.get_object('payload').to_clob, l_out);
        when 'endpoints'  then test_endpoint(l_e, jstr(p_in, 'path'), l_out);
        else                   test_provider(l_p, l_out);
      end case;
    exception when others then
      if sqlcode = -20050 then raise; end if;
      l_out.put('ok', false);
      l_out.put('error', substr(dbms_utility.format_error_stack, 1, 1500));   -- the stack names the cause (ACL, certificate)
    end;
    l_out.put('ms', (dbms_utility.get_time - l_t0) * 10);
    return ok(l_out);
  end test_admin;

  -- Everything the editors need, disabled rows included.
  function list_meta return clob is
    l_res json_object_t := json_object_t();
    l_arr json_array_t := json_array_t();
    l_o   json_object_t;
  begin
    for c in (select lov_id, lov_type, query, target, description, enabled from fc_lovs order by lov_id) loop
      l_o := json_object_t();
      l_o.put('id', c.lov_id);
      l_o.put('type', c.lov_type);
      l_o.put('query', c.query);
      l_o.put('target', c.target);
      l_o.put('description', c.description);
      l_o.put('enabled', c.enabled = 'Y');
      l_arr.append(l_o);
    end loop;
    l_res.put('lovs', l_arr);
    l_arr := json_array_t();
    for t in (select * from fc_ai_tools order by tool_id) loop
      l_o := json_object_t();
      l_o.put('id', t.tool_id);
      l_o.put('type', t.tool_type);
      l_o.put('target', t.target);
      l_o.put('description', t.description);
      if t.parameters is not null then l_o.put('parameters', json_element_t.parse(t.parameters)); end if;
      if t.request is not null then l_o.put('request', json_element_t.parse(t.request)); end if;
      l_o.put('write', t.is_write = 'Y');
      l_o.put('confirmText', t.confirm_text);
      l_o.put('maxRows', t.max_rows);
      l_o.put('titleTemplate', t.title_template);
      l_o.put('subtitleTemplate', t.subtitle_template);
      if t.card is not null then l_o.put('card', json_element_t.parse(t.card)); end if;
      l_o.put('enabled', t.enabled = 'Y');
      l_arr.append(l_o);
    end loop;
    l_res.put('tools', l_arr);
    l_arr := json_array_t();
    for k in (select * from fc_ai_skills order by skill_id) loop
      l_o := json_object_t();
      l_o.put('id', k.skill_id);
      l_o.put('name', k.name);
      l_o.put('description', k.description);
      l_o.put('content', k.content);
      l_o.put('enabled', k.enabled = 'Y');
      l_arr.append(l_o);
    end loop;
    l_res.put('skills', l_arr);
    if g_admin = 'yes' then list_admin(l_res); end if;
    return ok(l_res);
  end list_meta;

  -- Raises IN_USE while a published flow (or an enabled agent tool) uses the definition.
  procedure check_unused (p_kind in varchar2, p_id in varchar2) is
    l_flows varchar2(4000);
    l_tools varchar2(4000);
    l_type  varchar2(20);
  begin
    if p_kind = 'lovs' then
      select listagg(flow_id || ' v' || version, ', ' on overflow truncate) within group (order by flow_id)
        into l_flows from fc_flow_versions
       where status = 'PUBLISHED' and json_exists(definition, '$..optionsFrom?(@ == $s)' passing p_id as "s");
    elsif p_kind = 'tools' then
      select listagg(flow_id || ' v' || version, ', ' on overflow truncate) within group (order by flow_id)
        into l_flows from fc_flow_versions
       where status = 'PUBLISHED' and json_exists(definition, '$.nodes[*].tools[*]?(@ == $s)' passing p_id as "s");
    elsif p_kind = 'connectors' then
      select listagg(flow_id || ' v' || version, ', ' on overflow truncate) within group (order by flow_id)
        into l_flows from fc_flow_versions
       where status = 'PUBLISHED' and json_exists(definition, '$..connector?(@ == $s)' passing p_id as "s");
    elsif p_kind = 'endpoints' then
      select listagg(flow_id || ' v' || version, ', ' on overflow truncate) within group (order by flow_id)
        into l_flows from fc_flow_versions
       where status = 'PUBLISHED' and json_exists(definition, '$.nodes[*].endpoint?(@ == $s)' passing p_id as "s");
    elsif p_kind = 'providers' then
      select listagg(flow_id || ' v' || version, ', ' on overflow truncate) within group (order by flow_id)
        into l_flows from fc_flow_versions
       where status = 'PUBLISHED' and json_exists(definition, '$.nodes[*].provider?(@ == $s)' passing p_id as "s");
    else
      select listagg(flow_id || ' v' || version, ', ' on overflow truncate) within group (order by flow_id)
        into l_flows from fc_flow_versions
       where status = 'PUBLISHED' and json_exists(definition, '$.nodes[*].skills[*]?(@ == $s)' passing p_id as "s");
    end if;
    l_type := case p_kind when 'lovs' then 'LOV' when 'connectors' then 'CONNECTOR' when 'endpoints' then 'REST' end;
    select listagg(tool_id, ', ' on overflow truncate) within group (order by tool_id)
      into l_tools from fc_ai_tools
     where tool_type = l_type and target = p_id and enabled = 'Y';
    if l_flows is not null then
      raise_application_error(-20053, 'IN_USE: "' || p_id || '" is used by published flow(s): ' || substr(l_flows, 1, 1500) || '.');
    elsif l_tools is not null then
      raise_application_error(-20053, 'IN_USE: "' || p_id || '" is used by agent tool(s): ' || substr(l_tools, 1, 1500) || '.');
    end if;
  end check_unused;

  -- One SELECT with at least two columns. DBMS_SQL.PARSE would run DDL, so the first word is checked before it.
  function checked_query (p_query in varchar2) return varchar2 is
    l_q    varchar2(32767) := regexp_replace(p_query, '[;[:space:]]+$');
    l_cur  integer;
    l_n    integer;
    l_cols dbms_sql.desc_tab2;
  begin
    if l_q is null then invalid('the query is required.'); end if;
    if not regexp_like(l_q, '^[[:space:]]*(select|with)[[:space:]]', 'i')
       or regexp_like(l_q, '^[[:space:]]*with[[:space:]]+(function|procedure)[[:space:]]', 'i') then
      invalid('the query must be a SELECT.');
    end if;
    if lengthb(l_q) > 4000 then invalid('the query is longer than 4000 bytes. Put it in a view and select from that.'); end if;
    l_cur := dbms_sql.open_cursor;
    begin
      dbms_sql.parse(l_cur, l_q, dbms_sql.native);
      dbms_sql.describe_columns2(l_cur, l_n, l_cols);
      dbms_sql.close_cursor(l_cur);
    exception when others then
      if dbms_sql.is_open(l_cur) then dbms_sql.close_cursor(l_cur); end if;
      invalid('the query does not run: ' || sqlerrm);
    end;
    if l_n < 2 then invalid('the query needs two columns: the value and the label.'); end if;
    return l_q;
  end checked_query;

  -- Options of a query that is not saved yet: a temporary row, undone straight away.
  function preview_lov (p_in in json_object_t) return clob is
    c_id     constant varchar2(30) := 'fcd_preview_list';
    l_q      varchar2(4000);
    l_params json_object_t := json_object_t();
    l_out    json_array_t;
  begin
    l_q := checked_query(jstr(p_in, 'query'));
    if p_in.has('params') and p_in.get('params').is_object then l_params := p_in.get_object('params'); end if;
    savepoint fc_preview;
    begin
      insert into fc_lovs (lov_id, lov_type, query) values (c_id, 'SQL', l_q);
      l_out := fc_data.lov_options(c_id, l_params);
      rollback to fc_preview;
    exception when others then
      rollback to fc_preview;
      invalid('the query does not run: ' || sqlerrm);
    end;
    return ok(l_out);
  end preview_lov;

  procedure save_lov (p_id in varchar2, p_def in json_object_t, p_exists in boolean, p_enabled in varchar2) is
    l_type  fc_lovs.lov_type%type := 'SQL';
    l_query fc_lovs.query%type;
    l_desc  fc_lovs.description%type := jstr(p_def, 'description');
  begin
    if p_exists then select lov_type into l_type from fc_lovs where lov_id = p_id; end if;
    if l_type = 'SQL' then l_query := checked_query(jstr(p_def, 'query')); end if;
    if p_exists then   -- a PL/SQL list keeps its function
      update fc_lovs set query = l_query, description = l_desc, enabled = p_enabled where lov_id = p_id;
    else
      insert into fc_lovs (lov_id, lov_type, query, description, enabled) values (p_id, 'SQL', l_query, l_desc, p_enabled);
    end if;
  end save_lov;

  procedure save_tool (p_id in varchar2, p_def in json_object_t, p_exists in boolean, p_enabled in varchar2) is
    l_type    fc_ai_tools.tool_type%type := upper(jstr(p_def, 'type'));
    l_target  fc_ai_tools.target%type := jstr(p_def, 'target');
    l_desc    fc_ai_tools.description%type := jstr(p_def, 'description');
    l_write   fc_ai_tools.is_write%type := 'N';
    l_confirm fc_ai_tools.confirm_text%type := jstr(p_def, 'confirmText');
    l_title   fc_ai_tools.title_template%type := jstr(p_def, 'titleTemplate');
    l_sub     fc_ai_tools.subtitle_template%type := jstr(p_def, 'subtitleTemplate');
    l_max     number := nvl(to_number(jstr(p_def, 'maxRows')), 10);
    l_par     clob;
    l_req     clob;
    l_n       pls_integer;
  begin
    if p_id in ('ask_user', 'finish', 'handoff', 'give_up', 'load_skill', 'pick_record', 'set_field', 'show_card') then
      invalid('"' || p_id || '" is a built-in agent tool. Choose another id.');
    end if;
    if l_desc is null then invalid('the description is required: the model reads it to decide when to use the tool.'); end if;
    case l_type
      when 'CONNECTOR' then select count(*) into l_n from fc_connectors where connector_id = l_target;
      when 'LOV'       then select count(*) into l_n from fc_lovs where lov_id = l_target;
      when 'SEARCH'    then select count(*) into l_n from fc_data_sources where source_id = l_target;
      when 'REST'      then select count(*) into l_n from fc_rest_endpoints where endpoint_id = l_target;
      else invalid('unknown tool type "' || l_type || '".');
    end case;
    if l_n = 0 then invalid('"' || l_target || '" does not exist. Choose what the tool runs.'); end if;
    if l_type = 'CONNECTOR' and jbool(p_def, 'write') then l_write := 'Y'; end if;
    if p_def.has('parameters') and p_def.get('parameters').is_object then l_par := p_def.get_object('parameters').to_clob; end if;
    if l_type = 'REST' then
      if not p_def.has('request') or not p_def.get('request').is_object then invalid('the request must be a JSON object.'); end if;
      l_req := p_def.get_object('request').to_clob;
    end if;
    if p_exists then   -- NEEDS_CONFIRM and CARD keep their values
      update fc_ai_tools
         set tool_type = l_type, target = l_target, description = l_desc, parameters = l_par, request = l_req, is_write = l_write,
             confirm_text = l_confirm, max_rows = l_max, title_template = l_title, subtitle_template = l_sub, enabled = p_enabled
       where tool_id = p_id;
    else
      insert into fc_ai_tools (tool_id, tool_type, target, description, parameters, request, is_write,
                               confirm_text, max_rows, title_template, subtitle_template, enabled)
      values (p_id, l_type, l_target, l_desc, l_par, l_req, l_write, l_confirm, l_max, l_title, l_sub, p_enabled);
    end if;
  end save_tool;

  procedure save_skill (p_id in varchar2, p_def in json_object_t, p_exists in boolean, p_enabled in varchar2) is
    l_name    fc_ai_skills.name%type := jstr(p_def, 'name');
    l_desc    fc_ai_skills.description%type := jstr(p_def, 'description');
    l_content clob;
  begin
    if p_def.has('content') and p_def.get('content').is_string then l_content := p_def.get_clob('content'); end if;
    if l_name is null or l_desc is null or l_content is null or dbms_lob.getlength(l_content) = 0 then
      invalid('name, description and instructions are required.');
    end if;
    if p_exists then
      update fc_ai_skills set name = l_name, description = l_desc, content = l_content, enabled = p_enabled where skill_id = p_id;
    else
      insert into fc_ai_skills (skill_id, name, description, content, enabled) values (p_id, l_name, l_desc, l_content, p_enabled);
    end if;
  end save_skill;

  -- 1 when the definition exists, else 0.
  function meta_count (p_kind in varchar2, p_id in varchar2) return pls_integer is
    l_n pls_integer;
  begin
    case p_kind
      when 'lovs'   then select count(*) into l_n from fc_lovs where lov_id = p_id;
      when 'tools'  then select count(*) into l_n from fc_ai_tools where tool_id = p_id;
      when 'skills' then select count(*) into l_n from fc_ai_skills where skill_id = p_id;
      when 'connectors' then select count(*) into l_n from fc_connectors where connector_id = p_id;
      when 'endpoints'  then select count(*) into l_n from fc_rest_endpoints where endpoint_id = p_id;
      when 'providers'  then select count(*) into l_n from fc_ai_providers where provider_id = p_id;
      else invalid('unknown kind "' || p_kind || '".');
    end case;
    return l_n;
  end meta_count;

  -- {"kind": "lovs" | "tools" | "skills" | "connectors" | "endpoints" | "providers", "id", "isNew", "def": {...}}
  function save_meta (p_in in json_object_t) return clob is
    l_kind    varchar2(20)  := jstr(p_in, 'kind');
    l_id      varchar2(200) := jstr(p_in, 'id');
    l_def     json_object_t;
    l_n       pls_integer;
    l_enabled varchar2(1);
  begin
    if is_admin_kind(l_kind) then check_admin; end if;
    if not p_in.has('def') or not p_in.get('def').is_object then invalid('definition missing.'); end if;
    l_def := p_in.get_object('def');
    l_enabled := case when jbool(l_def, 'enabled') then 'Y' else 'N' end;
    l_n := meta_count(l_kind, l_id);
    if jbool(p_in, 'isNew') then
      if l_n > 0 then raise_application_error(-20052, 'EXISTS: "' || l_id || '" already exists.'); end if;
      if not regexp_like(nvl(l_id, '-'), '^[a-z][a-z0-9_]{0,63}$') then
        invalid('the id must start with a letter and use only lowercase letters, digits and _ (64 at most).');
      end if;
    elsif l_n = 0 then
      raise_application_error(-20054, '"' || l_id || '" no longer exists.');
    elsif l_enabled = 'N' then
      check_unused(l_kind, l_id);
    end if;
    case l_kind
      when 'lovs'  then save_lov(l_id, l_def, l_n > 0, l_enabled);
      when 'tools' then save_tool(l_id, l_def, l_n > 0, l_enabled);
      when 'skills' then save_skill(l_id, l_def, l_n > 0, l_enabled);
      else              save_admin(l_kind, l_id, l_def, l_n > 0);
    end case;
    return ok(null);
  end save_meta;

  function delete_meta (p_in in json_object_t) return clob is
    l_kind varchar2(20)  := jstr(p_in, 'kind');
    l_id   varchar2(200) := jstr(p_in, 'id');
  begin
    if is_admin_kind(l_kind) then check_admin; end if;
    check_unused(l_kind, l_id);
    case l_kind
      when 'lovs'   then delete from fc_lovs where lov_id = l_id;
      when 'tools'  then delete from fc_ai_tools where tool_id = l_id;
      when 'skills' then delete from fc_ai_skills where skill_id = l_id;
      when 'connectors' then delete from fc_connectors where connector_id = l_id;
      when 'endpoints'  then delete from fc_rest_endpoints where endpoint_id = l_id;
      when 'providers'  then delete from fc_ai_providers where provider_id = l_id;
      else invalid('unknown kind "' || l_kind || '".');
    end case;
    return ok(null);
  end delete_meta;

  ------------------------------------------------------------------------------
  -- packages (designer: Import package; designer/flowchat-package.js builds the request)
  ------------------------------------------------------------------------------
  -- {"items": [{"kind", "id", "def"}]} in import order: connections, lists, sources, tools, skills, flows.
  -- All or nothing: ajax rolls back to its savepoint when any item fails. Flows are saved as drafts.
  function import_package (p_in in json_object_t) return clob is
    l_items json_array_t;
    l_it    json_object_t;
    l_kind  varchar2(20);
    l_id    varchar2(200);
    l_def   json_object_t;
    l_req   json_object_t;
    l_resp  json_object_t;
    l_data  json_object_t;
    l_clob  clob;
    l_warns json_array_t;
    l_o     json_object_t;
    l_done  json_array_t := json_array_t();
    l_warn  json_array_t := json_array_t();
    l_out   json_object_t := json_object_t();
    l_code  pls_integer;
    l_msg   varchar2(4000);
    l_what  varchar2(400);
  begin
    if not p_in.has('items') or not p_in.get('items').is_array then invalid('items missing.'); end if;
    l_items := p_in.get_array('items');
    for i in 0 .. l_items.get_size - 1 loop
      l_kind := null;
      l_id   := null;
      begin
        if not l_items.get(i).is_object then invalid('item ' || (i + 1) || ' is not an object.'); end if;
        l_it   := treat(l_items.get(i) as json_object_t);
        l_kind := jstr(l_it, 'kind');
        l_id   := jstr(l_it, 'id');
        if not l_it.has('def') or not l_it.get('def').is_object then invalid('definition missing.'); end if;
        l_def := l_it.get_object('def');
        l_o := json_object_t();
        l_o.put('kind', l_kind);
        l_o.put('id', l_id);
        l_req := json_object_t();
        if l_kind = 'flows' then
          if nvl(jstr(l_def, 'flowId'), '-') <> nvl(l_id, '-') then invalid('the flow id does not match.'); end if;
          l_req.put('definition', l_def);
          l_req.put('force', true);
          l_resp := json_object_t.parse(save_version(l_req, false));
          l_data := l_resp.get_object('data');
          l_o.put('version', l_data.get_number('version'));
        elsif l_kind = 'collections' then
          -- FC_KB (dynamic SQL); documents are uploaded on the Knowledge tab
          l_req.put('id', l_id);
          l_req.put('def', l_def);
          execute immediate 'begin :r := fc_kb.designer(''kbSaveCollection'', :p, :adm, :u); end;'
            using out l_clob, in l_req.to_clob, in case when g_admin = 'yes' then 'Y' else 'N' end, in current_user_name;
        elsif l_kind = 'sources' then
          l_req.put('id', l_id);
          l_req.put('def', l_def);
          l_resp  := json_object_t.parse(save_source(l_req));
          l_data  := l_resp.get_object('data');
          l_warns := l_data.get_array('warnings');
          if l_warns is not null then
            for w in 0 .. l_warns.get_size - 1 loop
              l_warn.append('Data source "' || l_id || '": ' || l_warns.get_string(w));
            end loop;
          end if;
        else
          l_req.put('kind', l_kind);
          l_req.put('id', l_id);
          l_req.put('def', l_def);
          l_req.put('isNew', meta_count(l_kind, l_id) = 0);
          l_clob := save_meta(l_req);
          if l_kind = 'tools' then   -- the card travels with the tool (save_tool keeps the old one)
            l_req := json_object_t();
            l_req.put('id', l_id);
            if l_def.has('card') and l_def.get('card').is_object then l_req.put('card', l_def.get_object('card')); end if;
            l_clob := save_tool_card(l_req);
          end if;
        end if;
        l_done.append(l_o);
      exception when others then
        l_code := sqlcode;
        l_msg  := regexp_replace(sqlerrm, '^ORA-[0-9]+: (CONFLICT: |EXISTS: |INVALID: |IN_USE: )?', '');
        l_what := case l_kind when 'flows' then 'Flow' when 'sources' then 'Data source' when 'lovs' then 'Lookup list'
                              when 'tools' then 'Agent tool' when 'skills' then 'Agent skill' when 'connectors' then 'Connector'
                              when 'endpoints' then 'REST API' when 'providers' then 'AI model'
                              when 'collections' then 'Document collection' else 'Item ' || (i + 1) end
                  || case when l_id is not null then ' "' || l_id || '"' end || ': ';
        if l_code between -20999 and -20000 then
          raise_application_error(l_code, case l_code when -20051 then 'CONFLICT: ' when -20052 then 'EXISTS: '
                                                      when -20053 then 'IN_USE: ' when -20056 then null else 'INVALID: ' end
                                          || substr(l_what || l_msg, 1, 1900));
        end if;
        raise_application_error(-20050, 'INVALID: ' || substr(l_what || l_msg, 1, 1900));
      end;
    end loop;
    l_out.put('imported', l_done);
    l_out.put('warnings', l_warn);
    return ok(l_out);
  end import_package;

  ------------------------------------------------------------------------------
  -- activity: statistics (any designer user: counts only) and conversations (Admin tab users: transcripts)
  ------------------------------------------------------------------------------
  function iso (p_ts in timestamp with time zone) return varchar2 is
  begin
    return to_char(sys_extract_utc(p_ts), 'YYYY-MM-DD"T"HH24:MI:SS"Z"');
  end iso;

  function days_back (p_in in json_object_t) return timestamp with time zone is
    l_days number := nvl(to_number(jstr(p_in, 'days') default null on conversion error), 30);
  begin
    return systimestamp - numtodsinterval(least(greatest(l_days, 1), 366), 'DAY');
  end days_back;

  -- {"flowId", "days"} -> {"now", "from", "capped", "sessions": [{id, v, status, c, u, node, usage}],
  --                         "nodes": [{node, sessions, answers, medSecs}]}   (designer/flowchat-stats.js)
  -- No user names and no answers: only steps, times and agent usage.
  function flow_stats (p_in in json_object_t) return clob is
    l_flow  fc_flows.flow_id%type := jstr(p_in, 'flowId');
    l_from  timestamp with time zone := days_back(p_in);
    l_out   json_object_t := json_object_t();
    l_arr   json_array_t := json_array_t();
    l_o     json_object_t;
    l_n     pls_integer := 0;
  begin
    if l_flow is null then invalid('flowId missing.'); end if;
    for s in (select session_id, version, status, created_at, updated_at,
                     json_value(state, '$.current' returning varchar2(200) null on error) cur,
                     json_query(state, '$.usage' returning clob null on error) usage,
                     json_query(state, '$.chatStats' returning clob null on error) chat_stats
                from fc_sessions
               where flow_id = l_flow and created_at >= l_from
               order by created_at desc
               fetch first 5001 rows only) loop
      l_n := l_n + 1;
      if l_n > 5000 then l_out.put('capped', true); exit; end if;
      l_o := json_object_t();
      l_o.put('id', s.session_id);
      l_o.put('v', s.version);
      l_o.put('status', s.status);
      l_o.put('c', iso(s.created_at));
      l_o.put('u', iso(s.updated_at));
      if s.cur is not null then l_o.put('node', s.cur); end if;
      if s.usage is not null then l_o.put('usage', json_object_t.parse(s.usage)); end if;
      if s.chat_stats is not null then l_o.put('chat', json_object_t.parse(s.chat_stats)); end if;
      l_arr.append(l_o);
    end loop;
    l_out.put('sessions', l_arr);
    l_arr := json_array_t();
    -- Per step: conversations that reached it, answers given there, and the median time from the
    -- question (the OUT before) to the answer (the IN).
    for n in (select node_id, count(distinct session_id) sessions,
                     count(case when direction = 'IN' then 1 end) answers,
                     median(case when direction = 'IN' then secs end) med
                from (select e.session_id, e.node_id, e.direction,
                             (cast(e.created_at as date)
                              - cast(lag(e.created_at) over (partition by e.session_id order by e.event_id) as date)) * 86400 secs
                        from fc_events e join fc_sessions s on s.session_id = e.session_id
                       where s.flow_id = l_flow and s.created_at >= l_from and e.direction in ('IN', 'OUT'))
               where node_id is not null
               group by node_id) loop
      l_o := json_object_t();
      l_o.put('node', n.node_id);
      l_o.put('sessions', n.sessions);
      l_o.put('answers', n.answers);
      if n.med is not null then l_o.put('medSecs', round(n.med)); end if;
      l_arr.append(l_o);
    end loop;
    l_out.put('nodes', l_arr);
    l_out.put('now', iso(systimestamp));
    l_out.put('from', iso(l_from));
    return ok(l_out);
  end flow_stats;

  -- {"flowId", "outcome": completed|failed|abandoned|active, "user", "days"} -> newest 200 conversations.
  -- Admin tab users only: user names and transcripts are personal data.
  function list_conversations (p_in in json_object_t) return clob is
    l_flow  fc_flows.flow_id%type := jstr(p_in, 'flowId');
    l_outc  varchar2(20)  := jstr(p_in, 'outcome');
    l_user  varchar2(255) := upper(trim(jstr(p_in, 'user')));
    l_from  timestamp with time zone := days_back(p_in);
    l_arr   json_array_t := json_array_t();
    l_o     json_object_t;
  begin
    check_admin('Only Admin tab users can see conversations: they hold personal data.');
    for s in (select * from (
                select session_id, flow_id, version, app_user, created_at, updated_at,
                       json_value(state, '$.current' returning varchar2(200) null on error) cur,
                       case when status = 'completed' then 'completed' when status = 'failed' then 'failed'
                            when updated_at < systimestamp - interval '30' minute then 'abandoned' else 'active' end outcome,
                       (select count(*) from fc_events e where e.session_id = x.session_id and e.direction = 'IN') turns
                  from fc_sessions x
                 where (l_flow is null or flow_id = l_flow) and created_at >= l_from
                   and (l_user is null or upper(app_user) like '%' || l_user || '%'))
               where l_outc is null or outcome = l_outc
               order by created_at desc
               fetch first 200 rows only) loop
      l_o := json_object_t();
      l_o.put('id', s.session_id);
      l_o.put('flowId', s.flow_id);
      l_o.put('version', s.version);
      l_o.put('user', s.app_user);
      l_o.put('outcome', s.outcome);
      l_o.put('started', iso(s.created_at));
      l_o.put('updated', iso(s.updated_at));
      l_o.put('node', s.cur);
      l_o.put('turns', s.turns);
      l_arr.append(l_o);
    end loop;
    return ok(l_arr);
  end list_conversations;

  -- {"sessionId"} -> {"session": {...}, "events": [{dir, node, at, data}]} (the first 2000 events).
  -- Payloads are as FC_ENGINE logged them: hidden answers and PII fields are already masked.
  function load_conversation (p_in in json_object_t) return clob is
    l_sid  fc_sessions.session_id%type := jstr(p_in, 'sessionId');
    l_out  json_object_t := json_object_t();
    l_s    json_object_t := json_object_t();
    l_arr  json_array_t := json_array_t();
    l_o    json_object_t;
    l_found boolean := false;
  begin
    check_admin('Only Admin tab users can see conversations: they hold personal data.');
    for s in (select session_id, flow_id, version, status, app_user, created_at, updated_at,
                     case when status = 'completed' then 'completed' when status = 'failed' then 'failed'
                          when updated_at < systimestamp - interval '30' minute then 'abandoned' else 'active' end outcome
                from fc_sessions where session_id = l_sid) loop
      l_found := true;
      l_s.put('id', s.session_id);
      l_s.put('flowId', s.flow_id);
      l_s.put('version', s.version);
      l_s.put('user', s.app_user);
      l_s.put('outcome', s.outcome);
      l_s.put('started', iso(s.created_at));
      l_s.put('updated', iso(s.updated_at));
    end loop;
    if not l_found then raise_application_error(-20054, 'Conversation "' || l_sid || '" was not found (it may have been purged).'); end if;
    for e in (select direction, node_id, created_at, payload from fc_events
               where session_id = l_sid order by event_id fetch first 2000 rows only) loop
      l_o := json_object_t();
      l_o.put('dir', e.direction);
      if e.node_id is not null then l_o.put('node', e.node_id); end if;
      l_o.put('at', iso(e.created_at));
      if e.payload is not null then l_o.put('data', json_element_t.parse(e.payload)); end if;
      l_arr.append(l_o);
    end loop;
    l_out.put('session', l_s);
    l_out.put('events', l_arr);
    return ok(l_out);
  end load_conversation;

  ------------------------------------------------------------------------------
  -- retention: delete old conversations (Admin tab > Retention, or a scheduler job)
  ------------------------------------------------------------------------------
  function purge_cutoff (p_days in number) return timestamp with time zone is
  begin
    if p_days is null or p_days < 1 or p_days <> trunc(p_days) then
      raise_application_error(-20050, 'INVALID: the number of days must be a whole number of at least 1.');
    end if;
    return systimestamp - numtodsinterval(p_days, 'DAY');
  end purge_cutoff;

  -- Deletes conversations last active more than p_older_than_days days ago (all flows, or one), with their
  -- logged events and uploaded files (ON DELETE CASCADE). Returns how many. The caller commits.
  function purge_conversations (p_older_than_days in number, p_flow_id in varchar2 default null) return number is
    l_cut timestamp with time zone := purge_cutoff(p_older_than_days);
  begin
    delete from fc_sessions
     where updated_at < l_cut and (p_flow_id is null or flow_id = p_flow_id);
    return sql%rowcount;
  end purge_conversations;

  -- {"days", "flowId"} -> what a purge would delete: {conversations, events, files, cutoff}
  function purge_check (p_in in json_object_t) return clob is
    l_flow fc_flows.flow_id%type := jstr(p_in, 'flowId');
    l_cut  timestamp with time zone;
    l_out  json_object_t := json_object_t();
    l_s    number;
    l_e    number;
    l_f    number;
  begin
    check_admin('Only Admin tab users can delete conversations.');
    l_cut := purge_cutoff(to_number(jstr(p_in, 'days') default null on conversion error));
    select count(*) into l_s from fc_sessions where updated_at < l_cut and (l_flow is null or flow_id = l_flow);
    select count(*) into l_e from fc_events e join fc_sessions s on s.session_id = e.session_id
     where s.updated_at < l_cut and (l_flow is null or s.flow_id = l_flow);
    select count(*) into l_f from fc_files f join fc_sessions s on s.session_id = f.session_id
     where s.updated_at < l_cut and (l_flow is null or s.flow_id = l_flow);
    l_out.put('conversations', l_s);
    l_out.put('events', l_e);
    l_out.put('files', l_f);
    l_out.put('cutoff', iso(l_cut));
    return ok(l_out);
  end purge_check;

  function purge_now (p_in in json_object_t) return clob is
    l_out json_object_t := json_object_t();
  begin
    check_admin('Only Admin tab users can delete conversations.');
    l_out.put('deleted', purge_conversations(to_number(jstr(p_in, 'days') default null on conversion error), jstr(p_in, 'flowId')));
    return ok(l_out);
  end purge_now;

  ------------------------------------------------------------------------------
  -- Knowledge tab: handled by FC_KB (dynamic SQL, so FC_DESIGNER compiles on databases without it).
  function kb_call (p_action in varchar2, p_payload in clob) return clob is
    l_r clob;
  begin
    begin
      execute immediate 'begin :r := fc_kb.designer(:a, :p, :adm, :u); end;'
        using out l_r, in p_action, in p_payload, in case when g_admin = 'yes' then 'Y' else 'N' end, in current_user_name;
    exception when others then
      if sqlcode = -6550 then   -- FC_KB is not installed
        if p_action = 'kbList' then return ok(json_object_t('{"installed":false,"collections":[]}')); end if;
        raise_application_error(-20050, 'INVALID: the knowledge base is not installed (run upgrade_phase_j.sql on a 23ai or 26ai database).');
      end if;
      raise;
    end;
    return ok(json_element_t.parse(l_r));
  end kb_call;

  function dispatch (p_action in varchar2, p_payload in clob) return clob is
    l_in json_object_t;
  begin
    if p_action like 'kb%' then return kb_call(p_action, p_payload); end if;
    if p_payload is null or dbms_lob.getlength(p_payload) = 0 then l_in := json_object_t();
    else l_in := json_object_t.parse(p_payload);
    end if;
    case p_action
      when 'listFlows'      then return list_flows;
      when 'loadFlow'       then return load_flow(l_in);
      when 'saveDraft'      then return save_version(l_in, false);
      when 'publish'        then return save_version(l_in, true);
      when 'listSources'    then return list_sources;
      when 'saveSource'     then return save_source(l_in);
      when 'deleteSource'   then return delete_source(l_in);
      when 'listTables'     then return list_tables(l_in);
      when 'describeTable'  then return describe_table(l_in);
      when 'sampleRows'     then return sample_rows(l_in);
      when 'listConnectors' then return list_connectors;
      when 'listAi'         then return list_ai;
      when 'aiDesign'       then return ai_design(l_in);
      when 'saveToolCard'   then return save_tool_card(l_in);
      when 'listRest'       then return list_rest;
      when 'listLovs'       then return list_lovs;
      when 'lovOptions'     then return lov_options(l_in);
      when 'listMeta'       then return list_meta;
      when 'saveMeta'       then return save_meta(l_in);
      when 'deleteMeta'     then return delete_meta(l_in);
      when 'previewLov'     then return preview_lov(l_in);
      when 'adminInfo'      then return admin_info;
      when 'testAdmin'      then return test_admin(l_in);
      when 'importPackage'  then return import_package(l_in);
      when 'flowStats'      then return flow_stats(l_in);
      when 'listConversations' then return list_conversations(l_in);
      when 'loadConversation'  then return load_conversation(l_in);
      when 'purgeCheck'     then return purge_check(l_in);
      when 'purgeConversations' then return purge_now(l_in);
      else raise_application_error(-20055, 'Unknown designer action "' || p_action || '".');
    end case;
  end dispatch;

  function error_json return clob is
    l      json_object_t := json_object_t();
    l_msg  varchar2(4000) := regexp_replace(sqlerrm, '^ORA-[0-9]+: ', '');
  begin
    if sqlcode between -20999 and -20000 then
      l.put('code', case sqlcode when -20051 then 'conflict' when -20052 then 'exists'
                                 when -20050 then 'invalid'  when -20053 then 'in_use'
                                 when -20056 then 'forbidden' else 'error' end);
      l.put('error', regexp_replace(l_msg, '^(CONFLICT|EXISTS|INVALID|IN_USE): ', ''));
    else
      l.put('code', 'error');
      l.put('error', 'Unexpected server error: ' || l_msg);
      apex_debug.error('FlowChat designer: %s %s', sqlerrm, dbms_utility.format_error_backtrace);
    end if;
    return l.to_clob;
  end error_json;

  procedure ajax (p_admin_scheme in varchar2 default null) is
  begin
    savepoint fc_designer;
    g_admin := 'setup';
    if trim(p_admin_scheme) is not null then
      begin
        if apex_authorization.is_authorized(trim(p_admin_scheme)) then g_admin := 'yes'; else g_admin := 'no'; end if;
      exception when others then
        g_admin := 'error';
      end;
    end if;
    fc_engine.http_out(dispatch(apex_application.g_x01, apex_application.g_clob_01));
  exception when others then
    rollback to fc_designer;
    fc_engine.http_out(error_json);
  end ajax;

end fc_designer;
/
