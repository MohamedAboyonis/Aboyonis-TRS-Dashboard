#!/usr/bin/env bash
# Health check with a clear PASS / FAIL: containers, database, migrations and policies, then the end-to-end
# checks through HTTPS (sign-in, ops-sync, Realtime, room permissions) — see healthcheck.mjs.
# Exit code 0 = PASS, 1 = FAIL (use it from monitoring: cron / systemd / Zabbix / Nagios).
source "$(dirname "$0")/lib.sh"
fail=0
pass() { printf 'PASS  %s\n' "$*"; }
flunk() { printf 'FAIL  %s\n' "$*"; fail=1; }

for s in db auth rest realtime functions kong caddy; do
  id=$(dc ps -q "$s" 2>/dev/null || true)
  st=missing
  for _ in $(seq 1 30); do   # a container that was just (re)started gets up to 60 s to report healthy
    st=$( [[ -n "$id" ]] && docker inspect --format '{{.State.Status}}{{if .State.Health}}/{{.State.Health.Status}}{{end}}' "$id" || echo missing)
    [[ "$st" == */starting ]] || break; sleep 2
  done
  [[ "$st" == running || "$st" == running/healthy ]] && pass "container $s ($st)" || flunk "container $s ($st)"
done

if [[ "$(psql_val 'select 1' 2>/dev/null)" == 1 ]]; then pass "database: connection"; else flunk "database: connection"; fi
if out=$("$SELFHOST/scripts/migrate.sh" --verify 2>&1); then
  pass "database: $(psql_val 'select count(*) from selfhost.migrations') migrations, Realtime policies, PIN / alert tables, RLS"
else
  flunk "database: schema check"; printf '%s\n' "$out" | sed 's/^/      /'
fi
size=$(psql_val "select pg_size_pretty(pg_database_size(current_database()))" 2>/dev/null || echo '?')
pass "database: size $size"

echo
# Judge by the script's own verdict line (docker compose run can return a stray non-zero while removing its container)
e2e=$(dc run --rm -T toolbox /scripts/healthcheck.mjs 2>&1) || true
printf '%s\n' "$e2e" | grep -E '^(PASS|FAIL|RESULT)|^$' || printf '%s\n' "$e2e"
grep -q '^RESULT: PASS' <<<"$e2e" || fail=1

echo
if ((fail)); then echo "HEALTH: FAIL"; exit 1; else echo "HEALTH: PASS"; fi
