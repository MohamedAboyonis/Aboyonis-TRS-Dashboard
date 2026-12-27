// Supabase Edge Function: POST /functions/v1/ops-lead — "Request the full version" from the public demo.
// Server settings (Edge Function secrets, never in the page): TURNSTILE_SECRET (Cloudflare Turnstile secret key),
// LEAD_SALT (any long random text, used to hash the caller's address). Without both, every request is refused.
// Deploy with verify_jwt = false (the demo has no account; the CAPTCHA and the limits protect it).
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import { handleLead, turnstileVerify } from '../_shared/lead.js';

const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } });
const must = ({ data, error }: { data: unknown; error: { message: string } | null }) => { if (error) throw new Error(error.message); return data; };
const db = {
  hit: async (ipHash: string) => Number(must(await sb.rpc('ops_lead_hit', { p_ip_hash: ipHash }))),
  async leadsByEmail(email: string, since: string) {
    const { count, error } = await sb.from('ops_leads').select('id', { count: 'exact', head: true }).eq('email', email).gte('created_at', since);
    if (error) throw new Error(error.message);
    return count ?? 0;
  },
  insertLead: async (row: Record<string, unknown>) => must(await sb.from('ops_leads').insert(row)),
};
const secret = Deno.env.get('TURNSTILE_SECRET') || '';
const salt = Deno.env.get('LEAD_SALT') || '';
const INDUSTRIES = ['oil-gas', 'construction', 'facility', 'generic']; // ops/src/industries/*.json ids
Deno.serve(async (req: Request) => {
  try {
    return await handleLead(db, req, { secret, salt, industries: INDUSTRIES, verify: ({ token, ip }: { token: string; ip: string }) => turnstileVerify({ secret, token, ip }) });
  } catch {
    return new Response(JSON.stringify({ error: 'send' }), { status: 500, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' } });
  }
});
