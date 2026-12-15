/* Forgiving CSV reader/writer. Handles quotes, BOM, ; and tab delimiters, and rows with unquoted commas. */
(function (g) {
  'use strict';
  var HINTS = ['text', 'review', 'reviews', 'comment', 'comments', 'content', 'feedback', 'message', 'tweet', 'body', 'sentence', 'description', 'opinion', 'post'];

  function countOutside(line, d) {
    var n = 0, q = false;
    for (var i = 0; i < line.length; i++) { var c = line[i]; if (c === '"') q = !q; else if (!q && c === d) n++; }
    return n;
  }
  function parse(text) {
    text = String(text).replace(/^\uFEFF/, '');
    var first = '', lines = text.split(/\r\n|\n|\r/);
    for (var l = 0; l < lines.length; l++) { if (lines[l].trim() !== '') { first = lines[l]; break; } }
    var delim = '\u0000', best = 0;
    [',', ';', '\t', '|'].forEach(function (d) { var c = countOutside(first, d); if (c > best) { best = c; delim = d; } });
    var rows = [], row = [], field = '', inQ = false, i, ch;
    for (i = 0; i < text.length; i++) {
      ch = text[i];
      if (inQ) {
        if (ch === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else inQ = false; } else field += ch;
      } else if (ch === '"' && field === '') { inQ = true; }
      else if (ch === delim) { row.push(field); field = ''; }
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        row.push(field); field = '';
        if (row.length > 1 || row[0].trim() !== '') rows.push(row);
        row = [];
      } else field += ch;
    }
    row.push(field);
    if (row.length > 1 || row[0].trim() !== '') rows.push(row);
    if (!rows.length) return { headers: [], rows: [], delim: delim };

    var headers = rows[0].map(function (h, k) { h = String(h).trim(); return h || 'Column ' + (k + 1); });
    var seen = {};
    headers = headers.map(function (h) { var k = h.toLowerCase(); if (seen[k]) { seen[k]++; return h + ' (' + seen[k] + ')'; } seen[k] = 1; return h; });
    var H = headers.length, textIdx = 0;
    for (var h = 0; h < H; h++) { if (HINTS.indexOf(headers[h].toLowerCase()) !== -1) { textIdx = h; break; } }
    var data = rows.slice(1).map(function (r) {
      if (r.length > H) { var extra = r.length - H; r.splice(textIdx, extra + 1, r.slice(textIdx, textIdx + extra + 1).join(',')); }
      while (r.length < H) r.push('');
      return r;
    });
    return { headers: headers, rows: data, delim: delim };
  }
  function guessTextCol(headers, rows) {
    for (var h = 0; h < headers.length; h++) if (HINTS.indexOf(headers[h].toLowerCase()) !== -1) return h;
    var best = 0, bestLen = -1;
    headers.forEach(function (_, c) {
      var tot = 0, n = Math.min(rows.length, 200), words = 0;
      for (var i = 0; i < n; i++) { var v = rows[i][c] || ''; tot += v.length; if (/[A-Za-z]{3,}/.test(v)) words++; }
      var score = words / Math.max(n, 1) > 0.5 ? tot / Math.max(n, 1) : 0;
      if (score > bestLen) { bestLen = score; best = c; }
    });
    return best;
  }
  function esc(v) { v = String(v == null ? '' : v); return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
  function stringify(headers, rows) {
    return '\uFEFF' + [headers.map(esc).join(',')].concat(rows.map(function (r) { return r.map(esc).join(','); })).join('\r\n');
  }
  g.CSV = { parse: parse, guessTextCol: guessTextCol, stringify: stringify };
})(window);
