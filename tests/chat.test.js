// Owner: Sukarna Chinchod
// Run: node tests/chat.test.js
// The Chat node: an open conversation with a (scripted) model that answers from data sources, tools and
// skills, until Done, an end word, an exit (fields checked like answers) or a limit.
const assert = require('assert');
const FC = require('../widget/flowchat-engine.js');

let passed = 0;
const queue = [];
function test(name, fn) { queue.push([name, fn]); }
const texts = (t) => t.messages.map((m) => m.text || '').join(' | ');

const loans = () => FC.createMemorySource({
  key: 'id',
  fields: { id: { label: 'Id' }, reference: { label: 'Reference' }, email: { label: 'Email' }, status: { label: 'Status' },
            amount: { label: 'Amount', searchable: false }, account: { label: 'Account', searchable: false, mask: 'last4' } },
  rows: [
    { id: 1, reference: 'LN-1', email: 'jane@example.com', status: 'NEW', amount: 5000, account: 'GB12345678', owner: 'JANE' },
    { id: 2, reference: 'LN-2', email: 'jane@example.com', status: 'APPROVED', amount: 9000, account: 'GB87654321', owner: 'JANE' },
    { id: 3, reference: 'LN-3', email: 'raj@example.com', status: 'NEW', amount: 700, account: 'GB11112222', owner: 'RAJ' }
  ],
  rowFilter: (row, ctx) => !ctx.user || row.owner === ctx.user
});

const flow = (extra, more) => ({
  flowId: 'helpdesk', start: 'chat',
  nodes: [
    Object.assign({ id: 'chat', type: 'chat', provider: 'llm', persona: 'You are the loans assistant.',
                    intro: 'Hi {{app_user}}! Ask me about your loans.', suggestions: ['What is my latest loan?', 'Any approved loans?'],
                    data: [{ source: 'loans', allow: ['search', 'get'] }], skills: ['policy'],
                    transcriptSlot: 'chat_summary',
                    exits: [{ name: 'apply', description: 'the user wants to apply for a new loan', next: 'ask_amount',
                              fields: [{ name: 'amount', label: 'Amount', kind: 'number', min: 100, max: 50000 },
                                       { name: 'purpose', label: 'Purpose', kind: 'choice', options: ['CAR', 'HOME'] }] }],
                    next: 'thanks', onError: 'fallback' }, extra || {}),
    { id: 'ask_amount', type: 'ask', slot: 'amount', label: 'Amount', prompt: 'How much?', input: { kind: 'number' }, next: 'review' },
    { id: 'review', type: 'summary', text: 'Check:', next: 'done' },
    { id: 'thanks', type: 'end', text: 'Thanks for chatting.' },
    { id: 'done', type: 'end', text: 'Applied.' },
    { id: 'fallback', type: 'end', text: 'Please call us.' }
  ].concat(more || [])
});

// script: list of model replies (objects become tool calls). Summary calls (purpose chatSummary) get a fixed reply.
function engine(script, opt) {
  opt = opt || {};
  const seen = [], summaries = [];
  let i = 0;
  const call = (req) => {
    if (req.purpose === 'chatSummary') { summaries.push(req); return { content: 'SUMMARY ' + summaries.length }; }
    seen.push(req);
    const s = script[i++];
    if (s === undefined) throw new Error('script ended');
    if (s instanceof Error) throw s;
    if (typeof s === 'string') return { choices: [{ message: { role: 'assistant', content: s } }], usage: { prompt_tokens: 100, completion_tokens: 10 } };
    return { choices: [{ message: { role: 'assistant', content: s.say || null,
      tool_calls: (s.calls || [s]).map((c, k) => ({ id: 'c' + i + '_' + k, type: 'function', function: { name: c.tool, arguments: JSON.stringify(c.args || {}) } })) } }] };
  };
  const eng = FC.createEngine({
    flows: [flow(opt.node, opt.more)], appUser: 'JANE',
    dataSources: { loans: loans() },
    aiSkills: { policy: { name: 'Loan policy', description: 'Rules for loans', content: 'Loans over 20000 need a guarantor.' } },
    aiTools: opt.tools || {},
    connectors: opt.connectors || {},
    aiProviders: { llm: opt.notInternal ? call : { call, toolMode: 'native', internal: true } }
  });
  return { eng, seen, summaries };
}

test('starts with the intro, suggestions and a Done action; answers in Markdown with feedback', async () => {
  const { eng, seen } = engine(['You have **two** loans.']);
  let t = await eng.start('helpdesk', {});
  assert.ok(/Hi JANE! Ask me about your loans\./.test(texts(t)));
  assert.strictEqual(t.await.slot, '#chat');
  assert.deepStrictEqual(t.await.suggestions, ['What is my latest loan?', 'Any approved loans?']);
  assert.deepStrictEqual(t.await.actions, [{ command: 'done', label: 'Done' }]);
  t = await eng.input(t.sessionId, { value: 'How many loans do I have?' });
  const m = t.messages[t.messages.length - 1];
  assert.strictEqual(m.text, 'You have **two** loans.');
  assert.strictEqual(m.md, true);
  assert.deepStrictEqual(m.feedback, { node: 'chat', turn: 1 });
  assert.strictEqual(t.await.suggestions, undefined, 'suggestions only before the first question');
  const sys = seen[0].messages[0].content;
  assert.ok(/You are the loans assistant\./.test(sys));
  assert.ok(/Answer only from what the tools/.test(sys), 'sources-only by default');
  assert.ok(/loans \(search_loans, get_loans\)/.test(sys));
  assert.ok(/policy: Rules for loans/.test(sys));
  assert.ok(/use_exit: apply \(the user wants to apply/.test(sys));
  assert.strictEqual(seen[0].purpose, 'chat');
  const names = seen[0].tools.map((x) => x.function.name);
  assert.deepStrictEqual(names, ['search_loans', 'get_loans', 'use_exit', 'load_skill']);
  const sp = seen[0].tools[0].function.parameters.properties.filters.items.properties.field;
  assert.deepStrictEqual(sp.enum, ['id', 'reference', 'email', 'status'], 'only searchable fields are offered');
});

test('searches and reads records through the data source (row filter and masks apply) and shows a card', async () => {
  const { eng, seen } = engine([
    { tool: 'search_loans', args: { filters: [{ field: 'status', value: 'NEW' }] } },
    { tool: 'get_loans', args: { key: '1' } },
    'Your new loan is LN-1 for 5000.'
  ]);
  let t = await eng.start('helpdesk', { user: 'JANE' });
  t = await eng.input(t.sessionId, { value: 'Which of my loans are new?' });
  // the search result the model saw: only JANE's rows, the account masked
  const res1 = JSON.parse(seen[1].messages.find((x) => x.role === 'tool').content);
  assert.strictEqual(res1.count, 1);
  assert.strictEqual(res1.rows[0].reference, 'LN-1');
  assert.strictEqual(res1.rows[0].account, '•••• 5678');
  const res2 = JSON.parse(seen[2].messages.filter((x) => x.role === 'tool')[1].content);
  assert.strictEqual(res2.record.account, '•••• 5678', 'get masks too');
  const card = t.messages.find((m) => m.type === 'record');
  assert.ok(card, 'get_ shows a record card');
  assert.ok(card.items.some((it) => it.label === 'Reference' && it.display === 'LN-1'));
  assert.ok(/Your new loan is LN-1/.test(texts(t)));
});

test('refuses unsearchable fields and keys the user may not see', async () => {
  const { eng, seen } = engine([
    { tool: 'search_loans', args: { filters: [{ field: 'amount', value: '700' }] } },
    { tool: 'get_loans', args: { key: '3' } },
    'I could not find it.'
  ]);
  let t = await eng.start('helpdesk', { user: 'JANE' });
  t = await eng.input(t.sessionId, { value: 'Show loan 3' });
  const tools = seen[2].messages.filter((x) => x.role === 'tool').map((x) => JSON.parse(x.content));
  assert.ok(/Not searchable: amount/.test(tools[0].error));
  assert.strictEqual(tools[1].found, false, "RAJ's loan is filtered out");
});

test('keeps the conversation: earlier turns are sent again', async () => {
  const { eng, seen } = engine(['First answer.', 'Second answer.']);
  let t = await eng.start('helpdesk', {});
  t = await eng.input(t.sessionId, { value: 'Question one' });
  t = await eng.input(t.sessionId, { value: 'Question two' });
  const msgs = seen[1].messages.map((x) => x.role + ':' + x.content).slice(1);
  assert.deepStrictEqual(msgs, ['user:Question one', 'assistant:First answer.', 'user:Question two']);
  assert.deepStrictEqual(t.messages[t.messages.length - 1].feedback, { node: 'chat', turn: 2 });
});

test('older turns are folded into a running summary', async () => {
  const { eng, seen, summaries } = engine(['A1', 'A2', 'A3'], { node: { memory: { turns: 1 } } });
  let t = await eng.start('helpdesk', {});
  for (const q of ['Q1', 'Q2', 'Q3']) t = await eng.input(t.sessionId, { value: q });
  assert.strictEqual(summaries.length, 1);
  assert.ok(/User: Q1\nAssistant: A1/.test(summaries[0].messages[1].content));
  const sent = seen[2].messages.map((x) => x.role + ':' + x.content).slice(1);
  assert.deepStrictEqual(sent, ['system:Summary of the conversation so far: SUMMARY 1', 'user:Q2', 'assistant:A2', 'user:Q3']);
});

test('Done ends the chat, writes a summary to the transcript slot and goes to next', async () => {
  const { eng, summaries } = engine(['Sure.']);
  let t = await eng.start('helpdesk', {});
  t = await eng.input(t.sessionId, { value: 'Hello' });
  t = await eng.input(t.sessionId, { command: 'done' });
  assert.strictEqual(t.status, 'completed');
  assert.ok(/Thanks for chatting/.test(texts(t)));
  assert.strictEqual(eng.getState(t.sessionId).slots.chat_summary, 'SUMMARY 1');
  assert.ok(/User: Hello\nAssistant: Sure\./.test(summaries[0].messages[1].content));
});

test('an end word ends the chat too; without summarising the transcript is kept as text', async () => {
  const { eng, summaries } = engine(['Sure.'], { node: { memory: { summarise: false } } });
  let t = await eng.start('helpdesk', {});
  t = await eng.input(t.sessionId, { value: 'Hello' });
  t = await eng.input(t.sessionId, { value: "That's all!" });
  assert.strictEqual(t.status, 'completed');
  assert.strictEqual(summaries.length, 0);
  assert.strictEqual(eng.getState(t.sessionId).slots.chat_summary, 'User: Hello\nAssistant: Sure.');
});

test('use_exit checks its fields like answers, then hands them to the flow', async () => {
  const { eng, seen } = engine([
    { tool: 'use_exit', args: { exit: 'apply', fields: { amount: 90000, purpose: 'CAR' } } },
    { tool: 'use_exit', args: { exit: 'apply', fields: { amount: '12k', purpose: 'CAR' }, message: 'Let us start your application.' } }
  ]);
  let t = await eng.start('helpdesk', {});
  t = await eng.input(t.sessionId, { value: 'I want a 12k car loan' });
  const err = JSON.parse(seen[1].messages.filter((x) => x.role === 'tool')[0].content);
  assert.ok(/amount:/.test(err.error), err.error);
  assert.ok(/Let us start your application/.test(texts(t)));
  // amount is filled, so the Ask is answered and the summary shows both fields with labels
  assert.strictEqual(t.await.nodeId, 'ask_amount');
  t = await eng.input(t.sessionId, { value: '12000' });
  const sum = t.messages.find((m) => m.type === 'summary');
  assert.ok(sum.items.some((it) => it.slot === 'purpose' && it.label === 'Purpose' && it.display === 'CAR'));
});

test('editing a field an exit filled asks for it directly and replays past the chat', async () => {
  const { eng } = engine([{ tool: 'use_exit', args: { exit: 'apply', fields: { amount: 12000, purpose: 'CAR' } } }]);
  let t = await eng.start('helpdesk', {});
  t = await eng.input(t.sessionId, { value: 'car loan please' });
  t = await eng.input(t.sessionId, { value: '12000' });
  t = await eng.input(t.sessionId, { command: 'edit', slot: 'purpose' });
  assert.ok(/What should Purpose be\?/.test(texts(t)));
  assert.strictEqual(t.await.input.kind, 'choice');
  t = await eng.input(t.sessionId, { value: 'HOME' });
  assert.strictEqual(t.await.type, 'summary', 'replay goes past the finished chat');
  assert.strictEqual(eng.getState(t.sessionId).slots.purpose, 'HOME');
});

test('skills are loaded on request', async () => {
  const { eng, seen } = engine([{ tool: 'load_skill', args: { id: 'policy' } }, 'Over 20000 needs a guarantor.']);
  let t = await eng.start('helpdesk', {});
  t = await eng.input(t.sessionId, { value: 'Do I need a guarantor for 25000?' });
  assert.ok(/guarantor/.test(seen[1].messages.find((x) => x.role === 'tool').content));
});

test('write tools ask for confirmation first; Cancel tells the model', async () => {
  const calls = [];
  const { eng, seen } = engine([{ tool: 'cancel_loan', args: { reference: 'LN-1' } }, 'Okay, I left it.'], {
    node: { tools: ['cancel_loan'] },
    tools: { cancel_loan: { description: 'Cancel a loan', type: 'connector', target: 'cancel_loan', write: true } },
    connectors: { cancel_loan: (p) => { calls.push(p); return { ok: true }; } }
  });
  let t = await eng.start('helpdesk', {});
  t = await eng.input(t.sessionId, { value: 'Cancel LN-1' });
  assert.ok(/Please confirm: Cancel a loan\nreference: LN-1/.test(texts(t)));
  assert.deepStrictEqual(t.await.input.options.map((o) => o.value), ['confirm', 'cancel']);
  t = await eng.input(t.sessionId, { value: 'cancel' });
  assert.strictEqual(calls.length, 0);
  assert.ok(/did not confirm/.test(seen[1].messages.find((x) => x.role === 'tool').content));
  assert.ok(/Okay, I left it\./.test(texts(t)));
});

test('the Continue button appears after maxCallsPerTurn model calls', async () => {
  const s = { tool: 'search_loans', args: { filters: [{ field: 'status', value: 'NEW' }] } };
  const { eng } = engine([s, s, 'Done looking.'], { node: { limits: { maxCallsPerTurn: 2 } } });
  let t = await eng.start('helpdesk', {});
  t = await eng.input(t.sessionId, { value: 'Look hard' });
  assert.deepStrictEqual(t.await.input.options, [{ value: 'continue', label: 'Continue' }]);
  t = await eng.input(t.sessionId, { value: 'continue' });
  assert.ok(/Done looking\./.test(texts(t)));
});

test('the turn limit ends the chat politely and moves on', async () => {
  const { eng } = engine(['One.'], { node: { limits: { maxTurns: 1 } } });
  let t = await eng.start('helpdesk', {});
  t = await eng.input(t.sessionId, { value: 'Q1' });
  t = await eng.input(t.sessionId, { value: 'Q2' });
  assert.ok(/reached the limit/.test(texts(t)));
  assert.strictEqual(t.status, 'completed');
});

test('a model error goes to onError with the error message', async () => {
  const { eng } = engine([new Error('timeout')], { node: { errorMessage: 'The assistant is down.' } });
  let t = await eng.start('helpdesk', {});
  t = await eng.input(t.sessionId, { value: 'Hi' });
  assert.ok(/The assistant is down\./.test(texts(t)));
  assert.ok(/Please call us/.test(texts(t)));
});

test('a provider not marked internal is refused when the chat reads data', async () => {
  const { eng, seen } = engine(['x'], { notInternal: true });
  const t = await eng.start('helpdesk', {});
  assert.ok(/isn't available/.test(texts(t)));
  assert.ok(/Please call us/.test(texts(t)));
  assert.strictEqual(seen.length, 0);
  // without data sources the same provider is fine
  const e2 = engine(['Hello!'], { notInternal: true, node: { data: [] } });
  let t2 = await e2.eng.start('helpdesk', {});
  t2 = await e2.eng.input(t2.sessionId, { value: 'Hi' });
  assert.ok(/Hello!/.test(texts(t2)));
});

test('feedback is recorded without changing the conversation', async () => {
  const { eng } = engine(['Answer.']);
  let t = await eng.start('helpdesk', {});
  t = await eng.input(t.sessionId, { value: 'Q' });
  t = await eng.input(t.sessionId, { command: 'feedback', node: 'chat', turn: 1, rating: 'down' });
  assert.strictEqual(t.messages.length, 0);
  assert.strictEqual(t.await.slot, '#chat');
  assert.deepStrictEqual(eng.getState(t.sessionId).chat.chat.feedback, { 1: 'down' });
});

test('personal values reach the model as placeholders and come back in the answer', async () => {
  const seen = [];
  const e2 = FC.createEngine({
    flows: [Object.assign(flow({ inputs: ['email'] }), { piiSlots: ['email'], start: 'ask_email', nodes: [
      { id: 'ask_email', type: 'ask', slot: 'email', label: 'Email', prompt: 'Email?', input: { kind: 'email' }, next: 'chat' }
    ].concat(flow({ inputs: ['email'] }).nodes) })],
    dataSources: { loans: loans() },
    aiProviders: { llm: { internal: true, toolMode: 'native', call: (req) => {
      seen.push(req);
      if (seen.length === 1) return { choices: [{ message: { content: null, tool_calls: [{ id: 'a', type: 'function', function: { name: 'search_loans', arguments: JSON.stringify({ filters: [{ field: 'email', value: '[PII_1]' }] }) } }] } }] };
      return { content: 'Found the loans for [PII_1].' };
    } } }
  });
  let t2 = await e2.start('helpdesk', {});
  t2 = await e2.input(t2.sessionId, { value: 'jane@example.com' });
  t2 = await e2.input(t2.sessionId, { value: 'My loans for jane@example.com?' });
  assert.ok(!/jane@example\.com/.test(JSON.stringify(seen[0].messages)), 'the model never sees the email');
  const res = JSON.parse(seen[1].messages.find((x) => x.role === 'tool').content);
  assert.strictEqual(res.count, 2, 'the placeholder was swapped back for the search');
  assert.ok(/Found the loans for jane@example\.com\./.test(texts(t2)));
});

test('restart clears the chat and starts it again', async () => {
  const { eng } = engine(['A.'], { more: [] });
  let t = await eng.start('helpdesk', {});
  t = await eng.input(t.sessionId, { value: 'Q' });
  t = await eng.input(t.sessionId, { command: 'restart' });
  assert.strictEqual(eng.getState(t.sessionId).chat.chat.count, 0);
});

test('text channels: suggestions are numbered, a number asks it, DONE finishes', async () => {
  const { eng, seen } = engine(['Your latest is LN-2.']);
  let t = await eng.start('helpdesk', {});
  const d = FC.describeTurn(t);
  assert.strictEqual(d.kind, 'chat');
  const txt = FC.renderTurn(d);
  assert.ok(/1\. What is my latest loan\?/.test(txt), txt);
  assert.ok(/Reply with a number or your own question, or DONE to finish\./.test(txt), txt);
  t = await eng.input(t.sessionId, FC.replyInput(d, '1'));
  assert.strictEqual(seen[0].messages[seen[0].messages.length - 1].content, 'What is my latest loan?');
  t = await eng.input(t.sessionId, FC.replyInput(FC.describeTurn(t), 'done'));
  assert.strictEqual(t.status, 'completed');
});

(async () => {
  for (const [name, fn] of queue) {
    try { await fn(); passed++; console.log('  ok  ' + name); }
    catch (e) { console.error('  FAIL ' + name + '\n' + (e && e.stack)); process.exitCode = 1; }
  }
  console.log(passed + ' passed');
})();
