// Verifies that assets/engine.js gives the same results as training/core.py.
// Run:  python train.py   (creates parity_fixture.json)   then   node test_parity.js
globalThis.window = globalThis;
const path = require('path');
const A = path.join(__dirname, '..', 'assets');
require(path.join(A, 'model.js')); require(path.join(A, 'vader.js')); require(path.join(A, 'engine.js'));
const fx = require('./parity_fixture.json');
let n = 0, labelMiss = 0, maxMl = 0, maxScore = 0, nMiss = 0, emoMiss = 0, worst = null;
const t0 = Date.now();
fx.texts.forEach((t, i) => {
  const r = OpinionEngine.analyze(t), p = fx.ref[i];
  n++;
  const dMl = Math.abs(r.ml - p.ml_p), dSc = Math.abs(r.score - p.score);
  maxMl = Math.max(maxMl, dMl); maxScore = Math.max(maxScore, dSc);
  if (r.nContent !== p.n_content) nMiss++;
  if (r.dominant !== p.dominant) emoMiss++;
  if (r.label !== p.label) { labelMiss++; if (!worst) worst = [t.slice(0, 80), r.label, p.label, r.score, p.score]; }
});
console.log(`texts: ${n} | analysed in ${Date.now() - t0} ms`);
console.log(`max |ml prob diff|: ${maxMl.toExponential(2)} | max |score diff|: ${maxScore.toExponential(2)}`);
console.log(`content-word count mismatches: ${nMiss} | dominant-emotion mismatches: ${emoMiss} | label mismatches: ${labelMiss}`);
if (worst) console.log('first label mismatch:', JSON.stringify(worst));
process.exit(labelMiss + nMiss + emoMiss > 0 || maxMl > 1e-6 ? 1 : 0);
