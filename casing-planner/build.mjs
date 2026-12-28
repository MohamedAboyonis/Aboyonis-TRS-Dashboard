// Inlines src/* into one offline file: casing-planner.html
import { readFileSync, writeFileSync } from 'node:fs';

const read = (f) => readFileSync(new URL('./src/' + f, import.meta.url), 'utf8');
const script = ['engine.js', 'io.js', 'i18n.js', 'app.js'].map(read).join('\n');
if (/<\/script/i.test(script)) throw new Error('script source must not contain a closing script tag');
const html = read('shell.html').replace('/*STYLE*/', () => read('style.css')).replace('/*SCRIPT*/', () => script);
writeFileSync(new URL('./casing-planner.html', import.meta.url), html);
console.log(`casing-planner.html ${(html.length / 1024).toFixed(0)} KB`);
