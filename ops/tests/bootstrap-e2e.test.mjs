// Creating a company from the app: the invite-code field, clear Arabic / English refusals, and approval by the owner.
// Browser (real ops.html) → stand-in Supabase running the real ops-admin handler. Run: npm run test:ops
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { OPS_HTML } from './load-core.mjs';
import { startMockSupabase, TEST_INVITE } from './mock-supabase.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const OPS_DIR = path.dirname(OPS_HTML);
let browser, web, base, sb;

before(async () => {
  web = http.createServer((req, res) => {
    const p = path.join(OPS_DIR, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (!p.startsWith(OPS_DIR) || !existsSync(p)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(readFileSync(p));
  });
  await new Promise((r) => web.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${web.address().port}/ops.html`;
  sb = await startMockSupabase();
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); web?.close(); sb?.close(); });

async function openSetup() {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(e.message));
  await page.goto(base);
  await page.click('[data-testid=role-mgmt]');
  await page.fill('#login-id', 'Admin'); await page.fill('#login-pass', '1234');
  await page.click('[data-action=login-mgmt]');
  await page.evaluate(() => { location.hash = '#/m/io'; });
  await page.waitForTimeout(150);
  await page.selectOption('#sync-target', 'supabase');
  await page.fill('#sync-url', sb.url);
  await page.fill('#sync-anon', sb.anonKey);
  return { ctx, page, errs };
}
const lastToast = (page) => page.locator('#toasts .toast').last().textContent();
const signup = async (page, email, invite) => {
  await page.fill('#cloud-email', email);
  await page.fill('#cloud-password', 'Owner-Passw0rd');
  await page.fill('#cloud-invite', invite);
  await page.click('[data-action=cloud-signup]');
  await page.waitForSelector('#toasts .toast.bad, [data-action=cloud-reload]', { timeout: 10000 });
};

test('no code → request sent to the owner (clear Arabic message); wrong code → its own message; nothing connects', async () => {
  const { ctx, page, errs } = await openSetup();
  assert.equal(await page.locator('[data-testid=cloud-invite]').count(), 1, 'invite-code field shown');
  assert.match(await page.locator('main').textContent(), /كود دعوة/);
  await signup(page, 'owner1@example.test', '');
  assert.match(await lastToast(page), /أُرسل طلب إنشاء هذه الشركة إلى مالك المنصة/);
  assert.equal(await page.locator('[data-action=cloud-reload]').count(), 0, 'not connected');
  assert.equal(sb.db.company('co_demo'), undefined, 'no company made');
  const reqs = sb.db.requestRows();
  assert.deepEqual(reqs.map((r) => [r.company_id, r.status, r.email]), [['co_demo', 'pending', 'owner1@example.test']]);

  // same account signs in again with a wrong code
  await page.fill('#cloud-email', 'owner1@example.test'); await page.fill('#cloud-password', 'Owner-Passw0rd');
  await page.fill('#cloud-invite', 'WRONG-CODE');
  await page.click('[data-action=cloud-setup]');
  await page.waitForTimeout(800);
  assert.match(await lastToast(page), /كود دعوة الشركة غير صحيح/);
  assert.equal(sb.db.company('co_demo'), undefined);

  // the owner approves → the same account connects without a code
  sb.db.decideRequest(reqs[0].id, true);
  await page.fill('#cloud-email', 'owner1@example.test'); await page.fill('#cloud-password', 'Owner-Passw0rd');
  await page.fill('#cloud-invite', '');
  await page.click('[data-action=cloud-setup]');
  await page.waitForSelector('[data-action=cloud-reload]', { timeout: 10000 });
  assert.equal(sb.db.company('co_demo').created_by, reqs[0].user_id);
  assert.deepEqual(sb.db.bootLog.map((r) => [r.outcome, r.reason]), [['refused', 'approval-pending'], ['refused', 'invite-invalid'], ['created', 'approved']], 'every try logged');
  assert.deepEqual(errs, []);
  await ctx.close();
});

test('same company id owned by someone else → clear "already exists" message, not connected', async () => {
  const { ctx, page, errs } = await openSetup();
  await signup(page, 'intruder@example.test', TEST_INVITE);
  const t = await lastToast(page);
  assert.match(t, /توجد شركة بهذا المعرّف بالفعل/);
  assert.equal(await page.locator('[data-action=cloud-reload]').count(), 0);
  assert.equal((await sb.db.getMember('co_demo', sb.db.bootLog.at(-1).user_id)), null, 'intruder is not a member');
  assert.deepEqual(errs, []);
  await ctx.close();
});
