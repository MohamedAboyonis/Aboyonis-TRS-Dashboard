import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = (f) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
const { C, KB } = new Function(`${src('kb.js')}\n${src('core.js')}\nreturn { C: MokaCore, KB: MOKA_KB };`)();
const index = C.buildIndex(KB.map((k) => ({ id: k[0], title: `${k[2]} ${k[3]} ${k[4]}`, text: `${k[5]} ${k[6]}` })));
const top = (q) => C.search(index, q)[0]?.doc.id;

test('retrieval in Arabic and English', () => {
  assert.equal(top('ما هي علامات الـ kick؟'), 'kicksigns');
  assert.equal(top('إزاي أحسب حجم الأسمنت'), 'cementcalc');
  assert.equal(top('Vogel IPR equation'), 'ipr');
  assert.equal(top('cross threading torque curve'), 'torqueturn');
  assert.equal(top('كبريتيد الهيدروجين'), 'h2s');
});
test('off-topic questions are not answered', () => {
  assert.equal(top('best pizza recipe in Naples'), undefined);
  assert.equal(top('مين كسب ماتش امبارح'), undefined);
});
test('kill sheet', () => {
  const r = C.killSheet({ tvd: 10000, mw: 10, sidpp: 520, sicp: 700, scr: 600, pump: 0.1, dpLen: 9400, dpCap: 0.01776, dcLen: 600, dcCap: 0.0077 });
  assert.equal(r.kmw, 11); assert.equal(r.icp, 1120); assert.equal(Math.round(r.fcp), 660);
  assert.equal(r.formationPressure, 5720); assert.equal(r.strokes, 1716);
  assert.equal(r.schedule.at(-1).psi, 660);
  assert.throws(() => C.killSheet({ tvd: 0 }));
});
test('casing, cement, hydraulics, ipr, decline', () => {
  const c = C.casing({ od: 9.625, wall: 0.472, ppf: 47, yieldKsi: 80, length: 9000, mw: 10 });
  assert.ok(Math.abs(c.burst - 6865) < 10); // published 9 5/8" 47# L-80 internal yield: 6,870 psi
  assert.ok(Math.abs(c.bodyYield - 1086000) < 3000); // published body yield: 1,086,000 lb
  const m = C.cement({ hole: 12.25, od: 9.625, id: 8.681, length: 2000, yield: 1.18 });
  assert.ok(Math.abs(m.annular - 111.6) < 0.2);
  const h = C.hydraulics({ q: 600, hole: 12.25, pipe: 5, mw: 10, tvd: 9000, apl: 0, nozzles: '16,16,16' });
  assert.ok(Math.abs(h.tfa - 0.589) < 0.001); assert.equal(h.ecd, 10);
  const i = C.ipr({ pr: 3000, pb: 2000, q: 500, pwf: 2200 });
  assert.equal(i.J, 0.625); assert.ok(Math.abs(i.rate(2200) - 500) < 1e-9);
  assert.ok(C.decline({ qi: 1000, di: 5, b: 0, months: 12 }).last < 1000);
});
test('curve screening', () => {
  const w = { min: 9000, opt: 10000, max: 11000 };
  const f = (s) => C.analyzeCurve(C.makeCurve(s, w), w).findings;
  assert.deepEqual(f('good'), []);
  assert.ok(f('crossthread').includes('early'));
  assert.ok(f('galling').includes('oscillation'));
  assert.ok(f('noshoulder').includes('noshoulder'));
  assert.ok(f('noshoulder').includes('under'));
  assert.ok(f('highshoulder').includes('shoulder'));
});
test('markdown escapes input; CSV round trip neutralises formulas', () => {
  assert.ok(!C.markdown('<img src=x onerror=alert(1)> **b**').includes('<img'));
  const rows = C.parseCSV(C.toCSV([['a', 'b'], ['x,"y"', '=1+1']]));
  assert.deepEqual(rows[1], ['x,"y"', "'=1+1"]);
});
