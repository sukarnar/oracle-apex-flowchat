#!/usr/bin/env node
// Owner: Sukarna Chinchod
// Builds the FlowChat developer course: training/content/**/*.md -> training/**/*.html.
// Run: node training/build.js
// The Markdown dialect is small on purpose: headings, paragraphs, lists (nested by 2 spaces), "- [ ]" checkpoints,
// code fences, tables, > quotes and > [!NOTE|TIP|WARN|CHECK|TRY] callouts, **bold**, *italic*, `code`, [links](url).
// A page starts with front matter between --- lines: title, kicker, time, prev, next (paths without .html).
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const SRC = path.join(ROOT, 'content');

const NAV = [
  ['index', 'Home'], ['setup', 'Setup'], ['modules/m1-foundations', 'Module 1'], ['modules/m2-data', 'Module 2'],
  ['modules/m3-ai', 'Module 3'], ['modules/m4-operations', 'Module 4'], ['labs/index', 'Labs'],
  ['quick-reference', 'Reference'], ['quiz', 'Quiz']
];

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const slug = (s) => String(s).toLowerCase().replace(/<[^>]+>/g, '').replace(/&[a-z]+;/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

function inline(s, rel) {
  const codes = [];
  s = s.replace(/`([^`]+)`/g, (m, c) => { codes.push('<code>' + esc(c) + '</code>'); return '\u0000' + (codes.length - 1) + '\u0000'; });
  s = esc(s);
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, t, u) => {
    let href = u;
    if (!/^(https?:|#|mailto:)/.test(u)) href = rel + u.replace(/\.md(#|$)/, '.html$1');
    const ext = /^https?:/.test(u) ? ' target="_blank" rel="noopener"' : '';
    return '<a href="' + href + '"' + ext + '>' + t + '</a>';
  });
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/(^|[\s(])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>');
  s = s.replace(/\u0000(\d+)\u0000/g, (m, i) => codes[+i]);
  return s;
}

function render(md, rel, pageId) {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const out = [], toc = [];
  let i = 0, cp = 0;
  const isBlockStart = (l) => /^(#{1,4} |```|\s*([-*]|\d+\.) |>|\||---\s*$)/.test(l);

  function list(start) {
    // nested lists by indentation (2 spaces)
    const items = [];
    const baseIndent = lines[start].match(/^\s*/)[0].length;
    const ordered = /^\s*\d+\. /.test(lines[start]);
    let j = start;
    while (j < lines.length) {
      const l = lines[j];
      if (!l.trim()) { if (j + 1 < lines.length && /^\s*([-*]|\d+\.) /.test(lines[j + 1]) && lines[j + 1].match(/^\s*/)[0].length >= baseIndent) { j++; continue; } break; }
      const ind = l.match(/^\s*/)[0].length;
      const m = l.match(/^\s*([-*]|\d+\.) (.*)$/);
      if (m && ind === baseIndent) { items.push({ text: m[2], sub: [] }); j++; continue; }
      if (ind > baseIndent && items.length) {
        if (/^\s*([-*]|\d+\.) /.test(l)) { const r = list(j); items[items.length - 1].sub.push(r.html); j = r.end; continue; }
        if (/^\s*```/.test(l)) { const r = fence(j, ind); items[items.length - 1].sub.push(r.html); j = r.end; continue; }
        items[items.length - 1].text += ' ' + l.trim(); j++; continue;
      }
      break;
    }
    const tag = ordered ? 'ol' : 'ul';
    let html = '<' + tag + '>';
    items.forEach((it) => {
      const c = it.text.match(/^\[( |x)\] (.*)$/);
      if (c) {
        const id = pageId + ':' + (cp++);
        html += '<li class="cp"><label><input type="checkbox" data-cp="' + esc(id) + '"' + (c[1] === 'x' ? ' checked' : '') + '> <span>' + inline(c[2], rel) + '</span></label>' + it.sub.join('') + '</li>';
      } else html += '<li>' + inline(it.text, rel) + it.sub.join('') + '</li>';
    });
    return { html: html + '</' + tag + '>', end: j };
  }
  function fence(start, indent) {
    const lang = lines[start].trim().slice(3).trim();
    const body = [];
    let j = start + 1;
    while (j < lines.length && !/^\s*```\s*$/.test(lines[j])) { body.push(lines[j].slice(Math.min(indent || 0, lines[j].match(/^\s*/)[0].length))); j++; }
    if (lang === 'quiz') {
      // [{"q": "...", "a": ["...", ...], "ok": 0, "why": "..."}] -> an interactive quiz (assets/training.js)
      const qs = JSON.parse(body.join('\n'));
      const id = pageId + ':quiz' + start;
      return { html: '<div class="quiz" data-quiz="' + esc(id) + '">' + qs.map((q, qi) =>
        '<fieldset class="qq" data-ok="' + q.ok + '"><legend><span class="qn">' + (qi + 1) + '</span> ' + inline(q.q, '') + '</legend>' +
        q.a.map((a, ai) => '<label><input type="radio" name="' + esc(id + ':' + qi) + '" value="' + ai + '"> <span>' + inline(a, '') + '</span></label>').join('') +
        '<div class="why" hidden>' + inline(q.why || '', '') + '</div></fieldset>').join('') +
        '<div class="qbar"><button type="button" class="btn qcheck">Check answers</button><button type="button" class="btn ghost qreset">Reset</button><span class="qscore"></span></div></div>', end: j + 1 };
    }
    return { html: '<div class="code"><button type="button" class="copy" title="Copy">Copy</button><pre' + (lang ? ' data-lang="' + esc(lang) + '"' : '') + '><code>' + esc(body.join('\n')) + '</code></pre></div>', end: j + 1 };
  }

  while (i < lines.length) {
    const l = lines[i];
    if (!l.trim()) { i++; continue; }
    let m;
    if ((m = l.match(/^(#{1,4}) (.*)$/))) {
      const lv = m[1].length, text = inline(m[2], rel), id = slug(m[2]);
      if (lv === 2) toc.push([id, text]);
      out.push('<h' + lv + ' id="' + id + '">' + text + '</h' + lv + '>');
      i++; continue;
    }
    if (/^```/.test(l)) { const r = fence(i, 0); out.push(r.html); i = r.end; continue; }
    if (/^---\s*$/.test(l)) { out.push('<hr>'); i++; continue; }
    if (/^\s*([-*]|\d+\.) /.test(l)) { const r = list(i); out.push(r.html); i = r.end; continue; }
    if (/^\|/.test(l)) {
      const rows = [];
      while (i < lines.length && /^\|/.test(lines[i])) { rows.push(lines[i]); i++; }
      const cells = (r) => r.replace(/^\||\|\s*$/g, '').split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
      let html = '<div class="tbl"><table><thead><tr>' + cells(rows[0]).map((c) => '<th>' + inline(c, rel) + '</th>').join('') + '</tr></thead><tbody>';
      rows.slice(2).forEach((r) => { html += '<tr>' + cells(r).map((c) => '<td>' + inline(c, rel) + '</td>').join('') + '</tr>'; });
      out.push(html + '</tbody></table></div>');
      continue;
    }
    if (/^>/.test(l)) {
      const q = [];
      while (i < lines.length && /^>/.test(lines[i])) { q.push(lines[i].replace(/^> ?/, '')); i++; }
      let kind = '', title = '';
      const k = q[0].match(/^\[!(NOTE|TIP|WARN|CHECK|TRY)\]\s*(.*)$/);
      if (k) { kind = k[1].toLowerCase(); title = k[2]; q.shift(); }
      const labels = { note: 'Note', tip: 'Tip', warn: 'Watch out', check: 'Check yourself', try: 'Try it' };
      const inner = render(q.join('\n'), rel, pageId + ':q' + i).html;
      out.push('<aside class="callout ' + (kind || 'quote') + '">' + (kind ? '<div class="ct">' + esc(title || labels[kind]) + '</div>' : '') + inner + '</aside>');
      continue;
    }
    const para = [];
    while (i < lines.length && lines[i].trim() && !(para.length && isBlockStart(lines[i]))) { para.push(lines[i].trim()); i++; }
    out.push('<p>' + inline(para.join(' '), rel) + '</p>');
  }
  return { html: out.join('\n'), toc };
}

function frontMatter(src) {
  const m = src.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n/);
  const meta = {};
  if (!m) return { meta, body: src };
  m[1].split(/\r?\n/).forEach((l) => { const k = l.match(/^(\w+):\s*(.*)$/); if (k) meta[k[1]] = k[2].trim(); });
  return { meta, body: src.slice(m[0].length) };
}

function page(id, meta, body, toc) {
  const depth = id.split('/').length - 1;
  const rel = depth ? '../'.repeat(depth) : '';
  const nav = NAV.map(([p, t]) => '<a href="' + rel + p + '.html"' + (p === id || (id.startsWith('labs/') && p === 'labs/index') ? ' class="on"' : '') + '>' + t + '</a>').join('');
  const link = (p, dir) => {
    if (!p) return '<span></span>';
    const t = titles[p] || p;
    return '<a class="pn ' + dir + '" href="' + rel + p + '.html"><small>' + (dir === 'prev' ? '← Previous' : 'Next →') + '</small>' + esc(t) + '</a>';
  };
  const tocHtml = toc.length > 2 ? '<nav class="toc" aria-label="On this page"><div class="toc-h">On this page</div>' +
    toc.map(([a, t]) => '<a href="#' + a + '">' + t + '</a>').join('') + '</nav>' : '';
  return `<!doctype html>
<!-- Owner: Sukarna Chinchod -->
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(meta.title || 'FlowChat course')} · FlowChat developer course</title>
<link rel="stylesheet" href="${rel}assets/training.css">
</head>
<body data-page="${esc(id)}">
<header class="top">
  <a class="brand" href="${rel}index.html"><span class="logo">FC</span> FlowChat developer course</a>
  <nav class="main">${nav}</nav>
  <button type="button" class="theme" id="themeBtn" title="Light / dark">◐</button>
</header>
<div class="wrap${tocHtml ? ' has-toc' : ''}">
  ${tocHtml}
  <main>
    <div class="hero">
      ${meta.kicker ? '<div class="kicker">' + esc(meta.kicker) + '</div>' : ''}
      <h1>${esc(meta.title || '')}</h1>
      ${meta.time ? '<div class="meta"><span class="pill">⏱ ' + esc(meta.time) + '</span><span class="pill progress" id="cpProgress" hidden></span></div>' : ''}
    </div>
    ${body}
    <footer class="pager">${link(meta.prev, 'prev')}${link(meta.next, 'next')}</footer>
  </main>
</div>
<script src="${rel}assets/training.js"></script>
</body>
</html>
`;
}

// ---- collect pages
function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : e.name.endsWith('.md') ? [p] : [];
  });
}
const files = walk(SRC);
const titles = {};
const parsed = files.map((f) => {
  const id = path.relative(SRC, f).replace(/\\/g, '/').replace(/\.md$/, '');
  const fm = frontMatter(fs.readFileSync(f, 'utf8'));
  titles[id] = fm.meta.title || id;
  return { id, ...fm };
});
let n = 0;
parsed.forEach(({ id, meta, body }) => {
  const depth = id.split('/').length - 1;
  const r = render(body, depth ? '../'.repeat(depth) : '', id);
  const outFile = path.join(ROOT, id + '.html');
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, page(id, meta, r.html, r.toc));
  n++;
});
console.log('built ' + n + ' pages');
