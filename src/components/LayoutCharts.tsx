import { Figure, mark, scale } from "./SpecialtyChartFigure";
import {
  numberLabel,
  specialtyChartKeys,
  windBearings,
  type SpecialtyType,
} from "./specialty-chart-data";
import type { ChartSpec } from "./chat-chart-utils";

const LAYOUT_TYPES = [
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
];
export const isLayoutType = (type: SpecialtyType) => LAYOUT_TYPES.includes(type);
type Props = { spec: ChartSpec & { type: SpecialtyType }; colors: string[] };
const fmt = (value: number) => numberLabel.format(value);
const ink = "var(--muted-foreground)";
const pick = (colors: string[], i: number) => colors[i % colors.length];
const names = (spec: ChartSpec) =>
  spec.data.map((row, i) => String(row[spec.xKey ?? "name"] ?? i + 1));

function PackedBubbles({ spec, colors }: Props) {
  const key = specialtyChartKeys(spec)[0];
  const labels = names(spec);
  const descending = spec.data
    .map((row, index) => ({ index, value: Number(row[key]) }))
    .filter((item) => item.value > 0)
    .sort((a, b) => b.value - a.value);
  const maximum = descending[0].value;
  const placed: Array<{ x: number; y: number; r: number; detail: string; index: number }> = [];
  for (const { value, index } of descending) {
    const r = Math.sqrt(value / maximum) * 40;
    let x = 0,
      y = 0;
    for (let step = 0; ; step++) {
      const turn = step * 2.399963;
      const distance = Math.sqrt(step) * 11;
      x = Math.cos(turn) * distance;
      y = Math.sin(turn) * distance;
      if (placed.every((p) => Math.hypot(p.x - x, p.y - y) > p.r + r + 2)) break;
      if (step === 3000) {
        x = Math.max(...placed.map((p) => p.x + p.r)) + r + 2;
        y = 0;
        break;
      }
    }
    placed.push({ x, y, r, detail: `${labels[index]}: ${fmt(value)}`, index });
  }
  const loX = Math.min(...placed.map((p) => p.x - p.r)),
    hiX = Math.max(...placed.map((p) => p.x + p.r));
  const loY = Math.min(...placed.map((p) => p.y - p.r)),
    hiY = Math.max(...placed.map((p) => p.y + p.r));
  const factor = Math.min(610 / (hiX - loX), 322 / (hiY - loY));
  return (
    <Figure name="Packed bubble chart" height={350}>
      {placed.map(({ x, y, r, detail, index }) => {
        const cx = 320 + (x - (loX + hiX) / 2) * factor;
        const cy = 175 + (y - (loY + hiY) / 2) * factor;
        return mark(
          detail,
          <>
            <circle cx={cx} cy={cy} r={r * factor} fill={pick(colors, index)} opacity={0.8} />
            {r * factor >= 25 && (
              <text
                x={cx}
                y={cy + 5}
                textAnchor="middle"
                fill="currentColor"
                fontSize={13}
                pointerEvents="none"
              >
                {labels[index].slice(0, Math.floor((r * factor) / 4))}
              </text>
            )}
          </>,
          index,
        );
      })}
    </Figure>
  );
}

function Mosaic({ spec, colors }: Props) {
  const keys = specialtyChartKeys(spec),
    labels = names(spec);
  const totals = spec.data.map((row) => keys.reduce((sum, key) => sum + Number(row[key]), 0));
  const total = totals.reduce((sum, value) => sum + value, 0);
  let x = 12;
  return (
    <>
      <Figure name={spec.type === "mosaic" ? "Mosaic plot" : "Marimekko chart"} height={300}>
        {spec.data.map((row, index) => {
          const width = (totals[index] / total) * 616;
          const start = x;
          x += width;
          let y = 10;
          if (width === 0) return null;
          return (
            <g key={index}>
              {keys.map((key, position) => {
                const value = Number(row[key]),
                  height = (value / totals[index]) * 260;
                const top = y;
                y += height;
                return mark(
                  `${labels[index]}, ${key}: ${fmt(value)}`,
                  <rect
                    x={start}
                    y={top}
                    width={width}
                    height={height}
                    fill={pick(colors, position)}
                    stroke="var(--background)"
                    strokeWidth={1}
                  />,
                  key,
                );
              })}
              {width > 42 && (
                <text x={start + width / 2} y={288} textAnchor="middle" fill={ink} fontSize={13}>
                  {labels[index].slice(0, Math.max(3, Math.floor(width / 8)))}
                </text>
              )}
            </g>
          );
        })}
      </Figure>
      <ul aria-label="Composition series" className="flex flex-wrap gap-x-3 text-sm">
        {keys.map((key, position) => (
          <li key={key} className="flex items-center gap-1.5">
            <span
              className="size-2 rounded-full"
              style={{ backgroundColor: pick(colors, position) }}
            />
            {key}
          </li>
        ))}
      </ul>
    </>
  );
}

function Intersections({ spec, colors }: Props) {
  const entries = spec.data
    .map(({ sets, value }) => ({
      sets: String(sets)
        .split("|")
        .map((s) => s.trim())
        .filter(Boolean),
      value: Number(value),
    }))
    .sort((a, b) => b.value - a.value);
  const sets = [...new Set(entries.flatMap((entry) => entry.sets))].slice(0, 16);
  const valueMax = Math.max(1, ...entries.map((entry) => entry.value));
  const step = 508 / entries.length;
  return (
    <Figure name="UpSet intersections" height={246 + sets.length * 24}>
      <path d="M113 185H630" stroke="var(--border)" strokeWidth={1} />
      {sets.map((name, index) => (
        <text key={name} x={105} y={215 + index * 24} textAnchor="end" fill={ink} fontSize={13}>
          {name.slice(0, 14)}
        </text>
      ))}
      {entries.map((entry, index) => {
        const x = 115 + (index + 0.5) * step;
        const present = sets.flatMap((name, row) => (entry.sets.includes(name) ? [row] : []));
        const h = (entry.value / valueMax) * 160;
        return mark(
          `${entry.sets.join(" ∩ ")}: ${fmt(entry.value)}`,
          <>
            <rect x={x - step * 0.35} y={185 - h} height={h} width={step * 0.7} fill={colors[0]} />
            {present.length > 1 && (
              <line
                x1={x}
                x2={x}
                y1={210 + present[0] * 24}
                y2={210 + present.at(-1)! * 24}
                stroke={colors[0]}
                strokeWidth={2}
              />
            )}
            {sets.map((name, row) => (
              <circle
                key={name}
                cx={x}
                cy={210 + row * 24}
                r={Math.min(5, step * 0.4)}
                fill={present.includes(row) ? colors[0] : "var(--border)"}
              />
            ))}
          </>,
          index,
        );
      })}
    </Figure>
  );
}

const center = [320, 175] as const;
function polarPoint(angle: number, r: number): [number, number] {
  return [center[0] + Math.cos(angle) * r, center[1] + Math.sin(angle) * r];
}

function wedge(from: number, to: number, inside: number, outside: number) {
  const start = polarPoint(from, outside),
    end = polarPoint(to, outside);
  const innerStart = polarPoint(from, inside),
    innerEnd = polarPoint(to, inside);
  const wide = Number(to - from > Math.PI);
  return `M${start.join(" ")}A${outside} ${outside} 0 ${wide} 1 ${end.join(" ")}L${innerEnd.join(" ")}${inside > 0 ? `A${inside} ${inside} 0 ${wide} 0 ${innerStart.join(" ")}` : ""}Z`;
}

function Polar({ spec, colors }: Props) {
  const type = spec.type;
  const keys = specialtyChartKeys(spec);
  const labels = names(spec);
  const point = type === "polar";
  const radial = type === "radial-bar";
  const compass = type === "wind-rose" ? windBearings(spec) : null;
  const total = (row: ChartSpec["data"][number]) =>
    keys.reduce((sum, key) => sum + Number(row[key]), 0);
  const maximum = Math.max(1, ...spec.data.map((row) => (point ? Number(row.radius) : total(row))));
  return (
    <Figure name={type.replaceAll("-", " ") + " chart"} height={355}>
      {[0.25, 0.5, 0.75, 1].map((part) => (
        <g key={part}>
          <circle
            cx={center[0]}
            cy={center[1]}
            r={135 * (compass ? Math.sqrt(part) : part)}
            fill="none"
            stroke="var(--border)"
          />
          <text
            x={center[0] + 6}
            y={center[1] - 135 * (compass ? Math.sqrt(part) : part) + 13}
            fill={ink}
            fontSize="11"
          >
            {fmt(part * maximum)}
          </text>
        </g>
      ))}
      {spec.data.map((row, index) => {
        if (point) {
          const [x, y] = polarPoint(
            (Number(row.angle) * Math.PI) / 180 - Math.PI / 2,
            (135 * Number(row.radius)) / maximum,
          );
          return mark(
            `${labels[index]}: ${row.angle}°, radius ${row.radius}`,
            <circle cx={x} cy={y} r={5} fill={pick(colors, index)} />,
            index,
          );
        }
        const span = compass ? (compass.span * Math.PI) / 180 : (Math.PI * 2) / spec.data.length;
        const angle = compass
          ? (compass.bearings[index] * Math.PI) / 180 - Math.PI / 2 - span / 2
          : index * span - Math.PI / 2;
        const start = radial ? -Math.PI / 2 : angle + Math.min(0.035, span * 0.1);
        const end = radial
          ? start + Math.min(Math.PI * 2 - 0.001, (total(row) / maximum) * Math.PI * 2)
          : angle + span - Math.min(0.035, span * 0.1);
        const step = 118 / spec.data.length;
        let value = 0;
        return (
          <g key={index}>
            {keys.map((key, series) => {
              const before = value;
              value += Number(row[key]);
              if (Number(row[key]) === 0) return null;
              const lo = radial ? 14 + index * step : Math.sqrt(before / maximum) * 135;
              const hi = radial ? lo + step * 0.72 : Math.sqrt(value / maximum) * 135;
              const a = radial ? start + (before / total(row)) * (end - start) : start;
              const b = radial ? start + (value / total(row)) * (end - start) : end;
              return mark(
                `${labels[index]}, ${key}: ${fmt(Number(row[key]))}`,
                <path
                  d={wedge(a, b, lo, hi)}
                  fill={pick(colors, radial ? index + series : series)}
                />,
                key,
              );
            })}
            {!radial &&
              spec.data.length <= 18 &&
              (() => {
                const [x, y] = polarPoint(angle + span / 2, 152);
                return (
                  <text x={x} y={y + 4} textAnchor="middle" fill={ink} fontSize={12}>
                    {labels[index].slice(0, 12)}
                  </text>
                );
              })()}
          </g>
        );
      })}
    </Figure>
  );
}

type Tree = {
  label: string;
  children: Map<string, Tree>;
  point?: [number, number];
  position?: number;
};
function Dendrogram({ spec, colors }: Props) {
  const circular = spec.type === "circular-dendrogram";
  const root: Tree = { label: "", children: new Map() };
  let depth = 1;
  for (const path of names(spec)) {
    let node = root;
    const parts = path.split("/");
    depth = Math.max(depth, parts.length);
    for (const part of parts) {
      const child = node.children.get(part) ?? { label: part, children: new Map() };
      node.children.set(part, child);
      node = child;
    }
  }
  let leafCount = 0;
  const count = (node: Tree) => {
    if (!node.children.size) leafCount += 1;
    node.children.forEach(count);
  };
  count(root);
  let leaf = 0;
  const lines: React.ReactNode[] = [];
  const markers: React.ReactNode[] = [];
  const height = circular ? 360 : Math.max(165, leafCount * 25 + 34);
  const layout = (node: Tree, level: number, address: string) => {
    const children = [...node.children.values()];
    children.forEach((child, index) => layout(child, level + 1, `${address}-${index}`));
    const position = children.length
      ? children.reduce((sum, child) => sum + child.position!, 0) / children.length
      : leaf++;
    node.position = position;
    node.point = circular
      ? polarPoint((position / leafCount) * Math.PI * 2 - Math.PI / 2, (level / depth) * 145)
      : [22 + (level / depth) * 480, 22 + position * 25];
    const [x, y] = node.point;
    for (const [index, child] of children.entries()) {
      const [cx, cy] = child.point!;
      lines.push(
        <path
          key={`${address}-${index}`}
          d={circular ? `M${x} ${y}L${cx} ${cy}` : `M${x} ${y}V${cy}H${cx}`}
          fill="none"
          stroke={ink}
          strokeWidth={1.5}
        />,
      );
    }
    if (node.label)
      markers.push(
        mark(
          node.label,
          <>
            <circle cx={x} cy={y} r={4} fill={pick(colors, level)} />
            {!children.length && (!circular || leafCount < 21) && (
              <text x={x + 9} y={y + 4} fill="currentColor" fontSize={14}>
                {node.label.slice(0, 17)}
              </text>
            )}
          </>,
          address,
        ),
      );
  };
  layout(root, 0, "root");
  return (
    <Figure name={circular ? "Circular dendrogram" : "Dendrogram"} height={height}>
      {lines}
      {markers}
    </Figure>
  );
}

function Sets({ spec, colors }: Props) {
  const labels = names(spec);
  return (
    <Figure name={spec.type === "venn" ? "Venn diagram" : "Euler diagram"} height={420}>
      {spec.data.map(({ x, y, radius, value }, index) => {
        const cx = 110 + Number(x) * 4.2,
          cy = Number(y) * 4.2;
        const fill = pick(colors, index);
        return mark(
          `${labels[index]}${value === undefined ? "" : `: ${value}`}`,
          <circle
            cx={cx}
            cy={cy}
            r={Number(radius) * 4.2}
            fill={fill}
            fillOpacity={0.26}
            stroke={fill}
            strokeWidth={2}
          />,
          index,
        );
      })}
      {spec.data.map(({ x, y }, index) => (
        <text
          key={index}
          x={110 + Number(x) * 4.2}
          y={Number(y) * 4.2 + 5}
          textAnchor="middle"
          fontSize={16}
          fill="currentColor"
        >
          {labels[index].slice(0, 18)}
        </text>
      ))}
    </Figure>
  );
}

function binCounts(values: number[], count: number) {
  const assignment = scale(values, 0, count - 0.00001);
  const bins = Array<number>(count).fill(0);
  for (const value of values) bins[Math.floor(assignment(value))] += 1;
  return bins;
}

function PairOrJoint({ spec, colors }: Props) {
  const joint = spec.type === "joint-plot";
  const keys = joint
    ? [spec.xKey ?? "name", specialtyChartKeys(spec)[0]]
    : specialtyChartKeys(spec);
  const height = joint ? 345 : 620;
  const cell = Math.min(574 / keys.length, 558 / keys.length);
  const cells = joint
    ? [
        [1, 0],
        [0, 0],
        [1, 1],
      ]
    : keys.flatMap((_, row) => keys.map((_, column) => [row, column]));
  const values = keys.map((key) => spec.data.map((row) => Number(row[key])));
  return (
    <Figure name={joint ? "Joint plot" : "Pair plot"} height={height}>
      {cells.map(([row, col]) => {
        const x = joint && col === 1 ? 522 : joint ? 58 : 42 + col * cell;
        const y = joint ? (row === 0 ? 18 : 90) : 24 + row * cell;
        const w = joint ? (col === 1 ? 95 : 450) : cell - 7;
        const h = joint ? (row === 0 ? 58 : 215) : cell - 7;
        const horizontal = joint && col === 1;
        const marginal = joint ? row === 0 || col === 1 : row === col;
        if (marginal) {
          const bins = binCounts(values[horizontal ? row : col], 10);
          const max = Math.max(...bins, 1);
          return (
            <g key={`${row}:${col}`}>
              {bins.map((count, index) =>
                mark(
                  `${keys[horizontal ? row : col]}, bin ${index + 1}: ${count}`,
                  horizontal ? (
                    <rect
                      x={x}
                      y={y + ((9 - index) * h) / 10}
                      width={(count / max) * w}
                      height={h / 10 - 1}
                      fill={colors[0]}
                      opacity={0.75}
                    />
                  ) : (
                    <rect
                      x={x + (index * w) / 10}
                      y={y + h - (count / max) * h}
                      width={w / 10 - 1}
                      height={(count / max) * h}
                      fill={colors[0]}
                      opacity={0.75}
                    />
                  ),
                  index,
                ),
              )}
              {!joint && (
                <text
                  x={x + w / 2}
                  y={y + 13}
                  textAnchor="middle"
                  fill="currentColor"
                  fontSize={12}
                >
                  {keys[row].slice(0, 14)}
                </text>
              )}
            </g>
          );
        }
        const xAt = scale(values[col], x + 3, x + w - 3);
        const yAt = scale(values[row], y + h - 3, y + 3);
        return (
          <g key={`${row}:${col}`}>
            <path d={`M${x} ${y}V${y + h}H${x + w}`} fill="none" stroke="var(--border)" />
            {spec.data.map((item, at) =>
              mark(
                `${keys[col]} ${fmt(Number(item[keys[col]]))}, ${keys[row]} ${fmt(Number(item[keys[row]]))}`,
                <circle
                  cx={xAt(Number(item[keys[col]]))}
                  cy={yAt(Number(item[keys[row]]))}
                  r={joint ? 4 : 2.5}
                  fill={colors[0]}
                  opacity={0.7}
                />,
                at,
              ),
            )}
            {joint && (
              <>
                <text x={x + w / 2} y={y + h + 23} textAnchor="middle" fill={ink}>
                  {keys[col]}
                </text>
                <text
                  x={x - 23}
                  y={y + h / 2}
                  transform={`rotate(-90 ${x - 23} ${y + h / 2})`}
                  textAnchor="middle"
                  fill={ink}
                >
                  {keys[row]}
                </text>
              </>
            )}
          </g>
        );
      })}
    </Figure>
  );
}

export function LayoutChart(props: Props) {
  switch (props.spec.type) {
    case "packed-bubble":
      return <PackedBubbles {...props} />;
    case "mosaic":
    case "marimekko":
      return <Mosaic {...props} />;
    case "upset":
      return <Intersections {...props} />;
    case "polar":
    case "radial-bar":
    case "rose":
    case "wind-rose":
      return <Polar {...props} />;
    case "dendrogram":
    case "circular-dendrogram":
      return <Dendrogram {...props} />;
    case "venn":
    case "euler":
      return <Sets {...props} />;
    default:
      return <PairOrJoint {...props} />;
  }
}
