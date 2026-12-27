// Developer-only bundler: inlines ops/src/{styles.css,core.js,ui.js} into ops/src/shell.html → ops/ops.html.
// The technician app (field.js) and its single translations file (field-i18n.json) are inlined into ui.js.
// The shipped artifact is the single self-contained ops/ops.html (no build needed to deploy or run it).
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const dir = path.dirname(fileURLToPath(import.meta.url));
// qrcode-generator (MIT): keep the library body, drop its UMD wrapper.
const qrLib = () => {
  const src = readFileSync(path.join(dir, '..', 'node_modules', 'qrcode-generator', 'qrcode.js'), 'utf8');
  const i = src.indexOf('(function (factory)');
  if (i < 0) throw new Error('qrcode-generator: unexpected file layout');
  return `(() => {\n${src.slice(0, i)}\nreturn qrcode;\n})()`;
};
const read = (f) => readFileSync(path.join(dir, 'src', f), 'utf8');
// Industry packs (ops/src/industries/*.json): one JSON file per field of work, inlined into the core as an array.
const industries = () => JSON.stringify(readdirSync(path.join(dir, 'src', 'industries')).filter((f) => f.endsWith('.json'))
  .map((f) => { const p = JSON.parse(read(`industries/${f}`)); if (`${p.id}.json` !== f) throw new Error(`industries/${f}: id must be "${f.slice(0, -5)}"`); return p; })
  .sort((a, b) => (a.order ?? 50) - (b.order ?? 50) || a.id.localeCompare(b.id))).replace(/<\//g, "<\\/");
// An inlined source must never contain a closing script tag: the browser would end the <script> there.
for (const f of ['core.js', 'ui.js', 'field.js']) if (/<\/script/i.test(read(f))) throw new Error(`${f} contains "</script" — it would break the inlined page`);
const html = read('shell.html')
  .replace('/*@STYLES*/', () => read('styles.css'))
  .replace('/*@CORE*/', () => read('core.js').replace('/*@INDUSTRIES*/', () => industries()))
  .replace('/*@UI*/', () => read('ui.js').replace('/*@FIELD*/', () => read('field.js').replace('/*@FIELD_I18N*/', () => JSON.stringify(JSON.parse(read('field-i18n.json'))))))
  .replace('/*@QRCODE*/', () => qrLib());
for (const s of ['/*@QRCODE*/', '/*@STYLES*/', '/*@CORE*/', '/*@UI*/', '/*@FIELD*/', '/*@FIELD_I18N*/', '/*@INDUSTRIES*/']) if (html.includes(s)) throw new Error(`placeholder ${s} not replaced`);
writeFileSync(path.join(dir, 'ops.html'), html);
console.log(`ops/ops.html written (${(Buffer.byteLength(html) / 1024).toFixed(1)} KB)`);
