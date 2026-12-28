#!/usr/bin/env bash
# Create .env from .env.example with fresh random secrets and the two API keys (anon, service_role) signed
# with a new JWT secret. Refuses to overwrite an existing .env unless --force (rotating every secret logs
# everyone out and needs a restart: see README "Key rotation").
# Needs: bash, openssl.
set -euo pipefail
cd "$(dirname "$0")/.."

FORCE=0
[[ "${1:-}" == "--force" ]] && FORCE=1
if [[ -f .env && $FORCE -eq 0 ]]; then
  echo "✗ .env already exists. Use --force to replace every secret (all users must sign in again)." >&2
  exit 1
fi
command -v openssl >/dev/null || { echo "✗ openssl is required" >&2; exit 1; }

rand_hex() { openssl rand -hex "$1"; }
rand_pw() { openssl rand -base64 48 | tr -d '/+=\n' | cut -c1-"$1"; }
b64url() { openssl base64 -A | tr '+/' '-_' | tr -d '='; }
sign_jwt() { # $1 role, $2 secret
  local now exp header payload sig
  now=$(date +%s); exp=$((now + 10 * 365 * 24 * 3600))
  header=$(printf '{"alg":"HS256","typ":"JWT"}' | b64url)
  payload=$(printf '{"role":"%s","iss":"supabase","iat":%s,"exp":%s}' "$1" "$now" "$exp" | b64url)
  sig=$(printf '%s.%s' "$header" "$payload" | openssl dgst -sha256 -hmac "$2" -binary | b64url)
  printf '%s.%s.%s' "$header" "$payload" "$sig"
}

JWT_SECRET=$(rand_pw 64)
declare -A V=(
  [POSTGRES_PASSWORD]=$(rand_pw 40)
  [JWT_SECRET]=$JWT_SECRET
  [ANON_KEY]=$(sign_jwt anon "$JWT_SECRET")
  [SERVICE_ROLE_KEY]=$(sign_jwt service_role "$JWT_SECRET")
  [SECRET_KEY_BASE]=$(rand_hex 48)
  [REALTIME_DB_ENC_KEY]=$(rand_hex 8)
  [PG_META_CRYPTO_KEY]=$(rand_hex 16)
  [DASHBOARD_PASSWORD]=$(rand_pw 32)
)

src=.env.example
[[ -f .env && $FORCE -eq 1 ]] && src=.env # keep the site / company settings, replace only the secrets
tmp=$(mktemp)
while IFS= read -r line || [[ -n "$line" ]]; do
  key=${line%%=*}
  if [[ "$line" != \#* && "$line" == *=* && -n "${V[$key]+x}" ]]; then
    printf '%s=%s\n' "$key" "${V[$key]}"
  else
    printf '%s\n' "$line"
  fi
done <"$src" >"$tmp"
umask 077
mv "$tmp" .env
chmod 600 .env
echo "✓ .env written with new secrets (mode 600)."
echo "  Edit SITE_DOMAIN, TLS_MODE, COMPANY_* and ADMIN_EMP_NO in .env, then run ./scripts/init.sh"
echo "  Store a copy of .env in the company password vault."
