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
# Playwright invokes apt-get via sudo. A slow download can outlive the npx
# timeout and still own the dpkg lock when the second attempt starts.
# Let APT wait for its own lock, within the existing per-attempt deadline.
apt_options="$(sudo mktemp /etc/apt/apt.conf.d/99kova-playwright-XXXXXXXX)"
mirror_changed=false
restore_apt() {
  local status=$?
  if [[ "$mirror_changed" == true ]]; then
    printf '%s\n' "$original_mirrors" | sudo tee /etc/apt/apt-mirrors.txt >/dev/null || status=1
  fi
  sudo rm -- "$apt_options" || status=1
  exit "$status"
}
trap restore_apt EXIT
sudo tee "$apt_options" >/dev/null <<'APT'
DPkg::Lock::Timeout "120";
Acquire::http::Timeout "25";
Acquire::https::Timeout "25";
Acquire::Retries "2";
APT

# A stalled HTTP download on the runner can outlive its parent and
# block the next install. Prefer HTTPS on the same signed Ubuntu mirrors.
primary="$(printf '%s\n' "$original_mirrors" | sed -E 's#^http://((azure\.)?archive|security)\.ubuntu\.com/ubuntu/#https://\1.ubuntu.com/ubuntu/#')"
if [[ "$primary" != "$original_mirrors" ]]; then
  mirror_changed=true
  printf '%s\n' "$primary" | sudo tee /etc/apt/apt-mirrors.txt >/dev/null
fi

if timeout --signal=TERM --kill-after=10s 360s \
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
mirror_changed=true
printf '%s\tpriority:1\n%s\tpriority:2\n' \
  "$fallback" "https://security.ubuntu.com/ubuntu/" \
  | sudo tee /etc/apt/apt-mirrors.txt >/dev/null

if timeout --signal=TERM --kill-after=10s 360s \
    npx --no-install playwright install --with-deps "$@"; then
  exit 0
fi

echo "::error::Both runner-default and alternate signed Ubuntu mirrors failed browser installation" >&2
exit 1
