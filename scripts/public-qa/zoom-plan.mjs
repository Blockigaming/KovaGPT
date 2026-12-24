import { nativeZoom, selected, themes } from "./matrix.mjs";

// Include Firefox's preset levels and the additional cross-engine checkpoints.
export const firefoxZoom = [
  0.3, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.2, 1.25, 1.33, 1.5, 1.7, 1.75, 2, 2.4, 2.5, 3, 4,
  5,
];

export function zoomPlan(env = process.env) {
  const config = selected(env);
  const preference = env.KOVA_ZOOM_PREFERENCE ?? "normal";
  if (
    !themes.includes(env.KOVA_NATIVE_ZOOM) ||
    (env.KOVA_ZOOM_SYSTEM !== undefined &&
      (!["win32", "darwin"].includes(env.KOVA_ZOOM_SYSTEM) ||
        env.KOVA_ZOOM_CHANNEL !== undefined)) ||
    !["chromium", "firefox"].includes(config.browserName) ||
    (env.KOVA_ZOOM_CHANNEL !== undefined &&
      (config.browserName !== "chromium" ||
        !["chrome", "msedge"].includes(env.KOVA_ZOOM_CHANNEL))) ||
    config.touch ||
    config.zoom !== 100 ||
    config.text !== 100 ||
    !["normal", "more"].includes(preference) ||
    (config.forced && preference !== "normal")
  )
    throw Error("Invalid native zoom configuration");
  return {
    config,
    mode: config.forced ? "forced" : preference,
    factors: config.browserName === "firefox" ? firefoxZoom : nativeZoom,
  };
}

// Gecko uses an integral number of layout units per physical pixel.
// Keep the exact requested API level and validate the resulting scale separately.
export function layoutScale(engine, factor, initialDpr = 1) {
  const units = Math.round(60 / initialDpr);
  // Gecko stores its full zoom as a float. At 2x density, for example,
  // 240% resolves to just below 12.5 layout units per device pixel.
  return engine === "firefox"
    ? units / Math.round(Math.fround(units / Math.fround(factor)))
    : factor;
}

// A native desktop may start at a higher display density than Linux CI.
// Require independent OS and browser measurements before touching tab zoom.
export function verifyZoomDesktop(host, env, dpr) {
  const system = env.KOVA_ZOOM_SYSTEM;
  if (system === undefined) {
    if (host !== undefined || Math.abs(dpr - 1) >= 0.005 || !Number.isFinite(dpr))
      throw Error("Invalid Linux zoom baseline");
    return;
  }
  const expected = {
    win32: { runner: "Windows", platform: /^Win/ },
    darwin: { runner: "macOS", platform: /^Mac/ },
  }[system];
  if (
    !expected ||
    host?.system !== system ||
    host.runner !== expected.runner ||
    !expected.platform.test(host.platform) ||
    !Number.isFinite(host.initialDpr) ||
    ![1, 1.25, 1.5, 2].includes(host.initialDpr) ||
    !Number.isFinite(dpr) ||
    Math.abs(dpr - host.initialDpr) >= 0.005
  )
    throw Error("Mismatched desktop zoom host or initial display density");
}
