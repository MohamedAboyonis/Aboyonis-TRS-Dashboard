// End-to-end health check through the public HTTPS address (the same path phones use), run in the toolbox container.
// It makes a throw-away company with two throw-away accounts (an administrator and a technician), then checks:
//   auth      — password sign-in returns a session token
//   ops-sync  — the function answers a signed-in member and stores a change
//   realtime  — the administrator's private room receives the change signal live (ops_rt_read lets him in)
//   rls       — the technician is refused the administrator's room (ops_rt_read keeps him out)
// Everything it made is deleted at the end, whatever the result. Prints PASS / FAIL per step; exit code 1 on any FAIL.
import { randomBytes } from 'node:crypto';

const PUB = process.env.PUBLIC_URL || `https://${process.env.SITE_DOMAIN}`;
const INT = 'http://kong:8000';
const ANON = process.env.ANON_KEY, SVC = process.env.SERVICE_ROLE_KEY;
const tag = `hc_${randomBytes(4).toString('hex')}`;
const cid = `zz-${tag}`;
const results = [];
const step = async (name, fn) => {
  const t0 = Date.now();
  try { const note = await fn(); results.push({ name, ok: true }); console.log(`PASS  ${name}${note ? ` — ${note}` : ''} (${Date.now() - t0} ms)`); return true; }
  catch (e) { results.push({ name, ok: false }); console.log(`FAIL  ${name} — ${e.message || e}`); return false; }
};
const svc = { apikey: SVC, Authorization: `Bearer ${SVC}`, 'Content-Type': 'application/json' };
async function req(url, opts = {}) {
  const res = await fetch(url, opts);
  const text = await res.text();
  let body; try { body = text ? JSON.parse(text) : null; } catch { body = text; }
  return { status: res.status, body };
}
const must = (r, what) => { if (r.status >= 300) throw new Error(`${what}: HTTP ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`); return r.body; };

const users = [];
async function makeUser(role, empId) {
  const email = `${tag}-${role}@health.invalid`, password = `${randomBytes(12).toString('hex')}Aa1!`;
  const u = must(await req(`${INT}/auth/v1/admin/users`, { method: 'POST', headers: svc, body: JSON.stringify({ email, password, email_confirm: true }) }), 'create account');
  users.push(u.id);
  must(await req(`${INT}/rest/v1/ops_members`, { method: 'POST', headers: svc, body: JSON.stringify({ company_id: cid, user_id: u.id, role, dept: 'mgmt', emp_id: empId, display_name: `${tag} ${role}` }) }), 'add member');
  return { id: u.id, email, password };
}
function room(token, topic) { // join one private room; resolves { joined, wait(ms) → first 'sig' broadcast }
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${PUB.replace(/^https/, 'wss')}/realtime/v1/websocket?apikey=${encodeURIComponent(ANON)}&vsn=2.0.0`);
    const sigs = []; let waiter = null;
    const timer = setTimeout(() => { ws.close(); reject(new Error('no join reply within 10 s')); }, 10000);
    ws.onerror = () => { clearTimeout(timer); reject(new Error('websocket error')); };
    ws.onopen = () => ws.send(JSON.stringify(['1', '1', `realtime:${topic}`, 'phx_join', { config: { broadcast: { ack: false, self: false }, presence: { key: '', enabled: false }, postgres_changes: [], private: true }, access_token: token }]));
    ws.onmessage = (m) => {
      const [, r, , event, payload] = JSON.parse(m.data);
      if (event === 'phx_reply' && r === '1') {
        clearTimeout(timer);
        resolve({
          joined: payload?.status === 'ok', reason: JSON.stringify(payload?.response || {}).slice(0, 160), close: () => ws.close(),
          wait: (ms) => new Promise((res2, rej2) => { if (sigs.length) return res2(sigs[0]); const t = setTimeout(() => rej2(new Error(`no signal within ${ms} ms`)), ms); waiter = (s) => { clearTimeout(t); res2(s); }; }),
        });
      }
      if (event === 'broadcast' && payload?.event === 'sig') { sigs.push(payload.payload); waiter?.(payload.payload); }
    };
  });
}
const signIn = async (u) => must(await req(`${PUB}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: ANON, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: u.email, password: u.password }) }), 'sign-in').access_token;

let admin, tech, adminTok, techTok, live;
try {
  await step('https: app page served', async () => { const r = await fetch(`${PUB}/ops.html`); if (!r.ok) throw new Error(`HTTP ${r.status}`); const h = await r.text(); if (h.includes(SVC)) throw new Error('service key found in ops.html!'); return 'ops.html'; });
  await step('https: internal APIs closed to devices', async () => {
    for (const p of ['/rest/v1/ops_pins', '/realtime/v1/api/broadcast', '/auth/v1/admin/users']) { const r = await fetch(`${PUB}${p}`, { headers: { apikey: ANON } }); if (r.status !== 403) throw new Error(`${p} answered ${r.status}`); }
    return '/rest, /realtime api, /auth admin → 403';
  });
  await step('auth: service up', async () => { must(await req(`${PUB}/auth/v1/health`, { headers: { apikey: ANON } }), 'health'); });
  must(await req(`${INT}/rest/v1/ops_companies`, { method: 'POST', headers: svc, body: JSON.stringify({ id: cid, name: { en: 'health check' }, settings: { teams: {} } }) }), 'health company');
  admin = await makeUser('admin', null);
  tech = await makeUser('tech', `${tag}_t`);
  await step('auth: sign-in with password', async () => { adminTok = await signIn(admin); techTok = await signIn(tech); return 'session tokens issued'; });
  await step('ops-sync: signed-in call', async () => {
    const b = must(await req(`${PUB}/functions/v1/ops-sync`, { method: 'POST', headers: { apikey: ANON, Authorization: `Bearer ${adminTok}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ companyId: cid, deviceId: 'health', since: null, actions: [] }) }), 'ops-sync');
    if (!b.ok || b.role !== 'admin') throw new Error(`unexpected reply ${JSON.stringify(b).slice(0, 160)}`);
    return `role ${b.role}, rooms ${b.rooms.join(' ')}`;
  });
  await step('realtime: join private room (ops_rt_read allows admin)', async () => { live = await room(adminTok, `ops:${cid}:all`); if (!live.joined) throw new Error(`refused ${live.reason}`); });
  await step('realtime: change arrives live', async () => {
    const t0 = Date.now();
    const b = must(await req(`${PUB}/functions/v1/ops-sync`, { method: 'POST', headers: { apikey: ANON, Authorization: `Bearer ${adminTok}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ companyId: cid, deviceId: 'health-2', since: 0, actions: [{ id: `${tag}_a1`, type: 'job/save', payload: { id: `${tag}_job`, crew: [] }, at: new Date().toISOString(), by: 'health' }] }) }), 'ops-sync write');
    if (!b.accepted?.includes(`${tag}_a1`)) throw new Error(`change not accepted ${JSON.stringify(b.rejected)}`);
    const sig = await live.wait(8000);
    const s = sig.signals?.[0];
    if (s?.action !== 'job/save') throw new Error(`unexpected signal ${JSON.stringify(sig).slice(0, 160)}`);
    return `signal in ${Date.now() - t0} ms`;
  });
  await step('realtime: technician refused the admin room (RLS)', async () => { const r = await room(techTok, `ops:${cid}:all`); r.close(); if (r.joined) throw new Error('technician was let in'); return 'refused as expected'; });
  await step('realtime: technician joins his own room', async () => { const r = await room(techTok, `ops:${cid}:emp:${tag}_t`); r.close(); if (!r.joined) throw new Error(`refused ${r.reason}`); });
} catch (e) {
  results.push({ name: 'setup', ok: false });
  console.log(`FAIL  setup — ${e.message || e}`);
} finally {
  live?.close();
  try { await req(`${INT}/rest/v1/ops_companies?id=eq.${cid}`, { method: 'DELETE', headers: svc }); } catch { /* reported below */ }
  for (const id of users) { try { await req(`${INT}/auth/v1/admin/users/${id}`, { method: 'DELETE', headers: svc }); } catch { /* ignore */ } }
}
const bad = results.filter((r) => !r.ok).length;
console.log(bad ? `\nRESULT: FAIL (${bad} of ${results.length} checks failed)` : `\nRESULT: PASS (${results.length} checks)`);
process.exit(bad ? 1 : 0);
