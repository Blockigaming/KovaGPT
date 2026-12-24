#!/usr/bin/env bash
# Ephemeral GitHub-hosted runners only. Never attach to a developer's device.
set -euo pipefail
[[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_ENVIRONMENT:-}" == github-hosted ]]
tar -xzf preview.tgz
test "$(cat preview.sha)" = "$KOVA_BUILD_SHA"
node scripts/azure/local-preview.mjs --duration-ms=18900000 > preview.log 2>&1 &
preview=$!
cleanup() {
  if [[ -n "${driver_pid:-}" ]]; then
    kill "$driver_pid" || true
    # Allow SafariDriver to flush any discovery diagnostics before copying them.
    if [[ -n "${SIM_UDID:-}" ]]; then
      for _ in {1..5}; do
        if ! kill -0 "$driver_pid" 2>/dev/null; then break; fi
        sleep 1
      done
    fi
  fi
  if [[ -n "${emulator_pid:-}" ]] && kill -0 "$emulator_pid" 2>/dev/null; then
    kill "$emulator_pid" || true
  fi
  if [[ -n "${SIM_UDID:-}" ]]; then
    # Preserve diagnostics only when discovery failed before the first test.
    if [[ -n "${driver_pid:-}" && ! -e "native-evidence/$NATIVE_TARGET.jsonl" ]]; then
      # On Xcode 27 the launcher PID may not occur in any log filename.
      # Record the selected simulator even when no session log was produced.
      mkdir -p native-evidence/discovery
      {
        printf 'head=%s target=%s udid=%s driver_pid=%s\n' "$KOVA_BUILD_SHA" "$NATIVE_TARGET" "$SIM_UDID" "$driver_pid"
        xcode-select -p
        /usr/bin/safaridriver --version
        xcrun simctl list devices booted | grep -F "$SIM_UDID" || echo "Selected simulator not booted"
        xcrun simctl spawn "$SIM_UDID" launchctl list | grep -Ei 'mobilesafari|webinspectord' || echo "No matching simulator services listed"
      } > native-evidence/discovery/host.txt 2>&1 || echo "Could not capture simulator metadata" >&2
      if [[ -d "$HOME/Library/Logs/com.apple.WebDriver" ]]; then
        find "$HOME/Library/Logs/com.apple.WebDriver" -type f -newer driver-start \
          -exec cp {} native-evidence/discovery/ \; || echo "Could not collect WebDriver logs" >&2
      fi
    fi
    xcrun simctl shutdown "$SIM_UDID" || true
  fi
  kill "$preview" || true
}
trap cleanup EXIT
wait_http() {
  for _ in {1..90}; do
    if curl -fsS --max-time 5 "$1" >/dev/null 2>&1; then return; fi
    sleep 1
  done
  echo "Server did not start at $1" >&2
  return 1
}
wait_http http://127.0.0.1:4189/terms

case "$NATIVE_TARGET" in
  Mac|iPhone|iPad)
    if [[ "$NATIVE_TARGET" != Mac ]]; then
      # SafariDriver 27.0.1 cannot discover Safari in a 27.2 simulator even
      # when the device, MobileSafari and webinspectord are all running.
      # Match the installed host SafariDriver to Xcode and iOS 27.0 exactly.
      xcode_contents=/Applications/Xcode_27.0.app/Contents
      sudo xcode-select --switch "$xcode_contents/Developer"
      xcodebuild -version
      driver_version="$(/usr/bin/safaridriver --version)"
      echo "$driver_version"
      [[ "$driver_version" == "Included with Safari 27.0"* ]]
      sdk="$(xcrun --sdk iphonesimulator --show-sdk-version)"
      [[ "$sdk" == 27.0 ]]
      SIM_UDID="$(xcrun simctl list devices available -j | python3 -c '
import json,os,sys
devices=json.load(sys.stdin)["devices"]
runtime="com.apple.CoreSimulator.SimRuntime.iOS-"+sys.argv[1].replace(".", "-")
# Do not depend on the order of iPhone Duo and iPad mini entries.
model={"iPhone":"iPhone 17","iPad":"iPad Air 11-inch (M4)"}[os.environ["NATIVE_TARGET"]]
for d in devices.get(runtime, []):
    if d["name"] == model and d.get("isAvailable", True):
        print(d["udid"])
        sys.exit(0)
sys.exit("No matching "+model+" simulator for "+runtime)
' "$sdk")"
      export SIM_UDID
    fi
    sudo /usr/bin/safaridriver --enable
    if [[ "$NATIVE_TARGET" != Mac ]]; then
      # Xcode 27 hosts the simulator UI in Device Hub, outside Developer.
      # Select the same booted device that SafariDriver will request.
      xcrun simctl bootstatus "$SIM_UDID" -b
      hub="$xcode_contents/Applications/DeviceHub.app"
      test -d "$hub"
      open -a "$hub" "devices://manage/select?id=$SIM_UDID"
      xcrun simctl launch "$SIM_UDID" com.apple.mobilesafari
      touch driver-start
      /usr/bin/safaridriver --diagnose -p 4445 > driver.log 2>&1 &
    else
      /usr/bin/safaridriver -p 4445 > driver.log 2>&1 &
    fi
    driver_pid=$!
    wait_http http://127.0.0.1:4445/status
    ;;
  Android)
    export PATH="$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$ANDROID_HOME/cmdline-tools/latest/bin:$PATH"
    if [[ ! -w /dev/kvm ]]; then sudo setfacl -m "u:$(id -un):rw" /dev/kvm; fi
    # Give both SDK tools the same private home, including the AVD descriptor.
    # Linux defaults can differ between avdmanager and the emulator.
    ANDROID_USER_HOME="$(mktemp -d "${RUNNER_TEMP:?}/kova-android.XXXXXXXX")"
    export ANDROID_USER_HOME
    export ANDROID_EMULATOR_HOME="$ANDROID_USER_HOME"
    export ANDROID_AVD_HOME="$ANDROID_USER_HOME/avd"
    mkdir -p "$ANDROID_AVD_HOME"
    image="system-images;android-34;google_apis;x86_64"
    sdkmanager --install "$image" "emulator" "platform-tools"
    avdmanager create avd -n kova-public --device pixel_6 -k "$image" \
      --path "$ANDROID_AVD_HOME/kova-public.avd" <<<no
    test -s "$ANDROID_AVD_HOME/kova-public.ini"
    emulator -list-avds | tee driver.log | grep -Fx kova-public
    adb start-server
    emulator -avd kova-public -no-audio -no-window -no-boot-anim -no-snapshot -gpu swiftshader >> driver.log 2>&1 &
    emulator_pid=$!
    # Detect a failed launch immediately and keep the driver's error in the job log.
    for _ in {1..180}; do
      if ! kill -0 "$emulator_pid" 2>/dev/null; then
        tail -80 driver.log >&2
        exit 1
      fi
      if [[ "$(adb -e get-state 2>/dev/null || true)" == device ]]; then break; fi
      sleep 2
    done
    timeout 10 adb -e wait-for-device
    for _ in {1..150}; do
      if [[ "$(adb shell getprop sys.boot_completed | tr -d '\r')" == 1 ]]; then break; fi
      sleep 2
    done
    test "$(adb shell getprop sys.boot_completed | tr -d '\r')" = 1
    adb shell pm path com.android.chrome | grep -q 'package:'
    adb reverse tcp:4189 tcp:4189
    adb reverse tcp:4191 tcp:4191
    ;;
  *) exit 1 ;;
esac
if [[ -n "${KOVA_SAFARI_PROFILE:-}" ]]; then
  [[ "$NATIVE_TARGET" == Mac && "${KOVA_NATIVE_MAGNIFY:-}" != true ]]
  node scripts/public-qa/native-safari-profiles.mjs
elif [[ "${KOVA_NATIVE_MAGNIFY:-}" == true ]]; then
  node scripts/public-qa/native-magnify.mjs
else
  node scripts/public-qa/native-browser.mjs
fi
