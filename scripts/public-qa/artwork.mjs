// Capture decoded source pixels separately from density-corrected CSS dimensions.
export async function inspectArtwork() {
  const rows = [];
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
    let probe = img;
    if (img.srcset || img.closest("picture")) {
      probe = new Image();
      await new Promise((resolve, reject) => {
        probe.onload = resolve;
        probe.onerror = () => reject(Error("Probe " + src));
        probe.src = src;
      });
      if (!probe.naturalWidth || !probe.naturalHeight)
        throw Error("Invalid source dimensions: " + src);
    }
    const width = probe.naturalWidth,
      height = probe.naturalHeight;
    const rect = img.getBoundingClientRect();
    const fit = getComputedStyle(img).objectFit;
    const ratios = [rect.width / width, rect.height / height];
    const scale =
      fit === "contain"
        ? Math.min(...ratios)
        : fit === "scale-down"
          ? Math.min(1, ...ratios)
          : fit === "none"
            ? 1
            : Math.max(...ratios);
    const scalable = /\.svg$/i.test(url.pathname) || src.startsWith("data:image/svg+xml");
    const path = url.protocol === "data:" ? "inline" : url.pathname;
    rows.push({
      path,
      width,
      height,
      cssWidth: rect.width,
      cssHeight: rect.height,
      scalable,
      fit,
      dpr: devicePixelRatio,
      scale,
      densityShortfall: !scalable && scale * devicePixelRatio > 1.01,
    });
    if (path.startsWith("/images/about/") && (Math.max(...ratios) > 1.01 || width < 1400))
      throw Error("Undersized About artwork " + JSON.stringify(rows.at(-1)));
  }
  if (location.pathname === "/about") {
    for (const name of ["vision", "structure", "future"])
      if (!rows.some((r) => r.path === "/images/about/" + name + ".webp"))
        throw Error("Missing artwork " + name);
  }
  return rows;
}
