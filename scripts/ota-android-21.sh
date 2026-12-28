#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
export TAGIT_ANDROID_BUILD_21=1 EXPO_ROUTER_DISABLE_RN_NAVIGATION_CHECK=1
runtime=$(node_modules/.bin/expo-updates runtimeversion:resolve --platform android --workflow managed | node -p 'JSON.parse(require("fs").readFileSync(0,"utf8")).runtimeVersion')
echo "Android runtime $runtime"
if [[ "$runtime" != c2d873650610307ba0d3eb6ace77ad0e5bce45d7 ]]; then
  echo "Runtime differs from Android build 21. Stopping." >&2
  exit 1
fi
exec eas update --platform android --channel production --environment production "$@"
