// Owner: Sukarna Chinchod
// FlowChat developer course: theme, copy buttons, checkpoint progress (kept in this browser), quizzes, TOC highlight.
(function () {
  'use strict';
  var KEY = 'fc-training:';
  var store = {
    get: function (k) { try { return JSON.parse(localStorage.getItem(KEY + k)); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem(KEY + k, JSON.stringify(v)); } catch (e) { /* private mode */ } }
  };

  // theme
  var root = document.documentElement;
  var theme = store.get('theme') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  root.setAttribute('data-theme', theme);
  var tb = document.getElementById('themeBtn');
  if (tb) tb.addEventListener('click', function () {
    theme = theme === 'dark' ? 'light' : 'dark';
    root.setAttribute('data-theme', theme); store.set('theme', theme);
  });

  // copy buttons
  document.querySelectorAll('.code .copy').forEach(function (b) {
    b.addEventListener('click', function () {
      var text = b.parentNode.querySelector('code').textContent;
      var done = function () { b.textContent = 'Copied'; setTimeout(function () { b.textContent = 'Copy'; }, 1400); };
      if (navigator.clipboard) navigator.clipboard.writeText(text).then(done, function () { fallback(text); done(); });
      else { fallback(text); done(); }
    });
  });
  function fallback(text) {
    var ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); } catch (e) { /* ignore */ }
    ta.remove();
  }

  // checkpoints
  var cps = document.querySelectorAll('input[data-cp]');
  var prog = document.getElementById('cpProgress');
  var saved = store.get('cp') || {};
  function update() {
    if (!prog || !cps.length) return;
    var n = 0; cps.forEach(function (c) { if (c.checked) n++; });
    prog.hidden = false;
    prog.textContent = n + ' / ' + cps.length + ' checkpoints';
  }
  cps.forEach(function (c) {
    var id = c.getAttribute('data-cp');
    if (saved[id]) c.checked = true;
    c.addEventListener('change', function () { saved[id] = c.checked; store.set('cp', saved); update(); });
  });
  update();

  // lab progress on index pages: <a data-lab="labs/L01"> gets a done marker when every checkpoint of that page is ticked
  document.querySelectorAll('[data-lab-progress]').forEach(function (el) {
    var page = el.getAttribute('data-lab-progress');
    var keys = Object.keys(saved).filter(function (k) { return k.indexOf(page + ':') === 0 && saved[k]; });
    if (keys.length) el.textContent = keys.length + ' ticked';
  });

  // quizzes
  document.querySelectorAll('.quiz').forEach(function (qz) {
    var score = qz.querySelector('.qscore');
    qz.querySelector('.qcheck').addEventListener('click', function () {
      var qs = qz.querySelectorAll('.qq'), right = 0;
      qs.forEach(function (q) {
        var ok = q.getAttribute('data-ok'), pick = q.querySelector('input:checked');
        q.classList.remove('right', 'wrong');
        q.querySelectorAll('label').forEach(function (l) { l.classList.remove('ok', 'bad'); });
        q.querySelectorAll('label')[ok].classList.add('ok');
        if (pick && pick.value === ok) { right++; q.classList.add('right'); }
        else { q.classList.add('wrong'); if (pick) pick.closest('label').classList.add('bad'); }
        q.querySelector('.why').hidden = false;
      });
      score.textContent = right + ' of ' + qs.length + ' right' + (right === qs.length ? ' 🎉' : '');
      store.set('quiz:' + qz.getAttribute('data-quiz'), right + '/' + qs.length);
    });
    qz.querySelector('.qreset').addEventListener('click', function () {
      qz.querySelectorAll('input').forEach(function (i) { i.checked = false; });
      qz.querySelectorAll('.qq').forEach(function (q) { q.classList.remove('right', 'wrong'); q.querySelector('.why').hidden = true; });
      qz.querySelectorAll('label').forEach(function (l) { l.classList.remove('ok', 'bad'); });
      score.textContent = '';
    });
  });

  // TOC highlight
  var links = document.querySelectorAll('.toc a');
  if (links.length && 'IntersectionObserver' in window) {
    var map = {};
    links.forEach(function (a) { map[a.getAttribute('href').slice(1)] = a; });
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (e) {
        if (e.isIntersecting) { links.forEach(function (a) { a.classList.remove('on'); }); if (map[e.target.id]) map[e.target.id].classList.add('on'); }
      });
    }, { rootMargin: '-80px 0px -70% 0px' });
    document.querySelectorAll('main h2[id]').forEach(function (h) { io.observe(h); });
  }
})();
