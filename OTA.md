# Tagit mobile updates

Run these commands from the customer app directory with pnpm and an authenticated EAS CLI.

## Android production build 21 (3.0.2)

For a tested JavaScript or asset update targeting build 21, run the [guarded release script](scripts/ota-android-21.sh) from the same revision you tested.

```sh
bash scripts/ota-android-21.sh --message "Describe the change"
```

This publishes Android only, using the production channel and environment. The script sets `TAGIT_ANDROID_BUILD_21=1` so [app.config.js](app.config.js) omits the newer iOS map schemes when computing the fingerprint. It stops before upload unless the runtime matches build 21.

**If the script stops, keep the fingerprint check intact.** Review native changes and confirm which build is installed. Release a new binary if the update needs a different native runtime. For later Android builds, check their runtime before choosing the release command.

## Install a compatible build

For the SDK 58 upgrade, build and install a new preview app first.

```sh
eas build --profile preview --platform android
```

Use `--platform ios` for iOS. For store distribution, build with `--profile production` and release through the store. Each build listens to its own channel. Expo Go and ordinary debug builds do not test this release path.

## Test and publish

1. Run `pnpm run ota:check` to export both platforms locally without uploading.
2. Make a visible JS change and run `pnpm run ota:preview --message "Describe the change"`.
3. Open the preview build online, allow the download to finish, then fully close and reopen it. Confirm the change. Startup uses the cached bundle while checking for updates.
4. Choose the production command for the installed build. Use the script above for Android build 21. For builds matching the current project fingerprints, use `pnpm run ota:production --message "Describe the change"`. To publish only iOS, append `--platform ios`. The general command alone will miss build 21 when the Android fingerprint differs.

## Verify production delivery

Compare the installed version and build number with the production build records.

```sh
adb shell dumpsys package com.stephenj.tagit | grep -E 'versionName=|versionCode=|DEBUGGABLE'
eas build:list --platform android --channel production --status finished --limit 5
```

Check the platform, channel and runtime on the build and update pages. To see what Expo serves to Android build 21, run this read-only check.

```sh
curl -fsS 'https://u.expo.dev/aac19ddf-69df-45d7-a714-78f42558b146' \
  -H 'expo-platform: android' \
  -H 'expo-channel-name: production' \
  -H 'expo-runtime-version: c2d873650610307ba0d3eb6ace77ad0e5bce45d7' \
  -H 'expo-protocol-version: 1' \
  -H 'accept: multipart/mixed,application/expo+json,application/json' \
  -H 'cache-control: no-cache' |
  grep -oE '"(id|createdAt|runtimeVersion)":"[^"]+"' | head -n 3
```

Compare the manifest `id` with the **Android update ID** printed by EAS. The update group ID identifies a separate record. A matching manifest confirms server delivery. To verify installation, launch the production app online, allow the download to finish, fully close it, then reopen and check a visible change.

## Incident on 29 December 2026

Adding `LSApplicationQueriesSchemes` for iOS maps changed the default Android fingerprint to `49f0c1d3a3078891ac60400b0aaa8161a65a1a21`. Expo reported a successful publish while build 21 still received the 28 December update. The [corrected release](https://expo.dev/accounts/stephenj2/projects/tagit/updates/3661d5cf-b986-4b6d-88ca-62b45d10f957) served Android update `01a2c218-e1c8-7b10-9681-0848215f4349` to build 21. Its bundle hash matched the intended release. The visible change was a solid pink Add to Cart button on Product Details.
