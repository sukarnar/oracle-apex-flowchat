// Owner: Sukarna Chinchod
/*!
 * FlowChat design assistant: an AI model drafts a new flow, or changes the current one, at design time.
 *
 * The model never writes the whole file at once. It works in steps, calling tools that edit a DRAFT copy of the
 * flow (add_step, update_step, connect, ...), looks things up in the catalog (only what is registered), runs the
 * designer's Checklist on its draft and must fix every error before it may finish. The designer then shows the
 * draft with what was added, changed and removed, and the person keeps or discards it. Nothing is published.
 *
 * The model call itself is injected (callModel): in APEX it goes through FC_DESIGNER (action aiDesign), so API
 * keys stay in the database. Without a model, buildPromptPack / parsePasted let people use any chat assistant.
 *
 * Pure functions, no DOM: the designer uses them (window.FlowChatAssist), tests/assist.test.js tests them.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FlowChatAssist = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var clone = function (o) { return o === undefined ? undefined : JSON.parse(JSON.stringify(o)); };
  var isObj = function (o) { return !!o && typeof o === 'object' && !Array.isArray(o); };
  var ID_RE = /^[a-z][a-z0-9_]{0,63}$/;

  // ------------------------------------------------------------------------------------------- step types
  // What the model needs to know about each step type: what it does, its ports (where the conversation goes
  // next) and one small, valid example. get_step_type adds the property list from flow.schema.json when known.
  var STEP_TYPES = {
    message: { desc: 'Say something, then go on.', ports: ['next'],
      example: { id: 'welcome', type: 'message', text: "Hi {{app_user}}! Let's put your request together.", next: 'ask_name' } },
    ask: { desc: 'Ask one question and store the answer in a field (slot). input.kind: text, email, number, date, choice, yesno, file.', ports: ['next'],
      example: { id: 'ask_amount', type: 'ask', slot: 'amount', label: 'Amount', prompt: 'How much was it, in EUR?',
        input: { kind: 'number', prefix: '€', min: 0.01, max: 5000 }, next: 'ask_category' },
      more: [
        { id: 'ask_category', type: 'ask', slot: 'category', label: 'Category', prompt: 'What kind of expense is it?',
          input: { kind: 'choice', options: [{ value: 'MEALS', label: 'Meals' }, { value: 'TRAVEL', label: 'Travel' }] }, next: 'ask_date' },
        { id: 'ask_date', type: 'ask', slot: 'expense_date', label: 'Date', prompt: 'On which day?', input: { kind: 'date', maxDate: 'today' }, next: 'ask_phone' },
        { id: 'ask_phone', type: 'ask', slot: 'phone', label: 'Phone', prompt: 'Which phone number can we call?', input: { kind: 'text', required: false },
          validators: [{ type: 'regex', pattern: '^\\+?[0-9 ()-]{7,20}$', message: "That doesn't look like a phone number." }], next: 'ask_country' },
        { id: 'ask_country', type: 'ask', slot: 'country', label: 'Country', prompt: 'Which country?', input: { kind: 'choice', optionsFrom: 'countries' }, next: 'review' }
      ] },
    condition: { desc: 'Branch on answers: the first branch whose "when" is true is taken, otherwise "else". Ops: = != > >= < <= in empty notEmpty; combine with all / any / not.',
      ports: ['branch:<n>', 'else'],
      example: { id: 'check_amount', type: 'condition', branches: [{ when: { slot: 'amount', op: '>', value: 500 }, next: 'ask_reason' }], else: 'review' } },
    menu: { desc: 'Offer fixed options as buttons; each option leads to its own step. slot (optional) remembers the choice.', ports: ['option:<value>'],
      example: { id: 'choose', type: 'menu', slot: 'action', prompt: 'What would you like to do?',
        options: [{ value: 'NEW', label: 'Report a new problem', next: 'ask_title' }, { value: 'LIST', label: 'Show my tickets', next: 'show_list' }] } },
    set: { desc: 'Initialise or copy values into fields (value, from another field, or a template with {{placeholders}}).', ports: ['next'],
      example: { id: 'init', type: 'set', assign: [{ slot: 'currency', value: 'EUR', onlyIfEmpty: true }], next: 'ask_amount' } },
    lookup: { desc: 'Call a connector to fetch data and prefill fields.', ports: ['next', 'onNotFound'],
      example: { id: 'load_customer', type: 'lookup', connector: 'customer_lookup', next: 'ask_amount', onNotFound: 'not_found' } },
    summary: { desc: 'Show every answer with Edit buttons; the person confirms.', ports: ['next'],
      example: { id: 'review', type: 'summary', text: "Here's your request. Please check it:", confirmLabel: 'Submit', next: 'save' } },
    submit: { desc: 'Check every answer again and save them with a connector. Its message (and a reference) comes from the connector.', ports: ['onSuccess', 'onError'],
      example: { id: 'save', type: 'submit', connector: 'save_request', onSuccess: 'done', onError: 'review' } },
    end: { desc: 'Finish the conversation. Every path must reach an End.', ports: [],
      example: { id: 'done', type: 'end', text: 'Thanks! Your request is submitted.' } },
    repeat: { desc: 'Collect a list of items, each with its own questions (fields). The list is stored in slot; slot.count is the number of items.', ports: ['next'],
      example: { id: 'lines', type: 'repeat', slot: 'lines', label: 'Expenses', itemLabel: 'expense', min: 1, max: 10, itemTitle: '{{description}} ({{amount}})',
        fields: [{ field: 'description', label: 'Description', prompt: 'What was expense {{n}} for?', input: { kind: 'text', maxLength: 80 } },
                 { field: 'amount', label: 'Amount', prompt: 'How much was {{description}}?', input: { kind: 'number', min: 0.01 } }], next: 'review' } },
    verify: { desc: 'Send a one-time code to an email or phone answer and check it.', ports: ['verified', 'failed'],
      example: { id: 'verify_email', type: 'verify', slot: 'email', channel: 'email', connector: 'send_code', codeLength: 6, ttlMinutes: 10, verified: 'find_app', failed: 'locked' } },
    findRecord: { desc: 'Search a data source with answers as criteria; the person picks a match; it is loaded as "as".', ports: ['found', 'notFound', 'tooMany', 'cancelled'],
      example: { id: 'find_app', type: 'findRecord', source: 'loan_apps', as: 'app', criteria: [{ field: 'email', op: 'eq', slot: 'email' }],
        maxResults: 5, card: { title: '{{reference}} · {{purpose}}' }, found: 'change', notFound: 'try_again' } },
    changeFields: { desc: 'Let the person change updatable fields of a loaded record.', ports: ['done', 'noChanges'],
      example: { id: 'change', type: 'changeFields', record: 'app', prompt: 'What would you like to change?',
        fields: [{ field: 'phone', label: 'Phone', input: { kind: 'text' } }], done: 'review_changes' } },
    saveChanges: { desc: 'Save only the changed fields of a record, with conflict detection.', ports: ['saved', 'conflict', 'forbidden', 'error', 'noChanges'],
      example: { id: 'save_changes', type: 'saveChanges', record: 'app', saved: 'done', conflict: 'review_changes' } },
    bulkUpdate: { desc: 'Apply the same change to every record a search finds, after the person confirms.', ports: ['done', 'none', 'tooMany', 'cancelled', 'partial'],
      example: { id: 'close_all', type: 'bulkUpdate', source: 'tickets', criteria: [{ field: 'owner', op: 'eq', slot: 'app_user' }],
        set: { status: { value: 'CLOSED', label: 'Status' } }, maxRows: 50, card: { title: '{{ticket_no}}' }, done: 'done', none: 'nothing' } },
    email: { desc: 'Send an email built from the answers.', ports: ['next', 'onError'],
      example: { id: 'notify', type: 'email', to: '{{manager_email}}', subject: 'New request from {{app_user}}',
        body: 'Hello,\n\n{{app_user}} asked for {{days}} days from {{start_date}}.', next: 'done' } },
    teams: { desc: 'Post a card to a Microsoft Teams channel (registered channel id).', ports: ['next', 'onError'],
      example: { id: 'alert', type: 'teams', channel: 'it_alerts', title: 'P1 ticket {{ticket_no}}', text: 'Logged by {{app_user}}.', next: 'done' } },
    rest: { desc: 'Call a registered REST API and map parts of its JSON answer into fields ($.path).', ports: ['next', 'onNotFound', 'onError'],
      example: { id: 'get_rate', type: 'rest', endpoint: 'fx', method: 'GET', path: '/rates/{{currency}}', map: { rate: '$.rate' },
        message: 'The rate is {{rate}}.', next: 'ask_amount', onError: 'no_rate' } },
    workflow: { desc: 'Start an APEX workflow (approval) with parameters from the answers.', ports: ['next', 'onError'],
      example: { id: 'approval', type: 'workflow', workflow: 'EXPENSE_APPROVAL', parameters: { P_AMOUNT: '{{amount}}' }, resultSlot: 'workflow_id',
        message: 'Sent for approval.', next: 'done', onError: 'done' } },
    understand: { desc: 'One open question; an AI model fills the Ask steps listed in "fields" (their ids) from the answer, and only the rest are asked.', ports: ['next'],
      example: { id: 'describe', type: 'understand', provider: 'corp_llm', prompt: 'Tell me what you need in a sentence or two.',
        fields: ['ask_type', 'ask_days', 'ask_from'], next: 'ask_type' } },
    agent: { desc: 'An AI agent works toward a goal: asks its own questions, uses registered tools and skills, fills outputs or takes an exit.',
      ports: ['next', 'exit:<name>', 'onError'],
      example: { id: 'assistant', type: 'agent', provider: 'corp_llm', goal: 'Help {{app_user}} prepare a leave request. Check the balance first. Call finish when everything is valid.',
        tools: ['get_leave_balance'], skills: ['leave_policy'],
        outputs: [{ name: 'leave_type', label: 'Leave type', kind: 'choice', options: ['annual', 'sick'] }, { name: 'days', label: 'Days', kind: 'number', min: 0.5, max: 25 }],
        exits: [{ name: 'talk_to_hr', description: 'the user wants a person', next: 'hr' }], next: 'review', onError: 'fallback' } },
    chat: { desc: 'An open conversation with an AI model that answers from data sources and documents until Done or an exit. Exits can pass fields on to Ask steps (set skipIfFilled on them).',
      ports: ['next', 'exit:<name>', 'onError'],
      example: { id: 'chat', type: 'chat', provider: 'corp_llm', intro: 'Hi {{app_user}}! Ask me about your claims.', suggestions: ['How much have I claimed?'],
        data: [{ source: 'my_expenses', allow: ['search', 'get', 'summarise'] }], knowledge: { collections: ['sample_policies'] },
        exits: [{ name: 'new_claim', description: 'the user wants to claim a new expense', next: 'ask_category',
          fields: [{ name: 'category', kind: 'choice', options: ['MEALS', 'TRAVEL'] }, { name: 'amount', kind: 'number' }] }],
        next: 'thanks', onError: 'fallback' } }
  };
  var FIXED_PORTS = ['next', 'onNotFound', 'onSuccess', 'onError', 'else', 'found', 'notFound', 'tooMany', 'cancelled', 'done',
    'noChanges', 'saved', 'conflict', 'forbidden', 'error', 'verified', 'failed', 'none', 'partial'];

  // Every place a step points to another step: [portKey, targetId].
  function portsOf(n) {
    var out = [];
    FIXED_PORTS.forEach(function (k) { if (typeof n[k] === 'string' && n[k]) out.push([k, n[k]]); });
    (n.branches || []).forEach(function (b, i) { if (b && b.next) out.push(['branch:' + i, b.next]); });
    (n.options || []).forEach(function (o, i) { if (o && o.next) out.push(['option:' + i, o.next]); });
    (n.exits || []).forEach(function (e, i) { if (e && e.next) out.push(['exit:' + i, e.next]); });
    return out;
  }

  // ------------------------------------------------------------------------------------------- references
  // What a flow uses from the registries, so missing items can be listed under "Needs setup".
  var KIND_LABEL = { connectors: 'Connector', sources: 'Data source', lovs: 'Lookup list', tools: 'Agent tool', skills: 'Agent skill',
    providers: 'AI model', collections: 'Document collection', endpoints: 'REST API' };
  function references(flow) {
    var refs = [];
    var add = function (kind, id, node) { if (id && typeof id === 'string' && id.indexOf('{{') < 0) refs.push({ kind: kind, id: id, node: node.id }); };
    var inputs = function (n) {
      [n.input].concat((n.fields || []).map(function (f) { return f && f.input; })).forEach(function (i) { if (i && i.optionsFrom) add('lovs', i.optionsFrom, n); });
      [n].concat(n.fields || []).forEach(function (x) { (x && x.validators || []).forEach(function (v) { if (v && v.type === 'server') add('connectors', v.connector, n); }); });
    };
    (flow.nodes || []).forEach(function (n) {
      if (!n) return;
      if (['lookup', 'submit', 'verify', 'email', 'teams'].indexOf(n.type) >= 0) add('connectors', n.connector, n);
      if (n.type === 'findRecord' || n.type === 'bulkUpdate') add('sources', n.source, n);
      if (n.type === 'rest') add('endpoints', n.endpoint, n);
      if (n.provider) add('providers', n.provider, n);
      (n.tools || []).forEach(function (t) { add('tools', t, n); });
      (n.skills || []).forEach(function (s) { add('skills', s, n); });
      if (n.type === 'chat') {
        (n.data || []).forEach(function (d) { if (d) add('sources', d.source, n); });
        ((n.knowledge || {}).collections || []).forEach(function (c) { add('collections', c, n); });
      }
      inputs(n);
    });
    return refs;
  }
  function catalogIds(catalog, kind) {
    var c = catalog && catalog[kind];
    if (c === null || c === undefined) return null;   // unknown (e.g. the designer works on files)
    if (Array.isArray(c)) return c.map(function (x) { return x && x.id; });
    return Object.keys(c);
  }
  // [{kind, id, usedBy: [step ids], known: false | null (cannot tell), description}]
  function needsSetup(flow, catalog, suggested) {
    var out = [], key = {};
    references(flow).forEach(function (r) {
      var ids = catalogIds(catalog, r.kind);
      if (ids && ids.indexOf(r.id) >= 0) return;
      var k = r.kind + ':' + r.id;
      if (!key[k]) { key[k] = { kind: r.kind, label: KIND_LABEL[r.kind], id: r.id, usedBy: [], checked: !!ids }; out.push(key[k]); }
      if (key[k].usedBy.indexOf(r.node) < 0) key[k].usedBy.push(r.node);
    });
    (suggested || []).forEach(function (s) {
      if (!s || !s.id) return;
      var hit = out.filter(function (o) { return o.id === s.id && (!s.kind || o.kind === s.kind); })[0];
      if (hit) { if (s.description) hit.description = String(s.description).slice(0, 500); }
    });
    return out;
  }

  // ------------------------------------------------------------------------------------------- diff and layout
  var strip = function (n) { var c = clone(n); delete c.ui; return c; };
  function diffFlows(before, after) {
    var b = {}, a = {}, out = { added: [], changed: [], removed: [], settings: [] };
    ((before && before.nodes) || []).forEach(function (n) { b[n.id] = n; });
    ((after && after.nodes) || []).forEach(function (n) { a[n.id] = n; });
    Object.keys(a).forEach(function (id) {
      if (!b[id]) out.added.push(id);
      else if (JSON.stringify(strip(b[id])) !== JSON.stringify(strip(a[id]))) out.changed.push(id);
    });
    Object.keys(b).forEach(function (id) { if (!a[id]) out.removed.push(id); });
    ['flowId', 'name', 'start', 'context', 'piiSlots', 'bindings', 'resumeText'].forEach(function (k) {
      if (JSON.stringify((before || {})[k]) !== JSON.stringify((after || {})[k])) out.settings.push(k);
    });
    return out;
  }
  // New steps in a changed flow go below the step that leads to them. When that spot holds a step further down the
  // same path (a step inserted between two others), everything from that row down moves one row lower, so the path
  // stays a straight line. When it holds a step of another path, the new step goes to the right instead.
  // Returns how many steps are still without a position (the designer then lays out the whole flow).
  var ROW = 155, COL = 300;
  function placeNewSteps(draft, o) {
    var row = (o && o.row) || ROW, col = (o && o.col) || COL;
    var byId = {}, left = 0;
    draft.nodes.forEach(function (n) { byId[n.id] = n; });
    var placed = function (n) { return n && n.ui && typeof n.ui.x === 'number' && typeof n.ui.y === 'number'; };
    var near = function (a, b) { return Math.abs(a - b) < 40; };
    var at = function (x, y, except) { return draft.nodes.filter(function (m) { return m !== except && placed(m) && near(m.ui.x, x) && near(m.ui.y, y); })[0]; };
    var reaches = function (from, to) {             // is "to" further down a path that starts at "from"?
      var seen = {}, todo = [from.id];
      while (todo.length) {
        var id = todo.pop();
        if (seen[id]) continue;
        seen[id] = true;
        if (id === to.id && id !== from.id) return true;
        var m = byId[id];
        if (m) portsOf(m).forEach(function (t) { if (!seen[t[1]] || t[1] === to.id) todo.push(t[1]); });
      }
      return false;
    };
    for (var pass = 0; pass < draft.nodes.length; pass++) {
      var moved = false;
      draft.nodes.forEach(function (n) {
        if (placed(n)) return;
        var from = draft.nodes.filter(function (p) { return placed(p) && portsOf(p).some(function (t) { return t[1] === n.id; }); })[0];
        if (!from) return;
        var x = from.ui.x, y = from.ui.y + row, there = at(x, y, n);
        if (there && reaches(n, there)) {
          draft.nodes.forEach(function (m) { if (placed(m) && m.ui.y >= y - 39) m.ui = { x: m.ui.x, y: m.ui.y + row }; });
        } else {
          while (at(x, y, n)) x += col;
        }
        n.ui = { x: x, y: y };
        moved = true;
      });
      if (!moved) break;
    }
    draft.nodes.forEach(function (n) { if (!placed(n)) left++; });
    return left;
  }

  // ------------------------------------------------------------------------------------------- tools
  var TOOL_DEFS = [
    { name: 'get_catalog', description: 'Look up what is registered. Without arguments: every kind with ids and descriptions. With kind and id: the details, e.g. the fields of a data source.',
      parameters: { type: 'object', properties: { kind: { type: 'string', enum: Object.keys(KIND_LABEL) }, id: { type: 'string' } } } },
    { name: 'get_step_type', description: 'The properties, ports and an example of one step type. Call it before you add a type for the first time.',
      parameters: { type: 'object', properties: { type: { type: 'string' } }, required: ['type'] } },
    { name: 'get_flow', description: 'The draft as it is now (steps and settings).', parameters: { type: 'object', properties: {} } },
    { name: 'add_step', description: 'Add one step. Give the whole step: id (lowercase letters, digits, _), type, its properties and its ports (next, onError, branches[].next, options[].next, exits[].next ...). A port may name a step you add later.',
      parameters: { type: 'object', properties: { step: { type: 'object' } }, required: ['step'] } },
    { name: 'update_step', description: 'Change properties of a step. "changes" is merged into the step at the top level (nested objects and lists are replaced whole); "remove" lists properties to delete. The id and type cannot change.',
      parameters: { type: 'object', properties: { id: { type: 'string' }, changes: { type: 'object' }, remove: { type: 'array', items: { type: 'string' } } }, required: ['id'] } },
    { name: 'remove_step', description: 'Remove a step. Ports that pointed to it are cleared and listed, so you can connect them elsewhere.',
      parameters: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] } },
    { name: 'connect', description: 'Point a port of a step to another step. port: next, onError, onSuccess, else, found, ... or branch:<n>, option:<value>, exit:<name>. to: a step id, or "" to clear.',
      parameters: { type: 'object', properties: { from: { type: 'string' }, port: { type: 'string' }, to: { type: 'string' } }, required: ['from', 'port', 'to'] } },
    { name: 'set_flow', description: 'Set flow settings: flowId (lowercase letters, digits, _), name, start (the first step), piiSlots, context.',
      parameters: { type: 'object', properties: { flowId: { type: 'string' }, name: { type: 'string' }, start: { type: 'string' },
        piiSlots: { type: 'array', items: { type: 'string' } }, context: { type: 'array' } } } },
    { name: 'check', description: "Run the designer's Checklist on the draft. Returns errors and warnings. You must reach 0 errors before finish.",
      parameters: { type: 'object', properties: {} } },
    { name: 'finish', description: 'End your work: a short summary for the person (what the flow does, what you changed, what to check), and anything that must be registered before it runs.',
      parameters: { type: 'object', properties: { summary: { type: 'string' },
        needsSetup: { type: 'array', items: { type: 'object', properties: { kind: { type: 'string', enum: Object.keys(KIND_LABEL) }, id: { type: 'string' }, description: { type: 'string' } } } } },
        required: ['summary'] } }
  ];

  function catalogIndex(catalog) {
    var lines = [];
    Object.keys(KIND_LABEL).forEach(function (kind) {
      var c = catalog && catalog[kind];
      if (c === null || c === undefined) { lines.push(KIND_LABEL[kind] + 's: not known here (any id you use is listed under Needs setup)'); return; }
      var items = Array.isArray(c) ? c : Object.keys(c).map(function (id) { return Object.assign({ id: id }, c[id]); });
      if (!items.length) { lines.push(KIND_LABEL[kind] + 's: none registered'); return; }
      lines.push(KIND_LABEL[kind] + 's: ' + items.slice(0, 60).map(function (x) {
        var d = x.description || x.title || x.name || x.label || '';
        return x.id + (d ? ' (' + String(d).slice(0, 80) + ')' : '');
      }).join('; '));
    });
    return lines.join('\n');
  }

  function schemaFor(schema, type) {
    var defs = schema && (schema.$defs || schema.definitions);
    var d = defs && defs[type];
    if (!d || !d.properties) return null;
    var props = {};
    Object.keys(d.properties).forEach(function (k) {
      var p = d.properties[k] || {};
      var t = p.$ref ? p.$ref.replace('#/$defs/', '') : p.const ? JSON.stringify(p.const) : p.type || (p.enum ? 'one of ' + p.enum.join(', ') : 'any');
      props[k] = (Array.isArray(t) ? t.join('|') : t) + (p.enum ? ' (' + p.enum.join(', ') + ')' : '') + (p.description ? ': ' + String(p.description).slice(0, 160) : '');
    });
    var related = {};
    ['input', 'validator', 'condExpr'].forEach(function (r) {
      if (JSON.stringify(d).indexOf('#/$defs/' + r) >= 0 && defs[r] && defs[r].properties) related[r] = Object.keys(defs[r].properties);
    });
    return { properties: props, required: d.required || [], related: related };
  }

  // The flow without canvas positions, for the model.
  function forModel(flow) {
    var f = clone(flow || {});
    (f.nodes || []).forEach(function (n) { delete n.ui; });
    return f;
  }
  var short = function (o, max) { var s = typeof o === 'string' ? o : JSON.stringify(o); return s.length > (max || 6000) ? s.slice(0, max || 6000) + '…' : s; };

  function makeTools(draft, ctx) {
    var byId = function (id) { return draft.nodes.filter(function (n) { return n.id === id; })[0]; };
    var cleanId = function (s) { return String(s || '').trim().toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '').replace(/^([0-9])/, 's_$1').slice(0, 64); };
    var refsTo = function (id) {
      var hits = [];
      draft.nodes.forEach(function (n) { portsOf(n).forEach(function (p) { if (p[1] === id) hits.push(n.id + '.' + p[0]); }); });
      return hits;
    };
    var resolvePort = function (n, port) {
      var m = /^(branch|option|exit):(.+)$/.exec(port || '');
      if (!m) {
        var allowed = (STEP_TYPES[n.type] || {}).ports || [];
        if (FIXED_PORTS.indexOf(port) < 0 || allowed.indexOf(port) < 0)
          return { error: 'Step "' + n.id + '" (' + n.type + ') has no port "' + port + '". Its ports: ' + (allowed.join(', ') || 'none') + '.' };
        return { set: function (to) { if (to) n[port] = to; else delete n[port]; } };
      }
      var list = m[1] === 'branch' ? n.branches : m[1] === 'option' ? n.options : n.exits;
      if (!Array.isArray(list)) return { error: 'Step "' + n.id + '" has no ' + m[1] + 'es.' };
      var i = /^[0-9]+$/.test(m[2]) ? +m[2] : -1;
      if (i < 0) list.forEach(function (x, j) { if (x && (x.value === m[2] || x.name === m[2] || x.label === m[2])) i = j; });
      if (!list[i]) return { error: 'Step "' + n.id + '" has no ' + m[1] + ' "' + m[2] + '".' };
      return { set: function (to) { if (to) list[i].next = to; else delete list[i].next; } };
    };

    return {
      get_catalog: function (a) {
        if (!a || !a.kind) return { catalog: catalogIndex(ctx.catalog) };
        var c = ctx.catalog && ctx.catalog[a.kind];
        if (c === null || c === undefined) return { error: KIND_LABEL[a.kind] + 's are not known here. Use the id you would expect and list it under needsSetup in finish.' };
        var item = Array.isArray(c) ? c.filter(function (x) { return x && x.id === a.id; })[0] : c[a.id] && Object.assign({ id: a.id }, c[a.id]);
        if (!a.id) return { items: Array.isArray(c) ? c : Object.keys(c) };
        if (!item) return { error: 'There is no ' + KIND_LABEL[a.kind].toLowerCase() + ' "' + a.id + '". Registered: ' + (catalogIds(ctx.catalog, a.kind) || []).join(', ') };
        item = clone(item); delete item.sampleRows; delete item.rows;   // never business data
        return { item: item };
      },
      get_step_type: function (a) {
        var t = STEP_TYPES[a && a.type];
        if (!t) return { error: 'Unknown step type "' + (a && a.type) + '". Types: ' + Object.keys(STEP_TYPES).join(', ') };
        var out = { type: a.type, description: t.desc, ports: t.ports, example: t.example };
        if (t.more) out.moreExamples = t.more;
        var s = schemaFor(ctx.schema, a.type);
        if (s) { out.properties = s.properties; out.required = s.required; if (Object.keys(s.related).length) out.related = s.related; }
        return out;
      },
      get_flow: function () { return { flow: forModel(draft) }; },
      add_step: function (a) {
        var s = a && a.step;
        if (!isObj(s)) return { error: 'Give the step as an object: {"id": ..., "type": ..., ...}.' };
        s = clone(s); delete s.ui;
        if (!STEP_TYPES[s.type]) return { error: 'Unknown step type "' + s.type + '". Types: ' + Object.keys(STEP_TYPES).join(', ') };
        var id = cleanId(s.id || s.type);
        if (!ID_RE.test(id)) return { error: 'The id "' + s.id + '" is not valid: use lowercase letters, digits and _.' };
        if (byId(id)) return { error: 'There is already a step "' + id + '". Use update_step, or another id.' };
        s.id = id;
        draft.nodes.push(s);
        if (!draft.start) draft.start = id;
        return { ok: true, id: id, note: id !== a.step.id ? 'The id was changed to "' + id + '".' : undefined };
      },
      update_step: function (a) {
        var n = byId(a && a.id);
        if (!n) return { error: 'There is no step "' + (a && a.id) + '".' };
        var ch = isObj(a.changes) ? clone(a.changes) : {};
        delete ch.id; delete ch.type; delete ch.ui;
        Object.keys(ch).forEach(function (k) { if (ch[k] === null) delete n[k]; else n[k] = ch[k]; });
        (Array.isArray(a.remove) ? a.remove : []).forEach(function (k) { if (k !== 'id' && k !== 'type') delete n[k]; });
        return { ok: true, step: n };
      },
      remove_step: function (a) {
        var n = byId(a && a.id);
        if (!n) return { error: 'There is no step "' + (a && a.id) + '".' };
        draft.nodes = draft.nodes.filter(function (x) { return x !== n; });
        var cleared = [];
        draft.nodes.forEach(function (x) {
          portsOf(x).forEach(function (p) { if (p[1] === n.id) { resolvePort(x, p[0]).set(''); cleared.push(x.id + '.' + p[0]); } });
          if (Array.isArray(x.fields) && x.type === 'understand') x.fields = x.fields.filter(function (f) { return f !== n.id; });
        });
        if (draft.start === n.id) { draft.start = ''; cleared.push('start'); }
        return { ok: true, cleared: cleared };
      },
      connect: function (a) {
        var n = byId(a && a.from);
        if (!n) return { error: 'There is no step "' + (a && a.from) + '".' };
        if (a.to && !byId(a.to)) return { error: 'There is no step "' + a.to + '" yet: add it first (or connect later).' };
        var p = resolvePort(n, a.port);
        if (p.error) return { error: p.error };
        p.set(a.to || '');
        return { ok: true };
      },
      set_flow: function (a) {
        a = a || {};
        if (a.flowId !== undefined) {
          var fid = String(a.flowId).trim().toLowerCase().replace(/[^a-z0-9_]+/g, '_').slice(0, 100);
          if (!fid) return { error: 'flowId cannot be empty.' };
          if (ctx.mode === 'change' && ctx.keepFlowId) return { error: 'The flowId of an existing flow is kept. Leave it out.' };
          draft.flowId = fid;
        }
        if (a.name !== undefined) draft.name = String(a.name).slice(0, 200);
        if (a.start !== undefined) {
          if (!byId(a.start)) return { error: 'There is no step "' + a.start + '".' };
          draft.start = a.start;
        }
        if (Array.isArray(a.piiSlots)) draft.piiSlots = a.piiSlots.map(String);
        if (Array.isArray(a.context)) draft.context = clone(a.context);
        return { ok: true };
      },
      check: function () {
        var list = ctx.check ? ctx.check(draft) || [] : [];
        var errors = list.filter(function (p) { return p.level === 'error'; });
        return { errors: errors.map(function (p) { return (p.nodeId ? p.nodeId + ': ' : '') + p.msg; }),
                 warnings: list.filter(function (p) { return p.level !== 'error'; }).slice(0, 15).map(function (p) { return (p.nodeId ? p.nodeId + ': ' : '') + p.msg; }) };
      },
      _refsTo: refsTo
    };
  }

  // A line for the progress list.
  function describe(name, args, res) {
    args = args || {};
    if (res && res.error) return 'Retry needed: ' + res.error;
    switch (name) {
      case 'get_catalog': return args.kind ? 'Looked up ' + (KIND_LABEL[args.kind] || args.kind).toLowerCase() + ' ' + (args.id || '') : 'Read the catalog';
      case 'get_step_type': return 'Read how ' + args.type + ' steps work';
      case 'get_flow': return 'Read the draft';
      case 'add_step': return 'Added ' + ((args.step || {}).type || 'a') + ' step ' + ((res && res.id) || (args.step || {}).id || '');
      case 'update_step': return 'Changed ' + args.id + ' (' + Object.keys(args.changes || {}).concat((args.remove || []).map(function (k) { return 'removed ' + k; })).join(', ') + ')';
      case 'remove_step': return 'Removed ' + args.id;
      case 'connect': return args.to ? 'Connected ' + args.from + ' ' + args.port + ' → ' + args.to : 'Cleared ' + args.from + ' ' + args.port;
      case 'set_flow': return 'Set ' + Object.keys(args).join(', ');
      case 'check': return res ? 'Checklist: ' + res.errors.length + ' error(s), ' + res.warnings.length + ' warning(s)' : 'Ran the Checklist';
      case 'finish': return 'Finished';
      default: return name;
    }
  }

  // ------------------------------------------------------------------------------------------- prompts
  function systemPrompt(o) {
    var types = Object.keys(STEP_TYPES).map(function (t) {
      return '- ' + t + ': ' + STEP_TYPES[t].desc + (STEP_TYPES[t].ports.length ? ' Ports: ' + STEP_TYPES[t].ports.join(', ') + '.' : '');
    }).join('\n');
    return [
      'You design FlowChat flows. A flow is a conversational form: a JSON graph of steps that a chat widget runs, asking one',
      'question at a time and checking every answer like a form would. You build or change the flow ONLY through the tools;',
      'they edit a draft that the person reviews before it is used. You cannot publish anything.',
      '',
      'Rules:',
      '- Use only what the catalog lists for connectors, data sources, lookup lists, tools, skills, AI models, collections and',
      '  REST APIs. If the flow needs something that is not registered, use the id you would expect, and list it in',
      '  finish.needsSetup with a one-line description of what it must do. Never invent sample data.',
      '- Step ids and field names (slot): lowercase letters, digits and _ (e.g. ask_amount, amount). Keep field names short.',
      '- Every step except End must lead somewhere; every path must reach an End. Set the start step.',
      '- A typical form: a short welcome Message, one Ask per field (with label, prompt, input and sensible limits), a',
      '  Condition where the request needs a branch, a Summary, a Submit with onSuccess and onError (back to the Summary),',
      '  and End steps. Use {{field}} placeholders to repeat answers, and {{app_user}} for the signed-in user.',
      '- Questions are short and friendly, one thing at a time. Write texts in the language of the request.',
      '- Mark fields with personal data (email, phone, address, ID numbers) in piiSlots with set_flow.',
      '- Call get_step_type before you add a type for the first time. Include the ports in add_step to save calls.',
      '- Work in this order: add the steps, set flowId, name and start (set_flow), run check, fix every error, then finish.',
      o.mode === 'change' ? '- You are CHANGING an existing flow: keep what the request does not mention, and keep step ids that stay.' : '- You are creating a NEW flow from an empty draft.',
      o.focus && o.focus.length ? '- The person selected these steps; change them, and others only where needed: ' + o.focus.join(', ') : '',
      '',
      'Step types:', types,
      '',
      'Catalog (ids you may use):', catalogIndex(o.catalog),
      '',
      o.mode === 'change' ? 'The current flow:\n' + short(forModel(o.flow), 24000) : ''
    ].filter(function (l) { return l !== ''; }).join('\n').replace(/\n(Step types:|Catalog|The current flow)/g, '\n\n$1');
  }
  function jsonModeHelp() {
    return '\n\nReply with exactly ONE JSON object per message and nothing else: {"tool": "<name>", "args": {...}}. ' +
      'You get the result back, then send the next call. The tools:\n' +
      TOOL_DEFS.map(function (t) { return '- ' + t.name + ': ' + t.description + ' Arguments: ' + JSON.stringify(t.parameters.properties); }).join('\n');
  }

  // The first JSON object in a text (also inside ``` fences).
  function firstJson(text) {
    var s = String(text || '');
    var fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(s);
    if (fence) { try { return JSON.parse(fence[1]); } catch (e) { s = fence[1]; } }
    var start = s.indexOf('{');
    while (start >= 0) {
      var depth = 0, inStr = false, esc = false;
      for (var i = start; i < s.length; i++) {
        var c = s[i];
        if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
        if (c === '"') inStr = true;
        else if (c === '{') depth++;
        else if (c === '}' && --depth === 0) {
          try { return JSON.parse(s.slice(start, i + 1)); } catch (e) { break; }
        }
      }
      start = s.indexOf('{', start + 1);
    }
    return null;
  }

  // ------------------------------------------------------------------------------------------- the loop
  // opts: {request, flow (current flow; ignored for mode "new"), mode: "new" | "change", focus: [ids], catalog, schema,
  //        check(flow) -> [{level, msg, nodeId}], callModel({messages, tools, toolMode}) -> {content, tool_calls, usage},
  //        toolMode: "native" | "json", history: [earlier messages], limits: {maxCalls, maxFinishRefusals}, onProgress(evt), signal: {aborted}}
  async function run(opts) {
    var mode = opts.mode === 'new' ? 'new' : 'change';
    var before = mode === 'new' ? null : clone(opts.flow);
    var draft = mode === 'new' ? { flowId: '', version: 1, name: '', start: '', piiSlots: [], bindings: {}, nodes: [] } : clone(opts.flow);
    draft.nodes = draft.nodes || [];
    var ctx = { catalog: opts.catalog || {}, schema: opts.schema || null, check: opts.check, mode: mode, keepFlowId: !!(before && before.flowId && opts.keepFlowId !== false) };
    var tools = makeTools(draft, ctx);
    var native = opts.toolMode !== 'json';
    var limits = Object.assign({ maxCalls: 40, maxFinishRefusals: 3, maxNudges: 2 }, opts.limits || {});
    var progress = typeof opts.onProgress === 'function' ? opts.onProgress : function () {};
    var sys = systemPrompt({ mode: mode, flow: before, focus: opts.focus, catalog: ctx.catalog }) + (native ? '' : jsonModeHelp());
    var messages = [{ role: 'system', content: sys }].concat(opts.history || []).concat([{ role: 'user', content: String(opts.request || '').slice(0, 8000) }]);
    var toolDefs = native ? TOOL_DEFS.map(function (t) { return { name: t.name, description: t.description, parameters: t.parameters }; }) : null;
    var usage = { prompt: 0, completion: 0 }, calls = 0, refusals = 0, nudges = 0, finished = null, actions = [], error = null;

    var exec = function (name, args) {
      if (name === 'finish') {
        var chk = tools.check();
        if (chk.errors.length && refusals < limits.maxFinishRefusals) {
          refusals++;
          return { error: 'Not finished: the Checklist still has ' + chk.errors.length + ' error(s). Fix them first: ' + chk.errors.slice(0, 10).join(' | ') };
        }
        finished = { summary: String((args && args.summary) || '').slice(0, 4000), needsSetup: (args && args.needsSetup) || [] };
        return { ok: true };
      }
      var fn = tools[name];
      if (!fn || name.charAt(0) === '_') return { error: 'There is no tool "' + name + '". Tools: ' + TOOL_DEFS.map(function (t) { return t.name; }).join(', ') };
      try { return fn(args || {}); } catch (e) { return { error: 'The tool failed: ' + (e && e.message || e) }; }
    };

    while (!finished && calls < limits.maxCalls) {
      if (opts.signal && opts.signal.aborted) { error = 'Stopped.'; break; }
      calls++;
      var resp;
      try { resp = await opts.callModel({ messages: messages, tools: toolDefs, toolMode: native ? 'native' : 'json' }); }
      catch (e) { error = 'The model call failed: ' + (e && e.message || e); break; }
      resp = resp || {};
      if (resp.usage) { usage.prompt += +resp.usage.prompt_tokens || +resp.usage.prompt || 0; usage.completion += +resp.usage.completion_tokens || +resp.usage.completion || 0; }
      var tcs = [];
      if (native) {
        (resp.tool_calls || []).forEach(function (tc, i) {
          var f = tc && tc.function || {};
          var args = f.arguments;
          if (typeof args === 'string') { try { args = args.trim() ? JSON.parse(args) : {}; } catch (e) { args = { _bad: args }; } }
          tcs.push({ id: tc.id || 'call_' + calls + '_' + i, name: f.name, args: args || {} });
        });
        messages.push({ role: 'assistant', content: resp.content || null, tool_calls: tcs.length ? tcs.map(function (t) {
          return { id: t.id, type: 'function', function: { name: t.name, arguments: JSON.stringify(t.args) } };
        }) : undefined });
      } else {
        var j = firstJson(resp.content);
        messages.push({ role: 'assistant', content: String(resp.content || '') });
        if (j && j.tool) tcs.push({ id: null, name: String(j.tool), args: isObj(j.args) ? j.args : {} });
      }
      if (resp.content && String(resp.content).trim() && native) progress({ type: 'text', text: String(resp.content).slice(0, 400) });
      if (!tcs.length) {
        if (++nudges > limits.maxNudges) { error = 'The model stopped without finishing.'; break; }
        messages.push({ role: 'user', content: native ? 'Use the tools to build the flow, then call finish.'
          : 'Reply with one JSON object only: {"tool": "<name>", "args": {...}}.' });
        continue;
      }
      var results = [];
      tcs.forEach(function (t) {
        var res = t.args && t.args._bad !== undefined ? { error: 'The arguments are not valid JSON.' } : exec(t.name, t.args);
        var line = describe(t.name, t.args, res);
        actions.push(line);
        progress({ type: 'tool', name: t.name, args: t.args, result: res, text: line });
        results.push({ t: t, res: res });
      });
      if (native) results.forEach(function (r) { messages.push({ role: 'tool', tool_call_id: r.t.id, content: short(r.res, 8000) }); });
      else messages.push({ role: 'user', content: 'Result of ' + results[0].t.name + ': ' + short(results[0].res, 8000) });
    }
    if (!finished && !error) error = 'The model used all ' + limits.maxCalls + ' calls without finishing.';

    var problems = opts.check ? (opts.check(draft) || []) : [];
    return {
      ok: !!finished, error: error, mode: mode, draft: draft,
      summary: finished ? finished.summary : '',
      needsSetup: needsSetup(draft, ctx.catalog, finished && finished.needsSetup),
      diff: diffFlows(before, draft), problems: problems, calls: calls, usage: usage, actions: actions,
      history: messages.slice(1),   // the raw conversation (historyFrom(rounds) is what a follow-up should send)
      round: { request: String(opts.request || '').slice(0, 4000), summary: finished ? finished.summary : '', actions: actions.slice(), ok: !!finished, error: error, outcome: '' }
    };
  }

  // A follow-up request ("make that optional") needs to know what was asked and done before. The raw tool messages
  // are long, tied to one tool mode and partly stale (the flow in the system prompt is always the current one), so each
  // earlier round becomes a short pair: what the person asked, and what the assistant did and said.
  // rounds: [{request, summary, actions: [lines], ok, error, outcome: "kept" | "discarded" | "" }], oldest first.
  function historyFrom(rounds, o) {
    o = o || {};
    var keep = o.maxRounds || 6, maxActions = o.maxActions || 30, out = [];
    (rounds || []).slice(-keep).forEach(function (r) {
      if (!r || !r.request) return;
      out.push({ role: 'user', content: String(r.request).slice(0, 4000) });
      var acts = (r.actions || []).filter(function (a) { return !/^(Read|Looked up|Checklist|Ran the Checklist|Retry needed|Finished)/.test(a); });
      var lines = [r.ok ? (r.summary || 'Done.') : 'I did not finish' + (r.error ? ': ' + r.error : '.')];
      if (acts.length) lines.push('What I did:\n- ' + acts.slice(0, maxActions).join('\n- ') + (acts.length > maxActions ? '\n- ... and ' + (acts.length - maxActions) + ' more' : ''));
      if (r.outcome === 'discarded') lines.push('(The person discarded this draft, so the flow went back to how it was before it.)');
      if (r.outcome === 'kept') lines.push('(The person kept this draft.)');
      out.push({ role: 'assistant', content: lines.join('\n\n').slice(0, 6000) });
    });
    if (out.length) out.push({ role: 'user', content: 'That was earlier in this conversation. The flow in the system prompt is the flow as it is now: it includes what was kept, and the person may have edited it by hand since. Change it from there.' },
      { role: 'assistant', content: 'Understood. What should I change?' });
    return out;
  }

  // ------------------------------------------------------------------------------------------- without a model
  // One text to paste into any chat assistant; it answers with the whole flow, which parsePasted reads back.
  function buildPromptPack(o) {
    var mode = o.mode === 'new' ? 'new' : 'change';
    var ex = {};
    Object.keys(STEP_TYPES).forEach(function (t) { ex[t] = STEP_TYPES[t].example; });
    return [
      systemPrompt({ mode: mode, flow: o.flow, focus: o.focus, catalog: o.catalog || {} })
        .replace(/You build or change the flow ONLY through the tools;\nthey edit a draft/, 'You answer with the whole flow as JSON;\nit becomes a draft')
        .replace(/- Call get_step_type[^\n]*\n/, '').replace(/- Work in this order:[^\n]*\n/, ''),
      '',
      'One example of each step type:', JSON.stringify(ex),
      '',
      'The request:', String(o.request || ''),
      '',
      'Answer with ONE JSON object in a ```json block and nothing after it:',
      '{"flow": {"flowId": "...", "version": 1, "name": "...", "start": "...", "piiSlots": [], "nodes": [ ...steps... ]},',
      ' "summary": "what the flow does and what you changed",',
      ' "needsSetup": [{"kind": "connectors|sources|lovs|tools|skills|providers|collections|endpoints", "id": "...", "description": "..."}]}'
    ].join('\n');
  }
  // -> {flow, summary, needsSetup} or throws with a message for the person.
  function parsePasted(text) {
    var j = firstJson(text);
    if (!j) throw new Error('No JSON found. Paste the whole answer, including the ```json block.');
    var flow = j.flow && Array.isArray(j.flow.nodes) ? j.flow : Array.isArray(j.nodes) ? j : null;
    if (!flow) throw new Error('The JSON has no flow: it needs "nodes" (or {"flow": {"nodes": [...]}}).');
    flow = clone(flow);
    flow.nodes.forEach(function (n, i) {
      if (!isObj(n) || !n.id || !STEP_TYPES[n.type]) throw new Error('Step #' + (i + 1) + ' needs an id and a known type (it has "' + (n && n.type) + '").');
      delete n.ui;
    });
    if (!flow.bindings) flow.bindings = {};
    return { flow: flow, summary: j.flow ? String(j.summary || '') : '', needsSetup: j.flow && Array.isArray(j.needsSetup) ? j.needsSetup : [] };
  }

  return {
    STEP_TYPES: STEP_TYPES, TOOL_DEFS: TOOL_DEFS, KIND_LABEL: KIND_LABEL,
    run: run, diffFlows: diffFlows, needsSetup: needsSetup, references: references, placeNewSteps: placeNewSteps, historyFrom: historyFrom,
    buildPromptPack: buildPromptPack, parsePasted: parsePasted, systemPrompt: systemPrompt, firstJson: firstJson, portsOf: portsOf
  };
}));
