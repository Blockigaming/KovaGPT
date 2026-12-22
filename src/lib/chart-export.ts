export type ChartAnnotation = { at: string; text: string };

const namespace = "http://www.w3.org/2000/svg";
const excluded =
  "svg,script,style,button,input,select,option,[hidden],.sr-only,.recharts-tooltip-wrapper";
const transparent = (color: string) =>
  !color || color === "transparent" || /rgba\([^)]*,\s*0\)$/u.test(color);

export async function chartImageData(source: HTMLImageElement, signal?: AbortSignal) {
  if (signal?.aborted) throw new Error("Export canceled.");
  if (!source.complete || !source.naturalWidth)
    throw new Error(
      "Wait for the map imagery to load before exporting, or export its data as CSV.",
    );
  const url = new URL(source.currentSrc || source.src);
  if (url.origin !== "https://gibs.earthdata.nasa.gov" || url.username || url.password)
    throw new Error("This image source cannot be embedded safely. Export its data as CSV.");
  let response: Response;
  try {
    response = await fetch(url, {
      credentials: "omit",
      mode: "cors",
      signal: signal
        ? AbortSignal.any([signal, AbortSignal.timeout(8000)])
        : AbortSignal.timeout(8000),
    });
  } catch {
    throw new Error("The imagery provider did not allow image export. Export its data as CSV.");
  }
  if (!response.ok) throw new Error("Map imagery is unavailable for export. Try CSV instead.");
  const type = (response.headers.get("content-type") ?? "").split(";", 1)[0].trim();
  const declared = Number(response.headers.get("content-length") ?? 0);
  if (!/^image\/(?:png|jpeg|webp)$/u.test(type) || declared > 12_000_000 || !response.body) {
    await response.body?.cancel();
    throw new Error("The imagery cannot be embedded in this export. Try CSV instead.");
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let bytes = 0;
  try {
    for (;;) {
      if (signal?.aborted) throw new Error("Export canceled.");
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 12_000_000)
        throw new Error("The imagery cannot be embedded in this export. Try CSV instead.");
      chunks.push(new Uint8Array(value));
    }
  } catch (error) {
    await reader.cancel();
    throw error;
  } finally {
    reader.releaseLock();
  }
  if (signal?.aborted) throw new Error("Export canceled.");
  const blob = new Blob(chunks, { type });
  return await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    const cancel = () => {
      reader.abort();
      reject(new Error("Export canceled."));
    };
    signal?.addEventListener("abort", cancel, { once: true });
    reader.onload = () => {
      signal?.removeEventListener("abort", cancel);
      if (signal?.aborted) reject(new Error("Export canceled."));
      else resolve(String(reader.result));
    };
    reader.onerror = () => {
      signal?.removeEventListener("abort", cancel);
      reject(new Error("Could not read the map image for export."));
    };
    reader.readAsDataURL(blob);
  });
}

/** Export only trusted renderer geometry and inert text; never model HTML or external links. */
export async function displayedChartSvg(
  root: HTMLElement,
  title: string,
  notes: ChartAnnotation[],
  signal?: AbortSignal,
) {
  if (signal?.aborted) throw new Error("Export canceled.");
  const rootBox = root.getBoundingClientRect();
  for (const image of root.querySelectorAll("img")) {
    if (!image.complete || !image.naturalWidth || getComputedStyle(image).visibility === "hidden")
      throw new Error(
        "Wait for the map imagery to load before exporting, or export its data as CSV.",
      );
  }
  const visible = (element: Element) => {
    const box = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    return (
      box.width > 1 && box.height > 1 && style.visibility !== "hidden" && style.display !== "none"
    );
  };
  const svgs = Array.from(root.querySelectorAll("svg")).filter(visible);
  const html = Array.from(root.querySelectorAll<HTMLElement>("*")).filter(
    (element) => element instanceof HTMLElement && !element.closest(excluded) && visible(element),
  );
  const boxes = [
    rootBox,
    ...svgs.map((item) => item.getBoundingClientRect()),
    ...html.map((item) => item.getBoundingClientRect()),
  ];
  const left = Math.min(...boxes.map((box) => box.left));
  const top = Math.min(...boxes.map((box) => box.top));
  const width = Math.max(320, Math.ceil(Math.max(...boxes.map((box) => box.right)) - left));
  const contentHeight = Math.max(120, Math.ceil(Math.max(...boxes.map((box) => box.bottom)) - top));
  const noteStyle = getComputedStyle(root);
  const measure = document.createElement("canvas").getContext("2d");
  if (measure)
    measure.font = `${noteStyle.fontWeight} ${noteStyle.fontSize} ${noteStyle.fontFamily}`;
  const noteLines: string[] = [];
  for (const note of notes) {
    let line = "";
    for (const character of `${note.at}: ${note.text}`) {
      const next = line + character;
      if (line && (measure ? measure.measureText(next).width : next.length * 8) > width - 24) {
        noteLines.push(line);
        line = character;
      } else line = next;
    }
    if (line) noteLines.push(line);
  }
  const noteHeight = Math.max(20, (parseFloat(noteStyle.fontSize) || 14) * 1.5);
  const height = contentHeight + 12 + noteLines.length * noteHeight;
  if (width > 8000 || height > 12000)
    throw new Error(
      "This view is too large for an image. Narrow its range or export all data as CSV.",
    );
  const output = document.createElementNS(namespace, "svg");
  output.setAttribute("xmlns", namespace);
  output.setAttribute("viewBox", `0 0 ${width} ${height}`);
  output.setAttribute("width", String(width));
  output.setAttribute("height", String(height));
  const metadata = document.createElementNS(namespace, "title");
  metadata.textContent = title;
  output.append(metadata);
  const appendRect = (
    x: number,
    y: number,
    w: number,
    h: number,
    fill: string,
    radius = 0,
    stroke = "none",
    strokeWidth = 0,
  ) => {
    const node = document.createElementNS(namespace, "rect");
    for (const [key, value] of Object.entries({
      x,
      y,
      width: w,
      height: h,
      fill,
      rx: radius,
      stroke,
      "stroke-width": strokeWidth,
    }))
      node.setAttribute(key, String(value));
    output.append(node);
  };
  let background = root.closest<HTMLElement>(".kova-chart-workbench");
  while (background && transparent(getComputedStyle(background).backgroundColor))
    background = background.parentElement;
  appendRect(
    0,
    0,
    width,
    height,
    background ? getComputedStyle(background).backgroundColor : "#ffffff",
  );
  // Native heatmaps/tables retain their real cell colors; legends retain swatches.
  for (const element of html) {
    const style = getComputedStyle(element);
    const box = element.getBoundingClientRect();
    const border = parseFloat(style.borderTopWidth) || 0;
    if (!transparent(style.backgroundColor) || border)
      appendRect(
        box.left - left,
        box.top - top,
        box.width,
        box.height,
        transparent(style.backgroundColor) ? "none" : style.backgroundColor,
        parseFloat(style.borderRadius) || 0,
        border ? style.borderTopColor : "none",
        border,
      );
  }
  for (const source of html.filter(
    (element): element is HTMLImageElement => element instanceof HTMLImageElement,
  )) {
    const data = await chartImageData(source, signal);
    if (signal?.aborted) throw new Error("Export canceled.");
    const box = source.getBoundingClientRect();
    const node = document.createElementNS(namespace, "image");
    for (const [key, value] of Object.entries({
      x: box.left - left,
      y: box.top - top,
      width: box.width,
      height: box.height,
      href: data,
    }))
      node.setAttribute(key, String(value));
    output.append(node);
  }
  for (const source of svgs) {
    const bounds = source.getBoundingClientRect();
    if (bounds.width < 20 || bounds.height < 20) continue;
    const clone = source.cloneNode(true) as SVGSVGElement;
    const sourceElements = [source, ...source.querySelectorAll("*")];
    const cloneElements = [clone, ...clone.querySelectorAll("*")];
    for (let index = 0; index < cloneElements.length; index++) {
      const node = cloneElements[index] as SVGElement;
      const style = getComputedStyle(sourceElements[index]);
      for (const property of [
        "fill",
        "stroke",
        "stroke-width",
        "stroke-dasharray",
        "fill-opacity",
        "stroke-opacity",
        "opacity",
        "font-family",
        "font-size",
        "font-weight",
        "text-anchor",
        "color",
      ]) {
        const value = style.getPropertyValue(property);
        if (value && !value.includes("url(")) node.style.setProperty(property, value);
      }
      for (const attribute of Array.from(node.attributes)) {
        if (
          /^on/iu.test(attribute.name) ||
          (/href$/iu.test(attribute.name) && !attribute.value.startsWith("#"))
        )
          node.removeAttribute(attribute.name);
      }
    }
    clone.querySelectorAll("script,foreignObject,image,style").forEach((node) => node.remove());
    clone.setAttribute("x", String(bounds.left - left));
    clone.setAttribute("y", String(bounds.top - top));
    clone.setAttribute("width", String(bounds.width));
    clone.setAttribute("height", String(bounds.height));
    output.append(clone);
  }
  const text = (value: string, x: number, y: number, style: CSSStyleDeclaration) => {
    const node = document.createElementNS(namespace, "text");
    for (const [key, content] of Object.entries({
      x,
      y,
      fill: style.color,
      "font-family": style.fontFamily,
      "font-size": style.fontSize,
      "font-weight": style.fontWeight,
    }))
      node.setAttribute(key, String(content));
    node.textContent = value;
    output.append(node);
  };
  // Range geometry preserves wrapping, table values and non-SVG captions.
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const parent = node.parentElement;
    if (!parent || parent.closest(excluded) || !visible(parent) || !node.textContent?.trim())
      continue;
    const style = getComputedStyle(parent);
    const lines: { value: string; x: number; y: number }[] = [];
    for (const match of node.textContent.matchAll(/\S+\s*/gu)) {
      const range = document.createRange();
      range.setStart(node, match.index!);
      range.setEnd(node, match.index! + match[0].length);
      const box = range.getBoundingClientRect();
      if (!box.width || !box.height) continue;
      const y = box.bottom - top - (parseFloat(style.fontSize) || 14) * 0.2;
      const previous = lines.at(-1);
      if (previous && Math.abs(previous.y - y) < 1) previous.value += match[0];
      else lines.push({ value: match[0], x: box.left - left, y });
    }
    for (const line of lines) text(line.value, line.x, line.y, style);
  }
  noteLines.forEach((line, index) =>
    text(line, 12, contentHeight + noteHeight + index * noteHeight, noteStyle),
  );
  return { text: new XMLSerializer().serializeToString(output), width, height };
}
