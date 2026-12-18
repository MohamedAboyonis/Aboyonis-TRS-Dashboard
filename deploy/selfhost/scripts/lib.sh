# Shared helpers for the self-host scripts (sourced, not run).
set -euo pipefail
SELFHOST="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
REPO="$(cd "$SELFHOST/../.." && pwd)"
cd "$SELFHOST"

ok() { printf '\033[32m✓\033[0m %s\n' "$*"; }
info() { printf '• %s\n' "$*"; }
warn() { printf '\033[33m!\033[0m %s\n' "$*" >&2; }
die() { printf '\033[31m✗\033[0m %s\n' "$*" >&2; exit 1; }

[[ -f .env ]] || die ".env not found in $SELFHOST — run ./scripts/generate-secrets.sh first"
set -a
# shellcheck disable=SC1091
source ./.env
set +a
for v in POSTGRES_PASSWORD JWT_SECRET ANON_KEY SERVICE_ROLE_KEY SECRET_KEY_BASE SITE_DOMAIN; do
  [[ -n "${!v:-}" ]] || die "$v is empty in .env — run ./scripts/generate-secrets.sh"
done
[[ ${#JWT_SECRET} -ge 32 ]] || die "JWT_SECRET must be at least 32 characters"

docker compose version >/dev/null 2>&1 || die "Docker Compose v2 is required (docker compose …)"
dc() { docker compose "$@"; }
# Public address (with the port when HTTPS_PORT is not 443)
PUBLIC_URL="https://${SITE_DOMAIN}"; [[ "${HTTPS_PORT:-443}" == 443 ]] || PUBLIC_URL+=":${HTTPS_PORT}"
export PUBLIC_URL
# SQL as the database superuser, inside the db container (the database has no published port)
psql_su() { dc exec -T db psql -v ON_ERROR_STOP=1 -X -q -U supabase_admin -d "${POSTGRES_DB:-postgres}" "$@"; }
psql_val() { psql_su -At -c "$1"; }

wait_healthy() { # $1 service, $2 timeout seconds
  local s=$1 t=${2:-180} i=0 st
  while ((i < t)); do
    st=$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$(dc ps -q "$s" 2>/dev/null)" 2>/dev/null || true)
    [[ "$st" == healthy || "$st" == running && "$s" == rest ]] && return 0
    sleep 2; i=$((i + 2))
  done
  die "service $s not healthy after ${t}s (docker compose logs $s)"
}
