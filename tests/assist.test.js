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

test('changing a flow: edits, connections, removed steps, unchanged layout, new steps placed below their predecessor', async () => {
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
  const from = r.draft.nodes.find((n) => n.id === 'ask_from'), cond = r.draft.nodes.find((n) => n.id === 'long');
  assert.strictEqual(cond.ui.y, from.ui.y + 155);   // below ask_from; moved right because review already sits there
  assert.strictEqual(cond.ui.x, from.ui.x + 300);
  assert.deepStrictEqual(r.draft.nodes.find((n) => n.id === 'review').ui, before.nodes.find((n) => n.id === 'review').ui);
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
