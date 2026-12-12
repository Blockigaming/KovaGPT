const SVG_NS = "http://www.w3.org/2000/svg";

/** Capture theme-dependent attributes before the SVG leaves the page. */
export function serializeChartSvg(svg: SVGSVGElement) {
  const snapshot = svg.cloneNode(true) as SVGSVGElement;
  snapshot.setAttribute("xmlns", SVG_NS);
  const { width, height } = svg.getBoundingClientRect();
  snapshot.setAttribute("width", String(Math.round(width)));
  snapshot.setAttribute("height", String(Math.round(height)));
  snapshot.style.color = getComputedStyle(svg).color;
  const source = svg.querySelectorAll<SVGElement>(
    "path,rect,circle,polygon,polyline,line,text,tspan",
  );
  const copies = snapshot.querySelectorAll<SVGElement>(
    "path,rect,circle,polygon,polyline,line,text,tspan",
  );
  for (const [index, node] of source.entries()) {
    const computed = getComputedStyle(node);
    for (const property of [
      "fill",
      "stroke",
      "stroke-width",
      "stroke-dasharray",
      "font-family",
      "font-size",
      "font-weight",
    ]) {
      const value = computed.getPropertyValue(property);
      if (value) copies[index].style.setProperty(property, value);
    }
  }
  return new XMLSerializer().serializeToString(snapshot);
}

/** Export the complete heatmap, including columns and rows outside its scroll viewport. */
export function serializeHeatmap(table: HTMLTableElement) {
  const svg = document.createElementNS(SVG_NS, "svg");
  const bounds = table.getBoundingClientRect();
  svg.setAttribute("xmlns", SVG_NS);
  svg.setAttribute("width", String(Math.ceil(bounds.width)));
  svg.setAttribute("height", String(Math.ceil(bounds.height)));
  svg.setAttribute("viewBox", `0 0 ${bounds.width} ${bounds.height}`);
  const backdrop = document.createElementNS(SVG_NS, "rect");
  backdrop.setAttribute("width", "100%");
  backdrop.setAttribute("height", "100%");
  const paper = getComputedStyle(table).getPropertyValue("--background").trim();
  if (CSS.supports("color", paper)) backdrop.setAttribute("fill", paper);
  else
    backdrop.setAttribute(
      "fill",
      document.documentElement.classList.contains("dark") ? "#181818" : "#fff",
    );
  svg.append(backdrop);
  for (const row of table.rows) {
    for (const cell of row.cells) {
      const layout = cell.getBoundingClientRect();
      const style = getComputedStyle(cell);
      const x = layout.left - bounds.left;
      const y = layout.top - bounds.top;
      const tint = document.createElementNS(SVG_NS, "rect");
      tint.setAttribute("x", String(x));
      tint.setAttribute("y", String(y));
      tint.setAttribute("width", String(layout.width));
      tint.setAttribute("height", String(layout.height));
      tint.setAttribute("fill", style.backgroundColor);
      const text = document.createElementNS(SVG_NS, "text");
      text.setAttribute("x", String(x + 8));
      text.setAttribute("y", String(y + layout.height / 2));
      text.setAttribute("dominant-baseline", "middle");
      text.setAttribute("fill", style.color);
      text.setAttribute("font-size", style.fontSize);
      text.setAttribute("font-family", style.fontFamily);
      text.textContent = cell.innerText;
      svg.append(tint, text);
    }
  }
  return new XMLSerializer().serializeToString(svg);
}
