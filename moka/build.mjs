// Bundles moka/src into the single self-contained moka/moka.html (pdf.js included, no CDN).
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const dir = path.dirname(fileURLToPath(import.meta.url));
const read = (f) => readFileSync(path.join(dir, 'src', f), 'utf8');
const b64 = (f) => readFileSync(path.join(dir, '..', 'node_modules', 'pdfjs-dist', 'build', f)).toString('base64');
let html = read('shell.html');
for (const [slot, value] of Object.entries({ STYLES: read('styles.css'), KB: read('kb.js'), CORE: read('core.js'), UI: read('ui.js'), PDFJS: b64('pdf.min.mjs'), PDFWORKER: b64('pdf.worker.min.mjs') })) {
  if (!html.includes(`/*@${slot}*/`)) throw new Error(`missing placeholder ${slot}`);
  html = html.replace(`/*@${slot}*/`, () => value);
}
writeFileSync(path.join(dir, 'moka.html'), html);
console.log(`moka/moka.html written (${(Buffer.byteLength(html) / 1024).toFixed(0)} KB)`);
