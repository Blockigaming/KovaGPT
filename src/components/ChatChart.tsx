import { useMemo, useLayoutEffect, useRef, useState } from "react";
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
  isCatalogChartType,
  candlestickRows,
  histogramRows,
  sankeyData,
  rangeChartRows,
  type ChartSpec,
} from "./chat-chart-utils";
import { ChatChartExtra } from "./ChatChartExtra";
import { ChatChartCatalog } from "./ChatChartCatalog";
import { ChartWorkbench } from "./ChartWorkbench";
import "./chat-chart.css";

const DEFAULT_COLORS = ["#3b82f6", "#14b8a6", "#64748b", "#f59e0b", "#22c55e", "#ef4444"];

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
      <table className="w-full text-left text-sm">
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
                    className="border border-border p-2 tabular-nums"
                    style={{
                      backgroundColor: `color-mix(in srgb, ${colors[0]} ${Math.round(ratio * 32)}%, var(--card))`,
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

function ChartPlot({ spec }: { spec: ChartSpec }) {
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
  const chartRef = useRef<HTMLElement>(null);
  const [axisWidth, setAxisWidth] = useState(60);
  useLayoutEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const measure = () => {
      const ticks = chart.querySelectorAll<SVGTextElement>(".recharts-yAxis:first-of-type text");
      const labels = ticks.length
        ? ticks
        : chart.querySelector(".recharts-yAxis")?.querySelectorAll<SVGTextElement>("text");
      if (!labels?.length) return;
      const width = Math.max(...Array.from(labels, (label) => label.getComputedTextLength()));
      if (width > 0) setAxisWidth(Math.min(112, Math.ceil(width) + 10));
    };
    const observer = new MutationObserver(measure);
    observer.observe(chart, { childList: true, subtree: true, characterData: true });
    measure();
    return () => observer.disconnect();
  }, [spec]);
  const numericX = spec.data.every((row) => typeof row[xKey] === "number");
  const type = spec.type;
  const colors = spec.colors?.length ? spec.colors : DEFAULT_COLORS;
  const circular = type === "pie" || type === "donut";
  const legendLabels = circular
    ? spec.data.map((row, index) => String(row[xKey] ?? `Item ${index + 1}`))
    : type === "scatter" || type === "bubble"
      ? keys.filter((key) => type !== "bubble" || (key !== xKey && key !== sizeKey)).slice(0, 1)
      : keys;
  const candles = type === "candlestick" ? candlestickRows(spec) : null;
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
    (["percent-stacked-bar", "funnel", "treemap"].includes(type) && !nonNegative) ||
    (type === "treemap" && !tree.length) ||
    (type === "bubble" && !hasBubble);
  // Extended chart families retain their own data and rendering shapes.
  const extra = isExtraChartType(type) ? type : null;
  const catalog = isCatalogChartType(type) ? type : null;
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
  const secondaryAxis = !!spec.secondaryKey && ["bar", "line", "step", "area"].includes(type);
  const seriesAxis = (key: string) =>
    secondaryAxis
      ? [
          spec.secondaryKey,
          `${spec.secondaryKey} (linear trend)`,
          `${spec.secondaryKey} (linear extrapolation)`,
        ].includes(key)
        ? "secondary"
        : "primary"
      : 0;
  // Recharts 2 discovers direct children. Keep these as an array: its bundled
  // react-is cannot reliably recognize React 19 fragments during that discovery.
  const axes = [
    <CartesianGrid key="grid" strokeDasharray="3 3" stroke="var(--border)" />,
    <XAxis
      key="x-axis"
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
    />,
    <YAxis
      key="y-axis"
      width={axisWidth}
      yAxisId={secondaryAxis ? "primary" : 0}
      dataKey={horizontal ? xKey : type === "bubble" ? bubbleY : scatter ? keys[0] : undefined}
      type={horizontal ? "category" : "number"}
      stroke="var(--muted-foreground)"
      fontSize={12}
      tickFormatter={percent ? (value: number) => `${Math.round(value * 100)}%` : undefined}
    />,
    secondaryAxis ? (
      <YAxis
        key="secondary-axis"
        yAxisId="secondary"
        orientation="right"
        stroke="var(--muted-foreground)"
        fontSize={12}
        label={{
          value: spec.secondaryKey,
          angle: 90,
          position: "insideRight",
          fill: "var(--muted-foreground)",
        }}
      />
    ) : null,
    <Tooltip
      contentStyle={{ borderRadius: "var(--kova-radius-menu)" }}
      key="tooltip"
      trigger={tooltipTrigger}
      isAnimationActive={false}
      formatter={percent ? (value: number) => String(value) : undefined}
    />,
  ];
  const tooltip = (
    <Tooltip
      contentStyle={{ borderRadius: "var(--kova-radius-menu)" }}
      trigger={tooltipTrigger}
      isAnimationActive={false}
    />
  );

  const columns = [...new Set(spec.data.flatMap((row) => Object.keys(row)))];
  const tableOnly =
    !extra && !catalog && noCompatibleSeries && !candles && !(type === "sankey" && flow);

  return (
    <figure
      ref={chartRef}
      className="kova-chart my-2 min-w-0"
      aria-label={spec.title ? `Interactive chart: ${spec.title}` : "Interactive chart"}
    >
      {spec.title && (
        <figcaption className="mb-2 break-words text-sm font-semibold">{spec.title}</figcaption>
      )}
      {catalog ? (
        <div className="kova-chart-layout" data-compact-legend="true">
          <ChatChartCatalog spec={spec} type={catalog} colors={colors} xKey={xKey} keys={keys} />
          {catalog === "unit" && (
            <ChartLegend
              labels={spec.data.map((row, index) => `${row[xKey] ?? index + 1}: ${row[keys[0]]}`)}
              colors={colors}
            />
          )}
        </div>
      ) : extra ? (
        <div
          className="kova-chart-layout"
          data-compact-legend={extraKeys.length > 8 ? "true" : undefined}
        >
          <ChatChartExtra spec={spec} type={extra} colors={colors} xKey={xKey} keys={extraKeys} />
          {["grouped-bar", "diverging-bar", "combo"].includes(extra) && (
            <ChartLegend labels={extraKeys} colors={colors} />
          )}
        </div>
      ) : type === "sankey" && flow ? (
        <div className="h-64 w-full sm:h-80" role="img" aria-label="Sankey flow diagram">
          <ResponsiveContainer width="100%" height="100%">
            <Sankey
              data={flow}
              nodePadding={6}
              nodeWidth={14}
              node={{ fill: colors[0] }}
              link={{ stroke: colors[0], strokeOpacity: 0.35 }}
            >
              {tooltip}
            </Sankey>
          </ResponsiveContainer>
        </div>
      ) : candles ? (
        <CandlePlot rows={candles} />
      ) : noCompatibleSeries ? null : type === "heatmap" ? (
        <ChartHeatmap spec={spec} xKey={xKey} keys={keys} colors={colors} />
      ) : (
        <div
          className="kova-chart-layout"
          data-compact-legend={legendLabels.length > 8 ? "true" : undefined}
        >
          <div
            className="h-56 w-full min-w-0 sm:h-72"
            role="img"
            aria-label={`${type} chart with ${spec.data.length} data point${spec.data.length === 1 ? "" : "s"}`}
          >
            <ResponsiveContainer width="100%" height="100%">
              {intervals ? (
                <BarChart data={intervals}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                  <XAxis dataKey="label" fontSize={12} />
                  <YAxis domain={["auto", "auto"]} fontSize={12} width={axisWidth} />
                  <Tooltip
                    contentStyle={{ borderRadius: "var(--kova-radius-menu)" }}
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
                  <YAxis allowDecimals={false} fontSize={12} width={axisWidth} />
                  <Tooltip
                    contentStyle={{ borderRadius: "var(--kova-radius-menu)" }}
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
                      yAxisId={seriesAxis(key)}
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
                      yAxisId={seriesAxis(key)}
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
                      type={
                        type === "step"
                          ? "stepAfter"
                          : spec.catalogId === 24
                            ? "monotone"
                            : "linear"
                      }
                      dataKey={key}
                      yAxisId={seriesAxis(key)}
                      stroke={colors[index % colors.length]}
                      strokeWidth={2}
                      activeDot={{ r: 5 }}
                    />
                  ))}
                </LineChart>
              )}
            </ResponsiveContainer>
          </div>
          <ChartLegend labels={legendLabels} colors={colors} />
        </div>
      )}
      {/* Preserve accessible values without displaying a duplicate table or controls. */}
      <div className={tableOnly ? "mt-3 overflow-x-auto" : "sr-only"}>
        <table className="w-full text-left text-sm">
          <caption className="sr-only">Data used in {spec.title ?? "chart"}</caption>
          <thead>
            <tr>
              {columns.map((column) => (
                <th key={column} scope="col" className="border-b px-2 py-2 font-medium">
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {spec.data.map((row, index) => (
              <tr key={index}>
                {columns.map((column) => (
                  <td key={column} className="border-b px-2 py-2">
                    {row[column]}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}

export function ChatChart({
  spec,
  scope,
  onAsk,
}: {
  spec: ChartSpec;
  scope?: string;
  onAsk?: (prompt: string) => void;
}) {
  return (
    <ChartWorkbench
      spec={spec}
      scope={scope}
      onAsk={onAsk}
      render={(next) => <ChartPlot spec={next} />}
    />
  );
}
