// "Request the full version" (public demo): the ops-lead handler (abuse, bad input, CAPTCHA, missing settings) and the
// ops_leads migration on a real Postgres engine (nobody but the service key can read or write). Run: npm run test:ops
import { test, describe, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { handleLead, checkLead, HITS_PER_HOUR, LEADS_PER_DAY, MAX_BODY } from '../../supabase/functions/_shared/lead.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const IND = ['oil-gas', 'construction', 'facility', 'generic'];
const good = (over = {}) => ({ name: 'Alex Turner', company: 'Example Drilling Co', email: 'alex@example.test', phone: '+1 555 0100', teamSize: '11-50', industry: 'oil-gas', message: 'Hello', lang: 'en', token: 'tok-ok', website: '', ...over });

/** In-memory stand-in for the database calls ops-lead makes. */
function memDb() {
  const hits = [], leads = [];
  return {
    hits, leads,
    async hit(h) { const now = Date.now(); hits.push({ h, at: now }); return hits.filter((x) => x.h === h && x.at > now - 3600e3).length; },
    async leadsByEmail(email, since) { return leads.filter((l) => l.email === email && l.at >= since).length; },
    async insertLead(row) { leads.push({ ...row, at: new Date().toISOString() }); },
  };
}
const req = (body, { ip = '203.0.113.7', method = 'POST', raw } = {}) => new Request('https://x.test/functions/v1/ops-lead', { method, headers: { 'content-type': 'application/json', 'x-forwarded-for': `${ip}, 10.0.0.1` }, ...(method === 'POST' ? { body: raw ?? JSON.stringify(body) } : {}) });
const verifyCalls = [];
const verify = async ({ token, ip }) => { verifyCalls.push({ token, ip }); return token === 'tok-ok'; };
const opts = { secret: 'test-secret', salt: 'test-salt', verify, industries: IND };
const call = async (db, r, o = opts) => { const res = await handleLead(db, r, o); return { status: res.status, body: res.status === 204 ? null : await res.json(), headers: res.headers }; };

describe('ops-lead handler', () => {
  test('a valid request is stored once, cleaned, with a hashed address (never the address itself)', async () => {
    const db = memDb();
    const r = await call(db, req(good({ name: '  Alex   <b>Turner</b> ', email: 'ALEX@Example.TEST' })));
    assert.equal(r.status, 200); assert.deepEqual(r.body, { ok: true });
    assert.equal(db.leads.length, 1);
    const l = db.leads[0];
    assert.equal(l.name, 'Alex b Turner /b'); // < and > removed, spaces collapsed
    assert.equal(l.email, 'alex@example.test');
    assert.match(l.ip_hash, /^[0-9a-f]{64}$/);
    assert.ok(!JSON.stringify(l).includes('203.0.113.7'));
    assert.equal(r.headers.get('access-control-allow-origin'), '*');
  });

  test('fails closed: without the server secret or salt every request is refused and nothing is stored', async () => {
    for (const o of [{ ...opts, secret: '' }, { ...opts, salt: '' }, { verify }]) {
      const db = memDb();
      const r = await call(db, req(good()), o);
      assert.equal(r.status, 503); assert.equal(r.body.error, 'unavailable');
      assert.equal(db.leads.length + db.hits.length, 0);
    }
  });

  test('CAPTCHA: a missing or wrong token is refused (403) and nothing is stored', async () => {
    const db = memDb();
    assert.equal((await call(db, req(good({ token: '' })))).body.error, 'captcha');
    assert.equal((await call(db, req(good({ token: 'forged' })))).status, 403);
    assert.equal((await call(db, req(good({ token: { a: 1 } })))).status, 403);
    assert.equal(db.leads.length, 0);
    const last = verifyCalls.at(-1);
    assert.equal(last.ip, '203.0.113.7'); // the first x-forwarded-for entry goes to Turnstile
  });

  test('repeated submissions: more than the hourly limit from one connection gets 429; another connection is not affected', async () => {
    const db = memDb();
    const codes = [];
    for (let i = 0; i < HITS_PER_HOUR + 3; i++) codes.push((await call(db, req(good({ email: `p${i}@example.test` })))).status);
    assert.deepEqual(codes, [...Array(HITS_PER_HOUR).fill(200), 429, 429, 429]);
    assert.equal(db.leads.length, HITS_PER_HOUR);
    // tries with bad data count too (an attacker cannot probe for free)
    const db2 = memDb();
    for (let i = 0; i < HITS_PER_HOUR; i++) await call(db2, req(good({ email: 'bad' }), { ip: '198.51.100.9' }));
    assert.equal((await call(db2, req(good(), { ip: '198.51.100.9' }))).status, 429);
    assert.equal((await call(db2, req(good(), { ip: '198.51.100.10' }))).status, 200);
  });

  test('the same email at most LEADS_PER_DAY times a day, even from different connections', async () => {
    const db = memDb();
    const codes = [];
    for (let i = 0; i < LEADS_PER_DAY + 1; i++) codes.push((await call(db, req(good(), { ip: `192.0.2.${i + 1}` }))).status);
    assert.deepEqual(codes, [...Array(LEADS_PER_DAY).fill(200), 429]);
  });

  test('honeypot: a filled hidden field looks accepted to the bot but nothing is stored and Turnstile is not called', async () => {
    const db = memDb(); const n = verifyCalls.length;
    const r = await call(db, req(good({ website: 'http://spam.test' })));
    assert.equal(r.status, 200); assert.equal(db.leads.length, 0); assert.equal(verifyCalls.length, n);
  });

  test('malicious or malformed requests: wrong method, huge body, not JSON, arrays, bad fields, scripts, SQL, formulas', async () => {
    const db = memDb();
    assert.equal((await call(db, req(null, { method: 'GET' }))).status, 405);
    assert.equal((await handleLead(db, req(null, { method: 'OPTIONS' }), opts)).status, 204);
    assert.equal((await call(db, req(null, { raw: 'x'.repeat(MAX_BODY + 1) }))).status, 413);
    assert.equal((await call(db, req(null, { raw: '{not json' }))).status, 400);
    assert.equal((await call(db, req(null, { raw: '[1,2]' }))).status, 400);
    assert.equal((await call(db, req(null, { raw: 'null' }))).status, 400);
    const bad = await call(db, req(good({ email: 'x', teamSize: '999', industry: '../etc', phone: 'call me' }), { ip: '192.0.2.200' }));
    assert.equal(bad.status, 400); assert.deepEqual(bad.body.fields.sort(), ['email', 'industry', 'phone', 'teamSize']);
    assert.equal((await call(db, req(good({ industry: 'mining' }), { ip: '192.0.2.201' }))).status, 400); // not one of the app's fields
    assert.equal(db.leads.length, 0);
    const c = checkLead(good({ name: '<script>alert(1)</script>', company: "x'); drop table ops_leads; --", message: '=HYPERLINK("http://evil")\u0000\u0007ok', email: 'a@b.co' }), IND);
    assert.ok(c.lead);
    assert.ok(!/[<>]/.test(c.lead.name) && !/[\u0000-\u0008]/.test(c.lead.message));
    assert.ok(c.lead.message.startsWith("'=")); // a spreadsheet will not run it
    assert.equal(c.lead.company, "x'); drop table ops_leads; --"); // stored as plain text (the database call is parameterised)
    const long = checkLead(good({ name: 'n'.repeat(500), message: 'm'.repeat(5000) }), IND).lead;
    assert.equal(long.name.length, 80); assert.equal(long.message.length, 1000);
  });
});

describe('ops_leads migration (PGlite)', () => {
  let db;
  const H = 'a'.repeat(64);
  before(async () => {
    db = new PGlite();
    // Supabase gives anon/authenticated rights on every new public table by default; the migration must take them away.
    await db.exec(`create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
      grant usage on schema public to anon, authenticated, service_role;
      alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
      alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
      alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;`);
    const sql = readFileSync(path.join(root, 'supabase/migrations/20261227130000_ops_leads.sql'), 'utf8');
    await db.exec(sql);
    await db.exec(sql); // re-runnable
    await db.exec(`insert into public.ops_leads (name, company, email, team_size, industry) values ('Alex', 'Example Co', 'a@example.test', '1-10', 'oil-gas')`);
  });
  const as = async (role, q) => { await db.exec(`set role ${role}`); try { return await db.query(q); } finally { await db.exec('reset role'); } };

  for (const role of ['anon', 'authenticated']) {
    test(`${role} can neither read, add, change nor delete requests, nor call the limit function`, async () => {
      for (const q of ['select * from public.ops_leads', `insert into public.ops_leads (name, company, email, team_size, industry) values ('Eve', 'Evil', 'e@evil.test', '1-10', 'oil-gas')`,
        `update public.ops_leads set status = 'spam'`, 'delete from public.ops_leads', 'select * from public.ops_lead_hits', `select public.ops_lead_hit('${H}')`]) {
        await assert.rejects(as(role, q), /permission denied/, `${role}: ${q}`);
      }
      const n = await db.query('select count(*)::int n from public.ops_leads');
      assert.equal(n.rows[0].n, 1);
    });
  }

  test('RLS is on and there is no policy (so a future grant still shows no rows)', async () => {
    const r = await db.query(`select relname, relrowsecurity from pg_class where relname in ('ops_leads', 'ops_lead_hits') order by 1`);
    assert.deepEqual(r.rows.map((x) => x.relrowsecurity), [true, true]);
    const p = await db.query(`select count(*)::int n from pg_policies where tablename in ('ops_leads', 'ops_lead_hits')`);
    assert.equal(p.rows[0].n, 0);
    await db.exec('grant select on public.ops_leads to authenticated');
    assert.equal((await as('authenticated', 'select * from public.ops_leads')).rows.length, 0);
    await db.exec('revoke select on public.ops_leads from authenticated');
  });

  test('the service key counts tries per hashed address and the table rejects bad values', async () => {
    const n = [];
    for (let i = 0; i < 3; i++) n.push((await as('service_role', `select public.ops_lead_hit('${H}') n`)).rows[0].n);
    assert.deepEqual(n, [1, 2, 3]);
    assert.equal((await as('service_role', `select public.ops_lead_hit('${'b'.repeat(64)}') n`)).rows[0].n, 1);
    await assert.rejects(as('service_role', `select public.ops_lead_hit('not-a-hash')`), /bad hash/);
    await assert.rejects(db.query(`insert into public.ops_leads (name, company, email, team_size, industry) values ('A', 'Example', 'a@example.test', '1-10', 'oil-gas')`), /check/);
    await assert.rejects(db.query(`insert into public.ops_leads (name, company, email, team_size, industry) values ('Alex', 'Example', 'a@example.test', 'lots', 'oil-gas')`), /check/);
    await as('service_role', `insert into public.ops_leads (name, company, email, team_size, industry, ip_hash) values ('Sam', 'Example', 's@example.test', '200+', 'construction', '${H}')`);
  });
});
