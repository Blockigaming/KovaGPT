export const routes = [
  "/contact-support",
  "/help",
  "/status",
  "/privacy",
  "/terms",
  "/refund",
  "/legal",
  "/",
  "/about",
  "/overview",
  "/features",
  "/pricing",
  "/pricing#compare-plans",
  "/download",
  "/getting-started",
  "/use-cases",
  "/changelog",
  "/resources/faq",
  "/resources/supported-countries",
  "/resources/supported-languages",
  "/contact",
  "/academy",
  "/features/chat",
  "/modes",
  "/features/search",
  "/gpts",
  "/features/reasoning",
  "/features/images",
  "/features/files",
  "/features/projects",
  "/features/library",
  "/features/memory",
  "/features/personalization",
  "/features/security",
  "/features/mobile",
  "/connections/github",
  "/connections/google-drive",
  "/connections/gmail",
  "/connections/google-calendar",
  "/connections/notion",
  "/connections/linear",
  "/connections/microsoft-teams",
  "/connections/sharepoint",
  "/connections/outlook",
  "/connections/outlook-calendar",
  "/connections/onedrive",
  "/connections/slack",
  "/connections/android-health-connect",
  "/connections/apple-health",
  "/connections/etoro",
];

export const profiles = {
  phone320: [320, 700],
  phone375: [375, 812],
  phone390: [390, 844],
  phone412: [412, 915],
  phone430: [430, 932],
  wide320: [700, 320],
  wide375: [812, 375],
  wide390: [844, 390],
  wide412: [915, 412],
  wide430: [932, 430],
  tablet768: [768, 1024],
  tablet820: [820, 1180],
  tablet1024: [1024, 768],
  tablet1180: [1180, 820],
  desktop1280: [1280, 800],
  desktop1440: [1440, 900],
  desktop1728: [1728, 1117],
  desktop1920: [1920, 1080],
};
export const nativeZoom = [
  0.25,
  1 / 3,
  0.5,
  2 / 3,
  0.75,
  0.8,
  0.9,
  1,
  1.1,
  1.25,
  1.5,
  1.75,
  2,
  2.5,
  3,
  4,
  5,
];
export const textSizes = [100, 125, 150, 200];
export const themes = ["light", "dark"];
export const pointers = ["mouse", "touch"];
export const primaryPointer = (config) => (config.touch ? "touch" : "mouse");
// Exercise both pointer types independently. Run the keyboard path once,
// in the profile's original browser context, including hybrid devices.
export const methodsFor = (config, input) =>
  input === primaryPointer(config) ? [input, "keyboard"] : [input];
export const tiers = ["free", "plus", "pro"];
export const modes = ["chromium", "firefox", "webkit", "forced"].flatMap((engine) =>
  ["standard", "reduced"].map((motion) => engine + "_" + motion),
);
// Desktop viewport reflow simulates the page area at a given zoom. A pinch
// on a phone changes the visual viewport, not the layout viewport.
export const targets = Object.keys(profiles).flatMap((profile) =>
  (profile.startsWith("desktop") ? [100, 125, 150, 200, 300, 400] : [100]).map(
    (zoom) => profile + "-" + zoom,
  ),
);
// Only Chromium implements an independent mobile visual viewport scale
// through Playwright's CDP bridge. Keep mobile layout and DPR unchanged.
export const pinchTargets = Object.keys(profiles)
  .filter((profile) => !profile.startsWith("desktop"))
  .flatMap((profile) => [125, 150, 200, 300, 400].map((zoom) => profile + "-" + zoom));
export const pinchGroups = { pinch_a: pinchTargets.slice(0, 35), pinch_b: pinchTargets.slice(35) };
export const canPinch = (mode) => /^(chromium|forced)_/.test(mode);
export function configuration(mode, target, text) {
  if (
    !modes.includes(mode) ||
    !(targets.includes(target) || (canPinch(mode) && pinchTargets.includes(target))) ||
    !textSizes.includes(text)
  )
    throw Error("Unknown interaction configuration " + [mode, target, text].join("/"));
  const [engine, motion] = mode.split("_");
  const [profile, scale] = target.split("-");
  const zoom = Number(scale);
  const [screenWidth, screenHeight] = profiles[profile];
  const forced = engine === "forced";
  const browserName = forced ? "chromium" : engine;
  const touch = !profile.startsWith("desktop");
  const iphone = browserName === "webkit" && /^(phone|wide)/.test(profile);
  const reflow = touch ? 100 : zoom;
  return {
    key: [mode, target, text].join("-"),
    browserName,
    profile,
    motion,
    forced,
    text,
    zoom,
    pinch: touch ? zoom : 100,
    width: Math.floor((screenWidth * 100) / reflow),
    height: Math.floor((screenHeight * 100) / reflow),
    screenWidth,
    screenHeight,
    touch,
    iphone,
    dpr: iphone ? 3 : touch ? 2 : zoom / 100,
  };
}
export function allConfigurations() {
  return modes.flatMap((mode) =>
    (canPinch(mode) ? targets.concat(pinchTargets) : targets).flatMap((target) =>
      textSizes.map((size) => configuration(mode, target, size)),
    ),
  );
}
export function selected(env = process.env) {
  return configuration(env.MODE, env.TARGET, Number(env.TEXT_SIZE));
}
export function register(markdown) {
  const rows = markdown.split(/\r?\n/).filter((line) => /^- \[[ xX]\]/.test(line));
  const paths = [
    ...new Set(
      rows.flatMap((line) => [...line.matchAll(/\x60(\/[^\s\x60]*)\x60/g)].map((m) => m[1])),
    ),
  ];
  if (paths.length < 161) throw Error("Incomplete destination register");
  return { paths, unlinked: rows.filter((line) => !/\x60\//.test(line)) };
}
export const manualPath = (path) =>
  /^\/(?:api|oauth|auth\/callback|logout|signout|sign-out|billing\/checkout)(?:\/|$)/i.test(
    new URL(path, "http://127.0.0.1:4189").pathname,
  ) || path.includes("...");
