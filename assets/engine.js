/* OpinionIQ engine - runs entirely in the browser.
 * Mirrors training/core.py exactly (verified by training/test_parity.js). */
(function (global) {
  'use strict';
  var M = global.OPINIONIQ_MODEL;
  var VADER = global.VADER;
  var G = M.guard, MIX = M.mixed;
  var STOP = new Set(M.stop);
  var NEG = new Set(M.negators);
  var CONTR = { ca: 'can', wo: 'will', sha: 'shall' };
  var TOKEN_RE = /[A-Za-z]+(?:'[A-Za-z]+)*|[^A-Za-z]+/g;
  var INDEX = new Map();
  for (var i = 0; i < M.terms.length; i++) INDEX.set(M.terms[i], i);

  var EMO = new Map();
  var EMOTIONS = Object.keys(M.emotions);
  EMOTIONS.forEach(function (e) { M.emotions[e].forEach(function (w) { EMO.set(w, e); }); });

  function pyRound(x, nd) {
    var m = Math.pow(10, nd), s = x * m, f = Math.floor(s), d = s - f, r;
    if (d > 0.5) r = f + 1; else if (d < 0.5) r = f; else r = (f % 2 === 0) ? f : f + 1;
    return r / m;
  }
  function normalizeText(t) {
    return String(t == null ? '' : t).replace(/[\u2018\u2019\u201B\u2032\u00B4`]/g, "'");
  }
  function isAsciiLetter(c) { return (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z'); }

  /* ---------- text -> features (negation aware) ---------- */
  function featurize(text) {
    text = normalizeText(text);
    text = text.replace(/https?:\/\/\S+|www\.\S+/g, ' ').replace(/@[\p{L}\p{N}_]+/gu, ' ').replace(/#/g, '');
    var pieces = [], feats = [], negLeft = 0, nContent = 0, m;
    TOKEN_RE.lastIndex = 0;
    while ((m = TOKEN_RE.exec(text)) !== null) {
      var s = m[0];
      if (!isAsciiLetter(s[0])) {
        if (/[.!?,;:\n]/.test(s)) negLeft = 0;
        pieces.push({ text: s, word: false, feats: [], content: false });
        continue;
      }
      var low = s.toLowerCase(), content = false, f;
      if (low.slice(-3) === "n't") {
        var base = low.slice(0, -3);
        base = CONTR[base] || base;
        f = [base, 'not'];
        negLeft = 3;
      } else if (NEG.has(low)) {
        f = [low];
        negLeft = 3;
      } else {
        low = low.replace(/'/g, '');
        if (negLeft > 0) { f = ['not_' + low]; negLeft--; } else { f = [low]; }
        content = !STOP.has(low) && low.length >= 2;
      }
      if (content) nContent++;
      pieces.push({ text: s, word: true, feats: f, content: content });
      for (var k = 0; k < f.length; k++) feats.push(f[k]);
    }
    return { feat: feats.join(' '), pieces: pieces, nContent: nContent };
  }

  /* ---------- machine-learning probability (TF-IDF + logistic regression) ---------- */
  function mlProb(featStr, wantContrib) {
    var toks = featStr.match(/\b\w\w+\b/g) || [];
    var counts = new Map();
    function add(k) { var j = INDEX.get(k); if (j !== undefined) counts.set(j, (counts.get(j) || 0) + 1); }
    for (var i = 0; i < toks.length; i++) add(toks[i]);
    for (var b = 0; b < toks.length - 1; b++) add(toks[b] + ' ' + toks[b + 1]);
    var norm = 0, vals = [];
    counts.forEach(function (c, j) {
      var v = (1 + Math.log(c)) * M.idf[j];
      vals.push([j, v]);
      norm += v * v;
    });
    norm = Math.sqrt(norm);
    var z = M.intercept, contrib = wantContrib ? new Map() : null;
    if (norm > 0) {
      for (var q = 0; q < vals.length; q++) {
        var c2 = M.coef[vals[q][0]] * (vals[q][1] / norm);
        z += c2;
        if (contrib) contrib.set(M.terms[vals[q][0]], c2);
      }
    }
    return { p: 1 / (1 + Math.exp(-z)), contrib: contrib };
  }

  /* ---------- combine + decide ---------- */
  function combine(mlP, comp, n) {
    if (n === 0) return 0.5;
    var dev = mlP - 0.5, w = M.weight, ev = Math.abs(comp);
    if (ev < G.damp_ev && n <= G.damp_max_n) {
      dev *= G.damp;
    } else if (ev >= G.veto_ev && dev * comp < 0 && n <= G.veto_max_n && (Math.abs(dev) < G.veto_dev || n <= G.veto_free_n)) {
      w = G.veto_w;
    }
    return w * (0.5 + dev) + (1 - w) * (comp + 1) / 2;
  }
  function decide(score, vPos, vNeg) {
    if (score >= MIX.lo && score <= MIX.hi && vPos >= MIX.side && vNeg >= MIX.side && Math.min(vPos, vNeg) >= MIX.ratio * Math.max(vPos, vNeg)) return 'Mixed';
    if (score >= M.posT) return 'Positive';
    if (score <= M.negT) return 'Negative';
    return 'Neutral';
  }

  /* ---------- emotions ---------- */
  function detectEmotions(text) {
    text = normalizeText(text);
    var counts = {};
    EMOTIONS.forEach(function (e) { counts[e] = 0; });
    var words = text.toLowerCase().match(/[a-z']+/g) || [];
    for (var i = 0; i < words.length; i++) {
      var w = words[i].replace(/'/g, '');
      var cands = [w, w.slice(0, -1), w.slice(0, -2), w.slice(0, -3)], emo = null;
      for (var c = 0; c < cands.length; c++) {
        if (cands[c].length >= 3 && EMO.has(cands[c])) { emo = EMO.get(cands[c]); break; }
      }
      if (emo === null) continue;
      var win = words.slice(Math.max(0, i - 2), i), negated = false;
      for (var k = 0; k < win.length; k++) {
        if (NEG.has(win[k]) || (win[k].length >= 3 && win[k].slice(-3) === "n't")) negated = true;
      }
      if (!negated) counts[emo]++;
    }
    var total = 0;
    EMOTIONS.forEach(function (e) { total += counts[e]; });
    var pct = {}, dom = 'Neutral';
    if (total === 0) { EMOTIONS.forEach(function (e) { pct[e] = 0; }); return { pct: pct, dominant: 'Neutral' }; }
    var best = -1;
    EMOTIONS.forEach(function (e) {
      pct[e] = pyRound(100 * counts[e] / total, 1);
      if (counts[e] > best) { best = counts[e]; dom = e; }
    });
    return { pct: pct, dominant: dom };
  }

  /* ---------- public: light analysis (fast, for batches) ---------- */
  function analyzeLite(text) {
    text = normalizeText(text);
    var fz = featurize(text);
    var ml = mlProb(fz.feat, false);
    var v = VADER.polarityScores(text);
    var score = combine(ml.p, v.compound, fz.nContent);
    return {
      label: decide(score, v.pos, v.neg), score: score, ml: ml.p, compound: v.compound,
      pos: v.pos, neg: v.neg, neu: v.neu, nContent: fz.nContent, emotion: detectEmotions(text).dominant
    };
  }

  /* ---------- public: full analysis with explanation ---------- */
  function clip(x, a, b) { return Math.max(a, Math.min(b, x)); }
  function analyze(text) {
    text = normalizeText(text);
    var fz = featurize(text);
    var ml = mlProb(fz.feat, true);
    var v = VADER.polarityScores(text);
    var score = combine(ml.p, v.compound, fz.nContent);
    var label = decide(score, v.pos, v.neg);
    var emo = detectEmotions(text);
    var W = M.weight;

    var words = [], best = new Map();
    var hl = fz.pieces.map(function (p) {
      if (!p.word) return { t: p.text, h: 0 };
      if (!p.content) return { t: p.text, h: 0 };          // function words are never coloured
      var mlc = 0;
      p.feats.forEach(function (f) { if (f !== 'not') mlc += ml.contrib.get(f) || 0; });
      var low = p.text.toLowerCase().replace(/'/g, '');
      var val = VADER.lexicon.get(low) || VADER.lexicon.get(p.text.toLowerCase()) || 0;
      if (p.feats[0].indexOf('not_') === 0) val *= -0.74;
      var h = W * Math.tanh(mlc / 0.6) + (1 - W) * clip(val / 3, -1, 1);
      if (val === 0 && Math.abs(mlc) < 0.6) h = 0;          // no lexicon rating and only a weak model habit: don't colour
      if (Math.abs(h) >= 0.12) {
        var prev = best.get(low);
        if (!prev || Math.abs(h) > Math.abs(prev)) best.set(low, h);
      }
      return { t: p.text, h: h };
    });
    best.forEach(function (h, w) { words.push({ word: w, h: h }); });
    var pos = words.filter(function (d) { return d.h > 0; }).sort(function (a, b) { return b.h - a.h; }).slice(0, 6);
    var neg = words.filter(function (d) { return d.h < 0; }).sort(function (a, b) { return a.h - b.h; }).slice(0, 6);

    return {
      text: text, label: label, score: score, strength: Math.abs(score - 0.5) * 2,
      ml: ml.p, compound: v.compound, vPos: v.pos, vNeg: v.neg, vNeu: v.neu,
      nContent: fz.nContent, nWords: fz.pieces.filter(function (p) { return p.word; }).length,
      emotions: emo.pct, dominant: emo.dominant, highlight: hl, driversPos: pos, driversNeg: neg
    };
  }

  global.OpinionEngine = { analyze: analyze, analyzeLite: analyzeLite, featurize: featurize, model: M, emotions: EMOTIONS };
})(typeof window !== 'undefined' ? window : globalThis);
