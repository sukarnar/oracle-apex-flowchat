// Owner: Sukarna Chinchod
/*!
 * FlowChat statistics: how a flow's conversations went, from FC_DESIGNER's flowStats.
 *
 * Input (one row per conversation, newest first):
 *   sessions: [{id, v: version, status: in_progress|completed|failed, c: started (ISO), u: last activity (ISO),
 *               node: current step, usage: {agentNodeId: {calls, ms, tools, in, out}}}]
 *   nodes:    [{node, sessions: conversations that reached it, answers: answers given there,
 *               medSecs: median seconds people took to answer}]
 * Pure functions, no DOM: the designer uses them (window.FlowChatStats), tests/stats.test.js tests them.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FlowChatStats = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var IDLE_MINUTES = 30;   // an unfinished conversation idle this long counts as abandoned

  function ms(iso) { var t = Date.parse(iso); return isNaN(t) ? null : t; }

  // completed | failed | abandoned | active
  function outcome(row, now, idleMinutes) {
    if (row.status === 'completed') return 'completed';
    if (row.status === 'failed') return 'failed';
    var u = ms(row.u);
    var idle = (idleMinutes || IDLE_MINUTES) * 60000;
    return u !== null && (now - u) > idle ? 'abandoned' : 'active';
  }

  function median(list) {
    if (!list.length) return null;
    var s = list.slice().sort(function (a, b) { return a - b; }), m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  }

  // input: {sessions, nodes, now (ms or ISO), idleMinutes}
  function summarize(input) {
    var now = typeof input.now === 'number' ? input.now : (ms(input.now) || Date.now());
    var idle = input.idleMinutes || IDLE_MINUTES;
    var rows = input.sessions || [];
    var out = { total: rows.length, outcomes: { completed: 0, failed: 0, abandoned: 0, active: 0 } };
    var durations = [], byVersion = {}, byDay = {}, drop = {}, agents = {}, chats = {};
    rows.forEach(function (r) {
      var o = outcome(r, now, idle), c = ms(r.c), u = ms(r.u);
      out.outcomes[o]++;
      if (o === 'completed' && c !== null && u !== null) durations.push((u - c) / 1000);
      var v = byVersion[r.v] = byVersion[r.v] || { version: r.v, total: 0, completed: 0, finished: 0 };
      v.total++;
      if (o === 'completed') v.completed++;
      if (o !== 'active') v.finished++;
      if (r.c) {
        var d = String(r.c).slice(0, 10), day = byDay[d] = byDay[d] || { day: d, started: 0, completed: 0 };
        day.started++;
        if (o === 'completed') day.completed++;
      }
      if ((o === 'abandoned' || o === 'failed') && r.node) {
        var k = drop[r.node] = drop[r.node] || { node: r.node, abandoned: 0, failed: 0, count: 0 };
        k[o]++; k.count++;
      }
      Object.keys(r.usage || {}).forEach(function (n) {
        var x = r.usage[n] || {}, a = agents[n] = agents[n] || { node: n, sessions: 0, calls: 0, ms: 0, tools: 0, in: 0, out: 0 };
        a.sessions++;
        ['calls', 'ms', 'tools', 'in', 'out'].forEach(function (f) { a[f] += Number(x[f]) || 0; });
      });
      // Chat steps (state.chatStats): turns, answers with citations / "I don't know", ratings, exits, uploads
      Object.keys(r.chat || {}).forEach(function (n) {
        var x = r.chat[n] || {}, ch = chats[n] = chats[n] || { node: n, sessions: 0, turns: 0, cited: 0, uncited: 0, unknown: 0, up: 0, down: 0,
                                                              uploads: 0, uploadsFailed: 0, exits: {}, docs: {} };
        ch.sessions++;
        ['turns', 'cited', 'uncited', 'unknown', 'up', 'down', 'uploads', 'uploadsFailed'].forEach(function (f) { ch[f] += Number(x[f]) || 0; });
        ['exits', 'docs'].forEach(function (g) {
          Object.keys(x[g] || {}).forEach(function (k) { ch[g][k] = (ch[g][k] || 0) + (Number(x[g][k]) || 0); });
        });
      });
    });
    var finished = out.outcomes.completed + out.outcomes.failed + out.outcomes.abandoned;
    // Of the conversations that are over: how many reached the end. Active ones aren't counted yet.
    out.completionRate = finished ? out.outcomes.completed / finished : null;
    out.medianSecs = median(durations);
    out.byVersion = Object.keys(byVersion).map(function (k) {
      var v = byVersion[k];
      return { version: v.version, total: v.total, completed: v.completed, completionRate: v.finished ? v.completed / v.finished : null };
    }).sort(function (a, b) { return b.version - a.version; });
    out.byDay = Object.keys(byDay).sort().map(function (k) { return byDay[k]; });
    var stopped = out.outcomes.abandoned + out.outcomes.failed;
    out.dropOff = Object.keys(drop).map(function (k) { var d = drop[k]; d.share = stopped ? d.count / stopped : 0; return d; })
      .sort(function (a, b) { return b.count - a.count || (a.node < b.node ? -1 : 1); });
    out.steps = (input.nodes || []).filter(function (n) { return n.answers > 0; }).map(function (n) {
      return { node: n.node, sessions: n.sessions, answers: n.answers, medSecs: n.medSecs == null ? null : Number(n.medSecs),
               perSession: n.sessions ? n.answers / n.sessions : null };
    }).sort(function (a, b) { return (b.medSecs || 0) - (a.medSecs || 0); });
    out.reached = {};
    (input.nodes || []).forEach(function (n) { out.reached[n.node] = n.sessions; });
    out.chats = Object.keys(chats).map(function (k) {
      var ch = chats[k], u = agents[k] || {}, answers = ch.cited + ch.uncited + ch.unknown;
      ch.calls = u.calls || 0; ch.in = u.in || 0; ch.out = u.out || 0;
      ch.answers = answers;
      ch.turnsPerSession = ch.sessions ? ch.turns / ch.sessions : null;
      ch.citedShare = answers ? ch.cited / answers : null;
      ch.unknownShare = answers ? ch.unknown / answers : null;
      ch.exits = Object.keys(ch.exits).map(function (e) { return { exit: e, count: ch.exits[e] }; }).sort(function (a, b) { return b.count - a.count; });
      ch.docs = Object.keys(ch.docs).map(function (d) { return { title: d, count: ch.docs[d] }; })
        .sort(function (a, b) { return b.count - a.count || (a.title < b.title ? -1 : 1); }).slice(0, 10);
      return ch;
    }).sort(function (a, b) { return b.sessions - a.sessions; });
    out.agents = Object.keys(agents).filter(function (k) { return !chats[k]; }).map(function (k) {
      var a = agents[k];
      a.avgMs = a.calls ? Math.round(a.ms / a.calls) : null;
      a.callsPerSession = a.sessions ? a.calls / a.sessions : null;
      return a;
    }).sort(function (a, b) { return b.calls - a.calls; });
    return out;
  }

  // Per node, for the canvas: {nodeId: {reached, dropped}}
  function canvasBadges(summary) {
    var out = {};
    Object.keys(summary.reached || {}).forEach(function (n) { out[n] = { reached: summary.reached[n], dropped: 0 }; });
    (summary.dropOff || []).forEach(function (d) { (out[d.node] = out[d.node] || { reached: 0, dropped: 0 }).dropped = d.count; });
    return out;
  }

  function fmtSecs(s) {
    if (s == null || isNaN(s)) return '–';
    s = Math.round(s);
    if (s < 60) return s + ' s';
    if (s < 3600) return Math.floor(s / 60) + ' min' + (s % 60 ? ' ' + (s % 60) + ' s' : '');
    var h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60);
    return h + ' h' + (m ? ' ' + m + ' min' : '');
  }
  function fmtPct(x) { return x == null ? '–' : Math.round(x * 100) + '%'; }
  function fmtNum(n) { return n == null ? '–' : Number(n).toLocaleString('en-US'); }

  return { IDLE_MINUTES: IDLE_MINUTES, outcome: outcome, median: median, summarize: summarize, canvasBadges: canvasBadges,
           fmtSecs: fmtSecs, fmtPct: fmtPct, fmtNum: fmtNum };
}));
