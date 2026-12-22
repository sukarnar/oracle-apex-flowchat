// Owner: Sukarna Chinchod
/*
 * Fake APEX back end for testing the designer without a database.
 * Emulates apex.server.process('FC_DESIGNER', {x01: action, p_clob_01: json}) with the same
 * protocol and rules as db/09_fc_designer.sql. The "database" is kept in localStorage.
 *
 *   FakeApex.reset()                     start again from the seed data
 *   FakeApex.otherDesignerSaves(flowId)  simulate a colleague saving a new version
 *   FakeApex.db                          inspect the current state
 */
(function () {
  'use strict';
  var KEY = 'fake-apex-designer-db';
  var LATENCY = 120;

  function now() { return new Date().toISOString().slice(0, 16).replace('T', ' '); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function fail(code, msg) { var e = new Error(msg); e.code = code; throw e; }

  var seedPromise = null;
  function load() { try { return JSON.parse(localStorage.getItem(KEY)); } catch (e) { return null; } }
  function store(db) { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) { /* ignore */ } }

  function seed() {
    var base = (document.getElementById('fcd-root') || { dataset: {} }).dataset.flowsBase || '../flows/';
    return Promise.all(['loan_application.json', 'update_application.json', 'update_application_public.json'].map(function (f) {
      return fetch(base + f).then(function (r) { return r.json(); });
    })).then(function (defs) {
      var db = {
        flows: {},
        sources: {
          loan_apps: {
            sourceType: 'TABLE', objectName: 'FC_DEMO_LOAN_APPS', keyColumn: 'APP_ID', versionColumn: 'VERSION', rowFilter: null, enabled: true,
            fields: [
              { field: 'amount', column: 'AMOUNT', type: 'NUMBER', searchable: false, ops: 'eq', updatable: true },
              { field: 'contact_ok', column: 'CONTACT_OK', type: 'VARCHAR2', searchable: false, ops: 'eq', updatable: true },
              { field: 'email', column: 'EMAIL', type: 'VARCHAR2', searchable: true, ops: 'eq', updatable: false },
              { field: 'phone', column: 'PHONE', type: 'VARCHAR2', searchable: false, ops: 'eq', updatable: true, mask: 'last4' },
              { field: 'purpose', column: 'PURPOSE', type: 'VARCHAR2', searchable: false, ops: 'eq', updatable: false },
              { field: 'reference', column: 'REFERENCE', type: 'VARCHAR2', searchable: true, ops: 'eq', updatable: false },
              { field: 'start_date', column: 'START_DATE', type: 'DATE', searchable: false, ops: 'eq', updatable: true },
              { field: 'status', column: 'STATUS', type: 'VARCHAR2', searchable: false, ops: 'eq', updatable: false }
            ]
          }
        },
        connectors: [
          { id: 'check_affordability', type: 'PLSQL', description: 'Loan <= 5x annual income' },
          { id: 'check_email', type: 'PLSQL', description: 'Rejects disposable email domains' },
          { id: 'create_application', type: 'PLSQL', description: 'Inserts the loan application' },
          { id: 'lookup_customer', type: 'PLSQL', description: 'Prefills name for known customers' },
          { id: 'send_code', type: 'PLSQL', description: 'Verify step: delivers a one-time code (demo writes to FC_DEMO_OUTBOX)' }
        ],
        // 15_ai_tables.sql: example registries (FC_AI_PROVIDERS, FC_AI_TOOLS, FC_AI_SKILLS)
        ai: {
          providers: [{ id: 'corp_gpt_oss', model: 'openai/gpt-oss-120b', toolMode: 'native', internal: true, description: 'GPT OSS 120B (internal vLLM)' },
                      { id: 'corp_gemma', model: 'gemma-4-31b', toolMode: 'json', description: 'Gemma 4 31B (JSON tool mode)' }],
          tools: [{ id: 'get_leave_balance', type: 'connector', target: 'leave_balance', description: 'Leave balance (days) of an employee by type', write: false },
                  { id: 'book_leave', type: 'connector', target: 'book_leave', description: 'Books leave for the signed-in user', write: true }],
          skills: [{ id: 'leave_policy', name: 'Leave policy', description: 'Rules for annual and sick leave' }]
        },
        // 12_lov_demo.sql (FC_LOVS); options come from demo/demo-lovs.js
        lovs: [
          { id: 'branches', type: 'SQL', description: 'Demo: branches in one country (parameter: country)', params: ['country'],
            query: 'select branch_id, branch_name from fc_demo_branches where country_code = :COUNTRY order by branch_name' },
          { id: 'countries', type: 'SQL', description: 'Demo: countries that have a branch', params: [],
            query: 'select country_code, country_name from fc_demo_branches group by country_code, country_name order by 2' }
        ],
        tables: {
          FC_DEMO_LOAN_APPS: { type: 'TABLE', pk: ['APP_ID'], columns: [
            ['APP_ID', 'NUMBER', false], ['REFERENCE', 'VARCHAR2', true], ['SESSION_ID', 'VARCHAR2', true], ['CUSTOMER_ID', 'NUMBER', true],
            ['EMAIL', 'VARCHAR2', false], ['APPLICANT_NAME', 'VARCHAR2', false], ['AMOUNT', 'NUMBER', false], ['PURPOSE', 'VARCHAR2', false],
            ['ANNUAL_INCOME', 'NUMBER', true], ['START_DATE', 'DATE', false], ['CONTACT_OK', 'VARCHAR2', true], ['PHONE', 'VARCHAR2', true],
            ['CREATED_AT', 'TIMESTAMP(6) WITH TIME ZONE', false], ['STATUS', 'VARCHAR2', false], ['VERSION', 'NUMBER', false]] },
          FC_DEMO_CUSTOMERS: { type: 'TABLE', pk: ['CUSTOMER_ID'], columns: [
            ['CUSTOMER_ID', 'NUMBER', false], ['EMAIL', 'VARCHAR2', false], ['FULL_NAME', 'VARCHAR2', false]] },
          HR_EMPLOYEES: { type: 'TABLE', pk: ['EMPLOYEE_ID'], columns: [
            ['EMPLOYEE_ID', 'NUMBER', false], ['EMAIL', 'VARCHAR2', false], ['FIRST_NAME', 'VARCHAR2', true], ['LAST_NAME', 'VARCHAR2', false],
            ['PHONE_NUMBER', 'VARCHAR2', true], ['HIRE_DATE', 'DATE', false], ['SALARY', 'NUMBER', true], ['NOTES', 'CLOB', true],
            ['ROW_VERSION', 'NUMBER', false]] },
          HR_EMPLOYEES_V: { type: 'VIEW', pk: [], columns: [['EMPLOYEE_ID', 'NUMBER', false], ['EMAIL', 'VARCHAR2', false], ['DEPARTMENT', 'VARCHAR2', true]] }
        },
        rows: {
          loan_apps: [
            { key: '1041', version: '1', values: { reference: 'LN-01041', email: 'jane.doe@example.com', purpose: 'CAR', status: 'NEW', amount: 200000, phone: '+1 555 123 4567', start_date: '2026-12-31', contact_ok: 'Y' } },
            { key: '1050', version: '1', values: { reference: 'LN-01050', email: 'raj.kumar@example.com', purpose: 'EDU', status: 'NEW', amount: 50000, phone: '+44 20 7946 0000', start_date: '2027-01-15', contact_ok: 'Y' } }
          ]
        }
      };
      // 10_verify_demo.sql: same table, rows limited to the verified email
      db.sources.loan_apps_public = JSON.parse(JSON.stringify(db.sources.loan_apps));
      db.sources.loan_apps_public.rowFilter = 'upper(t.email) = upper(:FC_VERIFIED)';
      db.rows.loan_apps_public = [];   // sample_rows: nothing is verified in the designer
      defs.forEach(function (d) {
        d.version = 1;
        db.flows[d.flowId] = { name: d.name, versions: [{ version: 1, status: 'PUBLISHED', definition: d, createdBy: 'ADMIN', createdAt: '2026-11-01 09:00' }] };
      });
      store(db);
      return db;
    });
  }
  function ready() {
    if (!seedPromise) seedPromise = load() ? Promise.resolve(load()) : seed();
    return seedPromise;
  }

  var PORTS = ['next', 'else', 'onNotFound', 'onSuccess', 'onError', 'found', 'notFound', 'tooMany', 'cancelled',
               'done', 'noChanges', 'saved', 'conflict', 'forbidden', 'error', 'verified', 'failed', 'none', 'partial'];
  var TYPES = ['message', 'ask', 'condition', 'lookup', 'summary', 'submit', 'end', 'verify', 'findRecord', 'changeFields', 'saveChanges', 'repeat', 'bulkUpdate', 'set', 'menu', 'email', 'agent', 'rest'];
  function validationErrors(def) {
    var errs = [], ids = {};
    if (!/^[a-z0-9_]{1,100}$/.test(def.flowId || '')) errs.push('flowId must be lowercase letters, digits and _');
    if (!Array.isArray(def.nodes)) return 'nodes array missing';
    def.nodes.forEach(function (n, i) {
      if (!n.id) errs.push('node #' + (i + 1) + ' has no id');
      else if (ids[n.id]) errs.push('duplicate node id "' + n.id + '"');
      ids[n.id] = true;
      if (TYPES.indexOf(n.type) < 0) errs.push('node "' + n.id + '" has unknown type "' + n.type + '"');
    });
    if (!ids[def.start]) errs.push('start node is missing');
    def.nodes.forEach(function (n) {
      PORTS.forEach(function (p) { if (n[p] && !ids[n[p]]) errs.push(n.id + '.' + p + ' points to missing node "' + n[p] + '"'); });
      (n.branches || []).forEach(function (b, i) { if (b.next && !ids[b.next]) errs.push(n.id + '.branch' + (i + 1) + ' points to missing node "' + b.next + '"'); });
      if (n.type === 'agent') (n.exits || []).forEach(function (e, i) { if (e.next && !ids[e.next]) errs.push(n.id + '.exit' + (i + 1) + ' points to missing node "' + e.next + '"'); });
      if (n.type === 'menu') (n.options || []).forEach(function (o, i) { if (o.next && !ids[o.next]) errs.push(n.id + '.option' + (i + 1) + ' points to missing node "' + o.next + '"'); });
    });
    return errs.join('; ');
  }

  function metaList(db, kind) { return kind === 'lovs' ? db.lovs : kind === 'connectors' ? db.connectors : kind === 'endpoints' ? restList(db) : db.ai[kind]; }
  function restList(db) { return db.rest || (db.rest = [{ id: 'fx_rates', baseUrl: 'https://api.example.com/v1', methods: 'GET', credential: true, description: 'Exchange rates (demo)' }]); }
  function names(o) { var r = {}; Object.keys(o || {}).forEach(function (k) { r[k] = null; }); return r; }
  // Knowledge base (FC_KB): the sample collection, searched by keywords. Uploads of .txt / .md are read; others fail.
  function kbState(db) {
    if (!db.kb) {
      var S = window.FlowChatSampleKnowledge, seq = 0;
      db.kb = { installed: true, model: 'FC_EMBED', dimensions: 384, collections: {}, documents: [] };
      if (S) Object.keys(S.collections).forEach(function (id) {
        var c = S.collections[id];
        db.kb.collections[id] = { title: c.title, description: c.description || null, roles: null, chunkWords: 200, chunkOverlap: 20, searchMode: 'vector', enabled: true };
        c.documents.forEach(function (d) {
          db.kb.documents.push({ id: ++seq, collection: id, title: d.title, filename: d.id + '.md', mimeType: 'text/markdown', size: d.text.length, text: d.text,
            version: 1, replaces: null, status: 'READY', error: null, chunks: (d.text.match(/^#/gm) || []).length || 1, uploadedBy: 'ADMIN',
            uploadedAt: '2026-12-01T09:00:00Z', readyAt: '2026-12-01T09:01:00Z' });
        });
      });
      db.kb.seq = seq;
    }
    return db.kb;
  }
  function kbListOut(db) {
    var kb = kbState(db);
    return { installed: true, model: kb.model, dimensions: kb.dimensions, modelReady: true, job: true, admin: FakeApex.admin === 'yes',
      collections: Object.keys(kb.collections).sort().map(function (id) {
        var c = kb.collections[id], docs = kb.documents.filter(function (d) { return d.collection === id; });
        var n = function (st) { return docs.filter(function (d) { return st.indexOf(d.status) >= 0; }).length; };
        return Object.assign({ id: id }, clone(c), { documents: docs.length, ready: n(['READY']), pending: n(['PENDING', 'PROCESSING']), failed: n(['FAILED']) });
      }) };
  }
  function kbAdmin() { if (FakeApex.admin !== 'yes') fail('forbidden', 'Only Admin tab users can change the knowledge base.'); }
  function kbRead(db, d) {
    if (!/\.(txt|md)$/i.test(d.filename)) { d.status = 'FAILED'; d.error = 'The fake back end reads only .txt and .md files (the database reads PDF, Word and more).'; return; }
    d.status = 'READY'; d.error = null; d.readyAt = new Date().toISOString(); d.chunks = Math.max(1, Math.ceil(d.text.split(/\s+/).length / 200));
    if (d.replaces) { db.kb.documents = db.kb.documents.filter(function (x) { return x.id !== d.replaces; }); d.replaces = null; }
  }
  function checkAdmin(kind) { if (['connectors', 'endpoints', 'providers'].indexOf(kind) >= 0 && FakeApex.admin !== 'yes') fail('forbidden', 'You are not allowed to change connections.'); }
  function metaInUse(db, kind, id) {
    var users = [];
    Object.keys(db.flows).forEach(function (f) {
      db.flows[f].versions.forEach(function (v) {
        if (v.status !== 'PUBLISHED') return;
        var key = { connectors: 'connector', endpoints: 'endpoint', providers: 'provider' }[kind];
        var hit = key ? JSON.stringify(v.definition).indexOf('"' + key + '":"' + id + '"') >= 0 : kind === 'lovs' ? JSON.stringify(v.definition).indexOf('"optionsFrom":"' + id + '"') >= 0
          : v.definition.nodes.some(function (n) { return (n[kind] || []).indexOf(id) >= 0; });
        if (hit) users.push(f + ' v' + v.version);
      });
    });
    if (users.length) fail('in_use', '"' + id + '" is used by published flow(s): ' + users.join(', ') + '.');
  }
  function checkQuery(q) { if (!/^\s*(select|with)\s/i.test(q || '')) fail('invalid', 'the query must be a SELECT.'); }
  function lovParams(q) {
    var out = [];
    q.replace(/:([A-Za-z]\w*)/g, function (_, n) { n = n.toLowerCase(); if (['app_user', 'fc_verified'].indexOf(n) < 0 && out.indexOf(n) < 0) out.push(n); });
    return out;
  }

  // ---- Activity: sample conversations for loan_application (deterministic), like FC_SESSIONS + FC_EVENTS
  function activity(db) {
    if (db.activity) return db.activity;
    var seed = 7;
    var rnd = function () { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
    var def = db.flows.loan_application && db.flows.loan_application.versions[0].definition;
    var prompt = function (id) { var n = def && def.nodes.find(function (x) { return x.id === id; }); return (n && (n.prompt || n.text)) || id; };
    var path = ['ask_email', 'ask_name', 'ask_amount', 'ask_purpose', 'ask_country', 'ask_branch', 'ask_income', 'ask_start', 'ask_contact', 'ask_phone', 'review'];
    var wait = { ask_email: 14, ask_name: 9, ask_amount: 22, ask_purpose: 8, ask_country: 6, ask_branch: 11, ask_income: 75, ask_start: 18, ask_contact: 5, ask_phone: 16, review: 30 };
    var answers = { ask_email: 'jane.doe@example.com', ask_name: 'Jane Doe', ask_amount: 250000, ask_purpose: 'CAR', ask_country: 'GB',
                    ask_branch: 'LDN1', ask_income: '[redacted]', ask_start: '2027-01-15', ask_contact: 'Y', ask_phone: '[redacted]', review: 'confirm' };
    var users = ['JSMITH', 'APATEL', 'MGARCIA', 'LCHEN', 'OKOWALSKI', 'NOBODY'];
    var now = Date.now(), sessions = [];
    for (var i = 0; i < 64; i++) {
      var start = now - Math.floor(rnd() * 14 * 86400000) - 3600000, r = rnd(), stopAt = null, status = 'completed';
      if (i < 2) { start = now - Math.floor(rnd() * 8 * 60000); status = 'in_progress'; stopAt = path[2 + i]; }   // active now
      else if (r < 0.06) status = 'failed';
      else if (r < 0.30) { status = 'in_progress'; var q = rnd(); stopAt = q < 0.45 ? 'ask_income' : q < 0.65 ? 'ask_amount' : q < 0.8 ? 'review' : 'ask_email'; }
      var t = start, ev = [{ dir: 'IN', at: t, data: { page: 'Loan application' } }], cur = null;
      var big = rnd() < 0.6;
      for (var p = 0; p < path.length; p++) {
        var n = path[p];
        if (n === 'ask_income' && !big) continue;
        if (n === 'ask_phone' && rnd() < 0.5) continue;
        t += 400;
        ev.push({ dir: 'OUT', node: n, at: t, data: { messages: [{ text: prompt(n) }] } });
        cur = n;
        if (n === stopAt) break;
        t += Math.round(wait[n] * 1000 * (0.4 + rnd() * 1.4));
        ev.push({ dir: 'IN', node: n, at: t, data: { value: answers[n] } });
      }
      if (status === 'completed') { t += 600; ev.push({ dir: 'OUT', node: 'done', at: t, data: { messages: [{ text: 'Thank you! Your application LN-0' + (1100 + i) + ' was received.' }] } }); cur = 'done'; }
      if (status === 'failed') { cur = 'submit_app'; t += 900; ev.push({ dir: 'OUT', node: 'submit_app', at: t, data: { error: 'ORA-20001: Credit check service is not available.' } }); }
      var iso = function (x) { return new Date(x).toISOString().replace(/\.\d{3}Z$/, 'Z'); };
      sessions.push({ id: 'S' + (100000 + i * 7919).toString(16).toUpperCase(), flowId: 'loan_application', v: 1, status: status,
                      user: users[Math.floor(rnd() * users.length)], c: iso(start), u: iso(t), node: cur,
                      events: ev.map(function (e) { return { dir: e.dir, node: e.node, at: iso(e.at), data: e.data }; }) });
    }
    // a few policy_chat conversations with chat figures (state.chatStats) and a cited answer
    var docs = ['Leave policy', 'Travel and expenses', 'Remote work'];
    for (var j = 0; j < 18; j++) {
      var st = now - Math.floor(rnd() * 10 * 86400000) - 3600000, turns = 1 + Math.floor(rnd() * 4), cited = Math.floor(rnd() * (turns + 1));
      var unk = turns - cited > 0 && rnd() < 0.5 ? 1 : 0, cs = { turns: turns, cited: cited, unknown: unk, uncited: turns - cited - unk,
        up: rnd() < 0.5 ? 1 : 0, down: rnd() < 0.15 ? 1 : 0, exits: {}, uploads: rnd() < 0.25 ? 1 : 0, uploadsFailed: rnd() < 0.08 ? 1 : 0, docs: {} };
      cs.exits[rnd() < 0.2 ? 'talk_to_hr' : '(done)'] = 1;
      for (var c2 = 0; c2 < cited; c2++) { var dn = docs[Math.floor(rnd() * docs.length)]; cs.docs[dn] = (cs.docs[dn] || 0) + 1; }
      var t2 = st + 60000 * (1 + turns), iso2 = function (x) { return new Date(x).toISOString().replace(/\.\d{3}Z$/, 'Z'); };
      sessions.push({ id: 'C' + (200000 + j * 6007).toString(16).toUpperCase(), flowId: 'policy_chat', v: 1, status: 'completed',
        user: users[Math.floor(rnd() * users.length)], c: iso2(st), u: iso2(t2), node: 'thanks',
        usage: { chat: { calls: turns + cited, ms: 1800 * (turns + cited), tools: cited, in: 2200 * turns, out: 140 * turns } }, chat: { chat: cs },
        events: [
          { dir: 'IN', at: iso2(st), data: { page: 'Policies' } },
          { dir: 'OUT', node: 'chat', at: iso2(st + 400), data: { messages: [{ text: 'Hi! Ask me about our HR policies.' }] } },
          { dir: 'IN', node: 'chat', at: iso2(st + 20000), data: { value: 'How many days of leave can I carry over?' } },
          { dir: 'OUT', node: 'chat', at: iso2(st + 23000), data: { messages: [{ text: 'You can carry over up to 5 unused days until 31 March [1].',
            citations: [{ n: 1, title: 'Leave policy', heading: 'Carrying over leave', collection: 'sample_policies', excerpt: 'Up to 5 unused days can be carried over…' }],
            feedback: { node: 'chat', turn: 1 } }] } },
          { dir: 'IN', node: 'chat', at: iso2(st + 40000), data: { command: 'feedback', node: 'chat', turn: 1, rating: 'up' } },
          { dir: 'IN', node: 'chat', at: iso2(t2 - 1000), data: { command: 'done' } },
          { dir: 'OUT', node: 'thanks', at: iso2(t2), data: { messages: [{ text: 'Thanks for asking.' }], status: 'completed' } }
        ] });
    }
    sessions.sort(function (a, b) { return a.c < b.c ? 1 : -1; });
    db.activity = { sessions: sessions };
    return db.activity;
  }
  function since(p) { return Date.now() - Math.min(Math.max(Number(p.days) || 30, 1), 366) * 86400000; }
  function outcomeOf(s) {
    return s.status !== 'in_progress' ? s.status : Date.now() - Date.parse(s.u) > 30 * 60000 ? 'abandoned' : 'active';
  }
  function purgeCut(days) {
    var d = Number(days);
    if (!(d >= 1) || d !== Math.floor(d)) fail('invalid', 'the number of days must be a whole number of at least 1.');
    return Date.now() - d * 86400000;
  }
  function checkHistory() { if (FakeApex.admin !== 'yes') fail('forbidden', 'Only Admin tab users can see conversations: they hold personal data.'); }

  var handlers = {
    listFlows: function (db) {
      return Object.keys(db.flows).sort().map(function (id) {
        var f = db.flows[id];
        return { flowId: id, name: f.name, versions: f.versions.slice().sort(function (a, b) { return b.version - a.version; }).slice(0, 25)
          .map(function (v) { return { version: v.version, status: v.status, createdBy: v.createdBy, createdAt: v.createdAt }; }) };
      });
    },
    loadFlow: function (db, p) {
      var f = db.flows[p.flowId];
      if (!f) fail('error', 'Flow "' + p.flowId + '" was not found.');
      var version = p.version || Math.max.apply(null, f.versions.map(function (v) { return v.version; }));
      var v = f.versions.find(function (x) { return x.version === Number(version); });
      if (!v) fail('error', 'Flow "' + p.flowId + '" version ' + version + ' was not found.');
      return { definition: clone(v.definition), version: v.version, status: v.status };
    },
    saveDraft: function (db, p) { return saveVersion(db, p, false); },
    publish: function (db, p) { return saveVersion(db, p, true); },
    listSources: function (db) { return clone(db.sources); },
    saveSource: function (db, p) {
      if (!/^[a-z][a-z0-9_]{0,99}$/.test(p.id || '')) fail('invalid', 'data source id must be lowercase letters, digits and _.');
      var d = p.def || {}, warnings = [];
      if (db.sources[p.id] && db.sources[p.id].sourceType === 'PLSQL') fail('invalid', '"' + p.id + '" is a PL/SQL data source; change it in the database.');
      if (!d.objectName || !d.keyColumn) fail('invalid', 'table and key column are required.');
      var name = String(d.objectName).toUpperCase().split('.').pop(), t = db.tables[name];
      var hasCol = function (c) { return t.columns.some(function (x) { return x[0] === String(c).toUpperCase(); }); };
      if (!t) warnings.push('Table or view ' + name + ' was not found or is not visible.');
      else {
        if (!hasCol(d.keyColumn)) warnings.push('Key column ' + String(d.keyColumn).toUpperCase() + ' does not exist.');
        if (d.versionColumn && !hasCol(d.versionColumn)) warnings.push('Version column ' + String(d.versionColumn).toUpperCase() + ' does not exist.');
        (d.fields || []).forEach(function (f) {
          var col = String(f.column || f.field).toUpperCase();
          if (!hasCol(col)) warnings.push('Column ' + col + ' (field ' + f.field + ') does not exist.');
        });
      }
      db.sources[p.id] = { sourceType: 'TABLE', objectName: d.objectName, keyColumn: String(d.keyColumn).toUpperCase(),
        versionColumn: d.versionColumn ? String(d.versionColumn).toUpperCase() : null, rowFilter: d.rowFilter || null, enabled: true,
        fields: (d.fields || []).map(function (f) {
          var o = { field: f.field, column: String(f.column || f.field).toUpperCase(), type: f.type || 'VARCHAR2',
                    searchable: !!f.searchable, ops: f.ops || 'eq', updatable: !!f.updatable };
          if (f.mask) o.mask = f.mask;
          return o;
        }).sort(function (a, b) { return a.field < b.field ? -1 : 1; }) };
      return { id: p.id, warnings: warnings };
    },
    deleteSource: function (db, p) {
      var users = [];
      Object.keys(db.flows).forEach(function (id) {
        db.flows[id].versions.forEach(function (v) {
          if (v.status === 'PUBLISHED' && (v.definition.nodes || []).some(function (n) { return n.source === p.id; })) users.push(id + ' v' + v.version);
        });
      });
      if (users.length) fail('in_use', '"' + p.id + '" is used by published flow(s): ' + users.join(', ') + '.');
      delete db.sources[p.id];
      return null;
    },
    listTables: function (db, p) {
      var q = String(p.q || '').toUpperCase();
      return Object.keys(db.tables).filter(function (n) { return !q || n.indexOf(q) >= 0; }).sort()
        .map(function (n) { return { name: n, type: db.tables[n].type }; });
    },
    describeTable: function (db, p) {
      var t = db.tables[String(p.name || '').toUpperCase()];
      if (!t) fail('error', 'Table or view ' + p.name + ' was not found.');
      return { name: String(p.name).toUpperCase(), pk: t.pk.slice(),
               columns: t.columns.map(function (c) { return { column: c[0], dataType: c[1], nullable: c[2], length: 100 }; }) };
    },
    sampleRows: function (db, p) { return clone(db.rows[p.id] || []).slice(0, p.limit || 20); },
    listConnectors: function (db) { return clone(db.connectors); },
    listAi: function (db) {
      var on = function (x) { return x.enabled !== false; }, ai = clone(db.ai);
      ai.tools = ai.tools.filter(on); ai.skills = ai.skills.filter(on);
      ai.providers.forEach(designUse);
      return ai;
    },
    // Definitions: the fake keeps one row per definition, in the shape listLovs / listAi return (plus the editor's keys).
    listMeta: function (db) {
      var on = function (x) { return Object.assign({}, clone(x), { enabled: x.enabled !== false }); };
      var adm = FakeApex.admin === 'yes' ? { connectors: db.connectors.map(function (c) { return Object.assign(on(c), { target: c.target || 'fc_demo_connectors.' + c.id }); }),
        endpoints: restList(db).map(function (e) { return Object.assign(on(e), { credential: e.credential === true ? 'DEMO_KEY' : e.credential, headers: names(e.headers) }); }),
        providers: db.ai.providers.map(function (p) { return Object.assign(on(p), { baseUrl: p.baseUrl || 'https://llm.example.com/v1', headers: names(p.headers) }); }) } : {};
      return Object.assign(adm, { lovs: db.lovs.map(on), skills: db.ai.skills.map(on),
               tools: db.ai.tools.map(function (t) { return Object.assign(on(t), { type: t.type.toUpperCase() }); }) });
    },
    kbList: function (db) { return kbListOut(db); },
    kbDocuments: function (db, p) {
      kbAdmin();
      return kbState(db).documents.filter(function (d) { return d.collection === p.collection; })
        .map(function (d) { var o = clone(d); delete o.text; delete o.collection; return o; });
    },
    kbSaveCollection: function (db, p) {
      kbAdmin();
      var kb = kbState(db), id = String(p.id || '').toLowerCase(), d = p.def || {};
      if (!/^[a-z][a-z0-9_]{0,99}$/.test(id)) fail('invalid', 'the id must start with a letter and use a-z, 0-9 and _.');
      if (!String(d.title || '').trim()) fail('invalid', 'the title is required.');
      if (p.isNew && kb.collections[id]) fail('exists', 'a collection "' + id + '" already exists.');
      kb.collections[id] = { title: d.title, description: d.description || null, roles: d.roles || null, chunkWords: Number(d.chunkWords) || 200,
        chunkOverlap: d.chunkOverlap == null ? 20 : Number(d.chunkOverlap), searchMode: d.searchMode === 'hybrid' ? 'hybrid' : 'vector', enabled: d.enabled !== false };
      return kbListOut(db);
    },
    kbDeleteCollection: function (db, p) {
      kbAdmin();
      var kb = kbState(db);
      delete kb.collections[p.id];
      kb.documents = kb.documents.filter(function (d) { return d.collection !== p.id; });
      return kbListOut(db);
    },
    kbUpload: function (db, p) {
      kbAdmin();
      var kb = kbState(db);
      if (!kb.collections[p.collection]) fail('invalid', 'there is no collection "' + p.collection + '".');
      var text = '';
      try { text = decodeURIComponent(escape(atob(p.data || ''))); } catch (e) { text = ''; }
      var old = p.replaces ? kb.documents.find(function (d) { return d.id === p.replaces; }) : null;
      var d = { id: ++kb.seq, collection: p.collection, title: p.title || p.filename, filename: p.filename, mimeType: p.mimeType || null, size: text.length, text: text,
        version: old ? old.version + 1 : 1, replaces: old ? old.id : null, status: 'PENDING', error: null, chunks: null, uploadedBy: 'DEMO', uploadedAt: new Date().toISOString() };
      kb.documents.push(d);
      // the FC_KB_INGEST job, a few seconds later
      setTimeout(function () { if (d.status === 'PENDING' && kb.documents.indexOf(d) >= 0) { kbRead(db, d); store(db); } }, 3000);
      return { id: d.id };
    },
    kbDeleteDocument: function (db, p) { kbAdmin(); var kb = kbState(db); kb.documents = kb.documents.filter(function (d) { return d.id !== p.id; }); return {}; },
    kbProcess: function (db, p) {
      kbAdmin();
      kbState(db).documents.forEach(function (d) { if ((p.id ? d.id === p.id : true) && d.status !== 'READY') kbRead(db, d); });
      return handlers.kbDocuments(db, { collection: p.collection });
    },
    kbTry: function (db, p) {
      var kb = kbState(db), def = { collections: {} };
      Object.keys(kb.collections).forEach(function (id) {
        var c = kb.collections[id];
        def.collections[id] = { title: c.title, enabled: c.enabled, roles: c.roles ? c.roles.split(',') : null,
          documents: kb.documents.filter(function (d) { return d.collection === id && d.status === 'READY'; }).map(function (d) { return { id: String(d.id), title: d.title, text: d.text }; }) };
      });
      var hits = FlowChatEngine.createMemoryKnowledge(def).search({ query: p.query, collections: p.collections || [], topK: p.topK || 6, minScore: p.minScore || 0, user: 'DEMO' });
      return { model: kb.model, hits: hits };
    },
    // FC_DESIGNER.ai_design: one model call for the Assistant tab. The fake model follows FakeApex.designScript
    // (a list of replies: {tool, args} or {say}), one per call, counted from the assistant turns already in messages.
    aiDesign: function (db, p) {
      var prov = db.ai.providers.filter(function (x) { return x.id === p.provider; })[0];
      if (prov) designUse(prov);
      if (!prov || prov.enabled === false || !prov.designUse) fail('forbidden', 'The AI model "' + p.provider + '" may not be used by the designer. An admin can allow it in Admin > AI models.');
      if (!Array.isArray(p.messages)) fail('invalid', 'INVALID: the messages are missing.');
      FakeApex.lastDesign = clone(p);
      // count this round's replies only: earlier rounds (FlowChatAssist.historyFrom) end with the assistant's 'Understood.'
      var from = 0;
      p.messages.forEach(function (m, i) { if (m.role === 'assistant' && /^Understood\. What should I change\?/.test(m.content || '')) from = i + 1; });
      var turn = p.messages.slice(from).filter(function (m) { return m.role === 'assistant'; }).length;
      var step = (FakeApex.designScript || DESIGN_DEMO)[turn] || { say: 'Done.' };
      var usage = { prompt_tokens: 900 + 150 * turn, completion_tokens: 60 };
      if (step.say) return { content: step.say, usage: usage, toolMode: prov.toolMode };
      if (prov.toolMode === 'json') return { content: JSON.stringify({ tool: step.tool, args: step.args || {} }), usage: usage, toolMode: 'json' };
      return { content: null, tool_calls: [{ id: 'call_' + turn, type: 'function', function: { name: step.tool, arguments: JSON.stringify(step.args || {}) } }], usage: usage, toolMode: 'native' };
    },
    adminInfo: function () { return { access: FakeApex.admin, credentials: FakeApex.admin === 'yes' ? ['DEMO_KEY', 'LLM_KEY'] : [] }; },
    testAdmin: function (db, p) {
      checkAdmin(p.kind);
      FakeApex.lastTest = clone(p);
      if (/unreachable/.test(p.def.baseUrl || '')) return { ok: false, ms: 40, error: 'ORA-29273: HTTP request failed\nORA-24247: network access denied by access control list (ACL)' };
      return p.kind === 'connectors' ? { ok: true, ms: 12, text: '{"ok":true}' } : p.kind === 'endpoints' ? { ok: true, status: 200, ms: 85, text: '{"status":"up"}' }
        : { ok: true, status: 200, ms: 640, text: 'OK', toolCall: p.def.toolMode === 'native' ? /oss/.test(p.def.model) : undefined };
    },
    saveMeta: function (db, p) {
      checkAdmin(p.kind);
      var list = metaList(db, p.kind), old = list.find(function (x) { return x.id === p.id; }), d = clone(p.def);
      if (p.isNew && old) fail('exists', '"' + p.id + '" already exists.');
      if (p.isNew && !/^[a-z][a-z0-9_]{0,63}$/.test(p.id || '')) fail('invalid', 'the id must start with a letter and use only lowercase letters, digits and _ (64 at most).');
      if (!p.isNew && !old) fail('error', '"' + p.id + '" no longer exists.');
      if (old && !d.enabled) metaInUse(db, p.kind, p.id);
      if (p.kind === 'lovs' && (!old || old.type === 'SQL')) { checkQuery(d.query); d.type = 'SQL'; d.params = lovParams(d.query); }
      if (p.kind === 'tools') { if (!d.description) fail('invalid', 'the description is required: the model reads it to decide when to use the tool.'); d.type = d.type.toLowerCase(); }
      if (p.kind === 'skills' && !(d.name && d.description && d.content)) fail('invalid', 'name, description and instructions are required.');
      if (d.headers) { var oh = (old && old.headers) || {}; Object.keys(d.headers).forEach(function (k) { if (d.headers[k] === null) d.headers[k] = oh[k]; }); }
      if (old) Object.assign(old, d); else list.push(Object.assign({ id: p.id }, d));
      return null;
    },
    deleteMeta: function (db, p) {
      checkAdmin(p.kind);
      var list = metaList(db, p.kind);
      metaInUse(db, p.kind, p.id);
      list.splice(list.findIndex(function (x) { return x.id === p.id; }), 1);
      return null;
    },
    previewLov: function (db, p) { checkQuery(p.query); return [{ value: 'A', label: 'First' }, { value: 'B', label: 'Second ' + JSON.stringify(p.params || {}) }]; },
    saveToolCard: function (db, p) {
      var t = db.ai.tools.find(function (x) { return x.id === p.id; });
      if (!t) fail('error', 'Tool "' + p.id + '" is not in FC_AI_TOOLS.');
      if (p.card && t.write) fail('invalid', '"' + p.id + '" changes data, so it cannot show a card.');
      if (p.card) t.card = clone(p.card); else delete t.card;
      return null;
    },
    // All or nothing, like FC_DESIGNER.import_package: on any failure the database is put back.
    importPackage: function (db, p) {
      var snap = clone(db), done = [], warnings = [];
      var what = { flows: 'Flow', sources: 'Data source', lovs: 'Lookup list', tools: 'Agent tool', skills: 'Agent skill',
                   connectors: 'Connector', endpoints: 'REST API', providers: 'AI model', collections: 'Document collection' };
      FakeApex.lastImport = clone(p);
      try {
        (p.items || []).forEach(function (it) {
          try {
            var o = { kind: it.kind, id: it.id };
            if (it.kind === 'flows') {
              if (it.def.flowId !== it.id) fail('invalid', 'the flow id does not match.');
              o.version = saveVersion(db, { definition: it.def, force: true }, false).version;
            } else if (it.kind === 'collections') {
              handlers.kbSaveCollection(db, { id: it.id, def: it.def, isNew: false });
            } else if (it.kind === 'sources') {
              handlers.saveSource(db, { id: it.id, def: it.def }).warnings.forEach(function (w) { warnings.push('Data source "' + it.id + '": ' + w); });
            } else {
              var exists = metaList(db, it.kind).some(function (x) { return x.id === it.id; });
              handlers.saveMeta(db, { kind: it.kind, id: it.id, def: it.def, isNew: !exists });
              if (it.kind === 'tools') handlers.saveToolCard(db, { id: it.id, card: it.def.card || null });
            }
            done.push(o);
          } catch (e) {
            var err = new Error(what[it.kind] + ' "' + it.id + '": ' + e.message); err.code = e.code === 'forbidden' ? 'forbidden' : e.code === 'in_use' ? 'in_use' : 'invalid';
            throw err;
          }
        });
      } catch (e) {
        Object.keys(db).forEach(function (k) { delete db[k]; });
        Object.assign(db, snap);
        throw e;
      }
      return { imported: done, warnings: warnings };
    },
    flowStats: function (db, p) {
      if (!p.flowId) fail('invalid', 'flowId missing.');
      var from = since(p), rows = activity(db).sessions.filter(function (s) { return s.flowId === p.flowId && Date.parse(s.c) >= from; });
      var per = {};
      rows.forEach(function (s) {
        var prev = null;
        s.events.forEach(function (e) {
          if (e.node) {
            var n = per[e.node] = per[e.node] || { node: e.node, ids: {}, answers: 0, secs: [] };
            n.ids[s.id] = true;
            if (e.dir === 'IN') { n.answers++; if (prev) n.secs.push((Date.parse(e.at) - Date.parse(prev.at)) / 1000); }
          }
          prev = e;
        });
      });
      return { now: new Date().toISOString(), from: new Date(from).toISOString(),
        sessions: rows.map(function (s) { var o = { id: s.id, v: s.v, status: s.status, c: s.c, u: s.u, node: s.node }; if (s.usage) o.usage = clone(s.usage); if (s.chat) o.chat = clone(s.chat); return o; }),
        nodes: Object.keys(per).map(function (k) {
          var n = per[k], sorted = n.secs.slice().sort(function (a, b) { return a - b; }), m = Math.floor(sorted.length / 2);
          var o = { node: k, sessions: Object.keys(n.ids).length, answers: n.answers };
          if (sorted.length) o.medSecs = Math.round(sorted.length % 2 ? sorted[m] : (sorted[m - 1] + sorted[m]) / 2);
          return o;
        }) };
    },
    listConversations: function (db, p) {
      checkHistory();
      var from = since(p), u = String(p.user || '').trim().toUpperCase();
      return activity(db).sessions.filter(function (s) {
        return (!p.flowId || s.flowId === p.flowId) && Date.parse(s.c) >= from && (!u || String(s.user).toUpperCase().indexOf(u) >= 0) &&
               (!p.outcome || outcomeOf(s) === p.outcome);
      }).slice(0, 200).map(function (s) {
        return { id: s.id, flowId: s.flowId, version: s.v, user: s.user, outcome: outcomeOf(s), started: s.c, updated: s.u, node: s.node,
                 turns: s.events.filter(function (e) { return e.dir === 'IN'; }).length };
      });
    },
    loadConversation: function (db, p) {
      checkHistory();
      var s = activity(db).sessions.find(function (x) { return x.id === p.sessionId; });
      if (!s) fail('error', 'Conversation "' + p.sessionId + '" was not found (it may have been purged).');
      return { session: { id: s.id, flowId: s.flowId, version: s.v, user: s.user, outcome: outcomeOf(s), started: s.c, updated: s.u },
               events: clone(s.events) };
    },
    purgeCheck: function (db, p) {
      if (FakeApex.admin !== 'yes') fail('forbidden', 'Only Admin tab users can delete conversations.');
      var cut = purgeCut(p.days), old = activity(db).sessions.filter(function (s) { return Date.parse(s.u) < cut && (!p.flowId || s.flowId === p.flowId); });
      return { conversations: old.length, events: old.reduce(function (n, s) { return n + s.events.length; }, 0), files: 0, cutoff: new Date(cut).toISOString() };
    },
    purgeConversations: function (db, p) {
      if (FakeApex.admin !== 'yes') fail('forbidden', 'Only Admin tab users can delete conversations.');
      var cut = purgeCut(p.days), a = activity(db), before = a.sessions.length;
      a.sessions = a.sessions.filter(function (s) { return !(Date.parse(s.u) < cut && (!p.flowId || s.flowId === p.flowId)); });
      return { deleted: before - a.sessions.length };
    },
    listRest: function (db) { return clone(db.rest || [{ id: 'fx_rates', baseUrl: 'https://api.example.com/v1', methods: 'GET', credential: true, description: 'Exchange rates (demo)' }]); },
    listLovs: function (db) { return clone((db.lovs || []).filter(function (l) { return l.enabled !== false; })); },
    lovOptions: function (db, p) {
      var l = (db.lovs || []).find(function (x) { return x.id === p.id; });
      if (!l) fail('error', 'Unknown or disabled lookup list "' + p.id + '".');
      if (l.rows) return clone(l.rows);   // test-only: fixed options for a list added by FakeApex.addLov
      var fn = window.FlowChatDemoLovs && window.FlowChatDemoLovs[p.id];
      return fn ? fn({ lov: p.id, params: p.params || {} }) : [];
    }
  };

  function saveVersion(db, p, publish) {
    var def = p.definition;
    if (!def || typeof def !== 'object') fail('invalid', 'definition missing.');
    if (!/^[a-z0-9_]{1,100}$/.test(def.flowId || '')) fail('invalid', 'flowId must be lowercase letters, digits and _.');
    if (publish) { var errs = validationErrors(def); if (errs) fail('invalid', errs); }
    var f = db.flows[def.flowId];
    var latest = f ? Math.max.apply(null, f.versions.map(function (v) { return v.version; })) : null;
    var lv = f ? f.versions.find(function (v) { return v.version === latest; }) : null;
    if (f && !p.force) {
      if (p.baseVersion == null) fail('exists', 'A flow with id "' + def.flowId + '" already exists (latest version ' + latest + ').');
      if (Number(p.baseVersion) !== latest) fail('conflict', 'Someone else saved "' + def.flowId + '" meanwhile (now version ' + latest + ').');
    }
    if (!f) f = db.flows[def.flowId] = { name: def.name, versions: [] };
    if (def.name) f.name = def.name;
    var status = publish ? 'PUBLISHED' : 'DRAFT', version;
    def = clone(def);
    if (lv && lv.status === 'DRAFT') {
      version = latest; def.version = version;
      Object.assign(lv, { definition: def, status: status, createdBy: 'YOU', createdAt: now() });
    } else {
      version = (latest || 0) + 1; def.version = version;
      f.versions.push({ version: version, status: status, definition: def, createdBy: 'YOU', createdAt: now() });
    }
    if (publish) f.versions.forEach(function (v) { if (v.status === 'PUBLISHED' && v.version !== version) v.status = 'RETIRED'; });
    return { flowId: def.flowId, version: version, status: status };
  }

  // Rows saved before DESIGN_USE existed: the internal demo model may be used by the designer.
  function designUse(p) { if (p.designUse === undefined) p.designUse = p.id === 'corp_gpt_oss'; return p; }
  var DESIGN_DEMO = [
    { tool: 'add_step', args: { step: { id: 'welcome', type: 'message', text: 'Hi {{app_user}}! Let\'s register your visitor.', next: 'ask_visitor' } } },
    { tool: 'add_step', args: { step: { id: 'ask_visitor', type: 'ask', slot: 'visitor_name', label: 'Visitor', prompt: 'What is the visitor\'s name?', input: { kind: 'text', maxLength: 100 }, next: 'ask_date' } } },
    { tool: 'add_step', args: { step: { id: 'ask_date', type: 'ask', slot: 'visit_date', label: 'Visit date', prompt: 'On which day do they come?', input: { kind: 'date', minDate: 'today' }, next: 'ask_parking' } } },
    { tool: 'add_step', args: { step: { id: 'ask_parking', type: 'ask', slot: 'parking', label: 'Parking', prompt: 'Do they need a parking space?', input: { kind: 'yesno' }, next: 'review' } } },
    { tool: 'add_step', args: { step: { id: 'review', type: 'summary', text: 'Please check the visit:', next: 'save' } } },
    { tool: 'add_step', args: { step: { id: 'save', type: 'submit', connector: 'register_visitor', onSuccess: 'done', onError: 'review' } } },
    { tool: 'set_flow', args: { flowId: 'visitor_registration', name: 'Visitor registration', start: 'welcome' } },
    { tool: 'finish', args: { summary: 'Asks for the visitor, the day and parking, shows a summary and submits.' } },
    { tool: 'add_step', args: { step: { id: 'done', type: 'end', text: 'Registered. Reception will expect them.' } } },
    { tool: 'finish', args: { summary: 'Asks for the visitor, the day and whether they need parking, shows a summary and submits it with register_visitor.',
      needsSetup: [{ kind: 'connectors', id: 'register_visitor', description: 'Inserts the visit and returns its reference' }] } }
  ];

  function deferred() {
    var d = { _done: [], _fail: [] };
    d.done = function (fn) { d._done.push(fn); return d; };
    d.fail = function (fn) { d._fail.push(fn); return d; };
    return d;
  }

  window.apex = window.apex || {};
  window.apex.server = {
    process: function (name, data) {
      var d = deferred();
      ready().then(function (db) {
        setTimeout(function () {
          var out;
          try {
            if (name !== 'FC_DESIGNER') fail('error', 'Unknown process ' + name);
            var h = handlers[data.x01];
            if (!h) fail('error', 'Unknown designer action "' + data.x01 + '".');
            var res = h(db, data.p_clob_01 ? JSON.parse(data.p_clob_01) : {});
            store(db);
            out = { ok: true, data: res === undefined ? null : res };
          } catch (e) {
            out = { error: e.message, code: e.code || 'error' };
          }
          FakeApex.log.push({ action: data.x01, ok: !!out.ok, code: out.code });
          d._done.forEach(function (fn) { fn(JSON.stringify(out)); });
        }, LATENCY);
      });
      return d;
    },
    // The region plugin's AJAX callback (apex/region_type_plugin_com_flowchat_designer.sql): it hands
    // every call to fc_designer.ajax, like the page process.
    plugin: function (ajaxId, data) {
      FakeApex.pluginCalls = (FakeApex.pluginCalls || 0) + 1;
      if (ajaxId !== FakeApex.pluginAjaxId) {
        var d = deferred();
        setTimeout(function () { d._done.forEach(function (fn) { fn(JSON.stringify({ error: 'Unknown AJAX identifier.' })); }); }, LATENCY);
        return d;
      }
      return window.apex.server.process('FC_DESIGNER', data);
    }
  };

  window.FakeApex = {
    log: [],
    admin: localStorage.getItem('fake-apex-admin') || 'yes',   // yes | no | setup | error (the Admin tab's access)
    pluginAjaxId: 'PLUGIN_AJAX_ID_FOR_TESTS',
    get db() { return load(); },
    reset: function () { localStorage.removeItem(KEY); seedPromise = null; return ready(); },
    // Like an INSERT into FC_LOVS from SQL Workshop while the designer is open.
    addLov: function (lov) {
      return ready().then(function (db) {
        db.lovs = (db.lovs || []).filter(function (l) { return l.id !== lov.id; }).concat([lov]);
        store(db);
      });
    },
    removeLov: function (id) {
      return ready().then(function (db) { db.lovs = (db.lovs || []).filter(function (l) { return l.id !== id; }); store(db); });
    },
    otherDesignerSaves: function (flowId) {
      return ready().then(function () {
        var db = load(), f = db.flows[flowId];
        var latest = f.versions.reduce(function (a, v) { return v.version > a.version ? v : a; });
        var def = clone(latest.definition);
        def.version = latest.version + 1;
        f.versions.push({ version: def.version, status: 'DRAFT', definition: def, createdBy: 'COLLEAGUE', createdAt: now() });
        store(db);
        seedPromise = Promise.resolve(db);
        return def.version;
      });
    }
  };
})();
