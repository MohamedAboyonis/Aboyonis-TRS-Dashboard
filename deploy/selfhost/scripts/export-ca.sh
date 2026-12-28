#!/usr/bin/env bash
# TLS_MODE=internal: copy Caddy's root certificate to ./certs/ops-root-ca.crt so IT can install it on phones and
# PCs (MDM profile, Group Policy "Trusted Root Certification Authorities", or by hand). Public, not a secret.
# Keep the caddy-data volume in backups: a new root means installing it on every device again.
source "$(dirname "$0")/lib.sh"
mkdir -p certs
dc cp caddy:/data/caddy/pki/authorities/local/root.crt certs/ops-root-ca.crt >/dev/null 2>&1 \
  || die "no internal root yet (TLS_MODE=$TLS_MODE; Caddy creates it on first start with TLS_MODE=internal)"
ok "root certificate: $SELFHOST/certs/ops-root-ca.crt"
openssl x509 -in certs/ops-root-ca.crt -noout -subject -enddate -fingerprint -sha256 2>/dev/null || true
