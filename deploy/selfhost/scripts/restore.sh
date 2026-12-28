#!/usr/bin/env bash
# Restore a database backup made by backup.sh into THIS installation (replaces its app data and accounts).
#   ./scripts/restore.sh backups/ops-20270101-020000.dump [--yes] [--caddy backups/caddy-….tar.gz]
# Steps: checksum → safety backup of the current state → stop the services → pg_restore (one transaction: all or
# nothing) → re-apply the Realtime policies (they live on Realtime's own table, which is not in the dump) → start →
# health check. Restore on a separate test server first (README "Restore test").
source "$(dirname "$0")/lib.sh"
f="${1:-}"; shift || true
YES=0; CADDY=""
while [[ $# -gt 0 ]]; do case "$1" in --yes) YES=1 ;; --caddy) CADDY="$2"; shift ;; *) die "unknown option $1" ;; esac; shift; done
[[ -f "$f" ]] || die "usage: restore.sh <backups/ops-….dump> [--yes] [--caddy <caddy-….tar.gz>]"
if [[ -f "$f.sha256" ]]; then (cd "$(dirname "$f")" && sha256sum -c --quiet "$(basename "$f").sha256") || die "checksum mismatch: $f is damaged"; ok "checksum ok"; else warn "no .sha256 next to the dump; cannot verify it"; fi
dc exec -T db pg_restore --list <"$f" >/dev/null 2>&1 || die "not a readable pg_dump file: $f"

if ((YES == 0)); then
  read -r -p "This REPLACES all data and accounts of $SITE_DOMAIN with $f. Type RESTORE to continue: " a
  [[ "$a" == RESTORE ]] || die "cancelled"
fi

info "safety backup of the current state"
"$SELFHOST/scripts/backup.sh" pre-restore || die "safety backup failed; nothing changed"

info "stopping the app services (database stays up)"
dc stop caddy kong functions realtime rest auth >/dev/null

RT_MIGRATION="$REPO/supabase/migrations/20261216120000_ops_realtime.sql"
# The Realtime policies (on realtime.messages, not in the dump) use public.ops_rt_can, which the restore replaces:
# drop them first; they are put back from the migration right after, success or failure.
psql_su -c "drop policy if exists ops_rt_read on realtime.messages; drop policy if exists ops_rt_send on realtime.messages;" >/dev/null

info "restoring (one transaction)"
if ! dc exec -T db pg_restore -U supabase_admin -d "${POSTGRES_DB:-postgres}" --clean --if-exists --single-transaction --exit-on-error <"$f"; then
  psql_su -f - <"$RT_MIGRATION" >/dev/null
  dc start auth rest realtime functions kong caddy >/dev/null
  die "restore failed — the database was left unchanged (transaction rolled back); services restarted"
fi
ok "database restored"

if [[ -n "$CADDY" ]]; then
  [[ -f "$CADDY" ]] || die "no such file: $CADDY"
  dc run --rm --no-deps -T --entrypoint sh caddy -c 'rm -rf /data/* && tar xzf - -C /data' <"$CADDY" && ok "certificates restored"
fi

info "starting the services"
dc up -d >/dev/null
for s in auth realtime kong caddy; do wait_healthy "$s" 240; done
# The Realtime policies (ops_rt_read / ops_rt_send) are on realtime.messages, outside the dump: apply them again
# (the migration is re-runnable), then check every object the app needs.
psql_su -f - <"$RT_MIGRATION" >/dev/null
"$SELFHOST/scripts/migrate.sh"
"$SELFHOST/scripts/configure-app.sh"   # the company sign-in key comes from the restored database
"$SELFHOST/scripts/healthcheck.sh" || die "restored, but the health check failed (see above)"
ok "restore complete"
