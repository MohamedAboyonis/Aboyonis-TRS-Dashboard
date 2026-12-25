/* Tally import (CSV / XLSX, no libraries) and CSV export. */
(() => {
  const TYPES = ['Casing', 'Pup Joint', 'Float Shoe', 'Float Collar', 'Stage Collar', 'Landing Joint'];

  function parseCsv(text) {
    text = text.replace(/^\uFEFF/, '');
    const head = text.split(/\r?\n/).find((l) => l.trim()) || '';
    const delim = [',', ';', '\t'].map((d) => [d, head.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
    const rows = [];
    let row = [], cell = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) {
        if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
        else if (ch === '"') q = false;
        else cell += ch;
      } else if (ch === '"' && cell === '') q = true;
      else if (ch === delim) { row.push(cell); cell = ''; }
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        row.push(cell); rows.push(row); row = []; cell = '';
      } else cell += ch;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    return rows;
  }

  function normaliseType(s) {
    const v = String(s || '').toLowerCase().replace(/[^a-z]/g, '');
    if (!v || v.startsWith('casing') || v === 'joint' || v === 'jt' || v === 'csg') return 'Casing';
    if (v.startsWith('pup')) return 'Pup Joint';
    if (v.includes('shoe')) return 'Float Shoe';
    if (v.includes('stage') || v.includes('dv')) return 'Stage Collar';
    if (v.includes('collar')) return 'Float Collar';
    if (v.startsWith('landing') || v === 'lj') return 'Landing Joint';
    return null;
  }

  /* rows → { joints, unit, assumedUnit, warnings[] }. Throws Error(code). */
  function rowsToJoints(rows, fallbackUnit) {
    const clean = (r) => r.map((c) => String(c ?? '').trim());
    rows = rows.map(clean).filter((r) => r.some((c) => c !== ''));
    const h = rows.findIndex((r) => r.some((c) => /length|^len\b|طول/i.test(c)));
    if (h < 0) throw new Error('noLengthColumn');
    const head = rows[h].map((c) => c.toLowerCase());
    const col = (re) => head.findIndex((c) => re.test(c));
    const cNo = col(/joint\s*(#|no|num)|^(#|no\.?|jt\.?|joint)$|رقم/), cLen = col(/length|^len\b|طول/), cType = col(/type|نوع/), cCent = col(/central|^cent/);
    const hm = head[cLen];
    let unit = /\bft\b|feet|foot|\(ft/.test(hm) ? 'ft' : /\bm\b|\(m|met(er|re)/.test(hm) ? 'm' : null;
    const assumedUnit = !unit;
    unit ||= fallbackUnit;
    const joints = [], warnings = [];
    rows.slice(h + 1).forEach((r, i) => {
      const raw = r[cLen] || '';
      // a lone comma is a decimal separator (European CSV)
      const len = Number(raw.includes('.') ? raw.replace(/,/g, '') : raw.replace(',', '.'));
      if (raw === '' && !(cType >= 0 && r[cType])) return;
      let type = normaliseType(cType >= 0 ? r[cType] : '');
      if (!type) { warnings.push({ row: h + i + 2, value: r[cType] }); type = 'Casing'; }
      joints.push({
        no: cNo >= 0 ? r[cNo] : String(joints.length + 1),
        lenM: Number.isFinite(len) && len > 0 ? (unit === 'ft' ? len * 0.3048 : len) : 0,
        type,
        cent: cCent >= 0 && /^(y|yes|true|1|x|✓|نعم)/i.test(r[cCent] || ''),
      });
    });
    if (!joints.length) throw new Error('noRows');
    return { joints, unit, assumedUnit, warnings };
  }

  const decodeXml = (s) => s.replace(/&(#x?[0-9a-f]+|amp|lt|gt|quot|apos);/gi, (m, e) => {
    if (e[0] === '#') return String.fromCodePoint(parseInt(e.slice(e[1].toLowerCase() === 'x' ? 2 : 1), e[1].toLowerCase() === 'x' ? 16 : 10));
    return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[e.toLowerCase()];
  });

  async function unzip(buf) {
    const dv = new DataView(buf), bytes = new Uint8Array(buf);
    let e = buf.byteLength - 22;
    while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new Error('badXlsx');
    const files = {};
    let p = dv.getUint32(e + 16, true);
    for (let n = dv.getUint16(e + 10, true); n > 0; n--) {
      const method = dv.getUint16(p + 10, true), size = dv.getUint32(p + 20, true);
      const nameLen = dv.getUint16(p + 28, true), skip = dv.getUint16(p + 30, true) + dv.getUint16(p + 32, true);
      const local = dv.getUint32(p + 42, true);
      const name = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nameLen));
      const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
      files[name] = async () => {
        const data = bytes.subarray(start, start + size);
        if (method === 0) return new TextDecoder().decode(data);
        return new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
      };
      p += 46 + nameLen + skip;
    }
    return files;
  }

  const text = (xml) => [...xml.replace(/<rPh[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => decodeXml(m[1])).join('');

  /* First worksheet of an .xlsx → array of rows */
  async function parseXlsx(buf) {
    const files = await unzip(buf);
    const read = async (n) => (files[n] ? files[n]() : '');
    const shared = [...(await read('xl/sharedStrings.xml')).matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => text(m[1]));
    const wb = await read('xl/workbook.xml'), rels = await read('xl/_rels/workbook.xml.rels');
    const rid = wb.match(/<sheet\s[^>]*r:id="([^"]+)"/)?.[1];
    const rel = [...rels.matchAll(/<Relationship\s[^>]*>/g)].map((m) => m[0]).find((r) => r.includes(`Id="${rid}"`));
    let target = rel?.match(/Target="([^"]+)"/)?.[1] || 'worksheets/sheet1.xml';
    target = target.startsWith('/') ? target.slice(1) : 'xl/' + target;
    const sheet = await read(target);
    if (!sheet) throw new Error('badXlsx');
    return [...sheet.matchAll(/<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)].map((rm) => {
      const row = [];
      for (const cm of (rm[1] || '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const ref = cm[1].match(/r="([A-Z]+)\d+"/)?.[1];
        const c = ref ? [...ref].reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1 : row.length;
        const type = cm[1].match(/t="(\w+)"/)?.[1], inner = cm[2] || '';
        const v = inner.match(/<v>([\s\S]*?)<\/v>/)?.[1] ?? '';
        row[c] = type === 's' ? shared[+v] ?? '' : type === 'inlineStr' ? text(inner) : decodeXml(v);
      }
      return Array.from(row, (x) => x ?? '');
    });
  }

  /* Text cells that a spreadsheet would run as a formula are prefixed with ' */
  const csvCell = (v) => {
    let s = v == null ? '' : String(v);
    if (typeof v !== 'number' && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const toCsv = (rows) => '\uFEFF' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n');

  globalThis.CRPIO = { TYPES, parseCsv, rowsToJoints, parseXlsx, toCsv, normaliseType };
})();
