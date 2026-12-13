// Owner: Sukarna Chinchod
/*!
 * FlowChat packages: move flows between environments (development -> test -> production).
 *
 * A package is one JSON file holding one or more flows plus every definition they use:
 * lookup lists, agent tools and skills, data sources and (for admins) connectors, REST APIs and
 * AI models. Secrets never go into a package: header values are blanked, and Web Credentials,
 * wallets and PL/SQL functions are listed under "setup" for the target environment.
 *
 * Pure functions, no DOM: the designer uses them (window.FlowChatPackage), tests/package.test.js tests them.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FlowChatPackage = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var FORMAT = 'flowchat-package';
  var FORMAT_VERSION = 1;
  // Order of import: what others refer to comes first (tools refer to connectors, lists, sources and APIs).
  var KINDS = ['connectors', 'endpoints', 'providers', 'lovs', 'sources', 'tools', 'skills', 'collections', 'flows'];
  var ADMIN_KINDS = ['connectors', 'endpoints', 'providers', 'collections'];
  var LABELS = {
    connectors: ['Connector', 'Connectors'], endpoints: ['REST API', 'REST APIs'], providers: ['AI model', 'AI models'],
    lovs: ['Lookup list', 'Lookup lists'], sources: ['Data source', 'Data sources'], tools: ['Agent tool', 'Agent tools'],
    skills: ['Agent skill', 'Agent skills'], collections: ['Document collection', 'Document collections'], flows: ['Flow', 'Flows']
  };
  // The keys a package keeps for each kind (anything else, such as sample rows, stays behind).
  var KEYS = {
    connectors: ['type', 'target', 'description', 'enabled'],
    endpoints: ['baseUrl', 'methods', 'credential', 'wallet', 'headers', 'timeout', 'maxKb', 'description', 'enabled'],
    providers: ['baseUrl', 'model', 'credential', 'wallet', 'toolMode', 'temperature', 'maxTokens', 'timeout', 'headers', 'description', 'enabled'],
    lovs: ['type', 'query', 'target', 'description', 'enabled'],
    sources: ['sourceType', 'objectName', 'keyColumn', 'versionColumn', 'rowFilter', 'searchTarget', 'getTarget', 'updateTarget', 'fields', 'enabled'],
    tools: ['type', 'target', 'description', 'parameters', 'request', 'write', 'confirmText', 'maxRows', 'titleTemplate', 'subtitleTemplate', 'card', 'enabled'],
    skills: ['name', 'description', 'content', 'enabled'],
    // documents are not in packages (they can be large and confidential): listed under "setup"
    collections: ['title', 'description', 'roles', 'chunkWords', 'chunkOverlap', 'searchMode', 'enabled']
  };
  var TOOL_TARGET = { CONNECTOR: 'connectors', LOV: 'lovs', SEARCH: 'sources', REST: 'endpoints' };

  function clone(o) { return o == null ? o : JSON.parse(JSON.stringify(o)); }
  function label(kind, n) { return LABELS[kind][n === 1 ? 0 : 1]; }
  function isAdminKind(kind) { return ADMIN_KINDS.indexOf(kind) >= 0; }
  function emptyKinds() { var o = {}; KINDS.forEach(function (k) { o[k] = []; }); return o; }
  function pushUnique(arr, v) { if (v && arr.indexOf(v) < 0) arr.push(v); }

  // Only the keys a package keeps; header values are blanked (names only).
  function clean(kind, def) {
    var out = {};
    (KEYS[kind] || []).forEach(function (k) {
      if (def[k] === undefined || def[k] === null || def[k] === '') return;
      out[k] = clone(def[k]);
    });
    if (out.headers) {
      var h = {};
      Object.keys(out.headers).sort().forEach(function (n) { h[n] = null; });
      out.headers = h;
      if (!Object.keys(h).length) delete out.headers;
    }
    if (kind === 'tools' && out.type) out.type = String(out.type).toUpperCase();
    if (kind === 'lovs' && out.type) out.type = String(out.type).toUpperCase();
    if (kind === 'sources' && Array.isArray(out.fields)) {
      out.fields = out.fields.map(function (f) {
        var g = {};
        ['field', 'column', 'type', 'searchable', 'ops', 'updatable', 'mask', 'groupable', 'aggregatable'].forEach(function (k) { if (f[k] != null && f[k] !== '') g[k] = f[k]; });
        return g;
      }).sort(function (a, b) { return a.field < b.field ? -1 : a.field > b.field ? 1 : 0; });
    }
    if (out.enabled === undefined) out.enabled = true;
    return out;
  }

  // ---------------------------------------------------------------------------------- what a flow uses
  // {lovs, connectors, sources, endpoints, providers, tools, skills}: ids used directly by the flow's steps.
  function usesOf(flow) {
    var u = { lovs: [], connectors: [], sources: [], endpoints: [], providers: [], tools: [], skills: [], collections: [] };
    var lov = function (spec) { if (spec && spec.kind === 'choice' && spec.optionsFrom) pushUnique(u.lovs, spec.optionsFrom); };
    (flow.nodes || []).forEach(function (n) {
      switch (n.type) {
        case 'ask':
          lov(n.input);
          (n.validators || []).forEach(function (v) { if (v.type === 'server') pushUnique(u.connectors, v.connector); });
          break;
        case 'changeFields': case 'repeat': (n.fields || []).forEach(function (f) { lov(f.input); }); break;
        case 'lookup': case 'submit': case 'verify': case 'email': case 'teams': pushUnique(u.connectors, n.connector); break;
        case 'findRecord': case 'bulkUpdate': pushUnique(u.sources, n.source); break;
        case 'rest': pushUnique(u.endpoints, n.endpoint); break;
        case 'understand': pushUnique(u.providers, n.provider); break;
        case 'chat':
          pushUnique(u.providers, n.provider);
          (n.data || []).forEach(function (d) { if (d && d.source) pushUnique(u.sources, d.source); });
          (n.tools || []).forEach(function (t) { pushUnique(u.tools, t); });
          (n.skills || []).forEach(function (t) { pushUnique(u.skills, t); });
          ((n.knowledge && n.knowledge.collections) || []).forEach(function (c) { pushUnique(u.collections, c); });
          break;
        case 'agent':
          pushUnique(u.providers, n.provider);
          (n.tools || []).forEach(function (t) { pushUnique(u.tools, t); });
          (n.skills || []).forEach(function (t) { pushUnique(u.skills, t); });
          break;
      }
    });
    return u;
  }

  function byId(list) {
    var m = {};
    if (Array.isArray(list)) list.forEach(function (x) { m[x.id] = x; });
    else if (list) Object.keys(list).forEach(function (id) { m[id] = Object.assign({ id: id }, list[id]); });
    return m;
  }

  // What the target environment must provide by hand: credentials, header values, wallets, functions.
  function setupNotes(kind, id, def) {
    var out = [], what = label(kind, 1) + ' "' + id + '"';
    var add = function (text) { out.push({ kind: kind, id: id, text: text }); };
    if (def.credential) add(what + ' signs in with the Web Credential ' + def.credential + '. Create it in the target workspace.');
    Object.keys(def.headers || {}).forEach(function (h) { add(what + ' sends the header ' + h + '. Enter its value in the Admin tab after importing.'); });
    if (def.wallet) add(what + ' uses the wallet ' + def.wallet + '. Check that path on the target database.');
    if (def.baseUrl) {
      var host = (/^https?:\/\/([^/:?#]+)/i.exec(def.baseUrl) || [])[1];
      if (host) add(what + ' calls ' + host + ': the target database needs a network ACL for it.');
    }
    if (kind === 'connectors' && String(def.type || 'PLSQL').toUpperCase() === 'PLSQL' && def.target) add(what + ' runs the PL/SQL function ' + def.target + '. Install it on the target first.');
    if (kind === 'lovs' && def.type === 'PLSQL') add(what + ' is a PL/SQL list (function ' + def.target + '). Create it with SQL on the target: the designer cannot.');
    if (kind === 'sources' && def.sourceType === 'PLSQL') add(what + ' is a PL/SQL data source. Create it with SQL on the target: the designer cannot.');
    if (kind === 'sources' && def.sourceType !== 'PLSQL' && def.objectName) add(what + ' reads ' + def.objectName + ', which must exist on the target.');
    if (kind === 'collections') {
      add(what + ': documents are not in packages. Upload them on the target\'s Knowledge tab' +
        (def.documents ? ' (' + def.documents + ' here' + (def.titles && def.titles.length ? ': ' + def.titles.join(', ') : '') + ')' : '') + '.');
      if (def.roles) add(what + ' is limited to the APEX roles ' + def.roles + ': the target application needs them.');
    }
    return out;
  }

  // ------------------------------------------------------------------------------------------- export
  // input: {flows: [definition], meta: listMeta result, sources: listSources result, admin: boolean, from, now}
  // returns {pkg, missing: [{kind, id, usedBy}]}: missing = used but not defined in this environment.
  function build(input) {
    var meta = input.meta || {}, admin = !!input.admin;
    var have = {};
    ['lovs', 'tools', 'skills', 'connectors', 'endpoints', 'providers', 'collections'].forEach(function (k) { have[k] = byId(meta[k]); });
    have.sources = byId(input.sources || {});
    var want = emptyKinds(), usedBy = {}, missing = [];
    var need = function (kind, id, by) {
      if (!id) return;
      var key = kind + ':' + id;
      (usedBy[key] = usedBy[key] || []).indexOf(by) < 0 && usedBy[key].push(by);
      if (want[kind].indexOf(id) >= 0) return;
      want[kind].push(id);
      if (kind === 'tools' && have.tools[id]) {
        var t = have.tools[id], tk = TOOL_TARGET[String(t.type || '').toUpperCase()];
        if (tk) need(tk, t.target, 'tool ' + id);
      }
    };
    var flows = (input.flows || []).map(function (f) {
      var d = clone(f);
      delete d.version;
      var u = usesOf(d);
      Object.keys(u).forEach(function (k) { u[k].forEach(function (id) { need(k, id, 'flow ' + d.flowId); }); });
      return d;
    });
    var pkg = { format: FORMAT, formatVersion: FORMAT_VERSION, exportedAt: input.now || new Date().toISOString() };
    if (input.from) pkg.exportedFrom = input.from;
    pkg.flows = flows;
    var requires = {}, setup = [];
    KINDS.forEach(function (kind) {
      if (kind === 'flows') return;
      var ids = want[kind].slice().sort();
      if (isAdminKind(kind) && !admin) {
        // Without admin rights the designer can't read these definitions: the target must already have them.
        if (ids.length) requires[kind] = ids;
        return;
      }
      var out = [];
      ids.forEach(function (id) {
        var def = have[kind][id];
        if (!def) { missing.push({ kind: kind, id: id, usedBy: usedBy[kind + ':' + id] || [] }); return; }
        var c = clean(kind, def);
        out.push(Object.assign({ id: id }, c));
        setup = setup.concat(setupNotes(kind, id, kind === 'collections' ? Object.assign({ documents: def.documents, titles: def.titles }, c) : c));
      });
      if (out.length) pkg[kind] = out;
    });
    if (Object.keys(requires).length) {
      pkg.requires = requires;
      Object.keys(requires).forEach(function (kind) {
        requires[kind].forEach(function (id) {
          setup.push({ kind: kind, id: id, text: label(kind, 1) + ' "' + id + '" is not in this package (only an admin can export it). It must already exist on the target.' });
        });
      });
    }
    if (setup.length) pkg.setup = setup;
    return { pkg: pkg, missing: missing };
  }

  // ------------------------------------------------------------------------------------------- import
  // Reads a package file's text; throws an Error with a message for people.
  function read(text) {
    var pkg;
    try { pkg = typeof text === 'string' ? JSON.parse(text) : text; }
    catch (e) { throw new Error('This file is not valid JSON.'); }
    if (!pkg || typeof pkg !== 'object') throw new Error('This file is not a FlowChat package.');
    if (pkg.format !== FORMAT) {
      if (Array.isArray(pkg.nodes) && pkg.flowId) throw new Error('This is a single flow, not a package. Use Open… to load it.');
      throw new Error('This file is not a FlowChat package.');
    }
    if (Number(pkg.formatVersion) > FORMAT_VERSION) throw new Error('This package was made by a newer designer (format ' + pkg.formatVersion + '). Update FlowChat here first.');
    KINDS.forEach(function (k) {
      if (pkg[k] !== undefined && !Array.isArray(pkg[k])) throw new Error('The package\'s "' + k + '" is not a list.');
      (pkg[k] || []).forEach(function (x, i) {
        var id = k === 'flows' ? x && x.flowId : x && x.id;
        if (!id || typeof id !== 'string') throw new Error(label(k, 1) + ' #' + (i + 1) + ' in the package has no id.');
      });
    });
    return pkg;
  }

  // Key-order-independent comparison that treats missing, null and '' alike.
  function norm(v) {
    if (Array.isArray(v)) return v.map(norm);
    if (v && typeof v === 'object') {
      var o = {};
      Object.keys(v).sort().forEach(function (k) { if (v[k] !== undefined && v[k] !== null && v[k] !== '') o[k] = norm(v[k]); });
      return o;
    }
    return v;
  }
  function same(a, b) { return JSON.stringify(norm(a)) === JSON.stringify(norm(b)); }
  function changedKeys(a, b) {
    var keys = {};
    Object.keys(a || {}).concat(Object.keys(b || {})).forEach(function (k) { keys[k] = true; });
    return Object.keys(keys).filter(function (k) { return !same((a || {})[k], (b || {})[k]); }).sort();
  }
  function flowBody(d) { var c = clone(d) || {}; delete c.version; delete c.ui; return c; }

  // current: {meta: listMeta result, sources: listSources result, flows: {flowId: latest definition or null},
  //           admin: boolean, present: {connectors: [ids], endpoints: [ids], providers: [ids]} (what a non-admin can see)}
  // returns [{kind, id, state, changes, note}] in import order. state:
  //   new | changed | same: what Import would do;  blocked: can't be imported here (note says why);
  //   present: already exists, not compared (no admin rights);  missing: required but neither here nor in the package.
  function compare(pkg, current) {
    var meta = current.meta || {}, admin = !!current.admin, present = current.present || {};
    var items = [];
    var have = {};
    ['lovs', 'tools', 'skills', 'connectors', 'endpoints', 'providers', 'collections'].forEach(function (k) { have[k] = byId(meta[k]); });
    have.sources = byId(current.sources || {});
    KINDS.forEach(function (kind) {
      (pkg[kind] || []).forEach(function (x) {
        var id = kind === 'flows' ? x.flowId : x.id, item = { kind: kind, id: id, changes: [] };
        if (kind === 'flows') {
          var cur = (current.flows || {})[id];
          if (!cur) { item.state = 'new'; item.note = 'Saved as a draft: publish it to use it.'; }
          else if (same(flowBody(cur), flowBody(x))) item.state = 'same';
          else {
            item.state = 'changed';
            item.changes = changedKeys(flowBody(cur), flowBody(x));
            item.note = 'Saved as a draft. Whatever is published now keeps running until you publish.';
          }
          items.push(item);
          return;
        }
        var def = clean(kind, x);
        if (isAdminKind(kind) && !admin) {
          var here = (present[kind] || []).indexOf(id) >= 0;
          item.state = here ? 'present' : 'blocked';
          item.note = here ? 'Already here. Only an admin can compare or update it.' : 'Not here, and only an admin can add it.';
          if (kind === 'collections' && !here) item.note += ' Its documents are uploaded separately.';
          items.push(item);
          return;
        }
        var old = have[kind][id];
        if (old) {
          var oc = clean(kind, old);
          if (same(oc, def)) item.state = 'same';
          else {
            item.changes = changedKeys(oc, def);
            if (kind === 'lovs' && (oc.type === 'PLSQL' || def.type === 'PLSQL') && oc.type !== def.type) {
              item.state = 'blocked'; item.note = 'One side is a PL/SQL list. Change its type with SQL.';
            } else if (kind === 'sources' && (oc.sourceType === 'PLSQL' || def.sourceType === 'PLSQL')) {
              item.state = 'blocked'; item.note = 'PL/SQL data sources are changed with SQL, not imported.';
            } else item.state = 'changed';
          }
        } else if (kind === 'lovs' && def.type === 'PLSQL') {
          item.state = 'blocked'; item.note = 'PL/SQL lists are created with SQL, not imported.';
        } else if (kind === 'sources' && def.sourceType === 'PLSQL') {
          item.state = 'blocked'; item.note = 'PL/SQL data sources are created with SQL, not imported.';
        } else {
          item.state = 'new';
          if (kind === 'collections') item.note = 'Created empty: upload its documents on the Knowledge tab.';
        }
        items.push(item);
      });
    });
    // What the package says the target must already have (exported without admin rights).
    Object.keys(pkg.requires || {}).forEach(function (kind) {
      if (KINDS.indexOf(kind) < 0) return;
      (pkg.requires[kind] || []).forEach(function (id) {
        var here = admin ? !!have[kind] && !!have[kind][id] : (present[kind] || []).indexOf(id) >= 0;
        items.push({ kind: kind, id: id, changes: [], state: here ? 'present' : 'missing',
                     note: here ? 'Already here (not in the package).' : 'Not in the package and not here: set it up in the Admin tab first.' });
      });
    });
    return items.sort(function (a, b) { return KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind); });
  }

  // Which items Import can apply.
  function importable(item) { return item.state === 'new' || item.state === 'changed'; }

  // Problems with a selection: [{level, text}]. error: a ticked tool whose target is neither here nor
  // ticked (the import would fail). warning: a flow whose definitions aren't (its draft still saves), anything missing.
  // selected: {"kind:id": true}
  function problems(pkg, items, selected) {
    var out = [], st = {};
    items.forEach(function (i) { st[i.kind + ':' + i.id] = i; });
    var ok = function (kind, id) {
      var i = st[kind + ':' + id];
      if (!i) return true;                       // not in the package: the check on the target will tell
      if (i.state === 'same' || i.state === 'present') return true;
      if (i.state === 'changed') return true;    // an older version is here
      return i.state === 'new' && !!selected[kind + ':' + id];
    };
    var toolsById = byId(pkg.tools || []);
    items.forEach(function (i) {
      var key = i.kind + ':' + i.id;
      if (i.state === 'missing') out.push({ level: 'warning', text: label(i.kind, 1) + ' "' + i.id + '": ' + i.note });
      if (!selected[key] || !importable(i)) return;
      if (i.kind === 'tools') {
        var t = toolsById[i.id], tk = t && TOOL_TARGET[String(t.type || '').toUpperCase()];
        if (tk && !ok(tk, t.target)) out.push({ level: 'error', text: 'Agent tool "' + i.id + '" needs ' + label(tk, 1).toLowerCase() + ' "' + t.target + '", which is not here and not ticked.' });
      }
      if (i.kind === 'flows') {
        var f = (pkg.flows || []).find(function (x) { return x.flowId === i.id; }), u = usesOf(f);
        Object.keys(u).forEach(function (k) {
          u[k].forEach(function (id) {
            if (!ok(k, id)) out.push({ level: 'warning', text: 'Flow "' + i.id + '" uses ' + label(k, 1).toLowerCase() + ' "' + id + '", which is not here and not ticked. Its draft saves, but it cannot be published until it is.' });
          });
        });
      }
    });
    return out;
  }

  // The importPackage request: {items: [{kind, id, def}]} in import order.
  function request(pkg, items, selected) {
    var out = [];
    items.forEach(function (i) {
      if (!importable(i) || !selected[i.kind + ':' + i.id]) return;
      var src = (pkg[i.kind] || []).find(function (x) { return (i.kind === 'flows' ? x.flowId : x.id) === i.id; });
      var def = i.kind === 'flows' ? flowBody(src) : clean(i.kind, src);
      if (i.kind === 'flows' && src.ui) def.ui = clone(src.ui);
      if (def.headers && i.state === 'new') delete def.headers;      // no values to store yet (see setup)
      out.push({ kind: i.kind, id: i.id, def: def });
    });
    return { items: out.sort(function (a, b) { return KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind); }) };
  }

  function fileName(pkg) {
    var ids = (pkg.flows || []).map(function (f) { return f.flowId; });
    var base = ids.length === 1 ? ids[0] : ids.length ? ids.length + '-flows' : 'definitions';
    return base + '.fcpkg.json';
  }

  return { FORMAT: FORMAT, FORMAT_VERSION: FORMAT_VERSION, KINDS: KINDS, ADMIN_KINDS: ADMIN_KINDS, label: label,
           usesOf: usesOf, clean: clean, build: build, read: read, compare: compare, importable: importable,
           problems: problems, request: request, fileName: fileName, same: same };
}));
