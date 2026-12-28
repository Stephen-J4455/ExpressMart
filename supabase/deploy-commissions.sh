#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
ref=meiljgoztnhnyvtfkzuh
case "${1:---dry-run}" in
  --dry-run|--apply|--rates-only|--upgrades-only|--booking-fees) ;;
  *) echo "Usage: bash supabase/deploy-commissions.sh [--dry-run|--apply|--rates-only|--upgrades-only|--booking-fees]" >&2; exit 2 ;;
esac
# Scope the release to recorded prerequisites and the new migration.
work=$(mktemp -d)
trap 'rm -r -- "$work"' EXIT
mkdir -p "$work/supabase/migrations"
cp supabase/config.toml "$work/supabase/"
cp supabase/migrations/{20261227194808_service_marketplace,20261227201050_restrict_service_action,20261227201530_maps_delivery_tracking,20261228160000_store_commissions,20261228170000_service_rates_where}.sql "$work/supabase/migrations/"
if [[ ${1:-} != --rates-only ]]; then
  cp supabase/migrations/20261228180000_service_upgrades.sql "$work/supabase/migrations/"
fi
if [[ ${1:-} == --booking-fees || ${1:-} == --apply || ${1:---dry-run} == --dry-run ]]; then
 cp supabase/migrations/20261228190000_after_service.sql "$work/supabase/migrations/"
fi
push=(supabase db push --remote="$ref" --workdir "$work" --skip-vault)
plan=$("${push[@]}" --dry-run --output-format json)
node -e '
const {migrations,upToDate}=JSON.parse(process.argv[1]);
const allowed = ["20261228160000_store_commissions.sql", "20261228170000_service_rates_where.sql", "20261228180000_service_upgrades.sql","20261228190000_after_service.sql"];
if (!upToDate && (!migrations?.length || migrations.some(name => !allowed.includes(name)))) throw Error("Unexpected migration plan");
console.log(upToDate ? "Database already current" : "Pending: " + migrations.join(", "));
' "$plan"
if [[ ${1:-} == --upgrades-only ]]; then
  if [[ "$plan" == *"store_commissions.sql"* || "$plan" == *"service_rates_where.sql"* ]]; then
    echo "Earlier migrations pending. Review the dry run first." >&2
    exit 1
  fi
  "${push[@]}"
elif [[ ${1:-} == --rates-only ]]; then
  if [[ "$plan" == *"20261228160000_store_commissions.sql"* ]]; then
    echo "Store commissions migration pending. Use --apply for the full release." >&2
    exit 1
  fi
  "${push[@]}"
elif [[ ${1:-} == --booking-fees ]]; then
  if [[ "$plan" == *"store_commissions.sql"* || "$plan" == *"service_rates_where.sql"* ]]; then
    echo "Earlier migrations pending. Review the dry run first." >&2
    exit 1
  fi
  supabase functions deploy service-payment --remote="$ref" --use-api --no-verify-jwt
  "${push[@]}"
elif [[ ${1:-} == --apply ]]; then
  supabase functions deploy service-payment --remote="$ref" --use-api --no-verify-jwt
  "${push[@]}"
  # Match the existing payment function gateway configuration.
  supabase functions deploy payment --remote="$ref" --use-api --no-verify-jwt
fi
