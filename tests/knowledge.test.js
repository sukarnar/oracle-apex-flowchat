// Owner: Sukarna Chinchod
// Run: node tests/knowledge.test.js
// Chat step with documents: retrieval before each question, numbered sources, search_documents,
// citations on answers, collection roles, the internal-provider rule and the keyword stand-in for FC_KB.
const assert = require('assert');
const fs = require('fs');
const FC = require('../widget/flowchat-engine.js');
const SAMPLE = require('../designer/sample-knowledge.js');

let passed = 0;
const queue = [];
function test(name, fn) { queue.push([name, fn]); }

const kb = (extra) => FC.createMemoryKnowledge(Object.assign({
  collections: Object.assign({}, SAMPLE.collections, {
    hr_private: { title: 'HR internal', roles: ['HR_ADMIN'], documents: [
      { id: 'salary', title: 'Salary bands', text: '# Bands\nBand C salaries range from 50,000 to 65,000 EUR.' }] }
  }),
  userRoles: { HANNA: ['HR_ADMIN'] }
}, extra || {}));

const flow = (node) => ({
  flowId: 'policy', start: 'chat',
  nodes: [
    Object.assign({ id: 'chat', type: 'chat', provider: 'llm', intro: 'Ask me about our policies.',
                    knowledge: { collections: ['sample_policies'], topK: 3 },
                    exits: [{ name: 'talk_to_hr', description: 'the user asks for a person', next: 'hr' }],
                    next: 'thanks', onError: 'fallback' }, node || {}),
    { id: 'hr', type: 'end', text: 'HR will call you.' },
    { id: 'thanks', type: 'end', text: 'Thanks.' },
    { id: 'fallback', type: 'end', text: 'Please call us.' }
  ]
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
    if (typeof s === 'string') return { choices: [{ message: { role: 'assistant', content: s } }] };
    return { choices: [{ message: { role: 'assistant', content: null,
      tool_calls: [{ id: 'c' + i, type: 'function', function: { name: s.tool, arguments: JSON.stringify(s.args || {}) } }] } }] };
  };
  const eng = FC.createEngine({
    flows: [flow(opt.node)], appUser: opt.user || 'JANE',
    knowledge: opt.noKb ? undefined : (opt.kb || kb()),
    aiProviders: { llm: { call: call, toolMode: 'native', internal: opt.internal !== false } }
  });
  return { eng, seen };
}
const sys = (req) => req.messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n---\n');
const last = (t) => t.messages[t.messages.length - 1];

test('the keyword knowledge base chunks by heading and ranks the right passage first', () => {
  const hits = kb().search({ query: 'Can I carry over unused leave days?', collections: ['sample_policies'], topK: 3, minScore: 0.2 });
  assert.ok(hits.length >= 1);
  assert.strictEqual(hits[0].document, 'leave_policy');
  assert.strictEqual(hits[0].heading, 'Carrying over leave');
  assert.ok(hits[0].score > 0 && hits[0].score <= 1);
  assert.deepStrictEqual(kb().search({ query: 'quantum chromodynamics', collections: ['sample_policies'] }), []);
});

test('collections with roles are only searched for users who have one of them', () => {
  const q = { query: 'band C salary', collections: ['hr_private'], minScore: 0.2 };
  assert.deepStrictEqual(kb().search(Object.assign({ user: 'JANE' }, q)), []);
  assert.strictEqual(kb().search(Object.assign({ user: 'HANNA' }, q))[0].document, 'salary');
});

test('passages are sent as numbered sources before the question; [S1] becomes a citation', async () => {
  const { eng, seen } = engine(['Up to 5 days can be carried over [S1], and they must be taken by 31 March [S1].']);
  let t = await eng.start('policy', {});
  t = await eng.input(t.sessionId, { value: 'Can I carry over leave?' });
  const msgs = seen[0].messages;
  assert.strictEqual(msgs[msgs.length - 1].role, 'user');
  const src = msgs[msgs.length - 2];
  assert.strictEqual(src.role, 'system');
  assert.ok(/\[S1\] Leave policy > Carrying over leave/.test(src.content), src.content);
  assert.ok(/Cite every source/.test(sys(seen[0])));
  assert.ok(seen[0].tools.some((d) => d.function.name === 'search_documents'));
  const m = last(t);
  assert.strictEqual(m.text, 'Up to 5 days can be carried over [1], and they must be taken by 31 March [1].');
  assert.strictEqual(m.citations.length, 1);
  assert.deepStrictEqual([m.citations[0].n, m.citations[0].title, m.citations[0].heading, m.citations[0].collection],
                         [1, 'Leave policy', 'Carrying over leave', 'sample_policies']);
  assert.ok(/5 unused days/.test(m.citations[0].excerpt));
  assert.strictEqual(eng.getState(t.sessionId).chat.chat.stats.cited, 1);
});

test('citations are renumbered in order of use; unknown ones are dropped', async () => {
  const { eng } = engine([{ tool: 'search_documents', args: { query: 'hotel price per night' } },
                          'Hotels up to 150 EUR are fine [S2][S1] (see [S9]).']);
  let t = await eng.start('policy', {});
  t = await eng.input(t.sessionId, { value: 'Can I carry over leave?' });
  const m = last(t);
  assert.ok(/^Hotels up to 150 EUR are fine \[1\]\[2\] \(see \)\.$/.test(m.text), m.text);
  assert.strictEqual(m.citations[0].title, 'Travel policy');
  assert.strictEqual(m.citations[1].title, 'Leave policy');
});

test('search_documents returns more sources and can be limited to one collection', async () => {
  const { eng, seen } = engine([{ tool: 'search_documents', args: { query: 'meals per day', collection: 'sample_policies' } }, 'Up to 40 EUR [S3].']);
  let t = await eng.start('policy', {});
  t = await eng.input(t.sessionId, { value: 'What about annual leave?' });
  assert.strictEqual(eng.getState(t.sessionId).chat.chat.sources.length, 3);
  const tool = seen[1].messages.find((m) => m.role === 'tool');
  assert.ok(/\[S3\] Expenses policy > Meals/.test(JSON.parse(tool.content).sources), tool.content);
  assert.strictEqual(last(t).citations[0].title, 'Expenses policy');
});

test('no matching passage: the model is told so; an uncited "don\'t know" is counted', async () => {
  const { eng, seen } = engine(["I don't know: the documents do not cover company cars."]);
  let t = await eng.start('policy', {});
  t = await eng.input(t.sessionId, { value: 'Which company car do I get?' });
  assert.ok(/No document passages matched/.test(sys(seen[0])));
  assert.strictEqual(last(t).citations, undefined);
  assert.deepStrictEqual(eng.getState(t.sessionId).chat.chat.stats, { cited: 0, uncited: 0, unknown: 1 });
});

test('a user without the collection role gets no passages', async () => {
  const node = { knowledge: { collections: ['hr_private'] } };
  let r = engine(["I don't know."], { node, user: 'JANE' });
  let t = await r.eng.start('policy', {});
  await r.eng.input(t.sessionId, { value: 'What is the band C salary?' });
  assert.ok(/No document passages matched/.test(sys(r.seen[0])));
  r = engine(['50,000 to 65,000 EUR [S1].'], { node, user: 'HANNA' });
  t = await r.eng.start('policy', {});
  t = await r.eng.input(t.sessionId, { value: 'What is the band C salary?' });
  assert.strictEqual(last(t).citations[0].title, 'Salary bands');
});

test('the next question does not resend old citation markers', async () => {
  const { eng, seen } = engine(['25 days [S1].', 'Yes [S1].']);
  let t = await eng.start('policy', {});
  t = await eng.input(t.sessionId, { value: 'How much annual leave do I get?' });
  t = await eng.input(t.sessionId, { value: 'Plus public holidays?' });
  const prev = seen[1].messages.filter((m) => m.role === 'assistant').map((m) => m.content);
  assert.deepStrictEqual(prev, ['25 days.']);
});

test('documents need an internal provider', async () => {
  const { eng } = engine([], { internal: false });
  const t = await eng.start('policy', {});
  assert.ok(t.messages.some((m) => m.type === 'error'));
  assert.strictEqual(t.status, 'completed');
});

test('without options.knowledge the chat still answers (and says nothing was found)', async () => {
  const { eng, seen } = engine(['Sorry, I could not find that.'], { noKb: true });
  let t = await eng.start('policy', {});
  t = await eng.input(t.sessionId, { value: 'Annual leave?' });
  assert.ok(!/Sources for this question/.test(sys(seen[0])));
  assert.ok(/could not find/.test(last(t).text));
});

test('text channels list the sources under the answer', async () => {
  const { eng } = engine(['25 days [S1].']);
  let t = await eng.start('policy', {});
  t = await eng.input(t.sessionId, { value: 'How much annual leave do I get?' });
  const text = FC.renderTurn(FC.describeTurn(t));
  assert.ok(/Sources: \[1\] Leave policy > Annual leave/.test(text), text);
});

test('the policy_chat sample answers from the sample collection with a citation', async () => {
  const def = JSON.parse(fs.readFileSync(__dirname + '/../flows/policy_chat.json', 'utf8'));
  const seen = [];
  const eng = FC.createEngine({ flows: [def], appUser: 'JANE', knowledge: FC.createMemoryKnowledge(SAMPLE),
    aiProviders: { corp_llm: { internal: true, toolMode: 'native', call: (req) => { seen.push(req); return { content: 'Up to 5 days [S1].' }; } } } });
  let t = await eng.start('policy_chat', {});
  t = await eng.input(t.sessionId, { value: 'How many days of leave can I carry over?' });
  const m = t.messages.filter((x) => x.citations).pop();
  assert.ok(m, 'a cited answer');
  assert.strictEqual(m.text, 'Up to 5 days [1].');
  assert.strictEqual(m.citations[0].title, 'Leave policy');
  assert.strictEqual(m.citations[0].heading, 'Carrying over leave');
  assert.ok(/Sources for this question/.test(seen[0].messages.filter((x) => x.role === 'system').map((x) => x.content).join(' ')));
});

(async () => {
  for (const [name, fn] of queue) {
    try { await fn(); passed++; } catch (e) { console.error('FAIL ' + name + '\n', e); process.exitCode = 1; }
  }
  console.log(passed + ' passed');
})();
