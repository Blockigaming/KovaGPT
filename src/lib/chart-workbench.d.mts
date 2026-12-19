import type { ChartSpec } from "@/components/chat-chart-utils";
export const CHART_PALETTES: Readonly<Record<string, string[]>>;
export function chartSeriesKeys(spec: ChartSpec): string[];
export function chartXValue(value: unknown): number | null;
export function chartControlsFor(spec: ChartSpec): {
  filter: boolean;
  range: boolean;
  series: boolean;
  regression: boolean;
  forecast: boolean;
  drag: boolean;
  equation: boolean;
  secondaryAxis: boolean;
  hierarchy: boolean;
  temporalX: boolean;
  editable: boolean;
};
export function normalizeChartWindow(start: number, end: number, length: number): [number, number];
export function selectChartData(
  spec: ChartSpec,
  options?: { query?: string; start?: number; end?: number; prefix?: string },
): {
  data: ChartSpec["data"];
  rowIndexes: number[];
  total: number;
  start: number;
  end: number;
};
export type LinearTrend = {
  slope: number;
  intercept: number;
  meanX: number;
  meanY: number;
  rSquared: number;
  count: number;
};
export function fitLinearTrend(
  data: ChartSpec["data"],
  xKey: string,
  yKey: string,
): LinearTrend | null;
export function withChartTrend(
  spec: ChartSpec,
  options?: { trend?: boolean; forecast?: number },
): { spec: ChartSpec; models: Array<LinearTrend & { key: string }> };
export function chartCsv(spec: ChartSpec): string;
export function equationData(options?: {
  family?: string;
  a?: number;
  b?: number;
  c?: number;
  min?: number;
  max?: number;
  count?: number;
}): Array<{ x: number; y: number }>;
export function subscribeChartView(
  scope: string | undefined,
  listener: (view: { sender: string; start: number; end: number }) => void,
): () => void;
export function publishChartView(
  scope: string | undefined,
  sender: string,
  start: number,
  end: number,
): void;
