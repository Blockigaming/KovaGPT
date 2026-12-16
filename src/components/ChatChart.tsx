import { FINANCIAL_SPECIALTIES } from "./specialty-chart-data";
import { useId, useMemo, useRef, useState } from "react";
import { Copy, Download, Pin, PinOff, RotateCcw, Table2 } from "lucide-react";
import { serializeChartSvg, serializeHeatmap } from "@/lib/chart-svg-export";
import { safeResponseFilename } from "@/lib/response-files.mjs";
import { useLayout } from "@/hooks/use-mobile";
import {
  Sankey,
  Treemap,
  ZAxis,
  FunnelChart,
  Funnel,
  RadarChart,
  Radar,
  PolarGrid,
  PolarAngleAxis,
  PolarRadiusAxis,
  AreaChart,
  Area,
  LineChart,
  Line,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  ScatterChart,
  Scatter,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import {
  isExtraChartType,
  candlestickRows,
  histogramRows,
  sankeyData,
  rangeChartRows,
  type ChartSpec,
} from "./chat-chart-utils";
import { ChatChartExtra } from "./ChatChartExtra";
import "./chat-chart.css";

const chartNames = {
  "horizontal-bar": "Horizontal bar",
  "stacked-bar": "Stacked bar",
  "stacked-area": "Stacked area",
  "percent-stacked-bar": "100% stacked bar",
  "conversion-funnel": "Conversion funnel",
} as const;

const BLUE_ORANGE = ["#3b82f6", "#f97316", "#2563eb", "#fb923c", "#60a5fa", "#c2410c"];
const DEFAULT_COLORS = [
  "var(--kova-message-accent, #3b82f6)",
  "var(--kova-message-accent-secondary, #f97316)",
  ...BLUE_ORANGE.slice(2),
];
const CHART_PALETTES = {
  blue: BLUE_ORANGE,
  teal: ["#14b8a6", "#3b82f6", "#22c55e", "#a78bfa", "#f59e0b", "#ef4444"],
  violet: ["#a78bfa", "#3b82f6", "#14b8a6", "#f59e0b", "#22c55e", "#ef4444"],
  warm: ["#f59e0b", "#ef4444", "#ec4899", "#a78bfa", "#3b82f6", "#14b8a6"],
} as const;
type ChartPalette = keyof typeof CHART_PALETTES | "original";

function ChartLegend({ labels, colors }: { labels: string[]; colors: string[] }) {
  if (!labels.length) return null;
  return (
    <ul className="kova-chart-legend" aria-label="Chart legend">
      {labels.map((label, index) => (
        <li key={`${index}:${label}`}>
          <span aria-hidden="true" style={{ backgroundColor: colors[index % colors.length] }} />
          {label}
        </li>
      ))}
    </ul>
  );
}

function ChartHeatmap({
  spec,
  xKey,
  keys,
  colors,
}: {
  spec: ChartSpec;
  xKey: string;
  keys: string[];
  colors: string[];
}) {
  const values = spec.data.flatMap((row) =>
    keys.map((key) => row[key]).filter((value): value is number => typeof value === "number"),
  );
  const min = values.reduce((current, value) => Math.min(current, value), Infinity);
  const max = values.reduce((current, value) => Math.max(current, value), -Infinity);
  const scale = Math.max(Math.abs(min), Math.abs(max)) || 1;
  const span = max / scale - min / scale;
  return (
    <div
      role="region"
      aria-label="Scrollable heatmap"
      tabIndex={0}
      className="max-h-96 overflow-auto"
    >
      <table data-chart-heatmap className="w-full text-left text-sm">
        <caption className="sr-only">{spec.title ?? "Chart"} heatmap</caption>
        <thead>
          <tr>
            <th scope="col" className="p-2">
              {xKey}
            </th>
            {keys.map((key) => (
              <th key={key} scope="col" className="p-2">
                {key}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {spec.data.map((row, index) => (
            <tr key={index}>
              <th scope="row" className="p-2 font-medium">
                {row[xKey] ?? index + 1}
              </th>
              {keys.map((key) => {
                const value = row[key];
                const ratio =
                  typeof value === "number"
                    ? max === min
                      ? 0.5
                      : (value / scale - min / scale) / span
                    : 0;
                return (
                  <td
                    key={key}
                    title={`${row[xKey] ?? index + 1} · ${key}: ${value ?? "No value"}`}
                    className="border-b border-border/50 p-2 tabular-nums"
                    style={{
                      backgroundColor: `color-mix(in srgb, var(--kova-message-accent, var(--primary)) ${Math.round(ratio * 32)}%, var(--background))`,
                    }}
                  >
                    {typeof value === "number" ? value : "—"}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function CandlePlot({ rows }: { rows: NonNullable<ReturnType<typeof candlestickRows>> }) {
  const low = Math.min(...rows.map((row) => row.low));
  const high = Math.max(...rows.map((row) => row.high));
  const scale = Math.max(Math.abs(high), Math.abs(low)) || 1;
  const span = high / scale - low / scale;
  const y = (value: number) =>
    span === 0 ? 100 : 188 - ((value / scale - low / scale) / span) * 172;
  const distance = 560 / rows.length;
  return (
    <svg
      viewBox="0 0 600 205"
      className="block h-auto w-full"
      role="img"
      aria-label="Candlestick plot"
    >
      <path d="M20 10V192H580" fill="none" stroke="var(--border)" />
      {rows.map(({ label, open, high, low, close }, index) => {
        const x = 20 + distance * (index + 0.5);
        const width = Math.min(distance * 0.65, 24);
        const top = Math.min(y(open), y(close));
        const increased = close >= open;
        return (
          <g
            key={index}
            className={
              increased
                ? "text-emerald-600 dark:text-emerald-400"
                : "text-rose-600 dark:text-rose-400"
            }
          >
            <title>{`${label}: Open ${open}, High ${high}, Low ${low}, Close ${close}`}</title>
            <line x1={x} x2={x} y1={y(high)} y2={y(low)} stroke="currentColor" />
            <rect
              x={x - width / 2}
              y={top}
              width={width}
              height={Math.max(1, Math.abs(y(open) - y(close)))}
              fill={increased ? "var(--card)" : "currentColor"}
              stroke="currentColor"
            />
          </g>
        );
      })}
    </svg>
  );
}

export function ChatChart({ spec }: { spec: ChartSpec }) {
  const { isMobile, interaction } = useLayout();
  const tooltipTrigger = interaction === "touch" ? "click" : "hover";
  const xKey = spec.xKey ?? "name";
  const sizeKey = spec.sizeKey ?? "size";
  const keys = useMemo(
    () =>
      spec.keys?.length
        ? spec.keys.filter((key) => spec.data.some((row) => typeof row[key] === "number"))
        : [...new Set(spec.data.flatMap((row) => Object.keys(row)))].filter(
            (key) =>
              key !== xKey &&
              (spec.type !== "bubble" || key !== sizeKey) &&
              spec.data.some((row) => typeof row[key] === "number"),
          ),
    [spec, xKey, sizeKey],
  );
  const numericX = spec.data.every((row) => typeof row[xKey] === "number");
  const [type, setType] = useState<ChartType>(
    spec.type === "scatter" && !numericX ? "line" : spec.type,
  );
  const [table, setTable] = useState(false);
  const [tableQuery, setTableQuery] = useState("");
  const [hidden, setHidden] = useState<string[]>([]);
  const [rangeStart, setRangeStart] = useState(0);
  const [rangeEnd, setRangeEnd] = useState<number>();
  const figure = useRef<HTMLElement>(null);
  const temporal =
    [
      "line",
      "step",
      "area",
      "stacked-area",
      "spline",
      "moving-average",
      "seasonal",
      "control",
    ].includes(type) &&
    spec.data.every((row) => /^\d{4}-\d{2}-\d{2}(?:$|T)/.test(String(row[xKey] ?? "")));
  const dateValues = spec.data.map((row) => String(row[xKey] ?? "").slice(0, 10));
  const chronological = dateValues.every(
    (date, index) =>
      /^\d{4}-\d{2}-\d{2}$/.test(date) &&
      !Number.isNaN(Date.parse(date)) &&
      (index === 0 || date >= dateValues[index - 1]),
  );
  const financial = ["candlestick", "ohlc", "volume", ...FINANCIAL_SPECIALTIES].includes(type);
  const end = Math.min(rangeEnd ?? spec.data.length - 1, spec.data.length - 1);
  const start = Math.min(rangeStart, end);
  const canSetRange = (financial || temporal) && spec.data.length > 1;
  const plotSpec = canSetRange ? { ...spec, data: spec.data.slice(start, end + 1) } : spec;
  const toggleable =
    [
      "bar",
      "line",
      "step",
      "area",
      "stacked-area",
      "horizontal-bar",
      "stacked-bar",
      "percent-stacked-bar",
      "radar",
    ].includes(type) && keys.length > 1;
  const selected = keys.filter((key) => !hidden.includes(key));
  const activeKeys = toggleable && selected.length ? selected : keys;
  const originalType = spec.type === "scatter" && !numericX ? "line" : spec.type;
  const seriesColor = (key: string) => colors[keys.indexOf(key) % colors.length];
  // Picture-in-picture: the chart floats in a corner while the chat scrolls, then returns.
  const [pinned, setPinned] = useState(false);
  const chartTypeId = useId();
  const paletteId = useId();
  const [palette, setPalette] = useState<ChartPalette>("original");
  const resettable =
    type !== originalType ||
    palette !== "original" ||
    hidden.length > 0 ||
    start > 0 ||
    end < spec.data.length - 1 ||
    tableQuery !== "";
  const tableColumns = [...new Set(spec.data.flatMap((row) => Object.keys(row)))];
  const query = tableQuery.trim().toLocaleLowerCase();
  const tableRows = query
    ? plotSpec.data.filter((row) =>
        Object.values(row).some((value) => String(value).toLocaleLowerCase().includes(query)),
      )
    : plotSpec.data;
  const colors =
    palette === "original"
      ? spec.colors?.length
        ? spec.colors
        : DEFAULT_COLORS
      : [...CHART_PALETTES[palette]];
  const circular = type === "pie" || type === "donut";
  const legendLabels = circular
    ? spec.data.map((row, index) => String(row[xKey] ?? `Item ${index + 1}`))
    : type === "scatter" || type === "bubble"
      ? keys.filter((key) => type !== "bubble" || (key !== xKey && key !== sizeKey)).slice(0, 1)
      : keys;
  const save = (content: string, mime: string, extension: string) => {
    let url: string | null = null;
    let anchor: HTMLAnchorElement | null = null;
    try {
      url = URL.createObjectURL(new Blob([content], { type: mime }));
      anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = safeResponseFilename(`${spec.title ?? "chart"}.${extension}`);
      document.body.appendChild(anchor);
      anchor.click();
      const completedUrl = url;
      url = null;
      window.setTimeout(() => URL.revokeObjectURL(completedUrl), 1_000);
    } catch {
      if (url) URL.revokeObjectURL(url);
      toast.error("Could not download the chart data. Try copying it instead.");
    } finally {
      anchor?.remove();
    }
  };
  const candles = type === "candlestick" ? candlestickRows(plotSpec) : null;
  const flow = sankeyData(spec);
  const waterfall = rangeChartRows(
    { ...spec, type: "waterfall" },
    spec.type === "waterfall" ? spec.keys?.[0] : keys[0],
  );
  const range = rangeChartRows({ ...spec, type: "range" });
  const intervals = type === "waterfall" ? waterfall : type === "range" ? range : null;
  const percent = type === "percent-stacked-bar";
  const nonNegative = spec.data.every((row) =>
    keys.every((key) => typeof row[key] !== "number" || row[key] >= 0),
  );
  const histogram = type === "histogram" && keys[0] ? histogramRows(spec, keys[0]) : [];
  const horizontal = type === "horizontal-bar";
  const scatter = type === "scatter" || type === "bubble";
  const bubbleY = keys.find((key) => key !== sizeKey && key !== xKey);
  const hasBubble =
    numericX &&
    bubbleY &&
    spec.data.every(
      (row) =>
        typeof row[bubbleY] === "number" && typeof row[sizeKey] === "number" && row[sizeKey] >= 0,
    );
  const tree = keys[0]
    ? spec.data.flatMap((row, index) => {
        const size = row[keys[0]];
        return typeof size === "number" && size > 0
          ? [{ name: String(row[xKey] ?? index + 1), size }]
          : [];
      })
    : [];
  const noCompatibleSeries =
    !keys.length ||
    (["percent-stacked-bar", "funnel", "conversion-funnel", "treemap"].includes(type) &&
      !nonNegative) ||
    (type === "treemap" && !tree.length) ||
    (type === "bubble" && !hasBubble);
  // Extended chart families retain their own data and rendering shapes.
  const extra = isExtraChartType(type) ? type : null;
  const reserved = new Set([
    "lat",
    "lon",
    "lng",
    "x",
    "y",
    "z",
    "dx",
    "dy",
    "open",
    "high",
    "low",
    "close",
    "volume",
    "error",
    "start",
    "end",
    "date",
  ]);
  const extraKeys = spec.keys?.length ? keys : keys.filter((key) => !reserved.has(key));
  const displayTypes: ChartType[] = isExtraChartType(spec.type)
    ? [spec.type]
    : CHART_TYPES.filter(
        (candidate) =>
          (candidate !== "conversion-funnel" || spec.type === "conversion-funnel") &&
          (candidate !== "scatter" || numericX) &&
          (candidate !== "bubble" || hasBubble) &&
          (candidate !== "treemap" || tree.length > 0) &&
          (candidate !== "candlestick" || !!candlestickRows(spec)) &&
          (candidate !== "sankey" || !!flow) &&
          (candidate !== "waterfall" || !!waterfall) &&
          (candidate !== "range" || !!range) &&
          (!["percent-stacked-bar", "funnel", "treemap"].includes(candidate) || nonNegative),
      );
  const axes = (
    <>
      <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
      <XAxis
        dataKey={horizontal ? undefined : xKey}
        type={horizontal || scatter ? "number" : "category"}
        stroke="var(--muted-foreground)"
        fontSize={isMobile ? 11 : 12}
        minTickGap={isMobile ? 16 : 5}
        tickFormatter={(value) => {
          const label = String(value);
          return !horizontal && !scatter && isMobile && label.length > 12
            ? `${label.slice(0, 11)}…`
            : label;
        }}
      />
      <YAxis
        dataKey={horizontal ? xKey : type === "bubble" ? bubbleY : scatter ? keys[0] : undefined}
        type={horizontal ? "category" : "number"}
        stroke="var(--muted-foreground)"
        fontSize={12}
        tickFormatter={percent ? (value: number) => `${Math.round(value * 100)}%` : undefined}
      />
      <Tooltip
        trigger={tooltipTrigger}
        isAnimationActive={false}
        formatter={percent ? (value: number) => String(value) : undefined}
      />
    </>
  );
  const tooltip = <Tooltip trigger={tooltipTrigger} isAnimationActive={false} />;

  const columns = [...new Set(spec.data.flatMap((row) => Object.keys(row)))];
  const tableOnly = !extra && noCompatibleSeries && !candles && !(type === "sankey" && flow);

  return (
    <figure
      className="kova-chart my-4 min-w-0"
      aria-label={spec.title ? `Interactive chart: ${spec.title}` : "Interactive chart"}
    >
      {spec.title && (
        <figcaption className="mb-2 break-words text-sm font-semibold">{spec.title}</figcaption>
      )}
      <figure
        ref={figure}
        className="kova-chart my-4 min-w-0"
        data-pinned={pinned || undefined}
        aria-label={spec.title ? `Interactive chart: ${spec.title}` : "Interactive chart"}
      >
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <figcaption className="mr-auto basis-full break-words text-sm font-semibold sm:basis-auto">
            {spec.title ?? "Chart"}
          </figcaption>
          <label className="sr-only" htmlFor={chartTypeId}>
            Chart type
          </label>
          <Select value={type} onValueChange={(value) => setType(value as ChartType)}>
            <SelectTrigger id={chartTypeId} className="min-h-11 w-auto">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {displayTypes.map((item) => (
                <SelectItem key={item} value={item}>
                  {item in chartNames
                    ? chartNames[item as keyof typeof chartNames]
                    : (item[0].toUpperCase() + item.slice(1)).replaceAll("-", " ")}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <label className="sr-only" htmlFor={paletteId}>
            Chart colors
          </label>
          <Select value={palette} onValueChange={(value) => setPalette(value as ChartPalette)}>
            <SelectTrigger id={paletteId} className="min-h-11 w-auto">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="original">Default colors</SelectItem>
              <SelectItem value="blue">Blue</SelectItem>
              <SelectItem value="teal">Teal</SelectItem>
              <SelectItem value="violet">Violet</SelectItem>
              <SelectItem value="warm">Warm</SelectItem>
            </SelectContent>
          </Select>
          <button
            type="button"
            onClick={() => setPinned((value) => !value)}
            aria-pressed={pinned}
            aria-label={pinned ? "Return chart to the conversation" : "Pin chart while scrolling"}
            title={pinned ? "Return to conversation" : "Pin while scrolling"}
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg px-2 hover:bg-accent"
          >
            {pinned ? <PinOff className="h-4 w-4" /> : <Pin className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={() => setTable((value) => !value)}
            aria-pressed={table}
            className="inline-flex min-h-11 min-w-11 items-center gap-1.5 rounded-lg px-2 hover:bg-accent"
          >
            <Table2 className="h-4 w-4" /> Table
          </button>
          <button
            type="button"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(chartToCsv(spec));
                toast.success("Chart data copied");
              } catch {
                toast.error("Could not copy the chart data. Try downloading the CSV instead.");
              }
            }}
            className="inline-flex min-h-11 min-w-11 items-center gap-1.5 rounded-lg px-2 hover:bg-accent"
          >
            <Copy className="h-4 w-4" /> Copy
          </button>
          <button
            type="button"
            onClick={() => save(chartToCsv(spec), "text/csv", "csv")}
            className="inline-flex min-h-11 min-w-11 items-center gap-1.5 rounded-lg px-2 hover:bg-accent"
          >
            <Download className="h-4 w-4" /> CSV
          </button>
          {resettable && (
            <button
              type="button"
              onClick={() => {
                setType(originalType);
                setPalette("original");
                setHidden([]);
                setRangeStart(0);
                setRangeEnd(undefined);
                setTableQuery("");
              }}
              aria-label="Reset chart"
              title="Reset chart"
              className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg px-2 hover:bg-accent"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
          {(extra || !noCompatibleSeries) && (
            <button
              type="button"
              onClick={() => {
                const heatmap =
                  figure.current?.querySelector<HTMLTableElement>("[data-chart-heatmap]");
                if (heatmap) {
                  save(serializeHeatmap(heatmap), "image/svg+xml;charset=utf-8", "svg");
                  return;
                }
                const svg = figure.current?.querySelector<SVGSVGElement>(
                  ".kova-chart-layout svg.recharts-surface, .kova-chart-extra svg, :scope > svg, :scope > [role='img'] svg",
                );
                if (!svg) {
                  toast.error("The chart image is unavailable. The CSV still contains its data.");
                  return;
                }
                save(serializeChartSvg(svg), "image/svg+xml;charset=utf-8", "svg");
              }}
              className="inline-flex min-h-11 min-w-11 items-center gap-1.5 rounded-lg px-2 hover:bg-accent"
            >
              <Download className="h-4 w-4" aria-hidden="true" /> Image
            </button>
          )}
        </div>
        {canSetRange && (
          <fieldset className="mb-3 flex min-w-0 flex-wrap items-end gap-3">
            <legend className="text-sm font-medium">Visible time range</legend>
            <label className="grid min-w-0 flex-1 gap-1 text-sm">
              From
              <input
                type="range"
                min={0}
                max={spec.data.length - 1}
                value={start}
                aria-valuetext={String(spec.data[start][xKey] ?? start + 1)}
                onChange={(event) => {
                  const value = Number(event.target.value);
                  setRangeStart(value);
                  if (value > end) setRangeEnd(value);
                }}
              />
              <span>{String(spec.data[start][xKey] ?? start + 1)}</span>
            </label>
            <label className="grid min-w-0 flex-1 gap-1 text-sm">
              To
              <input
                type="range"
                min={0}
                max={spec.data.length - 1}
                value={end}
                aria-valuetext={String(spec.data[end][xKey] ?? end + 1)}
                onChange={(event) => {
                  const value = Number(event.target.value);
                  setRangeEnd(value);
                  if (value < start) setRangeStart(value);
                }}
              />
              <span>{String(spec.data[end][xKey] ?? end + 1)}</span>
            </label>
            {chronological && (
              <div className="flex flex-wrap gap-2">
                <label className="grid gap-1 text-sm">
                  Start date
                  <input
                    type="date"
                    min={dateValues[0]}
                    max={dateValues[end]}
                    value={dateValues[start]}
                    className="min-h-10 min-w-0 rounded-md bg-muted px-2"
                    onChange={(event) => {
                      const date = event.target.value;
                      if (!date) return;
                      const index = dateValues.findIndex((label) => label >= date);
                      if (index >= 0) setRangeStart(Math.min(index, end));
                    }}
                  />
                </label>
                <label className="grid gap-1 text-sm">
                  End date
                  <input
                    type="date"
                    min={dateValues[start]}
                    max={dateValues.at(-1)}
                    value={dateValues[end]}
                    className="min-h-10 min-w-0 rounded-md bg-muted px-2"
                    onChange={(event) => {
                      const date = event.target.value;
                      if (!date) return;
                      const after = dateValues.findIndex((label) => label > date);
                      const index = after < 0 ? dateValues.length - 1 : after - 1;
                      if (index >= 0) setRangeEnd(Math.max(start, index));
                    }}
                  />
                </label>
              </div>
            )}
            <div className="flex gap-1">
              <button
                type="button"
                aria-label="Zoom in on range"
                disabled={end - start < 2}
                className="min-h-10 min-w-10 rounded-md hover:bg-accent disabled:opacity-40"
                onClick={() => {
                  const step = Math.max(1, Math.floor((end - start) / 4));
                  setRangeStart(start + step);
                  setRangeEnd(end - step);
                }}
              >
                +
              </button>
              <button
                type="button"
                aria-label="Zoom out of range"
                disabled={start === 0 && end === spec.data.length - 1}
                className="min-h-10 min-w-10 rounded-md hover:bg-accent disabled:opacity-40"
                onClick={() => {
                  const step = Math.max(1, Math.floor((end - start) / 2));
                  setRangeStart(Math.max(0, start - step));
                  setRangeEnd(Math.min(spec.data.length - 1, end + step));
                }}
              >
                −
              </button>
              <button
                type="button"
                aria-label="Pan range earlier"
                disabled={start === 0}
                className="min-h-10 min-w-10 rounded-md hover:bg-accent disabled:opacity-40"
                onClick={() => {
                  setRangeStart(start - 1);
                  setRangeEnd(end - 1);
                }}
              >
                ←
              </button>
              <button
                type="button"
                aria-label="Pan range later"
                disabled={end === spec.data.length - 1}
                className="min-h-10 min-w-10 rounded-md hover:bg-accent disabled:opacity-40"
                onClick={() => {
                  setRangeStart(start + 1);
                  setRangeEnd(end + 1);
                }}
              >
                →
              </button>
            </div>
            <button
              type="button"
              className="min-h-10 rounded-md px-2 text-sm hover:bg-accent"
              onClick={() => {
                setRangeStart(0);
                setRangeEnd(undefined);
              }}
            >
              Reset range
            </button>
          </fieldset>
        )}
        {extra ? (
          <ChatChartExtra
            spec={plotSpec}
            type={extra}
            colors={colors}
            xKey={xKey}
            keys={extraKeys}
          />
        ) : type === "sankey" && flow ? (
          <div className="h-64 w-full sm:h-80" role="img" aria-label="Sankey flow diagram">
            <ResponsiveContainer width="100%" height="100%">
              {intervals ? (
                <BarChart data={intervals}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                  <XAxis dataKey="label" fontSize={12} />
                  <YAxis domain={["auto", "auto"]} fontSize={12} />
                  <Tooltip
                    trigger={tooltipTrigger}
                    isAnimationActive={false}
                    formatter={(value: number | number[], name, item) => {
                      if (type === "waterfall" && item.payload)
                        return [String(item.payload.detail), "Change"];
                      return [Array.isArray(value) ? value.join(" to ") : value, name];
                    }}
                  />
                  <Bar isAnimationActive={false} dataKey="interval" name="Range">
                    {intervals.map((item, index) => (
                      <Cell
                        key={index}
                        fill={
                          type === "waterfall" && item.detail < 0
                            ? "var(--destructive)"
                            : colors[index % colors.length]
                        }
                      />
                    ))}
                  </Bar>
                </BarChart>
              ) : type === "treemap" ? (
                <Treemap
                  data={tree}
                  dataKey="size"
                  nameKey="name"
                  fill={colors[0]}
                  stroke="var(--card)"
                  isAnimationActive={false}
                >
                  {tooltip}
                </Treemap>
              ) : type === "histogram" ? (
                <BarChart data={histogram} barCategoryGap={2}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                  <XAxis dataKey="range" fontSize={11} />
                  <YAxis allowDecimals={false} fontSize={12} />
                  <Tooltip
                    trigger={tooltipTrigger}
                    isAnimationActive={false}
                    labelFormatter={(label, payload) => {
                      const bin = payload[0]?.payload;
                      return bin
                        ? `${label}: ${Number(bin.lower.toPrecision(4))} to ${Number(bin.upper.toPrecision(4))}`
                        : label;
                    }}
                  />
                  <Bar isAnimationActive={false} dataKey="count" name="Count" fill={colors[0]} />
                </BarChart>
              ) : type === "funnel" ? (
                <FunnelChart>
                  {tooltip}
                  <Funnel
                    isAnimationActive={false}
                    data={spec.data}
                    dataKey={keys[0]}
                    nameKey={xKey}
                    fill={colors[0]}
                  />
                </FunnelChart>
              ) : type === "radar" ? (
                <RadarChart data={spec.data}>
                  <PolarGrid stroke="var(--border)" />
                  <PolarAngleAxis
                    dataKey={xKey}
                    tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
                  />
                  <PolarRadiusAxis tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} />
                  {tooltip}
                  {keys.map((key, index) => (
                    <Radar
                      isAnimationActive={false}
                      key={key}
                      dataKey={key}
                      fill={colors[index % colors.length]}
                      stroke={colors[index % colors.length]}
                      fillOpacity={0.18}
                    />
                  ))}
                </RadarChart>
              ) : type === "pie" || type === "donut" ? (
                <PieChart>
                  {tooltip}
                  <Pie
                    isAnimationActive={false}
                    data={spec.data}
                    dataKey={keys[0]}
                    nameKey={xKey}
                    innerRadius={type === "donut" ? "45%" : 0}
                    outerRadius="75%"
                    label
                  >
                    {spec.data.map((_, index) => (
                      <Cell key={index} fill={colors[index % colors.length]} />
                    ))}
                  </Pie>
                </PieChart>
              ) : type === "bar" || type === "stacked-bar" || percent || horizontal ? (
                <BarChart
                  data={spec.data}
                  layout={horizontal ? "vertical" : "horizontal"}
                  stackOffset={percent ? "expand" : undefined}
                >
                  {axes}
                  {keys.map((key, index) => (
                    <Bar
                      isAnimationActive={false}
                      key={key}
                      dataKey={key}
                      fill={colors[index % colors.length]}
                      stackId={type === "stacked-bar" || percent ? "series" : undefined}
                      radius={type === "bar" ? [4, 4, 0, 0] : undefined}
                    />
                  ))}
                </BarChart>
              ) : type === "area" || type === "stacked-area" ? (
                <AreaChart data={spec.data}>
                  {axes}
                  {keys.map((key, index) => (
                    <Area
                      isAnimationActive={false}
                      key={key}
                      dataKey={key}
                      stackId={type === "stacked-area" ? "series" : undefined}
                      stroke={colors[index % colors.length]}
                      fill={colors[index % colors.length]}
                      fillOpacity={0.28}
                    />
                  ))}
                </AreaChart>
              ) : scatter ? (
                <ScatterChart>
                  {axes}
                  {type === "bubble" && <ZAxis type="number" dataKey={sizeKey} range={[30, 360]} />}
                  {(type === "bubble" && bubbleY ? [bubbleY] : keys.slice(0, 1)).map(
                    (key, index) => (
                      <Scatter
                        isAnimationActive={false}
                        key={key}
                        name={key}
                        data={spec.data}
                        dataKey={key}
                        fill={colors[index]}
                      />
                    ),
                  )}
                </ScatterChart>
              ) : (
                <LineChart data={spec.data}>
                  {axes}
                  {keys.map((key, index) => (
                    <Line
                      isAnimationActive={false}
                      key={key}
                      type={type === "step" ? "stepAfter" : "monotone"}
                      dataKey={key}
                      stroke={colors[index % colors.length]}
                      strokeWidth={2}
                      activeDot={{ r: 5 }}
                    />
                  ))}
                </LineChart>
              )}
            </ResponsiveContainer>
          </div>
        ) : candles ? (
          <CandlePlot rows={candles} />
        ) : noCompatibleSeries ? null : type === "heatmap" ? (
          <ChartHeatmap spec={spec} xKey={xKey} keys={keys} />
        ) : (
          <div
            className="kova-chart-layout"
            data-compact-legend={legendLabels.length > 8 ? "true" : undefined}
          >
            <div
              className="h-56 w-full min-w-0 sm:h-72"
              role="img"
              aria-label={`${type} chart with ${spec.data.length} data points`}
            >
              <ResponsiveContainer width="100%" height="100%">
                {intervals ? (
                  <BarChart data={intervals}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                    <XAxis dataKey="label" fontSize={12} />
                    <YAxis domain={["auto", "auto"]} fontSize={12} />
                    <Tooltip
                      trigger={tooltipTrigger}
                      isAnimationActive={false}
                      formatter={(value: number | number[], name, item) => {
                        if (type === "waterfall" && item.payload)
                          return [String(item.payload.detail), "Change"];
                        return [Array.isArray(value) ? value.join(" to ") : value, name];
                      }}
                    />
                    <Bar isAnimationActive={false} dataKey="interval" name="Range">
                      {intervals.map((item, index) => (
                        <Cell
                          key={index}
                          fill={
                            type === "waterfall" && item.detail < 0
                              ? "var(--destructive)"
                              : colors[index % colors.length]
                          }
                        />
                      ))}
                    </Bar>
                  </BarChart>
                ) : type === "treemap" ? (
                  <Treemap
                    data={tree}
                    dataKey="size"
                    nameKey="name"
                    fill={colors[0]}
                    stroke="var(--card)"
                    isAnimationActive={false}
                  >
                    {tooltip}
                  </Treemap>
                ) : type === "histogram" ? (
                  <BarChart data={histogram} barCategoryGap={2}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                    <XAxis dataKey="range" fontSize={11} />
                    <YAxis allowDecimals={false} fontSize={12} />
                    <Tooltip
                      trigger={tooltipTrigger}
                      isAnimationActive={false}
                      labelFormatter={(label, payload) => {
                        const bin = payload[0]?.payload;
                        return bin
                          ? `${label}: ${Number(bin.lower.toPrecision(4))} to ${Number(bin.upper.toPrecision(4))}`
                          : label;
                      }}
                    />
                    <Bar isAnimationActive={false} dataKey="count" name="Count" fill={colors[0]} />
                  </BarChart>
                ) : type === "funnel" || type === "conversion-funnel" ? (
                  <FunnelChart>
                    {tooltip}
                    <Funnel
                      isAnimationActive={false}
                      data={spec.data}
                      dataKey={keys[0]}
                      nameKey={xKey}
                      fill={colors[0]}
                    />
                  </FunnelChart>
                ) : type === "radar" ? (
                  <RadarChart data={spec.data}>
                    <PolarGrid stroke="var(--border)" />
                    <PolarAngleAxis
                      dataKey={xKey}
                      tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
                    />
                    <PolarRadiusAxis tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} />
                    {tooltip}
                    {activeKeys.map((key) => (
                      <Radar
                        isAnimationActive={false}
                        key={key}
                        dataKey={key}
                        fill={seriesColor(key)}
                        stroke={seriesColor(key)}
                        fillOpacity={0.18}
                      />
                    ))}
                  </RadarChart>
                ) : type === "pie" || type === "donut" ? (
                  <PieChart>
                    {tooltip}
                    <Pie
                      isAnimationActive={false}
                      data={spec.data}
                      dataKey={keys[0]}
                      nameKey={xKey}
                      innerRadius={type === "donut" ? "45%" : 0}
                      outerRadius="75%"
                      label
                    >
                      {spec.data.map((_, index) => (
                        <Cell key={index} fill={colors[index % colors.length]} />
                      ))}
                    </Pie>
                  </PieChart>
                ) : type === "bar" || type === "stacked-bar" || percent || horizontal ? (
                  <BarChart
                    data={spec.data}
                    layout={horizontal ? "vertical" : "horizontal"}
                    stackOffset={percent ? "expand" : undefined}
                  >
                    {axes}
                    {activeKeys.map((key) => (
                      <Bar
                        isAnimationActive={false}
                        key={key}
                        dataKey={key}
                        fill={seriesColor(key)}
                        stackId={type === "stacked-bar" || percent ? "series" : undefined}
                        radius={type === "bar" ? [4, 4, 0, 0] : undefined}
                      />
                    ))}
                  </BarChart>
                ) : type === "area" || type === "stacked-area" ? (
                  <AreaChart data={plotSpec.data}>
                    {axes}
                    {activeKeys.map((key) => (
                      <Area
                        isAnimationActive={false}
                        key={key}
                        dataKey={key}
                        stackId={type === "stacked-area" ? "series" : undefined}
                        stroke={seriesColor(key)}
                        fill={seriesColor(key)}
                        fillOpacity={0.28}
                      />
                    ))}
                  </AreaChart>
                ) : scatter ? (
                  <ScatterChart>
                    {axes}
                    {type === "bubble" && (
                      <ZAxis type="number" dataKey={sizeKey} range={[30, 360]} />
                    )}
                    {(type === "bubble" && bubbleY ? [bubbleY] : keys.slice(0, 1)).map(
                      (key, index) => (
                        <Scatter
                          isAnimationActive={false}
                          key={key}
                          name={key}
                          data={spec.data}
                          dataKey={key}
                          fill={colors[index]}
                        />
                      ),
                    )}
                  </ScatterChart>
                ) : (
                  <LineChart data={plotSpec.data}>
                    {axes}
                    {activeKeys.map((key) => (
                      <Line
                        isAnimationActive={false}
                        key={key}
                        type={type === "step" ? "stepAfter" : "monotone"}
                        dataKey={key}
                        stroke={seriesColor(key)}
                        strokeWidth={2}
                        activeDot={{ r: 5 }}
                      />
                    ))}
                  </LineChart>
                )}
              </ResponsiveContainer>
            </div>
            <ul className="kova-chart-legend" aria-label="Chart legend">
              {legendLabels.map((label, index) => (
                <li key={`${index}:${label}`}>
                  <span
                    aria-hidden="true"
                    style={{ backgroundColor: colors[index % colors.length] }}
                  />
                  {toggleable ? (
                    <button
                      type="button"
                      aria-pressed={activeKeys.includes(label)}
                      disabled={activeKeys.length === 1 && activeKeys.includes(label)}
                      onClick={() =>
                        setHidden((previous) =>
                          previous.includes(label)
                            ? previous.filter((item) => item !== label)
                            : [...previous, label],
                        )
                      }
                    >
                      {label}
                    </button>
                  ) : (
                    label
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
        {type === "conversion-funnel" && keys[0] && (
          <ol className="mt-3 grid gap-2 text-sm" aria-label="Stage conversion and abandonment">
            {spec.data.map((row, index) => {
              const previous = Number(spec.data[index - 1]?.[keys[0]]);
              const rate = previous > 0 ? Number(row[keys[0]]) / previous : null;
              const percent = new Intl.NumberFormat(undefined, {
                style: "percent",
                maximumFractionDigits: 1,
              });
              return (
                <li key={index} className="flex flex-wrap justify-between gap-x-3">
                  <span className="break-words">{row[xKey] ?? index + 1}</span>
                  <span className="text-muted-foreground">
                    {rate === null
                      ? String(row[keys[0]])
                      : `${percent.format(rate)} converted · ${percent.format(1 - rate)} left`}
                  </span>
                </li>
              );
            })}
          </ol>
        )}
        {(table || (!extra && noCompatibleSeries) || type === "sankey") && (
          <div className="mt-3 overflow-x-auto">
            <label className="mb-2 grid w-full max-w-64 gap-1 text-sm">
              Filter chart data
              <input
                type="search"
                value={tableQuery}
                onChange={(event) => setTableQuery(event.target.value)}
                className="min-h-10 min-w-0 rounded-md bg-muted px-2 outline-ring"
              />
            </label>
            <table className="w-full text-left text-sm">
              <caption className="sr-only">Data used in {spec.title ?? "chart"}</caption>
              <thead>
                <tr>
                  {tableColumns.map((column) => (
                    <th key={column} scope="col" className="border-b px-2 py-2 font-medium">
                      {column}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {tableRows.map((row, index) => (
                  <tr key={index} tabIndex={0} className="focus-within:bg-accent hover:bg-muted/50">
                    {tableColumns.map((column) => (
                      <td key={column} className="border-b px-2 py-2">
                        {row[column]}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            {!tableRows.length && (
              <p role="status" className="mt-2 text-sm">
                No matching rows.
              </p>
            )}
          </div>
        )}
      </figure>
    </>
  );
}
