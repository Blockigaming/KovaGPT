import { expectedSecondary } from "../../scripts/public-qa/secondary-controls.mjs";
import { mainTargets, groups } from "../../scripts/public-qa/paths.mjs";
import { artworkSummary } from "../../scripts/public-qa/coverage.mjs";
export function artworkFixture(route) {
  const sample = (path, width, height) => ({
    path,
    width,
    height,
    cssWidth: width / 2,
    cssHeight: height / 2,
    scale: 0.5,
    fit: "cover",
    imageRendering: "auto",
    filters: [],
    dpr: 2,
    scalable: false,
    densityShortfall: false,
  });
  if (route === "/") return [sample("/images/classroom-hero-restored.webp", 1485, 1059)];
  if (route === "/features")
    return [
      sample("/images/features/ink-circle.avif", 640, 470),
      sample("/images/features/ideas-in-motion.avif", 1400, 400),
      sample("/images/features/pigment-bloom.avif", 640, 476),
    ];
  if (route === "/about")
    return ["vision", "structure", "future"].map((name) =>
      sample("/images/about/" + name + ".webp", 1500, 760),
    );
  if (route === "/overview")
    return ["models", "research", "create", "work", "voice", "workspace", "connections", "api"].map(
      (subject) => ({
        ...sample("/images/overview/editorial-watercolors.avif", 1536, 1024),
        subject,
      }),
    );
  return [];
}

export function linkFixture(route) {
  return mainTargets[route]
    .filter((value) => /^(\/|#|mailto:|kovagpt:)/.test(value))
    .map((target) => ({
      href: new URL(target, "http://127.0.0.1:4189" + route).href,
      trusted: true,
      intercepted: true,
      onTarget: true,
    }));
}
export function traceFixture(method) {
  return {
    source: method,
    clicked: true,
    frames: [10, 27, 44].map((time) => [time, 80, 44, true, 0]),
  };
}

export function settingFixture(
  route,
  { width, height, dpr, theme, motion, percent, mode, methods },
) {
  const sample = {
    width,
    height,
    dpr,
    dark: theme === "dark",
    reduced: motion === "reduced",
    more: mode === "more",
    forced: mode === "forced",
    path: route.split("#")[0],
    comparison: route === "/pricing#compare-plans",
    font: (16 * percent) / 100,
    overflow: 0,
  };
  const images = artworkFixture(route).map((row) => ({
    ...row,
    dpr,
    densityShortfall: row.scale * dpr > 1.01,
  }));
  return {
    samples: [sample, { ...sample }],
    inputs: methods.map((method) => ({
      method,
      skip: { focused: true, position: "fixed", visible: true },
      header: route === "/" ? "sign-in focus" : width < 1024 ? "menu" : "home link",
      support: route === "/contact-support",
      secondary: expectedSecondary(route, width),
      links: linkFixture(route),
    })),
    choices: (groups[route] ?? []).flatMap(([selector, names]) =>
      names.flatMap((label) =>
        methods.map((method) => ({ selector, label, method, trace: traceFixture(method) })),
      ),
    ),
    images,
    review: artworkSummary(images, route),
  };
}
