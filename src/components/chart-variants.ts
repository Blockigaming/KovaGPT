import type { ChartSpec, ChartType } from "./chat-chart-utils";

export const CHART_VARIANTS = {
  "multi-line": ["line", "Multi-line graph"],
  "cleveland-dot": ["dot", "Cleveland dot plot"],
  "error-band": ["confidence-band", "Error-band chart"],
  "box-and-whisker": ["box", "Box-and-whisker plot"],
  "correlation-matrix": ["heatmap", "Correlation matrix"],
  "confusion-matrix": ["heatmap", "Confusion matrix"],
  "adjacency-matrix": ["heatmap", "Adjacency matrix"],
  "clustered-heatmap": ["heatmap", "Clustered heatmap"],
  cohort: ["heatmap", "Cohort chart"],
  correlogram: ["heatmap", "Correlogram"],
  spectrogram: ["heatmap", "Spectrogram"],
  "conversion-funnel": ["funnel", "Conversion funnel"],
  "retention-curve": ["line", "Retention curve"],
  burnup: ["line", "Burnup chart"],
  burndown: ["line", "Burndown chart"],
  milestone: ["timeline", "Milestone chart"],
  "resource-allocation": ["gantt", "Resource allocation chart"],
  "roc-curve": ["function", "ROC curve"],
  "precision-recall": ["function", "Precision-recall curve"],
  waveform: ["function", "Waveform"],
  quiver: ["vector-field", "Quiver plot"],
  "phase-portrait": ["vector-field", "Phase portrait"],
  "undirected-graph": ["network", "Undirected graph"],
  "dependency-graph": ["directed-graph", "Dependency graph"],
  "proportional-symbol": ["point-map", "Proportional symbol map"],
  "geographic-heatmap": ["density-map", "Geographic heatmap"],
  "population-pyramid": ["diverging-bar", "Population pyramid"],
  tornado: ["diverging-bar", "Tornado chart"],
} as const;

export function chartVariant(value: unknown) {
  return typeof value === "string" && Object.hasOwn(CHART_VARIANTS, value)
    ? CHART_VARIANTS[value as keyof typeof CHART_VARIANTS]
    : undefined;
}

function clusteredOrder(values: number[][]) {
  const order = [0];
  const pending = new Set(values.map((_, index) => index).slice(1));
  const scales = values[0].map((_, column) =>
    Math.max(1, ...values.map((row) => Math.abs(row[column]))),
  );
  while (pending.size) {
    const last = values[order.at(-1)!];
    let best = -1;
    let distance = Infinity;
    for (const index of pending) {
      const candidate = values[index].reduce(
        (sum, value, column) => sum + (value / scales[column] - last[column] / scales[column]) ** 2,
        0,
      );
      if (candidate < distance) {
        distance = candidate;
        best = index;
      }
    }
    order.push(best);
    pending.delete(best);
  }
  return order;
}

export function normalizeChartVariant(spec: ChartSpec, raw: string): ChartSpec | null {
  const variant = chartVariant(raw);
  if (!variant) return spec;
  const [type, title] = variant;
  const result = { ...spec, type: type as ChartType, title: spec.title ?? title };
  if (raw === "population-pyramid" || raw === "tornado") {
    const keys = spec.keys;
    if (
      keys?.length !== 2 ||
      spec.data.some((row) => keys.some((key) => typeof row[key] !== "number"))
    )
      return null;
    return {
      ...result,
      data: spec.data.map((row) => ({
        ...row,
        [keys[0]]: -Math.abs(Number(row[keys[0]])),
        [keys[1]]: Math.abs(Number(row[keys[1]])),
      })),
    };
  }
  if (raw === "clustered-heatmap") {
    const keys = spec.keys;
    if (!keys?.length || spec.data.some((row) => keys.some((key) => typeof row[key] !== "number")))
      return null;
    const columns = clusteredOrder(keys.map((key) => spec.data.map((row) => Number(row[key]))));
    const rows = clusteredOrder(spec.data.map((row) => keys.map((key) => Number(row[key]))));
    return {
      ...result,
      data: rows.map((index) => spec.data[index]),
      keys: columns.map((index) => keys[index]),
    };
  }
  return result;
}
