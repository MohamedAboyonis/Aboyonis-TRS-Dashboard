// Drives the built moka.html from disk with all network blocked.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

let chromium;
try { ({ chromium } = createRequire(import.meta.url)('playwright')); } catch { /* skipped below */ }

// Minimal one-page PDF with a text layer.
function tinyPdf(text) {
  const stream = `BT /F1 12 Tf 40 700 Td (${text}) Tj ET`;
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  let out = '%PDF-1.4\n'; const at = [];
  objs.forEach((o, i) => { at.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const x = out.length;
  out += `xref\n0 6\n0000000000 65535 f \n${at.map((n) => String(n).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${x}\n%%EOF`;
  return Buffer.from(out);
}

test('offline: chat, PDF library, simulators, dashboard, language, phone width', { skip: !chromium && 'playwright not installed' }, async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const context = await browser.newContext({ offline: true, viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  const errors = [], net = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('request', (r) => /^https?:/.test(r.url()) && net.push(r.url()));
  page.on('dialog', (d) => d.accept());
  await page.goto(new URL('../moka.html', import.meta.url).href);
  const shot = async (n) => process.env.SHOTS && page.screenshot({ path: `${process.env.SHOTS}/${n}.png` });

  await page.fill('#input', 'ما هي علامات الـ kick؟');
  await page.press('#input', 'Enter');
  await page.waitForSelector('.sources');
  assert.match(await page.textContent('.sources'), /API RP 59/);
  await shot('chat');

  await page.click('[data-act=view][data-v=library]');
  const chooser = page.waitForEvent('filechooser');
  await page.click('[data-act=adddocs]');
  await (await chooser).setFiles({ name: 'maker-table.pdf', mimeType: 'application/pdf', buffer: tinyPdf('Zebra connection optimum makeup torque is 12345 ftlb') });
  await page.waitForSelector('td:has-text("maker-table.pdf")');
  await page.reload(); // documents persist
  await page.click('[data-act=new]');
  await page.fill('#input', 'zebra connection optimum torque');
  await page.press('#input', 'Enter');
  await page.waitForSelector('.md:has-text("12345")');
  assert.match(await page.textContent('.sources'), /maker-table\.pdf.*صفحة 1/);

  await page.click('[data-act=view][data-v=sims]');
  for (const id of ['torque', 'kill', 'casing', 'cement', 'hydraulics', 'ipr', 'decline']) {
    await page.click(`.tabs [data-sim=${id}]`);
    assert.ok(await page.locator('#simOut .kpi').count(), id);
    assert.equal(await page.locator('#simOut .bad:has-text("غير صحيحة")').count(), 0, id);
  }
  await page.click('.tabs [data-sim=torque]');
  await page.click('[data-s=crossthread]');
  assert.match(await page.textContent('#simOut'), /cross-threading/);
  await shot('sim');

  await page.click('[data-act=view][data-v=dash]');
  await page.click('[data-act=demo]');
  assert.ok(await page.locator('.kpi').count() >= 7);
  await shot('dashboard');
  await page.click('[data-act=lang]');
  assert.equal(await page.getAttribute('html', 'dir'), 'ltr');
  await page.click('[data-act=view][data-v=settings]');
  await page.selectOption('[data-cfg=engine]', 'ollama');
  await page.click('[data-act=new]');
  await page.fill('#input', 'kick warning signs');
  await page.press('#input', 'Enter'); // engine unreachable: falls back to the references
  await page.waitForSelector('.md:has-text("Request failed")');
  assert.match(await page.textContent('.md'), /pit gain/);

  await page.setViewportSize({ width: 390, height: 780 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 390));
  await page.click('#menu'); assert.ok(await page.isVisible('#side'));
  await shot('phone');
  await browser.close();
  // the only network attempt allowed is the local engine the user chose
  assert.deepEqual(net.filter((u) => !u.startsWith('http://localhost:11434')), []);
  assert.deepEqual(errors.filter((e) => !/ERR_INTERNET_DISCONNECTED|ERR_CONNECTION_REFUSED/.test(e)), []);
});
