// sys.boot_completed precedes Play Services initialization on a fresh API 34
// emulator. Chrome depends on its FontsProvider and Android terminates Chrome
// when that process is replaced. Check readiness before opening a test page.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { performance } from "node:perf_hooks";

const provider = "com.google.android.gms.persistent";

function providerPid() {
  const result = spawnSync("adb", ["-e", "shell", "pidof", provider], {
    timeout: 10000,
    encoding: "utf8",
  });
  if (result.error) throw result.error;
  if (result.status === 1 && !result.stderr.trim() && !result.stdout.trim()) return "";
  assert.equal(result.status, 0, "Cannot inspect " + provider + ": " + result.stderr);
  return result.stdout.trim();
}

export async function waitForFontProvider(readPid, now, pause) {
  // The latest observed dependency exit was ~157 seconds after boot.
  // Require the same live PID throughout the startup window, within a
  // bounded setup phase. Never restart Chrome or replay a failed case.
  const deadline = now() + 360000;
  let previous;
  let since;
  while (now() < deadline) {
    const pid = readPid();
    const time = now();
    if (time >= deadline) break;
    if (!/^[1-9]\d*$/.test(pid)) {
      previous = undefined;
    } else if (pid !== previous) {
      previous = pid;
      since = time;
      console.log("Waiting for Android FontsProvider host to settle, PID", pid);
    } else if (time - since >= 180000) {
      return pid;
    }
    await pause(3000);
  }
  throw Error("Android FontsProvider host did not stabilize before Chrome startup");
}

if (import.meta.main) {
  assert.equal(process.env.GITHUB_ACTIONS, "true");
  assert.equal(process.env.RUNNER_ENVIRONMENT, "github-hosted");
  assert.equal(process.env.NATIVE_TARGET, "Android");
  const pid = await waitForFontProvider(providerPid, () => performance.now(), sleep);
  console.log("Android FontsProvider host stable, PID", pid);
}
