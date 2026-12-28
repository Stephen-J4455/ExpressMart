#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
bash supabase/deploy-db.sh
bash supabase/deploy-functions.sh --release
