#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
ref=meiljgoztnhnyvtfkzuh
case "${1:---dry-run}" in
  --dry-run|--apply) ;;
  *) echo "Usage: bash supabase/deploy-commissions.sh [--dry-run|--apply]" >&2; exit 2 ;;
esac
# Scope the release to recorded prerequisites and the new migration.
work=$(mktemp -d)
trap 'rm -r -- "$work"' EXIT
mkdir -p "$work/supabase/migrations"
cp supabase/config.toml "$work/supabase/"
cp supabase/migrations/{20261227194808_service_marketplace,20261227201050_restrict_service_action,20261227201530_maps_delivery_tracking,20261228160000_store_commissions}.sql "$work/supabase/migrations/"
push=(supabase db push --remote="$ref" --workdir "$work" --skip-vault)
plan=$("${push[@]}" --dry-run --output-format json)
node -e '
const {migrations,upToDate}=JSON.parse(process.argv[1]);
if (!upToDate && (migrations?.length !== 1 || migrations[0] !== "20261228160000_store_commissions.sql")) throw Error("Unexpected migration plan");
console.log(upToDate ? "Database already current" : "Pending: " + migrations[0]);
' "$plan"
if [[ ${1:-} == --apply ]]; then
  "${push[@]}"
  # Match the existing payment function gateway configuration.
  supabase functions deploy payment --remote="$ref" --use-api --no-verify-jwt
fi
