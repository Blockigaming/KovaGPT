import { ProjectChart } from "./ProjectCharts";
import { isProjectChart } from "./project-chart-data";
import { useLayout } from "@/hooks/use-mobile";
import { Figure, mark, scale, WIDTH } from "./SpecialtyChartFigure";
import { LayoutChart, isLayoutType } from "./LayoutCharts";
import { useId, useMemo, type ReactNode } from "react";
import {
  Area,
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { boxStats, kernelDensity, numbersOf } from "@/lib/chart-extra-math.mjs";
import {
  allocation,
  drawdown,
  heikinAshi,
  INTERVAL_TYPES,
  NETWORK_TYPES,
  numberLabel,
  RADIAL_TYPES,
  specialtyChartKeys,
  trailingAverage,
  type SpecialtyType,
} from "./specialty-chart-data";
import type { ChartSpec } from "./chat-chart-utils";

type Props = { spec: ChartSpec & { type: SpecialtyType }; colors: string[] };
const LEFT = 105;
const RIGHT = 618;
const label = (n: number) => numberLabel.format(n);
const palette = (colors: string[], index: number) => colors[index % colors.length];
const text = (value: unknown) => String(value ?? "");
const color = "var(--muted-foreground)";

function IntervalComparison({ spec, colors }: Props) {
  const xKey = spec.xKey ?? "name";
  const bullet = spec.type === "bullet";
  const domain = spec.data.flatMap((row) => [
    Number(row.low),
    Number(row.high),
    ...(bullet ? [0, Number(row.target), Number(row.value)] : []),
  ]);
  const x = scale(domain, LEFT, RIGHT);
  const min = Math.min(...domain);
  const max = Math.max(...domain);
  const height = 48 + spec.data.length * 36;
  return (
    <Figure name={spec.type + " chart"} height={height}>
      {[0, 0.25, 0.5, 0.75, 1].map((fraction) => {
        const value = min + (max - min) * fraction;
        return (
          <g key={fraction} stroke="var(--border)">
            <line x1={x(value)} x2={x(value)} y1={12} y2={height - 26} />
            <text
              x={x(value)}
              y={height - 6}
              textAnchor="middle"
              fill={color}
              stroke="none"
              fontSize="13"
            >
              {label(value)}
            </text>
          </g>
        );
      })}
      {spec.data.map((row, index) => {
        const name = text(row[xKey] ?? index + 1);
        const low = Number(row.low),
          high = Number(row.high),
          value = Number(row.value);
        const y = 24 + index * 36;
        const detail = bullet
          ? `${name}: ${label(value)}, target ${label(Number(row.target))}`
          : `${name}: ${label(low)} to ${label(high)}${spec.type === "forest" ? `, estimate ${label(value)}` : ""}`;
        return mark(
          detail,
          <>
            <text x={LEFT - 12} y={y + 5} textAnchor="end" fill={color} fontSize="13">
              {name.length > 13 ? name.slice(0, 12) + "…" : name}
            </text>
            {bullet ? (
              <>
                <rect
                  x={x(0)}
                  y={y - 12}
                  width={x(high) - x(0)}
                  height={24}
                  fill={colors[0]}
                  opacity={0.2}
                />
                <rect
                  x={x(0)}
                  y={y - 12}
                  width={x(low) - x(0)}
                  height={24}
                  fill={colors[0]}
                  opacity={0.19}
                />
                <rect x={x(0)} y={y - 4} width={x(value) - x(0)} height={8} fill={colors[0]} />
                <line
                  x1={x(Number(row.target))}
                  x2={x(Number(row.target))}
                  y1={y - 14}
                  y2={y + 14}
                  stroke="currentColor"
                  strokeWidth={3}
                />
              </>
            ) : (
              <>
                <line x1={x(low)} x2={x(high)} y1={y} y2={y} stroke={colors[0]} strokeWidth={3} />
                {spec.type === "forest" ? (
                  <rect x={x(value) - 4} y={y - 4} width={8} height={8} fill={colors[0]} />
                ) : (
                  <>
                    <circle cx={x(low)} cy={y} r={5} fill={colors[0]} />
                    <circle cx={x(high)} cy={y} r={5} fill={colors[1] ?? colors[0]} />
                  </>
                )}
              </>
            )}
          </>,
          index,
        );
      })}
    </Figure>
  );
}

function RadialComposition({ spec, colors }: Props) {
  const { interaction } = useLayout();
  const key = specialtyChartKeys(spec)[0];
  const nameKey = spec.xKey ?? "name";
  const values = spec.data.map((row) => Number(row[key]));
  const sectors = spec.data.map((row, index) => ({
    name: text(row[nameKey] ?? index + 1),
    value: values[index],
    color: palette(colors, index),
  }));
  if (spec.type === "gauge") {
    const { value, max } = spec.data[0];
    const fraction = Number(value) / Number(max);
    return (
      <Figure name="Gauge" height={280}>
        <path
          d="M115 224 A205 205 0 0 1 525 224"
          pathLength={100}
          fill="none"
          stroke="var(--border)"
          strokeWidth={26}
        />
        {mark(
          `${value} of ${max}`,
          <>
            <path
              d="M115 224 A205 205 0 0 1 525 224"
              pathLength={100}
              strokeDasharray={`${fraction * 100} 100`}
              fill="none"
              stroke={colors[0]}
              strokeWidth={26}
            />
            <text x={320} y={219} textAnchor="middle" fill="currentColor" fontSize={42}>
              {label(Number(value))}
            </text>
            <text x={320} y={249} textAnchor="middle" fill={color} fontSize={18}>
              of {label(Number(max))}
            </text>
          </>,
          "gauge",
        )}
      </Figure>
    );
  }
  if (spec.type === "waffle" || spec.type === "pictogram") {
    let offset = 0;
    const pictogram = spec.type === "pictogram";
    const whole =
      values.every(Number.isSafeInteger) && values.reduce((sum, value) => sum + value, 0) <= 100;
    const counts = pictogram && whole ? values : allocation(values);
    return (
      <>
        <Figure name={pictogram ? "Pictogram" : "Waffle chart"} height={328}>
          {sectors.map((sector, index) => {
            const first = offset;
            offset += counts[index];
            return mark(
              `${sector.name}: ${label(sector.value)}`,
              Array.from({ length: counts[index] }, (_, at) => {
                const x = 162 + ((first + at) % 10) * 32;
                const y = 6 + Math.floor((first + at) / 10) * 32;
                return pictogram ? (
                  <g key={at} fill={sector.color}>
                    <circle cx={x + 13} cy={y + 5} r={4} />
                    <path d={`M${x + 8} ${y + 11}h10v7h-3v10h-4V${y + 18}h-3z`} />
                  </g>
                ) : (
                  <rect key={at} x={x} y={y} width={27} height={27} rx={3} fill={sector.color} />
                );
              }),
              index,
            );
          })}
        </Figure>
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm" aria-label="Composition data">
          {sectors.map(({ name, value, color }, index) => (
            <li key={index} className="flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="size-2 rounded-full"
                style={{ backgroundColor: color }}
              />
              {name} ({label(value)})
            </li>
          ))}
        </ul>
        {pictogram && !whole && (
          <p className="text-sm text-muted-foreground">
            Each icon represents roughly 1% of the total.
          </p>
        )}
      </>
    );
  }
  const groups = new Map<string, typeof sectors>();
  if (spec.type === "nested-donut") {
    spec.data.forEach((row, index) => {
      const group = text(row.group);
      groups.set(group, [...(groups.get(group) ?? []), sectors[index]]);
    });
  }
  const inner = [...groups.entries()].map(([name, group], index) => ({
    name,
    value: group.reduce((sum, sector) => sum + sector.value, 0),
    color: palette(colors, index),
  }));
  const outer = groups.size ? [...groups.values()].flat() : sectors;
  return (
    <div className="h-64 min-w-0 w-full">
      <ResponsiveContainer>
        <PieChart>
          <Tooltip trigger={interaction === "touch" ? "click" : "hover"} />
          {inner.length > 0 && (
            <Pie
              data={inner}
              dataKey="value"
              nameKey="name"
              innerRadius="28%"
              outerRadius="51%"
              startAngle={90}
              endAngle={-270}
              isAnimationActive={false}
            >
              {inner.map((item, index) => (
                <Cell key={index} fill={item.color} />
              ))}
            </Pie>
          )}
          <Pie
            data={outer}
            dataKey="value"
            nameKey="name"
            innerRadius={inner.length ? "53%" : 0}
            outerRadius="88%"
            startAngle={spec.type === "semicircular-pie" ? 180 : 90}
            endAngle={spec.type === "semicircular-pie" ? 0 : -270}
            cy={spec.type === "semicircular-pie" ? "75%" : "50%"}
            isAnimationActive={false}
          >
            {outer.map((item, index) => (
              <Cell key={index} fill={item.color} />
            ))}
          </Pie>
        </PieChart>
      </ResponsiveContainer>
    </div>
  );
}

function Distribution({ spec, colors }: Props) {
  const keys = specialtyChartKeys(spec);
  const groups = keys.map((key) => numbersOf(spec.data, key).sort((a, b) => a - b));
  const all = groups.flat();
  const x = scale(all, LEFT, RIGHT);
  if (spec.type === "stem-and-leaf") {
    const stems = new Map<string, number[]>();
    for (const value of groups[0]) {
      const index = Math.trunc(value / 10);
      const stem = index === 0 && value < 0 ? "-0" : String(index);
      stems.set(stem, [...(stems.get(stem) ?? []), Math.abs(Math.trunc(value) % 10)]);
    }
    return (
      <table className="w-full text-sm">
        <caption className="text-start text-muted-foreground">Stem and leaf, leaf unit 1</caption>
        <thead>
          <tr>
            <th scope="col" className="text-start">
              Stem
            </th>
            <th scope="col" className="text-start">
              Leaves
            </th>
          </tr>
        </thead>
        <tbody>
          {[...stems].map(([stem, digits]) => (
            <tr key={stem}>
              <th scope="row" className="text-start">
                {stem}
              </th>
              <td className="break-words font-mono">{digits.join(" ")}</td>
            </tr>
          ))}
        </tbody>
      </table>
    );
  }
  let offset = 12;
  const raincloud = spec.type === "raincloud";
  const groupsWithLayout = groups.map((values) => {
    const placed: { x: number; row: number; value: number }[] = [];
    const radius = values.length > 100 ? 2 : 3;
    for (const value of values) {
      const at = x(value);
      const occupied = new Set(placed.filter((p) => at - p.x < radius * 2 + 1).map((p) => p.row));
      let row = 0;
      while (occupied.has(row)) row += 1;
      placed.push({ x: at, row, value });
    }
    const layout = { start: offset, placed, radius };
    const stack = Math.max(0, ...placed.map((point) => point.row));
    offset += (raincloud ? 82 : 22) + (stack + 1) * (radius * 2 + 1);
    return layout;
  });
  return (
    <Figure name={raincloud ? "Raincloud plot" : "Beeswarm plot"} height={offset + 30}>
      {groupsWithLayout.map(({ start, placed, radius }, index) => {
        const values = groups[index];
        const fill = palette(colors, index);
        const base = start + (raincloud ? 65 : 16);
        const density = raincloud
          ? kernelDensity(values, 48, [Math.min(...all), Math.max(...all)])
          : [];
        const max = Math.max(...density.map(({ density }) => density));
        const box = raincloud ? boxStats(values) : null;
        return (
          <g key={index}>
            <text x={8} y={start + 14} fill={color} fontSize={14}>
              {keys[index].slice(0, 13)}
            </text>
            {density.length > 0 && (
              <path
                fill={fill}
                opacity={0.3}
                stroke={fill}
                d={`M${x(density[0].x)} ${start + 42}${density.map((d) => `L${x(d.x)} ${start + 42 - (d.density / max) * 38}`).join("")}L${x(density.at(-1)!.x)} ${start + 42}Z`}
              />
            )}
            {box &&
              mark(
                `Median ${label(box.median)}, Q1 ${label(box.q1)}, Q3 ${label(box.q3)}`,
                <>
                  <line
                    x1={x(box.min)}
                    x2={x(box.max)}
                    y1={base - 10}
                    y2={base - 10}
                    stroke={fill}
                    strokeWidth={2}
                  />
                  <rect
                    x={x(box.q1)}
                    y={base - 15}
                    width={Math.max(1, x(box.q3) - x(box.q1))}
                    height={10}
                    fill={fill}
                    opacity={0.5}
                  />
                  <line
                    x1={x(box.median)}
                    x2={x(box.median)}
                    y1={base - 17}
                    y2={base - 3}
                    stroke={fill}
                    strokeWidth={2}
                  />
                </>,
                "summary",
              )}
            {placed.map((point, pos) =>
              mark(
                `${keys[index]}: ${label(point.value)}`,
                <circle
                  cx={point.x}
                  cy={base + point.row * (radius * 2 + 1)}
                  r={radius}
                  fill={fill}
                  opacity={0.8}
                />,
                pos,
              ),
            )}
          </g>
        );
      })}
      {[Math.min(...all), Math.max(...all)].map((value, index) => (
        <text
          key={index}
          x={x(value)}
          y={offset + 8}
          textAnchor="middle"
          fontSize={14}
          fill={color}
        >
          {label(value)}
        </text>
      ))}
    </Figure>
  );
}

function Market({ spec, colors }: Props) {
  const candles = spec.type === "heikin-ashi";
  const data = candles ? heikinAshi(spec.data) : spec.data;
  const y = scale(
    data.flatMap((row) =>
      candles ? [Number(row.low), Number(row.high)] : [Number(row.open), Number(row.close)],
    ),
    230,
    12,
  );
  const width = 572 / data.length;
  return (
    <Figure name={candles ? "Heikin–Ashi candlestick chart" : "Renko bricks"} height={260}>
      {data.map((row, index) => {
        const x = 34 + width * index;
        const open = Number(row.open),
          close = Number(row.close);
        const fill = colors[close < open ? Math.min(1, colors.length - 1) : 0];
        const detail = `${row[spec.xKey ?? "name"] ?? index + 1}: open ${label(open)}, close ${label(close)}${candles ? `, low ${label(Number(row.low))}, high ${label(Number(row.high))}` : ""}`;
        return mark(
          detail,
          <>
            {candles && (
              <line
                x1={x + width / 2}
                x2={x + width / 2}
                y1={y(Number(row.high))}
                y2={y(Number(row.low))}
                stroke={fill}
              />
            )}
            <rect
              x={x + (candles ? width * 0.18 : 0)}
              y={Math.min(y(open), y(close))}
              width={candles ? width * 0.64 : width}
              height={Math.max(1, Math.abs(y(open) - y(close)))}
              fill={fill}
            />
          </>,
          index,
        );
      })}
      <line x1={34} x2={606} y1={232} y2={232} stroke="var(--border)" />
    </Figure>
  );
}

function Multivariate({ spec, colors }: Props) {
  const keys = specialtyChartKeys(spec);
  const names = spec.xKey ?? "name";
  const vertices = [
    [320, 27],
    [145, 308],
    [495, 308],
  ];
  const ternary = spec.type === "ternary";
  const xAxis = (index: number) => 54 + (index * (WIDTH - 108)) / (keys.length - 1);
  const scales = keys.map((key) =>
    scale(
      spec.data.map((row) => Number(row[key])),
      298,
      38,
    ),
  );
  return (
    <Figure name={ternary ? "Ternary plot" : "Parallel coordinates"} height={345}>
      {ternary ? (
        <polygon
          points={vertices.map((point) => point.join(",")).join(" ")}
          fill="none"
          stroke="var(--border)"
          strokeWidth={2}
        />
      ) : (
        keys.map((key, index) => (
          <line
            key={key}
            x1={xAxis(index)}
            x2={xAxis(index)}
            y1={33}
            y2={306}
            stroke="var(--border)"
          />
        ))
      )}
      {keys.map((key, index) => (
        <text
          key={index}
          x={ternary ? vertices[index][0] : xAxis(index)}
          y={ternary && index === 0 ? 17 : 327}
          textAnchor="middle"
          fill={color}
          fontSize={14}
        >
          {key.slice(0, Math.max(4, Math.floor(65 / keys.length)))}
        </text>
      ))}
      {spec.data.map((row, index) => {
        const values = keys.map((key) => Number(row[key]));
        const total = values.reduce((sum, value) => sum + value, 0);
        const detail = `${row[names] ?? index + 1}: ${keys.map((key, n) => `${key} ${label(values[n])}`).join(", ")}`;
        const fill = palette(colors, index);
        return mark(
          detail,
          ternary ? (
            <circle
              r={5}
              cx={values.reduce((sum, value, n) => sum + (vertices[n][0] * value) / total, 0)}
              cy={values.reduce((sum, value, n) => sum + (vertices[n][1] * value) / total, 0)}
              fill={fill}
            />
          ) : (
            <polyline
              points={values.map((value, n) => `${xAxis(n)},${scales[n](value)}`).join(" ")}
              fill="none"
              stroke={fill}
              strokeWidth={1.5}
              opacity={0.6}
            />
          ),
          index,
        );
      })}
    </Figure>
  );
}

function Network({ spec, colors }: Props) {
  const arrow = useId();
  const names = [
    ...new Set(spec.data.flatMap(({ source, target }) => [text(source), text(target)])),
  ];
  const arc = spec.type === "arc-diagram";
  const nodes = names.map((name, index) => {
    const turn = (index / names.length) * Math.PI * 2 - Math.PI / 2;
    return {
      name,
      x: arc ? 35 + (index * 570) / (names.length - 1) : 320 + Math.cos(turn) * 210,
      y: arc ? 285 : 180 + Math.sin(turn) * 135,
    };
  });
  const map = new Map(nodes.map((node) => [node.name, node]));
  if (spec.type === "force-directed") {
    // Bounded deterministic relaxation: attract linked nodes and repel all pairs.
    for (let step = 0; step < 35; step++) {
      for (let a = 0; a < nodes.length; a++)
        for (let b = a + 1; b < nodes.length; b++) {
          const dx = nodes[a].x - nodes[b].x,
            dy = nodes[a].y - nodes[b].y;
          const factor = 180 / Math.max(dx * dx + dy * dy, 64);
          nodes[a].x += dx * factor;
          nodes[a].y += dy * factor;
          nodes[b].x -= dx * factor;
          nodes[b].y -= dy * factor;
        }
      for (const edge of spec.data) {
        const a = map.get(text(edge.source))!,
          b = map.get(text(edge.target))!;
        const dx = (a.x - b.x) * 0.014,
          dy = (a.y - b.y) * 0.014;
        a.x -= dx;
        a.y -= dy;
        b.x += dx;
        b.y += dy;
      }
      for (const node of nodes) {
        node.x = Math.max(32, Math.min(608, node.x + (320 - node.x) * 0.025));
        node.y = Math.max(33, Math.min(314, node.y + (176 - node.y) * 0.025));
      }
    }
  }
  return (
    <Figure name={spec.type.replaceAll("-", " ")} height={350}>
      <defs>
        <marker
          id={arrow}
          markerWidth={8}
          markerHeight={8}
          refX={13}
          refY={4}
          orient="auto"
          markerUnits="userSpaceOnUse"
        >
          <path d="M0 0L8 4L0 8Z" fill={color} />
        </marker>
      </defs>
      {spec.data.map(({ source, target, value }, index) => {
        const a = map.get(text(source))!,
          b = map.get(text(target))!;
        return mark(
          `${source} → ${target}${value === undefined ? "" : `: ${value}`}`,
          <path
            d={
              arc
                ? `M${a.x} ${a.y}Q${(a.x + b.x) / 2} ${280 - Math.abs(a.x - b.x) * 0.47} ${b.x} ${b.y}`
                : `M${a.x} ${a.y}L${b.x} ${b.y}`
            }
            fill="none"
            stroke={color}
            strokeWidth={1.5}
            opacity={0.65}
            markerEnd={spec.type === "directed-graph" ? `url(#${arrow})` : undefined}
          />,
          index,
        );
      })}
      {nodes.map(({ name, x, y }, index) =>
        mark(
          name,
          <>
            <circle cx={x} cy={y} r={7} fill={palette(colors, index)} />
            {nodes.length <= 16 && (
              <text x={x} y={y + 23} textAnchor="middle" fill="currentColor" fontSize={13}>
                {name.slice(0, 16)}
              </text>
            )}
          </>,
          name,
        ),
      )}
    </Figure>
  );
}

function Hexbin({ spec, colors }: Props) {
  const xKey = spec.xKey ?? "name",
    yKey = specialtyChartKeys(spec)[0];
  const xValues = spec.data.map((row) => Number(row[xKey])),
    yValues = spec.data.map((row) => Number(row[yKey]));
  const x = scale(xValues, 83, 590),
    y = scale(yValues, 280, 32);
  const buckets = new Map<string, { x: number; y: number; count: number }>();
  const radius = 17,
    horizontal = Math.sqrt(3) * radius,
    vertical = 1.5 * radius;
  spec.data.forEach((_, index) => {
    const row = Math.round(y(yValues[index]) / vertical);
    const shift = row % 2 ? horizontal / 2 : 0;
    const column = Math.round((x(xValues[index]) - shift) / horizontal);
    const id = `${row}:${column}`;
    const bucket = buckets.get(id) ?? {
      x: horizontal * column + shift,
      y: row * vertical,
      count: 0,
    };
    bucket.count += 1;
    buckets.set(id, bucket);
  });
  const max = Math.max(...[...buckets.values()].map((bucket) => bucket.count));
  return (
    <Figure name="Hexbin plot" height={325}>
      <path d="M48 14V305H615" fill="none" stroke="var(--border)" />
      {[...buckets.values()].map((bucket, index) =>
        mark(
          `${bucket.count} observations`,
          <polygon
            points={Array.from(
              { length: 6 },
              (_, corner) =>
                `${bucket.x + radius * Math.sin((corner * Math.PI) / 3)},${bucket.y + radius * Math.cos((corner * Math.PI) / 3)}`,
            ).join(" ")}
            fill={colors[0]}
            opacity={0.2 + (bucket.count / max) * 0.8}
          />,
          index,
        ),
      )}
      <text x={320} y={321} fill={color} fontSize={13} textAnchor="middle">
        {xKey}
      </text>
      <text
        x={24}
        y={160}
        fill={color}
        fontSize={13}
        transform="rotate(-90 24 160)"
        textAnchor="middle"
      >
        {yKey}
      </text>
    </Figure>
  );
}

const paired = [
  "quadrant",
  "frequency-polygon",
  "q-q",
  "p-p",
  "residual",
  "regression",
  "log",
  "semilog",
];
const scatter = ["quadrant", "q-q", "p-p", "residual", "regression"];

function CartesianSpecialty({ spec, colors }: Props) {
  const { interaction } = useLayout();
  const { type, xKey: sourceX = "name" } = spec;
  const keys = specialtyChartKeys(spec);
  const isPaired = paired.includes(type);
  let data: Record<string, number | string | number[] | null>[] = spec.data.map((row, index) => ({
    ...row,
    index: index + 1,
    caption: row[sourceX] ?? index + 1,
  }));
  const y = keys[0];
  let series = keys;
  let numericX = isPaired;
  let xAxis = isPaired ? sourceX : "caption";
  let lineType: "linear" | "monotone" | "stepAfter" = "linear";
  let overlay: ReactNode;
  if (type === "pareto") {
    data.sort((a, b) => Number(b[y]) - Number(a[y]));
    const total = data.reduce((n, row) => n + Number(row[y]), 0);
    let cumulative = 0;
    data = data.map((row) => ({
      ...row,
      cumulative: ((cumulative += Number(row[y])) / total) * 100,
    }));
    series = [];
  } else if (type === "moving-average") {
    const averages = trailingAverage(
      data.map((row) => Number(row[y])),
      spec.window ?? Math.min(3, data.length),
    );
    data = data.map((row, index) => ({ ...row, average: averages[index] }));
    series = [y, "average"];
  } else if (type === "drawdown") {
    const changes = drawdown(data.map((row) => Number(row[y])));
    data = data.map((row, index) => ({ ...row, drawdown: changes[index] }));
    series = ["drawdown"];
  } else if (type === "cumulative-distribution" || type === "lorenz") {
    const values = data.map((row) => Number(row[y])).sort((a, b) => a - b);
    numericX = true;
    xAxis = "x";
    series = ["share"];
    if (type === "cumulative-distribution") {
      lineType = "stepAfter";
      data = [
        { x: values[0], share: 0 },
        ...values.map((value, index) => ({ x: value, share: (index + 1) / values.length })),
      ];
    } else {
      const total = values.reduce((sum, value) => sum + value, 0);
      let cumulative = 0;
      data = [
        { x: 0, share: 0 },
        ...values.map((value, index) => ({
          x: (index + 1) / values.length,
          share: (cumulative += value) / total,
        })),
      ];
      overlay = (
        <ReferenceLine
          segment={[
            { x: 0, y: 0 },
            { x: 1, y: 1 },
          ]}
          stroke={color}
          strokeDasharray="4 4"
        />
      );
    }
  } else if (type === "fan") {
    data = data.map((row) => ({
      ...row,
      outer: [Number(row.outerLow), Number(row.outerHigh)],
      inner: [Number(row.innerLow), Number(row.innerHigh)],
    }));
    overlay = (
      <>
        <Area
          dataKey="outer"
          fill={colors[0]}
          fillOpacity={0.13}
          stroke="none"
          name="Outer interval"
          isAnimationActive={false}
        />
        <Area
          dataKey="inner"
          fill={colors[0]}
          fillOpacity={0.27}
          stroke="none"
          name="Inner interval"
          isAnimationActive={false}
        />
      </>
    );
    series = ["value"];
  } else if (type === "control") {
    series = ["value", "mean", "upper", "lower"];
  } else if (type === "kagi" || type === "survival") {
    lineType = "stepAfter";
  } else if (type === "spline") {
    lineType = "monotone";
  }
  if (isPaired) data.sort((a, b) => Number(a[xAxis]) - Number(b[xAxis]));
  const dx = data.map((row) => Number(row[xAxis]));
  const dy = data.map((row) => Number(row[y]));
  if (["q-q", "p-p"].includes(type)) {
    const low = Math.min(...dx, ...dy),
      high = Math.max(...dx, ...dy);
    overlay = (
      <ReferenceLine
        segment={[
          { x: low, y: low },
          { x: high, y: high },
        ]}
        stroke={color}
        strokeDasharray="4 4"
      />
    );
  }
  if (type === "quadrant" || type === "residual") {
    const midpoint = (values: number[]) => (Math.min(...values) + Math.max(...values)) / 2;
    overlay = (
      <>
        <ReferenceLine
          y={type === "residual" ? 0 : midpoint(dy)}
          stroke={color}
          strokeDasharray="4 4"
        />
        {type === "quadrant" && (
          <ReferenceLine x={midpoint(dx)} stroke={color} strokeDasharray="4 4" />
        )}
      </>
    );
  }
  if (type === "regression") {
    const mean = (values: number[]) =>
      values.reduce((sum, value) => sum + value, 0) / values.length;
    const avgX = mean(dx),
      avgY = mean(dy);
    const denominator = dx.reduce((sum, value) => sum + (value - avgX) ** 2, 0);
    const beta = denominator
      ? dx.reduce((sum, value, n) => sum + (value - avgX) * (dy[n] - avgY), 0) / denominator
      : 0;
    overlay = (
      <ReferenceLine
        segment={[Math.min(...dx), Math.max(...dx)].map((x) => ({
          x,
          y: avgY + beta * (x - avgX),
        }))}
        stroke={colors[1] ?? colors[0]}
        strokeWidth={2}
      />
    );
  }
  const dot = scatter.includes(type);
  return (
    <div
      className="h-64 min-w-0 w-full sm:h-80"
      role="img"
      aria-label={type.replaceAll("-", " ") + " chart"}
    >
      <ResponsiveContainer>
        <ComposedChart data={data}>
          <CartesianGrid stroke="var(--border)" strokeDasharray="3 4" />
          <XAxis
            dataKey={xAxis}
            type={numericX ? "number" : "category"}
            scale={type === "log" ? "log" : "auto"}
            domain={numericX ? ["dataMin", "dataMax"] : undefined}
            tick={{ fill: color, fontSize: 11 }}
            minTickGap={10}
          />
          <YAxis
            dataKey={dot ? y : undefined}
            scale={type === "log" || type === "semilog" ? "log" : "auto"}
            domain={
              type === "log" || type === "semilog" ? ["dataMin", "dataMax"] : ["auto", "auto"]
            }
            tick={{ fill: color, fontSize: 11 }}
            tickFormatter={label}
            width={54}
          />
          {type === "pareto" && (
            <YAxis
              yAxisId="percent"
              orientation="right"
              domain={[0, 100]}
              tickFormatter={(value) => `${value}%`}
              width={45}
            />
          )}
          <Tooltip
            trigger={interaction === "touch" ? "click" : "hover"}
            formatter={(value) =>
              Array.isArray(value)
                ? value.join(" – ")
                : typeof value === "number"
                  ? label(value)
                  : value
            }
          />
          {overlay}
          {type === "pareto" && (
            <>
              <Bar dataKey={y} fill={colors[0]} isAnimationActive={false} />
              <Line
                dataKey="cumulative"
                yAxisId="percent"
                name="Cumulative %"
                stroke={colors[1] ?? colors[0]}
                isAnimationActive={false}
              />
            </>
          )}
          {dot ? (
            <Scatter data={data} name={y} fill={colors[0]} isAnimationActive={false} />
          ) : (
            series.map((key, index) => (
              <Line
                key={key}
                type={lineType}
                dataKey={key}
                stroke={palette(colors, index)}
                strokeWidth={2}
                dot={type === "control" && key === "value"}
                isAnimationActive={false}
              />
            ))
          )}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

export function SpecialtyChart(props: Props) {
  const { type } = props.spec;
  const content = useMemo(() => {
    if (isProjectChart(type)) return <ProjectChart {...props} />;
    if (isLayoutType(type)) return <LayoutChart {...props} />;
    if (INTERVAL_TYPES.includes(type)) return <IntervalComparison {...props} />;
    if (RADIAL_TYPES.includes(type)) return <RadialComposition {...props} />;
    if (NETWORK_TYPES.includes(type)) return <Network {...props} />;
    if (["stem-and-leaf", "swarm", "raincloud"].includes(type)) return <Distribution {...props} />;
    if (type === "renko" || type === "heikin-ashi") return <Market {...props} />;
    if (type === "ternary" || type === "parallel-coordinates") return <Multivariate {...props} />;
    if (type === "hexbin") return <Hexbin {...props} />;
    return <CartesianSpecialty {...props} />;
  }, [props, type]);
  return <div className="kova-chart-extra min-w-0">{content}</div>;
}
