// Self-hosted preset: deploy/selfhost/scripts/configure-app.sh writes a JSON block with id "ops-cloud-preset" into
// ops.html so devices open on that server. Checks: it is applied on a new device (server, public key, company
// link); it never replaces a server the device is already connected to; a non-HTTPS address or a broken block is
// ignored and the app still starts.
// Run: npm run test:ops
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { OPS_HTML } from './load-core.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const HTML = readFileSync(OPS_HTML, 'utf8');
const JOIN = '0123456789abcdef0123456789abcdef';
const withPreset = (body) => HTML.replace('</head>', `<script type="application/json" id="ops-cloud-preset">${body}</script></head>`);
const PAGES = {
  '/a.html': withPreset(JSON.stringify({ url: 'https://ops.example.local/', anonKey: 'public-anon-A', company: 'co_main', join: JOIN })),
  '/b.html': withPreset(JSON.stringify({ url: 'https://other.example.local', anonKey: 'public-anon-B', company: 'co_other', join: JOIN })),
  '/plain-http.html': withPreset(JSON.stringify({ url: 'http://ops.example.local', anonKey: 'k' })),
  '/broken.html': withPreset('{"url": "https://ops.example.local", '),
};
let browser, server, base;

before(async () => {
  server = http.createServer((req, res) => {
    const body = PAGES[new URL(req.url, 'http://x').pathname];
    if (!body) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(body);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); server?.close(); });

async function load(ctx, file) {
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${base}/${file}`);
  await page.waitForFunction(() => !!window.__ops);
  const cloud = await page.evaluate(() => window.__ops.store.get().prefs.cloud || null);
  await page.close();
  return { cloud, errors };
}

describe('Self-hosted preset in ops.html', () => {
  test('a new device is set up for the server; an existing connection is never replaced', async () => {
    const ctx = await browser.newContext();
    const first = await load(ctx, 'a.html');
    assert.deepEqual(first.errors, []);
    assert.deepEqual(first.cloud, { url: 'https://ops.example.local', anonKey: 'public-anon-A', pinCo: 'co_main', pinJoin: JOIN });
    const second = await load(ctx, 'b.html');
    assert.equal(second.cloud.url, 'https://ops.example.local', 'kept the server it was connected to');
    assert.equal(second.cloud.anonKey, 'public-anon-A');
    await ctx.close();
  });

  test('a non-HTTPS address or a broken block is ignored and the app still starts', async () => {
    for (const file of ['plain-http.html', 'broken.html']) {
      const ctx = await browser.newContext();
      const r = await load(ctx, file);
      assert.deepEqual(r.errors, [], file);
      assert.ok(!r.cloud, `${file}: no server configured`);
      await ctx.close();
    }
  });

  test('the built page has no preset and no stray closing script tag inside the app code', () => {
    assert.ok(!HTML.includes('id="ops-cloud-preset"'), 'the repository build ships without a preset');
    for (const f of ['core.js', 'ui.js', 'field.js']) {
      const src = readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
      assert.ok(!/<\/script/i.test(src), `${f} must not contain a closing script tag (it is inlined into ops.html)`);
    }
  });
});
