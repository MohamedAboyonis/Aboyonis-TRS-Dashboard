-- Industry packs: each company's field of work (ops/src/industries/<id>.json), e.g. 'oil-gas', 'construction',
-- 'facility', 'generic', plus an optional speciality (e.g. 'trs', 'drilling').
-- Additive and re-runnable: two new columns on ops_companies; no row, policy or function is changed.
-- Every company that exists today gets 'oil-gas' through the column default: that is the app's own vocabulary, so
-- nothing changes for them. RLS is unchanged: only the ops-sync / ops-admin Edge Functions (service key) write here,
-- and they store the field only from an admin's company save (company/save is admin-only in sync-logic.js).
-- Permissions never depend on the industry: it only changes words, menu pages and starting lists in the app.

alter table public.ops_companies add column if not exists industry text not null default 'oil-gas';
alter table public.ops_companies add column if not exists sub_industry text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'ops_companies_industry_format') then
    alter table public.ops_companies add constraint ops_companies_industry_format
      check (industry ~ '^[a-z][a-z0-9-]{1,39}$' and (sub_industry is null or sub_industry ~ '^[a-z][a-z0-9-]{1,39}$'));
  end if;
end $$;

comment on column public.ops_companies.industry is 'Industry pack id (ops/src/industries). Default oil-gas = existing companies, unchanged.';
comment on column public.ops_companies.sub_industry is 'Optional speciality inside the industry pack (e.g. trs, drilling).';
