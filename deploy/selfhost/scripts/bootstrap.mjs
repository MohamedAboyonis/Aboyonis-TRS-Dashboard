// First company and first administrator (run by init.sh inside the toolbox container, on the server's internal
// network; it uses the service key, which never leaves the server).
// The administrator is an "office" account: employee number + a one-time password printed once by init.sh.
// ops_pins.must_change = true, so the app asks for a new password at the first sign-in (same flow as ops-admin).
// Re-running is safe: an existing company or administrator is left as it is (no new password).
import { createHash, randomBytes } from 'node:crypto';

const API = 'http://kong:8000';
const KEY = process.env.SERVICE_ROLE_KEY;
const [cid, nameEn, nameAr, empNo, adminName] = process.argv.slice(2);
if (!KEY || !/^[\w-]{2,64}$/.test(cid || '') || !/^[\w.-]{1,40}$/.test(empNo || '')) {
  console.error('usage: bootstrap.mjs <companyId> <nameEn> <nameAr> <adminEmpNo> <adminName>');
  process.exit(2);
}
const H = { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' };
async function call(path, { method = 'GET', body, prefer } = {}) {
  const res = await fetch(`${API}${path}`, { method, headers: { ...H, ...(prefer ? { Prefer: prefer } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}
const sha = (s) => createHash('sha256').update(s).digest('hex');
const hex = (n) => randomBytes(n).toString('hex');
const ALNUM = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
const tempPassword = () => Array.from(randomBytes(14), (b) => ALNUM[b % ALNUM.length]).join('');

const empId = `emp_${empNo}`;
const email = `pin-${sha(`${cid}\n${empId}`).slice(0, 32)}@ops-pin.example.com`; // same as pinEmail() in sync-logic.js
const out = { company: 'exists', admin: 'exists', empNo, password: null };

// 1. company (with the join key used by the sign-in link / QR)
const co = await call(`/rest/v1/ops_companies?id=eq.${cid}&select=id,settings`);
if (!co.length) {
  await call('/rest/v1/ops_companies', { method: 'POST', body: { id: cid, name: { en: nameEn, ar: nameAr }, settings: { techWindowDays: 2, joinKey: hex(16) } } });
  out.company = 'created';
} else if (!co[0].settings?.joinKey) {
  await call(`/rest/v1/ops_companies?id=eq.${cid}`, { method: 'PATCH', body: { settings: { ...co[0].settings, joinKey: hex(16) } } });
}

// 2. administrator account
const pin = await call(`/rest/v1/ops_pins?company_id=eq.${cid}&emp_id=eq.${empId}&select=user_id`);
if (!pin.length) {
  let uid;
  const r = await fetch(`${API}/auth/v1/admin/users`, { method: 'POST', headers: H, body: JSON.stringify({ email, password: `${hex(24)}Aa1!`, email_confirm: true }) });
  const j = await r.json();
  if (r.ok) uid = j.id;
  else {
    const list = await call(`/auth/v1/admin/users?per_page=1000`);
    uid = (list.users || []).find((u) => u.email === email)?.id;
    if (!uid) throw new Error(`could not create the administrator account: ${JSON.stringify(j)}`);
  }
  await call('/rest/v1/ops_members', { method: 'POST', prefer: 'resolution=merge-duplicates', body: { company_id: cid, user_id: uid, role: 'admin', dept: 'mgmt', emp_id: empId, display_name: adminName, email: null } });
  const password = tempPassword();
  const salt = hex(6);
  await call('/rest/v1/ops_pins', { method: 'POST', body: { company_id: cid, emp_id: empId, user_id: uid, emp_no: empNo, name: { en: adminName, ar: adminName }, pin_hash: `p1$${salt}$${sha(`${salt}:${password}`)}`, fails: 0, must_change: true } });
  await call(`/rest/v1/ops_companies?id=eq.${cid}`, { method: 'PATCH', body: { created_by: uid } });
  Object.assign(out, { admin: 'created', password });
}
console.log(JSON.stringify(out));
