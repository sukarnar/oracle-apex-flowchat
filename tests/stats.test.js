// Owner: Sukarna Chinchod
// Run: node tests/stats.test.js
// Conversation statistics (designer/flowchat-stats.js) and the agent usage the engine keeps in the
// session state (FC_ENGINE.ag_usage mirrors it).
const assert = require('assert');
const S = require('../designer/flowchat-stats.js');
const FC = require('../widget/flowchat-engine.js');

let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { console.error('  FAIL ' + name + '\n       ' + (e.stack || e.message)); process.exitCode = 1; }
}
const NOW = Date.parse('2026-12-09T12:00:00Z');
const at = (minAgo) => new Date(NOW - minAgo * 60000).toISOString();
const sessions = [
  { id: 'a', v: 2, status: 'completed', c: at(100), u: at(96), node: 'done' },             // 4 min
  { id: 'b', v: 2, status: 'completed', c: at(200), u: at(198), node: 'done',               // 2 min
    usage: { helper: { calls: 3, ms: 3000, tools: 2, in: 900, out: 120 } } },
  { id: 'c', v: 2, status: 'in_progress', c: at(300), u: at(290), node: 'amount' },        // abandoned (idle 290 min)
  { id: 'd', v: 1, status: 'in_progress', c: at(20), u: at(5), node: 'amount' },           // active
  { id: 'e', v: 1, status: 'failed', c: at(60), u: at(59), node: 'save',
    usage: { helper: { calls: 1, ms: 1000, tools: 0, in: 300, out: 40 } } },
  { id: 'f', v: 1, status: 'in_progress', c: '2026-12-07T09:00:00Z', u: '2026-12-07T09:01:00Z', node: 'email' }
];
const nodes = [{ node: 'email', sessions: 6, answers: 7, medSecs: 12 }, { node: 'amount', sessions: 5, answers: 5, medSecs: 40 },
               { node: 'done', sessions: 2, answers: 0, medSecs: null }];

test('outcome: completed, failed, abandoned after 30 idle minutes, else active', () => {
  assert.strictEqual(S.outcome(sessions[0], NOW), 'completed');
  assert.strictEqual(S.outcome(sessions[4], NOW), 'failed');
  assert.strictEqual(S.outcome(sessions[2], NOW), 'abandoned');
  assert.strictEqual(S.outcome(sessions[3], NOW), 'active');
  assert.strictEqual(S.outcome({ status: 'in_progress', u: at(10) }, NOW, 5), 'abandoned');
});

test('summarize: outcomes, completion rate of finished conversations, median time', () => {
  const s = S.summarize({ sessions, nodes, now: NOW });
  assert.deepStrictEqual(s.outcomes, { completed: 2, failed: 1, abandoned: 2, active: 1 });
  assert.strictEqual(s.total, 6);
  assert.strictEqual(s.completionRate, 2 / 5, 'the active one is not counted yet');
  assert.strictEqual(s.medianSecs, 180);
});

test('summarize: drop-off by the step people stopped at', () => {
  const s = S.summarize({ sessions, nodes, now: NOW });
  assert.deepStrictEqual(s.dropOff.map((d) => [d.node, d.count]), [['amount', 1], ['email', 1], ['save', 1]]);
  assert.strictEqual(s.dropOff.find((d) => d.node === 'save').failed, 1);
  assert.strictEqual(s.dropOff[0].share, 1 / 3);
});

test('summarize: slow steps, by version, by day', () => {
  const s = S.summarize({ sessions, nodes, now: NOW });
  assert.deepStrictEqual(s.steps.map((x) => x.node), ['amount', 'email'], 'slowest first; steps without answers left out');
  assert.strictEqual(s.steps[1].perSession, 7 / 6);
  assert.deepStrictEqual(s.byVersion.map((v) => [v.version, v.total, v.completed]), [[2, 3, 2], [1, 3, 0]]);
  assert.strictEqual(s.byVersion[0].completionRate, 2 / 3);
  assert.deepStrictEqual(s.byDay.map((d) => d.day), ['2026-12-07', '2026-12-09']);
  assert.deepStrictEqual(S.canvasBadges(s).amount, { reached: 5, dropped: 1 });
  assert.deepStrictEqual(S.canvasBadges(s).save, { reached: 0, dropped: 1 });
});

test('summarize: agent usage per agent step', () => {
  const s = S.summarize({ sessions, nodes, now: NOW });
  assert.deepStrictEqual(s.agents, [{ node: 'helper', sessions: 2, calls: 4, ms: 4000, tools: 2, in: 1200, out: 160, avgMs: 1000, callsPerSession: 2 }]);
});

test('summarize: empty', () => {
  const s = S.summarize({ sessions: [], nodes: [], now: NOW });
  assert.strictEqual(s.completionRate, null);
  assert.strictEqual(s.medianSecs, null);
  assert.deepStrictEqual(s.dropOff, []);
});

test('formatting', () => {
  assert.strictEqual(S.fmtSecs(42), '42 s');
  assert.strictEqual(S.fmtSecs(120), '2 min');
  assert.strictEqual(S.fmtSecs(125), '2 min 5 s');
  assert.strictEqual(S.fmtSecs(3700), '1 h 2 min');
  assert.strictEqual(S.fmtSecs(null), '–');
  assert.strictEqual(S.fmtPct(0.4), '40%');
  assert.strictEqual(S.fmtNum(12345), '12,345');
});

test('engine: agent usage is kept in the session state, per agent step', async () => {
  const flow = { flowId: 'q', start: 'helper', nodes: [
    { id: 'helper', type: 'agent', provider: 'llm', goal: 'Answer.', tools: ['lookup'], outputs: [{ name: 'answer', label: 'Answer' }], next: 'done' },
    { id: 'done', type: 'end', text: 'Bye.' }] };
  const steps = [
    { choices: [{ message: { role: 'assistant', content: null, tool_calls: [{ id: 't1', type: 'function', function: { name: 'lookup', arguments: '{}' } }] } }],
      usage: { prompt_tokens: 100, completion_tokens: 10 } },
    { choices: [{ message: { role: 'assistant', content: null, tool_calls: [{ id: 't2', type: 'function', function: { name: 'finish', arguments: '{"fields":{"answer":"42"}}' } }] } }],
      usage: { prompt_tokens: 150, completion_tokens: 20 } }
  ];
  let i = 0;
  const eng = FC.createEngine({ flows: [flow], aiProviders: { llm: () => steps[i++] },
    aiTools: { lookup: { description: 'Look up', type: 'connector', target: 'look', parameters: { type: 'object', properties: {} } } },
    connectors: { look: () => ({ ok: true }) } });
  const t = await eng.start('q', {});
  const u = eng.getState(t.sessionId).usage.helper;
  assert.strictEqual(u.calls, 2);
  assert.strictEqual(u.tools, 2);
  assert.strictEqual(u.in, 250);
  assert.strictEqual(u.out, 30);
  assert.ok(u.ms >= 0);
});

test('chat figures: per Chat step, with usage, shares, exits and the most cited documents', () => {
  const sessions = [
    { id: 'a', v: 1, status: 'completed', c: '2026-12-01T10:00:00Z', u: '2026-12-01T10:05:00Z', usage: { chat: { calls: 3, in: 900, out: 60 } },
      chat: { chat: { turns: 2, cited: 1, uncited: 0, unknown: 1, up: 1, down: 0, exits: { '(done)': 1 }, uploads: 1, uploadsFailed: 0, docs: { 'Leave policy': 1 } } } },
    { id: 'b', v: 1, status: 'completed', c: '2026-12-02T10:00:00Z', u: '2026-12-02T10:05:00Z', usage: { chat: { calls: 2, in: 500, out: 40 }, helper: { calls: 1 } },
      chat: { chat: { turns: 2, cited: 2, uncited: 0, unknown: 0, up: 0, down: 1, exits: { hr: 1 }, uploads: 0, uploadsFailed: 1, docs: { 'Leave policy': 1, Travel: 1 } } } }
  ];
  const s = S.summarize({ sessions, nodes: [], now: Date.parse('2026-12-03T00:00:00Z') });
  assert.strictEqual(s.chats.length, 1);
  const c = s.chats[0];
  assert.deepStrictEqual([c.sessions, c.turns, c.calls, c.in, c.out, c.up, c.down, c.uploads, c.uploadsFailed], [2, 4, 5, 1400, 100, 1, 1, 1, 1]);
  assert.strictEqual(c.citedShare, 0.75);
  assert.strictEqual(c.unknownShare, 0.25);
  assert.deepStrictEqual(c.docs[0], { title: 'Leave policy', count: 2 });
  assert.deepStrictEqual(c.exits.map((e) => e.exit).sort(), ['(done)', 'hr']);
  assert.deepStrictEqual(s.agents.map((a) => a.node), ['helper']);   // the chat is not listed again as an agent
});

setTimeout(() => console.log(passed + ' passed'), 200);
