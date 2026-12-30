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
# Preserve the runner configuration for restoration after any mirror switch;
# an alternate official mirror is attempted only when that real install fails.
# Avoid curl HEAD probes: they can reject valid APT endpoints on cloud runners.
original_mirrors="$(cat /etc/apt/apt-mirrors.txt)"
# A timed-out npx can leave its privileged apt-get child finishing a download.
# Wait for the kernel to release its POSIX locks before changing package sources.
# The files persist when idle. Never unlink them or terminate the lock holder.
wait_for_apt() {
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

}

# A third-party feed (e.g. Microsoft's prod archive) can block apt update
# even when Ubuntu is healthy. For the fallback only, keep Noble's original
# Ubuntu source, suites and keyring. Playwright runs apt through sudo, so a
# caller's APT_CONFIG environment variable would not reliably reach it.
apt_override=""
restore_sources() {
  if [[ -n "$apt_override" ]]; then sudo rm -f -- "$apt_override"; fi
  printf '%s\n' "$original_mirrors" | sudo tee /etc/apt/apt-mirrors.txt >/dev/null
}
# On hosted WebKit and Firefox jobs the HTTP Azure mirror can take longer than
# the entire install budget just to download compiler dependencies.
# Prefer the signed HTTPS Ubuntu archive before starting any downloads.
primary="$original_mirrors"
if [[ "${RUNNER_ENVIRONMENT:-}" == github-hosted && ( " $* " == *" webkit "* || " $* " == *" firefox "* ) && "$original_mirrors" == *"http://azure.archive.ubuntu.com/"* ]]; then
  wait_for_apt
  trap restore_sources EXIT
  primary="https://archive.ubuntu.com/ubuntu/"
  printf '%s\n' "$primary" | sudo tee /etc/apt/apt-mirrors.txt >/dev/null
fi
if timeout --signal=TERM --kill-after=10s 360s \
    npx --no-install playwright install --with-deps "$@"; then
  exit 0
fi
echo "::warning::Runner's signed Ubuntu mirror could not install browser dependencies" >&2

wait_for_apt
trap restore_sources EXIT
if [[ "${RUNNER_ENVIRONMENT:-}" == github-hosted && -s /etc/apt/sources.list.d/ubuntu.sources ]]; then
  apt_override="$(sudo mktemp /etc/apt/apt.conf.d/99-kova-XXXXXXXX)"
  printf '%s\n' 'Dir::Etc::sourcelist "/etc/apt/sources.list.d/ubuntu.sources";' \
    'Dir::Etc::sourceparts "-";' | sudo tee "$apt_override" >/dev/null
fi

if [[ "$primary" == *"azure.archive.ubuntu.com"* ]]; then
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

echo "::error::Both runner-default and alternate signed Ubuntu mirrors failed browser installation" >&2
exit 1
