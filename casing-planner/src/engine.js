/* Casing Running Planner — calculation engine (pure functions, no DOM).
   Internal units: lengths in metres (tally / depths), physics in ft, lbf, ft-lbs. */
(() => {
  const FT_PER_M = 1 / 0.3048;
  const STEEL_PPG = 65.5;

  /* OD (in) → [weight ppf, ID in] */
  const SIZES = {
    4.5: [[9.5, 4.09], [10.5, 4.052], [11.6, 4.0], [13.5, 3.92]],
    5: [[11.5, 4.56], [13, 4.494], [15, 4.408], [18, 4.276]],
    5.5: [[14, 5.012], [15.5, 4.95], [17, 4.892], [20, 4.778], [23, 4.67]],
    6.625: [[20, 6.049], [24, 5.921], [28, 5.791], [32, 5.675]],
    7: [[17, 6.538], [20, 6.456], [23, 6.366], [26, 6.276], [29, 6.184], [32, 6.094], [35, 6.004]],
    7.625: [[24, 7.025], [26.4, 6.969], [29.7, 6.875], [33.7, 6.765], [39, 6.625]],
    8.625: [[24, 8.097], [28, 8.017], [32, 7.921], [36, 7.825], [40, 7.725], [44, 7.625], [49, 7.511]],
    9.625: [[32.3, 9.001], [36, 8.921], [40, 8.835], [43.5, 8.755], [47, 8.681], [53.5, 8.535]],
    10.75: [[32.75, 10.192], [40.5, 10.05], [45.5, 9.95], [51, 9.85], [55.5, 9.76]],
    11.75: [[42, 11.084], [47, 11.0], [54, 10.88], [60, 10.772]],
    13.375: [[48, 12.715], [54.5, 12.615], [61, 12.515], [68, 12.415], [72, 12.347]],
    16: [[65, 15.25], [75, 15.124], [84, 15.01]],
    18.625: [[87.5, 17.755]],
    20: [[94, 19.124], [106.5, 19.0], [133, 18.73]],
  };
  const OD_LABEL = { 4.5: '4-1/2', 5: '5', 5.5: '5-1/2', 6.625: '6-5/8', 7: '7', 7.625: '7-5/8', 8.625: '8-5/8', 9.625: '9-5/8', 10.75: '10-3/4', 11.75: '11-3/4', 13.375: '13-3/8', 16: '16', 18.625: '18-5/8', 20: '20' };
  /* grade → [min yield psi, min tensile psi] */
  const GRADES = { J55: [55000, 75000], K55: [55000, 95000], L80: [80000, 95000], N80: [80000, 100000], C90: [90000, 100000], T95: [95000, 105000], P110: [110000, 125000], Q125: [125000, 135000] };
  /* Approximate engaged thread length (in) of API round threads, by OD */
  const ENGAGED = {
    STC: { 4.5: 1.92, 5: 2.3, 5.5: 2.35, 6.625: 2.6, 7: 2.55, 7.625: 2.62, 8.625: 2.75, 9.625: 2.75, 10.75: 2.8, 11.75: 2.8, 13.375: 2.8, 16: 3.3, 18.625: 3.3, 20: 3.3 },
    LTC: { 4.5: 2.3, 5: 2.67, 5.5: 2.8, 6.625: 3.27, 7: 3.3, 7.625: 3.45, 8.625: 3.8, 9.625: 4.05, 20: 4.5 },
  };

  const bodyYield = (od, id, grade) => (GRADES[grade] ? (Math.PI / 4) * (od * od - id * id) * GRADES[grade][0] : 0);

  /* API 5C3 round-thread joint strength (lbf): lesser of fracture and pull-out. */
  function roundThreadStrength(od, id, grade, conn) {
    const L = ENGAGED[conn]?.[od];
    if (!L || !GRADES[grade]) return 0;
    const [yp, up] = GRADES[grade];
    const ajp = (Math.PI / 4) * ((od - 0.1425) ** 2 - id * id);
    const fracture = 0.95 * ajp * up;
    const pullOut = 0.95 * ajp * L * ((0.74 * od ** -0.59 * up) / (0.5 * L + 0.14 * od) + yp / (L + 0.14 * od));
    return Math.min(fracture, pullOut);
  }

  /* Starting torques. STC/LTC: optimum = 1 % of calculated joint strength, window 75–125 %.
     BTC has no API torque (position make-up): indicative figure only.
     Premium: nothing is guessed. */
  function connectionPreset(od, id, grade, conn) {
    const none = { tqMin: 0, tqOpt: 0, tqMax: 0, tensileKlb: 0, source: 'manual' };
    if (conn === 'PREMIUM') return none;
    let base = conn, source = 'api';
    if (conn === 'BTC') { base = ENGAGED.LTC[od] ? 'LTC' : 'STC'; source = 'btc'; }
    const s = roundThreadStrength(od, id, grade, base);
    if (!s) return none;
    const opt = Math.round(s / 1000) * 10;
    return {
      tqMin: Math.round((opt * (conn === 'BTC' ? 0.8 : 0.75)) / 10) * 10,
      tqOpt: opt,
      tqMax: Math.round((opt * (conn === 'BTC' ? 1.2 : 1.25)) / 10) * 10,
      tensileKlb: conn === 'BTC' ? 0 : Math.round(s / 1000),
      source,
    };
  }

  const buoyancyFactor = (mwPpg) => 1 - mwPpg / STEEL_PPG;

  function inclinationAt(mdFt, w) {
    const max = w.inc || 0;
    // no build rate = constant angle from surface (an instant kink would invent drag)
    if (w.profile === 'vertical' || !(w.buildRate > 0)) return max;
    const kop = (w.kopM || 0) * FT_PER_M;
    if (mdFt <= kop) return 0;
    return Math.min(max, ((mdFt - kop) * w.buildRate) / 100);
  }

  /* Soft-string torque & drag (Johancsik), integrated from the shoe to surface.
     depthFt = measured length of string in the hole. Returns lbf. */
  function loads(depthFt, ppf, w) {
    const bf = buoyancyFactor(w.mw);
    const rad = Math.PI / 180;
    let pu = 0, so = 0, rot = 0, s = Math.max(0, depthFt);
    while (s > 1e-6) {
      const L = Math.min(30, s);
      const low = inclinationAt(s, w) * rad, up = inclinationAt(s - L, w) * rad;
      const th = (low + up) / 2, d = up - low, W = ppf * L * bf;
      const axial = W * Math.cos(th), side = W * Math.sin(th);
      pu += axial + w.ff * Math.abs(pu * d + side);
      so += axial - w.ff * Math.abs(so * d + side);
      rot += axial;
      s -= L;
    }
    const air = ppf * Math.max(0, depthFt);
    return { air, buoyed: air * bf, pu, so, rot };
  }

  const totalLengthM = (joints) => joints.reduce((a, j) => a + (j.lenM > 0 ? j.lenM : 0), 0);

  function curve(totalM, ppf, w, n = 60) {
    const out = [];
    for (let i = 0; i <= n; i++) {
      const depthM = (totalM * i) / n;
      out.push({ depthM, ...loads(depthM * FT_PER_M, ppf, w) });
    }
    return out;
  }

  const median = (a) => {
    if (!a.length) return 0;
    const s = [...a].sort((x, y) => x - y), m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  };

  /* Running order = array order (first row goes in the hole first). */
  function sequence(joints, space) {
    const body = joints.filter((j) => j.type !== 'Landing Joint');
    const bodyM = totalLengthM(body);
    const shoeM = (space.wellheadM || 0) + (space.hangerM || 0) + bodyM;
    const setShoe = space.shoeDepthM > 0 ? shoeM : totalLengthM(joints);
    let cum = 0;
    return joints.map((j, i) => {
      const below = cum;
      cum += j.lenM > 0 ? j.lenM : 0;
      return { ...j, seq: i + 1, cumM: cum, setBottomM: setShoe - below, setTopM: setShoe - cum };
    });
  }

  function spaceOut(joints, space) {
    const bodyM = totalLengthM(joints.filter((j) => j.type !== 'Landing Joint'));
    const wh = space.wellheadM || 0, hanger = space.hangerM || 0;
    const known = space.shoeDepthM > 0;
    const requiredBodyM = known ? space.shoeDepthM - wh - hanger : 0;
    const landings = joints.filter((j) => j.type === 'Landing Joint');
    return {
      known,
      bodyM,
      requiredBodyM,
      diffM: known ? requiredBodyM - bodyM : 0, // + add pup joints, − remove length
      shoeM: wh + hanger + bodyM,
      landingReqM: wh + (space.stickupM || 0),
      landingActualM: landings.length ? totalLengthM(landings) : null,
      ratHoleM: space.holeTdM > 0 && known ? space.holeTdM - space.shoeDepthM : null,
    };
  }

  /* → [{level:'error'|'warn'|'info', code, row (1-based), no, value}] */
  function audit(joints, space) {
    const out = [];
    const add = (level, code, i, value) => out.push({ level, code, row: i == null ? null : i + 1, no: i == null ? null : joints[i].no, value });
    if (!joints.length) return [{ level: 'error', code: 'empty', row: null }];
    const med = median(joints.filter((j) => j.type === 'Casing' && j.lenM > 0).map((j) => j.lenM));
    const seen = new Map();
    joints.forEach((j, i) => {
      const key = String(j.no ?? '').trim();
      if (!key) add('warn', 'noNumber', i);
      else if (seen.has(key)) add('error', 'duplicate', i, seen.get(key));
      else seen.set(key, i + 1);
      if (!(j.lenM > 0)) add('error', 'badLength', i);
      else if (j.type === 'Casing') {
        if (med && j.lenM < 0.7 * med) add('warn', 'shortJoint', i, j.lenM);
        else if ((med && j.lenM > 1.25 * med) || j.lenM > 14.7) add('warn', 'longJoint', i, j.lenM);
      }
      if (j.type === 'Pup Joint' && i < joints.length - 3) add('warn', 'midPup', i, j.lenM);
      if (j.type === 'Landing Joint' && i !== joints.length - 1) add('error', 'landingNotLast', i);
    });
    const idx = (type) => joints.map((j, i) => (j.type === type ? i : -1)).filter((i) => i >= 0);
    const shoes = idx('Float Shoe'), collars = idx('Float Collar');
    if (!shoes.length) add('error', 'noShoe');
    else if (shoes[0] !== 0) add('error', 'shoeNotFirst', shoes[0]);
    shoes.slice(1).forEach((i) => add('error', 'extraShoe', i));
    if (!collars.length) add('error', 'noCollar');
    else {
      const between = joints.slice(0, collars[0]).filter((j) => j.type === 'Casing').length;
      if (between < 1 || between > 4) add('warn', 'collarPosition', collars[0], between);
    }
    if (!joints.slice(0, 4).some((j) => j.cent)) add('info', 'noShoeCent');
    const so = spaceOut(joints, space);
    if (!so.known) add('info', 'noShoeDepth');
    else if (Math.abs(so.diffM) > 0.05) add('warn', 'spaceOut', null, so.diffM);
    if (so.landingActualM != null && so.known && Math.abs(so.landingActualM - so.landingReqM) > 0.15) add('warn', 'landingLength', null, so.landingActualM - so.landingReqM);
    if (so.ratHoleM != null && so.ratHoleM < 0) add('error', 'belowTd', null, -so.ratHoleM);
    return out;
  }

  /* green < 75 %, amber 75–85 %, red > 85 % */
  function utilisation(load, rating) {
    if (!(rating > 0) || !(load > 0)) return { pct: null, level: 'none' };
    const pct = (load / rating) * 100;
    return { pct, level: pct < 75 ? 'green' : pct <= 85 ? 'amber' : 'red' };
  }

  function torqueStatus(tq, c) {
    if (!(tq > 0)) return null;
    if (!(c.tqMin > 0 && c.tqMax > 0)) return 'noTarget';
    return tq < c.tqMin ? 'low' : tq > c.tqMax ? 'high' : 'ok';
  }

  /* Actual vs predicted weight-indicator readings (klbs). prev = last earlier row with a slack-off reading. */
  function dragAlerts({ so, pu, predSo, predPu, prevSo, prevPredSo }, pct) {
    const tol = (p) => Math.max(5, (Math.abs(p) * pct) / 100);
    const out = [];
    if (so != null && so < predSo - tol(predSo)) out.push({ code: 'soDrop', value: so - predSo });
    else if (so != null && prevSo != null && so - prevSo - (predSo - prevPredSo) < -tol(predSo)) out.push({ code: 'soSudden', value: so - prevSo });
    if (pu != null && pu > predPu + tol(predPu)) out.push({ code: 'puSpike', value: pu - predPu });
    return out;
  }

  globalThis.CRP = { FT_PER_M, STEEL_PPG, SIZES, OD_LABEL, GRADES, bodyYield, roundThreadStrength, connectionPreset, buoyancyFactor, inclinationAt, loads, curve, totalLengthM, sequence, spaceOut, audit, utilisation, torqueStatus, dragAlerts };
})();
