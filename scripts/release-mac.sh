#!/bin/sh
# Builds the Mac downloads the way they are published. Needs the Developer ID certificate in the keychain,
# and an Apple login saved once with: xcrun notarytool store-credentials blog-md
set -e
export APPLE_KEYCHAIN_PROFILE="${APPLE_KEYCHAIN_PROFILE:-blog-md}"
rm -rf dist
npx electron-vite build
npx electron-builder --mac --config electron-builder.release.yml
for dmg in dist/*.dmg; do
  # The app inside is already notarized. Doing the disk image too means it opens without a warning offline.
  xcrun notarytool submit "$dmg" --keychain-profile "$APPLE_KEYCHAIN_PROFILE" --wait
  xcrun stapler staple "$dmg"
done
