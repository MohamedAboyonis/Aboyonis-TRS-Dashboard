// Screenshots for the MoTTIS site from the built app with fictional demo data only (no real names or logos).
// Run: node ops/build.mjs && node site/shots.mjs
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const dir = path.dirname(fileURLToPath(import.meta.url));
const { chromium } = createRequire(path.join(dir, '..', 'package.json'))('playwright');
const app = `file://${path.join(dir, '..', 'ops', 'ops.html')}`;
const b = await chromium.launch();
for (const [id, name] of [['oil-gas', 'oil-gas'], ['construction', 'construction'], ['facility', 'facility']]) {
  for (const lang of ['ar', 'en']) {
    const ctx = await b.newContext({ viewport: { width: 1280, height: 800 } });
    const p = await ctx.newPage();
    p.on('dialog', (d) => d.accept());
    await p.goto(app);
    const login = async () => { await p.click('[data-testid=role-mgmt]'); await p.fill('#login-id', 'Admin'); await p.fill('#login-pass', '1234'); await p.click('[data-action=login-mgmt]'); await p.waitForSelector('.app[data-view=mgmt]'); };
    await login();
    if (id !== 'oil-gas') { await p.evaluate(() => { location.hash = '#/m/settings'; }); await p.waitForTimeout(200); await p.selectOption('#ind-field', id); await p.click('[data-testid=ind-demo]'); await login(); }
    await p.evaluate((l) => window.__ops.store.dispatch({ type: 'prefs/set', payload: { lang: l } }), lang);
    await p.evaluate(() => { location.hash = '#/m/dashboard'; }); await p.waitForTimeout(400);
    await p.evaluate(() => document.querySelector('[data-testid=local-only]')?.remove()); // the "not connected to the cloud" notice is not part of the product shot
    await p.screenshot({ path: path.join(dir, 'assets', 'shots', `${name}-${lang}.jpg`), type: 'jpeg', quality: 78 });
    await ctx.close();
  }
}
await b.close();
console.log('site shots written');
