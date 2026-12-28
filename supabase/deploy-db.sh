#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
case "$*" in
  --help|-h) echo "Usage: pnpm run db:deploy [--dry-run]"; exit 0 ;;
  ""|--dry-run) ;;
  *) echo "Usage: pnpm run db:deploy [--dry-run]" >&2; exit 2 ;;
esac
ref="${SUPABASE_PROJECT_REF:-meiljgoztnhnyvtfkzuh}"
target="--remote=$ref"
version=20261227201530
echo "Supabase database target: $ref"
if ! supabase migration list "$target"; then
  echo "Check supabase login and supabase projects list in this terminal. Confirm access to $ref." >&2
  exit 1
fi
query() { supabase db query "$target" --read-only "$1"; }
history=$(query "select 'applied_' || version as migration from supabase_migrations.schema_migrations order by version")
for prerequisite in 20261227194808 20261227201050; do
  [[ "$history" == *"applied_$prerequisite"* ]] || { echo "Cannot confirm prerequisite $prerequisite. Check migration history." >&2; exit 1; }
done

if [[ "$history" != *"applied_$version"* ]]; then
  ready=$(query "select 'maps_prerequisites_ok' as result
    where to_regprocedure('public.place_pay_on_delivery_order(uuid,uuid,text,jsonb,numeric,uuid)') is not null
    and to_regprocedure('tagit_private.service_action(text,jsonb)') is not null
    and exists(select from pg_available_extensions where name='postgis')
    and to_regclass('public.express_store_maps') is null;")
  [[ "$ready" == *maps_prerequisites_ok* ]] || { echo "Check existing checkout, service functions, PostGIS and maps tables." >&2; exit 1; }

fi

# Exclude the three legacy files if absent from remote history. Include later
# pending migrations and let the CLI check for out-of-order or missing history.
(
  stage=$(mktemp -d)
  trap 'rm -rf -- "$stage"' EXIT
  mkdir -p "$stage/supabase/migrations"
  cp supabase/config.toml "$stage/supabase/"
  pending=0
  for file in supabase/migrations/*.sql; do
    filename=${file##*/}
    case "${filename%%_*}" in
      20261125113103|20261125232652|20261127012622)
        [[ "$history" == *"applied_${filename%%_*}"* ]] || continue ;;
    esac
    if [[ "$history" != *"applied_${filename%%_*}"* ]]; then pending=1; fi
    cp "$file" "$stage/supabase/migrations/"
  done

  if (( pending == 0 )); then
    echo "No pending Tagit migrations."
    exit 0
  fi
  push=(supabase --workdir "$stage" db push "$target" --skip-vault)
  "${push[@]}" --dry-run
  if [[ "${1:-}" != --dry-run ]]; then
    echo "Review all pending migrations before confirming."
    "${push[@]}"
  fi
)
if [[ "${1:-}" == --dry-run ]]; then exit 0; fi
supabase migration list "$target"

# The CLI read-only role may not execute app RPCs. Check grants for each client role.
verified=$(query "select 'maps_schema_verified' as result
  where exists(select from supabase_migrations.schema_migrations where version='$version')
  and to_regprocedure('public.place_pay_on_delivery_order(uuid,uuid,text,jsonb,numeric,uuid,uuid)') is not null
  and to_regprocedure('public.delivery_routes(uuid,uuid,jsonb,uuid,jsonb)') is not null
  and exists(select from pg_extension where extname='postgis')
  and has_function_privilege('anon', to_regprocedure('public.nearby_places(float8,float8,int)'), 'EXECUTE')
  and has_function_privilege('authenticated', to_regprocedure('public.nearby_places(float8,float8,int)'), 'EXECUTE')
  and exists(select from pg_publication_tables where pubname='supabase_realtime'
    and schemaname='public' and tablename='express_trip_points')
  and (select count(*) from pg_class where relnamespace='public'::regnamespace and relrowsecurity
    and relname in ('express_store_maps','express_route_quotes','express_trip_points'))=3;")
[[ "$verified" == *maps_schema_verified* ]] || { echo "Maps schema verification failed. Check DEPLOYMENT.md." >&2; exit 1; }
echo "Database deployment complete. Maps schema verified."
