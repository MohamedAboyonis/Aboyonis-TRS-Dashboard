/* UI. Depends on CRP (engine), CRPIO (io) and CRPI18N. */
(() => {
  const E = CRP, IO = CRPIO, KEY = 'crp.v1';
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };

  /* ───────── state ───────── */
  function sampleTally() {
    const joints = [];
    let n = 0, seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const add = (type, lenM, cent) => joints.push({ uid: uid() + joints.length, no: String(++n), lenM: Math.round(lenM * 100) / 100, type, cent });
    const casing = (cent) => add('Casing', 11.5 + rnd() * 0.9, cent);
    add('Float Shoe', 0.55, true);
    casing(true); casing(true);
    add('Float Collar', 0.48, false);
    for (let i = 0; i < 196; i++) {
      if (i === 118) add('Pup Joint', 3.05, false);
      casing(i < 30 ? i % 2 === 0 : i % 4 === 0);
    }
    add('Landing Joint', 10.4, false);
    return joints;
  }

  function newJob(withSample) {
    const casing = { od: 9.625, ppf: 47, id: 8.681, grade: 'N80', conn: 'LTC', tqVerified: false };
    Object.assign(casing, E.connectionPreset(casing.od, casing.id, casing.grade, casing.conn));
    const job = {
      id: uid(), name: withSample ? 'Sample — 9-5/8" intermediate' : 'New job', client: withSample ? 'Demo Operator' : '', rig: withSample ? 'Rig 12' : '', well: withSample ? 'DEMO-7H' : '', date: today(),
      unit: 'm', casing,
      well_: { mw: 10.5, profile: 'deviated', inc: 35, kopM: 600, buildRate: 2.5, ff: 0.25, blockKlb: 0 },
      tool: { type: 'CRT', maxTq: 50000, maxHlKlb: 500 }, alertPct: 10,
      space: { shoeDepthM: 0, holeTdM: 0, wellheadM: 9.4, stickupM: 1, hangerM: 0 },
      joints: withSample ? sampleTally() : [],
    };
    if (withSample) sampleDepths(job);
    return job;
  }
  function sampleDepths(job) {
    const so = E.spaceOut(job.joints, job.space);
    job.space.shoeDepthM = Math.round((so.shoeM + 2.4) * 10) / 10;
    job.space.holeTdM = job.space.shoeDepthM + 5;
  }

  let state = { lang: 'en', current: null, jobs: [] };
  let tab = 'setup', job, storageBroken = false, notice = [];
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (s?.jobs?.length) state = s;
  } catch { /* unreadable storage: start clean, the old value is left until the first save */ }
  if (!state.jobs.length) state.jobs.push(newJob(true));
  job = state.jobs.find((j) => j.id === state.current) || state.jobs[0];

  function save() {
    state.current = job.id;
    try { localStorage.setItem(KEY, JSON.stringify(state)); storageBroken = false; } catch { storageBroken = true; }
    $('#savestate').textContent = storageBroken ? '⚠ ' + t('storageFail') : '✓ ' + t('saved');
    $('#savestate').className = storageBroken ? 'bad' : '';
  }

  /* ───────── formatting ───────── */
  const t = (k, ...a) => {
    const e = CRPI18N[k];
    const s = e ? e[state.lang === 'ar' ? 1 : 0] : k;
    return s.replace(/\{(\d)\}/g, (_, i) => a[i] ?? '');
  };
  const toU = (m) => (job.unit === 'ft' ? m * E.FT_PER_M : m);
  const fromU = (v) => (job.unit === 'ft' ? v * 0.3048 : v);
  const len = (m, unit = true) => toU(m).toFixed(2) + (unit ? ' ' + job.unit : '');
  const klb = (lbf) => (lbf / 1000).toFixed(1);
  const num = (n) => Math.round(n).toLocaleString('en-US');
  const ltr = (s) => `<bdi dir="ltr">${s}</bdi>`;
  const label = () => `${E.OD_LABEL[job.casing.od] || job.casing.od}" ${job.casing.ppf} ppf ${job.casing.grade} ${job.casing.conn === 'PREMIUM' ? 'Premium' : job.casing.conn}`;

  /* ───────── derived results ───────── */
  function compute() {
    const w = { ...job.well_, mw: Math.min(Math.max(job.well_.mw || 0, 0), E.STEEL_PPG) };
    const totalM = E.totalLengthM(job.joints);
    const curve = E.curve(totalM, job.casing.ppf, w);
    const end = curve[curve.length - 1];
    const maxPu = Math.max(...curve.map((p) => p.pu)); // string only
    const block = (w.blockKlb || 0) * 1000;
    const c = job.casing;
    const rating = Math.min(...[E.bodyYield(c.od, c.id, c.grade) / 1000, c.tensileKlb].filter((x) => x > 0), Infinity);
    const df = maxPu > 0 && Number.isFinite(rating) ? (rating * 1000) / maxPu : null;
    const torque = E.utilisation(c.tqMax, job.tool.maxTq);
    const hook = E.utilisation(maxPu / 1000, job.tool.maxHlKlb);
    const tension = { df, level: df == null ? 'none' : df < 1.3 ? 'red' : df < 1.6 ? 'amber' : 'green' };
    return { w, bf: E.buoyancyFactor(w.mw), totalM, curve, end, maxPu, block, torque, hook, tension, soStalls: curve.some((p, i) => i > 0 && p.so <= 0), seq: E.sequence(job.joints, job.space), so: E.spaceOut(job.joints, job.space), audit: E.audit(job.joints, job.space) };
  }

  function badge(title, level, detail, over) {
    return `<div class="check ${level}"><div><small>${esc(title)}</small><strong>${ltr(detail)}</strong></div><span class="pill ${level}">${{ green: '✓', amber: '▲', red: '✖', none: '?' }[level]} ${over ? t('exceeded') : t('lv_' + level)}</span></div>`;
  }
  function safetyHtml(r) {
    const c = job.casing;
    const pct = (u) => (u.pct == null ? '—' : u.pct.toFixed(0) + ' %');
    return badge(t('chkTorque'), r.torque.level, `${c.tqMax ? num(c.tqMax) : '—'} / ${job.tool.maxTq ? num(job.tool.maxTq) : '—'} ft-lbs · ${pct(r.torque)}`, r.torque.pct > 100)
      + badge(t('chkHook'), r.hook.level, `${klb(r.maxPu)} / ${job.tool.maxHlKlb || '—'} klbs · ${pct(r.hook)}`, r.hook.pct > 100)
      + badge(t('chkTension'), r.tension.level, r.tension.df == null ? '—' : 'DF ' + r.tension.df.toFixed(2) + (c.tensileKlb ? '' : ` (${t('bodyOnly')})`))
      + (c.tqVerified ? '' : `<div class="warnline">▲ ${t('unverified')}</div>`);
  }
  function envelopeHtml(r) {
    const c = job.casing;
    const k = (l, v) => `<div class="kpi"><small>${t(l)}</small><strong>${ltr(v)}</strong></div>`;
    return `<div class="kpis">${k('bf', r.bf.toFixed(3))}${k('totalJoints', job.joints.length)}${k('casingJoints', job.joints.filter((j) => j.type === 'Casing').length)}${k('totalLength', len(r.totalM))}
      ${k('airWt', klb(r.end.air) + ' klbs')}${k('buoyedWt', klb(r.end.buoyed) + ' klbs')}${k('maxPu', klb(r.maxPu + r.block) + ' klbs')}${k('finalSo', klb(r.end.so + r.block) + ' klbs')}
      ${k('targetTq', c.tqOpt ? `${num(c.tqMin)} – ${num(c.tqOpt)} – ${num(c.tqMax)} ft-lbs` : '—')}</div>
      ${r.soStalls ? `<div class="warnline bad">✖ ${t('soNegative')}</div>` : ''}
      ${job.well_.mw < 0 || job.well_.mw >= E.STEEL_PPG ? `<div class="warnline bad">✖ ${t('badMw')}</div>` : ''}`;
  }

  /* ───────── chart ───────── */
  const SERIES = [
    ['air', (p) => p.air, ''], ['buoyed', (p) => p.buoyed, '8 4'], ['pu', (p, b) => p.pu + b, ''], ['rot', (p, b) => p.rot + b, '2 4'], ['so', (p, b) => p.so + b, '12 4 2 4'],
  ];
  const niceStep = (range, n) => { const raw = range / n || 1, m = 10 ** Math.floor(Math.log10(raw)); return [1, 2, 2.5, 5, 10].map((x) => x * m).find((x) => x >= raw); };
  function actualPoints(r) {
    return r.seq.filter((j) => j.run).flatMap((j) => ['so', 'pu'].filter((k) => j[k] != null).map((k) => ({ k, x: j[k], d: j.cumM })));
  }
  function chartSvg(r, idp) {
    const W = 860, H = 500, L = 74, R = 16, T = 40, B = 16;
    const series = SERIES.filter((s) => s[0] !== 'rot' || job.well_.profile !== 'vertical' || job.well_.inc > 0);
    const pts = actualPoints(r);
    const xs = r.curve.flatMap((p) => series.map((s) => s[1](p, r.block) / 1000)).concat(pts.map((p) => p.x));
    const lo = Math.min(0, ...xs), hi = Math.max(10, ...xs), xs_ = niceStep(hi - lo, 7);
    const x0 = Math.floor(lo / xs_) * xs_, x1 = Math.ceil(hi / xs_) * xs_;
    const dMax = toU(r.totalM) || 1, ys_ = niceStep(dMax, 8), d1 = Math.ceil(dMax / ys_) * ys_;
    const X = (v) => L + ((v - x0) / (x1 - x0)) * (W - L - R), Y = (d) => T + (d / d1) * (H - T - B);
    let g = '';
    for (let v = x0; v <= x1 + 1e-6; v += xs_) g += `<line class="grid${v === 0 ? ' zero' : ''}" x1="${X(v)}" x2="${X(v)}" y1="${T}" y2="${H - B}"/><text x="${X(v)}" y="${T - 8}" text-anchor="middle">${+v.toFixed(1)}</text>`;
    for (let d = 0; d <= d1 + 1e-6; d += ys_) g += `<line class="grid" x1="${L}" x2="${W - R}" y1="${Y(d)}" y2="${Y(d)}"/><text x="${L - 6}" y="${Y(d) + 4}" text-anchor="end">${Math.round(d)}</text>`;
    g += `<text x="${(W + L) / 2}" y="13" text-anchor="middle">${t('load')}</text><text transform="translate(14 ${H / 2}) rotate(-90)" text-anchor="middle">${t('depth')} (${job.unit})</text>`;
    for (const [k, f, dash] of series) g += `<polyline class="ln s-${k}" stroke-dasharray="${dash}" points="${r.curve.map((p) => `${X(f(p, r.block) / 1000).toFixed(1)},${Y(toU(p.depthM)).toFixed(1)}`).join(' ')}"/>`;
    for (const p of pts) g += p.k === 'so' ? `<circle class="dot s-so" cx="${X(p.x)}" cy="${Y(toU(p.d))}" r="4.5"/>` : `<rect class="dot s-pu" x="${X(p.x) - 4}" y="${Y(toU(p.d)) - 4}" width="8" height="8"/>`;
    const legend = series.map(([k, , dash]) => `<span><svg width="30" height="8"><line class="ln s-${k}" stroke-dasharray="${dash}" x1="0" x2="30" y1="4" y2="4"/></svg>${t('s_' + k)}</span>`).join('')
      + (pts.length ? `<span>● ${t('actual')} ${t('s_so')} &nbsp;■ ${t('actual')} ${t('s_pu')}</span>` : '');
    return `<div class="chart" dir="ltr"><div class="legend">${legend}</div><svg id="${idp}" viewBox="0 0 ${W} ${H}" data-geo="${T},${H - B},${d1},${L},${W - R}" role="img" aria-label="${esc(t('chartTitle'))}">${g}<line class="cross" x1="${L}" x2="${W - R}" y1="-10" y2="-10"/></svg><div class="tip" hidden></div></div>`;
  }
  function hoverChart(ev) {
    const svg = ev.target.closest?.('#simchart');
    const tip = $('#view .tip');
    if (!svg) { if (tip) tip.hidden = true; return; }
    const [top, bot, d1, L] = svg.dataset.geo.split(',').map(Number);
    const box = svg.getBoundingClientRect();
    const y = ((ev.clientY - box.top) / box.height) * 500;
    const r = last, depthM = Math.min(r.totalM, Math.max(0, fromU(((y - top) / (bot - top)) * d1)));
    const p = E.loads(depthM * E.FT_PER_M, job.casing.ppf, r.w);
    const sy = top + (toU(depthM) / d1) * (bot - top);
    const line = svg.querySelector('.cross'); line.setAttribute('y1', sy); line.setAttribute('y2', sy);
    tip.hidden = false;
    tip.innerHTML = `<b>${len(depthM)}</b>` + SERIES.map(([k, f]) => `<div><i class="s-${k}"></i>${t('s_' + k)}<b>${klb(f(p, r.block))}</b></div>`).join('');
    const wrap = svg.parentElement.getBoundingClientRect();
    const px = ev.clientX - wrap.left;
    tip.style.left = Math.max(0, px > wrap.width / 2 ? px - tip.offsetWidth - 14 : px + 14) + 'px';
    tip.style.top = ev.clientY - wrap.top + 10 + 'px';
  }

  /* ───────── form helpers ───────── */
  const get = (path) => path.split('.').reduce((o, k) => o?.[k], job);
  const set = (path, v) => { const ks = path.split('.'); const k = ks.pop(); ks.reduce((o, x) => o[x], job)[k] = v; };
  const field = (key, path, kind = 'num', extra = '') => {
    let v = get(path);
    if (kind === 'len') v = +toU(v || 0).toFixed(3);
    return `<label class="f"><span>${t(key)}${kind === 'len' ? ` (${job.unit})` : ''}</span><input id="f-${path}" data-bind="${path}" data-kind="${kind}" type="${kind === 'text' ? 'text' : kind === 'date' ? 'date' : 'number'}" ${kind === 'num' || kind === 'len' ? 'step="any" min="0" inputmode="decimal"' : ''} value="${esc(v)}" ${extra}></label>`;
  };
  const select = (key, path, options) => `<label class="f"><span>${t(key)}</span><select id="f-${path}" data-bind="${path}" ${path === 'casing.od' ? 'dir="ltr"' : ''}>${options.map(([v, l]) => `<option value="${v}" ${String(get(path)) === String(v) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>`;

  /* ───────── views ───────── */
  function viewSetup(r) {
    const c = job.casing, weights = E.SIZES[c.od] || [];
    const wt = weights.some((x) => x[0] === c.ppf) ? '' : `<option selected>${c.ppf} (custom)</option>`;
    return `<div class="cols">
    <section class="card"><h2>${t('casingSpecs')}</h2><div class="grid2">
      ${select('od', 'casing.od', Object.keys(E.SIZES).map(Number).sort((a, b) => a - b).map((od) => [od, E.OD_LABEL[od] + '"']))}
      <label class="f"><span>${t('weight')}</span><select id="preset-wt">${wt}${weights.map(([p]) => `<option value="${p}" ${p === c.ppf ? 'selected' : ''}>${p}</option>`).join('')}</select></label>
      ${select('grade', 'casing.grade', Object.keys(E.GRADES).map((g) => [g, g]))}
      ${select('conn', 'casing.conn', [['BTC', 'BTC'], ['LTC', 'LTC'], ['STC', 'STC'], ['PREMIUM', t('premium')]])}
      ${field('customWt', 'casing.ppf')}${field('idIn', 'casing.id')}
    </div><div class="grid3">${field('tqMin', 'casing.tqMin')}${field('tqOpt', 'casing.tqOpt')}${field('tqMax', 'casing.tqMax')}</div>
    ${field('tensile', 'casing.tensileKlb')}
    <p class="hint">${t('src_' + (c.source || 'manual'))}</p>
    <label class="tick"><input type="checkbox" data-bind="casing.tqVerified" ${c.tqVerified ? 'checked' : ''}>${t('tqVerified')}</label>
    <button data-act="resetTq">${t('resetTq')}</button></section>

    <section class="card"><h2>${t('wellProfile')}</h2><div class="grid2">
      ${field('mw', 'well_.mw')}${select('profile', 'well_.profile', ['vertical', 'deviated', 'horizontal'].map((p) => [p, t(p)]))}
      ${field('inc', 'well_.inc', 'num', 'max="100"')}${field('ff', 'well_.ff')}
      ${job.well_.profile === 'vertical' ? '' : field('kop', 'well_.kopM', 'len') + field('br', 'well_.buildRate')}
      ${field('block', 'well_.blockKlb')}${field('alertPct', 'alertPct')}
    </div><h2>${t('spaceOut')}</h2><div class="grid2">
      ${field('shoeDepth', 'space.shoeDepthM', 'len')}${field('holeTd', 'space.holeTdM', 'len')}${field('wh', 'space.wellheadM', 'len')}${field('stickup', 'space.stickupM', 'len')}${field('hanger', 'space.hangerM', 'len')}
    </div></section>

    <section class="card"><h2>${t('equipment')}</h2><div class="grid2">
      ${select('toolType', 'tool.type', [['TONG', t('tong')], ['CRT', t('crt')]])}${field('toolTq', 'tool.maxTq')}${field('toolHl', 'tool.maxHlKlb')}
    </div><p class="hint">${t('toolHlHint')}</p><h2>${t('safety')}</h2>${safetyHtml(r)}</section></div>`;
  }

  const hasLog = (j) => j.run || j.tq != null || j.so != null || j.pu != null;
  const auditMsg = (a) => {
    let v = a.value;
    if (['shortJoint', 'longJoint', 'midPup', 'belowTd'].includes(a.code)) v = len(v);
    if (['spaceOut', 'landingLength'].includes(a.code)) v = (v > 0 ? '+' : '') + len(v);
    return (a.row ? `${t('row')} ${a.row} (#${esc(a.no)}): ` : '') + esc(t('a_' + a.code, v));
  };
  const auditHtml = (r) => (r.audit.length ? `<ul class="audit">${r.audit.map((a) => `<li class="${a.level}">${{ error: '✖', warn: '▲', info: 'ℹ' }[a.level]} ${auditMsg(a)}</li>`).join('')}</ul>` : `<p class="good">✓ ${t('auditOk')}</p>`);
  function spaceHtml(r) {
    const s = r.so, row = (l, v, cls = '') => `<tr class="${cls}"><td>${t(l)}</td><td>${ltr(v)}</td></tr>`;
    return `<table class="kv">${s.known ? row('reqBody', len(s.requiredBodyM)) : ''}${row('tallyBody', len(s.bodyM))}
      ${s.known ? (Math.abs(s.diffM) <= 0.05 ? row('spacedOut', '✓', 'good') : row(s.diffM > 0 ? 'addPup' : 'removeLen', len(Math.abs(s.diffM)), 'warn')) : ''}
      ${row('shoeAt', len(s.shoeM))}${row('landingReq', len(s.landingReqM))}${s.landingActualM != null ? row('landingTally', len(s.landingActualM)) : ''}
      ${s.ratHoleM != null ? row('ratHole', len(s.ratHoleM)) : ''}</table>`;
  }

  function viewTally(r) {
    const flagged = new Map();
    for (const a of r.audit) if (a.row && flagged.get(a.row) !== 'error') flagged.set(a.row, a.level);
    return `<div class="toolbar">
      <span class="seg">${t('unit')}: ${['m', 'ft'].map((u) => `<button data-act="unit" data-v="${u}" class="${job.unit === u ? 'on' : ''}">${u}</button>`).join('')}</span>
      <button class="primary" data-act="sample">${t('loadSample')}</button>
      <button data-act="import">${t('importFile')}</button><button data-act="template">${t('template')}</button>
      <button data-act="add">+ ${t('addRow')}</button><button data-act="csv">${t('exportCsv')}</button><button class="danger" data-act="clear">${t('clearAll')}</button></div>
    ${notice.map((n) => `<div class="warnline">${esc(n)}</div>`).join('')}
    <div class="split"><section class="card grow"><p class="hint">${t('orderHint')}</p><div class="scroll"><table class="tally">
      <thead><tr><th>${t('seq')}</th><th>${t('jointNo')}</th><th>${t('length')} (${job.unit})</th><th>${t('type')}</th><th>${t('centralizer')}</th><th>${t('cum')}</th><th>${t('setTop')}</th><th></th></tr></thead>
      <tbody>${r.seq.map((j, i) => `<tr class="${flagged.get(j.seq) || ''}">
        <td>${j.seq}</td><td><input id="j${i}-no" data-j="${i}" data-k="no" value="${esc(j.no)}" size="5"></td>
        <td><input id="j${i}-len" data-j="${i}" data-k="len" type="number" step="0.01" min="0" inputmode="decimal" value="${j.lenM ? toU(j.lenM).toFixed(2) : ''}"></td>
        <td><select id="j${i}-type" data-j="${i}" data-k="type">${IO.TYPES.map((ty) => `<option value="${ty}" ${ty === j.type ? 'selected' : ''}>${t('t_' + ty)}</option>`).join('')}</select></td>
        <td class="c"><input type="checkbox" data-j="${i}" data-k="cent" ${j.cent ? 'checked' : ''} aria-label="${t('centralizer')}"></td>
        <td class="n">${len(j.cumM, false)}</td><td class="n">${ltr(len(j.setTopM, false))}</td>
        <td class="actions"><button data-act="ins" data-i="${i}" title="+">+</button><button data-act="del" data-i="${i}" title="✕">✕</button></td></tr>`).join('')}</tbody></table></div></section>
    <aside><section class="card"><h2>${t('spaceOut')}</h2>${spaceHtml(r)}</section><section class="card"><h2>${t('audit')}</h2>${auditHtml(r)}</section></aside></div>`;
  }

  function viewSim(r) {
    const step = Math.max(1, Math.floor((r.curve.length - 1) / 12));
    return `<section class="card"><h2>${t('envelope')}</h2>${envelopeHtml(r)}</section>
    <div class="split"><section class="card grow"><h2>${t('chartTitle')}</h2>${chartSvg(r, 'simchart')}<p class="hint">${t('simNote')}</p>
      <details><summary>${t('dataTable')}</summary><table class="data"><thead><tr><th>${t('depth')} (${job.unit})</th>${SERIES.map(([k]) => `<th>${t('s_' + k)}</th>`).join('')}</tr></thead><tbody>
      ${r.curve.filter((_, i) => i % step === 0).map((p) => `<tr><td>${len(p.depthM, false)}</td>${SERIES.map(([, f]) => `<td>${klb(f(p, r.block))}</td>`).join('')}</tr>`).join('')}</tbody></table></details></section>
    <aside><section class="card"><h2>${t('safety')}</h2>${safetyHtml(r)}</section></aside></div>`;
  }

  /* per-row predictions and alerts for the live log */
  function liveRows(r) {
    let prev = null, skipped = false;
    return r.seq.map((j) => {
      const p = E.loads(j.cumM * E.FT_PER_M, job.casing.ppf, r.w);
      const predSo = (p.so + r.block) / 1000, predPu = (p.pu + r.block) / 1000;
      const alerts = E.dragAlerts({ so: j.so, pu: j.pu, predSo, predPu, prevSo: prev?.so, prevPredSo: prev?.predSo }, job.alertPct || 10);
      const high = Math.max(j.so ?? 0, j.pu ?? 0) - r.block / 1000;
      if (job.tool.maxHlKlb > 0 && high > job.tool.maxHlKlb) alerts.push({ code: 'rating' });
      if (j.run && skipped) alerts.push({ code: 'order' });
      if (!j.run) skipped = true;
      if (j.so != null) prev = { so: j.so, predSo };
      return { j, predSo, predPu, alerts, tq: j.seq === 1 ? null : E.torqueStatus(j.tq, job.casing) };
    });
  }
  const statusHtml = (x) => (x.tq ? `<span class="pill ${{ ok: 'green', low: 'amber', high: 'red', noTarget: 'none' }[x.tq]}">${{ ok: '✓', low: '▼', high: '▲', noTarget: '?' }[x.tq]} ${t('st_' + x.tq)}</span>` : '')
    + x.alerts.map((a) => `<span class="pill red">⚠ ${t('al_' + a.code)}${a.value != null ? ' ' + ltr((a.value > 0 ? '+' : '') + a.value.toFixed(1)) : ''}</span>`).join('');
  const rowClass = (x) => [x.j.run ? 'done' : '', x.alerts.length || x.tq === 'high' ? 'error' : x.tq === 'low' ? 'warn' : ''].join(' ');
  function liveSummary(r, rows) {
    const done = rows.filter((x) => x.j.run), n = rows.length;
    const depth = E.totalLengthM(done.map((x) => x.j));
    const pct = n ? Math.round((done.length / n) * 100) : 0;
    const bad = rows.filter((x) => x.alerts.length || x.tq === 'low' || x.tq === 'high');
    return `<div class="kpis"><div class="kpi"><small>${t('jointsRun')}</small><strong>${ltr(done.length + ' / ' + (n - done.length))}</strong></div>
      <div class="kpi"><small>${t('curDepth')}</small><strong>${ltr(len(depth))}</strong></div><div class="kpi"><small>${t('targetTq')}</small><strong>${ltr(job.casing.tqOpt ? num(job.casing.tqMin) + ' – ' + num(job.casing.tqMax) : '—')}</strong></div></div>
      <div class="progress" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><div style="width:${pct}%"></div><span>${pct}%</span></div>
      <details ${bad.length ? 'open' : ''}><summary>${t('alerts')} (${bad.length})</summary>${bad.length ? `<ul class="audit">${bad.slice(-8).reverse().map((x) => `<li class="error">#${esc(x.j.no)} · ${statusHtml(x)}</li>`).join('')}</ul>` : `<p class="good">✓ ${t('noAlerts')}</p>`}</details>`;
  }
  function viewLive(r) {
    const rows = liveRows(r);
    const inp = (i, k, v) => `<input id="l${i}-${k}" data-l="${i}" data-k="${k}" type="number" step="any" min="0" inputmode="decimal" value="${v ?? ''}" aria-label="${t(k === 'tq' ? 'actTq' : k === 'so' ? 'actSo' : 'actPu')}">`;
    return `<section class="card sticky"><div id="livesum">${liveSummary(r, rows)}</div><button class="primary" data-act="next">${t('nextJoint')}</button></section>
    <section class="card"><div class="scroll"><table class="live"><thead><tr><th>${t('run')}</th><th>${t('jointNo')}</th><th>${t('type')}</th><th>${t('length')}</th><th>${t('actTq')}</th><th>${t('actSo')}</th><th>${t('actPu')}</th><th>${t('pred')}</th><th>${t('status')}</th></tr></thead>
    <tbody>${rows.map((x, i) => `<tr id="lr${i}" class="${rowClass(x)}"><td class="c"><input class="big" type="checkbox" data-l="${i}" data-k="run" ${x.j.run ? 'checked' : ''} aria-label="${t('run')} #${esc(x.j.no)}"></td>
      <td><b>${esc(x.j.no)}</b></td><td>${t('t_' + x.j.type)}</td><td class="n">${len(x.j.lenM, false)}</td>
      <td>${i ? inp(i, 'tq', x.j.tq) : '—'}</td><td>${inp(i, 'so', x.j.so)}</td><td>${inp(i, 'pu', x.j.pu)}</td>
      <td class="n">${ltr(x.predSo.toFixed(1) + ' / ' + x.predPu.toFixed(1))}</td><td id="ls${i}">${statusHtml(x)}</td></tr>`).join('')}</tbody></table></div></section>`;
  }
  function refreshLive() {
    last = compute();
    const rows = liveRows(last);
    $('#livesum').innerHTML = liveSummary(last, rows);
    rows.forEach((x, i) => { $('#ls' + i).innerHTML = statusHtml(x); $('#lr' + i).className = rowClass(x); });
  }

  function viewReport(r) {
    const c = job.casing, info = (l, v) => `<div><small>${t(l)}</small><b>${esc(v) || '—'}</b></div>`;
    const sign = (role) => `<div class="sign"><h3>${t(role)}</h3><p>${t('name')}: </p><p>${t('signature')}: </p><p>${t('date')}: </p></div>`;
    return `<div class="toolbar noprint"><button class="primary" data-act="print">${t('print')}</button><button data-act="csv">${t('exportCsv')}</button></div>
    <article class="report">
      <h1>${t('reportTitle')}</h1>
      <h2>${t('headerInfo')}</h2><div class="info">${info('jobName', job.name)}${info('client', job.client)}${info('rig', job.rig)}${info('well', job.well)}${info('date', job.date)}${info('casingSpecs', label())}${info('toolType', t(job.tool.type === 'CRT' ? 'crt' : 'tong'))}${info('mw', job.well_.mw + ' ppg')}${info('profile', `${t(job.well_.profile)} · ${job.well_.inc}° · FF ${job.well_.ff}`)}</div>
      <h2>${t('compat')}</h2><div class="checks">${safetyHtml(r)}</div><p class="hint">${t('src_' + (c.source || 'manual'))}</p>
      <h2>${t('summary')}</h2>${envelopeHtml(r)}${chartSvg(r, 'repchart')}<p class="hint">${t('simNote')}</p>
      <h2>${t('spaceOut')}</h2>${spaceHtml(r)}
      <h2>${t('findings')}</h2>${auditHtml(r)}
      <h2>${t('hazards')}</h2><ul>${[1, 2, 3, 4].map((i) => `<li>${t('hz' + i)}</li>`).join('')}</ul>
      <h2>${t('runSeq')}</h2><table class="data"><thead><tr><th>${t('seq')}</th><th>${t('jointNo')}</th><th>${t('type')}</th><th>${t('length')} (${job.unit})</th><th>${t('cum')}</th><th>${t('setTop')}</th><th>${t('centralizer')}</th><th>${t('tqOpt')}</th><th>${t('actualTqCol')}</th><th>${t('actualHlCol')}</th></tr></thead>
        <tbody>${r.seq.map((j) => `<tr><td>${j.seq}</td><td>${esc(j.no)}</td><td>${t('t_' + j.type)}</td><td>${len(j.lenM, false)}</td><td>${len(j.cumM, false)}</td><td>${ltr(len(j.setTopM, false))}</td><td>${j.cent ? t('yes') : ''}</td><td>${j.seq > 1 && c.tqOpt ? num(c.tqOpt) : '—'}</td><td>${j.tq ?? ''}</td><td>${j.so ?? ''}</td></tr>`).join('')}</tbody></table>
      <div class="signs">${sign('supervisor')}${sign('companyMan')}</div>
    </article>`;
  }

  /* ───────── render ───────── */
  let last;
  const VIEWS = { setup: viewSetup, tally: viewTally, sim: viewSim, live: viewLive, report: viewReport };
  function renderShell() {
    document.documentElement.lang = state.lang;
    document.documentElement.dir = state.lang === 'ar' ? 'rtl' : 'ltr';
    $('#header').innerHTML = `<div class="brand"><h1>⛭ ${t('appName')}</h1><span id="savestate"></span>
      <label>${t('jobs')} <select id="jobsel">${state.jobs.map((j) => `<option value="${j.id}" ${j === job ? 'selected' : ''}>${esc(j.name)}</option>`).join('')}</select></label>
      <button data-act="newJob">${t('newJob')}</button><button data-act="dupJob">${t('dupJob')}</button><button data-act="delJob" class="danger">${t('delJob')}</button>
      <button data-act="backup">${t('backup')}</button><button data-act="restore">${t('restore')}</button>
      <button data-act="lang" class="primary">${state.lang === 'ar' ? 'English' : 'العربية'}</button></div>
      <div class="meta">${field('jobName', 'name', 'text')}${field('client', 'client', 'text')}${field('rig', 'rig', 'text')}${field('well', 'well', 'text')}${field('date', 'date', 'date')}</div>`;
    $('#tabs').innerHTML = Object.keys(VIEWS).map((k) => `<button data-act="tab" data-v="${k}" class="${k === tab ? 'on' : ''}">${t('tab' + k[0].toUpperCase() + k.slice(1))}</button>`).join('');
  }
  function render() {
    const focus = document.activeElement?.id;
    const scroll = [...document.querySelectorAll('.scroll')].map((e) => e.scrollTop), y = window.scrollY;
    renderShell();
    last = compute();
    $('#view').innerHTML = VIEWS[tab](last);
    document.querySelectorAll('.scroll').forEach((e, i) => (e.scrollTop = scroll[i] || 0));
    window.scrollTo(0, y);
    if (focus) document.getElementById(focus)?.focus({ preventScroll: true });
    save();
  }

  /* ───────── files ───────── */
  function download(name, text, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name.replace(/[\\/:*?"<>|]+/g, '-');
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  function exportCsv() {
    const rows = liveRows(compute());
    const head = [['Job', job.name], ['Client', job.client], ['Rig', job.rig], ['Well', job.well], ['Date', job.date], ['Casing', label()], []];
    const cols = ['Seq', 'Joint #', `Length (${job.unit})`, 'Type', 'Centralizer', `Cum from shoe (${job.unit})`, `Set top depth (${job.unit})`, 'Run', 'Run at', 'Actual torque (ft-lbs)', 'Torque status', 'Actual slack-off (klbs)', 'Actual pickup (klbs)', 'Predicted slack-off (klbs)', 'Predicted pickup (klbs)', 'Alerts'];
    const r2 = (m) => +toU(m).toFixed(2);
    download(`${job.name || 'tally'}.csv`, IO.toCsv([...head, cols, ...rows.map((x) => [x.j.seq, x.j.no, r2(x.j.lenM), x.j.type, x.j.cent ? 'Yes' : 'No', r2(x.j.cumM), r2(x.j.setTopM), x.j.run ? 'Yes' : 'No', x.j.runAt || '', x.j.tq ?? '', x.tq || '', x.j.so ?? '', x.j.pu ?? '', +x.predSo.toFixed(1), +x.predPu.toFixed(1), x.alerts.map((a) => CRPI18N['al_' + a.code][0]).join(' | ')])]), 'text/csv');
  }
  async function importTally(file) {
    notice = [];
    try {
      const buf = await file.arrayBuffer();
      const head = new Uint8Array(buf.slice(0, 4));
      let rows;
      if (head[0] === 0x50 && head[1] === 0x4b) rows = await IO.parseXlsx(buf);
      else if (head[0] === 0xd0 && head[1] === 0xcf) throw new Error('badXlsx');
      else {
        let text;
        try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { text = new TextDecoder('windows-1256').decode(buf); }
        rows = IO.parseCsv(text);
      }
      const res = IO.rowsToJoints(rows, job.unit);
      if (job.joints.some(hasLog) && !confirm(t('confirmReplace'))) return;
      job.joints = res.joints.map((j, i) => ({ ...j, uid: uid() + i }));
      job.unit = res.unit;
      notice.push(t('imported', job.joints.length, res.unit));
      if (res.assumedUnit) notice.push(t('assumedUnit', res.unit));
      res.warnings.slice(0, 5).forEach((w) => notice.push(t('unknownType', w.row, w.value)));
    } catch (e) {
      notice.push(t(CRPI18N['err_' + e.message] ? 'err_' + e.message : 'err_import'));
    }
    render();
  }
  async function restore(file) {
    try {
      const data = JSON.parse(await file.text());
      const base = newJob(false);
      const jobs = data.jobs.filter((j) => j && Array.isArray(j.joints)).map((j) => ({
        ...base, ...j, id: uid(), casing: { ...base.casing, ...j.casing }, well_: { ...base.well_, ...j.well_ }, tool: { ...base.tool, ...j.tool }, space: { ...base.space, ...j.space },
      }));
      if (!jobs.length) throw new Error();
      state.jobs.push(...jobs); job = jobs[0];
      render();
      alert(t('restored', jobs.length));
    } catch { alert(t('badBackup')); }
  }

  /* ───────── events ───────── */
  const pick = (accept, then) => { const f = $('#file'); f.accept = accept; f.value = ''; f.onchange = () => f.files[0] && then(f.files[0]); f.click(); };
  const blank = () => ({ uid: uid(), no: '', lenM: 0, type: 'Casing', cent: false });
  const ACT = {
    tab: (d) => { tab = d.v; notice = []; window.scrollTo(0, 0); },
    lang: () => { state.lang = state.lang === 'ar' ? 'en' : 'ar'; notice = []; },
    unit: (d) => { job.unit = d.v; },
    newJob: () => { job = newJob(false); state.jobs.push(job); tab = 'setup'; },
    dupJob: () => {
      const c = structuredClone(job); c.id = uid(); c.name += ' (copy)';
      c.joints.forEach((j) => { delete j.run; delete j.runAt; delete j.tq; delete j.so; delete j.pu; });
      state.jobs.push(c); job = c;
    },
    delJob: () => {
      if (!confirm(t('confirmDelJob'))) return;
      state.jobs = state.jobs.filter((j) => j !== job);
      if (!state.jobs.length) state.jobs.push(newJob(false));
      job = state.jobs[0];
    },
    backup: () => download(`casing-planner-backup-${today()}.json`, JSON.stringify({ app: 'casing-running-planner', jobs: state.jobs }), 'application/json'),
    restore: () => pick('.json,application/json', restore),
    resetTq: () => { const c = job.casing; Object.assign(c, E.connectionPreset(c.od, c.id, c.grade, c.conn), { tqVerified: false }); },
    sample: () => {
      if (job.joints.length && !confirm(t('confirmReplace'))) return;
      job.joints = sampleTally(); job.space.wellheadM = 9.4; job.space.stickupM = 1; job.space.hangerM = 0; sampleDepths(job);
    },
    import: () => pick('.csv,.txt,.xlsx', importTally),
    template: () => download('tally-template.csv', IO.toCsv([['Joint #', `Length (${job.unit})`, 'Type', 'Centralizer'], ['1', job.unit === 'm' ? 0.55 : 1.8, 'Float Shoe', 'Yes'], ['2', job.unit === 'm' ? 12.02 : 39.44, 'Casing', 'Yes']]), 'text/csv'),
    add: () => { job.joints.push({ ...blank(), no: String(job.joints.reduce((m, j) => Math.max(m, parseInt(j.no, 10) || 0), 0) + 1) }); setTimeout(() => $(`#j${job.joints.length - 1}-len`)?.focus()); },
    ins: (d) => { job.joints.splice(+d.i, 0, blank()); },
    del: (d) => { const j = job.joints[+d.i]; if (!hasLog(j) || confirm(t('confirmDelRow'))) job.joints.splice(+d.i, 1); },
    clear: () => { if (job.joints.length && confirm(t('confirmReplace'))) job.joints = []; },
    csv: exportCsv,
    print: () => window.print(),
    next: () => {
      const i = job.joints.findIndex((j) => !j.run);
      const row = $('#lr' + i);
      if (row) { row.scrollIntoView({ block: 'center', behavior: 'smooth' }); ($('#l' + i + '-tq') || $('#l' + i + '-so')).focus({ preventScroll: true }); }
    },
  };
  document.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-act]');
    if (!b) return;
    ACT[b.dataset.act](b.dataset);
    if (!['backup', 'restore', 'import', 'template', 'csv', 'print', 'next'].includes(b.dataset.act)) render();
  });

  /* A field's change event fires while the next tap is still pressed. Re-rendering then
     would swap out the tapped button and lose the tap, so wait for the release. */
  let pointerDown = false, pending = false;
  const scheduleRender = () => {
    if (pointerDown) pending = true;
    else setTimeout(render); // lets Tab move focus first
  };
  const release = () => { pointerDown = false; if (pending) { pending = false; setTimeout(render); } };
  document.addEventListener('pointerdown', () => (pointerDown = true), true);
  document.addEventListener('pointerup', release, true);
  document.addEventListener('pointercancel', release, true);

  document.addEventListener('change', (ev) => {
    const el = ev.target, d = el.dataset;
    if (el.id === 'file') return;
    if (el.id === 'jobsel') { job = state.jobs.find((j) => j.id === el.value); }
    else if (el.id === 'preset-wt') {
      const c = job.casing, hit = E.SIZES[c.od].find((x) => x[0] === +el.value);
      if (!hit) return;
      [c.ppf, c.id] = hit; ACT.resetTq();
    } else if (d.l !== undefined) {
      const j = job.joints[+d.l];
      if (d.k === 'run') { j.run = el.checked; j.runAt = el.checked ? new Date().toISOString() : undefined; }
      else j[d.k] = el.value === '' || !(+el.value >= 0) ? undefined : +el.value;
      save();
      return refreshLive(); // no re-render, so typing is never interrupted
    } else if (d.j !== undefined) {
      const j = job.joints[+d.j];
      if (d.k === 'cent') j.cent = el.checked;
      else if (d.k === 'len') j.lenM = +el.value > 0 ? fromU(+el.value) : 0;
      else j[d.k] = el.value.trim();
    } else if (d.bind) {
      let v = el.type === 'checkbox' ? el.checked : el.value;
      if (d.kind === 'num' || d.kind === 'len') v = Math.max(0, +v || 0);
      if (d.kind === 'len') v = fromU(v);
      if (d.bind === 'casing.od') v = +v;
      set(d.bind, v);
      const c = job.casing;
      if (d.bind === 'casing.od') { [c.ppf, c.id] = E.SIZES[c.od][0]; ACT.resetTq(); }
      if (d.bind === 'casing.grade' || d.bind === 'casing.conn') ACT.resetTq();
      if (/^casing\.(tqMin|tqOpt|tqMax)$/.test(d.bind)) { c.source = 'manual'; c.tqVerified = false; }
      if (d.bind === 'casing.ppf' || d.bind === 'casing.id') c.tqVerified = false;
      if (d.bind === 'well_.profile') job.well_.inc = { vertical: 0, deviated: 35, horizontal: 90 }[v];
    } else return;
    scheduleRender();
  });
  document.addEventListener('pointermove', hoverChart);
  window.addEventListener('beforeprint', () => { if (tab !== 'report') { tab = 'report'; render(); } });

  render();
})();
