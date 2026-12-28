import test from 'node:test';
import assert from 'node:assert/strict';
import '../src/engine.js';
import '../src/io.js';
import '../src/i18n.js';

const E = globalThis.CRP, IO = globalThis.CRPIO;
const near = (a, b, tolPct, msg) => assert.ok(Math.abs(a - b) <= Math.abs(b) * (tolPct / 100), `${msg ?? ''} ${a} vs ${b}`);
const well = (o) => ({ mw: 10.5, profile: 'vertical', inc: 0, kopM: 0, buildRate: 0, ff: 0.25, ...o });
const j = (no, lenM, type = 'Casing', cent = false) => ({ no: String(no), lenM, type, cent });

test('buoyancy factor', () => near(E.buoyancyFactor(10.5), 1 - 10.5 / 65.5, 0.001));

test('round-thread joint strength matches published API 5C2 values within 4 %', () => {
  for (const [od, id, grade, conn, klb] of [
    [9.625, 8.921, 'J55', 'STC', 394], [9.625, 8.921, 'J55', 'LTC', 453], [9.625, 8.835, 'N80', 'LTC', 737],
    [7, 6.276, 'N80', 'LTC', 519], [5.5, 4.892, 'N80', 'LTC', 348], [4.5, 4.0, 'N80', 'LTC', 223],
    [13.375, 12.415, 'J55', 'STC', 675], [20, 19.124, 'J55', 'STC', 784],
  ]) near(E.roundThreadStrength(od, id, grade, conn) / 1000, klb, 4, `${od} ${grade} ${conn}`);
});

test('torque presets', () => {
  const p = E.connectionPreset(9.625, 8.681, 'N80', 'LTC');
  near(p.tqOpt, 9050, 3);
  near(p.tqMin, p.tqOpt * 0.75, 0.2);
  assert.equal(E.connectionPreset(9.625, 8.681, 'N80', 'PREMIUM').tqOpt, 0);
  assert.equal(E.connectionPreset(13.375, 12.415, 'J55', 'LTC').tqOpt, 0); // no LTC in this size
  assert.equal(E.connectionPreset(9.625, 8.681, 'N80', 'BTC').source, 'btc');
});

test('vertical well: no drag, weight = BF × air', () => {
  const l = E.loads(10000, 47, well());
  near(l.air, 470000, 0.001);
  for (const k of ['pu', 'so', 'rot']) near(l[k], l.buoyed, 0.001, k);
});

test('constant inclination matches the closed form', () => {
  const l = E.loads(5000, 40, well({ profile: 'deviated', inc: 45, ff: 0.3 }));
  const W = 40 * 5000 * E.buoyancyFactor(10.5), c = Math.SQRT1_2;
  near(l.pu, W * (c + 0.3 * c), 0.01);
  near(l.so, W * (c - 0.3 * c), 0.01);
  near(l.rot, W * c, 0.01);
});

test('build and hold: SO < rotating < PU; horizontal with high FF stalls', () => {
  const w = well({ profile: 'deviated', inc: 40, kopM: 500, buildRate: 3 });
  const l = E.loads(9000, 47, w);
  assert.ok(l.so < l.rot && l.rot < l.pu);
  assert.ok(E.loads(20000, 29, well({ profile: 'horizontal', inc: 90, kopM: 300, buildRate: 8, ff: 0.5 })).so < 0);
});

test('audit flags anomalies', () => {
  const joints = [j(1, 12), j(2, 12), j(2, 12), j(4, 3), j(5, 3, 'Pup Joint'), j(6, 12), j(7, 12), j(8, 12), j(9, 12)];
  const codes = E.audit(joints, {}).map((a) => a.code);
  for (const c of ['duplicate', 'shortJoint', 'midPup', 'noShoe', 'noCollar']) assert.ok(codes.includes(c), c);
});

test('clean string raises nothing; space-out and depths are exact', () => {
  const joints = [j(1, 0.5, 'Float Shoe', true), j(2, 12), j(3, 0.5, 'Float Collar'), j(4, 12), j(5, 10, 'Landing Joint')];
  const space = { shoeDepthM: 37, holeTdM: 40, wellheadM: 9, stickupM: 1, hangerM: 0 };
  const so = E.spaceOut(joints, space);
  near(so.diffM, 3, 0.001); // 37 − 9 − 25
  assert.equal(so.landingReqM, 10);
  assert.deepEqual(E.audit(joints, space).map((a) => a.code), ['spaceOut']);
  assert.deepEqual(E.audit(joints, { ...space, shoeDepthM: 34 }), []);
  const seq = E.sequence(joints, space);
  assert.equal(seq[0].setBottomM, 34);
  assert.equal(seq.at(-1).setTopM, -1); // 1 m above the rig floor
});

test('tool utilisation bands, torque status and drag alerts', () => {
  assert.equal(E.utilisation(74, 100).level, 'green');
  assert.equal(E.utilisation(75, 100).level, 'amber');
  assert.equal(E.utilisation(85, 100).level, 'amber');
  assert.equal(E.utilisation(86, 100).level, 'red');
  const c = { tqMin: 6000, tqMax: 10000 };
  assert.deepEqual([5000, 8000, 11000].map((q) => E.torqueStatus(q, c)), ['low', 'ok', 'high']);
  const codes = (o) => E.dragAlerts({ predSo: 200, predPu: 250, ...o }, 10).map((a) => a.code);
  assert.deepEqual(codes({ so: 195, pu: 255 }), []);
  assert.deepEqual(codes({ so: 170 }), ['soDrop']);
  assert.deepEqual(codes({ pu: 290 }), ['puSpike']);
  assert.deepEqual(codes({ so: 185, prevSo: 215, prevPredSo: 198 }), ['soSudden']);
});

test('CSV import: units, types, quotes, semicolon decimals', () => {
  const a = IO.rowsToJoints(IO.parseCsv('Joint #,Length (ft),Type,Centralizer\n1,"1.80",float shoe,Yes\n2,40,,No\n'), 'm');
  assert.equal(a.unit, 'ft');
  near(a.joints[1].lenM, 12.192, 0.001);
  assert.equal(a.joints[0].type, 'Float Shoe');
  assert.equal(a.joints[0].cent, true);
  assert.equal(a.joints[1].type, 'Casing');
  const b = IO.rowsToJoints(IO.parseCsv('Joint No;Length (m);Type\n1;11,95;DV Tool\n'), 'ft');
  near(b.joints[0].lenM, 11.95, 0.001);
  assert.equal(b.joints[0].type, 'Stage Collar');
  assert.throws(() => IO.rowsToJoints([['a', 'b']], 'm'), /noLengthColumn/);
});

test('CSV export neutralises formulas but keeps negative numbers', () => {
  const s = IO.toCsv([['=HYPERLINK("x")', -1.5]]);
  assert.ok(s.includes(`"'=HYPERLINK(""x"")",-1.5`));
});

test('every string has English and Arabic', () => {
  for (const [k, v] of Object.entries(globalThis.CRPI18N)) assert.ok(v.length === 2 && v[0] && v[1], k);
});
