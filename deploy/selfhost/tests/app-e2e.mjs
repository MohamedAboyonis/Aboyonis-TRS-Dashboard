// Acceptance test of a self-hosted server with the real app in a browser (run from a PC with Node + Playwright,
// e.g. the repository's dev setup). It uses the first administrator from init.sh, so run it on a fresh install
// (or on the restore-test server), never on the production company: it adds one employee and one job.
//   SITE=https://ops.example.local ADMIN_NO=ADM001 ADMIN_PW='<one-time password>' NEW_PW='<new admin password>' \
//   [IGNORE_TLS=1] [MAP_HOST=127.0.0.1] node deploy/selfhost/tests/app-e2e.mjs
// Steps: administrator signs in with the one-time password → must choose a new one → adds a technician and a job →
// the technician signs in on a phone with his employee number only → sends a safety report → the administrator's
// bell shows it live (no reload). Prints PASS / FAIL per step.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = createRequire(`${process.cwd()}/package.json`)('playwright')); }

const SITE = process.env.SITE, host = new URL(SITE).host;
const args = ['--no-proxy-server', ...(process.env.MAP_HOST ? [`--host-resolver-rules=MAP ${host} ${process.env.MAP_HOST}`] : [])];
const browser = await chromium.launch({ args });
const ctxOpt = { ignoreHTTPSErrors: process.env.IGNORE_TLS === '1' };
let bad = 0;
const step = async (name, fn) => { const t0 = Date.now(); try { const n = await fn(); console.log(`PASS  ${name}${n ? ` — ${n}` : ''} (${Date.now() - t0} ms)`); } catch (e) { bad++; console.log(`FAIL  ${name} — ${String(e.message || e).split('\n')[0]}`); throw e; } };
const pickLang = async (p) => { await p.waitForSelector('[data-testid=f-lang], [data-testid=f-login], [data-testid=cloud-login]'); if (await p.$('[data-testid=f-lang]')) await p.click('[data-action=f-pick-lang][data-lang=en]'); if (await p.$('[data-testid=f-install]')) await p.click('[data-testid=f-install-ok]'); };
const errs = [];
try {
  const office = await (await browser.newContext({ ...ctxOpt, viewport: { width: 1366, height: 900 } })).newPage();
  office.on('pageerror', (e) => errs.push(`office: ${e.message}`));
  await step('app opens on this server (preset built into ops.html)', async () => {
    await office.goto(`${SITE}/`);
    await pickLang(office);
    const c = await office.evaluate(() => window.__ops.store.get().prefs.cloud);
    if (!c || c.url !== SITE) throw new Error(`cloud preset missing: ${JSON.stringify(c)}`);
    return `${c.url}, company ${c.pinCo || '—'}`;
  });
  await step('administrator: one-time password → forced new password', async () => {
    await office.click('[data-testid=f-office]');
    await office.waitForSelector('[data-testid=cloud-login]');
    await office.fill('#cloud-email', process.env.ADMIN_NO);
    await office.fill('#cloud-password', process.env.ADMIN_PW);
    await office.click('[data-action=cloud-login]');
    await office.waitForSelector('[data-testid=cloud-newpw]:not([hidden])', { timeout: 15000 });
    await office.fill('#np-1', process.env.NEW_PW); await office.fill('#np-2', process.env.NEW_PW);
    await office.click('[data-action=cloud-np-save]');
    await office.waitForSelector('.app[data-view=mgmt]', { timeout: 20000 });
    await office.waitForFunction(() => window.__ops.live?.status === 'live', null, { timeout: 15000 });
    return 'signed in, live connection open';
  });
  const tag = Date.now().toString(36).slice(-4).toUpperCase();
  const techNo = `T${tag}`;
  await step('administrator: adds a technician and a job', async () => {
    const r = await office.evaluate(async ({ techNo }) => {
      const s = window.__ops.store, today = OpsCore.D.today(), A = { role: 'mgmt', level: 'admin' };
      const empId = `emp_${techNo}`;
      const a = s.dispatch({ type: 'emp/save', payload: { id: empId, empNo: techNo, name: { en: `Field Tech ${techNo}`, ar: `فني ${techNo}` }, role: 'Operator', team: 'operations', active: true } }, A);
      const site = s.get().companies[s.get().activeId].sites?.[0]?.id || 'st_x';
      const b = s.dispatch({ type: 'job/save', payload: { id: `job_${techNo}`, wbs: `WBS-${techNo}`, site, status: 'Active', start: today, crew: [{ emp: empId, role: 'Operator' }] } }, A);
      const f = await window.__ops.sync.flush({ force: true, online: true });
      return { a: a.ok, b: b.ok, f };
    }, { techNo });
    if (!r.a || !r.b || !r.f.ok || r.f.rejected.length) throw new Error(JSON.stringify(r));
    return `${techNo} saved on the server`;
  });
  const phone = await (await browser.newContext({ ...ctxOpt, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage();
  phone.on('pageerror', (e) => errs.push(`phone: ${e.message}`));
  await step('technician: signs in with his employee number only', async () => {
    await phone.goto(`${SITE}/`);
    await pickLang(phone);
    await phone.fill('#f-empno', techNo);
    await phone.click('[data-testid=f-login-go]');
    await phone.waitForSelector('.app[data-view=tech]', { timeout: 20000 });
    return 'technician app open';
  });
  await step('technician safety report reaches the administrator live', async () => {
    const bell = () => office.evaluate(() => Number(document.querySelector('[data-testid=alert-bell] .bell-n')?.textContent || 0));
    const n0 = await bell(), t0 = Date.now();
    const r = await phone.evaluate(async (techNo) => {
      const s = window.__ops.store, empId = `emp_${techNo}`;
      const d = s.dispatch({ type: 'jobu/save', payload: { id: OpsCore.uid('ju'), jobId: `job_${techNo}`, wbs: `WBS-${techNo}`, emp: empId, date: OpsCore.D.today(), at: new Date().toISOString(), kind: 'hse', type: 'nearMiss', note: 'self-host acceptance test' } }, { role: 'tech', empId, name: techNo });
      const f = await window.__ops.sync.flush({ force: true, online: true });
      return { ok: d.ok, err: d.error, f };
    }, techNo);
    if (!r.ok || !r.f.ok || r.f.rejected.length) throw new Error(JSON.stringify(r));
    await office.waitForFunction((n) => Number(document.querySelector('[data-testid=alert-bell] .bell-n')?.textContent || 0) > n, n0, { timeout: 10000 });
    const reloads = await office.evaluate(() => performance.getEntriesByType('navigation').length);
    if (reloads !== 1) throw new Error('the page reloaded');
    return `bell updated ${Date.now() - t0} ms after the phone sent it, no reload`;
  });
  if (errs.length) { bad++; console.log(`FAIL  page errors — ${errs.join(' | ')}`); }
} catch { /* reported by step() */ } finally { await browser.close(); }
console.log(bad ? `\nRESULT: FAIL (${bad})` : '\nRESULT: PASS');
process.exit(bad ? 1 : 0);
