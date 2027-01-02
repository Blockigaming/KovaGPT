// Lab only. Run on a dedicated, signed-out, offline USB Android phone with
// Chrome set up for testing. Playwright restarts Chrome on this device.
// Start the isolated local preview from the extracted PR artifact, then run
// KOVA_TEST_PHONE=<serial> KOVA_BUILD_SHA=<head> node scripts/public-qa/physical-android.mjs
// No device selection by default. Hosted jobs must keep using their emulator.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { androidDriver, runNative } from "./native-browser.mjs";

export function verifyLabPhone(env, previewSha, device) {
  assert.ok(!env.CI && !env.GITHUB_ACTIONS, "Physical checks require an isolated local lab");
  assert.match(env.KOVA_BUILD_SHA, /^[a-f0-9]{40}$/);
  assert.equal(previewSha, env.KOVA_BUILD_SHA);
  assert.match(env.KOVA_TEST_PHONE, /^[a-zA-Z0-9][a-zA-Z0-9._-]+$/);
  assert.equal(device.serial, env.KOVA_TEST_PHONE);
  assert.doesNotMatch(device.serial, /^emulator-/i);
  assert.match(device.transport, /^usb:\S+$/);
  assert.ok(["", "0"].includes(device.qemu));
  assert.ok(["", "0"].includes(device.bootQemu));
  assert.ok(device.model.trim().length > 0);
  assert.ok(device.hardware.trim().length > 0);
  assert.doesNotMatch(
    device.model + " " + device.hardware,
    /emulator|goldfish|ranchu|cuttlefish|sdk_gphone|vbox/i,
  );
  assert.match(device.android, /^\d+(\.\d+)*$/);
  assert.equal(device.airplane, "1");
  assert.equal(device.wifi, "0");
  return {
    browser: "Chrome",
    transport: "USB",
    model: device.model,
    android: device.android,
    labPhone: true,
  };
}

async function run(env) {
  assert.ok(
    !env.CI && !env.GITHUB_ACTIONS && !env.ADB_SERVER_SOCKET && !env.ANDROID_ADB_SERVER_PORT,
  );
  const serial = env.KOVA_TEST_PHONE;
  assert.match(serial, /^[a-zA-Z0-9][a-zA-Z0-9._-]+$/);
  const preview = readFileSync("preview.sha", "utf8").trim();
  assert.equal(preview, env.KOVA_BUILD_SHA);
  const adb = (...args) =>
    execFileSync("adb", ["-s", serial, ...args], { encoding: "utf8", timeout: 10000 }).trim();
  const get = (name) => adb("shell", "getprop", name);
  const identity = verifyLabPhone(env, preview, {
    serial: adb("get-serialno"),
    transport: adb("get-devpath"),
    qemu: get("ro.kernel.qemu"),
    bootQemu: get("ro.boot.qemu"),
    model: get("ro.product.model"),
    hardware: get("ro.hardware"),
    android: get("ro.build.version.release"),
    airplane: adb("shell", "settings", "get", "global", "airplane_mode_on"),
    wifi: adb("shell", "settings", "get", "global", "wifi_on"),
  });
  const { _android } = await import("playwright-core");
  const devices = await _android.devices({ omitDriverInstall: true });
  const bound = [];
  let driver;
  try {
    assert.equal(devices.length, 1, "Connect only the dedicated test phone");
    const [device] = devices;
    assert.equal(device.serial(), serial);
    for (const port of ["tcp:4189", "tcp:4191"]) {
      adb("reverse", "--no-rebind", port, port);
      bound.push(port);
    }
    driver = await androidDriver(device, identity);
    await runNative(driver, "Android", preview, "physical-evidence/" + preview);
  } finally {
    if (!driver) await Promise.allSettled(devices.map((d) => d.close()));
    for (const port of bound) adb("reverse", "--remove", port);
  }
}

if (import.meta.main) await run(process.env);
