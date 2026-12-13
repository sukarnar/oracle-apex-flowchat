// Owner: Sukarna Chinchod
// Run: node tests/understand.test.js
// The Understand node: one open answer fills several questions through a (mock) model; every value is
// parsed and checked like a typed answer, filled questions are skipped, the rest are asked.
const assert = require('assert');
const FC = require('../widget/flowchat-engine.js');

let passed = 0;
const queue = [];
function test(name, fn) { queue.push([name, fn]); }
const texts = (t) => t.messages.map((m) => m.text || '').join(' | ');

const flow = (extra) => ({
  flowId: 'leave', start: 'describe',
  nodes: [
    Object.assign({ id: 'describe', type: 'understand', provider: 'llm', prompt: 'Tell me about your leave.',
                    fields: ['ask_type', 'ask_days', 'ask_from', 'ask_reason'], next: 'ask_type' }, extra || {}),
    { id: 'ask_type', type: 'ask', slot: 'leave_type', label: 'Leave type', prompt: 'Which type?',
      input: { kind: 'choice', options: [{ value: 'ANNUAL', label: 'Annual leave' }, { value: 'SICK', label: 'Sick leave' }] }, next: 'ask_days' },
    { id: 'ask_days', type: 'ask', slot: 'days', label: 'Days', prompt: 'How many days?', input: { kind: 'number', min: 1, max: 20 }, next: 'ask_from' },
    { id: 'ask_from', type: 'ask', slot: 'start_date', label: 'From', prompt: 'From which date?', input: { kind: 'date' }, next: 'ask_reason' },
    { id: 'ask_reason', type: 'ask', slot: 'reason', label: 'Reason', prompt: 'Any reason to note?', input: { kind: 'text', required: false }, next: 'ask_pin' },
    { id: 'ask_pin', type: 'ask', slot: 'pin', label: 'PIN', prompt: 'Your PIN?', redact: true, next: 'review' },
    { id: 'review', type: 'summary', text: 'Check:', next: 'done' },
    { id: 'done', type: 'end', text: 'Saved.' }
  ]
});
function engine(reply, extra, seen) {
  return FC.createEngine({ flows: [flow(extra)], aiProviders: { llm: (req) => {
    if (seen) seen.push(req);
    if (reply instanceof Error) throw reply;
    return { choices: [{ message: { role: 'assistant', content: typeof reply === 'string' ? reply : JSON.stringify(reply) } }],
             usage: { prompt_tokens: 200, completion_tokens: 15 } };
  } } });
}

test('fills what the answer states, skips those questions, asks the rest', async () => {
  const seen = [];
  const eng = engine({ leave_type: 'Annual leave', days: 3, start_date: '2026-12-14' }, null, seen);
  let t = await eng.start('leave', {});
  assert.strictEqual(t.await.nodeId, 'describe');
  assert.strictEqual(t.await.input.required, false);
  t = await eng.input(t.sessionId, { value: '3 days annual leave from next Monday' });
  assert.strictEqual(t.await.nodeId, 'ask_reason', 'type, days and date were filled');
  assert.ok(/Got it\. Leave type: Annual leave · Days: 3 · From: 2026-12-14/.test(texts(t)), texts(t));
  const st = eng.getState(t.sessionId);
  assert.deepStrictEqual([st.slots.leave_type, st.slots.days, st.slots.start_date], ['ANNUAL', 3, '2026-12-14']);
  // what the model was told
  const sys = seen[0].messages[0].content;
  assert.ok(/Today is \d{4}-\d{2}-\d{2} \(\w+day\)/.test(sys));
  assert.ok(/leave_type: Leave type.*"ANNUAL" \(Annual leave\)/.test(sys), sys);
  assert.ok(/days: Days.*a number/.test(sys));
  assert.ok(!/pin/.test(sys), 'hidden answers are never offered');
  assert.strictEqual(seen[0].messages[1].content, '3 days annual leave from next Monday');
  assert.strictEqual(st.usage.describe.calls, 1);
  assert.strictEqual(st.usage.describe.in, 200);
});

test('values that fail the normal checks are dropped and asked', async () => {
  const eng = engine({ leave_type: 'HOLIDAY', days: 45, start_date: 'next monday' });
  let t = await eng.start('leave', {});
  t = await eng.input(t.sessionId, { value: 'holiday for 45 days' });
  assert.strictEqual(t.await.nodeId, 'ask_type', 'nothing valid: start with the first question');
  assert.ok(!/Got it/.test(texts(t)));
  const st = eng.getState(t.sessionId);
  assert.strictEqual(st.slots.days, undefined, 'over the max of 20');
});

test('a failing model or a reply that is not JSON fills nothing; the questions are asked', async () => {
  for (const reply of [new Error('HTTP 500'), 'Sure! Here you go.']) {
    const eng = engine(reply);
    let t = await eng.start('leave', {});
    t = await eng.input(t.sessionId, { value: '2 days sick leave' });
    assert.strictEqual(t.await.nodeId, 'ask_type');
    assert.strictEqual(t.status, 'in_progress');
  }
});

test('an empty answer skips the step without calling the model', async () => {
  const seen = [];
  const eng = engine({ days: 2 }, null, seen);
  let t = await eng.start('leave', {});
  t = await eng.input(t.sessionId, { value: '' });
  assert.strictEqual(t.await.nodeId, 'ask_type');
  assert.strictEqual(seen.length, 0);
});

test('Edit on the summary changes a filled answer; the step is not asked again', async () => {
  const seen = [];
  const eng = engine({ leave_type: 'SICK', days: 2, start_date: '2026-12-10', reason: 'flu' }, null, seen);
  let t = await eng.start('leave', {});
  t = await eng.input(t.sessionId, { value: '2 days sick from 10 Dec, flu' });
  assert.strictEqual(t.await.nodeId, 'ask_pin');
  t = await eng.input(t.sessionId, { value: '1234' });
  assert.strictEqual(t.await.type, 'summary');
  t = await eng.input(t.sessionId, { command: 'edit', slot: 'days' });
  assert.strictEqual(t.await.nodeId, 'ask_days');
  t = await eng.input(t.sessionId, { value: '3' });
  assert.strictEqual(t.await.type, 'summary', 'replay skips the Understand step and the filled questions');
  assert.strictEqual(eng.getState(t.sessionId).slots.days, 3);
  assert.strictEqual(seen.length, 1, 'the model is not called again');
});

test('Back from the first question returns to the Understand step', async () => {
  const eng = engine({ days: 2 });
  let t = await eng.start('leave', {});
  t = await eng.input(t.sessionId, { value: 'two days' });
  assert.strictEqual(t.await.nodeId, 'ask_type');
  t = await eng.input(t.sessionId, { command: 'back' });
  assert.strictEqual(t.await.nodeId, 'describe');
});

test('options: no "fields" means every Ask; confirm: false says nothing; slot keeps the text', async () => {
  const seen = [];
  const eng = engine({ days: 2, pin: '9999' }, { fields: undefined, confirm: false, slot: 'request_text' }, seen);
  let t = await eng.start('leave', {});
  t = await eng.input(t.sessionId, { value: 'two days' });
  assert.ok(/reason: Reason/.test(seen[0].messages[0].content));
  assert.ok(!/Got it/.test(texts(t)));
  const st = eng.getState(t.sessionId);
  assert.strictEqual(st.slots.request_text, 'two days');
  assert.strictEqual(st.slots.pin, undefined, 'a hidden answer is never filled, even if the model sends it');
});

test('the typed text is masked in logs when a question it fills is PII', async () => {
  const logs = [];
  const f = flow(); f.piiSlots = ['reason'];
  const eng = FC.createEngine({ flows: [f], onDebug: (e) => logs.push(e),
    aiProviders: { llm: () => ({ choices: [{ message: { content: '{"days": 2}' } }] }) } });
  let t = await eng.start('leave', {});
  t = await eng.input(t.sessionId, { value: 'two days because of my divorce' });
  assert.ok(logs.some((e) => e.event === 'input' && e.node === 'describe'), 'the input was logged');
  assert.ok(!JSON.stringify(logs).includes('divorce'), 'the sentence is not in the log');
});

(async () => {
  for (const [name, fn] of queue) {
    try { await fn(); passed++; console.log('  ok  ' + name); }
    catch (e) { console.error('  FAIL ' + name + '\n       ' + (e.stack || e.message)); process.exitCode = 1; }
  }
  console.log(passed + ' passed');
})();
