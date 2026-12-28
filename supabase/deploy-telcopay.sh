#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
ref=meiljgoztnhnyvtfkzuh
case "${1:---dry-run}" in --apply|--dry-run) ;; *) echo 'Expected --dry-run or --apply' >&2; exit 2;; esac
work=$(mktemp -d)
trap 'rm -r -- "$work"' EXIT
mkdir -p "$work/supabase/migrations"
cp supabase/config.toml "$work/supabase/"
cp supabase/migrations/{20261227194808_service_marketplace,20261227201050_restrict_service_action,20261227201530_maps_delivery_tracking,20261228160000_store_commissions,20261228170000_service_rates_where,20261228180000_service_upgrades,20261228190000_after_service,20261228220000_telcopay}.sql "$work/supabase/migrations/"
push=(supabase db push --remote="$ref" --workdir "$work" --skip-vault)
plan=$("${push[@]}" --dry-run --output-format json)
node -e '
const {migrations,upToDate}=JSON.parse(process.argv[1]);
if (!upToDate && (migrations?.length!==1 || migrations[0]!=="20261228220000_telcopay.sql")) throw Error("Unexpected migration plan. Check prerequisites.");
console.log(upToDate?"Database current":migrations[0]);
' "$plan"
if [[ ${1:-} == --apply ]]; then
  "${push[@]}"
  for fn in service-payment payment; do
    supabase functions deploy "$fn" --remote="$ref" --use-api --no-verify-jwt
  done
fi
