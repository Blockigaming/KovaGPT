import {
  isProjectChart,
  journeyStages,
  projectSchedule,
  PROJECT_CHART_TYPES,
} from "./project-chart-data.ts";
import type { ChartSpec } from "./chat-chart-utils";

export const SPECIALTY_CHART_TYPES = [
  "dumbbell",
  "bullet",
  "forest",
  "pareto",
  "quadrant",
  "spline",
  "seasonal",
  "moving-average",
  "fan",
  "raincloud",
  "swarm",
  "frequency-polygon",
  "cumulative-distribution",
  "q-q",
  "p-p",
  "stem-and-leaf",
  "residual",
  "semicircular-pie",
  "nested-donut",
  "waffle",
  "pictogram",
  "gauge",
  "control",
  "lorenz",
  "survival",
  "drawdown",
  "kagi",
  "renko",
  "heikin-ashi",
  "log",
  "semilog",
  "ternary",
  "hexbin",
  "regression",
  "parallel-coordinates",
  "network",
  "directed-graph",
  "force-directed",
  "arc-diagram",
  "packed-bubble",
  "mosaic",
  "marimekko",
  "upset",
  "polar",
  "radial-bar",
  "rose",
  "wind-rose",
  "dendrogram",
  "circular-dendrogram",
  "venn",
  "euler",
  "pair-plot",
  "joint-plot",
  ...PROJECT_CHART_TYPES,
] as const;
export type SpecialtyType = (typeof SPECIALTY_CHART_TYPES)[number];

export function isSpecialtyType(type: string): type is SpecialtyType {
  return (SPECIALTY_CHART_TYPES as readonly string[]).includes(type);
}

export const INTERVAL_TYPES = ["dumbbell", "bullet", "forest"];
export const RADIAL_TYPES = ["semicircular-pie", "nested-donut", "waffle", "pictogram", "gauge"];
export const NETWORK_TYPES = ["network", "directed-graph", "force-directed", "arc-diagram"];
export const FINANCIAL_SPECIALTIES = ["drawdown", "renko", "kagi", "heikin-ashi"];
const NUMERIC_PAIR_TYPES = [
  "quadrant",
  "frequency-polygon",
  "q-q",
  "p-p",
  "residual",
  "hexbin",
  "regression",
  "log",
  "semilog",
];

const COMPASS_BEARINGS = [
  "N",
  "NNE",
  "NE",
  "ENE",
  "E",
  "ESE",
  "SE",
  "SSE",
  "S",
  "SSW",
  "SW",
  "WSW",
  "W",
  "WNW",
  "NW",
  "NNW",
];
const COMPASS_NAMES: Record<string, string> = {
  NORTH: "N",
  NORTHEAST: "NE",
  EAST: "E",
  SOUTHEAST: "SE",
  SOUTH: "S",
  SOUTHWEST: "SW",
  WEST: "W",
  NORTHWEST: "NW",
};

export function windBearings(spec: ChartSpec) {
  const bearings = spec.data.map((row, index) => {
    const direction = row.angle ?? row[spec.xKey ?? "name"];
    const label = String(direction ?? "")
      .toUpperCase()
      .replace(/[ -]/g, "");
    const compass = COMPASS_BEARINGS.indexOf(COMPASS_NAMES[label] ?? label);
    if (compass >= 0) return compass * 22.5;
    if (/^\d+(?:\.\d+)?°?$/.test(label)) {
      const degrees = Number(label.replace("°", ""));
      if (degrees <= 360) return degrees % 360;
    }
    return (index * 360) / spec.data.length;
  });
  const sorted = [...new Set(bearings)].sort((a, b) => a - b);
  const span =
    sorted.length === 1
      ? 360
      : Math.min(
          ...sorted.map(
            (angle, index) => (sorted[(index + 1) % sorted.length] - angle + 360) % 360,
          ),
        );
  return { bearings, span };
}

export function specialtyChartKeys(spec: ChartSpec) {
  const { xKey = "name", data, keys } = spec;
  return keys?.length
    ? keys
    : Object.keys(data[0]).filter(
        (key) =>
          key !== xKey &&
          (spec.type !== "wind-rose" || key !== "angle") &&
          typeof data[0][key] === "number",
      );
}

function numeric(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= 1e100;
}

export function specialtyChartFits(spec: ChartSpec & { type: SpecialtyType }) {
  const { type, data, xKey = "name" } = spec;
  if (type === "customer-journey") return !!journeyStages(spec);
  if (isProjectChart(type)) return !!projectSchedule(spec);
  const keys = specialtyChartKeys(spec);
  const has = (...fields: string[]) =>
    fields.length > 0 && data.every((row) => fields.every((key) => numeric(row[key])));
  if (
    type === "packed-bubble" ||
    type === "mosaic" ||
    type === "marimekko" ||
    type === "radial-bar" ||
    type === "rose" ||
    type === "wind-rose"
  ) {
    return (
      (type !== "packed-bubble" || data.length <= 80) &&
      has(...keys) &&
      data.some((row) => keys.some((key) => Number(row[key]) > 0)) &&
      data.every((row) => keys.every((key) => Number(row[key]) >= 0))
    );
  }
  if (type === "polar")
    return has("angle", "radius") && data.every(({ radius }) => Number(radius) >= 0);
  if (type === "upset")
    return (
      has("value") &&
      data.every(
        ({ sets, value }) =>
          typeof sets === "string" && sets.length <= 240 && !!sets.trim() && Number(value) >= 0,
      )
    );
  if (type === "dendrogram" || type === "circular-dendrogram")
    return (
      data.length <= 60 &&
      data.every(
        (row) =>
          typeof row[xKey] === "string" &&
          String(row[xKey]).split("/").every(Boolean) &&
          String(row[xKey]).split("/").length <= 8,
      )
    );
  if (type === "venn" || type === "euler")
    return (
      data.length <= 8 &&
      has("x", "y", "radius") &&
      data.every(
        ({ x, y, radius }) =>
          Number(radius) > 0 &&
          Number(radius) <= 50 &&
          Number(x) >= 0 &&
          Number(x) <= 100 &&
          Number(y) >= 0 &&
          Number(y) <= 100,
      )
    );
  if (type === "pair-plot")
    return keys.length >= 2 && keys.length <= 6 && data.length <= 160 && has(...keys);
  if (type === "joint-plot") return keys.length === 1 && has(xKey, keys[0]);
  if (NETWORK_TYPES.includes(type))
    return (
      data.length <= 120 &&
      data.every(
        ({ source, target }) =>
          typeof source === "string" &&
          typeof target === "string" &&
          !!source.trim() &&
          !!target.trim() &&
          source.length <= 80 &&
          target.length <= 80 &&
          source !== target,
      )
    );
  if (INTERVAL_TYPES.includes(type)) {
    if (type === "bullet")
      return (
        has("value", "target", "low", "high") &&
        data.every(
          ({ low, high, value, target }) =>
            Number(low) >= 0 &&
            Number(low) <= Number(high) &&
            Number(value) >= 0 &&
            Number(target) >= 0 &&
            Number(high) > 0,
        )
      );
    return (
      has("low", "high", ...(type === "forest" ? ["value"] : [])) &&
      data.every(
        ({ low, high, value }) =>
          Number(low) <= Number(high) &&
          (type !== "forest" || (Number(value) >= Number(low) && Number(value) <= Number(high))),
      )
    );
  }
  if (type === "gauge")
    return (
      data.length === 1 &&
      has("value", "max") &&
      Number(data[0].max) > 0 &&
      Number(data[0].value) >= 0 &&
      Number(data[0].value) <= Number(data[0].max)
    );
  if (type === "pareto" || RADIAL_TYPES.includes(type))
    return (
      has(keys[0]) &&
      data.some((row) => Number(row[keys[0]]) > 0) &&
      data.every(
        (row) =>
          Number(row[keys[0]]) >= 0 &&
          (type !== "nested-donut" || (typeof row.group === "string" && !!row.group.trim())),
      )
    );
  if (type === "renko" || type === "heikin-ashi") {
    if (!has("open", "close")) return false;
    if (type === "heikin-ashi")
      return (
        has("high", "low") &&
        data.every(
          ({ high, low, open, close }) =>
            Number(high) >= Math.max(Number(open), Number(close)) &&
            Number(low) <= Math.min(Number(open), Number(close)),
        )
      );
    return data.some(({ open, close }) => open !== close);
  }
  if (type === "control")
    return (
      has("value", "mean", "upper", "lower") &&
      data.every(
        ({ upper, lower, mean }) => Number(lower) <= Number(mean) && Number(mean) <= Number(upper),
      )
    );
  if (type === "fan")
    return (
      has("value", "innerLow", "innerHigh", "outerLow", "outerHigh") &&
      data.every(
        ({ outerLow, innerLow, value, innerHigh, outerHigh }) =>
          Number(outerLow) <= Number(innerLow) &&
          Number(innerLow) <= Number(value) &&
          Number(value) <= Number(innerHigh) &&
          Number(innerHigh) <= Number(outerHigh),
      )
    );
  if (type === "ternary")
    return (
      keys.length === 3 &&
      has(...keys) &&
      data.every(
        (row) =>
          keys.every((key) => Number(row[key]) >= 0) && keys.some((key) => Number(row[key]) > 0),
      )
    );
  if (type === "parallel-coordinates") return keys.length >= 2 && has(...keys);
  if (NUMERIC_PAIR_TYPES.includes(type)) {
    const y = keys[0];
    return (
      has(xKey, y) &&
      xKey !== y &&
      (!(type === "log" || type === "semilog") ||
        data.every((row) => Number(row[y]) > 0 && (type !== "log" || Number(row[xKey]) > 0))) &&
      (type !== "p-p" ||
        data.every((row) =>
          [row[xKey], row[y]].every((value) => Number(value) >= 0 && Number(value) <= 1),
        ))
    );
  }
  if (type === "stem-and-leaf")
    return has(keys[0]) && data.every((row) => Number.isSafeInteger(row[keys[0]]));
  if (type === "lorenz")
    return (
      has(keys[0]) &&
      data.some((row) => Number(row[keys[0]]) > 0) &&
      data.every((row) => Number(row[keys[0]]) >= 0)
    );
  if (type === "drawdown") return has(keys[0]) && data.every((row) => Number(row[keys[0]]) > 0);
  if (type === "swarm" || type === "raincloud")
    return (
      keys.length <= 8 &&
      keys.length > 0 &&
      keys.every((key) => data.filter((row) => numeric(row[key])).length >= 2)
    );
  return data.length >= 2 && has(...keys);
}

export type SpecialtyPoint = { x: number; y: number; details: string };
export const numberLabel = new Intl.NumberFormat("en", { maximumSignificantDigits: 6 });

export function allocation(values: number[], units = 100) {
  const total = values.reduce((sum, value) => sum + value, 0);
  if (total <= 0) return values.map(() => 0);
  const quotas = values.map((value) => (value / total) * units);
  const sizes = quotas.map(Math.floor);
  const remaining = units - sizes.reduce((sum, size) => sum + size, 0);
  const ranked = quotas
    .map((value, index) => ({ index, remainder: value - sizes[index] }))
    .sort((a, b) => b.remainder - a.remainder);
  for (const { index } of ranked.slice(0, remaining)) sizes[index] += 1;
  return sizes;
}

export function heikinAshi(data: ChartSpec["data"]): ChartSpec["data"] {
  let previousOpen = 0;
  let previousClose = 0;
  return data.map((row, index) => {
    const close = (Number(row.open) + Number(row.high) + Number(row.low) + Number(row.close)) / 4;
    const open =
      index === 0 ? (Number(row.open) + Number(row.close)) / 2 : (previousOpen + previousClose) / 2;
    previousOpen = open;
    previousClose = close;
    return {
      ...row,
      open,
      close,
      high: Math.max(Number(row.high), open, close),
      low: Math.min(Number(row.low), open, close),
    };
  });
}

export function trailingAverage(values: number[], period: number) {
  let sum = 0;
  return values.map((value, index) => {
    sum += value;
    if (index >= period) sum -= values[index - period];
    return index + 1 >= period ? sum / period : null;
  });
}

export function drawdown(values: number[]) {
  let peak = 0;
  return values.map((value) => {
    peak = Math.max(peak, value);
    return 100 * (value / peak - 1);
  });
}

export const SPECIALTY_CHART_INSTRUCTIONS = `More native kova-chart types: dumbbell uses low/high; bullet uses nonnegative value/target/low/high; forest uses low/value/high. Pareto sorts values and computes cumulative percent. Spline, seasonal, moving-average (optional integer window), cumulative-distribution, Lorenz, survival, drawdown, Kagi and stem-and-leaf use xKey and numeric keys; moving-average and distribution transforms use the first key. Supply integer observations for stem-and-leaf and nonnegative values for Lorenz. Control uses value/mean/lower/upper and fan uses value/innerLow/innerHigh/outerLow/outerHigh. For quadrant, frequency-polygon, q-q, p-p, residual, hexbin, regression, log and semilog supply numeric xKey and one numeric y key. For q-q and p-p supply actual quantiles or probabilities. For log use positive x/y, for semilog positive y. Raincloud and swarm take raw observations in each key. Ternary needs three nonnegative keys, parallel-coordinates at least two numeric keys. For semicircular-pie, waffle, pictogram and nested-donut supply nonnegative values; nested-donut also requires each row's group. Gauge takes one value/max row. Renko uses precomputed open/close bricks. Heikin-Ashi transforms raw open/high/low/close. Network, directed-graph, force-directed and arc-diagram use source and target labels with optional value. Packed-bubble, mosaic, marimekko, radial-bar, rose and wind-rose use nonnegative series. For wind-rose use compass labels (N, NNE, NE, etc.) in xKey or supply angle in degrees. Keys are frequency by speed band. UpSet takes sets labels separated by | and an intersection count in value. Polar uses angle in degrees and radius. Dendrogram and circular-dendrogram take complete A/B/C paths in xKey. Venn and Euler use accurate circle layouts with x/y/radius on a 0–100 coordinate system and labels in xKey. Pair-plot takes 2–6 numeric keys; joint-plot takes numeric xKey and one numeric y key. Also accepted: multi-line, cleveland-dot, error-band, box-and-whisker, correlation-matrix, confusion-matrix, adjacency-matrix, clustered-heatmap, cohort, correlogram, spectrogram, conversion-funnel, retention-curve, burnup, burndown, milestone, resource-allocation, roc-curve, precision-recall, waveform, quiver, phase-portrait, undirected-graph, dependency-graph, proportional-symbol, geographic-heatmap, population-pyramid and tornado. For conversion-funnel supply ordered, nonincreasing stage counts. Supply verified values for named matrices, chronological event dates for milestone and numeric start/end or dates for resource-allocation. For population-pyramid and tornado supply two numeric keys. For dot-density-map and cartogram use lat/lon and a nonnegative value key; geographic-flow uses lat/lon/toLat/toLon/value; geographic-contour uses a complete lat/lon/value grid. For customer-journey use ordered name/value rows with optional details. For critical-path and pert use id/name rows with optional dependsOn containing pipe-separated task IDs; critical-path needs duration, pert needs optimistic/likely/pessimistic estimates, all in matching time units. Never invent measurements or finance data.`;
