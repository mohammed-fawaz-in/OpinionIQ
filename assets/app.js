/* OpinionIQ - UI logic. Everything runs locally in the browser. */
(function () {
  'use strict';
  var E = window.OpinionEngine, M = E.model, MET = M.metrics, Ch = window.Charts, CSV = window.CSV;
  var COL = Ch.COL, RGB = Ch.RGB, ICON = Ch.ICON, esc = Ch.esc;
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function setHtml(el, html) { if (el._h !== html) { el.innerHTML = html; el._h = html; } }
  function pct(x, d) { return (x * 100).toFixed(d == null ? 1 : d) + '%'; }
  function nextTick() { return new Promise(function (r) { setTimeout(r, 0); }); }

  var toastTimer;
  function toast(msg) {
    var t = $('#toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.classList.remove('show'); }, 2200);
  }
  function copy(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text).then(function () { return true; }, function () { return false; });
    return Promise.resolve(false);
  }

  /* ============================================================ routing */
  var VIEWS = ['analyze', 'batch', 'performance'], perfDone = false;
  function route() {
    var h = (location.hash || '#analyze').replace('#', '');
    if (VIEWS.indexOf(h) === -1) h = 'analyze';
    VIEWS.forEach(function (v) { $('#view-' + v).hidden = v !== h; });
    $$('.nav a').forEach(function (a) { if (a.dataset.view === h) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    if (h === 'performance' && !perfDone) { renderPerf(); perfDone = true; }
    window.scrollTo(0, 0);
  }
  window.addEventListener('hashchange', route);

  /* spatial highlight that follows the pointer */
  document.addEventListener('pointermove', function (e) {
    var el = e.target.closest && e.target.closest('.spot'); if (!el) return;
    var r = el.getBoundingClientRect();
    el.style.setProperty('--mx', (e.clientX - r.left) + 'px'); el.style.setProperty('--my', (e.clientY - r.top) + 'px');
  });

  /* ============================================================ analyze */
  var EX = {
    love: 'I absolutely love this phone. The camera is stunning and the battery lasts all day!',
    hate: 'Terrible quality. It broke after two days and customer support was rude and useless.',
    mixed: 'Battery life is great, but the camera is really disappointing for the price.',
    neutral: 'The package arrived on Tuesday and the product matches the description.',
    chat: 'I love you too'
  };
  var txt = $('#txt'), lastResult = null, runTimer, saveTimer;

  function face(r) {
    if (r.label === 'Positive') return r.strength > 0.7 ? '🤩' : '😊';
    if (r.label === 'Negative') return r.strength > 0.7 ? '😡' : '😞';
    if (r.label === 'Mixed') return '🤔';
    return '😐';
  }
  function subText(r) {
    if (r.label === 'Mixed') return 'Strong positive and negative signals are both present.';
    if (r.label === 'Neutral') return r.nContent === 0 ? 'Not enough meaningful words to judge yet.' : 'No strong feeling either way.';
    return 'Signal strength ' + Math.round(r.strength * 100) + '%  ·  ' + r.nWords + ' words analysed';
  }
  function highlightHtml(hl) {
    return hl.map(function (p) {
      var s = esc(p.t).replace(/\n/g, '<br>');
      if (Math.abs(p.h) < 0.12) return s;
      var a = (0.16 + 0.5 * Math.min(1, Math.abs(p.h))).toFixed(2);
      return '<span class="w ' + (p.h > 0 ? 'p' : 'n') + '" style="--a:' + a + '">' + s + '</span>';
    }).join('');
  }
  function autosize() { txt.style.height = 'auto'; txt.style.height = Math.min(Math.max(txt.scrollHeight + 2, 118), 340) + 'px'; }
  function updateCount() {
    var t = txt.value, w = t.trim() ? t.trim().split(/\s+/).length : 0;
    $('#cnt').textContent = w + (w === 1 ? ' word' : ' words') + '  ·  ' + t.length + ' characters';
  }

  function run() {
    try {
      var text = txt.value, has = text.trim().length > 0;
      $('#analyze-empty').hidden = has; $('#analyze-results').hidden = !has;
      if (!has) { lastResult = null; return; }
      var r = E.analyze(text); lastResult = r;
      var vd = $('#vd'); vd.style.setProperty('--c', COL[r.label]); vd.style.setProperty('--rgb', RGB[r.label]);
      $('#vd-face').textContent = face(r);
      $('#vd-label').textContent = r.label;
      $('#vd-sub').textContent = subText(r);
      $('#spec-dot').style.left = (r.score * 100).toFixed(1) + '%';
      var tp = $('#t-pos'); tp.textContent = Math.round(r.score * 100); tp.style.color = COL[r.label];
      $('#t-ml').textContent = Math.round(r.ml * 100) + '%';
      $('#t-vader').textContent = (r.compound > 0 ? '+' : '') + r.compound.toFixed(2);
      if (r.dominant === 'Neutral') { $('#t-emo').textContent = '😐 None'; $('#t-emo-s').textContent = 'no strong emotion words'; }
      else { $('#t-emo').textContent = ICON[r.dominant] + ' ' + r.dominant; $('#t-emo-s').textContent = 'from an emotion word list'; }
      setHtml($('#why'), highlightHtml(r.highlight));
      setHtml($('#sig'), Ch.signals(r.driversPos, r.driversNeg));
      setHtml($('#emo'), Ch.emotions(r.emotions));
    } catch (e) { console.error(e); toast('Something went wrong analysing that text.'); }
  }
  function schedule() {
    clearTimeout(runTimer); runTimer = setTimeout(run, 80);
    clearTimeout(saveTimer); saveTimer = setTimeout(saveRecent, 1200);
  }
  txt.addEventListener('input', function () { autosize(); updateCount(); schedule(); });
  function setText(v) { txt.value = v; autosize(); updateCount(); run(); }

  $$('#examples .chip').forEach(function (b) { b.addEventListener('click', function () { setText(EX[b.dataset.ex]); txt.focus({ preventScroll: true }); }); });
  $('#btn-clear').addEventListener('click', function () { setText(''); txt.focus(); });
  if (navigator.clipboard && navigator.clipboard.readText && window.isSecureContext) {
    $('#btn-paste').hidden = false;
    $('#btn-paste').addEventListener('click', function () {
      navigator.clipboard.readText().then(function (t) { if (t) setText(t); }, function () { toast('Paste with Ctrl+V or long-press instead.'); });
    });
  }
  $('#btn-copy').addEventListener('click', function () {
    if (!lastResult) return;
    var r = lastResult;
    copy('OpinionIQ: ' + r.label + ' (positivity ' + Math.round(r.score * 100) + '/100)\n"' + r.text + '"').then(function (ok) { toast(ok ? 'Result copied' : 'Copy is not available here'); });
  });

  /* recent analyses (stored only on this device) */
  var KEY = 'opinioniq_recent';
  function loadRecent() { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch (e) { return []; } }
  function saveRecent() {
    var t = txt.value.trim(); if (t.length < 4 || !lastResult) return;
    try {
      var list = loadRecent().filter(function (x) { return x.t !== t; });
      list.unshift({ t: t.slice(0, 400), l: lastResult.label });
      localStorage.setItem(KEY, JSON.stringify(list.slice(0, 6)));
    } catch (e) { /* storage unavailable */ }
    renderRecent();
  }
  function renderRecent() {
    var list = loadRecent(), wrap = $('#recent-wrap');
    wrap.hidden = !list.length;
    if (!list.length) return;
    $('#recent').innerHTML = list.map(function (x, i) {
      var s = x.t.length > 34 ? x.t.slice(0, 34) + '…' : x.t;
      return '<button class="chip" type="button" data-i="' + i + '"><i class="dotc" style="background:' + COL[x.l] + '"></i>' + esc(s) + '</button>';
    }).join('') + '<button class="chip" type="button" data-clear="1" style="opacity:.7">Clear history</button>';
  }
  $('#recent').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    if (b.dataset.clear) { try { localStorage.removeItem(KEY); } catch (x) {} renderRecent(); return; }
    var item = loadRecent()[+b.dataset.i]; if (item) setText(item.t);
  });

  /* ============================================================ batch */
  var B = null, runId = 0, PER = 20;
  var EXTRA_STOP = new Set(['product', 'item', 'one', 'got', 'bought', 'really', 'just', 'also', 'would', 'get', 'will', 'can', 'use', 'used', 'like', 'much', 'even', 'still']);
  var STOPSET = new Set(M.stop);

  function showErr(msg) { var e = $('#batch-err'); e.textContent = msg || ''; e.hidden = !msg; }
  function decode(buf) {
    try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); }
    catch (e) { return new TextDecoder('windows-1252').decode(buf); }
  }
  function handleFile(file) {
    showErr('');
    if (!file) return;
    if (file.size > 15 * 1024 * 1024) { showErr('That file is larger than 15 MB. Please use a smaller one.'); return; }
    file.arrayBuffer().then(function (buf) { startBatch(file.name, CSV.parse(decode(buf))); }, function () { showErr('Could not read that file.'); });
  }
  $('#file').addEventListener('change', function (e) { handleFile(e.target.files[0]); e.target.value = ''; });
  var drop = $('#drop');
  ['dragenter', 'dragover'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add('over'); }); });
  ['dragleave', 'drop'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove('over'); }); });
  drop.addEventListener('drop', function (e) { handleFile(e.dataTransfer.files[0]); });
  $('#btn-sample').addEventListener('click', function () { showErr(''); startBatch(window.OPINIONIQ_SAMPLE.name, CSV.parse(window.OPINIONIQ_SAMPLE.text)); });
  $('#btn-remove').addEventListener('click', function () { runId++; B = null; $('#batch-loaded').hidden = true; $('#batch-intro').hidden = false; showErr(''); });

  function startBatch(name, parsed) {
    if (!parsed.rows.length || !parsed.headers.length) { showErr('That file has no rows to analyse. Check that it has a header row and some text.'); return; }
    var rows = parsed.rows, capped = false;
    if (rows.length > 20000) { rows = rows.slice(0, 20000); capped = true; }
    B = { name: name, headers: parsed.headers, rows: rows, textIdx: CSV.guessTextCol(parsed.headers, rows), res: [], filter: 'All', q: '', sort: null, page: 0, capped: capped };
    $('#batch-intro').hidden = true; $('#batch-loaded').hidden = false;
    $('#file-name').textContent = name + '  ·  ' + rows.length.toLocaleString() + ' rows' + (capped ? ' (first 20,000)' : '');
    var sel = $('#col-select');
    sel.innerHTML = B.headers.map(function (h, i) { return '<option value="' + i + '">' + esc(h) + '</option>'; }).join('');
    sel.value = String(B.textIdx);
    analyseAll();
  }
  $('#col-select').addEventListener('change', function (e) { if (B) { B.textIdx = +e.target.value; analyseAll(); } });

  function analyseAll() {
    var my = ++runId, n = B.rows.length, ti = B.textIdx;
    $('#batch-out').hidden = true; $('#progress-wrap').hidden = false;
    var bar = $('#progress'); bar.style.width = '0%';
    var res = new Array(n);
    (function loop(i) {
      if (my !== runId) return;
      var end = Math.min(n, i + 160);
      for (; i < end; i++) res[i] = E.analyzeLite(B.rows[i][ti] || '');
      var p = i / n; bar.style.width = (p * 100).toFixed(0) + '%';
      $('#progress-lbl').textContent = 'Analysing ' + i.toLocaleString() + ' of ' + n.toLocaleString() + '...';
      if (i < n) { setTimeout(function () { loop(i); }, 0); return; }
      B.res = res; B.filter = 'All'; B.q = ''; B.sort = null; B.page = 0; $('#q').value = '';
      $('#progress-wrap').hidden = true; renderBatch();
    })(0);
  }

  function findDates() {
    for (var c = 0; c < B.headers.length; c++) {
      if (!/date|time|day|created|posted/i.test(B.headers[c])) continue;
      var vals = [], ok = 0;
      for (var i = 0; i < B.rows.length; i++) { var t = Date.parse(B.rows[i][c]); vals.push(t); if (!isNaN(t)) ok++; }
      if (ok / B.rows.length >= 0.6) return { col: c, vals: vals };
    }
    return null;
  }
  function renderBatch() {
    var n = B.res.length, counts = { Positive: 0, Negative: 0, Neutral: 0, Mixed: 0 }, sum = 0;
    B.res.forEach(function (r) { counts[r.label]++; sum += r.score; });
    function sh(k) { return Math.round(counts[k] / n * 100); }
    function tile(k, v, s, c) { return '<div class="tile"><div class="k">' + k + '</div><div class="v" style="color:' + c + '">' + v + '</div><div class="s">' + s + '</div></div>'; }
    $('#kpis').innerHTML =
      tile('Texts analysed', n.toLocaleString(), 'rows in your file', '#fff') +
      tile('Positive', sh('Positive') + '%', counts.Positive.toLocaleString() + ' texts', COL.Positive) +
      tile('Negative', sh('Negative') + '%', counts.Negative.toLocaleString() + ' texts', COL.Negative) +
      tile('Neutral / Mixed', (sh('Neutral') + sh('Mixed')) + '%', (counts.Neutral + counts.Mixed).toLocaleString() + ' texts', COL.Neutral) +
      tile('Average mood', Math.round(sum / n * 100), '0 negative, 100 positive', 'var(--acc)');

    var donutEl = $('#donut');
    donutEl.innerHTML = Ch.donut(['Positive', 'Neutral', 'Mixed', 'Negative'].map(function (k) { return { label: k, value: counts[k], color: COL[k] }; }));
    Ch.animateDonut(donutEl);

    /* trend over time if there is a date column, otherwise a histogram */
    var dt = findDates(), trendEl = $('#trend'), drawn = false;
    if (dt) {
      var ok = [];
      dt.vals.forEach(function (ms, i) { if (!isNaN(ms)) ok.push([ms, B.res[i].score * 100]); });
      var min = Math.min.apply(null, ok.map(function (o) { return o[0]; })), max = Math.max.apply(null, ok.map(function (o) { return o[0]; }));
      var span = (max - min) / 864e5, step = span <= 45 ? 1 : (span <= 400 ? 7 : 30), buckets = {};
      ok.forEach(function (o) {
        var d = Math.floor(o[0] / 864e5), key = Math.floor(d / step) * step;
        (buckets[key] = buckets[key] || []).push(o[1]);
      });
      var pts = Object.keys(buckets).map(Number).sort(function (a, b) { return a - b; }).map(function (k) {
        var v = buckets[k]; return { x: k * 864e5, y: v.reduce(function (a, b) { return a + b; }, 0) / v.length, n: v.length };
      });
      if (pts.length >= 2) {
        var fmt = function (ms) { return new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' }); };
        $('#trend-title').textContent = 'Mood over time (' + (step === 1 ? 'daily' : step === 7 ? 'weekly' : 'monthly') + ')';
        trendEl.innerHTML = Ch.area(pts, fmt); Ch.bindArea(trendEl, pts, fmt); drawn = true;
      }
    }
    if (!drawn) { $('#trend-title').textContent = 'How positive is each text?'; trendEl.innerHTML = Ch.hist(B.res.map(function (r) { return r.score * 100; })); }

    /* what people talk about */
    function top(label) {
      var c = {};
      B.res.forEach(function (r, i) {
        if (r.label !== label) return;
        var seen = {}, w = (B.rows[i][B.textIdx] || '').toLowerCase().match(/[a-z']{3,}/g) || [];
        w.forEach(function (x) { x = x.replace(/'/g, ''); if (x.length < 3 || STOPSET.has(x) || EXTRA_STOP.has(x) || seen[x]) return; seen[x] = 1; c[x] = (c[x] || 0) + 1; });
      });
      return Object.keys(c).map(function (k) { return [k, c[k]]; }).sort(function (a, b) { return b[1] - a[1] || (a[0] < b[0] ? -1 : 1); }).slice(0, 8);
    }
    var tp = top('Positive'), tn = top('Negative');
    $('#words-card').hidden = !(tp.length >= 3 || tn.length >= 3);
    $('#words-pos').innerHTML = Ch.wordBars(tp.length >= 3 ? tp : [], COL.Positive);
    $('#words-neg').innerHTML = Ch.wordBars(tn.length >= 3 ? tn : [], COL.Negative);

    /* filter pills */
    var segs = [['All', n]].concat(['Positive', 'Neutral', 'Mixed', 'Negative'].filter(function (k) { return counts[k] > 0; }).map(function (k) { return [k, counts[k]]; }));
    $('#seg').innerHTML = segs.map(function (s) {
      return '<button class="chip' + (B.filter === s[0] ? ' active' : '') + '" type="button" data-f="' + s[0] + '">' + (COL[s[0]] ? '<i class="dotc" style="background:' + COL[s[0]] + '"></i>' : '') + s[0] + ' ' + s[1].toLocaleString() + '</button>';
    }).join('');
    $('#batch-out').hidden = false;
    renderTable();
  }
  $('#seg').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b || !B) return;
    B.filter = b.dataset.f; B.page = 0;
    $$('#seg .chip').forEach(function (c) { c.classList.toggle('active', c.dataset.f === B.filter); });
    renderTable();
  });
  var qTimer;
  $('#q').addEventListener('input', function (e) { clearTimeout(qTimer); qTimer = setTimeout(function () { if (B) { B.q = e.target.value.trim().toLowerCase(); B.page = 0; renderTable(); } }, 150); });

  function renderTable() {
    var idx = [];
    for (var i = 0; i < B.res.length; i++) {
      if (B.filter !== 'All' && B.res[i].label !== B.filter) continue;
      if (B.q && String(B.rows[i][B.textIdx] || '').toLowerCase().indexOf(B.q) === -1) continue;
      idx.push(i);
    }
    if (B.sort) idx.sort(function (a, b) { return (B.res[a].score - B.res[b].score) * B.sort; });
    var pages = Math.max(1, Math.ceil(idx.length / PER)); B.page = Math.min(B.page, pages - 1);
    var slice = idx.slice(B.page * PER, B.page * PER + PER);
    var others = []; for (var c = 0; c < B.headers.length && others.length < 2; c++) if (c !== B.textIdx) others.push(c);
    var arrow = B.sort === 1 ? ' ▲' : (B.sort === -1 ? ' ▼' : '');
    var head = '<tr><th>' + esc(B.headers[B.textIdx]) + '</th>' + others.map(function (c) { return '<th>' + esc(B.headers[c]) + '</th>'; }).join('') +
      '<th>Sentiment</th><th class="sortable" id="th-score" title="Sort by positivity">Positivity' + arrow + '</th><th>Emotion</th></tr>';
    var body = slice.map(function (i) {
      var r = B.res[i], t = String(B.rows[i][B.textIdx] || ''), s = Math.round(r.score * 100);
      return '<tr><td class="txt">' + esc(t.length > 220 ? t.slice(0, 220) + '…' : t) + '</td>' +
        others.map(function (c) { return '<td data-l="' + esc(B.headers[c]) + '">' + esc(String(B.rows[i][c] || '').slice(0, 40)) + '</td>'; }).join('') +
        '<td data-l="Sentiment"><span class="pill" style="--c:' + COL[r.label] + ';--rgb:' + RGB[r.label] + '">' + r.label + '</span></td>' +
        '<td data-l="Positivity"><span class="mini"><i style="width:' + s + '%"></i></span>' + s + '</td>' +
        '<td data-l="Emotion">' + (r.emotion === 'Neutral' ? '<span style="color:var(--faint)">none</span>' : ICON[r.emotion] + ' ' + r.emotion) + '</td></tr>';
    }).join('');
    $('#tbl').innerHTML = idx.length ? '<table class="tbl"><thead>' + head + '</thead><tbody>' + body + '</tbody></table>' : '<p class="note" style="padding:22px;text-align:center">No rows match.</p>';
    var th = $('#th-score'); if (th) th.addEventListener('click', function () { B.sort = B.sort === -1 ? 1 : (B.sort === 1 ? null : -1); renderTable(); });
    var from = idx.length ? B.page * PER + 1 : 0, to = Math.min(idx.length, B.page * PER + PER);
    $('#pager').innerHTML = '<span>' + from + '–' + to + ' of ' + idx.length.toLocaleString() + '</span><span class="row">' +
      '<button class="btn sm" id="pg-prev" type="button"' + (B.page === 0 ? ' disabled style="opacity:.4"' : '') + '>Prev</button>' +
      '<button class="btn sm" id="pg-next" type="button"' + (B.page >= pages - 1 ? ' disabled style="opacity:.4"' : '') + '>Next</button></span>';
    $('#pg-prev').onclick = function () { if (B.page > 0) { B.page--; renderTable(); } };
    $('#pg-next').onclick = function () { if (B.page < pages - 1) { B.page++; renderTable(); } };
  }
  $('#btn-dl').addEventListener('click', function () {
    if (!B) return;
    var headers = B.headers.concat(['ai_sentiment', 'ai_positivity', 'ai_emotion']);
    var rows = B.rows.map(function (r, i) { return r.concat([B.res[i].label, Math.round(B.res[i].score * 100), B.res[i].emotion === 'Neutral' ? '' : B.res[i].emotion]); });
    var blob = new Blob([CSV.stringify(headers, rows)], { type: 'text/csv;charset=utf-8' });
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob);
    a.download = 'opinioniq_' + B.name.replace(/\.[^.]+$/, '') + '_results.csv';
    document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
    toast('Results downloaded');
  });

  /* ============================================================ performance */
  var SRC = { MovieReviews: 'Movie reviews', ProductReviews: 'Product reviews', Twitter: 'Tweets' };
  function gtable(head, rows, bestRow, wins) {
    return '<div class="tbl-wrap"><table class="gt"><tr>' + head.map(function (h) { return '<th>' + h + '</th>'; }).join('') + '</tr>' +
      rows.map(function (r, i) {
        return '<tr' + (i === bestRow ? ' class="best"' : '') + '>' + r.map(function (c, j) { return '<td' + (wins[i + ',' + j] ? ' class="win"' : '') + '>' + c + '</td>'; }).join('') + '</tr>';
      }).join('') + '</table></div>';
  }
  function renderPerf() {
    var m = MET, ens = m.models.Ensemble, w = m.weight;
    function tile(k, v, s, c) { return '<div class="tile"><div class="k">' + k + '</div><div class="v" style="color:' + c + '">' + v + '</div><div class="s">' + s + '</div></div>'; }
    var h = '';
    h += '<p class="note">Every number below was measured on <b style="color:#fff">' + m.n_test.toLocaleString() + ' texts</b> the model never saw during training or tuning (a fixed 80 / 20 split of ' + m.n_total.toLocaleString() + ' real, human-labelled texts). Nothing here is estimated or invented.</p>';
    h += '<div class="grid g4">' +
      tile('Accuracy', pct(ens.accuracy), 'on unseen texts', COL.Positive) +
      tile('F1 score', pct(ens.f1), 'balance of precision and recall', 'var(--acc)') +
      tile('ROC-AUC', ens.auc.toFixed(3), '1.0 perfect · 0.5 coin flip', 'var(--cyan)') +
      tile('When confident', pct(m.confident_accuracy), 'accuracy on the ' + Math.round(m.confident_coverage * 100) + '% of texts it is sure about', COL.Neutral) + '</div>';

    var names = ['VADER', 'Machine Learning', 'Ensemble'], keys = ['accuracy', 'precision', 'recall', 'f1', 'auc'], wins = {};
    keys.forEach(function (k, j) { var b = 0; names.forEach(function (n, i) { if (m.models[n][k] > m.models[names[b]][k]) b = i; }); wins[b + ',' + (j + 1)] = 1; });
    var rows = names.map(function (n) { return [n === 'Ensemble' ? 'Ensemble (final)' : (n === 'VADER' ? 'VADER (rules)' : n)].concat(keys.map(function (k) { return k === 'auc' ? m.models[n][k].toFixed(3) : pct(m.models[n][k]); })); });
    h += '<div class="glass"><div class="kicker" style="margin-bottom:8px">Model comparison on unseen texts</div>' + gtable(['Model', 'Accuracy', 'Precision', 'Recall', 'F1', 'ROC-AUC'], rows, 2, wins) +
      '<p class="note" style="margin-top:10px">The final score blends <b style="color:#fff">' + Math.round(w * 100) + '% machine learning</b> and <b style="color:#fff">' + Math.round((1 - w) * 100) + '% VADER</b>. That weight was chosen on training data only, balancing accuracy on familiar text with accuracy on completely new kinds of text.</p></div>';

    var lw = {}, lrows = Object.keys(m.lodo).sort().map(function (s, i) {
      var d = m.lodo[s], v = [d.VADER, d['Machine Learning'], d.Ensemble], b = 0; v.forEach(function (x, k) { if (x > v[b]) b = k; });
      lw[i + ',' + (b + 1)] = 1;
      return [(SRC[s] || s) + ' (' + d.n.toLocaleString() + ')'].concat(v.map(function (x) { return pct(x); }));
    });
    h += '<div class="glass"><div class="kicker" style="margin-bottom:6px">Does it work on text it has never seen?</div><p class="note" style="margin-bottom:6px">Each row trains on the other two sources and is tested on this one. This is the realistic situation when you paste your own reviews.</p>' +
      gtable(['Unseen source', 'VADER', 'ML', 'Ensemble'], lrows, -1, lw) + '</div>';

    h += '<div class="grid col2"><div class="glass"><div class="kicker" style="margin-bottom:12px">Confusion matrix (ensemble)</div>' + Ch.confusion(m.confusion) + '</div>' +
      '<div class="glass"><div class="kicker" style="margin-bottom:12px">ROC curves</div>' + Ch.roc([
        { fpr: m.roc.VADER.fpr, tpr: m.roc.VADER.tpr, color: '#FFC56B', w: 2 },
        { fpr: m.roc['Machine Learning'].fpr, tpr: m.roc['Machine Learning'].tpr, color: '#8B9BFF', w: 2 },
        { fpr: m.roc.Ensemble.fpr, tpr: m.roc.Ensemble.tpr, color: '#5EE6A8', w: 3.5 }]) +
      '<div class="leg" style="margin-top:12px;flex-direction:row;flex-wrap:wrap;justify-content:flex-start"><span><i class="dotc" style="background:#FFC56B"></i>VADER</span><span><i class="dotc" style="background:#8B9BFF"></i>ML</span><span><i class="dotc" style="background:#5EE6A8"></i>Ensemble</span></div></div></div>';

    h += '<div class="grid col2"><div class="glass"><div class="kicker" style="margin-bottom:6px">How it works</div>' +
      '<div class="step"><div class="n">1</div><p><b>Clean and understand negation.</b> Words after "not" or "never" are flipped, so "not good" is not read as good. Phone-keyboard apostrophes are handled too.</p></div>' +
      '<div class="step"><div class="n">2</div><p><b>Two independent opinions.</b> A machine-learning model (TF-IDF + logistic regression, trained in Python) and VADER, a rule-based sentiment dictionary.</p></div>' +
      '<div class="step"><div class="n">3</div><p><b>Blend with guardrails.</b> The weighted score becomes Positive, Negative, Neutral, or Mixed when strong signals conflict.</p></div>' +
      '<div class="step"><div class="n">4</div><p><b>Explain it.</b> Every meaningful word is coloured by how much it pushed the result, so nothing is a black box.</p></div></div>' +
      '<div class="glass"><div class="kicker" style="margin-bottom:6px">Everyday-text guardrails</div>' +
      '<div class="step"><div class="n">A</div><p><b>No meaningful words</b> (like "you too") means Neutral, not a guess.</p></div>' +
      '<div class="step"><div class="n">B</div><p><b>Tiny text with no sentiment words</b> (like "hello") gets the model dampened, because the training tweets were labelled by smileys.</p></div>' +
      '<div class="step"><div class="n">C</div><p><b>Short text where the dictionary is sure and the model is not</b> (like "you are stupid") lets the dictionary win.</p></div>' +
      '<div class="step"><div class="n">D</div><p>Function words such as "you", "too" and "the" are never coloured.</p></div></div></div>';

    var srcRows = Object.keys(m.sources).sort().map(function (k) { return '<div class="kv"><span>' + (SRC[k] || k) + '</span><span>' + m.sources[k].toLocaleString() + ' texts</span></div>'; }).join('');
    h += '<div class="glass"><div class="kicker" style="margin-bottom:8px">Data and honest limits</div><div class="grid col2"><div>' + srcRows +
      '<div class="kv"><span>Training / test split</span><span>' + m.n_train.toLocaleString() + ' / ' + m.n_test.toLocaleString() + '</span></div>' +
      '<div class="kv"><span>Model size</span><span>' + (M.terms.length).toLocaleString() + ' features</span></div></div>' +
      '<p class="note">Sources: NLTK Twitter Samples, Pang &amp; Lee movie reviews, Hu &amp; Liu product reviews. They contain only positive and negative examples, so <b style="color:#fff">Neutral and Mixed are rule-based zones</b>, not trained classes. Emotions come from a transparent word list. Sarcasm and non-English text are not handled. Accuracy around ' + Math.round(ens.accuracy * 100) + '% is realistic for this kind of model; large transformer models score higher but need a server.</p></div></div>';
    $('#perf').innerHTML = h;
  }

  /* ============================================================ start */
  txt.value = EX.mixed; autosize(); updateCount(); run(); renderRecent(); route();
})();
