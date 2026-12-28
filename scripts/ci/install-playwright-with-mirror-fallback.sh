#!/usr/bin/env bash
# Install the exact Playwright browsers and native dependencies, using only
# Ubuntu's existing signed archive mirrors. Do not waive tests on network errors.
set -euo pipefail

if (( $# == 0 )); then
  echo "At least one Playwright browser is required" >&2
  exit 64
fi

# GitHub runners can have a different apt layout. Preserve that layout when
# the reviewed apt-mirrors file is absent.
if [[ ! -f /etc/apt/apt-mirrors.txt ]]; then
  exec npx --no-install playwright install --with-deps "$@"
fi

source /etc/os-release
if [[ -z "${VERSION_CODENAME:-}" ]]; then
  echo "::error::Cannot determine the Ubuntu release for a signed mirror check" >&2
  exit 1
fi

# The default Ubuntu archive has repeatedly failed DNS on hosted runners.
# The runner's original mirror configuration is the first signed APT source;
# an alternate official mirror is attempted only when that real install fails.
# Avoid curl HEAD probes: they can reject valid APT endpoints on cloud runners.
original_mirrors="$(cat /etc/apt/apt-mirrors.txt)"
# WebKit alone can require over 200 MB of native downloads on a fresh runner.
# Let apt finish normally before invoking the lock-safe mirror fallback.
first_attempt=360s
if (( $# > 1 )) || [[ "$1" == webkit ]]; then
  first_attempt=720s
fi
if timeout --signal=TERM --kill-after=10s "$first_attempt" \
    npx --no-install playwright install --with-deps "$@"; then
  exit 0
fi
echo "::warning::Runner's signed Ubuntu mirror could not install browser dependencies" >&2

# A timed-out npx can leave its privileged apt-get child finishing a download.
# Wait for the kernel to release its POSIX locks before changing package sources.
# The files persist when idle. Never unlink them or terminate the lock holder.
if ! sudo timeout --kill-after=5s 120s /usr/bin/python3 -I - <<'PY'
import fcntl

for path in (
    "/var/lib/apt/lists/lock",
    "/var/lib/dpkg/lock-frontend",
    "/var/lib/dpkg/lock",
    "/var/cache/apt/archives/lock",
):
    try:
        with open(path, "rb") as handle:
            fcntl.lockf(handle, fcntl.LOCK_SH)
    except FileNotFoundError:
        pass
PY
then
  echo "::error::Could not confirm release of package manager locks; keeping original mirrors" >&2
  exit 1
fi

if [[ "$original_mirrors" == *"azure.archive.ubuntu.com"* ]]; then
  fallback="https://archive.ubuntu.com/ubuntu/"
else
  fallback="https://azure.archive.ubuntu.com/ubuntu/"
fi
printf '%s\tpriority:1\n%s\tpriority:2\n' \
  "$fallback" "https://security.ubuntu.com/ubuntu/" \
  | sudo tee /etc/apt/apt-mirrors.txt >/dev/null

if timeout --signal=TERM --kill-after=10s 360s \
    npx --no-install playwright install --with-deps "$@"; then
  exit 0
fi

# Leave this ephemeral runner with its original approved signed sources.
printf '%s\n' "$original_mirrors" | sudo tee /etc/apt/apt-mirrors.txt >/dev/null
echo "::error::Both runner-default and alternate signed Ubuntu mirrors failed browser installation" >&2
exit 1
