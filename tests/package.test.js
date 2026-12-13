// Owner: Sukarna Chinchod
// Run: node tests/package.test.js
// FlowChat packages (designer/flowchat-package.js): export a flow with what it uses, compare a
// package with an environment, and build the importPackage request.
const assert = require('assert');
const P = require('../designer/flowchat-package.js');

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { console.error('  FAIL ' + name + '\n       ' + (e.stack || e.message)); process.exitCode = 1; }
}

const flow = {
  flowId: 'leave', name: 'Leave', version: 7, start: 'type', ui: { type: { x: 1, y: 2 } },
  nodes: [
    { id: 'type', type: 'ask', slot: 'type', input: { kind: 'choice', optionsFrom: 'leave_types' },
      validators: [{ type: 'server', connector: 'check_dates' }], next: 'emp' },
    { id: 'emp', type: 'findRecord', source: 'employees', next: 'rate' },
    { id: 'rate', type: 'rest', endpoint: 'fx', next: 'helper' },
    { id: 'helper', type: 'agent', provider: 'llm', tools: ['balance', 'book'], skills: ['policy'], next: 'save' },
    { id: 'save', type: 'submit', connector: 'save_leave', next: 'end' },
    { id: 'end', type: 'end' }
  ]
};
const meta = () => ({
  lovs: [{ id: 'leave_types', type: 'SQL', query: 'select code, name from leave_types', description: 'Types', enabled: true },
         { id: 'unused', type: 'SQL', query: 'select 1, 2 from dual', enabled: true }],
  tools: [{ id: 'balance', type: 'LOV', target: 'balances', description: 'Balance', enabled: true, card: { layout: 'facts' } },
          { id: 'book', type: 'CONNECTOR', target: 'book_leave', description: 'Book', write: true, enabled: true }],
  skills: [{ id: 'policy', name: 'Policy', description: 'Leave policy', content: 'Read me', enabled: true }],
  connectors: [{ id: 'check_dates', type: 'PLSQL', target: 'hr_pkg.check_dates', enabled: true },
               { id: 'save_leave', type: 'PLSQL', target: 'hr_pkg.save_leave', enabled: true },
               { id: 'book_leave', type: 'PLSQL', target: 'hr_pkg.book', enabled: true }],
  endpoints: [{ id: 'fx', baseUrl: 'https://api.fx.example.com/v1', methods: 'GET', credential: 'FX_KEY',
                headers: { 'X-Api-Key': null }, timeout: 20, enabled: true }],
  providers: [{ id: 'llm', baseUrl: 'https://llm.example.com/v1', model: 'm1', credential: 'LLM_KEY', toolMode: 'native', enabled: true }]
});
const sources = () => ({
  employees: { sourceType: 'TABLE', objectName: 'HR_EMPLOYEES', keyColumn: 'EMPLOYEE_ID', enabled: true,
               fields: [{ field: 'email', column: 'EMAIL', type: 'VARCHAR2', searchable: true, ops: 'eq', updatable: false }],
               sampleRows: [{ key: 1 }] }
});
// balances is a LOV used only through the tool
const metaWithBalances = () => { const m = meta(); m.lovs.push({ id: 'balances', type: 'PLSQL', target: 'hr_pkg.balances', enabled: true }); return m; };

test('usesOf finds every kind a flow refers to', () => {
  const u = P.usesOf(flow);
  assert.deepStrictEqual(u.lovs, ['leave_types']);
  assert.deepStrictEqual(u.connectors.sort(), ['check_dates', 'save_leave']);
  assert.deepStrictEqual(u.sources, ['employees']);
  assert.deepStrictEqual(u.endpoints, ['fx']);
  assert.deepStrictEqual(u.providers, ['llm']);
  assert.deepStrictEqual(u.tools, ['balance', 'book']);
  assert.deepStrictEqual(u.skills, ['policy']);
});

test('build (admin) includes the flow, its definitions and what its tools run', () => {
  const { pkg, missing } = P.build({ flows: [flow], meta: metaWithBalances(), sources: sources(), admin: true, now: 'T' });
  assert.deepStrictEqual(missing, []);
  assert.strictEqual(pkg.format, 'flowchat-package');
  assert.strictEqual(pkg.flows[0].version, undefined, 'version is the source environment\'s, not exported');
  assert.deepStrictEqual(pkg.flows[0].ui, flow.ui, 'positions travel with the flow');
  assert.deepStrictEqual(pkg.lovs.map((x) => x.id), ['balances', 'leave_types'], 'the tool\'s list comes too; unused does not');
  assert.deepStrictEqual(pkg.connectors.map((x) => x.id), ['book_leave', 'check_dates', 'save_leave']);
  assert.deepStrictEqual(pkg.tools.find((t) => t.id === 'balance').card, { layout: 'facts' });
  assert.strictEqual(pkg.sources[0].sampleRows, undefined, 'sample rows stay behind');
  assert.strictEqual(pkg.requires, undefined);
});

test('build never exports secrets and lists what the target must set up', () => {
  const m = metaWithBalances();
  m.endpoints[0].headers = { 'X-Api-Key': 'secret-value' };   // even if a value were ever listed
  const { pkg } = P.build({ flows: [flow], meta: m, sources: sources(), admin: true });
  assert.deepStrictEqual(pkg.endpoints[0].headers, { 'X-Api-Key': null });
  assert.ok(JSON.stringify(pkg).indexOf('secret-value') < 0);
  const text = pkg.setup.map((s) => s.text).join('\n');
  assert.ok(/Web Credential FX_KEY/.test(text));
  assert.ok(/header X-Api-Key/.test(text));
  assert.ok(/network ACL for it/.test(text) && /api\.fx\.example\.com/.test(text));
  assert.ok(/PL\/SQL function hr_pkg\.save_leave/.test(text));
  assert.ok(/"balances" is a PL\/SQL list/.test(text));
  assert.ok(/reads HR_EMPLOYEES/.test(text));
});

test('build without admin rights lists connections as required instead of exporting them', () => {
  const m = metaWithBalances(); delete m.connectors; delete m.endpoints; delete m.providers;   // listMeta for a non-admin
  const { pkg, missing } = P.build({ flows: [flow], meta: m, sources: sources(), admin: false });
  assert.deepStrictEqual(missing, []);
  assert.strictEqual(pkg.connectors, undefined);
  assert.deepStrictEqual(pkg.requires, { connectors: ['book_leave', 'check_dates', 'save_leave'], endpoints: ['fx'], providers: ['llm'] });
});

test('build reports definitions that are used but missing here', () => {
  const m = meta();   // no "balances" list
  const { missing } = P.build({ flows: [flow], meta: m, sources: {}, admin: true });
  assert.deepStrictEqual(missing.map((x) => x.kind + ':' + x.id).sort(), ['lovs:balances', 'sources:employees']);
  assert.deepStrictEqual(missing.find((x) => x.id === 'balances').usedBy, ['tool balance']);
});

test('read rejects files that are not packages, with a useful message', () => {
  assert.throws(() => P.read('{oops'), /not valid JSON/);
  assert.throws(() => P.read(JSON.stringify(flow)), /single flow.*Open/);
  assert.throws(() => P.read('{"a":1}'), /not a FlowChat package/);
  assert.throws(() => P.read({ format: 'flowchat-package', formatVersion: 99 }), /newer designer/);
  assert.throws(() => P.read({ format: 'flowchat-package', formatVersion: 1, lovs: [{ query: 'x' }] }), /Lookup list #1.*no id/);
});

const pkgAdmin = () => P.build({ flows: [flow], meta: metaWithBalances(), sources: sources(), admin: true }).pkg;
const stateOf = (items) => Object.fromEntries(items.map((i) => [i.kind + ':' + i.id, i.state]));

test('compare into an empty environment: everything is new except PL/SQL lists', () => {
  const items = P.compare(pkgAdmin(), { meta: { lovs: [], tools: [], skills: [], connectors: [], endpoints: [], providers: [] }, sources: {}, flows: {}, admin: true });
  const s = stateOf(items);
  assert.strictEqual(s['flows:leave'], 'new');
  assert.strictEqual(s['connectors:save_leave'], 'new');
  assert.strictEqual(s['lovs:leave_types'], 'new');
  assert.strictEqual(s['lovs:balances'], 'blocked');
  assert.deepStrictEqual(items.map((i) => i.kind).filter((k, i, a) => a.indexOf(k) === i),
    ['connectors', 'endpoints', 'providers', 'lovs', 'sources', 'tools', 'skills', 'flows'], 'import order');
});

test('compare into the same environment: everything is the same', () => {
  const items = P.compare(pkgAdmin(), { meta: metaWithBalances(), sources: sources(), admin: true,
                                        flows: { leave: Object.assign({}, flow, { version: 9, ui: { moved: true } }) } });
  assert.deepStrictEqual([...new Set(items.map((i) => i.state))], ['same'], JSON.stringify(items.filter((i) => i.state !== 'same')));
});

test('compare shows what changed', () => {
  const m = metaWithBalances();
  m.lovs.find((l) => l.id === 'leave_types').query = 'select code, name from leave_types where active = 1';
  m.endpoints[0].timeout = 60;
  const f2 = JSON.parse(JSON.stringify(flow)); f2.nodes[0].prompt = 'old prompt';
  const items = P.compare(pkgAdmin(), { meta: m, sources: sources(), admin: true, flows: { leave: f2 } });
  const by = (k) => items.find((i) => i.kind + ':' + i.id === k);
  assert.strictEqual(by('lovs:leave_types').state, 'changed');
  assert.deepStrictEqual(by('lovs:leave_types').changes, ['query']);
  assert.deepStrictEqual(by('endpoints:fx').changes, ['timeout']);
  assert.strictEqual(by('flows:leave').state, 'changed');
  assert.deepStrictEqual(by('flows:leave').changes, ['nodes']);
  assert.ok(/keeps running until you publish/.test(by('flows:leave').note));
});

test('compare without admin rights: connections are checked for presence only', () => {
  const m = metaWithBalances(); delete m.connectors; delete m.endpoints; delete m.providers;
  const items = P.compare(pkgAdmin(), { meta: m, sources: sources(), flows: {}, admin: false,
                                        present: { connectors: ['save_leave', 'check_dates'], endpoints: ['fx'], providers: [] } });
  const s = stateOf(items);
  assert.strictEqual(s['connectors:save_leave'], 'present');
  assert.strictEqual(s['connectors:book_leave'], 'blocked');
  assert.strictEqual(s['providers:llm'], 'blocked');
});

test('compare a non-admin package: required connections must already be here', () => {
  const m = metaWithBalances(); delete m.connectors; delete m.endpoints; delete m.providers;
  const { pkg } = P.build({ flows: [flow], meta: m, sources: sources(), admin: false });
  const items = P.compare(pkg, { meta: meta(), sources: {}, flows: {}, admin: true });
  const s = stateOf(items);
  assert.strictEqual(s['connectors:save_leave'], 'present');
  assert.strictEqual(s['endpoints:fx'], 'present');
  const items2 = P.compare(pkg, { meta: { lovs: [], tools: [], skills: [], connectors: [], endpoints: [], providers: [] }, sources: {}, flows: {}, admin: true });
  assert.strictEqual(stateOf(items2)['providers:llm'], 'missing');
  assert.ok(P.problems(pkg, items2, {}).map((p) => p.text).some((p) => /AI model "llm".*Admin tab/.test(p)));
});

test('problems: a ticked tool or flow needs what it uses ticked (or already here)', () => {
  const pkg = pkgAdmin();
  const items = P.compare(pkg, { meta: { lovs: [], tools: [], skills: [], connectors: [], endpoints: [], providers: [] }, sources: {}, flows: {}, admin: true });
  const all = {}; items.filter(P.importable).forEach((i) => { all[i.kind + ':' + i.id] = true; });
  // balances (PL/SQL) is blocked, so the balance tool and the flow are flagged
  const p1 = P.problems(pkg, items, all).map((p) => p.level + ' ' + p.text);
  assert.ok(p1.some((p) => /^error Agent tool "balance" needs lookup list "balances"/.test(p)), p1.join('\n'));
  assert.ok(!p1.some((p) => /"book"/.test(p)));
  delete all['connectors:book_leave'];
  const p2 = P.problems(pkg, items, all).map((p) => p.level + ' ' + p.text);
  assert.ok(p2.some((p) => /^error Agent tool "book" needs connector "book_leave"/.test(p)));
  assert.ok(p2.some((p) => /Flow "leave" uses agent tool "balance"/.test(p)) === false, 'balance is ticked');
});

test('request: only ticked, importable items, in import order, new headers dropped', () => {
  const pkg = pkgAdmin();
  const items = P.compare(pkg, { meta: { lovs: [], tools: [], skills: [], connectors: [], endpoints: [], providers: [] }, sources: {}, flows: {}, admin: true });
  const sel = { 'flows:leave': true, 'endpoints:fx': true, 'lovs:balances': true, 'tools:book': true };
  const r = P.request(pkg, items, sel);
  assert.deepStrictEqual(r.items.map((i) => i.kind + ':' + i.id), ['endpoints:fx', 'tools:book', 'flows:leave'], 'blocked balances is skipped');
  assert.strictEqual(r.items[0].def.headers, undefined);
  assert.strictEqual(r.items[0].def.credential, 'FX_KEY');
  assert.deepStrictEqual(r.items[2].def.ui, flow.ui);
  assert.strictEqual(r.items[2].def.version, undefined);
});

test('request: a changed REST API keeps its stored header values (names with null)', () => {
  const pkg = pkgAdmin(), m = metaWithBalances(); m.endpoints[0].timeout = 5;
  const items = P.compare(pkg, { meta: m, sources: sources(), flows: { leave: flow }, admin: true });
  const r = P.request(pkg, items, { 'endpoints:fx': true });
  assert.deepStrictEqual(r.items[0].def.headers, { 'X-Api-Key': null });
});

test('document collections: exported without documents, listed under setup; admin only', () => {
  const chat = { flowId: 'hr', name: 'HR', start: 'c', nodes: [{ id: 'c', type: 'chat', provider: 'llm', knowledge: { collections: ['hr_policies'] }, next: 'e' }, { id: 'e', type: 'end' }] };
  assert.deepStrictEqual(P.usesOf(chat).collections, ['hr_policies']);
  const m = { providers: [{ id: 'llm', model: 'm', enabled: true }],
    collections: [{ id: 'hr_policies', title: 'HR policies', roles: 'HR_ADMIN', chunkWords: 200, chunkOverlap: 20, searchMode: 'vector', enabled: true, documents: 3, ready: 3 }] };
  const r = P.build({ flows: [chat], meta: m, sources: {}, admin: true });
  assert.deepStrictEqual(r.pkg.collections, [{ id: 'hr_policies', title: 'HR policies', roles: 'HR_ADMIN', chunkWords: 200, chunkOverlap: 20, searchMode: 'vector', enabled: true }]);
  assert.ok(r.pkg.setup.some((x) => x.kind === 'collections' && /documents are not in packages/.test(x.text) && /3 here/.test(x.text)));
  assert.ok(r.pkg.setup.some((x) => x.kind === 'collections' && /HR_ADMIN/.test(x.text)));
  const nonAdmin = P.build({ flows: [chat], meta: m, sources: {}, admin: false });
  assert.deepStrictEqual(nonAdmin.pkg.requires.collections, ['hr_policies']);
  const items = P.compare(r.pkg, { meta: { providers: m.providers }, sources: {}, flows: {}, admin: true });
  const c = items.find((i) => i.kind === 'collections');
  assert.strictEqual(c.state, 'new');
  assert.ok(/upload its documents/.test(c.note));
  const req = P.request(r.pkg, items, { 'collections:hr_policies': true, 'flows:hr': true });
  assert.deepStrictEqual(req.items.map((i) => i.kind), ['collections', 'flows']);
});

test('fileName', () => {
  assert.strictEqual(P.fileName({ flows: [{ flowId: 'leave' }] }), 'leave.fcpkg.json');
  assert.strictEqual(P.fileName({ flows: [{ flowId: 'a' }, { flowId: 'b' }] }), '2-flows.fcpkg.json');
});

console.log(passed + ' passed');
