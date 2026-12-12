# Tagit mobile updates

Run these commands from the customer app directory with pnpm and an authenticated EAS CLI.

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
4. From the same tested revision, run `pnpm run ota:production --message "Describe the change"` when ready to release. This publishes to compatible production installations using production environment values.

Expo matches runtime fingerprints separately for Android and iOS. If an update does not arrive, compare the platform, channel and runtime on the EAS build and update pages. A changed runtime requires a new binary. Keep SDK upgrades, native dependencies and native configuration changes in the build release process.
