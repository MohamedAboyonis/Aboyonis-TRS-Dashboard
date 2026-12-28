// Creating a company (ops-admin "bootstrap"): invite code or owner approval, a per-user limit, clear refusals, and a log
// line for every try. Server code (handler.js) on the in-memory adapter, and the SQL migration on PGlite.
// Run: npm run test:ops
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { handleAdmin } from '../../supabase/functions/_shared/handler.js';
import { inviteHashOf, inviteNorm, BOOT_MESSAGES, INVITE_FAILS_PER_HOUR } from '../../supabase/functions/_shared/sync-logic.js';
import { memoryAdapter } from './memory-adapter.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
function setup({ maxCompanies, adapter } = {}) {
  const db = adapter || memoryAdapter();
  const call = async (token, body) => {
    const req = new Request('http://edge.test/functions/v1/ops-admin', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
    const res = await handleAdmin(db, req, maxCompanies !== undefined ? { maxCompanies } : {});
    return { status: res.status, body: await res.json() };
  };
  const boot = (u, id, extra = {}) => call(u.token, { action: 'bootstrap', company: { id, name: { en: id } }, ...extra });
  return { db, call, boot };
}

describe('bootstrap gate (server)', () => {
  test('no code: the first try sends a request to the owner; nothing is created until it is approved', async () => {
    const { db, boot } = setup();
    const u = db.addUser('new@example.test', 'pw');
    const r1 = await boot(u, 'co_new');
    assert.equal(r1.status, 403);
    assert.equal(r1.body.error, 'approval-pending');
    assert.equal(r1.body.message, BOOT_MESSAGES['approval-pending']);
    assert.ok(r1.body.requestId);
    assert.equal(db.company('co_new'), undefined);
    assert.deepEqual(db.requestRows().map((r) => [r.company_id, r.status, r.email]), [['co_new', 'pending', 'new@example.test']]);
    // asking again (same or another company) makes no new request
    assert.equal((await boot(u, 'co_new')).body.error, 'approval-pending');
    const other = await boot(u, 'co_other');
    assert.equal(other.body.error, 'approval-pending');
    assert.equal(other.body.companyId, 'co_new');
    assert.equal(db.requestRows().length, 1);
    // owner approves → the next try creates the company, the caller is its admin, the request is used
    assert.equal(db.decideRequest(r1.body.requestId, true), 'approved');
    const r2 = await boot(u, 'co_new');
    assert.equal(r2.status, 200);
    assert.equal(db.company('co_new').created_by, u.id);
    assert.equal((await db.getMember('co_new', u.id)).role, 'admin');
    assert.equal(db.requestRows()[0].status, 'used');
  });

  test('owner refuses: a clear refusal, nothing created', async () => {
    const { db, boot } = setup();
    const u = db.addUser('x@example.test', 'pw');
    const { body } = await boot(u, 'co_x');
    db.decideRequest(body.requestId, false);
    const r = await boot(u, 'co_x');
    assert.deepEqual([r.status, r.body.error], [403, 'approval-rejected']);
    assert.equal(db.company('co_x'), undefined);
  });

  test('a valid invite code creates the company and is used once; dashes, spaces and case do not matter', async () => {
    const { db, boot } = setup();
    await db.addInvite('ABCD-1234-EF56-7890');
    const u = db.addUser('i@example.test', 'pw');
    const r = await boot(u, 'co_i', { invite: ' abcd 1234-ef56 7890 ' });
    assert.equal(r.status, 200);
    assert.equal(db.inviteRows()[0].uses, 1);
    assert.equal(db.requestRows().length, 0, 'no request when a code is used');
    const v = db.addUser('v@example.test', 'pw');
    const again = await boot(v, 'co_v', { invite: 'ABCD-1234-EF56-7890' });
    assert.deepEqual([again.status, again.body.error], [410, 'invite-used-up']);
    assert.equal(db.company('co_v'), undefined);
    assert.equal(inviteNorm(' ab-cd 12 '), 'ABCD12');
  });

  test('wrong, cancelled and expired codes: each has its own refusal and creates nothing', async () => {
    const { db, boot } = setup();
    await db.addInvite('REVO-KED0-0000-0001', { revoked: true });
    await db.addInvite('EXPI-RED0-0000-0001', { expiresAt: '2020-01-01T00:00:00Z' });
    const u = db.addUser('w@example.test', 'pw');
    for (const [code, status, error] of [['NOPE-NOPE-NOPE-NOPE', 403, 'invite-invalid'], ['REVO-KED0-0000-0001', 410, 'invite-revoked'], ['EXPI-RED0-0000-0001', 410, 'invite-expired']]) {
      const r = await boot(u, 'co_w', { invite: code });
      assert.deepEqual([r.status, r.body.error, r.body.message], [status, error, BOOT_MESSAGES[error]], code);
    }
    assert.equal(db.company('co_w'), undefined);
    assert.equal(db.requestRows().length, 0, 'a wrong code never turns into a request');
  });

  test('per-user limit: one company by default; a code is not spent when the limit refuses; the limit can be raised', async () => {
    const { db, boot } = setup();
    await db.addInvite('MANY-USES-0000-0001', { maxUses: 10 });
    const u = db.addUser('l@example.test', 'pw');
    assert.equal((await boot(u, 'co_l1', { invite: 'MANY-USES-0000-0001' })).status, 200);
    const r = await boot(u, 'co_l2', { invite: 'MANY-USES-0000-0001' });
    assert.deepEqual([r.status, r.body.error, r.body.max], [403, 'company-limit', 1]);
    assert.match(r.body.message, /\(1\)/);
    assert.equal(db.inviteRows()[0].uses, 1, 'the code was not spent');
    // without a code: the limit is said first (no pointless request)
    assert.equal((await boot(u, 'co_l3')).body.error, 'company-limit');
    // OPS_MAX_COMPANIES_PER_USER = 2
    const two = setup({ maxCompanies: 2, adapter: db });
    assert.equal((await two.boot(u, 'co_l2', { invite: 'MANY-USES-0000-0001' })).status, 200);
  });

  test('the owner can approve one company beyond the limit (over_limit)', async () => {
    const { db, boot } = setup();
    await db.addInvite('ONCE-0000-0000-0001');
    const u = db.addUser('o@example.test', 'pw');
    assert.equal((await boot(u, 'co_o1', { invite: 'ONCE-0000-0000-0001' })).status, 200);
    await db.putCompanyRequest({ user_id: u.id, email: u.email, company_id: 'co_o2', company_name: {} });
    const req = db.requestRows()[0];
    assert.equal((await boot(u, 'co_o2')).body.error, 'company-limit', 'pending request does not pass the limit');
    db.decideRequest(req.id, true, false);
    assert.equal((await boot(u, 'co_o2')).body.error, 'company-limit', 'a plain approval does not pass the limit');
    const { db: db2, boot: boot2 } = setup();
    await db2.addInvite('ONCE-0000-0000-0001');
    const w = db2.addUser('o@example.test', 'pw');
    await boot2(w, 'co_o1', { invite: 'ONCE-0000-0000-0001' });
    await db2.putCompanyRequest({ user_id: w.id, email: w.email, company_id: 'co_o2', company_name: {} });
    db2.decideRequest(db2.requestRows()[0].id, true, true);
    assert.equal((await boot2(w, 'co_o2')).status, 200);
  });

  test('existing companies work as before: their admin reconnects without a code (even at the limit); others get 409', async () => {
    const { db, boot } = setup();
    await db.addInvite('EXIS-TING-0000-0001');
    const a = db.addUser('a@example.test', 'pw'), b = db.addUser('b@example.test', 'pw');
    await boot(a, 'co_demo', { invite: 'EXIS-TING-0000-0001' });
    const again = await boot(a, 'co_demo');
    assert.deepEqual([again.status, again.body], [200, { ok: true, existing: true }]);
    const out = await boot(b, 'co_demo');
    assert.deepEqual([out.status, out.body.error], [409, 'company-exists']);
    assert.equal(db.requestRows().length, 0);
  });

  test('a company made before this change (no creator, no log) still reconnects for its admin', async () => {
    const { db, boot } = setup();
    const a = db.addUser('old@example.test', 'pw');
    await db.createCompany({ id: 'co_old', name: { en: 'Old' }, settings: {} });
    await db.upsertMember({ company_id: 'co_old', user_id: a.id, role: 'admin', dept: 'mgmt' });
    assert.deepEqual((await boot(a, 'co_old')).body, { ok: true, existing: true });
  });

  test(`after ${INVITE_FAILS_PER_HOUR} wrong codes in an hour the user must wait, even with a good code`, async () => {
    const { db, boot } = setup();
    await db.addInvite('GOOD-CODE-0000-0001');
    const u = db.addUser('brute@example.test', 'pw');
    for (let i = 0; i < INVITE_FAILS_PER_HOUR; i++) assert.equal((await boot(u, 'co_b', { invite: `BAD${i}` })).body.error, 'invite-invalid');
    const r = await boot(u, 'co_b', { invite: 'GOOD-CODE-0000-0001' });
    assert.deepEqual([r.status, r.body.error], [429, 'too-many-attempts']);
    assert.equal(db.inviteRows()[0].uses, 0);
    const other = db.addUser('fine@example.test', 'pw');
    assert.equal((await boot(other, 'co_f', { invite: 'GOOD-CODE-0000-0001' })).status, 200, 'other users are not blocked');
  });

  test('every try is logged with its outcome and reason (no codes or passwords in the log)', async () => {
    const { db, boot, call } = setup();
    await db.addInvite('LOGS-0000-0000-0001');
    const u = db.addUser('log@example.test', 'pw'), v = db.addUser('v2@example.test', 'pw');
    await boot(u, 'bad id!');
    await boot(u, 'co_log', { invite: 'WRONG' });
    await boot(u, 'co_log', { invite: 'LOGS-0000-0000-0001' });
    await boot(u, 'co_log');
    await boot(v, 'co_log');
    await boot(v, 'co_v2');
    assert.deepEqual(db.bootLog.map((r) => [r.company_id, r.outcome, r.reason]), [
      ['bad id!', 'refused', 'bad-company-id'], ['co_log', 'refused', 'invite-invalid'], ['co_log', 'created', 'invite'],
      ['co_log', 'existing', 'admin'], ['co_log', 'refused', 'company-exists'], ['co_v2', 'refused', 'approval-pending'],
    ]);
    assert.ok(db.bootLog.every((r) => r.user_id && r.at));
    assert.ok(db.bootLog[2].invite_id && db.bootLog[5].request_id);
    assert.equal(JSON.stringify(db.bootLog).includes('LOGS'), false);
    // a signed-out caller never reaches bootstrap
    assert.equal((await call('nope', { action: 'bootstrap', company: { id: 'co_z' } })).status, 401);
  });

  test('a server without the new tables refuses new companies (fails closed) but existing admins still reconnect', async () => {
    const mem = memoryAdapter();
    const old = Object.fromEntries(Object.entries(mem).filter(([k]) => !['countCompaniesBy', 'takeInvite', 'getCompanyRequest', 'getPendingRequest', 'putCompanyRequest', 'useCompanyRequest', 'logBootstrap', 'countInviteFails'].includes(k)));
    const { boot } = setup({ adapter: old });
    const a = mem.addUser('a@example.test', 'pw');
    await mem.createCompany({ id: 'co_old', name: {}, settings: {} });
    await mem.upsertMember({ company_id: 'co_old', user_id: a.id, role: 'admin' });
    assert.deepEqual((await boot(a, 'co_old')).body, { ok: true, existing: true });
    const r = await boot(a, 'co_new', { invite: 'ANY' });
    assert.deepEqual([r.status, r.body.error], [503, 'bootstrap-unavailable']);
    assert.equal(mem.company('co_new'), undefined);
  });
});

describe('bootstrap gate (SQL migration on Postgres)', () => {
  test('codes are stored as hashes, used atomically, and nobody but the server and the owner can see these tables', async () => {
    const db = new PGlite();
    const U = '11111111-1111-1111-1111-111111111111';
    await db.exec(`create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
      create schema auth; create table auth.users (id uuid primary key, email text);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      grant usage on schema auth to anon, authenticated, service_role; grant execute on function auth.uid() to anon, authenticated, service_role;
      insert into auth.users values ('${U}', 'u@example.test');`);
    const files = readdirSync(path.join(root, 'supabase/migrations')).filter((f) => f.endsWith('.sql')).sort();
    const mine = files.find((f) => f.includes('ops_bootstrap_gate'));
    assert.ok(mine);
    for (const f of files.slice(0, files.indexOf(mine))) await db.exec(readFileSync(path.join(root, 'supabase/migrations', f), 'utf8'));
    await db.exec(`grant usage on schema public to anon, authenticated, service_role;
      insert into ops_companies (id, name, created_by) values ('co_old', '{"en":"Old"}', '${U}');`);
    const policies = async () => (await db.query('select tablename, policyname, cmd, qual from pg_policies order by 1, 2')).rows;
    const before = await policies();
    const companiesBefore = (await db.query('select * from ops_companies')).rows;
    const sql = readFileSync(path.join(root, 'supabase/migrations', mine), 'utf8');
    await db.exec(sql); await db.exec(sql); // re-runnable
    assert.deepEqual(await policies(), before, 'no policy added, changed or removed');
    assert.deepEqual((await db.query('select * from ops_companies')).rows, companiesBefore, 'existing companies untouched');
    for (const t of ['ops_company_invites', 'ops_company_requests', 'ops_bootstrap_log']) {
      assert.equal((await db.query(`select relrowsecurity from pg_class where relname = $1`, [t])).rows[0].relrowsecurity, true, `${t}: RLS on`);
    }

    // owner makes a code: shown once, only its hash stored, and it matches what ops-admin computes
    const code = (await db.query('select public.ops_invite_new(1, 14, $1) as c', ['for a test'])).rows[0].c;
    assert.match(code, /^[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$/);
    const row = (await db.query('select * from ops_company_invites')).rows[0];
    assert.equal(row.code_hash, await inviteHashOf(code));
    assert.equal(JSON.stringify(row).includes(code.replace(/-/g, '')), false, 'the code itself is not stored');
    const take = async (h) => (await db.query('select public.ops_invite_take($1, $2) as r', [h, U])).rows[0].r;
    assert.match(await take(row.code_hash), /^ok:[0-9a-f-]{36}$/);
    assert.equal(await take(row.code_hash), 'used-up');
    assert.equal(await take(await inviteHashOf('NOPE')), 'invalid');
    const exp = (await db.query('select public.ops_invite_new(5, 0) as c')).rows[0].c;
    assert.equal(await take(await inviteHashOf(exp)), 'expired');
    const rev = (await db.query('select public.ops_invite_new(5, 14) as c')).rows[0].c;
    await db.query('update ops_company_invites set revoked = true where code_hash = $1', [await inviteHashOf(rev)]);
    assert.equal(await take(await inviteHashOf(rev)), 'revoked');
    // parallel tries on a 1-use code: exactly one wins
    const one = (await db.query('select public.ops_invite_new(1, 14) as c')).rows[0].c, h1 = await inviteHashOf(one);
    const results = await Promise.all([take(h1), take(h1), take(h1)]);
    assert.equal(results.filter((x) => x.startsWith('ok:')).length, 1);

    // requests: owner approves / refuses; only pending ones change
    const rq = (await db.query(`insert into ops_company_requests (user_id, email, company_id) values ('${U}', 'u@example.test', 'co_n') returning id`)).rows[0].id;
    assert.equal((await db.query('select public.ops_request_decide($1, true) as r', [rq])).rows[0].r, 'approved');
    assert.equal((await db.query('select public.ops_request_decide($1, false) as r', [rq])).rows[0].r, 'not-pending');
    await assert.rejects(db.query(`insert into ops_company_requests (user_id, company_id) values ('${U}', 'co_n')`), /duplicate|unique/);
    await db.query(`insert into ops_bootstrap_log (user_id, company_id, outcome, reason) values ('${U}', 'co_n', 'refused', 'invite-invalid')`);

    // devices (anon / signed-in users) can read nothing here and run none of the owner tools
    for (const role of ['anon', 'authenticated']) {
      await db.exec(`set role ${role}; select set_config('request.jwt.claim.sub', '${U}', false);`);
      for (const t of ['ops_company_invites', 'ops_company_requests', 'ops_bootstrap_log']) {
        await assert.rejects(db.query(`select * from public.${t}`), /permission denied/, `${role} reads ${t}`);
        await assert.rejects(db.query(`insert into public.${t} default values`), /permission denied|null value/, `${role} writes ${t}`);
      }
      for (const f of ["public.ops_invite_new()", "public.ops_invite_take('x', null)", "public.ops_request_decide(gen_random_uuid(), true)"]) {
        await assert.rejects(db.query(`select ${f}`), /permission denied/, `${role} runs ${f}`);
      }
      await db.exec('reset role');
    }
    // the server key can use the code function and the tables
    await db.exec('set role service_role');
    assert.equal(await take(await inviteHashOf('NOPE')), 'invalid');
    assert.ok((await db.query('select count(*)::int as n from public.ops_bootstrap_log')).rows[0].n >= 1);
    await db.exec('reset role');
  });
});
