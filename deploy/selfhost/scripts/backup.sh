#!/usr/bin/env bash
# Daily backup (schedule it: systemd/ops-backup.timer or cron, see README).
#   ops-<time>.dump        the database: app data (public), accounts (auth), install records (selfhost) — pg_dump custom format
#   ops-<time>.dump.sha256 checksum
#   caddy-<time>.tar.gz    Caddy's data: certificates and, with TLS_MODE=internal, the root CA every device trusts
# Keeps BACKUP_RETAIN_DAYS days (default 14). Copy BACKUP_DIR off the server as well (NAS / backup system).
# .env is NOT in the backup on purpose (it holds the secrets): keep it in the password vault.
#   ./scripts/backup.sh [label]
source "$(dirname "$0")/lib.sh"
DIR="${BACKUP_DIR:-./backups}"; KEEP="${BACKUP_RETAIN_DAYS:-14}"
mkdir -p "$DIR"; chmod 700 "$DIR"
ts=$(date -u +%Y%m%d-%H%M%S)${1:+-$1}
f="$DIR/ops-$ts.dump"
umask 077

dc exec -T db pg_dump -U supabase_admin -d "${POSTGRES_DB:-postgres}" -Fc -Z 6 -n public -n auth -n selfhost >"$f.part" \
  || { rm -f "$f.part"; die "pg_dump failed"; }
# A dump that pg_restore cannot list is not a backup
dc exec -T db pg_restore --list <"$f.part" >/dev/null 2>&1 || { rm -f "$f.part"; die "the dump is unreadable"; }
mv "$f.part" "$f"
(cd "$DIR" && sha256sum "$(basename "$f")" >"$(basename "$f").sha256")
ok "database → $f ($(du -h "$f" | cut -f1))"

if dc ps -q caddy >/dev/null 2>&1 && [[ -n "$(dc ps -q caddy)" ]]; then
  dc exec -T caddy tar czf - -C /data . >"$DIR/caddy-$ts.tar.gz" 2>/dev/null && ok "certificates → $DIR/caddy-$ts.tar.gz" || warn "could not copy Caddy's data"
fi

find "$DIR" -maxdepth 1 -type f \( -name 'ops-*.dump' -o -name 'ops-*.dump.sha256' -o -name 'caddy-*.tar.gz' \) -mtime +"$KEEP" -print -delete | sed 's/^/  removed old /'
ok "backups kept: $(ls -1 "$DIR"/ops-*.dump 2>/dev/null | wc -l) database dumps (older than $KEEP days are removed)"
