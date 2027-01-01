import { chartVariant, normalizeChartVariant } from "./chart-variants.ts";
import {
  SPECIALTY_CHART_TYPES,
  isSpecialtyType,
  specialtyChartFits,
} from "./specialty-chart-data.ts";
import { responseFences } from "../lib/response-fences.mjs";
import { getVisualization } from "../lib/visualization-catalog.mjs";
import { catalogRowsFit } from "../lib/chart-catalog-math.mjs";
import {
  calendarCells,
  chordLayout,
  gridFromRows,
  numbersOf,
  pathHierarchy,
} from "../lib/chart-extra-math.mjs";

export const CHART_TYPES = [
  "bar",
  "line",
  "pie",
  "donut",
  "scatter",
  "horizontal-bar",
  "stacked-bar",
  "step",
  "area",
  "stacked-area",
  "heatmap",
  "radar",
  "candlestick",
  "histogram",
  "percent-stacked-bar",
  "funnel",
  "conversion-funnel",
  "bubble",
  "treemap",
  "sankey",
  "waterfall",
  "range",
] as const;
/** Extended families, each with its own data shape; they render in ChatChartExtra. */
const EXTRA_RENDERERS = [
  "grouped-bar",
  "diverging-bar",
  "dot",
  "lollipop",
  "strip",
  "slope",
  "bump",
  "streamgraph",
  "sparkline",
  "small-multiples",
  "polar-area",
  "connected-scatter",
  "density",
  "box",
  "violin",
  "ridgeline",
  "calendar-heatmap",
  "sunburst",
  "icicle",
  "alluvial",
  "chord",
  "timeline",
  "gantt",
  "ohlc",
  "volume",
  "error-bars",
  "confidence-band",
  "interval",
  "function",
  "contour",
  "surface",
  "mesh",
  "scatter-3d",
  "line-3d",
  "bar-3d",
  "volume-3d",
  "wireframe",
  "vector-field",
  "choropleth",
  "point-map",
  "route-map",
  "density-map",
  "dot-density-map",
  "cartogram",
  "geographic-flow",
  "geographic-contour",
  "combo",
  ...SPECIALTY_CHART_TYPES,
] as const;
export type ExtraChartType = (typeof EXTRA_RENDERERS)[number];
export const CATALOG_CHART_TYPES = [
  "scene",
  "unit",
  "gauge",
  "progress-rings",
  "radial-bar",
  "polar-line",
  "network",
  "parallel-coordinates",
  "ternary",
  "beeswarm",
  "ecdf",
  "rug",
  "stem-leaf",
  "frequency-polygon",
  "hexbin",
  "percent-stacked-area",
  "heikin-ashi",
  "word-cloud",
  "donut-rings",
  "exploded-pie",
  "raincloud",
  "globe",
  "satellite-map",
  "movement-map",
  "volume-rendering",
] as const;
// List each chart name once, but keep alternate renderers for unnumbered specialty data.
export const EXTRA_CHART_TYPES = EXTRA_RENDERERS.filter(
  (type) => !(CATALOG_CHART_TYPES as readonly string[]).includes(type),
);
export type CatalogChartType = (typeof CATALOG_CHART_TYPES)[number];
export type ChartType = (typeof CHART_TYPES)[number] | ExtraChartType | CatalogChartType;
export const isCatalogChartType = (type: string): type is CatalogChartType =>
  (CATALOG_CHART_TYPES as readonly string[]).includes(type);
export const isExtraChartType = (type: string): type is ExtraChartType =>
  (EXTRA_RENDERERS as readonly string[]).includes(type);

const num = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);
const chartTime = (value: unknown) => {
  if (num(value)) return true;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};

/** Does the data fit the extended type's shape? Mirrors what ChatChartExtra needs. */
export function extraChartFits(spec: ChartSpec): boolean {
  const xKey = spec.xKey ?? "name";
  const keys = spec.keys?.length
    ? spec.keys
    : [...new Set(spec.data.flatMap((row) => Object.keys(row)))].filter(
        (key) => key !== xKey && spec.data.some((row) => num(row[key])),
      );
  const rows = spec.data;
  const all = (fields: string[]) => rows.every((row) => fields.every((field) => num(row[field])));
  switch (spec.type) {
    case "strip":
    case "box":
    case "violin":
    case "density":
    case "ridgeline":
      return keys.length > 0 && keys.some((key) => numbersOf(rows, key).length >= 2);
    case "slope":
      return keys.length >= 2 && rows.every((row) => num(row[keys[0]]) && num(row[keys[1]]));
    case "connected-scatter":
    case "function":
      return rows.every((row) => num(row[xKey])) && keys.length > 0;
    case "polar-area":
      return !!keys[0] && rows.every((row) => !num(row[keys[0]]) || (row[keys[0]] as number) >= 0);
    case "calendar-heatmap":
      return !!keys[0] && !!calendarCells(rows, xKey, keys[0]);
    case "sunburst":
    case "icicle":
      return !!keys[0] && !!pathHierarchy(rows, xKey, keys[0]);
    case "alluvial":
      return !!sankeyData({ ...spec, type: "sankey" });
    case "chord":
      return !!chordLayout(rows);
    case "timeline":
      return rows.every((row) => chartTime(row.date ?? row.start));
    case "gantt":
      return rows.every(
        (row) =>
          (num(row.start) && num(row.end) && (row.end as number) >= (row.start as number)) ||
          (chartTime(row.start) &&
            chartTime(row.end) &&
            typeof row.start === typeof row.end &&
            String(row.end) >= String(row.start)),
      );
    case "ohlc":
    case "volume":
      return !!candlestickRows({ ...spec, type: "candlestick" });
    case "error-bars":
      return (
        !!keys[0] &&
        rows.every((row) => num(row[keys[0]]) && num(row.error) && Number(row.error) >= 0)
      );
    case "confidence-band":
    case "interval":
      return rows.every(
        (row) => all(["low", "high"]) && (row.high as number) >= (row.low as number),
      );
    case "contour":
    case "surface":
    case "mesh":
    case "wireframe":
      return !!gridFromRows(rows);
    case "scatter-3d":
    case "line-3d":
    case "bar-3d":
      return all(["x", "y", "z"]);
    case "volume-3d":
      return all(["x", "y", "z", "value"]);
    case "vector-field":
      return all(["x", "y", "dx", "dy"]);
    case "choropleth":
      return !!keys[0] && rows.every((row) => typeof row[xKey] === "string");
    case "geographic-contour":
      return (
        rows.every(
          ({ lat, lon }) => num(lat) && Math.abs(lat) <= 90 && num(lon) && Math.abs(lon) <= 180,
        ) && !!gridFromRows(rows.map(({ lat, lon, value }) => ({ x: lon, y: lat, z: value })))
      );
    case "geographic-flow":
      return rows.every(
        ({ lat, lon, toLat, toLon, value }) =>
          num(lat) &&
          Math.abs(lat) <= 90 &&
          num(lon) &&
          Math.abs(lon) <= 180 &&
          num(toLat) &&
          Math.abs(toLat) <= 90 &&
          num(toLon) &&
          Math.abs(toLon) <= 180 &&
          num(value) &&
          value > 0,
      );
    case "point-map":
    case "route-map":
    case "density-map":
    case "dot-density-map":
    case "cartogram":
      if (
        (spec.type === "dot-density-map" || spec.type === "cartogram") &&
        (rows.length > 80 ||
          !keys[0] ||
          !all([keys[0]]) ||
          !rows.some((row) => Number(row[keys[0]]) > 0) ||
          rows.some((row) => Number(row[keys[0]]) < 0 || Number(row[keys[0]]) > 1e100))
      )
        return false;
      return rows.every(
        (row) =>
          num(row.lat) &&
          num(row.lon ?? row.lng) &&
          Math.abs(row.lat as number) <= 90 &&
          Math.abs((row.lon ?? row.lng) as number) <= 180,
      );
    default:
      return keys.length > 0;
  }
}

const CHART_TOOLS = [
  "filter",
  "palette",
  "series",
  "range",
  "hierarchy",
  "analysis",
  "formula",
  "annotation",
  "table",
  "fullscreen",
  "export",
  "explain",
] as const;
export type ChartSpec = {
  interactiveTools?: (typeof CHART_TOOLS)[number][];
  theme?: "light" | "dark";
  type: ChartType;
  catalogId?: number;
  visualization?: string;
  description?: string;
  title?: string;
  xKey?: string;
  keys?: string[];
  sizeKey?: string;
  window?: number;
  secondaryKey?: string;
  colors?: string[];
  data: Array<Record<string, string | number>>;
};

export function candlestickRows(spec: ChartSpec) {
  const labelKey = spec.xKey ?? "name";
  const rows = spec.data.map((row, index) => {
    const { open, high, low, close } = row;
    if (
      typeof open !== "number" ||
      typeof high !== "number" ||
      typeof low !== "number" ||
      typeof close !== "number" ||
      high < Math.max(open, close) ||
      low > Math.min(open, close)
    )
      return null;
    return { label: String(row[labelKey] ?? index + 1), open, high, low, close };
  });
  return rows.length && rows.length <= 100 && rows.every((row) => row !== null) ? rows : null;
}

export function histogramRows(spec: ChartSpec, key: string) {
  const values = spec.data
    .map((row) => row[key])
    .filter((value): value is number => typeof value === "number");
  if (!values.length) return [];
  const min = Math.min(...values);
  const max = Math.max(...values);
  const count = min === max ? 1 : Math.min(16, Math.ceil(Math.sqrt(values.length)));
  const bins = Array.from({ length: count }, (_, index) => ({
    range: `Bin ${index + 1}`,
    lower: min * (1 - index / count) + max * (index / count),
    upper: min * (1 - (index + 1) / count) + max * ((index + 1) / count),
    count: 0,
  }));
  const scale = Math.max(Math.abs(min), Math.abs(max)) || 1;
  const start = min / scale;
  const span = max / scale - start;
  for (const value of values) {
    const bin =
      span === 0
        ? 0
        : Math.max(0, Math.min(count - 1, Math.floor(((value / scale - start) / span) * count)));
    bins[bin].count += 1;
  }
  return bins;
}

export function sankeyData(spec: ChartSpec) {
  if (!spec.data.length || spec.data.length > 80) return null;
  const nodes: { name: string }[] = [];
  const names = new Map<string, number>();
  const links: { source: number; target: number; value: number }[] = [];
  const outbound = new Map<number, number[]>();
  const indegrees: number[] = [];
  const nodeId = (name: string) => {
    const existing = names.get(name);
    if (existing !== undefined) return existing;
    const index = nodes.length;
    nodes.push({ name });
    names.set(name, index);
    indegrees.push(0);
    return index;
  };
  const edges = new Set<string>();
  for (const row of spec.data) {
    if (
      typeof row.source !== "string" ||
      typeof row.target !== "string" ||
      typeof row.value !== "number" ||
      row.value <= 0 ||
      row.value > 1e12
    )
      return null;
    const from = row.source.trim();
    const to = row.target.trim();
    if (!from || !to || from === to || from.length > 80 || to.length > 80) return null;
    const source = nodeId(from);
    const target = nodeId(to);
    const edge = source + ":" + target;
    if (nodes.length > 32 || edges.has(edge)) return null;
    edges.add(edge);
    links.push({ source, target, value: row.value });
    const children = outbound.get(source) ?? [];
    children.push(target);
    outbound.set(source, children);
    indegrees[target]++;
  }
  const queue = indegrees.flatMap((degree, index) => (degree === 0 ? [index] : []));
  for (let visit = 0; visit < queue.length; visit++) {
    for (const neighbor of outbound.get(queue[visit]) ?? []) {
      indegrees[neighbor]--;
      if (indegrees[neighbor] === 0) queue.push(neighbor);
    }
  }
  return queue.length === nodes.length ? { nodes, links } : null;
}

export function rangeChartRows(spec: ChartSpec, key?: string) {
  const labelKey = spec.xKey ?? "name";
  let total = 0;
  const rows = [];
  for (const [index, row] of spec.data.entries()) {
    const label = String(row[labelKey] ?? index + 1);
    if (spec.type === "waterfall") {
      const value = row[key ?? "value"];
      if (typeof value !== "number") return null;
      const next = total + value;
      if (!Number.isFinite(next)) return null;
      rows.push({ label, interval: [Math.min(total, next), Math.max(total, next)], detail: value });
      total = next;
    } else {
      const { low, high } = row;
      if (
        typeof low !== "number" ||
        typeof high !== "number" ||
        high < low ||
        !Number.isFinite(high - low)
      )
        return null;
      rows.push({ label, interval: [low, high], detail: high - low });
    }
  }
  return rows.length ? rows : null;
}

// Several names have both a catalog schema and a specialty schema.
// A numbered chart must satisfy its catalog contract. Unnumbered charts
// may use a specialty layout when the catalog renderer cannot draw the rows.
export function catalogRenderer(spec: ChartSpec): CatalogChartType | null {
  if (!isCatalogChartType(spec.type)) return null;
  return spec.catalogId !== undefined ||
    !isSpecialtyType(spec.type) ||
    catalogRowsFit(spec.type, spec)
    ? spec.type
    : null;
}

export function parseChartSpec(raw: string): ChartSpec | null {
  if (raw.length > 64_000) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object") return null;
    let object = value as Partial<ChartSpec>;
    if (
      object.catalogId !== undefined &&
      (!Number.isInteger(object.catalogId) || object.catalogId < 1 || object.catalogId > 340)
    )
      return null;
    if (
      object.visualization !== undefined &&
      (typeof object.visualization !== "string" || object.visualization.length > 160)
    )
      return null;
    if (
      object.catalogId !== undefined &&
      object.visualization !== undefined &&
      getVisualization(object.visualization)?.id !== object.catalogId
    )
      return null;
    const named = object.catalogId ?? object.visualization;
    const knownType =
      (CHART_TYPES as readonly string[]).includes(String(object.type)) ||
      isExtraChartType(String(object.type)) ||
      isCatalogChartType(String(object.type));
    const entry = getVisualization(
      named ?? (knownType || chartVariant(object.type) ? undefined : object.type),
    );
    if (named !== undefined && !entry) return null;
    if (entry) {
      if (entry.status === "requires-specialized-runtime") return null;
      // A catalog ID cannot relabel a different chart as this visualization.
      if (
        object.type &&
        object.type !== entry.renderer &&
        String(object.type) !== "catalog" &&
        String(object.type) !== entry.slug &&
        String(object.type) !== entry.name
      )
        return null;
      object = {
        ...object,
        type: entry.renderer as ChartType,
        catalogId: entry.id,
        title: object.title ?? entry.name,
      };
    }
    if (
      !(
        (CHART_TYPES as readonly string[]).includes(object.type as string) ||
        isExtraChartType(String(object.type)) ||
        isCatalogChartType(String(object.type)) ||
        chartVariant(object.type)
      ) ||
      !Array.isArray(object.data) ||
      object.data.length === 0 ||
      object.data.length > (object.type === "volume-rendering" ? 4096 : 500) ||
      (object.title !== undefined && typeof object.title !== "string") ||
      (object.title !== undefined && object.title.length > 200) ||
      (object.description !== undefined &&
        (typeof object.description !== "string" || object.description.length > 2000)) ||
      (object.xKey !== undefined && typeof object.xKey !== "string") ||
      (object.secondaryKey !== undefined &&
        (typeof object.secondaryKey !== "string" ||
          !object.secondaryKey.trim() ||
          object.secondaryKey.length > 120 ||
          !["bar", "line", "step", "area"].includes(String(object.type)))) ||
      (object.sizeKey !== undefined &&
        (typeof object.sizeKey !== "string" ||
          !object.sizeKey.trim() ||
          object.sizeKey.length > 120)) ||
      (object.window !== undefined &&
        (!Number.isInteger(object.window) || object.window < 2 || object.window > 100)) ||
      (object.keys !== undefined &&
        (!Array.isArray(object.keys) ||
          object.keys.length > 24 ||
          new Set(object.keys).size !== object.keys.length ||
          object.keys.some((key) => typeof key !== "string" || !key.trim() || key.length > 120))) ||
      (object.theme !== undefined && object.theme !== "light" && object.theme !== "dark") ||
      (object.interactiveTools !== undefined &&
        (!Array.isArray(object.interactiveTools) ||
          object.interactiveTools.length > CHART_TOOLS.length ||
          object.interactiveTools.some((tool) => !CHART_TOOLS.includes(tool)))) ||
      (object.colors !== undefined &&
        (!Array.isArray(object.colors) ||
          object.colors.some(
            (color) =>
              typeof color !== "string" ||
              !/^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(color),
          ))) ||
      object.data.some(
        (row) =>
          !row ||
          typeof row !== "object" ||
          Array.isArray(row) ||
          Object.keys(row).length > 25 ||
          Object.values(row).some((cell) => typeof cell !== "string" && !Number.isFinite(cell)),
      )
    )
      return null;
    if (new Set(object.data.flatMap(Object.keys)).size > 25) return null;
    const spec = normalizeChartVariant(object as ChartSpec, String(object.type));
    if (!spec) return null;
    const catalog = catalogRenderer(spec);
    if (!catalog && isSpecialtyType(spec.type))
      return specialtyChartFits({ ...spec, type: spec.type }) ? spec : null;
    if (spec.type === "conversion-funnel") {
      const xKey = spec.xKey ?? "name";
      const key =
        spec.keys?.[0] ??
        Object.keys(spec.data[0]).find((field) => field !== xKey && num(spec.data[0][field]));
      if (
        !key ||
        !spec.data.every((row, i) => {
          const value = row[key];
          return num(value) && value >= 0 && (i === 0 || Number(spec.data[i - 1][key]) >= value);
        })
      )
        return null;
      return { ...spec, keys: [key] };
    }

    const xKey = spec.xKey ?? "name";
    const series = spec.keys?.length
      ? spec.keys
      : [...new Set(spec.data.flatMap(Object.keys))].filter(
          (key) => key !== xKey && spec.data.some((row) => typeof row[key] === "number"),
        );
    if (
      spec.type === "scatter" &&
      (!series.length || !spec.data.every((row) => num(row[xKey]) && num(row[series[0]])))
    )
      return null;
    if (
      spec.type === "bubble" &&
      (!series.length ||
        !spec.data.every(
          (row) =>
            num(row[xKey]) &&
            num(row[series[0]]) &&
            num(row[spec.sizeKey ?? "size"]) &&
            Number(row[spec.sizeKey ?? "size"]) >= 0,
        ))
    )
      return null;
    if (
      ["pie", "donut", "treemap", "funnel", "percent-stacked-bar"].includes(spec.type) &&
      (!series.length ||
        !spec.data.every((row) => series.every((key) => num(row[key]) && Number(row[key]) >= 0)) ||
        !spec.data.some((row) => Number(row[series[0]]) > 0))
    )
      return null;
    if (
      [91, 94, 110].includes(spec.catalogId ?? 0) &&
      !spec.data.every((row) => [row.sourceX, row.sourceY, row.targetX, row.targetY].every(num))
    )
      return null;
    if (spec.secondaryKey && !spec.data.some((row) => typeof row[spec.secondaryKey!] === "number"))
      return null;
    if (catalog && !catalogRowsFit(catalog, spec)) return null;
    if (spec.type === "candlestick" && !candlestickRows(spec)) return null;
    if (spec.type === "sankey" && !sankeyData(spec)) return null;
    // Reject incompatible data. A bar chart is not a faithful substitute for a
    // requested scientific, geographic or statistical visualization.
    if (!catalog && isExtraChartType(spec.type) && !extraChartFits(spec)) return null;
    if (["waterfall", "range"].includes(spec.type) && !rangeChartRows(spec, spec.keys?.[0]))
      return null;
    return spec;
  } catch {
    return null;
  }
}

function csvCell(value: string | number) {
  const text =
    typeof value === "string" && /^[\t\r\n ]*[=+@-]/.test(value)
      ? `'${value}`
      : String(value ?? "");
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function chartToCsv(spec: ChartSpec) {
  const columns = [...new Set(spec.data.flatMap((row) => Object.keys(row)))];
  return [
    columns.map(csvCell).join(","),
    ...spec.data.map((row) => columns.map((column) => csvCell(row[column] ?? "")).join(",")),
  ].join("\n");
}

type ChartPart =
  | { kind: "text"; value: string }
  | { kind: "chart"; spec: ChartSpec }
  | { kind: "chart-unavailable" };

/** Find one balanced JSON object at the start of a reserved chart fence.
 * JSON.parse and the existing bounded schema validator still validate it.
 */
function chartJsonEnd(body: string): number | null {
  const start = body.search(/\S/u);
  if (start < 0 || body[start] !== "{") return null;
  const stack: string[] = [];
  let quoted = false;
  let escaped = false;
  for (let index = start; index < Math.min(body.length, 64_000); index++) {
    const char = body[index];
    if (quoted) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') quoted = false;
      continue;
    }
    if (char === '"') quoted = true;
    else if (char === "{" || char === "[") stack.push(char);
    else if (char === "}" || char === "]") {
      if (stack.pop() !== (char === "}" ? "{" : "[")) return null;
      if (!stack.length) return index + 1;
    }
  }
  return null;
}

export function extractCharts(content: string): ChartPart[] {
  if (!/kova-chart/i.test(content) || content.length > 128 * 1024)
    return [{ kind: "text", value: content }];

  const parts: ChartPart[] = [];
  let lastIndex = 0;
  let count = 0;
  let scanStart = 0;
  // Unclosed top-level chart fences occur during streaming and when a
  // provider forgets the closing delimiter. Nested examples remain literal.
  while (scanStart < content.length) {
    let restartAt: number | null = null;
    for (const fence of responseFences(content.slice(scanStart), true)) {
      const { info, body } = fence;
      if (info.toLowerCase() !== "kova-chart") continue;
      const start = scanStart + fence.start;
      const end = scanStart + fence.end;
      if (start > lastIndex) parts.push({ kind: "text", value: content.slice(lastIndex, start) });

      const jsonEnd = chartJsonEnd(body);
      const spec = jsonEnd !== null && count < 8 ? parseChartSpec(body.slice(0, jsonEnd)) : null;
      if (spec) {
        parts.push({ kind: "chart", spec });
        count += 1;
      } else {
        // A reserved chart payload is not user-facing code.
        parts.push({ kind: "chart-unavailable" });
      }

      if (jsonEnd !== null) {
        // After a complete object, another fenced block belongs to the response.
        // Its closing delimiter must not be consumed as this chart's missing close.
        const trailing = body.slice(jsonEnd);
        const nextFence = responseFences(trailing, true).next().value;
        if (nextFence) {
          const explanation = trailing.slice(0, nextFence.start);
          if (explanation.trim()) parts.push({ kind: "text", value: explanation });
          const bodyStart = content.indexOf("\n", start) + 1;
          const nextStart = bodyStart + jsonEnd + nextFence.start;
          restartAt = nextStart;
          lastIndex = nextStart;
          break;
        }
        // Preserve explanatory Markdown when the close was omitted or came after prose.
        if (trailing.trim()) parts.push({ kind: "text", value: trailing });
      }
      lastIndex = end;
    }
    if (restartAt === null) break;
    scanStart = restartAt;
  }
  if (lastIndex < content.length) parts.push({ kind: "text", value: content.slice(lastIndex) });
  if (!parts.length) parts.push({ kind: "text", value: content });
  return parts;
}
