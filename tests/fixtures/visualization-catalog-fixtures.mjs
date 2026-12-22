/** Illustrative contract fixtures, never real user/provider measurements. */
export function visualizationFixture(entry) {
  const base = {
    type: entry.renderer,
    catalogId: entry.id,
    title: `${entry.name} · illustrative contract fixture`,
    xKey: "name",
    keys: ["value"],
    data: [
      { name: "A", value: 2 },
      { name: "B", value: 5 },
      { name: "C", value: 3 },
    ],
  };
  const numeric = {
    xKey: "x",
    keys: ["y"],
    data: [
      { x: 0, y: 0.1 },
      { x: 0.25, y: 0.35 },
      { x: 1, y: 0.9 },
    ],
  };
  const flow = {
    data: [
      {
        source: "Input",
        target: "Process",
        value: 5,
        sourceX: 0,
        sourceY: 0,
        targetX: 1,
        targetY: 1,
      },
      {
        source: "Process",
        target: "Output",
        value: 4,
        sourceX: 1,
        sourceY: 1,
        targetX: 2,
        targetY: 2,
      },
    ],
  };
  const observed = {
    keys: ["sample"],
    data: [1, 2, 2, 3, 5, 8, 9, 12].map((sample) => ({ sample })),
  };
  const ohlc = {
    data: [
      { name: "Day 1", open: 10, high: 15, low: 8, close: 12, volume: 20 },
      { name: "Day 2", open: 12, high: 17, low: 10, close: 14, volume: 30 },
    ],
  };
  const grid = {
    data: [0, 1, 2].flatMap((x) => [0, 1, 2].map((y) => ({ x, y, z: x * x + y * y }))),
  };
  switch (entry.renderer) {
    case "scene":
      return {
        ...base,
        description: `Illustrative ${entry.name} geometry contract. This fixture checks safe marks, not the domain analysis.`,
        data: [
          {
            mark: "line",
            x: 70,
            y: 60,
            x2: 70,
            y2: 520,
            stroke: "#64748b",
            label: "Reference axis",
          },
          { mark: "line", x: 70, y: 520, x2: 930, y2: 520, stroke: "#64748b" },
          {
            mark: "rect",
            x: 150,
            y: 160,
            width: 210,
            height: 140,
            rx: 12,
            fill: "#3b82f6",
            label: "Illustrative geometry",
          },
          {
            mark: "circle",
            x: 660,
            y: 230,
            r: 80,
            fill: "#14b8a6",
            label: "Illustrative geometry",
          },
          { mark: "line", x: 360, y: 230, x2: 580, y2: 230, stroke: "#64748b" },
          { mark: "text", x: 500, y: 70, text: entry.name, anchor: "middle", fontSize: 24 },
          {
            mark: "text",
            x: 500,
            y: 570,
            text: "Geometry contract sample — not a domain verification",
            anchor: "middle",
            fontSize: 16,
          },
        ],
      };
    case "function":
    case "connected-scatter":
    case "scatter":
    case "hexbin":
      return { ...base, ...numeric };
    case "bubble":
      return {
        ...base,
        ...numeric,
        sizeKey: "size",
        data: numeric.data.map((row, i) => ({ ...row, size: i + 1 })),
      };
    case "sankey":
    case "alluvial":
    case "chord":
    case "network":
      return { ...base, ...flow };
    case "histogram":
    case "box":
    case "violin":
    case "density":
    case "ridgeline":
    case "strip":
    case "beeswarm":
    case "raincloud":
    case "rug":
    case "ecdf":
    case "stem-leaf":
    case "frequency-polygon":
      return { ...base, ...observed };
    case "candlestick":
    case "ohlc":
    case "heikin-ashi":
    case "volume":
      return { ...base, ...ohlc };
    case "surface":
    case "mesh":
    case "contour":
      return { ...base, ...grid };
    case "scatter-3d":
      return {
        ...base,
        data: [
          { x: 0, y: 1, z: 2 },
          { x: 1, y: 2, z: 0 },
          { x: 2, y: 0, z: 1 },
        ],
      };
    case "vector-field":
      return {
        ...base,
        data: [
          { x: 0, y: 0, dx: 1, dy: 0 },
          { x: 1, y: 0, dx: 0, dy: 1 },
          { x: 0, y: 1, dx: -1, dy: 0 },
        ],
      };
    case "timeline":
      return {
        ...base,
        data: [
          { name: "First event", date: "2026-01-01" },
          { name: "Second event", date: "2026-02-01" },
        ],
      };
    case "gantt":
      return {
        ...base,
        data: [
          { name: "Research", start: "2026-01-01", end: "2026-01-03" },
          { name: "Review", start: "2026-01-04", end: "2026-01-05" },
        ],
      };
    case "calendar-heatmap":
      return {
        ...base,
        xKey: "date",
        data: [
          { date: "2026-01-01", value: 2 },
          { date: "2026-01-02", value: 5 },
        ],
      };
    case "sunburst":
    case "icicle":
      return {
        ...base,
        data: [
          { name: "Root/One/A", value: 2 },
          { name: "Root/One/B", value: 3 },
          { name: "Root/Two/C", value: 4 },
        ],
      };
    case "choropleth":
      return {
        ...base,
        data: [
          { name: "Canada", value: 2 },
          { name: "France", value: 5 },
        ],
      };
    case "point-map":
    case "density-map":
    case "route-map":
    case "globe":
      return {
        ...base,
        data: [
          { name: "Boston", lat: 42.36, lon: -71.06, value: 2 },
          { name: "London", lat: 51.51, lon: -0.13, value: 5 },
        ],
      };
    case "range":
    case "interval":
    case "confidence-band":
      return {
        ...base,
        data: [
          { name: "A", low: 1, value: 2, high: 3 },
          { name: "B", low: 3, value: 5, high: 7 },
        ],
      };
    case "error-bars":
      return {
        ...base,
        data: [
          { name: "A", value: 2, error: 0.5 },
          { name: "B", value: 5, error: 1 },
        ],
      };
    case "slope":
    case "parallel-coordinates":
    case "donut-rings":
      return {
        ...base,
        keys: ["before", "after"],
        data: [
          { name: "A", before: 2, after: 4 },
          { name: "B", before: 5, after: 3 },
        ],
      };
    case "gauge":
      return { ...base, data: [{ name: "Completion", value: 65, min: 0, max: 100, target: 80 }] };
    case "progress-rings":
      return {
        ...base,
        data: [
          { name: "A", value: 65, max: 100 },
          { name: "B", value: 35, max: 50 },
        ],
      };
    case "polar-line":
      return {
        ...base,
        data: [
          { angle: 0, radius: 1 },
          { angle: 90, radius: 2 },
          { angle: 180, radius: 1.5 },
          { angle: 270, radius: 2 },
          { angle: 360, radius: 1 },
        ],
      };
    case "ternary":
      return {
        ...base,
        data: [
          { name: "A", a: 1, b: 0, c: 0 },
          { name: "B", a: 1, b: 1, c: 1 },
        ],
      };
    case "satellite-map":
      return {
        ...base,
        data: [
          { date: "2021-09-21", west: -180, south: -90, east: 180, north: 90, layer: "terra" },
        ],
      };
    case "movement-map":
      return {
        ...base,
        data: [
          { track: "Journey", time: 0, lat: 42.36, lon: -71.06 },
          { track: "Journey", time: 5, lat: 48, lon: -35 },
          { track: "Journey", time: 10, lat: 51.51, lon: -0.13 },
        ],
      };
    case "volume-rendering":
      return {
        ...base,
        data: [0, 1, 2, 3].flatMap((x) =>
          [0, 1, 2, 3].flatMap((y) =>
            [0, 1, 2, 3].map((z) => ({
              x,
              y,
              z,
              value: Math.exp(-((x - 1.5) ** 2 + (y - 1.5) ** 2 + (z - 1.5) ** 2) / 2),
            })),
          ),
        ),
      };
    default:
      return base;
  }
}
