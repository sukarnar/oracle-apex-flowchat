#!/usr/bin/env node
// Owner: Sukarna Chinchod
// FlowChat lab checker.
//   node training/check.js L05 my-flow.json   check your flow for lab L05 (exported with Export JSON)
//   node training/check.js L05                check the lab's solution
//   node training/check.js --all              check every lab's solution (instructors / CI)
//
// For each lab, labs/Lnn/check.json says what the flow must contain ("requires") and runs short scripted
// conversations through the real FlowChat engine ("scenarios"), with test doubles for connectors, lookup
// lists, data sources, REST calls and AI models ("mocks"). Nothing is sent anywhere.
// Chat steps replay mocks.chat[stepId] (the same steps as Test › Mocks) and read the designer's sample documents.
'use strict';
const fs = require('fs');
const path = require('path');
const FC = require('../widget/flowchat-engine.js');
const SAMPLE_KNOWLEDGE = require('../designer/sample-knowledge.js');

const LABS = path.join(__dirname, 'labs');
const color = process.stdout.isTTY && !process.env.NO_COLOR;
const paint = (c, s) => (color ? '\x1b[' + c + 'm' + s + '\x1b[0m' : s);
const OK = paint(32, '✓'), BAD = paint(31, '✗'), WARN = paint(33, '!');

// ---- the designer's built-in test data (designer/designer.js DEFAULT_CATALOG and DEFAULT_LOV_ROWS, shortened)
const DEFAULT_SOURCES = {
  loan_apps: {
    fields: { reference: { searchable: true }, email: { searchable: true }, purpose: {}, status: {},
              amount: { updatable: true }, phone: { updatable: true, mask: 'last4' }, start_date: { updatable: true }, contact_ok: { updatable: true } },
    rows: [
      { _key: 1041, _version: 1, reference: 'LN-01041', email: 'jane.doe@example.com', purpose: 'Car', status: 'NEW', amount: 200000, phone: '+1 555 123 4567', start_date: '2026-12-31', contact_ok: 'Y' },
      { _key: 988, _version: 3, reference: 'LN-00988', email: 'jane.doe@example.com', purpose: 'Home improvement', status: 'APPROVED', amount: 15000, phone: '+1 555 123 4567', start_date: '2026-11-30', contact_ok: 'N' },
      { _key: 1050, _version: 1, reference: 'LN-01050', email: 'raj.kumar@example.com', purpose: 'Education', status: 'NEW', amount: 50000, phone: '+44 20 7946 0000', start_date: '2027-01-15', contact_ok: 'Y' }
    ]
  }
};
const DEFAULT_LOVS = {
  countries: [{ value: 'CA', label: 'Canada' }, { value: 'IN', label: 'India' }, { value: 'GB', label: 'United Kingdom' }, { value: 'US', label: 'United States' }],
  branches: [
    { value: '121', label: 'Toronto Bay St', country: 'CA' }, { value: '122', label: 'Vancouver Burrard', country: 'CA' },
    { value: '151', label: 'Mumbai Fort', country: 'IN' }, { value: '152', label: 'Bengaluru MG Road', country: 'IN' },
    { value: '211', label: 'London City', country: 'GB' }, { value: '221', label: 'New York Midtown', country: 'US' }
  ]
};

// ---- structure checks (a subset of the designer's Checklist)
const PORT_KEYS = ['next', 'onNotFound', 'onSuccess', 'onError', 'else', 'found', 'notFound', 'tooMany', 'cancelled', 'done',
  'noChanges', 'saved', 'conflict', 'forbidden', 'error', 'verified', 'failed', 'none', 'partial'];
function targets(n) {
  const t = [];
  PORT_KEYS.forEach((k) => { if (typeof n[k] === 'string' && n[k]) t.push([k, n[k]]); });
  (n.branches || []).forEach((b, i) => { if (b.next) t.push(['branch ' + (i + 1), b.next]); });
  (n.options || []).forEach((o) => { if (o && o.next) t.push(['option ' + (o.label || o.value), o.next]); });
  (n.exits || []).forEach((e) => { if (e.next) t.push(['exit ' + e.name, e.next]); });
  return t;
}
function lint(flow) {
  const errors = [], warnings = [];
  if (!flow || !Array.isArray(flow.nodes)) return { errors: ['This is not a flow: it has no "nodes" list.'], warnings };
  const ids = {};
  flow.nodes.forEach((n) => {
    if (!n.id) errors.push('A step has no id.');
    else if (ids[n.id]) errors.push('Two steps have the id "' + n.id + '".');
    ids[n.id] = n;
  });
  if (!flow.flowId) errors.push('The flow has no flowId.');
  if (!ids[flow.start]) errors.push('The start step "' + flow.start + '" does not exist.');
  flow.nodes.forEach((n) => {
    targets(n).forEach(([k, t]) => { if (!ids[t]) errors.push('"' + n.id + '" ' + k + ' goes to "' + t + '", which does not exist.'); });
    if (n.type === 'ask') {
      if (!n.slot) errors.push('Ask "' + n.id + '" has no field (slot).');
      else if (!/^[a-z][a-z0-9_]{0,99}$/.test(n.slot)) errors.push('Field "' + n.slot + '" must be lowercase letters, digits and _.');
      if (!String(n.prompt || '').trim()) errors.push('Ask "' + n.id + '" has no question.');
      if (n.input && n.input.kind === 'choice' && !n.input.optionsFrom && !(n.input.options || []).length) errors.push('Choice "' + n.id + '" has no options.');
    }
    const ports = targets(n).length;
    if (n.type !== 'end' && !ports && !(n.type === 'condition' && n.else)) warnings.push('"' + n.id + '" is not connected to a next step.');
  });
  // reachability
  const seen = {}, stack = [flow.start];
  while (stack.length) { const id = stack.pop(); if (!id || seen[id] || !ids[id]) continue; seen[id] = true; targets(ids[id]).forEach(([, t]) => stack.push(t)); }
  flow.nodes.forEach((n) => { if (n.id && !seen[n.id]) warnings.push('"' + n.id + '" can never be reached from the start.'); });
  if (!flow.nodes.some((n) => n.type === 'end')) warnings.push('The flow has no End step.');
  return { errors, warnings };
}

// ---- "requires": [{type, ...props}] — a step must exist with these properties
function get(n, key) {
  if (key === 'kind') return (n.input || {}).kind || (n.type === 'ask' ? 'text' : undefined);
  if (key === 'optionsFrom' || key === 'optionsParams' || key === 'min' || key === 'max' || key === 'required' || key === 'minDate' || key === 'maxDate' || key === 'display')
    return (n.input || {})[key];
  if (key === 'validator') return (n.validators || []).map((v) => v.type);
  return key.split('.').reduce((o, k) => (o == null ? undefined : o[k]), n);
}
function matches(n, req) {
  return Object.keys(req).every((k) => {
    if (k === 'why' || k === 'count') return true;
    const want = req[k], have = get(n, k);
    if (k === 'validator') return (have || []).indexOf(want) >= 0;
    if (want === true) return have !== undefined && have !== null && have !== '' && have !== false;
    if (Array.isArray(want)) return Array.isArray(have) && want.every((w) => have.some((h) => JSON.stringify(h).includes(JSON.stringify(w).replace(/^"|"$/g, ''))));
    if (want && typeof want === 'object') return have && typeof have === 'object' && Object.keys(want).every((x) => String(have[x]) === String(want[x]));
    return String(have) === String(want);
  });
}
function describe(req) {
  return Object.keys(req).filter((k) => k !== 'why' && k !== 'count').map((k) => k + ' = ' + JSON.stringify(req[k])).join(', ');
}

// ---- engine with test doubles
function reply(spec, payload) {
  if (!Array.isArray(spec)) return spec;
  for (const r of spec) {
    if (!r.match) return r.reply;
    const at = (k) => k.split('.').reduce((o, x) => (o == null ? undefined : o[x]), payload || {});
    if (Object.keys(r.match).every((k) => String(at(k)).toLowerCase() === String(r.match[k]).toLowerCase())) return r.reply;
  }
  return {};
}
function buildEngine(flow, mocks) {
  mocks = mocks || {};
  const connectors = {};
  Object.keys(mocks.connectors || {}).forEach((id) => { connectors[id] = (p) => JSON.parse(JSON.stringify(reply(mocks.connectors[id], p))); });
  const lovs = {};
  const lovIds = new Set();
  flow.nodes.forEach((n) => {
    [n.input].concat((n.fields || []).map((f) => f.input)).forEach((i) => { if (i && i.optionsFrom) lovIds.add(i.optionsFrom); });
  });
  lovIds.forEach((id) => {
    const rows = (mocks.lovs || {})[id] || DEFAULT_LOVS[id] || [{ value: 'A', label: 'Option A' }, { value: 'B', label: 'Option B' }];
    lovs[id] = (req) => rows.filter((r) => Object.keys(req.params || {}).every((p) => !(p in r) || String(r[p]) === String(req.params[p])));
  });
  const dataSources = {};
  const srcIds = new Set(flow.nodes.filter((n) => n.source).map((n) => n.source));
  flow.nodes.filter((n) => n.type === 'chat').forEach((n) => (n.data || []).forEach((d) => { if (d && d.source) srcIds.add(d.source); }));
  srcIds.forEach((id) => {
    const d = (mocks.sources || {})[id] || DEFAULT_SOURCES[id];
    if (!d) return;
    dataSources[id] = FC.createMemorySource({ rows: JSON.parse(JSON.stringify(d.rows)), key: '_key', versionField: '_version', fields: d.fields });
  });
  const cursor = {};
  const aiProviders = {}, aiTools = {}, aiSkills = {};
  flow.nodes.filter((n) => n.provider).forEach((n) => {
    // internal: chat steps with data sources only use providers marked internal (data stays in the database)
    aiProviders[n.provider] = { toolMode: 'native', internal: true, call: (req) => {
      const node = flow.nodes.find((x) => x.id === req.nodeId);
      if (req.purpose === 'chatSummary') return { content: (mocks.chatSummary || 'A summary of the chat.') };
      if (node && node.type === 'chat') {
        const chats = mocks.chat || {};
        const steps = chats[node.id] || chats[Object.keys(chats)[0]] || [];
        const st = steps[cursor[node.id] = cursor[node.id] || 0];
        cursor[node.id]++;
        if (!st) return { content: '(The test script ended.)' };
        if (st.tool) return { content: st.say || null, tool_calls: [{ id: 'c' + cursor[node.id], type: 'function', function: { name: st.tool, arguments: JSON.stringify(st.args || {}) } }] };
        return { content: String(st.reply || '') };
      }
      if (node && node.type === 'understand') return { content: JSON.stringify((mocks.understand || {})[node.id] || {}) };
      const steps = (mocks.agent || {})[req.nodeId] || [];
      if (req.messages.length <= 2) cursor[req.nodeId] = 0;
      const st = steps[cursor[req.nodeId] = cursor[req.nodeId] || 0];
      cursor[req.nodeId]++;
      if (!st) return { content: null, tool_calls: [{ id: 'end', type: 'function', function: { name: 'give_up', arguments: '{"reason":"the test script ended"}' } }] };
      if (st.tool) return { content: st.say || null, tool_calls: [{ id: 'c' + cursor[req.nodeId], type: 'function', function: { name: st.tool, arguments: JSON.stringify(st.args || {}) } }] };
      return { content: String(st.reply || '') };
    } };
    (n.tools || []).forEach((t) => {
      const m = (mocks.tools || {})[t] || {};
      aiTools[t] = { description: m.description || t, type: 'connector', target: 'tool:' + t, write: !!m.write, card: m.card || null };
      connectors['tool:' + t] = () => JSON.parse(JSON.stringify(m.reply || { ok: true }));
    });
    (n.skills || []).forEach((s) => { aiSkills[s] = { name: s, description: s, content: (mocks.skills || {})[s] || 'Skill text.' }; });
  });
  const sent = { emails: [], posts: [], rest: [], workflows: [] };
  const eng = FC.createEngine({
    flows: [flow], connectors, lovs, dataSources, aiProviders, aiTools, aiSkills, appUser: mocks.appUser || 'TRAINEE',
    knowledge: flow.nodes.some((n) => n.type === 'chat') ? FC.createMemoryKnowledge(SAMPLE_KNOWLEDGE) : undefined,
    sendEmail: (m) => { sent.emails.push(m); return { ok: true }; },
    postToTeams: (m) => { sent.posts.push(m); return { ok: true }; },
    rest: (req) => { sent.rest.push(req); const r = (mocks.rest || {})[req.nodeId] || { status: 200, body: {} }; return { status: r.status || 200, body: r.body === undefined ? null : r.body }; },
    startWorkflow: (req) => { sent.workflows.push(req); return (mocks.workflow || {}).workflowId || 1001; }
  });
  return { eng, sent };
}

async function runScenario(flow, mocks, sc) {
  const merged = Object.assign({}, mocks || {});
  Object.keys(sc.mocks || {}).forEach((k) => { merged[k] = Object.assign({}, merged[k] || {}, sc.mocks[k]); });
  const { eng, sent } = buildEngine(flow, merged);
  const log = [];
  let t = await eng.start(flow.flowId, sc.context || {});
  const collect = (turn) => turn.messages.forEach((m) => {
    log.push(m.text || (m.items ? m.items.map((x) => x.label + ': ' + x.display).join(' · ') : '') || '');
    (m.citations || []).forEach((c) => log.push('[source] ' + [c.title, c.heading].filter(Boolean).join(' > ')));
  });
  collect(t);
  for (const step of sc.steps || []) {
    let payload;
    if ('say' in step) payload = { value: step.say };
    else if ('pick' in step) {
      const items = (t.await && t.await.items) || [];
      const it = items[step.pick - 1];
      payload = it ? { pick: it.token } : { value: String(step.pick) };
    } else if ('file' in step) payload = { file: step.file };
    else if ('attach' in step) payload = { command: 'upload', file: step.attach };
    else payload = Object.assign({}, step);
    if (t.status !== 'in_progress') return { ok: false, msg: 'The conversation already ended (' + t.status + ') before the step ' + JSON.stringify(step) + '.', log };
    t = await eng.input(t.sessionId, payload);
    collect(t);
  }
  const st = eng.getState(t.sessionId);
  const ex = sc.expect || {}, problems = [];
  if (ex.status && t.status !== ex.status) problems.push('expected the conversation to be ' + ex.status + ', but it is ' + t.status + (t.await ? ' (waiting at "' + t.await.nodeId + '")' : ''));
  if (ex.await && (!t.await || t.await.nodeId !== ex.await)) problems.push('expected it to wait at "' + ex.await + '", but it waits at ' + (t.await ? '"' + t.await.nodeId + '"' : 'nothing'));
  Object.keys(ex.slots || {}).forEach((k) => {
    const want = ex.slots[k];
    const have = k.indexOf('.') > 0 && st.records && st.records[k.split('.')[0]] ? st.records[k.split('.')[0]].current[k.split('.')[1]] : st.slots[k];
    if (want === null ? have != null && have !== '' : JSON.stringify(have) !== JSON.stringify(want)) problems.push('expected ' + k + ' = ' + JSON.stringify(want) + ', got ' + (have === undefined ? '(empty)' : JSON.stringify(have)));
  });
  const all = log.join('\n');
  (ex.text || []).forEach((s) => { if (all.toLowerCase().indexOf(String(s).toLowerCase()) < 0) problems.push('expected the chat to say "' + s + '"'); });
  (ex.notText || []).forEach((s) => { if (all.toLowerCase().indexOf(String(s).toLowerCase()) >= 0) problems.push('the chat should not say "' + s + '"'); });
  if (ex.emails !== undefined && sent.emails.length !== ex.emails) problems.push('expected ' + ex.emails + ' email(s), sent ' + sent.emails.length);
  if (ex.restCalls !== undefined && sent.rest.length !== ex.restCalls) problems.push('expected ' + ex.restCalls + ' REST call(s), made ' + sent.rest.length);
  if (ex.workflows !== undefined && sent.workflows.length !== ex.workflows) problems.push('expected ' + ex.workflows + ' workflow(s) started, started ' + sent.workflows.length);
  return { ok: !problems.length, msg: problems.join('; '), log };
}

async function checkLab(lab, flowFile, opts) {
  const dir = path.join(LABS, lab);
  if (!fs.existsSync(path.join(dir, 'check.json'))) { console.log(BAD + ' No lab "' + lab + '" (looked in ' + dir + ').'); return false; }
  const spec = JSON.parse(fs.readFileSync(path.join(dir, 'check.json'), 'utf8'));
  const file = flowFile || path.join(dir, 'solution.json');
  let flow;
  try { flow = JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (e) { console.log(BAD + ' Could not read ' + file + ': ' + e.message); return false; }
  console.log('\n' + paint(1, lab + ' · ' + spec.title) + paint(2, '  (' + path.relative(process.cwd(), file) + ')'));
  let ok = true;

  const l = lint(flow);
  l.errors.forEach((e) => { ok = false; console.log('  ' + BAD + ' ' + e); });
  if (!opts.quiet) l.warnings.forEach((w) => console.log('  ' + WARN + ' ' + w));
  if (!l.errors.length) console.log('  ' + OK + ' Structure: every connection leads to a step that exists');
  if (l.errors.length) return false;

  (spec.requires || []).forEach((req) => {
    const n = flow.nodes.filter((x) => matches(x, req)).length;
    const need = req.count || 1;
    if (n >= need) console.log('  ' + OK + ' ' + (req.why || 'Has a ' + req.type + ' step'));
    else { ok = false; console.log('  ' + BAD + ' ' + (req.why || 'Missing a step') + paint(2, '  [needs ' + (need > 1 ? need + ' steps with ' : 'a step with ') + describe(req) + ']')); }
  });

  // flow-level settings: {key: 'bindings.email.apex' | 'resumeText' | 'piiSlots', includes?, absent?, why}
  (spec.flowRequires || []).forEach((req) => {
    const v = req.key.split('.').reduce((o, k) => (o == null ? undefined : o[k]), flow);
    const good = req.absent ? (v === undefined || v === null || v === false)
      : req.includes !== undefined ? Array.isArray(v) && v.indexOf(req.includes) >= 0
      : v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && !v.length);
    if (good) console.log('  ' + OK + ' ' + req.why);
    else { ok = false; console.log('  ' + BAD + ' ' + req.why + paint(2, '  [flow setting ' + req.key + (req.absent ? ' should be off' : req.includes ? ' should include ' + req.includes : ' is not set') + ']')); }
  });

  for (const sc of spec.scenarios || []) {
    let r;
    try { r = await runScenario(flow, spec.mocks, sc); }
    catch (e) { r = { ok: false, msg: 'the engine stopped with an error: ' + e.message, log: [] }; }
    if (r.ok) console.log('  ' + OK + ' Conversation: ' + sc.name);
    else {
      ok = false;
      console.log('  ' + BAD + ' Conversation: ' + sc.name + ' — ' + r.msg);
      if (sc.hint) console.log('    ' + paint(36, 'Hint: ' + sc.hint));
      if (opts.verbose) r.log.forEach((m) => console.log(paint(2, '      | ' + m)));
    }
  }
  console.log('  ' + (ok ? paint(32, 'PASS') : paint(31, 'NOT YET') + paint(2, '  (run with --verbose to see the conversation)')));
  return ok;
}

(async () => {
  const args = process.argv.slice(2);
  const opts = { verbose: args.includes('--verbose') || args.includes('-v'), quiet: args.includes('--quiet') };
  const pos = args.filter((a) => !a.startsWith('-'));
  if (args.includes('--all')) {
    const labs = fs.readdirSync(LABS).filter((d) => /^L\d\d$/.test(d)).sort();
    let pass = 0;
    for (const lab of labs) if (await checkLab(lab, null, opts)) pass++;
    console.log('\n' + pass + ' of ' + labs.length + ' solutions pass.');
    process.exitCode = pass === labs.length ? 0 : 1;
    return;
  }
  if (!pos.length) {
    console.log('Usage: node training/check.js L05 my-flow.json   (or --all, --verbose)');
    process.exitCode = 2; return;
  }
  const lab = pos[0].toUpperCase().replace(/^L(\d)$/, 'L0$1');
  process.exitCode = (await checkLab(lab, pos[1] ? path.resolve(pos[1]) : null, opts)) ? 0 : 1;
})();
