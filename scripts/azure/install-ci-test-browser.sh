#!/usr/bin/env bash
# Playwright's Linux dependencies come from Ubuntu. Keep the runner's optional
# Microsoft product feed out of this one install, then restore it unchanged.
set -euo pipefail

optional_source="/etc/apt/sources.list.d/microsoft-prod.list"
source_backup=""

restore_source() {
  local result=$?
  trap - EXIT
  if [[ -n "$source_backup" && -f "$source_backup/microsoft-prod.list" ]]; then
    if [[ -e "$optional_source" || -L "$optional_source" ]]; then
      echo "::error::The optional Microsoft source changed during browser installation; preserving its backup."
      exit 1
    fi
    if ! sudo mv -- "$source_backup/microsoft-prod.list" "$optional_source"; then
      echo "::error::Could not restore the optional Microsoft source; preserving its backup."
      exit 1
    fi
  fi
  if [[ -n "$source_backup" ]]; then
    rmdir -- "$source_backup"
  fi
  exit "$result"
}
trap restore_source EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

if [[ -e "$optional_source" || -L "$optional_source" ]]; then
  if [[ ! -f "$optional_source" || -L "$optional_source" ]]; then
    echo "::error::Refusing to move an unexpected Microsoft APT source."
    exit 1
  fi
  node --input-type=module - "$optional_source" <<'NODE'
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const lines = readFileSync(process.argv[2], "utf8")
  .split(/\r?\n/)
  .map((line) => line.replace(/#.*$/, "").trim())
  .filter(Boolean);
const microsoftNoble = /^deb(?:-src)?\s+(?:\[[^\]\r\n]+\]\s+)?https:\/\/packages\.microsoft\.com\/ubuntu\/24\.04\/prod\/?\s+noble\s+main$/;
assert.ok(
  lines.length > 0 && lines.every((line) => microsoftNoble.test(line)),
  "Refusing to move an APT source that contains anything other than the optional Microsoft Noble feed",
);
NODE
  source_backup="$(mktemp -d "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/kova-azure-browser-apt.XXXXXX")"
  sudo mv -- "$optional_source" "$source_backup/microsoft-prod.list"
fi

# Preserve signed package validation and fail on any dependency or launch error.
bash scripts/ci/install-playwright-browsers.sh chromium
node scripts/ci/assert-playwright-native-runtime.mjs chromium
