-- Who may create a new company (ops-admin action "bootstrap"). Additive and re-runnable: three new tables and three
-- functions; no existing table, row, policy or function is changed, so companies that exist today work as before.
--
-- A new company needs either
--   · a company invite code from the owner (ops_company_invites: only its SHA-256 is stored, never the code), or
--   · the owner's approval of a request (ops_company_requests: made automatically on the first try without a code),
-- and each user may create at most N companies (the ops-admin setting OPS_MAX_COMPANIES_PER_USER, default 1;
-- an approval can allow one more with over_limit). Every try, allowed or refused, is written to ops_bootstrap_log.
-- Only the Edge Functions (service key) and the owner (SQL editor) read or write these tables: RLS is on and there
-- are no policies, so devices (anon / authenticated) can never read a code hash, a request or the log.
--
-- Owner, in the Supabase SQL editor:
--   select public.ops_invite_new();                    -- one code, 1 use, valid 14 days (the code is shown once)
--   select public.ops_invite_new(3, 30, 'note');       -- 3 uses, valid 30 days
--   update public.ops_company_invites set revoked = true where id = '…';               -- revoke a code
--   select id, email, company_id, status, created_at from public.ops_company_requests order by created_at desc;
--   select public.ops_request_decide('<request id>', true);         -- approve (false = refuse)
--   select public.ops_request_decide('<request id>', true, true);   -- approve beyond the per-user limit
--   select * from public.ops_bootstrap_log order by at desc limit 50;

create table if not exists public.ops_company_invites (
  id uuid primary key default gen_random_uuid(),
  code_hash text not null unique check (code_hash ~ '^[0-9a-f]{64}$'),
  note text,
  max_uses integer not null default 1 check (max_uses > 0),
  uses integer not null default 0 check (uses >= 0),
  expires_at timestamptz,
  revoked boolean not null default false,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  last_used_by uuid
);
alter table public.ops_company_invites enable row level security;
revoke all on table public.ops_company_invites from public, anon, authenticated;
grant select, insert, update, delete on table public.ops_company_invites to service_role;

create table if not exists public.ops_company_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  email text,
  company_id text not null,
  company_name jsonb not null default '{}'::jsonb,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'used')),
  over_limit boolean not null default false,
  note text,
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  used_at timestamptz,
  unique (user_id, company_id)
);
alter table public.ops_company_requests enable row level security;
revoke all on table public.ops_company_requests from public, anon, authenticated;
grant select, insert, update, delete on table public.ops_company_requests to service_role;

create table if not exists public.ops_bootstrap_log (
  id bigserial primary key,
  at timestamptz not null default now(),
  user_id uuid,
  email text,
  company_id text,
  outcome text not null,          -- created · existing · refused
  reason text,                    -- invite · approved · company-exists · company-limit · invite-invalid · …
  invite_id uuid,
  request_id uuid
);
create index if not exists ops_bootstrap_log_user_at on public.ops_bootstrap_log (user_id, at desc);
alter table public.ops_bootstrap_log enable row level security;
revoke all on table public.ops_bootstrap_log from public, anon, authenticated;
grant select, insert on table public.ops_bootstrap_log to service_role;
grant usage on sequence public.ops_bootstrap_log_id_seq to service_role;

-- Use one invite code (by its hash), atomically: parallel tries can never use a code more often than max_uses.
-- Returns ok:<invite id> · invalid · revoked · expired · used-up.
create or replace function public.ops_invite_take(p_hash text, p_user uuid) returns text
language plpgsql volatile security definer set search_path = public as $$
declare r public.ops_company_invites;
begin
  update public.ops_company_invites set uses = uses + 1, last_used_at = now(), last_used_by = p_user
  where code_hash = p_hash and not revoked and (expires_at is null or expires_at > now()) and uses < max_uses
  returning * into r;
  if found then return 'ok:' || r.id; end if;
  select * into r from public.ops_company_invites where code_hash = p_hash;
  if not found then return 'invalid'; end if;
  if r.revoked then return 'revoked'; end if;
  if r.expires_at is not null and r.expires_at <= now() then return 'expired'; end if;
  return 'used-up';
end $$;
revoke all on function public.ops_invite_take(text, uuid) from public, anon, authenticated;
grant execute on function public.ops_invite_take(text, uuid) to service_role;

-- Owner: a new invite code. The code (16 letters/digits in 4 groups) is returned once and only its hash is kept.
-- The hash is of the code in capitals without dashes or spaces, the same as ops-admin computes (sync-logic.js).
create or replace function public.ops_invite_new(p_max_uses integer default 1, p_days integer default 14, p_note text default null)
returns text language plpgsql volatile security definer set search_path = public as $$
declare raw text := upper(substr(replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''), 1, 16));
begin
  insert into public.ops_company_invites (code_hash, note, max_uses, expires_at)
  values (encode(sha256(convert_to(raw, 'UTF8')), 'hex'), p_note, greatest(coalesce(p_max_uses, 1), 1),
          case when p_days is null then null else now() + make_interval(days => p_days) end);
  return substr(raw, 1, 4) || '-' || substr(raw, 5, 4) || '-' || substr(raw, 9, 4) || '-' || substr(raw, 13, 4);
end $$;
revoke all on function public.ops_invite_new(integer, integer, text) from public, anon, authenticated;

-- Owner: approve (true) or refuse (false) a pending request; p_over_limit lets that user pass the per-user limit once.
create or replace function public.ops_request_decide(p_id uuid, p_approve boolean, p_over_limit boolean default false, p_note text default null)
returns text language plpgsql volatile security definer set search_path = public as $$
begin
  update public.ops_company_requests
  set status = case when p_approve then 'approved' else 'rejected' end, over_limit = coalesce(p_over_limit, false),
      note = coalesce(p_note, note), decided_at = now()
  where id = p_id and status = 'pending';
  if not found then return 'not-pending'; end if;
  return case when p_approve then 'approved' else 'rejected' end;
end $$;
revoke all on function public.ops_request_decide(uuid, boolean, boolean, text) from public, anon, authenticated;
