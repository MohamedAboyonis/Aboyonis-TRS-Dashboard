#!/usr/bin/env bash
# Apply the app's database migrations (../../supabase/migrations/*.sql) in file-name order, each once, each in
# its own transaction. Applied files are recorded in selfhost.migrations (name + sha256). Then check that the
# objects the app relies on exist exactly as the migrations define them (Realtime policies, PIN and alert tables, RLS).
#   ./scripts/migrate.sh            apply what is new, then verify
#   ./scripts/migrate.sh --verify   only verify
source "$(dirname "$0")/lib.sh"
MIG="$REPO/supabase/migrations"
[[ -d "$MIG" ]] || die "no migrations folder at $MIG"

# Realtime creates its own tables (realtime.messages) when it starts. The Realtime migration adds its policies
# only if that table exists, so wait for it.
for i in $(seq 1 90); do
  [[ "$(psql_val "select to_regclass('realtime.messages') is not null and to_regclass('auth.users') is not null")" == t ]] && break
  ((i == 90)) && die "realtime.messages / auth.users missing after 3 min — check: docker compose logs realtime auth"
  sleep 2
done

psql_su -c "create schema if not exists selfhost; revoke all on schema selfhost from public;
  create table if not exists selfhost.migrations (name text primary key, sha256 text not null, applied_at timestamptz not null default now());" >/dev/null

if [[ "${1:-}" != "--verify" ]]; then
  n=0
  for f in $(ls "$MIG"/*.sql | sort); do
    name=$(basename "$f"); sum=$(sha256sum "$f" | cut -d' ' -f1)
    old=$(psql_val "select sha256 from selfhost.migrations where name = '$name'")
    if [[ -n "$old" ]]; then
      [[ "$old" == "$sum" ]] || warn "$name changed after it was applied (not re-applied; migrations are additive — add a new file instead)"
      continue
    fi
    info "applying $name"
    { echo "begin;"; cat "$f"; echo; echo "insert into selfhost.migrations(name, sha256) values ('$name', '$sum');"; echo "commit;"; } | psql_su >/dev/null \
      || die "$name failed — nothing of it was applied (transaction rolled back)"
    n=$((n + 1))
  done
  ok "migrations: $n new, $(psql_val 'select count(*) from selfhost.migrations') applied in total"
  # Only private (RLS-checked) Realtime channels: the same as turning off "Allow public access" on Supabase Cloud.
  if [[ "$(psql_val "select count(*) from information_schema.columns where table_schema='_realtime' and table_name='tenants' and column_name='private_only'")" == 1 ]]; then
    psql_su -c "update _realtime.tenants set private_only = true where external_id = 'realtime-dev' and private_only is distinct from true" >/dev/null
    ok "Realtime: private channels only"
  else
    warn "this Realtime version has no private_only setting; public channels carry no app data, but check after upgrades"
  fi
fi

# ---- verify
fail=0
check() { if [[ "$(psql_val "$2")" == t ]]; then ok "$1"; else warn "MISSING: $1"; fail=1; fi; }
check "policy ops_rt_read on realtime.messages" "select exists(select 1 from pg_policies where schemaname='realtime' and tablename='messages' and policyname='ops_rt_read')"
check "policy ops_rt_send on realtime.messages" "select exists(select 1 from pg_policies where schemaname='realtime' and tablename='messages' and policyname='ops_rt_send')"
check "function ops_rt_can" "select to_regprocedure('public.ops_rt_can(text,boolean)') is not null"
check "table ops_pins (RLS on, no policies)" "select relrowsecurity and not exists(select 1 from pg_policies where tablename='ops_pins') from pg_class where oid='public.ops_pins'::regclass"
check "tables ops_alerts + ops_alert_states (RLS on)" "select bool_and(relrowsecurity) and count(*)=2 from pg_class where oid in ('public.ops_alerts'::regclass,'public.ops_alert_states'::regclass)"
check "RLS on every ops_ table" "select bool_and(c.relrowsecurity) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' and c.relname like 'ops\_%'"
check "anon cannot read ops_pins" "select not has_table_privilege('anon','public.ops_pins','select') and not has_table_privilege('authenticated','public.ops_pins','select')"
((fail == 0)) || die "database check failed"
