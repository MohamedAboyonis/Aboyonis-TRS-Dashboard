// Industry packs (ops/src/industries/*.json) in the browser: onboarding, words, menu pages, settings, technician app.
// Run: npm run test:ops
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { OPS_HTML } from './load-core.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const OPS_DIR = path.dirname(OPS_HTML);
let browser, server, base;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml' };

before(async () => {
  server = http.createServer((req, res) => {
    const p = path.join(OPS_DIR, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (!p.startsWith(OPS_DIR) || !existsSync(p)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream' });
    res.end(readFileSync(p));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}/ops.html`;
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); server?.close(); });

async function open() {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/favicon|ERR_|net::/.test(m.text()) && errors.push(m.text()));
  await page.goto(base);
  return { ctx, page, errors };
}
async function loginMgmt(page, pin = '1234', user = 'u_admin') {
  await page.click('[data-testid=role-mgmt]');
  await page.fill('#login-id', await page.evaluate((id) => window.__ops.store.co().users.find((u) => u.id === id)?.name || id, user));
  await page.fill('#login-pass', pin);
  await page.click('[data-action=login-mgmt]');
  await page.waitForSelector('.app[data-view=mgmt]');
}
async function loginTech(page, empNo, langPick) {
  await page.click('[data-testid=role-tech]');
  if (await page.$('[data-testid=f-lang]')) await page.click(`[data-action=f-pick-lang][data-lang=${langPick}]`);
  if (await page.$('[data-testid=f-install]')) await page.click('[data-testid=f-install-ok]');
  await page.fill('#f-empno', empNo);
  await page.click('[data-testid=f-login-go]');
  await page.waitForSelector('.app[data-view=tech]');
}
const go = (page, hash) => page.evaluate((h) => { location.hash = h; }, hash).then(() => page.waitForTimeout(150));
const navPages = (page) => page.$$eval('nav .nav-link', (as) => as.map((a) => (a.getAttribute('href') || '').split('/').pop()));
const setLang = (page, l) => page.evaluate((x) => window.__ops.store.dispatch({ type: 'prefs/set', payload: { lang: x } }), l).then(() => page.waitForTimeout(100));
const bodyText = (page) => page.evaluate(() => document.querySelector('#app').innerText);
const OG_PAGES = ['dashboard', 'smart', 'notif', 'wbs', 'pob', 'timesheet', 'approvals', 'summary', 'analytics', 'people', 'crew', 'clients', 'finance', 'payroll', 'whatsapp', 'io', 'equipment', 'workshop', 'hse', 'settings'];

describe('Industry packs: existing companies', () => {
  test('a company saved before packs is Oil & Gas: no picker, same menu, same words', async () => {
    const { ctx, page, errors } = await open();
    await loginMgmt(page);
    assert.equal(await page.evaluate(() => window.__ops.store.co().industry), undefined, 'nothing is written to the saved company');
    assert.equal(await page.$('[data-testid=ind-pick]'), null, 'no onboarding for existing companies');
    assert.deepEqual(await navPages(page), OG_PAGES);
    await go(page, '#/m/wbs');
    await setLang(page, 'en');
    assert.match(await page.textContent('nav'), /WBS & Jobs/);
    await go(page, '#/m/settings');
    assert.equal(await page.inputValue('#ind-field'), 'oil-gas');
    assert.deepEqual(errors, []);
    await ctx.close();
  });
});

describe('Industry packs: onboarding a new company', () => {
  for (const [id, hidden, enNav, arNav] of [
    ['construction', ['workshop'], 'Projects & jobs', 'المشاريع والمهام'],
    ['facility', ['workshop', 'pob'], 'Work orders', 'أوامر العمل'],
    ['generic', ['workshop', 'pob'], 'Jobs', 'المهام'],
    ['oil-gas', [], 'WBS & Jobs', 'هيكل العمل والمهام'],
  ]) {
    test(`new company → pick ${id}: words, menu and starting lists follow the field`, async () => {
      const { ctx, page, errors } = await open();
      await loginMgmt(page);
      await go(page, '#/m/settings');
      await page.click('[data-action=co-new]');
      await page.waitForSelector('[data-testid=ind-pick]');
      const before = await page.evaluate(() => Object.keys(window.__ops.store.get().companies).length);
      await page.click(`[data-testid=ind-pick-${id}]`);
      await page.waitForTimeout(200);
      assert.equal(await page.$('[data-testid=ind-pick]'), null, 'the picker closes');
      const co = await page.evaluate(() => window.__ops.store.co());
      assert.equal(co.industry, id);
      assert.equal(co.industryPending, undefined);
      assert.equal(await page.evaluate(() => Object.keys(window.__ops.store.get().companies).length), before, 'no extra company');
      const pages = await navPages(page);
      for (const h of hidden) assert.ok(!pages.includes(h), `${h} hidden for ${id}`);
      for (const k of ['dashboard', 'notif', 'settings', 'timesheet', 'people']) assert.ok(pages.includes(k), `${k} kept for ${id}`);
      await setLang(page, 'ar');
      assert.ok((await page.textContent('nav')).includes(arNav));
      if (id !== 'oil-gas') assert.ok(!(await bodyText(page)).includes('حفار'), 'no rig word in Arabic');
      await setLang(page, 'en');
      assert.ok((await page.textContent('nav')).includes(enNav));
      if (id !== 'oil-gas') assert.doesNotMatch(await bodyText(page), /\bRigs?\b/);
      if (id === 'construction') { assert.ok(co.lists.skills.includes('Foreman')); assert.ok(co.lists.crewCertKinds.includes('Scaffolding')); assert.deepEqual(co.lists.sizes.slice(0, 2), ['Small works', 'Medium']); }
      if (id === 'oil-gas') assert.ok(co.lists.sizes.includes('9 5/8"'));
      assert.deepEqual(errors, []);
      await ctx.close();
    });
  }
  test('O&G speciality adds its skills; "decide later" keeps Oil & Gas words', async () => {
    const { ctx, page, errors } = await open();
    await loginMgmt(page);
    await go(page, '#/m/settings');
    await page.click('[data-action=co-new]');
    await page.selectOption('#ind-sub-oil-gas', 'drilling');
    await page.click('[data-testid=ind-pick-oil-gas]');
    await page.waitForTimeout(150);
    const co = await page.evaluate(() => window.__ops.store.co());
    assert.equal(co.subIndustry, 'drilling');
    assert.ok(co.lists.skills.includes('Driller'));
    await go(page, '#/m/settings');
    await page.click('[data-action=co-new]');
    await page.click('[data-testid=ind-later]');
    await page.waitForTimeout(150);
    assert.equal(await page.$('[data-testid=ind-pick]'), null);
    assert.equal(await page.evaluate(() => window.__ops.store.co().industry), undefined);
    assert.deepEqual(await navPages(page), OG_PAGES);
    assert.deepEqual(errors, []);
    await ctx.close();
  });
});

describe('Industry packs: settings', () => {
  test('hide / show pages, rename words, change field with a warning: no data deleted', async () => {
    const { ctx, page, errors } = await open();
    await loginMgmt(page);
    await setLang(page, 'en');
    await go(page, '#/m/settings');
    const counts = () => page.evaluate(() => { const d = window.__ops.store.data(); return [d.jobs.length, d.employees.length, Object.keys(d.ts).length, d.assets.length, d.invoices.length]; });
    const before = await counts();
    // hide Finance, rename "Rig" → "Yard"
    await page.click('[data-testid=ind-card] details:nth-of-type(1) summary');
    await page.uncheck('[data-ind-mod=finance]');
    await page.click('[data-testid=ind-card] details:nth-of-type(2) summary');
    await page.fill('[data-ind-term="rig.en.one"]', 'Yard');
    await page.fill('[data-ind-term="rig.en.many"]', 'Yards');
    await page.click('[data-testid=ind-save]');
    await page.waitForTimeout(150);
    assert.ok(!(await navPages(page)).includes('finance'), 'finance hidden');
    await go(page, '#/m/finance');
    assert.notEqual(await page.evaluate(() => location.hash), '#/m/finance', 'a hidden page is not opened from a link');
    await go(page, '#/m/wbs');
    assert.match(await page.textContent('nav'), /WBS & Jobs/, 'still Oil & Gas words elsewhere');
    assert.equal(await page.evaluate(() => OpsCore.t('en', 'rig.save')), 'Save yards');
    assert.equal(await page.evaluate(() => OpsCore.t('en', 'cs.ONRIG')), 'On yard');
    // change the field → confirm warning; dismiss first, then accept
    await go(page, '#/m/settings');
    page.once('dialog', (d) => d.dismiss());
    await page.selectOption('#ind-field', 'construction');
    await page.click('[data-testid=ind-save]');
    await page.waitForTimeout(150);
    assert.equal(await page.evaluate(() => window.__ops.store.co().industry), 'oil-gas', 'cancel changes nothing (saving words stored the field explicitly)');
    page.once('dialog', (d) => { assert.match(d.message(), /No job, person, timesheet or record is deleted/); d.accept(); });
    await page.selectOption('#ind-field', 'construction');
    await page.click('[data-testid=ind-save]');
    await page.waitForTimeout(150);
    const co = await page.evaluate(() => window.__ops.store.co());
    assert.equal(co.industry, 'construction');
    assert.deepEqual(await counts(), before, 'every record kept');
    assert.ok(co.lists.sizes.includes('9 5/8"') && co.lists.sizes.includes('Small works'), 'lists are added to, never cleared');
    assert.ok(co.lists.skills.includes('Tong operator') && co.lists.skills.includes('Foreman'));
    assert.match(await page.textContent('nav'), /Projects & jobs/);
    // back to Oil & Gas: the app's own words again
    page.once('dialog', (d) => d.accept());
    await page.selectOption('#ind-field', 'oil-gas');
    await page.click('[data-testid=ind-save]');
    await page.waitForTimeout(150);
    assert.match(await page.textContent('nav'), /WBS & Jobs/);
    assert.deepEqual(await counts(), before);
    assert.deepEqual(errors, []);
    await ctx.close();
  });
  test('only an admin edits the field (supervisor sees it read-only)', async () => {
    const { ctx, page, errors } = await open();
    await loginMgmt(page, '2222', 'u_sup');
    await go(page, '#/m/settings');
    if (await page.$('[data-testid=ind-card]')) {
      assert.equal(await page.$('[data-testid=ind-save]'), null);
      assert.ok(await page.isDisabled('#ind-field'));
    }
    const r = await page.evaluate(() => window.__ops.store.dispatch({ type: 'company/save', payload: { ...window.__ops.store.co(), industry: 'facility' } }, { role: 'mgmt', level: 'supervisor', name: 'S', dept: 'mgmt' }));
    assert.equal(r.ok, false, 'company/save is admin-only');
    assert.deepEqual(errors, []);
    await ctx.close();
  });
});

describe('Industry packs: technician app and demo data', () => {
  for (const id of ['construction', 'facility', 'generic']) {
    for (const lg of ['ar', 'en']) {
      test(`${id} demo · technician app in ${lg} uses the field's words`, async () => {
        const { ctx, page, errors } = await open();
        await loginMgmt(page);
        await go(page, '#/m/settings');
        await page.selectOption('#ind-field', id);
        page.once('dialog', (d) => d.accept());
        await page.click('[data-testid=ind-demo]');
        await page.waitForSelector('[data-testid=role-mgmt]');
        const co = await page.evaluate(() => window.__ops.store.co());
        assert.equal(co.industry, id);
        const blob = await page.evaluate(() => JSON.stringify(window.__ops.store.get()));
        assert.doesNotMatch(blob, /Rig 101|RIG101|حفار|Power tong|casing running|H2S/i, 'demo data has no oil & gas words');
        await loginTech(page, 'E1003', lg);
        await setLang(page, lg);
        let txt = await bodyText(page);
        if (lg === 'ar') assert.ok(!txt.includes('حفار')); else assert.doesNotMatch(txt, /\bRigs?\b/);
        await go(page, '#/t/job');
        txt = await bodyText(page);
        if (lg === 'ar') assert.ok(!/حفار|الأنابيب|التسميت/.test(txt), txt.slice(0, 400)); else assert.doesNotMatch(txt, /\bRigs?\b|Cementing|Running/);
        assert.deepEqual(errors, []);
        await ctx.close();
      });
    }
  }
});

describe('Industry packs: two companies on one device', () => {
  test('words follow the active company; data stays apart', async () => {
    const { ctx, page, errors } = await open();
    await loginMgmt(page);
    await go(page, '#/m/settings');
    await page.click('[data-action=co-new]');
    await page.click('[data-testid=ind-pick-facility]');
    await page.waitForTimeout(150);
    const fm = await page.evaluate(() => window.__ops.store.co().id);
    assert.equal(await page.evaluate(() => window.__ops.store.data().jobs.length), 0, 'new company sees none of the demo jobs');
    await setLang(page, 'en');
    assert.match(await page.textContent('nav'), /Work orders/);
    await go(page, '#/m/settings');
    await page.click('[data-action=co-activate][data-id=co_demo]');
    await page.waitForTimeout(150);
    assert.match(await page.textContent('nav'), /WBS & Jobs/);
    assert.ok(await page.evaluate(() => window.__ops.store.data().jobs.length) > 0);
    assert.equal(await page.evaluate((id) => window.__ops.store.get().companies[id].industry, fm), 'facility');
    assert.equal(await page.evaluate(() => window.__ops.store.co().industry), undefined);
    assert.deepEqual(errors, []);
    await ctx.close();
  });
});
