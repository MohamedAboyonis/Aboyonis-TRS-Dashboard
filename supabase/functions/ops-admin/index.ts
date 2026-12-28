// Supabase Edge Function: POST /functions/v1/ops-admin — me / bootstrap / members / invite / remove.
import { handleAdmin } from '../_shared/handler.js';
import { pgAdapter } from '../_shared/pg-adapter.js';

const db = pgAdapter();
// New companies per user (invite code or owner approval still needed): OPS_MAX_COMPANIES_PER_USER, default 1.
const maxCompanies = Number(Deno.env.get('OPS_MAX_COMPANIES_PER_USER') ?? '') || 1;
Deno.serve((req: Request) => handleAdmin(db, req, { maxCompanies }));
