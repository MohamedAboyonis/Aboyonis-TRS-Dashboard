// Public demo (ops.html?demo=1) end to end: invented data, nothing saved in the browser, no request to the cloud, the
// fixed bar, the Manager / Technician picker, and "Request the full version" (WhatsApp / email fallback and the stored
// request through the real ops-lead handler). Run: npm run test:ops
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { OPS_HTML } from './load-core.mjs';
import { handleLead } from '../../supabase/functions/_shared/lead.js';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const HTML = readFileSync(OPS_HTML, 'utf8');
const SHIPPED_CFG = '{"leadUrl": "", "turnstileSiteKey": "", "whatsapp": "+966537081478", "email": "Mohamedaboyonis2025@outlook.com"}';
const EMPTY_CFG = '{"leadUrl": "", "turnstileSiteKey": "", "whatsapp": "", "email": ""}';
const LEAD_URL = 'https://lead.example.test/functions/v1/ops-lead';
const CONFIGS = {
  '/ops.html': SHIPPED_CFG, // the page exactly as published
  '/empty.html': EMPTY_CFG,
  '/chat.html': JSON.stringify({ whatsapp: '+20 100 000 0000', email: 'sales@example.test' }),
  '/full.html': JSON.stringify({ leadUrl: LEAD_URL, turnstileSiteKey: '1x00000000000000000000AA', anonKey: 'public-anon-key', whatsapp: '+20 100 000 0000' }),
};
let browser, server, origin;

before(async () => {
  assert.ok(HTML.includes(SHIPPED_CFG), 'the published page ships with the owner\'s WhatsApp / email and no ops-lead settings');
  server = http.createServer((req, res) => {
    const cfg = CONFIGS[new URL(req.url, 'http://x').pathname];
    if (!cfg) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(HTML.replace(SHIPPED_CFG, cfg));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); server?.close(); });

async function open(file = '/ops.html', query = '?demo=1', ctxOpts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 }, ...ctxOpts });
  await ctx.addInitScript(() => { window.__opened = []; window.open = (u) => { window.__opened.push(String(u)); return null; }; });
  const page = await ctx.newPage();
  const errors = [], external = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (r) => { if (!r.url().startsWith(origin) && !r.url().startsWith('data:') && !r.url().startsWith('blob:')) external.push(r.url()); });
  await page.goto(origin + file + query);
  return { ctx, page, errors, external };
}
const stored = (page) => page.evaluate(async () => ({ local: localStorage.length, session: sessionStorage.length, idb: (await indexedDB.databases()).map((d) => d.name) }));

describe('public demo', () => {
  test('opens straight into the demo: fixed bar, MoTTIS Demo, picker; nothing saved, nothing sent; reload starts again', async () => {
    const { ctx, page, errors, external } = await open();
    await page.waitForSelector('[data-testid=demo-role]');
    assert.match(await page.textContent('[data-testid=demo-bar]'), /نسخة تجريبية ببيانات وهمية/);
    assert.match(await page.textContent('[data-testid=demo-role]'), /MoTTIS Demo/);
    assert.equal(await page.locator('[data-action=cloud-connect], #cloud-url, #login-id').count(), 0, 'no cloud or password sign-in in the demo');
    // Manager
    await page.click('[data-testid=demo-mgmt]');
    await page.waitForSelector('.topbar');
    assert.equal(await page.isVisible('[data-testid=demo-bar]'), true);
    assert.equal(await page.locator('[data-testid=local-only]').count(), 0);
    // make a change, then check nothing is kept anywhere
    await page.evaluate(() => window.__ops.store.dispatch({ type: 'prefs/set', payload: { theme: 'dark' } })); // a change the real app would save
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'dark');
    assert.deepEqual(await stored(page), { local: 0, session: 0, idb: [] });
    await page.goto(`${origin}/ops.html?demo=1#/m/employees`);
    await page.waitForSelector('.topbar');
    const body = await page.textContent('#app');
    assert.match(body, /ليام كارتر|Liam Carter/);
    assert.doesNotMatch(body, /الموظف 1\b|Employee 1\b/);
    assert.deepEqual(await stored(page), { local: 0, session: 0, idb: [] });
    // the page cannot reach the cloud (or any other site) even if code tries
    const blocked = await page.evaluate(async () => { try { await fetch('https://abcdefghijklmnop.supabase.co/rest/v1/ops_companies'); return 'sent'; } catch (e) { return e.message; } });
    assert.equal(blocked, 'demo: offline');
    assert.deepEqual(external.filter((u) => !u.startsWith('https://fonts.')), [], 'no request leaves the page (web fonts only)');
    // after a reload the session is gone: back to the picker
    await page.reload();
    await page.waitForSelector('[data-testid=demo-role]');
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  test('the demo does not touch what the real app saved in this browser, and a #connect link is ignored', async () => {
    const { ctx, page } = await open('/ops.html', '');
    await page.waitForSelector('#app *');
    await page.evaluate(() => localStorage.setItem('ops:marker', 'real-data'));
    const before = await page.evaluate(() => JSON.stringify(Object.entries(localStorage).sort()));
    const link = Buffer.from(JSON.stringify({ u: 'https://abcdefghijklmnop.supabase.co', k: 'x' })).toString('base64');
    await page.goto(`${origin}/ops.html?demo=1#connect=${link}`);
    await page.waitForSelector('[data-testid=demo-role]');
    await page.click('[data-testid=demo-mgmt]');
    await page.waitForSelector('.topbar');
    assert.equal(await page.evaluate(() => JSON.stringify(Object.entries(localStorage).sort())), before);
    assert.equal(await page.evaluate(() => localStorage.getItem('ops:cloud')), null);
    await ctx.close();
  });

  test('Technician: the phone app with an invented name, in English too', async () => {
    const { ctx, page, errors } = await open('/ops.html', '?demo=1', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await page.waitForSelector('[data-testid=demo-role]');
    await page.click('[data-action=toggle-lang]');
    assert.match(await page.textContent('[data-testid=demo-bar]'), /Demo with invented data/);
    await page.click('[data-testid=demo-tech]');
    await page.waitForSelector('.field-top');
    const t = await page.textContent('#app');
    assert.match(t, /MoTTIS Demo/);
    assert.ok(await page.isVisible('[data-testid=demo-lead]'));
    assert.deepEqual(await stored(page), { local: 0, session: 0, idb: [] });
    assert.deepEqual(errors, []);
    await ctx.close();
  });

  test('request form without any contact settings: checks the fields and says requests are not set up', async () => {
    const { ctx, page } = await open('/empty.html');
    await page.click('[data-testid=demo-lead]');
    await page.waitForSelector('[data-testid=demo-form]');
    assert.ok(await page.isVisible('[data-testid=demo-nochannel]'));
    assert.equal(await page.locator('[data-testid=demo-send], [data-testid=demo-wa], [data-testid=demo-mail]').count(), 0);
    await page.click('[data-demo=close]');
    assert.equal(await page.locator('[data-testid=demo-form]').count(), 0);
    await ctx.close();
  });

  test('the published page: WhatsApp +966537081478 and the owner email, no server send button, no placeholders', async () => {
    const { ctx, page, external } = await open();
    await page.click('[data-testid=demo-lead]');
    assert.equal(await page.locator('[data-testid=demo-send], [data-testid=demo-captcha], [data-testid=demo-nochannel]').count(), 0);
    for (const [k, v] of [['name', 'Alex Turner'], ['company', 'Example Drilling Co'], ['email', 'alex@example.test']]) await page.fill(`[name=${k}]`, v);
    await page.selectOption('[name=teamSize]', '11-50'); await page.selectOption('[name=industry]', 'oil-gas'); await page.check('[name=consent]');
    await page.click('[data-testid=demo-wa]'); await page.waitForSelector('[data-testid=demo-thanks]');
    await page.click('[data-demo=close]'); await page.click('[data-testid=demo-lead]');
    for (const [k, v] of [['name', 'Alex Turner'], ['company', 'Example Drilling Co'], ['email', 'alex@example.test']]) await page.fill(`[name=${k}]`, v);
    await page.selectOption('[name=teamSize]', '11-50'); await page.selectOption('[name=industry]', 'oil-gas'); await page.check('[name=consent]');
    await page.click('[data-testid=demo-mail]'); await page.waitForSelector('[data-testid=demo-thanks]');
    const [wa, mail] = await page.evaluate(() => window.__opened);
    assert.match(wa, /^https:\/\/wa\.me\/966537081478\?text=/);
    assert.match(mail, /^mailto:Mohamedaboyonis2025@outlook\.com\?subject=/);
    assert.deepEqual(external.filter((u) => !u.startsWith('https://fonts.')), []);
    const demoCfg = HTML.match(/<script type="application\/json" id="demo-config">([^<]*)<\/script>/)[1];
    assert.doesNotMatch(demoCfg + readFileSync(new URL('../demo/index.html', import.meta.url), 'utf8'), /X{4}|your-product-email|example\.(com|test)/i);
    assert.doesNotMatch(HTML, /your-product-email|sales@example/);
    await ctx.close();
  });

  test('request by WhatsApp / email: checks the fields, opens a ready message, shows the thank-you page', async () => {
    const { ctx, page, external } = await open('/chat.html');
    await page.click('[data-testid=demo-lead]');
    await page.click('[data-testid=demo-wa]');
    assert.match(await page.textContent('[data-testid=demo-err]'), /اسمك/);
    await page.fill('[name=name]', 'Alex Turner');
    await page.fill('[name=company]', 'Example Drilling Co');
    await page.fill('[name=email]', 'alex@example.test');
    await page.fill('[name=phone]', '+1 555 0100');
    await page.selectOption('[name=teamSize]', '11-50');
    await page.selectOption('[name=industry]', 'oil-gas');
    await page.click('[data-testid=demo-wa]');
    assert.match(await page.textContent('[data-testid=demo-err]'), /الموافقة/);
    assert.equal(await page.inputValue('[name=name]'), 'Alex Turner', 'what was typed is kept after an error');
    await page.check('[name=consent]');
    await page.click('[data-testid=demo-wa]');
    await page.waitForSelector('[data-testid=demo-thanks]');
    const [wa] = await page.evaluate(() => window.__opened);
    assert.match(wa, /^https:\/\/wa\.me\/201000000000\?text=/);
    const text = decodeURIComponent(wa.split('text=')[1]);
    assert.match(text, /Alex Turner/); assert.match(text, /Example Drilling Co/); assert.match(text, /11-50/);
    await page.click('[data-demo=close]');
    await page.click('[data-testid=demo-lead]');
    for (const [k, v] of [['name', 'Sam Lee'], ['company', 'Example Build'], ['email', 'sam@example.test']]) await page.fill(`[name=${k}]`, v);
    await page.selectOption('[name=teamSize]', '1-10'); await page.selectOption('[name=industry]', 'construction'); await page.check('[name=consent]');
    await page.click('[data-testid=demo-mail]');
    await page.waitForSelector('[data-testid=demo-thanks]');
    assert.match((await page.evaluate(() => window.__opened))[1], /^mailto:sales@example\.test\?subject=/);
    assert.deepEqual(external.filter((u) => !u.startsWith('https://fonts.')), []);
    await ctx.close();
  });

  test('request stored through ops-lead: CAPTCHA token sent, real handler, thank-you; refused requests show a clear message', async () => {
    const { ctx, page } = await open('/full.html', '?demo=1', {});
    const rows = [], hits = [];
    const db = { async hit(h) { hits.push(h); return hits.filter((x) => x === h).length; }, async leadsByEmail() { return 0; }, async insertLead(r) { rows.push(r); } };
    let captchaOk = true, sent = [];
    await page.route('https://challenges.cloudflare.com/**', (r) => r.fulfill({ contentType: 'text/javascript', body: 'window.turnstile={render:function(el){el.textContent="captcha";return 7},getResponse:function(){return window.__tok||"tok-ok"},reset:function(){}};' }));
    await page.route(LEAD_URL, async (route) => {
      const q = route.request();
      sent.push({ headers: q.headers(), body: q.postData() });
      const res = await handleLead(db, new Request(LEAD_URL, { method: q.method(), headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.9' }, body: q.postData() }),
        { secret: 's', salt: 'salt', verify: async ({ token }) => captchaOk && token === 'tok-ok' });
      route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: await res.text() });
    });
    await page.click('[data-testid=demo-lead]');
    await page.waitForSelector('[data-testid=demo-captcha]:has-text("captcha")');
    for (const [k, v] of [['name', 'Alex Turner'], ['company', 'Example Drilling Co'], ['email', 'alex@example.test']]) await page.fill(`[name=${k}]`, v);
    await page.selectOption('[name=teamSize]', '51-200'); await page.selectOption('[name=industry]', 'oil-gas'); await page.check('[name=consent]');
    // a refused CAPTCHA
    captchaOk = false;
    await page.click('[data-testid=demo-send]');
    await page.waitForSelector('[data-testid=demo-err]');
    assert.match(await page.textContent('[data-testid=demo-err]'), /التحقق/);
    assert.equal(rows.length, 0);
    captchaOk = true;
    await page.click('[data-testid=demo-send]');
    await page.waitForSelector('[data-testid=demo-thanks]');
    assert.match(await page.textContent('[data-testid=demo-thanks]'), /وصلنا طلبك/);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].email, 'alex@example.test'); assert.equal(rows[0].team_size, '51-200'); assert.equal(rows[0].source, 'demo');
    const last = sent.at(-1);
    assert.equal(last.headers.apikey, 'public-anon-key');
    assert.equal(JSON.parse(last.body).token, 'tok-ok');
    assert.ok(!/service_role|TURNSTILE_SECRET|LEAD_SALT/.test(await page.content()), 'no server secret in the page');
    // the per-connection limit reaches the page as a clear message
    for (let i = 0; i < 6; i++) hits.push(hits[0]);
    await page.click('[data-demo=close]');
    await page.click('[data-testid=demo-lead]');
    for (const [k, v] of [['name', 'Alex Turner'], ['company', 'Example Drilling Co'], ['email', 'alex2@example.test']]) await page.fill(`[name=${k}]`, v);
    await page.selectOption('[name=teamSize]', '1-10'); await page.selectOption('[name=industry]', 'oil-gas'); await page.check('[name=consent]');
    await page.waitForSelector('[data-testid=demo-captcha]:has-text("captcha")');
    await page.click('[data-testid=demo-send]');
    await page.waitForSelector('[data-testid=demo-err]');
    assert.match(await page.textContent('[data-testid=demo-err]'), /طلبات كثيرة/);
    assert.equal(rows.length, 1);
    await ctx.close();
  });

  test('audit: every office and technician page, with a real cloud connection saved in this browser: no request to Supabase, no WebSocket, no real data', async () => {
    const SB = 'https://abcdefghijklmnop.supabase.co';
    const { ctx, page } = await open('/chat.html', '');
    await page.waitForSelector('#app *');
    // the real app on this browser is connected to a Supabase project and signed in
    await page.evaluate((url) => {
      window.__ops.store.dispatch({ type: 'prefs/set', payload: { cloud: { url, anonKey: 'anon-key-of-real-project' } } });
      localStorage.setItem('ops:auth', JSON.stringify({ access_token: 'real-token', refresh_token: 'r', expires_at: Date.now() + 3600e3, user: { id: 'u1', email: 'owner@example.test' } }));
    }, SB);
    await ctx.addInitScript(() => {
      window.__ws = []; const W = window.WebSocket; window.WebSocket = function (u, p) { window.__ws.push(String(u)); return new W(u, p); };
      window.__fetches = []; const f = window.fetch; window.fetch = function (i, o) { window.__fetches.push(String(i?.url || i)); return f.call(this, i, o); };
    });
    const all = []; page.on('request', (r) => all.push(r.url()));
    await page.goto(`${origin}/chat.html?demo=1`);
    await page.waitForSelector('[data-testid=demo-role]');
    await page.click('[data-testid=demo-mgmt]');
    await page.waitForSelector('.topbar');
    const pages = await page.evaluate(() => [...document.querySelectorAll('.sidebar a[href^="#/m/"]')].map((a) => a.getAttribute('href')));
    assert.ok(pages.length >= 15, `office pages found: ${pages.length}`);
    const seen = [];
    for (const h of pages) { await page.evaluate((x) => { location.hash = x; }, h); await page.waitForTimeout(120); seen.push(await page.textContent('#app')); }
    await page.reload(); await page.waitForSelector('[data-testid=demo-role]');
    await page.click('[data-testid=demo-tech]'); await page.waitForSelector('.field-top');
    for (const h of ['#/t/home', '#/t/job', '#/t/days', '#/t/leave', '#/t/certs', '#/t/help', '#/t/pay']) { await page.evaluate((x) => { location.hash = x; }, h); await page.waitForTimeout(120); seen.push(await page.textContent('#app')); }
    // the request form with WhatsApp / email only (no ops-lead yet): no network call at all
    await page.click('[data-testid=demo-lead]');
    for (const [k, v] of [['name', 'Alex Turner'], ['company', 'Example Drilling Co'], ['email', 'alex@example.test']]) await page.fill(`[name=${k}]`, v);
    await page.selectOption('[name=teamSize]', '1-10'); await page.selectOption('[name=industry]', 'oil-gas'); await page.check('[name=consent]');
    assert.equal(await page.locator('[data-testid=demo-send], [data-testid=demo-captcha]').count(), 0, 'no server send button without ops-lead settings');
    await page.click('[data-testid=demo-mail]'); await page.waitForSelector('[data-testid=demo-thanks]');
    const fetches = await page.evaluate(() => window.__fetches), ws = await page.evaluate(() => window.__ws);
    assert.deepEqual(all.filter((u) => /supabase/i.test(u)), [], 'no request to Supabase');
    assert.deepEqual(all.filter((u) => !u.startsWith(origin) && !u.startsWith('data:') && !u.startsWith('blob:') && !u.startsWith('https://fonts.')), [], 'nothing leaves the page but web fonts');
    assert.deepEqual(fetches, [], 'the demo made no fetch call at all');
    assert.deepEqual(ws, [], 'no WebSocket (no Realtime)');
    // only invented data on screen: no real token, no real project, no placeholder employee names
    const text = seen.join('\n');
    assert.doesNotMatch(text, /real-token|anon-key-of-real-project|abcdefghijklmnop|owner@example\.test/);
    assert.match(text, /MoTTIS Demo/);
    // and the real app's connection is still there for the real app
    assert.ok(await page.evaluate(() => localStorage.getItem('ops:auth')));
    await ctx.close();
  });

  test('the shipped page has no real company names or secrets', async () => {
    assert.doesNotMatch(HTML, /\b(NESR|SAPESCO|ARAMCO|KHAFJI|JBFS|JPFS)\b/i);
    assert.doesNotMatch(HTML, /service_role\s*[:=]|sk-ant-[\w-]{20,}|eyJhbGciOiJIUzI1Ni[\w-]*\.[\w-]+\.[\w-]+/);
    assert.doesNotMatch(HTML, /[a-z0-9]{20}\.supabase\.co/, 'no real Supabase project address is built into the page (only the "xxxx" example)');
    assert.doesNotMatch(HTML, /rdrxqkakbezpxvbjhxie/);
  });

  test('without ?demo=1 the normal app is unchanged (no demo bar, data saved as before)', async () => {
    const { ctx, page } = await open('/ops.html', '');
    await page.waitForSelector('#app *');
    assert.equal(await page.locator('[data-testid=demo-bar], [data-testid=demo-lead]').count(), 0);
    assert.ok((await stored(page)).local > 0);
    await ctx.close();
  });
});
