export function artworkFixture(route) {
  const sample = (path, width, height) => ({
    path,
    width,
    height,
    cssWidth: width / 2,
    cssHeight: height / 2,
    scale: 0.5,
    fit: "cover",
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
        ...sample("/images/overview/editorial-watercolors.avif", 1024, 680),
        subject,
      }),
    );
  return [];
}
