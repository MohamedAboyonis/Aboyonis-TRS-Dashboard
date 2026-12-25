// Pure logic (no DOM): search over references, engineering maths, curve analysis, CSV, markdown.
const MokaCore = (() => {
  const STOP = new Set(('the a an of to in on for and or is are what how why when which with by at be can do does i my me please explain tell about ' +
    'ما هي هو في من على الى عن مع او ثم كيف ليه لماذا ايه ازاي عايز اريد ممكن هل هذا هذه ذلك التي الذي كل لو انا اشرح قولي يعني بين عند بعد قبل').split(' '));

  const normalize = (s) => String(s || '').toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660));

  const tokens = (s) => (normalize(s).match(/[a-z0-9]+|[\u0621-\u064A]+/g) || [])
    .map((t) => (/^[\u0621-\u064A]/.test(t) ? t.replace(/^(وال|بال|كال|فال|لل|ال)(?=..)/, '') : t.length > 3 ? t.replace(/(?<!s)s$/, '') : t))
    .filter((t) => t.length > 1 && !STOP.has(t));

  // BM25. `title` terms count three times. Each doc: {title, text, ...anything}.
  function buildIndex(docs) {
    const rows = docs.map((d) => {
      const tf = new Map(); const all = [...tokens(d.title), ...tokens(d.title), ...tokens(d.title), ...tokens(d.text)];
      all.forEach((t) => tf.set(t, (tf.get(t) || 0) + 1));
      return { d, tf, len: all.length };
    });
    const df = new Map(); rows.forEach((r) => r.tf.forEach((_, t) => df.set(t, (df.get(t) || 0) + 1)));
    return { rows, df, avg: rows.reduce((a, r) => a + r.len, 0) / (rows.length || 1) };
  }

  // A hit must cover enough of the question's weight, otherwise it is "not found" rather than a loose match.
  function search(index, query, { limit = 4, minCoverage = 0.34 } = {}) {
    const q = [...new Set(tokens(query))]; if (!q.length) return [];
    const N = index.rows.length;
    const idf = (t) => { const n = index.df.get(t) || 0; return Math.log(1 + (N - n + 0.5) / (n + 0.5)); };
    const total = q.reduce((a, t) => a + idf(t), 0);
    return index.rows.map((r) => {
      let score = 0, cov = 0;
      for (const t of q) {
        const f = r.tf.get(t); if (!f) continue;
        score += idf(t) * (f * 2.2) / (f + 1.2 * (0.25 + 0.75 * r.len / index.avg));
        cov += idf(t);
      }
      return { doc: r.d, score, coverage: total ? cov / total : 0 };
    }).filter((h) => h.score > 0 && h.coverage >= minCoverage).sort((a, b) => b.score - a.score).slice(0, limit);
  }

  function chunk(text, size = 1100, overlap = 150) {
    const clean = String(text).replace(/[ \t]+/g, ' ').trim(); const out = [];
    for (let i = 0; i < clean.length;) {
      let end = Math.min(i + size, clean.length);
      if (end < clean.length) { const cut = clean.lastIndexOf(' ', end); if (cut > i + size / 2) end = cut; }
      out.push(clean.slice(i, end).trim()); if (end >= clean.length) break; i = end - overlap;
    }
    return out.filter(Boolean);
  }

  const need = (o, keys) => { for (const k of keys) if (!Number.isFinite(o[k]) || o[k] <= 0) throw new Error(k); };

  function killSheet(p) {
    need(p, ['tvd', 'mw', 'scr', 'pump', 'dpLen', 'dpCap']);
    if (!(p.sidpp >= 0) || !(p.sicp >= 0)) throw new Error('sidpp');
    const kmw = Math.ceil((p.mw + p.sidpp / (0.052 * p.tvd)) * 10 - 1e-9) / 10;
    const icp = p.scr + p.sidpp, fcp = p.scr * kmw / p.mw;
    const volume = p.dpLen * p.dpCap + (p.dcLen || 0) * (p.dcCap || 0);
    const strokes = Math.round(volume / p.pump);
    const schedule = Array.from({ length: 11 }, (_, i) => ({ strokes: Math.round(strokes * i / 10), psi: Math.round(icp - (icp - fcp) * i / 10) }));
    return { kmw, icp, fcp, volume, strokes, schedule, formationPressure: p.sidpp + 0.052 * p.mw * p.tvd };
  }

  const buoyancy = (mw) => 1 - mw / 65.5;
  function casing(p) {
    need(p, ['od', 'ppf', 'wall', 'yieldKsi', 'length', 'mw']);
    if (p.wall * 2 >= p.od) throw new Error('wall');
    const id = p.od - 2 * p.wall, area = Math.PI / 4 * (p.od ** 2 - id ** 2), yp = p.yieldKsi * 1000;
    const air = p.ppf * p.length, bf = buoyancy(p.mw), buoyed = air * bf, bodyYield = area * yp;
    return { id, area, air, bf, buoyed, bodyYield, burst: 0.875 * 2 * yp * p.wall / p.od, sfTension: bodyYield / buoyed,
      stretchFt: buoyed / 2 * p.length / (area * 30e6) };
  }

  function cement(p) {
    need(p, ['hole', 'od', 'id', 'length', 'yield']);
    if (p.hole <= p.od || p.od <= p.id) throw new Error('hole');
    const annular = (p.hole ** 2 - p.od ** 2) / 1029.4 * p.length * (1 + (p.excess || 0) / 100);
    const shoe = p.id ** 2 / 1029.4 * (p.shoeTrack || 0);
    const slurry = annular + shoe;
    return { annular, shoe, slurry, sacks: Math.ceil(slurry * 5.615 / p.yield), displacement: p.id ** 2 / 1029.4 * Math.max(0, (p.casingDepth || p.length) - (p.shoeTrack || 0)) };
  }

  function hydraulics(p) {
    need(p, ['q', 'hole', 'pipe', 'mw', 'tvd']);
    if (p.hole <= p.pipe) throw new Error('hole');
    const nozzles = String(p.nozzles).split(/[^0-9.]+/).filter(Boolean).map(Number);
    const tfa = nozzles.reduce((a, n) => a + Math.PI / 4 * (n / 32) ** 2, 0); if (!tfa) throw new Error('nozzles');
    const dpBit = p.mw * p.q ** 2 / (10858 * tfa ** 2);
    return { av: 24.51 * p.q / (p.hole ** 2 - p.pipe ** 2), tfa, dpBit, hhp: dpBit * p.q / 1714, ecd: p.mw + (p.apl || 0) / (0.052 * p.tvd) };
  }

  // Composite Vogel IPR (straight line above bubble point).
  function ipr(p) {
    need(p, ['pr', 'pwf', 'q']); const pb = p.pb > 0 ? Math.min(p.pb, p.pr) : p.pr;
    if (p.pwf >= p.pr) throw new Error('pwf');
    const vogel = (pwf) => 1 - 0.2 * pwf / pb - 0.8 * (pwf / pb) ** 2;
    const J = p.pwf >= pb ? p.q / (p.pr - p.pwf) : p.q / (p.pr - pb + pb / 1.8 * vogel(p.pwf));
    const rate = (pwf) => (pwf >= pb ? J * (p.pr - pwf) : J * (p.pr - pb) + J * pb / 1.8 * vogel(pwf));
    const points = Array.from({ length: 21 }, (_, i) => { const pwf = p.pr * i / 20; return { pwf, q: rate(pwf) }; });
    return { J, aof: rate(0), points, rate };
  }

  function decline(p) {
    need(p, ['qi', 'di', 'months']); const b = p.b >= 0 ? p.b : 0, D = p.di / 100;
    const rate = (t) => (b === 0 ? p.qi * Math.exp(-D * t) : p.qi / Math.pow(1 + b * D * t, 1 / b));
    const points = []; let cum = 0;
    for (let t = 0; t <= Math.min(600, Math.round(p.months)); t++) { if (t) cum += (rate(t - 1) + rate(t)) / 2 * 30.4375; points.push({ t, q: rate(t), cum }); }
    return { points, eur: cum, last: points[points.length - 1].q };
  }

  // Seeded demo curve for training; turns vs torque for a shouldered connection.
  function makeCurve(scenario, { min, opt, max }, seed = 7) {
    let s = seed; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647 - 0.5);
    const shoulderAt = scenario === 'noshoulder' ? 99 : 3.2, pts = [];
    const shoulderT = opt * (scenario === 'highshoulder' ? 0.8 : 0.45);
    for (let i = 0; i <= 80; i++) {
      const x = i * 0.05; const rise = opt * 0.55 / 0.4; // torque per turn once the shoulder is engaged
      let y = x <= shoulderAt ? shoulderT * Math.pow(x / 3.2, scenario === 'highshoulder' ? 1.2 : 2) : shoulderT + (x - shoulderAt) * rise;
      if (scenario === 'crossthread') y += x > 0.4 ? Math.min(x - 0.4, 0.8) * opt * 0.75 : 0;
      if (scenario === 'galling' && x > 1.2 && x < 3) y += (i % 4 < 2 ? 0.14 : -0.03) * opt;
      y = Math.max(0, y + rnd() * opt * 0.008);
      pts.push({ turns: +x.toFixed(2), torque: Math.round(y) });
      if (y >= opt) break;
    }
    return pts;
  }

  // Screening checks only; acceptance is by the connection owner's procedure.
  function analyzeCurve(pts, { min, opt, max, shoulderMin = 5, shoulderMax = 70 }) {
    if (!pts || pts.length < 8) throw new Error('points');
    if (!(min > 0 && min <= opt && opt <= max)) throw new Error('window');
    const final = pts[pts.length - 1].torque, peak = Math.max(...pts.map((p) => p.torque));
    const span = pts[pts.length - 1].turns - pts[0].turns;
    const slope = (a, b) => (pts[b].torque - pts[a].torque) / Math.max(1e-6, pts[b].turns - pts[a].turns);
    // shoulder = the point where the slope after it most exceeds the slope before it
    let best = null;
    for (let i = 3; i < pts.length - 2; i++) {
      const before = Math.max(0, slope(i - 3, i)), after = slope(i, Math.min(pts.length - 1, i + 3)), jump = after - before;
      if (after > 3 * Math.max(before, opt * 0.05) && pts[i].torque > opt * 0.1 && (!best || jump > best.jump)) best = { i, jump };
    }
    const shoulder = best ? pts[best.i] : null;
    let drops = 0, high = pts[0].torque;
    for (const p of pts) { if (high - p.torque > opt * 0.06) { drops++; high = p.torque; } else high = Math.max(high, p.torque); }
    const startTurn = pts[0].turns;
    const early = pts.some((p) => p.turns - startTurn <= span * 0.45 && p.torque > opt * 0.35);
    const findings = [];
    if (final < min) findings.push('under'); if (peak > max) findings.push('over');
    if (early) findings.push('early'); if (drops >= 2) findings.push('oscillation');
    if (!shoulder) findings.push('noshoulder');
    else { const r = shoulder.torque / final * 100; if (r < shoulderMin || r > shoulderMax) findings.push('shoulder'); }
    return { final, peak, shoulder, ratio: shoulder ? shoulder.torque / final * 100 : null, findings, pass: !findings.length };
  }

  function parseCSV(text) {
    const rows = []; let row = [], cell = '', q = false; const t = String(text).replace(/^\uFEFF/, '');
    const first = t.split('\n')[0]; const sep = first.includes('\t') ? '\t' : first.split(';').length > first.split(',').length ? ';' : ',';
    for (let i = 0; i < t.length; i++) {
      const c = t[i];
      if (q) { if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
      else if (c === '"' && !cell) q = true;
      else if (c === sep) { row.push(cell); cell = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
      else cell += c;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    return rows.filter((r) => r.some((c) => c.trim()));
  }
  // Cells that a spreadsheet would treat as a formula are prefixed with an apostrophe.
  const toCSV = (rows) => '\uFEFF' + rows.map((r) => r.map((v) => {
    let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = "'" + s;
    return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }).join(',')).join('\r\n');

  function kpis(records) {
    const sum = (k) => records.reduce((a, r) => a + (Number(r[k]) || 0), 0);
    const joints = sum('joints'), hours = sum('hours'), npt = sum('npt'), rejected = sum('rejected');
    return { jobs: records.length, joints, hours, npt, rejected, revenue: sum('revenue'), hse: sum('hse'),
      nptPct: hours ? npt / hours * 100 : 0, jph: hours - npt > 0 ? joints / (hours - npt) : 0, rejectPct: joints ? rejected / joints * 100 : 0 };
  }

  const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));

  // Small, safe markdown: everything is escaped first, only our own tags are produced, no links or images.
  function markdown(src) {
    const inline = (s) => s.replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
    const lines = escapeHtml(src).split('\n'); let out = '', list = '';
    const closeList = () => { if (list) { out += `</${list}>`; list = ''; } };
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i]; let m;
      if (/^```/.test(l)) { closeList(); const code = []; while (++i < lines.length && !/^```/.test(lines[i])) code.push(lines[i]); out += `<div class="code"><button type="button" data-act="copycode">⧉</button><pre dir="ltr"><code>${code.join('\n')}</code></pre></div>`; continue; }
      if (/^\|.*\|\s*$/.test(l) && /^\|[\s:|-]+\|\s*$/.test(lines[i + 1] || '')) {
        closeList(); const cells = (r) => r.trim().slice(1, -1).split('|').map((c) => inline(c.trim()));
        out += `<div class="scroll"><table><thead><tr>${cells(l).map((c) => `<th>${c}</th>`).join('')}</tr></thead><tbody>`; i++;
        while (/^\|.*\|\s*$/.test(lines[i + 1] || '')) out += `<tr>${cells(lines[++i]).map((c) => `<td>${c}</td>`).join('')}</tr>`;
        out += '</tbody></table></div>'; continue;
      }
      if ((m = l.match(/^(#{1,4})\s+(.*)/))) { closeList(); out += `<h4>${inline(m[2])}</h4>`; continue; }
      if ((m = l.match(/^\s*([-*]|\d+\.)\s+(.*)/))) { const tag = /\d/.test(m[1]) ? 'ol' : 'ul'; if (list !== tag) { closeList(); out += `<${tag}>`; list = tag; } out += `<li>${inline(m[2])}</li>`; continue; }
      closeList(); if (l.trim()) out += `<p dir="auto">${inline(l)}</p>`;
    }
    closeList(); return out;
  }

  return { normalize, tokens, buildIndex, search, chunk, killSheet, casing, cement, hydraulics, ipr, decline, buoyancy, makeCurve, analyzeCurve, parseCSV, toCSV, kpis, markdown, escapeHtml };
})();
