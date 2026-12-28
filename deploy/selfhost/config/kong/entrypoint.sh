#!/bin/sh
# Put the two API keys into Kong's declarative config, then start Kong.
set -e
sed -e "s|\$SUPABASE_ANON_KEY|${SUPABASE_ANON_KEY}|g" -e "s|\$SUPABASE_SERVICE_KEY|${SUPABASE_SERVICE_KEY}|g" \
  /home/kong/temp.yml > "$KONG_DECLARATIVE_CONFIG"
exec /docker-entrypoint.sh kong docker-start
