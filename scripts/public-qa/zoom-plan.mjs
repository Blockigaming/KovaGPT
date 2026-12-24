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
export function layoutScale(engine, factor) {
  return engine === "firefox" ? 60 / Math.round(60 / factor) : factor;
}
