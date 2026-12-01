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
