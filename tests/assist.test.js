// Owner: Sukarna Chinchod
// Run: node tests/assist.test.js
// The design assistant (designer/flowchat-assist.js) with a scripted model: it builds a flow through the tools,
// may not finish while the Checklist has errors, lists what isn't registered under Needs setup, changes an existing
// flow without moving the rest, works in JSON mode, and the copy/paste route reads an answer back.
const assert = require('assert');
const A = require('../designer/flowchat-assist.js');
const FC = require('../widget/flowchat-engine.js');
const SCHEMA = require('../flows/flow.schema.json');
let passed = 0;
const queue = [];
function test(name, fn) { queue.push([name, fn]); }

// A small stand-in for the designer's Checklist: missing targets, unconnected steps, no start.
function check(flow) {
  const out = [], ids = {};
  flow.nodes.forEach((n) => { ids[n.id] = n; });
  if (!ids[flow.start]) out.push({ level: 'error', msg: 'The flow has no start step.' });
  if (!flow.flowId) out.push({ level: 'error', msg: 'The flow has no id.' });
  flow.nodes.forEach((n) => {
    const ps = A.portsOf(n);
    ps.forEach(([k, t]) => { if (!ids[t]) out.push({ level: 'error', nodeId: n.id, msg: k + ' goes to "' + t + '", which does not exist.' }); });
    if (n.type !== 'end' && !ps.length) out.push({ level: 'error', nodeId: n.id, msg: 'Not connected to a next step.' });
  });
  return out;
}

// A model that replays tool calls, one model call each (native tool calling).
function scripted(steps, seen) {
  let i = 0;
  return async (req) => {
    if (seen) seen.push(JSON.parse(JSON.stringify(req)));
    const s = steps[i++];
    if (!s) return { content: 'I am done.' };
    if (s.say) return { content: s.say, usage: { prompt_tokens: 100, completion_tokens: 10 } };
    return { content: null, usage: { prompt_tokens: 100, completion_tokens: 20 },
      tool_calls: [{ id: 'c' + i, type: 'function', function: { name: s.tool, arguments: JSON.stringify(s.args || {}) } }] };
  };
}

const CATALOG = {
  connectors: [{ id: 'save_leave', type: 'PLSQL', description: 'Saves a leave request' }],
  sources: { loan_apps: { description: 'Loan applications', fields: [{ field: 'email' }], sampleRows: [{ email: 'secret@example.com' }] } },
  lovs: [{ id: 'countries', description: 'Countries' }],
  tools: [], skills: [], providers: [{ id: 'corp_llm', internal: true }], collections: [], endpoints: []
};

const BUILD = [
  { tool: 'get_step_type', args: { type: 'ask' } },
  { tool: 'add_step', args: { step: { id: 'welcome', type: 'message', text: "Hi {{app_user}}! Let's request your leave.", next: 'ask_days' } } },
  { tool: 'add_step', args: { step: { id: 'ask_days', type: 'ask', slot: 'days', label: 'Days', prompt: 'How many days?', input: { kind: 'number', min: 0.5, max: 25 }, next: 'ask_from' } } },
  { tool: 'add_step', args: { step: { id: 'Ask From', type: 'ask', slot: 'start_date', label: 'From', prompt: 'From which day?', input: { kind: 'date', minDate: 'today' }, next: 'review' } } },
  { tool: 'add_step', args: { step: { id: 'review', type: 'summary', text: 'Please check:', next: 'save' } } },
  { tool: 'add_step', args: { step: { id: 'save', type: 'submit', connector: 'save_leave', onSuccess: 'done', onError: 'review' } } },
  { tool: 'set_flow', args: { flowId: 'Leave Request', name: 'Leave request', start: 'welcome' } },
  { tool: 'finish', args: { summary: 'too early' } },            // refused: "done" does not exist yet
  { tool: 'add_step', args: { step: { id: 'done', type: 'end', text: 'Submitted. Your manager will hear from us.' } } },
  { tool: 'check' },
  { tool: 'finish', args: { summary: 'A leave request: days, first day, summary and submit.' } }
];

test('builds a new flow through the tools; finish is refused while the Checklist has errors; the draft runs', async () => {
  const seen = [], progress = [];
  const r = await A.run({ request: 'A leave request form', mode: 'new', catalog: CATALOG, schema: SCHEMA, check, callModel: scripted(BUILD, seen), onProgress: (e) => progress.push(e.text) });
  assert.strictEqual(r.ok, true, r.error);
  assert.strictEqual(r.draft.flowId, 'leave_request');
  assert.deepStrictEqual(r.draft.nodes.map((n) => n.id), ['welcome', 'ask_days', 'ask_from', 'review', 'save', 'done']);
  assert.ok(progress.some((t) => /Retry needed: Not finished: the Checklist still has 1 error/.test(t)), progress.join('\n'));
  assert.deepStrictEqual(r.diff.added.length, 6);
  assert.deepStrictEqual(r.needsSetup, []);   // save_leave is registered
  assert.strictEqual(r.usage.prompt, 100 * BUILD.length);
  // the tools are offered to the model, and get_step_type returned schema properties and an example
  assert.ok(seen[0].tools.some((t) => t.name === 'add_step'));
  const typeResult = JSON.parse(seen[1].messages.find((m) => m.role === 'tool').content);
  assert.ok(typeResult.properties.slot && typeResult.example.input, JSON.stringify(typeResult).slice(0, 200));
  // the catalog is in the system prompt; sample rows never are
  assert.ok(/save_leave \(Saves a leave request\)/.test(seen[0].messages[0].content));
  assert.ok(!/secret@example\.com/.test(JSON.stringify(seen)));
  // the draft is a working flow
  const eng = FC.createEngine({ flows: [r.draft], connectors: { save_leave: () => ({ ok: true, slots: { reference: 'LV-1' } }) } });
  let t = await eng.start('leave_request', {});
  t = await eng.input(t.sessionId, { value: '3' });
  t = await eng.input(t.sessionId, { value: '2030-06-03' });
  t = await eng.input(t.sessionId, { value: 'confirm' });
  assert.strictEqual(t.status, 'completed');
});

test('ids that are not registered are listed under Needs setup, with the model\'s description', async () => {
  const r = await A.run({ request: 'x', mode: 'new', catalog: CATALOG, check, callModel: scripted([
    { tool: 'add_step', args: { step: { id: 'ask_country', type: 'ask', slot: 'country', prompt: 'Country?', input: { kind: 'choice', optionsFrom: 'regions' }, next: 'save' } } },
    { tool: 'add_step', args: { step: { id: 'save', type: 'submit', connector: 'save_trip', onSuccess: 'done' } } },
    { tool: 'add_step', args: { step: { id: 'done', type: 'end', text: 'Done.' } } },
    { tool: 'set_flow', args: { flowId: 'trip' } },
    { tool: 'finish', args: { summary: 'ok', needsSetup: [{ kind: 'connectors', id: 'save_trip', description: 'Inserts the trip and returns its number' }] } }
  ]) });
  assert.strictEqual(r.ok, true, r.error);
  assert.deepStrictEqual(r.needsSetup.map((x) => [x.kind, x.id, x.usedBy.join(), !!x.description, x.checked]),
    [['lovs', 'regions', 'ask_country', false, true], ['connectors', 'save_trip', 'save', true, true]]);
  // without a catalog (file mode) everything is listed, marked as not checked
  const unknown = A.needsSetup(r.draft, {}, []);
  assert.ok(unknown.every((x) => x.checked === false) && unknown.length === 2);
});

test('changing a flow: edits, connections, removed steps; inserted steps push the rest of the path down', async () => {
  const before = JSON.parse(JSON.stringify((await A.run({ request: 'x', mode: 'new', catalog: CATALOG, check, callModel: scripted(BUILD) })).draft));
  before.nodes.forEach((n, i) => { n.ui = { x: 0, y: i * 155 }; });
  const r = await A.run({ request: 'Ask for a reason when it is more than 5 days, and drop the welcome', mode: 'change', flow: before, focus: ['ask_days'], catalog: CATALOG, check,
    callModel: scripted([
      { tool: 'add_step', args: { step: { id: 'ask_reason', type: 'ask', slot: 'reason', label: 'Reason', prompt: 'Why so long?', next: 'review' } } },
      { tool: 'add_step', args: { step: { id: 'long', type: 'condition', branches: [{ when: { slot: 'days', op: '>', value: 5 }, next: 'ask_reason' }], else: 'review' } } },
      { tool: 'connect', args: { from: 'ask_from', port: 'next', to: 'long' } },
      { tool: 'connect', args: { from: 'save', port: 'next', to: 'done' } },          // submit has no "next" port
      { tool: 'update_step', args: { id: 'ask_days', changes: { prompt: 'How many working days?', id: 'hacked' } } },
      { tool: 'remove_step', args: { id: 'welcome' } },
      { tool: 'set_flow', args: { start: 'ask_days', flowId: 'other' } },             // flowId of an existing flow is kept
      { tool: 'set_flow', args: { start: 'ask_days' } },
      { tool: 'finish', args: { summary: 'Asks a reason for more than 5 days.' } }
    ]) });
  assert.strictEqual(r.ok, true, r.error);
  assert.ok(r.actions.some((a) => /has no port "next". Its ports: onSuccess, onError/.test(a)), r.actions.join('\n'));
  assert.ok(r.actions.some((a) => /flowId of an existing flow is kept/.test(a)));
  assert.strictEqual(r.draft.flowId, 'leave_request');
  assert.deepStrictEqual(r.diff, { added: ['ask_reason', 'long'], changed: ['ask_days', 'ask_from'], removed: ['welcome'], settings: ['start'] });
  assert.strictEqual(r.draft.nodes.find((n) => n.id === 'ask_days').prompt, 'How many working days?');
  // the system prompt says it changes a flow, names the selected step and carries the flow without positions
  const left = A.placeNewSteps(r.draft);
  assert.strictEqual(left, 0);
  // before: ask_days 155, ask_from 310, review 465, save 620, done 775 (all at x 0). "long" and "ask_reason" go
  // between ask_from and review in one straight column, and review, save and done move two rows down.
  const ui = (id) => r.draft.nodes.find((n) => n.id === id).ui;
  assert.deepStrictEqual(['ask_days', 'ask_from', 'long', 'ask_reason', 'review', 'save', 'done'].map((id) => [id, ui(id).x, ui(id).y]),
    [['ask_days', 0, 155], ['ask_from', 0, 310], ['long', 0, 465], ['ask_reason', 0, 620], ['review', 0, 775], ['save', 0, 930], ['done', 0, 1085]]);
});

test('layout: a new step beside another path goes to the right; steps above the insertion do not move', () => {
  // a menu with two paths; a new step after option b lands where option a's next step is, so it moves right
  const f = { flowId: 'f', start: 'm', nodes: [
    { id: 'm', type: 'menu', prompt: 'Which?', options: [{ label: 'A', value: 'a', next: 'a1' }, { label: 'B', value: 'b', next: 'b1' }], ui: { x: 0, y: 0 } },
    { id: 'a1', type: 'message', text: 'A', next: 'bye', ui: { x: 0, y: 155 } },
    { id: 'b1', type: 'message', text: 'B', next: 'bye', ui: { x: 300, y: 155 } },
    { id: 'a2', type: 'message', text: 'A again', next: 'bye', ui: { x: 0, y: 310 } },
    { id: 'b2', type: 'message', text: 'B again', next: 'bye' },
    { id: 'bye', type: 'end', text: 'Bye', ui: { x: 0, y: 465 } }] };
  f.nodes[2].next = 'b2';
  f.nodes[1].next = 'a2';
  f.nodes.push({ id: 'b3', type: 'message', text: 'after b2', next: 'bye' });
  f.nodes.find((n) => n.id === 'b2').next = 'b3';
  assert.strictEqual(A.placeNewSteps(f), 0);
  const ui = (id) => f.nodes.find((n) => n.id === id).ui;
  assert.deepStrictEqual(ui('b2'), { x: 300, y: 310 });       // below b1; the spot is free
  // below b2 is (300, 465): free, though "bye" is at (0, 465) in another column
  assert.deepStrictEqual(ui('b3'), { x: 300, y: 465 });
  assert.deepStrictEqual([ui('m'), ui('a1'), ui('a2'), ui('bye')], [{ x: 0, y: 0 }, { x: 0, y: 155 }, { x: 0, y: 310 }, { x: 0, y: 465 }]);
  // a new step whose spot holds a step of another path goes right instead of pushing it down
  const g = { flowId: 'g', start: 'm', nodes: [
    { id: 'm', type: 'menu', prompt: '?', options: [{ label: 'A', value: 'a', next: 'a1' }, { label: 'B', value: 'b', next: 'x' }], ui: { x: 0, y: 0 } },
    { id: 'a1', type: 'end', text: 'A', ui: { x: 0, y: 155 } },
    { id: 'x', type: 'end', text: 'new' }] };
  A.placeNewSteps(g);
  assert.deepStrictEqual(g.nodes[2].ui, { x: 300, y: 155 });
  assert.deepStrictEqual(g.nodes[1].ui, { x: 0, y: 155 });
});

test('follow-ups: earlier rounds go along as short request/answer pairs, with what was kept or discarded', async () => {
  const first = await A.run({ request: 'A leave request form', mode: 'new', catalog: CATALOG, check, callModel: scripted(BUILD) });
  assert.strictEqual(first.round.request, 'A leave request form');
  assert.ok(first.round.ok && first.round.actions.length > 5);
  first.round.outcome = 'kept';
  const hist = A.historyFrom([first.round]);
  assert.deepStrictEqual(hist.map((m) => m.role), ['user', 'assistant', 'user', 'assistant']);
  assert.strictEqual(hist[0].content, 'A leave request form');
  assert.ok(/^A leave request: days, first day/.test(hist[1].content), hist[1].content);
  assert.ok(/- Added ask step ask_from/.test(hist[1].content) && /kept this draft/.test(hist[1].content));
  assert.ok(!/Read how|Retry needed|Checklist:|Finished/.test(hist[1].content), 'reads, retries and checks are left out');
  assert.ok(/flow in the system prompt is the flow as it is now/.test(hist[2].content));
  // the follow-up sends them between the system prompt and the new request
  const seen = [];
  const second = await A.run({ request: 'Make that optional', mode: 'change', flow: first.draft, history: hist, catalog: CATALOG, check, callModel: scripted([
    { tool: 'update_step', args: { id: 'ask_from', changes: { optional: true } } },
    { tool: 'finish', args: { summary: 'The first day is optional.' } }], seen) });
  assert.strictEqual(second.ok, true, second.error);
  const msgs = seen[0].messages;
  assert.deepStrictEqual(msgs.map((m) => m.role), ['system', 'user', 'assistant', 'user', 'assistant', 'user']);
  assert.strictEqual(msgs[5].content, 'Make that optional');
  assert.ok(/Changed ask_from \(optional\)/.test(A.historyFrom([first.round, second.round])[3].content));
  // a discarded or unfinished round says so; only the last rounds are kept; no rounds, no messages
  const d = A.historyFrom([{ request: 'x', ok: false, error: 'Stopped.', actions: [], outcome: 'discarded' }]);
  assert.ok(/did not finish: Stopped\./.test(d[1].content) && /discarded this draft/.test(d[1].content));
  const many = Array.from({ length: 9 }, (_, i) => ({ request: 'r' + i, ok: true, summary: 's' + i, actions: [] }));
  assert.strictEqual(A.historyFrom(many).filter((m) => /^r\d$/.test(m.content)).length, 6);
  assert.deepStrictEqual(A.historyFrom([]), []);
});

// ------------------------------------------------------------------ setting up what Needs setup lists
const VISIT = { flowId: 'visitor_registration', name: 'Visitor registration', start: 'load', nodes: [
  { id: 'load', type: 'lookup', connector: 'load_host', next: 'ask_visitor' },
  { id: 'ask_visitor', type: 'ask', slot: 'visitor_name', label: 'Visitor', prompt: 'Name?', input: { kind: 'text' },
    validators: [{ type: 'server', connector: 'check_visitor' }], next: 'ask_host' },
  { id: 'ask_host', type: 'ask', slot: 'host_email', prompt: 'Host?', input: { kind: 'email' }, skipIfFilled: true, next: 'ask_date' },
  { id: 'ask_date', type: 'ask', slot: 'visit_date', prompt: 'Day?', input: { kind: 'date' }, next: 'ask_region' },
  { id: 'ask_region', type: 'ask', slot: 'region', prompt: 'Region?', input: { kind: 'choice', optionsFrom: 'regions' }, next: 'ask_guests' },
  { id: 'ask_guests', type: 'ask', slot: 'guests', prompt: 'How many?', input: { kind: 'number' }, next: 'ask_parking' },
  { id: 'ask_parking', type: 'ask', slot: 'parking', prompt: 'Car?', input: { kind: 'yesno' }, next: 'save' },
  { id: 'save', type: 'submit', connector: 'register_visit', onSuccess: 'done', onError: 'ask_parking' },
  { id: 'done', type: 'end', text: 'Registered as {{visit_ref}}. {{host_name}} expects you, {{app_user}}.' }] };

test('connector usage: what a Submit sends and gets back, what a Lookup prefills, which answer a server check gets', () => {
  const sub = A.connectorUsage(VISIT, 'register_visit');
  assert.strictEqual(sub.role, 'submit');
  assert.deepStrictEqual(sub.inputs.map((s) => s.slot + ':' + s.kind), ['visitor_name:text', 'host_email:email', 'visit_date:date', 'region:choice', 'guests:number', 'parking:yesno']);
  assert.deepStrictEqual(sub.returns, ['visit_ref', 'host_name']);          // used after it, asked nowhere (app_user is built in)
  const look = A.connectorUsage(VISIT, 'load_host');
  assert.strictEqual(look.role, 'lookup');
  assert.deepStrictEqual(look.inputs, []);                                    // nothing is asked before it
  assert.deepStrictEqual(look.returns, ['visit_ref', 'host_name', 'host_email']); // host_email: asked later with skipIfFilled
  const chk = A.connectorUsage(VISIT, 'check_visitor');
  assert.deepStrictEqual([chk.role, chk.slot, chk.roles[0].node], ['validator', 'visitor_name', 'ask_visitor']);
});

test('the PL/SQL skeleton reads every value into a variable, keeps SQL free of calls, and returns the right JSON', () => {
  const sql = A.plsqlConnector('register_visit', A.connectorUsage(VISIT, 'register_visit'), 'Saves the visit');
  assert.ok(/^create or replace function register_visit \(p_payload in clob\) return clob is/.test(sql));
  assert.ok(/l_visit_date +date;/.test(sql) && /l_visit_date := to_date\(l_slots.get_string\('visit_date'\), 'YYYY-MM-DD'\);/.test(sql));
  assert.ok(/l_guests +number;/.test(sql) && /l_guests := l_slots.get_number\('guests'\);/.test(sql));
  assert.ok(/l_parking +varchar2\(1\);   -- 'Y' or 'N'/.test(sql));
  assert.ok(/l_ret.put\('visit_ref', r_visit_ref\);/.test(sql) && /l_out.put\('slots', l_ret\);/.test(sql));
  assert.ok(/end register_visit;\n\/$/.test(sql));
  // the only SQL in it is commented out and uses variables
  sql.split('\n').filter((l) => /\b(insert|select|update|values)\b/i.test(l) && !/^\s*--/.test(l)).forEach((l) => assert.fail('live SQL: ' + l));
  assert.ok(/-- values \(l_visitor_name, l_host_email, l_visit_date, l_region, l_user\)/.test(sql), sql);
  const look = A.plsqlConnector('load_host', A.connectorUsage(VISIT, 'load_host'));
  assert.ok(/l_out.put\('found', true\);/.test(look) && /when no_data_found then[\s\S]*'found', false/.test(look));
  const chk = A.plsqlConnector('check_visitor', A.connectorUsage(VISIT, 'check_visitor'));
  assert.ok(/l_value := l_in.get_string\('value'\);/.test(chk) && /l_out.put\('valid', true\);/.test(chk) && !/l_visit_date/.test(chk));
});

test('templates and the setup script: connectors and lists are registered with MERGE, other kinds are listed', () => {
  const needs = A.needsSetup(VISIT, { connectors: [], lovs: [], sources: {} }, [{ kind: 'connectors', id: 'register_visit', description: "Inserts the visit; returns it's reference" }]);
  assert.deepStrictEqual(needs.map((x) => x.kind + ':' + x.id), ['connectors:load_host', 'connectors:check_visitor', 'lovs:regions', 'connectors:register_visit']);
  const drafts = needs.map((x) => A.setupTemplate(x, VISIT));
  assert.deepStrictEqual(drafts[3].def, { id: 'register_visit', description: "Inserts the visit; returns it's reference", target: 'register_visit' });
  assert.deepStrictEqual([drafts[2].def.type, drafts[2].def.query], ['SQL', '']);
  drafts[2].def.query = "select region_code, region_name from regions where name <> 'x' order by 2";
  const script = A.setupScript(drafts, VISIT);
  assert.ok(/^-- Setup for flow visitor_registration/.test(script) && /\nset define off\n/.test(script) && /\ncommit;$/.test(script));
  assert.strictEqual((script.match(/merge into fc_connectors/g) || []).length, 3);
  assert.ok(/c.description = 'Inserts the visit; returns it''s reference'/.test(script), 'quotes are doubled');
  assert.ok(/values \('regions', 'SQL', q'~select region_code, region_name from regions where name <> 'x' order by 2~'/.test(script));
  assert.ok(/-- Data source tickets: set it up in the designer\./.test(A.setupScript([A.setupTemplate({ kind: 'sources', id: 'tickets' }, VISIT)], VISIT)));
  assert.deepStrictEqual(A.setupTemplate({ kind: 'skills', id: 'visit_rules' }, VISIT).def, { id: 'visit_rules', description: '', name: 'Visit rules', content: '' });
});

test('a model drafts a lookup list with the schema tools; a bad answer is refused and retried', async () => {
  const seen = [], calls = [];
  const r = await A.draftSetup({ item: { kind: 'lovs', id: 'regions', description: 'Sales regions' }, flow: VISIT,
    listTables: async (f) => { calls.push('list:' + f); return [{ name: 'REGIONS' }, { name: 'ORDERS' }]; },
    describeTable: async (n) => { calls.push('describe:' + n); return { name: n, pk: ['REGION_CODE'], columns: [{ column: 'REGION_CODE', dataType: 'VARCHAR2', nullable: false }, { column: 'REGION_NAME', dataType: 'VARCHAR2', nullable: false }] }; },
    callModel: scripted([
      { tool: 'list_tables', args: { filter: 'reg' } },
      { tool: 'describe_table', args: { name: 'regions' } },
      { tool: 'answer', args: { query: 'delete from regions' } },
      { tool: 'answer', args: { description: 'Sales regions, by name', query: 'select region_code, region_name from regions order by 2;' } }], seen) });
  assert.strictEqual(r.ok, true, r.error);
  assert.deepStrictEqual(calls, ['list:REG', 'describe:REGIONS']);
  assert.deepStrictEqual([r.draft.def.query, r.draft.def.description, r.draft.byModel], ['select region_code, region_name from regions order by 2', 'Sales regions, by name', true]);
  assert.ok(/The query must be a SELECT/.test(seen[3].messages[seen[3].messages.length - 1].content));
  assert.ok(/ORDER BY the second/.test(seen[0].messages[0].content) && /used by: ask_region/.test(seen[0].messages[0].content));
  assert.deepStrictEqual(seen[0].tools.map((t) => t.name), ['list_tables', 'describe_table', 'answer']);
});

test('a model drafts a connector from the skeleton; the PL/SQL must be the whole function; other kinds need no model', async () => {
  const good = 'create or replace function register_visit (p_payload in clob) return clob is\nbegin\n  return null;\nend register_visit;';
  const seen = [];
  const r = await A.draftSetup({ item: { kind: 'connectors', id: 'register_visit' }, flow: VISIT, listTables: async () => [], describeTable: async () => ({}),
    callModel: scripted([{ tool: 'answer', args: { plsql: 'begin null; end;' } }, { tool: 'answer', args: { description: 'Saves the visit in VISITS', plsql: good } }], seen) });
  assert.strictEqual(r.ok, true, r.error);
  assert.strictEqual(r.draft.plsql, good + '\n/');
  assert.ok(/never call functions or methods/.test(seen[0].messages[0].content) && /create or replace function register_visit/.test(seen[0].messages[0].content));
  assert.ok(/must be the whole function/.test(seen[1].messages[seen[1].messages.length - 1].content));
  // a failed model call keeps the template
  const bad = await A.draftSetup({ item: { kind: 'connectors', id: 'register_visit' }, flow: VISIT, callModel: async () => { throw new Error('HTTP 500'); } });
  assert.ok(!bad.ok && /HTTP 500/.test(bad.error) && /create or replace function register_visit/.test(bad.draft.plsql) && !bad.draft.byModel);
  // JSON tool mode
  const js = await A.draftSetup({ item: { kind: 'lovs', id: 'regions' }, flow: VISIT, toolMode: 'json', listTables: async () => [], describeTable: async () => ({}),
    callModel: async () => ({ content: '{"tool": "answer", "args": {"query": "select 1, 1 from dual"}}' }) });
  assert.strictEqual(js.draft.def.query, 'select 1, 1 from dual');
  const t = await A.draftSetup({ item: { kind: 'tools', id: 'get_balance' }, flow: VISIT, callModel: async () => assert.fail('no model call') });
  assert.deepStrictEqual([t.ok, t.calls, t.draft.def.type], [true, 0, 'CONNECTOR']);
});

test('images: sent as content parts with the first request, read by the form rules, never repeated in the history', async () => {
  const png = 'data:image/jpeg;base64,' + 'A'.repeat(4000);
  const seen = [];
  const r = await A.run({ request: 'Build the flow from the form in the image.', mode: 'new', catalog: CATALOG, check,
    images: [{ name: 'leave-form.png', dataUrl: png }, { name: 'page2.png', dataUrl: png }, {}, { name: '3', dataUrl: png }, { name: '4', dataUrl: png }, { name: '5', dataUrl: png }],
    callModel: scripted(BUILD, seen) });
  assert.strictEqual(r.ok, true, r.error);
  const first = seen[0].messages[1];
  assert.ok(Array.isArray(first.content));
  assert.deepStrictEqual(first.content.map((p) => p.type), ['text', 'image_url', 'image_url', 'image_url', 'image_url'], 'at most 4 images; empty ones are dropped');
  assert.strictEqual(first.content[0].text, 'Build the flow from the form in the image.');
  assert.strictEqual(first.content[1].image_url.url, png);
  const sys = seen[0].messages[0].content;
  assert.ok(/image of a form or screen/.test(sys) && /radio buttons[\s\S]*choice with exactly those options/.test(sys) && /never copy personal data from the image/.test(sys));
  // later calls still send the image (same conversation), but the result's history and round carry only its name
  assert.ok(Array.isArray(seen[3].messages[1].content));
  assert.ok(!JSON.stringify(r.history).includes('AAAA'), 'no image data in the history');
  assert.strictEqual(r.round.request, 'Build the flow from the form in the image. (with 4 images: leave-form.png, page2.png, 3, 4)');
  assert.ok(/with 4 images: leave-form\.png/.test(A.historyFrom([r.round])[0].content));
  // without images the request stays plain text and the rules are left out
  const seen2 = [];
  await A.run({ request: 'x', mode: 'new', check, callModel: scripted([], seen2) });
  assert.strictEqual(typeof seen2[0].messages[1].content, 'string');
  assert.ok(!/image of a form/.test(seen2[0].messages[0].content));
  // the prompt pack asks people to attach the images themselves
  const pack = A.buildPromptPack({ request: 'Build it.', images: ['leave-form.png'], mode: 'new', catalog: {} });
  assert.ok(/I attached an image of a form/.test(pack) && /\(The form is in the image I attached: leave-form\.png\.\)/.test(pack));
});

// ------------------------------------------------------------------ explain and review (read only)
test('review: the model reads the flow with its Checklist results and reports findings; nothing is changed', async () => {
  const flow = JSON.parse(JSON.stringify(VISIT));
  flow.nodes[0].next = 'ask_visiter';   // a broken link for the Checklist
  const before = JSON.stringify(flow);
  const seen = [], progress = [];
  const r = await A.reviewFlow({ kind: 'review', flow, catalog: { connectors: [{ id: 'register_visit' }], lovs: [] }, check, question: 'Ready for a public page?',
    onProgress: (e) => progress.push(e.text),
    callModel: scripted([
      { tool: 'get_step_type', args: { type: 'verify' } },
      { tool: 'add_step', args: { step: { id: 'x', type: 'end' } } },          // not available here
      { tool: 'report', args: { text: 'Good start.', findings: 'none' } },      // findings must be a list
      { tool: 'report', args: { text: 'Mostly fine, but a public page needs a check first.', findings: [
        { severity: 'suggestion', step: 'ask_guests', title: 'Limit the number of guests', detail: 'Any number is accepted.', fix: 'Give ask_guests a min of 1 and a max of 20.' },
        { severity: 'problem', step: 'ask_visitor', title: 'No verification on a public page', detail: 'Anyone can register visits.', fix: 'Add a Verify step by email before ask_visitor.' },
        { severity: 'problem', step: 'no_such_step', title: 'Unknown step is dropped from the link', fix: 'x' },
        { title: '' }] } }], seen) });
  assert.strictEqual(r.ok, true, r.error);
  assert.strictEqual(JSON.stringify(flow), before, 'the flow is not changed');
  assert.strictEqual(r.text, 'Mostly fine, but a public page needs a check first.');
  assert.deepStrictEqual(r.findings.map((f) => [f.severity, f.step, f.title]), [
    ['problem', 'ask_visitor', 'No verification on a public page'], ['problem', null, 'Unknown step is dropped from the link'], ['suggestion', 'ask_guests', 'Limit the number of guests']]);
  const sys = seen[0].messages[0].content;
  assert.ok(/Review the flow like an experienced form designer/.test(sys) && /Checklist results:\n- error at load: next goes to "ask_visiter"/.test(sys), sys.slice(0, 200));
  assert.ok(/Not registered yet \(needs setup\):\n- Connector load_host/.test(sys) && /"id":"ask_guests"/.test(sys) && !/"ui"/.test(sys));
  assert.strictEqual(seen[0].messages[1].content, 'Review this flow. In particular: Ready for a public page?');
  assert.deepStrictEqual(seen[0].tools.map((t) => t.name), ['get_step_type', 'get_catalog', 'report']);
  assert.ok(/There is no tool \\"add_step/.test(seen[2].messages[seen[2].messages.length - 1].content));
  assert.ok(/findings must be a list/.test(seen[3].messages[seen[3].messages.length - 1].content));
  assert.ok(progress.includes('Read how verify steps work') && progress.includes('Wrote the review'));
  const txt = A.reviewText(r);
  assert.ok(/^Mostly fine/.test(txt) && /1\. \[problem\] No verification on a public page \(ask_visitor\)\n   Anyone can register visits\.\n   Fix: Add a Verify step/.test(txt));
});

test('explain: report text, or a plain answer; JSON mode; failures; and the prompt for any chat assistant', async () => {
  const e1 = await A.reviewFlow({ kind: 'explain', flow: VISIT, check, callModel: scripted([{ tool: 'report', args: { text: 'Purpose\nRegisters visitors.', findings: [{ title: 'ignored' }] } }]) });
  assert.deepStrictEqual([e1.ok, e1.text, e1.findings], [true, 'Purpose\nRegisters visitors.', []]);
  const plain = 'Purpose\nThis flow registers a visitor: who comes, when, and whether they need parking. It then saves the visit.';
  const e2 = await A.reviewFlow({ kind: 'explain', flow: VISIT, callModel: async () => ({ content: plain }) });
  assert.deepStrictEqual([e2.ok, e2.text, e2.calls], [true, plain, 1]);
  const seen = [];
  const js = await A.reviewFlow({ kind: 'review', flow: VISIT, toolMode: 'json', callModel: async (req) => { seen.push(req); return { content: '{"tool": "report", "args": {"text": "Fine.", "findings": []}}' }; } });
  assert.deepStrictEqual([js.ok, js.findings.length, seen[0].tools], [true, 0, null]);
  assert.ok(/Reply with exactly ONE JSON object/.test(seen[0].messages[0].content));
  const talk = await A.reviewFlow({ kind: 'review', flow: VISIT, callModel: async () => ({ content: 'Looks great overall, nothing to add here at all, really a fine flow you have built.' }) });
  assert.ok(!talk.ok && /without a report/.test(talk.error), 'a review needs the report tool');
  const fail = await A.reviewFlow({ kind: 'review', flow: VISIT, callModel: async () => { throw new Error('HTTP 429'); } });
  assert.ok(/HTTP 429/.test(fail.error));
  const pack = A.buildReviewPack({ kind: 'review', flow: VISIT, catalog: {}, problems: [{ level: 'warning', msg: 'W1' }], question: 'Tone?' });
  assert.ok(/Answer in plain text\./.test(pack) && !/call report/.test(pack) && /- warning: W1/.test(pack) && /In particular: Tone\?$/.test(pack));
  assert.ok(/Purpose, How it goes/.test(A.buildReviewPack({ kind: 'explain', flow: VISIT })));
});

// ------------------------------------------------------------------ plan, table columns, house style, removals
test('plan: called first, shown as progress and returned; schema tools only when the designer can read the schema', async () => {
  const seen = [], progress = [];
  const r = await A.run({ mode: 'new', request: 'A form to register visitors, saved into VISITS', check, catalog: CATALOG, onProgress: (e) => progress.push(e),
    listTables: async (q) => [{ name: 'VISITS' }, { name: 'VISITORS_V' }, { name: 'EMP' }].filter((t) => t.name.indexOf(q) >= 0),
    describeTable: async (n) => ({ name: n, pk: ['VISIT_ID'], columns: [{ column: 'VISIT_ID', dataType: 'NUMBER', nullable: 'N' }, { column: 'VISIT_DATE', dataType: 'DATE', nullable: 'N' }, { column: 'CAR_REG', dataType: 'VARCHAR2', length: 12, nullable: 'Y' }] }),
    callModel: scripted([
      { tool: 'plan', args: { steps: [] } },
      { tool: 'plan', args: { steps: ['Ask the visit date', 'Ask the car registration', 'End'] } },
      { tool: 'list_tables', args: { filter: 'visit' } },
      { tool: 'describe_table', args: { name: 'visits' } },
      { tool: 'set_flow', args: { flowId: 'visits', name: 'Visits' } },
      { tool: 'add_step', args: { step: { id: 'done', type: 'end', text: 'Thanks.' } } },
      { tool: 'finish', args: { summary: 'Done.' } }], seen) });
  assert.strictEqual(r.ok, true, r.error);
  assert.deepStrictEqual(r.plan, ['Ask the visit date', 'Ask the car registration', 'End']);
  assert.deepStrictEqual(progress.filter((e) => e.type === 'plan').map((e) => e.steps.length), [3]);
  assert.ok(/steps is empty/.test(seen[1].messages[seen[1].messages.length - 1].content));
  assert.ok(/"tables":\["VISITS","VISITORS_V"\]/.test(seen[3].messages[seen[3].messages.length - 1].content));
  assert.ok(/"column":"CAR_REG","type":"VARCHAR2","length":12/.test(seen[4].messages[seen[4].messages.length - 1].content));
  assert.ok(progress.some((e) => e.text === 'Read the columns of VISITS'));
  const hist = JSON.stringify(A.historyFrom([Object.assign({}, r.round, { outcome: 'kept' })]));
  assert.ok(/Added end step done/.test(hist) && !/Plan:|Looked at|Read the columns/.test(hist), 'plan and lookups are not repeated as history: ' + hist);
  assert.strictEqual(seen[0].tools[0].name, 'plan');
  assert.ok(seen[0].tools.some((t) => t.name === 'describe_table'));
  const sys = seen[0].messages[0].content;
  assert.ok(/- Start with plan:/.test(sys) && /VARCHAR2\(n\) -> text with maxLength n/.test(sys));
  // without the schema
  const seen2 = [];
  await A.run({ mode: 'new', request: 'x', check, callModel: scripted([{ tool: 'describe_table', args: { name: 'EMP' } }], seen2) });
  assert.ok(!seen2[0].tools.some((t) => /table/.test(t.name)) && !/list_tables/.test(seen2[0].messages[0].content));
  assert.ok(/There is no tool \\"describe_table/.test(seen2[1].messages[seen2[1].messages.length - 1].content));
  assert.ok(!/Start with plan/.test(A.buildPromptPack({ mode: 'new', request: 'x' })));
});

test('house style: up to two of the organisation\'s flows go into the prompt, without layout', async () => {
  const seen = [];
  const ex = (id) => ({ name: id, flow: { flowId: id, name: id, start: 'a', nodes: [{ id: 'a', type: 'message', text: 'Hi from ' + id, next: 'b', ui: { x: 1, y: 2 } }, { id: 'b', type: 'end' }] } });
  await A.run({ mode: 'new', request: 'x', check, examples: [ex('first_flow'), ex('second_flow'), ex('third_flow'), { name: 'broken' }], callModel: scripted([], seen) });
  const sys = seen[0].messages[0].content;
  assert.ok(/\n\nHouse style: flows this organisation already uses/.test(sys) && /Do not copy their content/.test(sys));
  assert.ok(/--- first_flow:\n\{/.test(sys) && /Hi from second_flow/.test(sys) && !/third_flow/.test(sys) && !/"ui"/.test(sys));
  assert.ok(/House style/.test(A.buildPromptPack({ mode: 'new', request: 'x', examples: [ex('first_flow')] })));
  const none = []; await A.run({ mode: 'new', request: 'x', check, callModel: scripted([], none) });
  assert.ok(!/House style/.test(none[0].messages[0].content));
});

test('removals: more than two existing steps need the OK; steps it added itself do not count; put back restores links', async () => {
  const steps = [
    { tool: 'add_step', args: { step: { id: 'tmp', type: 'end', text: 'Bye' } } },
    { tool: 'remove_step', args: { id: 'tmp' } },
    { tool: 'remove_step', args: { id: 'ask_host' } },
    { tool: 'remove_step', args: { id: 'ask_date' } },
    { tool: 'remove_step', args: { id: 'ask_region' } },
    { tool: 'connect', args: { from: 'ask_visitor', port: 'next', to: 'ask_region' } },
    { tool: 'finish', args: { summary: 'Shorter.' } }];
  const seen = [];
  const r = await A.run({ mode: 'change', flow: VISIT, request: 'Drop host, date and region', check, callModel: scripted(steps, seen) });
  assert.strictEqual(r.ok, true, r.error);
  assert.deepStrictEqual(r.diff.removed.sort(), ['ask_date', 'ask_host']);
  assert.deepStrictEqual(r.blockedRemovals, ['ask_region']);
  assert.ok(/Removing more than 2 existing steps needs the person's OK/.test(seen[5].messages[seen[5].messages.length - 1].content));
  const all = await A.run({ mode: 'change', flow: VISIT, request: 'same', check, allowRemovals: true,
    callModel: scripted(steps.slice(2, 5).concat([{ tool: 'connect', args: { from: 'ask_visitor', port: 'next', to: 'ask_guests' } }, steps[6]])) });
  assert.deepStrictEqual([all.ok, all.diff.removed.length, all.blockedRemovals.length], [true, 3, 0]);
  // put back: a removed step comes back with the links that are now empty or broken; links that were redone stay
  const now = JSON.parse(JSON.stringify(VISIT));
  now.nodes = now.nodes.filter((n) => n.id !== 'ask_guests' && n.id !== 'load');
  now.nodes.find((n) => n.id === 'ask_region').next = '';
  now.start = 'ask_visitor';
  const g = A.restoreStep(now, VISIT, 'ask_guests');
  assert.deepStrictEqual([g.ok, g.reconnected], [true, ['ask_region.next']]);
  assert.strictEqual(now.nodes.find((n) => n.id === 'ask_region').next, 'ask_guests');
  assert.deepStrictEqual(A.restoreStep(now, VISIT, 'load').reconnected, [], 'start was set again by the person, so it stays');
  assert.ok(/already in the flow/.test(A.restoreStep(now, VISIT, 'load').error));
  assert.ok(/was not in the earlier flow/.test(A.restoreStep(now, VISIT, 'nope').error));
  const m = { nodes: [{ id: 'm', type: 'menu', options: [{ label: 'A', next: 'x' }, { label: 'B', next: 'y' }] }, { id: 'y', type: 'end' }] };
  const mNow = { nodes: [{ id: 'm', type: 'menu', options: [{ label: 'A', next: '' }, { label: 'B', next: 'y' }] }, { id: 'y', type: 'end' }] };
  m.nodes.push({ id: 'x', type: 'end' });
  assert.deepStrictEqual(A.restoreStep(mNow, m, 'x').reconnected, ['m.option:0']);
});

test('the system prompt for a change names the selected steps and has the flow without positions', () => {
  const p = A.systemPrompt({ mode: 'change', flow: { flowId: 'f', start: 'a', nodes: [{ id: 'a', type: 'end', text: 'Bye', ui: { x: 1, y: 2 } }] }, focus: ['a'], catalog: { connectors: null } });
  assert.ok(/CHANGING an existing flow/.test(p) && /selected these steps; change them, and others only where needed: a/.test(p));
  assert.ok(/"text":"Bye"/.test(p) && !/"ui"/.test(p));
  assert.ok(/Connectors: not known here/.test(p));
});

test('JSON mode: one JSON object per reply, results come back as user messages', async () => {
  const steps = [
    'I will add the end first.\n```json\n{"tool": "add_step", "args": {"step": {"id": "bye", "type": "end", "text": "Bye"}}}\n```',
    '{"tool": "set_flow", "args": {"flowId": "tiny", "start": "bye"}}',
    'no json here',
    '{"tool": "finish", "args": {"summary": "One End step."}}'
  ];
  let i = 0;
  const seen = [];
  const r = await A.run({ request: 'x', mode: 'new', toolMode: 'json', catalog: {}, check, callModel: async (req) => { seen.push(JSON.parse(JSON.stringify(req))); return { content: steps[i++] }; } });
  assert.strictEqual(r.ok, true, r.error);
  assert.strictEqual(seen[0].tools, null);
  assert.ok(/Reply with exactly ONE JSON object/.test(seen[0].messages[0].content));
  assert.ok(/^Result of add_step: \{"ok":true/.test(seen[1].messages[seen[1].messages.length - 1].content));
  assert.ok(/Reply with one JSON object only/.test(seen[3].messages[seen[3].messages.length - 1].content));
});

test('limits: a model that never finishes stops after maxCalls; one that only talks stops after the nudges', async () => {
  const loop = await A.run({ request: 'x', mode: 'new', check, limits: { maxCalls: 5 }, callModel: async () => ({ tool_calls: [{ id: 'a', function: { name: 'get_flow', arguments: '{}' } }] }) });
  assert.strictEqual(loop.ok, false);
  assert.strictEqual(loop.calls, 5);
  assert.ok(/all 5 calls/.test(loop.error));
  const talk = await A.run({ request: 'x', mode: 'new', check, callModel: async () => ({ content: 'Sure! Here is my plan.' }) });
  assert.ok(/stopped without finishing/.test(talk.error) && talk.calls === 3);
  const fail = await A.run({ request: 'x', mode: 'new', check, callModel: async () => { throw new Error('HTTP 401'); } });
  assert.ok(/model call failed: HTTP 401/.test(fail.error));
  const signal = { aborted: true };
  assert.strictEqual((await A.run({ request: 'x', mode: 'new', check, signal, callModel: async () => ({}) })).error, 'Stopped.');
});

test('without a model: the prompt pack has the request, catalog and examples; the pasted answer is read back', () => {
  const pack = A.buildPromptPack({ request: 'A leave form', mode: 'new', catalog: CATALOG });
  assert.ok(/The request:\nA leave form/.test(pack) && /save_leave/.test(pack) && /"ask_amount"/.test(pack));
  assert.ok(!/get_step_type/.test(pack) && !/ONLY through the tools/.test(pack));
  const answer = 'Here you go:\n```json\n' + JSON.stringify({ flow: { flowId: 'x', start: 'a', nodes: [{ id: 'a', type: 'end', text: 'Hi', ui: { x: 5 } }] },
    summary: 'Tiny.', needsSetup: [{ kind: 'connectors', id: 'c1' }] }) + '\n```\nHope it helps!';
  const p = A.parsePasted(answer);
  assert.deepStrictEqual([p.flow.flowId, p.summary, p.needsSetup.length, p.flow.nodes[0].ui, typeof p.flow.bindings], ['x', 'Tiny.', 1, undefined, 'object']);
  assert.strictEqual(A.parsePasted('{"flowId":"y","start":"a","nodes":[{"id":"a","type":"end"}]}').flow.flowId, 'y');
  assert.throws(() => A.parsePasted('no json'), /No JSON found/);
  assert.throws(() => A.parsePasted('{"nodes":[{"id":"a","type":"robot"}]}'), /known type/);
});

test('every step type has an example whose ports fit the type, and the designer\'s types are all covered', () => {
  Object.keys(A.STEP_TYPES).forEach((t) => {
    const ex = A.STEP_TYPES[t].example;
    assert.strictEqual(ex.type, t);
    A.portsOf(ex).forEach(([k]) => {
      const base = k.split(':')[0];
      assert.ok(A.STEP_TYPES[t].ports.some((p) => p.split(':')[0] === base), t + ' example uses port ' + k);
    });
  });
  const src = require('fs').readFileSync(require('path').join(__dirname, '../designer/designer.js'), 'utf8');
  const block = src.slice(src.indexOf('const TYPES = {'), src.indexOf('\n  };', src.indexOf('const TYPES = {')));
  const types = (block.match(/^ {4}([a-zA-Z]+): +\{ label: '/gm) || []).map((l) => l.trim().split(':')[0]);
  assert.ok(types.length > 20);
  types.forEach((t) => assert.ok(A.STEP_TYPES[t], 'the assistant knows ' + t));
});

(async () => {
  for (const [name, fn] of queue) {
    try { await fn(); passed++; console.log('ok   ' + name); } catch (e) { console.log('FAIL ' + name + '\n     ' + (e && e.stack || e)); process.exitCode = 1; }
  }
  console.log(passed + '/' + queue.length + ' passed');
})();
