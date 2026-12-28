-- "Request the full version" from the public demo. Additive and re-runnable: two new tables and one function; no
-- existing table, row, policy or function is changed.
-- Only the ops-lead Edge Function (service key) writes here, and only the owner reads (Supabase dashboard / SQL
-- editor): RLS is on with no policies and anon / authenticated have no rights, so no device or signed-in user can
-- read, add, change or delete a request.
--   ops_leads       one row per accepted request (cleaned by ops-lead; ip_hash = SHA-256 of a secret salt and the
--                   caller's address, never the address itself)
--   ops_lead_hits   one row per try, for the per-connection limit; rows older than one day are deleted as new ones come
-- Owner:  select created_at, name, company, email, phone, team_size, industry, message, status from public.ops_leads order by created_at desc;
--         update public.ops_leads set status = 'contacted' where id = '…';

create table if not exists public.ops_leads (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  name text not null check (char_length(name) between 2 and 80),
  company text not null check (char_length(company) between 2 and 121),
  email text not null check (char_length(email) <= 120 and email like '%@%'),
  phone text check (phone is null or char_length(phone) <= 20),
  team_size text not null check (team_size in ('1-10', '11-50', '51-200', '200+')),
  industry text not null check (industry ~ '^[a-z][a-z0-9-]{1,39}$'),
  message text check (message is null or char_length(message) <= 1001),
  lang text not null default 'ar' check (lang in ('ar', 'en')),
  source text not null default 'demo' check (char_length(source) <= 20),
  ip_hash text check (ip_hash is null or ip_hash ~ '^[0-9a-f]{64}$'),
  status text not null default 'new' check (status in ('new', 'contacted', 'converted', 'closed', 'spam'))
);
create index if not exists ops_leads_email_at on public.ops_leads (email, created_at desc);
alter table public.ops_leads enable row level security;
revoke all on table public.ops_leads from public, anon, authenticated;
grant select, insert on table public.ops_leads to service_role;

create table if not exists public.ops_lead_hits (
  id bigserial primary key,
  ip_hash text not null check (ip_hash ~ '^[0-9a-f]{64}$'),
  at timestamptz not null default now()
);
create index if not exists ops_lead_hits_ip_at on public.ops_lead_hits (ip_hash, at desc);
alter table public.ops_lead_hits enable row level security;
revoke all on table public.ops_lead_hits from public, anon, authenticated;

-- One try from a connection: recorded, old tries removed, and the number of tries in the last hour returned (atomic).
create or replace function public.ops_lead_hit(p_ip_hash text) returns integer
language plpgsql volatile security definer set search_path = public as $$
declare n integer;
begin
  if p_ip_hash !~ '^[0-9a-f]{64}$' then raise exception 'bad hash'; end if;
  perform pg_advisory_xact_lock(hashtext(p_ip_hash));
  delete from public.ops_lead_hits where at < now() - interval '1 day';
  insert into public.ops_lead_hits (ip_hash) values (p_ip_hash);
  select count(*) into n from public.ops_lead_hits where ip_hash = p_ip_hash and at > now() - interval '1 hour';
  return n;
end $$;
revoke all on function public.ops_lead_hit(text) from public, anon, authenticated;
grant execute on function public.ops_lead_hit(text) to service_role;
