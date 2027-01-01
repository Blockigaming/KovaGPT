// Capture decoded source pixels separately from density-corrected CSS dimensions.
export async function inspectArtwork() {
  const rows = [];
  const sources = new Map();
  const decoded = new Map();
  for (const img of document.querySelectorAll("img")) {
    if (!img.getClientRects().length) continue;
    if (img.loading === "lazy") img.loading = "eager";
    if (!img.complete)
      await new Promise((resolve, reject) => {
        img.addEventListener("load", resolve, { once: true });
        img.addEventListener("error", () => reject(Error("Failed " + img.src)), { once: true });
      });
    await img.decode().catch((e) => {
      throw Error("DOM decode " + img.src + " " + e);
    });
    const src = img.currentSrc || img.src;
    if (!img.naturalWidth || !img.naturalHeight) throw Error("Undecodable image: " + src);
    const url = new URL(src);
    let probe = sources.get(src) ?? img;
    // Safari can report the rendered dimensions for a CSS-sized image.
    // Decode the selected resource independently, including plain img tags.
    if (typeof Image !== "undefined" && !sources.has(src)) {
      probe = new Image();
      await new Promise((resolve, reject) => {
        probe.onload = resolve;
        probe.onerror = () => reject(Error("Probe " + src));
        probe.src = src;
      });
      // Wait for the detached image to finish decoding in Safari. Reuse
      // only the probe, never the eight independent DOM geometry checks.
      if (probe.decode) await probe.decode();
      sources.set(src, probe);
      if (!probe.naturalWidth || !probe.naturalHeight)
        throw Error("Invalid source dimensions: " + src);
    }
    // WebKit may reuse a subsampled decode even for a detached Image.
    // Decode the selected About or Overview asset from bytes, independently
    // of the layout cache. Keep the DOM decode and density checks above/below.
    if (decoded.has(src)) probe = decoded.get(src);
    else if (
      (url.pathname.startsWith("/images/about/") ||
        url.pathname === "/images/overview/editorial-watercolors.avif") &&
      typeof createImageBitmap === "function"
    ) {
      const response = await fetch(src, { redirect: "error", credentials: "omit" });
      if (!response.ok) throw Error("Artwork fetch failed " + src);
      const bitmap = await createImageBitmap(await response.blob());
      try {
        if (!bitmap.width || !bitmap.height) throw Error("Invalid bitmap " + src);
        probe = { naturalWidth: bitmap.width, naturalHeight: bitmap.height };
        decoded.set(src, probe);
      } finally {
        bitmap.close();
      }
    }
    const width = probe.naturalWidth,
      height = probe.naturalHeight;
    const rect = img.getBoundingClientRect();
    const { objectFit: fit, imageRendering } = getComputedStyle(img);
    // A filter on a containing element also affects its rasterized children.
    // Backdrop-filter acts behind the surface and is deliberately separate.
    const filters = [];
    for (let node = img; node; node = node.parentElement) {
      const filter = getComputedStyle(node).filter;
      if (filter !== "none") filters.push(filter);
    }
    const ratios = [rect.width / width, rect.height / height];
    const scale =
      fit === "contain"
        ? Math.min(...ratios)
        : fit === "scale-down"
          ? Math.min(1, ...ratios)
          : fit === "none"
            ? 1
            : Math.max(...ratios);
    // Pinching shrinks the visual viewport without changing the CSS image
    // bounds or the browser DPR. Count it exactly once, separately from tab zoom.
    const visualScale = globalThis.visualViewport?.scale ?? 1;
    if (!(Number.isFinite(visualScale) && visualScale > 0)) throw Error("Invalid visual scale");
    const demand = scale * devicePixelRatio * visualScale;
    const scalable = /\.svg$/i.test(url.pathname) || src.startsWith("data:image/svg+xml");
    const path = url.protocol === "data:" ? "inline" : url.pathname;
    const tile = img.closest(".overview-artwork");
    if (tile) {
      const subjects = [
        "models",
        "research",
        "create",
        "work",
        "voice",
        "workspace",
        "connections",
        "api",
      ];
      const subject = tile.dataset.artwork;
      const index = subjects.indexOf(subject);
      const bounds = tile.getBoundingClientRect();
      const centerX = (bounds.x + bounds.width / 2 - rect.x) / rect.width;
      const centerY = (bounds.y + bounds.height / 2 - rect.y) / rect.height;
      if (
        path !== "/images/overview/editorial-watercolors.avif" ||
        index < 0 ||
        width < 1536 ||
        height < 1024 ||
        rect.width > width + 0.5 ||
        rect.height > height + 0.5 ||
        !(bounds.width > 0 && bounds.height > 0 && rect.width > 0 && rect.height > 0) ||
        bounds.width > rect.width / 2 + 0.5 ||
        bounds.height > rect.height / 4 + 0.5 ||
        Math.abs(centerX - ((index % 2) + 0.5) / 2) * rect.width > 1 ||
        Math.abs(centerY - (Math.floor(index / 2) + 0.5) / 4) * rect.height > 1
      )
        throw Error(
          "Missing, enlarged or misaligned Overview artwork " +
            subject +
            " " +
            JSON.stringify({ path, width, height, bounds, rect, centerX, centerY }),
        );
    }
    rows.push({
      ...(tile ? { subject: tile.dataset.artwork } : {}),
      path,
      width,
      height,
      cssWidth: rect.width,
      cssHeight: rect.height,
      scalable,
      fit,
      imageRendering,
      filters,
      dpr: devicePixelRatio,
      scale,
      visualScale,
      requiredWidth: Math.ceil(width * demand),
      requiredHeight: Math.ceil(height * demand),
      densityShortfall: !scalable && demand > 1.01,
    });
    if (
      location.pathname === "/" &&
      path.startsWith("/images/classroom-hero") &&
      (scale > 1.01 ||
        (width < 1485 &&
          (demand > 1.01 ||
            matchMedia("(min-width: 1024px), (min-resolution: 2dppx), (any-pointer: coarse)")
              .matches)))
    )
      throw Error("Undersized classroom artwork " + JSON.stringify(rows.at(-1)));
    if (path.startsWith("/images/about/") && (Math.max(...ratios) > 1.01 || width < 1400))
      throw Error("Undersized About artwork " + JSON.stringify(rows.at(-1)));
    if (
      location.pathname === "/features" &&
      path.startsWith("/images/features/") &&
      (!(rect.width > 0 && rect.height > 0) ||
        rect.width > width + 0.5 ||
        rect.height > height + 0.5)
    )
      throw Error("Missing or enlarged Features artwork " + JSON.stringify(rows.at(-1)));
  }
  if (
    location.pathname === "/overview" &&
    new Set(rows.map((r) => r.subject).filter(Boolean)).size !== 8
  )
    throw Error("Missing one or more of the eight Overview paintings");
  if (
    location.pathname === "/" &&
    !rows.some((r) => /^\/images\/classroom-hero-restored(?:-768)?\.webp$/.test(r.path))
  )
    throw Error("Missing classroom artwork");
  if (location.pathname === "/about") {
    for (const name of ["vision", "structure", "future"])
      if (!rows.some((r) => r.path === "/images/about/" + name + ".webp"))
        throw Error("Missing artwork " + name);
  }
  if (location.pathname === "/features") {
    for (const name of ["ink-circle", "ideas-in-motion", "pigment-bloom"])
      if (!rows.some((r) => r.path === "/images/features/" + name + ".avif"))
        throw Error("Missing Features artwork " + name);
  }
  return rows;
}
