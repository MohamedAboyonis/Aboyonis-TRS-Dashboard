#!/usr/bin/env bash
# Put the app (ops.html and its PWA files) into ./app, pre-configured for this server: the server address, the
# public anon key and the company's join key are written into ops.html as a small JSON block, so phones and PCs
# open straight on this server's sign-in screen — no connect link needed.
# The service_role key is never written here (this script refuses to run if it would be).
source "$(dirname "$0")/lib.sh"
SRC="$REPO/ops"
[[ -f "$SRC/ops.html" ]] || die "ops/ops.html not found (build it with: node ops/build.mjs)"
mkdir -p app
JOIN=$(psql_val "select coalesce(settings->>'joinKey','') from public.ops_companies where id = '${COMPANY_ID}'" 2>/dev/null || true)
[[ "$JOIN" =~ ^[0-9a-f]{32}$ ]] || { warn "no join key yet for ${COMPANY_ID}: phones get the sign-in link later from the app"; JOIN=""; }

PRESET=$(printf '{"url":"%s","anonKey":"%s"%s}' "$PUBLIC_URL" "$ANON_KEY" "${JOIN:+,\"company\":\"$COMPANY_ID\",\"join\":\"$JOIN\"}")
TAG="<script type=\"application/json\" id=\"ops-cloud-preset\">$PRESET</script>"
# Insert before </head>; drop an older preset first.
sed -e 's#<script type="application/json" id="ops-cloud-preset">[^<]*</script>##' "$SRC/ops.html" \
  | awk -v tag="$TAG" '!done && /<\/head>/ { sub(/<\/head>/, tag "</head>"); done = 1 } { print }' >app/ops.html.tmp
grep -q 'id="ops-cloud-preset"' app/ops.html.tmp || die "could not insert the preset into ops.html"
if grep -qF "$SERVICE_ROLE_KEY" app/ops.html.tmp; then rm -f app/ops.html.tmp; die "refusing: the service key would end up in ops.html"; fi
mv app/ops.html.tmp app/ops.html
for f in sw.js manifest.webmanifest icon.svg; do [[ -f "$SRC/$f" ]] && cp "$SRC/$f" app/; done
chmod -R a+rX app
ok "app configured: ${PUBLIC_URL}/ops.html (server + public key${JOIN:+ + company sign-in link} built in)"
