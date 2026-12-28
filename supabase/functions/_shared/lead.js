// "Request the full version" (public demo): one Edge Function, ops-lead, stores a request in ops_leads.
// Pure JS (Deno in Supabase, Node in tests). Storage and the CAPTCHA check are passed in, so the same code is tested.
//
// Order of checks (cheap first, nothing stored until all pass):
//   POST only · body at most 8 KB · JSON · hidden "website" field empty (bots: answered ok, nothing stored)
//   · fields cleaned and checked · at most HITS_PER_HOUR tries per connection (hashed IP) and LEADS_PER_DAY per email
//   · Cloudflare Turnstile token valid · stored.
// Without the server settings TURNSTILE_SECRET and LEAD_SALT the function refuses every request (fails closed).

export const LEAD_TEAM = ['1-10', '11-50', '51-200', '200+'];
export const LEAD_LANGS = ['ar', 'en'];
export const HITS_PER_HOUR = 5;
export const LEADS_PER_DAY = 3; // per email
export const MAX_BODY = 8192;
const IND_RE = /^[a-z][a-z0-9-]{1,39}$/;

export const LEAD_CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Max-Age': '86400',
};
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { ...LEAD_CORS, 'Content-Type': 'application/json; charset=utf-8' } });

/** One line of text: no control characters, no < or >, single spaces, at most n characters. */
export const cleanLine = (x, n) => String(x ?? '').replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
/** A message: line breaks kept, other control characters and < > removed. */
export const cleanText = (x, n) => String(x ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f<>]/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, n);
/** Text that a spreadsheet would read as a formula gets a leading apostrophe (CSV export of the table). */
const noFormula = (s) => (/^[=+\-@\t]/.test(s) ? `'${s}` : s);

/** The cleaned lead, or { error: 'invalid', fields: [...] }. */
export function checkLead(b, industries = null) {
  const lead = {
    name: noFormula(cleanLine(b?.name, 80)), company: noFormula(cleanLine(b?.company, 120)), email: cleanLine(b?.email, 120).toLowerCase(),
    phone: cleanLine(b?.phone, 20), team_size: String(b?.teamSize ?? ''), industry: String(b?.industry ?? ''),
    message: noFormula(cleanText(b?.message, 1000)), lang: LEAD_LANGS.includes(b?.lang) ? b.lang : 'ar', source: cleanLine(b?.source, 20) || 'demo',
  };
  const bad = [];
  if (lead.name.length < 2) bad.push('name');
  if (lead.company.length < 2) bad.push('company');
  if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(lead.email)) bad.push('email');
  if (lead.phone && !/^\+?[0-9 ()-]{6,20}$/.test(lead.phone)) bad.push('phone');
  if (!LEAD_TEAM.includes(lead.team_size)) bad.push('teamSize');
  if (!IND_RE.test(lead.industry) || (industries && !industries.includes(lead.industry))) bad.push('industry');
  if (b?.consent === false) bad.push('consent');
  return bad.length ? { error: 'invalid', fields: bad } : { lead };
}

const hex = (buf) => [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, '0')).join('');
export const sha256 = async (s) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
/** The caller's address as Supabase's gateway passes it (first x-forwarded-for entry). Never stored as is. */
export const clientIp = (req) => String(req.headers.get('cf-connecting-ip') || req.headers.get('x-forwarded-for') || req.headers.get('x-real-ip') || '').split(',')[0].trim().slice(0, 64) || 'unknown';

/** Cloudflare Turnstile server check. */
export async function turnstileVerify({ secret, token, ip, fetchImpl = fetch }) {
  const form = new URLSearchParams({ secret, response: token, ...(ip && ip !== 'unknown' ? { remoteip: ip } : {}) });
  const res = await fetchImpl('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: form });
  if (!res.ok) return false;
  const j = await res.json().catch(() => ({}));
  return j.success === true;
}

/**
 * db: { hit(ipHash) → tries from this connection in the last hour (this one included) · leadsByEmail(email, sinceIso) → n · insertLead(row) }
 * env: { secret, salt } · verify({ token, ip }) → boolean
 */
export async function handleLead(db, req, { secret, salt, verify, industries = null, now = () => new Date() } = {}) {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: LEAD_CORS });
  if (req.method !== 'POST') return json(405, { error: 'method' });
  if (!secret || !salt) return json(503, { error: 'unavailable' });
  const raw = await req.text().catch(() => '');
  if (raw.length > MAX_BODY) return json(413, { error: 'too-large' });
  let b;
  try { b = JSON.parse(raw); } catch { return json(400, { error: 'invalid' }); }
  if (!b || typeof b !== 'object' || Array.isArray(b)) return json(400, { error: 'invalid' });
  if (b.website) return json(200, { ok: true }); // the hidden field: a bot. Nothing is stored.
  const ipHash = await sha256(`${salt}|${clientIp(req)}`);
  if ((await db.hit(ipHash)) > HITS_PER_HOUR) return json(429, { error: 'rate' }); // counted before anything else is checked
  const c = checkLead(b, industries);
  if (c.error) return json(400, c);
  const token = typeof b.token === 'string' ? b.token.slice(0, 2048) : '';
  if (!token || !(await verify({ token, ip: clientIp(req) }))) return json(403, { error: 'captcha' });
  if ((await db.leadsByEmail(c.lead.email, new Date(now().getTime() - 86400000).toISOString())) >= LEADS_PER_DAY) return json(429, { error: 'rate' });
  await db.insertLead({ ...c.lead, ip_hash: ipHash });
  return json(200, { ok: true });
}
