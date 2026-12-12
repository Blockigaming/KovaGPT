import { useId } from "react";
import { Figure, mark, scale } from "./SpecialtyChartFigure";
import { journeyStages, projectSchedule } from "./project-chart-data";
import { numberLabel } from "./specialty-chart-data";
import type { ChartSpec } from "./chat-chart-utils";

const number = numberLabel.format;

export function ProjectChart({ spec, colors }: { spec: ChartSpec; colors: string[] }) {
  const arrowId = useId();
  const primary = colors[0];
  const critical = colors[1] ?? primary;
  if (spec.type === "customer-journey") {
    const stages = journeyStages(spec);
    if (!stages) return null;
    const x = scale(
      stages.map((_, index) => index),
      48,
      592,
    );
    const y = scale(
      stages.map(({ score }) => score),
      158,
      32,
    );
    return (
      <>
        <Figure name="Customer journey stages and scores" height={220}>
          <polyline
            points={stages.map(({ score }, index) => `${x(index)},${y(score)}`).join(" ")}
            fill="none"
            stroke={primary}
            strokeWidth={3}
          />
          {stages.map(({ name, score, details }, index) =>
            mark(
              `${name}: ${number(score)}${details ? ` · ${details}` : ""}`,
              <>
                <circle cx={x(index)} cy={y(score)} r={10} fill={index % 2 ? critical : primary} />
                <text x={x(index)} y={198} textAnchor="middle" fill="currentColor" fontSize={18}>
                  {index + 1}
                </text>
              </>,
              index,
            ),
          )}
        </Figure>
        <ol
          className="grid list-inside list-decimal gap-2 text-sm sm:grid-cols-2"
          aria-label="Journey stages"
        >
          {stages.map(({ name, score, details }, index) => (
            <li key={index} className="min-w-0 break-words">
              <span className="font-medium">{name}</span> · {number(score)}
              {details && <p className="text-muted-foreground">{details}</p>}
            </li>
          ))}
        </ol>
      </>
    );
  }
  const schedule = projectSchedule(spec);
  if (!schedule) return null;
  const { tasks, duration } = schedule;
  const counts = new Map<number, number>();
  const x = scale(
    tasks.map(({ depth }) => depth),
    62,
    578,
  );
  const coordinates = new Map(
    tasks.map((task) => {
      const index = counts.get(task.depth) ?? 0;
      counts.set(task.depth, index + 1);
      return [task.id, { x: x(task.depth), y: 36 + 54 * index, task }] as const;
    }),
  );
  const height = 72 + 54 * (Math.max(...counts.values()) - 1);
  const name = spec.type === "pert" ? "PERT project network" : "Critical path project network";
  return (
    <>
      <p className="text-sm">
        Project duration <strong>{number(duration)}</strong>
      </p>
      <Figure name={name} height={height}>
        <defs>
          <marker
            id={arrowId}
            viewBox="0 0 10 10"
            refX={9}
            refY={5}
            markerWidth={5}
            markerHeight={5}
            orient="auto"
          >
            <path d="M0,0 L10,5 L0,10 Z" fill="context-stroke" />
          </marker>
        </defs>
        {[...coordinates.values()].map((destination) =>
          destination.task.predecessors.map((id) => {
            const source = coordinates.get(id)!;
            const highlighted =
              source.task.critical &&
              destination.task.critical &&
              Math.abs(source.task.finish - destination.task.start) <=
                Math.max(1, duration) * Number.EPSILON * 40;
            return (
              <path
                key={JSON.stringify([id, destination.task.id])}
                fill="none"
                d={`M ${source.x + 18} ${source.y} H ${(source.x + destination.x) / 2} V ${destination.y} H ${destination.x - 20}`}
                stroke={highlighted ? critical : "var(--muted-foreground)"}
                strokeWidth={highlighted ? 3 : 1.5}
                markerEnd={`url(#${arrowId})`}
              />
            );
          }),
        )}
        {[...coordinates.values()].map(({ x, y, task }, index) =>
          mark(
            `${task.name}: ${number(task.start)}–${number(task.finish)} · ${number(task.slack)} slack`,
            <>
              <circle
                cx={x}
                cy={y}
                r={18}
                fill="var(--background)"
                stroke={task.critical ? critical : primary}
                strokeWidth={3}
              />
              <text x={x} y={y + 5} textAnchor="middle" fill="currentColor" fontSize={15}>
                {index + 1}
              </text>
            </>,
            task.id,
          ),
        )}
      </Figure>
      <ol
        className="grid list-inside list-decimal gap-2 text-sm sm:grid-cols-2"
        aria-label="Scheduled tasks"
      >
        {tasks.map((task) => (
          <li key={task.id} className="min-w-0 break-words">
            <span className="font-medium">{task.name}</span> · {number(task.start)}–
            {number(task.finish)}
            <span className="text-muted-foreground">
              {" "}
              · {task.critical ? "Critical" : `${number(task.slack)} slack`}
            </span>
          </li>
        ))}
      </ol>
    </>
  );
}
