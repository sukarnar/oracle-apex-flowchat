// Owner: Sukarna Chinchod
// Run: node tests/expense-chat.test.js
// The chat demo sample (flows/expense_chat.json): its own Test script (testScript) run against the same
// sample claims as the designer and db/29_seed_expense_chat.sql. Totals by category, a cited policy answer,
// an attached receipt, then the new_claim exit into the claim form, whose filled-in questions are skipped.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const FC = require('../widget/flowchat-engine.js');
const SAMPLE = require('../designer/sample-knowledge.js');

const FLOW = JSON.parse(fs.readFileSync(path.join(__dirname, '../flows/expense_chat.json'), 'utf8'));
const CHAT = FLOW.nodes.find((n) => n.id === 'chat');
let passed = 0;
const queue = [];
function test(name, fn) { queue.push([name, fn]); }
const b64 = (s) => Buffer.from(s, 'utf8').toString('base64');

// The sample claims of the designer catalog (designer/designer.js DEFAULT_CATALOG.my_expenses) and the SQL seed.
function claims() {
  const rows = [
    ['EXP-26-0101', '2026-09-08', 'TRAVEL', 'City Rail', 189.9, 'PAID'], ['EXP-26-0102', '2026-09-09', 'HOTEL', 'Hotel Am Markt', 262, 'PAID'],
    ['EXP-26-0103', '2026-09-09', 'MEALS', 'Bistro Nord', 38.2, 'PAID'], ['EXP-26-0117', '2026-10-14', 'MILEAGE', 'Own car, 180 km', 54, 'APPROVED'],
    ['EXP-26-0124', '2026-11-03', 'HOTEL', 'Harbour Inn', 150, 'SUBMITTED'], ['EXP-26-0125', '2026-11-04', 'MEALS', 'Cafe Lumen', 58.1, 'SUBMITTED'],
    ['EXP-26-0126', '2026-11-04', 'TRAVEL', 'Blue Cab', 96.5, 'SUBMITTED']
  ].map((r, i) => ({ id: i + 1, reference: r[0], claim_date: r[1], category: r[2], merchant: r[3], amount: r[4], status: r[5], employee: 'DEMO_SAMPLE' }));
  rows.push({ id: 99, reference: 'EXP-26-0999', claim_date: '2026-11-05', category: 'HOTEL', merchant: 'Someone else', amount: 5000, status: 'PAID', employee: 'RAJ' });
  return FC.createMemorySource({
    key: 'id',
    fields: { reference: {}, claim_date: {}, category: { groupable: true }, merchant: {}, amount: { aggregatable: true }, status: { groupable: true } },
    rows,
    // upper(t.employee) in (upper(:APP_USER), 'DEMO_SAMPLE')
    rowFilter: (row, ctx) => row.employee === 'DEMO_SAMPLE' || row.employee === String(ctx.user || '').toUpperCase()
  });
}

function engine() {
  const seen = [], results = [];
  let i = 0, saved = null;
  const script = CHAT.testScript;
  const call = (req) => {
    if (req.purpose === 'chatSummary') return { content: 'The user asked about totals and the meal allowance, then started a claim.' };
    seen.push(JSON.parse(JSON.stringify(req)));
    req.messages.filter((m) => m.role === 'tool').forEach((m) => results.push(m.content));
    const s = script[i++];
    if (!s) throw new Error('script ended');
    if (s.tool) return { content: null, tool_calls: [{ id: 'c' + i, type: 'function', function: { name: s.tool, arguments: JSON.stringify(s.args || {}) } }] };
    return { content: s.reply };
  };
  const eng = FC.createEngine({
    flows: [FLOW], appUser: 'jane', dataSources: { my_expenses: claims() },
    knowledge: FC.createMemoryKnowledge(SAMPLE),
    aiProviders: { corp_llm: { call, toolMode: 'native', internal: true } },
    connectors: { save_expense_claim: (p) => { saved = p.slots; return { ok: true, slots: { reference: 'EXP-26-0127' }, message: 'Claim EXP-26-0127 is submitted.' }; } }
  });
  return { eng, seen, results, saved: () => saved };
}

test('the sample is a valid chat demo: intro, suggestions, data with totals, documents, uploads, exits', async () => {
  assert.deepStrictEqual(CHAT.data, [{ source: 'my_expenses', allow: ['search', 'get', 'summarise'] }]);
  assert.deepStrictEqual(CHAT.knowledge.collections, ['sample_policies']);
  assert.strictEqual(CHAT.knowledge.uploads.enabled, true);
  assert.deepStrictEqual(CHAT.exits.map((e) => e.next), ['ask_category', 'handoff']);
  CHAT.exits[0].fields.forEach((f) => assert.ok(FLOW.nodes.some((n) => n.slot === f.name && n.skipIfFilled), f.name + ' has a question that is skipped when filled'));
  const { eng } = engine();
  const t = await eng.start('expense_chat', {});
  assert.ok(/I can tell you about your expense claims/.test(t.messages[0].text), t.messages[0].text);
  assert.deepStrictEqual(t.await.attach && t.await.attach.left, 3);
});

test('the whole demo: totals, a cited policy answer, a receipt, then the claim form with the chat\'s values', async () => {
  const { eng, seen, results, saved } = engine();
  let t = await eng.start('expense_chat', {});
  const sid = t.sessionId;

  // 1. totals per category: the user's rows plus the sample rows, not other people's
  t = await eng.input(sid, { value: CHAT.suggestions[0] });
  const totals = JSON.parse(results.find((r) => /groups/.test(r)));
  const by = {};
  totals.groups.forEach((g) => { by[g.group] = Math.round(g.value * 100) / 100; });
  assert.deepStrictEqual(by, { TRAVEL: 286.4, HOTEL: 412, MEALS: 96.3, MILEAGE: 54 });
  assert.ok(t.messages.some((m) => /848\.70 EUR/.test(m.text || '')));

  // 2. a policy question: the expenses policy is retrieved and cited
  t = await eng.input(sid, { value: CHAT.suggestions[1] });
  const sys = seen[seen.length - 1].messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n');
  assert.ok(/\[S1\] Expenses policy > Meals/.test(sys), 'the meals section is source S1');
  const cited = t.messages.find((m) => m.citations);
  assert.strictEqual(cited.citations[0].title, 'Expenses policy');

  // 3. a receipt attached in the chat is read for this conversation
  t = await eng.input(sid, { command: 'upload', file: { name: 'luigis.txt', mimeType: 'text/plain', data: b64('# Receipt\nLuigi\'s Trattoria, 2 x lunch menu, 38.50 EUR, paid by card.') } });
  assert.deepStrictEqual(t.await.attach.files, ['luigis.txt']);

  // 4. "claim it": use_exit new_claim fills category, amount and merchant; only the date and receipt are asked
  t = await eng.input(sid, { value: CHAT.suggestions[2] });
  const st = eng.getState(sid);
  assert.deepStrictEqual([st.slots.category, st.slots.amount, st.slots.merchant], ['MEALS', 38.5, "Luigi's"]);
  assert.strictEqual(st.slots.chat_summary, 'The user asked about totals and the meal allowance, then started a claim.');
  assert.strictEqual(t.await.nodeId, 'ask_date');
  t = await eng.input(sid, { value: '2026-11-12' });
  assert.strictEqual(t.await.nodeId, 'ask_receipt');
  t = await eng.input(sid, { file: { name: 'receipt.pdf', mimeType: 'application/pdf', data: b64('%PDF-1.4 receipt') } });
  assert.strictEqual(t.await.type, 'summary');
  t = await eng.input(sid, { value: 'confirm' });
  assert.ok(t.messages.some((m) => /Claim EXP-26-0127 is submitted/.test(m.text || '')));
  assert.ok(/Ask me about your claims any time/.test(t.messages[t.messages.length - 1].text));
  assert.strictEqual(t.status, 'completed');
  const s = saved();
  assert.deepStrictEqual([s.category, s.amount, s.merchant, s.expense_date, s.receipt.name], ['MEALS', 38.5, "Luigi's", '2026-11-12', 'receipt.pdf']);
  const cs = eng.getState(sid).chatStats.chat;
  assert.strictEqual(cs.exits.new_claim, 1);
  assert.strictEqual(cs.uploads, 1);
});

(async () => {
  for (const [name, fn] of queue) {
    try { await fn(); passed++; console.log('ok   ' + name); } catch (e) { console.log('FAIL ' + name + '\n     ' + (e && e.stack || e)); process.exitCode = 1; }
  }
  console.log(passed + '/' + queue.length + ' passed');
})();
