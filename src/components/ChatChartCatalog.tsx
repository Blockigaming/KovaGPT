import { useId, useState, type ReactNode } from "react";
import {
  arcPath,
  empiricalCdf,
  heikinAshi,
  hexBins,
  ternaryPoint,
} from "@/lib/chart-catalog-math.mjs";
import { boxStats, kernelDensity, numbersOf } from "@/lib/chart-extra-math.mjs";
import { histogramRows, type ChartSpec, type CatalogChartType } from "./chat-chart-utils";
import { MovementMap, SatelliteMap, VolumeChart } from "./ChatChartSpatial";

type Props = {
  spec: ChartSpec;
  type: CatalogChartType;
  colors: string[];
  xKey: string;
  keys: string[];
};
const fmt = (n: number) => Number(n.toPrecision(4)).toLocaleString();
const textColor = "var(--muted-foreground)";
const borderColor = "var(--border)";
const scale = (values: number[], start: number, end: number) => {
  const min = Math.min(...values),
    max = Math.max(...values);
  const magnitude = Math.max(Math.abs(min), Math.abs(max), 1);
  const span = max / magnitude - min / magnitude;
  return (v: number) =>
    span ? start + ((v / magnitude - min / magnitude) / span) * (end - start) : (start + end) / 2;
};
function Plot({
  label,
  children,
  height = 340,
}: {
  label: string;
  children: ReactNode;
  height?: number;
}) {
  return (
    <svg
      viewBox={`0 0 600 ${height}`}
      className="kova-native-plot block h-auto max-h-[32rem] w-full"
      role="img"
      aria-label={label}
    >
      {children}
    </svg>
  );
}
function Axis({ min, max, y = 300 }: { min: number; max: number; y?: number }) {
  return (
    <g fill={textColor} fontSize={11}>
      <path d={`M45 22V${y}H565`} fill="none" stroke={borderColor} />
      <text x={45} y={y + 20}>
        {fmt(min)}
      </text>
      <text x={565} y={y + 20} textAnchor="end">
        {fmt(max)}
      </text>
    </g>
  );
}

function Scene({ spec, colors }: Props) {
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const width = 1000 / zoom,
    height = 600 / zoom;
  const move = (x: number, y: number) =>
    setOffset((current) => ({
      x: Math.max(-1000, Math.min(1000, current.x + x)),
      y: Math.max(-600, Math.min(600, current.y + y)),
    }));
  return (
    <div className="space-y-2">
      <svg
        viewBox={`${(1000 - width) / 2 + offset.x} ${(600 - height) / 2 + offset.y} ${width} ${height}`}
        className="block h-auto max-h-[36rem] w-full"
        role="img"
        aria-label={spec.description ?? spec.title ?? "Diagram"}
      >
        <desc>{spec.description}</desc>
        {spec.data.map((row, index) => {
          const fill = String(
            row.fill ??
              (row.mark === "text"
                ? "currentColor"
                : ["line", "polyline"].includes(String(row.mark))
                  ? "none"
                  : colors[index % colors.length]),
          );
          const stroke = String(
            row.stroke ?? (row.mark === "text" ? "none" : colors[index % colors.length]),
          );
          const attrs = {
            fill,
            stroke,
            strokeWidth: Number(row.strokeWidth ?? 2),
            opacity: Number(row.opacity ?? 1),
          };
          let shape: ReactNode = null;
          switch (row.mark) {
            case "line":
              shape = <line x1={row.x} y1={row.y} x2={row.x2} y2={row.y2} {...attrs} />;
              break;
            case "rect":
              shape = (
                <rect
                  x={row.x}
                  y={row.y}
                  width={row.width}
                  height={row.height}
                  rx={row.rx ?? 0}
                  {...attrs}
                />
              );
              break;
            case "circle":
              shape = <circle cx={row.x} cy={row.y} r={row.r} {...attrs} />;
              break;
            case "ellipse":
              shape = <ellipse cx={row.x} cy={row.y} rx={row.rx} ry={row.ry} {...attrs} />;
              break;
            case "polygon":
              shape = <polygon points={String(row.points)} {...attrs} />;
              break;
            case "polyline":
              shape = <polyline points={String(row.points)} {...attrs} />;
              break;
            case "text":
              shape = (
                <text
                  x={row.x}
                  y={row.y}
                  fontSize={row.fontSize ?? 18}
                  textAnchor={(row.anchor ?? "start") as "start" | "middle" | "end"}
                  {...attrs}
                >
                  {row.text}
                </text>
              );
              break;
            case "arc":
              shape = (
                <path
                  d={arcPath(
                    Number(row.x),
                    Number(row.y),
                    Number(row.r),
                    Number(row.inner ?? 0),
                    Number(row.start),
                    Number(row.end),
                  )}
                  {...attrs}
                />
              );
              break;
          }
          return (
            <g key={index}>
              {row.label && <title>{row.label}</title>}
              {shape}
            </g>
          );
        })}
      </svg>
      <div
        className="flex flex-wrap items-center gap-2 text-xs"
        role="group"
        aria-label="Diagram view controls"
      >
        <button
          type="button"
          className="rounded-md bg-muted px-2 py-1"
          disabled={zoom >= 4}
          onClick={() => setZoom((v) => Math.min(4, v * 1.25))}
          aria-label="Zoom in"
        >
          +
        </button>
        <button
          type="button"
          className="rounded-md bg-muted px-2 py-1"
          disabled={zoom <= 1}
          onClick={() => setZoom((v) => Math.max(1, v / 1.25))}
          aria-label="Zoom out"
        >
          −
        </button>
        <span className="tabular-nums">{Math.round(zoom * 100)}%</span>
        {[
          ["Left", -80, 0],
          ["Right", 80, 0],
          ["Up", 0, -60],
          ["Down", 0, 60],
        ].map(([label, x, y]) => (
          <button
            key={label}
            type="button"
            className="rounded-md bg-muted px-2 py-1"
            onClick={() => move(Number(x), Number(y))}
            aria-label={`Pan ${String(label).toLowerCase()}`}
          >
            {label}
          </button>
        ))}
        <button
          type="button"
          className="rounded-md bg-muted px-2 py-1"
          onClick={() => {
            setZoom(1);
            setOffset({ x: 0, y: 0 });
          }}
        >
          Reset view
        </button>
      </div>
      <p className="text-xs text-muted-foreground">{spec.description}</p>
    </div>
  );
}

function Units({ spec, keys, xKey, colors }: Props) {
  const first = keys[0];
  if (spec.catalogId === 309) {
    let groupOffset = 0;
    const groups = spec.data.reduce((sum, row) => sum + Math.ceil(Number(row[first]) / 5), 0);
    return (
      <Plot
        label={spec.title ?? "Tally chart"}
        height={Math.max(100, Math.ceil(groups / 10) * 55 + 30)}
      >
        {spec.data.flatMap((row, category) => {
          const start = groupOffset;
          groupOffset += Math.ceil(Number(row[first]) / 5);
          return Array.from({ length: Number(row[first]) }, (_, index) => {
            const group = start + Math.floor(index / 5),
              position = index % 5;
            const x = 25 + (group % 10) * 55,
              y = 20 + Math.floor(group / 10) * 55;
            return (
              <path
                key={`${category}-${index}`}
                d={
                  position === 4
                    ? `M${x - 3} ${y + 28}L${x + 28} ${y + 2}`
                    : `M${x + position * 8} ${y}V${y + 32}`
                }
                stroke={colors[category % colors.length]}
                strokeWidth={2.5}
              >
                <title>{`${row[xKey]}: tally ${index + 1}`}</title>
              </path>
            );
          });
        })}
      </Plot>
    );
  }
  let offset = 0;
  const total = spec.data.reduce((sum, row) => sum + Number(row[first]), 0);
  const columns = Math.min(25, Math.max(10, Math.ceil(Math.sqrt(total * 2))));
  const cell = 540 / columns;
  const height = Math.max(100, 45 + Math.ceil(total / columns) * cell);
  return (
    <Plot label={spec.title ?? "Unit chart"} height={height}>
      {spec.data.flatMap((row, category) =>
        Array.from({ length: Number(row[first]) }, (_, n) => {
          const index = offset++,
            x = 30 + (index % columns) * cell,
            y = 20 + Math.floor(index / columns) * cell;
          const color = colors[category % colors.length];
          return (
            <g key={`${category}-${n}`}>
              <title>{`${row[xKey] ?? category + 1}: unit ${n + 1} of ${row[first]}`}</title>
              {[21, 311].includes(spec.catalogId ?? 0) ? (
                <g fill={color}>
                  <circle cx={x + cell / 2} cy={y + cell * 0.2} r={cell * 0.13} />
                  <rect
                    x={x + cell * 0.32}
                    y={y + cell * 0.38}
                    width={cell * 0.36}
                    height={cell * 0.45}
                    rx={cell * 0.1}
                  />
                </g>
              ) : spec.catalogId === 309 ? (
                <path
                  d={`M${x + cell * 0.25} ${y + cell * 0.15}L${x + cell * 0.7} ${y + cell * 0.85}`}
                  stroke={color}
                  strokeWidth={3}
                />
              ) : (
                <rect x={x + 2} y={y + 2} width={cell - 4} height={cell - 4} rx={2} fill={color} />
              )}
            </g>
          );
        }),
      )}
      {total === 0 && (
        <text x={300} y={50} textAnchor="middle" fill={textColor}>
          0 units
        </text>
      )}
    </Plot>
  );
}

function Gauges({ spec, xKey, colors }: Props) {
  const id = useId().replaceAll(":", "");
  const circular = [78, 117, 296].includes(spec.catalogId ?? 0);
  return (
    <Plot label={spec.title ?? "Gauge"} height={Math.max(120, spec.data.length * 95 + 15)}>
      {spec.data.map((row, index) => {
        const low = Number(row.min ?? 0),
          high = Number(row.max),
          value = Number(row.value);
        const ratio = (value - low) / (high - low),
          y = index * 95 + 15,
          color = colors[index % colors.length];
        const label = String(row[xKey] ?? `Value ${index + 1}`);
        return (
          <g key={index}>
            <title>{`${label}: ${value}, range ${low} to ${high}${row.target === undefined ? "" : `, target ${row.target}`}`}</title>
            <text x={30} y={y + 15} fill="currentColor" fontSize={13}>
              {label}
            </text>
            {spec.catalogId === 117 ? (
              <g>
                <circle
                  cx={300}
                  cy={y + 45}
                  r={32}
                  fill="none"
                  stroke={borderColor}
                  strokeWidth={8}
                />
                <circle
                  cx={300}
                  cy={y + 45}
                  r={32}
                  fill="none"
                  stroke={color}
                  strokeWidth={8}
                  strokeDasharray={`${ratio * 64 * Math.PI} ${64 * Math.PI}`}
                  transform={`rotate(-90 300 ${y + 45})`}
                />
                <text x={300} y={y + 50} textAnchor="middle" fill="currentColor" fontSize={14}>
                  {Math.round(ratio * 100)}%
                </text>
              </g>
            ) : circular ? (
              <g>
                <path d={arcPath(300, y + 78, 56, 44, -90, 90)} fill={borderColor} />
                <path
                  d={arcPath(300, y + 78, 56, 44, -90, -90 + Math.max(0.001, ratio * 180))}
                  fill={color}
                />
                <text x={300} y={y + 73} textAnchor="middle" fill="currentColor" fontSize={15}>
                  {fmt(value)}
                </text>
              </g>
            ) : spec.catalogId === 298 ? (
              <g>
                <defs>
                  <clipPath id={`${id}-${index}`}>
                    <circle cx={300} cy={y + 47} r={34} />
                  </clipPath>
                </defs>
                <circle cx={300} cy={y + 47} r={34} fill={borderColor} />
                <rect
                  x={266}
                  y={y + 81 - ratio * 68}
                  width={68}
                  height={ratio * 68}
                  fill={color}
                  clipPath={`url(#${id}-${index})`}
                />
                <text x={350} y={y + 52} fill="currentColor" fontSize={14}>
                  {fmt(value)} / {fmt(high)}
                </text>
              </g>
            ) : (
              <g>
                <rect
                  x={30}
                  y={y + 30}
                  width={530}
                  height={24}
                  rx={spec.catalogId === 299 ? 3 : 6}
                  fill={borderColor}
                />
                <rect
                  x={30}
                  y={y + 30}
                  width={530 * ratio}
                  height={24}
                  rx={spec.catalogId === 299 ? 3 : 6}
                  fill={color}
                />
                {spec.catalogId === 297 && <circle cx={30} cy={y + 42} r={18} fill={color} />}
                {spec.catalogId === 299 && (
                  <rect x={560} y={y + 35} width={8} height={14} fill={borderColor} />
                )}
                {row.target !== undefined && (
                  <line
                    x1={30 + (530 * (Number(row.target) - low)) / (high - low)}
                    x2={30 + (530 * (Number(row.target) - low)) / (high - low)}
                    y1={y + 24}
                    y2={y + 60}
                    stroke="currentColor"
                    strokeWidth={3}
                  />
                )}
                <text x={30} y={y + 75} fill={textColor} fontSize={12}>
                  {fmt(low)}
                </text>
                <text x={295} y={y + 75} textAnchor="middle" fill="currentColor" fontSize={13}>
                  {fmt(value)} / {fmt(high)}
                </text>
                <text x={560} y={y + 75} textAnchor="end" fill={textColor} fontSize={12}>
                  {fmt(high)}
                </text>
              </g>
            )}
          </g>
        );
      })}
    </Plot>
  );
}

function Radial({ spec, type, colors, keys, xKey }: Props) {
  const first = keys[0],
    max = Math.max(...spec.data.map((row) => Number(row[first])), 1);
  if (type === "progress-rings")
    return (
      <Plot label={spec.title ?? "Progress rings"}>
        {spec.data.map((row, index) => {
          const r = 140 - index * (120 / spec.data.length),
            width = Math.min(18, 100 / spec.data.length),
            fraction = Number(row.value) / Number(row.max);
          return (
            <g key={index}>
              <title>{`${row[xKey] ?? index + 1}: ${row.value} / ${row.max}`}</title>
              <circle
                cx={300}
                cy={165}
                r={r}
                fill="none"
                stroke={borderColor}
                strokeWidth={width}
              />
              <circle
                cx={300}
                cy={165}
                r={r}
                fill="none"
                stroke={colors[index % colors.length]}
                strokeWidth={width}
                strokeDasharray={`${fraction * 2 * Math.PI * r} ${2 * Math.PI * r}`}
                transform="rotate(-90 300 165)"
              />
            </g>
          );
        })}
      </Plot>
    );
  if (type === "polar-line") {
    const radiusMax = Math.max(...spec.data.map((r) => Number(r.radius)), 1);
    const groups = [...new Set(spec.data.map((r) => String(r.series ?? "Series")))];
    return (
      <Plot label={spec.title ?? "Polar line"}>
        <g stroke={borderColor} fill="none">
          {[40, 80, 120].map((r) => (
            <circle key={r} cx={300} cy={165} r={r} />
          ))}
          <path d="M160 165H440M300 25V305" />
        </g>
        {groups.map((group, index) => (
          <polyline
            key={group}
            points={spec.data
              .filter((r) => String(r.series ?? "Series") === group)
              .map((r) => {
                const a = (Number(r.angle) * Math.PI) / 180,
                  radius = (130 * Number(r.radius)) / radiusMax;
                return `${300 + radius * Math.sin(a)},${165 - radius * Math.cos(a)}`;
              })
              .join(" ")}
            stroke={colors[index % colors.length]}
            fill="none"
            strokeWidth={2}
          >
            <title>{group}</title>
          </polyline>
        ))}
        <text x={450} y={168} fill={textColor} fontSize={12}>
          90°
        </text>
        <text x={300} y={18} textAnchor="middle" fill={textColor} fontSize={12}>
          0° · max {fmt(radiusMax)}
        </text>
      </Plot>
    );
  }
  return (
    <Plot label={spec.title ?? "Radial bars"}>
      {spec.data.map((row, index) => {
        const start = (index / spec.data.length) * 360,
          end = ((index + 0.86) / spec.data.length) * 360;
        return (
          <path
            key={index}
            d={arcPath(300, 165, 25 + (Number(row[first]) / max) * 120, 25, start, end)}
            fill={colors[index % colors.length]}
          >
            <title>{`${row[xKey]}: ${row[first]}`}</title>
          </path>
        );
      })}
      <text x={300} y={330} textAnchor="middle" fontSize={12} fill={textColor}>
        Radial length · maximum {fmt(max)}
      </text>
    </Plot>
  );
}

function Slices({ spec, keys, xKey, colors, type }: Props) {
  const rings = type === "donut-rings" ? keys : keys.slice(0, 1);
  return (
    <Plot label={spec.title ?? "Circular shares"}>
      {rings.flatMap((key, ring) => {
        const sum = spec.data.reduce((total, row) => total + Number(row[key]), 0);
        let cumulative = 0;
        const radius = 140 - ring * (115 / rings.length),
          inner = type === "exploded-pie" ? 0 : radius - Math.max(5, 100 / rings.length);
        return spec.data.map((row, index) => {
          const start = (cumulative / sum) * 360;
          cumulative += Number(row[key]);
          const end = (cumulative / sum) * 360;
          const mid = (((start + end) / 2) * Math.PI) / 180,
            offset = type === "exploded-pie" ? 9 : 0;
          return Number(row[key]) > 0 ? (
            <path
              key={`${key}-${index}`}
              d={arcPath(
                300 + Math.sin(mid) * offset,
                165 - Math.cos(mid) * offset,
                radius,
                inner,
                start,
                end,
              )}
              fill={colors[index % colors.length]}
              stroke="var(--card)"
              strokeWidth={2}
            >
              <title>{`${key} · ${row[xKey]}: ${row[key]} (${((Number(row[key]) / sum) * 100).toFixed(1)}%)`}</title>
            </path>
          ) : null;
        });
      })}
    </Plot>
  );
}

function Network({ spec, colors }: Props) {
  const markerId = useId().replaceAll(":", "");
  const labels = [...new Set(spec.data.flatMap((r) => [String(r.source), String(r.target)]))];
  const sourceLabels = new Set(spec.data.map((r) => String(r.source)));
  const targetLabels = new Set(spec.data.map((r) => String(r.target)));
  const positions = new Map<string, { x: number; y: number }>();
  const explicit = spec.data.every((r) =>
    [r.sourceX, r.sourceY, r.targetX, r.targetY].every((v) => typeof v === "number"),
  );
  if (explicit) {
    const allX = spec.data.flatMap((r) => [Number(r.sourceX), Number(r.targetX)]),
      allY = spec.data.flatMap((r) => [Number(r.sourceY), Number(r.targetY)]);
    const sx = scale(allX, 60, 540),
      sy = scale(allY, 40, 290);
    for (const row of spec.data) {
      positions.set(String(row.source), { x: sx(Number(row.sourceX)), y: sy(Number(row.sourceY)) });
      positions.set(String(row.target), { x: sx(Number(row.targetX)), y: sy(Number(row.targetY)) });
    }
  } else if (spec.catalogId === 105 && [...sourceLabels].every((name) => !targetLabels.has(name))) {
    for (const [side, names] of [
      [0, [...sourceLabels]],
      [1, [...targetLabels]],
    ] as const)
      names.forEach((name, index) =>
        positions.set(name, { x: side ? 460 : 140, y: 40 + ((index + 0.5) / names.length) * 250 }),
      );
  } else {
    const roots = labels.filter((label) => !targetLabels.has(label));
    const hierarchical =
      [90, 91, 92, 103, 107, 109, 110, 261, 262, 263, 281, 282, 316, 334, 335, 336].includes(
        spec.catalogId ?? 0,
      ) && roots.length > 0;
    if (hierarchical) {
      const levels = new Map(roots.map((name) => [name, 0]));
      for (let pass = 0; pass < labels.length; pass++) {
        let changed = false;
        for (const row of spec.data) {
          const level = levels.get(String(row.source));
          if (level !== undefined && !levels.has(String(row.target))) {
            levels.set(String(row.target), level + 1);
            changed = true;
          }
        }
        if (!changed) break;
      }
      const max = Math.max(...levels.values(), 1);
      labels.forEach((name) => {
        const level = levels.get(name) ?? max,
          peers = labels.filter((n) => (levels.get(n) ?? max) === level);
        positions.set(name, {
          x: 45 + ((peers.indexOf(name) + 0.5) / peers.length) * 510,
          y: 40 + (level / max) * 240,
        });
      });
    } else
      labels.forEach((name, index) =>
        positions.set(name, {
          x: 300 + Math.cos((index / labels.length) * Math.PI * 2) * 230,
          y: 165 + Math.sin((index / labels.length) * Math.PI * 2) * 125,
        }),
      );
  }
  const directed = ![93, 94, 96, 105, 107, 108].includes(spec.catalogId ?? 0);
  return (
    <Plot label={spec.title ?? "Network"}>
      <defs>
        <marker id={markerId} markerWidth={8} markerHeight={8} refX={16} refY={4} orient="auto">
          <path d="M0 0L8 4L0 8Z" fill={colors[0]} />
        </marker>
      </defs>
      {spec.data.map((row, index) => {
        const from = positions.get(String(row.source))!,
          to = positions.get(String(row.target))!;
        return (
          <g key={index}>
            <line
              x1={from.x}
              y1={from.y}
              x2={to.x}
              y2={to.y}
              stroke={colors[0]}
              strokeOpacity={0.55}
              strokeWidth={1.5}
              markerEnd={directed ? `url(#${markerId})` : undefined}
            >
              <title>{`${row.source} ${directed ? "→" : "—"} ${row.target}${row.label ? `: ${row.label}` : ""}`}</title>
            </line>
            {row.label && (
              <text
                x={(from.x + to.x) / 2}
                y={(from.y + to.y) / 2 - 4}
                textAnchor="middle"
                fontSize={10}
                fill={textColor}
              >
                {String(row.label).slice(0, 28)}
              </text>
            )}
          </g>
        );
      })}
      {labels.map((label, index) => {
        const point = positions.get(label)!;
        return (
          <g key={label}>
            <circle cx={point.x} cy={point.y} r={7} fill={colors[index % colors.length]} />
            <text
              x={point.x}
              y={point.y + 20}
              textAnchor="middle"
              fontSize={11}
              fill="currentColor"
            >
              {label.length > 24 ? `${label.slice(0, 23)}…` : label}
              <title>{label}</title>
            </text>
          </g>
        );
      })}
    </Plot>
  );
}

function Parallel({ spec, keys, colors, xKey }: Props) {
  const axes = keys.map((key) => {
    const values = numbersOf(spec.data, key);
    return { key, min: Math.min(...values), max: Math.max(...values), y: scale(values, 285, 60) };
  });
  return (
    <Plot label={spec.title ?? "Parallel coordinates"}>
      {axes.map((axis, index) => {
        const x = 45 + (index / (axes.length - 1)) * 510;
        return (
          <g key={axis.key} fill={textColor} fontSize={11}>
            <line x1={x} x2={x} y1={60} y2={285} stroke={borderColor} />
            <text x={x} y={22} textAnchor="middle">
              {axis.key}
            </text>
            <text x={x} y={48} textAnchor="middle">
              {fmt(axis.max)}
            </text>
            <text x={x} y={307} textAnchor="middle">
              {fmt(axis.min)}
            </text>
          </g>
        );
      })}
      {spec.data.map((row, index) => (
        <polyline
          key={index}
          points={axes
            .map(
              (axis, i) => `${45 + (i / (axes.length - 1)) * 510},${axis.y(Number(row[axis.key]))}`,
            )
            .join(" ")}
          fill="none"
          stroke={colors[index % colors.length]}
          strokeOpacity={0.65}
          strokeWidth={1.5}
        >
          <title>{`${row[xKey] ?? index + 1}: ${keys.map((k) => `${k} ${row[k]}`).join(", ")}`}</title>
        </polyline>
      ))}
    </Plot>
  );
}

function Ternary({ spec, colors, xKey }: Props) {
  return (
    <Plot label={spec.title ?? "Ternary plot"}>
      <path d="M300 32L60 300H540Z" fill="none" stroke={borderColor} />
      {[0.2, 0.4, 0.6, 0.8].flatMap((f) =>
        [
          [ternaryPoint(f, 1 - f, 0), ternaryPoint(f, 0, 1 - f)],
          [ternaryPoint(0, f, 1 - f), ternaryPoint(1 - f, f, 0)],
          [ternaryPoint(0, 1 - f, f), ternaryPoint(1 - f, 0, f)],
        ].map(([a, b], i) => (
          <line
            key={`${f}-${i}`}
            x1={a.x}
            y1={a.y}
            x2={b.x}
            y2={b.y}
            stroke={borderColor}
            strokeOpacity={0.6}
          />
        )),
      )}
      {spec.data.map((row, index) => {
        const p = ternaryPoint(Number(row.a), Number(row.b), Number(row.c));
        return (
          <circle key={index} cx={p.x} cy={p.y} r={4} fill={colors[index % colors.length]}>
            <title>{`${row[xKey] ?? index + 1}: a ${row.a}, b ${row.b}, c ${row.c}`}</title>
          </circle>
        );
      })}
      <g fontSize={13} fill={textColor}>
        <text x={300} y={20} textAnchor="middle">
          a · 100%
        </text>
        <text x={45} y={323}>
          b · 100%
        </text>
        <text x={555} y={323} textAnchor="end">
          c · 100%
        </text>
      </g>
    </Plot>
  );
}

function Distributions({ spec, type, keys, colors }: Props) {
  const values = keys.flatMap((key) => numbersOf(spec.data, key)),
    sx = scale(values, 55, 555),
    low = Math.min(...values),
    high = Math.max(...values);
  if (type === "stem-leaf") {
    const stems = new Map<number, number[]>();
    for (const value of numbersOf(spec.data, keys[0]).sort((a, b) => a - b)) {
      const stem = Math.floor(value / 10);
      stems.set(stem, [...(stems.get(stem) ?? []), value % 10]);
    }
    return (
      <div className="max-h-96 overflow-auto">
        <p className="mb-2 text-xs text-muted-foreground">Key: 12 | 3 represents 123</p>
        <table className="w-full text-left font-mono text-sm">
          <thead>
            <tr>
              <th className="p-2">Stem</th>
              <th className="p-2">Leaves</th>
            </tr>
          </thead>
          <tbody>
            {[...stems].map(([stem, leaves]) => (
              <tr key={stem}>
                <th className="p-2 font-normal">{stem}</th>
                <td className="p-2">{leaves.join(" ")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  if (type === "ecdf" || type === "frequency-polygon") {
    const count = spec.catalogId === 38;
    const points =
      type === "ecdf"
        ? empiricalCdf(numbersOf(spec.data, keys[0]), count)
        : histogramRows(spec, keys[0]).map((bin) => ({
            x: (bin.lower + bin.upper) / 2,
            y: bin.count,
          }));
    const ymax = Math.max(...points.map((p) => p.y), 1),
      sy = (n: number) => 290 - (n / ymax) * 250;
    const path = points
      .map(
        (point, index) =>
          `${index ? (type === "ecdf" ? `H${sx(point.x)}V` : `L${sx(point.x)},`) : `M${sx(point.x)},`}${sy(point.y)}`,
      )
      .join(" ");
    return (
      <Plot label={spec.title ?? type}>
        <Axis min={low} max={high} y={290} />
        <path d={path} fill="none" stroke={colors[0]} strokeWidth={2} />
        <text x={40} y={35} fill={textColor} fontSize={12}>
          {type === "ecdf" && !count ? "Probability" : "Count"}: {fmt(ymax)}
        </text>
        {points.map((p, i) => (
          <circle key={i} cx={sx(p.x)} cy={sy(p.y)} r={3} fill={colors[0]}>
            <title>{`${fmt(p.x)}: ${fmt(p.y)}`}</title>
          </circle>
        ))}
      </Plot>
    );
  }
  const band = 250 / keys.length;
  return (
    <Plot label={spec.title ?? type}>
      <Axis min={low} max={high} />
      {keys.map((key, index) => {
        const observations = numbersOf(spec.data, key).sort((a, b) => a - b),
          y = 45 + index * band + band / 2,
          color = colors[index % colors.length];
        const placed: { x: number; y: number; value: number }[] = [];
        const pointRadius = Math.min(3, (band * 0.32) / (observations.length + 1));
        const separation = pointRadius * 2.2;
        for (const value of observations) {
          const x = sx(value);
          let dy = 0;
          if (type !== "rug") {
            for (let attempt = 0; attempt <= observations.length; attempt++) {
              dy = (attempt % 2 ? 1 : -1) * Math.ceil(attempt / 2) * separation;
              if (!placed.some((p) => Math.hypot(p.x - x, p.y - dy) < separation - 0.001)) break;
            }
          }
          placed.push({ x, y: dy, value });
        }
        const stats = boxStats(observations)!;
        const density = type === "raincloud" ? kernelDensity(observations, 40, [low, high]) : [];
        const peak = Math.max(...density.map((p) => p.density), 1e-10);
        return (
          <g key={key}>
            <text x={45} y={y - band * 0.36} fontSize={11} fill={textColor}>
              {key}
            </text>
            {type === "raincloud" && (
              <>
                <path
                  d={`M${sx(low)},${y} ${density.map((p) => `L${sx(p.x)},${y - (p.density / peak) * band * 0.32}`).join(" ")} L${sx(high)},${y}Z`}
                  fill={color}
                  fillOpacity={0.25}
                  stroke={color}
                />
                <rect
                  x={sx(stats.q1)}
                  y={y + 2}
                  width={Math.max(1, sx(stats.q3) - sx(stats.q1))}
                  height={6}
                  fill={color}
                />
                <line
                  x1={sx(stats.median)}
                  x2={sx(stats.median)}
                  y1={y}
                  y2={y + 10}
                  stroke="currentColor"
                />
              </>
            )}
            {placed.map((point, n) =>
              type === "rug" ? (
                <line key={n} x1={point.x} x2={point.x} y1={y - 10} y2={y + 10} stroke={color}>
                  <title>{`${key}: ${point.value}`}</title>
                </line>
              ) : (
                <circle
                  key={n}
                  cx={point.x}
                  cy={type === "raincloud" ? y + 17 + Math.abs(point.y) * 0.18 : y + point.y}
                  r={pointRadius}
                  fill={color}
                  fillOpacity={0.75}
                >
                  <title>{`${key}: ${point.value}`}</title>
                </circle>
              ),
            )}
          </g>
        );
      })}
    </Plot>
  );
}

function Hexbin({ spec, keys, xKey, colors }: Props) {
  const xs = numbersOf(spec.data, xKey),
    ys = numbersOf(spec.data, keys[0]),
    sx = scale(xs, 65, 545),
    sy = scale(ys, 275, 40);
  const bins = hexBins(
      spec.data.map((r) => ({ x: sx(Number(r[xKey])), y: sy(Number(r[keys[0]])) })),
    ),
    max = Math.max(...bins.map((b) => b.count));
  return (
    <Plot label={spec.title ?? "Hexbin"}>
      <Axis min={Math.min(...xs)} max={Math.max(...xs)} />
      {bins.map((bin, index) => (
        <polygon
          key={index}
          points={Array.from(
            { length: 6 },
            (_, i) =>
              `${bin.x + 17 * Math.cos(((i * 60 - 30) * Math.PI) / 180)},${bin.y + 17 * Math.sin(((i * 60 - 30) * Math.PI) / 180)}`,
          ).join(" ")}
          fill={colors[0]}
          fillOpacity={0.15 + (0.85 * bin.count) / max}
          stroke="var(--card)"
        >
          <title>{`${bin.count} observations`}</title>
        </polygon>
      ))}
      <text x={45} y={22} fill={textColor} fontSize={11}>
        {keys[0]} · {fmt(Math.min(...ys))} to {fmt(Math.max(...ys))}
      </text>
    </Plot>
  );
}

function PercentageArea({ spec, keys, xKey, colors }: Props) {
  const totals = spec.data.map((row) => keys.reduce((sum, key) => sum + Number(row[key]), 0));
  const x = (i: number) => 45 + (i / Math.max(1, spec.data.length - 1)) * 510,
    y = (v: number) => 295 - v * 260;
  return (
    <Plot label={spec.title ?? "Percentage area"}>
      {keys.map((key, index) => {
        const lower = spec.data.map(
            (row, i) =>
              keys.slice(0, index).reduce((sum, k) => sum + Number(row[k]), 0) / totals[i],
          ),
          upper = lower.map((v, i) => v + Number(spec.data[i][key]) / totals[i]);
        return (
          <polygon
            key={key}
            points={[
              ...upper.map((v, i) => `${x(i)},${y(v)}`),
              ...lower.map((v, i) => `${x(i)},${y(v)}`).reverse(),
            ].join(" ")}
            fill={colors[index % colors.length]}
            fillOpacity={0.7}
          >
            <title>{key}</title>
          </polygon>
        );
      })}
      <text x={8} y={40} fill={textColor} fontSize={11}>
        100%
      </text>
      <text x={20} y={298} fill={textColor} fontSize={11}>
        0%
      </text>
      <text x={45} y={320} fill={textColor} fontSize={11}>
        {String(spec.data[0][xKey] ?? "")}
      </text>
      <text x={555} y={320} textAnchor="end" fill={textColor} fontSize={11}>
        {String(spec.data.at(-1)?.[xKey] ?? "")}
      </text>
    </Plot>
  );
}

function HeikinAshi({ spec, xKey }: Props) {
  const rows = heikinAshi(spec.data),
    values = rows.flatMap((r) => [Number(r.low), Number(r.high)]),
    y = scale(values, 290, 30),
    width = 510 / rows.length;
  return (
    <Plot label={spec.title ?? "Heikin-Ashi candles"} height={360}>
      <path d="M45 25V295H555" fill="none" stroke={borderColor} />
      <text x={40} y={35} textAnchor="end" fill={textColor} fontSize={11}>
        {fmt(Math.max(...values))}
      </text>
      <text x={40} y={290} textAnchor="end" fill={textColor} fontSize={11}>
        {fmt(Math.min(...values))}
      </text>
      {rows.map((r, i) => {
        const x = 45 + (i + 0.5) * width,
          rising = Number(r.close) >= Number(r.open),
          color = rising ? "#16a34a" : "#dc2626";
        return (
          <g key={i}>
            <title>{`${r[xKey] ?? i + 1}: Heikin-Ashi open ${fmt(Number(r.open))}, high ${fmt(Number(r.high))}, low ${fmt(Number(r.low))}, close ${fmt(Number(r.close))}`}</title>
            <line x1={x} x2={x} y1={y(Number(r.low))} y2={y(Number(r.high))} stroke={color} />
            <rect
              x={x - width * 0.3}
              y={Math.min(y(Number(r.open)), y(Number(r.close)))}
              width={width * 0.6}
              height={Math.max(1, Math.abs(y(Number(r.open)) - y(Number(r.close))))}
              fill={rising ? "var(--card)" : color}
              stroke={color}
            />
          </g>
        );
      })}
      <text x={45} y={312} fill={textColor} fontSize={11}>
        {String(rows[0]?.[xKey] ?? "First")}
      </text>
      <text x={555} y={312} textAnchor="end" fill={textColor} fontSize={11}>
        {String(rows.at(-1)?.[xKey] ?? "Last")}
      </text>
      <text x={45} y={337} fill={textColor} fontSize={11}>
        Smoothed OHLC calculated from the supplied candles
      </text>
    </Plot>
  );
}

function Globe({ spec, xKey, colors }: Props) {
  const [longitude, setLongitude] = useState(0),
    [latitude, setLatitude] = useState(0),
    id = useId();
  const project = (lon: number, lat: number) => {
    const l = ((lon - longitude) * Math.PI) / 180,
      p = (lat * Math.PI) / 180,
      tilt = (latitude * Math.PI) / 180;
    return {
      x: 300 + 140 * Math.cos(p) * Math.sin(l),
      y: 160 - 140 * (Math.sin(p) * Math.cos(tilt) - Math.cos(p) * Math.cos(l) * Math.sin(tilt)),
      visible: Math.sin(p) * Math.sin(tilt) + Math.cos(p) * Math.cos(l) * Math.cos(tilt) >= 0,
    };
  };
  const lines = [
    ...Array.from({ length: 11 }, (_, i) =>
      Array.from({ length: 73 }, (_, n) => project(-180 + n * 5, -75 + i * 15)),
    ),
    ...Array.from({ length: 12 }, (_, i) =>
      Array.from({ length: 37 }, (_, n) => project(i * 30, -90 + n * 5)),
    ),
  ];
  return (
    <div>
      <Plot label={spec.title ?? "Interactive globe"}>
        <circle cx={300} cy={160} r={140} fill="var(--muted)" stroke={borderColor} />
        {lines.flatMap((line, i) =>
          line
            .slice(1)
            .flatMap((p, n) =>
              p.visible && line[n].visible
                ? [
                    <line
                      key={`${i}-${n}`}
                      x1={line[n].x}
                      y1={line[n].y}
                      x2={p.x}
                      y2={p.y}
                      stroke={borderColor}
                      strokeWidth={0.7}
                    />,
                  ]
                : [],
            ),
        )}
        {spec.data.map((row, i) => {
          const p = project(Number(row.lon ?? row.lng), Number(row.lat));
          return p.visible ? (
            <circle key={i} cx={p.x} cy={p.y} r={4} fill={colors[i % colors.length]}>
              <title>{`${row[xKey] ?? i + 1}: ${row.lat}, ${row.lon ?? row.lng}`}</title>
            </circle>
          ) : null;
        })}
        <text x={300} y={325} textAnchor="middle" fill={textColor} fontSize={11}>
          Orthographic globe · coordinate grid
        </text>
      </Plot>
      <div className="flex flex-wrap gap-4 text-xs">
        <label htmlFor={`${id}-lon`}>
          Longitude{" "}
          <input
            id={`${id}-lon`}
            type="range"
            min={-180}
            max={180}
            value={longitude}
            onChange={(e) => setLongitude(Number(e.target.value))}
          />{" "}
          {longitude}°
        </label>
        <label htmlFor={`${id}-lat`}>
          Tilt{" "}
          <input
            id={`${id}-lat`}
            type="range"
            min={-90}
            max={90}
            value={latitude}
            onChange={(e) => setLatitude(Number(e.target.value))}
          />{" "}
          {latitude}°
        </label>
      </div>
    </div>
  );
}

export function ChatChartCatalog(props: Props) {
  const { type, spec, keys, xKey, colors } = props;
  switch (type) {
    case "scene":
      return <Scene {...props} />;
    case "unit":
      return <Units {...props} />;
    case "gauge":
      return <Gauges {...props} />;
    case "radial-bar":
    case "polar-line":
    case "progress-rings":
      return <Radial {...props} />;
    case "donut-rings":
    case "exploded-pie":
      return <Slices {...props} />;
    case "network":
      return <Network {...props} />;
    case "parallel-coordinates":
      return <Parallel {...props} />;
    case "ternary":
      return <Ternary {...props} />;
    case "beeswarm":
    case "raincloud":
    case "rug":
    case "stem-leaf":
    case "ecdf":
    case "frequency-polygon":
      return <Distributions {...props} />;
    case "hexbin":
      return <Hexbin {...props} />;
    case "percent-stacked-area":
      return <PercentageArea {...props} />;
    case "heikin-ashi":
      return <HeikinAshi {...props} />;
    case "globe":
      return <Globe {...props} />;
    case "satellite-map":
      return <SatelliteMap {...props} />;
    case "movement-map":
      return <MovementMap {...props} />;
    case "volume-rendering":
      return <VolumeChart {...props} />;
    case "word-cloud": {
      const max = Math.max(...spec.data.map((r) => Number(r[keys[0]])), 1);
      return (
        <div
          className="flex min-h-48 flex-wrap items-center justify-center gap-x-4 gap-y-2 p-4"
          role="img"
          aria-label={spec.title ?? "Word cloud"}
        >
          {[...spec.data]
            .sort((a, b) => Number(b[keys[0]]) - Number(a[keys[0]]))
            .map((row, i) => (
              <span
                key={i}
                className="max-w-full break-words"
                style={{
                  fontSize: `${14 + 36 * Math.sqrt(Number(row[keys[0]]) / max)}px`,
                  color: colors[i % colors.length],
                }}
                title={`${row[xKey]}: ${row[keys[0]]}`}
              >
                {row[xKey]}
              </span>
            ))}
        </div>
      );
    }
  }
}
