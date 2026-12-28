#!/usr/bin/env bash
# First installation (safe to re-run): start the stack, apply the app's migrations, deploy ops-sync / ops-admin,
# create the first company and administrator, put the pre-configured app in place, run the health check.
#   ./scripts/init.sh                 full install
#   ./scripts/init.sh --no-bootstrap  everything except the company / administrator (restore target, see restore.sh)
source "$(dirname "$0")/lib.sh"
BOOT=1; [[ "${1:-}" == "--no-bootstrap" ]] && BOOT=0

[[ "$TLS_MODE" =~ ^(acme|internal|custom)$ ]] || die "TLS_MODE must be acme, internal or custom"
[[ "$TLS_MODE" != custom || ( -f certs/cert.pem && -f certs/key.pem ) ]] || die "TLS_MODE=custom needs certs/cert.pem and certs/key.pem"
[[ "$SITE_DOMAIN" != ops.example.local || "${ALLOW_EXAMPLE_DOMAIN:-}" == 1 ]] || warn "SITE_DOMAIN is still the example value"
mkdir -p backups app certs functions-releases
[[ -f app/ops.html ]] || echo '<!doctype html><title>Starting…</title><p>The app is being installed.</p>' >app/ops.html

info "pulling the pinned images (first time: a few minutes)"
dc pull -q db auth rest realtime functions kong caddy

info "starting the database"
dc up -d db
wait_healthy db 180

# functions need a release folder before their container starts
[[ -e functions-releases/current ]] || { ts=$(date -u +%Y%m%d-%H%M%S); mkdir -p "functions-releases/$ts"; cp -R config/functions/main "functions-releases/$ts/main"; ln -sfn "$ts" functions-releases/current; }

info "starting the services"
dc up -d
for s in auth realtime kong caddy; do wait_healthy "$s" 240; done
ok "services running"

"$SELFHOST/scripts/migrate.sh"
"$SELFHOST/scripts/deploy-functions.sh"

if ((BOOT)); then
  info "first company and administrator"
  res=$(dc run --rm -T toolbox /scripts/bootstrap.mjs "$COMPANY_ID" "$COMPANY_NAME_EN" "$COMPANY_NAME_AR" "$ADMIN_EMP_NO" "$ADMIN_NAME") || die "bootstrap failed"
  pw=$(printf '%s' "$res" | sed -n 's/.*"password":"\([^"]*\)".*/\1/p')
fi

"$SELFHOST/scripts/configure-app.sh"

echo
"$SELFHOST/scripts/healthcheck.sh" || warn "health check reported a problem (see above)"

echo
echo "================================================================"
echo " App:            ${PUBLIC_URL}/ops.html"
if ((BOOT)); then
  echo " Company:        ${COMPANY_ID}"
  echo " Administrator:  employee number ${ADMIN_EMP_NO}"
  if [[ -n "${pw:-}" ]]; then
    echo " One-time password (shown only now, not saved anywhere): ${pw}"
    echo " The app asks for a new password at the first sign-in."
  else
    echo " (administrator already existed — password unchanged)"
  fi
fi
[[ "$TLS_MODE" == internal ]] && echo " Internal certificate: run ./scripts/export-ca.sh and install the root on every device."
echo " Next: schedule backups (README → Backups) and keep .env in the password vault."
echo "================================================================"
