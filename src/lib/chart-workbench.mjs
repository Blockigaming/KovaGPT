const SIMPLE_SERIES = new Set([
  "line",
  "step",
  "area",
  "bar",
  "horizontal-bar",
  "grouped-bar",
  "stacked-bar",
  "stacked-area",
  "radar",
  "heatmap",
  "small-multiples",
  "parallel-coordinates",
  "combo",
  "sparkline",
]);
const ORDERED = new Set([
  "line",
  "step",
  "area",
  "bar",
  "horizontal-bar",
  "grouped-bar",
  "stacked-bar",
  "stacked-area",
  "sparkline",
  "candlestick",
  "ohlc",
  "volume",
  "heikin-ashi",
  "timeline",
  "gantt",
  "combo",
]);
const STRUCTURAL = new Set([
  "scene",
  "network",
  "sankey",
  "alluvial",
  "chord",
  "surface",
  "mesh",
  "contour",
  "volume-rendering",
  "isosurface",
  "voxel",
]);
const REGRESSION = new Set([
  "line",
  "step",
  "area",
  "scatter",
  "connected-scatter",
  "function",
  "sparkline",
]);
const FINITE = (value) => typeof value === "number" && Number.isFinite(value);
const own = (value, key) => Object.prototype.hasOwnProperty.call(value, key);
export const CHART_PALETTES = Object.freeze({
  original: [],
  ocean: ["#2563eb", "#0d9488", "#0284c7", "#84cc16", "#f59e0b", "#64748b"],
  contrast: ["#0072b2", "#e69f00", "#009e73", "#d55e00", "#56b4e9", "#000000"],
  neutral: ["#475569", "#94a3b8", "#64748b", "#cbd5e1", "#334155", "#a3a3a3"],
});

export function chartSeriesKeys(spec) {
  const xKey = spec.xKey ?? "name";
  const keys = spec.keys?.length ? spec.keys : [...new Set(spec.data.flatMap(Object.keys))];
  return keys.filter(
    (key) => key !== xKey && key !== spec.sizeKey && spec.data.some((row) => FINITE(row[key])),
  );
}

export function chartXValue(value) {
  if (FINITE(value)) return value;
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}(?:T.*)?$/u.test(value)) {
    const day = value.slice(0, 10);
    const midnight = Date.parse(`${day}T00:00:00.000Z`);
    if (!Number.isFinite(midnight) || new Date(midnight).toISOString().slice(0, 10) !== day)
      return null;
    const stamp = Date.parse(value);
    return Number.isFinite(stamp) ? stamp : null;
  }
  return null;
}

export function chartControlsFor(spec) {
  const keys = chartSeriesKeys(spec);
  const xKey = spec.xKey ?? "name";
  const numericX =
    spec.data.length >= 2 && spec.data.every((row) => chartXValue(row[xKey]) !== null);
  const temporalX = numericX && spec.data.every((row) => typeof row[xKey] === "string");
  const increasingX =
    numericX &&
    spec.data.every(
      (row, index) => !index || chartXValue(row[xKey]) > chartXValue(spec.data[index - 1][xKey]),
    );
  return {
    filter: !STRUCTURAL.has(spec.type),
    range: ORDERED.has(spec.type),
    series: SIMPLE_SERIES.has(spec.type),
    regression: REGRESSION.has(spec.type) && numericX && keys.length > 0,
    forecast:
      ["line", "area", "step", "sparkline", "function"].includes(spec.type) &&
      increasingX &&
      keys.length > 0,
    drag:
      ["line", "scatter", "connected-scatter", "function"].includes(spec.type) &&
      numericX &&
      !temporalX &&
      keys.length > 0,
    equation: spec.type === "function",
    secondaryAxis: ["line", "step", "bar", "area"].includes(spec.type) && keys.length > 1,
    hierarchy:
      ["sunburst", "icicle", "treemap"].includes(spec.type) &&
      spec.data.some((row) => String(row[xKey]).includes("/")),
    temporalX,
    // Free-form geometry/grid editing can make a previously valid shape invalid.
    editable:
      SIMPLE_SERIES.has(spec.type) ||
      [
        "scatter",
        "connected-scatter",
        "function",
        "strip",
        "box",
        "violin",
        "density",
        "ridgeline",
        "ecdf",
        "rug",
        "beeswarm",
        "raincloud",
        "stem-leaf",
        "frequency-polygon",
        "histogram",
      ].includes(spec.type),
  };
}

export function normalizeChartWindow(start, end, length) {
  const total = Math.max(0, Math.floor(length));
  if (!total) return [0, 0];
  const left = Math.min(total - 1, Math.max(0, Math.floor(Number(start) || 0)));
  const right = Math.min(total, Math.max(left + 1, Math.floor(Number(end) || total)));
  return [left, right];
}

export function selectChartData(
  spec,
  { query = "", start = 0, end = spec.data.length, prefix = "" } = {},
) {
  const controls = chartControlsFor(spec);
  const text = controls.filter ? String(query).slice(0, 200).trim().toLocaleLowerCase() : "";
  const xKey = spec.xKey ?? "name";
  const indices = spec.data.flatMap((row, index) => {
    if (
      text &&
      !Object.values(row).some((value) => String(value).toLocaleLowerCase().includes(text))
    )
      return [];
    if (
      controls.hierarchy &&
      prefix &&
      String(row[xKey]) !== prefix &&
      !String(row[xKey]).startsWith(`${prefix}/`)
    )
      return [];
    return [index];
  });
  const [first, last] = controls.range
    ? normalizeChartWindow(start, end, indices.length)
    : [0, indices.length];
  const rowIndexes = indices.slice(first, last);
  return {
    data: rowIndexes.map((index) => spec.data[index]),
    rowIndexes,
    total: indices.length,
    start: first,
    end: last,
  };
}

/** Centered least squares avoids the cancellation caused by timestamp-sized x values. */
export function fitLinearTrend(data, xKey, yKey) {
  const pairs = data.flatMap((row) => {
    const x = chartXValue(row[xKey]);
    return x !== null && FINITE(row[yKey]) ? [[x, row[yKey]]] : [];
  });
  if (pairs.length < 2) return null;
  const meanX = pairs.reduce((sum, pair) => sum + pair[0] / pairs.length, 0);
  const meanY = pairs.reduce((sum, pair) => sum + pair[1] / pairs.length, 0);
  let xx = 0,
    xy = 0,
    yy = 0;
  for (const [x, y] of pairs) {
    xx += (x - meanX) ** 2;
    xy += (x - meanX) * (y - meanY);
    yy += (y - meanY) ** 2;
  }
  if (!(xx > 0) || !Number.isFinite(xx) || !Number.isFinite(xy)) return null;
  const slope = xy / xx;
  const predict = (x) => meanY + slope * (x - meanX);
  const residual = pairs.reduce((sum, [x, y]) => sum + (y - predict(x)) ** 2, 0);
  if (!Number.isFinite(yy) || !Number.isFinite(residual)) return null;
  return {
    slope,
    intercept: meanY - slope * meanX,
    meanX,
    meanY,
    rSquared: yy === 0 ? 1 : Math.max(0, Math.min(1, 1 - residual / yy)),
    count: pairs.length,
  };
}

export function withChartTrend(spec, { trend = false, forecast = 0 } = {}) {
  const controls = chartControlsFor(spec);
  const steps = controls.forecast ? Math.min(12, Math.max(0, Math.floor(forecast))) : 0;
  if ((!trend || !controls.regression) && !steps) return { spec, models: [] };
  const xKey = spec.xKey ?? "name";
  const data = spec.data.map((row) => ({ ...row }));
  const keys = chartSeriesKeys(spec);
  const outputKeys = [...keys];
  const models = [];
  const xs = data.map((row) => chartXValue(row[xKey]));
  const increasing = xs.every((x, index) => x !== null && (!index || x > xs[index - 1]));
  const differences = xs
    .slice(1)
    .map((x, index) => x - xs[index])
    .filter((value) => value > 0)
    .sort((a, b) => a - b);
  const midpoint = Math.floor(differences.length / 2);
  const interval = !differences.length
    ? 0
    : differences.length % 2
      ? differences[midpoint]
      : (differences[midpoint - 1] + differences[midpoint]) / 2;
  const lastX = xs.at(-1);
  const dates = controls.temporalX;
  for (const key of keys) {
    const fit = fitLinearTrend(data, xKey, key);
    if (!fit) continue;
    models.push({ key, ...fit });
    if (trend && controls.regression) {
      const label = `${key} (linear trend)`;
      if (data.some((row) => own(row, label))) continue;
      outputKeys.push(label);
      for (const row of data.slice(0, spec.data.length)) {
        const x = chartXValue(row[xKey]);
        const value = fit.meanY + fit.slope * (x - fit.meanX);
        if (x !== null && Number.isFinite(value)) row[label] = value;
      }
    }
    if (steps && increasing && interval > 0) {
      const label = `${key} (linear extrapolation)`;
      if (data.some((row) => own(row, label))) continue;
      outputKeys.push(label);
      // Keep observed values separate from estimates, including at the join.
      data[spec.data.length - 1][label] = fit.meanY + fit.slope * (lastX - fit.meanX);
      for (let step = 1; step <= steps; step++) {
        const x = lastX + interval * step;
        const value = fit.meanY + fit.slope * (x - fit.meanX);
        if (!Number.isFinite(x) || !Number.isFinite(value) || (dates && Math.abs(x) > 8.64e15))
          continue;
        const index = spec.data.length - 1 + step;
        data[index] ??= { [xKey]: dates ? new Date(x).toISOString() : x };
        data[index][label] = value;
      }
    }
  }
  return { spec: { ...spec, data, keys: outputKeys }, models };
}

export function chartCsv(spec) {
  const columns = [...new Set(spec.data.flatMap(Object.keys))];
  const cell = (value) => {
    const text = value === undefined ? "" : String(value);
    const safe = typeof value === "string" && /^[\s]*[=+@\-\t\r]/u.test(text) ? `'${text}` : text;
    return `"${safe.replaceAll('"', '""')}"`;
  };
  return [
    columns.map(cell).join(","),
    ...spec.data.map((row) => columns.map((key) => cell(row[key])).join(",")),
  ].join("\r\n");
}

/** Named formula templates accept finite coefficients only; model code never executes. */
export function equationData({
  family = "linear",
  a = 1,
  b = 0,
  c = 0,
  min = -5,
  max = 5,
  count = 101,
} = {}) {
  if (![a, b, c, min, max].every(FINITE) || !(max > min)) return [];
  const size = Math.min(500, Math.max(2, Math.floor(count)));
  const formulas = {
    linear: (x) => a * x + b,
    quadratic: (x) => a * x * x + b * x + c,
    sine: (x) => a * Math.sin(b * x + c),
    cosine: (x) => a * Math.cos(b * x + c),
    exponential: (x) => a * Math.exp(b * x) + c,
  };
  const formula = own(formulas, family) ? formulas[family] : null;
  if (!formula) return [];
  return Array.from({ length: size }, (_, index) => {
    const x = min + ((max - min) * index) / (size - 1);
    return { x, y: formula(x) };
  }).filter((row) => Number.isFinite(row.y));
}

// Memory-only channels contain view proportions, never labels, rows or source
// values. The caller must supply a principal+message scope; empty scope is inert.
const viewChannels = new Map();
export function subscribeChartView(scope, listener) {
  if (typeof scope !== "string" || !scope || scope.length > 500) return () => {};
  const listeners = viewChannels.get(scope) ?? new Set();
  listeners.add(listener);
  viewChannels.set(scope, listeners);
  return () => {
    listeners.delete(listener);
    if (!listeners.size) viewChannels.delete(scope);
  };
}
export function publishChartView(scope, sender, start, end) {
  if (![start, end].every(FINITE) || start < 0 || end > 1 || end <= start) return;
  for (const listener of viewChannels.get(scope) ?? []) listener({ sender, start, end });
}
