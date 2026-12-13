// Owner: Sukarna Chinchod
// Run: node tests/chat-uploads.test.js
// Chat step, phase 3: files attached in the chat (limits, read at once, searched and cited, the
// scanned-PDF message, removed on restart), totals over data sources (summarise_, row filters,
// groupable / aggregatable / masked fields) and the per-step figures kept for Activity.
const assert = require('assert');
const FC = require('../widget/flowchat-engine.js');
const SAMPLE = require('../designer/sample-knowledge.js');

let passed = 0;
const queue = [];
function test(name, fn) { queue.push([name, fn]); }
const b64 = (s) => Buffer.from(s, 'utf8').toString('base64');
const last = (t) => t.messages[t.messages.length - 1];

const loans = () => FC.createMemorySource({
  key: 'id',
  fields: { id: {}, status: { groupable: true }, purpose: { groupable: true }, amount: { searchable: false, aggregatable: true },
            account: { searchable: false, mask: 'last4', aggregatable: true, groupable: true } },
  rows: [
    { id: 1, status: 'NEW', purpose: 'CAR', amount: 5000, account: 'GB1', owner: 'JANE' },
    { id: 2, status: 'APPROVED', purpose: 'HOME', amount: 9000, account: 'GB2', owner: 'JANE' },
    { id: 3, status: 'NEW', purpose: 'HOME', amount: 1000, account: 'GB3', owner: 'JANE' },
    { id: 4, status: 'NEW', purpose: 'CAR', amount: 99999, account: 'GB4', owner: 'RAJ' }
  ],
  rowFilter: (row, ctx) => row.owner === (ctx.user || 'JANE')
});

function engine(script, opt) {
  opt = opt || {};
  const seen = [];
  let i = 0;
  const call = (req) => {
    if (req.purpose === 'chatSummary') return { content: 'SUMMARY' };
    seen.push(JSON.parse(JSON.stringify(req)));
    const s = script[i++];
    if (s === undefined) throw new Error('script ended');
    if (typeof s === 'string') return { content: s };
    return { content: null, tool_calls: [{ id: 'c' + i, type: 'function', function: { name: s.tool, arguments: JSON.stringify(s.args || {}) } }] };
  };
  const kb = opt.kb === undefined ? FC.createMemoryKnowledge(SAMPLE) : opt.kb;
  const node = Object.assign({ id: 'chat', type: 'chat', provider: 'llm',
    knowledge: { uploads: { enabled: true, maxFiles: 2, maxSizeKb: 1, accept: '.txt,.md,.pdf' } },
    data: [{ source: 'loans', allow: ['search', 'summarise'] }], exits: [{ name: 'hr', description: 'talk to HR', next: 'hr' }],
    next: 'end', onError: 'end' }, opt.node || {});
  const eng = FC.createEngine({
    flows: [{ flowId: 'f', start: 'chat', nodes: [node, { id: 'hr', type: 'end', text: 'HR' }, { id: 'end', type: 'end', text: 'Bye' }] }],
    appUser: 'JANE', dataSources: { loans: loans() }, knowledge: kb || undefined,
    aiProviders: { llm: { call, toolMode: 'native', internal: true } }
  });
  return { eng, seen, kb };
}
const upload = (eng, sid, name, text, mime) => eng.input(sid, { command: 'upload', file: { name, mimeType: mime || 'text/plain', data: b64(text) } });

test('the chat offers an attach button with its limits', async () => {
  const { eng } = engine([]);
  const t = await eng.start('f', {});
  assert.deepStrictEqual(t.await.attach, { accept: '.txt,.md,.pdf', maxSizeKb: 1, left: 2, files: [] });
});

test('an attached text file is read, searched with the next question and cited', async () => {
  const { eng, seen } = engine(['The notice period is 3 months [S1].']);
  let t = await eng.start('f', {});
  t = await upload(eng, t.sessionId, 'contract.txt', '# Notice period\nEither side may end the contract with 3 months notice in writing.');
  assert.ok(/I've read \*\*contract\.txt\*\*/.test(last(t).text), last(t).text);
  assert.strictEqual(t.await.attach.left, 1);
  assert.deepStrictEqual(t.await.attach.files, ['contract.txt']);
  t = await eng.input(t.sessionId, { value: 'What is the notice period?' });
  const sys = seen[0].messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n');
  assert.ok(/files the user attaches in this chat \(contract\.txt\)/.test(sys));
  assert.ok(/\[S1\] contract\.txt > Notice period\n.*3 months notice/.test(sys), sys);
  const m = t.messages.find((x) => x.citations);
  assert.strictEqual(m.text, 'The notice period is 3 months [1].');
  assert.deepStrictEqual([m.citations[0].title, m.citations[0].heading, m.citations[0].collection], ['contract.txt', 'Notice period', null]);
  const cs = eng.getState(t.sessionId).chatStats.chat;
  assert.strictEqual(cs.uploads, 1);
  assert.strictEqual(cs.docs['contract.txt'], 1);
});

test('limits: type, size and number of files; nothing is stored for a refused file', async () => {
  const { eng } = engine([]);
  let t = await eng.start('f', {});
  t = await upload(eng, t.sessionId, 'virus.exe', 'x');
  assert.ok(/Please attach one of these file types/.test(last(t).text), last(t).text);
  t = await upload(eng, t.sessionId, 'big.txt', 'x'.repeat(2000));
  assert.ok(/too big/.test(last(t).text), last(t).text);
  t = await upload(eng, t.sessionId, 'a.txt', 'alpha beta');
  t = await upload(eng, t.sessionId, 'b.md', 'gamma delta');
  t = await upload(eng, t.sessionId, 'c.md', 'epsilon');
  assert.strictEqual(last(t).text, 'You can attach up to 2 files in this chat.');
  assert.strictEqual(t.await.attach.left, 0);
  const st = eng.getState(t.sessionId);
  assert.strictEqual(st.chat.chat.uploads.length, 2);
  assert.strictEqual(st.chatStats.chat.uploadsFailed, 2);
});

test('a PDF without text fails with the scanned-PDF message and is not kept', async () => {
  const { eng } = engine([]);
  let t = await eng.start('f', {});
  t = await upload(eng, t.sessionId, 'scan.pdf', '%PDF-1.4 binary', 'application/pdf');
  assert.strictEqual(last(t).type, 'error');
  assert.strictEqual(last(t).text, "I couldn't read scan.pdf: No text found in this file. A scanned PDF needs OCR before it can be used.");
  assert.strictEqual(t.await.attach.left, 2);
  assert.strictEqual(eng.getState(t.sessionId).chatStats.chat.uploadsFailed, 1);
});

test('uploads are this conversation\'s only, and are removed on restart', async () => {
  const { eng, kb } = engine([]);
  let a = await eng.start('f', {});
  const b = await eng.start('f', {});
  a = await upload(eng, a.sessionId, 'secret.txt', 'The launch code word is pineapple.');
  assert.strictEqual(kb.search({ query: 'launch code pineapple', uploads: true, sessionId: b.sessionId, minScore: 0 }).length, 0);
  assert.strictEqual(kb.search({ query: 'launch code pineapple', uploads: true, sessionId: a.sessionId, minScore: 0 }).length, 1);
  await eng.input(a.sessionId, { command: 'restart' });
  assert.strictEqual(kb.search({ query: 'launch code pineapple', uploads: true, sessionId: a.sessionId, minScore: 0 }).length, 0);
});

test('a chat without uploads refuses files and has no attach button; no ingest means no reading', async () => {
  const { eng } = engine([], { node: { knowledge: { collections: ['sample_policies'] } } });
  let t = await eng.start('f', {});
  assert.strictEqual(t.await.attach, undefined);
  t = await upload(eng, t.sessionId, 'a.txt', 'x');
  assert.strictEqual(last(t).text, 'This chat does not take files.');
  const r = engine([], { kb: { search: () => [] } });
  let u = await r.eng.start('f', {});
  u = await upload(r.eng, u.sessionId, 'a.txt', 'x');
  assert.strictEqual(last(u).text, 'Files cannot be read here.');
});

test('summarise_: counts and totals per group, with the row filter applied', async () => {
  const { eng, seen } = engine([{ tool: 'summarise_loans', args: { fn: 'sum', measure: 'amount', groupBy: 'purpose' } },
                                { tool: 'summarise_loans', args: { fn: 'count', filters: [{ field: 'status', value: 'NEW' }] } }, 'You have 3 loans.']);
  let t = await eng.start('f', {});
  t = await eng.input(t.sessionId, { value: 'How much did I borrow per purpose?' });
  const tools = seen[seen.length - 1].messages.filter((m) => m.role === 'tool').map((m) => JSON.parse(m.content));
  assert.deepStrictEqual(tools[0].groups, [{ group: 'HOME', value: 10000, count: 2 }, { group: 'CAR', value: 5000, count: 1 }]);   // RAJ's 99999 is filtered out
  assert.deepStrictEqual(tools[1].groups, [{ value: 2, count: 2 }]);
  const def = seen[0].tools.find((d) => (d.function || d).name === 'summarise_loans');
  const p = (def.function || def).parameters.properties;
  assert.deepStrictEqual(p.measure.enum, ['amount']);                 // account is masked
  assert.deepStrictEqual(p.groupBy.enum, ['status', 'purpose']);
});

test('summarise_: masked or unmarked fields are refused; only when allowed', async () => {
  const { eng, seen } = engine([{ tool: 'summarise_loans', args: { fn: 'sum', measure: 'account' } },
                                { tool: 'summarise_loans', args: { fn: 'count', groupBy: 'id' } }, 'Sorry.']);
  let t = await eng.start('f', {});
  t = await eng.input(t.sessionId, { value: 'Total?' });
  const tools = seen[seen.length - 1].messages.filter((m) => m.role === 'tool').map((m) => JSON.parse(m.content));
  assert.ok(/measure must be/.test(tools[0].error));
  assert.ok(/groupBy must be/.test(tools[1].error));
  const r = engine([], { node: { data: [{ source: 'loans', allow: ['search'] }] } });
  await r.eng.start('f', {});
  const t2 = await r.eng.start('f', {});
  assert.ok(t2);
});

test('figures for Activity: turns, answers, ratings, exits', async () => {
  const { eng } = engine(["I don't know.", 'Fine.', { tool: 'use_exit', args: { exit: 'hr' } }], { node: { knowledge: { collections: ['sample_policies'] } } });
  let t = await eng.start('f', {});
  t = await eng.input(t.sessionId, { value: 'What is the meaning of life?' });
  t = await eng.input(t.sessionId, { command: 'feedback', node: 'chat', turn: 1, rating: 'down' });
  t = await eng.input(t.sessionId, { command: 'feedback', node: 'chat', turn: 1, rating: 'up' });
  t = await eng.input(t.sessionId, { value: 'And the weather?' });
  t = await eng.input(t.sessionId, { value: 'Talk to HR please' });
  const cs = eng.getState(t.sessionId).chatStats.chat;
  assert.deepStrictEqual({ turns: cs.turns, cited: cs.cited, uncited: cs.uncited, unknown: cs.unknown, up: cs.up, down: cs.down, exits: cs.exits },
    { turns: 3, cited: 0, uncited: 1, unknown: 1, up: 1, down: 0, exits: { hr: 1 } });
});

(async () => {
  for (const [name, fn] of queue) {
    try { await fn(); passed++; } catch (e) { console.error('FAIL ' + name + '\n', e); process.exitCode = 1; }
  }
  console.log(passed + ' passed');
})();
