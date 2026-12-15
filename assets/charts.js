/* Tiny dependency-free charts (HTML + SVG). */
(function (g) {
  'use strict';
  var COL = { Positive: '#5EE6A8', Negative: '#FF6B8B', Neutral: '#FFC56B', Mixed: '#B79CFF' };
  var RGB = { Positive: '94,230,168', Negative: '255,107,139', Neutral: '255,197,107', Mixed: '183,156,255' };
  var ICON = { Joy: '😊', Anger: '😠', Sadness: '😢', Fear: '😨', Surprise: '😲', Disgust: '🤢', Neutral: '😐' };
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  function signals(pos, neg) {
    var all = pos.concat(neg).sort(function (a, b) { return Math.abs(b.h) - Math.abs(a.h); });
    if (!all.length) return '<p class="note" style="padding:14px 0">No strong sentiment words found in this text.</p>';
    var max = Math.max.apply(null, all.map(function (d) { return Math.abs(d.h); })) || 1;
    return all.map(function (d) {
      var w = Math.max(5, Math.abs(d.h) / max * 50).toFixed(1);
      return '<div class="sig-row"><div class="sig-word" title="' + esc(d.word) + '">' + esc(d.word) + '</div><div class="sig-track"><i class="sig-bar ' + (d.h > 0 ? 'pos' : 'neg') + '" style="--w:' + w + '%"></i></div></div>';
    }).join('');
  }

  function emotions(pct) {
    var items = Object.keys(pct).filter(function (k) { return pct[k] > 0; }).sort(function (a, b) { return pct[b] - pct[a]; });
    if (!items.length) return '<p class="note" style="padding:14px 0">No strong emotion words found. This reads as emotionally neutral.</p>';
    return items.map(function (k) {
      return '<div class="emo-row"><div class="emo-name">' + ICON[k] + ' ' + k + '</div><div class="bar-track"><i class="bar-fill" style="--w:' + pct[k] + '%"></i></div><div class="emo-val">' + Math.round(pct[k]) + '%</div></div>';
    }).join('');
  }

  function wordBars(list, color) {
    if (!list.length) return '<p class="note" style="padding:10px 0">Not enough texts in this group.</p>';
    var max = list[0][1] || 1;
    return list.map(function (d) {
      return '<div class="emo-row"><div class="emo-name">' + esc(d[0]) + '</div><div class="bar-track"><i class="bar-fill" style="--w:' + (d[1] / max * 100).toFixed(1) + '%;background:' + color + '"></i></div><div class="emo-val">' + d[1] + '</div></div>';
    }).join('');
  }

  var C = 2 * Math.PI * 42;
  function donut(items) {
    items = items.filter(function (i) { return i.value > 0; });
    var total = items.reduce(function (a, i) { return a + i.value; }, 0) || 1, off = 0;
    var circles = items.map(function (i) {
      var len = i.value / total * C, gap = items.length > 1 ? 2.2 : 0;
      var d = Math.max(len - gap, 0.5).toFixed(2) + ' ' + C.toFixed(2);
      var html = '<circle cx="50" cy="50" r="42" stroke="' + i.color + '" stroke-dasharray="0 ' + C.toFixed(2) + '" data-d="' + d + '" stroke-dashoffset="' + (-off).toFixed(2) + '"/>';
      off += len;
      return html;
    }).join('');
    var legend = items.map(function (i) {
      return '<span><i class="dotc" style="background:' + i.color + '"></i>' + esc(i.label) + ' <b style="color:#fff">' + Math.round(i.value / total * 100) + '%</b> (' + i.value.toLocaleString() + ')</span>';
    }).join('');
    return '<div class="donut-wrap"><div class="donut"><svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="42" stroke="rgba(255,255,255,.07)" stroke-dasharray="' + C.toFixed(2) + ' 0"/>' + circles + '</svg><div class="mid"><div><b>' + total.toLocaleString() + '</b><br><span>texts</span></div></div></div><div class="leg">' + legend + '</div></div>';
  }
  function animateDonut(root) {
    requestAnimationFrame(function () { requestAnimationFrame(function () {
      root.querySelectorAll('circle[data-d]').forEach(function (c) { c.style.strokeDasharray = c.getAttribute('data-d'); });
    }); });
  }

  function area(points, fmtX) {
    var W = 600, H = 200, n = points.length;
    var xy = points.map(function (p, i) { return [n === 1 ? W / 2 : i / (n - 1) * W, H - p.y / 100 * H]; });
    var line = xy.map(function (p, i) { return (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1); }).join(' ');
    var fill = line + ' L' + xy[n - 1][0].toFixed(1) + ' ' + H + ' L' + xy[0][0].toFixed(1) + ' ' + H + ' Z';
    var grid = [0, 50, 100].map(function (v) {
      var y = H - v / 100 * H;
      return '<line x1="0" x2="' + W + '" y1="' + y + '" y2="' + y + '" stroke="rgba(255,255,255,' + (v === 50 ? .22 : .08) + ')" stroke-dasharray="' + (v === 50 ? '4 5' : '0') + '" vector-effect="non-scaling-stroke"/>';
    }).join('');
    var yl = [100, 50, 0].map(function (v) { return '<span class="yl" style="top:calc((100% - 22px) * ' + (1 - v / 100) + ')">' + v + '</span>'; }).join('');
    return '<div class="area" data-area><svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="agr" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8B9BFF" stop-opacity=".38"/><stop offset="1" stop-color="#8B9BFF" stop-opacity="0"/></linearGradient></defs>' + grid +
      '<path d="' + fill + '" fill="url(#agr)"/><path d="' + line + '" fill="none" stroke="#9AB0FF" stroke-width="3" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/></svg>' + yl +
      '<span class="xl" style="left:34px">' + esc(fmtX(points[0].x)) + '</span><span class="xl" style="right:0">' + esc(fmtX(points[n - 1].x)) + '</span><i class="pt"></i><div class="tip"></div></div>';
  }
  function bindArea(root, points, fmtX) {
    var el = root.querySelector('[data-area]'); if (!el) return;
    var pt = el.querySelector('.pt'), tip = el.querySelector('.tip');
    function move(e) {
      var r = el.getBoundingClientRect(), left = 34, w = r.width - left;
      var ratio = Math.min(1, Math.max(0, (e.clientX - r.left - left) / w));
      var i = Math.round(ratio * (points.length - 1)), p = points[i];
      var x = points.length === 1 ? 0.5 : i / (points.length - 1);
      var px = left + x * w, py = (r.height - 22) * (1 - p.y / 100);
      pt.style.left = px + 'px'; pt.style.top = py + 'px'; pt.style.opacity = 1;
      tip.style.left = Math.min(r.width - 70, Math.max(70, px)) + 'px'; tip.style.top = py + 'px'; tip.style.opacity = 1;
      tip.textContent = fmtX(p.x) + ' · mood ' + Math.round(p.y) + ' · ' + p.n + ' texts';
    }
    el.addEventListener('pointermove', move); el.addEventListener('pointerdown', move);
    el.addEventListener('pointerleave', function () { pt.style.opacity = 0; tip.style.opacity = 0; });
  }

  function hist(values) {
    var bins = new Array(20).fill(0);
    values.forEach(function (v) { bins[Math.min(19, Math.max(0, Math.floor(v / 5)))]++; });
    var max = Math.max.apply(null, bins) || 1;
    return '<div class="hist">' + bins.map(function (c, i) { return '<i style="--h:' + (c / max * 100).toFixed(1) + '%" title="' + (i * 5) + '-' + (i * 5 + 5) + ': ' + c + ' texts"></i>'; }).join('') + '</div>' +
      '<div class="axis-note"><span>0 negative</span><span>50</span><span>100 positive</span></div>';
  }

  function roc(curves) {
    var lines = curves.map(function (c) {
      var pts = c.fpr.map(function (x, i) { return (x * 100).toFixed(1) + ',' + (100 - c.tpr[i] * 100).toFixed(1); }).join(' ');
      return '<polyline points="' + pts + '" fill="none" stroke="' + c.color + '" stroke-width="' + c.w + '" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>';
    }).join('');
    return '<div class="roc"><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><rect x="0" y="0" width="100" height="100" fill="rgba(255,255,255,.03)" stroke="rgba(255,255,255,.14)" vector-effect="non-scaling-stroke"/><line x1="0" y1="100" x2="100" y2="0" stroke="rgba(255,255,255,.3)" stroke-dasharray="4 5" vector-effect="non-scaling-stroke"/>' + lines + '</svg></div>' +
      '<div class="axis-note" style="margin-left:30px"><span>False positive rate →</span><span>↑ true positive rate</span></div>';
  }

  function confusion(cm) {
    function cell(v, row, ok) {
      var tot = row.reduce(function (a, b) { return a + b; }, 0) || 1, pct = v / tot * 100;
      return '<div class="cell" style="--rgb:' + (ok ? RGB.Positive : RGB.Negative) + ';--a:' + (0.14 + pct / 100 * 0.5).toFixed(2) + '"><b>' + v.toLocaleString() + '</b><span>' + pct.toFixed(0) + '% of row</span></div>';
    }
    return '<div class="cm"><div></div><div class="lab">Predicted negative</div><div class="lab">Predicted positive</div>' +
      '<div class="lab">Actually<br>negative</div>' + cell(cm[0][0], cm[0], true) + cell(cm[0][1], cm[0], false) +
      '<div class="lab">Actually<br>positive</div>' + cell(cm[1][0], cm[1], false) + cell(cm[1][1], cm[1], true) + '</div>';
  }

  g.Charts = { COL: COL, RGB: RGB, ICON: ICON, esc: esc, signals: signals, emotions: emotions, wordBars: wordBars, donut: donut, animateDonut: animateDonut, area: area, bindArea: bindArea, hist: hist, roc: roc, confusion: confusion };
})(window);
