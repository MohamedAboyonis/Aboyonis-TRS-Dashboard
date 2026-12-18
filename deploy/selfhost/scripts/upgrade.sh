#!/usr/bin/env bash
# Safe upgrade after the repository was updated (git pull / new release folder copied over):
#   1. health check (refuses to start on a broken install unless --force)
#   2. backup (label pre-upgrade)
#   3. images: pull the versions pinned in docker-compose.yml and recreate what changed
#   4. new database migrations (each in a transaction; additive only)
#   5. new ops-sync / ops-admin (previous release kept)
#   6. new ops.html (previous copy kept in app.prev)
#   7. health check — if it fails: functions and app go back automatically; the database is NOT rolled back
#      automatically (see the printed command).
#   ./scripts/upgrade.sh [--force]
#   ./scripts/upgrade.sh --rollback [backups/ops-…-pre-upgrade.dump]   go back by hand
source "$(dirname "$0")/lib.sh"

rollback_code() {
  "$SELFHOST/scripts/deploy-functions.sh" --rollback || warn "functions: nothing to roll back"
  # Copy into the same folder (Caddy's bind mount follows the folder itself, so it must not be moved or replaced)
  if [[ -d app.prev ]]; then find app -mindepth 1 -delete; cp -a app.prev/. app/; ok "app: previous ops.html back"; fi
}

if [[ "${1:-}" == "--rollback" ]]; then
  rollback_code
  if [[ -n "${2:-}" ]]; then "$SELFHOST/scripts/restore.sh" "$2"; else info "database unchanged (add a pre-upgrade dump to restore it too)"; fi
  info "if docker-compose.yml image versions changed, put the old file back (git checkout <old> -- deploy/selfhost/docker-compose.yml) and run: docker compose up -d"
  exit 0
fi

if [[ "${1:-}" != "--force" ]]; then "$SELFHOST/scripts/healthcheck.sh" >/dev/null || die "the installation is not healthy before the upgrade (run ./scripts/healthcheck.sh); use --force to go ahead anyway"; fi
"$SELFHOST/scripts/backup.sh" pre-upgrade
dump=$(ls -1t "${BACKUP_DIR:-./backups}"/ops-*-pre-upgrade.dump | head -1)

info "images"
dc pull -q db auth rest realtime functions kong caddy
dc up -d
for s in db auth realtime kong caddy; do wait_healthy "$s" 300; done

if ! "$SELFHOST/scripts/migrate.sh"; then
  warn "a migration failed (it was rolled back). Code was not changed. Database restore if needed: ./scripts/restore.sh $dump"
  exit 1
fi
"$SELFHOST/scripts/deploy-functions.sh"
rm -rf app.prev; cp -a app app.prev
"$SELFHOST/scripts/configure-app.sh"

if "$SELFHOST/scripts/healthcheck.sh"; then
  ok "upgrade complete (backup taken before: $dump)"
else
  warn "health check failed after the upgrade — putting the previous functions and app back"
  rollback_code
  "$SELFHOST/scripts/healthcheck.sh" || true
  warn "the new migrations stay (they are additive). To return the database too: ./scripts/restore.sh $dump"
  exit 1
fi
