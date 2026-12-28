#!/usr/bin/env bash
# Deploy ops-sync and ops-admin to the local Edge Runtime: copy them (with _shared and the main router) into a
# new folder functions-releases/<timestamp>, point functions-releases/current at it, recreate the container.
# The previous 5 releases are kept:  ./scripts/deploy-functions.sh --rollback  goes back to the release that was
# running before the last deploy (recorded in functions-releases/previous) and deletes the failed one.
source "$(dirname "$0")/lib.sh"
REL=functions-releases
mkdir -p "$REL"

if [[ "${1:-}" == "--rollback" ]]; then
  cur=$(readlink "$REL/current" 2>/dev/null || true)
  prev=$(cat "$REL/previous" 2>/dev/null || true)
  [[ -n "$prev" && "$prev" != "$cur" && -d "$REL/$prev" ]] || die "no earlier release to go back to"
  ln -sfn "$prev" "$REL/current"
  rm -f "$REL/previous"
  dc up -d --force-recreate --no-deps functions >/dev/null
  wait_healthy functions 120
  if [[ -n "$cur" && -d "$REL/$cur" ]]; then rm -rf "${REL:?}/$cur"; fi
  ok "functions rolled back: $cur (removed) → $prev"
  exit 0
fi

ts=$(date -u +%Y%m%d-%H%M%S)
dst="$REL/$ts"
mkdir -p "$dst"
cp -R "$SELFHOST/config/functions/main" "$dst/main"
for d in _shared ops-sync ops-admin; do
  [[ -d "$REPO/supabase/functions/$d" ]] || die "missing supabase/functions/$d"
  cp -R "$REPO/supabase/functions/$d" "$dst/$d"
done
git -C "$REPO" rev-parse --short HEAD >"$dst/VERSION" 2>/dev/null || echo unknown >"$dst/VERSION"
chmod -R a+rX "$dst"
cur=$(readlink "$REL/current" 2>/dev/null || true)
if [[ -n "$cur" && -d "$REL/$cur" ]]; then echo "$cur" >"$REL/previous"; fi
ln -sfn "$ts" "$REL/current"
dc up -d --force-recreate --no-deps functions >/dev/null
wait_healthy functions 120
ls -1 "$REL" | grep -E '^[0-9]{8}-[0-9]{6}$' | sort | head -n -6 | { grep -vx "$(cat "$REL/previous" 2>/dev/null || echo -)" || true; } | while read -r old; do rm -rf "${REL:?}/$old"; done
ok "functions deployed: release $ts (code $(cat "$dst/VERSION"))"
