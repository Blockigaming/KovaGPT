#!/bin/bash
set -euo pipefail
: "${CSC_LINK:?Missing Developer ID certificate}" "${CSC_KEY_PASSWORD:?Missing certificate password}"
: "${APPLE_ID:?}" "${APPLE_APP_SPECIFIC_PASSWORD:?}" "${APPLE_TEAM_ID:?}"
[[ "$1" == arm64 || "$1" == x64 ]]
[[ "$(node -p 'require("./package.json").build.appId')" == com.kovagpt.desktop.staging ]]

# electron-builder notarizes and staples the app before creating the DMG.
npm run dist -- --mac dmg "--$1" -c.forceCodeSigning=true -c.mac.hardenedRuntime=true -c.dmg.sign=true
unset CSC_LINK CSC_KEY_PASSWORD
images=(release/KovaGPT-Staging-*.dmg)
[[ ${#images[@]} == 1 && -f "${images[0]}" ]]
image="${images[0]}"
verify_identity() {
  codesign --verify --strict --verbose=2 "$1"
  local info
  info="$(codesign -dv --verbose=4 "$1" 2>&1)"
  grep -q '^Authority=Developer ID Application:' <<< "$info"
  grep -Fxq "TeamIdentifier=$APPLE_TEAM_ID" <<< "$info"
}
verify_identity "$image"
xcrun notarytool submit "$image" --apple-id "$APPLE_ID" --team-id "$APPLE_TEAM_ID" \
  --password "$APPLE_APP_SPECIFIC_PASSWORD" --wait
unset APPLE_ID APPLE_APP_SPECIFIC_PASSWORD
xcrun stapler staple "$image"
xcrun stapler validate "$image"
hdiutil verify "$image"
spctl --assess --type open --context context:primary-signature --verbose=4 "$image"
mount="$(mktemp -d)"
trap 'hdiutil detach "$mount" && rmdir "$mount"' EXIT
hdiutil attach "$image" -readonly -nobrowse -mountpoint "$mount"
app="$mount/KovaGPT Staging.app"
[[ "$(plutil -extract CFBundleIdentifier raw "$app/Contents/Info.plist")" == com.kovagpt.desktop.staging ]]
verify_identity "$app"
verify_identity "$app/Contents/Resources/kova-ax"
codesign --verify --deep --strict --verbose=2 "$app"
xcrun stapler validate "$app"
spctl --assess --type execute --verbose=4 "$app"
