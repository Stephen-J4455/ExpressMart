#!/usr/bin/env bash
# Legacy commands deploy all by default. The maps release uses --release.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
ref="${SUPABASE_PROJECT_REF:-meiljgoztnhnyvtfkzuh}"
dir="${FUNCTIONS_DIR:-supabase/functions}"
release=(maps payment pay-on-delivery service-payment ai-assistant)
names=()
if [[ "${1:-}" == --release ]]; then
  shift
  if (( $# == 0 )); then names=("${release[@]}"); fi
fi
case "${1:-}" in
  --help|-h)
    echo "Usage: pnpm run functions:deploy [--all | function-name ...]"
    echo "Default release: ${release[*]}"
    exit 0 ;;
  --all|"")
    if (( $# > 1 )); then echo "Use --all alone" >&2; exit 2; fi
    if (( ${#names[@]} == 0 )); then
      for file in "$dir"/*/index.ts; do
        [[ -f "$file" ]] || continue
        folder=${file%/*}
        names+=("${folder##*/}")
      done
    fi ;;
  *) names=("$@") ;;
esac
if (( ${#names[@]} == 0 )); then echo "No functions in $dir" >&2; exit 1; fi
for name in "${names[@]}"; do
  if [[ ! "$name" =~ ^[A-Za-z0-9_][A-Za-z0-9_-]*$ || ! -s "$dir/$name/index.ts" ]]; then
    echo "Invalid function or missing entrypoint: $name" >&2
    exit 1
  fi
done
echo "Supabase functions target: $ref"
echo "Deploying: ${names[*]}"
if ! supabase functions list --remote="$ref" >/dev/null; then
  echo "Check supabase login and supabase projects list in this terminal. Confirm access to $ref." >&2
  exit 1
fi
for name in "${names[@]}"; do
  echo "Deploying $name"
  supabase functions deploy "$name" --remote="$ref" --use-api --yes
done
supabase functions list --remote="$ref"
