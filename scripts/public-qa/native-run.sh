#!/usr/bin/env bash
# Ephemeral GitHub-hosted runners only. Never attach to a developer's device.
set -euo pipefail
[[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_ENVIRONMENT:-}" == github-hosted ]]
xcode_contents=/Applications/Xcode_27.0.app/Contents
select_simulator() {
  # SafariDriver 27.0.1 cannot discover Safari in a 27.2 simulator even
  # when the device, MobileSafari and webinspectord are all running.
  # Match the installed host SafariDriver to Xcode and iOS 27.0 exactly.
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
}

boot_simulator() {
  [[ "$NATIVE_TARGET" == iPhone || "$NATIVE_TARGET" == iPad ]]
  [[ "$SIM_UDID" =~ ^[[:xdigit:]]{8}(-[[:xdigit:]]{4}){3}-[[:xdigit:]]{12}$ ]]
  echo "Booting selected $NATIVE_TARGET simulator"
  # Xcode 27 hosts the simulator UI in Device Hub, outside Developer.
  # Select the same booted device that SafariDriver will request.
  xcrun simctl bootstatus "$SIM_UDID" -b
  # XCTest activates Safari and verifies foreground status itself. A separate
  # simctl launch can race XCTest and restart its destination during boot.
  hub="$xcode_contents/Applications/DeviceHub.app"
  test -d "$hub"
  open -a "$hub" "devices://manage/select?id=$SIM_UDID"
  # Keep the simulator visible for XCTest too. Do not launch a second Safari.
  if [[ "${KOVA_NATIVE_MAGNIFY:-}" == true ]]; then return 0; fi
  # Keep the booted destination warm. Rebooting repeats runtime migration
  # and can strand Device Hub on an unavailable simulator.
  if ! python3 -c 'import subprocess,sys; subprocess.run(sys.argv[1:],timeout=300,check=True)' \
    xcrun simctl launch "$SIM_UDID" com.apple.mobilesafari; then
    echo "::warning::Retrying only MobileSafari on the existing simulator"
    python3 - "$SIM_UDID" <<'PYTHON'
import subprocess, sys
subprocess.run(["xcrun", "simctl", "launch", "--terminate-running-process",
                sys.argv[1], "com.apple.mobilesafari"], timeout=300, check=True)
PYTHON
  fi
}

# Child of the zoom driver. The parent owns the preview and shutdown trap.
if [[ "${1:-}" == --boot-simulator ]]; then
  [[ "${KOVA_NATIVE_MAGNIFY:-}" == true ]]
  boot_simulator
  exit 0
fi

tar -xzf preview.tgz
test "$(cat preview.sha)" = "$KOVA_BUILD_SHA"
preview_port=4189
preview_args=(--duration-ms=18900000)
if [[ "${KOVA_NATIVE_MAGNIFY:-}" == true && "$NATIVE_TARGET" != Android ]]; then
  preview_port=4192
  preview_args+=(--apple-zoom-upstream)
fi
node scripts/azure/local-preview.mjs "${preview_args[@]}" > preview.log 2>&1 &
preview=$!
cleanup() {
  local status=$?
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
    if [[ $status -ne 0 ]]; then
      # Record Chrome's process exit reason before the ephemeral AVD is gone.
      # Keep page contents and the system log out of the uploaded evidence.
      timeout 10 adb -e shell dumpsys activity exit-info com.android.chrome \
        | grep -E 'ApplicationExitInfo|reason=|status=|pss=|rss=' >> driver.log || true
    fi
    kill "$emulator_pid" || true
  fi
  if [[ -n "${SIM_UDID:-}" ]]; then
    # Retain host diagnostics when a simulator stalls during a page as well
    # as when SafariDriver fails to discover the device.
    if [[ -n "${driver_pid:-}" && $status -ne 0 ]]; then
      # On Xcode 27 the launcher PID may not occur in any log filename.
      # Record the selected simulator even when no session log was produced.
      mkdir -p native-evidence/discovery
      {
        printf 'head=%s target=%s udid=%s driver_pid=%s\n' "$KOVA_BUILD_SHA" "$NATIVE_TARGET" "$SIM_UDID" "$driver_pid"
        xcode-select -p
        /usr/bin/safaridriver --version
        df -h "$HOME"
        vm_stat
        xcrun simctl list devices booted | grep -F "$SIM_UDID" || echo "Selected simulator not booted"
        xcrun simctl spawn "$SIM_UDID" launchctl list | grep -Ei 'mobilesafari|webinspectord' || echo "No matching simulator services listed"
      } > native-evidence/discovery/host.txt 2>&1 || echo "Could not capture simulator metadata" >&2
      # After testing begins, verbose logs may contain screenshots and
      # session content. Only collect the original discovery logs on startup.
      if [[ -d "$HOME/Library/Logs/com.apple.WebDriver" && ! -e "native-evidence/$NATIVE_TARGET.jsonl" ]]; then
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
wait_http "http://127.0.0.1:$preview_port/terms"

case "$NATIVE_TARGET" in
  Mac|iPhone|iPad)
    # Avoid multiplying screenshot decode workers alongside the simulator.
    export VIPS_CONCURRENCY=1
    if [[ "${KOVA_NATIVE_MAGNIFY:-}" != true ]]; then sudo /usr/bin/safaridriver --enable; fi
    if [[ "$NATIVE_TARGET" != Mac ]]; then
      select_simulator
      # For zoom, apple-input starts this same simulator after compilation.
      if [[ "${KOVA_NATIVE_MAGNIFY:-}" != true ]]; then boot_simulator; fi
    fi
    # Wait for the inspection service on this device before SafariDriver discovery.
    if [[ "$NATIVE_TARGET" != Mac && "${KOVA_NATIVE_MAGNIFY:-}" != true ]]; then
      for _ in {1..30}; do
        services="$(xcrun simctl spawn "$SIM_UDID" launchctl list || true)"
        if grep -qi webinspectord <<<"$services" && grep -qi mobilesafari <<<"$services"; then break; fi
        sleep 1
      done
    fi
    # The native zoom helper drives the browser UI directly. SafariDriver
    # isolates its window from that input and is used for page actions only.
    if [[ "${KOVA_NATIVE_MAGNIFY:-}" != true ]]; then
      if [[ "$NATIVE_TARGET" != Mac ]]; then
        touch driver-start
        /usr/bin/safaridriver --diagnose -p 4445 > driver.log 2>&1 &
      else
        /usr/bin/safaridriver -p 4445 > driver.log 2>&1 &
      fi
      driver_pid=$!
      wait_http http://127.0.0.1:4445/status
    fi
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
    # Reserve space for Chrome's renderer during long tap and screenshot runs.
    emulator -avd kova-public -memory 4096 -no-audio -no-window -no-boot-anim -no-snapshot -gpu swiftshader >> driver.log 2>&1 &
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
    adb -e shell svc power stayon true
    adb -e shell wm dismiss-keyguard
    adb shell pm path com.android.chrome | grep -q 'package:'
    adb reverse tcp:4189 tcp:4189
    adb reverse tcp:4191 tcp:4191
    node scripts/public-qa/android-ready.mjs | tee -a driver.log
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
