#!/usr/bin/env bash
# Install the pinned Playwright browsers and their signed OS dependencies.
# Native runners need the complete dependency install before the launch gate.
set -euo pipefail
if [[ "$#" -eq 0 ]]; then
  echo "::error::At least one Playwright browser is required"
  exit 64
fi
# Official, version-matched CI image includes native libraries and pinned browsers.
# Verify each requested browser is present; Playwright will fail if it is not.
if [[ "${PLAYWRIGHT_BROWSERS_PATH:-}" == "/ms-playwright" ]]; then
  npx --no-install playwright install "$@"
  exit 0
fi
# Preserve the runner's signed mirror first, then use the existing bounded
# fallback to an alternate official Ubuntu mirror. Do not continue with only
# browser binaries after an incomplete native dependency installation.
exec bash "$(dirname "${BASH_SOURCE[0]}")/install-playwright-with-mirror-fallback.sh" "$@"
